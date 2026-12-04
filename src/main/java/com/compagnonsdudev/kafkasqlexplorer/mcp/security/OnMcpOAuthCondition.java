// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.security;

import org.springframework.context.annotation.Condition;
import org.springframework.context.annotation.ConditionContext;
import org.springframework.core.type.AnnotatedTypeMetadata;

/**
 * MCP is on and asks for OAuth — {@code auth-mode: oauth2}, or the older {@code oauth.enabled}.
 *
 * <p>A condition rather than {@code @ConditionalOnProperty}, because the switch has two spellings
 * and the metadata endpoint keyed on one of them while the filter keyed on the other: a deployment
 * on {@code auth-mode: oauth2} validated tokens and published no metadata for a client to find.
 */
public final class OnMcpOAuthCondition implements Condition {
    @Override
    public boolean matches(ConditionContext context, AnnotatedTypeMetadata metadata) {
        var env = context.getEnvironment();
        if (!env.getProperty("explorer.mcp.enabled", Boolean.class, false)) return false;
        return "oauth2".equalsIgnoreCase(env.getProperty("explorer.mcp.auth-mode", "bearer").trim())
                || env.getProperty("explorer.mcp.oauth.enabled", Boolean.class, false);
    }
}
