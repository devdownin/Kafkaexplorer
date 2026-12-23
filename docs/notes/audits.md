# Audit trail (2026-07 onwards) — what each report covers

Extracted from `CLAUDE.md`. The reports themselves are the root `*-AUDIT.md` /
`*-SCOPE.md` files; this says what each one concluded and what it left open.


`AUDIT-FEATURE-REVIEW.md` is a later, narrower review of the **Cluster Audit feature itself**
(`AuditService`, `AuditController`, `NamingConventionService`, `MessageFieldExtractorService`,
`Audit.tsx`) — bugs B1–B9, optimisations O1–O3, ergonomics E1–E8 and a second lot S1–S3 (graded
severity, one run at a time, consistent `totalMessages`), all fixed, plus a "constaté, non traité"
section listing what was deliberately left open (the write-only `internal.audit.history` topic, no
cancellation of a running audit, duplicates scanned from EARLIEST, no global time budget, the
premature-empty-poll behaviour of `KafkaAdminService.getEarliestRecords`).

**Consumer-group handling** was reviewed the same way — the groups the app creates on the user's
cluster and those it reads to answer "who consumes this topic": `getTopicConsumers`,
`ExplorerConsumerGroups`, `ConsumerGroupLag` / `TopicConsumers`, `ConsumerLagMetrics`,
`AuditService.consumerLagIssues`, the Consumers panel and the Cluster page. Bugs B1–B10 and one
optimisation O1, all fixed here. One defect recurs throughout it, and it is the reason to read the
`KafkaAdminService` / `ConsumerLagMetrics` notes above before touching either: a measurement that
could not be taken came back as zero, and zero was rendered as an answer — zero members, zero lag,
zero groups — which became a *critical* audit finding, a "caught up" Prometheus gauge, and a
confident sentence in the UI. (The report itself, `CONSUMER-GROUPS-AUDIT.md`, was deleted from the
tree in d643f23; its conclusions are the paragraphs in this file, not a separate document.)

`PROCESS-MINING-LLM-SCOPE.md` reviews the half of Process Mining that **uses** the model, the
ingestion half having been audited several times over and the prompt never. It implemented nothing:
every item was sized and ranked, and one dominated — **and that one has since shipped**, so the
document is now a record of why this code looks as it does rather than a plan. The prompt used to
sample messages *per topic, independently*, while four of the five audit prompts ask questions about
a **case** — ordering, orphans, latency, duplicates are all "per correlation id" — so the model was
asked to correlate records it had never been shown together, and what it could still do was infer a
pipeline from the topic names. The budget narrowed it further: roughly 2 % of a snapshot's records
reached the model, a ratio the coverage panel had been displaying all along (`messagesDetailed`
against `messagesRead`) without anyone drawing the conclusion.

What answers now is `ProcessModel`, built by `ProcessModelBuilder` from the digests: every field is
a count, a sort or a set difference over what `PayloadDigest.fields()` already carried, so it cannot
be wrong and it is reproducible between two runs on the same window. The model is handed the
directly-follows graph, the variants and the per-edge latencies, plus whole **case traces** — one
per variant, labelled as worked examples rather than as a representative sample, since the
proportions are stated separately and computed over everything. Left to it is the half it cannot be
replaced on: what the numbers mean, and drawing the Mermaid from an edge list rather than from a
guess. Per-topic sampling survives as the **fallback for when no event log can be built** — without
a validated field mapping there is no case id, reported as `available = false` with a reason and
never as a process with zero cases. The pattern came from one file over: `FieldProfilingService`
aggregates per path instead of inlining per record, which is why profiling behaved on small models
when the analysis did not. Read the document before touching `LlmAnalysisService`, `LlmSchemas` or
`AuditPromptCatalog`.

`PROCESS-MINING-LLM-CALLS-AUDIT.md` is its sibling on the other axis: the same feature, but the
**calls** rather than the prompt, and every provider **except OpenRouter** — `ANTHROPIC`,
`OPENAI_COMPATIBLE`, `OLLAMA`, `SPECTRA`. It exists because that is where the gap is: the routing
policy, the per-model schema latch, the model catalogue, the key-credit read and the
relayed-upstream diagnosis are all OpenRouter's, and so is most of `LlmStructuredOutputTest` — what
is left over is the path every deployment that keeps inference in-house takes, which is what two
bundled stacks and two setup scripts configure. Twelve items ranked, nothing implemented. Three
dominate. A **400 that has nothing to do with the schema** still marks a model schema-incapable for
the client's lifetime, because `rememberSchemaRefusal` is called *before* the unconstrained retry
that would test the conclusion (`max_tokens` and `temperature: 0.0` are both refused with a 400 by
current OpenAI reasoning models, and this client always sends them) — and `LlmClientProvider`
fingerprints provider, base URL and key, so it survives every Settings change but those three.
**Test LLM gives up at 90 s** on the Process Mining page while `compose/ollama.yml` and
`compose/spectra-hub.yml` both configure the server to wait **300**, so the button reports "could
not be reached" about an endpoint that was answering, on the two stacks where nothing else
diagnoses anything; its twin on the Settings page has no timeout at all. And **the bundled Ollama
stack runs unconstrained**: `compose/ollama.yml`, `setup-llm.sh`, `setup-llm.ps1` and Option C of
`docs/LLM-PROVIDERS.md` all set `OPENAI_COMPATIBLE`, which `structured-output: AUTO` deliberately
leaves alone, while `docs/DOCKERHUB.md` tells operators to set `OLLAMA` — a value nothing in the
tree actually sets. **Eight of the twelve have shipped**, in two changes. The latch now records only what the
retry proves; `pages/llmTimeout.ts` derives both Test waits from the budget `GET /api/config`
publishes, floored at the previous 90 s so nothing waits less than before; every shipped artefact
names `OLLAMA`, keeping `OPENAI_COMPATIBLE` where it is the right answer (vLLM, LM Studio, a
gateway whose behaviour is not established); **`ClaudeConfig.configurationProblem()`** answers "can
this deployment call a model?" — key *and* address, the second of which was checked nowhere, so an
`OPENAI_COMPATIBLE` deployment naming no base URL read its topics and then failed inside the HTTP
client with `URI with undefined scheme` — consulted by both services, by `test-llm` and by the
Process Mining banner, with a typed non-URL refused at save time; the **Anthropic path** applies
the configured timeout (its `temperature: 0.0` pin went with anthropic-java 3, whose API version
2026-10-21 answers 400 to any sampling parameter), shares `remedyFor`, reports through
`SqlErrorClassifier.explain` and gets the one-retry schema degrade its sibling has, with
`AnthropicLlmClientTest` as the first test that class has ever had; remote response bodies go
through `LogSafe.text` before reaching the log; and the analysis half reports `explain(e)` where it
reported a `getMessage()` that is null for an NPE. The refusal memory moved to
**`SchemaRefusalMemory`** on the way — two copies of "which models cannot be constrained" is how
one comes to latch on a status the other does not.
**The last four have shipped too**, and three of them turned on a measurement rather than an
argument. **L8**: a redirect fell into "everything else is transient", so a 308 took all three
attempts and came back as `status 308: ` with an empty body — a permanent misconfiguration reported
as a passing one. The audit's first suggestion was `followRedirects(NORMAL)`, and that was
*measured before being taken*: the JDK converts a POST to a GET on 301 and 302 and **drops the
body** (`method=GET bodyLen=0`), so the prompt would leave silently; only 307 and 308 preserve it.
A 3xx is therefore refused, naming the `Location` to put in `claude.base-url` — an endpoint that
redirects every call is configuration to fix once, not a round trip to pay for ever.
**L6**: `LlmClient` is `AutoCloseable` (narrowed to throw nothing — a client being retired must not
fail the save that retired it), the replaced one is closed after the replacement is published, and
`@PreDestroy` releases the last. It is `HttpClient.shutdown()` and not `close()`: `close()` blocks
until every in-flight exchange ends, and an exchange here is a model generating — up to the 300 s
the bundled local-inference stacks configure — landing on the thread that saved the Settings page.
`requestTimeoutSeconds` joins the fingerprint, since it is *both* read per call and baked in as the
connect timeout, so raising it moved one half only. **L4**: `ClaudeConfig.namesTheModel()` is false
for SPECTRA, which serves whichever model it is configured with and ignores the field — a
deployment moved off the shipped OpenRouter default kept `openai/gpt-4o-mini` in it, and that stale
slug was reported as the model answering on every window; `LlmUsage.model` is null there and
`describeRuntimeModel` renders the absence as *model chosen by the server*. **L9** is the one the
audit called out as silent: `LlmResponse.schemaSent` records what the client **sent** (not what was
configured — `AUTO` declines for an unknown provider, and the per-model latch declines after a
refusal), and `LlmAnswerSignals` turns two already-parsed facts into coverage warnings. A schema
that travelled and an answer that still needed repairing means the endpoint accepted the field and
ignored it — a constrained decoder cannot emit the reasoning block or fence that was stripped —
which is `ACCEPTED_UNCONSTRAINED` for every provider that publishes no catalogue. And a
`prompt_tokens` under **half** an optimistic four-characters-per-token floor is a prompt truncated
to fit a window, which is Ollama's documented behaviour and logged by it at debug, i.e. nowhere.
Both are **warnings, not verdicts** — the ratio is an estimate and this application does not own
the tokeniser — and both are logged as well as carried, because the live path reports its scope
through `WINDOW_STATS` rather than a coverage record and a live session reasoning on half its
prompt has no other symptom. Read the audit before touching `AnthropicLlmClient`,
`SpectraLlmClient`, `LlmHttpSupport` or `LlmClientProvider`; what it says about those files is
still the reason they look as they do.

