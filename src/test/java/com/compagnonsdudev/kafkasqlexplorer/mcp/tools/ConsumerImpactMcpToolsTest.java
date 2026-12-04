// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Coverage;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Measured;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.StopReason;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.ToolResult;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.DlpScrubber;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpScopeViolationException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpToolException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.ToolGuard;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verifyNoInteractions;

@ExtendWith(MockitoExtension.class)
class ConsumerImpactMcpToolsTest {

    private static final String TOPIC = "demo.orders";
    private static final String GROUP = "billing";
    private static final long T0 = Instant.parse("2026-12-04T08:00:00Z").toEpochMilli();

    @Mock KafkaAdminService kafka;
    @Mock ConsumerLagMcpTools lag;

    private final AtomicLong now = new AtomicLong(T0);

    private ConsumerImpactMcpTools tools() {
        McpProperties properties = new McpProperties();
        properties.setAllowedTopicPrefixes(List.of("demo."));
        return new ConsumerImpactMcpTools(kafka, lag, new ToolGuard(properties, new DlpScrubber(properties)),
                OffsetHistoryStore.inMemory(), now::get);
    }

    /** A reading: {partition -> {committed or null, end}}. */
    private static ToolResult<LagView.TopicLag> reading(long[]... partitions) {
        List<LagView.PartitionStanding> rows = new ArrayList<>();
        long lagSum = 0;
        int withoutCommit = 0;
        for (int p = 0; p < partitions.length; p++) {
            long committed = partitions[p][0];
            long end = partitions[p][1];
            boolean has = committed >= 0;
            if (has) lagSum += end - committed; else withoutCommit++;
            rows.add(new LagView.PartitionStanding(p,
                    has ? Measured.of(committed) : Measured.unmeasured("never committed"), end,
                    has ? Measured.of(end - committed) : Measured.unmeasured("no commit"),
                    Measured.unmeasured("not requested"), "member-1"));
        }
        var group = new LagView.GroupLag(GROUP, "Stable", "CLASSIC", Measured.of(1), Measured.of(1),
                Measured.of(lagSum), Measured.unmeasured("not requested"), withoutCommit,
                withoutCommit > 0 ? "PARTIAL" : lagSum == 0 ? "CAUGHT_UP" : "BEHIND", "x", null, rows);
        return ToolResult.of(new LagView.TopicLag(TOPIC, List.of(group), 1, 1, 1, group.verdict()),
                Coverage.exhausted(1, 0, 1), List.of());
    }

    @SafeVarargs
    private void lagReturns(ToolResult<LagView.TopicLag> first, ToolResult<LagView.TopicLag>... rest) {
        given(lag.consumerLag(TOPIC, GROUP, false, true, null)).willReturn(first, rest);
    }

    // ------------------------------------------------------------ kex_catch_up_estimate

    @Test
    void a_first_estimate_is_not_estimable_and_says_why_rather_than_inventing_a_rate() {
        lagReturns(reading(new long[]{100, 600}));
        var data = tools().catchUpEstimate(TOPIC, GROUP, null).data();
        assertThat(data.verdict()).isEqualTo("NOT_ESTIMABLE");
        assertThat(data.backlogRecords().value()).isEqualTo(500L);
        assertThat(data.productionRate().measured()).isFalse();
        assertThat(data.estimatedCatchUpAt().measured()).isFalse();
        assertThat(data.estimatedCatchUpAt().reason()).contains("no earlier complete reading");
    }

    @Test
    void consumption_above_production_projects_a_catch_up_instant() {
        lagReturns(reading(new long[]{100, 600}), reading(new long[]{700, 900}));
        var tools = tools();
        tools.catchUpEstimate(TOPIC, GROUP, 15);
        now.addAndGet(60_000);
        var result = tools.catchUpEstimate(TOPIC, GROUP, 15);
        var data = result.data();
        // 300 produced and 600 consumed in 60 s: 5 msg/s net, 200 waiting -> 40 s.
        assertThat(data.productionRate().value()).isEqualTo(5.0);
        assertThat(data.consumptionRate().value()).isEqualTo(10.0);
        assertThat(data.verdict()).isEqualTo("CATCHING_UP");
        assertThat(data.estimatedCatchUpSeconds().value()).isEqualTo(40L);
        assertThat(data.estimatedCatchUpAt().value()).isEqualTo("2026-12-04T08:01:40Z");
        assertThat(data.windowStart().value()).isEqualTo("2026-12-04T08:00:00Z");
        assertThat(result.coverage().stopReason()).isEqualTo(StopReason.EXHAUSTED);
    }

