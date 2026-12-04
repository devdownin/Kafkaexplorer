// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.security;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class McpOAuthSettingsTest {
    private static McpProperties oauth() {
        McpProperties properties = new McpProperties();
        properties.setAuthMode("oauth2");
        properties.getOauth().setIssuerUri("https://idp.example.test/realms/kafka");
        properties.getOauth().setResourceUri("https://kafka.example.test/mcp");
        return properties;
    }

    @Test void theAudienceDefaultsToTheResourceAsRfc8707Asks() {
        McpOAuthSettings settings = McpOAuthSettings.resolve(oauth());
        assertEquals("https://kafka.example.test/mcp", settings.audience());
        assertNull(settings.jwkSetUri(), "no JWKS: discovered from the issuer");
        assertEquals(List.of(SignatureAlgorithm.RS256), settings.jwsAlgorithms());
        assertEquals("https://kafka.example.test/.well-known/oauth-protected-resource/mcp",
                settings.metadata().metadataUrl());
    }

    @Test void bothSwitchSpellingsSelectOAuth() {
        McpProperties properties = new McpProperties();
        assertFalse(McpOAuthSettings.isOAuth(properties));
        properties.getOauth().setEnabled(true);
        assertTrue(McpOAuthSettings.isOAuth(properties));
        properties = new McpProperties();
        properties.setAuthMode(" OAuth2 ");
        assertTrue(McpOAuthSettings.isOAuth(properties));
    }

    @Test void theLegacyBlockFillsOnlyWhatTheCurrentOneLeavesUnset() {
        McpProperties properties = new McpProperties();
        properties.setAuthMode("oauth2");
        properties.getOauth2().setIssuerUri("https://legacy.example.test");
        properties.getOauth2().setJwkSetUri("https://legacy.example.test/jwks");
        properties.getOauth2().setAudience("kafkaexplorer-mcp");
        properties.getOauth().setResourceUri("https://kafka.example.test/mcp");
        McpOAuthSettings settings = McpOAuthSettings.resolve(properties);
        assertEquals("https://legacy.example.test", settings.issuerUri());
        assertEquals("https://legacy.example.test/jwks", settings.jwkSetUri());
        assertEquals("kafkaexplorer-mcp", settings.audience());

        properties.getOauth().setIssuerUri("https://current.example.test");
        assertEquals("https://current.example.test", McpOAuthSettings.resolve(properties).issuerUri());
    }

    @Test void startupNamesWhatIsMissing() {
        McpProperties noIssuer = oauth();
        noIssuer.getOauth().setIssuerUri(null);
        assertTrue(assertThrows(IllegalStateException.class, () -> McpOAuthSettings.resolve(noIssuer))
                .getMessage().contains("issuer-uri"));

        McpProperties noResource = oauth();
        noResource.getOauth().setResourceUri(" ");
        assertTrue(assertThrows(IllegalStateException.class, () -> McpOAuthSettings.resolve(noResource))
                .getMessage().contains("resource-uri"));
    }

    @Test void writableMcpIsRefusedUnderOAuth() {
        McpProperties properties = oauth();
        properties.setReadonly(false);
        assertTrue(assertThrows(IllegalStateException.class, () -> McpOAuthSettings.resolve(properties))
                .getMessage().contains("readonly"));
    }

    @Test void cleartextUrlsOnlyWhereTheOperatorDeclaredCleartext() {
        McpProperties properties = oauth();
        properties.getOauth().setIssuerUri("http://localhost:8180/realms/kafka");
        assertThrows(IllegalStateException.class, () -> McpOAuthSettings.resolve(properties));
        properties.setRequireTls(false);
        properties.getOauth().setResourceUri("http://localhost:8080/mcp");
        assertEquals("http://localhost:8080/mcp", McpOAuthSettings.resolve(properties).resourceUri());
    }

    @Test void symmetricAndUnknownAlgorithmsAreRefused() {
        for (String algorithm : List.of("HS256", "none", "RS999")) {
            McpProperties properties = oauth();
            properties.getOauth().setJwsAlgorithms(List.of(algorithm));
            assertThrows(IllegalStateException.class, () -> McpOAuthSettings.resolve(properties), algorithm);
        }
        McpProperties properties = oauth();
        properties.getOauth().setJwsAlgorithms(List.of("es256", "RS256"));
        assertEquals(List.of(SignatureAlgorithm.ES256, SignatureAlgorithm.RS256),
                McpOAuthSettings.resolve(properties).jwsAlgorithms());
    }

    @Test void aScopeIsOneToken() {
        McpProperties properties = oauth();
        properties.getOauth().setReadScope("mcp.read mcp.admin");
        assertThrows(IllegalStateException.class, () -> McpOAuthSettings.resolve(properties));
    }
}
