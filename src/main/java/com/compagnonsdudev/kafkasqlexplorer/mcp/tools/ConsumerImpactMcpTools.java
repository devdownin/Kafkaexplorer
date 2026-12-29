// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Coverage;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Measured;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.StopReason;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.ToolResult;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Warning;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpErrorCode;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpGuard;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpToolException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.ToolGuard;
import com.compagnonsdudev.kafkasqlexplorer.mcp.observability.ToolCategory;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import com.jayway.jsonpath.Configuration;
import com.jayway.jsonpath.InvalidPathException;
import com.jayway.jsonpath.JsonPath;
import com.jayway.jsonpath.Option;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.ai.mcp.annotation.McpTool;
import org.springframework.ai.mcp.annotation.McpToolParam;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.LongSupplier;

/**
 * Business impact of a consumer's backlog: will it catch up, how many business objects wait, did
 * an action make it move again.
 *
 * <p>Specified by the agent's {@code EXPLORER-OUTILS-PROPOSES.md} (points 1 to 3). All three read
 * the group through {@link ConsumerLagMcpTools} — one definition of "committed" and "end" — and
 * the two that need the past read it from {@link OffsetHistoryStore}, which every complete reading
 * of any of the three feeds. Kafka keeps no history of committed offsets, so a rate or a progress
 * is measured between two of this server's own readings or not at all: a first call answers
 * "not measured" with that reason, never a zero.
 */
public class ConsumerImpactMcpTools implements ReadOnlyMcpTools {

    /** Longer than the widest window, so a 120-minute estimate can find its start. */
    static final long HISTORY_TTL_MS = Duration.ofHours(3).toMillis();
    /** Below this span, a commit cadence of a few seconds makes a rate noise rather than a measure. */
    static final long MIN_SPAN_MS = 5_000L;
    /**
     * How far before {@code since} a reference reading may be. Commits between it and {@code since}
     * are counted as progress, so a wide tolerance would credit an action with what the group did
     * before it.
     */
    static final long MAX_BASELINE_AGE_MS = Duration.ofMinutes(15).toMillis();
    static final int DEFAULT_WINDOW_MINUTES = 15;
    static final int MAX_WINDOW_MINUTES = 120;
    static final int DEFAULT_KEY_SCAN = 10_000;
    /** The server's own ceiling: the records are counted, not returned, so the row cap does not apply. */
    static final int MAX_KEY_SCAN = 50_000;
    static final int MAX_SAMPLE_KEYS = 10;
    /** Tolerated clock skew between the caller's {@code since} and this server's clock. */
    private static final long FUTURE_SKEW_MS = 5_000L;

    private static final Configuration JSON_PATH = Configuration.defaultConfiguration()
            .addOptions(Option.SUPPRESS_EXCEPTIONS);

    private final KafkaAdminService kafka;
    private final ConsumerLagMcpTools lag;
    private final ToolGuard guard;
    private final OffsetHistoryStore history;
    private final LongSupplier clock;

    public ConsumerImpactMcpTools(KafkaAdminService kafka, ConsumerLagMcpTools lag, ToolGuard guard,
                                  OffsetHistoryStore history) {
        this(kafka, lag, guard, history, System::currentTimeMillis);
    }

    ConsumerImpactMcpTools(KafkaAdminService kafka, ConsumerLagMcpTools lag, ToolGuard guard,
                           OffsetHistoryStore history, LongSupplier clock) {
        this.kafka = kafka;
        this.lag = lag;
        this.guard = guard;
        this.history = history;
        this.clock = clock;
    }

    @Override
    public ToolCategory category() {
        return ToolCategory.DIAGNOSTIC;
    }

    // ---------------------------------------------------------------- kex_catch_up_estimate

    public record CatchUpEstimate(
            String topic,
            String groupId,
            String groupState,
            Measured<Long> backlogRecords,
            Measured<Double> productionRate,
            Measured<Double> consumptionRate,
            Measured<String> estimatedCatchUpAt,
            Measured<Long> estimatedCatchUpSeconds,
            String verdict,
            String explanation,
            Measured<String> windowStart,
            String windowEnd,
            int windowMinutes,
            List<Integer> partitionsUnmeasured) {
    }

