// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.eval.agent;

import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpRuntimeSwitches;
import io.modelcontextprotocol.modern.McpException;
import io.modelcontextprotocol.modern.McpSchema;
import io.modelcontextprotocol.modern.client.McpClient;
import io.modelcontextprotocol.modern.client.McpSyncClient;
import io.modelcontextprotocol.modern.client.transport.HttpClientMcpTransport;
import io.modelcontextprotocol.modern.client.transport.McpHttpRequestCustomizer;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * MCP 2026-07-28 on {@code /mcp}, spoken by the official SDK's own client over a bound port.
 *
 * <p>The protocol is a second server beside the 2025 one, built from the same — already guarded —
 * specifications. What this has to prove is therefore not that a tool answers, but that it answers
 * <em>as the same tool</em>: the same list, the same guard in front of it, the same credential at
 * the door. And that the 2025 client in {@link McpTransportContractTest} still meets the server it
 * always met, which that class keeps asserting unchanged.
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "explorer.flink-table-store-path=${java.io.tmpdir}/kse-modern-flink-tables.json",
            "explorer.settings-store-path=${java.io.tmpdir}/kse-modern-settings.json",
            "explorer.mcp.enabled=true",
            "explorer.mcp.readonly=true",
            "explorer.mcp.auth-token=modern-contract-token",
            "explorer.mcp.require-tls=false",
            "explorer.mcp.console.allow-runtime-toggle=true",
            "explorer.mcp.default-budget-ms=2000",
            "explorer.mcp.hard-max-budget-ms=4000",
        })
class McpModernTransportContractTest {