    @Test
    void consumption_not_above_production_has_no_instant_not_even_a_distant_one() {
        lagReturns(reading(new long[]{100, 600}), reading(new long[]{200, 900}));
        var tools = tools();
        tools.catchUpEstimate(TOPIC, GROUP, null);
        now.addAndGet(60_000);
        var data = tools.catchUpEstimate(TOPIC, GROUP, null).data();
        assertThat(data.verdict()).isEqualTo("NOT_CATCHING_UP");
        assertThat(data.estimatedCatchUpAt().measured()).isFalse();
        assertThat(data.estimatedCatchUpAt().reason()).contains("does not exceed production");
    }

    @Test
    void a_stopped_group_measures_a_consumption_of_zero_which_is_an_observation() {
        lagReturns(reading(new long[]{100, 600}), reading(new long[]{100, 700}));
        var tools = tools();
        tools.catchUpEstimate(TOPIC, GROUP, null);
        now.addAndGet(120_000);
        var data = tools.catchUpEstimate(TOPIC, GROUP, null).data();
        assertThat(data.consumptionRate()).isEqualTo(Measured.of(0.0));
        assertThat(data.verdict()).isEqualTo("NOT_CATCHING_UP");
    }

    @Test
    void a_measured_zero_backlog_is_caught_up_even_without_rates() {
        lagReturns(reading(new long[]{600, 600}));
        var data = tools().catchUpEstimate(TOPIC, GROUP, null).data();
        assertThat(data.verdict()).isEqualTo("CAUGHT_UP");
        assertThat(data.backlogRecords()).isEqualTo(Measured.of(0L));
    }

    @Test
    void a_partition_without_commit_makes_everything_unmeasured_and_names_it() {
        lagReturns(reading(new long[]{100, 600}, new long[]{-1, 50}));
        var result = tools().catchUpEstimate(TOPIC, GROUP, null);
        assertThat(result.data().verdict()).isEqualTo("NOT_ESTIMABLE");
        assertThat(result.data().backlogRecords().measured()).isFalse();
        assertThat(result.data().partitionsUnmeasured()).containsExactly(1);
        assertThat(result.coverage().stopReason()).isNotEqualTo(StopReason.EXHAUSTED);
    }

    @Test
    void an_offset_moved_backwards_yields_no_rate() {
        lagReturns(reading(new long[]{500, 600}), reading(new long[]{10, 700}));
        var tools = tools();
        tools.catchUpEstimate(TOPIC, GROUP, null);
        now.addAndGet(60_000);
        var result = tools.catchUpEstimate(TOPIC, GROUP, null);
        assertThat(result.data().verdict()).isEqualTo("NOT_ESTIMABLE");
        assertThat(result.warnings()).extracting(w -> w.code()).contains("OFFSET_MOVED_BACK");
    }

    @Test
    void a_reading_older_than_the_window_is_not_its_start() {
        lagReturns(reading(new long[]{100, 600}), reading(new long[]{700, 900}));
        var tools = tools();
        tools.catchUpEstimate(TOPIC, GROUP, 5);
        now.addAndGet(6 * 60_000);
        var data = tools.catchUpEstimate(TOPIC, GROUP, 5).data();
        assertThat(data.verdict()).isEqualTo("NOT_ESTIMABLE");
    }

    @Test
    void an_out_of_scope_topic_is_refused_before_any_read() {
        assertThatThrownBy(() -> tools().catchUpEstimate("secret.payments", GROUP, null))
                .isInstanceOf(McpScopeViolationException.class);
        verifyNoInteractions(lag, kafka);
    }

    // -------------------------------------------------------- kex_pending_business_keys

    private static ConsumerRecord<String, String> record(int partition, long offset, long ts, String key, String value) {
        return new ConsumerRecord<>(TOPIC, partition, offset, ts,
                org.apache.kafka.common.record.TimestampType.CREATE_TIME, -1, -1, key, value,
                new org.apache.kafka.common.header.internals.RecordHeaders(), java.util.Optional.empty());
    }

