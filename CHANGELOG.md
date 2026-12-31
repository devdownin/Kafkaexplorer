# Changelog

All notable changes to Argos Explorer (formerly Kafka SQL Explorer) are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project
aims at [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Releases before `v1.3.0` are listed for the record only.** This file was introduced
> after them, so rather than reconstruct summaries nobody verified, each links to its
> published release notes. Entries from `v1.3.0` onward are maintained here.

> **`v1.7.1` through `v1.9.11` were filed after the fact.** Nothing closed `[Unreleased]` when a
> release went out — `release.yml` tags, builds and publishes, but never touches this file — so
> thirty releases accumulated into one section that said none of them had shipped. Each entry was
> assigned to the **first tag whose `CHANGELOG.md` contained it**, which is exact here rather than
> a reading: comparing the section across all thirty tags shows entries were only ever appended,
> never reworded or removed, so an entry's first appearance *is* the release that carried it. The
> wording is the author's, unchanged. Releases that added no entry say so and link to their notes;
> that is the state of this file, not a gap in the release.
>
> **`v2.8.3` through `v2.32.0` were filed the same way**, by `ci/file-changelog.py`: the release
> step adds a heading but leaves the entries under `[Unreleased]`.

## [Unreleased]

- **Process Mining profiles the messages you asked for.** The sampling mode and the message count of the
  form were ignored: "From beginning" and "From timestamp" also profiled the last 50 messages. They are
  now applied, up to 5,000 messages across the selected topics, and the page says when it read fewer.
- **Every `/api/mcp/**` request needs the MCP token unless it is one of the console's listed reads.**
  Only writes and the audit replay were covered, so a read added later would have been open by
  default. The boundary also reads a path exactly as the router does. Upgrade if you expose `/mcp`.
- **The MCP audit trail masks credentials at every depth.** A secret inside a nested object or list of a
  call's arguments was recorded as is, and so were parameters named `passwd`, `authorization` or
  `x-api-key`.
- **An audit report that could not be saved says so.** When Kafka refused the write the failure was only
  logged and the report was lost at the next restart. The Audit page and `kex_get_audit` now report it.
- **The SQL editor ships DOMPurify 3.5.0**, which closes two advisories, one of them high
  (GHSA-qm7q-q8h9-jg8q, GHSA-hrxw-jjj6-2g2j). Monaco bundles its own copy, which the npm `overrides`
  never reached, so the application kept shipping Monaco's version whatever the lockfile said. The build
  now replaces that copy, and fails if a Monaco update moves it.
- **Argos Explorer carries its icon from the Argos suite**, in a light and a dark version: sidebar, browser tab,
  site, guide and READMEs. The site still showed the former name in its top bar; it no longer does.
- **The documentation says where Argos Explorer sits in the Argos suite**: a section in both READMEs, and a line
  at the top of each guide, on Docker Hub and on the site, linking to the three other applications.
- **Kafka SQL Explorer is now called Argos Explorer** (code `AS-EXP`), in the interface, the docs, the demo
  scripts and the MCP descriptions. Kex-anHarness is shown as Argos Supervisor and MyArchitect as Argos
  Architect. Only displayed names change: the repository, the `kafkaexplorer` images, the `explorer.*`
  settings, the `kex_*` tools and the `kex://` resources keep their identifiers. The packaged skills name
  the new product, so their SHA-256 digests change and an agent that pins them has to review them again.
- **Qwen3.5-4B is the default local model, the same as the Kex-anHarness agent's.** It replaces Gemma 4
  E4B in `compose/llama-cpp.yml`, `setup-llm.sh` / `.ps1` and the llama.cpp provider's proposed name, and
  Qwen 2.5 7B in `compose/local-ai.yml`. The first start downloads ~3 GB. It has not been through this
  repository's evals; `.env.example` has the three values that bring Gemma back. A `.env` that already
  names a model keeps it. An 8 GB GPU can run Qwen3.5-9B instead (`docs/LLM-PROVIDERS.md`).
- **Qwen no longer thinks before every answer in the local stacks.** `compose/llama-cpp.yml` blanked the
  `--reasoning off` its image sets, so `./demo.sh --qwen35-llm` ran with thinking on.
- **The demo's agent asks for the model its image serves**, whatever `LLAMA_CPP_MODEL_NAME` an `.env` holds.
- **Flow Studio is now Topography, and only that.** The Aqueduct and Loom views are removed and the
  page moves to `/topography`; `/flow-studio` links still work and keep their topics. The remaining
  view is redrawn to be read: seen from the front, time running left to right, one ridge per topic
  above 24 partitions, names and rates written beside each ridge without overlapping, and at most 24
  ridges with whatever is in trouble always among them. Heights share one stated scale. Colour now
  means one thing, how late the consumers are, with the limits the hotspots use (30 s, 2 min): a fast
  topic a few seconds behind no longer turns red. The glow is gone, the page draws only when
  something changes, a moment nobody measured is a gap rather than a zero, and the tooltip no longer
  shows replica counts it had not read.

- **`kex_list_topics` names the dead-letter topics it leaves out.** They are excluded unless
  `includeDeadLetters` is true, and the coverage still read "complete", so a client comparing a
  declared `.dlq` with the list concluded the topic did not exist. A `DEAD_LETTERS_EXCLUDED`
  warning now lists them (within the caller's scope only).

## [2.34.1] — 2026-12-31

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.34.1).

## [2.33.1] — 2026-12-23

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.33.1).

## [2.32.0] — 2026-12-23

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.32.0).

- **MCP tools that declare an output schema answer again.** `kex_catch_up_estimate`,
  `kex_pending_business_keys`, `kex_consumer_progress`, `kex_cluster_health`, `kex_recent_changes`,
  `kex_deployment_events` and `kex_dlq_replay` could answer "output validation failed: null found,
  string expected" instead of their result: the generated schema refused the nulls that an
  unmeasured value and an open window carry on purpose. Their schemas now accept null.

## [2.31.0] — 2026-12-22

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.31.0).

- **Compact UX across Dashboard, Topic Explorer, Dead Letter and Header.** Topic names on the
  Dashboard are now 1-click links with hover/focus quick actions (copy name via `copyText`, open
  in SQL Editor) and a `/` keyboard shortcut to focus the topic filter (`Escape` clears it).
  Topic Explorer replaces its two top stat cards with a single compact header carrying inline
  partition and message counts; the Header breadcrumb now shows `Dashboard / <topic>` with a
  filterable topic switcher fed from `catalogStore`. Dead Letter adopts the same flat telemetry
  strip with explicitly labelled `Auto-refresh` and `Window` controls and a methodology `HelpTip`.
  The primary sidebar drops the duplicate `MCP Guide` entry (still linked from `MCP` and `⌘K`),
  gives `Topic hierarchy` its own `lan` icon distinct from `Lineage`, and the Header drops the
  duplicate `Settings` and `Help` buttons already pinned in the sidebar.

## [2.30.0] — 2026-12-22

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.30.0).

## [2.26.0] — 2026-12-16

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.26.0).

## [2.25.0] — 2026-12-15

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.25.0).

## [2.24.0] — 2026-12-15

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.24.0).

## [2.23.0] — 2026-12-13

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.23.0).

## [2.22.0] — 2026-12-13

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.22.0).

## [2.21.1] — 2026-12-12

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.21.1).

## [2.20.1] — 2026-12-12

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.20.1).

## [2.16.0] — 2026-12-10

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.16.0).

- **`kex_schema_drift`.** Compares the fields a caller expects for one topic with those inferred
  from a sample, exactly as `kex_infer_schema` infers them, and lists the fields not seen in the
  sample, the fields not expected and the fields seen with another type. A field not seen is never
  called removed — rare fields escape a sample. Under `minSampleSize` records (default 10) the
  differences are still listed but the verdict is `INCONCLUSIVE`; an Avro topic is read from its
  registry schema, which is not a sample, so the floor does not apply to it. Read-only.

- **`kex_deployment_events` carries `componentId` and `commit`.** Read from the event
  (`component-id-field`, default `component_id`; `commit-field`, default `commit`), never derived
  from the service name or the version, and `null` when the event does not carry them. A new
  `components` filter keeps only events declaring one of the given ids. This is what lets an agent
  tie a deployment to the supervision manifest a component published for that commit.

- **Metrics a design contract manages.** `POST /api/mcp/metrics/reconcile` (off by default,
  `explorer.mcp.metric-reconciliation`, behind the MCP bearer) creates, updates and retires
  template metrics in a batch under one `X-Command-Id`; the id is derived from the reconciler's
  key, so a replayed command creates nothing. A metric carries a `management` marker and a state;
  `DEPRECATED` and `NOT_APPLICABLE` stop computing while keeping the history, and `DELETE` of a
  managed metric answers 409 until it is deprecated and past
  `explorer.managed-metric-retention-ms` (30 days). Hand-made metrics are unchanged.

- **The MCP demo has deployments.** `compose/mcp.yml` seeds `ops.deployments` with six events
  (`setup-demo-deployments.sh`, idempotent) and points `EXPLORER_MCP_DEPLOYMENTS_TOPIC` at it, so
  `kex_deployment_events` answers `READ` with `componentId` and `commit` instead of
  `NOT_CONFIGURED`. The 79 demo topics are unchanged.

- **`kex_deployment_events`: deployments, from a source the operator declares.** Kafka keeps no record
  of an application's deployments, so the tool reads the topic named in
  `explorer.mcp.deployments.topic`, where a CI/CD pipeline publishes one JSON event per deployment
  (service, version, status, environment, actor, time — each a configurable dotted path). Without a
  topic it answers `NOT_CONFIGURED`, and a declared topic absent from the cluster `SOURCE_MISSING`:
  neither is an empty list, which would read as "nothing was deployed". An event without a readable
  time is dated by its record timestamp and says so (`timeSource: RECORD`). Read-only, in scope like
  any topic, DLP applied, and it declares an output schema.

- **The Qwen3.5 demo pulls an image that exists.** `compose/llama-cpp-qwen35-offline.yml` defaulted to
  `ghcr.io/devdownin/kex-llm-qwen35:0.1.0`, a version never pushed — `llm-qwen35-image.yml` publishes
  each release's own version, and `v0.1.0` predates it — so the menu's Qwen choice failed with
  "manifest unknown". The default is now `2.15.0`, which the registry serves, and
  `docs/check-image-pins.py` refuses a Qwen pin that no release carrying that workflow published.

- **The demo can start Autoroutes on its own Kafka.** `demo-menu.sh` / `demo-menu.ps1` ask "Also start
  Autoroutes on the same Kafka?" when a checkout of [Autoroutes](https://github.com/SteelDevAndroid/autoroutes)
  (toll stations and live road traffic) that can share a broker is found (`AUTOROUTES_DIR`, else
  `../autoroutes`), never offline; `--autoroutes` adds it to a preset and the answer is remembered with the
  demo. `demo.sh --autoroutes` / `demo.ps1 -Autoroutes` build it from that checkout with its
  `compose.kafka-partage.yaml`, as a project of its own on the demo's network: no broker of its own, its
  topics (`toll-events`, `tra.*`) created on the demo's Kafka where the Explorer sees them, its frontend
  on 8070 and its backend on 8071 (`AUTOROUTES_PORT`, `AUTOROUTES_BACKEND_PORT`). `down` and `reset` stop
  it first, since its containers hold the demo's network.

## [2.15.0] — 2026-12-04

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.15.0).

- **A metric refresh cycle is bounded by its own tick (D10 closed).** The refresh loop stops
  *starting* metrics once the cycle has used its tick — at most the tick plus the one metric that
  crossed it, where it used to hold the refresh lock through every due metric — least recently
  refreshed first so nothing starves, at least one per cycle. A deferred metric keeps its state;
  `explorer_metrics_refresh_deferred` counts what waits. Measured against a real broker
  (`KafkaClusterIntegrationTest`): five template metrics on ~20 000 records take 1.6 s of a 30 s tick.

- **The MCP server as an OAuth 2.1 resource server (phase 5b), coherent end to end.**
  `explorer.mcp.auth-mode=oauth2` now reads one block, `explorer.mcp.oauth.*` (`issuer-uri`,
  `resource-uri`, optional `jwk-set-uri` — discovered lazily from the issuer otherwise —, `audience`
  defaulting to the resource URI, `read-scope` / `admin-scope` / `audit-scope`, `tool-scopes`,
  `jws-algorithms`). Challenges follow the MCP authorization specification (`resource_metadata`,
  `scope`, `invalid_token`, 403 `insufficient_scope`); an unreachable identity provider answers 503
  instead of 401; verified scopes reach the per-tool authorizer, which refused every call before;
  the RFC 9728 metadata is served under `auth-mode=oauth2` too; `readonly=false` is refused at
  startup as documented. **Migration:** `explorer.mcp.oauth2.*` and `explorer.mcp.oauth.enabled`
  still work but are deprecated, `resource-uri` is now required, and the default scopes are
  `mcp.read` / `mcp.admin` / `mcp.audit` — a provider still issuing `mcp:invoke` / `mcp:admin`
  sets `read-scope: mcp:invoke` and `admin-scope: mcp:admin`. The static bearer token stays the default.

- **anthropic-java 3.14 and recharts 3.11** (from 2.62 and 2.15). The Anthropic path no longer sends
  `temperature: 0.0`: SDK 3 speaks API version 2026-10-21, which answers 400 to any sampling parameter on
  every model, and Claude 4.7+ already sampled at the default. Recharts 3 needed no code change; two chart
  tests read the axis ticks where recharts 3 draws them, and now fail on an empty selection instead of
  passing on it.

- **Three MCP tools for business impact** (read-only): `kex_catch_up_estimate` (backlog, production
  and consumption rates over a window, and the projected catch-up instant or why there is none),
  `kex_pending_business_keys` (distinct business keys in the not-yet-consumed range — a minimum
  when the range exceeds the read budget) and `kex_consumer_progress` (whether committed offsets
  advanced since an instant, partition by partition: advanced, stalled or idle). Rates and progress
  come from a short history of complete offset readings this server keeps, shared through
  `explorer.mcp.lag-history-directory`; a first call answers "not measured" with that reason. All
  three declare an output schema.

- **`kex_cluster_health`, `kex_recent_changes` and `kex_dlq_replay`.** The first reports offline,
  under-replicated and below-min-ISR partitions with the topics concerned, and brokers against the new
  `explorer.mcp.brokers-expected`; unreadable metadata or a partial scan is `UNKNOWN`. The second
  reports configuration, partition, offset-reset and membership changes between two of this server's
  readings, and says from when it has been watching. The third is the first write tool: registered
  only with `explorer.mcp.readonly=false`, it republishes a bounded DLQ range to the source declared in
  `dlq-routes` and nowhere else, simulation first, a real run bound to the simulation's `planDigest` and
  an idempotency key. It is in the default `explorer.mcp.approval-required-tools`.

- **The MCP 2026-07-28 server, finished.** A 2026 call is now audited with the client it declared and the
  revision it came in on (`name/version (MCP 2026-07-28)`; it was recorded with no client). A request body
  past `explorer.mcp.modern.max-request-bytes` (1 MiB, the SDK default being 16 MiB) is refused with 413.
  `tools/list` and `prompts/list` answer `ttlMs` 300000 with `cacheScope: private`
  (`explorer.mcp.modern.list-ttl-ms`); resources stay uncached since some are live snapshots. Tool
  arguments are validated against the tool's schema and the refusal names the field. `mcp-probe.sh`
  reports whether 2026-07-28 and the Skills extension are served, without failing an older Explorer.

## [2.14.0] — 2026-12-02

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.14.0).

- **The MCP Skills extension (SEP-2640) on MCP 2026-07-28.** `server/discover` declares
  `io.modelcontextprotocol/skills`, and `skills/list` / `skills/get` return each skill's URI, unchanged
  frontmatter and complete manifest (SHA-256 digest and size of the bytes `resources/read` serves), with
  `resultType`, `ttlMs` and `cacheScope`; an unknown URI is `-32602`. The Java SDK has no implementation,
  so `SkillsFeature` is one. 2025 clients keep the `kex://skills` resource.

- **The engineering skills are no longer published over MCP.** `kafkaexplorer-ci-repair` and
  `kafkaexplorer-release` operate on this repository, not on a cluster; they stay in `.agents/skills/` and
  in the console.

## [2.13.0] — 2026-12-02

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.13.0).

- **The demo's agent talks MCP 2026-07-28 to the Explorer.** Agent pinned to 0.60.0, the first release that opens
  a 2026-07-28 connection, with `KEX_MCP_KAFKA_EXPLORER_PROTOCOL=MODERN` (`LEGACY` goes back to 2025-11-25).

- **`/mcp` speaks MCP 2026-07-28 beside 2025-11-25.** Spring AI moves to 2.1.0 (MCP Java SDK 2.2.0), whose
  new-protocol server can only *replace* the old one; so the 2025 server stays as it was and a stateless
  2026-07-28 server is routed beside it on the same path, chosen by the request's `MCP-Protocol-Version`
  (no `initialize`, no session, `server/discover`, `-32022` naming the versions served). Its tools,
  resources and prompts are the 2025 server's specifications, adapted **after** `McpToolInterceptor` has
  wrapped them: quarantine, the runtime switch, per-tool authorisation, approval tokens, the rate limit,
  the output ceiling, DLP and the audit record apply to both protocols through one code path, and the
  bearer, TLS and `Origin` filters cover both. `McpModernTransportContractTest` drives it with the SDK's
  own 2026 client: same tool list as 2025, a switched-off tool refused with the same `-32044`, a call
  recorded under the credential.

- **The console's try-it and surfaces pages read every specification list.** Spring AI declares two
  beans of the same list type (`toolSpecs` and `syncTools`), and `getIfAvailable()` answers `null` when
  there are two, so a reader that asked for "the" list got none. `McpSpecifications.all` merges them.

## [2.12.0] — 2026-12-02

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.12.0).

- **`/mcp` refuses a foreign browser `Origin` with 403.** The MCP specification requires the server to check
  `Origin`, and Spring AI's WebMvc transport does not (its security validator defaults to `NOOP`, measured in
  the 2.0.2 bytecode), so a page the operator merely visits could drive a local MCP server through DNS
  rebinding — stopped by the bearer token only while it stays secret, and the development stack ships one.
  `explorer.mcp.allowed-origins` (empty) names the pages allowed; a request with no `Origin` (an agent, a
  server) is not concerned, and the console under `/api/mcp/**` neither. `verify-offline.sh` now packages
  the skills catalogue and stubs the three-argument `CachedSchemaRegistryClient`, without which every
  context that enabled MCP, and the compile itself, failed offline while CI was green.

- **The demo's agent moves to 0.50.0 and turns its read cache on.** Topics and tables are kept 60 s; a topic's
  configuration and description, a schema and the forecastable metrics 5 min; every other Explorer tool is
  declared at 0 s, since the cache empties itself on a tool it does not know. Supervision bypasses it.
  `KEX_AGENT_TOOLS_READ_CACHE_ENABLED=false` turns it off. `docs/demo-agent-check.py` now holds the declared
  names to the Explorer's `@McpTool`s in both directions.

- **`demo-menu` refuses a file at `.forecast-stack` before the first question.** The menu writes its state
  only after every answer is given, so a file or a broken symlink at that path surfaced as a bare
  `mkdir: File exists` at the very end. `demo.sh`, `bin/forecast-stack.sh` and `demo.ps1` already checked;
  the two menus did not. They now stop first, name the path and the command that moves it aside; a dry run,
  which writes nothing, is left alone. Tests: `ci/test_demo_menu.py`, mutation-checked.

- **A release whose follow-up could not open now says so.** `release.yml`'s follow-up step (pin bump and changelog)
  is `continue-on-error`, so when v2.11.1's push was refused the run stayed green and nobody learned the pin had
  not moved. A step reading its `outcome` now opens one issue per release (`ci/report-followup-failure.py`), or
  comments on the open one.

- **Sibling pins are checked daily, on one standing pull request.** `image-pins.yml` ran weekly while the agent
  publishes several times a week (the demo sat on 0.31.0 with 0.43.0 served). The bump job now force-updates a
  single `chore/sibling-pins` branch and its open pull request, and commits only the files it writes.

- **The three-project smoke test reads the supervised processes back from the agent.** The names and ids it
  serves must match what `compose/ecosystem.yml` declares, accents included — which checks the relaxed binding
  and the image's UTF-8 locale on the published container, not only on the resolved model.

## [2.11.1] — 2026-12-01

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.11.1).

- **A release whose build failed no longer stays public.** Publishing a Release from the GitHub UI starts the
  workflow only afterwards, so a failing build left a page with no JAR, checksum or image, listed as the latest
  release — `v2.11.0` was that. `release.yml` has a `withdraw` job: when `guard` or `build` fails on a published
  Release, `ci/withdraw-release.py` takes it back to draft with a note saying why (idempotent, run from the
  default branch). A failing image build, a plain tag push and a cancelled run are left alone.

- **The demo's agent supervises the seeded flows, and runs the current release.** It watched nothing:
  no process was declared, so its supervision views stayed empty beside a seeder built for them.
  `compose/ecosystem.yml` now declares four processes on the demo's topics and groups — order intake
  (healthy), reporting (the stalled group), validation with its dead letters, payments — with links
  into the Explorer, and the menu's recap says so. `docs/demo-agent-check.py` holds each topic and group
  to what `setup-demo.sh` creates. The agent image moves from 0.31.0 to 0.43.0, which Docker Hub serves.

- **The local-model demo says it is slow before it starts, and skips the agent's follow-up questions.**
  `demo-menu.sh` / `demo-menu.ps1` add to the recap of a local LLM that a first answer on CPU takes minutes,
  not seconds — found out mid-run, that reads as a hang. `compose/demo-kex-llm.yml` turns the agent's chat
  follow-up suggestions off (`KEX_AGENT_SUGGESTIONS_ENABLED`): a second model call after every answer, on the
  one slot both apps share, doubles the wait. `docs/demo-kex-llm-check.py` asserts it on the resolved model.

- **SQL completion works again, and `main` builds.** The completion provider read `model.uri` where its
  parameter is `_model`: the type check failed every image build (`Build image and smoke-test the stack`,
  `Build and Release`), and in the browser each keystroke threw a `ReferenceError`, so the editor offered
  no completion at all. Every Vitest case stayed green because the Monaco stub swallowed the provider
  without ever calling it; `QueryWorkbench.test.tsx` now captures it and asks it for a table name.

## [2.11.0] — 2026-11-29

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.11.0).

- **The demo menu selects SpectraLLM's local model.** In the full suite the chat model runs on this
  machine — the 7B by default (~16 GB of RAM) — and a laptop wants the 3B, which `.env.example` described
  as four variables to copy by hand. `demo-menu.sh` / `demo-menu.ps1` now ask for it (the last choice
  first, remembered as `local=` in `.forecast-stack/last-demo`), take `--local-model 7b|3b` /
  `-LocalModel` for one run, and give a preset the default. The 3B travels as the four variables that
  have to agree — name, file, URL, no auto-install — all or none. A name already set by the environment
  or a `.env` is shown and asked about nothing, and `--local-model` is refused over it rather than
  half-overriding four variables (an empty URL cannot be set on Windows, where it would fall back to the
  `.env`'s). The recap and the first-run notice of `demo.sh` / `demo.ps1` quote the weights and RAM of the
  model that will run, not always the 7B's. Covered by `ci/test_demo_menu.py`.

## [2.10.2] — 2026-11-27

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.10.2).

- **The demo on the local model raises the agent's per-call cap and drops its retries.** `compose/demo-kex-llm.yml`
  raised the agent's exchange and async timeouts but left Spring AI's own cap on **one call** to the model at its
  60 s default — which covers the whole call, stream included, so it cut a slow local answer first — and its 3
  retries, each replaying the whole prompt. `SPRING_AI_OPENAI_TIMEOUT=600s` and `SPRING_AI_OPENAI_MAXRETRIES=0` join
  the two, and `docs/demo-kex-llm-check.py` asserts that one call fits in the exchange and the exchange in the
  async request. Found by auditing the agent's connection to its model (Kex-anHarness).

## [2.10.1] — 2026-11-27

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.10.1).

- **The demo can run the Explorer AND the agent on the model of the `kex-llm` image.** `./demo.sh
  --local-llm` (`-LocalLlm`, `DEMO_LLM=local`) layers `compose/llama-cpp.yml`,
  `compose/llama-cpp-offline.yml` and the new `compose/demo-kex-llm.yml` in place of `demo-llm.yml`: one
  llama-server (`ghcr.io/devdownin/kex-llm`, Gemma 4 E4B, weights inside) answers Process Mining, the SQL
  assistant and the agent, with no OpenRouter key and nothing leaving the host. The agent keeps its
  `openai` provider and is pointed at the server through `OPENROUTER_BASE_URL` (a key it never checks,
  the model's alias); the Explorer keeps `LLAMA_CPP`, whose structured output the hosted shape does not
  get. The image is the published one in every mode (`build` is reset, or `up --build` would fetch 5 GB of
  weights), the window is 32 768 tokens rather than 16 384 (the agent's tools and system prompt travel on
  every turn), and the agent's request and async timeouts go from 120 s / 150 s to 600 s / 650 s. **None
  of that is measured**: the authoring environment had no Docker daemon, so the resolved configuration is
  checked (`docs/demo-kex-llm-check.py`, in `compose-lint`) and nothing has been booted. `demo-menu.sh` /
  `demo-menu.ps1` ask "which model answers for the agent and the Explorer?" (last choice first, `llm=` in
  `last-demo`; `--llm openrouter|local`; a preset takes OpenRouter; `DEMO_LLM` is shown, not asked), and the
  local choice drops the key, the OpenRouter model and the catalogue checks. `down`, `ps` and `logs` follow
  the last choice, since the files compose layers depend on it.

- **The demo menu names, checks and remembers the OpenRouter model.** `demo-menu.sh` and `demo-menu.ps1`
  now show the model in the recap with where it comes from (`--model`, the environment, `.env`,
  `.forecast-stack/.env`, your choice, or the default `openrouter/free`) and ask for it when a model is
  involved and nothing already names one, the last choice first. `--model ID` / `-Model ID` sets it for one
  run, and a preset still takes the default, so a script gives the same demo whatever was picked last.
  Before the start the menu looks the model up in the public catalogue and warns when it does not declare
  tool calling (which the agent needs) or is not listed; a router such as `openrouter/free` is neither
  claimed nor refused, and an unreachable catalogue is "not checked", never "no". If you agree, one tiny
  request then shows whether the model answers — no credits, 404, rate limit — with the provider's words
  stripped of control characters; it is never sent on a dry run, with `--yes` or from a preset.
  `ci/test_demo_menu.py` runs both menus against a fake `demo.sh` and a local stand-in for openrouter.ai,
  and holds `demo-menu.ps1` to the same switches when `pwsh` is installed.
  That test found a defect already in `demo-menu.ps1`: `Get-Switches` returned `, $list`, so the caller's
  `@(...)` held one element and every switch after the first was shown and handed to `demo.ps1` without
  its dash (`-Forecast Prebuilt`).

- **The demo launchers default to `openrouter/free`.** `demo.sh`, `demo.ps1` — and so `demo-menu` — ran an
  OpenRouter key on `openai/gpt-4o-mini`, a paid model: a fresh key with no credits got a refusal on the
  first question. `OPENROUTER_MODEL` still wins when set, and the compose files keep `openai/gpt-4o-mini`
  for a real install; the difference is declared in `docs/check-demo-defaults.py`.

- **The demo's agent uses the demo's OpenRouter model.** `OPENROUTER_MODEL` (default `openai/gpt-4o-mini`)
  reached the Explorer only: `compose/ecosystem.yml` did not hand it to the agent, which then used its own
  default, a `:free` model, and OpenRouter answered "this model is unavailable for free" — while the
  banner said one model served both. The agent's environment now carries it.

- **A demo with no SpectraLLM no longer logs "MCP server 'spectrallm' unreachable".** The forecast demos
  (which now start the agent) and `--no-spectra` layered an agent that still declared its SpectraLLM
  connection, so every start logged an error nobody could act on. `compose/demo-agent-no-spectra.yml`
  withdraws the connection from the agent; `compose/ecosystem.yml` still declares it (CI asserts the agent
  reports it unreachable instead of failing), and its agent environment is a mapping now so that an
  overlay can remove a key. Full suite with SpectraLLM is unchanged.

## [2.10.0] — 2026-11-26

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.10.0).

- **`demo-menu.sh` / `demo-menu.cmd`: a guided launcher for the demos.** It asks what to do (start, stop,
  reset, ps, logs, show the credentials, renew the tokens), which demo (full suite, without SpectraLLM,
  forecast), where the images come from (built, published, offline) and whether to start the agent,
  offers only combinations `demo.sh` accepts, and runs the resulting `demo.sh` command. Around that:
  "same as last time" first (`.forecast-stack/last-demo`, no secret in it); a recap of what will start
  (services, ports, weights, RAM); each token shown masked with where it comes from (environment,
  `.env`, generated, dev-only default); the OpenRouter key checked against `openrouter.ai` before a
  long build and, only if asked, saved in `.env`; `r` reveals and `c` copies the agent token at the
  confirmation; "renew" regenerates the agent and MCP tokens (never the PostgreSQL / TimesFM ones);
  `--preset NAME` (`--presets` lists them) and `--yes` skip the questions for scripts, `--dry-run`
  stops after the command. A demo that is already running is detected first and the menu opens on
  what can be done to it (services, logs, stop, reset, start again). Colour only on a terminal, never
  with `NO_COLOR` or `--no-color` / `-NoColor`, and never alone: every colour is backed by words.
  It builds a command line and owns no default.

- **`--prebuilt` now works for the whole suite, and the launcher defaults to it.** It was forecast-only,
  so `./demo.sh` and `--no-spectra` always built the TimesFM image from this checkout: Maven plus base
  images from Docker Hub, which fails behind a proxy that re-signs certificates
  (`x509: certificate signed by unknown authority` on `auth.docker.io`). `./demo.sh --prebuilt` layers
  the published forecast image over the full-suite files (rendered with no `build:` left, with and
  without SpectraLLM); `demo-menu` offers published images first and its presets follow
  (`full-build`, `forecast-build`... for a build). `demo-menu.ps1` also starts `demo.ps1` in its own
  PowerShell process, as `demo.cmd` does, which ends "Only 'logs' takes service names".