    @McpTool(name = "kex_catch_up_estimate", generateOutputSchema = true,
            annotations = @McpTool.McpAnnotations(readOnlyHint = true, destructiveHint = false,
                    idempotentHint = true,
                    openWorldHint = true),
            description = """
            Will a consumer group's backlog be absorbed, and when — at the current rates.

            Rates are offset deltas between this server's own readings: productionRate from the end
            offsets, consumptionRate from the committed offsets, both over the same window (the
            earliest complete reading of the group within `windowMinutes`, default 15, at most 120).
            Every complete call keeps a reading, so the FIRST call usually answers NOT_ESTIMABLE
            with that reason: call again after a minute or more.

            Read `verdict`:
              CAUGHT_UP        the measured backlog is zero
              CATCHING_UP      consumption exceeds production; estimatedCatchUpAt is set
              NOT_CATCHING_UP  consumption does not exceed production (a stopped group measures 0)
              NOT_ESTIMABLE    a partition without commit, an unreadable group, an offset that moved
                               backwards, or no earlier reading in the window — see each reason

            This is a projection that assumes both rates stay constant, not a promise. Offsets are
            not application throughput: transactional markers and compaction count as records.""")
    public ToolResult<CatchUpEstimate> catchUpEstimate(
            @McpToolParam(description = "The consumed topic") String topic,
            @McpToolParam(description = "The consumer group") String groupId,
            @McpToolParam(required = false, description = "Rate window in minutes, 1 to 120. Default 15.")
            Integer windowMinutes) {
        long startedAt = System.currentTimeMillis();
        int window = windowMinutes == null ? DEFAULT_WINDOW_MINUTES
                : Math.max(1, Math.min(windowMinutes, MAX_WINDOW_MINUTES));
        Observation o = observe(topic, groupId);
        List<Warning> warnings = o.warnings();
        if (windowMinutes != null && window != windowMinutes) {
            warnings.add(Warning.info("WINDOW_CLAMPED",
                    "windowMinutes was clamped from %d to %d".formatted(windowMinutes, window)));
        }

        Measured<Long> backlog = o.complete() ? Measured.of(o.backlog()) : Measured.unmeasured(o.incompleteReason());
        String unestimable = o.complete() ? null : o.incompleteReason();
        OffsetHistoryStore.Reading baseline = null;
        if (unestimable == null) {
            long from = o.atMs() - window * 60_000L;
            baseline = o.before().stream()
                    .filter(r -> r.atMs() >= from && o.atMs() - r.atMs() >= MIN_SPAN_MS)
                    .filter(r -> r.endOffsets().keySet().equals(o.ends().keySet()))
                    .findFirst().orElse(null);
            if (baseline == null) {
                unestimable = o.before().stream().anyMatch(r -> r.atMs() >= from)
                        ? "the only earlier reading of this group in the window is under %d s old or covers other partitions; call again later"
                                .formatted(MIN_SPAN_MS / 1000)
                        : ("no earlier complete reading of this group within the last %d minute(s); "
                                + "this call's reading is kept, so a later call can measure the rates")
                                .formatted(window);
            }
        }

        Measured<Double> production;
        Measured<Double> consumption;
        if (baseline == null) {
            production = Measured.unmeasured(unestimable);
            consumption = Measured.unmeasured(unestimable);
        } else {
            long span = o.atMs() - baseline.atMs();
            long produced = delta(o.ends(), baseline.endOffsets());
            long consumed = delta(o.commits(), baseline.committedOffsets());
            if (produced < 0 || consumed < 0) {
                unestimable = "an offset moved backwards since the reference reading (an offset reset "
                        + "or a recreated topic), so no rate can be drawn from it";
                production = Measured.unmeasured(unestimable);
                consumption = Measured.unmeasured(unestimable);
                warnings.add(Warning.warn("OFFSET_MOVED_BACK", unestimable));
            } else {
                production = Measured.of(1000.0 * produced / span);
                consumption = Measured.of(1000.0 * consumed / span);
                if (span < window * 60_000L / 2) {
                    warnings.add(Warning.info("WINDOW_SHORTER", ("the rates cover %d s, less than half "
                            + "the %d minute(s) asked: no earlier reading was held").formatted(span / 1000, window)));
                }
            }
        }

        String verdict;
        String explanation;
        Measured<String> catchUpAt;
        Measured<Long> catchUpSeconds;
        if (backlog.measured() && backlog.value() <= 0) {
            verdict = "CAUGHT_UP";
            explanation = "the group has committed at the end of every partition";
            catchUpAt = Measured.unmeasured("nothing to catch up: the backlog is zero");
            catchUpSeconds = Measured.unmeasured("nothing to catch up: the backlog is zero");
        } else if (!production.measured()) {
            verdict = "NOT_ESTIMABLE";
            explanation = unestimable;
            catchUpAt = Measured.unmeasured(unestimable);
            catchUpSeconds = Measured.unmeasured(unestimable);
        } else if (consumption.value() <= production.value()) {
            verdict = "NOT_CATCHING_UP";
            String why = "consumption (%.2f msg/s) does not exceed production (%.2f msg/s)"
                    .formatted(consumption.value(), production.value());
            explanation = why + "; the backlog of %d will not shrink at these rates".formatted(backlog.value());
            catchUpAt = Measured.unmeasured(why);
            catchUpSeconds = Measured.unmeasured(why);
        } else {
            verdict = "CATCHING_UP";
            long seconds = (long) Math.ceil(backlog.value() / (consumption.value() - production.value()));
            catchUpSeconds = Measured.of(seconds);
            catchUpAt = Measured.of(Instant.ofEpochMilli(o.atMs()).plusSeconds(seconds).toString());
            explanation = ("at a net %.2f msg/s the backlog of %d is absorbed in about %d s, if both "
                    + "rates hold").formatted(consumption.value() - production.value(), backlog.value(), seconds);
        }

        CatchUpEstimate data = new CatchUpEstimate(o.topic(), o.groupId(), o.groupState(), backlog,
                production, consumption, catchUpAt, catchUpSeconds, verdict, explanation,
                baseline == null ? Measured.unmeasured(unestimable == null ? "no reference reading" : unestimable)
                        : Measured.of(Instant.ofEpochMilli(baseline.atMs()).toString()),
                Instant.ofEpochMilli(o.atMs()).toString(), window, o.unmeasuredPartitions());
        return new ToolResult<>(data, o.coverage(0, startedAt,
                baseline == null ? null : Instant.ofEpochMilli(baseline.atMs())), warnings, false);
    }

