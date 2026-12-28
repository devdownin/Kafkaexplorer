# Enterprise MCP authentication and task lifecycle

> Part of the [Argos suite](https://devdownin.github.io/Argos/): [Argos Portal](https://github.com/devdownin/Argos) · **Argos Explorer** · [Argos Supervisor](https://github.com/devdownin/Kex-anHarness) · [Argos Architect](https://github.com/devdownin/myarchitect) · [Argos RAG](https://github.com/devdownin/SpectraLLM) · [Argos Pocket](https://github.com/devdownin/kex-pocket)

## OAuth 2.1 resource-server integration (opt-in)

`explorer.mcp.auth-mode: oauth2` makes the MCP surface an OAuth 2.1 resource server: configuration,
scopes, challenges, discovery and migration are in [`mcp-enterprise-auth.md`](mcp-enterprise-auth.md).

## MCP Tasks — planned protocol work, not yet available

Long-running MCP Tasks require SDK support for task creation, polling, cancellation,
expiry and result retrieval with a stable protocol-level contract. Argos Explorer
**does not currently expose** `tasks/create`, `tasks/get`, `tasks/result`
or `tasks/cancel`. The existing forecasting and audit operations are not
automatically converted into protocol Tasks.

Before enabling Tasks, implement a bounded persistent task store with:

1. Immutable owner identity, authorized tool, scoped arguments, creation time and TTL.
2. Explicit `queued → running → succeeded|failed|cancelled|expired` transitions.
3. Per-owner quotas, admission budgets and server-enforced cancellation.
4. Authenticated polling and result retrieval, including owner isolation and DLP.
5. Restart behavior, audit correlation and integration tests against an MCP client
   that actually supports the negotiated Tasks capability.

Do not invent `tasks/*` JSON-RPC handlers outside the SDK or claim support in
`initialize` before the transport and interoperability tests are green.