**The two metric templates that compare the results of two queries** — `TOPIC_COUNT_DELTA` and
`TOPIC_TRANSIT_LATENCY`, which are also the two the KPI suggestion panel proposes most — are
reviewed in `METRICS-TWO-QUERY-AUDIT.md`, twelve items ranked, of which the first three have
shipped. What they were is worth knowing before touching either compute method, because each fix
is load-bearing and none of it is obvious from the code that remains.

**The "bounded scan" hint bounded nothing, and the option that would have is not available here.**
(It was `BOUNDED_HINT`; what is left of it is `SCAN_STARTUP_EARLIEST`, named for what it actually
sets.) Its
javadoc described `scan.bounded.mode` ("reads all data that exists at query start, then
terminates") while the constant wrote `scan.startup.mode`, which says where a scan *begins*;
the environment is `inStreamingMode()`, so the source never ended, and the option merely
restated what `DdlGeneratorService` already writes into every generated table. The bounded
option was then added, measured against a real broker, and recorded as **refused** by
`flink-connector-kafka:5.0.0-2.2` on the strength of *"Unsupported options found for
'kafka'"*. **That measurement was confounded and the conclusion is retired.** The hint never
reached the planner — `FlinkSqlService.stripSqlComments` erased `/* … */` blocks and a
Calcite hint is comment-shaped, which the engine's own log showed by printing the query
without it — and the key genuinely refused in that same `WITH (…)` was
`json.ignore-parse-errors` written without its `value.` prefix, the exception enumerating
every unconsumed option at once so the blame fell on the option just added rather than on
the one that had always been wrong. Both fixed, the connector bounds the scan and the
planner answers the count. What has **not** changed is what `MetricService` sends: the
startup mode alone. Bounding a metric's read changes what the metric *measures* — a count
over "everything at query start" is not the count these templates publish today, whose
semantics were settled against the direct reader (`isSingleTableRead`, `directRead`, the
window and offsets modes) — so sending it again is a separate change, argued and measured
on its own. What removed the templates' dependence on an unbounded planner scan in the
first place is the direct-read routing below, and that is untouched.

**Raw SQL is routed by its shape, and its result is read like a changelog.** `computeRawSqlMetric` asked for the planner unconditionally, under a comment reading "never the direct reader: raw SQL is the operator's own, and may need the planner" — written when the planner answered nothing, so in practice every such metric fell back to the direct reader, which returns an aggregate in one row. With the engine working the planner really answers, and a streaming `COUNT(*)` is an endless changelog: on a large topic it fills the row budget and the last row is a **partial** count published as a total; on a small one it never fills it, blocks, and the metric spends its whole time budget at every refresh before falling back — measured at 30 s on an eight-record topic. The shape decides now, not the mode: `isSingleTableRead` sends a single-table read to the reader that answers it in one row (the rule the templates already apply), and everything else — a join, a subquery — genuinely needs the planner, which is an improvement over a direct reader that read one table and ignored the rest in silence. Two guards follow it. A truncated changelog is **refused** rather than published, through `isTruncatedChangelog`, one predicate that this path and `aggregateValue` both call — two copies of "FLINK and rows >= budget" is how they come to disagree. And on a FLINK result the value is the **last** numeric row: `extractPrimaryMetricValue` returns the first, which is the aggregate on the direct reader and `+I(1)` on a changelog — the same defect the two-query path was fixed for, left standing here and made reachable the day the planner started answering. Nothing changes for a metric the direct reader serves.

**A streaming `COUNT(*)` is a retract changelog, and the value is its *last* row.** The collector
drops `RowKind` and `extractPrimaryMetricValue` kept the first, which is `+I(1)`, so above roughly
five thousand records a `PERCENT_GAP` silent-drop alarm published `0.0` — no loss, on the alarm
whose purpose is to report loss, and precisely on the topics worth alarming about. Three things
together fix it and one alone would only have moved it: the last numeric row (the final aggregate
of a complete changelog, and the only row of a single-row direct read, so one rule serves both
engines); a result that **filled its row budget** refused rather than read as a total; and the
generated shape asked of the direct reader by name, which answers a count with one row and no
changelog at all. That reader has a ceiling of its own — `AGGREGATE_SCAN_RECORDS`, 100 000 — and
now **says so in the result's warnings**, because two counts that both stopped there differ by
nothing: a side that hit it is a floor, and the comparison is refused rather than published as
"no gap".

**A latency now reads the recent end** (`DEFAULT_LATENCY_READ_MODE`), where it read the oldest
records the row cap allowed and therefore never moved again on a topic older than that cap — the
rule `explorer.audit-duplicate-scan-from` already states for the audit's duplicate scan.
`earliest-offset` restores the old behaviour and the form warns when it is chosen. That default
only means anything because `readMode` stopped being a knob that does nothing: it is honoured by
the **direct reader alone**, so the template asks for that reader by name
(`QueryRequest.directRead`, `MetricService.isSingleTableRead`, which fails closed — a join, a
subquery or a table list goes to the planner) rather than letting the planner answer a question it
has no syntax for. There is no scan option for "the most recent N records": a Kafka scan starting
at `latest-offset` and bounded at `latest-offset` reads nothing.

Three smaller rules came with them. `maxRowsPerSide`, `timeoutMs` and `readMode` decide what the
metric measures and were reachable only by a hand-written POST — they are on the form and refused
at **save** time, like `CONSUMER_TIME_LAG`'s `aggregation` three lines above them, instead of
throwing from inside the refresh loop once every thirty seconds. `QueryResult.warnings` is read at
last, on the path whose output feeds an alert (and an aggregate on the direct reader had been
dropping its `WHERE` caveats outright, where the non-aggregate branch kept them). And every
refusal names the side, the read it came from and what to use instead: "the right query counts
zero" now says that `LEFT_MINUS_RIGHT` reports that as a number.

**Four more shipped after them, and each is a measurement the metric was hiding.** *The right side
is counted first* — two counts cannot be taken at one instant, so the arithmetic leans and the only
choice is which way: every operation here grows with the left side, so reading it **last** lets the
interval's traffic inflate the numerator and a gap that survives is real, where the previous order
let the same traffic inflate the denominator and hide the loss the metric exists to report. It is
`KafkaAdminService`' own rule (committed offsets first, log end offsets last) and `readGapMs` says
how much room the interval left; `ABS_DIFF` is symmetric, so its note says the error can go either
way rather than claiming a guarantee. *The latency reports what it could not pair*: `matchRate`,
`unmatchedTargetCount` and `outOfOrderCount`, the rate **exported as a series of its own**
(`explorer_metric_correlation_match_rate`) because a figure that lives only in a summary nobody
alerts on cannot correct the figure that is alerted on — an unmatched source contributes nothing to
the average, so the metric *improves* as the pipeline breaks. *A distribution records each
observation once*: rows are ordered by event time and carry a reserved `__observed_at` column,
excluded from the tags and the label key exactly as `metric_value` is (without which a timestamp
becomes a label and mints one series per observation), and the dedup keys on that watermark rather
than on position — which the sliding window D3 introduced had broken outright, freezing the
distribution after its first cycle, and which was biased before that by rows ordered on the match
key. And *a successful refresh dates itself*
(`explorer_metric_last_success_timestamp_seconds{metric_id}`, set only on a cycle that produced a
value): the value still freezes on a failure, deliberately, but a frozen gauge and a fresh one are
no longer indistinguishable — the alert is `value > N and time() - …last_success… < 120`, the same
series and the same reasoning as `ConsumerLagMetrics`. All of it reaches the operator as well as
Prometheus: `lastSummary` was computed, persisted and rendered nowhere outside the preview modal,
so a metric in service said nothing about its own scope; it is a chip row on the card now
(`pages/metricScope.ts`, pure and tested), with the match rate shown even at 100 % on the rule the
coverage notice already follows — an indicator seen only on bad news is one people stop reading.

Two more followed and closed the document's own last two loose ends. **`operation` is refused at
save time** like the three scan parameters beside it, against a set named once that the compute
switch's error message reads too — it was the last of this template's parameters that could be
accepted by the API and then throw from inside the refresh loop every thirty seconds. And **the two
assertions the audit asked for exist**, in `KafkaClusterIntegrationTest`: the option D1 rests on is
now measured against a real broker rather than read off a page (see the note under **Testing**).

**And two changes that are not defect fixes at all**, each dissolving items the defect list could
only mitigate. **A whole-topic count is metadata, not a scan**: `COUNT(*)` over a topic is
`endOffsets − beginningOffsets`, which `KafkaAdminService.getTopicsSize` already answers *for both
topics in one call*, where the engine was downloading and parsing up to 100 000 records per side
every thirty seconds. `countBy: OFFSETS` — and `AUTO`, which picks it when the metric names both
topics and neither query is anything but a plain whole-topic count — reads no record at all. That
removes the 100 000-record ceiling (so a topic of any size is countable, and D2's "two floors
compared read as no gap" refusal now names the way out), and it removes **D4** rather than leaning
it: both counts come out of the same pair of `listOffsets` responses, so `readGapMs` is `0` because
it *is* zero. The cost is stated on the card and in the summary — this counts **offsets produced,
not records present**, so a transaction marker counts and a compacted record still counts, the same
distinction `getTopicActivity` draws for the dashboard's sparkline — and a query carrying a `WHERE`
cannot be answered this way, which `AUTO` does not pretend otherwise. **And a lifetime total stops
being able to fire**: on two topics running for months, a total outage that started an hour ago is
a fraction of a percent of the totals, under every threshold anyone would set — the metric was least
sensitive exactly when it mattered most. `window: SINCE_LAST_REFRESH` compares what each side
produced since the previous cycle; its first refresh publishes nothing and says why, a count that
went backwards is refused and the baseline re-established, and **a preview never writes a baseline**
(it would leave the running metric subtracting from an instant nobody measured). The suggestion
panel proposes both on every gap card it builds.

**The worst defect of the family was found while doing that**, and it had been there all along:
`left_value` and `right_value` were ordinary row columns, and every non-`metric_value` column
becomes a **Prometheus label**. Both move at every refresh of a live topic, so the label set changed
at every scrape and each time series carried exactly one data point — the metric could not be
graphed or alerted on at all, which is the only thing it exists for. Nothing said so, because the
registry stayed small: `pruneStaleSeries` deregistered the previous series each cycle, the tidy
version of the same defect. The reserved-column rule is a prefix (`__`) now rather than a list of
two names, so a measurement that belongs in the row and not in the label set says so by its name.

**Five more improvements followed, and four of them are about what the metric *means* rather than
what it costs.** *A row cap is not a window, and on two topics it is not even one window*:
`maxRowsPerSide` reads ten thousand records, which is an hour of a slow source and four minutes of a
busy target, so the pairs that survived were the ones whose two halves fell in the overlap — and
what that cost was not the average, computed over real pairs, but the **match rate beside it**,
depressed by the misalignment exactly as by a genuine downstream loss, which sends an operator
somewhere else entirely. `windowMs` reads both sides from the **same instant**, computed once rather
than resolved per read (`KafkaAdminService.getRecordsSinceTimestamp`, the instant form beside the
duration one), travelling as a third read mode — `since:<epochMillis>`, `FlinkSqlService.sinceReadMode` —
because that string already carries direct-reader-only meaning and the alternative was a field on
`QueryRequest` for a concept the planner cannot express. Which is why a window on a side the planner
would answer is **refused at save time, naming the side**: honoured on one side and ignored on the
other is worse than absent, the summary claiming one stretch of time while the reads covered two.
What a window cannot avoid is stated rather than corrected — a source produced near its end has its
target *after* it, outside both reads, so the trailing edge understates the rate by about one hop's
worth of traffic, the same thing `ProcessModelBuilder` says about the cases its own window cuts in
half. *The p95 was computed, put in the summary and alerted on by nobody*: an average holds still
while the worst decile doubles, which is the case the template exists to catch, so
`explorer_metric_correlation_latency_p95_ms` publishes it — and **only for the types that carry no
quantiles of their own**, a `SUMMARY` already publishing `explorer_metric_summary{quantile="0.95"}`.
*Total loss was the one state it could not express*: `PERCENT_GAP` divides by the right side, so
"left > 0, right = 0" — everything produced, nothing arrived — was refused as a division by zero and
published nothing, the most alarming reading staying silent while the alert fired happily at 3 %. It
reports **100**, and that is a definition for the case rather than the formula's limit (which is
infinity): 100 is the number a threshold is set against. Both sides at zero is not a loss and reads
0; `RATIO` stays refused. *And two counts over one topic came out of two full reads* — two
`COUNT(*)` under different `WHERE` clauses, which is what a same-topic gap is, each parsing up to
`AGGREGATE_SCAN_RECORDS` records thirty seconds apart, the per-cycle memoization keying on the SQL
and never bringing them together. `FlinkSqlService.executeSqlPair` runs them as a pair over a slot
the direct reader fills and reuses, deciding on **what the two reads turn out to be** (same topic,
same read mode, both aggregates) rather than on how the SQL looks: aggregates only, since their
fetch size is that constant whatever the statement says, while a projection stops early at its own
row limit and would leave a partial list behind for the other side. The gain is not only the read —
the two counts then describe the **same instant**, which is D4 for that case, and the summary says
`sharedScan` rather than leaving the card to infer it from `readGapMs` being zero: two separate
reads can land in one millisecond, and "these describe one instant" is a claim about how they were
taken, not a reading of the number.

**And the guard against an offset count that could not be taken was written but dead.** `countByOffsets` refuses a topic that does not exist — `listTopics` first, because an unknown name and an empty topic are indistinguishable once either has become a count. The *other* way to have no number is a topic that exists whose offsets did not come back, and the branch for it (`left == null || right == null`) could never fire: `getTopicsSize` pre-seeds every requested name at `0` and swallows the failure, so the map always carries a key for every name it was asked about. Both sides then came back zero and `PERCENT_GAP` published **`0.0` — "nothing is being lost"**, from the metric whose entire job is to report loss, on any broker blip. It reads `getTopicRecordCounts` now — the same offsets read omitting what it could not measure — which is what makes that guard live, and the refusal names the side that went unmeasured, since "we could not read this topic" and "the broker is gone" send an operator to two different places.

**D10 is closed, measured against a real broker.** It was the cost of a two-query metric on a
single-threaded refresh loop — a property of the design rather than a defect in it. Two earlier
halves shipped without a measurement: `refreshIntervalMs` as a metric's own cadence (it can only
*slow* one down, the tick being the floor; skipping touches no state and an explicit "Refresh now"
ignores it) and `explorer_metrics_refresh_duration_seconds`. The measurement is now a test,
`KafkaClusterIntegrationTest.aRefreshCycleOverTwoQueryMetricsIsMeasuredAndBounded`, which prints a
`D10 measurement:` line in CI: over five template metrics on 20 000 / 19 000 records, one
steady-state cycle took **1.6 s** of a 30 s tick — record counts ~100–160 ms each, an offsets count
3 ms, a transit latency 1.2 s. The "60 s of a 30 s cycle per metric" arithmetic described the
timeout case only, and that case is now bounded **per cycle**: `doRefreshMetrics` stops *starting*
metrics once the cycle has used its tick (at most tick + the one metric that crossed it, where it
used to hold `refreshLock` through every due metric), least recently refreshed first so nothing
starves, at least one per cycle, deferring touching no state. `explorer_metrics_refresh_deferred`
counts what waits. No new property and no thread — the meter state assumes one writer.

