// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.security;

import java.net.URI;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

/** RFC 9728 metadata derived only from operator-configured public URLs, never request Host. */
public final class McpOAuthProtectedResourceMetadata {
    public static final String WELL_KNOWN = "/.well-known/oauth-protected-resource";

    private final String resourceUri;
    private final String metadataUrl;
    private final String resourcePath;
    private final Map<String, Object> document;

    /**
     * @param allowHttp accepts an {@code http} resource only where the operator already declared
     *                  the transport cleartext ({@code explorer.mcp.require-tls=false}): a loopback
     *                  stack with a local identity provider. Everywhere else the resource is HTTPS.
     */
    public McpOAuthProtectedResourceMetadata(String configuredResourceUri, String issuerUri,
                                             Collection<String> routeScopes, Collection<String> toolScopes,
                                             boolean allowHttp) {
        if (configuredResourceUri == null || configuredResourceUri.isBlank()) {
            throw new IllegalStateException("MCP OAuth requires explorer.mcp.oauth.resource-uri");
        }
        URI uri;
        try {
            uri = URI.create(configuredResourceUri.trim());
        } catch (IllegalArgumentException exception) {
            throw new IllegalStateException("MCP OAuth resource-uri must be a canonical HTTPS URL", exception);
        }
        String path = uri.getRawPath();
        boolean schemeOk = "https".equalsIgnoreCase(uri.getScheme())
                || (allowHttp && "http".equalsIgnoreCase(uri.getScheme()));
        if (!schemeOk || uri.getHost() == null
                || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null
                || path == null || !path.endsWith("/mcp")) {
            throw new IllegalStateException("MCP OAuth resource-uri must be a public HTTPS endpoint ending in /mcp");
        }
        this.resourceUri = uri.toString();
        this.resourcePath = path;
        this.metadataUrl = uri.getScheme().toLowerCase(java.util.Locale.ROOT) + "://" + uri.getRawAuthority()
                + WELL_KNOWN + path;

        // Only the basic scopes and the ones an operator attached to tools. offline_access is never
        // advertised: the MCP authorization specification asks a resource not to.
        TreeSet<String> scopes = new TreeSet<>(routeScopes);
        scopes.addAll(toolScopes);
        scopes.remove("offline_access");
        this.document = Map.of(
                "resource", this.resourceUri,
                "authorization_servers", List.of(issuerUri),
                "scopes_supported", List.copyOf(scopes),
                "bearer_methods_supported", List.of("header"));
    }

    public String resourceUri() { return resourceUri; }
    public String metadataUrl() { return metadataUrl; }
    public String resourcePath() { return resourcePath; }
    public Map<String, Object> document() { return document; }

    /** Root and path-specific well-known URLs are served for client compatibility. */
    public boolean matchesPath(String requestPath) {
        return WELL_KNOWN.equals(requestPath) || (WELL_KNOWN + resourcePath).equals(requestPath);
    }
}