    @Test
    void distinct_business_keys_are_counted_from_the_pending_range() {
        lagReturns(reading(new long[]{10, 14}));
        given(kafka.scanOffsetRanges(eq(TOPIC), eq(Map.of(0, 10L)), eq(Map.of(0, 14L)), anyInt()))
                .willReturn(new KafkaAdminService.RecordScan(List.of(
                        record(0, 10, T0 - 5000, "k1", "{\"orderId\":\"A\"}"),
                        record(0, 11, T0 - 4000, "k2", "{\"orderId\":\"B\"}"),
                        record(0, 12, T0 - 3000, "k3", "{\"orderId\":\"A\"}"),
                        record(0, 13, T0 - 2000, "k4", "not json")), true));
        var result = tools().pendingBusinessKeys(TOPIC, GROUP, "$.orderId", null);
        var data = result.data();
        assertThat(data.pendingRecords()).isEqualTo(Measured.of(4L));
        assertThat(data.recordsRead()).isEqualTo(4);
        assertThat(data.distinctKeys()).isEqualTo(Measured.of(2L));
        assertThat(data.keysUnreadable()).isEqualTo(1);
        assertThat(data.sampleKeys()).containsExactly("A", "B");
        assertThat(data.oldestPendingAt().value()).isEqualTo(Instant.ofEpochMilli(T0 - 5000).toString());
        assertThat(data.exhaustive()).isTrue();
        assertThat(result.coverage().stopReason()).isEqualTo(StopReason.EXHAUSTED);
    }

    @Test
    void a_range_larger_than_the_budget_is_a_minimum_never_an_extrapolation() {
        lagReturns(reading(new long[]{0, 1000}));
        given(kafka.scanOffsetRanges(eq(TOPIC), anyMap(), anyMap(), eq(2)))
                .willReturn(new KafkaAdminService.RecordScan(List.of(
                        record(0, 0, T0, "k1", "{}"), record(0, 1, T0, "k2", "{}")), false));
        var result = tools().pendingBusinessKeys(TOPIC, GROUP, null, 2);
        assertThat(result.data().distinctKeys()).isEqualTo(Measured.of(2L));
        assertThat(result.data().exhaustive()).isFalse();
        assertThat(result.coverage().stopReason()).isEqualTo(StopReason.RECORD_LIMIT);
        assertThat(result.warnings()).extracting(w -> w.code()).contains("AT_LEAST");
    }

    @Test
    void a_key_field_absent_from_every_record_is_unmeasured_never_zero() {
        lagReturns(reading(new long[]{0, 2}));
        given(kafka.scanOffsetRanges(eq(TOPIC), anyMap(), anyMap(), anyInt()))
                .willReturn(new KafkaAdminService.RecordScan(List.of(
                        record(0, 0, T0, "k1", "{\"id\":1}"), record(0, 1, T0, "k2", "{\"id\":2}")), true));
        var data = tools().pendingBusinessKeys(TOPIC, GROUP, "orderId", null).data();
        assertThat(data.distinctKeys().measured()).isFalse();
        assertThat(data.distinctKeys().reason()).contains("orderId");
    }

    @Test
    void sample_keys_go_through_the_dlp_mask() {
        lagReturns(reading(new long[]{0, 1}));
        given(kafka.scanOffsetRanges(eq(TOPIC), anyMap(), anyMap(), anyInt()))
                .willReturn(new KafkaAdminService.RecordScan(List.of(
                        record(0, 0, T0, null, "{\"email\":\"jane.doe@example.com\"}")), true));
        var data = tools().pendingBusinessKeys(TOPIC, GROUP, "$.email", null).data();
        assertThat(data.distinctKeys()).isEqualTo(Measured.of(1L));
        assertThat(data.sampleKeys()).noneMatch(k -> k.contains("jane.doe@example.com"));
    }

    @Test
    void an_indefinite_path_is_refused() {
        assertThatThrownBy(() -> tools().pendingBusinessKeys(TOPIC, GROUP, "$..id", null))
                .isInstanceOf(McpToolException.class);
    }

    // ------------------------------------------------------------ kex_consumer_progress

