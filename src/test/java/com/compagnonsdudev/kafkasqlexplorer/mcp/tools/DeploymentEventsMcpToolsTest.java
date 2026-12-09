// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.StopReason;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.DlpScrubber;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpScopeViolationException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpToolException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.ToolGuard;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService.RecordScan;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verifyNoInteractions;

@ExtendWith(MockitoExtension.class)
class DeploymentEventsMcpToolsTest {

    private static final String TOPIC = "ops.deployments";
    private static final long NOW = Instant.parse("2026-12-04T10:00:00Z").toEpochMilli();
    private static final long PUBLISHED = Instant.parse("2026-12-04T09:30:00Z").toEpochMilli();

    @Mock KafkaAdminService kafka;

    private DeploymentEventsMcpTools tools(String topic) {
        McpProperties properties = new McpProperties();
        properties.setAllowedTopicPrefixes(List.of("ops."));
        properties.getDeployments().setTopic(topic);
        return new DeploymentEventsMcpTools(kafka, new ToolGuard(properties, new DlpScrubber(properties)), properties,
                () -> NOW);
    }

    private static ConsumerRecord<String, String> record(long offset, String json) {
        ConsumerRecord<String, String> record = new ConsumerRecord<>(TOPIC, 0, offset, null, json);
        return new ConsumerRecord<>(TOPIC, 0, offset, PUBLISHED, record.timestampType(), 0, 0, null, json,
                record.headers(), record.leaderEpoch());
    }

    @Test
    void without_a_declared_topic_the_answer_says_there_is_no_source_and_reads_nothing() {
        var result = tools(null).deploymentEvents("2026-12-04T09:00:00Z", null, null, null, null);
        assertThat(result.data().status()).isEqualTo("NOT_CONFIGURED");
        assertThat(result.data().events()).isEmpty();
        // An empty list under EXHAUSTED would say "nothing was deployed", which nobody measured.
        assertThat(result.coverage().stopReason()).isNotEqualTo(StopReason.EXHAUSTED);
        assertThat(result.warnings()).extracting(w -> w.code()).contains("NOT_CONFIGURED");
        verifyNoInteractions(kafka);
    }

    @Test
    void a_declared_topic_that_does_not_exist_is_not_an_absence_of_deployments() throws Exception {
        given(kafka.listTopics()).willReturn(List.of("ops.other"));
        var result = tools(TOPIC).deploymentEvents("2026-12-04T09:00:00Z", null, null, null, null);
        assertThat(result.data().status()).isEqualTo("SOURCE_MISSING");
        assertThat(result.coverage().stopReason()).isNotEqualTo(StopReason.EXHAUSTED);
        assertThat(result.coverage().topicsNotReached()).containsExactly(TOPIC);
    }

    @Test
    void events_are_read_filtered_by_window_and_service_and_sorted() throws Exception {
        given(kafka.listTopics()).willReturn(List.of(TOPIC));
        given(kafka.scanRecordsSinceTimestamp(eq(TOPIC), anyLong(), anyInt())).willReturn(new RecordScan(List.of(
                record(1, "{\"service\":\"billing\",\"version\":\"2.4.1\",\"timestamp\":\"2026-12-04T09:20:00Z\","
                        + "\"status\":\"SUCCEEDED\",\"actor\":\"ci-bot\",\"environment\":\"prod\"}"),
                record(2, "{\"service\":\"billing\",\"version\":\"2.4.0\",\"timestamp\":1796375700000}"),
                record(3, "{\"service\":\"shipping\",\"version\":\"7\",\"timestamp\":\"2026-12-04T09:25:00Z\"}"),
                record(4, "{\"service\":\"billing\",\"version\":\"old\",\"timestamp\":\"2026-12-03T09:00:00Z\"}")),
                true));
        var result = tools(TOPIC).deploymentEvents("2026-12-04T09:00:00Z", null, List.of("billing"), null, null);
        assertThat(result.data().status()).isEqualTo("READ");
        assertThat(result.data().events()).extracting(DeploymentEventsMcpTools.DeploymentEvent::version)
                .containsExactly("2.4.0", "2.4.1");
        var first = result.data().events().getFirst();
        assertThat(first.at()).isEqualTo("2026-12-04T09:15:00Z");
        assertThat(first.timeSource()).isEqualTo("PAYLOAD");
        assertThat(result.data().events().get(1).actor()).isEqualTo("ci-bot");
        assertThat(result.coverage().stopReason()).isEqualTo(StopReason.EXHAUSTED);
    }

