// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.security;

import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtDecoderInitializationException;
import org.springframework.security.oauth2.jwt.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.server.PathContainer;
import org.springframework.http.server.RequestPath;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.List;

/**
 * Fail-closed bearer-token and transport-security boundary for the HTTP MCP surface.
 * Production MCP requires TLS; local compose explicitly opts out for loopback development.
 */
public final class McpHttpAuthFilter extends OncePerRequestFilter {
    public static final String IDENTITY_ATTRIBUTE = McpHttpAuthFilter.class.getName() + ".identity";
    private final String configuredToken;
    private final boolean requireTls;
    private final JwtDecoder jwtDecoder;
    private final OAuthPolicy oauth;
    private java.util.Set<String> allowedOrigins = java.util.Set.of();

    /**
     * The browser origins {@code /mcp} accepts. The MCP specification requires the server to check
     * {@code Origin} and answer 403 to one it does not recognise, and Spring AI's WebMvc transport
     * does not: its security validator defaults to {@code NOOP} and no auto-configuration sets one.
     * Without this check a page the operator merely visits can drive a local MCP server through the
     * browser (DNS rebinding) — the bearer token stops it only while it stays secret, and a
     * development stack ships a default one.
     */
    public void setAllowedOrigins(java.util.Collection<String> origins) {
        java.util.Set<String> normalised = new java.util.HashSet<>();
        if (origins != null) {
            for (String origin : origins) {
                String value = normaliseOrigin(origin);
                if (value != null) normalised.add(value);
            }
        }
        this.allowedOrigins = java.util.Set.copyOf(normalised);
    }

    static String normaliseOrigin(String origin) {
        if (origin == null) return null;
        String value = origin.trim().toLowerCase(java.util.Locale.ROOT);
        while (value.endsWith("/")) value = value.substring(0, value.length() - 1);
        return value.isEmpty() ? null : value;
    }

    public McpHttpAuthFilter(String configuredToken) { this(configuredToken, true); }

    public McpHttpAuthFilter(String configuredToken, boolean requireTls) {
        this.configuredToken = configuredToken == null ? "" : configuredToken.trim();
        this.requireTls = requireTls;
        this.jwtDecoder = null;
        this.oauth = null;
    }

    /**
     * What OAuth mode checks beyond the signature: the audience the token must name (RFC 8707 —
     * a token issued for another resource is refused even when the issuer signed it), the scope
     * each surface requires, and the RFC 9728 metadata URL every challenge advertises so a client
     * can find the authorization server without being told.
     */
    public record OAuthPolicy(String audience, String readScope, String adminScope, String auditScope,
                              String resourceMetadataUrl) {
        public OAuthPolicy {
            java.util.Objects.requireNonNull(audience);
            java.util.Objects.requireNonNull(readScope);
            java.util.Objects.requireNonNull(adminScope);
            java.util.Objects.requireNonNull(auditScope);
            java.util.Objects.requireNonNull(resourceMetadataUrl);
        }

        public static OAuthPolicy of(McpOAuthSettings settings) {
            return new OAuthPolicy(settings.audience(), settings.readScope(), settings.adminScope(),
                    settings.auditScope(), settings.metadata().metadataUrl());
        }
    }

    /** OAuth mode never accepts the legacy shared token as a fallback. */
    public McpHttpAuthFilter(JwtDecoder jwtDecoder, OAuthPolicy policy, boolean requireTls) {
        this.configuredToken = "";
        this.requireTls = requireTls;
        this.jwtDecoder = java.util.Objects.requireNonNull(jwtDecoder);
        this.oauth = java.util.Objects.requireNonNull(policy);
    }

    /**
     * Which requests this boundary covers. {@code true} means <em>skip the filter</em>, and reading
     * that the other way round is what shipped: the {@code /api/mcp/**} branch returned {@code true}
     * — no token — for {@code try}, {@code toggle}, {@code quarantine} and {@code approve}, the four
     * endpoints that change what this server does, while every ordinary console read answered 401 to
     * a page that sends no header. {@code McpHttpAuthFilterTest} asserted the opposite from the
     * first commit and failed on every build since.
     *
     * <p>So everything this filter is mapped to is covered, except the console's own reads: they are
     * this application's screen and answer to whatever protects the application, and the page sends
     * them without a token.
     *
     * <p><b>What is open is a list; what is covered is everything else.</b> The first version named
     * the one privileged read instead, which left every read added later open until somebody thought
     * of it. A console read missing from {@link #PUBLIC_READS} answers 401 on the first try, which is
     * the omission that gets noticed.
     */
    @Override protected boolean shouldNotFilter(HttpServletRequest request) {
        return "GET".equalsIgnoreCase(request.getMethod()) && matches(PUBLIC_READS, request);
    }

