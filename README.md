<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/brand/explorer-dark.svg">
  <img src="docs/img/brand/explorer.svg" alt="Argos Explorer" width="96">
</picture>

# ARGOS Explorer (`AS-EXP`)

### Explore. Investigate. Understand.

**See your Kafka. Query it like a database. Trace every message. Audit it with AI.**

[![CI](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml/badge.svg)](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-008BF8.svg)](LICENSE)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/devdownin/Kafkaexplorer/badge)](https://scorecard.dev/viewer/?uri=github.com/devdownin/Kafkaexplorer)
[![Docker Hub](https://img.shields.io/docker/pulls/compagnonsdudev/kafkaexplorer?logo=docker&logoColor=white&label=docker%20pulls)](https://hub.docker.com/r/compagnonsdudev/kafkaexplorer)
[![GHCR](https://img.shields.io/badge/ghcr.io-kafkaexplorer-2496ED?logo=github&logoColor=white)](https://github.com/devdownin/Kafkaexplorer/pkgs/container/kafkaexplorer)
[![Java 21](https://img.shields.io/badge/Java-21-orange)](pom.xml)
[![Kafka 4.4](https://img.shields.io/badge/Kafka-4.4_KRaft-231F20?logo=apachekafka)](https://kafka.apache.org/)
[![Flink 2.4](https://img.shields.io/badge/Flink-2.4-E6526F?logo=apacheflink&logoColor=white)](https://flink.apache.org/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Website](https://devdownin.github.io/Kafkaexplorer/) · [Product Overview](#product-overview) · [Key Capabilities](#key-capabilities) · [ARGOS Ecosystem](#argos-ecosystem) · [Screenshots](#screenshots--demonstrations) · [Quick Start](#quick-start) · [Roadmap](#roadmap) · [Documentation](#documentation) · [Français](README.fr.md)

</div>

---

> **Argos Explorer** (code `AS-EXP`) is the product name of **Kafka SQL Explorer** within the [ARGOS suite](#argos-ecosystem). Only the display name changes: the `Kafkaexplorer` repository, the `compagnonsdudev/kafkaexplorer` and `ghcr.io/devdownin/kafkaexplorer` images, and every `explorer.*` setting keep their technical identifiers.

---

## Product Overview

**ARGOS Explorer (`AS-EXP`)** is the **exploration, investigation, and operational observation** application of the **ARGOS** suite. It turns any Apache Kafka cluster into something engineering, architecture, and SRE teams can **see, query in Flink SQL, trace across topics, model, forecast, and expose safely to AI agents** — with one JAR, one URL, and zero cluster-side installation.

Built for data engineers, architects, SREs, and anyone who has ever asked *"what is actually flowing through this topic, and where did this order get stuck?"*, Argos Explorer pairs **deterministic Kafka & Flink SQL observation** with an **enterprise-hardened, read-only-by-default MCP server**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/dashboard-dark.png">
  <img src="docs/img/dashboard.png" alt="Argos Explorer Dashboard: live topic inventory, message counts, states, and diagnostic quick filters" width="100%">
</picture>

---

## The Challenge

Event-driven platforms built on Apache Kafka carry mission-critical business flows — yet day-to-day investigation remains painful:

- **Blind spots across dozens or hundreds of topics.** Console consumers force engineers to inspect one partition at a time with manual deserialization, no SQL, and no cross-topic correlation.
- **Hidden schemas and silent dead-letter queues.** Schemas drift in JSON or XML, `.DLQ`/`.DLT` topics quietly fill up, and nobody knows the actual failure share relative to the source topic.
- **Opaque end-to-end latency and consumer lag.** Tracing one business key from `orders.received` to `payments.confirmed` across partitions, retries, and rebalances takes hours of ad-hoc scripting.
- **Unbounded AI access is too risky.** Teams want AI agents to assist with Kafka triage, but cannot hand an LLM raw credentials, unredacted PII payloads, or unchecked write permissions.

---

## Product Vision

**ARGOS Philosophy: Understand systems. Anticipate incidents. Master complexity.**

ARGOS Explorer is engineered around **epistemic honesty and zero-friction investigation**:

- **Zero cluster footprint:** connect to any Kafka 2.1+ or Kafka 4.4 KRaft cluster without installing agents, connectors, or broker plugins.
- **Honest measurements, always:** every search, SQL query, trace, and MCP tool reports exact scan coverage (`Coverage` / `Measured<T>`). A missing measurement is never turned into `0`, and an inferred relationship is always graded (`HIGH`, `MEDIUM`, `LOW`) with explicit evidence.
- **Read-only by construction for AI:** the embedded MCP server ships disabled by default, read-only by default, DLP-scrubbed, rate-limited, and audited in append-only logs — giving **Argos Supervisor** and external AI assistants safe eyes on Kafka.

---

## Key Capabilities

### Exploration, Querying & Lineage
- **Click-to-Query & Embedded Flink SQL 2.4:** auto-infers JSON, XML (XXE-hardened `XmlExtract` XPath UDF), and Avro (via Confluent Schema Registry) schemas; query topics directly by their cluster name (`SELECT * FROM "demo.orders.1.received"`), click any field in a preview to generate runnable SQL, or switch to bounded Kafka Direct mode with explicit scan coverage.
- **Topic Explorer, Hierarchy & Compare:** search full topics with coverage stats, group topics by naming convention (`.`, `-`, `_`) in Topic Hierarchy, compare two topics side-by-side with synchronized time filters, and inspect Schema Registry subjects/compatibility read-only.
- **Visual Lineage:** interactive SVG graph from topics to Flink tables and active queries, resolved via Flink's parser with honest fallback indication.

### Investigation, Topology & Spatial Visualization
- **Stream Flow Tracing:** follow a single record key (murmur2 partition-narrowed), header, JSONPath, XPath, or regex across every topic, measure per-hop latency, spot bottlenecks or clock skew, compare two keys side-by-side, and export CSV/JSON.
- **Data Model Inference:** deduce crow's-foot ER diagrams across up to 100 topics, grade every inferred foreign key (`HIGH`/`MEDIUM`/`LOW`) with evidence, flag unresolved keys, generate safe multi-table `JOIN` SQL, and export SVG/PNG/Mermaid.
- **Kafka Strata 3D & Topography:** browser-side WebGL2 spatial cockpit (up to 48 topics, 12 production rings over 30 min, guided 4-stage investigation, consumer-group lag satellites, full keyboard fallback) plus real-time SSE **Topography** (`/topography`) highlighting consumer lag ridges, DLQ/ISR/rebalance hotspots, replay scrubbing, and wallboard mode.
- **Dead Letter Supervision, Cluster Audit & Kafka 4 Native:** dedicated DLQ/DLT failure-share sparklines and verdicts (*quiet*, *retrying*, *receiving*, *surging*), async cluster audits (poison messages, duplicates, flow drop-off), and native KRaft quorum, KIP-848 consumer group, and KIP-932 share group views.

### Metrics, Forecasting & AI Readiness
- **Prometheus Metrics & Managed Reconciliation:** turn SQL or built-in templates (`TOPIC_COUNT_DELTA`, `TOPIC_TRANSIT_LATENCY`, `CONSUMER_TIME_LAG`) into `/actuator/prometheus` series, get contextual KPI suggestions without invented thresholds, and accept idempotent managed metrics from **Argos Supervisor** (`POST /api/mcp/metrics/reconcile`).
- **TimesFM 2.5 Forecasting (Opt-in):** CPU-only time-series forecasting (128–512 context points, up to 60-step horizon, Q10/Q50/Q90 quantiles, `SHADOW` → operator-confirmed `ACTIVE`, 4-baseline retrospective evaluation, drift detection, and `explorer_forecast_threshold_eta_seconds` Prometheus gauges).
- **Process Mining & 8 LLM Providers:** deterministic DFG/variants/latency mining without any LLM, plus optional AI analysis and an opt-in local SQL & Metric Assistant gated by dry `EXPLAIN` (`OpenRouter`, `Anthropic`, `OpenAI`, `Google Gemini`, `Mistral AI`, local `llama.cpp`, `OpenAI-compatible`, and **Argos RAG**).
- **Enterprise MCP Server (42 Tools, 6 Prompts, 5 Resources/Templates, 7 Agent Skills):** speaks MCP `2025-11-25` and stateless `2026-07-28` (`SEP-2640` skills), with KIP-1318 guards, DLP credential/PII scrubbing, TLS enforcement, append-only audit (`internal.mcp.audit`), MCP Console UI, and opt-in **OAuth 2.1 JWT** (`explorer.mcp.auth-mode=oauth2`).

---

## Use Cases

- **Live incident triage on a production Kafka cluster** — Trace a stuck order ID across topics with **Stream Flow**, check its `.DLQ` failure ratio, inspect consumer group catch-up trends, and spot lag hotspots in **Topography**.
- **Self-service data discovery without writing DDL** — Browse any JSON, XML, or Avro topic, infer cross-topic ER relationships in **Data Model**, and run ad-hoc Flink SQL queries directly from the browser.
- **Anticipating SLA breaches before alerts fire** — Export lag or throughput metrics to Prometheus, enable the opt-in **TimesFM 2.5** sidecar in `SHADOW` mode, validate forecast quality against 4 baselines, and promote high-signal metrics to `ACTIVE` threshold ETA alerts.
- **Giving AI agents safe, audited visibility into Kafka** — Enable `/mcp` in read-only mode (static bearer or Keycloak OAuth 2.1) so **Argos Supervisor**, Claude, or Gemini diagnose Kafka incidents with bounded reads, DLP scrubbing, and zero risk of accidental writes.

---

## Why ARGOS

ARGOS Explorer does not replace **Kafka brokers**, **Prometheus**, **Grafana**, or **Flink streaming clusters**. It bridges the gap between raw brokers, ad-hoc SQL investigation, and AI-assisted supervision:

- **One zero-install operational console:** inspect, query, trace, model, and export Prometheus metrics from a single JAR or container.
- **Built for the ARGOS design-to-runtime loop:** serves read-only cluster truth to **Argos Supervisor** and hosts managed supervision metrics derived from **Argos Architect** contracts.

### Scope Boundaries — What ARGOS Explorer (`AS-EXP`) Does and Does Not Do

| ARGOS Explorer (`AS-EXP`) **does** | ARGOS Explorer (`AS-EXP`) **does not** |
|---|---|
| Observe Kafka clusters, run embedded read/DDL Flink SQL (`SELECT`/`EXPLAIN`/`SHOW`/`DESCRIBE`/`CREATE TABLE`), trace flows, infer models, and forecast metrics | Expose continuous `INSERT INTO` Flink streaming job submission over HTTP (intentionally unexposed — see `INSERT-SCOPE.md`) |
| Expose Prometheus metrics on `/actuator/prometheus` and host managed metrics reconciled by Argos Supervisor | Replace Prometheus storage, Alertmanager routing, or multi-source alert normalization (handled by **Argos Supervisor / AMIS**) |
| Serve a hardened read-only-by-default MCP server (`41` read tools + `1` opt-in governed `kex_dlq_replay` write tool) | Provide built-in user authentication on the web UI or non-MCP REST API (keep bound to loopback or behind an authenticating reverse proxy — see `SECURITY.md`) |
| Support optional Process Mining & SQL Assistant via 8 LLM providers (including Argos RAG) | Perform static source-code auditing or OpenTelemetry backend tracing (handled by **Argos Architect**; no OTel tracing in Explorer) |

---

## ARGOS Ecosystem

Argos Explorer is one of the **six** applications in the [ARGOS suite](https://devdownin.github.io/Argos/), designed to verify that what runs in production matches what the architecture intended. Each application also works standalone.

| Application | Code | Role in the Suite | Links |
|---|---|---|---|
| **Argos Portal** | `AS-PTL` | **Entry point.** Showcases the suite, hosts shared UI & canonical contracts, and starts the Compose stack | [Site](https://devdownin.github.io/Argos/) · [Repo](https://github.com/devdownin/Argos) |
| **Argos Architect** | `AS-ARC` | **Design.** Documents and audits architecture from code and exports signed supervision manifests | [Site](https://devdownin.github.io/myarchitect/) · [Repo](https://github.com/devdownin/myarchitect) |
| **Argos Explorer** *(this repo)* | `AS-EXP` | **Observation.** Explores Kafka in Flink SQL, traces flows, forecasts metrics, and serves read-only MCP | [Site](https://devdownin.github.io/Kafkaexplorer/) · [Repo](https://github.com/devdownin/Kafkaexplorer) |
| **Argos Supervisor** | `AS-SUP` | **Supervision.** Human-governed AI supervision agent, investigation engine, manifest reconciliation, and **AMIS** integration | [Site](https://devdownin.github.io/Kex-anHarness/) · [Repo](https://github.com/devdownin/Kex-anHarness) |
| **Argos RAG** | `AS-RAG` | **Knowledge.** 100% local cited document RAG, QLoRA/DPO fine-tuning, governed OpenAI gateway, and read-only MCP | [Site](https://devdownin.github.io/SpectraLLM/) · [Repo](https://github.com/devdownin/SpectraLLM) |
| **Argos Pocket** | `AS-PKT` | **Mobile SRE cockpit.** Native Android 15+ client for Argos Supervisor (REST & A2A v1.0) | [Site](https://devdownin.github.io/kex-pocket/) · [Repo](https://github.com/devdownin/kex-pocket) |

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

---

## Architecture Overview

```mermaid
flowchart LR
    Kafka["Apache Kafka 2.1+ / 4.4 KRaft<br/>&amp; Schema Registry (optional)"] <--> EXP["Argos Explorer (AS-EXP)<br/>Spring Boot 4.2 · Embedded Flink 2.4<br/>React 19 · Three.js · :8080"]
    EXP -- "Optional journal &amp; forecasts" --> TFM["TimesFM 2.5 Sidecar +<br/>PostgreSQL (opt-in)"]
    EXP -- "Optional LLM / Process Mining" --> LLM["8 LLM Providers or<br/>Argos RAG (AS-RAG)"]
    EXP -- "/actuator/prometheus" --> Prom["Prometheus"]
    EXP -- "Read-only MCP (/mcp)<br/>41 read tools · 7 Skills · DLP" --> SUP["Argos Supervisor (AS-SUP)<br/>Investigations &amp; AMIS"]
    SUP -- "POST /api/mcp/metrics/reconcile<br/>(approved proposals)" --> EXP
    IdP["Keycloak / OAuth 2.1 IdP<br/>(opt-in auth-mode=oauth2)"] -. "JWT / JWKS validation" .- EXP
```

---

## Screenshots & Demonstrations

All 12 application views adapt automatically to light and dark themes.

<details open>
<summary><strong>Core Exploration &amp; Querying — Topic Explorer, SQL Editor, Stream Flow, Data Model</strong></summary>

**Topic Explorer** — full-topic search with explicit scan coverage and per-group consumer lag.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/topic-explorer-dark.png">
  <img src="docs/img/topic-explorer.png" alt="Topic Explorer" width="100%">
</picture>

**SQL Editor** — Monaco editor, scoped completion, embedded Flink SQL 2.4, and explicit engine reporting.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/sql-editor-dark.png">
  <img src="docs/img/sql-editor.png" alt="SQL Editor" width="100%">
</picture>

**Stream Flow** — trace one record key across topics with per-hop latency and verifiable evidence.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/stream-flow-dark.png">
  <img src="docs/img/stream-flow.png" alt="Stream Flow" width="100%">
</picture>

**Data Model** — crow's-foot ER diagram deduced across topics with confidence grades and safe JOIN SQL.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/data-model-dark.png">
  <img src="docs/img/data-model.png" alt="Data Model" width="100%">
</picture>

</details>

<details>
<summary><strong>Spatial Cockpit, Supervision &amp; Forecasting — Strata 3D, Topography, Dead Letter, Audit, Cluster, Metrics &amp; Forecasts</strong></summary>

**Kafka Strata 3D** — browser-side WebGL2 topic strata, production rings, lineage links, and lag satellites.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/strata-dark.png">
  <img src="docs/img/strata.png" alt="Kafka Strata 3D" width="100%">
</picture>

**Topography** — live throughput and consumer-lag ridges with DLQ/ISR hotspots and replay scrubbing.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/topography-dark.png">
  <img src="docs/img/topography.png" alt="Topography" width="100%">
</picture>

**Dead Letter &amp; Retry** — arrivals vs share-of-source failure sparklines and verdicts.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/dead-letter-dark.png">
  <img src="docs/img/dead-letter.png" alt="Dead Letter" width="100%">
</picture>

**Cluster Audit** — poison messages, duplicates, functional drop-off, and health score.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/audit-dark.png">
  <img src="docs/img/audit.png" alt="Cluster Audit" width="100%">
</picture>

**Cluster &amp; Kafka 4 KRaft** — quorum leader, epoch, replica lag, KIP-848 consumer groups, and KIP-932 share groups.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/cluster-dark.png">
  <img src="docs/img/cluster.png" alt="Cluster KRaft" width="100%">
</picture>

**Metrics** — SQL and template-driven Prometheus metrics with contextual KPI suggestions.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/metrics-dark.png">
  <img src="docs/img/metrics.png" alt="Metrics" width="100%">
</picture>

**Metrics Forecasting (TimesFM 2.5)** — Q10/Q50/Q90 horizons, 4-baseline evaluation, and threshold ETA.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/metrics-forecast-dark.png">
  <img src="docs/img/metrics-forecast.png" alt="Metrics Forecast" width="100%">
</picture>

</details>

---

## Quick Start

### Try with the 79-Topic Built-in Sandbox

```bash
git clone https://github.com/devdownin/Kafkaexplorer.git && cd Kafkaexplorer
docker compose up -d
```

Open **`http://localhost:8080`** — `setup-demo.sh` automatically seeds 79 realistic topics (81 with Schema Registry) across e-commerce, payment, telemetry, and DLQ pipelines on an embedded KRaft Kafka `4.4.0` broker.

### Point at Your Own Kafka Cluster (Published Image)

```bash
docker run -d --name argos-explorer -p 127.0.0.1:8080:8080 \
  -e KAFKA_BOOTSTRAP_SERVERS=your-broker:9092 \
  ghcr.io/devdownin/kafkaexplorer:latest
```

### One-Command Demo Stacks

```bash
# Guided interactive suite menu (Linux/macOS; Windows: demo-menu.cmd / demo-menu.ps1)
./demo-menu.sh

# Full sandbox + MCP + Process Mining + optional local LLM
./demo.sh

# TimesFM 2.5 forecasting demo from published images (no local build)
./demo-forecast.sh
```

<details>
<summary><strong>Build from source &amp; developer hot-reload</strong></summary>

```bash
# Full Maven build + tests (Java 21+, frontend built automatically via frontend-maven-plugin)
./mvnw test

# Local dev hot-reload (backend + Vite frontend)
docker compose -f docker-compose.yml -f compose/dev.yml up
```

</details>

---

## Configuration & Integration

### Composable Docker Overlays

- `compose/schema-registry.yml` — Confluent Schema Registry + Avro demo topics.
- `compose/mcp.yml` — enables `/mcp` (read-only by default, `ops.deployments` seeded).
- `compose/timesfm.yml` — PostgreSQL observation journal + CPU-only TimesFM 2.5 forecasting sidecar (`ghcr.io/devdownin/kex-forecast`).
- `compose/llama-cpp.yml` — local `qwen3.5-4b` LLM + SQL & Metric Assistant (`explorer.assistant.enabled=true`).
- `compose/spectra-hub.yml` — wires **Argos RAG** (`SpectraLLM`) as private LLM provider (`CLAUDE_PROVIDER=SPECTRA`).

### Enterprise MCP Authentication (Opt-in)

By default, `/mcp` authenticates callers with a static bearer token (`EXPLORER_MCP_AUTH_TOKEN`). For production and Keycloak OIDC deployments, enable OAuth 2.1 JWT resource-server mode:

- Set `explorer.mcp.auth-mode=oauth2` and configure `explorer.mcp.oauth.*` (JWKS or OIDC discovery, RFC 8707 audience `aud`, RFC 9728 `/.well-known/oauth-protected-resource`, scopes `mcp.read` / `mcp.admin` / `mcp.audit` plus per-tool scopes).
- OAuth 2.1 mode enforces `explorer.mcp.readonly=true` at startup and returns HTTP `503` if the IdP is unreachable. See [`docs/mcp-enterprise-auth.md`](docs/mcp-enterprise-auth.md).

### Managed Metrics Reconciliation (ARGOS Suite)

When `explorer.mcp.enabled=true` and `explorer.mcp.metric-reconciliation=true`, `POST /api/mcp/metrics/reconcile` allows **Argos Supervisor** to upsert/retire template-based managed metrics idempotently under `X-Command-Id` (raw SQL rejected; 30-day retention guard before deletion). See [`SUPERVISION-METRICS-SCOPE.md`](SUPERVISION-METRICS-SCOPE.md).

---

## Technology Stack

| Layer | Verified Technologies (`pom.xml` & `src/main/webapp/package.json`) |
|---|---|
| **Backend** | Java `21` (Docker runtime `eclipse-temurin:25-jre-alpine`), Spring Boot `4.2.1`, Spring AI `2.1.1` (MCP Server WebMVC), Caffeine, Micrometer Prometheus, Spring Security OAuth2 JOSE |
| **Streaming & Kafka** | Apache Flink `2.4.0` (embedded MiniCluster, `flink-connector-kafka` `5.0.0-2.2`), `kafka-clients` `4.4.0` (KRaft, KIP-848, KIP-932), `io.confluent` Schema Registry `8.3.1`, Avro `1.12.2` |
| **Frontend** | React `19.3`, TypeScript, Vite `8.4`, Tailwind CSS `4.3`, Monaco Editor `0.58`, Three.js `0.187` (Strata 3D), Recharts `3.11`, Mermaid `13` |
| **AI & Forecasting** | `anthropic-java` `3.25.0` + OpenRouter / OpenAI / Gemini / Mistral / `llama.cpp` / SpectraLLM; optional TimesFM 2.5 CPU sidecar + PostgreSQL journal |

---

## Roadmap

| Status | Capability |
|---|---|
| **Implemented** | Kafka 4.4 KRaft / KIP-848 / KIP-932 observation, Topic Hierarchy, Click-to-Query, embedded Flink SQL 2.4, Visual Lineage, Stream Flow tracing & compare, Data Model inference, Kafka Strata 3D (Lots A–E), Topography (`/topography`), Dead Letter supervision, Cluster Audit, Schema Registry Explorer |
| **Implemented** | Prometheus metrics & contextual KPIs, TimesFM 2.5 forecasting (`SHADOW` → `ACTIVE`, 4 baselines, drift), Process Mining (deterministic + 8 LLM providers), opt-in local SQL & Metric Assistant, MCP server (42 tools incl. 7 forecast tools, 6 prompts, 5 resources/templates, 7 Agent Skills, DLP, KIP-1318 guards, OAuth 2.1 JWT), managed metrics reconciliation (`POST /api/mcp/metrics/reconcile`) |
| **In Progress** | Automatic `UNAVAILABLE` / `SOURCE_LOST` managed metric state transitions and `managedBy` UI indicator; TimesFM v3 variable-context CPU/RSS benchmarks |
| **Planned** | MCP Tasks protocol lifecycle (*create*, *get*, *result*, *cancel*) with bounded persistent task store (`docs/mcp-enterprise.md`) |
| **Under Consideration** | Continuous `INSERT INTO` Flink job submission over HTTP (deliberately unexposed — `INSERT-SCOPE.md`); OAuth 2.1 write-mode per-principal policies; KIP-1318 tool-name aliases |

---

## Documentation

| Guide | Topic |
|---|---|
| [`docs/FEATURES.md`](docs/FEATURES.md) | Complete feature tour across all 12 screens |
| [`docs/STRATA-3D.md`](docs/STRATA-3D.md) | Kafka Strata 3D spatial cockpit & keyboard accessibility |
| [`docs/QUERY-EXAMPLES.md`](docs/QUERY-EXAMPLES.md) · [`docs/SCHEMA-REGISTRY.md`](docs/SCHEMA-REGISTRY.md) · [`docs/TOPIC-HIERARCHY.md`](docs/TOPIC-HIERARCHY.md) | Flink SQL recipes, Avro/Schema Registry & Topic Hierarchy |
| [`docs/architecture.md`](docs/architecture.md) | C4 architecture diagrams & internal design |
| [`docs/forecasts.md`](docs/forecasts.md) · [`docs/metrics-demo-scenarios.md`](docs/metrics-demo-scenarios.md) | TimesFM 2.5 forecasting & metric scenarios |
| [`docs/LLM-PROVIDERS.md`](docs/LLM-PROVIDERS.md) · [`docs/LLM_OPEN_SOURCE_GUIDE.md`](docs/LLM_OPEN_SOURCE_GUIDE.md) | Configuring the 8 LLM providers & local open-source models |
| [`docs/mcp-skills.md`](docs/mcp-skills.md) · [`docs/mcp-enterprise.md`](docs/mcp-enterprise.md) · [`docs/mcp-enterprise-auth.md`](docs/mcp-enterprise-auth.md) | MCP server, Agent Skills, enterprise controls & OAuth 2.1 |
| [`docs/DOCKERHUB.md`](docs/DOCKERHUB.md) · [`docs/DOCKERHUB-OPERATIONS.md`](docs/DOCKERHUB-OPERATIONS.md) | Container image operations & production hardening |
| [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md) | Security boundaries & release history |

---

## Contributing

Contributions are welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Before opening a pull request, run the test suite and documentation checks (`python3 docs/check-readme-parity.py`, `python3 docs/check-links.py`, `python3 docs/check-config-table.py`, `python3 docs/check-doc-paths.py`, `python3 docs/check-ecosystem.py`).

---

## License & Project Status

- **Status:** Active open-source development (latest release `v2.33.1`). Published multi-arch images (`linux/amd64`, `linux/arm64`) on Docker Hub and GHCR.
- **License:** **GNU Affero General Public License v3.0 or later** (`AGPL-3.0-or-later`) — see [`LICENSE`](LICENSE). Optional TimesFM sidecar third-party model licenses are documented in [`services/timesfm/licenses/NOTICE.md`](services/timesfm/licenses/NOTICE.md).
