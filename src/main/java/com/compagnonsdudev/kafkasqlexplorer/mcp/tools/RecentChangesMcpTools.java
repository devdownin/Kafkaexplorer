// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import com.compagnonsdudev.kafkasqlexplorer.domain.ConsumerGroupLag;
import com.compagnonsdudev.kafkasqlexplorer.domain.PartitionLag;
import com.compagnonsdudev.kafkasqlexplorer.domain.TopicConsumers;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Coverage;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.StopReason;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.ToolResult;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Warning;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpErrorCode;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpGuard;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpToolException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.ToolGuard;
import com.compagnonsdudev.kafkasqlexplorer.mcp.observability.ToolCategory;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import org.springframework.ai.mcp.annotation.McpTool;
import org.springframework.ai.mcp.annotation.McpToolParam;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * "What changed just before the symptom?" — answered only for what this server observed.
 *
 * <p>Point 5 of the agent's EXPLORER-OUTILS-PROPOSES contract. Kafka keeps no history of a topic's
 * configuration, its partition count or a group's membership, so a change can only be reported
 * between two of this server's own readings, dated by that interval. Before the first reading
 * nothing is known: an empty list over a window that starts before it proves nothing, and the
 * {@code stopReason} says so.
 *
 * <p>The readings live in this process, bounded: a restart, or another instance, starts blind.
 */
public class RecentChangesMcpTools implements ReadOnlyMcpTools {

    static final int MAX_READINGS_PER_TOPIC = 96;
    static final int MAX_TOPICS_HELD = 1000;
    static final int MAX_CHANGES = 200;
    static final long READING_TTL_MS = Duration.ofHours(24).toMillis();
    private static final long FUTURE_SKEW_MS = 5_000L;

    /** One reading of a topic. {@code config} or {@code groups} is null when that part could not be read. */
    record TopicReading(long atMs, boolean exists, Integer partitions, Map<String, String> config,
                        Map<String, GroupReading> groups) {
    }

    record GroupReading(Map<Integer, Long> committed, Set<String> members) {
    }

    public record Change(String topic, String kind, String subject, String before, String after,
                         String observedAfter, String observedBy) {
    }

    public record TopicObservation(String topic, String observedSince, int readings) {
    }

    public record RecentChanges(String since, List<Change> changes, List<TopicObservation> observations) {
    }

    private final KafkaAdminService kafka;
    private final ToolGuard guard;
    private final LongSupplier clock;
    private final Map<String, List<TopicReading>> readings = new ConcurrentHashMap<>();

    public RecentChangesMcpTools(KafkaAdminService kafka, ToolGuard guard) {
        this(kafka, guard, System::currentTimeMillis);
    }

    RecentChangesMcpTools(KafkaAdminService kafka, ToolGuard guard, LongSupplier clock) {
        this.kafka = kafka;
        this.guard = guard;
        this.clock = clock;
    }

    @Override
    public ToolCategory category() {
        return ToolCategory.DIAGNOSTIC;
    }

