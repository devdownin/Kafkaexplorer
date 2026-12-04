// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.security;

import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtDecoderInitializationException;
import org.springframework.security.oauth2.jwt.JwtException;

import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

/** The OAuth branch of {@link McpHttpAuthFilter}, against an injected decoder. */
class McpOAuthFilterTest {
    private static final String RESOURCE = "https://kafka.example.test/mcp";
    private static final String METADATA = "https://kafka.example.test/.well-known/oauth-protected-resource/mcp";
    private static final McpHttpAuthFilter.OAuthPolicy POLICY = new McpHttpAuthFilter.OAuthPolicy(
            RESOURCE, "mcp.read", "mcp.admin", "mcp.audit", METADATA);

    @AfterEach void clear() { McpCallerContext.clear(); }

    private static Jwt.Builder token() {
        return Jwt.withTokenValue("valid").header("alg", "RS256")
                .issuer("https://issuer.example.test").subject("operator")
                .audience(List.of(RESOURCE))
                .issuedAt(Instant.now().minusSeconds(10)).expiresAt(Instant.now().plusSeconds(300));
    }

    private static McpHttpAuthFilter filter(Jwt jwt) {
        return new McpHttpAuthFilter(value -> {
            if (!"valid".equals(value)) throw new BadJwtException("invalid token");
            return jwt;
        }, POLICY, false);
    }

    private static McpHttpAuthFilter filter(String scopes) {
        return filter(token().claim("scope", scopes).build());
    }

    private record Outcome(MockHttpServletResponse response, String identity, Set<String> scopes) {
        int status() { return response.getStatus(); }
        String challenge() { return response.getHeader("WWW-Authenticate"); }
        boolean reached() { return identity != null; }
    }

    private static Outcome call(McpHttpAuthFilter filter, String method, String path, String token) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        if (token != null) request.addHeader("Authorization", "Bearer " + token);
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicReference<String> identity = new AtomicReference<>();
        AtomicReference<Set<String>> scopes = new AtomicReference<>();
        filter.doFilter(request, response, new MockFilterChain() {
            @Override public void doFilter(ServletRequest req, ServletResponse res) {
                identity.set(McpCallerContext.identity());
                scopes.set(McpCallerContext.verifiedScopes());
            }
        });
        assertEquals("local", McpCallerContext.identity(), "the context must not outlive the request");
        assertTrue(McpCallerContext.verifiedScopes().isEmpty());
        return new Outcome(response, identity.get(), scopes.get());
    }

    @Test void readScopeReachesTheTransportAndRecordsVerifiedScopes() throws Exception {
        Outcome outcome = call(filter("mcp.read kafka.topics.inspect"), "POST", "/mcp", "valid");
        assertEquals(200, outcome.status());
        assertTrue(outcome.identity().startsWith("oauth:"));
        assertFalse(outcome.identity().contains("operator"), "the subject is pseudonymised");
        // What the per-tool authorizer reads: before this, nothing ever set it and every tool was refused.
        assertEquals(Set.of("mcp.read", "kafka.topics.inspect"), outcome.scopes());
    }

    @Test void scpClaimAsAListIsReadToo() throws Exception {
        Outcome outcome = call(filter(token().claim("scp", List.of("mcp.read")).build()), "POST", "/mcp", "valid");
        assertEquals(200, outcome.status());
    }

    @Test void missingTokenIsChallengedWithTheResourceMetadataAndTheScope() throws Exception {
        Outcome outcome = call(filter("mcp.read"), "POST", "/mcp", null);
        assertEquals(401, outcome.status());
        assertFalse(outcome.reached());
        assertEquals("Bearer realm=\"mcp\", scope=\"mcp.read\", resource_metadata=\"" + METADATA + "\"",
                outcome.challenge());
    }

    @Test void invalidTokenIsInvalidTokenNotAStaticFallback() throws Exception {
        for (String token : List.of("invalid", "dev-only-mcp-token")) {
            Outcome outcome = call(filter("mcp.read"), "POST", "/mcp", token);
            assertEquals(401, outcome.status());
            assertFalse(outcome.reached());
            assertTrue(outcome.challenge().contains("error=\"invalid_token\""));
            assertTrue(outcome.challenge().contains("resource_metadata=\"" + METADATA + "\""));
        }
    }

    @Test void tokenForAnotherResourceIsRefused() throws Exception {
        Jwt other = token().audience(List.of("https://other.example.test/mcp")).claim("scope", "mcp.read").build();
        Outcome outcome = call(filter(other), "POST", "/mcp", "valid");
        assertEquals(401, outcome.status());
        assertTrue(outcome.challenge().contains("invalid_token"));
    }

    @Test void insufficientScopeIsA403StepUpChallenge() throws Exception {
        Outcome outcome = call(filter("mcp.admin"), "POST", "/mcp", "valid");
        assertEquals(403, outcome.status());
        assertFalse(outcome.reached());
        String challenge = outcome.challenge();
        assertTrue(challenge.contains("error=\"insufficient_scope\""), challenge);
        assertTrue(challenge.contains("scope=\"mcp.read\""), challenge);
        assertTrue(challenge.contains("resource_metadata=\"" + METADATA + "\""), challenge);
    }

    @Test void privilegedConsoleCallsNeedTheAdminScope() throws Exception {
        assertEquals(403, call(filter("mcp.read"), "POST", "/api/mcp/try/kex_list_topics", "valid").status());
        assertEquals(200, call(filter("mcp.admin"), "POST", "/api/mcp/toggle/readonly", "valid").status());
    }

    @Test void auditReplayNeedsTheAuditScopeWhichAdminImplies() throws Exception {
        assertEquals(403, call(filter("mcp.read"), "GET", "/api/mcp/calls/replay", "valid").status());
        assertEquals(200, call(filter("mcp.audit"), "GET", "/api/mcp/calls/replay", "valid").status());
        assertEquals(200, call(filter("mcp.admin"), "GET", "/api/mcp/calls/replay", "valid").status());
    }

    @Test void consoleReadsAreNotConcerned() throws Exception {
        Outcome outcome = call(filter("mcp.read"), "GET", "/api/mcp/catalog", null);
        assertEquals(200, outcome.status());
    }

    @Test void anUnreachableIdentityProviderIsA503NotA401() throws Exception {
        for (RuntimeException failure : List.of(
                new JwtException("Couldn't retrieve remote JWK set"),
                new JwtDecoderInitializationException("issuer metadata unavailable", new RuntimeException()))) {
            JwtDecoder decoder = value -> { throw failure; };
            McpHttpAuthFilter filter = new McpHttpAuthFilter(decoder, POLICY, false);
            Outcome outcome = call(filter, "POST", "/mcp", "valid");
            assertEquals(503, outcome.status(), failure.getClass().getSimpleName());
            assertFalse(outcome.reached());
        }
    }

    @Test void tlsIsStillRequiredBeforeTheTokenIsRead() throws Exception {
        McpHttpAuthFilter filter = new McpHttpAuthFilter(value -> { throw new AssertionError("decoded"); }, POLICY, true);
        assertEquals(426, call(filter, "POST", "/mcp", "valid").status());
    }

    @Test void grantedScopesIgnoresBlanksAndMixesBothClaims() {
        Jwt jwt = token().claim("scope", "  mcp.read   mcp.audit ").claim("scp", "kafka.x").build();
        assertEquals(Set.of("mcp.read", "mcp.audit", "kafka.x"), McpHttpAuthFilter.grantedScopes(jwt));
    }
}
