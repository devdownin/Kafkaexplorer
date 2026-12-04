// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.modern;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import io.modelcontextprotocol.json.McpJsonDefaults;
import io.modelcontextprotocol.json.McpJsonMapper;
import io.modelcontextprotocol.json.jackson3.JacksonMcpJsonMapper;
import io.modelcontextprotocol.modern.McpSchema;
import io.modelcontextprotocol.modern.server.McpServer;
import io.modelcontextprotocol.modern.server.feature.PromptsFeature;
import io.modelcontextprotocol.modern.server.feature.ResourcesFeature;
import io.modelcontextprotocol.modern.server.feature.ToolsFeature;
import io.modelcontextprotocol.server.McpServerFeatures.SyncPromptSpecification;
import io.modelcontextprotocol.server.McpServerFeatures.SyncResourceSpecification;
import io.modelcontextprotocol.server.McpServerFeatures.SyncResourceTemplateSpecification;
import io.modelcontextprotocol.server.McpServerFeatures.SyncToolSpecification;
import com.compagnonsdudev.kafkasqlexplorer.mcp.McpSpecifications;
import org.springframework.ai.mcp.modern.InMemorySyncPromptRepository;
import org.springframework.ai.mcp.modern.InMemorySyncResourceRepository;
import org.springframework.ai.mcp.modern.InMemorySyncToolRepository;
import org.springframework.ai.mcp.server.common.autoconfigure.properties.McpServerProperties;
import org.springframework.ai.mcp.server.webmvc.transport.WebMvcModernServerTransport;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.web.servlet.function.RequestPredicate;
import org.springframework.web.servlet.function.RouterFunction;
import org.springframework.web.servlet.function.RouterFunctions;
import org.springframework.web.servlet.function.ServerResponse;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.Set;