    private static final String TOKEN = "modern-contract-token";

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("kafka.bootstrap-servers", () -> "localhost:1");
    }

    @LocalServerPort
    int port;

    @Autowired
    McpRuntimeSwitches switches;

    private McpSyncClient client(String token) {
        HttpClientMcpTransport transport = HttpClientMcpTransport.builder("http://localhost:" + port + "/mcp")
                .requestCustomizer(McpHttpRequestCustomizer.fromSync((request, headers, context) -> {
                    if (token != null) headers.set("Authorization", "Bearer " + token);
                }))
                .build();
        return McpClient.sync(transport).build();
    }

    @Autowired
    com.compagnonsdudev.kafkasqlexplorer.mcp.console.McpToolInvoker console;

    @Test
    @DisplayName("the console's try-it sees every tool, though Spring AI declares two specification lists")
    void theConsoleSeesTheTools() {
        // getIfAvailable() on a type with two beans answers null, so this list was empty.
        assertThat(console.invocableTools()).contains("kex_list_topics", "kex_sql_query");
    }

    @Test
    @DisplayName("discover answers 2026-07-28, without initialize and without a session")
    void discovers() {
        McpSchema.DiscoverResult discovered = client(TOKEN).discover();
        assertThat(discovered.supportedVersions()).containsExactly("2026-07-28");
        assertThat(discovered.capabilities().tools()).isNotNull();
    }

    @Test
    @DisplayName("the 2026 tool list is the 2025 one, tool for tool")
    void listsTheSameTools() {
        List<String> modern = client(TOKEN).tools().list().tools().stream().map(McpSchema.Tool::name).sorted().toList();
        McpHttpClient legacy = new McpHttpClient(URI.create("http://localhost:" + port + "/mcp"), Duration.ofSeconds(20), TOKEN);
        try {
            legacy.initialize();
            List<String> old = legacy.listTools().stream().map(McpHttpClient.ToolSpec::name).sorted().toList();
            assertThat(modern).isNotEmpty().isEqualTo(old);
        } finally {
            legacy.close();
        }
    }

    @Test
    @DisplayName("a tool switched off at runtime is refused to a 2026 client with the 2025 code")
    void theRuntimeSwitchCoversTheNewProtocol() {
        McpSyncClient client = client(TOKEN);
        switches.disableTool("kex_list_topics", "test", "modern contract");
        try {
            assertThatThrownBy(() -> client.tool("kex_list_topics").arguments(Map.of("prefix", "demo.")).call())
                    .isInstanceOf(McpException.class)
                    .satisfies(error -> assertThat(((McpException) error).error().code()).isEqualTo(-32044));
        } finally {
            switches.enableTool("kex_list_topics");
        }
    }

    @Autowired
    com.compagnonsdudev.kafkasqlexplorer.mcp.observability.McpCallRecorder recorder;

    @Test
    @DisplayName("a 2026 call goes through the interceptor: same refusal, recorded under the credential")
    void callsATool() {
        int before = recorder.snapshot().size();
        McpSchema.CallToolResult result = (McpSchema.CallToolResult) client(TOKEN).tool("kex_list_topics")
                .arguments(Map.of("prefix", "demo.")).call();

        // No broker: the tool says why, through the tool-output channel, as it does in 2025.
        assertThat(result.isError()).isTrue();
        assertThat(((McpSchema.TextContent) result.content().getFirst()).text())
                .contains("DEPENDENCY_UNAVAILABLE").containsIgnoringCase("kafka");
        assertThat(result.resultType()).isEqualTo("complete");
        // Recorded like any call, and keyed on the bearer credential, not on a session there is none of.
        assertThat(recorder.snapshot()).hasSizeGreaterThan(before);
        assertThat(recorder.snapshot().getLast().identity()).startsWith("bearer:");
    }

    private String rpc(String method, String name, String params) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/mcp"))
                .header("Authorization", "Bearer " + TOKEN)
                .header("Content-Type", "application/json")
                .header("Accept", "application/json, text/event-stream")
                .header("MCP-Protocol-Version", "2026-07-28")
                .header("Mcp-Method", method);
        if (name != null) request.header("Mcp-Name", name);
        String body = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"" + method + "\",\"params\":{" + params
                + (params.isEmpty() ? "" : ",") + "\"_meta\":{\"io.modelcontextprotocol/protocolVersion\":\"2026-07-28\","
                + "\"io.modelcontextprotocol/clientCapabilities\":{}}}}";
        return HttpClient.newHttpClient().send(request.POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString()).body();
    }

    private static com.fasterxml.jackson.databind.JsonNode result(String body) throws Exception {
        // The answer may come as JSON or as one SSE event; either way the JSON-RPC object is the last line.
        String json = body.lines().filter(line -> line.startsWith("data:")).map(line -> line.substring(5).trim())
                .reduce((first, last) -> last).orElse(body.trim());
        return new com.fasterxml.jackson.databind.ObjectMapper().readTree(json);
    }

    @Test
    @DisplayName("server/discover declares the Skills extension, without directory reading")
    void declaresTheSkillsExtension() {
        McpSchema.DiscoverResult discovered = client(TOKEN).discover();
        assertThat(discovered.capabilities().extensions()).containsKey("io.modelcontextprotocol/skills");
        assertThat(discovered.capabilities().resources()).isNotNull();
    }

    @Test
    @DisplayName("skills/list returns the published skills with complete manifests, cacheable")
    void listsSkills() throws Exception {
        var answer = result(rpc("skills/list", null, ""));
        var reply = answer.path("result");
        assertThat(reply.path("resultType").asText()).isEqualTo("complete");
        assertThat(reply.path("ttlMs").asLong()).isPositive();
        assertThat(reply.path("cacheScope").asText()).isEqualTo("public");
        List<String> uris = new java.util.ArrayList<>();
        reply.path("skills").forEach(skill -> {
            uris.add(skill.path("uri").asText());
            assertThat(skill.path("frontmatter").path("name").asText()).isNotBlank();
            assertThat(skill.path("frontmatter").path("description").asText()).isNotBlank();
            assertThat(skill.path("resources").get(0).path("digest").asText()).startsWith("sha256:");
        });
        assertThat(uris).contains("skill://kafka-incident-triage/SKILL.md")
                .noneMatch(uri -> uri.contains("kafkaexplorer-"));
    }

    @Test
    @DisplayName("skills/get answers a published URI, and -32602 for an unknown or unpublished one")
    void getsASkill() throws Exception {
        var found = result(rpc("skills/get", null, "\"uri\":\"skill://kafka-incident-triage/SKILL.md\""));
        assertThat(found.path("result").path("skill").path("frontmatter").path("name").asText())
                .isEqualTo("kafka-incident-triage");
        assertThat(found.path("result").path("resultType").asText()).isEqualTo("complete");
        var unknown = result(rpc("skills/get", null, "\"uri\":\"skill://kafkaexplorer-release/SKILL.md\""));
        assertThat(unknown.path("error").path("code").asInt()).isEqualTo(-32602);
    }

    @Test
    @DisplayName("the SKILL.md bytes resources/read serves match the manifest's digest and size")
    void theServedBytesMatchTheManifest() throws Exception {
        var entry = result(rpc("skills/get", null, "\"uri\":\"skill://kafka-data-architect/SKILL.md\""))
                .path("result").path("skill").path("resources").get(0);
        McpSchema.ReadResourceResult read = client(TOKEN).resource("skill://kafka-data-architect/SKILL.md").read();
        String text = ((McpSchema.TextResourceContents) read.contents().getFirst()).text();
        byte[] bytes = text.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        String digest = "sha256:" + java.util.HexFormat.of().formatHex(
                java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
        assertThat(digest).isEqualTo(entry.path("digest").asText());
        assertThat((long) bytes.length).isEqualTo(entry.path("size").asLong());
    }

    private McpSyncClient namedClient(String name, String version) {
        var transport = HttpClientMcpTransport.builder("http://localhost:" + port + "/mcp")
                .requestCustomizer(McpHttpRequestCustomizer.fromSync((r, h, c) -> h.set("Authorization", "Bearer " + TOKEN)))
                .build();
        return McpClient.sync(transport).clientInfo(McpSchema.Implementation.builder(name, version).build()).build();
    }

    @Test
    @DisplayName("a 2026 call is audited with the client it declared and the revision it came in on")
    void theAuditNamesTheClient() {
        namedClient("probe-agent", "9.9").tool("kex_list_topics").arguments(Map.of("prefix", "demo.")).call();

        assertThat(recorder.snapshot().getLast().clientInfo()).isEqualTo("probe-agent/9.9 (MCP 2026-07-28)");
    }

    @Test
    @DisplayName("arguments are validated against the tool's schema, and the refusal says which")
    void invalidArgumentsAreRefusedByTheSchema() {
        McpSchema.CallToolResult result = (McpSchema.CallToolResult) namedClient("probe-agent", "1").tool("kex_list_topics")
                .arguments(Map.of("prefix", 42, "limit", "abc")).call();

        assertThat(result.isError()).isTrue();
        assertThat(((McpSchema.TextContent) result.content().getFirst()).text())
                .contains("Invalid arguments").contains("/limit").contains("/prefix");
    }

    @Test
    @DisplayName("tools/list and prompts/list may be kept (private), resources/list may not")
    void listsCarryTheirFreshness() throws Exception {
        var tools = result(rpc("tools/list", null, "")).path("result");
        assertThat(tools.path("ttlMs").asLong()).isEqualTo(300_000L);
        assertThat(tools.path("cacheScope").asText()).isEqualTo("private");
        var prompts = result(rpc("prompts/list", null, "")).path("result");
        assertThat(prompts.path("ttlMs").asLong()).isEqualTo(300_000L);
        // Live snapshots such as kafka://topics: kept for no time at all.
        assertThat(result(rpc("resources/list", null, "")).path("result").path("ttlMs").asLong()).isZero();
    }

    @Test
    @DisplayName("a request body past explorer.mcp.modern.max-request-bytes is refused with 413")
    void anOversizedBodyIsRefused() throws Exception {
        String padding = "x".repeat(2 * 1024 * 1024);
        HttpResponse<String> response = HttpClient.newHttpClient().send(HttpRequest.newBuilder(
                        URI.create("http://localhost:" + port + "/mcp"))
                .header("Authorization", "Bearer " + TOKEN)
                .header("Content-Type", "application/json")
                .header("Accept", "application/json, text/event-stream")
                .header("MCP-Protocol-Version", "2026-07-28")
                .header("Mcp-Method", "tools/list")
                .POST(HttpRequest.BodyPublishers.ofString("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\","
                        + "\"params\":{\"pad\":\"" + padding + "\"}}"))
                .build(), HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(413);
    }

    @Test
    @DisplayName("the bearer token is still required, whichever protocol is spoken")
    void theTokenStillGuardsTheDoor() throws Exception {
        HttpResponse<String> response = HttpClient.newHttpClient().send(HttpRequest.newBuilder(
                        URI.create("http://localhost:" + port + "/mcp"))
                .header("Content-Type", "application/json")
                .header("Accept", "application/json, text/event-stream")
                .header("MCP-Protocol-Version", "2026-07-28")
                .header("Mcp-Method", "server/discover")
                .POST(HttpRequest.BodyPublishers.ofString("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"server/discover\","
                        + "\"params\":{\"_meta\":{\"io.modelcontextprotocol/protocolVersion\":\"2026-07-28\","
                        + "\"io.modelcontextprotocol/clientCapabilities\":{}}}}"))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(401);
    }

    @Test
    @DisplayName("an unknown version is answered by the new protocol's -32022, with the versions served")
    void anUnknownVersionGetsTheModernRefusal() throws Exception {
        HttpResponse<String> response = HttpClient.newHttpClient().send(HttpRequest.newBuilder(
                        URI.create("http://localhost:" + port + "/mcp"))
                .header("Authorization", "Bearer " + TOKEN)
                .header("Content-Type", "application/json")
                .header("Accept", "application/json, text/event-stream")
                .header("MCP-Protocol-Version", "2099-01-01")
                .header("Mcp-Method", "tools/list")
                .POST(HttpRequest.BodyPublishers.ofString("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\","
                        + "\"params\":{\"_meta\":{\"io.modelcontextprotocol/protocolVersion\":\"2099-01-01\","
                        + "\"io.modelcontextprotocol/clientCapabilities\":{}}}}"))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertThat(response.body()).contains("-32022").contains("2026-07-28");
    }
}
