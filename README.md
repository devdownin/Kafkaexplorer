<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/brand/explorer-dark.svg">
  <img src="docs/img/brand/explorer.svg" alt="" width="96">
</picture>

# Argos Explorer

### See your Kafka. Query it like a database. Audit it with AI.

[![CI](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml/badge.svg)](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/devdownin/Kafkaexplorer/badge)](https://scorecard.dev/viewer/?uri=github.com/devdownin/Kafkaexplorer)
[![Docker Hub](https://img.shields.io/docker/pulls/compagnonsdudev/kafkaexplorer?logo=docker&logoColor=white&label=docker%20pulls)](https://hub.docker.com/r/compagnonsdudev/kafkaexplorer)
[![GHCR](https://img.shields.io/badge/ghcr.io-kafkaexplorer-2496ED?logo=github&logoColor=white)](https://github.com/devdownin/Kafkaexplorer/pkgs/container/kafkaexplorer)
[![Java 21](https://img.shields.io/badge/Java-21-orange)](pom.xml)
[![Kafka 4.4](https://img.shields.io/badge/Kafka-4.4_KRaft-231F20?logo=apachekafka)](https://kafka.apache.org/)
[![Flink 2.4](https://img.shields.io/badge/Flink-2.4-E6526F?logo=apacheflink&logoColor=white)](https://flink.apache.org/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Website](https://devdownin.github.io/Kafkaexplorer/) · [Feature Tour](docs/FEATURES.md) · [Strata 3D](docs/STRATA-3D.md) · [Quick Start](#-quick-start) · [Ecosystem](#-ecosystem) · [Contributing](CONTRIBUTING.md) · [🇫🇷 Français](README.fr.md)

</div>

---

> **Argos Explorer is the new name of Kafka SQL Explorer.** It is one of the five [ARGOS](https://github.com/devdownin/Argos) applications (code `AS-EXP`). Only the displayed name changes: the `Kafkaexplorer` repository, the `kafkaexplorer` images and every `explorer.*` setting keep theirs.

**Stop squinting at console consumers.** Argos Explorer is a web app that turns any Kafka cluster into something you can *see and query*: browse topics, click on a message field, and get a runnable Flink SQL query — no DDL to write, no schema to guess, no CLI gymnastics. One JAR, one URL, zero cluster-side installation.

Built for data engineers, architects and anyone who has ever asked *"what's actually flowing through this topic?"*

![The dashboard: every topic, its message count, its state and when it last received something](docs/img/dashboard.png)

<details>
<summary>More screens — Topic Explorer, SQL Editor, Stream Flow, Data Model, Dead Letter, Audit, Cluster</summary>

**Topic Explorer** — search the whole topic and see what was actually covered.
![Topic Explorer](docs/img/topic-explorer.png)

**SQL Editor** — Monaco, scoped completion, and the engine that answered stated on the result.
![SQL Editor](docs/img/sql-editor.png)

**Stream Flow** — one record key across the cluster, with per-hop latency and a checkable evidence table.
![Stream Flow](docs/img/stream-flow.png)

**Data Model** — topics read as tables, with the relations between them deduced and graded.
![Data Model](docs/img/data-model.png)

**Dead Letter & Retry** — every failure queue, what landed in it, and what share of its source that is.
![Dead Letter & Retry](docs/img/dead-letter.png)

**Cluster Audit** — graded findings, and every run states its own scope.
![Cluster Audit](docs/img/audit.png)

**Cluster** — KRaft controller quorum, client groups, feature versions.
![Cluster](docs/img/cluster.png)

**Kafka Strata 3D** — topics as columns coloured by family, a pipeline laid out along its stages, the links its names suggest.
![Kafka Strata 3D in pipeline lanes](docs/img/strata.png)

**Topography** — the last two minutes as ridges, one per topic: height is throughput, and a ridge only leaves its slate colour when its consumers fall behind.
![Topography: throughput ridges per partition, two of them turning amber as their consumers fall behind](docs/img/topography.png)

These are generated, not photographed: `docs/screenshots/` drives the compiled SPA over canned API responses shaped like the demo dataset. See its [README](docs/screenshots/README.md) to regenerate them after a UI change.

</details>

## ✨ Highlights

- 🖱️ **Click-to-query** — click a JSON key or XML tag in a message preview and it lands in your `SELECT`/`WHERE`, with `JSON_VALUE`/XPath generated for you.
- 🧠 **Zero-config schemas** — topics are sampled, their structure inferred (JSON, XML, Avro via Schema Registry), and registered as Flink tables the first time you name them — by the topic's own name, as the cluster shows it: `SELECT * FROM "orders.v2-raw"`.
- 🗂️ **Schema Registry Explorer (optional)** — browse schema subjects, inspect historical Avro/Protobuf/JSON contracts, compare two versions, and run a real, read-only compatibility check. [Operator guide](docs/SCHEMA-REGISTRY.md).
- 📝 **A real SQL editor** — Monaco (the VS Code engine), auto-completion of topics and tables, query history, Flink SQL by default, and an explicit bounded Kafka Direct exploration mode with earliest/latest scans and scan coverage.
- 🎨 **A spatial interface, light or dark** — glass navigation floating over opaque reading planes (tables, charts and the SQL editor never blur), light by default with a persistent dark-mode switch, six accent colours and a compact density for dense screens. Contrast is held to WCAG AA, and reduced motion and reduced transparency are honoured.
- 🪐 **Kafka Strata 3D** — a read-only spatial observability cockpit with an aligned 30-minute activity lens, declared Flink lineage, per-partition focus and evidence-safe topic comparison. **Lots D/E** add local, opt-in WebGL performance diagnostics, a four-stage guided investigation, bounded offset/selected-group signals and downloadable allowlisted JSON snapshots (no record keys or payloads). Topics are coloured by **family** (with a socle shape as a second channel and a filtering legend), **Arrange → Pipeline lanes** lays each family out along its stages, an opt-in **inferred links** layer reads naming conventions, particles travel each link in proportion to measured production, and a `TOPIC_COUNT_DELTA` metric in breach turns its link red or orange. [Operator guide](docs/STRATA-3D.md).
- ⛰️ **Topography** (`/topography`) — live throughput and consumer lag over the last two minutes, one ridge per topic (or per partition), named and figured beside the scene. Colour is spent on one fact, how far behind the consumers are; whatever is in trouble is always drawn, then the busiest. Fed by a read-only SSE stream (`/api/flow-telemetry/stream`, plus a built-in **Simulator**), with replay, clickable **Hotspots** (`DLQ`, `ISR`, `REBALANCING`, lag), a table view (`T`), a fullscreen wallboard (`F`) and a 2D fallback. [Feature Tour](docs/FEATURES.md#topography--live-throughput-and-lag).
- 🕸️ **Lineage & tracing** — an interactive graph of topics → tables → live jobs, resolved by Flink's own parser; plus cross-topic message tracing by key, header, JSONPath or XPath, which streams its hops as it finds them, says exactly what it scanned, resumes where a time budget stopped it, and compares two keys side by side.
- 🗺️ **A data model you did not have to draw** — pick a set of topics and read them as tables, with the relations between them deduced from key-column names. Kafka has no foreign keys, so every edge is a claim: it carries a confidence grade, states its evidence in plain words, and opens as a ready `JOIN` — one relation or a whole subgraph.
- 🩺 **One-click cluster audit** — poison messages, duplicates, flow drop-offs and latency, computed across your whole cluster in the background.
- 🤖 **AI-powered process mining** — reconstruct business flows as flowcharts and hunt anomalies with OpenRouter (the default: one key, most hosted vendors), Claude, any local LLM (llama.cpp…), or a private [SpectraLLM](https://github.com/devdownin/SpectraLLM).
- 🔭 **Kafka 4 native** — KRaft controller quorum, KIP-848 consumer groups, share groups (KIP-932) and feature versions, visible in the UI and exported to Prometheus.
- 🔌 **An MCP server for your agent** — expose the analysis layer, not a tenth translation of the `AdminClient`: SQL over vanilla Kafka, schema inference, and answers that say what they did **not** read. Off by default, read-only when on, and read-only is enforced at registration — a mutating tool is not registered at all, so it is neither listed nor invocable.
- 🧩 **MCP Resources, prompts & Agent Skills** — bounded Kafka resource snapshots, six guided agent workflows and seven packaged skills with SHA-256 manifests, a catalogue in the MCP screen and standard MCP skill resources for incident diagnosis, forecasting, data architecture, security review, schema evolution, CI repair and releases. See the [MCP & Skills guide](docs/mcp-skills.md) and the [illustrated guide to using Skills & MCP Services](docs/mcp-guide.html) (including Argos Supervisor call graphs).
- 🎁 **A batteries-included sandbox** — 79 demo topics seeded automatically, from a 6-step order pipeline to a 60-topic supply chain, all keyed and header-stamped: an order to trace across partitions, a header-only correlation to follow, a real time series to window, duplicates and poison records for the audit to find.

## 🚀 Quick Start

One command — Kafka 4.4 (KRaft), the app, and all demo topics:

```bash
docker compose up -d
```

Then open **http://localhost:8080** and start clicking. That's it.

<details>
<summary>Other ways to run it</summary>

- **With Confluent Schema Registry** (Avro topics): `docker compose -f docker-compose.yml -f compose/schema-registry.yml up -d`
- **With a local LLM pre-wired** (llama.cpp): `docker compose -f docker-compose.yml -f compose/llama-cpp.yml up -d`
- **Everything local, fully configured** — Qwen3.5-4B on llama.cpp, TimesFM forecasts and the Timestral shadow: `bin/local-ai-stack.sh` (read the licence note at the top of `compose/local-ai.yml` first; ~16 GB of RAM)
- **With the MCP server on** (for an agent): `docker compose -f docker-compose.yml -f compose/mcp.yml up -d` — the endpoint is `http://localhost:8080/mcp`, the console is the app's own **MCP** page, and every guard is an `.env` variable. `/mcp` requires a bearer token (`EXPLORER_MCP_AUTH_TOKEN`): the overlay ships a development default that protects nothing, so export your own (`export EXPLORER_MCP_AUTH_TOKEN="$(openssl rand -hex 32)"`) for anything reachable by more than you. The overlay also turns TLS enforcement off because it is a loopback stack — everywhere else, terminate TLS and leave `explorer.mcp.require-tls` true. The rest of the application still authenticates nobody: keep `BIND_ADDR` on the loopback. Check it answers with `MCP_AUTH_TOKEN=… docker compose -f docker-compose.yml -f compose/mcp.yml --profile probe run --rm mcp-probe`.
- **With a private AI stack beside it** (SpectraLLM, images only — nothing built, no SpectraLLM checkout): `docker compose -f compose/spectra-hub.yml up -d` — Explorer on 8080, SpectraLLM UI on 8088. The first boot downloads ~4.8 GB of model weights in the background and nothing waits for it. Overlays next to it add a GPU (`.gpu.yml`), memory limits (`.limits.yml`), or have SpectraLLM index the topics themselves (`.ingest.yml`); `compose/ecosystem.yml`, with `.mcp.yml`, adds the Argos Supervisor agent on 8081 (see [Ecosystem](#-ecosystem)). For a laptop, four `.env` lines swap the 7B chat model for a 3B — see `.env.example`.
- **The same stack, but pulling the published image instead of building it**: `docker compose -f docker-compose.yml -f compose/image.yml up -d`
- **From source** (JDK 21 or newer): start Kafka with `docker compose up -d kafka`, then `./mvnw spring-boot:run`
- **Build with nothing installed but Docker** — no JDK, no Maven, no Node:
  ```bash
  docker compose -f compose/build.yml run --rm verify    # the full CI gate
  docker compose -f compose/build.yml run --rm package   # JAR into ./target
  docker compose -f compose/build.yml run --rm frontend  # ESLint + Vitest only
  ```
- **Hot-reload dev stack** (backend + Vite + Kafka, still nothing installed locally): `docker compose -f compose/dev.yml up`
- **Prebuilt image** (Docker Hub or GHCR, same image, `linux/amd64` + `linux/arm64`):
  ```bash
  docker run -p 127.0.0.1:8080:8080 -e KAFKA_BOOTSTRAP_SERVERS=your-broker:9092 compagnonsdudev/kafkaexplorer:latest
  # or: ghcr.io/devdownin/kafkaexplorer:latest
  ```
  Tags, environment variables, volumes and probes: **[docs/DOCKERHUB.md](docs/DOCKERHUB.md)** — the page published as the [Docker Hub overview](https://hub.docker.com/r/compagnonsdudev/kafkaexplorer).
- **Against your own cluster**: point `kafka.bootstrap-servers` at any Kafka 2.1+ broker (PLAIN, SSL or Confluent Cloud) — nothing to install cluster-side.

The stacks above are a base plus overlays, so several carry two `-f`. Set `COMPOSE_FILE=docker-compose.yml:compose/schema-registry.yml` in a root `.env` and a bare `docker compose up -d` means that combination — see `.env.example`.

</details>

### Forecast demo without a local build

```bash
./demo-forecast.sh             # pulls latest Explorer and Forecast images; initializes secrets and starts live metrics
./demo-forecast.sh logs demo-forecast-seed
./demo-forecast.sh down        # keep data; reset deletes volumes
```

On Windows: `.\\demo-forecast.cmd` (same `ps`, `logs`, `down` and `reset` commands).
The no-build Forecast demo pulls `compagnonsdudev/kafkaexplorer:latest` and
`ghcr.io/devdownin/kex-forecast:latest` on each online launch. To pin a
reproducible demo, set `EXPLORER_IMAGE_TAG` and/or `FORECAST_IMAGE_TAG`;
other deployment stacks keep their versioned defaults.

The launcher first checks Docker, Compose >= 2.24, ports, memory and images, then
waits until the five historical metrics and a real **READY TimesFM forecast** exist
before announcing the demo is ready. Diagnostics: `./demo-forecast.sh doctor`,
`./demo-forecast.sh verify`. After the first image pull, use
`./demo-forecast.sh --offline up` (`.\\demo-forecast.cmd -Offline up` on Windows)
to forbid further image downloads. For live Kafka incidents, try
`./demo-forecast.sh scenario overload`, `scenario incident`, `scenario recover`
and `scenario normal`. The scenario control does not modify seeded history.
No Maven, npm, local Docker image build or model-weight download is required; Docker Compose 2.24+
and image pulls are required. The stack includes Kafka, Schema Registry, MCP,
PostgreSQL, TimesFM and five continuously updated demo metrics with seeded history.
The Forecast image bundles Timestral-28M under a [restricted model license](services/timesfm/licenses/NOTICE.md);
review it even if Timestral shadow mode is disabled. See the
[forecast demo scenarios](docs/metrics-demo-scenarios.md) for defaults and walkthroughs.

### 🎬 The whole suite in one command: `demo.sh`

To try everything at once — Avro topics and Schema Registry, the MCP server, TimesFM forecasting, SpectraLLM and the Argos Supervisor agent, the Explorer and the agent on [OpenRouter](https://openrouter.ai/models):

```bash
OPENROUTER_API_KEY=sk-or-... ./demo.sh                 # build, start, wait, print the endpoints
OPENROUTER_API_KEY=sk-or-... ./demo.sh --no-spectra    # the same without SpectraLLM and its ~4.8 GB of weights
./demo-menu.sh --preset forecast --kex-pocket          # guided menu (+ Kex Pocket Android APK / ADB install)
./demo.sh down                                         # stop (reset also drops the volumes)
```

| Service | Address |
|---|---|
| Argos Explorer (UI, API, `/mcp`) | http://localhost:8080 |
| Argos Supervisor (Control Center) | http://localhost:8081 |
| SpectraLLM UI / API | http://localhost:8088 / http://localhost:8089 |
| Schema Registry | http://localhost:8085 |
| Kafka | `localhost:9092` |

Every variable has a default; an exported one or a root `.env` overrides it. The secrets (PostgreSQL, TimesFM, MCP bearer) are generated once into `.forecast-stack/.env`. Without a key the stack still starts: Process Mining answers its counted half and the agent starts `DEGRADED`. The first run builds the Explorer and downloads the TimesFM checkpoint — `DEMO_PUBLISHED_IMAGE=true` pulls the release instead. Also `ps`, `logs [service]`, `probe` (both MCP servers) and `reset`.

Use `demo-menu.sh` (`demo-menu.cmd` on Windows) for an interactive launcher; when a sibling [Kex Pocket](https://github.com/devdownin/kex-pocket) checkout is present (`KEX_POCKET_DIR`, default `../kex-pocket`), `--kex-pocket` (`-KexPocket`) builds its Android 15+ APK (`prod` wired to Argos Supervisor on 8081 via `adb reverse`, or `mock` without the agent) and installs/launches it via ADB when a device or emulator is connected.

#### 🪟 On Windows 11

`demo.cmd` runs the PowerShell twin, `demo.ps1`, with Docker Desktop (WSL 2 backend) as the only prerequisite — no Git Bash, no openssl, no curl. From PowerShell or a `cmd` prompt at the repository root:

```powershell
$env:OPENROUTER_API_KEY = 'sk-or-...'
.\demo.cmd                       # build, start, wait, print the endpoints
.\demo.cmd -NoSpectra            # without SpectraLLM
.\demo-menu.cmd -Preset forecast -KexPocket  # guided menu (+ Kex Pocket Android APK / ADB)
.\demo.cmd logs explorer         # also: ps, probe, down, reset
```

- `demo.cmd` exists only to pass `-ExecutionPolicy Bypass` to that one PowerShell process, since Windows 11 refuses unsigned scripts by default; nothing on the machine is reconfigured.
- Same services, ports, defaults and precedence as `demo.sh`; both share `.forecast-stack/.env`, so either can start a stack the other prepared.
- Docker Desktop gives WSL 2 half the machine's memory by default, and TimesFM alone is capped at 8 GB: on a 16 GB PC, raise `memory=` under `[wsl2]` in `%UserProfile%\.wslconfig`, or use `-NoSpectra`.

## 🧭 Take the tour

| You want to… | Head to… |
|---|---|
| Browse topics, partitions, sizes and sample messages | **Dashboard** & **Topic Explorer** |
| Browse topics by naming hierarchy | **Explore → Topic hierarchy** — choose `.`, `-` or `_`; navigate with arrow keys, inspect excluded names and their reasons, and resume your view after opening a topic |
| Write and run SQL against topics | **SQL Editor** — or just click fields and let it write itself |
| Compare two topics side by side, diff by ID | **Compare** |
| Follow one message across a whole pipeline | **Stream Flow** |
| Visualize topics → tables → running jobs | **Lineage** |
| Read a set of topics as an entity-relation diagram | **Data Model** — relations deduced, graded, and openable as SQL |
| Turn SQL into Prometheus metrics with live charts | **Metrics** |
| Get KPIs proposed from what your cluster was observed doing | **Metrics** — suggested from the audit and traced flows |
| See what is piling up in your DLQ, DLT and retry topics | **Dead Letter** — arrivals, and the share of the source that represents |
| Health-check the entire cluster in one click | **Audit** |
| Inspect brokers, KRaft quorum, client groups, feature flags | **Cluster** |
| Let an LLM reconstruct and audit your business flows | **Process Mining** |

The hierarchy is inferred from topic names only; it does not describe dependencies or message flow. Names with mixed separators, empty levels or no separator stay in the Dashboard list. Detailed guide: [English](docs/TOPIC-HIERARCHY.md) · [Français](docs/TOPIC-HIERARCHY.fr.md).

Every feature in detail: **[docs/FEATURES.md](docs/FEATURES.md)** · Ready-to-run SQL: **[docs/QUERY-EXAMPLES.md](docs/QUERY-EXAMPLES.md)**

## 🤖 Bring your own AI

Process Mining works with the LLM you already have — **OpenRouter** (the default: one key in front of most hosted vendors, so `OPENROUTER_API_KEY=sk-or-v1-…` is the whole setup), **Anthropic Claude**, anything speaking the OpenAI API (**llama.cpp**, vLLM, LM Studio…), or a fully private, RAG-enabled **SpectraLLM**. Provider, model and connectivity test are all configurable live from the UI — and on OpenRouter the model is picked from a list of those that fit, cheapest first, then tried without saving it.

The default is a *hosted* endpoint, so the message digests it builds leave your machine. llama.cpp and SpectraLLM keep every byte on your own network, and the Settings page says which of the two you are on — read off the address actually configured, not off the provider's name.

→ **[LLM provider guide](docs/LLM-PROVIDERS.md)**

## 🛠️ Under the hood

A single Spring Boot 4.2 JAR embedding Apache Flink 2.4 as the SQL engine, with a React 19 + Tailwind frontend. Kafka clients 4.3 (compatible with brokers 2.1+), Avro via Confluent Schema Registry, Prometheus metrics on `/actuator/prometheus`. SQL is whitelisted (`SELECT` / `EXPLAIN` / `CREATE TABLE` only), XML parsing is XXE-hardened, and credentials are redacted from any DDL shown in the UI.

An optional in-process MCP server (Spring AI 2.1, speaking both MCP 2025-11-25 and 2026-07-28 on `/mcp`) exposes the same services to an LLM agent — same caches, same budgets, no second Kafka client — behind a KIP-1318-shaped guard: resource scope applied to SQL as well as to topic names, per-tool allow/deny enforced by absence from `tools/list`, a rate limit, approval tokens, DLP on everything that leaves, and an append-only call trail. Off unless `explorer.mcp.enabled=true`, read-only when on, and behind a bearer token over TLS once it is. See **[SPEC-MCP.md](SPEC-MCP.md)**.

Operational review tools add `kex_topic_configuration` (effective topic settings and replica/ISR counts), `kex_topic_policy_review` (operator-defined rules per environment), `kex_consumer_lag_trend` (two complete offset/commit snapshots, with producer and consumer rates), and `kex_dlq_review` (DLQ retention, bounded header checks and explicitly declared source/retry/replay links). `kex_list_topics` leaves dead-letter queues out unless `includeDeadLetters=true` and names them in a `DEAD_LETTERS_EXCLUDED` warning, so an excluded DLQ never reads as a missing topic. Set `explorer.mcp.lag-history-directory` to the same writable volume on every instance to retain the lag baseline across instances and restarts (48-hour validity by default, configurable); the filesystem must support cross-process locks. Without it, the baseline stays in this server process for up to 30 minutes. Missing broker data is reported as unmeasured, and the DLQ review does not reprocess records. Configuration examples are in [`docs/DOCKERHUB-OPERATIONS.md`](docs/DOCKERHUB-OPERATIONS.md) and `application.yml`.

Business-impact tools add `kex_catch_up_estimate` (will a group absorb its backlog, and when, at the current rates), `kex_pending_business_keys` (how many distinct business keys wait in the unconsumed range — a minimum when the range exceeds the read budget) and `kex_consumer_progress` (did committed offsets advance since an action, partition by partition). Their rates and progress come from a short history of complete offset readings kept by this server (in the same `lag-history-directory` when set): a first call answers "not measured" with that reason, never zero. `kex_cluster_health` (offline, under-replicated and below-min-ISR partitions, brokers against `explorer.mcp.brokers-expected`) and `kex_recent_changes` (configuration, partition, offset-reset and membership changes between two readings of this server) complete the diagnosis, with `kex_deployment_events` (the deployments your CI/CD publishes to the topic named in `explorer.mcp.deployments.topic`; without it the answer is `NOT_CONFIGURED`, never an empty list). `kex_dlq_replay`, the first write tool, is registered only with `explorer.mcp.readonly=false`: it republishes a bounded DLQ range to the source declared in `dlq-routes`, simulation first, then a real run bound to that simulation's digest and an idempotency key.

Architecture deep-dive: **[docs/architecture.md](docs/architecture.md)**

**Forecast from a metric card**: press **Forecast** and the forecast is created from the metric's
recorded history, drawn as the continuation of its curve. The card says when one of the metric's
thresholds is predicted, how reliable the forecast has been and when the next one is due. Nothing is
sent; the same reading is the Prometheus series `explorer_forecast_threshold_eta_seconds`, which you
can alert on. `./demo.sh --forecast` runs it end to end with nothing to configure.

The **Metrics Forecast** panel includes preparation diagnostics, a candidate catalogue, a reviewed
configuration assistant, live history progress and a result summary. Run `bin/forecast-stack.sh`
to start the complete local Argos Explorer, PostgreSQL and TimesFM stack with persistent storage and
generated credentials. See the **[guided setup](docs/forecasts.md)** for approval and restart steps.
The companion agent is **[Argos Supervisor](https://github.com/devdownin/Kex-anHarness)**
(formerly Kex); its [forecast guide](https://github.com/devdownin/Kex-anHarness/blob/main/docs/TIMESFM.md)
covers the agent’s Forecasts page and MCP diagnostics.

Preparing TimesFM: an optional PostgreSQL journal now captures selected metrics as timestamped,
versioned observations. An internal preparation layer reconstructs regular contexts, marks short
gauge imputations, and rejects counter resets or inadmissible history. See **[history configuration
and limitations](docs/notes/timesfm-history.md)**.

The CPU-only TimesFM service is available through the opt-in `compose/timesfm.yml` overlay.
The production pilot and its six read-only MCP tools are enabled by default; without approved
series the catalogue is empty and no database or model calls run. With history, inference and
approved series configured, the pilot schedules those series, persists forecasts
and operator activation in PostgreSQL, compares realised errors with four baselines, and exposes
history, quantiles and quality in Metrics Forecast. Default mode is `SHADOW`; activation requires
operator confirmation and measured quality. Five scoped MCP tools read existing results without
starting inference or sending alerts. See **[the integration plan and acceptance criteria](timesfm.md)**
and **[deployment configuration](docs/notes/timesfm-pilot.md)**. Real CPU measurements are recorded
in the plan; the overlay's 4 CPU / 8 GiB reservation remains conservative.

## 🏗️ Build and Development

There are several ways to build and work on the project depending on your needs.

### 1. Docker Production Build (Recommended)
The project uses an optimized multi-stage Docker build that separates frontend and backend compilation for better caching, then packages everything into a lightweight JRE image:
```bash
docker build -t kafka-sql-explorer:latest .
```

### 2. Development Environment (Hot-Reload)
To develop with live-reloading (Hot Module Replacement for the Vite frontend and class reloading for the Spring Boot backend):
```bash
docker compose -f compose/dev.yml up --build
```
- The **frontend** is available at `http://localhost:5173`
- The **backend** API runs on `http://localhost:8080` (automatically proxied by the frontend)

### 3. Standard Local Build
If you prefer to compile the entire project locally without Docker, Maven handles everything via a default-activated profile (downloading Node.js, building the React app, and packaging the Spring Boot executable):
```bash
./mvnw clean package
```

## 🧭 The Argos suite

Argos Explorer is one of the six applications of the [Argos suite](https://devdownin.github.io/Argos/), whose goal is to check that what runs in production is what the architecture said would run. Each application also works on its own. See the [project overview (French)](https://github.com/devdownin/Argos/blob/main/argos.md).

| Application | Code | Role in the suite | Links |
|---|---|---|---|
| Argos Portal | `AS-PTL` | **Entry point.** Presents the suite, hosts shared contracts and starts it as one stack | [website](https://devdownin.github.io/Argos/) · [repository](https://github.com/devdownin/Argos) |
| **Argos Explorer** *(this one)* | `AS-EXP` | **Observation.** Explores Kafka, measures flows and serves them to agents, read-only | [website](https://devdownin.github.io/Kafkaexplorer/) · [repository](https://github.com/devdownin/Kafkaexplorer) |
| Argos Supervisor | `AS-SUP` | **Supervision.** Turns the design into the monitoring it needs, and acts under human approval | [website](https://devdownin.github.io/Kex-anHarness/) · [repository](https://github.com/devdownin/Kex-anHarness) |
| Argos Architect | `AS-ARC` | **Design.** Documents and audits the architecture from the code, and exports the supervision manifest | [website](https://devdownin.github.io/myarchitect/) · [repository](https://github.com/devdownin/myarchitect) |
| Argos RAG | `AS-RAG` | **Knowledge.** 100% local cited RAG, fine-tuning to GGUF, read-only MCP & governed OpenAI gateway | [website](https://devdownin.github.io/SpectraLLM/) · [repository](https://github.com/devdownin/SpectraLLM) |
| Argos Pocket | `AS-PKT` | **Mobile SRE cockpit.** Native Android 15+ client for Argos Supervisor (REST & A2A v1.0) | [website](https://devdownin.github.io/kex-pocket/) · [repository](https://github.com/devdownin/kex-pocket) |

<!-- ecosystem:start -->
## 🧩 Ecosystem

Three open-source projects, published under the same Docker Hub namespace, each usable on its own and wired to the others through MCP:

| Project | What it does | Image | License |
|---|---|---|---|
| **Argos Explorer** *(this project)* | Explore Kafka, query it in Flink SQL, audit it with AI — and serve it to agents as a read-only MCP server | [`compagnonsdudev/kafkaexplorer`](https://hub.docker.com/r/compagnonsdudev/kafkaexplorer) | AGPL-3.0-or-later |
| [Argos RAG](https://github.com/devdownin/SpectraLLM) | Turn your documents into a private, fine-tuned AI — local RAG, fine-tuning, and an MCP server over the corpus | [`compagnonsdudev/spectrallm`](https://hub.docker.com/r/compagnonsdudev/spectrallm) | AGPL-3.0-or-later |
| [Argos Supervisor](https://github.com/devdownin/Kex-anHarness) | A governed AI agent that works through MCP tools — supervision, human approvals, audit trail | [`compagnonsdudev/kex-agent-ai`](https://hub.docker.com/r/compagnonsdudev/kex-agent-ai) | GPL-3.0-or-later |

How they fit: Argos Supervisor reads Kafka through Argos Explorer's MCP server and searches documents through Argos RAG's; Argos Explorer can use Argos RAG as its private LLM provider.

**All three together**, from published images — nothing is built:

```bash
git clone https://github.com/devdownin/Kafkaexplorer.git && cd Kafkaexplorer
docker compose -f compose/spectra-hub.yml -f compose/spectra-hub.mcp.yml \
  -f compose/ecosystem.yml up -d
```

Ports, one plan for the three: **8080** Argos Explorer · **8081** Argos Supervisor · **8088** / **8089** Argos RAG UI / API · **9092** Kafka. Argos RAG's own stack keeps 80 / 8080 when it runs alone; `SPECTRA_UI_PORT=8088 SPECTRA_API_PORT=8089` puts it beside the other two.
<!-- ecosystem:end -->

## 🤝 Contributing

Contributions are welcome — the codebase is deliberately heavily commented to double as a learning resource for Flink SQL + Spring Boot integration.

Run **`mvn verify`** before opening a pull request: it is the complete gate — Java tests, ESLint and Vitest — and it is exactly what CI runs. `mvn test` is the fast backend-only loop and does *not* run the frontend checks.

- Read the **[Contributing Guide](CONTRIBUTING.md)** to get started
- Be excellent to each other: **[Code of Conduct](CODE_OF_CONDUCT.md)**
- Need help or have a question? **[Support](SUPPORT.md)**
- What changed between releases: **[Changelog](CHANGELOG.md)**
- Found a vulnerability? Follow the **[Security Policy](SECURITY.md)**

## 📄 License

[AGPL v3](LICENSE) — free to use, study, share and improve.

---

### Enterprise MCP authentication (opt-in)

`explorer.mcp.auth-mode=oauth2` makes `/mcp` an OAuth 2.1 resource server configured by one block,
`explorer.mcp.oauth.*`: signed JWT access tokens are checked for signature (keys from `jwk-set-uri`, or
discovered from the issuer), issuer, expiry, RFC 8707 audience (the `resource-uri` by default) and the
`mcp.read` / `mcp.admin` / `mcp.audit` scopes, with RFC 9728 metadata and spec challenges; an unreachable
identity provider answers 503. OAuth mode is **read-only** (`readonly=false` is refused at startup), so
`kex_dlq_replay` stays on the static token; MCP Tasks are not available. Coming from `explorer.mcp.oauth2.*`:
those keys still work but are deprecated, and `resource-uri` is now required.
See [Enterprise MCP authentication](docs/mcp-enterprise-auth.md).
