# Metrics created from a design contract — scope

Kex Sentinel wants Kex-anHarness to create, update and retire metrics in this application from a
validated design contract (a non-functional requirement such as "p95 latency from
`orders.validated` to `invoices.issued` under 2 s in prod"). This document sizes what the metric
API needs for that. It implements nothing.

Read on `main` at `c3e3d4b`.

## What exists

- **`POST /api/metrics` is already an upsert keyed by `id`.** `MetricService.save` keeps a
  caller-supplied id and only generates a UUID when none is given. A second save with the same id
  edits the metric: the measurement is kept unless the shape changed, and the value history is
  always kept. So idempotence by key needs no new endpoint — it needs a **deterministic id**.
- **The definition is persisted before it is published**: `persistToKafka` propagates its failure,
  and the controller answers 503 rather than 200 for a definition that would not survive a restart.
  A reconciler can therefore trust a 200.
- **Templates already express the common requirements without SQL**: `TOPIC_TRANSIT_LATENCY`,
  `CONSUMER_TIME_LAG`, and `TOPIC_COUNT_DELTA` whose operations (`RATIO`, `PERCENT_GAP`,
  `LEFT_MINUS_RIGHT`, `ABS_DIFF`) compare two topics — a dead-letter ratio is one of them. A contract should map onto a template, never onto raw SQL, so that nothing a
  model wrote reaches the Flink planner.
- **`DELETE /api/metrics/{id}` is destructive**: it removes the definition, the value history and
  the component history, purges the Micrometer series, writes a tombstone and releases the
  observation journal slot. There is no "stop computing but keep what was measured" state.
- **The REST API has no authentication** (`SECURITY.md`, "this app has no authentication"). Only
  `/mcp` and the state-changing calls under `/api/mcp/**` sit behind `McpHttpAuthFilter`, and only
  when the MCP server is enabled.

## What is missing

| Need | Proposal | Why |
|---|---|---|
| Deterministic id | The reconciler derives the id from `component_id`, `nfr_id` and environment (for example a name-based UUID), and sends it on every save | Replaying a command creates nothing; two components with the same requirement id do not collide |
| Command id | An optional request header echoed in the response and recorded with the save | The reconciler can tell "my command was applied" from "someone edited the metric" |
| Origin | A read-only `managedBy` marker on the metric | The editor can warn before a hand edit that the next reconciliation would overwrite |
| Retire without destroying | A `state` field: `ACTIVE`, `DEPRECATED` (removed from the design: not refreshed, history readable), `UNAVAILABLE` (temporarily not computed), `NOT_APPLICABLE` (excluded for this environment), `SOURCE_LOST` (its topic is gone) | Five situations that must not look the same on a card or to a forecast; today the only lever is `DELETE`, which loses the history |
| Deletion of a managed metric | Refused unless the metric is `DEPRECATED`, and only past a retention the operator sets | A retired requirement keeps its evidence for as long as an audit may ask for it |
| Authentication | The reconciliation endpoint lives under `/api/mcp/**` (for example `POST /api/mcp/metrics/reconcile`), so the existing filter covers it by exclusion, with its bearer or OAuth scope | It must not ride an unauthenticated API; reusing the boundary that already exists avoids a second authentication scheme |

`UNAVAILABLE` and `SOURCE_LOST` are set by this application, never by the reconciler: they are
observations. `DEPRECATED` and `NOT_APPLICABLE` come from the contract.

## Questions left open

- Whether a `DEPRECATED` metric stays eligible for forecasting (`ForecastEligibility`): probably
  not, since nothing new is measured, but its history may still serve as a baseline.
- Whether the reconciliation endpoint should accept a batch (one component, one environment) so a
  partially applied change is visible as such, or one metric per call.
- How the Metrics page shows a managed metric: read-only, or editable with a warning.
