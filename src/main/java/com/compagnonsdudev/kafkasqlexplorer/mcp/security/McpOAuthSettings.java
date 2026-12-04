// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.security;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * The one resolved reading of {@code explorer.mcp.oauth.*}, shared by the filter, the RFC 9728
 * metadata and the tool-scope authorizer.
 *
 * <p>It exists because those three used to read two different blocks: the filter validated tokens
 * from {@code explorer.mcp.oauth2.*} with the scopes {@code mcp:invoke} / {@code mcp:admin}, while
 * the metadata and the per-tool authorizer read {@code explorer.mcp.oauth.*} and advertised
 * {@code mcp.read} / {@code mcp.admin}. A deployment configured by either documentation page got
 * half a feature: the metadata advertised scopes the filter never asked for, and the authorizer
 * waited for verified scopes the filter never recorded, so every tool call was refused.
 *
 * <p>Resolution fails at startup, naming the property, rather than at the first call: a resource
 * server with no audience to check accepts any token the issuer ever signed for anyone.
 */
public record McpOAuthSettings(
        String issuerUri,
        String jwkSetUri,
        String audience,
        String resourceUri,
        String readScope,
        String adminScope,
        String auditScope,
        List<SignatureAlgorithm> jwsAlgorithms,
        McpOAuthProtectedResourceMetadata metadata) {

    /** Whether this configuration asks for OAuth at all: {@code auth-mode: oauth2}, or the older {@code oauth.enabled}. */
    public static boolean isOAuth(McpProperties properties) {
        return properties != null
                && ("oauth2".equalsIgnoreCase(trim(properties.getAuthMode()))
                    || (properties.getOauth() != null && properties.getOauth().isEnabled()));
    }

    public static McpOAuthSettings resolve(McpProperties properties) {
        McpProperties.OAuth oauth = properties.getOauth();
        McpProperties.Oauth2 legacy = properties.getOauth2();
        // The 2.x block is read only where the current one is silent, so a deployment that set it
        // keeps starting, and one that sets both is decided by the current block.
        String issuer = firstNonBlank(oauth.getIssuerUri(), legacy == null ? null : legacy.getIssuerUri());
        String jwks = firstNonBlank(oauth.getJwkSetUri(), legacy == null ? null : legacy.getJwkSetUri());
        String resource = trim(oauth.getResourceUri());
        String audience = firstNonBlank(oauth.getAudience(), legacy == null ? null : legacy.getAudience(), resource);
        boolean allowHttp = !properties.isRequireTls();

        if (blank(issuer)) {
            throw new IllegalStateException("MCP OAuth requires explorer.mcp.oauth.issuer-uri (EXPLORER_MCP_OAUTH_ISSUER_URI)");
        }
        requireUrl(issuer, "explorer.mcp.oauth.issuer-uri", allowHttp);
        if (!blank(jwks)) requireUrl(jwks, "explorer.mcp.oauth.jwk-set-uri", allowHttp);
        if (blank(resource)) {
            throw new IllegalStateException("MCP OAuth requires explorer.mcp.oauth.resource-uri (EXPLORER_MCP_OAUTH_RESOURCE_URI),"
                    + " the public URL of /mcp that clients discover and that tokens are issued for");
        }
        if (!properties.isReadonly()) {
            throw new IllegalStateException("MCP OAuth requires explorer.mcp.readonly=true: mutating tools share /mcp"
                    + " with every read and no per-principal write policy has been reviewed");
        }
        String read = requireScope(oauth.getReadScope(), "read-scope");
        String admin = requireScope(oauth.getAdminScope(), "admin-scope");
        String audit = requireScope(oauth.getAuditScope(), "audit-scope");

        List<SignatureAlgorithm> algorithms = new ArrayList<>();
        for (String name : oauth.getJwsAlgorithms()) {
            SignatureAlgorithm algorithm = SignatureAlgorithm.from(trim(name).toUpperCase(Locale.ROOT));
            if (algorithm == null) {
                throw new IllegalStateException("explorer.mcp.oauth.jws-algorithms: unsupported algorithm " + name
                        + " (asymmetric JWS only, e.g. RS256, ES256, PS256)");
            }
            algorithms.add(algorithm);
        }
        if (algorithms.isEmpty()) algorithms.add(SignatureAlgorithm.RS256);

        McpOAuthProtectedResourceMetadata metadata = new McpOAuthProtectedResourceMetadata(
                resource, issuer, List.of(read, admin, audit), oauth.getToolScopes().values(), allowHttp);
        return new McpOAuthSettings(issuer, blank(jwks) ? null : jwks, audience, metadata.resourceUri(),
                read, admin, audit, List.copyOf(algorithms), metadata);
    }

    private static String requireScope(String scope, String name) {
        String value = trim(scope);
        if (value.isEmpty() || value.contains(" ")) {
            throw new IllegalStateException("explorer.mcp.oauth." + name + " must be a single non-blank scope");
        }
        return value;
    }

    static void requireUrl(String value, String name, boolean allowHttp) {
        URI uri;
        try {
            uri = URI.create(value);
        } catch (IllegalArgumentException exception) {
            throw new IllegalStateException(name + " is not a URL: " + value, exception);
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        boolean schemeOk = "https".equals(scheme) || (allowHttp && "http".equals(scheme));
        if (!schemeOk || uri.getHost() == null || uri.getUserInfo() != null || uri.getFragment() != null) {
            throw new IllegalStateException(name + " must be an HTTPS URL without credentials or fragment"
                    + (allowHttp ? " (http is accepted while explorer.mcp.require-tls=false)" : ""));
        }
    }

    private static String firstNonBlank(String... values) {
        for (String value : values) if (!blank(value)) return value.trim();
        return null;
    }

    private static boolean blank(String value) { return value == null || value.isBlank(); }

    private static String trim(String value) { return value == null ? "" : value.trim(); }
}
