# Architecture - C4 Models

> Part of the [Argos suite](https://devdownin.github.io/Argos/): [Argos Portal](https://github.com/devdownin/Argos) · **Argos Explorer** · [Argos Supervisor](https://github.com/devdownin/Kex-anHarness) · [Argos Architect](https://github.com/devdownin/myarchitect) · [Argos RAG](https://github.com/devdownin/SpectraLLM) · [Argos Pocket](https://github.com/devdownin/kex-pocket)

This document describes the architecture of Argos Explorer using the C4 model.

## 1. System Context Diagram

```mermaid
C4Context
    title System Context Diagram for Argos Explorer

    Person(user, "Data Engineer / Architect", "Uses the explorer to analyze Kafka data and monitor flows.")
    System(explorer, "Argos Explorer", "Provides a web interface to query Kafka topics via Flink SQL and perform audits.")
    System_Ext(kafka, "Kafka Cluster", "Source of data and metadata.")
    System_Ext(llm, "LLM provider", "OpenRouter (the default), Anthropic, OpenAI, Google Gemini, Mistral AI, an OpenAI-compatible endpoint (llama.cpp, vLLM, LM Studio) or SpectraLLM. Optional: Process Mining and SQL Assistant use it.")

    Rel(user, explorer, "Uses", "HTTPS/8080")
    Rel(explorer, kafka, "Queries metadata and samples records", "Kafka Protocol")
    Rel(explorer, llm, "Sends digested message samples, receives flowcharts and anomalies", "HTTPS/JSON")
```

The LLM is drawn here because it is the boundary a reader most needs to see: it is the only
component of this diagram that can sit outside your network, and what crosses it is *digested*
samples — mapped fields, payload skeletons and bounded previews, never raw topics. Point it at a
loopback address (llama.cpp, SpectraLLM) and nothing leaves the host at all. **The shipped default
does not**: it is OpenRouter, a hosted gateway, so out of the box this boundary is crossed — which
is why both the Process Mining page and Settings state which case applies, read from the resolved
address rather than from the provider's name. On OpenRouter the claim goes one step further than a
warning, because the routing layer can be told to exclude providers that retain what they are
sent (`claude.openrouter-data-collection`, `DENY` by default); everywhere else the policy belongs
to the endpoint's own terms and the UI says so instead of guessing.

## 2. Container Diagram

```mermaid
C4Container
    title Container Diagram for Argos Explorer

    Person(user, "Data Engineer / Architect", "Uses the explorer")
    System_Ext(agent, "LLM agent", "Claude Code, Claude Desktop, Cursor — off by default.")

    System_Boundary(c1, "Argos Explorer") {
        Container(web_ui, "Web UI", "React 19, Tailwind CSS, Monaco Editor", "Visualizes topics, query results, and lineage graphs.")
        Container(spring_app, "Spring Boot Application", "Java 21 target / Java 25 Docker runtime, Spring Boot 4.2", "Handles business logic, security, and integration.")
        Container(mcp, "MCP server", "Spring AI 2.1, in-process, MCP 2025-11-25 and 2026-07-28 on /mcp", "Exposes the analysis layer to agents. Same services, same budgets, same caches.")
        Container(flink_engine, "Embedded Flink Engine", "Apache Flink 2.4", "Executes SQL queries against Kafka topics.")
    }

    System_Ext(kafka, "Kafka Cluster", "Maintains topics and message streams.")

    Rel(user, web_ui, "Interacts with", "Browser")
    Rel(web_ui, spring_app, "Sends requests to", "REST/HTML")
    Rel(agent, mcp, "Calls tools", "MCP over HTTP / stdio")
    Rel(mcp, spring_app, "Adapts, never reimplements", "in-process")
    Rel(spring_app, flink_engine, "Submits SQL jobs", "Flink Table API")
    Rel(spring_app, kafka, "Fetches metadata & samples", "Kafka Admin/Consumer Client")
    Rel(flink_engine, kafka, "Reads/Writes streams", "Flink Kafka Connector")
```

## 3. Component Diagram (Spring Boot Application)

```mermaid
C4Component
    title Component Diagram - Spring Boot Backend

    Container_Boundary(api, "Spring Boot Backend") {
        Component(query_ctrl, "QueryController", "Spring MVC", "Handles SQL execution requests.")
        Component(audit_ctrl, "AuditController", "Spring MVC", "Manages cluster-wide audits.")
        Component(metric_ctrl, "MetricController", "Spring MVC", "Metric CRUD, previews and KPI suggestions.")
        Component(model_ctrl, "DataModelController", "Spring MVC", "Builds the deduced entity-relation model.")

        Component(flink_svc, "FlinkSqlService", "Service", "Manages Flink job lifecycle. Uses dedicated ExecutorService for non-blocking result fetching.")
        Component(kafka_svc, "KafkaAdminService", "Service", "Interfaces with Kafka AdminClient. Features Caffeine-based caching and strict timeouts.")
        Component(audit_svc, "AuditService", "Service", "Performs parallelized topic health checks and business flow analysis.")
        Component(inference_svc, "SchemaInferenceService", "Service", "Detects JSON/XML structures and generates schemas.")
        Component(metric_svc, "MetricService", "Service", "Schedules metric queries and bridges them to Micrometer/Prometheus. Templates: count delta, transit latency, consumer time lag.")
        Component(suggest_svc, "MetricSuggestionService", "Service", "Derives contextual KPIs from audit reports and Stream Flow traces. Proposes, never creates.")
        Component(model_svc, "DataModelService", "Service", "Reads topics as entities and deduces graded relations from key-column names. States its evidence; never invents a key.")

        Component(mcp_tools, "*McpTools", "MCP toolset", "Thin adapters over the services above. Every response carries a Coverage envelope saying what was read and what was not.")
        Component(mcp_guard, "ToolGuard + DlpScrubber", "Guard", "Resource scope before any I/O, hard ceilings, credential and PII redaction. KIP-1318 error codes.")
        Component(mcp_obs, "McpCallRecorder + McpCatalogService", "Observability", "Bounded live ring, Prometheus series, and the introspected catalogue — including the tools that are withheld, and why.")

        Component(cache, "Caffeine Cache", "Cache", "Stores topic metadata to reduce Kafka load.")
    }

    Rel(query_ctrl, flink_svc, "Uses")
    Rel(audit_ctrl, audit_svc, "Uses")
    Rel(audit_svc, kafka_svc, "Uses")
    Rel(audit_svc, flink_svc, "Uses")
    Rel(flink_svc, kafka_svc, "Uses for DDL")
    Rel(kafka_svc, cache, "Reads/Writes")
    Rel(metric_ctrl, metric_svc, "Uses")
    Rel(metric_ctrl, suggest_svc, "Uses")
    Rel(metric_svc, flink_svc, "Runs metric SQL")
    Rel(metric_svc, kafka_svc, "Reads offsets and record timestamps")
    Rel(suggest_svc, audit_svc, "Reads the last report")
    Rel(suggest_svc, kafka_svc, "Reads the groups a KPI would name")
    Rel(model_ctrl, model_svc, "Uses")
    Rel(model_svc, inference_svc, "Infers each topic's columns")
    Rel(model_svc, kafka_svc, "Samples messages and counts")
    Rel(mcp_tools, mcp_guard, "Checks scope and clamps before reading")
    Rel(mcp_tools, kafka_svc, "Lists, describes and samples")
    Rel(mcp_tools, flink_svc, "Runs whitelisted SQL")
    Rel(mcp_tools, inference_svc, "Infers a topic's columns")
    Rel(mcp_obs, mcp_tools, "Introspects the surface it serves")
```

## Key Architectural Decisions (Robustness & Performance)

- **Parallel Auditing**: `AuditService` uses `CompletableFuture` to audit multiple topics concurrently, significantly speeding up cluster-wide reports.
- **Asynchronous SQL Fetching**: `FlinkSqlService` uses a dedicated `ExecutorService` to fetch streaming results, ensuring that Spring's worker threads are never blocked by infinite Flink iterators.
- **Metadata Caching**: `KafkaAdminService` utilizes Caffeine to cache topic lists and descriptors, improving UI responsiveness and reducing pressure on Kafka brokers.
- **Safe XML Processing**: `XmlExtractUDF` caches compiled `XPathExpression` instances while maintaining strict XXE protection.
- **Dynamic SQL Hint Injection**: `FlinkSqlService` uses regex-based SQL manipulation to inject Flink SQL hints (`/*+ OPTIONS(...) */`) for per-query offset control, allowing users to switch between Earliest and Latest modes without altering table definitions.
- **A Topic Is Named By Its Own Name, Resolved Once**: auto-registration gives a topic the table `DdlGeneratorService.toTableName(topic)` (dots and dashes become underscores), but a user writes the name the cluster shows — `"demo.orders"`, `demo.orders`, `orders-v1` — which the planner reads as a missing table, a database-and-table, or a subtraction the validator refuses before anything is registered. `FlinkSqlService.withTopicTableNames` therefore rewrites each topic name to its table **before validation**, from the topic list, on every path that reaches the engine (read, job submission, the editor's pre-flight). It is the only place the spelling is mapped: the readers that run around it — metrics, the direct reader, windows, the lineage fallback, the MCP scope guard — only *recognise* a quoted, dotted or hyphenated name. A name is left as written when no topic carries it, when a table already does, or when, bare and dotted, its first segment is a catalogue or database. See [notes/backend-services.md](notes/backend-services.md).
- **Strict Timeouts**: All interactions with the Kafka cluster and Flink engine have explicit timeouts to prevent the application from hanging.
- **A Measurement That Failed Is Never Zero**: across consumer lag (records and time alike), an unread partition, an unreadable group or a spent budget produces `null` with its reason, not `0`. Zero is a claim — "caught up", "no backlog" — and published as a Prometheus gauge it silences the very alert the metric exists to raise. The API records (`PartitionLag`, `PartitionTimeLag`, `TopicTimeLag`) box every such field so the distinction survives to the UI and to the exporter.
- **An Agent Is Told What It Did Not Read**: every MCP tool response carries a `Coverage` envelope — what was scanned, what was *not* by name, why the pass stopped, and a resume token. It exists because an empty result is the one shape a language model reads as a negative answer, while the truthful sentence is usually "not in the part I looked at". The same rule governs individual values: `Measured<T>` is `{value, measured, reason}`, never a bare `null` a model would resolve to zero. See [notes/mcp-server.md](notes/mcp-server.md).
- **The MCP Read-Only Guard Is At Registration**: Spring AI scans `@McpTool` methods on every bean in the context, so a tool that exists as a bean is listed by `tools/list` whatever its body then refuses. Mutating toolsets are therefore declared conditionally by `McpServerConfiguration` and are simply not beans while `explorer.mcp.readonly` holds — neither discoverable nor invocable. The catalogue is told about them anyway, so the operator console can answer "why does my agent not see this tool?" with a row and a reason rather than an absence.
- **The MCP Scope Guard Reads The Statement, Not Just The Argument**: `explorer.mcp.allowed-topic-prefixes` is applied to `kex_sql_query` by resolving every source in the SQL back to the topic it would register, because a prefix is written in topic terms while a statement names Flink tables — where a dot has already become an underscore. A reference that matches no topic is refused rather than read: a hand-written table carries its own `topic` option, which is the one way left out of the scope once resolution is in place. Without it the setting stopped `kex_preview_messages` on a topic and one `SELECT` read it. See [notes/mcp-server.md](notes/mcp-server.md).
- **The MCP Endpoint Authenticates, The Console Does Not**: `/mcp` and every state-changing `/api/mcp/**` call require a bearer token over TLS (`explorer.mcp.auth-token`, `explorer.mcp.require-tls`), fail-closed — no token configured is a 503, not an open endpoint — and the credential is hashed into the identity that quarantine, the rate limit and the audit trail are keyed on, so a reconnect cannot reset a lever. The console's own reads stay unauthenticated like the rest of this application, which authenticates nobody (`SECURITY.md`); its switches take the token the operator pastes into the page. `explorer.mcp.auth-mode=oauth2` replaces the static token with OAuth 2.1 (JWT resource server, `explorer.mcp.oauth.*` resolved in one place, `McpOAuthSettings`, RFC 9728 metadata, 503 on an unreachable identity provider); it is read-only by construction, `readonly=false` being refused at startup.
- **Suggestions Rest On Observations**: `MetricSuggestionService` derives KPIs only from measurements that were actually taken — an audit report, a Stream Flow trace — carries the evidence and threshold basis with each proposal, and creates nothing: the operator previews and saves. Flow traces live in the browser, so the frontend sends them back in the request rather than the derivation rule being written twice, once per language.
