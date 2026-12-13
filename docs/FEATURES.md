# Feature Tour

The complete guided tour of everything Kafka SQL Explorer does. For the short version, see the [README](../README.md).

> The screenshots below are generated, not photographed: [`docs/screenshots/`](screenshots/README.md) drives the compiled interface over canned API responses shaped like the dataset `setup-demo.sh` seeds. The UI is real; only the data is fixed. Re-run it after a UI change rather than re-photographing.

## Kafka Strata 3D — spatial evidence and guided investigation

Open **Observe → Strata 3D** (route `/strata`) to inspect up to 48 Kafka topics as Three.js columns. Twelve time-aligned 2.5-minute offset-production buckets cover the latest 30 minutes. A ring is not a tracked individual message; gaps and incomplete partition coverage remain **unknown**, never silently zero. OrbitControls, the accessible topic list and mini-map, and light/dark or reduced-motion fallbacks provide complementary navigation. The scene draws Flink links only for explicitly declared dependencies; manual message-key tracing is bounded and is **not** proof of causation.

- **Lot D — performance & accessibility:** open the WebGL diagnostics to sample visible-frame FPS, draw calls, Three.js geometry/texture *counts*, DPR and scene-rebuild time. An idle demand-rendered scene reports *on-demand*, not false zero FPS. These counters are local and do not estimate VRAM bytes, send telemetry or persist readings; hardware GPU/touch and formal accessibility reviews remain release checks.
- **Lot E — guided investigation:** choose a topic, then follow offset evidence → declared Flink paths → a *selected* consumer group → optional manual tracing. Stage navigation itself performs no extra Kafka reads. The bounded evidence list highlights only sufficiently measured offset deviations and selected-group lag; it does not produce a cluster-wide congestion score or label time correlation as causality.
- **Families, lanes and flows:** a column's colour is its *family* (the first two segments of its name) on eight hues kept clear of the colours that carry a meaning, its shade steps along numbered stages, and its socle shape is a second channel for whoever cannot tell hues apart. The **Families** legend filters on one. **Arrange → Pipeline lanes** (`sv.layout=lanes`) puts each family on a lane, stages left to right, side outputs (DLT, retry, audit) beside their stage. The **Inferred links** layer, off by default and drawn as a grey dotted line apart from declared lineage, shows what naming conventions suggest (stage *n* → *n + 1*, `.in` → `.out`). Particles travel each drawn link in proportion to what its target produced in the latest bucket, none when unmeasured; a `TOPIC_COUNT_DELTA` metric in warning or critical over the pair turns the link orange or red. A traced key's hits sit at the height of their instant, so the slope between two hits is their latency.
- **Export a snapshot:** **Save investigation snapshot** downloads an allowlisted JSON file with capture time, selected topic/time bucket, coverage, measured offsets, declared paths and selected-group status. It contains no Kafka record keys, payloads, headers, trace matches or credentials. No background storage is introduced. Topic, group and job **names** may still be sensitive.

See the [Strata 3D operator guide](STRATA-3D.md) and the [technical audit](notes/strata-3d-audit.md). These features are present in the source tree; a tagged Docker image must be published before claiming availability in a particular image tag.

## Flow Studio 3D — live streaming visualizers

Open **Observe → Flow Studio** (route `/flow-studio`) to watch real-time Kafka throughput, consumer lag, rebalancing, DLQ spillover, and log compaction across three hot-swappable WebGL2 views fed by one read-only SSE telemetry stream (`/api/flow-telemetry/stream`, plus a built-in deterministic **Simulator** toggle):

- **Aqueduc Bioluminescent** (`?view=aqueduct`): translucent glass channels per topic/partition with GPU-instanced bioluminescent flow particles shifting from cyan to amber/incandescent orange under consumer backpressure, rotating consumer-group turbines, lateral crimson DLQ spillways, and phantom ISR conduits.

![Flow Studio 3D — Aqueduc Bioluminescent: translucent Fresnel glass topic channels, crimson DLQ spillways, consumer turbines, live KPIs and backpressure legend](img/flow-studio-aqueduct.png)

- **Topographie Thermique** (`?view=topography`): single-draw-call 3D Joy Plot ridge map backed by a 128×512 GPU `DataTexture` ring buffer (altitude = throughput, thermal neon hue = consumer lag), temporal crosshair, dynamic-sort history preservation, automatic 1-ridge-per-topic aggregation above 256 partitions with click-to-expand, double-click drill-down into Aqueduct, and automatic 2D Canvas fallback with topic labels when WebGL2 is unavailable or lost.

![Flow Studio 3D — Topographie Thermique: neon Joy Plot throughput ridges coloured by consumer lag with 3D topic labels and thermal legend](img/flow-studio-topography.png)

- **Métier à Tisser Temporel** (`?view=loom`): vibrating partition warp threads reacting to lag and consumer-group `REBALANCING` shockwaves, Focus Rebalance filter, animated consumer heddle frames, ingestion shuttles, and a rotating compaction cloth beam.

![Flow Studio 3D — Métier à Tisser Temporel: vibrating warp threads, rebalancing shockwave, consumer heddle frames, ingestion shuttles and rotating compaction beam](img/flow-studio-loom.png)

- **Interactive HUD, Table View & Inspector**: collapsible context-aware chromatic legends per view, clickable real-time **Hotspots** pill (`DLQ`, under-replicated partitions, `REBALANCING`, high lag) with one-click topic isolation, streamlined **Display** popover (smooth interpolated camera presets + reset, ridge grouping, Perf Mode, Simulator), synchronous accessible **Table** view (`T`) with CSV copy, fullscreen NOC wallboard mode (`F`), keyboard shortcuts (`1`/`2`/`3`, `Space`, `R`, `T`, `F`, `?`, `Esc`), `prefers-reduced-motion` support, 3D selection highlight, and a live-synced Inspector drawer carrying rolling 30-tick SVG sparklines (ingestion & consumer lag) plus shareable URL copy.
- Direct **Live flow** entry links are available from Topic Explorer, Dead Letter, and Strata 3D.

## Schema Registry Explorer — optional schema contracts

Open **Explore → Schema Registry** (route `/schema-registry`) to filter registered subjects,
inspect schema IDs, formats and references, compare two saved versions side by side and
check the candidate against a selected baseline using the registry's effective compatibility
policy. The check is read-only: it does not register or delete any schema. When no registry
is reachable, the page explains how to start the optional Compose overlay; other
KafkaExplorer features continue to work. [Operator guide](SCHEMA-REGISTRY.md).

