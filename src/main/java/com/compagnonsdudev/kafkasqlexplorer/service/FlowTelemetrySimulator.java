// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.service;

import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.CompactTopographyTick;
import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.FlowTelemetryTick;
import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.FlowTopology;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Deterministic mock telemetry generator for the Topography page (`?mock=true`), enabling GPU visualizer
 * development, demos, and load testing without requiring live traffic on the target Kafka cluster.
 */
@Component
public class FlowTelemetrySimulator {

    private record Spec(String name, String dlq, String cleanup, long retentionMs, int partitions,
                        double baseRate, String group, double lagFactor) {}

    // accounts.ledger falls minutes behind and catches up: without one such topic the demo never
    // showed what a late consumer looks like.
    private static final List<Spec> SPECS = List.of(
            new Spec("payment.transactions", "payment.transactions.dlq", "delete", 604_800_000L, 6, 3800, "fraud-detection", 1.0),
            new Spec("orders.lifecycle", "orders.lifecycle.dlq", "compact", 2_592_000_000L, 6, 2400, "fulfillment-engine", 0.55),
            new Spec("telemetry.sensor.ingest", null, "delete", 86_400_000L, 8, 6200, "iot-aggregator", 0.35),
            new Spec("accounts.ledger", null, "compact", -1L, 4, 1500, "billing-engine", 5.0),
            new Spec("clickstream.events", "clickstream.events.dlt", "delete", 259_200_000L, 6, 4800, "analytics-sink", 0.45),
            new Spec("shipping.dispatches", null, "compact", 1_209_600_000L, 4, 1100, "carrier-router", 0.25)
    );

    public FlowTopology topology(long nowMs, Set<String> topicFilter) {
        List<FlowTopology.TopicTopology> topics = new ArrayList<>();
        int totalPartitions = 0;
        for (int t = 0; t < SPECS.size(); t++) {
            Spec spec = SPECS.get(t);
            if (!topicFilter.isEmpty() && !topicFilter.contains(spec.name())) continue;
            List<FlowTopology.PartitionTopology> parts = new ArrayList<>(spec.partitions());
            for (int p = 0; p < spec.partitions(); p++) {
                int leader = ((t * 3 + p) % 6) + 1;
                parts.add(new FlowTopology.PartitionTopology(p, leader, 3, 3));
            }
            totalPartitions += parts.size();
            topics.add(new FlowTopology.TopicTopology(
                    spec.name(), spec.dlq(), spec.cleanup(), spec.retentionMs(), parts));
        }
        return new FlowTopology(nowMs, 6, totalPartitions, true, topics);
    }

    public FlowTelemetryTick tick(long nowMs, Set<String> topicFilter) {
        double phase = nowMs / 1000.0;
        boolean rebalancing = ((int) (phase / 18.0)) % 4 == 2 && (phase % 18.0) < 5.0;
        List<FlowTelemetryTick.TopicTelemetry> topics = new ArrayList<>();
        double totalThroughput = 0;
        int totalPartitions = 0;

        for (int t = 0; t < SPECS.size(); t++) {
            Spec spec = SPECS.get(t);
            if (!topicFilter.isEmpty() && !topicFilter.contains(spec.name())) continue;
            List<FlowTelemetryTick.PartitionTelemetry> parts = new ArrayList<>(spec.partitions());
            double dlqRate = spec.dlq() != null && Math.sin(phase * 0.45 + t * 1.7) > 0.45
                    ? Math.round((4.0 + 18.0 * Math.abs(Math.sin(phase * 0.9 + t))) * 10.0) / 10.0
                    : 0.0;

            for (int p = 0; p < spec.partitions(); p++) {
                double skew = (p == 1 && t == 0) ? 1.55 : (0.75 + 0.35 * Math.sin(p * 1.3 + t));
                double wave = 0.65 + 0.35 * Math.sin(phase * 0.35 + t * 1.1 + p * 0.55)
                        + 0.25 * Math.max(0.0, Math.sin(phase * 0.13 + t * 2.1 + p * 0.8));
                double prodRate = Math.max(20.0, Math.round(spec.baseRate() * skew * wave));
                totalThroughput += prodRate;

                double backpressureWave = Math.max(0.0, Math.sin(phase * 0.22 + t * 1.4 + p * 0.65));
                long lag = Math.round(backpressureWave * backpressureWave * 38_000 * spec.lagFactor() * skew);
                double consumeRate = lag > 2_000 ? prodRate * 0.78 : prodRate * 0.98;
                Long lagDelayMs = prodRate > 0 ? Math.round((lag / prodRate) * 1000.0) : 0L;

                boolean topicRebalancing = rebalancing && (t == 0 || t == 3);
                String state = topicRebalancing ? "PREPARING_REBALANCE" : "STABLE";
                String status = topicRebalancing ? "REBALANCING"
                        : lag > 15_000 ? "BACKPRESSURE"
                        : lag > 3_000 ? "LAGGING" : "HEALTHY";

                int isr = (t == 2 && p == 2 && Math.sin(phase * 0.25) > 0.72) ? 2 : 3;
                int leader = ((t * 3 + p) % 6) + 1;

                parts.add(new FlowTelemetryTick.PartitionTelemetry(
                        p, leader, isr, 3, prodRate, "compact".equals(spec.cleanup()),
                        List.of(new FlowTelemetryTick.ConsumerTelemetry(
                                spec.group(), lag, lagDelayMs, Math.round(consumeRate), state, status))));
                totalPartitions++;
            }
            topics.add(new FlowTelemetryTick.TopicTelemetry(
                    spec.name(), spec.dlq(), dlqRate, spec.cleanup(), parts));
        }

        return new FlowTelemetryTick(
                nowMs, true,
                new FlowTelemetryTick.ClusterSnapshot(Math.round(totalThroughput), 6, totalPartitions, rebalancing),
                topics);
    }

    public List<CompactTopographyTick> initialHistory(long nowMs, int windowTicks, Set<String> topicFilter) {
        List<CompactTopographyTick> history = new ArrayList<>(windowTicks);
        for (int i = windowTicks - 1; i >= 0; i--) {
            long ts = nowMs - (i * 1000L);
            history.add(FlowTelemetryService.toCompactTick(tick(ts, topicFilter), windowTicks));
        }
        return history;
    }
}
