// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Coverage;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Measured;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.StopReason;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.ToolResult;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Warning;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpErrorCode;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpGuard;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpToolException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.ToolGuard;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import org.apache.kafka.common.TopicPartition;
import org.springframework.ai.mcp.annotation.McpTool;
import org.springframework.ai.mcp.annotation.McpToolParam;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Replays a bounded range of a dead-letter queue to the source its route declares — and nowhere
 * else.
 *
 * <p>Point 6 of the agent's EXPLORER-OUTILS-PROPOSES contract, and the first mutating tool of this
 * server. Its scope is the action's and nothing more: the target is not the caller's to choose but
 * the {@code explorer.mcp.dlq-routes} source of that queue, so no text a model wrote can redirect a
 * replay. A real run must present the {@code planDigest} of a simulation of the same range — the
 * human approves the simulation, and a range that changed since is refused — and an idempotency key
 * that makes a second run publish nothing already sent.
 *
 * <p>Registered only with {@code explorer.mcp.readonly=false}, like every {@link MutatingMcpTools}.
 */
public class DlqReplayMcpTools implements MutatingMcpTools {

    /** The server's ceiling on one replay, whatever the caller asks. */
    static final int MAX_REPLAY = 500;
    static final int MAX_KEY_LENGTH = 128;

    private final KafkaAdminService kafka;
    private final ToolGuard guard;
    private final McpProperties policies;
    private final ReplayLedger ledger;

    public DlqReplayMcpTools(KafkaAdminService kafka, ToolGuard guard, McpProperties policies, ReplayLedger ledger) {
        this.kafka = kafka;
        this.guard = guard;
        this.policies = policies;
        this.ledger = ledger;
    }

    public record DlqReplay(
            String queueTopic,
            String targetTopic,
            int partition,
            boolean dryRun,
            int recordsSelected,
            Measured<Integer> recordsPublished,
            int skippedAlreadyReplayed,
            Measured<Long> firstOffset,
            Measured<Long> lastOffset,
            String planDigest,
            String explanation) {
    }