    // ------------------------------------------------------------ kex_pending_business_keys

    public record PendingBusinessKeys(
            String topic,
            String groupId,
            String keyField,
            Measured<Long> pendingRecords,
            long recordsRead,
            Measured<Long> distinctKeys,
            long keysUnreadable,
            Measured<String> oldestPendingAt,
            List<String> sampleKeys,
            boolean exhaustive,
            List<Integer> partitionsUnmeasured) {
    }

    @McpTool(name = "kex_pending_business_keys", generateOutputSchema = true,
            annotations = @McpTool.McpAnnotations(readOnlyHint = true, destructiveHint = false,
                    idempotentHint = true,
                    openWorldHint = true),
            description = """
            How many business objects wait for a consumer group, not how many messages.

            Reads the not-yet-consumed range — each partition from the group's committed offset to
            the end offset of the same reading — and counts the distinct values of `keyField` (a
            JSONPath such as `$.orderId`, or a dotted path; the Kafka record key when omitted). JSON
            payloads only: a record whose field is missing or unparsable counts in keysUnreadable.

            `distinctKeys` counts what was READ. When `exhaustive` is false (the range exceeded
            maxRecords, or the read budget ran out) it is a MINIMUM — "at least N" — and is never
            extrapolated to the whole range. A partition without commit has no defined range: it is
            named in partitionsUnmeasured and its records are not counted. sampleKeys are masked like
            every other value this server returns; they may still be personal data.""")
    public ToolResult<PendingBusinessKeys> pendingBusinessKeys(
            @McpToolParam(description = "The consumed topic") String topic,
            @McpToolParam(description = "The consumer group whose committed offsets start the range") String groupId,
            @McpToolParam(required = false, description = "JSONPath ($.orderId) or dotted path of the business key. Default: the Kafka key.")
            String keyField,
            @McpToolParam(required = false, description = "Read budget in records. Default 10000, clamped by the server.")
            Integer maxRecords) {
        long startedAt = System.currentTimeMillis();
        JsonPath path = compile(keyField);
        int requested = maxRecords == null ? DEFAULT_KEY_SCAN : maxRecords;
        int cap = Math.max(1, Math.min(requested, MAX_KEY_SCAN));
        Observation o = observe(topic, groupId);
        List<Warning> warnings = o.warnings();
        warnings.addAll(guard.clampWarnings("maxRecords", requested, cap));

        Measured<Long> pending = o.complete() ? Measured.of(Math.max(0L, o.backlog()))
                : Measured.unmeasured(o.incompleteReason());
        KafkaAdminService.RecordScan scan;
        if (o.group() == null || o.commits().isEmpty()) {
            scan = new KafkaAdminService.RecordScan(List.of(), false);
        } else {
            try {
                scan = kafka.scanOffsetRanges(o.topic(), o.commits(), o.ends(), cap);
            } catch (RuntimeException e) {
                throw new McpToolException(McpErrorCode.DEPENDENCY_UNAVAILABLE,
                        "the pending range of %s could not be read: %s".formatted(o.topic(), rootMessage(e)));
            }
        }

        Set<String> distinct = new HashSet<>();
        Set<String> samples = new LinkedHashSet<>();
        long unreadable = 0;
        Long oldest = null;
        Set<Integer> partitionsSeen = new HashSet<>();
        for (ConsumerRecord<String, String> record : scan.records()) {
            partitionsSeen.add(record.partition());
            if (record.timestamp() >= 0 && (oldest == null || record.timestamp() < oldest)) {
                oldest = record.timestamp();
            }
            String key = path == null ? record.key() : extract(path, record.value());
            if (key == null) {
                unreadable++;
                continue;
            }
            if (distinct.add(key) && samples.size() < MAX_SAMPLE_KEYS) {
                samples.add(guard.dlp().scrub(key));
            }
        }
        long read = scan.records().size();
        boolean exhaustive = o.complete() && scan.complete();

        Measured<Long> distinctKeys;
        if (read == 0) {
            distinctKeys = exhaustive ? Measured.of(0L)
                    : Measured.unmeasured(o.complete() ? "no record of the pending range could be read"
                            : o.incompleteReason());
        } else if (distinct.isEmpty()) {
            distinctKeys = Measured.unmeasured(("the key %s was missing or unreadable in every one of the "
                    + "%d record(s) read").formatted(keyLabel(keyField), read));
        } else {
            distinctKeys = Measured.of((long) distinct.size());
        }

        Set<Integer> backlogged = new HashSet<>();
        o.commits().forEach((p, committed) -> {
            if (o.ends().getOrDefault(p, committed) > committed) backlogged.add(p);
        });
        Measured<String> oldestPendingAt;
        if (!o.complete()) {
            oldestPendingAt = Measured.unmeasured(o.incompleteReason());
        } else if (backlogged.isEmpty()) {
            oldestPendingAt = Measured.unmeasured("nothing is pending, so there is no oldest pending record");
        } else if (oldest == null || !partitionsSeen.containsAll(backlogged)) {
            oldestPendingAt = Measured.unmeasured("the first pending record of every backlogged partition "
                    + "could not be read (compacted, aged out, or the read budget ran out first)");
        } else {
            oldestPendingAt = Measured.of(Instant.ofEpochMilli(oldest).toString());
        }

        StopReason stop = !o.complete() ? o.stopReason()
                : scan.complete() ? StopReason.EXHAUSTED
                : read >= cap ? StopReason.RECORD_LIMIT : StopReason.TIME_BUDGET;
        if (!exhaustive && distinctKeys.measured()) {
            warnings.add(Warning.warn("AT_LEAST", ("%d distinct key(s) in the %d record(s) read: a minimum, "
                    + "not the count for the whole pending range").formatted(distinctKeys.value(), read)));
        }
        if (unreadable > 0 && distinctKeys.measured()) {
            warnings.add(Warning.info("KEYS_UNREADABLE", "%d record(s) had no readable %s"
                    .formatted(unreadable, keyLabel(keyField))));
        }

        PendingBusinessKeys data = new PendingBusinessKeys(o.topic(), o.groupId(),
                keyField == null || keyField.isBlank() ? null : keyField.trim(), pending, read,
                distinctKeys, unreadable, oldestPendingAt, List.copyOf(samples), exhaustive,
                o.unmeasuredPartitions());
        Coverage coverage = new Coverage(1, 1, List.of(), read, System.currentTimeMillis() - startedAt,
                stop, null, null, null);
        return new ToolResult<>(data, coverage, warnings,
                stop == StopReason.RECORD_LIMIT || stop == StopReason.TIME_BUDGET);
    }