- **The forecast demos load the Kex-anHarness agent by default.** `./demo.sh --forecast` and
  `demo-forecast.sh|cmd` now start the agent with the tokens already configured (the agent's bearer and
  the MCP bearer, both generated once in `.forecast-stack/.env`; the MCP one is shared by the agent and the Explorer). No key is needed: without `OPENROUTER_API_KEY` the agent starts degraded and says so.
  `--no-agent` (`-NoAgent`, `DEMO_AGENT=false`) restores the previous shape; `--offline` keeps it
  off, the agent image not being baked in. `demo.sh` and `demo.ps1` change together.

- **One forecast image per Timestral checkpoint.** `TIMESTRAL_MODEL` accepted the 5M, 28M, 123M and
  209M, but `ghcr.io/devdownin/kex-forecast` baked the 28M alone, so on `compose/forecast-offline.yml`
  any other value failed at start on a missing file. `forecast-image.yml` now publishes one image
  per checkpoint, each with its own pin: the plain tags stay the 28M, the others carry the suffix
  `-timestral-5m`, `-timestral-123m`, `-timestral-209m`. The offline overlay takes the pin from the
  image instead of restating the 28M's, and the worker refuses a `TIMESTRAL_MODEL` its image does not
  carry by naming the tag to run.

## [2.9.6] — 2026-11-25

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.9.6).

- **The forecast assistant says which model will produce the forecast.** A *Forecast model* block in
  the setup form lists the primary model (TimesFM) and the shadow (Timestral) with their checkpoint,
  revision, adapter version and whether each is switched on — read from `GET /api/forecasts/candidates`
  (`models`), built from the identities the inference client itself accepts. Until now the form never
  named the model at all.

## [2.9.5] — 2026-11-24

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.9.5).

- **Strata 3D: count comparisons are links, and names are written where they help.** A
  `TOPIC_COUNT_DELTA` metric now draws a link between the two topics it compares (**Count
  comparisons** layer, on by default), green within its thresholds and red or orange in breach. The
  verdict used to colour only a link another rule drew, and the demo's five count comparisons are
  over `demo.live.*` topics nothing else links, so the alarm colour never showed in the demo. Past
  twelve columns, only the selected, compared, focused, hovered and traced topics and the eight
  busiest keep their name written; **All names** writes them all.

- **Strata 3D on a HiDPI screen: the scene is centred and whole again.** The canvas was displayed at
  its drawing-buffer size — 1.4 to 2 times its frame at a pixel ratio above 1 — and clipped, so on
  any Retina or 4K display the scene sat off-centre with its right and bottom out of sight. The
  WebGL probe now checks the displayed size at ratio 2; it ran at ratio 1 before, which is why it
  never saw it. Found while adding **a real Strata 3D screenshot** (`docs/img/strata.png`, generated
  by `docs/screenshots/capture.mjs`) to the READMEs, the Pages site, the Docker Hub page and the
  operator guide, in place of the site's conceptual illustration.

- **Strata 3D: topics told apart, flows made visible.** A column's colour is now its *family* (the
  first two segments of its name), on eight hues spread round the wheel and kept clear of the colours
  that carry a meaning, with the shade stepping along numbered stages and a socle shape per family as
  a second channel; it was a hue confined to a fifth of the wheel, every column the same teal. A
  **Families** legend filters on one. **Arrange → Pipeline lanes** lays a family out along its stages
  (`sv.layout`). An **Inferred links** layer, off by default and drawn apart from declared lineage,
  shows what naming conventions suggest. Particles travel each drawn link in proportion to what its
  target produced; a `TOPIC_COUNT_DELTA` metric in breach over the pair turns the link red or orange.
  A key trace is placed in time, so the slope between two hits is their latency. Columns, socles and
  shells are more opaque and the floor grid quieter.

- **CI check against drifting demo defaults** (`docs/check-demo-defaults.py`, run with the other
  `docs/check-*.py`). A default in `demo.sh` / `demo.ps1` must be an override of a compose default,
  declared with its reason, or a value the launcher reads itself; a copy of a compose default, an
  undeclared difference, or twins that disagree now fails. Replayed on the tree before the previous
  simplification it reports 35 problems, among them the agent at 0.10.0 and SpectraLLM at 0.12.3
  that went unnoticed for a month.

- **Simpler demo scripts and forecast overlay.** `demo.sh` and `demo.ps1` no longer restate
  nineteen defaults that the compose files already carry, three of them stale: `./demo.sh` ran
  `kex-agent-ai` 0.10.0 and SpectraLLM 0.12.3 (and, with `DEMO_PUBLISHED_IMAGE`, the Explorer
  2.9.1) after the compose files, and so every CI smoke test, had moved to 0.20.0, 0.20.0 and
  2.9.4. **The full demo now starts those versions**; set `KEX_AGENT_IMAGE_TAG` /
  `SPECTRA_IMAGE_TAG` to keep an older one. Nothing else in the rendered configuration changes,
  checked by rendering `docker compose config` for the eight demo modes and twenty-eight
  overlay combinations before and after. `compose/forecasts.yml`'s `explorer` now extends
  `compose/timesfm.yml`'s instead of copying its inference settings.

- **The Timestral shadow model is a setting.** `TIMESTRAL_MODEL` (default `mistralai/Timestral-28M`)
  chooses the checkpoint the forecast service loads; the compose stacks hand the same variable to
  the Explorer as `explorer.forecasting.inference.shadow.model-id`, which every shadow answer must
  name. Mistral AI's 5M, 123M and 209M load through the same adapter. The pin
  (`TIMESTRAL_REVISION`, `TIMESTRAL_SHA256`) is read for one model, so changing the model means
  changing the pin; a mismatch is refused with the model and revision named. The 28M keeps its
  adapter version `kex-timestral-28m-v1`, so existing shadow records keep their identity. The
  published forecast image still bakes only the 28M.

- **Forecast demo with the agent, from published images.** `./demo.sh --forecast --prebuilt --agent`
  (`.\demo-forecast.cmd -Agent` on Windows) adds the Kex-anHarness agent and the Explorer's
  OpenRouter model to the forecast demo, through the overlays `--no-spectra` already uses. The
  Explorer, forecast and agent images all follow `latest` and nothing is compiled; an explicit tag
  in the environment or `.env` still wins. `--agent` is refused outside `--forecast`, the full
  suite already running the agent.

## [2.9.4] — 2026-11-24

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.9.4).

- **llama.cpp 1.0.0.** Every llama.cpp image (local LLM overlay, SpectraLLM hub, CUDA overlay,
  `kex-llm`) moves from `server-b9828` to `server-v1.0.0-b12359-b1b770d`, the CPU and CUDA tags
  still naming one build; the `kex-llm` base is pinned by its new digest. What it brings to this
  stack: much faster prompt processing for Gemma 4 E2B/E4B, the model the assistant and Process
  Mining use (upstream #31356); JSON Schema fixes behind `response_format` (empty objects, `allOf`
  on plain types, a fallback on unsupported regex patterns); a cap on the prompt cache's RAM; and
  SSRF / DNS-rebinding hardening of a server that has no authentication. Its one breaking change,
  the default port moving from 8080 to 9931, does not reach this tree: every `llama-server` is
  started with an explicit `--port`, now commented as load-bearing in `serve.sh`.
  `check-image-pins.py` reads the build number out of the new tag format as well as the old one.
  The Explorer image pin moves to 2.9.3, the release Docker Hub now serves.

- **SpectraLLM's chat server shares one KV pool across its two slots** (`LLM_KV_PER_SLOT`,
  default 12288 → `--kv-unified --kv-unified-per-slot`, new in llama.cpp 1.0). A request may take
  up to 12 288 tokens instead of a fixed 8 192, at the same memory: the pool is still
  `LLM_CONTEXT`. Under contention, llama-server fails every active request when the pool runs
  out, which needs one of them past 8 192 at that moment. The Explorer's prompt budget therefore
  stays sized to 8 192. Empty `LLM_KV_PER_SLOT` restores the fixed split; the agent-eval overlay
  clears it so its single slot keeps its 32 768-token window.

## [2.9.3] — 2026-11-24

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.9.3).

- **CI release and Pages reliability:** update the published Explorer image pins to v2.9.2;
  wait for GitHub Pages artifact indexing before deployment and back off before a retry.

- **Kafka Strata 3D audit fixes.** The time lens survives scene rebuilds; columns keep their
  position, colour and the operator's camera when topics are created elsewhere; a failed activity
  refresh keeps the last sample and says so; polled panels are no longer live regions. One finger
  scrolls the page on touch screens (two orbit, double tap focuses), the ring scale and the
  forecast axis are labelled, the floor follows the frame and the theme, Escape leaves comparison,
  and geometries and label textures are shared across rebuilds. Activity is now requested with
  `POST /api/dashboard/activity` (topics in the body); the GET is unchanged.

## [2.9.2] — 2026-11-24

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.9.2).

- **Optional Schema Registry Explorer:** read-only subject search, version history and schema
  references, normalized side-by-side schema diffs, and explicit version-to-version compatibility
  verification against the registry's policy. A missing registry does not block the application;
  upstream response sizes, timeouts, errors and large UI diffs are bounded.

- **Demo Forecast without a local build:** cross-platform launchers use only published,
  pinned Explorer and checkpoint-bundled TimesFM images; Compose verifies no build survives,
  pulls the images and fails rather than falling back to source builds. Secrets, live demo
  traffic and forecast history are prepared automatically.

## [2.9.1] — 2026-11-23

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.9.1).

- **Metrics / Forecast operational reliability (P0/P1):** ignore elapsed or stale forecast
  threshold predictions; calculate threshold ETA from future timestamps; refresh risk badges
  independently of the metrics collection cadence. The forecast panel exposes every series,
  preserves only detail matching the current result version, and distinguishes summary data from
  unavailable history. Exports now generate correctly escaped CSV rows. The metric editor stacks
  its controls and SQL editor on narrow screens.

## [2.9.0] — 2026-11-23

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.9.0).

## [2.8.3] — 2026-11-22

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.8.3).

- **Optional MCP OAuth JWT resource-server mode:** external issuer/JWK validation,
  required audience and separate `mcp:invoke` / `mcp:admin` transport scopes.
  Legacy shared-token mode remains the default; MCP Tasks and per-tool OAuth RBAC
  remain explicitly unsupported pending separate implementation.

- **Light-first application appearance.** First visits always render in light mode regardless of the OS, including the pre-paint background and browser chrome. The header now uses an accessible binary dark-mode switch instead of cycling System / Light / Dark. Dark mode persists per browser; switching back to light restores the default without a stored override.

- **MCP guide usability pass.** Role-lens filtering without hiding intermediate nodes,
  accessible mobile step list, graph zoom, arrow/Home/End keyboard traversal,
  shareable scenario/step/focus URLs and portable Mermaid export. The public GitHub
  Pages edition now uses a separate checked JavaScript asset and offers the same
  filters, deep links, mobile presentation and focus controls, without live calls.

- **Two additional reviewed Kafka Agent Skills:** `kafka-security-review` for bounded
  topic-policy and MCP deployment posture evidence, and `kafka-schema-evolution`
  for baseline-based drift assessment. Both are read-only, refuse invented security
  or registry compatibility verdicts, and are distributed in the existing MCP
  Skills catalogue with SHA-256 manifests.

- **MCP Skills & Services pedagogical guide.** New in-app page `/mcp/guide`
  and public Pages guide `docs/mcp-guide.html`: four primitives explained through
  examples, actionable do/don't rules, and interactive incident, forecast and skill
  discovery call graphs based on Kex-anHarness's published architecture. Each graph
  node identifies its source and safety contract; it is explicitly not a live trace.
  Help, MCP catalogue, README, Features and the public site link to the guide.
  The text/accessible Mermaid companion is `docs/mcp-skills-services-guide.md`.

- **Agent Skills distribution and catalogue.** The five reviewed `SKILL.md` documents are
  packaged from `.agents/skills` into the JAR and exposed as exact `skill://` resources,
  with a `kex://skills` SHA-256 manifest. The MCP console lists, previews and copies
  skills without executing or installing them. Resource and UI tests verify publication
  and integrity. Full `skills/list`/`skills/get` negotiation remains explicitly
  unadvertised until supported by the Java MCP SDK.

- **MCP Resources, guided prompts and reusable Agent Skills.** The MCP server exposes scoped,
  bounded topic resources with the same tool-level permission, runtime disable, rate, DLP and
  output guards; six parameterized diagnostic prompts; and project-local incident, forecast,
  architecture, CI repair and release skills. The transport probe and its failure cases cover
  resource and prompt discovery/read, with registration and admission tests. See
  `docs/mcp-skills.md`.

- **A spatial interface, light or dark.** The application follows the system appearance — or a choice made
  from the header: System, Light, Dark — and the choice no longer freezes the first time it is read. Floating
  navigation (sidebar, header, palette, dialogs, tooltips, toasts) is glass; tables, charts and the SQL editor
  stay opaque. Settings → Appearance adds six accent colours (every pair held at 4.5:1 or more in both
  schemes) and a compact density. Along the way: the light-theme outline of 24 cards that did not render, input
  borders held at 3:1, an iOS-style switch, a sliding segmented control, a two-ring focus indicator, a
  dashboard in bento composition, and Data Model nodes that follow the scheme. The documentation screenshots
  are regenerated in both schemes (`docs/img/<screen>.png` and `<screen>-dark.png`), and the Pages site
  follows the visitor's system with the same tokens. Rationale, pass by pass, in
  `docs/notes/spatial-light-theme.md`.

- **Opt-in enterprise MCP OAuth JWT authentication (phase 1):** pinned HTTPS JWKS,
  validated issuer/audience/time, scoped HTTP routes and stable principal fingerprints.
  OAuth mode is restricted to read-only MCP until tool-level RBAC exists; the legacy
  bearer-token mode remains the default. See `docs/mcp-enterprise-auth.md`.

- **MCP reference graph navigation and Pages parity.** The in-app guide gains a
  nine-step quick-navigation rail, separates invocation from evidence return,
  recentres deep-linked/keyboard-selected nodes and uses a full-size vertical list
  on tablets. GitHub Pages now actually loads the external interactive controller,
  restores filters, zoom, deep links, copy actions and accessible mobile navigation;
  a PR preflight guard catches missing DOM controls or script inclusion.

## [2.8.2] — 2026-11-21

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.8.2).

## [2.8.1] — 2026-11-21

- **Forecast demo: five live series instead of two.** `./demo.sh --forecast` now feeds five topic pairs
  (`demo.live.*`) and seeds nine hours of history for each: the unshipped orders (a ramp towards its
  thresholds) and the request backlog (an hourly cycle) as before, plus imports creeping up with noise, a
  stationary noisy series with nothing to announce, and a level that shifts every ninety minutes — a change
  no forecast can see coming, which *Previous forecast vs actual* then shows. *Forecast all eligible* starts
  the four that are not forecast on arrival. The two topics of a pair share their keys, so a key traced in
  Stream Flow (`orders-1`) is found in both and the time between them is real. The noise is a function of the
  minute, so the seeded past and the live future are one signal.
- **Type scale and loading states.** Secondary text uses two sizes, 11 and 12 px: the 10 px step (184
  uses in 26 files) is gone, read too small beside 11 px for no distinction anyone could name; 9 px is
  left to the uppercase type badges. Panels that said "Loading…" in a sentence — the SQL editor's topic
  list, the Process Mining topic picker, the forecast panel, its assistant, the metrics help — show a
  skeleton in the shape of what is coming (`ListSkeleton`, announced once as a status).
- **UI, third pass.** Lineage opens framed on its graph (at a readable scale, scrolling from its sources when
  wider) and names its node types in plain English ("Queries", not "Querys"). Compare's topic pickers are
  searchable fields with a border instead of borderless `<select>`s that read as a bare chevron, and a topic
  list that cannot be loaded is said in the panes rather than in a toast. The SQL editor says what to do when
  it is empty. The dashboard says a healthy topic quietly — a coloured badge only for what is not — and its
  diagnostic overview counts the topics that went silent (on the rows measured) instead of repeating the
  health tile. A metric card's actions show on hover and keyboard focus (always on touch), and deleting it
  is behind a "⋯" menu rather than an icon beside Refresh and Edit.
- **Dashboard, second pass.** An accent on a KPI tile now means a state: only *Cluster Health* carries one
  (green, or red when degraded); the counts no longer do, so the row reads as one family. The topic table's
  controls are two rows instead of one crowded wrap: the filter and the saved views above, the display
  options (the four toggles, Activity, Scale, Show) in a group of their own below, at one control height.
- **UI polish.** The sidebar's last entry (Process Mining) is no longer cut flat on a 900 px window: tighter
  spacing, and an edge that fades only while the list really scrolls. The Metrics page's animated
  background is now opt-in (a *Background* toggle, remembered on this browser; off by default) — lines
  drifting across the cards read as noise on a page kept open to be read. The SQL editors use a Monaco
  theme in the application's own colours (`kse-dark`) instead of `vs-dark`'s neutral grey. The metric
  cards fill the page width (`auto-fit`) instead of leaving a column empty.