    @McpTool(name = "kex_dlq_replay", generateOutputSchema = true,
            annotations = @McpTool.McpAnnotations(readOnlyHint = false, destructiveHint = true,
                    idempotentHint = true, openWorldHint = true),
            description = """
            Republish a bounded range of a dead-letter queue (.dlq / .dlt) to its declared source
            topic. WRITES to Kafka when dryRun=false.

            The target must be the source declared for this queue in explorer.mcp.dlq-routes (see
            kex_dlq_review); any other is refused. The range is one partition (required when the
            queue has several), from fromOffset (inclusive) to toOffset (exclusive) and/or capped by
            maxRecords — at least one bound is required, and the server caps a replay at 500 records.

            Two steps. 1) dryRun=true (the default) writes nothing and returns the selection and a
            planDigest. 2) dryRun=false with the same range, that planDigest and an idempotencyKey:
            refused if the range changed since the simulation; records already published under that
            key are skipped (skippedAlreadyReplayed), so a retry after a failure sends only the rest.

            Records are republished byte for byte with their headers, plus kex-replay-* headers
            (source offset, partition, key). A replay proves the records were re-sent, not that the
            consumer will now process them: verify with kex_consumer_progress or kex_dlq_review.""")
    public ToolResult<DlqReplay> replay(
            @McpToolParam(description = "The DLQ / DLT topic to replay from") String queueTopic,
            @McpToolParam(description = "The source topic declared for this queue") String targetTopic,
            @McpToolParam(required = false, description = "The DLQ partition; required when it has several") Integer partition,
            @McpToolParam(required = false, description = "First offset to replay, inclusive. Default: the earliest") Long fromOffset,
            @McpToolParam(required = false, description = "Offset to stop at, exclusive. Default: the end") Long toOffset,
            @McpToolParam(required = false, description = "Maximum records, at most 500") Integer maxRecords,
            @McpToolParam(required = false, description = "true (default) describes the replay and writes nothing") Boolean dryRun,
            @McpToolParam(required = false, description = "Required when dryRun=false; a second run with it republishes nothing already sent") String idempotencyKey,
            @McpToolParam(required = false, description = "Required when dryRun=false: the planDigest of the simulation") String planDigest) {
        long startedAt = System.currentTimeMillis();
        guard.checkTopicScope(queueTopic);
        guard.checkTopicScope(targetTopic);
        if (queueTopic == null || queueTopic.isBlank() || !TopicMcpTools.isDeadLetter(queueTopic.trim())) {
            throw refused("queueTopic must be a dead-letter topic ending in .dlq or .dlt");
        }
        String queue = queueTopic.trim();
        String declared = declaredSource(queue);
        if (targetTopic == null || !declared.equals(targetTopic.trim())) {
            throw new McpToolException(McpErrorCode.POLICY_DENIED, McpGuard.POLICY,
                    "targetTopic must be the source declared for %s in explorer.mcp.dlq-routes (%s)"
                            .formatted(queue, declared));
        }
        if (fromOffset == null && toOffset == null && maxRecords == null) {
            throw refused("bound the range: give fromOffset and toOffset, or maxRecords");
        }
        boolean simulate = dryRun == null || dryRun;
        if (!simulate) {
            if (idempotencyKey == null || idempotencyKey.isBlank() || idempotencyKey.length() > MAX_KEY_LENGTH) {
                throw refused("a real run needs an idempotencyKey of 1 to %d characters".formatted(MAX_KEY_LENGTH));
            }
            if (planDigest == null || planDigest.isBlank()) {
                throw refused("a real run needs the planDigest of a dryRun of the same range");
            }
        }

        int part = resolvePartition(queue, partition);
        KafkaAdminService.OffsetRange bounds = kafka.offsetRange(new TopicPartition(queue, part));
        if (bounds == null) {
            throw new McpToolException(McpErrorCode.DEPENDENCY_UNAVAILABLE,
                    "the offsets of %s[%d] could not be read".formatted(queue, part));
        }
        long from = Math.max(bounds.beginning(), fromOffset == null ? bounds.beginning() : fromOffset);
        long to = Math.min(bounds.end(), toOffset == null ? bounds.end() : toOffset);
        int requested = maxRecords == null ? MAX_REPLAY : maxRecords;
        int cap = Math.max(1, Math.min(requested, MAX_REPLAY));
        List<Warning> warnings = new ArrayList<>(guard.clampWarnings("maxRecords", requested, cap));
        if (fromOffset != null && fromOffset < bounds.beginning()) {
            warnings.add(Warning.warn("RANGE_TRIMMED", "offsets before %d are no longer in the queue (retention)"
                    .formatted(bounds.beginning())));
        }

        KafkaAdminService.RawScan scan;
        try {
            scan = kafka.readRawRange(queue, part, from, to, cap);
        } catch (RuntimeException e) {
            throw new McpToolException(McpErrorCode.DEPENDENCY_UNAVAILABLE,
                    "the range of %s[%d] could not be read".formatted(queue, part));
        }
        List<KafkaAdminService.RawRecord> selected = scan.records();
        boolean cappedByCount = selected.size() >= cap;
        if (!scan.complete() && !cappedByCount) {
            if (!simulate) {
                throw new McpToolException(McpErrorCode.DEPENDENCY_UNAVAILABLE,
                        "the range could not be read to its end in the time budget; nothing was published");
            }
            warnings.add(Warning.warn("RANGE_INCOMPLETE", "the range was not read to its end; the selection is partial"));
        }
        String digest = digest(queue, declared, part, from, to, cap, selected);
        Measured<Long> first = selected.isEmpty() ? Measured.unmeasured("the range holds no record")
                : Measured.of(selected.getFirst().offset());
        Measured<Long> last = selected.isEmpty() ? Measured.unmeasured("the range holds no record")
                : Measured.of(selected.getLast().offset());

        if (simulate) {
            DlqReplay data = new DlqReplay(queue, declared, part, true, selected.size(), Measured.of(0), 0,
                    first, last, digest, ("simulation: %d record(s) of %s[%d] would be republished to %s; "
                    + "nothing was written").formatted(selected.size(), queue, part, declared));
            return new ToolResult<>(data, coverage(selected.size(), startedAt, scan.complete() || cappedByCount),
                    warnings, cappedByCount);
        }

        if (!digest.equals(planDigest.trim())) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                    "the range changed since the simulation (planDigest differs): run a new dryRun and have it approved");
        }
        ReplayLedger.Entry entry;
        try {
            entry = ledger.get(idempotencyKey);
        } catch (IOException e) {
            throw new McpToolException(McpErrorCode.DEPENDENCY_UNAVAILABLE,
                    "the replay ledger could not be read, so idempotency cannot be guaranteed; nothing was published");
        }
        if (entry != null && !entry.planDigest().equals(digest)) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                    "this idempotencyKey was already used for another plan");
        }
        Set<Long> already = entry == null ? Set.of() : entry.offsetsSent();
        List<KafkaAdminService.RawRecord> toSend = selected.stream()
                .filter(r -> !already.contains(r.offset())).toList();
        int skipped = selected.size() - toSend.size();
        List<Long> sent = toSend.isEmpty() ? List.of()
                : kafka.publishRaw(declared, toSend, Map.of(
                        "kex-replay-key", idempotencyKey.getBytes(StandardCharsets.UTF_8),
                        "kex-replay-queue", queue.getBytes(StandardCharsets.UTF_8)));
        Set<Long> recorded = new HashSet<>(already);
        recorded.addAll(sent);
        try {
            ledger.put(idempotencyKey, new ReplayLedger.Entry(digest, recorded));
        } catch (IOException e) {
            warnings.add(Warning.critical("REPLAY_LEDGER_UNWRITTEN", ("%d record(s) were published but the ledger "
                    + "could not record them: a rerun with this key would publish them again").formatted(sent.size())));
        }
        boolean partial = sent.size() < toSend.size();
        if (partial) {
            warnings.add(Warning.critical("REPLAY_PARTIAL", ("%d of %d record(s) were acknowledged; rerun with the "
                    + "same key and planDigest to send the rest").formatted(sent.size(), toSend.size())));
        }
        DlqReplay data = new DlqReplay(queue, declared, part, false, selected.size(), Measured.of(sent.size()),
                skipped, first, last, digest, "%d record(s) republished to %s, %d already sent under this key"
                        .formatted(sent.size(), declared, skipped));
        Coverage coverage = new Coverage(1, 1, List.of(), selected.size(), System.currentTimeMillis() - startedAt,
                partial ? StopReason.PARTIAL_FAILURE : StopReason.EXHAUSTED, null, null, null);
        return new ToolResult<>(data, coverage, warnings, false);
    }

    private String declaredSource(String queue) {
        List<McpProperties.DlqRoute> routes = policies.getDlqRoutes().stream()
                .filter(r -> queue.equals(r.getQueueTopic())).toList();
        if (routes.size() != 1 || routes.getFirst().getSourceTopic() == null
                || routes.getFirst().getSourceTopic().isBlank()) {
            throw new McpToolException(McpErrorCode.POLICY_DENIED, McpGuard.POLICY,
                    ("no single source is declared for %s in explorer.mcp.dlq-routes; a replay goes only to a "
                            + "declared source").formatted(queue));
        }
        String source = routes.getFirst().getSourceTopic().trim();
        guard.checkTopicScope(source);
        return source;
    }

    private int resolvePartition(String queue, Integer partition) {
        int count;
        try {
            var health = kafka.describePartitionHealth(List.of(queue)).get(queue);
            if (health == null) throw new IllegalStateException("not described");
            count = health.size();
        } catch (Exception e) {
            throw new McpToolException(McpErrorCode.DEPENDENCY_UNAVAILABLE,
                    "the partitions of %s could not be read".formatted(queue));
        }
        if (partition == null) {
            if (count != 1) throw refused("%s has %d partitions: name the one to replay".formatted(queue, count));
            return 0;
        }
        if (partition < 0 || partition >= count) {
            throw refused("partition %d does not exist on %s (%d partitions)".formatted(partition, queue, count));
        }
        return partition;
    }

    private static Coverage coverage(int records, long startedAt, boolean complete) {
        return new Coverage(1, 1, List.of(), records, System.currentTimeMillis() - startedAt,
                complete ? StopReason.EXHAUSTED : StopReason.TIME_BUDGET, null, null, null);
    }

    /** Binds the parameters and every selected record, bytes included: any change is a new plan. */
    static String digest(String queue, String target, int partition, long from, long to, int cap,
                         List<KafkaAdminService.RawRecord> records) {
        try {
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            sha.update("%s|%s|%d|%d|%d|%d".formatted(queue, target, partition, from, to, cap)
                    .getBytes(StandardCharsets.UTF_8));
            for (KafkaAdminService.RawRecord r : records) {
                sha.update(ByteBuffer.allocate(Long.BYTES).putLong(r.offset()).array());
                update(sha, r.key());
                update(sha, r.value());
                for (var h : r.headers()) {
                    update(sha, h.getKey().getBytes(StandardCharsets.UTF_8));
                    update(sha, h.getValue());
                }
            }
            return HexFormat.of().formatHex(sha.digest());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void update(MessageDigest sha, byte[] bytes) {
        sha.update(ByteBuffer.allocate(Integer.BYTES).putInt(bytes == null ? -1 : bytes.length).array());
        if (bytes != null) sha.update(bytes);
    }

    private static McpToolException refused(String message) {
        return new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION, message);
    }
}
