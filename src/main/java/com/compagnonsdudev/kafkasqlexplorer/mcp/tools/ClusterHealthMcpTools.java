// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Coverage;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Measured;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.StopReason;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.ToolResult;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Warning;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpToolException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.ToolGuard;
import com.compagnonsdudev.kafkasqlexplorer.mcp.observability.ToolCategory;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import org.springframework.ai.mcp.annotation.McpTool;
import org.springframework.ai.mcp.annotation.McpToolParam;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * "Is the cluster itself the cause?" — the first common cause to rule out when several processes
 * suffer in the same cycle, and one a broker in trouble otherwise passes for a consumer failure.
 *
 * <p>Point 4 of the agent's EXPLORER-OUTILS-PROPOSES contract. Unreadable metadata is
 * {@code UNKNOWN}, never {@code HEALTHY}; so is a scan that found nothing wrong but did not reach
 * every topic, since a partial reading does not prove an absence.
 */
public class ClusterHealthMcpTools implements ReadOnlyMcpTools {

    static final int MAX_TOPICS_NAMED = 20;

    private final KafkaAdminService kafka;
    private final ToolGuard guard;

    public ClusterHealthMcpTools(KafkaAdminService kafka, ToolGuard guard) {
        this.kafka = kafka;
        this.guard = guard;
    }

    @Override
    public ToolCategory category() {
        return ToolCategory.DIAGNOSTIC;
    }

    /**
     * A count of partitions in one condition, and the topics that hold them.
     *
     * @param topics at most twenty names; {@code topicsTruncated} says when more hold the condition
     */
    public record PartitionIssue(Measured<Integer> partitions, List<String> topics, boolean topicsTruncated) {
    }

    public record ClusterHealth(
            Measured<Integer> brokersOnline,
            Measured<Integer> brokersExpected,
            Measured<Integer> controllerId,
            PartitionIssue underReplicatedPartitions,
            PartitionIssue offlinePartitions,
            PartitionIssue partitionsBelowMinIsr,
            int topicsExamined,
            String verdict,
            String explanation) {
    }

