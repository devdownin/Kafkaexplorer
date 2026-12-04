// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Measured;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.DlpScrubber;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpErrorCode;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpScopeViolationException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpToolException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.ToolGuard;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService.PartitionHealth;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService.RawRecord;
import org.apache.kafka.common.TopicPartition;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

@ExtendWith(MockitoExtension.class)
class DlqReplayMcpToolsTest {

    private static final String DLQ = "demo.orders.dlq";
    private static final String SOURCE = "demo.orders";

    @Mock KafkaAdminService kafka;

    private DlqReplayMcpTools tools(ReplayLedger ledger) {
        McpProperties properties = new McpProperties();
        properties.setAllowedTopicPrefixes(List.of("demo."));
        McpProperties.DlqRoute route = new McpProperties.DlqRoute();
        route.setQueueTopic(DLQ);
        route.setSourceTopic(SOURCE);
        properties.setDlqRoutes(List.of(route));
        return new DlqReplayMcpTools(kafka, new ToolGuard(properties, new DlpScrubber(properties)), properties, ledger);
    }

    private static RawRecord raw(long offset, String value) {
        return new RawRecord(0, offset, null, value.getBytes(StandardCharsets.UTF_8), List.of());
    }

    private void queueHolds(List<RawRecord> records) throws Exception {
        given(kafka.describePartitionHealth(List.of(DLQ))).willReturn(Map.of(DLQ, List.of(new PartitionHealth(0, true, 1, 1))));
        given(kafka.offsetRange(new TopicPartition(DLQ, 0))).willReturn(new KafkaAdminService.OffsetRange(0, 10));
        given(kafka.readRawRange(DLQ, 0, 0, 10, 500)).willReturn(new KafkaAdminService.RawScan(records, true));
    }

    @Test
    void the_replay_needs_an_operator_approval_by_default() {
        assertThat(new McpProperties().getApprovalRequiredTools()).contains("kex_dlq_replay");
    }

    @Test
    void a_dry_run_writes_nothing_and_returns_a_digest() throws Exception {
        queueHolds(List.of(raw(3, "a"), raw(4, "b")));
        var data = tools(ReplayLedger.inMemory()).replay(DLQ, SOURCE, null, 0L, 10L, null, null, null, null).data();
        assertThat(data.dryRun()).isTrue();
        assertThat(data.recordsSelected()).isEqualTo(2);
        assertThat(data.recordsPublished()).isEqualTo(Measured.of(0));
        assertThat(data.firstOffset()).isEqualTo(Measured.of(3L));
        assertThat(data.planDigest()).hasSize(64);
        verify(kafka, never()).publishRaw(eq(SOURCE), anyList(), anyMap());
    }

    @Test
    void a_real_run_with_the_same_key_republishes_nothing_already_sent() throws Exception {
        queueHolds(List.of(raw(3, "a"), raw(4, "b")));
        var tools = tools(ReplayLedger.inMemory());
        String digest = tools.replay(DLQ, SOURCE, null, 0L, 10L, null, true, null, null).data().planDigest();
        given(kafka.publishRaw(eq(SOURCE), anyList(), anyMap())).willReturn(List.of(3L, 4L));
        var first = tools.replay(DLQ, SOURCE, null, 0L, 10L, null, false, "incident-42", digest).data();
        assertThat(first.recordsPublished()).isEqualTo(Measured.of(2));
        var second = tools.replay(DLQ, SOURCE, null, 0L, 10L, null, false, "incident-42", digest).data();
        assertThat(second.recordsPublished()).isEqualTo(Measured.of(0));
        assertThat(second.skippedAlreadyReplayed()).isEqualTo(2);
        verify(kafka, org.mockito.Mockito.times(1)).publishRaw(eq(SOURCE), anyList(), anyMap());
    }

    @Test
    void a_range_that_changed_since_the_simulation_is_refused() throws Exception {
        given(kafka.describePartitionHealth(List.of(DLQ))).willReturn(Map.of(DLQ, List.of(new PartitionHealth(0, true, 1, 1))));
        given(kafka.offsetRange(new TopicPartition(DLQ, 0))).willReturn(new KafkaAdminService.OffsetRange(0, 10));
        given(kafka.readRawRange(DLQ, 0, 0, 10, 500)).willReturn(
                new KafkaAdminService.RawScan(List.of(raw(3, "a")), true),
                new KafkaAdminService.RawScan(List.of(raw(3, "changed")), true));
        var tools = tools(ReplayLedger.inMemory());
        String digest = tools.replay(DLQ, SOURCE, null, 0L, 10L, null, true, null, null).data().planDigest();
        assertThatThrownBy(() -> tools.replay(DLQ, SOURCE, null, 0L, 10L, null, false, "k", digest))
                .isInstanceOf(McpToolException.class).hasMessageContaining("changed since the simulation");
        verify(kafka, never()).publishRaw(eq(SOURCE), anyList(), anyMap());
    }

    @Test
    void a_target_other_than_the_declared_source_is_refused_before_any_read() {
        assertThatThrownBy(() -> tools(ReplayLedger.inMemory())
                .replay(DLQ, "demo.payments", null, 0L, 10L, null, true, null, null))
                .isInstanceOfSatisfying(McpToolException.class,
                        e -> assertThat(e.errorCode()).isEqualTo(McpErrorCode.POLICY_DENIED));
        verifyNoInteractions(kafka);
    }

    @Test
    void an_unbounded_range_or_a_real_run_without_key_is_refused() {
        var tools = tools(ReplayLedger.inMemory());
        assertThatThrownBy(() -> tools.replay(DLQ, SOURCE, null, null, null, null, true, null, null))
                .isInstanceOf(McpToolException.class);
        assertThatThrownBy(() -> tools.replay(DLQ, SOURCE, null, 0L, 10L, null, false, null, "abc"))
                .isInstanceOf(McpToolException.class).hasMessageContaining("idempotencyKey");
        verifyNoInteractions(kafka);
    }

    @Test
    void an_out_of_scope_queue_is_refused() {
        assertThatThrownBy(() -> tools(ReplayLedger.inMemory())
                .replay("secret.x.dlq", SOURCE, null, 0L, 10L, null, true, null, null))
                .isInstanceOf(McpScopeViolationException.class);
    }

    @Test
    void the_ledger_survives_in_a_shared_directory(@org.junit.jupiter.api.io.TempDir java.nio.file.Path dir) throws Exception {
        ReplayLedger.shared(dir).put("k", new ReplayLedger.Entry("d", java.util.Set.of(1L, 2L)));
        assertThat(ReplayLedger.shared(dir).get("k")).isEqualTo(new ReplayLedger.Entry("d", java.util.Set.of(1L, 2L)));
        assertThat(ReplayLedger.shared(dir).get("other")).isNull();
    }

    @Test
    void a_corrupt_ledger_entry_is_unreadable_never_empty(@org.junit.jupiter.api.io.TempDir java.nio.file.Path dir) throws Exception {
        ReplayLedger.shared(dir).put("k", new ReplayLedger.Entry("d", java.util.Set.of(1L)));
        try (var files = java.nio.file.Files.list(dir)) {
            java.nio.file.Files.writeString(files.findFirst().orElseThrow(), "d\nnot-a-number\n");
        }
        assertThatThrownBy(() -> ReplayLedger.shared(dir).get("k")).isInstanceOf(java.io.IOException.class);
    }
}