`SQL-EDITOR-AUDIT.md` is the review of the **SQL editor** (`QueryWorkbench.tsx` and its pure modules,
plus `QueryController` / `SqlQueryValidator` / `FlinkSqlService.executeSync`) along the four axes it
was asked for — reliability, ergonomics, optimisation, UI quality. All findings are fixed on this
codebase; the report also carries a "constaté, non traité" section (the absence of a mobile
layout, and two statements of identical text being indistinguishable to `resolveOrigin`).

**A correction here is not durable by being written**: the two items of this pass that lasted are
the ones a test pins, which is why every one of them carries a test verified to fail against the
revision it describes.

**A third pass (X1–X10, 2026-11) audits simplicity and fluidity**, observed in the real UI on
frozen fixtures: results are page-level rather than per tab, a click on a topic fills without
running and reads the oldest records, the toolbar's first question is the engine, the panel says
"No results yet" while a query runs, `Ctrl+Enter` works only inside the editor, and the editor gets
42 % of a 1440 px window. **All ten are fixed**: results per tab, a click runs, one "Read"
control defaulting to the latest records (X1–X3); then a running state that keeps the previous
rows, page-wide `Ctrl+Enter` and focus on arrival, the assistant folded by default, read options
in staleness, a filtered single topic list, the engine's sentence on an error, a searchable history
(X4–X10).