    @McpTool(name = "kex_cluster_health", generateOutputSchema = true,
            annotations = @McpTool.McpAnnotations(readOnlyHint = true, destructiveHint = false,
                    idempotentHint = true,
                    openWorldHint = true),
            description = """
            Is the Kafka cluster itself degraded: brokers answering, a controller, and partitions
            offline (no leader), under-replicated (ISR smaller than the replica set) or below
            min.insync.replicas — each with the topics concerned, twenty at most.

            Read `verdict`:
              HEALTHY      every topic examined, nothing wrong found, brokers as expected
              DEGRADED     under-replication, a partition below min ISR, or fewer brokers than expected
              UNAVAILABLE  an offline partition, no controller, or no broker answering
              UNKNOWN      metadata unreadable, or nothing found in a scan that did not reach every topic

            Without `explorer.mcp.brokers-expected`, a missing broker is invisible: the cluster
            metadata lists only the brokers that answer, so brokersExpected is unmeasured and the
            verdict cannot say one is gone. Only topics in this server's scope are examined (internal
            topics such as __consumer_offsets are not), so a healthy answer does not cover the rest.
            Point-in-time metadata: a rebalance in progress can show a transient under-replication.""")
    public ToolResult<ClusterHealth> clusterHealth(
            @McpToolParam(required = false, description = "Maximum topics to examine; clamped by the server ceiling")
            Integer maxTopics) {
        long startedAt = System.currentTimeMillis();
        int cap = guard.clampTopics(maxTopics);
        List<Warning> warnings = new ArrayList<>(guard.clampWarnings("maxTopics", maxTopics, cap));
        Integer declared = guard.properties().getBrokersExpected();
        Measured<Integer> expected = declared == null
                ? Measured.unmeasured("explorer.mcp.brokers-expected is not set, so a missing broker cannot be seen")
                : Measured.of(declared);

        KafkaAdminService.ClusterNodes nodes = null;
        String nodesError = null;
        try {
            nodes = kafka.describeClusterNodes();
        } catch (Exception e) {
            nodesError = "the cluster metadata could not be read: " + rootMessage(e);
            warnings.add(Warning.critical("CLUSTER_METADATA_UNREAD", nodesError));
        }

        List<String> inScope = new ArrayList<>();
        String topicsError = null;
        try {
            kafka.listTopics().stream().sorted().filter(this::inTopicScope).forEach(inScope::add);
        } catch (Exception e) {
            topicsError = "the topic list could not be read: " + rootMessage(e);
            warnings.add(Warning.warn("TOPICS_UNREAD", topicsError));
        }
        List<String> examined = inScope.subList(0, Math.min(cap, inScope.size()));
        List<String> notReached = new ArrayList<>(inScope.subList(examined.size(), inScope.size()));

        Map<String, List<KafkaAdminService.PartitionHealth>> partitions = Map.of();
        if (topicsError == null && !examined.isEmpty()) {
            try {
                partitions = kafka.describePartitionHealth(examined);
            } catch (Exception e) {
                topicsError = "the partitions could not be described: " + rootMessage(e);
                warnings.add(Warning.warn("PARTITIONS_UNREAD", topicsError));
            }
        }
        for (String topic : examined) {
            if (topicsError == null && !partitions.containsKey(topic)) notReached.add(topic);
        }
        Map<String, Integer> minIsr = Map.of();
        String minIsrError = null;
        if (!partitions.isEmpty()) {
            try {
                minIsr = kafka.getMinInSyncReplicas(List.copyOf(partitions.keySet()));
            } catch (Exception e) {
                minIsrError = "min.insync.replicas could not be read: " + rootMessage(e);
            }
        }

        Set<String> offlineTopics = new LinkedHashSet<>();
        Set<String> underTopics = new LinkedHashSet<>();
        Set<String> belowTopics = new LinkedHashSet<>();
        int offline = 0;
        int under = 0;
        int below = 0;
        int minIsrUnread = 0;
        for (var entry : partitions.entrySet()) {
            Integer min = minIsr.get(entry.getKey());
            if (min == null) minIsrUnread++;
            for (KafkaAdminService.PartitionHealth p : entry.getValue()) {
                if (!p.hasLeader()) {
                    offline++;
                    offlineTopics.add(entry.getKey());
                }
                if (p.inSyncReplicas() < p.replicas()) {
                    under++;
                    underTopics.add(entry.getKey());
                }
                if (min != null && p.inSyncReplicas() < min) {
                    below++;
                    belowTopics.add(entry.getKey());
                }
            }
        }
        boolean partitionsRead = topicsError == null;
        String partitionsReason = topicsError == null ? "no partition was read" : topicsError;
        PartitionIssue offlineIssue = issue(partitionsRead ? Measured.of(offline) : Measured.unmeasured(partitionsReason),
                offlineTopics);
        PartitionIssue underIssue = issue(partitionsRead ? Measured.of(under) : Measured.unmeasured(partitionsReason),
                underTopics);
        String belowReason = !partitionsRead ? partitionsReason
                : minIsrError != null ? minIsrError
                : "min.insync.replicas could not be read for %d topic(s)".formatted(minIsrUnread);
        PartitionIssue belowIssue = issue(partitionsRead && minIsrError == null && minIsrUnread == 0
                ? Measured.of(below) : Measured.unmeasured(belowReason), belowTopics);
        if (partitionsRead && (minIsrError != null || minIsrUnread > 0)) {
            warnings.add(Warning.warn("MIN_ISR_UNREAD", belowReason));
        }

        Measured<Integer> online = nodes == null ? Measured.unmeasured(nodesError) : Measured.of(nodes.brokerIds().size());
        Measured<Integer> controller = nodes == null ? Measured.unmeasured(nodesError)
                : Measured.ofNullable(nodes.controllerId(), "the cluster metadata named no controller");
        boolean complete = nodes != null && partitionsRead && notReached.isEmpty();

        List<String> unavailable = new ArrayList<>();
        if (offline > 0) unavailable.add("%d partition(s) offline, without a leader".formatted(offline));
        if (nodes != null && nodes.controllerId() == null) unavailable.add("no controller");
        if (nodes != null && nodes.brokerIds().isEmpty()) unavailable.add("no broker answering");
        List<String> degraded = new ArrayList<>();
        if (under > 0) degraded.add("%d partition(s) under-replicated".formatted(under));
        if (below > 0) degraded.add("%d partition(s) below min.insync.replicas".formatted(below));
        if (nodes != null && declared != null && nodes.brokerIds().size() < declared) {
            degraded.add("%d broker(s) answering of %d expected".formatted(nodes.brokerIds().size(), declared));
        }

        String verdict;
        String explanation;
        if (!unavailable.isEmpty()) {
            verdict = "UNAVAILABLE";
            explanation = String.join("; ", unavailable) + (degraded.isEmpty() ? "" : "; " + String.join("; ", degraded));
        } else if (!degraded.isEmpty()) {
            verdict = "DEGRADED";
            explanation = String.join("; ", degraded);
        } else if (!complete || !belowIssue.partitions().measured()) {
            verdict = "UNKNOWN";
            explanation = nodes == null ? nodesError
                    : !partitionsRead ? topicsError
                    : !notReached.isEmpty() ? "nothing wrong in the %d topic(s) examined, but %d were not reached"
                            .formatted(partitions.size(), notReached.size())
                    : belowReason;
        } else {
            verdict = "HEALTHY";
            explanation = "%d broker(s) answering%s, a controller, and no partition offline, under-replicated or below min ISR in %d topic(s)"
                    .formatted(nodes.brokerIds().size(), declared == null ? " (none expected was declared)" : "",
                            partitions.size());
        }

        ClusterHealth data = new ClusterHealth(online, expected, controller, underIssue, offlineIssue, belowIssue,
                partitions.size(), verdict, explanation);
        StopReason stop = complete ? StopReason.EXHAUSTED
                : partitionsRead && nodes != null ? StopReason.TOPIC_LIMIT : StopReason.PARTIAL_FAILURE;
        Coverage coverage = new Coverage(inScope.size(), partitions.size(), notReached, 0,
                System.currentTimeMillis() - startedAt, stop, null, null, null);
        return new ToolResult<>(data, coverage, warnings, !notReached.isEmpty());
    }

    private static PartitionIssue issue(Measured<Integer> count, Set<String> topics) {
        List<String> named = topics.stream().limit(MAX_TOPICS_NAMED).toList();
        return new PartitionIssue(count, named, topics.size() > MAX_TOPICS_NAMED);
    }

    private boolean inTopicScope(String topic) {
        try {
            guard.checkTopicScope(topic);
            return true;
        } catch (McpToolException e) {
            return false;
        }
    }

    private static String rootMessage(Throwable e) {
        Throwable cause = e;
        while (cause.getCause() != null && cause.getCause() != cause) {
            cause = cause.getCause();
        }
        return cause.getMessage() == null ? cause.getClass().getSimpleName() : cause.getMessage();
    }
}
