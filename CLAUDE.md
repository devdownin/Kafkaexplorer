# CLAUDE.md

Guidance for Claude Code (claude.ai/code) working in this repository.

## What This App Does

Argos Explorer is a Spring Boot + React web application for exploring Kafka clusters and
executing Flink SQL queries against Kafka topics. It provides schema inference, message
navigation, lineage tracking, stream flow tracing, cluster auditing and LLM-assisted process
mining.

## Deep-dive notes — read the relevant one before changing that area

This file is the map. The rationale lives in `docs/notes/`, because almost every odd-looking
choice in this codebase is a fix and the paragraph beside it is the defect it closes. Changing
one of these areas without reading its note is how a correction gets un-corrected.

| Note | Covers |
|---|---|
| `docs/notes/backend-services.md` | Every service in `service/`: Flink engine, Kafka admin reads, audit, process mining, LLM clients, metrics, stores |
| `docs/notes/frontend.md` | The SPA: app shell, design system, form conventions, and the rationale for each page |
| `docs/notes/docker-and-stacks.md` | Compose stacks and their overlays, both Dockerfiles, GHCR / Docker Hub publishing |
| `docs/notes/ci-and-checks.md` | Workflows, the `docs/check-*.py` family, testing strategy, governance and supply chain |
| `docs/notes/configuration-and-routing.md` | Every `explorer.*` / `claude.*` / `process-mining.*` knob, and the SPA routing rules |
| `docs/notes/audits.md` | What each root `*-AUDIT.md` / `*-SCOPE.md` report concluded and left open |
| `docs/notes/mcp-server.md` | The MCP server: the honesty contracts, registration-time read-only, the guard order, and the phase plan |

The audit reports themselves are at the root: `AUDIT-FEATURE-REVIEW.md`, `DOCKER-AUDIT.md`,
`FLINK-JOBS-AUDIT.md`, `INSERT-SCOPE.md`, `METRICS-TWO-QUERY-AUDIT.md`,
`MOBILE-LAYOUT-SCOPE.md`, `PROCESS-MINING-LLM-SCOPE.md`, `PROCESS-MINING-LLM-CALLS-AUDIT.md`,
`SQL-EDITOR-AUDIT.md`, `CODE-SIMPLIFICATION-AUDIT.md`, `MCP-AUDIT.md`, `TIMESFM-FORECAST-AUDIT.md`,
`EMBEDDED-LLM-SCOPE.md`, `METRICS-CREATION-AUDIT.md`, `METRICS-FORECAST-UX-AUDIT.md`,
`PAGES-SIMPLICITY-AUDIT.md`, `METRICS-FORECAST-AUDIT-2.md`,
`SUPERVISION-METRICS-SCOPE.md`, `FLOW-STUDIO-AUDIT.md`.

## Commands

### Backend (Maven / Spring Boot)

```bash
mvn verify                       # The complete gate: Java tests + ESLint + Vitest. What CI runs.
mvn test                         # Java tests only — a fast backend loop, no npm involved
mvn test -Dtest=AuditServiceTest # A single test class
./mvnw spring-boot:run           # Run the app
mvn clean package                # Full build (frontend included via frontend-maven-plugin)
mvn clean package -DskipTests    # No tests; never reaches verify, so the frontend checks are skipped too

# The Process Mining eval against a real model — excluded from every other command on purpose
CLAUDE_PROVIDER=OPENROUTER OPENROUTER_API_KEY=sk-... CLAUDE_MODEL=openai/gpt-4o-mini \
  ./mvnw test -P llm-eval
```

**`mvn verify` is the only command that runs everything.** `npm run lint` and `npm test` bind to
the `verify` phase of the `build-frontend` profile — deliberately not to `test`, which keeps
`mvn test -Dtest=SomeClass` a Java-only loop and leaves `mvn package -DskipTests` untouched.
`mvn verify -DskipTests` skips both suites.

A Maven wrapper is checked in (`./mvnw`, `distributionType=only-script`, so no wrapper JAR in the
tree). Both CI workflows build through it.

### When `packages.confluent.io` is blocked

`io.confluent:kafka-avro-serializer` and `io.confluent:kafka-schema-registry-client` are published
**only** there, not on Maven Central, and `flink-avro-confluent-registry` pulls the schema-registry
client transitively — so behind a proxy that blocks that host, Maven cannot even *collect* the
dependency graph and every goal fails before compiling anything.

`./verify-offline.sh` restores a local compile-and-test loop: it resolves from a Confluent-free
pom, stubs the five Confluent types the code touches, compiles with `javac` and runs the suite
through the JUnit console launcher. It accepts extra ConsoleLauncher arguments —
`./verify-offline.sh "--include-classname=.*LineageServiceTest"`. Use `--include-classname` (a
filter), **not** `--select-class`: the script always passes `--scan-classpath`, and the JUnit 6
launcher refuses both at once.

Two things to know: Avro / Schema Registry paths run against stubs, so those results are
indicative only; and the launcher must be started as
`java -cp … org.junit.platform.console.ConsoleLauncher`, **never** `java -jar` — with `-jar` the
system classpath holds only the launcher, Flink's job-graph deserialization cannot find
`flink-table-runtime`, every SELECT fails to submit and a dozen `FlinkSqlServiceTest` cases fail
for no real reason. CI is the authority: it builds against the real Confluent jars.

### Frontend (React / Vite)

```bash
cd src/main/webapp
npm install
npm run dev     # Dev server, proxies /api to localhost:8080
npm run build   # tsc + vite → src/main/resources/static/
npm run lint    # ESLint (flat config, --max-warnings 0)
npm test        # Vitest (jsdom + @testing-library/react); test:watch for watch mode
```

### Docker

All bundled stacks run **Kafka 4.4 in KRaft mode** (`apache/kafka:4.4.0`, single combined node, no
Zookeeper anywhere). There is **one base file at the repository root** and everything else in
`compose/` is an overlay or a standalone stack.

```bash
docker compose -f docker-compose.yml -f compose/schema-registry.yml up -d  # + Schema Registry
docker compose -f docker-compose.yml -f compose/mcp.yml up -d               # + the MCP server (off elsewhere)
docker compose up -d                                                       # base: broker + app + demo topics
./demo-menu.sh                                                             # asks which demo / images / agent, recaps, checks the key, shows the demo.sh command, runs it (--dry-run, --preset NAME, --yes, --llm openrouter|local, --model ID, --autoroutes)
OPENROUTER_API_KEY=sk-or-... ./demo.sh                                      # everything: + Avro, MCP, forecasts (live traffic + seeded history), SpectraLLM, agent
OPENROUTER_API_KEY=sk-or-... ./demo.sh --no-spectra                         # the same without SpectraLLM and its 4.8 GB of weights
OPENROUTER_API_KEY=sk-or-... ./demo.sh --prebuilt                              # the whole suite from published images: nothing is built (no Maven, no Docker Hub base image)
./demo.sh --forecast                                                        # the forecast demo alone: no key, no SpectraLLM, the agent included (degraded without a key), every variable defaulted
./demo.sh --forecast --prebuilt --no-agent                                  # the same without the agent (it is on by default in --forecast, except --offline)
OPENROUTER_API_KEY=sk-or-... ./demo.sh --forecast --prebuilt                # forecast demo + the agent on OpenRouter, Explorer/forecast/agent images on latest, nothing built
./demo.sh --prebuilt --local-llm                                           # the Explorer AND the agent on the kex-llm image's Gemma 4 E4B: no key, nothing leaves the host
./setup-demo.sh localhost:9092                                             # demo data (79 topics)
./setup-demo-avro.sh localhost:9092 http://localhost:8081                  # Avro topics (needs Schema Registry)
./setup-demo-peage.sh localhost:9092                                       # ksqlDB → Flink migration examples (5 péage topics, opt-in)
```