    // --------------------------------------------------------------- kex_consumer_progress

    public record ConsumerProgress(
            String topic,
            String groupId,
            String groupState,
            String since,
            Measured<String> baselineAt,
            Measured<Boolean> advanced,
            Measured<Long> recordsConsumedSince,
            int partitionsAdvanced,
            int partitionsStalled,
            int partitionsIdle,
            List<Integer> partitionsUnmeasured,
            Measured<Long> lagNow,
            String verdict,
            String explanation) {
    }

    @McpTool(name = "kex_consumer_progress", generateOutputSchema = true,
            annotations = @McpTool.McpAnnotations(readOnlyHint = true, destructiveHint = false,
                    idempotentHint = true,
                    openWorldHint = true),
            description = """
            Have a group's committed offsets advanced since an instant — typically the moment an
            action such as a consumer restart was executed.

            The reference is the last complete reading of the group this server took at or before
            `since`, at most 15 minutes earlier. Commits made between that reading and `since` are
            counted too, so call this tool (or kex_catch_up_estimate) just BEFORE acting: its reading
            becomes the reference, seconds old. Without one, `advanced` is NOT measured — never false.

            Per partition: advanced (committed further), stalled (no new commit while records wait),
            idle (no new commit and nothing to consume — not a failure). Read `verdict`:
              PROGRESSING  at least one partition advanced
              IDLE         nothing advanced because nothing was waiting
              STALLED      nothing advanced while records wait
              UNKNOWN      no usable reference, or a partition could not be compared

            A commit proves the group moved its position, not that the records were processed
            correctly downstream.""")
    public ToolResult<ConsumerProgress> consumerProgress(
            @McpToolParam(description = "The consumed topic") String topic,
            @McpToolParam(description = "The consumer group") String groupId,
            @McpToolParam(description = "Reference instant, ISO-8601 (2026-12-04T08:15:00Z)") String since) {
        long startedAt = System.currentTimeMillis();
        long sinceMs = parseInstant(since);
        Observation o = observe(topic, groupId);
        if (sinceMs > o.atMs() + FUTURE_SKEW_MS) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                    "since (%s) is in the future of this server's clock".formatted(since));
        }
        List<Warning> warnings = o.warnings();

        String unknown = o.complete() ? null : o.incompleteReason();
        OffsetHistoryStore.Reading baseline = null;
        if (unknown == null) {
            baseline = o.before().stream()
                    .filter(r -> r.atMs() <= sinceMs)
                    .reduce((first, second) -> second).orElse(null);
            if (baseline == null) {
                unknown = o.before().isEmpty()
                        ? "no reference reading: this server holds no earlier complete reading of the group "
                                + "(call this tool before acting to leave one)"
                        : "no reference reading: every reading held was taken after since";
                baseline = null;
            } else if (sinceMs - baseline.atMs() > MAX_BASELINE_AGE_MS) {
                unknown = ("no reference reading close enough: the last one before since is %d min older, "
                        + "beyond the %d-minute limit — progress made before the action would be counted as its effect")
                        .formatted((sinceMs - baseline.atMs()) / 60_000, MAX_BASELINE_AGE_MS / 60_000);
                baseline = null;
            }
        }

        int advanced = 0;
        int stalled = 0;
        int idle = 0;
        long consumed = 0;
        List<Integer> uncompared = new ArrayList<>(o.unmeasuredPartitions());
        if (baseline != null) {
            if (sinceMs - baseline.atMs() > 60_000) {
                warnings.add(Warning.info("BASELINE_BEFORE_SINCE", ("the reference reading precedes since by "
                        + "%d s; commits made in between are counted as progress").formatted((sinceMs - baseline.atMs()) / 1000)));
            }
            for (var entry : o.commits().entrySet()) {
                int partition = entry.getKey();
                Long before = baseline.committedOffsets().get(partition);
                long now = entry.getValue();
                if (before == null) {
                    uncompared.add(partition);
                } else if (now < before) {
                    uncompared.add(partition);
                    warnings.add(Warning.warn("OFFSET_MOVED_BACK", ("partition %d: the committed offset went "
                            + "from %d back to %d (an offset reset); it cannot count as progress or as a stall")
                            .formatted(partition, before, now)));
                } else if (now > before) {
                    advanced++;
                    consumed += now - before;
                } else if (o.ends().get(partition) - now > 0) {
                    stalled++;
                } else {
                    idle++;
                }
            }
        }

        Measured<Boolean> advancedValue;
        Measured<Long> consumedSince;
        String verdict;
        String explanation;
        if (baseline == null) {
            advancedValue = Measured.unmeasured(unknown);
            consumedSince = Measured.unmeasured(unknown);
            verdict = "UNKNOWN";
            explanation = unknown;
        } else {
            String uncomparedReason = "partition(s) %s could not be compared with the reference reading"
                    .formatted(uncompared);
            advancedValue = advanced > 0 ? Measured.of(true)
                    : uncompared.isEmpty() ? Measured.of(false) : Measured.unmeasured(uncomparedReason);
            consumedSince = uncompared.isEmpty() ? Measured.of(consumed) : Measured.unmeasured(uncomparedReason);
            if (advanced > 0) {
                verdict = "PROGRESSING";
                explanation = "%d partition(s) committed %s record(s) further since the reference reading"
                        .formatted(advanced, uncompared.isEmpty() ? String.valueOf(consumed) : "at least " + consumed);
            } else if (stalled > 0) {
                verdict = "STALLED";
                explanation = "no partition advanced while %d partition(s) have records waiting".formatted(stalled);
            } else if (!uncompared.isEmpty()) {
                verdict = "UNKNOWN";
                explanation = uncomparedReason;
            } else {
                verdict = "IDLE";
                explanation = "no partition advanced, and none had anything to consume";
            }
        }

        ConsumerProgress data = new ConsumerProgress(o.topic(), o.groupId(), o.groupState(),
                Instant.ofEpochMilli(sinceMs).toString(),
                baseline == null ? Measured.unmeasured(unknown)
                        : Measured.of(Instant.ofEpochMilli(baseline.atMs()).toString()),
                advancedValue, consumedSince, advanced, stalled, idle, List.copyOf(uncompared),
                o.complete() ? Measured.of(o.backlog()) : Measured.unmeasured(o.incompleteReason()),
                verdict, explanation);
        Coverage coverage = o.coverage(0, startedAt,
                baseline == null ? null : Instant.ofEpochMilli(baseline.atMs()));
        if (baseline != null && !uncompared.isEmpty() && coverage.stopReason() == StopReason.EXHAUSTED) {
            coverage = new Coverage(1, 1, List.of(), 0, coverage.elapsedMs(), StopReason.PARTIAL_FAILURE,
                    coverage.windowStart(), coverage.windowEnd(), null);
        }
        return new ToolResult<>(data, coverage, warnings, false);
    }

    // ------------------------------------------------------------------------- reading

    /**
     * One reading of the group, with the history held before it.
     *
     * @param complete every partition carries a committed offset and the lag read was whole — the
     *                 only kind of reading that is kept, and the only one a rate may be drawn from
     */
    private record Observation(String topic, String groupId, String groupState, LagView.GroupLag group,
                               long atMs, Map<Integer, Long> ends, Map<Integer, Long> commits,
                               List<Integer> unmeasuredPartitions, boolean complete, String incompleteReason,
                               StopReason lagStop, List<OffsetHistoryStore.Reading> before,
                               List<Warning> warnings) {

        long backlog() {
            return commits.entrySet().stream()
                    .mapToLong(e -> ends.get(e.getKey()) - e.getValue()).sum();
        }

        StopReason stopReason() {
            return complete ? StopReason.EXHAUSTED
                    : lagStop != StopReason.EXHAUSTED ? lagStop : StopReason.PARTIAL_FAILURE;
        }

        Coverage coverage(long records, long startedAt, Instant windowStart) {
            return new Coverage(1, 1, List.of(), records, System.currentTimeMillis() - startedAt,
                    stopReason(), windowStart, windowStart == null ? null : Instant.ofEpochMilli(atMs), null);
        }
    }

    private Observation observe(String topic, String groupId) {
        // Before any read: a scope check that runs afterwards has already disclosed what it refused.
        guard.checkTopicScope(topic);
        if (topic == null || topic.isBlank()) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION, "a topic is required");
        }
        if (groupId == null || groupId.isBlank()) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                    "a consumer group is required");
        }
        guard.checkGroupScope(List.of(groupId.trim()));
        String t = topic.trim();
        String g = groupId.trim();
        ToolResult<LagView.TopicLag> result = lag.consumerLag(t, g, false, true, null);
        long now = clock.getAsLong();
        LagView.GroupLag group = result.data().groups().stream()
                .filter(item -> item.groupId().equals(g)).findFirst().orElse(null);
        List<Warning> warnings = new ArrayList<>(result.warnings());

        Map<Integer, Long> ends = new LinkedHashMap<>();
        Map<Integer, Long> commits = new LinkedHashMap<>();
        List<Integer> unmeasured = new ArrayList<>();
        if (group != null) {
            for (LagView.PartitionStanding p : group.partitions()) {
                ends.put(p.partition(), p.endOffset());
                if (p.committedOffset().measured()) commits.put(p.partition(), p.committedOffset().value());
                else unmeasured.add(p.partition());
            }
        }
        String reason = null;
        if (group == null) {
            reason = "the group holds no committed offset on this topic among the groups examined";
        } else if (group.error() != null) {
            reason = "the group's offsets could not be read";
        } else if (group.partitions().isEmpty()) {
            reason = "the group reported no partition of this topic";
        } else if (!unmeasured.isEmpty()) {
            reason = "partition(s) %s have no committed offset, so their backlog is unknown".formatted(unmeasured);
            warnings.add(Warning.warn("PARTITIONS_UNMEASURED", reason));
        } else if (!result.coverage().complete() || result.truncated()) {
            reason = "the lag read was incomplete";
        }
        boolean complete = reason == null;

        List<OffsetHistoryStore.Reading> before = List.of();
        if (complete) {
            try {
                before = history.append(t + "\u0000" + g, new OffsetHistoryStore.Reading(now, ends, commits),
                        HISTORY_TTL_MS);
            } catch (IOException e) {
                warnings.add(Warning.warn("OFFSET_HISTORY_UNAVAILABLE",
                        "the offset history could not be stored or read: " + e.getMessage()));
            }
        }
        return new Observation(t, g, group == null ? null : group.state(), group, now, ends, commits,
                List.copyOf(unmeasured), complete, reason, result.coverage().stopReason(), before, warnings);
    }

    // ------------------------------------------------------------------------- helpers

    private static long delta(Map<Integer, Long> now, Map<Integer, Long> then) {
        long sum = 0;
        for (var entry : now.entrySet()) {
            long step = entry.getValue() - then.get(entry.getKey());
            if (step < 0) return -1;
            sum += step;
        }
        return sum;
    }

    private static JsonPath compile(String keyField) {
        if (keyField == null || keyField.isBlank()) return null;
        String expression = keyField.trim();
        if (!expression.startsWith("$")) expression = "$." + expression;
        try {
            JsonPath path = JsonPath.compile(expression);
            if (!path.isDefinite()) {
                throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                        "keyField must name one value per record, not a set: " + keyField);
            }
            return path;
        } catch (InvalidPathException e) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                    "keyField is not a valid JSONPath or dotted path: " + keyField);
        }
    }

    /** The scalar at the path, or null when absent, structured or not JSON at all. */
    static String extract(JsonPath path, String value) {
        if (value == null || value.isBlank()) return null;
        try {
            Object found = JsonPath.using(JSON_PATH).parse(value).read(path);
            return found instanceof String || found instanceof Number || found instanceof Boolean
                    ? String.valueOf(found) : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static String keyLabel(String keyField) {
        return keyField == null || keyField.isBlank() ? "Kafka key" : "field " + keyField.trim();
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
