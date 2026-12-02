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
