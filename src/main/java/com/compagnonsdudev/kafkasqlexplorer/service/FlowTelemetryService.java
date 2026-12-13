// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.service;

import com.compagnonsdudev.kafkasqlexplorer.config.ExplorerConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.CompactTopographyTick;
import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.FlowTelemetryTick;
import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.FlowTopology;
import jakarta.annotation.PreDestroy;
import org.apache.kafka.clients.admin.ConsumerGroupDescription;
import org.apache.kafka.clients.consumer.OffsetAndMetadata;
import org.apache.kafka.common.TopicPartition;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;

/**
 * Shared, on-demand metadata telemetry collector for the 3D Flow Studio visualizers.
 *
 * <p>Never consumes message payloads. Polling starts only when at least one subscriber is active
 * and stops automatically when the last subscriber disconnects, keeping idle broker impact at zero.
 */
@Service
public class FlowTelemetryService {

    private static final Logger log = LoggerFactory.getLogger(FlowTelemetryService.class);
    private static final long TOPOLOGY_TTL_MS = 30_000L;
    private static final double LOG_THROUGHPUT_CEILING = Math.log1p(50_000.0);
    private static final double CRITICAL_LAG_OFFSETS = 25_000.0;
    private static final int MAX_GROUPS_PER_POLL = 64;

    private final KafkaAdminService kafkaAdminService;
    private final ExplorerConfig explorerConfig;
    private final FlowTelemetrySimulator simulator;

    private final CopyOnWriteArrayList<Subscriber> subscribers = new CopyOnWriteArrayList<>();
    private final Deque<CompactTopographyTick> historyRing = new ArrayDeque<>();
    private final Map<TopicPartition, OffsetSample> previousEndOffsets = new ConcurrentHashMap<>();
    private final Map<String, OffsetSample> previousGroupOffsets = new ConcurrentHashMap<>();

    private volatile FlowTopology cachedTopology;
    private volatile long cachedTopologyAtMs;
    private ScheduledExecutorService scheduler;
    private ScheduledFuture<?> pollTask;

    private record OffsetSample(long offset, long timestampMs) {}

    public interface Subscriber {
        boolean isMock();
        Set<String> topicFilter();
        void onTick(FlowTelemetryTick tick, CompactTopographyTick compact);
    }

    public FlowTelemetryService(KafkaAdminService kafkaAdminService,
                                ExplorerConfig explorerConfig,
                                FlowTelemetrySimulator simulator) {
        this.kafkaAdminService = kafkaAdminService;
        this.explorerConfig = explorerConfig;
        this.simulator = simulator;
    }

    public synchronized AutoCloseable subscribe(Subscriber subscriber) {
        subscribers.add(subscriber);
        ensurePollerRunning();
        return () -> unsubscribe(subscriber);
    }

    private synchronized void unsubscribe(Subscriber subscriber) {
        subscribers.remove(subscriber);
        if (subscribers.isEmpty() && pollTask != null) {
            pollTask.cancel(false);
            pollTask = null;
        }
    }