Building without a local toolchain — always `run --rm`, these are one-shot services, never `up`:

```bash
docker compose -f compose/build.yml run --rm verify    # the full gate
docker compose -f compose/build.yml run --rm package   # JAR into ./target, no tests
docker compose -f compose/build.yml run --rm frontend  # ESLint + Vitest only, no JVM
docker compose -f compose/build.yml run --rm shell     # interactive toolchain
```

`compose/dev.yml` is the hot-reload stack (Kafka + `spring-boot:run` + Vite).
See `docs/notes/docker-and-stacks.md` for what is load-bearing in each of them.

### Windows 11

```powershell
$env:OPENROUTER_API_KEY = 'sk-or-...'
.\demo.cmd                       # the whole suite, as ./demo.sh
.\demo.cmd -NoSpectra            # as ./demo.sh --no-spectra
.\demo.cmd -Forecast              # as ./demo.sh --forecast
.\demo-forecast.cmd              # as ./demo.sh --forecast --prebuilt: + the agent, all on latest, no build; -NoAgent drops it
.\demo-menu.cmd                 # the guided launcher, as ./demo-menu.sh (-DryRun, -Preset NAME, -Yes, -Llm openrouter|local, -Model ID)
.\demo.cmd logs explorer         # also: ps, probe, down, reset
```

`demo.ps1` is `demo.sh`'s twin and `demo.cmd` only runs it with `-ExecutionPolicy Bypass` for that
process, Windows 11 refusing unsigned scripts by default. Docker Desktop is the only prerequisite.
Four rules bind:

- **Edit `demo.sh` and `demo.ps1` together.** Same compose files in the same order, same overrides,
  same precedence (environment > `.env` > `.forecast-stack/.env` > default). A default belongs in
  the compose file; the scripts keep only what the demo overrides or prints, and
  `docs/check-demo-defaults.py` fails a copy, an undeclared override, or twins that disagree on a
  default. It does not read the file list, so a compose file added on one side only is still a stack
  that differs by platform.
- **`demo.ps1` stays ASCII.** Windows PowerShell 5.1 reads a BOM-less script as the ANSI code
  page, so one em dash becomes mojibake in every message that carries it.
- **What it writes is UTF-8 without a BOM, with LF.** It generates `.forecast-stack/.env` itself
  (no bash, no openssl for `bin/forecast-stack.sh`), and a BOM glued to the first key makes that
  key unreadable to Compose and to `demo.sh`. `[IO.File]::WriteAllText` with
  `UTF8Encoding($false)`, never `Set-Content -Encoding UTF8`, which writes a BOM on 5.1.
- **An empty default is left unset**, not set to `''`: Windows has no empty environment variable,
  and the compose files' own `:-` defaults already cover it.

`.gitattributes` checks `*.ps1` and `*.cmd` out as CRLF and the `*.sh` the containers run as LF;
the seeders' entrypoints also strip `\r`, so a CRLF checkout does not break the stack.

### Typical local dev workflow

1. `docker compose up -d kafka` — the broker alone (add `schema-registry` when working on Avro).
2. `./mvnw spring-boot:run` — backend on port 8080.
3. `cd src/main/webapp && npm run dev` — frontend dev server on port 5173.

## Architecture

### Stack

- **Backend**: Spring Boot 4.2.x, **Java 21 target** (`java.version` in pom.xml;
  `requireJavaVersion` accepts JDK 21 or newer). Docker builds with JDK 26 and runs on JRE 25, embedded Apache Flink 2.4.x (`flink.version`).
  Kafka connector `flink-connector-kafka:5.0.0-2.2` — the suffix names the **Flink minor the
  connector was built against**, not a range, and `5.0.0-2.2` runs on 2.4. `5.1.0-2.3` exists, no `-2.4` build does yet. Check Maven
  Central before assuming a bump exists.
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Monaco Editor.
- **Kafka**: `kafka-clients` 4.4.0 (`kafka.version` override in pom.xml, which wins over Spring
  Boot's managed version *and* over what `io.confluent` 8.3.1 pulls transitively — one client
  version across the whole build, never two). Compatible with Kafka 2.1+ brokers on the classic
  protocol. The live Process Mining consumer speaks the KIP-848 protocol
  (`kafka.consumer-group-protocol`, shipped as `consumer`), which **needs a Kafka 4.x broker**;
  `KafkaConfig` falls back to `classic` when the property is absent, so the code default stays the
  compatible one.
- **Build**: single JAR — `frontend-maven-plugin` builds the SPA into `src/main/resources/static/`.

Two JVM warnings are expected on Java 25 and are **not** ours to fix: Flink's shaded Guava calls
`sun.misc.Unsafe::objectFieldOffset` (a Flink-version problem, not a flag to add here), and under
the offline harness Testcontainers' JNA calls a restricted `System::load` (test-only). No
`--add-opens` is added: a flag added pre-emptively outlives the reason for it.

### Backend layers

```
web/          REST controllers (one per domain: Query, Topic, Audit, Lineage, …)
service/      Business logic — FlinkSqlService is the core engine
config/       Spring configuration (Kafka, Flink, Explorer settings, CORS)
domain/       DTOs — Java Records
parser/       JSON, XML and Avro (via Confluent Schema Registry) schema inference
```

