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
        List<TopicTelemetry> topics,
        Coverage coverage
) {
    /** A tick whose every measurement was taken (the simulator's, and the tests'). */
    public FlowTelemetryTick(long timestamp, boolean simulated, ClusterSnapshot cluster, List<TopicTelemetry> topics) {
        this(timestamp, simulated, cluster, topics, Coverage.COMPLETE);
    }

    /**
     * What this tick could not measure. A view that only sees zeros cannot tell "nothing is
     * happening" from "nothing was read", so every gap is stated here rather than rendered as 0.
     *
     * @param ratesMeasured             false on a partition's first sample: a rate needs two
     * @param groupsMeasured            false when the consumer groups could not be read at all
     * @param groupsProblem             why, when they could not
     * @param groupsRead                groups whose positions were read
     * @param groupsEligible            groups that could have been, past the read cap included
     * @param partitionsWithoutEndOffset partitions whose end offset is unknown, so neither rate
     *                                  nor lag is reported for them
     */
    public record Coverage(
            boolean ratesMeasured,
            boolean groupsMeasured,
            String groupsProblem,
            int groupsRead,
            int groupsEligible,
            int partitionsWithoutEndOffset
    ) {
        public static final Coverage COMPLETE = new Coverage(true, true, null, 0, 0, 0);
    }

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