/**
 * MCP 2026-07-28 on {@code /mcp}, beside the 2025 protocol rather than instead of it.
 *
 * <p>Spring AI 2.1.0 can serve the new protocol, but only <em>instead</em> of the old one:
 * {@code spring.ai.mcp.server.protocol} takes one value, and {@code MODERN} drops every client
 * still on 2025-11-25 and earlier — which today is nearly all of them. So the legacy server stays
 * exactly as it was, and this builds a second, stateless server next to it.
 *
 * <p><b>Its tools are the legacy server's, already wrapped.</b> Every guard this module carries —
 * quarantine, the runtime switch, per-tool authorisation, the approval token, the rate limit, the
 * output ceiling, the DLP scrub and the audit record — lives in {@code McpToolInterceptor}, which
 * wraps the {@link SyncToolSpecification} list Spring AI builds. Scanning the {@code @McpTool}
 * methods a second time for the new protocol would have produced tools with none of them. Adapting
 * the wrapped specifications instead means the two protocols reach one implementation through one
 * set of guards, and a guard added later covers both without anyone remembering the second.
 * Resources and prompts are adapted the same way, for the same reason: one definition, two
 * transports. The allow/deny lists and read-only posture hold too, since a tool they removed is not
 * in the list being adapted.
 *
 * <p><b>Which server answers is decided by the request.</b> A 2026-07-28 client sends
 * {@code MCP-Protocol-Version} on every request, {@code server/discover} included, and never calls
 * {@code initialize}; a 2025 client sends no version on {@code initialize} and one of the four 2025
 * versions afterwards. So a request carrying a version that is not one of those four goes to this
 * server — including a version nobody serves, which the new protocol answers with {@code -32022}
 * and the list of versions it does support, rather than the old one's generic refusal. The router is
 * ordered first so the legacy one never sees such a request.
 *
 * <p>The servlet filters still apply, since routing happens after them: TLS, the {@code Origin}
 * check and the bearer token cover {@code /mcp} whichever protocol is spoken, and the identity the
 * filter establishes is the one the interceptor reads.
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "explorer.mcp", name = "enabled", havingValue = "true")
public class McpModernServerConfiguration {

    /** The one version this server speaks. */
    public static final String VERSION = "2026-07-28";

    /** What a 2025 client sends in {@code MCP-Protocol-Version} once initialised. */
    static final Set<String> LEGACY_VERSIONS = Set.of("2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25");

    static final String ENDPOINT = "/mcp";

    @Bean
    InMemorySyncToolRepository mcpModernToolRepository() {
        return InMemorySyncToolRepository.builder().build();
    }

    @Bean
    InMemorySyncResourceRepository mcpModernResourceRepository() {
        return InMemorySyncResourceRepository.builder().build();
    }

    @Bean
    InMemorySyncPromptRepository mcpModernPromptRepository() {
        return InMemorySyncPromptRepository.builder().build();
    }

    /**
     * Filled once every singleton exists, not when the server is built. Spring AI assembles its
     * specification lists from the {@code @McpTool} scan, and {@code McpToolInterceptor} wraps them
     * as they are created; read any earlier and the list is empty — which is what the first version
     * of this class did, a 2026 server answering {@code tools/list} with nothing at all.
     */
    @Bean
    SmartInitializingSingleton mcpModernRegistration(InMemorySyncToolRepository toolRepository,
                                                     InMemorySyncResourceRepository resourceRepository,
                                                     InMemorySyncPromptRepository promptRepository,
                                                     ObjectProvider<List<SyncToolSpecification>> tools,
                                                     ObjectProvider<List<SyncResourceSpecification>> resources,
                                                     ObjectProvider<List<SyncResourceTemplateSpecification>> templates,
                                                     ObjectProvider<List<SyncPromptSpecification>> prompts) {
        return () -> {
            LegacySpecificationAdapters.tools(McpSpecifications.all(tools)).forEach(toolRepository::add);
            LegacySpecificationAdapters.resources(McpSpecifications.all(resources)).forEach(resourceRepository::add);
            LegacySpecificationAdapters.templates(McpSpecifications.all(templates)).forEach(resourceRepository::add);
            LegacySpecificationAdapters.prompts(McpSpecifications.all(prompts)).forEach(promptRepository::add);
        };
    }

    @Bean
    McpServer mcpModernServer(McpServerProperties server, McpProperties properties,
                              InMemorySyncToolRepository toolRepository,
                              InMemorySyncResourceRepository resourceRepository,
                              InMemorySyncPromptRepository promptRepository,
                              ObjectProvider<com.compagnonsdudev.kafkasqlexplorer.mcp.skills.McpSkillCatalog> skills) {
        var builder = McpServer.builder();
        // The Skills extension only where the skills are: its declaration promises skills/list.
        skills.ifAvailable(catalog -> builder.feature(new SkillsFeature(catalog, jsonMapper())));
        return builder
                .serverInfo(McpSchema.Implementation.builder(server.getName(), server.getVersion()).build())
                .instructions(server.getInstructions())
                .supportedVersions(List.of(VERSION))
                .jsonMapper(jsonMapper())
                // tools/list and prompts/list are fixed at registration, so a client may keep them; the
                // arguments of a call are validated against the tool's schema by the same default
                // validator the 2025 server uses. Resources stay uncached: some are live snapshots.
                .feature(ToolsFeature.ofSync(toolRepository, jsonMapper(), McpJsonDefaults.getSchemaValidator(),
                        properties.getModern().getListTtlMs(), McpSchema.CacheScope.PRIVATE))
                .feature(ResourcesFeature.ofSync(resourceRepository))
                .feature(PromptsFeature.ofSync(promptRepository, jsonMapper(),
                        properties.getModern().getListTtlMs(), McpSchema.CacheScope.PRIVATE))
                .build();
    }

    @Bean
    WebMvcModernServerTransport mcpModernTransport(McpServer mcpModernServer, McpProperties properties) {
        return WebMvcModernServerTransport.builder(mcpModernServer)
                .jsonMapper(jsonMapper())
                .messageEndpoint(ENDPOINT)
                .maxRequestSize(properties.getModern().getMaxRequestBytes())
                .build();
    }

    /**
     * First of the router functions, and nested under the version predicate: a request this does
     * not claim falls through to the legacy router unchanged.
     */
    @Bean
    @Order(Ordered.HIGHEST_PRECEDENCE)
    RouterFunction<ServerResponse> mcpModernRouterFunction(WebMvcModernServerTransport mcpModernTransport) {
        return RouterFunctions.nest(speaksModernProtocol(), mcpModernTransport.getRouterFunction());
    }

    static RequestPredicate speaksModernProtocol() {
        return request -> {
            String version = request.headers().firstHeader("MCP-Protocol-Version");
            return version != null && !version.isBlank() && !LEGACY_VERSIONS.contains(version.trim());
        };
    }

    private static McpJsonMapper jsonMapper() {
        // Its own mapper rather than the context's: Boot and Spring AI may each declare a JsonMapper,
        // and this one only has to read and write MCP messages.
        return new JacksonMcpJsonMapper(JsonMapper.builder().build());
    }
}