    @Test
    void without_a_reference_reading_progress_is_unmeasured_never_false() {
        lagReturns(reading(new long[]{100, 600}));
        var data = tools().consumerProgress(TOPIC, GROUP, "2026-12-04T08:00:00Z").data();
        assertThat(data.advanced().measured()).isFalse();
        assertThat(data.advanced().reason()).contains("no reference reading");
        assertThat(data.verdict()).isEqualTo("UNKNOWN");
    }

    @Test
    void a_reading_left_before_the_action_is_the_reference_and_partitions_are_told_apart() {
        lagReturns(reading(new long[]{100, 600}, new long[]{50, 80}, new long[]{30, 30}),
                reading(new long[]{250, 700}, new long[]{50, 90}, new long[]{30, 30}));
        var tools = tools();
        tools.consumerProgress(TOPIC, GROUP, "2026-12-04T08:00:00Z");
        now.addAndGet(120_000);
        var result = tools.consumerProgress(TOPIC, GROUP, "2026-12-04T08:00:10Z");
        var data = result.data();
        assertThat(data.advanced()).isEqualTo(Measured.of(true));
        assertThat(data.recordsConsumedSince()).isEqualTo(Measured.of(150L));
        assertThat(data.partitionsAdvanced()).isEqualTo(1);
        assertThat(data.partitionsStalled()).isEqualTo(1);
        assertThat(data.partitionsIdle()).isEqualTo(1);
        assertThat(data.verdict()).isEqualTo("PROGRESSING");
        assertThat(data.baselineAt().value()).isEqualTo("2026-12-04T08:00:00Z");
        assertThat(data.groupState()).isEqualTo("Stable");
    }

    @Test
    void idle_partitions_do_not_make_a_stall() {
        lagReturns(reading(new long[]{600, 600}), reading(new long[]{600, 600}));
        var tools = tools();
        tools.consumerProgress(TOPIC, GROUP, "2026-12-04T08:00:00Z");
        now.addAndGet(60_000);
        var data = tools.consumerProgress(TOPIC, GROUP, "2026-12-04T08:00:00Z").data();
        assertThat(data.advanced()).isEqualTo(Measured.of(false));
        assertThat(data.verdict()).isEqualTo("IDLE");
    }

    @Test
    void a_reference_too_far_before_since_is_refused_as_reference() {
        lagReturns(reading(new long[]{100, 600}), reading(new long[]{200, 600}));
        var tools = tools();
        tools.consumerProgress(TOPIC, GROUP, "2026-12-04T08:00:00Z");
        now.addAndGet(40 * 60_000);
        var data = tools.consumerProgress(TOPIC, GROUP, "2026-12-04T08:30:00Z").data();
        assertThat(data.advanced().measured()).isFalse();
        assertThat(data.advanced().reason()).contains("15-minute");
    }

    @Test
    void readings_taken_only_after_since_are_not_a_reference() {
        lagReturns(reading(new long[]{100, 600}), reading(new long[]{200, 600}));
        var tools = tools();
        tools.consumerProgress(TOPIC, GROUP, "2026-12-04T07:59:00Z");
        now.addAndGet(60_000);
        var data = tools.consumerProgress(TOPIC, GROUP, "2026-12-04T07:59:00Z").data();
        assertThat(data.advanced().measured()).isFalse();
    }

    @Test
    void a_since_in_the_future_or_malformed_is_refused() {
        assertThatThrownBy(() -> tools().consumerProgress(TOPIC, GROUP, "yesterday"))
                .isInstanceOf(McpToolException.class);
        lagReturns(reading(new long[]{100, 600}));
        assertThatThrownBy(() -> tools().consumerProgress(TOPIC, GROUP, "2026-12-05T08:00:00Z"))
                .isInstanceOf(McpToolException.class);
    }

    @Test
    void an_out_of_scope_group_is_refused_before_any_read() {
        McpProperties properties = new McpProperties();
        properties.setAllowedGroupPrefixes(List.of("ops-"));
        var tools = new ConsumerImpactMcpTools(kafka, lag, new ToolGuard(properties, new DlpScrubber(properties)),
                OffsetHistoryStore.inMemory(), now::get);
        assertThatThrownBy(() -> tools.consumerProgress(TOPIC, GROUP, "2026-12-04T08:00:00Z"))
                .isInstanceOf(McpScopeViolationException.class);
        verifyNoInteractions(lag, kafka);
    }
}