## 1. Dashboard & Navigation
- **Topic List**: Overview of all topics available on the Kafka cluster.
- **Advanced Filtering**:
  - **Prefix Filter**: Allows quickly finding topics belonging to a domain (e.g., `order.*`).
  - **Full Name Match**: Exact search to isolate a specific topic.
  - **DLT Filtering**: Toggle to hide Dead Letter Topics (`*.dlt`) and focus on functional streams.
  - **Hide internal**: Toggle to hide the topics Kafka Explorer writes for itself (audit history, field mappings, MCP audit trail…), read off the configured `explorer.internal-topic-prefix` rather than a literal `internal.`.
- **Flink Dynamic Tables**: Dedicated section to manage temporary tables and views registered in the local Flink engine.
- **Command Palette**: `⌘K` / `Ctrl+K` global search over pages, quick actions, Kafka topics and Flink tables.
- **Topic hierarchy**: From **Explore → Topic hierarchy**, group names under one selected separator (`.`, `-` or `_`). Filter and navigate the tree by keyboard; inspect names excluded for mixed separators, empty levels or no separator. The selected view persists within the browser tab, and long trees render only visible rows. This groups names, not actual data-flow relationships. [Guide](TOPIC-HIERARCHY.md) · [Guide en français](TOPIC-HIERARCHY.fr.md).

![The dashboard: every topic with its message count, state and last message, over the seeded demo cluster](img/dashboard.png)

The Dashboard separates **cluster reachability**, **retained-record presence**, **measurement availability**, and **observed production throughput**. Its msg/s KPI is derived from complete latest-offset snapshots, not differences in retained counts; coverage and a sample window accompany every rate, and the value stays unavailable until two valid samples exist. A stale-data indicator preserves the last measured values if a background read fails.

## 2. Topic Exploration
- **Real-Time Metadata**: Visualization of the number of partitions, min/max offsets, and estimated data size.
- **DLT Identification**: Specific badges and warnings for Dead Letter Topics, alerting about potentially malformed data.
- **Sampling**: Automatic reading of the latest messages from the topic (partition 0) for analysis.
- **Advanced Formatting**: Native pretty-print for messages in **JSON** and **XML** formats.
- **Quick Copy**: One-click copy button for each previewed message.
- **Suggestions in Field and Header search**: the field list comes from the inferred schema, and the Header mode proposes the header names the loaded messages carry (the sample and the hits already found), then the values of the chosen header. Both are aids over a free entry: a header the sample does not show is still a valid search.

![Topic Explorer: a text search over demo.orders.5.shipped, two matches highlighted, and a coverage strip stating 4,318 records scanned and why the pass stopped](img/topic-explorer.png)

## 3. Query Assistant (Integrated Intelligence)
The assistant transforms the message preview into a query design tool:
- **Interactive Selection**: Click on a JSON key or an XML tag to automatically add it to the `SELECT` clause.
- **Dynamic Filters**: Click on a value to add it to the `WHERE` clause.
- **Comparison Operators**: Dynamically choose the operator (`=`, `!=`, `LIKE`, `>`, `<`) for your filters.
- **Support for Nested Paths**: Automatic generation of `JSON_VALUE` for complex JSON structures.
- **XML Extraction**: Use of the custom `XmlExtract` function (based on XPath) to query XML payloads.
- **One-Click Registration**: "Register Table" button to instantly execute the generated DDL.

### SQL & metric assistant (small local model) — off by default
A language model drafts Flink SQL, and **never runs or saves anything**: `explorer.assistant.enabled` is off unless you turn it on (`compose/llama-cpp.yml` does, on Gemma 4 E4B). It is shown the names and types of up to five tables — never a message value.
- **Ask bar**: a sentence becomes a `SELECT`, opened in a **new tab** under a header that says whether the Flink planner accepted it. An accepted statement can still answer another question than yours; read it before running it.
- **Suggest a fix**: on a statement the planner refused, the error panel offers a correction, shown beside the original.
- **Describe the metric**: in the Metrics editor, a sentence fills the form (name, type, SQL with `AS metric_value`, description) — no threshold is ever proposed, and the existing preview still decides.
- **Gated**: one statement, a `SELECT`, over the described tables only, planned in a dry `EXPLAIN` before it is shown; a statement the planner refuses once is sent back to the model once with the planner's own sentence.
- **Measured**: 50 cases run and executed on four candidate models — see `EMBEDDED-LLM-SCOPE.md` §7.1 and `docs/benchmarks/assistant-eval/`.

## 4. Professional SQL Editor
- **Monaco Editor**: High-performance SQL editor (VS Code engine) with SQL syntax highlighting and a light and a dark theme matching the application (`kse-light`, `kse-dark`).
- **Read Mode Switch**: Toggle between **Earliest** (the oldest retained records) and **Latest** (the most recent ones) directly in the UI. **Latest is the default**, here and in the Topic Explorer's sample, where the switch sits above the sample it governs and gives way to the search's own scope while a search is shown.
- **Dynamic SQL Hints**: Automatic injection of Flink SQL hints (`/*+ OPTIONS(...) */`) for per-query offset control without DDL changes.
- **Auto-completion**: Intelligent suggestion of topic names and registered tables (`Ctrl+Space`).
- **A topic is queried by its own name**: `SELECT * FROM "demo.orders.1.received"` and `SELECT * FROM demo_orders_1_received` read the same table — the topic's name as the cluster shows it, or the name the app registers it under, with dots and dashes turned into underscores (the one the Schema Browser lists). The first form also works unquoted, `FROM orders-v1` included, in a `JOIN`, in the table of a window (`TUMBLE(TABLE "demo.iot.sensors", …)`), in the target of an `INSERT`, in a metric's SQL and in the MCP `kex_sql_query` tool. Quote a dotted name when you can: a bare `demo.orders` is also read as table `orders` of database `demo`, and wherever such a database exists it keeps that meaning.
- **Query History**: Quick access to recent and saved queries, persisted in the browser (localStorage).
- **Resource Management**: Automatic cancellation of Flink jobs in case of timeout or error, preventing any resource leak in the minicluster.

![SQL Editor: a SELECT over demo_orders_5_shipped returning ten rows in 12 ms, the schema browser listing the Flink tables and Kafka topics, and the engine that answered shown as FLINK on the result](img/sql-editor.png)