**Key services:**
- `FlinkSqlService` — executes SQL against Kafka topics through an embedded Flink `TableEnvironment` (built from `EnvironmentSettings` in `FlinkConfig`; each job runs on an in-process MiniCluster, which is why a finished job's `JobClient` answers "MiniCluster … already shut down" rather than a status); per-request table registration ensures isolation
  - **The slot count and the default parallelism are set together** (`FlinkConfig.tableEnv`), and they are one constant for a reason: a job whose parallelism exceeds the slots available never deploys. `NUM_TASK_SLOTS` was pinned to 8 while Flink's default parallelism is the machine's **core count**, so on any host past eight cores the planner asked for sixteen slots from a TaskManager offering eight, and every subtask sat in `SCHEDULED` until the query's budget expired — no error, no rows, reported as a *timeout*, which is the one classification that does not count toward the circuit breaker and falls straight back to the direct reader. So every Kafka-source SELECT silently answered `engine: KAFKA_DIRECT` while the warmup probe reported a healthy planner, because `SELECT 1` runs at parallelism 1 and needs one slot. Measured on a sixteen-core machine: sixteen subtasks `SCHEDULED`, none deployed, for the whole forty-second budget. Eight rather than the core count is deliberate — this runtime is embedded in the process that serves the UI and has no business taking the whole machine, and a Kafka topic rarely has more partitions than that, a subtask with no partition reading nothing.
  - **Only an engine failure falls back.** `SqlErrorClassifier` splits a planner failure into `USER_ERROR` (parse error, unknown table/column, type mismatch, restricted statement) and `ENGINE_ERROR`; `rejectIfUserError()` returns the planner's own message for the former instead of retrying on the direct reader. Falling back on a bad query is worse than useless — the direct reader only regex-matches the table name out of `FROM`, so `SELECT id, FROM orders` or a misspelled column came back as *rows*, and the planner's precise complaint (with its line and column) was discarded. User errors also don't count toward the circuit breaker, or three typos would disable the Flink planner for the rest of the process. One exception, carried by `AutoRegResult.deferToDirect()`: when a topic exists but schema inference returned nothing, registration is deliberately skipped, so the planner's "not found" is our doing and must still fall back. **A projection that does not fit the sink is the caller's fault by column count as well as by type**: Flink words that one failure two ways — `Different number of columns` and `Incompatible types for sink column` — and only the second was recognised, so one mistake answered 400 through one wording and 500 through the other. The unrecognised one is the commoner: `INSERT INTO <sink> SELECT * FROM <source>` on a generated table carries the computed `proc_time` column no sink accepts, which is exactly why the editor's sidebar names the columns instead. A 500 says the server broke and sends an operator hunting an incident that does not exist — on the one gesture of that page with no fallback to soften it. Two neighbours were added on the same reading: a sink that cannot honour `INSERT OVERWRITE`, and an options hint applied to a view. `FlinkSqlServiceInsertVariantsTest` is where the shapes of an INSERT are enumerated against a real MiniCluster — a column list, a `VALUES`, an aggregate, a join, a CTE, a trailing semicolon, an `INSERT OVERWRITE` — and both of these came out of that enumeration. **And what the streaming planner cannot build is the statement's fault, not the engine's**: an unbounded `ORDER BY` (`Streaming ORDER BY requires the primary sort key to be a time attribute`, worded differently before Flink 2.4) is valid SQL that means nothing on a stream, and so was a correlated `EXISTS` (`unexpected correlate variable`) until Flink 2.4 learned to plan it. Read as engine failures they fell back — to a reader that knows only Kafka topics, which answered `Table 'orders' not found. No matching Kafka topic exists.` about a table sitting in the catalogue, while the planner's real sentence went into `warnings` where nothing reads it. That substitution is the exact thing this classifier exists to prevent: another engine's opinion of a query it was never able to run. `FlinkSqlServiceStatementKindsTest` is the sibling enumeration for the query *kinds* — grouping and `HAVING`, `DISTINCT`, outer joins, subqueries, the set operators, expressions, `VALUES` as a source, bounded ordering and paging, window TVFs and an `OVER` aggregate through the planner rather than the direct reader, the three `EXPLAIN` forms, the `CREATE TABLE` variants, and the whole family the whitelist refuses — and this pair came out of it.
  - **A named read mode is answered by the reader that can honour it.** `readMode` is honoured by the direct reader alone, and while the planner answered nothing it was honoured by accident — every Kafka SELECT fell back. With the engine working, an auto-registered table always starts at `earliest-offset`, so the editor's `Latest` selector returned the *oldest* records to the question "the most recent ones": a plausible wrong answer, which is the worse of the two directions. Passing `latest-offset` to the planner would fix nothing — a Kafka scan starting and bounded at latest reads nothing at all — so the direct reader answers, exactly as it does for the metric templates that ask for it by name. Two guards. The mode must be **named**: `null` falls to `fetchForDirectRead`'s recent branch, so reacting to its absence would route every caller that does not state one — the audit, table previews, most tests — back to the direct reader and undo the engine fix for everybody. And the shape must be one that reader can honour (`MetricService.isSingleTableRead`, called in place rather than copied): on a JOIN or a subquery it would read one table and ignore the rest, so there the planner answers and the result **says the mode was not applied** rather than letting it pass for honoured. **The honoured half carries no warning**, and used to carry one opened by `DIRECT_READER_CAVEAT` — "This query fell back to the direct Kafka reader, which supports neither JOIN nor subqueries." Nothing fell back: this reader is chosen *by name*, which is the rule `WINDOWED_READ_NOTE` already states for the window and that had not been applied here. The caveat also bore on nothing — the branch is guarded by `isSingleTableRead`, so the statement contains neither JOIN nor subquery by construction. And the cost was the third one: the editor's `Offset` selector left on `Latest` is the ordinary exploration gesture, so a yellow `Engine caveat` banner appeared on *every* query, which is exactly what `aQueryThePlannerAnswersCarriesNoFallbackWarning` forbids — a fallback warning that is always there stops being read, and the repli that really is a breakdown then looks word for word the same. The fact is not lost: `engine` answers `KAFKA_DIRECT`, and the editor's engine badge names the read mode as the reason in its tooltip.
  - **Every fallback says why, not only the permanent one.** `engineFailure` was computed at the fallback site, read nowhere and discarded, so a one-off degradation answered `engine: KAFKA_DIRECT`, `error: null`, `warnings: []` — indistinguishable from a query the direct reader was meant to serve. That silence is what kept three separate defects invisible (a connector option refused, a job that could not obtain its slots, a collection loop blocking on its last row): all three read as "the query worked". The latch below could not stand in for it, and not only because it needs three failures — a *timeout* deliberately resets that counter, so the commonest fault here never reaches it. The two sentences are appended rather than substituted: "the planner is permanently out" and "this query fell back because X" are different facts. A deliberate skip is worded as our own decision (`AutoRegResult.deferToDirect` — no schema could be inferred, so no table was registered) rather than by echoing the planner's "Object not found", which would send an operator to check a name that is correct. A user error never reaches this point: `rejectIfUserError` has already returned the planner's message.
  - **A busy runtime is a wait, not a broken engine.** The coordinator serialises access to the Flink runtime, so a long DDL, a submission, or a job being cancelled makes every concurrent caller busy — for as long as that lasts and no longer. `FlinkRuntimeBusyException` was one line of `ENGINE_ERROR_TEXT`, which meant a SELECT fell back to the direct reader; that reader knows only Kafka topics, so asked about a table sitting in the catalogue it answered `Table 'x' not found. No matching Kafka topic exists.` — a confident sentence about a name that is perfectly correct, on a query that succeeds on the next try. It is `SqlErrorClassifier.Kind.ENGINE_BUSY` now, checked before every other pattern (the coordinator's message quotes the operation and the caller, so it can contain a table or rule name that would otherwise decide the classification), and `refuseIfRuntimeBusy` reports the wait — the operation, the budget, and what was holding the runtime, which is the only actionable part — instead of substituting another engine's opinion. **It does not count toward the circuit breaker**, on the same rule a timeout already follows: three such moments, which is what three metrics refreshing together produce every thirty seconds, took the planner out for ten minutes while nothing was wrong with it. Only the planner path changed: a busy runtime raised during auto-registration already reached `executeSql`'s outer catch, which reports without falling back.
  - **The circuit breaker says so, on the queries it affects.** `flinkSelectDisabled` was written in one place and read in one place and surfaced nowhere, so once it latched — for the lifetime of the process — every later SELECT came back as `engine: KAFKA_DIRECT`, without JOIN or subquery support, with nothing saying the degradation had become permanent. A fallen-back result now carries `plannerUnavailableMessage()` in `QueryResult.warnings()`, which the editor already renders above the grid, and `isFlinkSelectDisabled()` exposes the latch. **The latch decays**, which is that revisit: it needed a restart to clear, defensible while the assumed cause was a Flink version defect — a fault that does not repair itself — and wrong for the *environmental* one this repository has since seen trip it (a job that could not obtain its slots, gone the moment the configuration is fixed). Past `FLINK_SELECT_RETRY_AFTER_MS` (10 minutes) one attempt is allowed; it succeeds and `clearFlinkSelectLatch` reopens the breaker, it fails and the counter re-arms. The permit is **consumed at the gate rather than judged by the outcome**, which is what makes the bound true: a timed-out attempt passes through neither the success path nor the counted-failure path, so re-arming there would let a planner that never finishes be retried on *every* query once the interval elapsed. Several threads can pass together and each pay one attempt — bounded, and a lock on the read path would cost more than it saves. A constant rather than a property: no deployment has been named that needs another value. `plannerUnavailableMessage()` says so, since a message still promising a restart would be the stale claim this file keeps removing.
  - **Job mode registers its source too.** `submitJob` went straight to the planner, so the shortcut the sidebar itself proposes — an `INSERT INTO <sink> SELECT … FROM <a topic's table>` — answered "Object not found" until some *other* gesture, a plain SELECT, had registered that source in this process. Only the **source**: `extractPrimaryTable` reads `FROM`, so the INSERT target is excluded by construction and deliberately — deriving a sink schema from an empty target topic yields `raw_value STRING` and an arity failure, which is a worse answer than "unknown table". The guard that admitted only `SELECT` now admits any `INSERT`, past a leading CTE like everything else — **any**, and not `INSERT INTO` alone, because the job-mode guard classifies on the statement's first word and therefore lets `INSERT OVERWRITE` through: that half-acceptance left the same defect standing one keyword over, its source never registered and its correct topic name answered with "Object not found". Letting Flink decide is the right arbitration there — its refusal names the cause exactly (this sink does not implement `SupportsOverwrite`) where a refusal written here would only repeat that job mode wants an INSERT — so what job mode agrees to submit, auto-registration has to agree to serve. **And every source is registered, not only the first**: `extractSourceTables` reads the `JOIN`s beside the `FROM`, because a statement reading two topics registered one and let the planner answer "Object not found" about the other — a name that is perfectly correct, on the shape a JOIN *is*. The primary table stays first, since `deferToDirect` is decided on it and on nothing else: it is the only one the direct reader would read. **A `STATEMENT SET` is submitted too** (`isJobModeStatement`, one definition the read path and the job path share): it is Flink's fan-out — several INSERTs from one source in a *single* job, so one read of the topic — where the equivalent, N submissions, costs N reads and N embedded clusters. **A submission keeps the query id its caller chose** (`resolveQueryId`, as a read already did): the id used to exist only in the response, so a response that never arrived left a job running that nothing could name. And Flink's "only single statement supported" is re-worded to name the two ways out (Run all, or a STATEMENT SET) rather than stating a limit and stopping there. And `AutoRegResult.deferToDirect()` has no meaning here, there being no direct reader to catch the query: an uninferable source becomes a refusal that names the cause and says what to do (write the `CREATE TABLE` yourself), instead of the planner's complaint about a name that is perfectly correct.
  - **The shape of a statement is asked of Flink's own grammar** (`SqlAst`): sources and their aliases, the row cap, the projection item by item, the WHERE split into applicable equalities and the rest, and whether a join, a subquery or a cross join is present. Calcite's `SqlParser` with Flink's factory and dialect, **without a catalogue** — `TableEnvironment`'s parser validates, so it cannot answer about a topic that is not registered yet, which is exactly when the name is needed. Every lexical path stays underneath and answers when the grammar refuses, so a misconfigured parser costs precision rather than a broken query. It fixes by construction what a pattern could not see: an equality under an `OR` is no longer applied on its own (`WHERE a='x' OR b='y'` filtered on `a` alone and returned nothing), a `HAVING` no longer leaks into the row filter, a projection is no longer split on the commas inside a function call, an expression this reader cannot evaluate is refused by name instead of coming back as a column of nulls, and `FROM a, b` is recognised as the cross join it is — the guard forbade the cartesian product under one spelling only.
  - **The two engines are compared to each other against a real broker**, which nothing did: each was tested alone, one against a planner and the other against mocks, so a reader that dropped a predicate or lost a column passed everything. Five shapes and a count, the planner side bounded so the comparison cannot become a timeout.
  - **Every lexical pass reads outside the string literals** (`SqlStatements.outsideLiterals`). A motif applied to the raw statement finds its keywords inside quoted values, and the result is never an error — it is another query than the one written: a `--` in a value truncated the statement when comments were stripped, `'CROSS JOIN'` in a value was refused by the guard, a table named in a value was read as the source (and auto-registered), and a quoted `limit 1` cut the page. The scanner blanks the *contents* of literals and backtick identifiers, keeps the delimiters and preserves every position, so a caller finds its boundaries on it and slices the original when it needs the value. It replaces the private copy `isCreateTableAsSelect` carried, and comment stripping is now the same single pass.
  - **A column qualified by its table or its alias resolves, under its bare name.** `SELECT o.state FROM t o WHERE o.state = 'X'` came back with zero rows — the key `o.state` was sought whole, then walked into an object `o` that does not exist, so every row was rejected — and the projection returned a column of nulls beside it. `tableQualifiers` / `withoutQualifier` / `resolveColumn` strip the prefix only when it is the table's or its alias's, and only after the written path has failed, so a flattened XML key called `o.state` still wins. WHERE, projection, GROUP BY and the aggregates all go through it; the output name is the planner's.
  - **A projection that stopped on its scan ceiling says so**, as an aggregate already did: an empty grid from a filtered read is otherwise indistinguishable from "nothing matches", and on a topic older than the ceiling that is wrong by construction.
  - **A topic's own name is a table name, however it is written.** `demo.orders`, `orders-v1` and `"demo.orders"` all reach the table auto-registration gives that topic (`demo_orders`, `orders_v1`): `withTopicTableNames` rewrites them **before validation** — a bare hyphen is a parse error, not a missing table — on the read path, job submission and `/api/query/validate`. It is the one place the spelling is resolved; every other reader of a table name (`MetricService.TABLE_NAME` and its `metricScope.ts` mirror, `WINDOW_CALL`, `LineageService`'s fallback, MCP's `SqlSourceScope`) only has to *recognise* a quoted, dotted or hyphenated name, never map it. A name is left as written when no topic carries it, when a table already does, or when, bare and dotted, its first segment is a catalogue or database; an `INSERT` target is rewritten only towards a table that exists, sinks never being auto-registered. `DemoQueryExamplesTest` holds the demo's own queries (`docs/QUERY-EXAMPLES.md`, the suggestions `setup-demo.sh` prints, the help page's lessons in `helpContent.ts`) to that rule, against the topics the seeders actually create — edit them together. The screenshot fixtures deliberately keep naming *tables* (`FROM demo_orders_5_shipped`, as the schema browser lists them), and the same test only checks that each is a seeded topic's table. `docs/notes/backend-services.md` has what each reader got wrong.
  - **A window over a Kafka topic is asked of the direct reader by name, not after a failure.** A Kafka source never ends, so a window's last bucket never closes and the collection loop returns only at the row cap or at the budget: a windowed query producing fewer rows than the cap — the ordinary one — could only spend its ten seconds and be answered here anyway, the rows it had already collected thrown away with the timeout. Three conditions, each closing a way of returning wrong rows: the shape must read one source (`MetricService.namesOneSourceOnly`, the structural half of `isSingleTableRead` rather than a second copy of it, since a joined window would have that reader read one table and ignore the rest), the table must be one this application registered from a topic and not one an operator typed (`FlinkTableStore` tells them apart — a definition of theirs may carry the bounded scan and the watermark that let the planner answer), and the statement must not carry its own `OPTIONS(…)` hint, which says what it wants of the source. The result says which engine answered and how to get the other one; the read mode is honoured on the way, so `Latest` and `Earliest` no longer mean two different windows.
  - **A window over a column with no watermark is answered, not blamed on the engine.** Flink refuses to plan `TABLE(TUMBLE(TABLE t, DESCRIPTOR(<col>), …))` unless `<col>` is a *time attribute* — a column some `WATERMARK` clause declares — and it says so wrapped in the Calcite rule that failed, its arguments and the whole `rel#…` tree. That whole block used to be pasted into the editor's warnings behind a sentence about the JOINs and subqueries the query does not contain, and it counted as an engine fault, so three windowed runs latched the circuit breaker and every query of the process lost the planner for ten minutes. `windowNeedsATimeAttribute` names the column, says a watermark is what it lacks, shows the clause, and appends the planner's sentence with the plan stripped (`SqlErrorClassifier.readable`); the counter is left alone, since a table definition is not a broken engine. It still falls back — `kafkaWindowSelect` really does compute that window from the payload's own timestamp field — where an `OVER` over the same column is refused outright, that reader having no `OVER` to ignore it with. With the routing above, what still reaches it is a hand-written table and a statement that bounds its own scan, rather than every topic in the cluster. `docs/notes/backend-services.md` carries the measurements.
  - **SQL comments**: `--` line comments and `/* */` block comments are stripped before any keyword checks. **A hint is not a comment**, and is kept: `/*+ … */` is Calcite's and Flink's syntax for table options (`FROM t /*+ OPTIONS('scan.startup.mode'='earliest-offset') */`), distinguished from a comment by the single `+` after the opening. Stripping it meant no hint an operator wrote in the editor had ever reached the planner — silently, the engine's own log line printing the query without it. What that cost went beyond the editor: the experiment that concluded this connector refuses `scan.bounded.mode` was run through a hint that never left, and the option genuinely refused in the same statement was a different one (see `MetricService`'s `SCAN_STARTUP_EARLIEST`). A query beginning with a comment line is valid.
- `FlinkWarmupService` — one throw-away `SELECT 1` after startup, on a daemon thread, so a user's first query does not pay the ~4 s the planner costs to wake up. Off with `explorer.flink-warmup-enabled: false`. What it proves is narrower than it looks, and `docs/notes/backend-services.md` says why.


- `SchemaInferenceService` — samples messages and delegates to `JsonSchemaInferrer` / `XmlSchemaInferrer` / `AvroSchemaInferrer` (inferred column order is deterministic — `LinkedHashMap`)
- `DdlGeneratorService` — auto-generates Flink `CREATE TABLE` DDL from inferred schemas. `maskSensitiveProperties()` (static) redacts credentials and **must** be applied to any DDL that reaches the UI *or a log*; internal registration uses the unmasked DDL. A format option carries the `value.` prefix when the format does, and the connector rather than taste enforces that. **The `event_time` it adds is watermarked**, five seconds of lateness, and that one line is what makes an event-time construct legal on a generated table at all — an `OVER`, an `ORDER BY` on time, and a window on the statement that bounds its own scan: without it the column is an ordinary `TIMESTAMP(3)` and the planner refuses all three. It is added only when the column is this generator's own; an `event_time` from the payload keeps its inferred type and gets nothing. All three rules, and what they cost when broken, are in `docs/notes/backend-services.md`.
  - Flow latency memoizes `topic → Map<id, first timestamp>` for the run: a topic in the middle of a flow is both a source and a target and was otherwise fetched twice.
  - `FlowAudit.overallHealthScore` is a **0..1 ratio**, not a percentage (the UI multiplies by 100).
  - `totalMessages` sums the per-topic counts actually reported, not `topicSizes`, so the KPI and the table column agree when exact counts ran.

- `SqlQueryValidator` — cross-join and system-table guard, **not** the statement whitelist. The cross-join half now asks `SqlAst`, because `FROM a, b` is a cross join that the text check could not see and the plan heuristic beside it never fired on. It checks the two `ExplorerConfig` switches and returns silently for anything that is not a `SELECT` or an `EXPLAIN` — which is what used to let `INSERT INTO` reach Flink Job mode. That mode is gone, so nothing downstream of this class accepts an INSERT any more; the silent return stays because the rule it states is about *this* guard's scope, not about which statements exist. The whitelist ("Only SELECT, EXPLAIN, SHOW, DESCRIBE and CREATE TABLE statements are allowed.") is enforced by `FlinkSqlService.executeSql`, and this file described the wrong class for it. **`CREATE TABLE … AS SELECT` is refused there**, because that whitelist classifies on the first word and a CTAS is an INSERT wearing a CREATE TABLE hat — on the *read* path, the one that sends every `INSERT` to Job mode. It created the table **and started the job feeding it**, without going through `submitJob`: nothing in the registry, outside `explorer.max-concurrent-jobs`, and with no id for `POST /api/query/cancel/{queryId}` to reach — on a Kafka source, a continuous job nothing can see or stop. The refusal names the two gestures that do the same thing visibly (`CREATE TABLE`, then the `INSERT INTO` in Job mode, which Run all chains). `isCreateTableAsSelect` blanks string literals before looking, since `WITH ('note' = 'as select …')` is an option value and refusing the only DDL this application accepts over the contents of a string would be the false positive that matters. Its `EXPLAIN` probe still swallows unresolved-table errors (it runs before auto-registration, so those are expected), but a **parse** error is rethrown as `IllegalArgumentException`: syntax never depends on the catalog, so `POST /api/query/validate` can reject a typo with its line/column before the query touches Kafka. **That probe covers an INSERT too**, and did not: the check returned early for anything that was not a SELECT or an EXPLAIN, while the editor calls `/api/query/validate` before *every* Run, job mode included — so an INSERT was pre-flighted by nothing, and its typo was found by submitting it, which spends one of the slots `explorer.max-concurrent-jobs` bounds. Measured: `explainSql` on an INSERT separates exactly the two cases this needs — a syntax error surfaces as a parser failure (rejected here with its position), an unresolved table stays a resolution failure and is swallowed, which it must be, since this runs *before* the sources are auto-registered. The classification reads past a leading CTE like everywhere else; without that a `WITH … SELECT` was not validated either.
- Process Mining **runs without an LLM** for the half that never needed one — the directly-follows graph, the variants and the latencies are counted on this side. `ClaudeConfig.configurationProblem()` (key *and* address) is checked after the read, so a deployment with no model still gets its `ProcessModel`, with `error` naming what is missing. See `docs/notes/backend-services.md`.


- `AssistantService` — the SQL and metric assistant behind `/api/assistant/*`, **off by default**
  (`explorer.assistant.enabled`; on in `compose/llama-cpp.yml`). The model proposes, the planner
  disposes: every statement passes `AssistantSqlGate` (one `SELECT`, described tables only, the
  validator, a dry `planCheck`) and nothing is run or saved by it. `EMBEDDED-LLM-SCOPE.md` and
  `docs/notes/backend-services.md` carry the rules.
- `SseEmitterManager` — manages `Map<sessionId, SseEmitter>` (5 min timeout, heartbeat every 15s)
- `ClaudeConfig` — `@ConfigurationProperties(prefix="claude")`; reads `ANTHROPIC_API_KEY` env var via `${ANTHROPIC_API_KEY:}`
- `MetricService` — bridges Flink SQL to Prometheus metrics via Micrometer. Supports 4 Prometheus types:
  - `GAUGE` → Micrometer `Gauge` (point-in-time value)
  - `COUNTER` → Micrometer `Counter` (service tracks delta between polls and increments accordingly)
  - `HISTOGRAM` → Micrometer `DistributionSummary` with `publishPercentileHistogram=true`
  - `SUMMARY` → Micrometer `DistributionSummary` with client-side quantiles (p50/p75/p90/p95/p99)

  Metric status stays `pending` if `lastValue == null` — ensure aggregates use `AS metric_value` alias.
  `MetricConfig.createTableSql` (optional): when set, the DDL is executed before the metric SQL (useful for pre-registering a Flink table).

### Frontend

`docs/notes/frontend.md` carries the app shell, the design system, the graph viewport and the
rationale for each page. Six rules bind before that note has been read:

- **The three SVG graphs share one viewport** — `components/graph/useGraphViewport.ts`, used by
  `Lineage`, `StreamFlow` and `DataModel`. Never re-implement panning or zooming in a page: the
  hook owns the transform, the gestures and the wheel listener, and a page keeps only what
  genuinely differs (what `0` recadres, what `Escape` deselects, which node a selection reveals).
  It exists because that code sat in three files and the move to pointer events, without which a
  tablet cannot pan at all, had to be made three times.
- **`svgRef` is a callback ref, not an object ref, and that is load-bearing.** Two of the three
  pages render their canvas only once a result has arrived, so an effect keyed on anything else
  runs once against a null ref and never again — which is how the `wheel` listener stopped
  attaching on two graphs when the hook was extracted.
- **Build every form and every table header out of the shared controls.** `PasswordInput` adds a
  reveal toggle and `autoComplete="new-password"`, because a secret typed blind fails at connection
  time with nothing to diagnose; wrap the fields in a real `<form onSubmit>` so Enter submits from
  any of them, which is why `Button` defaults to `type="button"` and a submit button says so
  explicitly; and a sortable column is `SortButton`, which carries the arrow saying what sorts and
  which way plus a 24 px target. A hand-rolled `<input className="…">` drifts from the tokens and
  skips the accessibility wiring, and a hand-rolled header drops the direction and the target size
  — measured when `SortButton` left `Dashboard.tsx`: that page fell from 5 undersized targets to 1
  without a line of it being edited.
- **A pure module never differs from its page component by case alone.** A lower-case `compare`
  module beside `pages/Compare.tsx` is one file name on a case-insensitive filesystem: the two
  collide in the module graph and the import resolves to `undefined` — React's "Element type is
  invalid". Measured on Windows, **110 of 1 558 Vitest cases failed** across the five affected
  page suites while CI on Linux stayed green, so `mvn verify` could not be trusted on the machine
  where the code is written. The pure halves are `compareMessages`, `dataModelGraph`,
  `helpContent`, `queryWorkbenchLogic` and `streamFlowLogic`; better still, name a module for what
  it holds — `queryError.ts`, `sqlScope.ts`, `metricScope.ts`, `topicActivity.ts` — which avoids
  the collision by construction.

### Configuration

`src/main/resources/application.yml` controls:
- Kafka bootstrap servers (default `localhost:9092`)
- Kafka connection mode: `PLAIN` (default), `SSL`, or `CONFLUENT_CLOUD` — each mode has its own set of required properties (keystore/truststore for SSL, API key/secret for Confluent Cloud)
- Concurrent Flink jobs: `explorer.max-concurrent-jobs` (10; 0 removes the cap) — how many continuous INSERT jobs one deployment holds at once. **No HTTP path reaches the submission it guards today** — `POST /api/query/jobs` went with Flink Job mode — so on a running deployment this setting cannot bind; it is kept because `FlinkSqlService.submitJob` is kept and tested. Each submission starts its own embedded MiniCluster, measured at ~80 threads and ~6 MB of heap per job in the process that also serves the UI; the refusal names the count and this setting.
- Header label: `explorer.cluster-name` (`EXPLORER_CLUSTER_NAME`, default `Kafka cluster`) — a display name for the environment, nothing more; see the connection-pill note under **App shell**
- Consumer pool: `explorer.consumer-pool-size` (**0**, disabled) — how many byte-array consumers the per-topic record readers keep between reads. See `KafkaConsumerPool` for why the default is off
- Cache TTL: `explorer.cache-expire-seconds` (default 30s) — applied by the custom `CacheManager` bean in `WebConfig`; a `spring.cache.caffeine.spec` in YAML would be silently ignored

- Default result rows (50)
- Audit topic name (`internal.audit.history`) and history read cap (`explorer.audit-history-max-records`, 200)
- Field-mapping topic (`explorer.field-mapping-topic`, `internal.field.mappings`) — where a validated Process Mining mapping is kept, keyed by its id so the topic can be compacted
- Prometheus: `management.endpoints.web.exposure.include: health,info,prometheus` — exposes `/actuator/prometheus` for scraping

### SPA Routing

`SpaController` forwards anything that is not a static asset and not under `/api/` to
`index.html`, so the client-side router handles it and a new page needs no backend change.
Three rules govern it and each one is a defect that was paid for — a Kafka topic name contains
dots, `/api/**` needs its own mapping rather than relying on the catch-all, and a controller
mapped onto a client route shadows the SPA and answers a refresh with a 500. They are written
out, with what each cost, in `docs/notes/configuration-and-routing.md`.

## Testing

JUnit 5 + Mockito. Unit tests mock Kafka and Flink, so no broker is needed; the integration test
(`ApplicationContextTest`) uses `@SpringBootTest` with `DynamicPropertySource`, and
`AuditServiceTest` overrides `persistAuditHistory()` to skip real Kafka writes.
`docs/notes/ci-and-checks.md` carries the strategy and what each hard-won case cost to find.
Three rules bind before that note is read:

- **A case that drives the real MiniCluster must hand it back.** The two `FlinkSqlService` test
  classes hold one runtime for the whole class, so a case that leaves a job cancelling makes the
  *next* one — any of them — read `The Flink runtime was busy`, and the symptom lands on an
  innocent. Each has an `@AfterEach` that waits, bounded, for the runtime to come free or the job
  registry to empty; `@BeforeEach` clears the SELECT circuit breaker beside the mocks, that latch
  having the lifetime of the process by design.
- **`@Tag("llm-eval")` stays out of the default build.** `LlmAnalysisEvalTest` calls a real model,
  so it is excluded by surefire's `excludedGroups` **and** by `verify-offline.sh`'s
  `--exclude-tag`, and it **skips rather than fails** when nothing is configured — a test that
  goes red for want of an API key is one people learn to ignore. `ProcessModelEvalTest` asserts
  the aggregate exactly and does run in `mvn verify`.
- **The eval fixture is written from the seeder, never captured from a cluster**, and it holds
  records rather than digests: a committed digest is what this application computes, so the
  fixture and the digester would drift together and agree about a payload neither had read.
  `docs/check-eval-fixture.py` resolves it against `setup-demo.sh`, so the two are edited together.

## Audits and scope documents

The reports are named under **Deep-dive notes** above; what each one concluded, what has since
shipped out of it and what it left open is in `docs/notes/audits.md`. Read that note before
changing any area a report covers — most of what those audits fixed is load-bearing, and none of
it is obvious from the code that remains.

## MCP server

`SPEC-MCP.md` at the root is the specification and `SPECAGENT.md` beside it specifies the agent
that puts the honesty contracts to the test; `docs/notes/mcp-server.md` is what has been built
of it and why, and `docs/notes/ci-and-checks.md` covers the agent harness under `eval/agent/` —
everything that does not need a model runs in `mvn verify`, and `@Tag("mcp-agent-eval")` (the run
that does) is excluded from every default build. **Off by default** (`explorer.mcp.enabled=false`) and **read-only when on**
(`explorer.mcp.readonly=true`), both of which are the posture rather than a convenience.
`compose/mcp.yml` is the only way to run it from this repository without editing YAML: it turns
MCP on flat, publishes every guard as a variable (`.env.example`), and ships an `mcp-probe`
one-shot (`--profile probe run --rm mcp-probe`) that checks the surface answers — so a failed
agent scenario is not blamed on a model when the server was never bound.

The rules below bind before that note has been read:

- **The bearer boundary covers `/mcp` and all of `/api/mcp/**` except a list of reads.**
  `McpHttpAuthFilter.PUBLIC_READS` names the reads the console page makes, a browser holding no
  token; every other request is covered, so an endpoint added later, read or write, is closed until
  somebody lists it. Paths are matched with Spring's `PathPattern`, as the router does, never on the
  raw URI. `explorer.mcp.auth-token` empty
  means **503**, not an open endpoint, and a cleartext request means **426** unless
  `explorer.mcp.require-tls` is off. A browser `Origin` not in `explorer.mcp.allowed-origins` is **403**
  on `/mcp`, checked first, because Spring AI's transport validates none. The static token is the
  default (`explorer.mcp.auth-mode: bearer`); `oauth2` makes the same boundary an OAuth 2.1
  resource server (phase 5b) whose settings resolve in **one** place, `McpOAuthSettings` — the
  filter, the RFC 9728 metadata and the per-tool authorizer once read two different blocks and
  disagreed on scope names, so every tool was refused. OAuth never falls back to the static token,
  an unreachable identity provider is a **503** rather than a 401, and `docs/mcp-enterprise-auth.md`
  is the operator's page.
- **One identity, and it is the authenticated one.** `McpToolInterceptor` reads
  `McpCallerContext.authenticated()` and falls back to the MCP session id only for transports that
  present no credential. A session id changes on reconnect, so keying quarantine, the rate limit or
  the audit trail on it makes the lever one reconnect from being lifted.
- **A scope guard takes a statement, not just a topic name.** `kex_sql_query` resolves every source
  back to the topic it would register (`SqlSourceScope`) and refuses before the read — a reference
  that matches no topic included, since a hand-written table carries its own `'topic'`. The shapes
  that read nothing are named (`SHOW`, `EXPLAIN`, `CREATE`, `USE`, `SET`, the non-table
  `DESCRIBE`s) and everything else is checked. The DLP scrub follows the payload, which for that
  tool is its rows.
- **The read-only guard is at registration, not invocation, and the framework leaves no choice.**
  Spring AI scans `@McpTool` methods on *every* bean in the context, so a tool that exists as a
  bean is listed by `tools/list` whatever its body then refuses. Mutating toolsets are therefore
  declared as beans by `McpServerConfiguration` only when `readonly` is false — never
  `@Component`. `McpCatalogService` is told about the withheld ones too, so the console can answer
  "why does my agent not see this tool?" with a row and a reason instead of an absence.
- **A measurement that failed is never zero, and never a bare null.** `Measured<T>` carries
  `{value, measured, reason}` as three real record components rather than through a Jackson
  serializer, because the REST surface runs on Jackson 2 and the MCP transport on Jackson 3: a
  serializer registered against one is silently absent from the other, and the half that lost it
  emits the naked null the type exists to prevent. Every tool response also carries a `Coverage`
  saying what was read, what was not *by name*, and why it stopped — an empty result with
  `stopReason != EXHAUSTED` means "not found in what was scanned", which is a different sentence
  from "does not exist".
- **A tool is an adapter, and a mode the service already infers is not the tool's to name.**
  `kex_trace_key` takes `mode=FIELD` plus a `path` rather than the spec's three path modes, because
  `StreamFlowService` decides dotted / JSONPath / XPath from the path's own shape — three names
  would give the caller a parameter to disagree with the path about, silently resolved in the
  shape's favour. On the same reading a locator given for a mode that has no use for it is
  *refused*, not ignored: ignoring `path` on `mode=ANY` scans the whole record while the caller
  believes one field is being read, and the wider answer carries nothing that contradicts them.
  `kex_analyze_dead_letters` is absent for the converse reason — its pairing rule exists only in
  `deadLetterSupervision.ts`, so the tool would be that logic written a second time.
- **`DataModelSqlService` and `dataModelGraph.ts` are one rule read twice, on purpose.** The join
  builder and the Mermaid export had to reach `kex_build_join` without a second implementation
  under `mcp/` and without putting the page's join preview — a `useMemo` that recomputes as the
  selection changes — behind a round trip. So they follow the precedent `ConsumerGroupLag.Health`
  and `topicConsumers.ts` set: two readings kept in step by `DataModelSqlServiceTest`, which runs
  the same cases as `dataModelGraph.test.ts`. **Edit the two together.** It is defensible here and
  not for the dead-letter rule because this is deterministic graph-and-string work — two readings
  cannot disagree about what a breadth-first traversal found, where pairing heuristics drift on the
  first ambiguous case.
- **A control that narrows is registered where it cannot be argued with; a control about the caller
  is applied at the interception layer.** `explorer.mcp.tools.allowed` / `.denied` remove a tool
  from the specification list, so it is absent from `tools/list` rather than listed-and-refusing —
  a denied tool that appears is described to the model, chosen, then refused, a round trip spent on
  a surface advertising what it will not do. But quarantine, the runtime tool switch, the approval
  token and the rate limit are checked in `McpToolInterceptor`, because a tool cannot see who
  invoked it, how often, or what an operator switched off a second ago. **A runtime switch refuses
  rather than removing**, and that is not inconsistency: a client caches `tools/list` from its
  `initialize`, so a tool that vanished mid-session is one the model keeps calling with nothing to
  read.
- **Registration and reachability are two facts, and a tool needs both asserted.**
  `McpServerBootTest` starts the context and reads the specification beans: Spring AI derives each
  tool's JSON schema *from its method signature*, so a parameter or return type it cannot express is
  a startup failure or a silently missing tool, and a new `@McpTool` goes in that test's expected
  list. **`McpTransportContractTest` is the other half**, and it exists because this rule used to
  say the boot test was the only one that should start the server — justifying `webEnvironment =
  MOCK` on the grounds that a bound port "would add a listener without adding a fact". That was
  right about the tools and wrong about the surface: **the server shipped with no reachable
  endpoint** (SSE bound where `/mcp` was advertised, and the SPA catch-all swallowing the path), and
  ~1500 tests reading beans could not see it. So one test talks to a bound port as a third-party
  client — the handshake, `tools/list`, a real call — and the two together are what "the tool works"
  means. `docs/notes/mcp-server.md` carries what each found. **MCP 2026-07-28 is served beside it on
  the same path** (`McpModernServerConfiguration`, routed by `MCP-Protocol-Version`), built from the
  *wrapped* specifications so every guard covers both protocols; `McpModernTransportContractTest` is its
  wire-level half, with the SDK's own 2026 client. Never scan `@McpTool` a second time for it.

## Security

- **SQL injection**: `FlinkSqlService.executeSql` whitelists `SELECT`, `EXPLAIN` and
  `CREATE TABLE`; `SqlQueryValidator` is the cross-join and system-table guard on top of it, not
  the whitelist itself.
- **XXE**: every XML parser comes from `SecureXml`, with external DTD loading disabled.
- **Credential masking**: see the rule above — every DDL exit, logs included.
- **No authentication** out of the box; intended for internal, controlled environments.
  `POST /api/config` repoints Kafka and LLM settings at runtime, so protect the app before
  exposing it beyond a trusted network. `SECURITY.md` states this as a deployment constraint.
- **Never put a real key in a Spring fallback**: `${ANTHROPIC_API_KEY:sk-ant-...}` commits it.
  Use an empty fallback, `${ANTHROPIC_API_KEY:}`.

## Claude API Java SDK (anthropic-java 3.25.0)

The version is read from `pom.xml` rather than restated here from memory: this heading carried
`2.16.1` for a long while, which is what `check-config-table.py`'s `VERSION_CLAIMS` pass now
exists to catch.

- Streaming collect pattern:
  `.flatMap(e -> e.contentBlockDelta().stream()).flatMap(d -> d.delta().text().stream()).map(TextDelta::text).collect(joining())`
- `.maxTokens()` expects `long` — cast explicitly: `(long) config.getMaxTokens()`.
- Always propagate exceptions from LLM call methods (no silent catch returning null) — callers
  must surface the real error message in API responses.
- `MessageFormat` enum values are `JSON, XML, AVRO, AUTO` — there is **no `UNKNOWN`**; `AUTO` is
  the default.

## XML / JSON field access in FlinkSqlService

- A `DocumentBuilderFactory` without `setNamespaceAware(true)` makes `element.getLocalName()`
  return `null`. Always use `element.getTagName()`.
- `parseMessageToRow()` — XML flattens to a dot-notation map (`{"customer.name": "John"}`), JSON
  stays nested. `getNestedValue(row, path)` unifies both: it tries `row.get(path)` first (XML),
  then walks segment by segment (JSON).
- `flattenXmlElement(element, prefix, row)` is recursive, ignores the root element (`prefix=""`),
  and uses `getTagName()` — never `getLocalName()`.

## License

**AGPL v3** — `LICENSE` at root. Every Java **and** frontend source file carries the header:

```
// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
```

It applies to `src/main/java`, `src/test/java` and every `.ts` / `.tsx` under
`src/main/webapp/src` — the SPA ships inside the AGPL jar and image. The one exception is
`vite-env.d.ts`, a line of Vite boilerplate. `package.json` declares
`"license": "AGPL-3.0-or-later"` beside it.

## Project governance & supply chain

`docs/notes/ci-and-checks.md` carries the community-health files, the five workflows beyond
`ci.yml` / `release.yml` / `dockerhub-description.yml` (`codeql.yml`, `security.yml`,
`scorecard.yml`, `image-pins.yml`, and the manual-only `agent-eval.yml`), the keyless JAR signing, and what `.gitattributes` and
`.editorconfig` are for. Two rules bind whether or not that note has been read:

- **Never reference an action by tag.** A new one is pinned like its neighbours — full commit
  SHA, version in a trailing comment — because a tag can be moved under a workflow that holds
  write scope. `docs/notes/ci-and-checks.md` names which ones and who keeps the pins current.
- **`CONTRIBUTING.md` names `mvn verify`, never `mvn test`** — the latter runs neither ESLint nor
  Vitest, so a contributor following it is green locally and red in CI.
