// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.security;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtAudienceValidator;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.SupplierJwtDecoder;

import java.util.Locale;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "explorer.mcp", name = "enabled", havingValue = "true")
public class McpHttpSecurityConfiguration {
    private static final Logger log = LoggerFactory.getLogger(McpHttpSecurityConfiguration.class);

    @Bean
    FilterRegistrationBean<McpHttpAuthFilter> mcpHttpAuthFilter(McpProperties properties) {
        FilterRegistrationBean<McpHttpAuthFilter> registration = new FilterRegistrationBean<>();
        McpHttpAuthFilter filter;
        String mode = properties.getAuthMode() == null ? "bearer" : properties.getAuthMode().trim().toLowerCase(Locale.ROOT);
        if (McpOAuthSettings.isOAuth(properties)) {
            if (!"oauth2".equals(mode)) {
                log.warn("explorer.mcp.oauth.enabled is deprecated: set explorer.mcp.auth-mode=oauth2");
            }
            if (properties.getOauth2() != null && properties.getOauth2().getIssuerUri() != null
                    && !properties.getOauth2().getIssuerUri().isBlank()) {
                log.warn("explorer.mcp.oauth2.* is deprecated: move issuer-uri, jwk-set-uri and audience under explorer.mcp.oauth.*");
            }
            McpOAuthSettings settings = McpOAuthSettings.resolve(properties);
            if (properties.getAuthToken() != null && !properties.getAuthToken().isBlank()) {
                log.warn("explorer.mcp.auth-token is set but ignored: OAuth mode never accepts the static token");
            }
            filter = new McpHttpAuthFilter(jwtDecoder(settings), McpHttpAuthFilter.OAuthPolicy.of(settings),
                    properties.isRequireTls());
            log.info("MCP OAuth 2.1 resource server: issuer {}, audience {}, metadata {}",
                    settings.issuerUri(), settings.audience(), settings.metadata().metadataUrl());
        } else if ("bearer".equals(mode)) {
            filter = new McpHttpAuthFilter(properties.getAuthToken(), properties.isRequireTls());
        } else {
            throw new IllegalStateException("Unsupported explorer.mcp.auth-mode '" + properties.getAuthMode()
                    + "'; expected bearer or oauth2");
        }
        filter.setAllowedOrigins(properties.getAllowedOrigins());
        registration.setFilter(filter);
        registration.addUrlPatterns("/mcp", "/mcp/*", "/api/mcp/*");
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE);
        registration.setName("mcpHttpAuthFilter");
        return registration;
    }

    /**
     * Signature against the issuer's keys, then issuer, time and audience. With a {@code jwk-set-uri}
     * the keys are read from there; without one they are found through the issuer's own metadata
     * (RFC 8414, then OpenID discovery), <b>lazily</b>: resolving at startup would make the
     * identity provider a boot dependency, and an Explorer that cannot start because an IdP was
     * briefly down loses its UI as well as its MCP surface. Until it answers, a call gets a 503.
     */
    static JwtDecoder jwtDecoder(McpOAuthSettings settings) {
        OAuth2TokenValidator<Jwt> validator = new DelegatingOAuth2TokenValidator<>(
                JwtValidators.createDefaultWithIssuer(settings.issuerUri()),
                new JwtAudienceValidator(settings.audience()));
        if (settings.jwkSetUri() != null) {
            NimbusJwtDecoder decoder = NimbusJwtDecoder.withJwkSetUri(settings.jwkSetUri())
                    .jwsAlgorithms(algorithms -> { algorithms.clear(); algorithms.addAll(settings.jwsAlgorithms()); })
                    .build();
            decoder.setJwtValidator(validator);
            return decoder;
        }
        return new SupplierJwtDecoder(() -> {
            NimbusJwtDecoder decoder = NimbusJwtDecoder.withIssuerLocation(settings.issuerUri())
                    .jwsAlgorithms(algorithms -> { algorithms.clear(); algorithms.addAll(settings.jwsAlgorithms()); })
                    .build();
            decoder.setJwtValidator(validator);
            return decoder;
        });
    }
}
