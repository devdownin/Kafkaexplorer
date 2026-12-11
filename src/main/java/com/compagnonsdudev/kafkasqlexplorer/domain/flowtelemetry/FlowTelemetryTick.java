// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry;

import java.util.List;

/**
 * Real-time metadata-only telemetry tick emitted over SSE for the 3D visualizers.
 * Never consumes message payloads; rates are computed exclusively from offset deltas.
 */
public record FlowTelemetryTick(
        long timestamp,
        boolean simulated,
        ClusterSnapshot cluster,
        List<TopicTelemetry> topics
) {
    public record ClusterSnapshot(
            double throughputMsgPerSec,
            int activeBrokers,
            int totalPartitions,
            boolean rebalancingActive
    ) {}

    public record TopicTelemetry(
            String name,
            String dlqTopic,
            double dlqRateMsgPerSec,
            String cleanupPolicy,
            List<PartitionTelemetry> partitions
    ) {}

    public record PartitionTelemetry(
            int id,
            int leaderBrokerId,
            int isrCount,
            int replicaCount,
            double producerRateMsgPerSec,
            boolean compactionActive,
            List<ConsumerTelemetry> consumers
    ) {}

    public record ConsumerTelemetry(
            String groupId,
            long lagOffsets,
            Long lagDelayMs,
            double consumeRateMsgPerSec,
            String state,
            String status
    ) {}
}
