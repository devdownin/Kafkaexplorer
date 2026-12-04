// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.security;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * The decoder {@link McpHttpSecurityConfiguration} builds, against a real JWKS and real RS256
 * signatures served over loopback. The filter tests inject a decoder and so cannot show that the
 * issuer, time and audience validators are composed at all, nor that an unreachable key set is
 * told apart from a bad token — the line between a 401 and a 503.
 */
class McpOAuthJwksInteropTest {
    private static final String RESOURCE = "http://127.0.0.1/mcp";
    private HttpServer server;
    private String issuer;
    private RSAKey key;

    @BeforeEach void start() throws Exception {
        key = new RSAKeyGenerator(2048).keyID("k1").generate();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        issuer = "http://127.0.0.1:" + server.getAddress().getPort() + "/realms/kafka";
        String jwks = new JWKSet(key.toPublicJWK()).toString();
        String discovery = "{\"issuer\":\"" + issuer + "\",\"jwks_uri\":\"" + issuer + "/jwks\"}";
        server.createContext("/realms/kafka/jwks", exchange -> respond(exchange, jwks));
        server.createContext("/realms/kafka/.well-known/openid-configuration", exchange -> respond(exchange, discovery));
        server.start();
    }

    private static void respond(com.sun.net.httpserver.HttpExchange exchange, String body) throws java.io.IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(200, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    @AfterEach void stop() { server.stop(0); }

    private McpOAuthSettings settings(boolean pinnedJwks) {
        McpProperties properties = new McpProperties();
        properties.setAuthMode("oauth2");
        properties.setRequireTls(false);
        properties.getOauth().setIssuerUri(issuer);
        if (pinnedJwks) properties.getOauth().setJwkSetUri(issuer + "/jwks");
        properties.getOauth().setResourceUri(RESOURCE);
        return McpOAuthSettings.resolve(properties);
    }

    private String sign(RSAKey signer, String iss, String audience, Instant expires) throws Exception {
        JWTClaimsSet claims = new JWTClaimsSet.Builder()
                .issuer(iss).subject("agent-1").audience(audience)
                .issueTime(Date.from(Instant.now().minusSeconds(5)))
                .expirationTime(Date.from(expires))
                .claim("scope", "mcp.read").build();
        SignedJWT jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256)
                .keyID(signer.getKeyID()).type(JOSEObjectType.JWT).build(), claims);
        jwt.sign(new RSASSASigner(signer));
        return jwt.serialize();
    }

    private String valid() throws Exception {
        return sign(key, issuer, RESOURCE, Instant.now().plusSeconds(300));
    }

    @Test void aTokenIssuedForThisResourceIsAccepted() throws Exception {
        for (boolean pinned : List.of(true, false)) {
            JwtDecoder decoder = McpHttpSecurityConfiguration.jwtDecoder(settings(pinned));
            Jwt jwt = decoder.decode(valid());
            assertEquals("agent-1", jwt.getSubject(), pinned ? "pinned JWKS" : "discovered JWKS");
            assertEquals("mcp.read", jwt.getClaimAsString("scope"));
        }
    }

    @Test void everyTokenFaultIsABadJwt() throws Exception {
        JwtDecoder decoder = McpHttpSecurityConfiguration.jwtDecoder(settings(true));
        RSAKey stranger = new RSAKeyGenerator(2048).keyID("k1").generate();
        List<String> bad = List.of(
                sign(key, issuer, "https://other.example.test/mcp", Instant.now().plusSeconds(300)),
                sign(key, "http://127.0.0.1:1/elsewhere", RESOURCE, Instant.now().plusSeconds(300)),
                sign(key, issuer, RESOURCE, Instant.now().minusSeconds(600)),
                sign(stranger, issuer, RESOURCE, Instant.now().plusSeconds(300)),
                "not-a-jwt");
        for (String token : bad) {
            assertThrows(BadJwtException.class, () -> decoder.decode(token), token);
        }
    }

    @Test void anUnreachableKeySetIsNotABadToken() throws Exception {
        String token = valid();
        JwtDecoder decoder = McpHttpSecurityConfiguration.jwtDecoder(settings(true));
        server.stop(0);
        JwtException failure = assertThrows(JwtException.class, () -> decoder.decode(token));
        assertFalse(failure instanceof BadJwtException,
                "an IdP outage must not read as an invalid token: " + failure);
    }
}
