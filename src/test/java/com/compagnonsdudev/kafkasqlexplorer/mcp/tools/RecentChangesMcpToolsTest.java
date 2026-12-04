// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import com.compagnonsdudev.kafkasqlexplorer.domain.ConsumerGroupLag;
import com.compagnonsdudev.kafkasqlexplorer.domain.PartitionLag;
import com.compagnonsdudev.kafkasqlexplorer.domain.TopicConsumers;
import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.StopReason;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.DlpScrubber;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpScopeViolationException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.ToolGuard;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService.PartitionHealth;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verifyNoInteractions;

@ExtendWith(MockitoExtension.class)
class RecentChangesMcpToolsTest {

    private static final String TOPIC = "demo.orders";
    private static final long T0 = Instant.parse("2026-12-04T08:00:00Z").toEpochMilli();

    @Mock KafkaAdminService kafka;
    private final AtomicLong now = new AtomicLong(T0);

    private RecentChangesMcpTools tools() {
        McpProperties properties = new McpProperties();
        properties.setAllowedTopicPrefixes(List.of("demo."));
        return new RecentChangesMcpTools(kafka, new ToolGuard(properties, new DlpScrubber(properties)), now::get);
    }

    private static TopicConsumers consumers(long committed, String... members) {
        List<PartitionLag> partitions = List.of(new PartitionLag(0, committed, 100L, 100L - committed,
                members.length == 0 ? null : members[0], null, null));
        var group = new ConsumerGroupLag("billing", "CLASSIC", "Stable", members.length, members.length, true,
                100L - committed, 0, partitions, null);
        return new TopicConsumers(TOPIC, List.of(group), 1, 1, 1, false, true, List.of());
    }

    @Test
    void a_first_call_reports_nothing_and_says_it_was_not_watching() throws Exception {
        given(kafka.listTopics()).willReturn(List.of(TOPIC));
        given(kafka.describePartitionHealth(List.of(TOPIC)))
                .willReturn(Map.of(TOPIC, List.of(new PartitionHealth(0, true, 1, 1))));
        given(kafka.getTopicConfigs(TOPIC)).willReturn(Map.of("retention.ms", "1000"));
        given(kafka.getTopicConsumers(org.mockito.ArgumentMatchers.eq(TOPIC), anyInt())).willReturn(consumers(50, "m1"));
        var result = tools().recentChanges(List.of(TOPIC), "2026-12-04T07:00:00Z");
        assertThat(result.data().changes()).isEmpty();
        assertThat(result.coverage().stopReason()).isNotEqualTo(StopReason.EXHAUSTED);
        assertThat(result.warnings()).extracting(w -> w.code()).contains("NOT_OBSERVED_BEFORE");
    }

    @Test
    void changes_between_two_readings_are_reported_and_dated_by_the_interval() throws Exception {
        given(kafka.listTopics()).willReturn(List.of(TOPIC));
        given(kafka.describePartitionHealth(List.of(TOPIC))).willReturn(
                Map.of(TOPIC, List.of(new PartitionHealth(0, true, 1, 1))),
                Map.of(TOPIC, List.of(new PartitionHealth(0, true, 1, 1), new PartitionHealth(1, true, 1, 1))));
        given(kafka.getTopicConfigs(TOPIC)).willReturn(Map.of("retention.ms", "1000"), Map.of("retention.ms", "10"));
        given(kafka.getTopicConsumers(org.mockito.ArgumentMatchers.eq(TOPIC), anyInt()))
                .willReturn(consumers(50, "m1"), consumers(10));
        var tools = tools();
        tools.recentChanges(List.of(TOPIC), "2026-12-04T08:00:00Z");
        now.addAndGet(60_000);
        var result = tools.recentChanges(List.of(TOPIC), "2026-12-04T08:00:00Z");
        assertThat(result.data().changes()).extracting(RecentChangesMcpTools.Change::kind)
                .containsExactlyInAnyOrder("PARTITIONS_CHANGED", "CONFIG_CHANGED", "OFFSETS_MOVED_BACK", "MEMBERS_LEFT");
        assertThat(result.data().changes()).allSatisfy(c -> {
            assertThat(c.observedAfter()).isEqualTo("2026-12-04T08:00:00Z");
            assertThat(c.observedBy()).isEqualTo("2026-12-04T08:01:00Z");
        });
        assertThat(result.coverage().stopReason()).isEqualTo(StopReason.EXHAUSTED);
    }

    @Test
    void a_deleted_topic_is_reported_as_such() throws Exception {
        given(kafka.listTopics()).willReturn(List.of(TOPIC), List.of());
        given(kafka.describePartitionHealth(List.of(TOPIC)))
                .willReturn(Map.of(TOPIC, List.of(new PartitionHealth(0, true, 1, 1))));
        given(kafka.getTopicConfigs(TOPIC)).willReturn(Map.of("retention.ms", "1000"));
        given(kafka.getTopicConsumers(org.mockito.ArgumentMatchers.eq(TOPIC), anyInt())).willReturn(consumers(50, "m1"));
        var tools = tools();
        tools.recentChanges(List.of(TOPIC), "2026-12-04T08:00:00Z");
        now.addAndGet(60_000);
        assertThat(tools.recentChanges(List.of(TOPIC), "2026-12-04T08:00:00Z").data().changes())
                .extracting(RecentChangesMcpTools.Change::kind).containsExactly("TOPIC_DELETED");
    }

    @Test
    void an_out_of_scope_topic_is_refused_before_any_read() {
        assertThatThrownBy(() -> tools().recentChanges(List.of("secret.payroll"), "2026-12-04T08:00:00Z"))
                .isInstanceOf(McpScopeViolationException.class);
        verifyNoInteractions(kafka);
    }
}
