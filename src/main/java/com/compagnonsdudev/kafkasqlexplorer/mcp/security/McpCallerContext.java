// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.security;

import java.util.Optional;

/**
 * Request-local authenticated MCP identity used by server-side continuation state.
 *
 * <p>The HTTP filter installs the identity before Spring AI dispatches a tool. Keeping it request
 * local means a resume token can be bound to the credential that created it without putting the
 * credential into the tool arguments, the token itself, or the audit trail.
 */
public final class McpCallerContext {

    private static final String LOCAL = "local";
    private static final ThreadLocal<String> CURRENT = new ThreadLocal<>();
    // Only the validated OAuth JWT decoder populates these claims.
    private static final ThreadLocal<java.util.Set<String>> VERIFIED_SCOPES = new ThreadLocal<>();

    private McpCallerContext() {
    }

    public static void set(String identity) {
        CURRENT.set(identity == null || identity.isBlank() ? LOCAL : identity);
        VERIFIED_SCOPES.remove();
    }

    /** Used exclusively by the JWT verification boundary, never for unverified headers. */
    public static void setVerified(String identity, java.util.Set<String> verifiedScopes) {
        set(identity);
        VERIFIED_SCOPES.set(java.util.Set.copyOf(verifiedScopes));
    }

    /** Empty is not proof of JWT authentication; callers cannot invent these scopes. */
    public static java.util.Set<String> verifiedScopes() {
        java.util.Set<String> value = VERIFIED_SCOPES.get();
        return value == null ? java.util.Set.of() : value;
    }

    public static String identity() {
        String identity = CURRENT.get();
        return identity == null || identity.isBlank() ? LOCAL : identity;
    }

    /**
     * The authenticated identity, or empty when this thread carries none.
     *
     * <p>{@link #identity()} answers {@code local} for a caller that never presented a credential,
     * which is what a resume token needs — an owner, whoever it is. A guard needs the other
     * question: <em>is</em> there a credential behind this call? Quarantine and the rate limit were
     * keyed on the MCP session id for want of it, and a session id changes when a client
     * reconnects, so the lever an incident turns on was one reconnect away from being lifted.
     */
    public static Optional<String> authenticated() {
        String identity = CURRENT.get();
        return identity == null || identity.isBlank() || LOCAL.equals(identity)
                ? Optional.empty()
                : Optional.of(identity);
    }

    /**
     * What the caller declared about itself, for a transport that has no {@code initialize} to read it
     * from. MCP 2026-07-28 sends {@code clientInfo} in {@code _meta} on every request, and the 2025
     * handler this module reuses asks an exchange that a stateless request does not have — so without
     * this a 2026 call was audited with no client at all, and the console's client list could not tell
     * the agents apart.
     */
    private static final ThreadLocal<String> CLIENT = new ThreadLocal<>();

    public static <T> T withClient(String client, java.util.function.Supplier<T> body) {
        String previous = CLIENT.get();
        if (client == null || client.isBlank()) CLIENT.remove(); else CLIENT.set(client);
        try {
            return body.get();
        } finally {
            if (previous == null) CLIENT.remove(); else CLIENT.set(previous);
        }
    }

    public static Optional<String> client() {
        String client = CLIENT.get();
        return client == null || client.isBlank() ? Optional.empty() : Optional.of(client);
    }

    public static void clear() {
        CURRENT.remove();
        VERIFIED_SCOPES.remove();
        CLIENT.remove();
    }
}