**A second pass (S1–S7) sits under it**, and two of its seven items are the first pass's own
corrections re-opened by work that landed afterwards — which is the reason to read it before
touching either path again. The pre-flight `POST /api/query/validate` was added *above*
`executingRef`, the synchronous guard against two runs at once, so the flag was raised only after an
`await` that costs a whole Flink planner pass under the runtime's read lock: the window R2 closed
was a round trip wide and reachable with two mouse clicks. And the accessibility pass converted two
of the sidebar's three lists, leaving the saved queries mouse-only. The other five: a refusal never
recorded *what* it refused, so `resolveOrigin` had nothing to locate and the position of a syntax
error was dropped on a first run and mapped onto the previous statement afterwards; that same
endpoint handed `SqlQueryValidator` the **raw** body where every other caller hands it
`FlinkSqlService.prepareSql`'s output, so a double-quoted identifier was refused as a typo, a
`CROSS JOIN` written in a comment was refused as a join, and a statement opening on a comment was
validated by nothing — the preparation now happens inside `validate`, where no caller can forget it;
the engine badge asserted `Kafka Direct` while a query was still running and on results that name no
engine, which is the one indicator whose entire job is to say which engine answered; `SqlAst.read`
re-parsed the identical statement three to six times per query and is memoised on the text (it is
pure, and `Read` is immutable); and `SchemaBrowser` was reconciling every table and every topic on
each keystroke — `ResultsGrid`'s defect in the bigger list — which `React.memo` could not fix alone
because half its handlers read the active tab, hence `useStableCallback`. What is recorded and not
fixed: the pre-flight is a **second** `explainSql` on the same statement and buys no earlier
rejection than `run-sync` already gives, but removing it deletes the only caller of an endpoint and
its checked API type, so it is argued on its own; `pages/sqlScope.ts` strips comments before
literals (bounded to autocompletion, never to what is sent); a selected statement travels with its
trailing `;`; and "Stale — rerun" runs the statement under the cursor rather than the one on screen.

