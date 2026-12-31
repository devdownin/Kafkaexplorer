// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.service;

import com.compagnonsdudev.kafkasqlexplorer.config.ClaudeConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.AnomalyReport;
import com.compagnonsdudev.kafkasqlexplorer.domain.ProcessMiningResult;
import com.compagnonsdudev.kafkasqlexplorer.util.LogSafe;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.List;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.function.Function;

/**
 * The learning loop: feeds a completed analysis's anomalies back into SpectraLLM's corpus, so a
 * later audit can retrieve what earlier ones found.
 *
 * <p>This is the write end of the SpectraLLM integration. Reading is {@link SpectraLlmClient} (the
 * audit question) and the corpus the audit retrieves from; this service closes the loop by writing
 * the findings <em>into that same collection</em> ({@link ClaudeConfig#getCollection()}), through
 * {@link SpectraCorpusClient}.
 *
 * <p>Three things govern whether a push happens, all in {@link #shouldPush}:
 * <ul>
 *   <li>the loop is <b>opt-in</b> ({@code claude.learning-loop-enabled}): writing into a corpus is
 *       a write into someone's data, the same posture as SpectraLLM's own ingestion and RAG;</li>
 *   <li>the provider is {@code SPECTRA}: {@code /api/ingest} is SpectraLLM's endpoint, so there is
 *       nothing to write to on any other provider;</li>
 *   <li>the run produced findings: a failed analysis (an {@code error}) or an empty anomaly list
 *       carries nothing worth learning — and feeding the model's refusals back would poison the
 *       corpus it later reads.</li>
 * </ul>
 *
 * <p>The push is <b>best-effort and asynchronous</b>: it runs off the analysis thread and never
 * throws into it, because enriching the corpus must not slow, let alone fail, the analysis the
 * operator asked for. A failure is logged and dropped — the next analysis will try again.
 */
@Service
public class AuditCorpusFeedbackService {

    private static final Logger log = LoggerFactory.getLogger(AuditCorpusFeedbackService.class);

    private final ClaudeConfig claudeConfig;
    /** How a corpus client is obtained for a push — a seam so tests can supply a fake. */
    private final Function<ClaudeConfig, SpectraCorpusClient> clientFactory;
    /** Where the push runs — a daemon single thread in production, {@code Runnable::run} in tests. */
    private final Executor executor;

    @org.springframework.beans.factory.annotation.Autowired
    public AuditCorpusFeedbackService(ClaudeConfig claudeConfig) {
        this(claudeConfig, SpectraCorpusClient::new, Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "audit-corpus-feedback");
            t.setDaemon(true);
            return t;
        }));
    }

    /** Test seam: inject the corpus-client factory and the executor (use a synchronous one in tests). */
    AuditCorpusFeedbackService(ClaudeConfig claudeConfig,
                               Function<ClaudeConfig, SpectraCorpusClient> clientFactory,
                               Executor executor) {
        this.claudeConfig = claudeConfig;
        this.clientFactory = clientFactory;
        this.executor = executor;
    }

    /**
     * Feeds this result's anomalies into the corpus, if the loop is enabled and the run produced
     * any. Returns immediately: the work is handed to {@link #executor}. Never throws.
     *
     * @param topics the topics the analysis covered, recorded in the document for provenance
     * @param mode   {@code "snapshot"} or {@code "live"} — provenance only
     */
    public void record(ProcessMiningResult result, List<String> topics, String mode) {
        if (!shouldPush(result)) {
            return;
        }
        String docName = "audit-finding-" + mode + "-" + System.currentTimeMillis() + ".md";
        String document = buildDocument(result, topics, mode);
        String collection = claudeConfig.getCollection();
        int findings = result.anomalies().size();
        try {
            executor.execute(() -> pushQuietly(docName, document, collection, findings));
        } catch (RuntimeException e) {
            // A rejected execution (executor shutting down) must not surface on the analysis thread.
            log.warn("Could not schedule corpus feedback: {}", LogSafe.text(e.getMessage()));
        }
    }

    /**
     * Whether a push should happen for this result. Package-private so the gating is unit-tested
     * without touching the network.
     */
    boolean shouldPush(ProcessMiningResult result) {
        return claudeConfig.isLearningLoopEnabled()
            && claudeConfig.getProvider() == ClaudeConfig.Provider.SPECTRA
            && result != null
            && result.error() == null
            && result.anomalies() != null
            && !result.anomalies().isEmpty();
    }

    private void pushQuietly(String docName, String document, String collection, int findings) {
        SpectraCorpusClient client = clientFactory.apply(claudeConfig);
        try {
            String taskId = client.ingest(docName, document, collection);
            log.info("Learning loop: fed {} finding(s) into SpectraLLM corpus '{}' (task {})",
                findings, LogSafe.name(blankToDefault(collection)), LogSafe.name(taskId));
        } catch (Exception e) {
            // Best-effort: the analysis already succeeded and was returned to the operator. The
            // corpus simply did not learn from this run; the next one will try again.
            log.warn("Learning loop: could not feed findings into the SpectraLLM corpus: {}",
                LogSafe.text(e.getMessage()));
        } finally {
            client.close();
        }
    }

    private static String blankToDefault(String collection) {
        return (collection == null || collection.isBlank()) ? "(default)" : collection;
    }

    /**
     * Renders the findings as a markdown document — what the corpus will index and later cite.
     *
     * <p>Only the anomalies and the minimum provenance (topics, mode, time): those are the
     * knowledge. The measured process, the coverage and the cost are measurements about <em>this</em>
     * run, not findings to retrieve against a future one, so they stay out. The body is deliberately
     * <b>not</b> scrubbed through {@link LogSafe} — it is content meant to be stored and read back,
     * which is the whole point; only the log lines above neutralise what a remote host chose.
     */
    String buildDocument(ProcessMiningResult result, List<String> topics, String mode) {
        StringBuilder sb = new StringBuilder();
        sb.append("# Kafka audit findings\n\n");
        sb.append("- Mode: ").append(mode == null ? "snapshot" : mode).append('\n');
        sb.append("- Recorded: ").append(Instant.now()).append('\n');
        if (topics != null && !topics.isEmpty()) {
            sb.append("- Topics: ").append(String.join(", ", topics)).append('\n');
        }
        if (result.comments() != null && !result.comments().isBlank()) {
            sb.append("\n## Summary\n").append(result.comments().strip()).append('\n');
        }
        sb.append("\n## Anomalies\n");
        for (AnomalyReport anomaly : result.anomalies()) {
            if (anomaly == null) {
                continue;
            }
            sb.append("\n### ").append(nullToDash(anomaly.id()))
              .append(" — ").append(nullToDash(anomaly.type()))
              .append(" / ").append(nullToDash(anomaly.severity()));
            if (anomaly.topic() != null && !anomaly.topic().isBlank()) {
                sb.append(" — topic `").append(anomaly.topic()).append('`');
            }
            sb.append('\n');
            if (anomaly.fields() != null && !anomaly.fields().isEmpty()) {
                sb.append("- Fields: ").append(String.join(", ", anomaly.fields())).append('\n');
            }
            if (anomaly.description() != null && !anomaly.description().isBlank()) {
                sb.append(anomaly.description().strip()).append('\n');
            }
            if (anomaly.probableCause() != null && !anomaly.probableCause().isBlank()) {
                sb.append("- Probable cause: ").append(anomaly.probableCause().strip()).append('\n');
            }
        }
        return sb.toString();
    }

    private static String nullToDash(String value) {
        return (value == null || value.isBlank()) ? "—" : value.strip();
    }
}