    private void ensurePollerRunning() {
        if (pollTask != null && !pollTask.isCancelled()) return;
        if (scheduler == null) {
            scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
                Thread t = new Thread(r, "flow-telemetry-poller");
                t.setDaemon(true);
                return t;
            });
        }
        long interval = explorerConfig.getFlowTelemetryPollIntervalMs();
        pollTask = scheduler.scheduleAtFixedRate(this::pollOnceSafe, 0L, interval, TimeUnit.MILLISECONDS);
    }

    @PreDestroy
    public synchronized void shutdown() {
        if (pollTask != null) pollTask.cancel(true);
        if (scheduler != null) scheduler.shutdownNow();
    }

    public FlowTopology getTopology(boolean mock, Set<String> topicFilter) {
        if (mock) {
            return simulator.topology(System.currentTimeMillis(), topicFilter);
        }
        FlowTopology full = refreshTopologyIfStale();
        if (topicFilter.isEmpty()) return full;
        List<FlowTopology.TopicTopology> filtered = full.topics().stream()
                .filter(t -> topicFilter.contains(t.name()))
                .toList();
        int totalParts = filtered.stream().mapToInt(t -> t.partitions().size()).sum();
        return new FlowTopology(full.timestamp(), full.activeBrokers(), totalParts, false, filtered);
    }

    public List<CompactTopographyTick> getHistory(boolean mock, Set<String> topicFilter) {
        int window = explorerConfig.getFlowTelemetryHistoryTicks();
        if (mock) {
            return simulator.initialHistory(System.currentTimeMillis(), window, topicFilter);
        }
        synchronized (historyRing) {
            if (topicFilter.isEmpty()) {
                return List.copyOf(historyRing);
            }
            return historyRing.stream()
                    .map(t -> filterCompactTick(t, topicFilter))
                    .toList();
        }
    }

    void pollOnceSafe() {
        if (subscribers.isEmpty()) return;
        long now = System.currentTimeMillis();
        boolean needsLive = subscribers.stream().anyMatch(s -> !s.isMock());
        boolean needsMock = subscribers.stream().anyMatch(Subscriber::isMock);

        FlowTelemetryTick liveTick = null;
        CompactTopographyTick liveCompact = null;
        if (needsLive) {
            try {
                liveTick = collectLiveTick(now);
                liveCompact = toCompactTick(liveTick, explorerConfig.getFlowTelemetryHistoryTicks());
                recordHistory(liveCompact);
            } catch (Exception e) {
                log.debug("Flow telemetry live poll failed: {}", e.getMessage());
            }
        }

        for (Subscriber sub : subscribers) {
            try {
                if (sub.isMock() && needsMock) {
                    FlowTelemetryTick mTick = simulator.tick(now, sub.topicFilter());
                    sub.onTick(mTick, toCompactTick(mTick, explorerConfig.getFlowTelemetryHistoryTicks()));
                } else if (!sub.isMock() && liveTick != null) {
                    FlowTelemetryTick filteredTick = filterTick(liveTick, sub.topicFilter());
                    CompactTopographyTick filteredCompact = sub.topicFilter().isEmpty()
                            ? liveCompact
                            : toCompactTick(filteredTick, explorerConfig.getFlowTelemetryHistoryTicks());
                    sub.onTick(filteredTick, filteredCompact);
                }
            } catch (Exception e) {
                log.debug("Failed to deliver flow telemetry tick: {}", e.getMessage());
            }
        }
    }

    private FlowTopology refreshTopologyIfStale() {
        long now = System.currentTimeMillis();
        FlowTopology existing = cachedTopology;
        if (existing != null && (now - cachedTopologyAtMs) < TOPOLOGY_TTL_MS) {
            return existing;
        }
        List<String> allTopics;
        try {
            allTopics = kafkaAdminService.listTopics();
        } catch (Exception e) {
            return existing != null ? existing : new FlowTopology(now, 0, 0, false, List.of());
        }

        List<String> userTopics = allTopics.stream()
                .filter(t -> !explorerConfig.isInternalTopic(t) && !t.startsWith("__"))
                .sorted()
                .toList();
        Set<String> allTopicSet = new HashSet<>(allTopics);

        Map<String, List<KafkaAdminService.PartitionHealth>> healthByTopic =
                safeDescribePartitionHealth(userTopics);

        int maxPartitions = explorerConfig.getFlowTelemetryMaxPartitions();
        int runningPartitions = 0;
        List<FlowTopology.TopicTopology> topicTopos = new ArrayList<>();
        for (String topic : userTopics) {
            if (isDlqName(topic)) continue;
            List<KafkaAdminService.PartitionHealth> health = healthByTopic.getOrDefault(topic, List.of());
            if (health.isEmpty()) continue;
            if (runningPartitions + health.size() > maxPartitions && !topicTopos.isEmpty()) break;

            String dlq = findMatchingDlq(topic, allTopicSet);
            Map<String, String> cfg = safeTopicConfigs(topic);
            String cleanupPolicy = cfg.getOrDefault("cleanup.policy", "delete");
            Long retentionMs = parseLongOrNull(cfg.get("retention.ms"));

            List<FlowTopology.PartitionTopology> parts = new ArrayList<>(health.size());
            for (KafkaAdminService.PartitionHealth ph : health) {
                parts.add(new FlowTopology.PartitionTopology(
                        ph.partition(), ph.hasLeader() ? 1 : -1, ph.replicas(), ph.inSyncReplicas()));
            }
            runningPartitions += parts.size();
            topicTopos.add(new FlowTopology.TopicTopology(topic, dlq, cleanupPolicy, retentionMs, parts));
        }

        int brokers = 0;
        try {
            brokers = kafkaAdminService.getBrokerCount();
        } catch (Exception ignored) {
            // Broker count optional on degraded probe
        }

        FlowTopology built = new FlowTopology(now, brokers, runningPartitions, false, topicTopos);
        cachedTopology = built;
        cachedTopologyAtMs = now;
        return built;
    }

    FlowTelemetryTick collectLiveTick(long nowMs) {
        FlowTopology topology = refreshTopologyIfStale();
        List<TopicPartition> allPartitions = new ArrayList<>();
        Set<String> dlqTopics = new LinkedHashSet<>();
        for (FlowTopology.TopicTopology topic : topology.topics()) {
            for (FlowTopology.PartitionTopology p : topic.partitions()) {
                allPartitions.add(new TopicPartition(topic.name(), p.id()));
            }
            if (topic.dlqTopic() != null) {
                dlqTopics.add(topic.dlqTopic());
            }
        }
        List<TopicPartition> dlqPartitions = new ArrayList<>();
        if (!dlqTopics.isEmpty()) {
            Map<String, List<KafkaAdminService.PartitionHealth>> dlqHealth =
                    safeDescribePartitionHealth(new ArrayList<>(dlqTopics));
            dlqHealth.forEach((dlq, hs) -> hs.forEach(h -> dlqPartitions.add(new TopicPartition(dlq, h.partition()))));
        }

        List<TopicPartition> offsetQuery = new ArrayList<>(allPartitions.size() + dlqPartitions.size());
        offsetQuery.addAll(allPartitions);
        offsetQuery.addAll(dlqPartitions);
        Map<TopicPartition, Long> endOffsets = kafkaAdminService.listLatestOffsets(offsetQuery);

        KafkaAdminService.GroupSnapshot groups = allPartitions.isEmpty()
                ? null
                : kafkaAdminService.groupSnapshot(MAX_GROUPS_PER_POLL, allPartitions);

        Map<String, Double> dlqRates = new HashMap<>();
        for (TopicPartition tp : dlqPartitions) {
            Long end = endOffsets.get(tp);
            if (end == null) continue;
            double rate = computeRate(previousEndOffsets, tp, end, nowMs);
            dlqRates.merge(tp.topic(), rate, Double::sum);
        }

        boolean anyRebalancing = false;
        double clusterThroughput = 0.0;
        List<FlowTelemetryTick.TopicTelemetry> topicTicks = new ArrayList<>(topology.topics().size());

        for (FlowTopology.TopicTopology topic : topology.topics()) {
            List<FlowTelemetryTick.PartitionTelemetry> partTicks = new ArrayList<>(topic.partitions().size());
            boolean compact = topic.cleanupPolicy() != null && topic.cleanupPolicy().contains("compact");

            for (FlowTopology.PartitionTopology p : topic.partitions()) {
                TopicPartition tp = new TopicPartition(topic.name(), p.id());
                Long end = endOffsets.get(tp);
                double prodRate = end != null ? computeRate(previousEndOffsets, tp, end, nowMs) : 0.0;
                clusterThroughput += prodRate;

                List<FlowTelemetryTick.ConsumerTelemetry> consumers = new ArrayList<>();
                if (groups != null && groups.failure() == null) {
                    for (String groupId : groups.groupIds()) {
                        Map<TopicPartition, OffsetAndMetadata> committedMap = groups.committed().get(groupId);
                        if (committedMap == null || !committedMap.containsKey(tp)) continue;
                        OffsetAndMetadata om = committedMap.get(tp);
                        if (om == null) continue;
                        long committed = om.offset();
                        long lag = end != null ? Math.max(0L, end - committed) : 0L;
                        String gk = groupId + "\0" + tp.topic() + "\0" + tp.partition();
                        double consumeRate = computeRate(previousGroupOffsets, gk, committed, nowMs);

                        ConsumerGroupDescription desc = groups.descriptions().get(groupId);
                        String state = desc != null && desc.groupState() != null
                                ? desc.groupState().name() : "UNKNOWN";
                        boolean isRebal = state.contains("REBALANCE");
                        if (isRebal) anyRebalancing = true;

                        String status = isRebal ? "REBALANCING"
                                : lag > 15_000 ? "BACKPRESSURE"
                                : lag > 2_000 ? "LAGGING" : "HEALTHY";
                        Long lagDelayMs = prodRate > 0.5 ? Math.round((lag / prodRate) * 1000.0) : null;
                        consumers.add(new FlowTelemetryTick.ConsumerTelemetry(
                                groupId, lag, lagDelayMs, consumeRate, state, status));
                    }
                }

                partTicks.add(new FlowTelemetryTick.PartitionTelemetry(
                        p.id(), p.leaderBrokerId(), p.isrCount(), p.replicaCount(), prodRate, compact, consumers));
            }

            double dlqRate = topic.dlqTopic() != null ? dlqRates.getOrDefault(topic.dlqTopic(), 0.0) : 0.0;
            topicTicks.add(new FlowTelemetryTick.TopicTelemetry(
                    topic.name(), topic.dlqTopic(), dlqRate, topic.cleanupPolicy(), partTicks));
        }

        return new FlowTelemetryTick(
                nowMs, false,
                new FlowTelemetryTick.ClusterSnapshot(
                        Math.round(clusterThroughput * 10.0) / 10.0,
                        topology.activeBrokers(),
                        topology.totalPartitions(),
                        anyRebalancing),
                topicTicks);
    }

    private <K> double computeRate(Map<K, OffsetSample> cache, K key, long currentOffset, long nowMs) {
        OffsetSample prev = cache.put(key, new OffsetSample(currentOffset, nowMs));
        if (prev == null || nowMs <= prev.timestampMs()) return 0.0;
        long delta = currentOffset - prev.offset();
        if (delta <= 0) return 0.0;
        double seconds = (nowMs - prev.timestampMs()) / 1000.0;
        return Math.round((delta / seconds) * 10.0) / 10.0;
    }

    private void recordHistory(CompactTopographyTick tick) {
        int limit = explorerConfig.getFlowTelemetryHistoryTicks();
        synchronized (historyRing) {
            historyRing.addLast(tick);
            while (historyRing.size() > limit) {
                historyRing.removeFirst();
            }
        }
    }

    public static CompactTopographyTick toCompactTick(FlowTelemetryTick tick, int windowTicks) {
        List<String> index = new ArrayList<>();
        List<Double> norm = new ArrayList<>();
        List<Double> rawRate = new ArrayList<>();
        List<Double> heat = new ArrayList<>();
        List<Long> rawLag = new ArrayList<>();
        List<Integer> urp = new ArrayList<>();

        for (FlowTelemetryTick.TopicTelemetry topic : tick.topics()) {
            for (FlowTelemetryTick.PartitionTelemetry p : topic.partitions()) {
                index.add(topic.name() + ":" + p.id());
                double rate = round2(Math.max(0.0, p.producerRateMsgPerSec()));
                rawRate.add(rate);
                norm.add(round2(Math.min(1.0, Math.log1p(rate) / LOG_THROUGHPUT_CEILING)));

                long maxLag = p.consumers().stream()
                        .mapToLong(FlowTelemetryTick.ConsumerTelemetry::lagOffsets)
                        .max().orElse(0L);
                rawLag.add(maxLag);
                heat.add(round2(Math.min(1.0, maxLag / CRITICAL_LAG_OFFSETS)));
                urp.add((p.isrCount() < p.replicaCount() || topic.dlqRateMsgPerSec() > 0.0) ? 1 : 0);
            }
        }

        int n = index.size();
        double[] normArr = new double[n];
        double[] rawArr = new double[n];
        double[] heatArr = new double[n];
        long[] lagArr = new long[n];
        int[] urpArr = new int[n];
        for (int i = 0; i < n; i++) {
            normArr[i] = norm.get(i);
            rawArr[i] = rawRate.get(i);
            heatArr[i] = heat.get(i);
            lagArr[i] = rawLag.get(i);
            urpArr[i] = urp.get(i);
        }

        return new CompactTopographyTick(
                tick.timestamp(), windowTicks, index,
                new CompactTopographyTick.CompactMetrics(normArr, rawArr, heatArr, lagArr, urpArr));
    }

    private static FlowTelemetryTick filterTick(FlowTelemetryTick tick, Set<String> filter) {
        if (filter.isEmpty()) return tick;
        List<FlowTelemetryTick.TopicTelemetry> filtered = tick.topics().stream()
                .filter(t -> filter.contains(t.name()))
                .toList();
        return new FlowTelemetryTick(tick.timestamp(), tick.simulated(), tick.cluster(), filtered);
    }

    private static CompactTopographyTick filterCompactTick(CompactTopographyTick tick, Set<String> filter) {
        List<String> idx = new ArrayList<>();
        List<Integer> keep = new ArrayList<>();
        for (int i = 0; i < tick.partitionIndex().size(); i++) {
            String entry = tick.partitionIndex().get(i);
            int sep = entry.lastIndexOf(':');
            String topic = sep > 0 ? entry.substring(0, sep) : entry;
            if (filter.contains(topic)) {
                idx.add(entry);
                keep.add(i);
            }
        }
        int n = keep.size();
        double[] norm = new double[n];
        double[] raw = new double[n];
        double[] heat = new double[n];
        long[] lag = new long[n];
        int[] urp = new int[n];
        for (int i = 0; i < n; i++) {
            int src = keep.get(i);
            norm[i] = tick.metrics().throughputNormalized()[src];
            raw[i] = tick.metrics().throughputRawMsgSec()[src];
            heat[i] = tick.metrics().lagHeatIndex()[src];
            lag[i] = tick.metrics().lagRawOffsets()[src];
            urp[i] = tick.metrics().isUnderReplicated()[src];
        }
        return new CompactTopographyTick(
                tick.timestamp(), tick.windowSizeTicks(), idx,
                new CompactTopographyTick.CompactMetrics(norm, raw, heat, lag, urp));
    }

    private Map<String, List<KafkaAdminService.PartitionHealth>> safeDescribePartitionHealth(List<String> topics) {
        if (topics.isEmpty()) return Map.of();
        try {
            return kafkaAdminService.describePartitionHealth(topics);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Map.of();
        } catch (Exception e) {
            return Map.of();
        }
    }

    private Map<String, String> safeTopicConfigs(String topic) {
        try {
            return kafkaAdminService.getTopicConfigs(topic);
        } catch (Exception e) {
            return Map.of();
        }
    }

    static boolean isDlqName(String topic) {
        String lower = topic.toLowerCase(Locale.ROOT);
        return lower.endsWith(".dlq") || lower.endsWith("-dlq") || lower.endsWith("_dlq")
                || lower.endsWith(".dlt") || lower.endsWith("-dlt")
                || lower.endsWith("_errors") || lower.endsWith(".errors");
    }

    static String findMatchingDlq(String topic, Set<String> allTopics) {
        for (String suffix : List.of(".dlq", "-dlq", "_dlq", ".dlt", "-dlt", "_errors", ".errors")) {
            String candidate = topic + suffix;
            if (allTopics.contains(candidate)) return candidate;
        }
        return null;
    }

    private static double round2(double value) {
        return Math.round(value * 100.0) / 100.0;
    }

    private static Long parseLongOrNull(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return Long.parseLong(value.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