`MOBILE-LAYOUT-SCOPE.md` scopes the one item that audit left open — the absence of a mobile
layout — with measurements taken by `docs/screenshots/layout-probe.mjs`, the product decision the
work depends on, and sized work items for each answer. **The product question is answered — the
application is not intended for phones** — which is the branch the document itself scoped: W0, W2,
W6 and W7 shipped (Option C plus the items that are right under every answer), **W1, W3, W4 and W8
are closed for want of a user, and W5 shipped** — tap targets under 24 × 24 are a WCAG 2.5.8 item
that mobile merely exposed, so it binds on a desktop-only product exactly as before. It went the
way `Checkbox` did: `layout-probe.mjs --detail` now groups undersized targets **by control**,
because a count is what hides that "genuinely varied" is usually one control repeated — a toggle
switch hand-written four times at 36 × 20 (now `components/ui/Switch`), the SQL editor's Preview
DDL button at 14 × 24 twenty-eight times over, the Dashboard's per-row Explore link at 19 × 19, and
`HelpTip` at 15 × 15. Measured: `dashboard` 32 → 5, `sql-editor` 67 → 39, and `TARGET_BUDGET`
lowered to match, so it cannot drift back — which it promptly proved by refusing the change that
made the Topic Explorer's table the default view, whose sortable headers (five at 17 px, the
partition one at 7 × 17) took that page 7 → 8. Fixed rather than budgeted, since a header is one
row and not every record; the page now measures 3. What is left is *text* in dense rows — sidebar topic
names, table links, sort headers — where 24 px means raising the row pitch of every dense view,
which is an information-density decision rather than an accessibility fix; that is recorded as a
decision, not as a claim of compliance. The measurements and the options are kept
in the document rather than deleted: the answer is recorded so the next person to open a 390 px
window on `/query` finds what was decided instead of re-deriving it, and W1 is named there as the
item to reopen if a narrow *desktop* window — `lg` is 1024 px, so half a 1440p screen falls under it
without being a phone — turns out to be painful in practice. What is load-bearing:

- **Choosing topics lives in `topicSelection.ts`**, shared by Stream Flow, Data Model and Process
  Mining: `addTopicEntries` merges a typed name, a pasted list or an expanded pattern into an
  existing selection, and `describeTopicEntry` states what did *not* go in — an unmatched pattern
  and a reached cap are two different ways of leaving with less than you asked for. The cap is a
  **parameter**, which is the only thing that differed between the screens: Data Model passes its
  endpoint's 30, Process Mining passes none because what bounds a profiling run is the prompt
  budget applied server-side over all topics, not a number of topics. The two primitives stay in
  `pages/streamFlowLogic.ts` where they are defined and tested.
- **The threshold itself lives in `breakpoints.ts`** (`DESKTOP_QUERY`, plus `useIsDesktop` for a
  screen whose *structure* changes rather than its ornament). `Layout` already carried the rule that
  the `lg:` classes describe one threshold and must move together; a second page hardcoding
  `'(min-width: 1024px)'` is exactly how that rule gets lost, so both import it.
- **The shell's "desktop" threshold is `lg`, not `md`** (imported by `components/Layout.tsx`,
  with matching `lg:` classes in `Sidebar` and `Header` — they describe one threshold and must move
  together). At 768 px the navigation used to stop being an off-canvas drawer and take 256 px in
  the flow while the SQL editor's schema browser kept its fixed 288 px, so Monaco fell from 64 px
  at 640 to **5 px** at 768: a tablet in landscape was worse off than a phone. Nobody chose that;
  two independent width decisions met. The measured effect of the move is 768 → 192 px and
  900 → 324 px. Below 640 the editor is still five pixels wide — that is the 288 px browser, W1,
  untouched.
- **`/query` says so under `lg`** (`components/query/NarrowWindowNotice.tsx`) and names the screens
  that do work at that width, which is the half that helps; it deliberately does not name the Topic
  Explorer, measured clean at 390 px but reachable only with a topic name, so a link there lands on
  the 404.
- **The probe used to print a ceiling as a measurement.** `clipped` was cut to eight entries before
  being counted, so five of seven pages read "8 clipped" at every width and the document concluded
  the clipping was width-independent truncation by design. It now counts the set, samples for
  `--detail`, excludes `sr-only` (which clips by construction) and reports whether the rest of each
  clipped element is reachable at all — a `title` on it, on a descendant or on an ancestor, or an
  ancestor that scrolls. W7 was scoped as confirming nothing hides unreachable content and **found
  the opposite**: a metric card's name, description and SQL line all carried `truncate` with no
  `title` anywhere, and the Cluster page's property names overflowed a grid cell with neither
  ellipsis nor title. Those are fixed; what remains is W8.
- **The `unreachable` column used to count closed tooltips.** `Tooltip` keeps its content mounted
  so `aria-describedby` always resolves; closed, the panel is only transparent, so its text went on
  counting in the `scrollWidth` of everything around it. The probe reported twenty such containers
  on the Topic Explorer and sixteen on Metrics — every one a closed tooltip, which is content that
  appears on demand rather than content cut off. It now takes those panels out of the layout for
  the measurement (`display: none`, restored after) instead of filtering them afterwards, so the
  browser recomputes and the ancestors come out right too. Measured: `topic-explorer` 20 → 2,
  `metrics` 16 → 4, `stream-flow` 2 → 0, target counts unchanged. What is left is real and named in
  the document; W7's answer holds in substance but no longer in the absolute form it was written in.
