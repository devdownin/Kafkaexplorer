// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.compagnonsdudev.kafkasqlexplorer.config.ClaudeConfig;
import com.compagnonsdudev.kafkasqlexplorer.util.LogSafe;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;

/**
 * Writes a document into a SpectraLLM corpus — the <em>write</em> half of the SpectraLLM
 * integration, where {@link SpectraLlmClient} is the read half.
 *
 * <p>SpectraLLM ingests documents through {@code POST /api/ingest} (multipart/form-data), which
 * accepts an optional {@code collection} naming the ChromaDB collection to write to. That optional
 * parameter is what closes the learning loop: the Explorer writes findings into the very collection
 * its audits retrieve from ({@code claude.collection}), so a later audit — with {@code claude.use-rag}
 * on — can read what earlier ones found. Without a named collection the ingestion would land in
 * SpectraLLM's default <em>file</em> collection while the audit queries the <em>streaming</em> one,
 * and the loop would never close.
 *
 * <p>This client is used only when {@link ClaudeConfig#getProvider()} is {@code SPECTRA}: the ingest
 * endpoint is SpectraLLM's, so there is nothing to call on any other provider. Callers decide that
 * (see {@code AuditCorpusFeedbackService}); this class only knows how to talk to the endpoint.
 */
public class SpectraCorpusClient {
    private static final Logger log = LoggerFactory.getLogger(SpectraCorpusClient.class);
    private static final String BOUNDARY = "KexCorpusBoundary7qzw5j";
    private final ClaudeConfig config;
    private final HttpClient httpClient;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public SpectraCorpusClient(ClaudeConfig config) {
        this.config = config;
        this.httpClient = LlmHttpSupport.newClient(config);
    }

    /**
     * Ingests {@code content} as a document named {@code docName} into {@code collection}.
     *
     * @param docName   the document's file name; a {@code .md} suffix is added when absent, because
     *                  SpectraLLM detects the format from the extension and only a known one
     *                  (text/plain for {@code .md}) is parsed.
     * @param content   the document body (markdown)
     * @param collection the target collection; blank lets SpectraLLM use its default
     * @return the ingestion task id SpectraLLM assigned
     * @throws RuntimeException if the endpoint refused the document or could not be reached — the
     *         message names the cause. Callers that must not fail on it (the learning loop is
     *         best-effort) catch it; it is thrown rather than swallowed so a caller that does care
     *         — a test, a future synchronous path — gets the real reason.
     */
    public String ingest(String docName, String content, String collection) {
        try {
            byte[] body = multipartBody(fileName(docName), content);

            HttpRequest.Builder requestBuilder = HttpRequest.newBuilder()
                .uri(URI.create(resolveIngestUrl(collection)))
                .header("Content-Type", "multipart/form-data; boundary=" + BOUNDARY)
                .POST(HttpRequest.BodyPublishers.ofByteArray(body));
            LlmHttpSupport.withTimeout(requestBuilder, config);

            // Same two headers, same reason as SpectraLlmClient: SpectraLLM's ApiKeyFilter reads
            // X-API-Key and nothing else, so the bearer alone answers 401 once a key is set; the
            // bearer stays for an authenticating reverse proxy in front.
            if (config.isApiKeyConfigured()) {
                requestBuilder.header("X-API-Key", config.getApiKey());
                requestBuilder.header("Authorization", "Bearer " + config.getApiKey());
            }

            HttpResponse<String> response =
                LlmHttpSupport.sendWithRetry(httpClient, requestBuilder.build(), "SpectraLLM ingest");

            JsonNode root = objectMapper.readTree(response.body());
            String taskId = root.path("taskId").asText(null);
            log.debug("SpectraLLM corpus ingest accepted — task {}", LogSafe.name(taskId));
            return taskId;
        } catch (RuntimeException e) {
            // Already a precise message (transport, status). Through LogSafe.text because it may
            // quote the provider's body.
            log.warn("SpectraLLM corpus ingest failed: {}", LogSafe.text(e.getMessage()));
            throw e;
        } catch (Exception e) {
            log.warn("SpectraLLM corpus ingest failed: {}", LogSafe.text(e.getMessage()));
            throw new RuntimeException("SpectraLLM corpus ingest failed: " + e.getMessage(), e);
        }
    }

    /** A document name SpectraLLM's extension-based format detection will accept as text. */
    private static String fileName(String docName) {
        String base = (docName == null || docName.isBlank()) ? "finding" : docName.strip();
        String lower = base.toLowerCase(java.util.Locale.ROOT);
        if (lower.endsWith(".md") || lower.endsWith(".markdown") || lower.endsWith(".txt")) {
            return base;
        }
        return base + ".md";
    }

    /**
     * Builds the multipart body by hand — the JDK {@link HttpClient} has no multipart publisher, and
     * the endpoint reads a single {@code files} part. CRLF line endings, as the format requires.
     */
    private static byte[] multipartBody(String fileName, String content) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        String header = "--" + BOUNDARY + "\r\n"
            + "Content-Disposition: form-data; name=\"files\"; filename=\"" + sanitizeFileName(fileName) + "\"\r\n"
            + "Content-Type: text/markdown\r\n\r\n";
        out.write(header.getBytes(StandardCharsets.UTF_8));
        out.write((content == null ? "" : content).getBytes(StandardCharsets.UTF_8));
        out.write(("\r\n--" + BOUNDARY + "--\r\n").getBytes(StandardCharsets.UTF_8));
        return out.toByteArray();
    }

    /** Keeps a quote or CR/LF in the file name from breaking out of the Content-Disposition line. */
    private static String sanitizeFileName(String fileName) {
        return fileName.replaceAll("[\"\\r\\n]", "_");
    }

    /** Builds {@code <base-url>/api/ingest[?collection=…]}, tolerating a trailing slash. */
    private String resolveIngestUrl(String collection) {
        String baseUrl = config.getResolvedBaseUrl();
        if (baseUrl == null || baseUrl.isBlank()) {
            baseUrl = ClaudeConfig.defaultBaseUrl(ClaudeConfig.Provider.SPECTRA);
        }
        if (baseUrl.endsWith("/")) {
            baseUrl = baseUrl.substring(0, baseUrl.length() - 1);
        }
        String url = baseUrl + "/api/ingest";
        if (collection != null && !collection.isBlank()) {
            url += "?collection=" + URLEncoder.encode(collection.strip(), StandardCharsets.UTF_8);
        }
        return url;
    }

    /** Retires the client without blocking on an in-flight ingest — see {@link SpectraLlmClient#close()}. */
    public void close() {
        httpClient.shutdown();
    }
}