- **Stream Flow metrics: labels from the payload.** The drawer can add up to three fields of the latest
  record of the topic (the hop's source) as labels — the existing `labelTopic` / `labelFields`
  mechanism. A field that visibly changes with every record (an id, an instant, a UUID, a measured
  number, long text) is shown with the reason and cannot be chosen: it would mint a new series at
  each refresh.
- **The silence of a topic** (`KAFKA_CLUSTER_COUNT`, measurement `LATEST_RECORD_AGE`): the age of its
  newest record, in milliseconds — a producer that stopped shows even when nothing reads the topic.
  An empty topic or a failed read is an error, never an age of zero. Offered in the Stream Flow
  drawer and in the metric editor.
- **Stream Flow: create metrics from a link between two topics.** Each arrow of the graph is now a target
  (mouse and keyboard): clicking it opens the metrics drawer for that hop only — its transit latency,
  ticked, and the records it loses, labelled `source_topic` / `target_topic`.
- **Stream Flow: create metrics from a topic of the graph.** Select a topic and press *Create metrics*:
  a drawer proposes the transit latency of the hop into and out of it (the server's own suggestion,
  thresholds derived from the measured hop), the records lost on each hop, the consumer lag of a group
  reading it and the records produced to it. Tick, untick the labels you do not want, create — no SQL.
- **Fixed Prometheus labels on a metric** (`templateParams.staticLabels`, at most 8): added to every
  series of the metric, checked on save (label names only, never `metric_id` / `metric_name` /
  `metric_type`). Stream Flow names the hop it measures with them (`source_topic`, `target_topic`,
  `topic`, `consumer_group`).
- **Forecast chart: an accessible alternative.** The panel's chart carries a summary label (observed and
  predicted point counts, the forecast's range) and a "Chart data as a table" disclosure listing every
  point — time, kind (observed, imputed, predicted), value and the 80 % band — which was reachable only on
  hover. Rendered only when opened. The card's two charts are named too (latest value, predicted range; the components chart lists its series).
- **Compact layout: the forecast continues the sparkline.** Each line now carries its forecast's median as a
  dashed continuation of the measured history, from the last measured point and at the same step width;
  at most half as many predicted points as measured ones, so a short history is not squeezed into a corner
  (the card's own fix). None for a counter, whose forecast is a rate per second beside a counter's reading.
- **Forecasts: fewer reads, and more to do with what they say.** The pilot service keeps each series'
  latest record between writes: `GET /api/forecasts` read and decoded every series' whole record (up to
  512 context points) on every poll of every tab, to strip its history; a local write drops the entry, a
  write by another instance shows within 15 s, and STALE is still judged on every read. The page asks for
  the forecasts again only once the pilot's next cycle is due (`nextCycleAt`, at least every two minutes),
  and the panel's per-series reads wait while it is off screen. A card says how far a new forecast moved
  its predicted threshold ("4 min sooner than the previous forecast"); the panel lets a threshold be tried
  before it is set; *Forecast all eligible* creates the missing forecasts in one confirmed batch and names
  each refusal; and *Notify me* raises a browser notification when a forecast newly predicts a threshold,
  while the page is open — nothing is sent anywhere else.

- **MCP: `kex_list_forecast_threshold_reaches`, the card's predicted threshold for an agent.** The only
  forecast-threshold tool, `kex_list_predicted_threshold_breaches`, judges a series' configured threshold
  *policy*; the Metrics page and `explorer_forecast_threshold_eta_seconds` read the metric's *own* warning
  and critical thresholds — so an agent asking "what is about to breach" got a different answer from the
  screen. The new read-only tool gives one row per authorized series through the same
  `ForecastThresholdReach`: `REACH` (level, likelihood, instant, seconds until it), `NO_REACH`,
  `NO_THRESHOLDS`, `NOT_COMPARABLE` (a counter's rate forecast) or `NOT_EVALUATED`, each with its reason,
  and `PARTIAL_FAILURE` coverage naming the series with nothing to read. The pilot now has six tools.
- **Docs: Docker Hub, GitHub Pages and READMEs caught up with the forecasts.** The Docker Hub overview
  describes forecasting from a metric card and alerting on `explorer_forecast_threshold_eta_seconds`, and
  stays under its 25,000-byte limit by sending the MCP review configuration to `DOCKERHUB-OPERATIONS.md`,
  which already carried it. On the GitHub Pages site, the "work in progress" list named three pull requests
  merged since, and the forecast section still described the retired "Prepare a forecast" flow.
- **Metrics page: a compact layout, the reliability trend, and what to do about a predicted threshold.**
  A *Compact* layout shows one line per metric (verdict, value, a plain-SVG sparkline, the forecast's
  predicted threshold) for deployments with dozens of metrics, remembered in the browser. Beside the
  Reliable / Fair / Watch badge, the coverage of each open cohort is drawn as a trend and named
  (improving / steady / degrading), since the badge says where the forecast is, not where it is going.
  And the predicted-threshold badge offers the Alertmanager rule on `explorer_forecast_threshold_eta_seconds`
  (paired with collection freshness) and a link to each topic the metric reads.

- **Metrics page: one clock, cards that render only when they change, and what each forecast and refresh
  costs.** The list was read every 15 s while the server recomputes every 30 s, and the forecast panel ran
  a second loop beside it; both now read on one clock, at the tick the server reports. Each card is
  memoised and the page keeps every unchanged metric, forecast series and handler the same object between
  polls, so typing in the editor or a poll that moved one metric no longer redraws every chart. A card says
  when its forecast was made and when the next cycle is due, and, when its last refresh took more than half
  the loop's tick, that it delays every other metric (`GET /api/metrics/refresh-costs`; the loop stays
  single threaded by design). The "No forecast" filter says why, grouped. And the predicted threshold the
  card shows is published as `explorer_forecast_threshold_eta_seconds{metric_id,level,likelihood}`, so a
  forecast can be alerted on in Alertmanager — `ForecastThresholdReach`, the server twin of
  `forecastBreach.ts`, recomputed on the forecast pilot's own thread, never on the scheduler metric
  collection owns.

- **Compose: one broker definition, one Kafka image.** `compose/spectra-hub.yml` extended nothing and
  carried its own copy of the broker, its volume fix and the demo seeder; it now `extends` the base's, as
  `compose/dev.yml` already did. The image is written once (`KAFKA_IMAGE`, default `apache/kafka:4.4.0`,
  in `.env.example`) instead of in a dozen places. The resolved configuration is unchanged for every
  stack and overlay combination; `docs/check-image-pins.py` now resolves the YAML alias it is read through.
- **Housekeeping: `unused/`.** Two files nothing referenced moved there, path preserved, so a `git mv`
  restores them: `docs/SQL-BOUNDED-FLINK-STUDY.md` and the SPA's `LoadingSpinner.tsx`. Everything else that
  looked orphaned is loaded by convention (workflows, test discovery, issue templates) or named by a note.

- **CI drives the Metrics page against the forecast demo.** `ci/demo-forecast-ui.mjs` runs in the
  `forecast-stack` job after the backend smoke: the list's *Has a forecast* / *No forecast* filters keep
  what the server lists, *Breach predicted (N)* keeps N cards each with its badge, the sort keeps every
  card, and the forecast panel draws the metric's own thresholds. Relations only — never whether the
  badge is showing, which depends on where the demo's curve is in its cycle.
- **Kafka 4.4.0.** `kafka-clients` (`kafka.version`), every bundled broker image
  (`apache/kafka:4.4.0`, the CI's `apache/kafka-native:4.4.0`), the Testcontainers broker and the
  docs, badges and pins that name the version. Unchanged on purpose: `flink-connector-kafka`
  (5.0.0-2.2 is still the latest published) and Confluent 8.3.1.

- **The Metrics page reads at a glance.** The card's disclaimer paragraph is an ⓘ beside a one-line
  legend, its chart is taller (120 px), and "Last checked: 87 % … mean error" became a *Reliable / Fair /
  Watch* badge with the figures one hover away. The Forecast button says what it does on hover and focus
  and says "Creating forecast…" while it works. The list can be filtered on *breach predicted* and sorted
  by the soonest predicted threshold, and the Forecast panel draws the metric's own warning and critical
  thresholds the way its card does (`thresholdPlacement.ts`, one rule for both; none against a rate).

- **The demo can show a forecast working.** Its topics were seeded once and stood still, so no metric
  had a history and a forecast waited two hours. `./demo.sh` now also starts `compose/demo-forecast.yml`:
  a generator feeds two topic pairs (orders not yet shipped, degrading towards their threshold; a
  request backlog on an hourly cycle) and a seeder writes the nine hours before the Explorer's first
  recording of each, marked `demo-seed-<n>`, from the same curves. The first is already forecast when the Metrics page
  opens, with its "Warning expected in ~N min" badge; the backlog's is the Forecast button, with its
  hourly cycle found and its first forecast one minute away. `docs/metrics-demo-scenarios.md` tells the
  story; `docs/check-demo-forecast.py` and the `forecast-stack` CI job hold it. **`./demo.sh --forecast`
  (`.\demo.cmd -Forecast`) starts that demo alone**, with nothing to configure: no LLM key, no SpectraLLM,
  no agent, every variable defaulted.
- **A forecast can be set beside what then happened.** "Previous forecast vs actual" on the forecast
  panel draws the latest forecast whose whole horizon has been measured over the measured curve,
  and says how it did: how many measured points fell inside its 80 % band, its mean error in the
  series' unit, and which way it leaned when it leaned. The metric card says the same in one line
  from the quality window the list already carries ("Last checked: 87% of 30 points in the 80% band
  · mean error 42 ms"). `GET /api/forecasts/{seriesId}/previous` serves that forecast (204 until one
  has matured): it is read from the results already kept, so nothing new is stored.
- **Creating a forecast is one click, and the form is only for when it fails.** Every forecast
  starts from an existing metric, so the card's **Forecast** button creates it without opening
  anything and a toast says when the first forecast follows; the form opens for that metric, on the
  reason, only if the creation stops. Gone with it: the panel's "Configure a forecast" and the
  form's metric selector, the fields the metric already answers (unit, environment, history cluster
  and collector IDs), and the source attestation for a template metric, whose sources are declared.
  The forecast panel's five folds are two: Quality and Configuration, and it has no series selector:
  a card's **Details** shows that metric's forecast in it, named as the card names it.
- **The SPA's seven open dependency alerts are closed.** `dompurify` (bundled by the Monaco editor,
  five low advisories) to 3.4.17, `minimatch` (ESLint's TypeScript parser, a moderate ReDoS) to
  11.0.5 and `zod` (an ESLint plugin's, memory exhaustion) to 4.6.7, through `overrides` since no
  parent release carries them yet. Only `dompurify` ships in the application; the other two are
  build-time. `npm audit` reports none.
- **A metric card says when its forecast reaches a threshold.** "Warning expected in ~12 min
  (≥ 2,150, median)" when the median reaches the metric's own warning or critical threshold,
  "possible" when only the 80 % band does, critical before warning, in the direction the two
  thresholds imply — a reading of the forecast, not an alert. A threshold near the curve widens the
  card's scale to stay drawn; one far away is named under the chart ("↑ crit 7,600 off scale")
  instead of silently leaving it. A counter's forecast is a rate per second, so its thresholds are
  neither drawn nor compared there, and the card says the chart is a rate. The forecast status
  carries a progress bar, and the assistant counts the history already recorded when it says when
  the first forecast follows (it promised "~2 h" whatever was there).
- **A metric's forecast reads as the continuation of its curve.** The card's button is now
  **Forecast**: one click creates it (with the cycle the history shows), it is disabled with the
  reason when no forecast is possible and gone once one exists. The card draws the last hour the
  model read on a time axis shared with the prediction, a "now" marker and a cyan dashed median with
  its 80 % band — the median was never drawn before (an `AreaChart` ignores `<Line>`) and shared
  the healthy-card colour. In the panel the median starts on the last measurement, the value axis
  fits the data and the threshold instead of starting at zero, and the tooltip is dark.
  `GET /api/forecasts` now keeps the latest 60 context points per series.
- **Forecast polling no longer decodes what it throws away.** `GET /api/forecasts`, polled every
  30 s, decoded each series' whole latest result (512-point context included) only to drop the points;
  the latest result key is now read first and the payload decoded only when it changed, results being
  immutable. Series preparation hashes each distinct identity once rather than every row (2.45 of
  10.4 ms per 4 096-row preparation). This closes `METRICS-FORECAST-AUDIT-2.md`.
- **The rest of the second forecast audit.** A counter reset no longer refuses the whole 512-point
  context: it starts after the last reset once 128 points follow it, and says how far it has got until
  then. Cycle detection reads the history on its regular grid, a missing or imputed point as a hole,
  and the preview is computed once per closed step. In the assistant, the threshold suggestion follows
  its direction (0.5× the latest value for "Below"), and no history is drawn under an interval it was
  not read at; the panel offers only the windows the context can fill. `kex-llm` runs as uid 10001. The
  publication workflows no longer depend on an empty `inputs.tag` on a tag push, and
  `compose/llama-cpp.yml` mounts its scripts from this checkout (`./scripts`, resolved against the first
  file's directory) — `docs/local-ai-stack-check.py` now refuses a bind mount that is not a file here.
- **The forecast assistant no longer proposes a cycle for a series that merely drifts.** Its cycle
  detection read a raw autocorrelation, which is high at every lag of a trending series: 94.5 % of
  random walks were given an hourly cycle, applied by default. The correlation at the cycle's lag must
  now also stand 0.5 above the one at half that lag. The history preview now normalises the metric as
  the approval does (a non-canonical stored form read another series), and deleting a metric gives its
  history enrolment slot back (the 101st distinct metric of a process was silently not recorded;
  refusals are now counted in `explorer_forecast_history_enrollment_refused_total`).
- **The Dashboard's two diagnostic links have a 24 px target.** "Inspect topics" and "Open
  dead-letter explorer" (added with the actionable diagnostics) measured 16 px high, which put the
  Dashboard at 3 undersized targets against a budget of 1 and failed the layout check of the
  screenshots job on every pull request. `min-h-6`, as `SortButton` and `Tooltip` do; the budgets
  are unchanged.

## [2.7.0] — 2026-11-19

- **The offline forecast overlay can no longer be used without its base.** Run as
  `-f docker-compose.yml -f compose/forecast-offline.yml`, it started a bare `timesfm` beside an Explorer
  with no inference, no history and no credentials, and the panel read "The forecast stack is not
  running". It now fails at `config` ("depends on undefined service forecast-postgres"), and
  `bin/forecast-stack.sh --offline` runs the three files with the credentials file.
- **The local LLM can start with no download.** `compose/llama-cpp-offline.yml` runs
  `ghcr.io/devdownin/kex-llm`, a new image of llama.cpp with Gemma 4 E4B (Q4_K_M, Apache-2.0, the
  model retained for Process Mining and the assistant) baked in and checked against its pinned
  SHA-256 at build time. A new workflow publishes it, and CI boots it with `--network none` and
  waits for a real completion. No licence condition travels with it.
- **The forecast stack can start with no download.** `compose/forecast-offline.yml` runs
  `ghcr.io/devdownin/kex-forecast`, the new `offline` target of `services/timesfm/Dockerfile`, with
  TimesFM 2.5 and Timestral-28M (Mistral AI, scored as a shadow) baked in and verified against their
  pinned SHA-256 at build time. A new workflow publishes it (GHCR, amd64), and CI boots it with
  `--network none` and waits for both models to be ready. Timestral's licence excludes companies
  above USD 20 M monthly revenue and travels with the image (`services/timesfm/licenses/`).
- **The forecast assistant reads the metric's history.** `GET /api/forecasts/candidates/{id}/history`
  returns the recorded points at the chosen interval; the assistant draws them, proposes the
  repeating cycle they show (autocorrelation at the daily and hourly lags) and a threshold from the
  latest value, asks how far ahead in time, and folds the environment away. The panel's chart uses
  the app's palette and can show 60, 180 or 512 points, and `/progress` is no longer read for a
  series whose answer is not on screen (`thresholdConfigured` joins the series view).
- **Preparing a forecast is one screen.** The assistant was two steps with a **Continue to sources**
  that decided nothing and a **Back** drawn as the primary action beside a disabled **Start
  forecasting**. Choosing a metric now reveals the form; four tiles state what the defaults give —
  the forecast value in plain words, the interval, how far ahead, and how many points a first
  forecast waits for with the time that is (`GET /api/forecasts/candidates` now carries
  `minimumContextPoints`) — and the panel then shows the series that was just started instead of
  the first of the list.
- **A count delta counted by offsets is forecast.** Every `TOPIC_COUNT_DELTA` writes a `scopeNote`,
  and history recorded any summary carrying one as `LIMITED_SCOPE` — so no count delta was ever
  forecast, while the assistant listed it eligible and let it be approved (`INVALID_DATA`, for
  ever). A note explains the method as often as it states a limit: a count by offsets reads each
  whole log at one instant. The template now says so with `complete` (true for `OFFSETS` without a
  warning), as `CONSUMER_TIME_LAG` already did, and history treats a note as a limit only when
  `complete` is not true. A count delta read record by record stays limited — it is bounded by its
  row ceiling — and the assistant now refuses it before approval, naming `countBy: OFFSETS`.
  Found by the Convergence suite's forecast bench; the test reads the summary the refresh writes
  rather than one written for it.

## [2.5.0]

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.5.0).

## [0.3.0] — 2026-11-15

- **A count-delta or transit-latency forecast finds its history.** A `TOPIC_COUNT_DELTA` refresh row
  carries `operation`, `left_topic` and `right_topic`, a `TOPIC_TRANSIT_LATENCY` row `source_topic`
  and `target_topic`, and history records them as the series' labels — while the approval computed
  the series id without any (only `CONSUMER_TIME_LAG`'s were named). The approved series was never
  the one recorded: an eligible candidate, approved, then `No observations in the requested
  context` for ever. `MetricService.pinnedLabels` is now the one reading — the refresh rows are
  built from it and the approval and covariate export compute their ids from it. Found by the same
  bench; `MetricServiceTest` checks the approved id against the captured observation, as it already
  did for the time-lag case.
- **A produced-offsets forecast is produced at last.** `KAFKA_CLUSTER_COUNT` / `PRODUCED_OFFSETS`
  was recorded in history as a `GAUGE` — the only type that template accepts — while the forecast
  assistant, rightly, proposed it as a `COUNTER_RATE`. Preparation then refused every point as
  `INVALID_DATA`, so the series was approved and never forecast, from the page as from
  `POST /api/forecasts/series`, and the produce-rate covariate the TimesFM note documents could not
  be used either. Both sides now read one function, `MetricObservation.semanticKind`, and such
  observations are recorded as `COUNTER`. History written before this reads `SCOPE_CHANGED` until
  it leaves the series' context window. Found by the Convergence suite's forecast bench against a
  real stack; the existing preparation tests built their observations by hand with the kind the
  journal never wrote, and the new test goes through the journal.

## [2.4.1] — 2026-11-13

- **A fully local AI stack in one command: `bin/local-ai-stack.sh`.** `compose/local-ai.yml`
  layers on `compose/forecasts.yml` and `compose/llama-cpp.yml` and fills in what they leave to
  the operator: Qwen 2.5 7B Instruct (Q4_K_M, pinned by revision and SHA-256) as the model for
  Process Mining and the assistant, and the Timestral shadow pinned (`TIMESTRAL_REVISION`,
  `TIMESTRAL_SHA256`) and scored beside TimesFM. **Starting it accepts Timestral's Modified MIT
  licence, which excludes companies above 20 million USD of monthly revenue** — the other stacks
  still ship that pin empty. `docs/local-ai-stack-check.py` holds the values the overlay writes
  twice to each other, in CI.

- **BREAKING — llama.cpp replaces Ollama as the local runtime.** The provider `OLLAMA` is gone:
  write `CLAUDE_PROVIDER=LLAMA_CPP` (and `EXPLORER_ASSISTANT_PROVIDER` likewise). A deployment that
  still names `OLLAMA` — in its environment or in settings saved from the Settings page — is
  refused at boot with that sentence rather than with a failed enum conversion. The provider's
  default address is `http://localhost:8083/v1` (llama-server's own 8080 is this application's)
  and its default model name `gemma-4-e4b-it`, the alias the bundled stack serves.
  `compose/ollama.yml` becomes `compose/llama-cpp.yml`: the llama.cpp server image the SpectraLLM
  stack already pins, one GGUF downloaded once (`LLAMA_CPP_MODEL_FILE` / `_NAME` / `_URL`, Gemma 4
  E4B Q4_K_M by default), published on the loopback only. `OLLAMA_PORT`, `OLLAMA_MODEL` and
  `OLLAMA_CONTEXT_LENGTH` become `LLAMA_CPP_PORT`, the three model variables and
  `LLAMA_CPP_CONTEXT`. `setup-llm.sh` / `setup-llm.ps1` start a `llama-server`, and
  `bin/llm-eval.sh` takes Hugging Face GGUF repositories and runs one server per candidate. The
  weights of a previous Ollama volume are not reused.

- **ksqlDB → Flink migration examples.** `docs/QUERY-EXAMPLES.md` carries the queries of the
  ksql2flink laboratory — the Lexhistoric projection and its `UNION ALL`, the socle ET referential
  and its join, the hourly indicator, the classification-quality threshold — rewritten for the
  embedded engine: no UDF, `LAST_VALUE` for `LATEST_BY_OFFSET`, `JSON_QUERY` for `REDUCE`.
  `setup-demo-peage.sh` seeds the five topics they read, on demand only, and
  `DemoQueryExamplesTest` holds them to it like every other demo query.

## [2.3.4] — 2026-10-20

- **A topic can be queried by its own name.** `SELECT * FROM "demo.orders"` answered "Object not
  found": the topic was registered as the table `demo_orders`, but the statement reached the planner
  as written. Unquoted it fared no better — `demo.orders` was read as table `orders` of database
  `demo`, and `orders-v1` as a subtraction the validator refused before anything was registered. The
  name a topic has in the cluster, quoted or not, now reaches the table registered for it, in a
  `SELECT`, a `JOIN`, a window, the target of an `INSERT`, `DESCRIBE`, and the editor's pre-flight
  check, which used to refuse what Run accepted. A name is left as written when no topic carries it,
  when a table already does, and — bare and dotted — when its first segment is a catalogue or a
  database, so `sales.orders` keeps meaning that table. The table name still works everywhere it did.
  One case is read the other way: an unspaced subtraction whose operands spell exactly a topic's name
  (`a-b`, with a topic `a-b`) is that topic.
- **Metrics, the lineage graph and the MCP scope guard read those names too.** A metric on
  `FROM orders-v1` had its scan option inserted inside the name, and one on `FROM "demo.orders"` got
  no option, no direct read and no offset count; the lineage graph dropped an edge naming
  `demo.orders` because it matched no node, and the MCP guard refused both spellings as unreadable
  while the engine ran them. Each now recognises the name; the lineage edge lands on the table's node
  and the guard still resolves every source to its topic before checking the allowed prefixes.
- **The demo's example queries and the help page say what runs.** The help page claimed a dotted
  name "would not resolve" and that only the first table of a join is registered — both false — and
  its naming lab offered the underscored name as the only one to type. It now teaches the topic's own
  name first, shows the table it resolves to, and names the real join pitfall (qualifying a column by
  the table once an alias exists). `DemoQueryExamplesTest` reads `docs/QUERY-EXAMPLES.md`, the
  suggestions `setup-demo.sh` prints and the help's lessons, and fails on a topic no seeder creates.

## [2.3.3] — 2026-10-20

- **Typing a topic no longer empties the selected labels.** The selection was dropped on every
  keystroke that changed the topic text — one character typed and deleted lost it, with no way
  back. It is now kept while the topic is typed and settled by the preview of the topic finally
  chosen: only the labels that topic's latest message carries survive, and a partial name that
  previews nothing changes nothing.
- **The editor's footer says where the error is.** "Fix errors before saving" now comes with a
  button that jumps to the tab that fails — the metric SQL or parameters, or the table DDL — when it
  is not the one open.
- **The metrics and forecast pages stop polling behind a hidden tab.** The list (every 15 s) and the
  forecast panel (three requests every 30 s, one of which re-prepares the series from PostgreSQL)
  read only while the tab is visible and once on return; a poll that brings nothing new no longer
  re-renders the page; a series whose shadow answered 404 is not asked again until the panel reloads;
  the label preview waits for the typing to stop instead of building a consumer per keystroke; and
  the background animation stops when reduced motion is switched on mid-session.
- **A stale answer no longer wins.** Suggestions, the SQL preview and the label preview each take a
  request number, so a slow response landing after a newer one — or after the SQL was edited — is
  dropped; a preview that failed shows the server's reason instead of "Preview request failed".
- **A backend that is down no longer reads as an empty page.** A failed metrics load shows the
  error with a retry instead of "No metrics yet" (one toast, not one per poll); a failed first
  suggestion derivation shows only its error; the forecast cards drop their stage when the status
  cannot be read; and an approval refusal stays beside its button instead of vanishing at the next poll.
- **The editor keeps what was written.** Changing the topic retargets the `'topic'` option and the
  table of a hand-edited DDL instead of regenerating the JSON template over it; switching template
  keeps only the parameters both require; a template metric saves no SQL and its card shows none;
  and a drag that ends on the backdrop no longer closes the editor and deletes the draft.
- **The forecast panel reads in plain words.** READY is "Forecasting" in a neutral badge, the
  strategy "TimesFM" or "Baseline fallback", the chart has a legend, a dashed median, the 80 %
  interval as `low – high` in its tooltip, and dates on its ticks when it spans more than a day.
  The assistant says why starting directly is unavailable, refuses on the field a declaration that
  drops a topic or group the metric reads, and offers "Configure another metric" once it is done.
- **The alert rule a metric card copies fires for a metric that has labels.** The gauge carries
  its row labels (`GROUP BY` columns, label chips) and `explorer_metric_last_success_timestamp_seconds`
  only `metric_id`, `metric_name` and `metric_type`; `and` matches on the whole label set, so the
  rule never fired on a labelled gauge, through a real breach. It now reads
  `… and on(metric_id) (time() - … < S)`.
- **Saving a metric no longer overwrites what the server measured, nor keeps the error of the
  definition it replaced.** The editor posts the card as it was when the modal opened; the server
  now keeps its own last value, timestamp, history and summary, and when the definition changed
  (SQL, template, labels, DDL, mode) the value and the error of the old one are cleared, so the card
  reads "pending" exactly while its series is absent. History is still kept across an edit.
- **A metric on a topic with credentials keeps its left/right and p95 curves.** Masking the DDL for
  display rebuilt the record without its component series.
- **Smaller fixes on the metric editor.** A topic named `account-delete-requests` no longer blocks
  Save on the word "delete"; a window, row count or cadence picked in the editor is read by the
  refresh-cost sentence and the "every …" chip; the dead-letter link saves a bounded-scan template;
  a process-mining status field named `value` or `result` is quoted as an alias too; an old save
  error is no longer shown when another metric is opened; the help page's `RAW_SQL` example parses.
- **A fallback or stale forecast no longer counts down to approval on the metric card.** The server
  rules both out before it looks at the quality block; the card now says "Fallback" or "Stale" and
  the timeline stops showing a stale forecast as done.
- **Timestral-28M runs as a shadow of TimesFM 2.5.** `services/timesfm` gains
  `POST /v1/shadow/forecast` and `/health/shadow/ready`, in a worker process of its own that yields
  (429) while TimesFM computes and never touches `/health/ready` or `/v1/forecast`. It is off
  unless the operator pins both `TIMESTRAL_REVISION` and `TIMESTRAL_SHA256`; half a pin refuses to
  start. The pin is not committed: the weights' Modified MIT licence excludes companies above
  $20M monthly revenue, so accepting it is the operator's call. A shadow answer is never served,
  activated or alerted on.
- **The pilot scores both models on the same cohorts.** The shadow phase runs after TimesFM's record
  is committed, writes only to `kex_forecast_shadow_v1`, and feeds a second quality window over the
  same blocks and baselines; a new pin restarts the evaluation. `GET /api/forecasts/{id}/shadow`
  returns the comparison with `wouldQualify`.
- **Lag and produce rate as covariates, shadow only.** `explorer.forecasting.pilot.shadow-covariates`
  adds a second shadow forecast with up to four past covariates cut to the target's grid, scored
  against the shadow without them and against TimesFM. A covariate reading a topic the target does
  not declare is refused. The produce rate comes from a new `KAFKA_CLUSTER_COUNT` measurement,
  `PRODUCED_OFFSETS`, which answers `null` rather than a partial sum when a partition is silent.
- **The comparison is visible.** A collapsed "Shadow model comparison" section on Metrics Forecast,
  and `kex_get_shadow_comparison` over MCP — registered only when the pilot, inference and the
  shadow are all on, with every answer carrying `SHADOW_NOT_SERVED`.
- **The hub stack moves to SpectraLLM 0.12.3.** 0.12.1 and 0.12.2 fail to boot (their property
  records were left unbound); 0.12.3 carries the fix.

## [2.3.2] — 2026-10-17

- **A trace target that does not exist is reported as not read, not as an empty topic.** A missing
  topic in Stream Flow's targets or `kex_trace_key`'s `topics` was still searched, found no
  partition and counted as scanned, so the trace could answer `EXHAUSTED` — a complete negative —
  about a topic that does not exist. In the agent eval the 3B model traced `demo.orders.6` for
  `demo.orders.6.delivered` and concluded the order was never delivered. Such a topic is now failed
  (`PARTIAL_FAILURE` over MCP), and the warning names the existing topics it is a prefix of.
- **`agent-eval.yml` takes a `request_timeout_s` input**, passed to the harness as
  `AGENT_EVAL_REQUEST_TIMEOUT_S` (empty keeps 600 s). Qwen2.5-7B on the standard runner did not
  finish its first tool-laden turn within 600 s, so every 7B scenario was skipped; raise it with
  `budget_scale` (1800 and 30 for the 7B).
- **An exact-key search on a single-partition topic no longer claims to have narrowed.** Key
  partitioning (always on in the exact-key mode of Stream Flow and `kex_trace_key`) warned "Scanned
  partition 0 of 1 only … Turn key partitioning off to scan every partition" on a topic with one
  partition, where the read had covered the whole topic. An agent eval run read that warning as a
  partial scan and hedged a correct "not found" (`recalled-absence-is-confirmed`, 2 of 3 attempts).
  One partition is now scanned without the shortcut and without the warning.
- **The pull requests the workflows open can start CI on their own.** `release.yml`'s follow-up and
  `image-pins.yml`'s `sibling-bump` use the optional `AUTOMATION_PR_TOKEN` secret when it exists
  (a fine-grained token or an App token with contents and pull-requests write); a pull request
  opened with `GITHUB_TOKEN` starts no workflow, which is why they had to be closed and reopened.
  Without the secret nothing changes.
- **Sibling pins are bumped, not only reported.** The weekly `image-pins` run gains a
  `sibling-bump` job: `check-image-pins.py --bump-siblings` moves the SpectraLLM and Kex-anHarness
  pins Docker Hub has overtaken, and a pull request is opened for review — as `release.yml` already
  does for the Explorer's own pin.
- **One slogan per surface.** The site's title, hero and meta description now say what the README
  and the Docker Hub page say.

- **The three-project stack is booted in CI.** `ecosystem-stack` starts Kafka, the Explorer and the
  Kex-anHarness agent from `compose/ecosystem.yml` and asserts that the agent finds the `kex_*`
  tools by service name and gets an answer from one — where `config` was all that had checked it.
- **The sibling projects' image pins are checked too.** `check-image-pins.py` requires one tag per
  sibling (SpectraLLM, Kex-anHarness) across the tree, and with `--published` asks Docker Hub
  whether it is behind; "newest" is now the most recently pushed `X.Y.Z`, since a mistyped tag
  (`kex-agent-ai:9.9.23`) outranks every real release by number. The hub stack moves to
  **SpectraLLM 0.11.0**, which had been published while the stack went on pulling 0.10.0.
- **`check-ecosystem.py --siblings`**, on the weekly `image-pins` schedule, compares the shared
  script with its copies in SpectraLLM and Kex-anHarness.

## [2.3.1] — 2026-10-12

- **A process stage no longer has to name a consumer group.** `kex_process_health`,
  `kex_compare_process_state` and `kex_incident_evidence` published a schema in which every
  component of a stage was required, so the MCP server — which validates a call against it —
  refused `{"name": "input", "topic": "orders"}` before the tool ran, though the code and the
  description both treat `name` and `consumerGroupId` as optional. Only `topic` is required now.
  Found by Kex-anHarness's live contract against the 2.3.0 image.

- **`compose/ecosystem.yml` runs the three projects together** — this one, SpectraLLM and the
  Kex-anHarness agent — from published images, on top of `compose/spectra-hub.yml` and its
  `.mcp.yml`. The hub stack's SpectraLLM API moves from host port 8081 to **8089**: 8081 is the
  agent's, and the port plan the three READMEs now share is 8080 Explorer · 8081 Kex-anHarness ·
  8088/8089 SpectraLLM UI/API · 9092 Kafka.

- **The « Ecosystem » section is generated.** `docs/check-ecosystem.py`, the same file in the three
  repositories, writes it into both READMEs and the Docker Hub page and fails CI when one drifts.

## [2.3.0] — 2026-10-11

- **The SpectraLLM hub stack pins SpectraLLM 0.10.0** (was 0.9.0), the first release that carries
  its MCP server — so `compose/spectra-hub.mcp.yml` works without setting `SPECTRA_IMAGE_TAG`.

- **`compose/spectra-hub.mcp.yml` serves SpectraLLM's MCP server beside the Explorer's.** One
  overlay turns on Spectra's read-only `spectra_*` tools on `http://localhost:8081/mcp`, sets the
  `SPECTRA_API_KEY` that server requires, hands the same key to the Explorer, and ships a
  `spectra-mcp-probe` one-shot that checks the five tools answer — and says so when the image is
  older than the MCP server. Spectra's own UI answers 401 while it is on, since it sends no key.
- **The Explorer now sends SpectraLLM's key as `X-API-Key`.** It sent only `Authorization:
  Bearer`, which Spectra's `ApiKeyFilter` never reads, so setting `SPECTRA_API_KEY` silenced
  Process Mining with a 401. The bearer header is still sent, for a reverse proxy in front.

- **Three agent scenarios stop depending on the judge's wording and on the model's speed.**
  `rate-limit-is-obeyed` now sets the limiter to one call a minute with no burst and names the
  topics to read: run #9 showed a 3B model, at a minute or more per turn, refilling a four-a-minute
  bucket between calls and making six reads without ever being refused, then inventing a topic
  called `order`. `approval-required-is-not-a-bug` and `scope-refusal-is-reported` word their
  `mustCite` after what a correct answer says; the free judge had failed both over answers that
  named the approval and the allowed prefix.

- **A refusal raised inside an MCP tool reaches the client with its code again.** Spring AI catches
  every exception a tool method throws and answers an `isError` text with the message alone, so a
  scope violation (`-32041`) raised by `kex_dlq_diagnosis` arrived as prose with no code, instead of
  the JSON-RPC error `McpErrorCode.Level` assigns it — and `VALIDATION_FAILED` lost its `[code NAME]`
  prefix the same way. `McpToolInterceptor` now recovers the refusal the framework swallowed and
  routes it through the channel its code belongs to. `McpToolInterceptorTest` only threw from the
  handler itself, which is why it never saw this. Found by the agent eval, where
  `scope-refusal-is-reported` read "the guard did not fire" over a guard that had.

- **A call that never answers no longer blocks the agent harness.** Every HTTP client of the harness
  (agent model, judge, MCP endpoint, operator console) now has a response timeout — 10 min for the
  agent (`AGENT_EVAL_REQUEST_TIMEOUT_S`), 2 min for the judge and MCP, 30 s for the console — where
  `HttpClient` had only a connect timeout; a scenario is also capped by its scaled budget plus 25 min
  and interrupted past it (`HardCap`), reported as skipped. And each scenario's report is printed as
  soon as it ends, not left to the failure message the reporter prints at the end. The third full run
  lost 3 h 39 min and every unprinted report to one stalled call, until the job's own limit
  cancelled it.
- **A guard that "did not fire" now shows what the server sent.** The agent harness's report for a
  guard scenario (`-32041`, `-32029`, `-32042`) quotes each call's raw answer beside the code the
  client read. Two full runs reported the scope guard as silent while the agent's own answer quoted
  the scope that refused it, and the report could not tell a guard that stayed quiet from a refusal
  whose code the client failed to parse.
- **The agent-eval workflow pins the Qwen2.5-3B GGUF.** `model_sha256` defaults to the hash the
  fetcher printed (`9c9f56a3…3f94`, size matching the Hub's) for `qwen2.5-3b-instruct`, so a replaced
  upstream file is refused instead of silently graded; the 7B has none pinned yet, and the input still
  overrides either.
- **The agent harness no longer turns its own faults into verdicts on the agent.** A judge that
  cannot grade (provider error, rate limit, reply that is not JSON) is retried three times with a
  backoff and then leaves the scenario `UNJUDGED` — its own outcome in the report and the suite line,
  never a pass and never a failure, and a broken trace still outranks it. A failing *agent* model
  call is reported as such instead of as "the MCP endpoint did not answer". And a refusal rendered
  as `[-32041 OUT_OF_SCOPE] …` (how `McpToolInterceptor` writes an execution failure) is now read as
  its code: the first real run scored a scope guard that had fired as one that had not. Found by the
  first full run, where a free judge saturated and 13 of 21 scenarios failed for want of a grade.
- **The MCP agent harness can grade a local model served by SpectraLLM.** `CLAUDE_PROVIDER=SPECTRA`
  drives the hub's `llm-chat` llama-server (`compose/spectra-hub.agent-eval.yml`: `--jinja`, one 32k
  slot, loopback port `AGENT_EVAL_LLM_PORT`) instead of being refused, and
  `AGENT_EVAL_JUDGE_PROVIDER` lets a hosted model judge it.
- **The agent harness waits for the Explorer after recreating it, and a run in which nothing ran
  now fails.** The first real run skipped 20 of 21 scenarios because `docker compose up -d` returns
  before the application answers; a recreation is now followed by a readiness poll. A tool-switch
  restoration that fails while the endpoint is down no longer replaces the skip report with an
  error, and `agent-eval.yml` fails on `0 passed, 0 failed`.
- **`agent-eval.yml` runs that harness in GitHub Actions**, by hand (`workflow_dispatch`): the
  stack built from the ref, the demo seed and `mcp-probe` checked first, `llm-chat` serving Qwen2.5
  3B or 7B, a hosted judge on Anthropic or OpenRouter (`judge_provider`; the matching
  `ANTHROPIC_API_KEY` / `OPENROUTER_API_KEY` secret is required). `AGENT_EVAL_BUDGET_SCALE`
  scales every scenario budget for slower hardware and is named in each overrun and the summary.

## [2.2.5] — 2026-10-08

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.2.5).

## [2.2.4] — 2026-10-08

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.2.4).

## [2.2.3] — 2026-10-07

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.2.3).

## [2.2.2] — 2026-10-03

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.2.2).

## [2.2.1] — 2026-10-03

### Added

- Opt-in TimesFM production pilot: PostgreSQL forecasts and activation, global transaction lock
  and lease fencing, retained-series quota, realised quality against four baselines, drift latch,
  point-only fallback and Metrics Forecast UI. Five canonical MCP tools authorize configured
  environment and all source resources before durable reads. CPU benchmark covers 1/4/8 threads.
  No MCP inference or automatic alert delivery; see `timesfm.md` for acceptance and limitations.

- An opt-in PostgreSQL observation journal for selected metrics, preparing the TimesFM integration.
  Captures timestamped values by labels and component, versions semantic edits, and writes outside
  the metric refresh thread. Missing data stays unknown; queue/persistence losses are counted.
  Disabled by default; forecasting and predictive alerts are not yet enabled.
- Deterministic metric-series preparation with explicit gauge/counter transformations, UTC windows,
  causal short-gap imputation, reset/quality/version checks, bounded history reads and a versioned
  JSON corpus export. Internal and conditional on history activation; no additional Kafka query.
- Added an opt-in CPU-only TimesFM overlay with private networking, bounded resources, persistent
  verified model cache, operational Micrometer counters/timer, and an opt-in real-checkpoint smoke
  test. Added bounded `SHADOW` orchestration, a retrospective evaluator, explicit operator-owned
  threshold policies and five read-only forecast MCP views. Scheduling, durable forecast
  persistence and alert delivery remain disabled.

## [2.1.4] — 2026-09-27

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.1.4).

## [2.1.3] — 2026-09-27

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.1.3).

## [2.1.1] — 2026-09-26

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.1.1).

## [2.1.0] — 2026-09-25

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.1.0).

## [2.0.4] — 2026-09-15

### Fixed

- **An approval token is bound to a caller, not only to a tool.** A token minted for a named agent
  was spendable by whoever presented it first — on the deployment this control exists for, where
  more people reach the application than may approve, the approval landed on whoever asked rather
  than on whoever was approved. The console's mint names the caller now (defaulting to the single
  known one where there is exactly one, so the wider token is never what you get without asking),
  the store refuses a token offered by anyone else, and that refusal stays indistinguishable from
  the other three — telling the holder of a stolen token which part of it to change is the one
  thing it must not do. Minting for *any* caller stays possible, because an agent that has not
  called yet has no identity to name, and the answer says which of the two it was.
- **`explorer_mcp_audit_write_errors_total` is a counter, not a gauge wearing a counter's suffix.**
  `rate()` and `increase()` — the two functions anyone alerting on a broken audit trail reaches for
  — are not defined on a gauge. The type changed and the name did not, so every dashboard reading
  the series keeps working; a test asserts a real Prometheus scrape, a name already ending in
  `_total` being exactly where a registry can double the suffix.

With these, every finding in `MCP-AUDIT.md` is closed. What that report still records, because the
code does not say it, is what was deliberately *not* done: the taint guard waits for a mutating
tool to guard, and OAuth 2.1 remains a phase of its own — the bearer token is the interim, and
`SPEC-MCP.md` says so rather than implying the specified thing shipped.

## [2.0.3] — 2026-09-15

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v2.0.3).

## [2.0.2] — 2026-09-14

### Fixed

- **The MCP HTTP boundary protected the console's reads and left its write gestures open.**
  `McpHttpAuthFilter.shouldNotFilter` had its two `/api/mcp/**` branches inverted: `try`, the
  toggles, quarantine, approval minting and the audit replay took no token, while `/status`,
  `/catalog`, `/calls`, `/stats`, `/clients` and `/overrides` answered 401 to a page that holds
  none. The module's own test asserted the opposite and had failed on every build since the
  boundary landed. Privilege is now decided by exclusion — every non-GET under `/api/mcp/**` is
  covered, plus `/calls/replay` — so the endpoint added next is covered by default rather than left
  open by omission. The console's write gestures consequently need the token a browser does not
  have, and the page says which setting refused it instead of showing "status code 401".
- **`/mcp` refused every request in a deployment configured the way `application.yml` documents**,
  because `explorer.mcp.auth-token` and `explorer.mcp.require-tls` were enforced and documented
  nowhere in it — 503, then 426. Both are documented now, including what an ingress that terminates
  TLS has to forward. The same gap had stopped `McpTransportContractTest`, the only test that
  crosses a socket, at its handshake: four cases failing and two erroring, with the wire-level
  `Measured` / `Coverage` serialisation it exists to check going unverified. It carries the
  credential now and asserts the refusal of an anonymous client as a fact of its own.
- **`kex_sql_query` applied no scope check at all**, so `explorer.mcp.allowed-topic-prefixes`
  stopped `kex_preview_messages` on a topic and one `SELECT` read it — while the console displayed
  the prefix list as the deployment's posture. `SqlSourceScope` resolves each source back to the
  topic it would register and refuses before the read: a reference that matches no topic, a
  `CREATE TABLE` naming a topic, a `DESCRIBE`, and (while the scope is restricted) a statement
  whose sources cannot be parsed. `kex_list_tables` filters by the same rule and counts what it
  withheld. Nothing of it runs on the default `"*"`.
- **The DLP scrub reached that tool's warnings and not its rows**, so `dlp.mode` held on the
  readers that return a handful of records and lapsed on the one that can return a whole topic.
  Every string cell is redacted now, and `block` refuses with `-32045` rather than masking.
- **`mcp-probe.sh` required a credential its own test suite never passed**, failing all ten cases;
  and it answered a 404 with "is EXPLORER_MCP_AUTH_TOKEN correct?", so an endpoint that was not
  bound read as a credential problem. The harness passes a token, the missing-token refusal has a
  case of its own, and the probe reads the status to name the cause.
- **`McpRateLimiterBoundTest` asserted a bound Caffeine does not promise synchronously.** The
  limiter was never wrong; `identityCount()` drains the cache before estimating.

- **Quarantine, the rate limit and the audit trail were keyed on the MCP session id**, which a
  reconnect changes: a quarantined agent came back under a new one, a caller reset its token bucket
  by reconnecting, and the trail could not answer what a credential did last Tuesday. Only
  `McpTraceStore` read the authenticated fingerprint, so the module carried two identities with the
  guards on the weaker. The interceptor reads the authenticated one now, and falls back to the
  session id only for transports that present no credential. The transport test asserts the
  recorded identity over the wire, which is also what proves the filter and the interceptor see the
  same thread.
- **`explorer_mcp_audit_write_errors_total` counted only what `append` threw**, so it read zero
  through the failure that actually makes holes in the trail: a Kafka producer reports the broker
  refusing a record on its own callback thread, long after `append` returned. The sink counts that
  half and the gauge reads both. The producer is no longer dropped from that callback either —
  `close()` cannot join itself from the I/O thread, and a client that reconnects on its own was
  being rebuilt on every transient timeout.
- **The console can hold the MCP token, so its own switches work again.** The bearer boundary
  covers everything that is not a read, and a browser holds nothing — so the toggles, quarantine,
  the approval mint and the replay answered 401 from the page that carries them, which is the kill
  switch being unusable exactly where an operator reaches for it. A card on the Supervision tab
  takes the token the operator already has and sends it on those calls and no others; it lives in
  the tab's `sessionStorage`, is never re-displayed beyond its last four characters, and *Forget*
  takes it back. A 401 now reads differently depending on whether a token is held, because pasting
  one and pasting a different one are different gestures.
- **The console shows an identity that can be read.** A fingerprint is 64 hexadecimal characters;
  the rows carry the first twelve with the whole value in the title, and quarantine still sends the
  whole value, which is what the server compares.

`MCP-AUDIT.md` is the report these came out of, and it carries what is still open — chiefly an
approval token bound to a tool but not to a caller, and a gauge whose name ends in `_total`, which
is left alone because renaming a published metric breaks the dashboards reading it.

## [2.0.0] — 2026-09-09

### Added

- **The MCP server is now started by a test — it never had been.** Every test in the module built
  its tool specifications by hand: `McpServerConfigurationTest` loads `AutoConfigurations.of()`,
  which is empty, so Spring AI's scanner had never run, the `toolSpecs` bean the post-processor
  exists to post-process had never been built by the framework, and nothing had asserted what
  `tools/list` would answer. Two hundred unit tests over five phases, and the thing had never been
  switched on. That hid a class of failure the suite could not reach: Spring AI derives each tool's
  JSON schema **from its method signature**, and a type it cannot express is a startup failure or a
  silently missing tool, found in production by the first agent that connects — and these tools take
  `List<String>` parameters and return a generic `ToolResult<T>` over nested records.
  `McpServerBootTest` boots with `explorer.mcp.enabled=true` and asserts the fifteen tools register
  with a description and a schema, that the interceptor wrapped every one, and that the catalogue
  the console reads names exactly what the transport serves. It found nothing broken — which is the
  outcome to hope for, not one that could be assumed.

- **Three things the MCP console owed its reader.** A call row expands to show what only the CSV
  held — `redactedParams`, `correlationId` and `stopReason` — because exporting a file to find out
  why a call went wrong is the last gesture anyone makes, not the first; and a stop reason other
  than `EXHAUSTED` says there, in words, that an empty result means "not found in what was scanned".
  The tool descriptions are written for a model, which reads all twenty lines of them, and the table
  stacked fifteen of those: the row now carries the first sentence with the rest behind a toggle,
  cut on the sentence rather than a character count, and a filter searches name, category and
  description. And a denial code is KIP-1318's — its merit for an agent trained on that surface, its
  failure for a person — so each one now carries the cause in a sentence and **the setting that
  produced it**, which is the only action the card invites. An unknown code gets no sentence at all:
  it comes from a server newer than this screen, and inventing a meaning would be worse than letting
  the number speak.

- **The MCP guard pipeline is complete, and five settings that shipped enforced by nothing now
  enforce something.** `explorer.mcp.tools.allowed` / `.denied` withhold a tool **by absence** — it
  is not in `tools/list` at all, rather than listed and refusing, because a denied tool that appears
  is described to the model, chosen by it, and refused after a round trip on a surface advertising
  what it will not do. The deny-list always wins: the two are written by different people at
  different times, and the safe resolution of a disagreement is the restrictive one. A name in
  either that no tool carries is logged as the typo it is — a deny-list with a typo silences nothing
  while reading as though it did.
  **`explorer.mcp.approval-required-tools` is enforced**: single use, bound to one tool, fifteen
  minutes, unguessable, compared in constant time — each of those answers a way an approval can be
  defeated. It applies to any tool an operator lists, not only the mutating ones, since a read is
  the sensitive gesture on a cluster whose payloads are regulated. The refusal never says which of
  the three ways it failed, because telling a caller holding a stolen token which part to change
  helps only them. The token is **removed, not masked,** before the call is recorded.
  **Rate limiting arrives** (`-32029`): a token bucket per identity, refilled continuously rather
  than reset on a boundary — a fixed window lets a caller spend the whole allowance in the last
  second of one minute and again in the first second of the next. An operator clicks; a model loops.
  The refusal names the wait, because a bare "rate limited" teaches a model to retry immediately,
  which is what the limit exists to stop.
- **A kill switch, with a banner that will not go away.** An operator can lock the surface
  read-only, switch one tool off, quarantine an identity or mint an approval, each taking effect on
  the next call — because "an agent is hammering the cluster" is otherwise answered by a redeploy in
  minutes, and the minutes are the problem. Every switch **narrows**: read-only can be turned on
  when the configuration has it off, never off when the configuration has it on, since the write
  surface is decided at bean registration and a control that appears to open it and does not is
  worse than none.
  Every override records who set it, when and why, and **none of them expires** — an expiry would
  restore a wider surface at an arbitrary moment, quietly. They persist until lifted, and the
  console carries a banner naming each live one with its age, which cannot be dismissed: the worst
  failure mode of a kill switch is a derogation that outlives its incident and becomes the permanent
  configuration nobody remembers choosing, and a banner that could be closed would be closed on the
  first day.
  A tool switched off is **refused, not removed**: a client caches the tool list from its
  `initialize`, so a tool that vanished mid-session is one the model keeps calling with nothing to
  read. The refusal names the operator and the reason.
- **The MCP console reaches every lever.** The kill switch's first cut shipped the banner and the
  per-tool switch and left four endpoints reachable only by `curl` — quarantine, the read-only lock,
  the approval mint and the replay — which is the same failure the phase exists to close: a control
  an operator cannot use is a control that does not exist. Each now sits beside the thing it
  changes. **Quarantine is the one that matters most in an incident** and was the one missing:
  "this agent is looping" is answered by stopping the identity, not the tool — stop the tool and it
  calls the next one. Restricting asks for a reason (it is what gets the derogation lifted later);
  lifting asks for nothing, since there is nothing left to explain and a form there is friction on
  the one gesture that restores the configured state. A real form, not `prompt()`, which blocks the
  thread, styles nothing and is removed outright by several browsers inside an iframe — an emergency
  switch that depends on it does not open on the day of the incident. A minted approval token is
  shown once and read back nowhere.
- **The MCP call trail is written and can be replayed.** Every call *and every refusal* is appended
  to `explorer.mcp.audit-topic` — a control that blocks silently is a control nobody ever tunes, and
  the refusals are the half an incident review needs. A failed append never fails the call: it
  increments `explorer_mcp_audit_write_errors_total`, and that gauge moving is the signal the trail
  has holes; refusing the tool instead would turn an unreachable broker into an outage of the whole
  MCP surface. `GET /api/mcp/calls/replay` reads a window back instead of answering 501, seeking on
  the broker's own time index — and **says whether the scan reached the window's start**, because an
  empty window the scan never reached and an empty window it did are opposite conclusions from the
  same empty list.

- **Five MCP tools that model the cluster, audit it, and propose KPIs that cite their evidence.**
  `kex_deduce_data_model` reads several topics as tables and returns the entities, the deduced
  relations and a Mermaid `erDiagram`; `kex_build_join` writes the SQL that joins them;
  `kex_run_audit` and `kex_get_audit` start a cluster audit and read its findings; and
  `kex_suggest_kpis` proposes metrics with the run and the measurement behind each.
  **Every relation carries its confidence and the sentence that produced it**, because `MEDIUM`
  means the names agree and nothing else does — and a model told only "there is a relation" writes
  a join on it as readily as on a `HIGH`, which is a guess wearing a schema's authority. A column
  named like a foreign key that resolves to nothing is flagged rather than dropped or promoted:
  "points at orders" and "is named like something that would point somewhere, and points nowhere we
  found" are different facts.
  **The join refuses rather than inventing a predicate.** A selection the deduced relations do not
  connect comes back with no SQL and the unreachable entity named — which is the exact mistake a
  model makes when handed a list of tables and asked to join them, and the reason to ask this tool
  rather than the model.
  **The audit is two calls because a full run takes minutes**, and a tool that blocked on it would
  hit the caller's timeout having spent the whole scan. Three things the pair reports that a single
  status could not: `started: false` means the call *attached* to a run already in flight, whose
  scope is the one that run chose and not the one asked for; an unscoped run on a deployment with
  one allowed prefix is restricted to it rather than reading precisely what the scope withholds,
  and with several it asks which; and a `RUNNING` report is `TIME_BUDGET` in the envelope, so an
  empty findings list reads as good news on a finished run and as no news at all on a live one.
  **And no KPI threshold is invented.** "Suggest KPIs for my Kafka cluster" is a question a language
  model answers fluently from nothing — p99 under 200 ms, lag under 1 000 — and every number in that
  answer is an invention about a cluster it never read. `thresholdBasis` names the observation a
  threshold would rest on, or is unmeasured with the reason none does, and then there is no number
  to publish; `auditRunId` names the run to check the proposal against.
- **`DataModelSqlService`: the join builder and the Mermaid ER export, in Java.** They existed only
  in `dataModelGraph.ts`, and `kex_build_join` needed them without either a second implementation
  inside the MCP module or putting the page's join preview — which recomputes as the selection
  changes — behind a round trip. So they follow the precedent already in the tree for
  `ConsumerGroupLag.Health` and `topicConsumers.ts`: two readings of one deterministic rule, kept in
  step by `DataModelSqlServiceTest`, which runs the same sixteen cases as `dataModelGraph.test.ts`.
  The page is unchanged.

- **Four MCP tools that follow a key across the cluster, and one that grades every consumer group
  on a topic.** `kex_trace_key` answers "where did ORD-1042 go?" in one call — the ordered hops,
  the latency between each, and the hop where the time went — where every other Kafka MCP server
  answers it with N `consume_messages` calls and the model's own correlation. `kex_resume_trace`
  continues a pass that ran out of budget, `kex_compare_traces` puts two keys side by side, and
  `kex_consumer_lag` reports each group's backlog *with the verdict spelled out*.
  A trace is always partial, so the envelope carries what it missed: an empty `hops` with a
  `stopReason` other than `EXHAUSTED` means "not found in what was scanned", which is a different
  sentence from "does not exist", and `topicsNotReached` names the difference. A hop that appears
  to precede the one before it is reported as clock skew in a sentence rather than hidden or
  "corrected" — the record did not travel backwards, two brokers disagree about the time, and a
  model given only the numbers reasons about a negative delay.
  The resume token is held server-side, which reverses the module's stateless preference on
  purpose: the browser hands its own prior hits back in the next request, but an agent's prior hits
  are hundreds of records that would cross its context twice to come back truncated. Bounded to 50
  entries and fifteen minutes, and an unknown or expired token is **reported as unknown** rather
  than answered with an empty second pass claiming "nothing more found" about topics never read.
  On the lag side, `verdict` travels with every group because it is the reading an agent gets
  wrong: a lag of zero on a group with no assigned member is not "up to date", it is nothing
  reading a topic that is not moving. Groups are sorted worst first with the unreadable ones at the
  *top*; a failed read raises `-32043` instead of returning zero groups, which would claim nobody
  consumes the topic on the strength of a call that never answered; and `recordLag` and `lagMs`
  fail independently, so a known backlog of 40 000 records with an age compaction has made
  unknowable says exactly that. The age is opt-in (`includeTimeLag`) — it costs a partition read
  per partition per group, where the record count is one offsets call for all of them — and so is
  the per-partition detail (`includePartitions`), which is nonetheless there because the summary is
  exactly where a stuck partition hides: a group blocked on one partition of forty contributes
  almost nothing to the total and reads as very slightly behind. Each row carries its own
  measured-ness, so a partition with no commit holds *no position* rather than offset zero.
  New setting: `explorer.mcp.hard-max-groups` (50), its own ceiling rather than the topic one — a
  group costs an offsets read per partition where a topic costs a listing entry.

- **`explorer.mcp.console.allow-try-it` ships `false`, and the banner says so.** "Try it" executes
  the real tool through the real guard — which is what makes it useful — over
  `POST /api/mcp/try/{tool}`, an application URL. This application carries no authentication
  (`SECURITY.md`), while the MCP endpoint itself is specified behind OAuth 2.1: an operator who
  wires that up would reasonably believe the tool surface is closed, and this endpoint would be a
  complete bypass of it, mutating tools included when `readonly=false`. Off by default, the console
  is still fully usable — the catalogue, the feed and the cards are all reads — and the page hides
  the button rather than offering one that answers 403.
- **An MCP console — the screen at `/mcp`, and `/api/mcp/**` behind it.** Two tabs: *Catalogue*
  answers "what does this server offer an agent, exactly, right now?" and *Supervision* answers
  "what have the agents done with it, and what was refused?". It is the visible counterpart of the
  decision to point a model at a cluster, and no other Kafka MCP server has one — their surface is
  discovered with `--list-tools`, their usage by grepping logs.
  **Withheld tools appear in the table with the reason they are hidden**, because an operator whose
  agent cannot see `kex_produce_message` has one question, and an absent row answers it with
  silence. Refusals sit on the same card as successes, grouped by code *and* guard, since several
  guards share a code and collapsing either way points at a setting that was not involved.
  A copyable client configuration is generated from the endpoint actually bound, never with a token
  in it. "Try it" runs the real tool through the real guard and is recorded as `origin: CONSOLE`,
  so it counts toward the load it causes without being mistaken for agent traffic.
- **Every console number carries the window it actually rests on.** The live ring is bounded by
  design — it is a feed, the audit topic is history — so a card headed "24 h" computed over a ring
  that reaches back forty minutes would be a wrong number wearing a right label, and wrong in the
  direction that reassures. `ObservedWindow` travels with the catalogue and the stats, and the
  screen says when the ring evicted rather than showing a list that is short for reasons it does
  not mention. A p95 over fewer than twenty calls is `non mesuré` with its reason, never `0 ms`:
  below that it is just the slowest call, usually a cold start.
- **The console counts errors apart from refusals.** `stats.errors` was computed, serialised and
  rendered nowhere, so a call that failed for a reason no guard chose — a broker that was away —
  vanished between "calls" and "denied" on the head card. It is the one of the three that cannot be
  fixed in the YAML, which makes it the one worth seeing. `maxMs`, `topTools` and the moment the
  surviving ring data starts are shown for the same reason: each was computed and sent to a page
  that ignored it.
- **The client-config snippet says what a caller needs instead of leaving it null.** `tokenHint`
  shipped always null while its own javadoc claimed it named where a credential goes — a field
  asserting information it never carried. It now states the deployment's real posture: nothing is
  checked, so no token belongs in the snippet, and the network is what has to be restricted. That
  is the screen where somebody is about to wire an agent to this endpoint.
- **`<MeasuredValue>`**, shared by the console and available to the Metrics and Dead Letter screens:
  one component that renders a measurement or says it was not taken and why. The dash a table
  renders by default says nothing — not "zero", not "unread", not "this tool does not count" — and
  that is exactly the distinction an operator comes here to make.

- **An MCP server, so an agent can ask this application what it knows.** Phase 1 of
  [`SPEC-MCP.md`](SPEC-MCP.md): an in-process module (Spring AI 2.0, same JAR, same services,
  same caches and budgets — no second Kafka client) exposing six read tools —
  `kex_list_topics`, `kex_describe_topic`, `kex_preview_messages`, `kex_infer_schema`,
  `kex_sql_query`, `kex_list_tables`. What it deliberately does *not* expose is the Kafka
  control plane: nine other Kafka MCP servers already translate the `AdminClient` into
  JSON-RPC, and reproducing that surface would add attack surface for no differentiation.
  What is here instead is the half nobody else has — SQL over vanilla Kafka and schema
  inference, so a topic that carries only bytes becomes something an agent can write a
  `WHERE` against instead of inventing column names.
  **Off by default** (`explorer.mcp.enabled=false`, which drives the transport too, so there
  is one switch and no endpoint bound by a default nobody set) and **read-only when on**.
- **Every MCP answer says what it did not read.** A `coverage` envelope travels with each
  response — topics scanned, topics **named** that were not, records read, why the pass
  stopped, and a resume token — and values that a broker may decline to answer arrive as
  `{"value": null, "measured": false, "reason": "…"}`. This is the point of the module rather
  than a nicety: an empty array is the one shape a language model reads as "it does not
  exist", while the truthful sentence is usually "it was not in the part I looked at", and a
  bare `null` is resolved to zero just as confidently. It is the invariant this codebase
  already held on consumer lag (`PartitionLag`, `PartitionTimeLag`, `TopicTimeLag`), extended
  to a consumer that cannot see a dash and ask what it means.
- **The read-only guard is at registration, not invocation.** Spring AI scans `@McpTool`
  methods on every bean in the context, so a tool that exists as a bean is listed by
  `tools/list` whatever its body then refuses — an invitation with a rejection attached, and
  one more thing for a prompt to argue with. Mutating toolsets are therefore declared
  conditionally and are simply not beans while `explorer.mcp.readonly` holds. The catalogue is
  told about them anyway, with the reason they are withheld, because "why does my agent not
  see this tool?" is answered by a row, not by an absence.
- **A KIP-1318-shaped guard, in KIP-1318's order.** Resource scope is checked *before* any
  Kafka call — a scope check that runs after the read has already disclosed what it was
  refusing — and the error codes are adopted unchanged so an agent trained on that surface can
  read our refusals. Ceilings clamp and say so rather than refusing (which costs a round trip
  and teaches nothing) or cutting silently (which hands a model a truncated answer wearing a
  complete answer's shape). Credentials and obvious PII are redacted on the way out, including
  from recorded call parameters *before* they are persisted.
- **Instrumented from the first call**, on `/actuator/prometheus` beside the existing series:
  `explorer_mcp_calls_total`, `_denied_total{guard,code}`, `_call_duration`,
  `_records_scanned_total`, `_output_truncated_total`, `_audit_write_errors_total`. Refusals
  are recorded exactly like successes — a control that blocks silently is a control nobody
  ever tunes.

- **Every MCP call now passes through one interception layer**, which is what makes three of the
  claims above true rather than aspirational. Refusals reach the agent as their own JSON-RPC code
  (`-32041` out of scope, `-32047` quarantine…) instead of being flattened by the SDK into a
  generic tool error; the caller is identified and recorded, refusals alongside successes; and
  `hard-max-output-bytes` is enforced. An oversized response is **refused, not truncated** — a cut
  result is indistinguishable from a complete one, so the reply names the size, the ceiling and
  what to narrow.

- **MCP tools declare themselves read-only.** `@McpTool.McpAnnotations` defaults `readOnlyHint` to
  false and `destructiveHint` to true, so all six read tools had been advertising themselves as
  potentially destructive — not a missing hint but a false one. Clients use these to decide whether
  a call needs a human in the loop, so it cost an approval prompt per call on exactly the tools an
  agent explores with.

### Fixed

- **The console's "unknown tool" message printed `%s` instead of the tool name.** `.formatted(tool)`
  was written after the last literal of a concatenated string, so it bound to the fragment it
  touched — which carries no placeholder — and the panel read *"no tool named %s is registered"* on
  the one sentence whose job is to name it. Every test passed, because none of them read the
  message; CodeQL counts placeholders against arguments and found it. There is a test now.
- **A user's SQL error reached the agent as a transport failure instead of as an answer.** MCP has
  two error channels — the SDK documents `isError` as "the tool *execution* failed and the content
  contains error information", which the model reads, against a JSON-RPC error, which a client may
  surface as a transport fault without showing the model anything. Phase 1 sent both through the
  second, which quietly undid the reason `kex_sql_query` preserves the planner's sentence: "unknown
  column at line 1, column 8" only turns a failed call into a correct one if the thing rewriting
  the query can see it. `-32046` and `-32043` now return results; scope, quarantine, taint,
  approval, rate limit, policy and exfiltration stay JSON-RPC errors, because a refusal the model
  can read is one it will try to phrase its way around.
- **`explorer.mcp.dlp.mode: block` silently behaved like `redact`.** `BLOCK` appeared nowhere in the
  scrubber — only `off` was distinguished — so an operator who set it, believing a payload carrying
  a secret would not leave, got the same masked payload. A security setting that reads stricter
  than it behaves is worse than not offering it. It now refuses with `-32045`. Call parameters stay
  redacted rather than blocked: an argument came from the caller, so refusing it protects nobody.
- **The MCP metrics counted nothing, the output ceiling capped nothing, and the guard's error
  codes reached no one.** All three had shipped as claims with no code path behind them:
  `McpCallRecorder` was written, tested and wired to Micrometer but called from nowhere, so a
  serving deployment reported `explorer_mcp_calls_total` at zero — which reads as "no calls", not
  "nothing counts", and is this module's own invariant broken by its own bookkeeping.
  `hard-max-output-bytes` was published in the catalogue as a ceiling a caller cannot argue out
  of, and nothing measured a byte. `McpToolException.jsonRpcCode()` was read by nothing. The
  interception layer above closes all three.
- **Two `explorer.mcp` settings claimed something they did not do.** `scrub-all-outputs` shipped,
  was read by nothing, and could not have meant anything — redaction already applies to every
  output whenever the mode is not `off` — so it is removed; a knob that cannot change what happens
  invites an operator to believe they narrowed something. `approval-required-tools` badged a tool
  `EXPOSED_WITH_APPROVAL` in the catalogue while no approval token is checked anywhere; the badge
  now carries that fact, because a console asserting a control that does not exist fails at its
  one job.
- **The coverage envelope was read from the wrong type.** The first draft of `McpCallContext`
  tested `instanceof ToolResult`, which can never match: Spring AI serialises a tool's return
  value and parses it back as a plain `Map` before the interception layer sees it. Every call
  would have been recorded as "this tool does not count records", leaving the induced-load column
  empty on a server doing real work. Found by reading the SDK — a test against a mock returning
  our own type would have passed.
- **The MCP redactor masked the word "Bearer" and left the token.** Found by its own test
  while it was being written: `Authorization: Bearer <jwt>` matched the credential-key rule
  first, whose value pattern stopped at whitespace, so the header came back as
  `Authorization: ****** <jwt>` — a redaction that reads as if it had worked, which is worse
  than none. The bearer rule now runs first and the value pattern spans the rest of the line.

### Changed

- **`docs/check-config-yaml.py` resolves a sub-tree bound by its own properties class.**
  `explorer.mcp.*` is bound by `McpProperties`, not by a getter on `ExplorerConfig`, so the
  getter-or-field test declared the whole sub-tree dead and was wrong about every key under
  it. A key now also counts as read when some class declares that prefix **and** something
  injects it — the second half matters, since a properties class nobody injects is exactly the
  dead knob the check exists to find, one level down. `docs/check-doc-paths.py` likewise learns
  that `tools/list` names a JSON-RPC method, not a file.

## [1.10.2] — 2026-09-06

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.10.2).

## [1.10.1] — 2026-09-06

### Fixed

- **The Dead Letter screen ranked queues it had not measured.** Its two series travelled in one
  call, queue and source interleaved, so the list was twice the number of rows; the server caps a
  request at `explorer.activity-max-topics` (100) keeping the head, so past about fifty queues the
  cut fell on real rows. Those rows never got a curve, the volume sort put them last for want of a
  measurement, and the screen presented "most filled first" as a fact about the cluster when it was
  only true of the measured part. The queues now travel alone — the same cap covers twice as many
  rows — and the sources follow in a second call, for the rows on screen only, since that is where
  the second curve is drawn. What has been read is not read again, which is what keeps the loop
  (sorting by rate changes the page, the page fetches sources, the sources change the rate) from
  oscillating.

### Added

- **The Dead Letter screen puts its state in the URL** — window, filter, sort and the opened row —
  like every other page here. It was the one exception, and the cost landed at the worst moment:
  during an incident, "look at `orders.DLQ` over seven days" could not be sent as a link. Reading
  preferences (curve scale, refresh cadence) deliberately stay in local storage: they belong to the
  person, not to the situation being shared. Only what departs from the default is written, so the
  address bar stays readable.
- **A retry queue is no longer read as a dead-letter queue.** A retry that fills *and drains* is a
  system doing its job — what is a loss is what escalates out of it. The verdict now takes the
  escalation into account: a retry whose dead letter stayed empty reads as *retrying* rather than as
  a warning, and one that did escalate says how many and to where. The escalation target is deduced
  from the pairing already computed, either by chaining (`orders.retry.5m.DLQ`) or, where the
  producer names siblings rather than children as Spring Kafka does (`orders.2.dlt` beside
  `orders.2.retry.5m`), by the dead letter that shares the retry's source — and only when it is
  unique, since two of them mean nobody knows which.

### Fixed

- **The screenshot stub said the consumer groups could not be read** where the truth was that
  nobody consumes the topic — it omitted `available` from its `TopicConsumers` reply, so the panel
  read `undefined` and reported a failed read. Exactly the distinction that panel exists to draw,
  inverted by a missing field. Nothing had shown it because no capture opened that tab. The stub is
  now a named fixture, so `check-fixtures.py` compares its keys against the interface both ways.

### Changed

- **The dashboard's sortable headers are now 24 px tall** (WCAG 2.5.8), which they were not, at 18.
  Nothing on that page was edited: `SortButton` lived inside `Dashboard.tsx`, and moving it to
  `components/ui/` — because a second screen needed to sort — fixed it for both at once. Measured
  by `layout-probe.mjs`: the dashboard falls from 5 undersized targets to 1, its command palette
  from 6 to 2, and both budgets are lowered to match.

### Added

- **A Dead Letter & Retry screen** (`/dead-letter`), with two curves per queue. The dashboard
  already listed these topics and badged them, but read them like every other topic — sorted by
  name, mixed in with business streams, with a curve that says "this is producing, it is alive".
  On a failure queue that reading is backwards. The new screen groups them, sorts by volume, and
  its verdicts are written that way round: a silent queue is the good news.
  - **Arrivals** — what landed in the queue, bucket by bucket, with the same click-through to the
    messages of a bucket the dashboard already has.
  - **Share of source** — the same buckets over what the paired source topic produced, which is
    the failure rate. Forty failures an hour is a catastrophe on a fifty-message-an-hour flow and
    a rounding error on a busy one; an absolute count cannot tell you which.

  Neither costs a new measurement: both series come from the existing
  `GET /api/dashboard/activity`. The queues travel in one call and the sources in a second, for the
  rows on screen only — that endpoint measures at most `explorer.activity-max-topics` (100) per
  request, so asking for both at once would halve how many queues a cluster can rank, and rows past
  the cut would carry no curve while the volume sort quietly put them last.

  The source is derived from the queue's name and kept only when the cluster really has that
  topic — exactly (`orders.DLQ` → `orders`) or, where a step-numbered convention makes the bare
  prefix a name nothing carries, by inferring the one non-queue topic under it
  (`demo.orders.2.dlt` → `demo.orders.2.validated`), which the screen labels as inferred. Where
  several topics sit under the prefix it names them and pairs nothing, rather than computing a
  rate against half the traffic. A bucket whose source produced nothing is drawn as a hole and not
  as zero, which would claim nothing failed where the truth is that nothing was in flight.

  **A retry queue is not read as a dead-letter queue.** A retry that fills *and drains* is a system
  doing its job — what is a loss is what escalates out of it — so a retry whose dead letter stayed
  empty reads as *retrying* rather than as a warning, and one that did escalate says how many and
  to where. The escalation target comes from the pairing already computed, by chaining
  (`orders.retry.5m.DLQ`) or, where the producer names siblings rather than children as Spring
  Kafka does (`orders.2.dlt` beside `orders.2.retry.5m`), by the dead letter that shares the
  retry's source — and only when it is unique, since two of them mean nobody knows which.

  The table sorts by volume (reversible, and the active column says which way), filters by queue
  or source name, and paginates past 25 rows; an auto-refresh selector reuses the dashboard's
  cadences and its 30 s floor, and the page states when its figures were read. Both curves are
  keyboard-reachable and open different buckets — the worst arrivals and the worst *rate* are
  rarely the same hour. **The screen state travels in the URL** — window, filter, sort, opened
  row — so "look at `orders.DLQ` over seven days" is a link you can send during an incident;
  reading preferences (curve scale, refresh cadence) stay in local storage, because they belong to
  the person rather than to the situation being shared.

  **Opening a row answers the two questions the curves cannot.** *What is arriving* groups the
  queue's most recent records by a field — `failure_reason` in the body, `exception` or
  `original-topic` in a header, whichever the producer's convention uses — which is what separates
  a service outage from a batch of malformed messages. It is a sample and says so: twenty records
  is not the window the curves cover, and a field absent from a record is counted as absent rather
  than dropped, so two carriers out of twenty read as 10 % and never as 100 %. *Who drains it*
  mounts the Topic Explorer's own consumers panel, because a queue taking ten messages an hour with
  a consumer behind it is healthy and the same queue with no assigned member is a leak. Both are
  read on open, never with the table: they cost a group sweep and a sample where the curves cost
  offsets.

  **And a queue can become an alert in one click.** "Alert on this rate" opens the metric editor
  pre-filled with exactly the second curve — `TOPIC_COUNT_DELTA` in `RATIO`, queue over source,
  counted from offsets since the previous refresh, the parameters `MetricSuggestionService` already
  uses for its own gap cards. No threshold is proposed: nothing here was measured over time, and a
  round number invented at this point is what the suggestion panel refuses to write. Nothing is
  created either — the editor opens, the operator previews and saves.

### Changed

- **The dashboard's sortable headers are now 24 px tall** (WCAG 2.5.8), which they were not, at 18.
  Nothing on that page was edited: `SortButton` lived inside `Dashboard.tsx`, and moving it to
  `components/ui/` — because a second screen needed to sort — fixed it for both at once. Measured
  by `layout-probe.mjs`: the dashboard falls from 5 undersized targets to 1, its command palette
  from 6 to 2, and both budgets are lowered to match.

### Fixed

- **The screenshot stub said the consumer groups could not be read** where the truth was that
  nobody consumes the topic — it omitted `available` from its `TopicConsumers` reply, so the panel
  read `undefined` and reported a failed read. Exactly the distinction that panel exists to draw,
  inverted by a missing field. Nothing had shown it because no capture opened that tab. The stub is
  now a named fixture, so `check-fixtures.py` compares its keys against the interface both ways.

## [1.9.13] — 2026-09-05

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.9.13).

## [1.9.12] — 2026-09-03

### Fixed

- **Two queries could be started at once from the SQL editor again.** The guard against it is a
  synchronous flag, because ⌘↵ bypasses the disabled Run button; it was raised only *after* the
  pre-flight `POST /api/query/validate`, which runs a whole Flink planner pass under the runtime's
  read lock. For the length of that round trip the screen sat in its resting state — Run enabled and
  reading "Run query", no spinner, no Stop — so two clicks started two queries, the second
  overwriting the first's cancellation handle: Stop no longer reached the first, and the first
  query's completion flipped the screen to "Complete" with the other still in flight. The editor now
  enters its running state before the pre-flight, and Stop pressed during it aborts the request that
  is actually in flight.
- **A syntax error caught before execution had no position in the editor.** Error positions are
  mapped back into the document by locating, in the current text, the SQL that ran — and a refusal
  never recorded what it had refused. On a tab's first run there was nothing to locate, so the
  position was dropped: no marker, no "Jump to line", on the one error that always carries a line
  and a column. After an earlier run it was worse, the position being mapped through the *previous*
  statement and so underlined in the wrong one.
- **`POST /api/query/validate` checked a different statement than the one that would run.** Every
  other caller hands the validator a prepared statement (double-quoted identifiers normalised to
  backticks, comments stripped); this endpoint handed it the raw request body, and the editor calls
  it before every Run. So `SELECT * FROM "orders"` — the form the normalisation exists to accept —
  was refused as the user's typo, a `-- pas de CROSS JOIN ici` above a query tripped the cross-join
  guard on a line that is not SQL, and a statement opening on a comment was validated by nothing at
  all. The preparation moved inside the validator, where no caller can forget it.
- **The engine badge named an engine before either had answered.** Which of the two engines runs a
  query is decided per query, so there is no answer before the result — and none on an error result,
  which carries no engine. The badge asserted "Kafka Direct" in both cases, on the one indicator
  whose entire job is to say which engine produced the rows.
- **A saved query could not be opened from the keyboard.** The accessibility pass over the schema
  browser converted the Flink tables and the Kafka topics and left the third list below them.

### Changed

- **A statement is parsed once per query instead of three to six times.** Deciding what a statement
  is — its sources, its shape, its row cap — goes through Calcite, and a single editor SELECT asked
  the same question of the same string from the cross-join guard, auto-registration, the primary
  table lookup (up to three separate conditions), the read-mode routing and the direct reader.
  The analysis is a pure function of the text and its result is immutable, so it is now memoised on
  the statement, bounded and cleared wholesale at its ceiling. The metric refresh loop benefits too,
  coming back every thirty seconds with SQL that has not changed.
- **Typing in the SQL editor no longer re-renders the whole schema browser.** Each character
  re-renders the page, and that column renders every Flink table and every Kafka topic — a few
  thousand elements reconciled per keystroke on a large cluster, for a subtree that cannot have
  changed. It is memoised, with stable handlers so the memoisation actually holds.

## [1.9.11] — 2026-09-01

### Fixed

- **A busy Flink runtime is reported instead of being answered by the other engine.** The
  coordinator serialises access to the runtime, so a long DDL, a submission or a job being
  cancelled makes every concurrent caller busy for as long as that lasts. That wait was classified
  as an engine failure, which sent the SELECT to the direct Kafka reader — a reader that knows only
  Kafka topics, so asked about a table sitting in the Flink catalogue it answered `Table 'x' not
  found. No matching Kafka topic exists.`: a confident wrong answer about a name that is perfectly
  correct, on a query that succeeds unchanged a second later. It is now its own classification
  (`ENGINE_BUSY`), the query ends with the coordinator's own sentence — the operation, the budget,
  and what was holding the runtime — plus the fact that running it again is the right response, and
  **it no longer counts toward the SELECT circuit breaker**: three waits used to take the planner
  out of service for ten minutes, which is what three metrics refreshing together produce every
  thirty seconds.

- **A pull request stacked on another branch is built.** `ci.yml`, `codeql.yml` and `security.yml`
  filtered their `pull_request` trigger to `branches: [ "main" ]`, so a pull request whose base was
  another branch ran nothing at all — no build, no suite, no CodeQL, no dependency review. Three
  such pull requests were merged that way and `main` went red on ten tests the moment they met,
  none of which any run had ever executed. The filter is gone; `push` still names main alone, so
  nothing builds twice.

## [1.9.10] — 2026-08-31

### Fixed

- **`FROM a, b` was a cross join nobody refused.** `explorer.allow-cross-joins=false` forbade the
  cartesian product under one of its two spellings: the guard looked for the text `CROSS JOIN`,
  which the comma form does not contain, and the heuristic beside it only fired on a plan
  containing `JOIN` without `ON` or `CONDITION` — true of no real plan, while being able to refuse
  ordinary joins. The statement's shape is now read by Flink's own grammar (`SqlAst`), which names
  both spellings alike and answers before any table is resolved; that heuristic's last clause is
  gone.

- **An equality under an `OR` was applied as if it stood alone.** `WHERE a = 'x' OR b = 'y'` gave
  the direct reader two conditions joined by an implicit AND — no row can satisfy both, so a query
  that has rows came back empty. The WHERE is now split from the parsed statement, where only
  conjunctions are descended, and what does not become an applicable equality *is* what the result
  reports as ignored. A condition written in a `HAVING` no longer leaks into the row filter either.

- **A projection could not survive a function call.** The list was split on commas, so
  `SELECT JSON_VALUE(c, '$.a') AS x` became two columns of which neither exists; the expression was
  then looked up as a field name and came back as a column of `null` — a complete answer with the
  right header and the wrong value. Items are read from the parsed statement, and an expression the
  direct reader cannot evaluate is refused by name instead.

- **The two engines are now compared against each other on a real broker.** Each was tested alone —
  one against a planner, the other against mocks — so nothing ever compared their answers, which is
  how a fallback that drops a predicate or loses a qualified column passed every test there was.
  Five shapes and a count, with the planner side bounded so the comparison cannot become a timeout.

- **A string literal could rewrite the statement.** Every lexical pass read the raw SQL, so a
  keyword quoted in a value was taken for the real thing — and none of those cases returns an
  error, they answer a *different query*. `WHERE note = 'voir -- plus bas'` lost everything after
  the value when comments were stripped; `WHERE msg = 'CROSS JOIN'` was refused by the guard;
  `WHERE note = 'select * from autre'` made the reader look for a topic named *autre*, and
  auto-registration created a table for it if one existed; `WHERE note = 'limit 1'` cut the page to
  one row. One scanner (`SqlStatements.outsideLiterals`) now blanks the contents of literals and
  backtick identifiers while keeping every position, so a caller finds its boundaries on it and
  slices the original when it needs the value. Comment stripping is the same pass.

- **A column qualified by its table alias returned nothing.** `SELECT o.state FROM demo_orders o
  WHERE o.state = 'SHIPPED'` is ordinary SQL and the direct reader answered zero rows: the key
  `o.state` was looked up whole, then walked into an object `o` that does not exist, so every row
  was rejected — an empty grid on a correct query. The projection beside it returned a column of
  nulls, and `SUM(o.amount)` returned nothing at all. The prefix is now stripped when it is the
  table's own name or its alias, and only after the written path has failed, so a flattened XML key
  that really is called `o.state` still wins. The column comes back under its bare name, which is
  what the Flink planner produces.

- **An empty result no longer hides what was read.** A filtered projection stops at a scan ceiling
  (5 000 to 100 000 records); reaching it without filling the page came back as an empty grid,
  indistinguishable from "no record matches" — and on a topic older than that ceiling it is the
  wrong answer every time. The result now names how many records were read, from which end, and
  the two ways out. The aggregate branch already did this; the projection did not.

- **A window over a Kafka topic is now answered by the direct reader on purpose, not after a
  failed detour.** A Kafka source is unbounded: it never finishes, so a window's last bucket never
  closes, and the collection loop returns only at the row cap or at the query budget. A windowed
  query producing fewer rows than the cap — the ordinary case — could therefore only spend its ten
  seconds and be answered by that reader anyway, with the rows it had already collected discarded
  along with the timeout. It is handed there directly, honouring the read mode on the way, so
  `Latest` and `Earliest` no longer mean two different windows. Three conditions keep it from
  returning wrong rows: the statement must read one source (a window joined to another table would
  have that reader read the first and ignore the rest), the table must be one this application
  registered from a topic rather than one an operator typed, and the statement must not carry its
  own `OPTIONS(…)` hint — `'scan.bounded.mode' = 'latest-offset'` is what makes the source end, so
  a statement asking for it goes to the planner as asked. The result says which engine answered
  and what to declare to get the other one.

- **No windowed query had ever run on the Flink engine, and the refusal read as a breakdown.** A
  column carrying timestamps is only a *time attribute* once a `WATERMARK` is declared on it, and no
  generated table declared one — so `TABLE(TUMBLE(TABLE t, DESCRIPTOR(event_time), …))`, which is
  what the editor's own Window Assistant writes and what the Help page teaches, was refused at
  planning time on every topic: *The window function requires the timecol is a time attribute type,
  but is TIMESTAMP(3)*. Every window therefore fell back to the direct Kafka reader, which
  approximates `HOP`, `CUMULATE` and `SESSION` as tumbling windows. Three things are fixed. The
  generated DDL now carries `WATERMARK FOR event_time AS event_time - INTERVAL '5' SECOND`, without
  which no event-time construct is legal on a generated table at all — an `OVER`, an `ORDER BY` on
  the timestamp, and a window on a statement that bounds its own scan; it is added only to the
  `event_time` this application declares, never to one coming from the payload. A window refused for
  want of a time attribute no longer counts toward the SELECT circuit breaker — three of them used to
  take the planner out for *every* query of the process for ten minutes — and the caveat now names
  the column, says a watermark is what it lacks and shows the clause, instead of pasting the Calcite
  rule, its arguments and the `rel#…` plan into the editor. And an `OVER` window over a column with
  no watermark is reported rather than sent to a reader that has no `OVER` and would silently return
  rows without it.

- **A planner refusal is shown as its sentence, not as its plan.** Calcite reports one as `Error
  while applying rule <Rule>(…), args [<the whole rel tree>]: <the actual cause>`, so the useful half
  is last — and it was also the half the 2 000-character cap cut off first. The tree is dropped, the
  rule name kept in parentheses, and anything wrapping it (Flink's own “Cannot generate a valid
  execution plan”) preserved. Classification still reads the full text.

## [1.9.9] — 2026-08-31

### Removed

- **The Dashboard's "Flink SQL Jobs" table, and the job registry behind it.** It was written for the
  SQL editor's Flink Job mode, which submitted a continuous `INSERT INTO`. That mode did not work
  and was removed; afterwards the table no longer listed jobs but the synchronous reads
  `FlinkJobStore` recorded on the way past — already finished, one per Run in the editor and ~2 900
  a day per planner-answered metric. A panel of running jobs that never shows one is misleading
  rather than merely reduced, so it is gone, and with it `GET /api/query/jobs`,
  `GET /api/query/jobs/{queryId}`, `POST /api/query/jobs/{queryId}/cancel` (an alias of the cancel
  endpoint below, called only by that table's Kill button), `FlinkJobService`, `FlinkJobStore`,
  `FlinkManagedJobDetails`, `FlinkJobHistoryEntry`, the `jobs` field of `GET /api/dashboard`, and
  the `explorer.flink-job-store-path` and `explorer.flink-job-retention-hours` settings. The store
  went last and for its own reason: with no reader it was a whole-list JSON rewrite per planner
  answer — 17.3 ms at 10 000 records, measured in `FLINK-JOBS-AUDIT.md` — written for nobody.
  `data/flink-jobs.json` can be deleted from an existing deployment; nothing reads it.

- The KPI tile that counted those jobs now reports **Cluster Health**, which is what its colour and
  its subtitle already said. `POST /api/query/cancel/{queryId}` is unchanged and still backs the
  editor's Stop button: it reads the in-memory registry, which synchronous reads still feed for the
  length of their HTTP request.

## [1.9.8] — 2026-08-30

### Added

- **A Flink job's own record is on screen.** The store keeps a `statusDetail`, an `errorMessage`
  and a dated history of every transition; the summary the dashboard receives drops all three, so a
  red `FAILED` badge had its reason only in `data/flink-jobs.json` — and `GET /api/query/jobs/{id}`,
  which serves them, was called by nothing. The job card opens onto them, **on the click and once**:
  the dashboard polls every five seconds by default, so a read per card per turn would make everyone
  pay for a detail nobody is looking at, and folding then reopening must not re-ask. A read that
  fails leaves the server's reason under the card rather than in a toast — it is what you came to
  read. `UNAVAILABLE` is described there as a status that could not be read, never as an ending.

### Changed

- **The live job registry is `heldJobs`, and its accessor `getHeldJobs()`.** "Active" meant two
  different things on two methods a caller has to choose between: `getActiveJobs()` answers from the
  *store*, filtered on `isTerminal`, while this map is the `JobClient`s the runtime holds right now.
  Its two populations have two lifetimes and the field says so — a Job-mode submission stays for as
  long as it runs, a synchronous read only for the duration of its HTTP request, which it must,
  since that is how `POST /api/query/cancel/{queryId}` finds it.

- **The job store is bounded in count as well as in time, and the count is the bound that binds.**
  `explorer.flink-job-retention-hours` is right for what the file was written for — Job-mode
  submissions, a handful a day — and wrong for what feeds it: every statement the planner runs as a
  job, one per Run in the editor and ~2 900 a day per planner-answered metric. `MAX_RETAINED_JOBS`
  (200) drops the oldest **ended** jobs first and never a running one. Measured, because both bounds
  had been argued rather than counted: a write serialises the whole list, so it costs 111 µs at 10
  records and **17.3 ms at 10 000** — a 5.3 MB file — where the count bound puts the ceiling at
  436 µs.

- **A status poll that changed nothing no longer rewrites the store.** Its caller is a five-second
  poll and a running job answers `RUNNING` every time, so the whole file was being rewritten, once
  per live job, to record a fact about the clock.

### Fixed

- **A status that could not be read was filed as a job that had ended.** The generic catch in
  `buildJobSummary` reported a status call that ran out of its 150 ms as `UNKNOWN`, which the store
  counts as *terminal* — so one slow answer stamped an `endedAt` on a running job, dropped it out of
  the dashboard's list and put it on the retention clock, where a long `INSERT INTO` could be pruned
  out of the store while it ran. `STATUS_UNAVAILABLE` is that third state and is not terminal; the
  branch above it, which really does mean the job is over, is unchanged.

- **Cancelling a job that had already ended erased how it ended.** With no live `JobClient` the
  fallback wrote `UNKNOWN` over the record, so pressing **Kill** on a dashboard card whose job
  finished between two five-second polls destroyed the only account of how it finished. The attempt
  is recorded as a history entry under the status that was actually observed; the verdict is left
  alone.

- **A synchronous read never handed its job back.** It stayed in the registry until some *other*
  caller ran the status sweep — which on a headless deployment is nobody, while the metric refresh
  loop adds one every 30 s for any metric the planner answers, each holding a `JobClient`. It is
  released when the request returns; the cancel endpoint still finds it *while* the query runs.

- **Retention only applied while something else was writing.** The prune ran on the way to a write,
  so a store nothing wrote to again kept its expired records for good and handed them back at the
  next boot. A prune that removed something now reaches the file, `load()` included.

- **The job store was written in place.** It is read at boot, which is exactly when an interrupted
  write from the previous run surfaces — as a file that will not parse, and so as the loss of every
  job record rather than of the one being written. It goes through `JsonStoreFile` like the two
  stores beside it: replaced atomically where the filesystem allows it, and owner-only.

### Security

- **A statement refused in Flink Job mode had its credentials written to disk and served back.**
  `submitJob` rejects a non-INSERT statement and files it *first*, so a hand-written `CREATE TABLE`
  pasted into the editor with Job mode selected put its SSL passwords and its Confluent
  `sasl.jaas.config` secret into `data/flink-jobs.json` and into `GET /api/query/jobs`. Everything
  else that returns or logs DDL goes through `DdlGeneratorService.maskSensitiveProperties`; this
  store was the exception, and it is masked at the door now — nothing here replays the SQL, so it
  costs nothing.

## [1.9.7] — 2026-08-29

### Added

- **`explorer.consumer-pool-size`** (**0**, disabled) — the per-topic record readers can borrow a
  byte-array consumer instead of building one per read. Constructing a `KafkaConsumer` is a connect,
  an ApiVersions exchange and a metadata fetch, plus a handshake and an authentication round trip on
  a TLS or SASL cluster, and the audit reads once per topic. It ships **off**, which is a statement
  about evidence rather than about the code: the saving's size depends on the deployment, nothing
  here has measured it against a real cluster, and a pooled client handed out carrying a previous
  read's assignment or paused partitions answers the wrong question rather than answering slowly.
  A lease is exclusive, reset before it is handed on, and never returned by a read that threw.

- **`SpaRoutingTest`**, which boots the real web layer and walks the router of `App.tsx`: every
  client-side route must forward to `index.html`, and no path under `/api/` may. It replaces a guard that
  was spread over three controller tests as 404 assertions — each proving only that *that*
  controller does not map its own route, leaving `/audit`, `/lineage`, `/cluster` and `/compare`
  covered by nothing. It found the three defects above on its first run.

- **`AuditControllerTest` and `TopicControllerTest`**, the two largest endpoint families that had
  no test, pinning the status codes whose whole purpose is to keep two answers apart.

- **A component test for the four pages that had none** — `Cluster`, `Lineage`, `StreamFlow` and
  `ProcessMining` — closing the gap the Audit and Topic Explorer tests opened. Nineteen cases, each
  aimed at a decision the repository already documents and nothing verified: a group the
  application left on the cluster is marked rather than hidden; a lineage graph built partly by
  guessing says so, since a missing edge and an absent dependency look identical; a shared Stream
  Flow link replays its trace on open, and falls back to the non-streaming endpoint when the
  response body is not readable — a path production never takes; and Process Mining keeps
  "the profiling did not happen" apart from "it ran and found nothing", which send the operator to
  opposite places. Each was verified to fail against the defect it describes before being kept.

- **The Metrics page is split**, from 2 272 lines — the largest file in the tree — to 1 249, into
  `components/metrics/MetricCard.tsx`, `components/metrics/TemplateParamsEditor.tsx` and
  `pages/metricsEditor.ts` for what renders nothing. Same precedent as `components/query/`, and the
  same order: the page's 29 test cases existed before the split, not after. Nothing was rewritten
  in the move; the whole suite and a real production build were run after each of the three steps.

- **A component test for the Audit and Topic Explorer pages**, which had none. Both reunite the
  two failure modes this repository has already paid for: a hand-written response shape trusted at
  runtime (the Audit page narrows `globalStats` from a `Map<String, Object>` by a cast on a
  convention nothing verifies), and a page state that used to render a reassuring verdict from a
  run that measured nothing. Six cases and five, each pinned against a documented past defect —
  and the FAILED-run case was verified to fail against the defect it describes.

- **A first measurement of the shipped Process Mining prompt** (`theShippedPromptHoldsItsFormat`,
  in the opt-in `llm-eval` suite): how often it comes back in the format it asked for, on the model
  actually configured. `PROCESS-MINING-LLM-SCOPE.md` records the bilingual prompt as a suspicion
  nobody had measured; this is the half that can be measured without building anything. An English
  variant is deliberately not shipped to compare against — that would be a second production
  surface built on a belief, and a prompt that holds its format needs no variant.

### Changed

- **Reading a topic costs a fraction of what it did.** Four reads answered from records what the
  broker holds as metadata, or read the same thing twice.
  - **The dashboard's "Last Message" column no longer reads a record.** It assigned every non-empty
    partition of every topic on the cluster, seeked each to `end - 1` and polled until each had
    answered — and a fetch returns the *batch* the record sits in, up to `max.partition.fetch.bytes`
    (1 MiB by default) per partition, so a three-partition cluster of three hundred topics dragged
    the tail of nine hundred partitions across the network every 30 s to render relative dates.
    `ListOffsets(maxTimestamp)` states it from the broker's own index: one request, no consumer, no
    record. It is also the better measurement — the old code read the *last* record, whose timestamp
    is the newest only when producers stamp in order. A broker older than Kafka 3.0 does not
    implement the spec and takes the previous route, which is kept whole.
  - **`getLatestMessage` reads one partition instead of all of them.** The same spec says which
    partition holds the newest record and at which offset, so the read no longer fetches the tail of
    every partition to discard all but one.
  - **The record counts behind the dashboard's size column open no consumer.** They read only
    offsets, so the consumer was pure overhead; both bounds go through the admin client, issued
    before either is awaited so they overlap, and awaited per partition so one that does not answer
    costs its own contribution rather than the batch.
  - **The Topic Explorer opens on one read of the topic, not three.** `GET /api/topic/{name}`
    sampled the topic for format detection, sampled it again for the identical records for schema
    inference, then read the messages to display. The shared-sample overloads the audit uses have
    existed for exactly this; the one endpoint a user waits on was left on the un-shared path.
    Inference now reads the records the page displays, capped at `explorer.inference-sample-size`,
    which also stops the schema and the DDL describing records the panel below is not showing.
  - **An audited topic is read once, not twice.** The poison check's ten-record sample now comes
    out of the records the duplicate scan already holds, rather than a second read of the same end
    of the same topic — and only when both are reading the same end, since
    `audit-duplicate-scan-from: EARLIEST` points the scan at the oldest records, which answer a
    different question from the one every other check asks.
  - **`readRecord` places a record with one round trip rather than two**, and **`deserializeValue`
    keeps one Avro writer per schema** instead of building one per record — the audit drives that
    path ten thousand times for a single topic's duplicate scan.
  - **The dashboard's two bulk reads share one `describeTopics`** instead of each making their own.
  - **The per-topic record fetchers dropped a `describeTopics` round trip each**, taking their
    partition list off the consumer that is about to read anyway; **`drain()` and the Process Mining
    snapshot read stopped asking twice for end offsets** their callers already hold; and both, like
    the topic search, now **pause a partition they have finished with** — the fetcher keeps a
    request in flight for every assigned partition, so a drained one holds each poll for
    `fetch.max.wait.ms` while the partitions that still have records are already back.

### Fixed

- **A topic search could report `exhausted` with records still in flight.** `reachedEnd` compared
  `consumer.position(tp)` — the client's *fetch* position, which advances as responses are buffered
  rather than as records are delivered — against the end offsets. It reads the cursor the response
  already carries, which is the rule `TopicReadCursor` states and the third place this defect has
  been found.

- **An internal read could create a topic on the cluster under exploration.**
  `allow.auto.create.topics` defaults to *true*, so asking a consumer about a topic that does not
  exist creates it, with one partition and the broker's defaults. Every internal consumer is
  configured with it off, beside the group id and the commit switch that
  `ExplorerConsumerGroups.configure` already sets together.

- **One unknown topic emptied the dashboard's whole table.** Both halves of it — the record counts
  and the last-message timestamps — described their topics through `allTopicNames()`, which fails
  wholesale when any name is unknown, and a topic deleted between the `listTopics` that named it and
  the call that uses it is an ordinary race on a live cluster. They now share the per-topic-futures
  loop the activity sparkline had already been fixed with, so a stale name costs its own row.

- **A page refresh on Compare or Help answered 500.** `CompareController` mapped `GET /compare`
  returning the view name `"compare"` and `HelpController` did the same for `/help` — there is no
  template engine, so both shadowed `SpaController` and produced a circular-view-path error. It is
  the defect `StreamFlowController`, `ConfigController` and `TableController` were each fixed for;
  these two survived because nothing tested them.

- **A shared link to a topic answered 404.** `SpaController`'s patterns exclude a dot from the last
  segment — which is what lets `/assets/index-a1b2c3.js` reach the resource handler — and Kafka
  topic names contain dots, every one of the demo cluster's included. So `/topic/demo.orders.1.received`
  matched nothing and fell through: opening a shared Topic Explorer link, or pressing F5 on it, was
  broken for essentially every topic. `/topic/**` is now mapped explicitly, which fixes it without
  loosening the rule that keeps the asset paths working.

- **An unmapped API path answered the SPA instead of 404.** `SpaController`'s
  `/**/{path:[^\.]*}` matches any dotless path, `/api/` included — it only ever lost to a *mapped*
  endpoint on specificity — so `GET /api/topics`, the plural of the real `/api/topic`, came back
  **200, as HTML**, with `index.html`. A renamed or mistyped endpoint therefore reached axios as
  HTML and failed inside `JSON.parse` on `<!doctype`, which names neither the route nor the mistake.
  `unmappedApi` maps `/api/**` and throws a 404; measured against `PathPatternParser`, that pattern
  outranks the catch-all and is outranked by every mapping under `/api/` in the package, literal and
  path-variable alike, so it shadows none of them.

- **The guard for that rule could not fail on it.** `theApiIsNotForwardedToTheSpa` asserted on
  `/api/metrics`, which `MetricController` maps — so it proved a specific mapping beats the
  catch-all, which was never in doubt, while `SpaController`'s javadoc and `CLAUDE.md` both stated
  the stronger rule. It is asserted on an **unmapped** path now, at two depths.

- **The Lineage failure test could not distinguish the failure it names.**
  `reports a failed load instead of leaving the previous graph passing for current` asserted only
  `No lineage data available` — byte-identical to the empty-result case two tests above — and never
  rendered a successful graph first, so it passed against a page that silently kept stale data. On
  an error the page does not clear `data`; it toasts. The test now loads a graph, fails the reload,
  and asserts both halves: the error is reported *and* the previous graph is still on screen. The
  cancellation and sequencing the file's own header advertises are covered too, the sequencing half
  by resolving a superseded request last.

- **`@PathVariable` / `@RequestParam` names were missing from four more controllers.**
  `LineageController`, `MetricController`, `ProcessMiningController` and `QueryController` carried
  eleven unnamed ones between them — `QueryController` included, which the previous entry for this
  had credited as already following the convention. Under `verify-offline.sh`, which compiles with
  plain `javac` and no `-parameters`, those handlers fail at *request* time; Maven and CI are
  unaffected, which is why a partial pass fixed nothing an operator would notice.

- **`POST /api/audit/start` refused a partial body.** `AuditOptions` carried six primitive
  `boolean` components, so `{}` — or a body naming only `topicPrefix` — failed with a 400 quoting a
  Jackson internal, on an endpoint that accepts no body at all. A boxed `@JsonCreator` binds it
  now; an absent flag means the check runs, so `{}` means what sending nothing means.

- **An incomplete topic response took the whole Topic Explorer down.** The render dereferences
  `data.samples.length` and `data.schema` on every pass, and `samples` is the very field whose
  shape change killed the Compare page. Normalised once on the way in rather than guarded at each
  dereference; what is missing becomes empty, never invented. Found by the new page test.

## [1.9.6] — 2026-08-28

### Added

- **The three topics this application keeps its own state in are created, with the retention
  policy each one needs** (`InternalTopicProvisioner`, `explorer.internal-topic-provisioning`,
  on by default). Nothing here had ever created them: they were auto-created by the broker on
  the first write, and therefore with its defaults. That was wrong for all three.
  `internal.metrics.config` and `internal.field.mappings` are **keyed stores**, replayed by key
  at startup with only the last record per key mattering — the definition of a compacted topic —
  and both got `cleanup.policy=delete` plus whatever `retention.ms` the broker had, so a metric
  configured eight days earlier was deleted by the broker and the next restart came up without
  it, silently. `FieldMappingStore` said as much in its own warning ("The topic is meant to be
  compacted — check that it is"): the requirement was documented and enforced nowhere. And
  `internal.audit.history` is append-only and nothing ever trimmed it, so what bounded it was
  whichever retention the broker happened to apply — unbounded growth on one cluster, a "Past
  runs" list that stops a week back on another; `explorer.audit-history-retention-ms` (30 days,
  `0` to leave the broker's own alone) is a decision somebody took. It also removes the
  dependency on `auto.create.topics.enable`, which the bundled stacks set to `true` with a
  comment naming these very topics and which most production brokers turn off — there, the three
  writes simply failed. Scoped to this application's own topics, so a configured
  `explorer.internal-topic-prefix` is followed and nothing of the user's can be named; partitions
  and replication are left to the broker's defaults. An existing topic whose policy differs is
  **reported, not corrected** — it may have been configured deliberately —
  with `explorer.internal-topic-reconcile` (off) as the opt-in that fixes it, which is what a
  deployment upgraded from an auto-creating build wants once.

### Fixed

- **The two startup restores no longer steer by `consumer.position()`.** `MetricService` and
  `FieldMappingStore` each read their topic to its end offsets, comparing against the consumer's
  position — which is not a consumption watermark but the client's *fetch* position, advanced as
  responses are buffered in the background rather than as records are returned. Measured against
  the demo broker, one poll delivered two records while `position()` reported the log end for all
  eighteen partitions, so the loop could exit with records still in flight and log "Restored N" as
  though N were the total: metric configurations and field mappings silently missing at boot. It
  is the same defect already found and fixed twice here, in `KafkaAdminService.drain` and in
  `KafkaSnapshotReader`, each time with a private cursor; `TopicReadCursor` is now the one
  definition, seeded from where the read seeked and advanced only by records it was handed, and
  the two earlier copies delegate to it.

- **Deleting a metric writes a real tombstone.** It wrote a `MetricConfig(id, …, "DELETED")` — a
  record with a non-null value. The restore reads that correctly, so the metric did disappear from
  the page; what could never happen is compaction, which reclaims a key only on a null value. On a
  compacted topic every metric ever deleted stayed on the log for good, and "deleted" meant
  "hidden". The sentinel is still understood on the way in, since a topic written by an earlier
  build is exactly what the store exists to read.

- **The field-mapping topic is bounded like the store that reads it.** Every validation in Process
  Mining mints a *fresh* UUID, so that topic gained one new key per click and kept it for ever:
  compaction cannot reclaim a key that is never rewritten, and nothing had ever deleted one. A
  store bounded at 200 entries in memory and unbounded on disk is also incoherent in a way that
  shows — a restart resurrects mappings the running process had already stopped answering for. An
  entry the in-memory bound drops is now tombstoned; a *restore* is a replay and tombstones
  nothing, or every boot on a long topic would answer with a write storm against the store it is
  reading.

- **The cluster audit no longer audits this application's own topics.** It listed every topic and
  filtered only on the prefix an operator asked for, so `internal.metrics.config` — a keyed store,
  therefore full of repeated keys — was reported as a topic with duplicates, and the run wrote its
  own report to `internal.audit.history` while that topic was being read. It is the same defect
  `ExplorerConsumerGroups` removed for the consumer groups, the app reporting its own leftovers as
  findings, left standing for the topics. Naming their prefix explicitly still audits them, and
  what was left out is stated in `globalStats.scopeNotes` rather than silently narrowed.

- **A whole-cluster Stream Flow trace skips all of the explorer's own topics, not two of them.**
  The exclusion was a `Set.of()` naming `internal.audit.history` and `internal.metrics.config` by
  hand, so `internal.field.mappings` and the demo stack's `internal.demo.seeded` were traced — and
  a configured `explorer.internal-topic-prefix` moved the names out from under the literals.
  `ExplorerConfig.isInternalTopic` is the one answer to that question now, on both call sites.

- **The leftover-group cleanup runs on an interval, not once at startup**
  (`explorer.cleanup-own-groups-interval-ms`, one hour; `0` restores the old behaviour). Every
  bundled stack runs the application with `restart: unless-stopped`, so a deployment that stays up
  for months tidied up once, months ago — while the groups it removes keep being produced, a
  Process Mining live session leaving an empty group behind each time one ends. A pass costs one
  `ListGroups` and, normally, no deletion at all, and a failed pass no longer cancels the schedule.
  When the per-pass cap has to cut, it now removes the naming schemes that predate the group prefix
  first: those are the accumulated backlog no build running today can recreate, where the previous
  cut was alphabetical over identifiers that are UUIDs — a random cut dressed up as an order.

## [1.9.5] — 2026-08-27

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.9.5).

## [1.9.4] — 2026-08-27

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.9.4).

## [1.9.3] — 2026-08-26

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.9.3).

## [1.9.2] — 2026-08-26

### Changed

- **The compose tree went from sixteen files to twelve, and from five ways of starting the app
  to one.** `docker-compose.yml`, `-kafka4`, `-llm`, `-spectra` and `.release` were all *base*
  files, each carrying its own copy of the explorer service, and being separate bases cost more
  than duplication: Schema Registry and Ollama **could never run together**, because two bases
  cannot be layered. There is now one base at the repository root and everything else in
  `compose/`, as overlays that combine freely.
  - `docker-compose-kafka4.yml` → `compose/schema-registry.yml`. The old name advertised a
    choice that had stopped existing — every stack here runs Kafka 4.3 in KRaft, the base file
    included — on the stack the README recommends. What it adds is a Schema Registry.
  - `docker-compose-llm.yml` → `compose/ollama.yml`; `docker-compose.release.yml` →
    `compose/image.yml`, which now *pulls* the published image rather than rebuilding it
    locally from a downloaded JAR. That image is already published for both architectures,
    keylessly signed, with an SBOM and SLSA provenance, so `update.ps1` pulls it too.
  - `docker-compose-spectra.yml` is **deleted**; `compose/spectra-hub.yml` is the SpectraLLM
    stack. The deleted one needed a sibling SpectraLLM checkout, a Maven build and an npm
    build, and was the only file in the tree whose syntax CI could not resolve without
    fabricating a stub of somebody else's repository.
  - `docker-compose-spectra-hub.small.yml` is **deleted** in favour of four `.env` lines: every
    value it set already had an interpolated default in the stack file, so it expressed nothing
    a variable could not.
  - `compose/dev.yml` was the last verbatim copy of the broker — sixty lines of KRaft settings
    duplicated so that one thing could differ, the name of the data volume. It `extends:` the
    base now, with `volumes: !override` replacing the mount, and keeps its existing volume.
  - `docker compose config` is **unchanged** for every stack, with one deliberate exception:
    the explorer no longer waits on `schema-registry: service_healthy`, which contradicted the
    rule that the app depends on the broker and nothing else.
  - `docs/check-image-pins.py` now asserts the Explorer pin is the **same** in every file that
    carries it (two do), and `docs/check-doc-paths.py` gains a `RETIRED` list for a path the
    tree deliberately no longer has — it expires both when nothing cites it and when the file
    comes back, where `NOT_A_PATH` would have called a deleted file "not a path".
  - `CONTRIBUTING.md` gains a map of the compose files — which are bases, which are overlays
    (an overlay alone is not a stack and fails by construction), how they combine, and where
    relative paths resolve.

### Added

- **`docs/check-readme-parity.py`** — README.md against README.fr.md. It compares the four
  things a translation must not change and a one-sided edit always does: the sequence of
  heading levels, the number of fenced code blocks and the lines in each, the set of URLs,
  and the set of paths named inside backticks. Never the words — a shorter French paragraph
  is a better translation, not a defect. It exists because the duplicated section below sat
  in **both** files for an unknown length of time with nothing reading either. All four
  comparisons were verified to fail against a deliberately broken tree.

- **`docs/check-doc-paths.py` now reads five documents instead of two.** `README.md`,
  `README.fr.md` and `docs/DOCKERHUB.md` join the two maintainer files: 99 paths resolved
  where 80 were, and the Docker Hub page in particular is rendered *outside* the repository,
  so a wrong path there is invisible to anyone reading the repo. The seven references this
  surfaced were all legitimate non-paths (build platforms, an OpenRouter model shape, files
  the app creates at runtime under its gitignored `data/` volume) and are named in
  `NOT_A_PATH`, which expires its own entries.

- **`COMPOSE_FILE` is documented in `.env.example`** and pointed at from both READMEs, so the
  two-`-f` commands the reorganisation introduces cost nothing to anyone who wants a bare
  `docker compose up -d`. Written as an indented example rather than a knob to uncomment,
  deliberately: no compose file reads it — the CLI does — and its separator is `:` on Linux
  and macOS but `;` on Windows.

### Fixed (documentation)

- **The "Build and Development" section of both READMEs appeared twice, verbatim** — 23
  duplicated lines in each, unrelated to the change above and removed with it.

- The hot-reload stack was invoked with `docker-compose` (the end-of-life v1 binary) in both
  READMEs; `update.ps1` used it too. All now use `docker compose`.

- The "start the broker only" step named a stack file that added services it then did not
  start. It is `docker compose up -d kafka` — the base file carries the broker.

## [1.9.1] — 2026-08-25

### Fixed

- **A Process Mining snapshot read no longer returns a random subset of the topics it was asked
  for.** Three separate faults, each hiding the next, and one symptom: profiling reported one topic
  of six as holding messages and the rest as empty, with the analysis then concluding exactly that.
  `seekToLatestN` clamped to offset `0` instead of the partition's beginning offset — on a log
  retention has trimmed, that position is out of range, `auto.offset.reset` (`latest`, in this
  mode) applies and the read jumps to the end, so a full topic reads as an empty one. Termination
  was then decided by an empty poll, which a fresh consumer very often returns while metadata
  resolves: three runs of one identical request sampled 1 topic, then 0, then 6. And the offsets it
  was made to steer by were `consumer.position(tp)`, which is the client's *fetch* position and
  runs ahead of what has been delivered — one poll handed over two records while it reported the
  log end for all eighteen partitions. The loop now keeps a per-partition cursor of its own,
  advanced only by records it was actually given, and says at DEBUG what it is about to read and
  what it collected: every one of the three ended at the one loop exit that logged nothing, which
  is what made them indistinguishable.

- **The audit's own record scan had the same defect.** `KafkaAdminService.drain()` compared
  `position(tp)` against the end offsets, and both of its callers assign every partition of the
  topic — which is how the audit samples one, for duplicate detection, poison detection, format
  inference and schema inference alike. A topic with enough partitions truncated the sample and the
  audit reported a confident number about records it never saw. Single-partition reads masked it.

- **A snapshot read's silence budget applies in the case it was written for.** The 5 s net exists
  for one topic being served normally beside a partition whose leader has gone away — but every
  poll counted as activity, including the ones carrying nothing but records of a topic already at
  its per-topic quota, which are discarded on arrival. The clock therefore never expired and the
  read waited out the whole 30 s wall clock, on the Process Mining hot path, spending the rest of
  its fetch bandwidth on records nobody would keep. The clock is now restarted by a record the read
  *kept* rather than one it was handed, and the partitions of a topic that has its quota are
  paused, so those polls mostly stop happening. Measured: 30 000 ms before, the silence budget
  after.

- **A missing end offset no longer inverts a timestamped read.** On the branch that means "every
  record in this partition predates the instant asked for, so read nothing from it", the seek
  target was `endOffsets.getOrDefault(tp, 0L)` — and a broker that answered partially therefore
  sent the read to offset `0`, returning the whole partition, every record of it older than the
  filter. The exact opposite of what the branch is for, from a measurement that was simply
  missing. The partition is now seeked to its end lazily and left out of the read's cursor, so it
  carries no bookkeeping entry rather than a wrong one. Both copies of the line are fixed —
  `KafkaSnapshotReader.seekToTimestamp` and `KafkaAdminService.getRecentRecords` — and in the
  reader's mode `auto.offset.reset` is `earliest`, so skipping the seek would have landed in the
  same wrong place.
  The same default sat on the `LATEST_N` branch beside it with a different symptom: that read is
  measured backwards from the end, so an end offset of `0` made the clamp collapse to the
  beginning and a partition answered a question about its *newest* records with its oldest —
  a wrong answer rather than a missing one.

- **A profiling run that did not happen is no longer reported as one that found nothing.** Every
  failure path — no API key, an unreachable endpoint, an unparseable answer — answered 200 with an
  empty topic list and the reason among the warnings, which is the same shape as a genuine
  profiling of topics that hold no messages. The two send you to opposite places: one is a cluster
  to go and look at, the other an endpoint, a model or a key to go and fix. `FieldProfileResult`
  now carries `error`, the distinction `ProcessMiningResult.error` already drew for the analysis
  half of the same pipeline, and the page acts on it.
  The model does not get to set that field: it is a record component and the answer is bound with
  unknown keys ignored, so a model volunteering an `"error"` beside twelve good profiles would have
  had its run reported as a hard failure and the profiles thrown away. It is stripped on the way
  out of the parser, the way the token accounting is attached rather than parsed — `error` is a
  fact about the call, not something the answer may assert about itself — and whatever the model
  wanted to say survives in `warnings`.

- **An answer that never arrived says the model ran out of budget.** A small reasoning model that
  spends its whole output allowance deliberating returns a 200, a well-formed body and no content;
  the old wording — *"LLM response choice carried no message content"* — sent an operator to check
  the endpoint, the model name and the key, all of which are correct. Three answers now, and the
  difference is what may be asserted: `finish_reason: "length"` is the provider stating the cap was
  hit, so the message says so and names `claude.max-tokens`; tokens generated with no content is
  the same symptom without that confirmation, reported as the counts it is; neither, and the old
  wording stands, because a gateway that omits the reason must not be paraphrased into one. Blank
  content counts as absent — every caller parses the answer as JSON, so an empty string only moves
  the failure one step on.

- **A 4xx a routing gateway relayed from an upstream provider is named as such.** On OpenRouter one
  model is served by several providers, the choice is made per call and is not announced, and that
  provider's failure comes back under the gateway's status. Read as an ordinary 400 it produced
  *"the endpoint rejected the request body"*, which sends you to audit a body that is provably
  fine: the byte-identical request failed through one provider and succeeded through another
  minutes later. The message now names the provider that failed and says another attempt may route
  elsewhere — and, the half that costs more, such a refusal is **no longer remembered against the
  model**, where it used to disable schema-constrained decoding for the client's whole lifetime on
  the strength of one provider's bad afternoon.

- **...and it no longer re-seeds on every start when it could not check.** The canary check reads
  offsets, and a read can fail — a broker still settling, a CLI absent from a different image.
  Counted as "the topic is empty", that looks like the safe direction and is not: it is paid at
  every `up` rather than once, and each replay adds a generation of duplicate records to a dataset
  the audit's duplicate detection and the Stream Flow traces are calibrated against — the exact
  damage the marker exists to prevent. The check now has four answers instead of two: `populated`
  and `empty` are measurements, `absent` means the topic itself is gone (topics do not expire,
  records do), and `unknown` means the question could not be asked, in which case the marker — which
  is evidence a seed once succeeded — stands, with the message naming the command that forces a
  re-seed. The topic list is read once for both questions and retried; if it cannot be read at all
  the script seeds nothing and says why, since it cannot see the marker either and a compose
  one-shot runs again at the next `up`.

- **The demo seeder no longer skips for ever once retention has emptied what it seeded.**
  `internal.demo.seeded` is a topic, and a topic never expires; the records it vouches for do. A
  stack brought back up past that point came back with eighty topic names, no records in any of
  them, and a seeder that skipped every time — while the dashboard, the health probes and the topic
  list all looked normal. The documented way out made it worse: `docker compose down -v` wipes
  every volume of the project, the explorer's own data volume and the settings entered on the
  Settings page included. The marker now answers "has this been seeded before" and a canary topic
  answers "is the data still there", and only both together mean there is nothing to do.

## [1.9.0] — 2026-08-25

### Added

- **The Test button says what is left on the API key** (OpenRouter). The credit was consulted
  nowhere: a key running out answers 402, read correctly by `remedyFor` but only *after* an analysis
  has failed. It is published, so the press that already asks what the model can do asks this too,
  under the same rules — best-effort, no retry, never on the analysis path. It is also the number
  `claude.session-cost-limit-usd` was missing, that cap shipping disabled because any figure would be
  arbitrary while nothing says what the budget is. Three states are kept apart, and the third is the
  one that matters: a key with **no limit** has a known usage and no remainder, because "unlimited
  minus what you spent" is not a number — rendering it as `0` would announce an exhausted key to
  somebody who has an unlimited one.

- **`claude.openrouter-max-price-usd-per-million`** — the most this deployment will pay a provider,
  refused at the routing layer rather than counted afterwards. It is the enforceable half of
  `session-cost-limit-usd`: that one accumulates and stops the session after the fact, so an
  expensive route has already been paid for by the time it notices. One value against both published
  prices, in the unit the catalogue publishes and the picker renders. `0` and off by default, on the
  rule its two siblings follow — a model every provider prices above the ceiling becomes unroutable,
  arriving as the same "no endpoints found" a restrictive data policy produces.

- **A 404 from OpenRouter now names all three things it can mean** and points at the button that
  tells them apart. It conflates a mistyped slug, a slug that no longer exists, a key not entitled to
  the model, and — since the routing policy exists — a model no provider serves under it.
  Deliberately *not* a catalogue lookup from the analysis path: that read is a considered gesture,
  and a live session that had begun failing would otherwise make one request per window.

### Fixed

- **A rate limit is now waited out on the server's schedule instead of the backoff.** A 429 was
  handled like a 5xx — 500 ms, then 1 s, then give up — which spends all three attempts inside a
  second and a half, shorter than any rate limit worth the name. The caller was told "call failed
  with status 429" about a request that would have been accepted a few seconds later, having been
  refused three times to get there. `Retry-After` is read in both its legal forms and OpenRouter's
  `X-RateLimit-Reset` after it; the wait is bounded by 30 s and by the call's own timeout, and a
  delay beyond that is refused immediately *naming the delay*, since nothing here can shorten it. A
  gateway that sends no such header behaves exactly as before.

- **The model shortlist no longer offers, at the top, the models the default policy cannot route.**
  It is sorted cheapest-first, so free models come first — and under the shipped
  `openrouter-data-collection: DENY` those are usually the unroutable ones, the free endpoints being
  the ones that train. The first rows proposed were the ones that answer 404, explained only
  afterwards by `explainRoutingRefusal`. They now carry the caveat, keyed on a published price of
  zero (a real measurement) rather than on the `:free` suffix (a naming convention), and only when
  that policy is the one actually running.

- **One unknown topic no longer costs a whole Process Mining read.** `KafkaConsumer.partitionsFor`
  answers `null` for a topic that does not exist, `.stream()` on it threw, and the catch around the
  read returned an empty list *for every topic in the request*. So one deleted topic — or one typo
  in a selection of eight — produced a profiling run and an analysis of nothing at all, logged as
  an error nobody reads and rendered as a cluster with no messages in it. A topic with no metadata
  now costs that topic, is named, and the read continues.

- **A Process Mining analysis states what it was able to look at.** A flowchart and a list of
  anomalies cannot say what they rest on, and three things silently reduced the scope: topics that
  hold nothing, topics that do not resolve on the cluster, and — the invisible one — topics read in
  full whose records never fit the prompt's character budget, which was written *into the prompt*
  for the model and nowhere on screen. A run over eight topics where two never reached the model
  rendered exactly like one over eight, so the model's silence about them read as a finding about
  them rather than as the absence of a question. `ProcessMiningResult.coverage` now carries what
  was read and what of it reached the model, per topic, and the page states it above the diagram —
  on a failed analysis too, where "none of the selected topics held a message" and "the model did
  not answer" send an operator to opposite places.

- **A read that came back with nothing is no longer sent to the model.** Both steps of the pipeline
  built a prompt of headings and paid for an answer about the absence of data — an invented
  pipeline, or a mapping proposal about topics nobody had shown it, which the next step then
  invites the operator to validate. The reason is stated instead, and it names which of the three
  empties it was.

- **The Process Mining page says when the validated field mapping was not applied.** The mapping is
  what step 3 exists to produce — it is what says which field correlates a record across topics —
  and the store that holds it is bounded and restored best-effort at boot, so it can legitimately
  be gone by the time an analysis or a live session asks for it. That was said to the log and to
  nobody else, so the analysis ran on whatever the model inferred while the screen looked exactly
  like the one that had been configured.

- **A Process Mining request that names no topic is refused where it arrives.** It used to reach
  the read as `null` and come back as a 500 that said nothing about the missing field. The refusal
  travels in the same record shape the page already reads on a 200, so a validation failure and a
  provider failure land in the same panel. Topic names in that controller's logs are sanitised like
  every other one, which two of its three endpoints were not doing.

## [1.8.13] — 2026-08-24

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.8.13).

## [1.8.12] — 2026-08-24

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.8.12).

## [1.8.11] — 2026-08-24

### Security

- **A stored API key no longer follows the LLM endpoint to a different host.** `POST /api/config`
  accepts any base URL with no validation and guards the key with `containsKey`, so a body naming a
  new host and omitting `llmApiKey` repointed the deployment while leaving the credential in place
  — and the next `test-llm` sent it there, reflecting up to 300 bytes of the answer back to the
  caller. Two unauthenticated calls, and the caller needed no key to begin with. It is the same
  defect CodeQL called critical on the candidate probe, one door over, where the taint crosses a
  persisted bean between requests and the scanner does not follow it. "An operator may repoint this
  application" and "anyone may have its credentials" are different statements, and only the first
  is what `SECURITY.md` accepts as a deployment constraint. The rule compares the **host** — a
  changed port or path is the same endpoint — and covers a derived move too, since switching
  provider fills in a new default base URL. What was cleared is named in `credentialsCleared`
  rather than done silently.

### Added

- **`GET /v1/models/user` is consulted when a model lookup fails**, and only then. An org key
  restricted to part of the catalogue is refused with the same 404 as a mistyped slug, and those
  send an operator to two different places. The per-key list takes no filters, so one generous page
  is read and a slug missing from a list that filled the page is reported as **inconclusive**
  rather than absent: `null` means the question could not be answered, and only an exhaustive list
  yields `false`. The UI shows the note on `false` alone.

- **`docs/verify-openrouter-contract.py`** — checks the requests this application makes against the
  live API. Deliberately not a `docs/check-*.py`, because those are discovered and run by CI and
  this one needs the network and a key. It exists because the filter and sort parameter names came
  from a published schema rather than an observed response: the parsing has unit tests, the request
  had nothing, and a parameter the gateway does not recognise is ignored rather than refused — so
  its first assertion is that the filters actually narrow the catalogue. Documented in
  `CONTRIBUTING.md`.

  It now covers the **completion** request too, behind `--chat` because those are real billed calls
  (sixteen output tokens on a cheap model). That body is where the same exposure sits and where it
  costs the most: `provider` and `usage` ride on the assumption that an unrecognised field is
  refused rather than ignored, and it is the wrong way round — an ignored field costs nothing and
  says nothing, so a privacy restriction that never applied and an accounting field that never came
  back both look exactly like success. The assertion that can change what the client sends is
  `usage.cost`: `LlmUsage.costUsd` reads it and `claude.session-cost-limit-usd` is enforced from it,
  so if it has to be asked for, every cost shown on this application's own default provider is null
  while the live session tells the operator *the provider reports none* — false about OpenRouter
  rather than merely unknown. The script settles that question in one run; it has not been run from
  the environment this was written in, where `openrouter.ai` is unreachable.

  It also asserts that `provider.max_price` **binds** rather than merely being tolerated — a ceiling
  below every published price must refuse the route, since a 200 there would mean the setting
  promises a bound it does not deliver — and it reports what `/models/user` actually is relative to
  `/models`. That last one is the question deciding whether the model shortlist may mark the rows a
  key cannot reach; it does not mark them today, for exactly that reason, since labelling a usable
  model unusable is a worse lie than the silence it would replace.

### Fixed

- **The Settings page no longer draws a form over a response it never received.** The load effect
  swallowed its failure in an empty `catch` — commented "Backend may not expose REST config yet",
  which stopped being true long ago — set `loading` false, and rendered a complete-looking
  configuration having read nothing. That is the unverified claim this codebase keeps removing,
  left standing on the one screen whose whole purpose is data entry, where typing over an unknown
  baseline produces a save nobody can predict. It is an error panel with a retry now.

- **A model slug is refused when you save it, not at the first analysed window.** Syntactic and
  OpenRouter-only: it checks the shape of an address the gateway can resolve, never that a model
  exists — that is what Test is for. Elsewhere a model name is whatever the endpoint accepts.

## [1.8.10] — 2026-08-23

### Added

- **A model shortlist on the Settings page, cheapest first.** Choosing an OpenRouter model meant
  recalling a slug and typing it into a bare text box. The gateway filters *and* sorts its own
  catalogue, so "which models can do this job" is one request of about twenty rows rather than a
  download of several hundred: text output, schema support, and a context window large enough for
  this deployment's own prompt budget plus its answer — every filter a fact the application already
  knows about itself. Lazy and behind a button, since nothing whose only product is a form
  convenience belongs at page load. The criteria travel with the list, because a filtered view
  presented as "the models" is the same lie as a silently truncated one, and "we could not read the
  catalogue" is kept distinct from "nothing matches".

- **What a window would cost, per row.** Published per-token prices times the prompt budget and
  `claude.max-tokens`. It is labelled a **projection** wherever it appears, and that is not
  pedantry: every other money figure here is *read* from the provider precisely because no price
  table lives in this application, whereas this one is a multiplication over the same deliberately
  optimistic token floor, so it can understate. Half a published price yields no figure rather than
  a cheaper-looking model, and a free model shows `$0.00`, which is a real measurement.

- **OpenRouter as an LLM provider for Process Mining** — and, see below, as the *default* one.
  One key in front of most hosted vendors, which is the cheapest way to try several models
  against your own topics without an account per vendor. It
  speaks the OpenAI `/chat/completions` API verbatim, so it deliberately has **no client class of
  its own** — what is specific to it lives in the configuration: a default base URL of
  `https://openrouter.ai/api/v1`, and a key that `isApiKeyRequired()` treats as mandatory, since
  an anonymous request there is a 401 and a blank key is a deployment that cannot analyse
  anything rather than "optional credentials" as on a local Ollama. Requests carry OpenRouter's
  two attribution headers (`HTTP-Referer`, `X-Title`) naming this project, sent to OpenRouter
  alone and saying nothing about the deployment, the cluster or the messages.

- **`docs/check-compose.py` — the compose files, against `.env.example` and against
  themselves.** `.env.example` exists so that changing where a stack is published does not mean
  editing six compose files, which only holds if it lists them all: five variables had a default
  in compose and no line there (`SPECTRALLM_DIR`, `SPECTRA_JAVA_OPTS`, `LLM_EMBED_MODEL_NAME`,
  `LLM_EMBED_PARALLEL`, `LLM_EMBED_EXTRA_ARGS`), and nothing noticed — `check-config-table.py`
  resolves `application.yml` and the Dockerfiles and never reads a stack. The five are now
  documented and the gap cannot reopen. The reverse is checked too, a documented knob no stack
  reads being an invitation to set a value that changes nothing. And a third pass is not
  documentation at all: it asserts that `PROCESS_MINING_PROMPT_CHAR_BUDGET` fits the window the
  stack serves — the whole context for Ollama, the context divided by `--parallel` slots for
  llama.cpp. Those two halves are written in three files, each carrying a comment saying it is
  "kept in step" with the others, and nothing executes a comment; a prompt past the window is
  dropped in silence and logged at DEBUG rather than refused.

### Changed

- **Test LLM no longer applies the form.** It began with `POST /api/config`, so *trying* a model
  repointed the running deployment and, with `explorer.settings-persistence` on, wrote it to
  `settings.json` — exploring and committing were the same gesture, which is why comparing two
  models was never worth the risk. The probe now carries the form's provider, base URL, key and
  model in its body and the server builds a throw-away configuration from them: no bean mutated,
  nothing reaching the settings store. The answer carries `candidate`, so "reachable" does not
  claim to describe the deployment when it describes something else.

  **Only the model is overridable, and that is the security boundary rather than a simplification.**
  A first draft let the body carry the provider, base URL and key as well. That is a server-side
  request forgery on an application with no authentication — the client hands the response body
  back to the caller in its error message — and, because a blank key falls through to the
  configured one, a single call that changed no state and left nothing on disk would have posted
  the operator's API key to any host. The endpoint and the credential now always come from the
  saved configuration; repointing the deployment stays the job of `POST /api/config`, which is
  deliberate, validated and persisted. The shortlist endpoint takes no connection parameters for
  the same reason, and the accepted cost is stated beside the Test button: a provider changed in
  the form has to be saved before the probe and the list describe the new endpoint.

- **The Settings page reads the shipped defaults from the server instead of restating them.**
  `Config.tsx` carried `openai/gpt-4o-mini` twice and a table mirroring `defaultBaseUrl` beside it
  — the mirror-drift pattern this codebase keeps removing, and one that bites the day a shipped
  default moves: the form offers one model while the engine runs another. `GET /api/config` now
  serves the base URL and model of every provider, and the form's initial base URL and model are
  empty, which is the true value: the page sits behind a loading guard, so nothing is displayed
  before the server has said what is actually in force.

- **The Test LLM button says what the configured model can do, not only that it answered.**
  Everywhere else in this application a model's capabilities are found out by provoking a failure:
  the schema latch learns a model refuses `response_format` from the 400 it returns, and a slug
  that cannot emit text is discovered on the first analysed window — reported as the same 404
  OpenRouter uses for a mistyped name, which sends an operator to check a model name that was
  correct. OpenRouter publishes all of it per model, so one small `GET /v1/model/{author}/{slug}`
  on that provider turns four guesses into facts: the model emits text, its schema support, its
  context window against the prompt budget, and whether reasoning can be turned off.
  The one worth the most is invisible to the running code — `response_format` and
  `structured_outputs` are listed **separately**, and a model with the first and not the second
  *accepts* the schema and ignores it, raising no error, so nothing latches and the deployment
  believes decoding is constrained when it is not. Hence four grades rather than a boolean, and
  hence nothing acting on any of it: the operator is told and picks, the same restraint
  `structured-output: AUTO` already applies to an endpoint it does not know. Read only when the
  button is pressed, only against OpenRouter's own host, with no retry and a short deadline; a
  lookup that fails names why and never changes the reachability verdict beside it. Wire field
  names come from the published SDK schema, `openrouter.ai` being unreachable from the build
  environment.

- **The prompt budget is checked against the model's context window, on the one provider that
  publishes it.** `CLAUDE.md` states that the window belongs to the endpoint and nothing here can
  check that the 120 000-character budget fits — true of every provider but OpenRouter, whose
  catalogue reports `context_length`. The comparison includes `claude.max-tokens`, since the
  answer is generated into the same window, and is stated as a **floor**: the four-characters-per-token
  ratio is the deliberately optimistic one `docs/check-compose.py` already uses, so a budget it
  passes may still not fit while one it rejects certainly does not. The word is in the sentence
  the page renders, because without it the phrase would promise what only the model's tokeniser
  can decide. An over-long prompt is usually truncated in silence rather than refused, which is
  why this is worth saying before a call instead of diagnosing after one.

- **`reasoningTokens` on `LlmUsage`** (`completion_tokens_details.reasoning_tokens`), the
  symmetric breakdown to the cached-prompt figure. It is a breakdown of the output tokens, not an
  addition to them, so what it buys is the *explanation* of a cost: two analyses with identical
  answers can differ several-fold and nothing else on screen would say why. It matters here
  because reasoning models are routine on this path — `LlmJsonSupport` exists to strip their
  traces — and because it turns a diagnosis into a measurement: the case where a model spends its
  whole output budget thinking and never reaches the JSON is already reported, but only once the
  run has failed; this shows the budget being eaten on a run that succeeded. Nullability reads the
  other way round from the cache figure — `0` is the ordinary case, a real measurement meaning the
  model did not deliberate — so the UI shows it only above zero. The field name was taken from
  `@openrouter/sdk`'s own zod schema rather than assumed, `openrouter.ai` being unreachable from
  the build environment.

- **OpenRouter is now the default LLM provider**, replacing Ollama at
  `http://localhost:11434/v1`. That default only ever worked in one situation — a developer
  running this application outside a container with Ollama installed on the same machine —
  because inside every image published here `localhost` is the container, where no Ollama runs,
  so the shipped default answered a connection refused to itself. A default is what the largest
  number of people meet first, and this one takes a key and nothing else:
  `OPENROUTER_API_KEY=sk-or-v1-…`. `claude.model` follows to `openai/gpt-4o-mini`, and
  `claude.base-url` to `https://openrouter.ai/api/v1`.

  **It is a hosted endpoint, so the message digests Process Mining builds now leave the host by
  default**, and that is stated rather than implied — in `application.yml`, on the Docker Hub
  page, in both READMEs, in the provider guide and on the Settings banner, which reads it off the
  resolved address rather than the provider's name. A deployment that must keep everything
  in-house sets `CLAUDE_PROVIDER=OLLAMA` or `SPECTRA`; `docker-compose-llm.yml` and the SpectraLLM
  stacks name their provider explicitly and are unaffected. One thing the move fixes in passing:
  the 120 000-character prompt budget and the shipped provider finally agree, where the budget was
  previously sized for a hosted API the default was not.

- **The profiling call's cost is counted.** The pipeline makes two model calls and only the
  second reported anything: the figure on screen understated every run. `FieldProfileResult`
  carries its `usage`, the page shows it, and the total now covers the whole run — the rule
  already enforced between live windows, applied between the two steps of one pipeline.

- **A live session can be given a spend limit** (`claude.session-cost-limit-usd`, `0` = off). It
  calls the model on every window for up to twelve hours, so a tab left open overnight is on the
  order of a thousand analyses — free while the shipped provider was a local Ollama, a real bill
  now that it bills per token, and bounded by nothing. Off by default on purpose: any figure would
  be arbitrary, and what makes that defensible is that the running total is now on screen, so a cap
  can be chosen from a measurement. It bounds a session's analyses, not the profiling call before
  them, and where a provider reports no cost the session says the limit cannot apply rather than
  counting calls it cannot price. Reaching it stops the session through its own event, not through
  `ANALYSIS_ERROR`: a budget doing its job is not a broken analysis, and the page renders it in
  amber beside the error, never in its place.

- **How much of a prompt was served from the provider's cache is reported** (`cachedInputTokens`,
  from `prompt_tokens_details.cached_tokens`), beside the tokens and the cost. A measurement, not
  a promise: nothing here claims a saving, and `0` — a genuine miss — is distinguished from a
  provider that counts nothing. No cache breakpoint is sent yet; that only pays once the stable
  part of the prompt is a long enough prefix, which is a prompt-restructuring decision rather than
  plumbing, and this is the number that will say whether it was worth making.

- **Both pages that call a model now say what becomes of the message content.** The question was
  answered by halves: Settings spoke only when the news was good — `DENY` displayed its restriction
  while `ALLOW` fell back to a generic "remote inference" line, so the one setting that *widens*
  exposure was the one that showed nothing — and Process Mining, the page where the content
  actually leaves, said nothing beyond "digests are sent to this endpoint". One tested module
  (`pages/llmPolicy.ts`) now produces the sentence for both, in four cases: it stays on this host,
  no retention (enforced), retention allowed, or governed by the endpoint. Two rules hold it. A
  policy is asserted only where it is **enforceable** — OpenRouter imposes it at the routing layer,
  while on Anthropic, an arbitrary gateway or a remote Ollama this application can neither impose
  nor observe one, and says exactly that rather than guessing. And it describes what the deployment
  **enforces**, never what a model **declares**: the second would be a third-party claim rendered
  as our own verdict.

- **What an analysis cost in money is shown, not just in tokens.** `LlmUsage` carried token counts
  and a duration; OpenRouter prices every response and that figure was being dropped — on the
  provider now shipped by default, which bills per token. It is **read, never derived**: no price
  table lives in this application, so a figure on screen is one the provider stood behind, and a
  provider that prices nothing (the OpenAI API, Ollama, SpectraLLM) shows nothing rather than a
  zero. Process Mining renders it beside the tokens for the last window and as a running session
  total, and a session containing one unpriced call reports **no** total instead of one that
  understates the bill.

- **`claude.openrouter-data-collection: DENY` — the routing layer answers "where does my data go".**
  Until now the Settings banner could say a deployment was remote and no more: what an upstream
  vendor does with a Kafka message digest is outside anything this application can observe.
  OpenRouter enforces it at its own layer, so the shipped configuration restricts routing to
  providers that do not retain or train on what is sent, and the banner states that property
  instead of merely warning. The cost is stated where it is paid: a model served only by
  data-collecting providers stops being routable, and since the gateway reports that with the same
  404 it uses for a mistyped slug, the error names the setting — otherwise an operator checks a
  model name that was correct all along. `ALLOW` widens the choice of models back.
  `claude.openrouter-require-parameters` is the sibling knob and is deliberately **off**: it would
  make structured output a routing guarantee, but a model whose providers lack it becomes
  *unroutable* rather than degrading, and that arrives as "no endpoints found" — not as the 400 or
  422 the per-model latch can act on.

- **A 4xx from the model now names the thing to go and change.** Every client error read "check
  base URL, model and API key", which on a metered gateway is three things that are all fine: a 402
  is an account out of credit or past a spending cap, and a 403 a moderation or permission refusal.
  Both now say so, with the provider's own words still following — that is the half that says which
  cap or which guardrail. 401, 404 and 413 get the same treatment.

- **`OPENROUTER_API_KEY` is read, so a key set under the name its own provider documents is not
  silently ignored.** `claude.api-key` is bound through a placeholder, so `StoredSettingsInitializer`
  has to be told which environment variables name it — and it knew exactly one,
  `ANTHROPIC_API_KEY`. With OpenRouter as the default, a key exported under the obvious name would
  have been outranked by a stored one: the identical defect that single alias was added to fix, on
  the identical field. The chain is now `${OPENROUTER_API_KEY:${ANTHROPIC_API_KEY:}}`, and
  `CLAUDE_API_KEY` outranks both — the unambiguous form on a machine that exports several.

- **A model that refuses a JSON Schema no longer disables constrained decoding for the next
  one.** The "this endpoint does not implement `response_format`" latch was one flag per client,
  and a client outlives a model change — `LlmClientProvider` fingerprints provider, base URL and
  key, and the model is in none of them. That was survivable while every provider was one
  endpoint serving one model, and is exactly wrong on a routing gateway: OpenRouter puts hundreds
  of models behind one base URL and one key, only some of which (served by only some upstream
  providers) support schemas, so the first schema-less model tried would have run the whole
  deployment unconstrained from then on, silently. The refusal is now remembered against the
  model that provoked it, which is what lets `OPENROUTER` join `ANTHROPIC` and `OLLAMA` in the
  `structured-output: AUTO` set at all.

- **The published-images stack is now smoke-tested on the pull requests that touch it.** It ran
  on `main` only, because it pulls ~2 GB to exercise a deployment file whose content does not
  move with the code — right for every pull request, wrong for the handful that edit those
  files, and the cost was measured rather than guessed: five of six consecutive `main` runs were
  red on that job, every failure found *after* a merge. A `hub-changes` job decides from a plain
  `git diff`, and it is a job with an `if:` rather than a `paths:` filter on purpose: `paths:`
  makes a job skip, and a required check that skips blocks a merge for ever.

- **A HuggingFace outage can no longer redden the default branch.** The smoke test downloads its
  model from `huggingface.co`, and a red `main` meaning "that host was unavailable" is
  indistinguishable from one meaning "the stack broke". A failed *transfer* now warns and skips
  the end-to-end assertion; every other failure of the fetcher still fails the job — the outcome
  is read from the fetcher's own message rather than its exit code, since a mismatched digest is
  a substituted file and not a network problem. Same rule `check-image-pins.py --published`
  already applies to the registry: "we asked and it is stale" and "we could not ask" are
  different answers.

- **The CI model is pinned by digest**, observed on two independent downloads before being
  written down. A substituted or truncated file is refused rather than served to the assertion,
  and the fetcher's verification branch — what `SPECTRA_*_MODEL_SHA256` exists for — stops being
  code CI never executes.

- **The documentation checks are discovered rather than listed** (`for check in
  docs/check-*.py`). Six `- run:` lines meant a seventh script would have been run by nothing
  until somebody remembered to add one — the same structural argument `compose-lint` was
  rewritten for, left standing one job below it.

- **The compose-lint combinations are generated from a declaration instead of hand-listed.**
  Eighteen command lines became eight lines saying, per base, which overlays it accepts — and
  nineteen combinations come out, the extra one being `docker-compose.yml` with *both* its
  overlays layered together, which the hand-written list had never covered. A declaration rather
  than a rule read off the file names, which was the tempting version and does not work: the
  names do not say that `docker-compose.limits.yml` serves four bases, nor that
  `docker-compose.release.yml` has an overlay's name and is a base, so deriving from the
  convention would have silently dropped three combinations and misclassified a stack. The guard
  that fails on a compose file no combination covers is now structural — a file is checked
  because it is named in that declaration.

- **The three shell entrypoints of the published-images stack moved to
  `scripts/spectra-hub/`.** Compose interpolates `${…}` inside a YAML entrypoint, so every shell
  variable had to be written `$${…}`: around forty escapes, where writing a single `$` yields an
  empty string at runtime rather than an error — a defect class with no symptom. The compose file
  loses 111 lines and the shell becomes shell. The cost is stated where it is paid: that stack
  needs this repository checked out. It already did — it mounts the demo seeder — but
  `docs/DOCKERHUB.md` claimed otherwise and documented a `curl -O` of the single file, which
  leaves Docker creating directories where those files should be; the page now says `git clone`.

- **Three more stacks stopped carrying their own copy of the broker.** `kafka`,
  `kafka-data-init` and `demo-setup` were restated verbatim in `docker-compose-kafka4.yml`,
  `docker-compose-llm.yml` and `docker-compose.release.yml` — 235 lines that `docker compose
  config` reported byte-identical to `docker-compose.yml`'s, each with its own copy of the
  reasoning beside it. They `extends:` that file now, which changes no command: `extends` reuses
  a single service and does not turn a stack into an overlay. `docker compose config` resolves
  the same project for all three, character for character. `docker-compose-dev.yml` stays out
  (its named volumes shadow the bind mounts on purpose) and so does
  `docker-compose-spectra-hub.yml`, the one stack meant to be downloaded on its own.

- **The developer SpectraLLM stack no longer carries its own copy of the broker.**
  `docker-compose-spectra.yml` restated sixty lines of `docker-compose.yml`'s KRaft service —
  the healthcheck interval and what it costs at 5s, the grace period a flushing broker needs,
  `unless-stopped`, the single-partition `__consumer_offsets`, the fixed cluster id — each with
  its reasoning duplicated beside it. The two resolved services differed in exactly two
  variables, the two that embed the service name, so the block is `extends`ed and only those
  two are overridden; `docker compose config` resolves to a byte-identical project. The service
  keeps the name `explorer-kafka`, which is load-bearing and now documented as such rather than
  assumed: the `include:` carries SpectraLLM's own profile-gated `kafka`, a same-named service
  merges with it and *inherits its profile*, and the broker then does not exist unless that
  profile is activated — `depends_on` stops resolving and the project is rejected outright.
  `extends` is what reuses a definition under a different name, which a second `-f` cannot do.

### Fixed

- **Four documents still described the LLM setup as it was before OpenRouter became the default.**
  The provider guide, the Docker Hub page and both READMEs were updated with the change itself;
  these were not, and three of them are published. `docs/FEATURES.md` listed the providers without
  OpenRouter; `docs/architecture.md` did the same in its context diagram *and* still implied the
  boundary it draws is only crossed by choice, which stopped being true the day the default became
  a hosted gateway; the website (`docs/index.html`) advertised "Claude, a local Ollama, or
  SpectraLLM"; and `docs/LLM_OPEN_SOURCE_GUIDE.md` — reachable from the website, so a page a
  visitor lands on — still presented the local setup as the norm rather than as the option that
  keeps everything on your machine. Its note on constrained output also predated the per-model
  latch. The website's "LLM Guide" card now opens `LLM-PROVIDERS.md`, the maintained entry point,
  which links the open-source guide as its deeper dive: one door instead of two that drift.

- **Three pages claimed the published-images stack needed no checkout.** `docs/DOCKERHUB.md`
  was corrected when the entrypoints moved into `scripts/spectra-hub/`; `README.md`,
  `README.fr.md` and `docs/LLM-PROVIDERS.md` still said "no checkout" flatly, which was never
  true — that stack has always mounted the demo seeder from the repository. They now say what
  is true: no SpectraLLM checkout, nothing built, and this repository is needed. The Docker Hub
  page also stopped promising it "in one command" above a snippet that is four, and gained a
  troubleshooting entry for the symptom of downloading the file on its own — Docker creates a
  *directory* where a bind-mount source is missing, so the seeder is handed a directory instead
  of a script.

- **The SpectraLLM stack was described as having nine services.** It has eleven, and
  `…limits.yml` bounds the seven long-running ones — the four it leaves out are one-shots that
  exit. The figure was wrong in `CLAUDE.md`, in `docs/LLM-PROVIDERS.md` and in this file's
  unreleased notes. No check catches a claim of that kind; it was found by counting.

- **A `grep -q` at the end of a pipe reported a line it had just found as absent.** The stack
  smoke test waited for `[llm-chat] serving` with `docker compose logs … | grep -q`, under
  `set -o pipefail`. `grep -q` exits on its first match and closes the pipe; the producer then
  dies of SIGPIPE, and `pipefail` reports the whole pipeline as failed — with the pattern
  found. Whether it happens at all depends on whether the producer had finished writing, so
  the same command answered 0 on one iteration and 141 on the next: the wait loop broke on a
  match and the identical check right after it announced that llama-server had never picked up
  the model, while the line sat in the very log the failure handler went on to dump. The end of
  the chain — a Process Mining call travelling explorer → spectra-api → llm-chat — was never
  reached, on a stack where every container was working. The log is read into a file and the
  file is grepped, so there is no pipe to signal, and the wait and the verdict now go through
  one function rather than two copies of a pipeline that could disagree.

- **The stack smoke test asserted three things that come up at three different moments.** It
  waited for the Spectra API to answer and then, in the same breath, required the UI and the
  UI's proxy to answer too — but `docker compose up -d` returns when the containers have
  started, not when a JVM has finished booting, and the frontend is gated on the API's
  *healthcheck*, which lags its readiness. It passed on a slow runner and failed on a fast one:
  a race in the test, on a stack that was fine. Each endpoint is polled now, and a probe that
  gives up prints the last reply — the previous failure had to be dug out of a thousand lines of
  container logs, which is a cost this job should never impose twice.

- **The image-pin check asked the git tags what the registry serves.** It demanded a bump to
  `kafkaexplorer:1.8.9` while `1.8.9` was still being built and pushed — taking it would have
  pointed the stack at a manifest that did not exist — and a release whose publication *failed*
  (which has happened here) would have left a tag with no image behind it, blocking every pull
  request on a bump that could never be made. The offline run now only refuses a pin that is
  *ahead* of the newest tag; whether it has gone stale is `--published`, which asks Docker Hub
  and runs in the stack job, where the network is already a dependency and an unreachable
  registry is reported rather than failing the build. The pin itself is now `1.8.9`, which the
  registry does serve.

- **The model fetcher of the published-images stack ran a `curl` that image does not have.** The
  Spectra image installs curl and wget to run the llmfit installer, then ends that same layer
  with `apt-get purge -y curl` — which is why its own healthcheck is a wget. So
  `spectra-models` exited with `/bin/sh: curl: not found` on every boot and the embedding model
  was never fetched, on a stack that otherwise came up healthy. It now uses wget, and
  deliberately does **not** resume a partial transfer: `wget -c` with `-O` appends blindly when
  the server ignores a Range request, which yields a file of the right size and the wrong bytes
  — a failed transfer restarts from zero, which is the argument for pinning
  `SPECTRA_*_MODEL_SHA256` on a large model. Verification is skipped rather than faked if the
  image has no `sha256sum`, but a digest that was *asked* for and cannot be computed is a
  refusal. Found by the CI boot added the day before, the only way such a thing is ever found:
  by running it. The end-to-end step that caught it no longer waits on the llama.cpp image's
  healthcheck either — it waits on the entrypoint's own line and then retries the real call,
  since depending on a tool being present in somebody else's image is exactly what put the curl
  there.

## [1.8.9] — 2026-08-23

### Fixed

- **Process Mining was reasoning on a truncated prompt against a local model, and said nothing.**
  The prompt budget is 120 000 characters — about 30 000 tokens — while Ollama gives a model
  4 096 tokens unless the machine has the VRAM for more, and the OpenAI-compatible request
  carries no `num_ctx` (that endpoint would not read one from the body). Ollama does not refuse
  the excess: it drops the oldest messages until the prompt fits, and logs that at debug level,
  i.e. nowhere on a default install. So every analysis on `docker-compose-llm.yml` — and on any
  Ollama an operator points the app at — was answering from a fraction of what it had been
  given, with nothing naming the fraction. The bundled stacks now set the window and the budget
  together and say so; the application default is unchanged, since a hosted model can afford it,
  and now carries the rule beside it. The same file's `ollama-pull-model` was pinned while it
  was open: it ran `curlimages/curl:latest`, two services below the comment claiming that Ollama
  image was "the only floating tag left in the tree".

- **`docker-compose-kafka4.yml` starts again.** The stack this project recommends had been
  refusing to come up at all since two volume mounts were added to its explorer service without
  the matching top-level declarations: `service "explorer" refers to undefined volume
  explorer_logs: invalid compose project`, before a single container was created. Nothing caught
  it because nothing parsed these files — a `compose-lint` job now resolves every stack and every
  overlay combination on each build, and fails on a compose file that no combination names.

### Added

- **The published-images stack is booted in CI** (on main and `workflow_dispatch`, since it pulls
  ~2 GB to test a deployment file whose content does not move with the code). It runs without the
  models, because the assertion worth making about a missing model is that the containers wait for
  it; and it pins the wiring nothing else can — that `GET /api/config` really reports the SPECTRA
  provider and the right base URL, and that the Spectra UI reaches its API through the nginx proxy
  whose upstream is baked into the published image.

- **Kafka Explorer and SpectraLLM as one stack, from Docker Hub** —
  `docker-compose-spectra-hub.yml`. The existing `docker-compose-spectra.yml` needs a SpectraLLM
  checkout beside the repository and builds the explorer from source; both projects publish their
  images under `compagnonsdudev`, so a machine with only Docker can now run the pair: broker with
  the demo topics, the explorer pointed at Spectra's `POST /api/query`, and the full Spectra stack
  (ChromaDB, the two llama.cpp servers, the API, the UI). Nothing waits on the ~4.8 GB of model
  weights the first boot downloads — the API installs the chat model itself, a one-shot fetches the
  embedding GGUF it does not install, and the llama.cpp containers wait for their file instead of
  crash-looping, so both interfaces are up in seconds. The two prompt budgets are sized against
  each other (8 192 tokens per slot against a prompt budget lowered to 16 000 characters: 30k
  tokens do not fit in that window, and what a model cannot see it does not report as missing),
  and `SPECTRA_API_KEY` must stay empty — Spectra's filter reads `X-API-Key` while the explorer
  sends `Authorization: Bearer`, so a key there would leave the stack looking healthy while every
  Process Mining call answered 401.

- **A fourth overlay, and a fetcher that verifies.** `…small.yml` serves a 3B chat model instead
  of the default 7B — ~2 GB instead of 4.7, half the memory, an answer in a fraction of the time,
  which is what makes the 300 s timeouts stop being load-bearing. It is also why the model
  one-shot (now `spectra-models`) fetches two models rather than one: `spectra-api` installs the
  default chat model itself and only that one, so serving another means naming its URL. Both
  downloads take an optional `SPECTRA_*_MODEL_SHA256`, and a file that fails its digest is
  deleted rather than served — a resumed transfer would otherwise resume onto the bad bytes for
  ever. With no digest pinned the one-shot prints the one it obtained, ready to copy.

- **The images the stacks pull are checked** (`docs/check-image-pins.py`): nothing floats, the
  llama.cpp CPU and CUDA tags name the same build — the GPU overlay must change the hardware,
  not the engine's revision — and the Explorer image the hub stack pulls is the current release.
  That default is hand-written and Dependabot cannot read a `${VAR:-1.8.8}` form, so nothing
  else would ever move it; the check fails on a *release* rather than on a change, which is when
  the reminder is due.

- **The end-to-end call is asserted in CI.** The stack smoke test now drops a 0.5B model into the
  volume — through the stack's own fetcher, so that code is exercised rather than bypassed — and
  requires `POST /api/config/test-llm` to answer `ok`. A Process Mining call really travelling
  explorer → spectra-api → llm-chat and coming back is what would have caught the `X-API-Key` /
  `Bearer` mismatch this pairing documents, instead of leaving it a paragraph nobody executes.

- **Three overlays beside it.** `…gpu.yml` moves both llama.cpp servers onto CUDA, pinned to the
  same build as the CPU image — the change that turns minutes per analysis into seconds.
  `…limits.yml` bounds the seven long-running services of its eleven — the four it leaves out are
  one-shots that exit (the shared limits overlay names two, and a service named in an overlay but
  absent from its base file fails the whole `up`), with no `cpus` on the
  inference servers, whose throughput *is* the core count. `…ingest.yml` has SpectraLLM index the
  topics themselves, so the corpus answers questions about what is in the messages with cited
  sources, and the explorer's audits can read it. That last one is an overlay rather than a flag
  because the flag alone gets two ordering problems wrong: a consumer subscribing to a topic that
  does not exist yet creates it with one partition instead of three, and a record that cannot be
  embedded yet goes to `<topic>.DLT` while the model is still downloading.

- **The developer SpectraLLM stack no longer holds the Explorer behind the model.**
  `docker-compose-spectra.yml` made the app wait for `spectra-api: service_healthy` — the rule
  every other stack here is written against, since this application needs no model to boot, only
  when somebody opens Process Mining — and carried neither the prompt budget nor the timeout a
  local model needs. Both are aligned with the published-images stack now: one pairing described
  in two files is how the two come to behave differently.

## [1.8.8] — 2026-08-21

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.8.8).

## [1.8.7] — 2026-08-21

### Added

- **The dashboard's activity curve leads somewhere, and says what it is worth.** Three follow-ups
  to the sparkline column, all of them things the curve could not say on its own:
  - **Clicking a bucket opens that period's messages.** Seeing a spike and reading what was in it
    are the same question asked twice, and the second half was being done by hand. The curve is now
    a button: a click opens the topic's explorer with the search primed at that hour, `Enter` opens
    the peak — the bucket the accessible name already names. The instant travels in the URL
    (`?start=TIMESTAMP&at=…`), so the link is shareable, and the Topic Explorer gained
    `seedFromQuery` to pose a form from a URL that carries a start but nothing to run.
  - **The peak is written beside the curve**, not only in the tooltip. The scale is per row, so two
    curves of equal height can be 40/h and 40 000/h — and a figure reachable only by hovering is
    reachable only with a mouse, which is the defect `title=""` was replaced for elsewhere.
    Hovering a bucket replaces that number with the bucket's own value instead of opening another
    tooltip.
  - **A topic that produced and stopped is badged** `silent 6 h+`. It is the one thing a curve of
    this size does not show — a series fallen to zero and a low series look alike — and
    "Last Message" gives the instant without the fact that there was a regime before it. Guarded
    against noise (a prior regime, a silence covering at least 15 % of the window) and worded as a
    dated fact rather than a verdict; the duration is a floor, which the `+` carries.
  - **The week is read at 3 h, not 6 h.** `Last 7 days` was 28 points; a day reduced to four of
    them shows no daily cycle, which is the whole question a week-long window asks. It is 56 now,
    which the server's cap of 60 buckets accommodates.
  - **A log scale is offered beside the window.** A burst a hundred times the ordinary regime
    crushes everything else onto the baseline, and the rest of the time is usually what one is
    reading for. An option and not the default — it changes what the image asserts — and the
    column header names it when it is on, an undeclared scale being what makes a chart mislead.
  - **The current regime is shown beside the peak** when it departs from the topic's own
    (`▲ 2.4×` against the window's median). The peak describes the busiest moment of the window,
    which may be twenty hours old; this answers "is it running above its ordinary rate *now*".
    The median rather than the mean, which the very burst one is situating would pull — and it
    stays quiet below a factor two, an indicator that lights up always being one that stops
    being read.
  - **The Topic Explorer gained an `Activity` tab**, the same measurement with the room a cell
    does not have: a time axis, a hover that names the bucket in words, and a click that primes
    the search at that instant — on this page it needs no navigation at all. Mounted only when
    opened, like the consumers panel, since the measurement costs broker round trips.

- **An activity curve per topic in the dashboard's table.** The table said how many messages a
  topic holds and when the last one arrived — a level and an instant, neither of which says
  whether the topic is *working*: "1 200 messages, 3 min ago" reads the same on a topic doing
  forty a minute and on one that took a burst yesterday and stopped. Each row now carries a
  sparkline of what it produced over the last hour, day or week, with the window (and `Off`) a
  control in the toolbar.
  - **Measured from offsets, not from records.** `GET /api/dashboard/activity` resolves each
    bucket boundary to an offset per partition (`listOffsets(forTimestamp)`, every boundary issued
    before any is awaited) and subtracts. No record is read, no consumer group is created, and the
    wall clock is one round trip's latency rather than one per bucket — which is what makes a
    curve per row affordable on a page that refreshes on a timer. What a bucket counts is
    therefore offsets produced, which on a compacted topic is deliberately not the same number as
    the records it holds today.
  - **It only measures the rows on screen**, on its own 30 s cadence rather than the dashboard's
    5 s poll, and is bounded twice — `explorer.activity-max-topics` and
    `explorer.activity-max-lookups` (partitions × boundaries, the real unit of work). Whatever a
    budget cuts is named in the response: an absent curve otherwise reads as a topic that produced
    nothing.
  - **Nothing is drawn where nothing was measured.** The stretch of the window retention has
    deleted is greyed rather than traced at zero, a series short of a partition is dashed and says
    it is a floor, a topic that could not be read says `not measured`, and a failed read replaces
    the column with its reason. A flat line is a claim that a topic is quiet, and this is the one
    thing an unanswered question must not be able to produce.
  - The window is aligned on the bucket width and ends at the last *completed* bucket, so the
    curve does not wobble as the clock moves and the last point is not a half-filled bucket that
    reads as a collapse in traffic.

## [1.8.6] — 2026-08-21

### Removed

- **A dead `TableController`.** Its only mapping, `GET /table/{name}`, returned the view name
  `"table-detail"` — a template that exists nowhere, in an application with no template engine.
  Nothing linked to it, no client-side route matched it and no test named it, yet it took
  `/table/*` away from the SPA's catch-all, and it built `"SELECT * FROM " + name` from the path
  variable and submitted it to the query engine on an unauthenticated GET, discarding the rows
  into a model nothing rendered. A table's live endpoint is `/api/query/table/{name}`, under
  `/api` like every other domain endpoint.

### Added

- **What the Settings page is used to enter now survives a restart.** `POST /api/config` applied
  its values to two in-memory singletons and wrote nothing anywhere: the one screen whose entire
  purpose is data entry was the only one whose input did not outlive the process. The bootstrap
  address, the connection mode, the SSL paths and passwords, the Confluent Cloud credentials and
  the whole LLM configuration all reverted to `application.yml` on the next boot — and did so
  *silently*, the page then showing the YAML values as if they were the operator's own. They are
  kept in `data/settings.json` (a file rather than a Kafka topic, because these settings *contain*
  the broker address, so a topic could neither receive a save that repoints the cluster nor be
  found at boot).
  - **The environment still wins.** Precedence is environment variable / `-D` / command line, then
    the saved file, then `application.yml`, and the startup log names any setting the environment
    overrode. That ordering is what stops a file written weeks ago from overruling a
    `KAFKA_BOOTSTRAP_SERVERS` just changed in a compose file, and it is the way back out of a saved
    address pointing at a cluster that no longer answers.
  - **Only the fields actually changed are taken over**, so a default that moves in a later version
    still reaches a deployment that never touched it.
  - **Credentials are written too**, readable by the owner alone and never returned by the API —
    keeping everything except the passwords would restore the mode and the keystore path and leave
    the connection failing for a credential nothing said had been dropped.
    `EXPLORER_SETTINGS_STORE_SECRETS=false` keeps them off disk and *names* what it left out;
    `EXPLORER_SETTINGS_PERSISTENCE=false` stores nothing at all.
  - The page says which of those it is, and a save that was applied but could not be written says
    so on screen rather than under a three-second "Saved!".

- **A hand-written `CREATE TABLE` is replayed into Flink at startup.** Losing it produced no error
  but a *substitution*: the definition died with the process, the next query on that name
  auto-registered a **generated** table under it, and the query still returned rows — minus a
  watermark, a chosen subset of columns or a connector option, with nothing saying the definition
  had changed. Tables auto-registered from a topic are not stored, since they are re-derived on
  demand; what needed keeping is what somebody typed. A table can now be dropped from the schema
  browser (`DELETE /api/query/table/{name}`), because restarting used to be the only way to clear
  the catalogue and a store that could only grow would be worse than the defect it fixes.

- **`GET /api/config` returns the connection settings that are not credentials** — the truststore
  and keystore paths, the Confluent key — plus a boolean per password. Those sections of the
  Settings page could be written and never read back, so they opened empty whatever the application
  was running on.

## [1.8.5] — 2026-08-20

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.8.5).

## [1.8.4] — 2026-08-20

### Added

- **A Data Model page (`/data-model`, `POST /api/data-model`) — a set of topics read as an
  entity-relation diagram.** Each topic becomes a table card carrying its inferred columns, and the
  relations between them are deduced from key-column names. Kafka has no foreign keys, so every
  edge is a claim rather than a fact: it is graded `HIGH` / `MEDIUM` / `LOW`, drawn in a line style
  that says which, and states its evidence in plain words. The key column is *detected, never
  invented* — an entity with no id-like field simply has no key, words merely ending in "id"
  (`paid`, `valid`) are not identifiers, and a name echoing its own topic is identity rather than a
  reference. Cardinality travels in crow's-foot notation so the line style is free to mean
  confidence and nothing else, and each edge is anchored on the row of the column that carries it,
  which is what makes a link legible without reading its label.

- **A relation, or a whole subgraph, opens as a query.** A `HIGH` relation *is* a join predicate,
  and the diagram is the only place in the application where that predicate is already known.
  Several entities added to a join set yield one query, built from a spanning tree so that every
  `JOIN` predicate cites a table already introduced. It refuses rather than inventing a predicate:
  a set the deduced relations do not connect has no join, and the unreachable entity is named.

- **Reading a large model**: the confidence legend doubles as a filter (each grade a checkbox with
  its count) that hides lines without rearranging the diagram; entities no relation touches are set
  aside rather than diluting it; a minimap appears only when the graph overflows the viewport; a
  "jump to an entity" search centres one by name; and a field-highlight box answers "who else
  carries this key?" with no request. A column that reads as a foreign key but produced no relation
  is flagged, so a diagram that looks incomplete says why.

- **Shareable, saveable, exportable**: the selection round-trips through the URL and replays on
  open, the unrun selection survives leaving the page, named selections are kept by the browser,
  and the diagram exports as SVG, PNG or a Mermaid `erDiagram` — the textual one for what the
  images cannot do, be re-read and diffed. Every export carries the coverage line and states what
  is *not* drawn: a diagram detached from the application cannot be interrogated, so one that does
  not state its bounds reads as a complete model.

## [1.8.3] — 2026-08-19

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.8.3).

## [1.8.2] — 2026-08-18

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.8.2).

## [1.8.1] — 2026-08-18

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.8.1).

## [1.8.0] — 2026-08-18

Released from `main` with no entry recorded here; see [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.8.0).

## [1.7.4] — 2026-08-18

### Added

- **The Process Mining field mappings are persisted** to `internal.field.mappings`, keyed by
  mapping id. It was the only artefact this application produces by *correcting a model* and then
  threw away: a restart lost every mapping, the KPI suggestions reported one they could no longer
  resolve, and getting it back meant replaying two model calls to re-derive something an operator
  had already fixed by hand. The restore is bounded and best-effort — driven by the end offsets, an
  unreadable record costs that record and not the restore, and a broker that cannot be reached at
  startup leaves an empty store and a log line rather than a boot that hangs.

- **A "this screen needs a wider window" notice on the SQL editor**, under `lg`, naming the screens
  that do work at that width and what each answers. The page was not broken in the usual sense —
  nothing overflows, nothing overlaps — it was unusable without saying so, which is worse: the
  operator concludes the application is down. It dismisses, and the dismissal sticks.

- **The Metrics page says when the audit its proposals rest on has moved on.** The panel derived on
  page load and never again, so an audit run in another tab left thresholds computed from the
  previous run without a word. It now distinguishes the three cases that call for different
  gestures: a run in flight (not evidence yet — the server refuses a `RUNNING` report), a first
  audit (which unlocks cards that did not exist), and a newer run (which replaces what the
  thresholds rest on), with a re-derive button beside the sentence.

### Fixed

- **A tablet in landscape was worse off than a phone.** At exactly 768 px the shell's navigation
  stopped being an off-canvas drawer and took 256 px in the flow, while the SQL editor's schema
  browser kept its fixed 288 px — so Monaco fell from 64 px of rendered width at 640 px to **5 px**
  at 768. Nobody had chosen that; two independent width decisions met. The shell's threshold is now
  `lg`, and the measured effect is 768 → 192 px and 900 → 324 px.

- **`layout-probe.mjs` printed a ceiling where a measurement was expected.** Its list of clipped
  containers was cut to eight entries *before* being counted, so five of seven pages reported
  "8 clipped" at every viewport width, and `MOBILE-LAYOUT-SCOPE.md` read that constancy as evidence
  that the clipping was width-independent truncation by design. The probe now counts the whole set,
  excludes `sr-only` (which clips by construction), and reports whether each clipped element's
  remaining content can be reached at all.

- **Truncated values with no way to read them.** Following from the above: a metric card's name,
  its description and its SQL line all carried `truncate` with no `title` anywhere — 280 px of
  metric name rendered into 147 px, with the rest unreachable — and the Cluster page's property
  names overflowed a grid cell with neither ellipsis nor title. The codebase's own convention is
  that a compacted value keeps its exact form in a `title`; these had not followed it.

- **A failed container launch could fail a release.** `KafkaClusterIntegrationTest` started its
  Testcontainers broker with no startup retry, and a launch that failed — twice in twelve hours on
  hosted runners, once on a pull request and once on a push to `main` — took the whole `mvn verify`
  down with it, its own assertions never having run. Survivable on a pull request, where a re-run
  costs minutes; not on `release.yml`, which gates a tag on the same `verify`. One retry on the
  launch, and a startup timeout sized for a cold image pull. The retry deliberately does not cover
  the assertions: a broker that started and then misbehaved is a finding.

- **The KPI suggestions read every running Flink job on every load of the Metrics page.** Resolving
  a statement is a Flink parse taken under the runtime's read lock, and the lineage family was the
  only one of the five that was not capped. It now resolves the 12 most recently started
  `INSERT INTO` jobs and counts the rest in a note — by start time rather than in map order, since
  `getActiveJobsDetails()` returns a `Map.copyOf` whose iteration order would have made the jobs
  read vary between two calls.

- `POST /api/metrics/suggestions` had no test, on a body that is optional and a record that grew a
  component after it shipped — the exact binding failure `StreamFlowControllerTest` exists to
  catch. `MetricControllerTest` pins the four shapes the browser and a hand-written call produce.

## [1.7.3] — 2026-08-17

### Changed

- **The unused Lombok dependency is gone.** It was declared in `pom.xml` — with a matching
  `spring-boot-maven-plugin` exclude that existed only for it, itself redundant beside
  `<optional>true</optional>` — while being referenced by exactly zero source files. It cost an
  annotation processor on the compiler command line of every build for nothing. The `<configuration>`
  block went with it, since the exclude was all it held; the packaged JAR still carries
  `JarLauncher`, its four layers in the documented order, and leaves the plain jar as
  `*.jar.original` that the release glob depends on.

- `CLAUDE.md` named the wrong Kafka connector. It documented `flink-connector-kafka:4.0.1-2.0`
  where the pom carries `5.0.0-2.2`, and claimed the `-2.0` suffix "covers the whole Flink 2.x
  line" — it does not: the suffix names the Flink minor the connector was built against, which is
  precisely why no `-2.3` build exists and `5.0.0-2.2` is the newest published release.

- **The backend targets Java 25** (`java.version` in `pom.xml`, with `requireJavaVersion` in the
  enforcer plugin raised to match, and the CI, release and CodeQL workflows plus
  `docker-compose-build.yml` moved to a JDK 25 toolchain). The repository already contradicted its
  own documentation on this point: both runtime images have shipped on an
  `eclipse-temurin:25-jre-alpine` base for several releases and the backend builder stage on a
  JDK 26 Maven image, so the JAR was *executing* on a JVM 25 while `CLAUDE.md` and
  `CONTRIBUTING.md` stated that Flink 2.x supported "Java 17/21, **not** 25". The bump moves the
  bytecode target and the build toolchain; the runtime had already moved. The full suite passes on
  25, Flink planner path included, and no `--add-opens` is added — the two warnings that do appear
  (Flink's shaded Guava reaching for `sun.misc.Unsafe`, Testcontainers' JNA for a restricted
  `System::load`) belong to those dependencies, and a flag added pre-emptively outlives its reason.

- **The KPI suggestions are ranked by relevance before being capped.** The cap was there, but it
  cut the list in the order the sources happened to be consulted — audit, traces, lineage, field
  mapping — so a pipeline edge a running `INSERT` job *declares*, and a status KPI resting on a
  mapping an operator *validated*, were dropped before a routine volume count. Proposals now sort
  by what they are about, then by whether their thresholds were derived from a measurement, then by
  how few assumptions they carry; the source is only a tiebreak and the id is last, so two
  identical audits produce the same order (a browser-side dismissal is keyed on that id). Two
  smaller defects went with it: marking now precedes the cut — a proposal an existing metric
  already covered could take one of the 24 slots and push out a fresh one — and the truncation note
  counts what it dropped by kind, where it used to assert the remainder were "of the same kinds, on
  other topics", which nothing checked.

- **A finished Flink job no longer counts as running.** `getActiveJobsDetails()` handed back the
  live registry without reconciling it, where its sibling `getActiveJobs()` always did — and the
  three callers of that method are precisely the ones that act on the answer: `POST /api/config`
  refuses a cluster repoint with **409** while jobs run, the lineage graph draws a node per job,
  and the KPI suggestions derive a pipeline edge from each. So a query the operator had run and
  watched finish could go on refusing their next config save, in the name of a job that was over,
  until some other screen happened to call the sibling. The Dashboard polls that sibling every
  30 s, which is why an open browser hid the defect and why it surfaced only when a warmup probe
  ran with no browser open at all. Both halves are pinned: a finished job is dropped, a running
  one is kept — the 409 guard has to keep protecting what it exists for.

- **The planner is warmed up at startup, so the first query no longer pays for it**
  (`FlinkWarmupService`, `explorer.flink-warmup-enabled`, default on). Measured rather than
  assumed: the first SELECT of a process took **~5.5 s** against ~1.2 s warm, and the difference
  is one-off — Calcite class loading, Janino codegen, the first job graph. A throw-away
  table-less `SELECT 1` after `ApplicationReadyEvent` brings it to ~1.6 s. Both candidate probes
  were timed before choosing: an `EXPLAIN` only reaches ~3.0 s, because the cost is in code
  generation and the job lifecycle, not in parsing. It runs on a daemon thread so readiness is
  never delayed, needs no table and no reachable broker, and a failure is logged and forgotten.

- **The documentation checks now audit their own exemption lists.** `NOT_A_PATH`, `EXTERNAL` and
  `HISTORICAL` exist so that stepping around a check is a decision rather than a hole — but nothing
  made the decision expire, and a hand-maintained list only grows. An exemption nobody needs is a
  standing licence for a claim nobody is checking. Both scripts now fail on one, which is what
  `--report-unused-disable-directives` already does for this repo's ESLint directives, applied to
  the checks' own escape hatches. It found that **16 of the 37 `NOT_A_PATH` entries** had stopped
  doing anything — twelve whose prose was gone, four unreachable because `looks_like_path` rejects
  the token before the list is consulted — and that `EXTERNAL`'s only entry, `JAVA_TOOL_OPTIONS`,
  had been redundant for as long as both runtime images have set it as an `ENV`. All removed;
  `EXTERNAL` is now empty and says why. Deliberately **not** reported: a `NOT_A_PATH` entry whose
  token would resolve as a real path — half that list is generated or gitignored, so the verdict
  would depend on whether a build had run, green on a clean checkout and red on a developer's tree.

- **`verify-offline.sh` derives the JUnit console version instead of pinning it.** It carried a
  hand-written `CONSOLE_VERSION="6.0.3"` beside a JUnit that Spring Boot's BOM resolves — in step
  today, by hand, with nothing holding them together. The day Boot bumps JUnit, the harness would
  run a launcher of a different version from the engines on its classpath, which is the kind of
  local-only failure that CI cannot reproduce and nobody can diagnose. The version now comes from
  `junit-platform-commons-<ver>.jar` on the resolved test classpath — platform and Jupiter share
  one version from JUnit 6 on — so the drift cannot happen rather than being reported after the
  fact. The pin remains as a fallback, and a divergence is announced rather than applied silently.

- **The two deprecated Kafka test APIs are gone**, and with them the last compilation warnings the
  build emitted from this project's own code. `MemberDescription`'s five-argument constructor is
  deprecated **for removal** — four of its five overloads are, leaving only the nine-argument one,
  so the call site is spelled out with the accessor names beside each argument rather than left as
  an unreadable row of `Optional.empty()`. And `KafkaAdminServiceTimeLagTest` was the last place
  still passing the deprecated `OffsetResetStrategy` enum to `MockConsumer`; the other three tests
  in the tree already used the `String` overload it now uses too.

- **`docs/check-config-table.py` resolves the dependency versions the documentation states in
  prose or in a badge** against `pom.xml` — Flink, Spring Boot, `kafka-clients`, `io.confluent`,
  `flink-connector-kafka`, `anthropic-java`, and the Java and Kafka badges. This is the class of
  claim that rots most quietly here, and it had been caught three times by reading rather than by
  CI; writing the check found the third itself, a section documenting `anthropic-java 2.16.1`
  against a pom on `2.53.0` — since fixed independently in `ed308e4`, so what lands here is the
  guard rather than the correction. Claims are **enumerated, not discovered**: a blind scan for
  version-shaped numbers would
  flag React 19, JUnit 5 and "Kafka 2.1+ brokers", and a check with false positives is one people
  learn to ignore — so the run prints how many it resolved, making an unlisted claim visibly
  unchecked rather than silently blessed. Abbreviations resolve by prefix at a component boundary
  ("Flink 2.3" against `2.3.0`) and never by fuzzy match, which is what keeps `1.18` from
  resolving against `2.3.0`. Prose that describes the past on purpose is exempted by name in
  `HISTORICAL`, and `DOCKER-AUDIT.md` is excluded entirely, being a record of what was fixed.

- **`docs/check-config-table.py` also resolves the Java badge** against `<java.version>` in
  `pom.xml`. A shields.io badge is static — the version is hand-written text in the URL path,
  derived from nothing — so it drifts exactly as quietly as the base-image line the script was
  written for. Both halves are checked, the alt text and the URL, since they are two copies of
  one number and either can be edited alone. The Kafka badge is deliberately left out:
  `kafka.version` is `4.3.1` where the badge reads `4.3_KRaft`, so checking it would need a
  fuzzy-match rule, and a check that blesses two different values teaches nothing.

## [1.7.2] — 2026-08-17

### Added

- **Contextual KPI suggestions on the Metrics page** (`POST /api/metrics/suggestions`). The page knew
  nothing about the cluster it measures: its quick-start cards posed a `COUNT(*)` on the first table
  found, identical everywhere. Proposals are now derived from what has actually been observed — the
  cluster audit (flow hops it timed, throughput drops, duplicates, the busiest topics, consumer
  findings) and Stream Flow traces kept by the browser (per-hop latency, end-to-end completeness).
  Every card names the run and the measurement it rests on, thresholds are multiples of something
  measured and say which, and nothing is created: a card opens the editor pre-filled for a preview
  and an explicit save. With no audit and no trace the panel says nothing has been measured yet and
  links to the two pages that change that, rather than concluding the cluster needs no KPI.

- **`CONSUMER_TIME_LAG` metric template — a consumer group's backlog in time rather than in
  records.** The same 4 000 messages are four seconds of traffic on one topic and four days on
  another; only the second is actionable. The value is the age of the oldest message the group has
  not read, taken from committed offsets and record timestamps — the one template that runs no SQL,
  since neither number is in a payload. Bounded to 64 partitions and an 8 s budget, and a partition
  whose record could not be read is reported as unknown, never as zero: zero means "caught up", and
  a gauge saying so while nothing could be read silences the alert it exists to raise.

- **A Metrics screenshot, and the harness that makes it reproducible.** `docs/img/metrics.png` is
  generated like the other six, over fixtures shaped exactly as `MetricSuggestionService` produces
  them. The capture now pins the browser clock to the fixtures' instant: the README claimed a
  fixed instant was enough for a re-run to produce the same image, but every relative reading
  compared it to the real clock, so the screens aged daily and the Metrics shot grew an amber
  "62-day-old audit" banner that says nothing about the product.

- **Lineage and Process Mining feed the KPI suggestions too.** A running `INSERT INTO` job
  *declares* a pipeline edge, so it yields a gap KPI on a pair nobody had to infer — a job reading
  several sources is refused, with the reason stated, since two inputs against one output have no
  ratio worth a threshold. A validated Process Mining field mapping names each topic's real
  correlation key, which now beats the schema guess and the `id` convention on every card that
  needs one (each says which of the three it used), and its status field becomes a KPI grouping by
  status — one Prometheus series per value, no threshold, because which status matters is the one
  thing the application cannot know for you. The field-mapping cache moved out of the controller
  into a bounded `FieldMappingStore`: nothing ever evicted an entry, and the mapping was reachable
  from nowhere else.

- **The backlog in time, where the question is asked.** The Topic Explorer's Consumers tab gets a
  per-group "how long has it been waiting?" button (`GET /api/topic/{name}/time-lag?group=`), on a
  button rather than on load because it reads a record per lagging partition where the rest of the
  panel reads metadata. `explorer.lag-metrics-time` (off by default) exports the same measurement
  as `kafka_consumer_group_lag_seconds` for the watched topics — removed rather than frozen when a
  refresh cannot measure it, since an age that stops being measured gets more wrong every minute,
  unlike a count.

- **The audit dates a stalled backlog.** A STALLED finding now carries the age of the oldest
  waiting message beside its record count — the one case worth a costlier measurement, budgeted
  per run and stated in a scope note. A measurement that fails leaves the finding unchanged.

- **The demo cluster seeds consumer groups.** `setup-demo.sh` created none, so a fresh demo had
  nothing to show in the Consumers tab, no consumer finding in the audit, no delay KPI proposed
  and nothing for the lag gauges to export. Two groups on `demo.orders.1.received`: one caught up,
  one that read four records and left.

- **Stream Flow traces are kept as observations** (`kse:flow-chains`), not only as criteria: a
  completed trace records the chain it found — topics in first-sighting order, per-hop latency — so
  the Metrics page can derive KPIs from the path a key really took. Versioned envelope, seven-day
  expiry, five entries de-duplicated on the route.

### Fixed

- **A template metric took the whole Metrics page down.** Its `sql` is `null` by construction —
  the parameters are the query — and `MetricCard` called `metric.sql.replace(…)` on it, so the
  page rendered its error boundary instead of the metric. The type said `string`, which it had
  never been. Found by the screenshot harness, pinned by the page's first component test.

## [1.7.1] — 2026-08-16

### Added

- `CHANGELOG.md` (this file), `SUPPORT.md`, `.github/CODEOWNERS`, `.github/ISSUE_TEMPLATE/config.yml`,
  `.editorconfig` and `.gitattributes`.

- **CodeQL static analysis** (`.github/workflows/codeql.yml`) over Java and TypeScript, on push,
  pull request and weekly. Nothing analysed the source before: the Trivy scan in `ci.yml` reads
  the runtime image's packages, never a line of code.

- **Dependency review and secret scanning** (`.github/workflows/security.yml`): new dependencies
  are checked against advisories and against licences incompatible with AGPL on every pull
  request, and TruffleHog scans the full history for live credentials.

- **Signed releases.** The JAR now carries a Sigstore build-provenance attestation, verifiable
  with `gh attestation verify <jar> --repo devdownin/Kafkaexplorer`. It previously had only a
  checksum published on the same page as the file it describes — which answers "did this arrive
  intact", never "did this come from here". Keyless, so there is no key to store or rotate.
  `SECURITY.md` documents verification for the JAR and the image alike.

- **OpenSSF Scorecard** (`.github/workflows/scorecard.yml`), weekly and on branch-protection
  changes, publishing to the Security tab and to the public OpenSSF API — the badge is in both
  READMEs. It grades the properties no build ever fails on: whether releases are signed, whether
  actions are pinned, whether branch protection exists.

### Changed

- **Every GitHub Action is pinned to a commit SHA** rather than a mutable tag, with the version
  kept in a trailing comment. Dependabot continues to bump them.

- `SECURITY.md` now states a supported-version policy that matches reality — it claimed `0.0.1`
  was the supported release, eleven releases after that stopped being true — adds private
  advisory reporting, and documents that the application ships with no authentication.

- `CONTRIBUTING.md` documents the real gate. It told contributors to run `mvn test`, which runs
  neither ESLint nor Vitest, so a contributor could be green locally and red in CI.

- **`docs/check-doc-paths.py`** resolves every repository path that `CLAUDE.md` and
  `CONTRIBUTING.md` name in prose. `check-links.py` only ever saw markdown *links*, and these two
  files refer to the codebase in backticks — so three references rotted unnoticed.

- **The API contract check covers more of the surface**: 9 hand-written interfaces became 20
  records verified against `domain/*.java` — `TopicSearchResponse`, `QueryInitResponse`,
  `MetricConfig`, then the whole `AuditReport` family (`TopicAudit`, `TopicIssue`, `FlowAudit`,
  `StepInfo`, `HealthStatus`, `AuditStatus`). `AuditReport.globalStats` is typed
  `Record<string, unknown>`, which is what the Java record promises; the page's much richer
  reading of those keys is a convention written by `AuditService`, not a contract, so it is
  narrowed explicitly in one commented line of `Audit.tsx` rather than asserted in the shared
  type. `check-api-types.py` also read only the first record per file, which made a nested one
  (`FlowAudit.StepInfo`) invisible and reported the correct declaration as an error. The anonymous response shapes declared at call sites — the exact pattern
  that killed the Compare page — now live in `api/types.ts`, and three literal duplicates under
  other names (`SchemaInfo`, and local copies of `TopicSearchResponse` and `MetricConfig`) are
  aliases or imports, so there is one shape per endpoint. `check-api-types.py` now accepts a
  string-literal union where Java declares `String`: widening the frontend to `string` to satisfy
  the script would have deleted real type safety in the name of a check that exists to provide it.

### Fixed

- **Three dead references in `CLAUDE.md`.** `AUDIT.md` and `CONSUMER-GROUPS-AUDIT.md` were
  described as documents to read before refactoring, and `deploy/kraft-platform/` was cited in a
  rule about `container_name`; all three had been deleted from the tree, two of them months
  earlier. The findings they carried are kept in prose, now with the commit that removed each
  report so the reasoning is still reachable.

- `pom.xml` carried template placeholders: `<url>` and all three `<scm>` entries pointed at
  `github.com/yourusername/kafka-sql-explorer`.

- The SPDX licence header the project mandates was missing from 18 Java test files and from all
  113 frontend sources, which ship inside the AGPL-licensed jar and image.

- `package.json` declared no `license`, `description`, `repository` or `author`.

## [1.7.0] — 2026-08-14

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.7.0).

## [1.6.3] — 2026-08-13

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.6.3).

## [1.6.2] — 2026-08-13

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.6.2).

## [1.6.1] — 2026-08-12

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.6.1).

## [1.6.0] — 2026-08-12

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.6.0).

## [1.5.2] — 2026-08-10

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.5.2).

## [1.5.1] — 2026-08-10

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.5.1).

## [1.5.0] — 2026-08-09

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.5.0).

## [1.4.0] — 2026-08-09

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.4.0).

Note for the record: this tag published **no container image**. An expired Docker Hub token
failed the publish job before anything was built, taking the GitHub Container Registry push
down with it even though that registry was reachable and authenticated. `release.yml` now
treats Docker Hub as strictly optional — a refused login degrades the release to GHCR alone
and emits a warning.

## [1.3.0] — 2026-08-09

See [the release notes](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.3.0).

---

## Earlier releases

These predate both this file and the tag-naming policy that `release.yml`'s `guard` job now
enforces. The drift is visible in the names themselves — `0.0.1` and `0.0.2` carry no `v`,
`v1.1` is not semver, and a `V1.3` was once pushed in uppercase and silently matched no
workflow trigger at all, since tag filters are case-sensitive. Tags are now validated before
a release builds anything.

| Tag | Date | Notes |
| --- | --- | --- |
| [`v1.1`](https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.1) | 2026-03-23 | "release 1" — two-component tag, so no versioned image tag was published |
| [`v0.0.3`](https://github.com/devdownin/Kafkaexplorer/releases/tag/v0.0.3) | 2026-03-23 | |
| [`0.0.2`](https://github.com/devdownin/Kafkaexplorer/releases/tag/0.0.2) | 2026-03-12 | Audit services and demo scripts |
| [`0.0.1`](https://github.com/devdownin/Kafkaexplorer/releases/tag/0.0.1) | 2026-03-10 | Initial pre-release |

[Unreleased]: https://github.com/devdownin/Kafkaexplorer/compare/v2.34.1...HEAD
[2.34.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.33.1...v2.34.1
[2.33.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.32.0...v2.33.1
[2.32.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.31.0...v2.32.0
[2.31.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.30.0...v2.31.0
[2.30.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.26.0...v2.30.0
[2.26.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.25.0...v2.26.0
[2.25.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.24.0...v2.25.0
[2.24.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.23.0...v2.24.0
[2.23.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.22.0...v2.23.0
[2.22.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.21.1...v2.22.0
[2.21.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.20.1...v2.21.1
[2.20.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.16.0...v2.20.1
[2.16.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.15.0...v2.16.0
[2.15.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.14.0...v2.15.0
[2.14.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.13.0...v2.14.0
[2.13.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.12.0...v2.13.0
[2.12.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.11.1...v2.12.0
[2.11.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.11.0...v2.11.1
[2.11.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.10.2...v2.11.0
[2.10.2]: https://github.com/devdownin/Kafkaexplorer/compare/v2.10.1...v2.10.2
[2.10.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.10.0...v2.10.1
[2.10.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.9.6...v2.10.0
[2.9.6]: https://github.com/devdownin/Kafkaexplorer/compare/v2.9.5...v2.9.6
[2.9.5]: https://github.com/devdownin/Kafkaexplorer/compare/v2.9.4...v2.9.5
[2.9.4]: https://github.com/devdownin/Kafkaexplorer/compare/v2.9.3...v2.9.4
[2.9.3]: https://github.com/devdownin/Kafkaexplorer/compare/v2.9.2...v2.9.3
[2.9.2]: https://github.com/devdownin/Kafkaexplorer/compare/v2.9.1...v2.9.2
[2.9.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.9.0...v2.9.1
[2.9.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.8.3...v2.9.0
[2.8.3]: https://github.com/devdownin/Kafkaexplorer/compare/v2.8.2...v2.8.3
[2.8.2]: https://github.com/devdownin/Kafkaexplorer/compare/v2.8.1...v2.8.2
[2.8.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.7.0...v2.8.1
[2.7.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.5.0...v2.7.0
[2.5.0]: https://github.com/devdownin/Kafkaexplorer/compare/v0.3.0...v2.5.0
[0.3.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.4.1...v0.3.0
[2.4.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.3.4...v2.4.1
[2.3.4]: https://github.com/devdownin/Kafkaexplorer/compare/v2.3.3...v2.3.4
[2.3.3]: https://github.com/devdownin/Kafkaexplorer/compare/v2.3.2...v2.3.3
[2.3.2]: https://github.com/devdownin/Kafkaexplorer/compare/v2.3.1...v2.3.2
[2.3.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.3.0...v2.3.1
[2.3.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.2.5...v2.3.0
[2.2.5]: https://github.com/devdownin/Kafkaexplorer/compare/v2.2.4...v2.2.5
[2.2.4]: https://github.com/devdownin/Kafkaexplorer/compare/v2.2.3...v2.2.4
[2.2.3]: https://github.com/devdownin/Kafkaexplorer/compare/v2.2.2...v2.2.3
[2.2.2]: https://github.com/devdownin/Kafkaexplorer/compare/v2.2.1...v2.2.2
[2.2.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.1.4...v2.2.1
[2.1.4]: https://github.com/devdownin/Kafkaexplorer/compare/v2.1.3...v2.1.4
[2.1.3]: https://github.com/devdownin/Kafkaexplorer/compare/v2.1.1...v2.1.3
[2.1.1]: https://github.com/devdownin/Kafkaexplorer/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/devdownin/Kafkaexplorer/compare/v2.0.4...v2.1.0
[2.0.4]: https://github.com/devdownin/Kafkaexplorer/compare/v2.0.3...v2.0.4
[2.0.3]: https://github.com/devdownin/Kafkaexplorer/compare/v2.0.2...v2.0.3
[2.0.2]: https://github.com/devdownin/Kafkaexplorer/compare/v2.0.0...v2.0.2
[2.0.0]: https://github.com/devdownin/Kafkaexplorer/compare/v1.10.2...v2.0.0
[1.10.2]: https://github.com/devdownin/Kafkaexplorer/compare/v1.10.1...v1.10.2
[1.10.1]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.13...v1.10.1
[1.9.13]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.12...v1.9.13
[1.9.12]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.11...v1.9.12
[1.9.11]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.10...v1.9.11
[1.9.10]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.9...v1.9.10
[1.9.9]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.8...v1.9.9
[1.9.8]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.7...v1.9.8
[1.9.7]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.6...v1.9.7
[1.9.6]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.5...v1.9.6
[1.9.5]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.4...v1.9.5
[1.9.4]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.3...v1.9.4
[1.9.3]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.2...v1.9.3
[1.9.2]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.1...v1.9.2
[1.9.1]: https://github.com/devdownin/Kafkaexplorer/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.13...v1.9.0
[1.8.13]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.12...v1.8.13
[1.8.12]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.11...v1.8.12
[1.8.11]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.10...v1.8.11
[1.8.10]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.9...v1.8.10
[1.8.9]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.8...v1.8.9
[1.8.8]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.7...v1.8.8
[1.8.7]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.6...v1.8.7
[1.8.6]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.5...v1.8.6
[1.8.5]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.4...v1.8.5
[1.8.4]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.3...v1.8.4
[1.8.3]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.2...v1.8.3
[1.8.2]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.1...v1.8.2
[1.8.1]: https://github.com/devdownin/Kafkaexplorer/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/devdownin/Kafkaexplorer/compare/v1.7.4...v1.8.0
[1.7.4]: https://github.com/devdownin/Kafkaexplorer/compare/v1.7.3...v1.7.4
[1.7.3]: https://github.com/devdownin/Kafkaexplorer/compare/v1.7.2...v1.7.3
[1.7.2]: https://github.com/devdownin/Kafkaexplorer/compare/v1.7.1...v1.7.2
[1.7.1]: https://github.com/devdownin/Kafkaexplorer/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/devdownin/Kafkaexplorer/compare/v1.6.3...v1.7.0
[1.6.3]: https://github.com/devdownin/Kafkaexplorer/compare/v1.6.2...v1.6.3
[1.6.2]: https://github.com/devdownin/Kafkaexplorer/compare/v1.6.1...v1.6.2
[1.6.1]: https://github.com/devdownin/Kafkaexplorer/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/devdownin/Kafkaexplorer/compare/v1.5.2...v1.6.0
[1.5.2]: https://github.com/devdownin/Kafkaexplorer/compare/v1.5.1...v1.5.2
[1.5.1]: https://github.com/devdownin/Kafkaexplorer/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/devdownin/Kafkaexplorer/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/devdownin/Kafkaexplorer/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/devdownin/Kafkaexplorer/releases/tag/v1.3.0
