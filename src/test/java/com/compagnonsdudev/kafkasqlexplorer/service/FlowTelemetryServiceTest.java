// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.service;

import com.compagnonsdudev.kafkasqlexplorer.config.ExplorerConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.CompactTopographyTick;
import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.FlowTelemetryTick;
import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.FlowTopology;
import org.apache.kafka.clients.consumer.OffsetAndMetadata;
import org.apache.kafka.common.TopicPartition;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlowTelemetryServiceTest {

    private KafkaAdminService adminService;
    private ExplorerConfig explorerConfig;
    private FlowTelemetryService service;

    @BeforeEach
    void setUp() {
        adminService = mock(KafkaAdminService.class);
        explorerConfig = new ExplorerConfig();
        service = new FlowTelemetryService(adminService, explorerConfig, new FlowTelemetrySimulator());
    }

    @Test
    void computesOffsetDeltasLagAndUnderReplicatedFlagsHonestly() throws Exception {
        TopicPartition tp0 = new TopicPartition("orders.events", 0);
        TopicPartition dlq0 = new TopicPartition("orders.events.dlq", 0);

        when(adminService.listTopics()).thenReturn(List.of("orders.events", "orders.events.dlq", "internal.audit.history"));
        when(adminService.describePartitionHealth(anyList())).thenAnswer(inv -> {
            List<String> req = inv.getArgument(0);
            if (req.size() == 1 && req.contains("orders.events.dlq")) {
                return Map.of("orders.events.dlq", List.of(new KafkaAdminService.PartitionHealth(0, true, 3, 3)));
            }
            return Map.of(
                    "orders.events", List.of(new KafkaAdminService.PartitionHealth(0, true, 3, 2)),
                    "orders.events.dlq", List.of(new KafkaAdminService.PartitionHealth(0, true, 3, 3)));
        });
        when(adminService.getTopicConfigs(List.of("orders.events")))
                .thenReturn(Map.of("orders.events", Map.of("cleanup.policy", "compact", "retention.ms", "86400000")));
        when(adminService.getBrokerCount()).thenReturn(3);

        when(adminService.listLatestOffsets(anyList()))
                .thenReturn(Map.of(tp0, 1000L, dlq0, 10L))
                .thenReturn(Map.of(tp0, 2000L, dlq0, 15L));

        KafkaAdminService.GroupSnapshot snap1 = new KafkaAdminService.GroupSnapshot(
                1, 1, false, List.of("billing"), Map.of(), Map.of(), Map.of(),
                Map.of("billing", Map.of(tp0, new OffsetAndMetadata(900L))), Map.of(), List.of(), null);
        KafkaAdminService.GroupSnapshot snap2 = new KafkaAdminService.GroupSnapshot(
                1, 1, false, List.of("billing"), Map.of(), Map.of(), Map.of(),
                Map.of("billing", Map.of(tp0, new OffsetAndMetadata(1500L))), Map.of(), List.of(), null);
        when(adminService.groupSnapshot(anyInt(), anyList())).thenReturn(snap1, snap2);
        // Within the membership window only the positions are re-read.
        when(adminService.committedOffsets(eq(List.of("billing")), anyList()))
                .thenReturn(Map.of("billing", Map.of(tp0, new OffsetAndMetadata(1500L))));

        FlowTelemetryTick t1 = service.collectLiveTick(10_000L);
        assertEquals(1, t1.topics().size());
        assertEquals("orders.events.dlq", t1.topics().get(0).dlqTopic());
        assertEquals(0.0, t1.topics().get(0).partitions().get(0).producerRateMsgPerSec());
        // That 0 is not a measurement, and the tick says so.
        assertFalse(t1.coverage().ratesMeasured());

        FlowTelemetryTick t2 = service.collectLiveTick(11_000L);
        assertTrue(t2.coverage().ratesMeasured());
        assertTrue(t2.coverage().groupsMeasured());
        FlowTelemetryTick.TopicTelemetry topic = t2.topics().get(0);
        FlowTelemetryTick.PartitionTelemetry part = topic.partitions().get(0);
        assertEquals(1000.0, part.producerRateMsgPerSec(), 0.1);
        assertEquals(5.0, topic.dlqRateMsgPerSec(), 0.1);
        assertTrue(part.compactionActive());
        assertEquals(2, part.isrCount());
        assertEquals(3, part.replicaCount());
        assertEquals(500L, part.consumers().get(0).lagOffsets());
        assertEquals(600.0, part.consumers().get(0).consumeRateMsgPerSec(), 0.1);

        verify(adminService, times(1)).groupSnapshot(anyInt(), anyList());
        verify(adminService, times(1)).getTopicConfigs(anyList());
        verify(adminService, never()).getTopicConfigs(anyString());

        // Past the window, the listing and members are read again.
        service.collectLiveTick(11_000L + FlowTelemetryService.GROUP_MEMBERSHIP_REFRESH_MS);
        verify(adminService, times(2)).groupSnapshot(anyInt(), anyList());

        CompactTopographyTick compact = FlowTelemetryService.toCompactTick(t2, 120);
        assertEquals(List.of("orders.events:0"), compact.partitionIndex());
        assertEquals(1000.0, compact.metrics().throughputRawMsgSec()[0], 0.1);
        assertEquals(500L, compact.metrics().lagRawOffsets()[0]);
        assertEquals(1, compact.metrics().isUnderReplicated()[0]);
    }

    @Test
    void heatIsReadFromTheDelayAndFromOffsetsOnlyWithoutOne() {
        // 40 000 offsets are four seconds on a fast topic; 5 000 are the warning limit without a rate.
        assertEquals(0.03, heatOf(40_000L, 4_000L), 0.001);
        assertEquals(1.0, heatOf(10L, 500_000L), 0.001);
        assertEquals(0.25, heatOf(5_000L, null), 0.001);
    }

    private static double heatOf(long lagOffsets, Long lagDelayMs) {
        var consumer = new FlowTelemetryTick.ConsumerTelemetry("g", lagOffsets, lagDelayMs, 0, "STABLE", "HEALTHY");
        var partition = new FlowTelemetryTick.PartitionTelemetry(0, 1, 3, 3, 100, false, List.of(consumer));
        var topic = new FlowTelemetryTick.TopicTelemetry("t", null, 0, "delete", List.of(partition));
        var tick = new FlowTelemetryTick(1L, false,
                new FlowTelemetryTick.ClusterSnapshot(100, 1, 1, false), List.of(topic));
        return FlowTelemetryService.toCompactTick(tick, 120).metrics().lagHeatIndex()[0];
    }

    @Test
    void simulatorProvidesTopologyAndHistoryForMockMode() {
        FlowTopology topo = service.getTopology(true, Set.of());
        assertTrue(topo.simulated());
        assertFalse(topo.topics().isEmpty());

        List<CompactTopographyTick> history = service.getHistory(true, Set.of("payment.transactions"));
        assertEquals(explorerConfig.getFlowTelemetryHistoryTicks(), history.size());
        assertTrue(history.get(0).partitionIndex().stream().allMatch(k -> k.startsWith("payment.transactions:")));
    }

    @Test
    void readsOnlyTheTopicsItsLiveViewersAskedFor() {
        Set<String> narrow = Set.of("orders.events");
        AutoCloseable a = service.subscribe(subscriber(false, narrow));
        AutoCloseable b = service.subscribe(subscriber(true, Set.of()));
        assertEquals(narrow, service.liveScope());
        // One viewer with no filter means the whole cluster.
        AutoCloseable c = service.subscribe(subscriber(false, Set.of()));
        assertEquals(Set.of(), service.liveScope());
        assertDoesNotThrow(() -> { a.close(); b.close(); c.close(); });
    }

    private static FlowTelemetryService.Subscriber subscriber(boolean mock, Set<String> filter) {
        return new FlowTelemetryService.Subscriber() {
            @Override public boolean isMock() { return mock; }
            @Override public Set<String> topicFilter() { return filter; }
            @Override public void onTick(FlowTelemetryTick tick, CompactTopographyTick compact) { }
        };
    }

    @Test
    void aTopicPastThePartitionCapIsNamedAndCanStillBeChosen() throws Exception {
        explorerConfig.setFlowTelemetryMaxPartitions(16);
        List<KafkaAdminService.PartitionHealth> sixteen = java.util.stream.IntStream.range(0, 16)
                .mapToObj(i -> new KafkaAdminService.PartitionHealth(i, true, 1, 1)).toList();
        when(adminService.listTopics()).thenReturn(List.of("a.events", "z.events"));
        when(adminService.describePartitionHealth(anyList()))
                .thenReturn(Map.of("a.events", sixteen, "z.events", sixteen));

        FlowTopology all = service.getTopology(false, Set.of());
        assertEquals(List.of("a.events"), all.topics().stream().map(FlowTopology.TopicTopology::name).toList());
        assertEquals(List.of("z.events"), all.omittedTopics());

        FlowTopology chosen = service.getTopology(false, Set.of("z.events"));
        assertEquals(List.of("z.events"), chosen.topics().stream().map(FlowTopology.TopicTopology::name).toList());
        assertEquals(List.of("a.events"), chosen.omittedTopics());
    }

    @Test
    void unreadableGroupsAreReportedRatherThanShownAsNoLag() throws Exception {
        TopicPartition tp0 = new TopicPartition("orders.events", 0);
        when(adminService.listTopics()).thenReturn(List.of("orders.events"));
        when(adminService.describePartitionHealth(anyList()))
                .thenReturn(Map.of("orders.events", List.of(new KafkaAdminService.PartitionHealth(0, true, 1, 1))));
        when(adminService.listLatestOffsets(anyList())).thenReturn(Map.of(tp0, 10L));
        when(adminService.groupSnapshot(anyInt(), anyList()))
                .thenReturn(new KafkaAdminService.GroupSnapshot(0, 0, false, List.of(), Map.of(), Map.of(),
                        Map.of(), Map.of(), Map.of(), List.of("Could not list the cluster's groups: timeout"),
                        "Could not list the cluster's groups: timeout"));

        FlowTelemetryTick tick = service.collectLiveTick(1_000L);
        assertFalse(tick.coverage().groupsMeasured());
        assertEquals("Could not list the cluster's groups: timeout", tick.coverage().groupsProblem());
        assertTrue(tick.topics().get(0).partitions().get(0).consumers().isEmpty());
    }
}