- **The probe opens things now, and it did not before.** It walked eight pages *at rest*, so
  every surface that exists only after a gesture — the four modals, a combobox's suggestion
  list — was outside every number it produced. That is not a gap in coverage but a gap in the
  one column that matters here: `unreachable` names precisely "this content is cut off and the
  rest is reachable nowhere", which is the class both truncation defects of 2026-08 belonged to,
  and it was not looking at them. `STATES` declares them beside `PAGES` (`sql-editor·confirm`,
  `sql-editor·ddl`, `metrics·editor`, `dashboard·palette`), they are reported and **gated** like
  a page — `MEASURED` feeds the `TARGET_BUDGET` guard, so a new state cannot be added without a
  budget — and a state that fails to open at a width it declares is a *failure*, never a silence,
  or a broken gesture would be indistinguishable from one nobody measures. Verified against the
  build that carried the defect rather than asserted: `sql-editor·confirm` reported
  `unreachable=5` against 1 for the page at rest, naming `p 374>294 "The window query replaces
  everything in …"` — the same two numbers that had been taken by hand — and comes back to 1 on
  the fixed build. Two things it taught. A state is measured **on the page already loaded**: a
  gesture costs a few hundred milliseconds where a navigation costs two to four thousand, which
  is why four of them add ~8 s to a 52 s `--check` instead of pushing the job past the timeout
  that already cost this mode its tablet viewport. And **a state must be able to report
  something**: an opened topic list was written, measured, and removed on that rule — the demo
  catalogue's names truncate at no width the probe walks, so the row could not move, and
  lengthening one would mean inventing data `setup-demo.sh` does not seed. The rule it would have
  guarded is pinned by a unit test instead, which depends on no data at all.
- **`unreachable` is gated, `clipped` is not, and the split was measured rather than argued.**
  Both were excluded from `--check` on one argument: clipping turns on text metrics, so a ceiling
  set on a developer machine would fail on a runner for a reason unrelated to the change. Reading
  the CI job's own probe output against a local run of the same commit, over the 21 rows `--check`
  walks, showed the argument covers one column and not the other — **`clipped` differed on 4 rows
  (all four on the SQL editor, 2 against 3), `unreachable` on none**. That is what the two count:
  where a string happens to wrap, versus whether any path to the rest of it exists — a `title`, a
  scrollable ancestor — which is a fact about the markup. `UNREACHABLE_BUDGET` therefore gates the
  second, with the same "no worse than today" ceilings and the same guard as `TARGET_BUDGET` (a
  measured row with no entry fails). It is only worth gating because Monaco left the measurement
  first: a ceiling over 18 findings of which 7 were the editor's own scroll layers would have
  capped noise.
- **Monaco's insides are out of the measurement.** The editor scrolls its own synthetic surface:
  `.monaco-scrollable-element` reports a `scrollWidth` of **16 777 216 px** and `.overflow-guard`
  clips by construction. The column claims to name "content cut off whose rest is reachable
  nowhere", and a text editor that scrolls is the opposite of that — measured on `main`, **7 of
  the 18 `unreachable` findings were those layers**, which is what made the column unsafe to gate:
  a ceiling would have capped noise. The rule excludes the whole editor rather than one class,
  since Monaco stacks several and a clipping inside its own rendering is Monaco's defect, not this
  application's. With them gone, and with the one real finding they were crowding out fixed
  (`SuggestionsPanel` truncated the name of the metric a proposal is already covered by, with
  nothing carrying it), the column became safe to gate, and `UNREACHABLE_BUDGET` gates it.
  **This line used to claim more than that — "every page and state reports zero unreachable at
  desktop width" — and a re-run refuted it**, which is the whole reason the bullet below says to
  read a zero as unconfirmed. Two rows were non-zero at 1440x900: `topic-explorer` at 2, since
  fixed to 0 by a `title` on the message table's preview cell, and `settings` at 1, which is the
  connection pill's dot — a decorative 12 px `span` carrying no text, so nothing is cut off in the
  sense the column means. That one is budgeted and named rather than corrected on a guess, so the
  honest form of the claim is *one row, known, and not content*. The absolute was never necessary:
  what makes a column gateable is that its findings are real, not that they are all zero.
- **`--detail` reports the innermost clipped element, not the pile above it.** A container is
  usually cut off only because its child is, so one defect surfaced three or four times under the
  class names of a stack of layout `div`s — and since the sample is capped at eight in DOM order,
  those duplicates crowded out the real findings, a modal (rendered last in the document) falling
  past the cut every time. Same argument as `tooSmallGroups`: the count stays the whole set, the
  sample says *which* element.
- Re-run the probe before trusting any number in that document, and read a zero in its
  `unreachable` column as unconfirmed rather than proven: the pages that fetch asynchronously clip
  nothing while their cards are still arriving. Making those counts stable enough to gate a build
  is W6.

An earlier full bug & optimisation audit covered the whole codebase: all critical (C1–C4), major (M1–M8), minor and optimisation findings have been fixed here. Its report, `AUDIT.md`, was deleted from the tree in 31767bd — so the corrective decisions survive only as the behaviour of the code and the notes in this file, which is worth knowing before refactoring `AuditService`, `KafkaLiveConsumer`, `MetricService` or the direct SELECT engine: what looks like an odd choice in those four is usually a fix, and `git show 31767bd^:AUDIT.md` is where the reasoning is.

`INSERT-SCOPE.md` sizes the one thing this application refuses to do: run an `INSERT`. It exists
because the premise was nearly lost. Flink Job mode was removed with the sentence "it did not
work" — true of the build it was written against, and that build was **55 minutes old**:
`735b900` had just fixed the three defects behind the `Internal Server Error` an INSERT answered
with, two of which were silently degrading every SELECT as well and were surfaced by the INSERT
only because it is the one statement with no fallback. The judgment was never re-taken against the
fixed build, and the next morning `submitJob` came back and was enumerated against a real
MiniCluster (`FlinkSqlServiceInsertVariantsTest`, 21 cases). So what is missing is a door and a
window, not an engine: I1–I6 total **4 days** for a minimum honest feature, 6.5 complete, 1.5 for
an API-only version. The document also states the ceiling the feature cannot exceed, which is what
the decision should turn on — a submitted job lives in an embedded MiniCluster (~80 threads and
~6 MB of heap apiece) and dies with the process, so no store can make it survive a deploy. And it
names the real decision as a product one rather than a technical one: `POST /api/query/jobs`
widens an unauthenticated surface from reads to writes on the user's cluster.

`MCP-AUDIT.md` (2026-09) is the review of the MCP module and of the security boundary added to it
late — the bearer filter, `require-tls`, `McpCallerContext`. It implemented nothing: it is a
finding list, and it starts from a red build. Six MCP tests fail on `main` and the probe's own
suite fails ten of ten, and each failure is a symptom rather than a flake. Four findings are P0:
`McpHttpAuthFilter.shouldNotFilter` has its two `/api/mcp/**` branches inverted, so the console's
reads answer 401 while `try` / `toggle` / `quarantine` / `approve` take no token; `/mcp` refuses
every request in a deployment configured the way `application.yml` documents, which is also why
`McpTransportContractTest` — the only test that crosses a socket — no longer connects, leaving the
wire-level `Measured` / `Coverage` contract unverified; `kex_sql_query` calls no scope check at
all, so `allowed-topic-prefixes` is bypassed by one SELECT while the console still displays the
prefix list as the posture; and the DLP scrub reaches that tool's warnings but not its rows. Below
those: one identity model for the trace store (the bearer fingerprint) and another for quarantine,
the rate limit and the audit key (the MCP session id, which a reconnect changes);
`explorer_mcp_audit_write_errors_total` counting only the synchronous append failure; and a
development credential shipped in `compose/mcp.yml` and `.env.example` under a note that says none
exists.

