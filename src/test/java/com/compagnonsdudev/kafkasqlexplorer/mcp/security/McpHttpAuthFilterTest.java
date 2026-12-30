// SPDX-License-Identifier: AGPL-3.0-or-later
package com.compagnonsdudev.kafkasqlexplorer.mcp.security;

import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class McpHttpAuthFilterTest {
    private static final String TOKEN = "test-secret-token";
    private final McpHttpAuthFilter filter = new McpHttpAuthFilter(TOKEN);

    @AfterEach
    void clearContext() {
        McpCallerContext.clear();
    }

    @Test
    void mcpEndpointRejectsMissingBearerToken() throws Exception {
        MockHttpServletRequest request = request("/mcp", "POST");
        request.setSecure(true);
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, new MockFilterChain());
        assertEquals(401, response.getStatus());
    }

    @Test
    void productionFilterRejectsCleartextBeforeCredentialProcessing() throws Exception {
        MockHttpServletRequest request = request("/mcp", "POST");
        request.addHeader("Authorization", "Bearer " + TOKEN);
        MockHttpServletResponse response = new MockHttpServletResponse();
        RecordingFilterChain chain = new RecordingFilterChain();
        filter.doFilter(request, response, chain);
        assertEquals(426, response.getStatus());
        assertFalse(chain.called);
    }

    @Test
    void developmentModeCanExplicitlyAcceptCleartext() throws Exception {
        MockHttpServletRequest request = request("/mcp", "POST");
        request.addHeader("Authorization", "Bearer " + TOKEN);
        MockHttpServletResponse response = new MockHttpServletResponse();
        RecordingFilterChain chain = new RecordingFilterChain();
        new McpHttpAuthFilter(TOKEN, false).doFilter(request, response, chain);
        assertTrue(chain.called);
        assertEquals(McpHttpAuthFilter.identityOf(TOKEN), chain.identity);
        assertEquals("local", McpCallerContext.identity());
    }

    @Test
    void mcpEndpointAcceptsConfiguredBearerTokenOverTls() throws Exception {
        MockHttpServletRequest request = request("/mcp", "POST");
        request.setSecure(true);
        request.addHeader("Authorization", "Bearer " + TOKEN);
        MockHttpServletResponse response = new MockHttpServletResponse();
        RecordingFilterChain chain = new RecordingFilterChain();
        filter.doFilter(request, response, chain);
        assertTrue(chain.called);
        assertEquals(McpHttpAuthFilter.identityOf(TOKEN), chain.identity);
        assertEquals("local", McpCallerContext.identity());
    }

    @Test
    void privilegedEndpointsAreProtected() throws Exception {
        assertProtected(request("/api/mcp/try/kex_list_topics", "POST"));
        assertProtected(request("/api/mcp/approve/kex_create_metric", "POST"));
        assertProtected(request("/api/mcp/calls/replay", "GET"));
        assertProtected(request("/api/mcp/toggle/readonly", "POST"));
        assertProtected(request("/api/mcp/quarantine/session%3Aabc", "POST"));
    }

    /**
     * Privilege is decided by exclusion, so an endpoint this filter has never heard of is covered
     * the moment it changes state — the failure mode a list of paths has is that nobody adds to it.
     */
    @Test
    void anEndpointAddedLaterIsProtectedByDefault() throws Exception {
        assertProtected(request("/api/mcp/some-future-switch", "POST"));
        assertProtected(request("/api/mcp/catalog", "DELETE"));
    }

    /** A read is no exception: open is what somebody wrote down, never what nobody thought about. */
    @Test
    void aReadAddedLaterIsProtectedByDefault() throws Exception {
        assertProtected(request("/api/mcp/some-future-read", "GET"));
        assertProtected(request("/api/mcp/calls/export", "GET"));
        assertProtected(request("/api/mcp/skills/kafka-incident-triage/source", "GET"));
    }

    /** The router decodes a path before matching it, so the boundary has to read it the same way. */
    @Test
    void anotherSpellingOfAProtectedPathIsStillProtected() throws Exception {
        assertProtected(request("/mc%70", "POST"));
        assertProtected(request("/api/mc%70/calls/replay", "GET"));
        assertProtected(request("/api/mcp/calls/repla%79", "GET"));
        assertProtected(request("/api/mcp/calls/replay;x=1", "GET"));
    }

    @Test
    void aForeignOriginIsRefusedOnAnotherSpellingOfTheEndpoint() throws Exception {
        MockHttpServletRequest request = request("/mc%70", "POST");
        request.setSecure(true);
        request.addHeader("Authorization", "Bearer " + TOKEN);
        request.addHeader("Origin", "https://evil.example");
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, new RecordingFilterChain());
        assertEquals(403, response.getStatus());
    }

    /**
     * The console's reads carry no token because the page cannot hold one: it is this application's
     * own screen, served to a browser, and protecting it here would only make the MCP screen answer
     * 401 to itself.
     */
    @Test
    void consoleReadsAreLeftToTheApplicationsOwnAccessControl() throws Exception {
        for (String path : new String[] {"/api/mcp/status", "/api/mcp/catalog", "/api/mcp/calls",
                "/api/mcp/stats", "/api/mcp/clients", "/api/mcp/overrides", "/api/mcp/surfaces",
                "/api/mcp/catalog/client-config", "/api/mcp/skills", "/api/mcp/skills/kafka-incident-triage"}) {
            MockHttpServletRequest request = request(path, "GET");
            request.setSecure(true);
            MockHttpServletResponse response = new MockHttpServletResponse();
            RecordingFilterChain chain = new RecordingFilterChain();
            filter.doFilter(request, response, chain);
            assertTrue(chain.called, path + " must reach the controller without a bearer token");
            assertEquals(200, response.getStatus());
        }
    }

    @Test
    void aForeignBrowserOriginIsRefusedBeforeTheTokenIsRead() throws Exception {
        // A valid token and TLS do not help: the specification asks for a 403 on an unknown Origin,
        // and Spring AI's transport leaves that check to us (its validator defaults to NOOP).
        MockHttpServletRequest request = request("/mcp", "POST");
        request.setSecure(true);
        request.addHeader("Authorization", "Bearer " + TOKEN);
        request.addHeader("Origin", "https://evil.example");
        MockHttpServletResponse response = new MockHttpServletResponse();
        RecordingFilterChain chain = new RecordingFilterChain();
        filter.doFilter(request, response, chain);
        assertEquals(403, response.getStatus());
        assertTrue(response.getContentAsString().contains("mcp_origin_forbidden"));
        assertFalse(chain.called);
    }

    @Test
    void anAllowedOriginAndARequestWithoutOriginPassThrough() throws Exception {
        McpHttpAuthFilter configured = new McpHttpAuthFilter(TOKEN);
        configured.setAllowedOrigins(java.util.List.of(" https://Console.example/ "));
        for (String origin : new String[] {"https://console.example", null}) {
            MockHttpServletRequest request = request("/mcp", "POST");
            request.setSecure(true);
            request.addHeader("Authorization", "Bearer " + TOKEN);
            if (origin != null) request.addHeader("Origin", origin);
            RecordingFilterChain chain = new RecordingFilterChain();
            configured.doFilter(request, new MockHttpServletResponse(), chain);
            assertTrue(chain.called, "origin " + origin);
        }
    }

    @Test
    void theConsolesOwnCallsAreNotJudgedOnTheirOrigin() throws Exception {
        // The console's switches come from this application's page, which carries its own Origin.
        MockHttpServletRequest request = request("/api/mcp/tools/kex_list_topics/toggle", "POST");
        request.setSecure(true);
        request.addHeader("Authorization", "Bearer " + TOKEN);
        request.addHeader("Origin", "https://explorer.example");
        RecordingFilterChain chain = new RecordingFilterChain();
        filter.doFilter(request, new MockHttpServletResponse(), chain);
        assertTrue(chain.called);
    }

    @Test
    void anOpaqueNullOriginIsForeignToo() throws Exception {
        MockHttpServletRequest request = request("/mcp", "POST");
        request.setSecure(true);
        request.addHeader("Authorization", "Bearer " + TOKEN);
        request.addHeader("Origin", "null");
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, new RecordingFilterChain());
        assertEquals(403, response.getStatus());
    }

    private void assertProtected(MockHttpServletRequest request) throws Exception {
        request.setSecure(true);
        MockHttpServletResponse response = new MockHttpServletResponse();
        RecordingFilterChain chain = new RecordingFilterChain();
        filter.doFilter(request, response, chain);
        assertEquals(401, response.getStatus());
        assertFalse(chain.called);
    }

    private static MockHttpServletRequest request(String path, String method) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.setContextPath("");
        return request;
    }

    private static final class RecordingFilterChain extends MockFilterChain {
        private boolean called;
        private String identity;

        @Override
        public void doFilter(ServletRequest request, ServletResponse response) {
            called = true;
            identity = McpCallerContext.identity();
        }
    }
}
