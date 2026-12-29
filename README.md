<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/brand/explorer-dark.svg">
  <img src="docs/img/brand/explorer.svg" alt="Argos Explorer" width="96">
</picture>

# Argos Explorer

### Explore. Investigate. Understand.

**See your Kafka. Query it like a database. Follow one message from end to end.**

[![CI](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml/badge.svg)](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-008BF8.svg)](LICENSE)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/devdownin/Kafkaexplorer/badge)](https://scorecard.dev/viewer/?uri=github.com/devdownin/Kafkaexplorer)
[![Docker Hub](https://img.shields.io/docker/pulls/compagnonsdudev/kafkaexplorer?logo=docker&logoColor=white&label=docker%20pulls)](https://hub.docker.com/r/compagnonsdudev/kafkaexplorer)
[![GHCR](https://img.shields.io/badge/ghcr.io-kafkaexplorer-2496ED?logo=github&logoColor=white)](https://github.com/devdownin/Kafkaexplorer/pkgs/container/kafkaexplorer)
[![Java 21](https://img.shields.io/badge/Java-21-orange)](pom.xml)
[![Kafka 4.4](https://img.shields.io/badge/Kafka-4.4_KRaft-231F20?logo=apachekafka)](https://kafka.apache.org/)
[![Flink 2.4](https://img.shields.io/badge/Flink-2.4-E6526F?logo=apacheflink&logoColor=white)](https://flink.apache.org/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Website](https://devdownin.github.io/Kafkaexplorer/) · [Quick start](#quick-start) · [A guided tour](#a-guided-tour) · [For AI agents](#kafka-for-your-ai-agents) · [Under the hood](#under-the-hood) · [Documentation](#documentation) · [Français](README.fr.md)

</div>

---

*What is actually flowing through this topic? Where did this order get stuck? Who is falling behind, and since when?*

Argos Explorer answers those questions from a browser. Point it at a Kafka cluster and topics become tables: you search them, query them in Flink SQL, follow a key across them and watch their dead-letter queues. One container, one URL, nothing to install on the brokers.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/dashboard-dark.png">
  <img src="docs/img/dashboard.png" alt="Argos Explorer dashboard: topic inventory, message counts, states and quick filters" width="100%">
</picture>

## Quick start

Try it on a sandbox of 79 realistic topics, broker included:

```bash
git clone https://github.com/devdownin/Kafkaexplorer.git && cd Kafkaexplorer
docker compose up -d
```

Or point the published image at a cluster you already run:

```bash
docker run -d --name argos-explorer -p 127.0.0.1:8080:8080 \
  -e KAFKA_BOOTSTRAP_SERVERS=your-broker:9092 \
  ghcr.io/devdownin/kafkaexplorer:latest
```

Then open **`http://localhost:8080`**. The web interface has no login of its own: keep it on the loopback address or behind an authenticating proxy ([`SECURITY.md`](SECURITY.md)).

## What you can ask your cluster

| Your question | Where to look | What you get |
|---|---|---|
| What is in this topic? | **Topic Explorer** | Search by text, regex, field, key or header, with the share of the topic that was really scanned |
| Which orders over €500 failed yesterday? | **SQL Editor** | Flink SQL on JSON, XML and Avro topics, with schemas inferred for you |
| Where did order `ORD-1042` stop? | **Stream Flow** | The key's path across topics, the latency of each hop, and the records that prove it |
| How do these topics relate to each other? | **Data Model** and **Lineage** | An entity diagram whose links are graded by confidence, and the graph of your queries |
| What is failing, and how badly? | **Dead Letter** and **Cluster Audit** | Failure share per source topic, poison messages, duplicates, losses between steps |
| Who is falling behind right now? | **Topography** and **Strata 3D** | Consumer lag drawn as relief, live, with replay |
| When will this threshold be crossed? | **Metrics** | Prometheus series built from SQL or templates, with an optional forecast and its interval |
| What does the real process look like? | **Process Mining** | Paths, variants and latencies counted without any model, plus optional AI analysis |

## A guided tour

**Query without writing DDL.** Click a field in a preview and the SQL is written for you. Topics are queried under their own name, and every result says which engine answered.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/sql-editor-dark.png">
  <img src="docs/img/sql-editor.png" alt="SQL Editor: Flink SQL with completion and the engine that answered" width="100%">
</picture>

**Follow one key across the cluster.** Each hop carries its latency, the slowest is called out, and partition, offset and payload are there to check the graph rather than believe it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/stream-flow-dark.png">
  <img src="docs/img/stream-flow.png" alt="Stream Flow: one record key traced across topics, with the latency of each hop" width="100%">
</picture>

**Spot what lags.** One ridge per topic: height is throughput, and colour only appears when consumers fall behind.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/topography-dark.png">
  <img src="docs/img/topography.png" alt="Topography: live throughput and consumer lag, one ridge per topic" width="100%">
</picture>

<details>
<summary><strong>More screens: topics, data model, dead letters, audit, 3D, cluster, metrics and forecasts</strong></summary>

**Topic Explorer** — full-topic search, with its coverage stated.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/topic-explorer-dark.png">
  <img src="docs/img/topic-explorer.png" alt="Topic Explorer" width="100%">
</picture>

**Data Model** — relationships deduced across topics, each with its evidence.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/data-model-dark.png">
  <img src="docs/img/data-model.png" alt="Data Model" width="100%">
</picture>

**Dead Letter** — what landed in each failure queue, and the share of its source that represents.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/dead-letter-dark.png">
  <img src="docs/img/dead-letter.png" alt="Dead Letter supervision" width="100%">
</picture>

**Cluster Audit** — poison payloads, duplicate keys, drop-off and latency, graded.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/audit-dark.png">
  <img src="docs/img/audit.png" alt="Cluster Audit" width="100%">
</picture>

**Strata 3D** — topics, activity rings and lag in a WebGL scene, with a guided investigation.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/strata-dark.png">
  <img src="docs/img/strata.png" alt="Kafka Strata 3D" width="100%">
</picture>

**Cluster** — KRaft quorum, consumer groups and Kafka 4 share groups.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/cluster-dark.png">
  <img src="docs/img/cluster.png" alt="Cluster view on Kafka 4 KRaft" width="100%">
</picture>

**Metrics** — SQL and template-driven Prometheus series.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/metrics-dark.png">
  <img src="docs/img/metrics.png" alt="Metrics" width="100%">
</picture>

**Forecast** — the curve, its 80% interval and the threshold it is judged against.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/metrics-forecast-dark.png">
  <img src="docs/img/metrics-forecast.png" alt="Metrics forecast with TimesFM 2.5" width="100%">
</picture>

</details>

The full walk-through is in [`docs/FEATURES.md`](docs/FEATURES.md).

## Answers you can check

A Kafka tool that guesses is worse than no tool during an incident. Three rules hold on every screen:

- **Every search says how far it looked.** An empty result is reported as "not found in what was scanned", never as "does not exist".
- **A missing measurement is never zero.** It is shown as missing, with the reason.
- **A deduced link carries its grade.** `HIGH`, `MEDIUM` or `LOW`, with the evidence behind it.

## Kafka for your AI agents

Argos Explorer can serve the same analysis to an AI assistant through MCP: listing topics, SQL, key tracing, lag, dead letters, forecasts. It is built for teams that want an agent's help without handing it a cluster.

- **Off by default, read-only when on.** 41 tools read. The only one that writes, dead-letter replay, is not even listed until you lift read-only mode.
- **Guarded.** Access token or OAuth 2.1, TLS required, rate limits, topic scope, secrets and personal data masked, append-only audit log.
- **Honest with the model too.** Each answer names what was not read, so a partial scan cannot pass for an absence.

Start it with `docker compose -f docker-compose.yml -f compose/mcp.yml up -d`, then read [`docs/mcp-skills.md`](docs/mcp-skills.md) and [`docs/mcp-enterprise-auth.md`](docs/mcp-enterprise-auth.md).

## Under the hood

```mermaid
flowchart LR
    Kafka["Your Kafka cluster<br/>2.1+ or 4.x KRaft"] --> EXP
    SR["Schema Registry<br/>(optional)"] --> EXP
    subgraph EXP["Argos Explorer · one JAR · :8080"]
        direction TB
        UI["React interface"] --- API["Spring Boot API"]
        API --- FLINK["Embedded Flink SQL<br/>and direct Kafka reader"]
        API --- MCP["MCP server (off by default)"]
    end
    EXP -- "/actuator/prometheus" --> PROM["Prometheus"]
    EXP -. "optional" .-> TFM["TimesFM forecasts<br/>+ PostgreSQL"]
    EXP -. "optional" .-> LLM["LLM, hosted or local"]
    AGENT["AI agent"] -- "read-only MCP" --> EXP
```

| Layer | Technologies |
|---|---|
| **Backend** | Java 21, Spring Boot 4.2, Spring AI 2.1 (MCP), Micrometer |
| **Kafka and SQL** | Apache Flink 2.4 embedded, `kafka-clients` 4.4, Confluent Schema Registry client, Avro |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS, Monaco Editor, Three.js |
| **Optional** | TimesFM 2.5 on CPU, PostgreSQL, eight LLM providers including a local `llama.cpp` |

**What it leaves to others.** Argos Explorer does not store metrics or route alerts: it exposes series, and Prometheus and Alertmanager do the rest. It does not run continuous `INSERT INTO` jobs either; that choice is explained in [`INSERT-SCOPE.md`](INSERT-SCOPE.md).

## Configure and extend

| To add | Use |
|---|---|
| Avro and Schema Registry | `compose/schema-registry.yml` |
| The MCP server | `compose/mcp.yml` |
| Forecasts (PostgreSQL + TimesFM, CPU only) | `compose/timesfm.yml` |
| A local model and the SQL assistant | `compose/llama-cpp.yml` |

Layer each file on `docker-compose.yml`. To choose a complete demo from a menu, run `./demo-menu.sh` (`demo-menu.cmd` on Windows). Broker security, limits and production settings are in [`docs/DOCKERHUB-OPERATIONS.md`](docs/DOCKERHUB-OPERATIONS.md).

<details>
<summary><strong>Build from source</strong></summary>

```bash
./mvnw verify                                  # Java tests, ESLint and Vitest: the complete gate
docker compose -f compose/dev.yml up -d        # hot-reload stack: Kafka, backend, Vite
```

</details>

## Roadmap

| Status | Capability |
|---|---|
| **Implemented** | Everything described above |
| **In Progress** | Marking a managed metric as unavailable when its source disappears; benchmarks of the next TimesFM generation |
| **Planned** | MCP tasks for long-running analyses, with a bounded persistent store ([`docs/mcp-enterprise.md`](docs/mcp-enterprise.md)) |
| **Under Consideration** | Continuous Flink jobs over HTTP; per-user policies for MCP write access |

## Documentation

| I want to… | Read |
|---|---|
| Discover every feature | [`docs/FEATURES.md`](docs/FEATURES.md) |
| Write queries | [`docs/QUERY-EXAMPLES.md`](docs/QUERY-EXAMPLES.md) · [`docs/SCHEMA-REGISTRY.md`](docs/SCHEMA-REGISTRY.md) |
| Organise and visualise topics | [`docs/TOPIC-HIERARCHY.md`](docs/TOPIC-HIERARCHY.md) · [`docs/STRATA-3D.md`](docs/STRATA-3D.md) |
| Forecast a metric | [`docs/forecasts.md`](docs/forecasts.md) · [`docs/metrics-demo-scenarios.md`](docs/metrics-demo-scenarios.md) |
| Choose a model | [`docs/LLM-PROVIDERS.md`](docs/LLM-PROVIDERS.md) |
| Connect an agent | [`docs/mcp-skills.md`](docs/mcp-skills.md) · [`docs/mcp-enterprise.md`](docs/mcp-enterprise.md) |
| Understand the design | [`docs/architecture.md`](docs/architecture.md) |
| Run it in production | [`docs/DOCKERHUB.md`](docs/DOCKERHUB.md) · [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md) |

## Contributing

Contributions are welcome: start with [`CONTRIBUTING.md`](CONTRIBUTING.md) and the [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), and run `./mvnw verify` before opening a pull request.

## License and status

Actively developed, latest release `v2.33.1`, images for `linux/amd64` and `linux/arm64`. [GNU Affero General Public License v3.0 or later](LICENSE). Argos Explorer was formerly named Kafka SQL Explorer: the repository, the `kafkaexplorer` images and the `explorer.*` settings keep that name.

---

Argos Explorer works on its own. It is also the Kafka observation tool of the [ARGOS suite](https://github.com/devdownin/Argos), where Argos Supervisor reads the cluster through its MCP server.