    @Test
    void without_a_readable_time_the_publication_time_is_used_and_named_as_such() throws Exception {
        given(kafka.listTopics()).willReturn(List.of(TOPIC));
        given(kafka.scanRecordsSinceTimestamp(eq(TOPIC), anyLong(), anyInt())).willReturn(new RecordScan(List.of(
                record(1, "{\"service\":\"billing\",\"timestamp\":\"hier\"}"),
                record(4, "{\"service\":\"billing\",\"timestamp\":\"99999999999999999999999\"}"),
                record(2, "pas du json"),
                record(3, "{\"version\":\"sans service\"}")), true));
        var result = tools(TOPIC).deploymentEvents("2026-12-04T09:00:00Z", null, null, null, null);
        // An unreadable time, including digits past a long, falls back to the record timestamp.
        assertThat(result.data().events()).hasSize(2).allSatisfy(event -> {
            assertThat(event.timeSource()).isEqualTo("RECORD");
            assertThat(event.at()).isEqualTo("2026-12-04T09:30:00Z");
        });
        assertThat(result.data().recordsUnreadable()).isEqualTo(2);
        assertThat(result.warnings()).extracting(w -> w.code()).contains("RECORDS_UNREADABLE");
    }

    @Test
    void an_interrupted_or_capped_read_is_not_a_complete_answer() throws Exception {
        given(kafka.listTopics()).willReturn(List.of(TOPIC));
        given(kafka.scanRecordsSinceTimestamp(eq(TOPIC), anyLong(), anyInt())).willReturn(new RecordScan(List.of(), false));
        var partial = tools(TOPIC).deploymentEvents("2026-12-04T09:00:00Z", null, null, null, null);
        assertThat(partial.coverage().stopReason()).isEqualTo(StopReason.PARTIAL_FAILURE);

        given(kafka.scanRecordsSinceTimestamp(eq(TOPIC), anyLong(), anyInt())).willReturn(new RecordScan(List.of(
                record(1, "{\"service\":\"a\"}"), record(2, "{\"service\":\"b\"}")), false));
        var capped = tools(TOPIC).deploymentEvents("2026-12-04T09:00:00Z", null, null, null, 2);
        assertThat(capped.coverage().stopReason()).isEqualTo(StopReason.RECORD_LIMIT);
        assertThat(capped.truncated()).isTrue();
    }

    @Test
    void the_topic_scope_applies_to_the_declared_topic() {
        McpProperties properties = new McpProperties();
        properties.setAllowedTopicPrefixes(List.of("demo."));
        properties.getDeployments().setTopic(TOPIC);
        var tools = new DeploymentEventsMcpTools(kafka, new ToolGuard(properties, new DlpScrubber(properties)),
                properties, () -> NOW);
        assertThatThrownBy(() -> tools.deploymentEvents("2026-12-04T09:00:00Z", null, null, null, null))
                .isInstanceOf(McpScopeViolationException.class);
        verifyNoInteractions(kafka);
    }

