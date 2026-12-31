// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.service;

import com.sun.net.httpserver.HttpServer;
import com.compagnonsdudev.kafkasqlexplorer.config.ClaudeConfig;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Drives {@link SpectraCorpusClient} against a real HTTP server (JDK {@link HttpServer}), as
 * {@link SpectraLlmClientTest} does for the read half — so the multipart framing, the collection
 * query parameter and the auth header are asserted on the wire rather than mocked.
 */
class SpectraCorpusClientTest {

    private HttpServer server;
    private final AtomicReference<String> lastPath = new AtomicReference<>();
    private final AtomicReference<String> lastQuery = new AtomicReference<>();
    private final AtomicReference<String> lastBody = new AtomicReference<>();
    private final AtomicReference<String> lastContentType = new AtomicReference<>();
    private final AtomicReference<String> lastApiKey = new AtomicReference<>();
    private final AtomicInteger calls = new AtomicInteger();

    @AfterEach
    void tearDown() {
        if (server != null) {
            server.stop(0);
        }
    }

    private ClaudeConfig startServer(int status, String responseBody) throws IOException {
        return startServer(0, status, responseBody);
    }

    /** Serves {@code failuresBeforeSuccess} HTTP 500s, then {@code status}/{@code responseBody}. */
    private ClaudeConfig startServer(int failuresBeforeSuccess, int status, String responseBody)
            throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/ingest", exchange -> {
            lastPath.set(exchange.getRequestURI().getPath());
            lastQuery.set(exchange.getRequestURI().getQuery());
            lastContentType.set(exchange.getRequestHeaders().getFirst("Content-Type"));
            lastApiKey.set(exchange.getRequestHeaders().getFirst("X-API-Key"));
            lastBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            int n = calls.incrementAndGet();
            boolean fail = n <= failuresBeforeSuccess;
            int effectiveStatus = fail ? 500 : status;
            byte[] out = (fail ? "transient" : responseBody).getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(effectiveStatus, out.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(out);
            }
        });
        server.start();

        ClaudeConfig config = new ClaudeConfig();
        config.setProvider(ClaudeConfig.Provider.SPECTRA);
        config.setBaseUrl("http://127.0.0.1:" + server.getAddress().getPort());
        config.setRequestTimeoutSeconds(5);
        return config;
    }

    @Test
    void postsMultipartAndReturnsTaskId() throws Exception {
        ClaudeConfig config = startServer(200, "{\"taskId\":\"task-1\",\"status\":\"PENDING\"}");
        SpectraCorpusClient client = new SpectraCorpusClient(config);
        try {
            String taskId = client.ingest("finding.md", "# anomaly\nsomething", "spectra_stream");
            assertEquals("task-1", taskId);
        } finally {
            client.close();
        }

        assertEquals("/api/ingest", lastPath.get());
        assertEquals("collection=spectra_stream", lastQuery.get());
        assertNotNull(lastContentType.get());
        assertTrue(lastContentType.get().startsWith("multipart/form-data; boundary="),
            "content type was " + lastContentType.get());
        assertTrue(lastBody.get().contains("name=\"files\""), "body: " + lastBody.get());
        assertTrue(lastBody.get().contains("filename=\"finding.md\""), "body: " + lastBody.get());
        assertTrue(lastBody.get().contains("# anomaly"), "body carries the document content");
    }

    @Test
    void addsMarkdownSuffixWhenNameHasNone() throws Exception {
        ClaudeConfig config = startServer(200, "{\"taskId\":\"t\"}");
        SpectraCorpusClient client = new SpectraCorpusClient(config);
        try {
            client.ingest("audit-finding-snapshot-123", "body", "c");
        } finally {
            client.close();
        }
        assertTrue(lastBody.get().contains("filename=\"audit-finding-snapshot-123.md\""),
            "a name without a known text extension gets .md: " + lastBody.get());
    }

    @Test
    void omitsCollectionQueryWhenBlank() throws Exception {
        ClaudeConfig config = startServer(200, "{\"taskId\":\"t\"}");
        SpectraCorpusClient client = new SpectraCorpusClient(config);
        try {
            client.ingest("f.md", "body", "");
        } finally {
            client.close();
        }
        assertNull(lastQuery.get(), "a blank collection sends no query parameter");
    }

    @Test
    void sendsApiKeyHeaderWhenConfigured() throws Exception {
        ClaudeConfig config = startServer(200, "{\"taskId\":\"t\"}");
        config.setApiKey("secret-key");
        SpectraCorpusClient client = new SpectraCorpusClient(config);
        try {
            client.ingest("f.md", "body", "c");
        } finally {
            client.close();
        }
        assertEquals("secret-key", lastApiKey.get());
    }

    @Test
    void retriesTransientFailureThenSucceeds() throws Exception {
        ClaudeConfig config = startServer(2, 200, "{\"taskId\":\"after-retry\"}");
        SpectraCorpusClient client = new SpectraCorpusClient(config);
        try {
            assertEquals("after-retry", client.ingest("f.md", "body", "c"));
        } finally {
            client.close();
        }
        assertEquals(3, calls.get());
    }

    @Test
    void propagatesClientErrorWithoutRetry() throws Exception {
        ClaudeConfig config = startServer(400, "{\"error\":\"bad request\"}");
        SpectraCorpusClient client = new SpectraCorpusClient(config);
        try {
            RuntimeException ex = assertThrows(RuntimeException.class,
                () -> client.ingest("f.md", "body", "c"));
            assertTrue(ex.getMessage().contains("400"), "message names the status: " + ex.getMessage());
        } finally {
            client.close();
        }
        assertEquals(1, calls.get(), "a 4xx is not retried");
    }

    @Test
    void sanitizesFilenameToKeepItOnOneHeaderLine() throws Exception {
        ClaudeConfig config = startServer(200, "{\"taskId\":\"t\"}");
        SpectraCorpusClient client = new SpectraCorpusClient(config);
        try {
            client.ingest("ev\"il\r\nname.md", "body", "c");
        } finally {
            client.close();
        }
        String disposition = lastBody.get().lines()
            .filter(l -> l.contains("Content-Disposition")).findFirst().orElse("");
        assertFalse(disposition.contains("\""+"il"), "a quote in the name is neutralised: " + disposition);
        assertTrue(disposition.contains("filename=\"ev_il__name.md\""), disposition);
    }
}