The four P0s, the probe harness and the rate-limiter assertion are **fixed on that branch** — the
MCP suite goes from 6 failures in 231 cases to 0 in 246, and `mcp-probe.test.sh` from ten failures
to eleven passes; `docs/notes/mcp-server.md` carries the rules that came out of them, since each is
something the next change has to keep. What the report leaves open is the identity split (P1-5:
quarantine, the rate limit and the audit key are keyed on the MCP session id, which a reconnect
changes, while only `McpTraceStore` reads the authenticated fingerprint), the audit-write counter
that misses the asynchronous append failure (P1-6), and an approval token bound to a tool but not
to a caller (P3-10).

`TIMESFM-FORECAST-AUDIT.md` (2026-10) reviews the forecasting chain end to end — observation
journal, `ForecastPilotService`, the PostgreSQL store, `TimesFmClient`, `services/timesfm/` and the
five `ForecastMcpTools`. It implemented nothing. The architecture holds (no inference on a read
path, scope checked before storage I/O, fenced publication, labelled fallback), but four findings
compound so that no series stays `ACTIVE`: the pilot's `@Scheduled` cycle shares Spring's single
scheduling thread with `MetricService.refreshMetrics`, so a slow model starves the very collection
it forecasts from (F1, critical); one imputed point anywhere in the 512-point context suspends
evaluation for 512 steps (F3); drift is judged on a single horizon-sized cohort against the best of
four baselines and then latched, which a perfectly calibrated model trips 32 % of the time per
cohort at the coverage gate the guided setup hard-codes (F2); and
`kex_list_predicted_threshold_breaches` answers an empty `EXHAUSTED` list when nothing was
evaluated — including when TimesFM is down and every series is on its fallback (F4). Open below
those: DLP applied to the catalogue only (F5), deactivation refused during a refresh (F6), an
idempotence key built on `Record.toString()` (F7), a hung model shrinking the cycle to two series
(F8), and `fix_quantile_crossing=False` turning any crossing into a fallback, unmeasured (F9).
F1–F3 have since been fixed: the pilot runs on a private `forecast-pilot` thread (a published
`ScheduledExecutorService`, the report's first proposal, would have switched off Spring Boot's own
scheduler), only the realised horizon must be observed, and quality is judged over disjoint
120-point blocks with two consecutive failures to latch — the report's sliding window, simulated,
still latched every run. F4 and F8 followed: the breach tool answers one typed row per series and
a partial coverage naming the series it could not evaluate, and a timeout or an unreachable model
sends the rest of the cycle to the fallback instead of paying the timeout once per series. Everything else but F6 followed in turn: DLP on every forecast tool's output (F5), a canonical
idempotence key with the legacy one still read so the upgrade itself re-keys nothing (F7),
`fix_quantile_crossing` and `infer_is_positive` turned on behind adapter `v2` once the upstream
code showed the fix keeps the median and the order (F9), a bounded connection pool that rolls back
before reuse (F10), the quarantine call on a series id removed (F11), forecast tools registered only
when a series is approved (F12), one purge per refresh and a budget counting approved series (F13). F6 closed the report: returning a series to SHADOW takes no lock, since every read
recomputes visibility from the control row.