## 5. Visual Query Lineage
- **Interactive Graph**: A custom SVG dependency graph visualizing the relationships between topics, tables, and views. Pointer, touch and keyboard driven (arrows pan, `+`/`−` zoom, `0` resets, Tab moves between nodes, Enter opens one).
- **Resolved by Flink, not guessed**: Dependencies come from Flink's own parser walking the resolved operation tree, so a windowed source (`FROM TABLE(TUMBLE(TABLE orders, …))`), a quoted identifier or a multi-statement script is read correctly. A statement that names a topic rather than its table (`FROM "demo.orders"`) lands on that table's node, including on the lexical fallback. When a statement cannot be resolved — a table that no longer exists — the graph falls back to a lexical scan and **says so** above the graph, because a missing edge and an absent dependency look identical.
- **Query Runtime**: The lineage service can inspect the in-memory jobs held during synchronous reads. Continuous `INSERT INTO` submission and the dashboard job table are unavailable; see [the INSERT scope](../INSERT-SCOPE.md).
- **Node Inspector**: Click on any node to view detailed information, such as the table schema or topic type.

## 6. Message Propagation (Stream Flow)
- **Message Tracing**: Trace the path of a specific message across multiple Kafka topics by searching for a key or pattern.
- **Advanced Targeting**: A dot path (`order.items[].sku`), **JSONPath** (`$..id`), **XPath** (`/order/id`) or a single Kafka header (`header:correlation-id`). Left empty, the search covers the record key, the payload and every header — a correlation id very often travels only in a header.
- **Exact Record Key**: Compares the whole Kafka key and scans only the partition the default partitioner would have chosen — a fraction of the work, and what "find record X" actually means.
- **Regular Expression Support**: Flexible matching using standard regex syntax. An invalid regex or a malformed path is rejected with its reason, never silently degraded into a substring search.
- **Time-Based Filtering**: Narrow the search to a time window. Topics whose newest record predates the window are skipped outright and named — nothing inside the window could have matched them.
- **Parallel Scanning**: Concurrent scanning with managed resource limits. Without target topics, the **most recently active** topics are read first, up to `explorer.stream-flow-max-topics`.
- **Streamed Results**: Hops appear on the graph as they are found, with live progress; stopping the scan keeps what was found rather than discarding it.
- **Honest Coverage**: Every trace states how many topics and messages were read, why it stopped, and *which* topics were never reached. An empty result reads as "not in the window I scanned", never as a bare "not found".
- **Continue, don't restart**: A trace stopped by its time budget resumes on the topics it never read, merging the new hops into the same chain.
- **Compare Two Traces**: Put two keys side by side — shared topics, topics only one of them reached, and the per-hop latency difference. Hop latencies are compared, never absolute timestamps: two keys processed an hour apart have nothing to say to each other in the absolute.
- **Chronological Visualization**: Interactive graph of the chain, with the slowest hop and any clock skew marked. Pointer, touch and keyboard driven (arrows pan, `+`/`−` zoom, `0` fits, Tab moves between nodes).
- **Shareable & Exportable**: The whole criterion round-trips through the URL, so a trace pasted into an incident ticket reruns exactly as it was. Hops export to CSV, or to JSON carrying the criterion, the coverage and the warnings.
- **Two-Way Links**: A hop opens the Topic Explorer on the same search; a message in the Topic Explorer traces its key across the cluster. The command palette (⌘K) offers to trace any text that is not a known topic.

![Stream Flow: key ORD-1042 traced across six topics, the chain drawn from first sightings, each hop carrying its latency from the previous one, the slowest highlighted, and an evidence table giving partition, offset and payload for every hop](img/stream-flow.png)

## 7. Data Model (Deduced Entity-Relation Diagram)
Pick a set of topics and read them as a schema. Each topic becomes an entity card carrying its inferred columns; the relations between them are deduced from key-column names and drawn in crow's-foot notation between the exact column rows they connect.