    @Test
    void a_reversed_or_future_window_is_refused() {
        var tools = tools(TOPIC);
        assertThatThrownBy(() -> tools.deploymentEvents("2026-12-05T09:00:00Z", null, null, null, null))
                .isInstanceOf(McpToolException.class);
        assertThatThrownBy(() -> tools.deploymentEvents("2026-12-04T09:00:00Z", "2026-12-04T08:00:00Z", null, null, null))
                .isInstanceOf(McpToolException.class);
        assertThatThrownBy(() -> tools.deploymentEvents("pas une date", null, null, null, null))
                .isInstanceOf(McpToolException.class);
    }

    @Test
    void the_component_id_and_the_commit_are_read_and_never_guessed_from_the_service() throws Exception {
        given(kafka.listTopics()).willReturn(List.of(TOPIC));
        given(kafka.scanRecordsSinceTimestamp(eq(TOPIC), anyLong(), anyInt())).willReturn(new RecordScan(List.of(
                record(1, "{\"service\":\"order-svc-image\",\"component_id\":\"order-service\",\"commit\":\"3f2a9c1\","
                        + "\"timestamp\":\"2026-12-04T09:10:00Z\"}"),
                record(2, "{\"service\":\"order-service\",\"timestamp\":\"2026-12-04T09:20:00Z\"}")), true));
        var result = tools(TOPIC).deploymentEvents("2026-12-04T09:00:00Z", null, null, null, null);
        var declared = result.data().events().getFirst();
        assertThat(declared.componentId()).isEqualTo("order-service");
        assertThat(declared.commit()).isEqualTo("3f2a9c1");
        // A service named like a component is still not one: the identity is declared or absent.
        var undeclared = result.data().events().get(1);
        assertThat(undeclared.componentId()).isNull();
        assertThat(undeclared.commit()).isNull();
    }

    @Test
    void the_component_filter_keeps_only_events_that_declare_one_of_them() throws Exception {
        given(kafka.listTopics()).willReturn(List.of(TOPIC));
        given(kafka.scanRecordsSinceTimestamp(eq(TOPIC), anyLong(), anyInt())).willReturn(new RecordScan(List.of(
                record(1, "{\"service\":\"a\",\"component_id\":\"order-service\",\"timestamp\":\"2026-12-04T09:10:00Z\"}"),
                record(2, "{\"service\":\"order-service\",\"timestamp\":\"2026-12-04T09:20:00Z\"}"),
                record(3, "{\"service\":\"b\",\"component_id\":\"billing\",\"timestamp\":\"2026-12-04T09:30:00Z\"}")),
                true));
        var result = tools(TOPIC).deploymentEvents("2026-12-04T09:00:00Z", null, null, List.of("order-service", " "), null);
        assertThat(result.data().events()).extracting(DeploymentEventsMcpTools.DeploymentEvent::service)
                .containsExactly("a");
    }

    @Test
    void the_component_id_and_commit_paths_are_configurable() throws Exception {
        McpProperties properties = new McpProperties();
        properties.setAllowedTopicPrefixes(List.of("ops."));
        properties.getDeployments().setTopic(TOPIC);
        properties.getDeployments().setComponentIdField("metadata.componentId");
        properties.getDeployments().setCommitField("git.sha");
        var tools = new DeploymentEventsMcpTools(kafka, new ToolGuard(properties, new DlpScrubber(properties)),
                properties, () -> NOW);
        given(kafka.listTopics()).willReturn(List.of(TOPIC));
        given(kafka.scanRecordsSinceTimestamp(eq(TOPIC), anyLong(), anyInt())).willReturn(new RecordScan(List.of(
                record(1, "{\"service\":\"a\",\"metadata\":{\"componentId\":\"order-service\"},"
                        + "\"git\":{\"sha\":\"3f2a9c1\"},\"timestamp\":\"2026-12-04T09:10:00Z\"}")), true));
        var event = tools.deploymentEvents("2026-12-04T09:00:00Z", null, null, null, null).data().events().getFirst();
        assertThat(event.componentId()).isEqualTo("order-service");
        assertThat(event.commit()).isEqualTo("3f2a9c1");
    }
}
