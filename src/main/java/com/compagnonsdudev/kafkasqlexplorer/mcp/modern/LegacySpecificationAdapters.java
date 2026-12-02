// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.modern;

import io.modelcontextprotocol.modern.McpException;
import io.modelcontextprotocol.modern.server.McpSyncResponse;
import io.modelcontextprotocol.modern.server.feature.McpSyncPrompt;
import io.modelcontextprotocol.modern.server.feature.McpSyncTool;
import io.modelcontextprotocol.server.McpServerFeatures.SyncPromptSpecification;
import io.modelcontextprotocol.server.McpServerFeatures.SyncResourceSpecification;
import io.modelcontextprotocol.server.McpServerFeatures.SyncResourceTemplateSpecification;
import io.modelcontextprotocol.server.McpServerFeatures.SyncToolSpecification;
import io.modelcontextprotocol.spec.McpError;
import com.compagnonsdudev.kafkasqlexplorer.mcp.security.McpCallerContext;
import org.springframework.ai.mcp.modern.McpSchemaConverter;
import org.springframework.ai.mcp.modern.SyncResourceRegistration;
import org.springframework.ai.mcp.modern.SyncResourceTemplateRegistration;

import java.util.List;
import java.util.function.Supplier;

/**
 * The legacy specifications, served through the 2026-07-28 types.
 *
 * <p>Each handler is called with a {@code null} exchange: the new protocol has no session to put in
 * one, and nothing in this module reads it — the interceptor takes the caller from the
 * authenticated request and falls back to {@code local} only where no credential exists, which on
 * HTTP the bearer filter already forbids. A legacy {@link McpError} is re-raised as the new
 * protocol's exception with the same code, so a guard's refusal reaches a 2026 client as the same
 * JSON-RPC error a 2025 client gets — with one deliberate exception, below.
 */
final class LegacySpecificationAdapters {

    /** 2025 answers an unknown resource with {@code -32002}; 2026-07-28 replaced it with {@code -32602}. */
    static final int LEGACY_RESOURCE_NOT_FOUND = -32002;
    static final int INVALID_PARAMS = -32602;

    private LegacySpecificationAdapters() {
    }

    static List<McpSyncTool> tools(List<SyncToolSpecification> specifications) {
        return specifications.stream().map(spec -> McpSyncTool.of(McpSchemaConverter.toModern(spec.tool()),
                (context, request) -> McpSyncResponse.result(translated(() -> McpCallerContext.withClient(
                        client(context), () -> McpSchemaConverter.toModern(
                                spec.callHandler().apply(null, McpSchemaConverter.toLegacy(request)))))))).toList();
    }

    static List<SyncResourceRegistration> resources(List<SyncResourceSpecification> specifications) {
        return specifications.stream().map(spec -> SyncResourceRegistration.of(
                McpSchemaConverter.toModern(spec.resource()),
                (context, request) -> McpSyncResponse.result(translated(() -> McpSchemaConverter.toModern(
                        spec.readHandler().apply(null, McpSchemaConverter.toLegacy(request)))))))
                .toList();
    }

    static List<SyncResourceTemplateRegistration> templates(List<SyncResourceTemplateSpecification> specifications) {
        return specifications.stream().map(spec -> SyncResourceTemplateRegistration.of(
                McpSchemaConverter.toModern(spec.resourceTemplate()),
                (context, request) -> McpSyncResponse.result(translated(() -> McpSchemaConverter.toModern(
                        spec.readHandler().apply(null, McpSchemaConverter.toLegacy(request)))))))
                .toList();
    }

    static List<McpSyncPrompt> prompts(List<SyncPromptSpecification> specifications) {
        return specifications.stream().map(spec -> McpSyncPrompt.of(McpSchemaConverter.toModern(spec.prompt()),
                (context, request) -> McpSyncResponse.result(translated(() -> McpSchemaConverter.toModern(
                        spec.promptHandler().apply(null, McpSchemaConverter.toLegacy(request)))))))
                .toList();
    }

    /** {@code name/version}, as the 2025 path records it, plus the revision the call came in on. */
    static String client(io.modelcontextprotocol.modern.server.McpRequestContext context) {
        var info = context == null ? null : context.clientInfo();
        if (info == null || info.name() == null) return null;
        String name = info.version() == null ? info.name() : info.name() + "/" + info.version();
        return name + " (MCP " + McpModernServerConfiguration.VERSION + ")";
    }

    static <T> T translated(Supplier<T> call) {
        try {
            return call.get();
        } catch (McpError error) {
            if (error.getJsonRpcError() != null && error.getJsonRpcError().code() == LEGACY_RESOURCE_NOT_FOUND) {
                throw new McpException(INVALID_PARAMS, error.getMessage(), error.getJsonRpcError().data());
            }
            throw McpSchemaConverter.toModern(error);
        }
    }
}
