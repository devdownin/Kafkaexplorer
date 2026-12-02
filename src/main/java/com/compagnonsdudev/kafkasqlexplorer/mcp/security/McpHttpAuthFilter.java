// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.security;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * Fail-closed bearer-token and transport-security boundary for the HTTP MCP surface.
 * Production MCP requires TLS; local compose explicitly opts out for loopback development.
 */
public final class McpHttpAuthFilter extends OncePerRequestFilter {
    public static final String IDENTITY_ATTRIBUTE = McpHttpAuthFilter.class.getName() + ".identity";
    private final String configuredToken;
    private final boolean requireTls;
    private final org.springframework.security.oauth2.jwt.JwtDecoder jwtDecoder;
    private final String requiredAudience;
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
        this.requiredAudience = null;
    }

    /** OAuth mode never accepts the legacy shared token as a fallback. */
    public McpHttpAuthFilter(org.springframework.security.oauth2.jwt.JwtDecoder jwtDecoder,
                             String requiredAudience, boolean requireTls) {
        this.configuredToken = "";
        this.requireTls = requireTls;
        this.jwtDecoder = java.util.Objects.requireNonNull(jwtDecoder);
        this.requiredAudience = java.util.Objects.requireNonNull(requiredAudience);
    }

    /**
     * Which requests this boundary covers. {@code true} means <em>skip the filter</em>, and reading
     * that the other way round is what shipped: the {@code /api/mcp/**} branch returned {@code true}
     * — no token — for {@code try}, {@code toggle}, {@code quarantine} and {@code approve}, the four
     * endpoints that change what this server does, while every ordinary console read answered 401 to
     * a page that sends no header. {@code McpHttpAuthFilterTest} asserted the opposite from the
     * first commit and failed on every build since.
     *
     * <p>So: {@code /mcp} is always covered. Under {@code /api/mcp/**} a privileged request is
     * covered and an ordinary console read is not — the console is this application's own screen and
     * answers to whatever protects the application, while a browser has no bearer token to offer.
     *
     * <p><b>Privilege is decided by exclusion, not by a list of paths.</b> Any non-GET under
     * {@code /api/mcp/**} changes state, so an endpoint added later is covered by default rather
     * than left open by an omission nobody notices. The one privileged read is named instead:
     * {@code /calls/replay} reads the audit topic — every call and every refusal, not the live ring
     * the screen already shows.
     */
    @Override protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        String context = request.getContextPath();
        if (context != null && !context.isEmpty() && path.startsWith(context)) path = path.substring(context.length());
        if ("/mcp".equals(path) || path.startsWith("/mcp/")) return false;
        if (!path.startsWith("/api/mcp/")) return true;
        if (!"GET".equalsIgnoreCase(request.getMethod())) return false;
        return !"/api/mcp/calls/replay".equals(path);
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
            if (supplied == null) {
                unauthorized(response);
                return;
            }
            try {
                org.springframework.security.oauth2.jwt.Jwt jwt = jwtDecoder.decode(supplied);
                if (!jwt.getAudience().contains(requiredAudience) || jwt.getSubject() == null
                        || jwt.getSubject().isBlank() || jwt.getIssuer() == null) {
                    unauthorized(response);
                    return;
                }
                String requiredScope = request.getRequestURI().startsWith(request.getContextPath() + "/mcp")
                        ? "mcp:invoke" : "mcp:admin";
                String scopes = jwt.getClaimAsString("scope");
                java.util.Set<String> granted = new java.util.HashSet<>();
                if (scopes != null) granted.addAll(java.util.Arrays.asList(scopes.split("\\s+")));
                java.util.List<String> scp = jwt.getClaimAsStringList("scp");
                if (scp != null) granted.addAll(scp);
                if (!granted.contains(requiredScope)) {
                    response.setStatus(HttpServletResponse.SC_FORBIDDEN);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"error\":\"mcp_insufficient_scope\"}");
                    return;
                }
                identity = "oauth:" + identityOf(jwt.getIssuer() + "|" + jwt.getSubject()).substring(7);
            } catch (org.springframework.security.oauth2.jwt.JwtException exception) {
                unauthorized(response);
                return;
            }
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

    private static boolean isMcpEndpoint(HttpServletRequest request) {
        String path = request.getRequestURI();
        String context = request.getContextPath();
        if (context != null && !context.isEmpty() && path.startsWith(context)) path = path.substring(context.length());
        return "/mcp".equals(path) || path.startsWith("/mcp/");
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
