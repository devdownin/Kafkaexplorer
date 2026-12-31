// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.service;

import com.compagnonsdudev.kafkasqlexplorer.config.ClaudeConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.AnomalyReport;
import com.compagnonsdudev.kafkasqlexplorer.domain.ProcessMiningResult;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

class AuditCorpusFeedbackServiceTest {

    private static ProcessMiningResult withAnomalies(AnomalyReport... anomalies) {
        return new ProcessMiningResult("flowchart TD", "Two stages observed.",
            List.of(), List.of(), List.of(anomalies));
    }

    private static AnomalyReport anomaly() {
        return new AnomalyReport("ANO-001", "demo.orders", "TEMPORAL", "CRITICAL",
            List.of("$.state"), "Orders stuck in VALIDATED for over an hour.",
            "Downstream enrichment consumer is lagging.", null);
    }

    /** A config with the loop on, provider SPECTRA — the only combination that pushes. */
    private static ClaudeConfig loopOnSpectra() {
        ClaudeConfig config = new ClaudeConfig();
        config.setProvider(ClaudeConfig.Provider.SPECTRA);
        config.setLearningLoopEnabled(true);
        config.setCollection("spectra_stream");
        return config;
    }

    /** Records what the client was asked to ingest, without any network. */
    private static final class CapturingClient extends SpectraCorpusClient {
        final AtomicReference<String> docName = new AtomicReference<>();
        final AtomicReference<String> content = new AtomicReference<>();
        final AtomicReference<String> collection = new AtomicReference<>();
        int closed = 0;

        CapturingClient(ClaudeConfig config) {
            super(config);
        }

        @Override
        public String ingest(String docName, String content, String collection) {
            this.docName.set(docName);
            this.content.set(content);
            this.collection.set(collection);
            return "task-captured";
        }

        @Override
        public void close() {
            closed++;
        }
    }

    private AuditCorpusFeedbackService serviceWith(ClaudeConfig config, CapturingClient client) {
        // Synchronous executor (Runnable::run) so the push completes before record() returns.
        return new AuditCorpusFeedbackService(config, c -> client, Runnable::run);
    }

    @Test
    void doesNotPushWhenLoopDisabled() {
        ClaudeConfig config = loopOnSpectra();
        config.setLearningLoopEnabled(false);
        assertFalse(new AuditCorpusFeedbackService(config, c -> { throw new AssertionError("no client"); },
            Runnable::run).shouldPush(withAnomalies(anomaly())));
    }

    @Test
    void doesNotPushOnNonSpectraProvider() {
        ClaudeConfig config = loopOnSpectra();
        config.setProvider(ClaudeConfig.Provider.ANTHROPIC);
        assertFalse(new AuditCorpusFeedbackService(config, c -> { throw new AssertionError("no client"); },
            Runnable::run).shouldPush(withAnomalies(anomaly())));
    }

    @Test
    void doesNotPushAFailedAnalysis() {
        AuditCorpusFeedbackService service = serviceWith(loopOnSpectra(), new CapturingClient(loopOnSpectra()));
        assertFalse(service.shouldPush(ProcessMiningResult.failed("LLM call failed: timeout")));
    }

    @Test
    void doesNotPushWhenNoAnomalies() {
        AuditCorpusFeedbackService service = serviceWith(loopOnSpectra(), new CapturingClient(loopOnSpectra()));
        assertFalse(service.shouldPush(withAnomalies()));
    }

    @Test
    void pushesFindingsToTheConfiguredCollection() {
        ClaudeConfig config = loopOnSpectra();
        CapturingClient client = new CapturingClient(config);
        AuditCorpusFeedbackService service = serviceWith(config, client);

        service.record(withAnomalies(anomaly()), List.of("demo.orders", "demo.customers"), "snapshot");

        assertEquals("spectra_stream", client.collection.get());
        assertNotNull(client.docName.get());
        assertTrue(client.docName.get().endsWith(".md"));
        assertTrue(client.docName.get().contains("snapshot"));
        assertEquals(1, client.closed, "the client is closed after the push");
    }

    @Test
    void recordIsANoOpWhenDisabled() {
        ClaudeConfig config = loopOnSpectra();
        config.setLearningLoopEnabled(false);
        CapturingClient client = new CapturingClient(config);
        serviceWith(config, client).record(withAnomalies(anomaly()), List.of("demo.orders"), "snapshot");
        assertNull(client.collection.get(), "nothing was pushed");
        assertEquals(0, client.closed);
    }

    @Test
    void documentCarriesEachAnomalyAndItsProvenance() {
        AuditCorpusFeedbackService service = serviceWith(loopOnSpectra(), new CapturingClient(loopOnSpectra()));
        String doc = service.buildDocument(withAnomalies(anomaly()),
            List.of("demo.orders", "demo.customers"), "snapshot");

        assertTrue(doc.contains("ANO-001"), doc);
        assertTrue(doc.contains("TEMPORAL"), doc);
        assertTrue(doc.contains("CRITICAL"), doc);
        assertTrue(doc.contains("demo.orders"), doc);
        assertTrue(doc.contains("Orders stuck in VALIDATED"), doc);
        assertTrue(doc.contains("Downstream enrichment consumer is lagging."), doc);
        assertTrue(doc.contains("$.state"), doc);
        assertTrue(doc.contains("snapshot"), doc);
        assertTrue(doc.contains("demo.customers"), "topic list is recorded for provenance: " + doc);
    }

    @Test
    void aFailureInThePushNeverEscapesRecord() {
        ClaudeConfig config = loopOnSpectra();
        SpectraCorpusClient throwing = new SpectraCorpusClient(config) {
            @Override
            public String ingest(String docName, String content, String collection) {
                throw new RuntimeException("ingest refused");
            }
            @Override
            public void close() { }
        };
        AuditCorpusFeedbackService service =
            new AuditCorpusFeedbackService(config, c -> throwing, Runnable::run);
        // Best-effort: a failing push must not throw into the analysis path.
        assertDoesNotThrow(() ->
            service.record(withAnomalies(anomaly()), List.of("demo.orders"), "snapshot"));
    }
}
