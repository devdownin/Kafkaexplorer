// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.modern;

import com.compagnonsdudev.kafkasqlexplorer.mcp.skills.McpSkillCatalog;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonIgnore;
import io.modelcontextprotocol.json.McpJsonMapper;
import io.modelcontextprotocol.modern.McpException;
import io.modelcontextprotocol.modern.McpSchema;
import io.modelcontextprotocol.modern.server.McpAsyncResponse;
import io.modelcontextprotocol.modern.server.McpFeature;
import io.modelcontextprotocol.modern.server.McpRequestContext;
import reactor.core.publisher.Mono;

import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The official Skills extension ({@code io.modelcontextprotocol/skills}, SEP-2640) on the
 * 2026-07-28 server: {@code skills/list} and {@code skills/get}, declared in {@code server/discover}.
 *
 * <p>The SDK has no implementation of it, so this is one, held to the extension's rules:
 * <ul>
 *   <li>an entry is the {@code SKILL.md} URI, the frontmatter <em>unchanged</em>, and the complete
 *       manifest — every file with its URI, SHA-256 digest and byte size, computed from the bytes
 *       {@code resources/read} serves (they are {@link McpSkillCatalog}'s, already validated);</li>
 *   <li>both results carry {@code resultType}, {@code ttlMs} and {@code cacheScope};</li>
 *   <li>{@code skills/get} answers for every skill served, listed or not, and an unknown URI is
 *       {@code -32602};</li>
 *   <li>no {@code directoryRead}: every skill here is a single file, so there is no directory to
 *       read, and a server that declares it must serve every directory of its skill namespace.</li>
 * </ul>
 *
 * <p>Only the published skills are offered ({@link McpSkillCatalog#publishedEntries()}), the same
 * set the 2025 catalogue resource lists. Listing a skill activates nothing: loading it, and any
 * approval, belong to the host.
 */
public final class SkillsFeature implements McpFeature {

    public static final String EXTENSION = "io.modelcontextprotocol/skills";
    static final String LIST = "skills/list";
    static final String GET = "skills/get";
    /** Packaged, code-reviewed files that change only with a release: shareable, kept five minutes. */
    static final long TTL_MS = 300_000L;
    static final String COMPLETE = "complete";

    private final McpSkillCatalog catalog;
    private final McpJsonMapper json;

    public SkillsFeature(McpSkillCatalog catalog, McpJsonMapper json) {
        this.catalog = catalog;
        this.json = json;
    }

    @Override
    public Set<String> methods() {
        return Set.of(LIST, GET);
    }

    @Override
    public void capabilities(McpSchema.ServerCapabilities.Builder capabilities) {
        // An empty object: the extension without directory reading.
        capabilities.extension(EXTENSION, Map.of());
    }

    @Override
    public Mono<? extends McpAsyncResponse<? extends McpSchema.Result>> handle(McpRequestContext context, Object params) {
        return Mono.fromCallable(() -> switch (context.method()) {
            case LIST -> McpAsyncResponse.result(new ListResult(entries(), null, COMPLETE, TTL_MS, McpSchema.CacheScope.PUBLIC));
            case GET -> McpAsyncResponse.result(new GetResult(entry(uri(params)), COMPLETE, TTL_MS, McpSchema.CacheScope.PUBLIC));
            default -> throw new McpException(-32601, "Method not found: " + context.method());
        });
    }

    private List<Skill> entries() {
        return catalog.publishedEntries().stream().map(SkillsFeature::skill).toList();
    }

    private Skill entry(String uri) {
        return catalog.publishedEntries().stream().filter(entry -> entry.uri().equals(uri)).findFirst()
                .map(SkillsFeature::skill)
                .orElseThrow(() -> McpException.invalidParams("Unknown skill: " + uri));
    }

    private String uri(Object params) {
        Map<?, ?> values = params == null ? Map.of() : json.convertValue(params, Map.class);
        if (!(values.get("uri") instanceof String uri) || uri.isBlank()) {
            throw McpException.invalidParams("skills/get requires params.uri");
        }
        return uri;
    }

    private static Skill skill(McpSkillCatalog.Entry entry) {
        return new Skill(entry.uri(), entry.frontmatter(),
                entry.resources().stream().map(file -> new File(file.uri(), file.digest(), file.size())).toList());
    }

    public record Skill(String uri, Map<String, String> frontmatter, List<File> resources) {
    }

    public record File(String uri, String digest, long size) {
    }

    /**
     * {@code resultType} is a component, not a constant accessor: Jackson writes a record's
     * components and nothing else, and the first version of this answered without it.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ListResult(List<Skill> skills, String nextCursor, String resultType, Long ttlMs,
                             McpSchema.CacheScope cacheScope) implements McpSchema.CacheableResult {
        @Override
        @JsonIgnore
        public Map<String, Object> meta() {
            return null;
        }
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record GetResult(Skill skill, String resultType, Long ttlMs, McpSchema.CacheScope cacheScope)
            implements McpSchema.CacheableResult {
        @Override
        @JsonIgnore
        public Map<String, Object> meta() {
            return null;
        }
    }
}