- **Every edge is a claim, and says so**: Kafka has no foreign keys, so a relation is graded `HIGH` (the referencing column and the target's own key agree), `MEDIUM` (a name match alone) or `LOW` (only a shared key column), and carries the evidence in plain words. The line style means confidence and nothing else — cardinality is carried by the crow's foot, so the two never compete for the same channel.
- **The key column is detected, never invented**: an entity with no id-like field simply has no key. Words merely ending in "id" (`paid`, `valid`) are not identifiers, and a name echoing its own topic (`order_id` on an orders topic) is identity rather than a reference.
- **A column that reads as a foreign key but produced no relation is flagged** (`?`), rather than being indistinguishable from an ordinary column — a diagram that looks incomplete should say why it is. The message states only what is checkable: no selected topic carries that name.
- **The confidence legend is also the filter**: each grade is a checkbox with its count, so a model rich in name-only matches stops drowning the edges the target's own key actually supports. It hides lines without rearranging the diagram, and a relation hidden from the graph is still listed in the inspector, marked.
- **A relation opens as a query**, and so does a subgraph: a `HIGH` relation *is* a join predicate, and this is the only place in the application where that predicate is already known. Add several entities to a join set and get one query joining all of them, built so every `JOIN` predicate cites a table already introduced. It **refuses rather than inventing a predicate** — a set the deduced relations do not connect has no join, and the entity that cannot be reached is named.
- **Reading a large model**: entity headers are tinted by topic domain, entities no relation touches are set aside rather than diluting the graph (counted, still inspectable), a minimap appears *only* when the graph overflows the viewport, and a "jump to an entity" search centres one by name. A field-highlight box answers "who else carries this key?" without a request.
- **Shareable, saveable, exportable**: the selection round-trips through the URL so a model replays on open; named selections are kept by the browser; and the diagram exports as SVG, PNG or a Mermaid `erDiagram` — the textual one existing for what the images cannot do, be re-read and diffed. Every export carries the coverage line and states what is *not* drawn, because a diagram detached from the app cannot be interrogated.
- **Bounded, and it says so**: 30 topics per run by default and 20 s per topic. The budget is a field on the panel, bounded by a server ceiling (`explorer.data-model-max-topics`, 100) that the page *reads* rather than mirroring — 30 used to be a constant written on both sides, so raising it took a rebuild. A topic that yields no schema or whose read fails costs that topic — reported with its reason — never the model.

![Data Model: four topics read as tables — customers, orders, payments and shipments — with three deduced relations drawn in crow's-foot notation between their key columns](img/data-model.png)

## 8. Advanced Topic Comparison
- **Side-by-Side Analysis**: Compare messages from two Kafka topics in independent columns.
- **Shared SQL Template**: Apply identical logic to both topics using a shared Flink SQL editor with `{topic}` placeholder support.
- **Time Synchronization**: Linked time range filters for temporal correlation between datasets.
- **Intelligent Diffing**: Specify an ID column to highlight value discrepancies and identify missing records across topics.
- **Live Metrics**: Real-time display of message counts and throughput (msg/s) for the selected topics and time ranges.

## 9. Automated Functional Audit
- **Asynchronous Auditing**: Launch long-running cluster-wide audits in the background (dedicated executor, bounded per-topic parallelism).
- **Technical Health Checks**: Automatic detection of "poison messages" (malformed JSON/XML) and exact record counting via the direct Kafka SELECT engine.
- **Duplicate Detection**: In-process scan (up to 10 000 messages per topic) counting keys that appear more than once, based on common ID fields (e.g., `id`, `order_id`, `*_id`).
- **Functional Flow Analysis**: Automatic grouping of topics into logical business processes (using naming conventions) to visualize throughput and drop-off rates across steps.
- **Latency Measurement**: Average delta between Kafka record timestamps of messages sharing the same `id` across successive topics in a flow, computed in-process.
- **Audit History**: Persistence of audit reports into a dedicated Kafka topic (`internal.audit.history`) for long-term tracking.

![Cluster Audit: 28 topics, 2 critical and 3 warning, a health score of 89%, the scope of the run stated, and a per-topic table carrying each finding](img/audit.png)

## 10. Security & Robustness
- **XXE Protection**: Strict disabling of external DTD entities for all XML parsers (Schema Inferrer, UDF, Formatter).
- **SQL Validation**: Whitelist of authorized commands (`SELECT`, `EXPLAIN`, `CREATE TABLE`) to prevent destructive DML operations.
- **Credential Masking**: DDL shown in the UI (topic detail, DDL preview, lineage) has SSL passwords and SASL/Confluent secrets redacted.
- **Connection Management**: Clean lifecycle of the Kafka AdminClient, consumers, producers and thread pools; heavy metadata calls are cached (30s) to keep dashboard polling cheap.
- **Guarded Cluster Repointing**: Changing the Kafka connection while an audit, a Flink job or a live Process Mining session is still running is refused (HTTP 409) and the response names what is running — one report must not describe two clusters. The refusal can be overridden explicitly; what was already running keeps reading the previous cluster.
- **Failures That Stay On Screen**: An error that needs acting on is shown as a panel with the server's own message — readable title, hint, raw text one click away — not a toast that fades in three seconds.

## 11. Process Mining & AI Analysis (LLM)
Kafka Explorer integrates AI to analyze message flows and detect anomalies:
- **Automatic Field Profiling**: Detects `CORRELATION_ID`, `TIMESTAMP`, and `STATUS` fields across topics. A run that **could not happen** — no API key, an endpoint that did not answer, an answer that would not parse — is reported as that, with its cause, rather than as a profiling that found nothing: the two look identical from outside and send you to opposite places, one to the cluster and the other to the model.
- **Flow Reconstruction**: Generates Mermaid flowcharts of your business processes.
- **Anomaly Detection**: Identifies sequence breaks, temporal delays, and structural inconsistencies.
- **Audit checklist**: A built-in library of ready-to-use audit prompts (ordering, duplicates, orphan flows, latency/SLA, schema drift, missing required fields, invalid status transitions, error/retries, amount outliers, PII exposure, correlation integrity). Tick the checks — plus an optional free-form instruction — to focus the LLM on a specific audit, in both snapshot and live modes. Audits that need a field the profiling step didn't detect (e.g. amount outliers with no `AMOUNT` field) are greyed out automatically. Served from `GET /api/process-mining/audit-templates`.
- **Multi-Provider Support**: Compatible with **OpenRouter** (the default — one key in front of most hosted vendors, so `OPENROUTER_API_KEY=sk-or-v1-…` is the whole setup), **Claude (Anthropic)**, **Open Source models** (llama.cpp's server through the `LLAMA_CPP` provider — `bin/local-ai-stack.sh` runs it with Qwen 2.5 beside TimesFM and the Timestral shadow — or any OpenAI-compatible API), and **SpectraLLM** (self-hosted private RAG/fine-tuned models — `compose/spectra-hub.yml` runs the pair from published images, nothing built locally, with overlays for a GPU, memory limits, or having SpectraLLM index the topics themselves — and a smaller 3B model for a laptop via four `.env` lines). See the [LLM provider guide](LLM-PROVIDERS.md). On OpenRouter you need not know a model's name: Settings lists the models that fit this deployment — text output, schema support, a context window large enough for the prompt budget — cheapest first, with what each would cost per analysed window, and **Test tries one without saving it**.
- **It says what leaves your machine, and what it cost**: both pages that call a model state which of four cases applies — it stays on this host, no retention (enforced by OpenRouter's routing), retention allowed, or governed by the endpoint's own terms — and a policy is only asserted where this application can actually impose it. Beside it, the tokens and the **real price** the provider reported for the call and for the run — never an estimate, and the one projected figure that does exist, on the model picker, says so where it is shown; a live session can be given a spend cap (`CLAUDE_SESSION_COST_LIMIT_USD`) and stops itself when it is reached.

## 12. Demo & Sandbox Environment
`setup-demo.sh` seeds **79 topics** automatically (81 with Schema Registry), so every feature on this page has a dataset to run against. Each stack runs it for you — `docker compose up -d` and it is there. It seeds once and skips afterwards, but the skip is checked against the **data** and not only against the marker topic that records it: a topic never expires and the records it vouches for do, so a stack brought back up past their retention would otherwise come back with every topic name and nothing in any of them.

Every business record carries a **record key** and **Kafka headers** (`correlation-id`, W3C `traceparent`, `source-system`, `event-type`, `produced-at`). Without them, exact-key tracing, key-partition narrowing, header search, log compaction and the audit's key-based duplicate detection would have nothing to run against.

- **6-Step Order Pipeline**: Sequential topics (`demo.orders.1.received` to `6.delivered`), **3 partitions each**, keyed by order id. `ORD-101` walks all six steps with a real pause between hops — the 3 → 4 hop is deliberately three times slower, so **Stream Flow** has a genuine bottleneck edge to highlight. `ORD-102` is rejected at step 2, giving the flow a drop-off.
- **Header-only correlation**: `demo.payments.authorized` / `.captured` and `demo.shipments.dispatched` / `.delivered` carry their own `PAY-…` / `SHP-…` references and **never mention the order id in their payload** — only in the `correlation-id` header. Trace `ORD-101` and they join the chain if, and only if, *search headers too* is on.
- **Key partitioning**: `demo.orders.nested` has **6 partitions** and is keyed by order id, so *only this key's partition* on an exact-key search visibly narrows the scan (murmur2 routing) instead of being a no-op on a single-partition topic.
- **Real time windows**: `demo.iot.sensors` holds 144 readings from 8 sensors, one per minute over the last ~2h24, with a few out-of-range `ALERT` values. Its `event_time` is genuinely spread, which is what makes `TUMBLE` / `HOP` return several buckets — and what makes a Prometheus **GAUGE / SUMMARY** metric move. `demo.orders.nested` spreads its `event_time` over ~2 hours for the same reason.
- **JOINs & Reference Data**: `demo.customers` is **log-compacted** and keyed by `customer_id`; `C-002` is produced twice, so the topic shows what compaction keeps.
- **XML Processing**: `demo.orders.xml` holds four documents of two shapes — including a nested one with attributes, a contact subtree and a shipping address — to test the `XmlExtract` UDF and XPath predicates.
- **Complex JSON**: `demo.orders.complex` and `demo.orders.nested` (20 documents, 3 levels deep) for **Schema Inference**.
- **Poison Messages**: `demo.errors.poison` covers the four kinds of unreadable the app reports differently — truncated JSON, plain prose, unclosed XML, invalid UTF-8 (flagged as *binary*, which no text search can match) and an empty payload. Two truncated records also sit inside `demo.orders.3.enriched`: a poison check that only ever runs against a topic named "poison" proves nothing, so the **Cluster Audit** reports one CRITICAL topic inside an otherwise green flow.
- **Consumer groups**: two on `demo.orders.1.received` — `demo.orders.processor` is caught up, `demo.orders.reporting` read four records and left, so records wait with no member assigned. That is the STALLED shape the audit grades CRITICAL and the one the delay-in-time KPI is proposed for; before this, a fresh demo cluster had no consumer group at all and four features had nothing to show. The delay in *time* grows on its own while the stack stays up, which is exactly what the metric is about.
- **Duplicates**: `ORD-103` and `ORD-105` are redelivered identically on `demo.orders.1.received`, the way an at-least-once producer retries — the audit's duplicate detection has a real finding instead of a clean-room zero.
- **Avro & Schema Registry** (`compose/schema-registry.yml` only): `demo.avro.orders` and `demo.avro.customers` register a `<topic>-value` subject, which is what makes `AvroSchemaInferrer` classify them as AVRO and derive their columns from the registry rather than from sampling. Seeded by `setup-demo-avro.sh`; it exits cleanly if the registry is unreachable.
- **ksqlDB → Flink migration (opt-in)**: `setup-demo-peage.sh` seeds five toll-road topics under their production names — exit passages, a counter referential and its transactions, classification flows — for the [migration examples](QUERY-EXAMPLES.md#ksqldb--flink-migration-péage): the ksql2flink laboratory's queries rewritten for the embedded engine. No stack runs it, so the counts above do not include them.
- **Supply Chain 2.0 (Complex Process)**: A 20-step massive pipeline (`demo.sc.01.order.placed.out` to `20.delivered.out`) involving 60 topics. It features evolving nested JSON payloads (adding payment, fulfillment, quality control, and logistics data incrementally) to demonstrate advanced **Schema Inference** and **Stream Flow** across complex architectures. Each step is stamped 90 s after the previous one.

Seeding is batched — one producer per topic, not one per message — and topics are created 8 at a time. Two knobs: `DEMO_HOP_DELAY` (seconds between the traced pipeline's hops, default 2; set to 0 for the fastest seeding, at the cost of flat hop latencies) and `DEMO_PARALLEL` (concurrent Kafka CLI processes, default 8).

## 13. Kafka 4 / KRaft Observability
- **KRaft Controller Quorum** (Cluster page): metadata-log leader, epoch and high watermark, plus a voters/observers table with per-replica lag and last fetch / last caught-up timestamps. Hidden automatically on Zookeeper-based clusters.
- **Client Groups** (Cluster page): every registered group with its type — `CLASSIC`, `CONSUMER` (KIP-848), `SHARE` (KIP-932 queues) or `STREAMS` — and state.

![Cluster page: the KRaft controller quorum with leader, epoch, high watermark and per-replica lag, above the client groups table showing consumer, classic, share and streams groups](img/cluster.png)
- **Feature Versions** (Cluster page): finalized vs broker-supported version for each cluster feature (`metadata.version`, `group.version`, `share.version`, …) with an *Up to date / Lagging* badge.
- **Incomplete-upgrade detection** (Audit page): if the finalized `metadata.version` lags what every broker supports (a rolling upgrade that was never finalized with `kafka-features.sh upgrade`), the audit report raises a dedicated warning banner.
- **Prometheus quorum gauges** (`/actuator/prometheus`): `kafka_quorum_leader_id`, `kafka_quorum_leader_epoch`, `kafka_quorum_high_watermark` and `kafka_quorum_replica_lag{replicaId,role}` — alert on a lagging voter or a controller failover.
- **KIP-848 rebalances**: the live Process Mining consumer uses the next-gen incremental rebalance protocol (`kafka.consumer-group-protocol: consumer`, env `KAFKA_CONSUMER_GROUP_PROTOCOL`), which every bundled Docker stack already set explicitly and which is now the shipped default. It **requires Kafka 4.x brokers** — against an older one, set `classic`, which works with any broker version.

## 14. Metrics & Contextual KPIs
Any query the engine can run becomes a Prometheus series, scraped from `/actuator/prometheus`.

- **Four Prometheus types**: `GAUGE` (point-in-time), `COUNTER` (cumulative, delta-tracked between polls), `HISTOGRAM` (Prometheus-native buckets) and `SUMMARY` (client-side p50/p75/p90/p95/p99). Series are `explorer_metric_{gauge,counter,histogram,summary}`, tagged `metric_id` / `metric_name` / `metric_type` plus every non-`metric_value` column the query returns.
- **Three templates beside raw SQL**: `TOPIC_COUNT_DELTA` (the gap between two topic counts — a silent drop between two steps), `TOPIC_TRANSIT_LATENCY` (the delay between a source and a target topic, correlated on a key) and **`CONSUMER_TIME_LAG`**.
- **Lag in time, not only in records** (`CONSUMER_TIME_LAG`): the age of the oldest message a consumer group has not read. The same 4 000 messages are four seconds of traffic on one topic and four days on another, and only the second wakes somebody — so this is the backlog in the unit an operator acts on. The only template that runs no SQL: the position lives in `__consumer_offsets` and the age is a record timestamp, neither of which is in a payload. Bounded to 64 partitions and an 8 s budget per refresh; a partition whose record could not be read is reported as **unknown, never as zero** — zero means "caught up", and a gauge saying so while nothing could be read silences the alert it exists to raise.
- **The delay is measurable from the Topic Explorer too**: the Consumers tab has a per-group "how long has it been waiting?" button — on a button rather than on load, since it reads a record per lagging partition where the rest of the panel reads metadata. A partition that could not be read shows *not measured*, and a partial measurement says the value is a floor rather than a maximum.
- **Consumer lag in records** is exported separately and without any SQL: name the topics in `explorer.lag-metrics-topics` and Prometheus gets `kafka_consumer_group_lag`, `kafka_consumer_group_assigned_members`, `kafka_consumer_group_partitions_without_commit` and `kafka_consumer_group_lag_last_success_timestamp_seconds` — the last one so an alert can require that the value it fires on was actually measured recently. Setting `explorer.lag-metrics-time` adds `kafka_consumer_group_lag_seconds` for the same topics — the backlog in time. That one is *removed* rather than frozen when a refresh cannot measure it: an age that stops being measured does not stay roughly right the way a count does, it gets more wrong every minute.
- **KPIs suggested from what the cluster was observed doing**: a "Suggested for this cluster" panel derives proposals from three available observations: the **cluster audit** (flow hops it timed, throughput drops, duplicates, the busiest topics, consumer findings), **Stream Flow traces** run in this browser (per-hop latency, end-to-end completeness), and a validated **Process Mining field mapping** (which names each topic's real correlation key, sharpening every card that needs one, and its status field, which becomes a KPI with one series per status value). Three rules govern it — every card names the run and measurement it rests on; thresholds are multiples of something measured and say which, or there is no threshold at all; and nothing is created, the card opens the editor pre-filled for a preview and an explicit save. With no audit and no trace, the panel says nothing has been measured yet and links to the two pages that change that, rather than concluding the cluster needs no KPI.
- **Live charts and status**: each metric card shows its recent history, its warning/critical thresholds and why it is pending — the usual cause being a missing `AS metric_value` alias, not a resource problem.

![The Metrics page: two configured metrics above the KPIs derived from this cluster — each card carrying the audit measurement it rests on and the multiple its thresholds come from](img/metrics.png)

![The forecast panel of the Metrics page: one series in observation, its 80 % interval and the threshold it is judged against on the chart, the decision beside the sentence saying where the series stands, then its four steps](img/metrics-forecast.png)

## 15. Dead Letter & Retry Supervision
A page of its own for the topics named `.DLQ`, `.DLT` or `retry` — because they are the one family
this application must read backwards. Everywhere else a curve that climbs is a sign of life; on a
failure queue it is loss, and a silent queue is the good news. The dashboard lists these topics
among the others, sorted by name, with a verdict written the other way round; this screen groups
them (dead letters first, retries after), sorts by volume, and says so in their own terms.

- **Two sparklines per queue, because neither answers alone.** *Arrivals* is what landed in the
  queue, bucket by bucket, counted from offsets — clicking a point opens those messages in the
  Topic Explorer, the same gesture the dashboard already offers. *Share of source* is the same
  buckets over what the queue's source topic produced: the failure rate. Forty failures an hour is
  a catastrophe on a fifty-message-an-hour flow and a rounding error on a busy one, and an absolute
  count cannot tell you which.
- **No new measurement.** Both series come from `GET /api/dashboard/activity`, which takes a list,
  and the ratio is computed in the browser. The queues travel in one call and the sources in a
  second, for the rows on screen only — the endpoint measures at most
  `explorer.activity-max-topics` (100) per request, and asking for both at once halved how many
  queues a cluster could rank. What has already been read is not asked for again.
- **The source is derived from the name and then verified against the cluster.** Exactly, where the
  convention allows it (`orders.DLQ` → `orders`); by inference where a step-numbered convention
  makes the bare prefix a name nothing carries — `demo.orders.2.dlt` pairs with
  `demo.orders.2.validated`, the only topic under that prefix that is not itself a queue, and the
  row says *inferred* because the whole rate rests on that guess. Where several topics sit under the
  prefix the screen names them and pairs nothing: choosing one would compute the rate against part
  of the traffic. A chained queue pairs with its immediate feeder rather than the head of the chain.
- **A bucket with no traffic upstream is drawn as a hole, not as zero.** A rate of nothing is not
  zero, and a flat line there would claim nothing failed where the truth is that nothing was in
  flight. Buckets the source cannot explain are counted and reported — a queue lags its source by
  one hop — instead of being absorbed into the average.
- **The percentage scale has a 1 % floor**, and the chart says when the floor is what set it: an
  own-peak scale is right for counts, which have no unit, and would draw a mountain for a 0.3 %
  failure rate.
- **A verdict per row** — *quiet*, *retrying*, *receiving*, *surging* or *not measured*. "Surging" uses the same
  trend rule the dashboard applies to any topic (the last bucket against the window's median), so
  there is one definition of "this is climbing"; what differs is the conclusion drawn from it. A
  topic the broker could not answer for is *not measured*, never *quiet*.
- **Opening a row says what is failing, and who is fixing it.** *What is arriving* groups the
  queue's most recent records by a field — `failure_reason`, `exception`, `original-topic`,
  whichever the producer writes — which is what separates a service outage from a batch of
  malformed messages. It is a sample and says so: twenty records is not the window the curves
  cover, and a record that does not carry the field is counted as not carrying it, so two out of
  twenty read as 10 % rather than 100 %. *Who drains it* is the Topic Explorer's consumers panel:
  a queue taking ten messages an hour with a consumer behind it is healthy, and the same queue with
  no assigned member is a leak. Both are read when the row opens, never with the table.
- **A retry queue is read as a retry queue.** A retry that fills and drains is a system doing its
  job; what is a loss is what escalates out of it into the dead letter. The verdict says so — a
  retry whose dead letter stayed empty reads as *retrying*, one that escalated says how many and to
  where — and the escalation target is deduced from the pairing already computed, never asked of the
  cluster.
- **The screen state travels in the URL** — window, filter, sort, opened row — so "look at this
  queue over seven days" is a link you can send during an incident. Reading preferences stay local
  to you.
- **A queue becomes an alert in one click.** "Alert on this rate" opens the metric editor
  pre-filled with the second curve itself — the queue over its source, counted from offsets since
  the previous refresh. No threshold is proposed, because nothing here has been measured over time
  and a round number would be an invention; and nothing is created until you preview and save.

![The Dead Letter & Retry page: three failure queues with their arrivals and the share of their source topic that represents, one of them reporting an ambiguous source rather than guessing](img/dead-letter.png)

## 16. MCP Server (agent access) — off by default
The analysis layer of this application, exposed to an LLM agent over the Model Context Protocol.
Not a tenth Kafka MCP server: the surface those expose is the `AdminClient` translated into
JSON-RPC — `list_topics`, `consume`, `describe_consumer_group` — which answers none of the
questions an engineer actually asks. What is exposed here is SQL over vanilla Kafka, schema
inference, and the correlation tools; the Kafka control plane is deliberately delegated elsewhere.

**Two protocol revisions on one endpoint.** `/mcp` speaks MCP 2025-11-25 (and the three before it, with
a session) and MCP 2026-07-28 (stateless: `server/discover`, the version and capabilities on every
request), told apart by the `MCP-Protocol-Version` header. The 2026 server is built from the same,
already guarded tool specifications, so quarantine, the runtime switch, the rate limit, DLP and the
audit trail cover both, and the bearer, TLS and `Origin` checks run before routing. On 2026-07-28 the
server also declares the Skills extension (`io.modelcontextprotocol/skills`) and answers `skills/list`
and `skills/get` for its five `kafka-*` skills; 2025 clients read the same list from `kex://skills`.

For an interactive, source-backed walkthrough of Skills, Tools, Resources, Prompts and
the Kex-anHarness → KafkaExplorer call graph, open **MCP → MCP Guide** in the app,
or read the [public illustrated guide](mcp-guide.html).

Full specification: [`SPEC-MCP.md`](../SPEC-MCP.md). What has been built of it, and why:
[`docs/notes/mcp-server.md`](notes/mcp-server.md).

- **Off unless you turn it on** — `explorer.mcp.enabled` ships `false` and drives the transport
  too, so there is exactly one switch and no endpoint bound by a default nobody set. **Read-only
  when on**: `explorer.mcp.readonly` ships `true`, and it is enforced at *registration* — a
  mutating tool is not a bean, so it is neither listed nor invocable, whatever a prompt argues.
- **And turning it on is not enough to open it.** `/mcp` wants a bearer token
  (`EXPLORER_MCP_AUTH_TOKEN`) over TLS (`explorer.mcp.require-tls`, on by default): with no token
  configured the endpoint answers **503** rather than serving, and a cleartext request is refused
  with **426** — a bearer token over plain HTTP is a bearer token given away. The token is never
  kept as such: its SHA-256 fingerprint is the identity the call trail carries and the one
  quarantine and the rate limit bite on, so an agent cannot shake either by reconnecting. It is a
  static credential an operator distributes by default; `explorer.mcp.auth-mode=oauth2` replaces it
  with OAuth 2.1 — JWT access tokens from your identity provider checked for signature, issuer,
  expiry, RFC 8707 audience and the `mcp.read` / `mcp.admin` / `mcp.audit` scopes, configured by one
  block (`explorer.mcp.oauth.*`), read-only by construction, a 503 when the provider is unreachable
  ([guide](mcp-enterprise-auth.md)). The same token covers every state-changing `/api/mcp/**` call; the console's
  own reads stay open, like the rest of this application, which authenticates nobody.
- **Every answer says what it did not read.** A `coverage` envelope travels with each response:
  topics scanned, topics **named** that were not, records read, why the pass stopped, and a resume
  token. This is the point of the whole module. An empty array is the one shape a language model
  reads as "it does not exist", while the truthful sentence is usually "it was not in the part I
  looked at" — and no other Kafka MCP server puts that difference in the payload.
- **A measurement that failed is never zero.** Values that a broker may decline to answer arrive as
  `{"value": null, "measured": false, "reason": "..."}`, never as a `0` a model would publish as a
  fact, and never as a bare `null` it would resolve to the same thing.
- **Follow one key across the cluster, in one call.** `kex_trace_key` returns the ordered hops a
  business key took, the latency between each and the hop where the time went; `kex_resume_trace`
  continues a pass that ran out of budget, and `kex_compare_traces` puts two keys side by side and
  reports the *differences* per hop — two keys produced at different moments have every timestamp
  different, so the absolute numbers are noise shaped like signal. Every other Kafka MCP server
  answers this question with N `consume_messages` calls and the model's own correlation.
  A hop that appears to precede the one before it is reported as clock skew, in a sentence, rather
  than hidden or "corrected".
- **Consumer lag with the verdict, not just the number.** `kex_consumer_lag` grades every group on
  a topic — `CAUGHT_UP`, `BEHIND`, `STALLED`, `PARTIAL`, `AHEAD`, `UNKNOWN` — because the reading is
  what an agent gets wrong: a lag of zero on a group with no assigned member is not "up to date",
  it is nothing reading a topic that is not moving. The record count and the *age* of the backlog
  fail independently, so a known backlog of 40 000 records whose age compaction has made unknowable
  says exactly that instead of reporting a zero for the half that failed.
- **Operational diagnostics for supervising agents.** Six higher-level read tools compose those same
  measurements instead of making the client reconstruct them from raw Kafka primitives:
  `kex_process_health` summarizes an ordered process, `kex_topic_activity` returns aligned offset
  activity without consuming records, `kex_diagnose_consumer` turns one group standing into an
  actionable diagnosis, `kex_flow_health` finds the largest measured drop between adjacent stages,
  `kex_compare_process_state` verifies a fresh measurement against a previous `measurementId`
  (or a legacy caller-supplied baseline), and `kex_incident_evidence` packages the measured facts
  for an incident workspace.
  None of them calls a model, and a missing measurement remains UNKNOWN rather than becoming zero.
- **Dead-letter diagnosis.** `kex_dlq_diagnosis` measures arrivals and their recent trend, and
  compares the DLQ with an explicitly supplied source topic over one aligned activity window.
  Its error signatures, repeated keys and affected partitions describe only a bounded sample of
  recent records. Missing or incomplete measurements never become zero failure rates.
- **Business impact, cluster health and what changed.** `kex_catch_up_estimate` says whether a group
  will absorb its backlog and when, at the measured rates — or why there is no estimate;
  `kex_pending_business_keys` counts the distinct business keys waiting in the unconsumed range (a
  minimum when the range exceeds the read budget); `kex_consumer_progress` says, partition by
  partition, whether committed offsets advanced since an instant. Rates come from a short history of
  complete offset readings (`explorer.mcp.lag-history-directory` to share it), so a first call
  answers "not measured" with that reason. `kex_cluster_health` reports offline, under-replicated and
  below-min-ISR partitions and the brokers against `explorer.mcp.brokers-expected`;
  `kex_recent_changes` reports configuration, partition, offset-reset and membership changes between
  two readings, and says from when it has been watching. `kex_deployment_events` lists the
  deployments a CI/CD pipeline publishes to the topic named in `explorer.mcp.deployments.topic`,
  with the `componentId` and `commit` each event declares (filterable by component);
  without one it answers `NOT_CONFIGURED`, since Kafka itself knows nothing of deployments.
- **The first write tool, behind every lock.** `kex_dlq_replay` republishes a bounded DLQ range to
  the source declared in `explorer.mcp.dlq-routes` and nowhere else. It is registered only with
  `explorer.mcp.readonly=false`, is in the default `approval-required-tools`, simulates first, and a
  real run must carry the simulation's `planDigest` and an idempotency key, so a rerun republishes
  nothing already sent. Records are replayed as bytes.
- **Comparable time windows.** `kex_compare_windows` reads two equal, consecutive, completed
  windows together and reports per-topic offset volumes, rates, quiet buckets, and candidate
  drops between process stages. Its coverage names unread topics; historical lag, latency and
  application errors remain unmeasured rather than being inferred from traffic.
- **The cluster as a model, and a join it refuses to fake.** `kex_deduce_data_model` reads several
  topics as tables and returns entities, columns, the deduced relations and a Mermaid `erDiagram` —
  each relation with its confidence *and the sentence behind it*, because `MEDIUM` means the names
  agree and nothing else does. `kex_build_join` writes the SQL joining them and **refuses rather
  than inventing a predicate**: a selection the relations do not connect comes back with no query
  and the unreachable entity named, which is exactly the mistake a model makes when handed a list
  of tables and asked to join them.
- **An audit an agent can start and read, and KPIs that cite their evidence.** `kex_run_audit` and
  `kex_get_audit` are two calls because a full run takes minutes — and the pair reports what a
  single status could not: that a call *attached* to a run already in flight, whose scope is not the
  one it asked for. `kex_suggest_kpis` proposes metrics naming the run and the measurement behind
  each, and **invents no threshold**: where nothing measured supports one there is no number, only
  what would have to be measured first. "Suggest KPIs for my Kafka cluster" is a question a language
  model answers fluently from nothing, and every number in that answer is an invention about a
  cluster it has never read.
- **Tools, phase 1** — `kex_list_topics`, `kex_describe_topic`, `kex_preview_messages` (bounded and
  redacted, with the partition and offset of every record so any sample can be re-read),
  `kex_infer_schema` (columns, types and a ready `CREATE TABLE`, with the sample size that backs
  them), `kex_schema_drift` (an expected schema — a design contract, an earlier inference — against
  the one inferred from a sample: fields not seen, fields not expected, fields retyped, and
  `INCONCLUSIVE` under a sample floor rather than a verdict drawn from three records), `kex_sql_query` (the whitelist and the engine that actually answered, `FLINK` or
  `KAFKA_DIRECT`, with any predicate the direct reader could not apply), and `kex_list_tables`.
- **A kill switch, and a banner that will not go away.** Lock the surface read-only, switch one tool
  off, quarantine an identity — each takes effect on the next call, because "an agent is hammering
  the cluster" is otherwise answered by a redeploy in minutes. Every switch *narrows*, never widens.
  Every override records who set it and why and **none of them expires**, because the worst failure
  mode of a kill switch is a derogation that outlives its incident and becomes the permanent
  configuration nobody remembers choosing; the console's banner names each live one with its age and
  cannot be dismissed.
- **Approval tokens and a rate limit.** A tool named in `explorer.mcp.approval-required-tools` needs
  a token a human mints from the console — single use, fifteen minutes, bound to that one tool and
  to the caller the operator names, so an approval granted to one agent is not spent by another. And
  a token bucket per identity bounds the *sequence* where the ceilings bound one call: an operator
  clicks, a model loops, and a tool that answers "not found in what was scanned" invites another
  pass.
- **A call trail that survives the ring.** Every call and every refusal is appended to
  `internal.mcp.audit`, and `/api/mcp/calls/replay` reads a window back — saying whether the scan
  reached that window's start, since an empty window the scan never reached and an empty window it
  did are opposite conclusions from the same empty list. A failed append never fails the call; it
  moves a counter the console shows, which is how you learn the trail has holes.
- **The guard is KIP-1318's, in KIP-1318's order.** Resource scope is checked **before** any Kafka
  call — a scope check that runs after the read has already disclosed what it was refusing — and
  the error codes (`-32041` out of scope, `-32046` validation, `-32047` quarantine…) are adopted
  unchanged so an agent trained on that surface can read our refusals. **Scope covers the SQL too**,
  which is not free: a prefix is written in topic terms and a statement names Flink tables, where
  the dots have become underscores, so every source in the query is resolved back to the topic it
  would read and a name that resolves to nothing is refused rather than served. Restricting to
  `demo.` and having one `SELECT` read everything else would be a setting that only looks like a
  boundary.
- **A ceiling clamps and says so.** Ask for a hundred thousand rows and you get the configured
  maximum plus a warning naming the real ceiling — not a refusal, which costs a round trip and
  teaches nothing, and not a silent cut, which hands a model a truncated answer wearing a complete
  answer's shape.
- **Credentials and obvious PII are redacted** on the way out — tool output, resources, and the
  recorded call parameters *before* they are persisted, since redacting only what is displayed
  leaves the secret in the log.
- **Instrumented from the first call.** `explorer_mcp_calls_total`, `_denied_total{guard,code}`,
  `_call_duration`, `_records_scanned_total`, `_output_truncated_total` and
  `_audit_write_errors_total` are on `/actuator/prometheus` alongside the existing series. The
  operator console that reads them — the catalogue of what is exposed *and what is withheld, with
  the reason*, and the live call feed with its refusals — is the **MCP** page of the application
  itself. Its switches need the same token the agents use, since they change what the server does;
  the page takes it from you and keeps it for the tab, never beyond.


Typed process stages are the preferred contract for process-level diagnostics: each ordered stage
binds its Kafka topic and, when applicable, the consumer group that consumes that stage. This avoids
guessing which group belongs to which topic. The legacy `topics + groupIds` form remains accepted
for compatibility but cannot be mixed with typed stages in the same call.

### Dashboard — Top producers and diagnostic quick filters

The **Top producing topics** panel ranks up to five topics by observed produced-offset delta per second, using the same pair of cluster-wide production snapshots as the Dashboard throughput KPI. Each entry links directly to its topic explorer. It displays the actual measurement interval and the number of topics compared. Topics with missing or reset offset measurements are excluded; the panel shows an unavailable state until two comparable snapshots exist. The list is not a ranking by retained message count, and a zero-rate topic can appear when fewer than five topics produced messages.

The **Empty topics** diagnostic action filters the table to topics with a complete, measured retained count of zero, rather than merely revealing all topics. Unreadable counts are excluded. The **Topics that went silent** action filters to topics detected as silent **on the currently measured page**; the selection is frozen when clicked and explicitly labelled as page-scoped, not cluster-wide. Both actions clear conflicting search/hide switches, reset pagination and scroll to the topic table. A visible **Clear quick filter** action restores the full table view. These are in-session shortcuts; they do not overwrite the user's saved topic view.
