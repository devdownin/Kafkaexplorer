// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry;

import java.util.List;

/**
 * Snapshot of the Kafka cluster topology served to the 3D Flow Studio visualizers
 * (Bioluminescent Aqueduct, Temporal Loom, Thermal Topography).
 */
public record FlowTopology(
        long timestamp,
        int activeBrokers,
        int totalPartitions,
        boolean simulated,
        List<TopicTopology> topics
) {
    public record TopicTopology(
            String name,
            String dlqTopic,
            String cleanupPolicy,
            Long retentionMs,
            List<PartitionTopology> partitions
    ) {}

    public record PartitionTopology(
            int id,
            int leaderBrokerId,
            int replicaCount,
            int isrCount
    ) {}
}