    @McpTool(name = "kex_recent_changes", generateOutputSchema = true,
            annotations = @McpTool.McpAnnotations(readOnlyHint = true, destructiveHint = false,
                    idempotentHint = true,
                    openWorldHint = true),
            description = """
            What changed on these topics since an instant: a configuration key (old and new value),
            the partition count, a consumer group's committed offset moving BACKWARDS (a reset), a
            group's members joining or leaving, a group appearing or disappearing, the topic created
            or deleted.

            Kafka keeps no such history. Each call takes a reading of every topic named, and a change
            is reported between two of this server's readings, dated by that interval (observedAfter,
            observedBy) — not by the instant it happened. Call it on every supervision cycle so the
            readings exist when a symptom appears; the first call can report nothing.

            `observations[].observedSince` says from when each topic is watched. Before it, "no
            change" proves nothing: when it is later than `since`, stopReason is not EXHAUSTED.
            Readings stay in this server process (lost on restart, not shared between instances).
            A change seen here is a correlation in time, not a proven cause.""")
    public ToolResult<RecentChanges> recentChanges(
            @McpToolParam(description = "Topics to watch") List<String> topics,
            @McpToolParam(description = "Report changes observed after this instant, ISO-8601") String since) {
        long startedAt = System.currentTimeMillis();
        guard.checkTopicScope(topics);
        if (topics == null || topics.isEmpty() || topics.stream().anyMatch(t -> t == null || t.isBlank())) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION, "at least one topic is required");
        }
        long sinceMs = parseInstant(since);
        long now = clock.getAsLong();
        if (sinceMs > now + FUTURE_SKEW_MS) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                    "since (%s) is in the future of this server's clock".formatted(since));
        }
        List<String> requested = topics.stream().map(String::trim).distinct().toList();
        int cap = guard.clampTopics(requested.size());
        List<Warning> warnings = new ArrayList<>(guard.clampWarnings("topics", requested.size(), cap));
        List<String> watched = requested.subList(0, cap);
        List<String> notReached = new ArrayList<>(requested.subList(cap, requested.size()));

        Set<String> existing;
        try {
            existing = new HashSet<>(kafka.listTopics());
        } catch (Exception e) {
            throw new McpToolException(McpErrorCode.DEPENDENCY_UNAVAILABLE,
                    "the topic list could not be read, so no reading was taken: " + rootMessage(e));
        }

        List<Change> changes = new ArrayList<>();
        List<TopicObservation> observations = new ArrayList<>();
        List<String> blindBeforeSince = new ArrayList<>();
        long coveredFrom = Long.MIN_VALUE;
        for (String topic : watched) {
            TopicReading reading = read(topic, existing.contains(topic), now, warnings);
            List<TopicReading> series = append(topic, reading);
            long first = series.getFirst().atMs();
            coveredFrom = Math.max(coveredFrom, first);
            if (first > sinceMs) blindBeforeSince.add(topic);
            observations.add(new TopicObservation(topic, Instant.ofEpochMilli(first).toString(), series.size()));
            for (int i = 1; i < series.size(); i++) {
                if (series.get(i).atMs() > sinceMs) diff(topic, series.get(i - 1), series.get(i), changes);
            }
        }

        if (!blindBeforeSince.isEmpty()) {
            warnings.add(Warning.warn("NOT_OBSERVED_BEFORE", ("%s not watched by this server since the instant "
                    + "asked; a change before their first reading cannot be seen").formatted(blindBeforeSince)));
        }
        boolean truncated = changes.size() > MAX_CHANGES;
        if (truncated) {
            warnings.add(Warning.warn("CHANGES_TRUNCATED", "%d changes observed, the oldest %d are returned"
                    .formatted(changes.size(), MAX_CHANGES)));
        }
        List<Change> returned = truncated ? List.copyOf(changes.subList(0, MAX_CHANGES)) : List.copyOf(changes);
        StopReason stop = !notReached.isEmpty() ? StopReason.TOPIC_LIMIT
                : !blindBeforeSince.isEmpty() ? StopReason.PARTIAL_FAILURE
                : truncated ? StopReason.RECORD_LIMIT : StopReason.EXHAUSTED;
        Coverage coverage = new Coverage(requested.size(), watched.size(), notReached, 0,
                System.currentTimeMillis() - startedAt, stop,
                Instant.ofEpochMilli(Math.max(coveredFrom, sinceMs)), Instant.ofEpochMilli(now), null);
        return new ToolResult<>(new RecentChanges(Instant.ofEpochMilli(sinceMs).toString(), returned, observations),
                coverage, warnings, truncated);
    }

    private TopicReading read(String topic, boolean exists, long now, List<Warning> warnings) {
        if (!exists) return new TopicReading(now, false, null, null, null);
        Integer partitions = null;
        try {
            var health = kafka.describePartitionHealth(List.of(topic)).get(topic);
            if (health != null) partitions = health.size();
        } catch (Exception e) {
            warnings.add(Warning.warn("PARTITIONS_UNREAD", "%s: partitions could not be read".formatted(topic)));
        }
        Map<String, String> config = kafka.getTopicConfigs(topic);
        if (config.isEmpty()) {
            config = null;
            warnings.add(Warning.warn("TOPIC_CONFIG_UNREAD", "%s: configuration could not be read".formatted(topic)));
        }
        Map<String, GroupReading> groups = null;
        try {
            TopicConsumers consumers = kafka.getTopicConsumers(topic, guard.clampGroups(null));
            if (consumers.available() && !consumers.truncated()) {
                groups = new LinkedHashMap<>();
                for (ConsumerGroupLag group : consumers.groups()) {
                    if (group.error() != null || !inGroupScope(group.groupId())) continue;
                    Map<Integer, Long> committed = new LinkedHashMap<>();
                    Set<String> members = new TreeSet<>();
                    for (PartitionLag p : group.partitions()) {
                        if (p.committedOffset() != null) committed.put(p.partition(), p.committedOffset());
                        if (p.memberId() != null) members.add(p.memberId());
                    }
                    groups.put(group.groupId(), new GroupReading(committed, group.membersKnown() ? members : null));
                }
            } else {
                warnings.add(Warning.warn("GROUPS_UNREAD", "%s: consumer groups unavailable or beyond the cap".formatted(topic)));
            }
        } catch (Exception e) {
            warnings.add(Warning.warn("GROUPS_UNREAD", "%s: consumer groups could not be read".formatted(topic)));
        }
        return new TopicReading(now, true, partitions, config, groups);
    }

    private List<TopicReading> append(String topic, TopicReading reading) {
        if (readings.size() >= MAX_TOPICS_HELD && !readings.containsKey(topic)) readings.clear();
        return readings.compute(topic, (k, held) -> {
            List<TopicReading> next = new ArrayList<>();
            if (held != null) {
                held.stream().filter(r -> reading.atMs() - r.atMs() <= READING_TTL_MS && r.atMs() <= reading.atMs())
                        .forEach(next::add);
            }
            next.add(reading);
            while (next.size() > MAX_READINGS_PER_TOPIC) next.remove(1); // keep the first: it is the watch start
            return List.copyOf(next);
        });
    }

    private void diff(String topic, TopicReading before, TopicReading after, List<Change> out) {
        String from = Instant.ofEpochMilli(before.atMs()).toString();
        String to = Instant.ofEpochMilli(after.atMs()).toString();
        if (before.exists() != after.exists()) {
            out.add(new Change(topic, after.exists() ? "TOPIC_CREATED" : "TOPIC_DELETED", topic, null, null, from, to));
            return;
        }
        if (!after.exists()) return;
        if (before.partitions() != null && after.partitions() != null && !before.partitions().equals(after.partitions())) {
            out.add(new Change(topic, "PARTITIONS_CHANGED", topic, String.valueOf(before.partitions()),
                    String.valueOf(after.partitions()), from, to));
        }
        if (before.config() != null && after.config() != null) {
            Set<String> keys = new TreeSet<>(before.config().keySet());
            keys.addAll(after.config().keySet());
            for (String key : keys) {
                String a = before.config().get(key);
                String b = after.config().get(key);
                if (!Objects.equals(a, b)) {
                    out.add(new Change(topic, "CONFIG_CHANGED", key, scrub(a), scrub(b), from, to));
                }
            }
        }
        if (before.groups() != null && after.groups() != null) {
            Set<String> ids = new TreeSet<>(before.groups().keySet());
            ids.addAll(after.groups().keySet());
            for (String id : ids) {
                GroupReading a = before.groups().get(id);
                GroupReading b = after.groups().get(id);
                if (a == null) {
                    out.add(new Change(topic, "GROUP_APPEARED", id, null, null, from, to));
                } else if (b == null) {
                    out.add(new Change(topic, "GROUP_DISAPPEARED", id, null, null, from, to));
                } else {
                    diffGroup(topic, id, a, b, from, to, out);
                }
            }
        }
    }

    private static void diffGroup(String topic, String id, GroupReading a, GroupReading b, String from, String to,
                                  List<Change> out) {
        for (var entry : b.committed().entrySet()) {
            Long previous = a.committed().get(entry.getKey());
            if (previous != null && entry.getValue() < previous) {
                out.add(new Change(topic, "OFFSETS_MOVED_BACK", id + "[" + entry.getKey() + "]",
                        String.valueOf(previous), String.valueOf(entry.getValue()), from, to));
            }
        }
        if (a.members() != null && b.members() != null) {
            Set<String> joined = new TreeSet<>(b.members());
            joined.removeAll(a.members());
            Set<String> left = new TreeSet<>(a.members());
            left.removeAll(b.members());
            if (!joined.isEmpty()) {
                out.add(new Change(topic, "MEMBERS_JOINED", id, String.valueOf(a.members().size()),
                        String.valueOf(b.members().size()), from, to));
            }
            if (!left.isEmpty()) {
                out.add(new Change(topic, "MEMBERS_LEFT", id, String.valueOf(a.members().size()),
                        String.valueOf(b.members().size()), from, to));
            }
        }
    }

    private String scrub(String value) {
        return value == null ? null : guard.dlp().scrub(value);
    }

    private boolean inGroupScope(String group) {
        try {
            guard.checkGroupScope(List.of(group));
            return true;
        } catch (McpToolException e) {
            return false;
        }
    }

    private static long parseInstant(String since) {
        if (since == null || since.isBlank()) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                    "since is required (ISO-8601, e.g. 2026-12-04T08:15:00Z)");
        }
        try {
            return Instant.parse(since.trim()).toEpochMilli();
        } catch (DateTimeParseException e) {
            try {
                return OffsetDateTime.parse(since.trim()).toInstant().toEpochMilli();
            } catch (DateTimeParseException again) {
                throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                        "since is not an ISO-8601 instant: " + since);
            }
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