    /** The reads {@code Mcp.tsx} makes with no credential. Adding one here publishes it. */
    private static final List<PathPattern> PUBLIC_READS = patterns(
            "/api/mcp/status", "/api/mcp/catalog", "/api/mcp/catalog/client-config", "/api/mcp/calls",
            "/api/mcp/stats", "/api/mcp/clients", "/api/mcp/overrides", "/api/mcp/surfaces",
            "/api/mcp/skills", "/api/mcp/skills/{name}");
    private static final List<PathPattern> MCP_ENDPOINT = patterns("/mcp", "/mcp/**");
    private static final List<PathPattern> AUDIT_REPLAY = patterns("/api/mcp/calls/replay");

    private static List<PathPattern> patterns(String... patterns) {
        return java.util.Arrays.stream(patterns).map(PathPatternParser.defaultInstance::parse).toList();
    }

    /**
     * Matched with Spring's own path patterns, not on the raw request URI: the router decodes a
     * segment and drops its parameters before matching, so a string comparison here would disagree
     * with it about which endpoint a request reaches.
     */
    private static boolean matches(List<PathPattern> patterns, HttpServletRequest request) {
        PathContainer path = RequestPath.parse(request.getRequestURI(), request.getContextPath())
                .pathWithinApplication();
        return patterns.stream().anyMatch(pattern -> pattern.matches(path));
    }

    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                                FilterChain filterChain) throws ServletException, IOException {
        // Before the transport and the credential: a foreign page is refused whatever it presents,
        // and a 403 tells it nothing about whether the token it guessed was right. The console's own
        // calls under /api/mcp/** come from this application's page and are not concerned.
        String origin = request.getHeader("Origin");
        if (origin != null && isMcpEndpoint(request) && !allowedOrigins.contains(normaliseOrigin(origin))) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType("application/json");
            response.getWriter().write("{\"error\":\"mcp_origin_forbidden\",\"message\":\"this Origin is not in explorer.mcp.allowed-origins\"}");
            return;
        }
        if (requireTls && !request.isSecure()) {
            response.setStatus(HttpServletResponse.SC_UPGRADE_REQUIRED);
            response.setHeader("Upgrade", "TLS/1.2, TLS/1.3");
            response.setContentType("application/json");
            response.getWriter().write("{\"error\":\"mcp_tls_required\",\"message\":\"the MCP HTTP endpoint requires TLS\"}");
            return;
        }
        String supplied = bearerToken(request);
        String identity;
        if (jwtDecoder != null) {
            String requiredScope = requiredScope(request);
            if (supplied == null) {
                // No error code: RFC 6750 §3.1 keeps it for a request that presented a credential.
                challenge(response, HttpServletResponse.SC_UNAUTHORIZED, null, requiredScope, null,
                        "{\"error\":\"mcp_unauthorized\"}");
                return;
            }
            Jwt jwt;
            try {
                jwt = jwtDecoder.decode(supplied);
            } catch (BadJwtException exception) {
                // Signature, issuer, expiry or audience: the token is the problem, and a fresh one
                // is the cure. The reason stays in the log, not in a header an attacker reads.
                if (logger.isDebugEnabled()) logger.debug("MCP OAuth: token refused: " + exception.getMessage());
                invalidToken(response, requiredScope);
                return;
            } catch (JwtException | JwtDecoderInitializationException exception) {
                // The keys or the issuer's metadata could not be fetched. Answering 401 here sends
                // every client to re-authenticate against an identity provider that is the thing
                // that is down; 503 says the server cannot check, which is the truth.
                logger.warn("MCP OAuth: cannot validate the token: " + exception.getMessage());
                response.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
                response.setContentType("application/json");
                response.getWriter().write("{\"error\":\"mcp_oauth_unavailable\",\"message\":\"the identity provider's signing keys could not be retrieved\"}");
                return;
            }
            if (jwt.getAudience() == null || !jwt.getAudience().contains(oauth.audience())
                    || jwt.getSubject() == null || jwt.getSubject().isBlank() || jwt.getIssuer() == null) {
                invalidToken(response, requiredScope);
                return;
            }
            java.util.Set<String> granted = grantedScopes(jwt);
            if (!satisfies(granted, requiredScope)) {
                challenge(response, HttpServletResponse.SC_FORBIDDEN, "insufficient_scope", requiredScope,
                        "this operation requires the scope " + requiredScope,
                        "{\"error\":\"mcp_insufficient_scope\",\"scope\":\"" + requiredScope + "\"}");
                return;
            }
            identity = "oauth:" + identityOf(jwt.getIssuer() + "|" + jwt.getSubject()).substring(7);
            request.setAttribute(IDENTITY_ATTRIBUTE, identity);
            McpCallerContext.setVerified(identity, granted);
            try { filterChain.doFilter(request, response); }
            finally { McpCallerContext.clear(); request.removeAttribute(IDENTITY_ATTRIBUTE); }
            return;
        } else {
            if (configuredToken.isEmpty()) {
                response.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
                response.setHeader("WWW-Authenticate", "Bearer");
                response.setContentType("application/json");
                response.getWriter().write("{\"error\":\"mcp_auth_not_configured\",\"message\":\"EXPLORER_MCP_AUTH_TOKEN must be configured before the HTTP MCP surface is enabled.\"}");
                return;
            }
            if (supplied == null || !constantTimeEquals(configuredToken, supplied)) {
                unauthorized(response);
                return;
            }
            identity = identityOf(supplied);
        }
        request.setAttribute(IDENTITY_ATTRIBUTE, identity);
        McpCallerContext.set(identity);
        try { filterChain.doFilter(request, response); }
        finally { McpCallerContext.clear(); request.removeAttribute(IDENTITY_ATTRIBUTE); }
    }

    /**
     * The scope each surface asks for: the transport needs the read scope, the audit replay the
     * audit scope, and every other privileged console call the admin scope.
     */
    private String requiredScope(HttpServletRequest request) {
        if (isMcpEndpoint(request)) return oauth.readScope();
        return matches(AUDIT_REPLAY, request) ? oauth.auditScope() : oauth.adminScope();
    }

    /**
     * The one hierarchy this server defines, which the MCP authorization specification requires a
     * server to honour once it has one: whoever may change the server may read its audit trail.
     * The admin scope does not imply the read scope — operating the console is not invoking tools.
     */
    private boolean satisfies(java.util.Set<String> granted, String required) {
        return granted.contains(required)
                || (required.equals(oauth.auditScope()) && granted.contains(oauth.adminScope()));
    }

    /** {@code scope} as RFC 8693 / 9068 write it (space-separated), or {@code scp} as a list or a string. */
    static java.util.Set<String> grantedScopes(Jwt jwt) {
        java.util.Set<String> granted = new java.util.HashSet<>();
        Object scope = jwt.getClaims().get("scope");
        Object scp = jwt.getClaims().get("scp");
        for (Object claim : new Object[] {scope, scp}) {
            if (claim instanceof String text) {
                for (String part : text.trim().split("\\s+")) if (!part.isEmpty()) granted.add(part);
            } else if (claim instanceof java.util.Collection<?> values) {
                for (Object value : values) if (value != null && !value.toString().isBlank()) granted.add(value.toString().trim());
            }
        }
        return granted;
    }

    private void invalidToken(HttpServletResponse response, String requiredScope) throws IOException {
        challenge(response, HttpServletResponse.SC_UNAUTHORIZED, "invalid_token", requiredScope,
                "the access token is invalid, expired or not issued for this resource",
                "{\"error\":\"mcp_unauthorized\"}");
    }

    /** An RFC 6750 challenge carrying the RFC 9728 metadata URL, as the MCP authorization specification asks. */
    private void challenge(HttpServletResponse response, int status, String error, String scope,
                           String description, String body) throws IOException {
        StringBuilder header = new StringBuilder("Bearer realm=\"mcp\"");
        if (error != null) header.append(", error=\"").append(error).append('"');
        if (description != null) header.append(", error_description=\"").append(description).append('"');
        header.append(", scope=\"").append(scope).append('"');
        header.append(", resource_metadata=\"").append(oauth.resourceMetadataUrl()).append('"');
        response.setStatus(status);
        response.setHeader("WWW-Authenticate", header.toString());
        response.setContentType("application/json");
        response.getWriter().write(body);
    }

    private static boolean isMcpEndpoint(HttpServletRequest request) {
        return matches(MCP_ENDPOINT, request);
    }

    private static void unauthorized(HttpServletResponse response) throws IOException {
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        response.setHeader("WWW-Authenticate", "Bearer realm=\"mcp\"");
        response.setContentType("application/json");
        response.getWriter().write("{\"error\":\"mcp_unauthorized\"}");
    }

    static String bearerToken(HttpServletRequest request) {
        String authorization = request.getHeader("Authorization");
        if (authorization == null) return null;
        int separator = authorization.indexOf(' ');
        if (separator <= 0 || !"Bearer".equalsIgnoreCase(authorization.substring(0, separator))) return null;
        String token = authorization.substring(separator + 1).trim();
        return token.isEmpty() ? null : token;
    }
    static String identityOf(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(64);
            for (byte b : digest) hex.append(String.format("%02x", b));
            return "bearer:" + hex;
        } catch (NoSuchAlgorithmException e) { throw new IllegalStateException("JDK SHA-256 is required", e); }
    }
    private static boolean constantTimeEquals(String expected, String supplied) {
        return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), supplied.getBytes(StandardCharsets.UTF_8));
    }
}
