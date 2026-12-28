# Enterprise MCP authentication — OAuth 2.1 resource server (phase 5b)

> Part of the [Argos suite](https://devdownin.github.io/Argos/): [Argos Portal](https://github.com/devdownin/Argos) · **Argos Explorer** · [Argos Supervisor](https://github.com/devdownin/Kex-anHarness) · [Argos Architect](https://github.com/devdownin/myarchitect) · [Argos RAG](https://github.com/devdownin/SpectraLLM) · [Argos Pocket](https://github.com/devdownin/kex-pocket)

Argos Explorer's HTTP MCP surface (`/mcp`, plus every state-changing `/api/mcp/**` call) has **two
mutually exclusive authentication modes**, chosen by `explorer.mcp.auth-mode`:

| Mode | Credential | Default |
| --- | --- | --- |
| `bearer` | A deployment-specific static token (`explorer.mcp.auth-token`) | yes |
| `oauth2` | Signed JWT access tokens issued by **your** identity provider, validated per the [MCP authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) | opt-in |

In `oauth2` mode the static token is **never** accepted, even as a fallback.

Argos Explorer is the **resource server** only. It does not issue tokens, register clients or run the
authorization-code + PKCE flow: your identity provider (Keycloak, Entra ID, Okta, Auth0…) does, and
an MCP client finds it through the metadata below.

## Configuration

```yaml
explorer:
  mcp:
    enabled: true
    readonly: true          # required: OAuth with readonly=false is refused at startup
    require-tls: true
    auth-mode: oauth2
    oauth:
      issuer-uri: https://identity.example.com/realms/kafka   # exactly as the `iss` claim writes it
      resource-uri: https://kafka.example.com/mcp             # the public URL of /mcp
      # jwk-set-uri: https://identity.example.com/realms/kafka/protocol/openid-connect/certs
      # audience: https://kafka.example.com/mcp                # default: resource-uri
      # read-scope: mcp.read      admin-scope: mcp.admin      audit-scope: mcp.audit
      # jws-algorithms: [RS256]
```

The same keys as environment variables: `EXPLORER_MCP_AUTH_MODE`, `EXPLORER_MCP_OAUTH_ISSUER_URI`,
`EXPLORER_MCP_OAUTH_RESOURCE_URI`, `EXPLORER_MCP_OAUTH_JWK_SET_URI`, `EXPLORER_MCP_OAUTH_AUDIENCE`,
`EXPLORER_MCP_OAUTH_READ_SCOPE`, `EXPLORER_MCP_OAUTH_ADMIN_SCOPE`, `EXPLORER_MCP_OAUTH_AUDIT_SCOPE`.

- **`issuer-uri` and `resource-uri` are required**; startup fails naming the missing one.
- **`jwk-set-uri` is optional.** Without it the signing keys are found through the issuer's metadata
  (RFC 8414, then OpenID discovery) at the first call, not at boot: an identity provider that is
  briefly down costs 503s on `/mcp`, not the whole application.
- **`audience`** defaults to `resource-uri`, which is the value an MCP client asks for with the
  RFC 8707 `resource` parameter. Configure your provider to put it in `aud`.
- **`jws-algorithms`** accepts asymmetric algorithms only (`RS256`, `ES256`, `PS256`…).
- URLs must be HTTPS. `http` is accepted only while `explorer.mcp.require-tls=false`, for a loopback
  stack with a local identity provider.

## What a token must satisfy

Signature against the issuer's keys, `iss` equal to `issuer-uri`, `exp` / `nbf`, `aud` containing
`audience`, a non-blank `sub`, and the scope of the surface it calls. Scopes are read from `scope`
(space-separated) or `scp` (list or string), and only after the signature is verified.

| Surface | Scope |
| --- | --- |
| `/mcp` | `read-scope` (`mcp.read`) |
| `GET /api/mcp/calls/replay` | `audit-scope` (`mcp.audit`), or `admin-scope`, which implies it |
| Any other non-GET `/api/mcp/**` (try-it, toggles, quarantine, approvals) | `admin-scope` (`mcp.admin`) |
| Ordinary `GET /api/mcp/**` console reads | not concerned: the application's own access control |

### Per-tool scopes

```yaml
explorer:
  mcp:
    oauth:
      tool-scopes:
        kex_describe_topic: kafka.topics.inspect
```

A call to `kex_describe_topic` then needs **both** `mcp.read` and `kafka.topics.inspect`. The check
runs in `McpToolInterceptor` before execution and before an approval token is spent; a refusal is
audited and answers `POLICY_DENIED` (`-32044`). Keys are exact tool names. A tool scope only ever
narrows: it cannot register or open a mutating tool.

## Discovery and challenges

The RFC 9728 protected-resource metadata is served, unauthenticated, at
`/.well-known/oauth-protected-resource` and at the path-specific
`/.well-known/oauth-protected-resource/mcp` (the `resource-uri` path). It holds `resource`,
`authorization_servers` (the issuer), `scopes_supported` and `bearer_methods_supported: ["header"]`,
built from configuration only — never from `Host` or forwarded headers. Make your reverse proxy serve
it at the public URL.

| Situation | Answer |
| --- | --- |
| No token | `401`, `WWW-Authenticate: Bearer realm="mcp", scope="mcp.read", resource_metadata="…"` |
| Invalid, expired or foreign-audience token | `401`, the same plus `error="invalid_token"` |
| Valid token, scope missing | `403`, `error="insufficient_scope", scope="<needed>"` — the step-up a client needs |
| The identity provider's keys cannot be fetched | `503 mcp_oauth_unavailable` — re-authenticating would not help |
| Cleartext while `require-tls` is on | `426` |
| Foreign browser `Origin` on `/mcp` | `403`, before the token is read |

## Identity

The identity that quarantine, the rate limit, approvals and the audit trail key on is
`oauth:` + SHA-256 of `issuer|subject` — never the raw token, subject or email — so it is stable
across token refresh for the same principal.

## Migrating from the 2.x OAuth settings

- `explorer.mcp.oauth2.{issuer-uri,jwk-set-uri,audience}` and `explorer.mcp.oauth.enabled=true` still
  work, read only where `explorer.mcp.oauth.*` / `auth-mode` say nothing, and log a deprecation.
- `resource-uri` is now required: without it there is no metadata for a client to discover.
- Default scopes are `mcp.read` / `mcp.admin` / `mcp.audit`. A provider still issuing
  `mcp:invoke` / `mcp:admin` keeps working with `read-scope: mcp:invoke`, `admin-scope: mcp:admin`.

## Limits

- No authorization server, dynamic client registration or token exchange here.
- No opaque-token introspection: access tokens must be JWTs.
- OAuth mode is read-only (`readonly=true`); a write policy per principal has not been reviewed.
- The MCP console's own switches need an admin-scoped token pasted into the page, as with the static
  token; the console does not run an OAuth flow.

## Verification

`./mvnw test -Dtest='McpOAuth*Test,McpHttpAuthFilterTest,McpToolInterceptorTest'`, then `./mvnw verify`.
`McpOAuthJwksInteropTest` signs real RS256 tokens against a JWKS served on loopback; test against
your actual provider before production.