`EMBEDDED-LLM-SCOPE.md` (2026-11) studies a small local model of the Gemma family as an assistant
for the SQL editor and the Metrics page, the two screens no model serves today. It implemented
nothing, and its model figures are published ones rather than measurements. Its conclusions: run
the model beside the JVM (the existing `compose/ollama.yml`, model made a variable) rather than in
it — a native crash would take Flink and the UI down, off-heap weights escape `MaxRAMPercentage`,
and the runtime image is musl; start with fixing a refused query, then question-to-SELECT, then a
metric draft; and gate every output through `SqlAst`, the whitelist and an `EXPLAIN`, with nothing
run or saved without a gesture. Lots 1–3 have since shipped (`/api/assistant/*`, the editor's
ask bar and "Suggest a fix", the Metrics editor's draft), **off by default** and on in
`compose/ollama.yml`; the report's status block lists where the shipped code departs from the
design and why. Lot 0 has since been measured (§7.1, reports in `docs/benchmarks/assistant-eval/`),
twice. The first pass found two defects (fixed) and three prompt weaknesses — a rule claiming every
`event_time` is watermarked, which is false on every demo topic; a window example leaking
`FROM TABLE x` into small models; an unrepaired `AS count` — which prompt v2 fixed by annotating
each time column in the catalogue rather than by a rule. On v2, Gemma 4 E4B is 96 % correct, Qwen3-4B 94 % for 2.3 GB less, Gemma 4 E2B 88 % and the only one
under 30 s p95 on four CPU cores. §7.2 then measured Process Mining on the same models: Gemma 4 E4B
held its format and drew the pipeline every time and found twice the planted facts
`qwen2.5-coder:7b` did, so `compose/ollama.yml` now serves one model (`OLLAMA_MODEL`, `gemma4:e4b`)
to both consumers. The bilingual Process Mining prompt held its format 9 times in 9, so, by
`PROCESS-MINING-LLM-SCOPE.md`'s own rule, no English variant is built. Two corrections are recorded
in the report: the first memory figures were inflated by the eval server's logits buffer, and the
first fact matcher read English only while the models answer in French. The v2 prompt gain is
measured on the cases that inspired it, so it is an upper bound; and no model finds ORD-102's
rejection or the truncated payloads, which points at the Process Mining prompt rather than the model. Read it before
adding any LLM call outside Process Mining.

`METRICS-CREATION-AUDIT.md` (2026-11) reviews the path from "New metric" to a Prometheus series —
the editor, the preview and `MetricService.save`. It fixed nothing. Twelve findings, seven of them
reproduced by a throwaway test: the assistant's "Describe the metric" block is a `<form>` nested in
the editor's, so **Draft also submits the editor** (a regression from the assistant work); a save
whose write to Kafka fails still answers "Metric saved"; a rename leaves the `metric_name` tag of
the registered series unchanged; the server accepts any name, type, threshold or SQL; and the
client validator blocks a leading `WITH` and a backticked `metric_value` while accepting the alias
written inside a string. **Fixed since: B1, B2, B3, B7 and U1** — the assistant block is a group,
not a form; `save` writes to Kafka before publishing in memory and a failed write answers 503; a
rename re-registers the series; an unknown mode is refused by name; and every way out of the editor
but Save asks first once it holds the user's work. **Then B4–B6**: `save` refuses what the editor
blocks (on save only, so a stored metric keeps running); the editor reads past a leading CTE,
accepts a backticked alias and looks for it outside string literals; a failing `CREATE TABLE` is
the preview's answer and heads the refresh error; the preview restores masked secrets. Nothing is left open:
the preview drops a table it created, from Flink and from the boot-replay
store, and says when an edited DDL was not applied because the table already existed; the columns
are fetched when the editor first opens (O1); the draft is written after a 400 ms pause without the
value history (O2); the preview waits for both sides of a template instead of the global 60 s; and the light points: the assistant sits on the SQL tab, a refused save opens the tab it is about, and Enter on a blocking error opens the failing tab.
**U2 and U3 too**: a save answers the stored metric, which the page refreshes at once, and the
modal says when the definition on screen was never previewed; `explorer.metric-max-series` (500)
caps one metric's label series — past it nothing is published and the card says why, and the
preview counts the series first.
Read it before touching `Metrics.tsx`'s editor or `MetricService.save`.

`METRICS-FORECAST-UX-AUDIT.md` (2026-11) reviews the Metrics page's forecast side — the panel, the
setup assistant, the cards' forecast line and the `/api/forecasts` endpoints behind them — for
bugs, performance and UX; the forecasting engine itself is `TIMESFM-FORECAST-AUDIT.md`'s. It fixed
nothing. Seventeen findings, observed on the compiled SPA over invented fixtures, two of them
reproduced or measured: **the 80 % interval is never drawn** (its two `<Area>` sit in a fragment
recharts does not see — drawn once they are separate); **one unreadable series turns the whole list
into a 503** with zero series (reproduced), which also strips every card of its forecast line;
`GET /api/forecasts` returns the full 512-point record of every series (44 KB measured each, up to
20 by default) every 30 s although the page shows one; and the panel buries the chart and the one
decision under 914 px of stacked blocks. Read it before changing `ForecastPanel.tsx` or
`ForecastController`. **Fixed since: B1, B2, P1–P3** — the band is drawn; an unreadable series is
an error row (`SeriesView.error`) rather than a 503; the list drops the history points (4 KB per
series instead of 44 KB) and `GET /api/forecasts/{seriesId}` serves the shown series in full;
`/progress` prepares a series once per closed step; choosing a series reads only that series.
**Then the rest**: no "Baseline fallback" on a series collecting history, imputed points and the
threshold drawn, an already-forecast metric marked in the assistant, the panel reordered (750 px
instead of 914, chart at 140 px instead of 500), shared controls, no empty tiles, the assistant
opened at its sources, and the approval saying what it changes. Nothing is left open.

`PAGES-SIMPLICITY-AUDIT.md` (2026-11) applies the SQL editor's simplicity lens to Topic Explorer,
Dead Letter and Stream Flow, observed on the compiled SPA over the screenshot fixtures. It fixed
nothing. Eleven findings: **Dead Letter has no page padding** and overflows the right edge (an
element reaches 1556 px in a 1440 px window), and **its refresh selector offers 2 s / 5 s / 15 s
while the poll is floored at 30 s** (`ACTIVITY_FLOOR_MS`), so the status line states a cadence the
page does not keep; Topic Explorer reads Earliest by default where the SQL editor now reads Latest,
its Read mode does not govern search, and its search bar carries two boxes
overlapping the Key and Header modes; Stream Flow scans the whole cluster by default and its
fitted graph shrinks six nodes below legibility. Read it before changing `DeadLetter.tsx`,
`TopicExplorer.tsx`'s search bar or `StreamFlow.tsx`'s form.
**Fixed since, all eleven**: Dead Letter has the *Observe* pages' padding and offers only the
cadences it keeps (`ACTIVITY_REFRESH_OPTIONS`, `activityRefreshChoice`); Topic Explorer opens on
Latest with its read mode beside the sample it governs, hidden during a search, and the two
"… too" boxes folded under Scan options and announced when off their default; Stream Flow offers
to narrow the next trace to the topics reached and frames a long chain at a readable scale from
its source (`readableFitTransform`; `0` still fits all); `GET /api/forecasts` carries
`shadowEnabled`, so the panel no longer asks for a shadow that answers 404. Nothing is left open.

**A note on the runtime these reports name.** Several of them — `PROCESS-MINING-LLM-CALLS-AUDIT.md`,
`EMBEDDED-LLM-SCOPE.md`, `DOCKER-AUDIT.md` — were written against the Ollama stack
(`compose/ollama.yml`, the `OLLAMA` provider), and the paragraphs above keep that name where it is
what was measured. The local runtime is llama.cpp now: read `compose/llama-cpp.yml` and `LLAMA_CPP`
for the stack and the provider those findings apply to today.

`METRICS-FORECAST-AUDIT-2.md` (2026-11) is the second pass over metrics and forecasts: the series
preparer, the quality window, the baselines, the observation journal, the setup assistant's history
preview and the offline images. It implemented nothing; all of it was fixed afterwards, P1 by decoding a series' latest result only when its immutable `result_key` changes and P3 by memoising the identity hash per distinct tuple (measured first: 2.45 of 10.4 ms). Its headline is that **the cycle the assistant
proposes (`detectCycle`) is claimed on 94.5 % of random walks** and applied by default — a raw
autocorrelation about the global mean is high at every lag of a drifting series — with a half-lag peak
test simulated to fix it; two silent history cuts (the preview does not normalise the metric the way the
approval does, and enrolment slots are never released, so the 101st metric of a process is not
recorded); a threshold suggestion that ignores its direction; and one optimisation worth the most to an
operator (a single counter reset refuses the whole 512-point context). The checks it ran are in the
report, including what stayed green (334 Java cases, 1 972 Vitest cases) and the three claims left "to
verify": an empty `inputs.tag` in the publication workflows on a tag push, the relative paths of
`compose/llama-cpp.yml`, and one aborted test it did not trace.

`FLOW-STUDIO-AUDIT.md` (2026-12) reviews `/flow-studio` — the three WebGL views, the HUD, the SSE
client and `FlowTelemetryService` — for UI, UX, usability and performance. It implemented nothing.
Its P0s: an SSE subscriber whose send fails is never unsubscribed (the `closed` flag set in the
`catch` makes the completion cleanup a no-op), so the poller keeps reading the cluster every second
after the tab is gone; the HUD's outline buttons sit at ≈ 1.4:1 contrast on the forced-dark canvas;
and the global `Space` shortcut swallows keyboard activation of every button on the page. Its P1s:
replay moves nothing in Aqueduct and Loom, the replay index drifts once the 120-tick ring is full,
the views draw the first topics alphabetically while `selectTopTopics` is never called, and the
server-side truncations (512 partitions, `groupSnapshot` truncated or failed) are silent and render as
zero lag. Two of the three views it reviews (Aqueduct and Loom) have since been removed, and the third became
Topography (`docs/notes/frontend.md`). Measured: JS main-thread cost stays under 2 % at 512 partitions, a tick weighs ≈ 250 kB.
