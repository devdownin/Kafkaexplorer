// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry;

import java.util.List;

/**
 * {@code omittedTopics} names the topics this topology does not carry: those past
 * {@code explorer.flow-telemetry-max-partitions}, or outside the requested filter. They were
 * dropped silently, so a topic past the cap could be neither seen nor chosen.
 *
 * Snapshot of the Kafka cluster topology served to the 3D Flow Studio visualizers
 * (Bioluminescent Aqueduct, Temporal Loom, Thermal Topography).
 */
public record FlowTopology(
        long timestamp,
        int activeBrokers,
        int totalPartitions,
        boolean simulated,
        List<TopicTopology> topics,
        List<String> omittedTopics
) {
    /** A topology that leaves no topic out. */
    public FlowTopology(long timestamp, int activeBrokers, int totalPartitions, boolean simulated,
                        List<TopicTopology> topics) {
        this(timestamp, activeBrokers, totalPartitions, simulated, topics, List.of());
    }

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
