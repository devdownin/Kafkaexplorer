# CI, checks and governance — design notes

Extracted from `CLAUDE.md`. What each workflow and each `docs/check-*.py` guards, and
why. The doc checks expire their own exemption lists, so read this before adding one.

## What each workflow builds, and what gates it


`ci.yml` triggers on `push` to **main only**, plus `pull_request`. Listing feature branches under `push` as well built every commit twice once its PR existed — the `push` and `pull_request` events both fired, and the `concurrency` guard cannot collapse them because `github.ref` differs (`refs/heads/<branch>` vs `refs/pull/<n>/merge`), putting them in separate groups. Branch work is covered by its PR; `workflow_dispatch` builds a branch before one is opened.

That `pull_request` carries **no base filter**, and the day it did is worth remembering. It read `branches: [ "main" ]`, which sounds like a harmless mirror of the `push` line and is not: a pull request whose base is *another branch* — the shape this repository uses whenever a series is reviewed in pieces — matched the filter and therefore ran nothing at all. Not a reduced gate, no gate: no build, no suite, no CodeQL, no dependency review. Three such pull requests were reviewed and merged that way, and `main` went red on **ten tests** the moment they met, none of which any run had ever executed; the only thing that had ever built those branches was somebody remembering to fire `workflow_dispatch` by hand, which is a gate that depends on a habit. The filter is gone from `ci.yml`, `codeql.yml` and `security.yml` alike — the three that carried it — and it costs no double build, `push` still naming main alone, so a stacked branch fires the `pull_request` event and nothing else.

Every job carries a `timeout-minutes` (the GitHub default is 360, so a wedged test would burn six hours of runner), and a failed build uploads `target/surefire-reports/` as an artifact — a run that is green locally but red here is expected from time to time, since CI resolves the real `io.confluent` jars while the local offline harness uses stubs.

`release.yml` runs `./mvnw -B clean verify -P build-frontend`, **not** `package -DskipTests`. A tag can be pushed at any commit and nothing verified that commit had ever been green, so a release could ship code no suite had run against; the `docker` job inherits the gate through `needs: build`.

**A release whose build failed is taken back to draft (`withdraw`, `ci/withdraw-release.py`).** A Release published from the GitHub UI exists before the workflow has built anything — the `release: published` event is what starts it — so a failing build left a public page with no JAR, no checksum and no image, listed by GitHub as the *latest* release. `v2.11.0` was exactly that: tagged 29 minutes after the commit that broke the frontend type check, `verify` failed on `TS2552` fifty seconds in, nothing was published, and the empty page stayed. The gate did its job; what it left behind was the page. The `withdraw` job sets the Release back to draft and writes why at the top of its notes, once. It runs **only** for a failed `guard` or `build` (on both `release` and `push` events): when a GitHub UI publication fires both triggers and `push` supersedes `release` in the concurrency group, `ci/withdraw-release.py` looks up any empty published Release by tag, while leaving a bare tag push (HTTP 404) or a Release that already carries assets untouched. A failing `docker` job leaves a Release that has its JAR and checksum, which is not hidden; and a run cancelled by the concurrency group (the older of the two runs a UI publication starts) is not a failure. The script runs from the **default branch**, not the tagged commit, which may predate it, and receives the tag through `env:`, never spliced into a command. Publishing the draft again would only rebuild the same commit: the note says to cut a new tag.

**A "CI is green" gate on the tag was considered and rejected.** It looks like the missing half and is not: `build` already runs `verify`, and a red `CI & Deployment` is not a reason to refuse a release. Measured on the last six tags, `v2.10.0` was tagged with that workflow red — `Smoke-test the SpectraLLM stack`, because `check-image-pins.py --published` fails by design in the window between a sibling project's release and the pin bump — and its release was correct. A whole-workflow gate would have refused it; a gate on only the jobs that build would repeat `verify`. The one tag it would have stopped, `v2.11.0`, was stopped by `verify` already.

The `docker` job builds **`Dockerfile.release` from the JAR the `build` job produced**, not the multi-stage `Dockerfile` from source. It used to do the latter, which meant the release recompiled everything a second time, *without* the test gate, and the published image could drift from the JAR attached to the Release; the `upload-artifact`/`download-artifact` hand-off between the jobs fed nothing. Now the artefact is downloaded to `dist/` (**not** `target/` — `.dockerignore` excludes that, so the JAR would be missing from the build context), staged as `./app.jar`, and copied into a runtime-only image. Both ends are guarded: the build fails if `target/` does not hold exactly one JAR (`spring-boot:repackage` leaves the plain one as `*.jar.original`, which the glob does not match), `upload-artifact` uses `if-no-files-found: error` and the release step `fail_on_unmatched_files: true` — the default `warn` would publish a Release whose only content is its notes. A `SHA256SUMS.txt` is attached alongside the JAR.

`ci.yml` builds the multi-stage `Dockerfile` on every run (`push: false`, GHA layer cache). Nothing built the image before a tag was pushed, and that is precisely how it broke: `vite.config.ts` sets `build.outDir: '../resources/static'` (the path Maven wants for an in-place build), so from `/app` the frontend stage wrote to `/resources/static` while the next stage copied `/app/dist` — `"/app/dist": not found`. main stayed green and **v1.2 shipped a Release JAR with no GHCR image behind it**. The Dockerfile now pins the output itself (`npm run build -- --outDir /app/dist --emptyOutDir`) rather than depending on that config value; keep it that way, and keep the CI image build, or the same class of breakage returns unnoticed.


## Testing

Tests use JUnit 5 + Mockito. Unit tests mock Kafka and Flink — no broker needed. Integration tests (`ApplicationContextTest`) use `@SpringBootTest` with `DynamicPropertySource` to inject test config.

**A case that leaves the Flink runtime busy fails itself, rather than its neighbour.** The two `FlinkSqlService` classes that drive a real MiniCluster share one runtime for the whole class (`@TestInstance(PER_CLASS)`), and a case whose budget expires cancels its job without waiting for the cancellation to land — during which the mutation in flight holds the coordinator's write lock and the *next* case, whatever it is, gets `The Flink runtime was busy`. It cost three rounds of diagnosis to see that, because the symptom lands on an innocent: `xmlExtractUdfIsRegisteredAndParsesXml` answering `Table 'xml_messages' not found. No matching Kafka topic exists.` — the other engine's sentence on a query the planner has always served — and only where the execution order puts it after the culprit, which meant in CI and nowhere else. An `@AfterEach` in each class waits, bounded, for the runtime to become free again (`FlinkSqlServiceTest`) or for the job registry to empty (`FlinkSqlServiceInsertVariantsTest`), so the case that leaks is the case that goes red and the one that names it. Cases that started nothing pay nothing — the first attempt succeeds immediately — and a case added later has nothing to remember. The circuit breaker is reset in `@BeforeEach` beside the mocks for the same reason: `flinkSelectDisabled` has the lifetime of the process, which is right in production and a leak in a class where several cases provoke an engine failure on purpose.

`AuditServiceTest` overrides `persistAuditHistory()` to skip real Kafka writes.

**The Process Mining eval has two halves, and only one of them is a unit test** (`eval/`). Nothing
measured whether the prompt work does what it claims, and that failure mode is silent by
construction: a plausible answer about an invented pipeline reads exactly like a correct one. The
way to tell them apart is a dataset whose right answer is known, and `setup-demo.sh` seeds one.
`DemoPipelineFixture` loads it from `src/test/resources/eval/demo-order-pipeline.json`, which holds
**records rather than digests** — a digest is what this application computes, so committing one
would let the fixture and the digester drift together and agree with each other about a payload
neither had read. It is also **not captured from a live cluster**: a capture is a snapshot nobody
can regenerate without a broker, so it is written from the seeder and resolved against it by
`docs/check-eval-fixture.py` (every topic, every order id, every redelivery, the two corrupt
payloads verbatim, and the assertion that the payments and shipments still carry no order id in
their bodies). `ProcessModelEvalTest` asserts the aggregate exactly and runs in `mvn verify`;
`LlmAnalysisEvalTest` calls a real model, asserts loosely, carries `@Tag("llm-eval")` — excluded by
surefire's `excludedGroups` **and** by `verify-offline.sh`'s `--exclude-tag`, since it costs money
and needs the network — and **skips rather than fails** when nothing is configured, a test that goes
red for want of an API key being one people learn to ignore. Writing it is what found the
truncated-record defect described under `ProcessModelBuilder`.

**It also carries the first half of the bilingual-prompt experiment** (`theShippedPromptHoldsItsFormat`,
`-Dllm.eval.runs`, default 3): the system prompt is English and the user prompt's headings are
French, small models are reputed to hold a format less well across a language switch, and nothing
had measured that *on this prompt*. It measures the shipped prompt and reports the rate — a parse
failure, an answer that parsed with no flowchart, and an unreachable endpoint being three different
answers. An English variant is deliberately **not** shipped to compare against: a second production
prompt is a second surface to keep in step for ever, built on a belief, and a prompt that holds the
format every time on the model under test answers the suspicion without one. Only a run showing
failures justifies building it, and it would then be justified by a number.

**The SQL assistant has an eval of its own, split the same way** (`eval/AssistantEval*`, lot 0 of
`EMBEDDED-LLM-SCOPE.md`). `AssistantEvalDatasetTest` runs in `mvn verify` and needs no model: every
one of the fifty references in `src/test/resources/eval/assistant/cases.json` must pass the very `AssistantSqlGate` a
model's answer goes through and return rows on the fixture, every `FIX` statement must be refused
by the planner *as the statement's fault*, and the comparison rule is checked on itself — a wrong
reference would score a right answer as wrong, with nothing in a model run able to tell. The
fixture is the seeder's payloads with the clock frozen, registered **as the application would
register them**: columns from the real `JsonSchemaInferrer`, and `DdlGeneratorService`'s rule on
`event_time` — the payload's own epoch-seconds `BIGINT` when it has one, so no window TVF plans
over it, which is the product's real situation on the demo topics. `AssistantEvalTest` carries
`@Tag("assistant-eval")`, excluded like the other two and skipping without `ASSISTANT_EVAL_MODEL`;
it runs the real `AssistantService` and then **executes** each accepted statement, scoring
"accepted and wrong" apart from "accepted", the plausible wrong answer being what the gate cannot
see. `bin/llm-eval.sh` runs it per candidate through a local llama.cpp server (one `llama-server` per candidate), beside Process Mining's `LlmAnalysisEvalTest#reportsTheAnalysisForComparison` — both consumers of one model, one summary. Before any model was
pointed at it, an oracle that answers the reference proved the chain — and scored 47 of 50, the
three misses being a product defect rather than a harness one: on a `FIX` whose statement did not
parse, or named a table that does not exist, the context found no table and the assistant answered
"name a table" without asking the model.

**The MCP agent harness is a third kind of test, and it is being built in layers** (`eval/agent/`,
`SPECAGENT.md`). The MCP module carries some 270 unit tests, `McpServerBootTest` proves Spring AI
registers the fifteen tools and `McpTransportContractTest` proves a third-party client can reach
them over a bound port — and none of that reaches what the module exists for. Its value
proposition is a claim about what a *model concludes*: that an empty result carrying
`stopReason != EXHAUSTED` is not read as "it does not exist". A unit test can assert the field; only
a model can falsify the conclusion. So a scenario renders **two independent verdicts**, and the
split is the design: the trace — which tools were called, in what order, and what happened after a
refusal — is captured by the harness's own MCP client and asserted mechanically, with no model and
no prose in the loop; only what the agent *asserts* is judged, by a second model call, on a grid of
decisions (`mustAssert` / `mustNotAssert` / `mustQualify` / `mustCite`) rather than of wordings. The
grid's rule is this repository's own precedent from `LlmAnalysisEvalTest`: a tighter assertion on a
model's prose is a test that fails on a paraphrase. `mustQualify` and `mustCite` are what catch the
right answer for the wrong reason — an agent that answers correctly without citing the coverage it
was served did not read the coverage, it was lucky.

**Everything deterministic lands first, and runs in `mvn verify`.** `AgentScenario`,
`ScenarioLoader`, `ToolCall` and `ToolCallTrace` are the model, the reader and verdict 1, with their
own unit tests and no model call anywhere: `ToolCallTraceTest` builds the traces an agent could
really produce — an ignored resume token, a refused call re-issued with its constraint dropped, a
retry that did not wait as long as the rate limiter asked, a tool name that is not in `tools/list` —
and asserts the sentence the harness prints about each. **The MCP client and the loop are in that
half too**, which is what `AgentModel` exists as an interface for: `McpHttpClient` is a third-party
client by construction — JSON-RPC over HTTP, answers read as text, never a bean and never one of the
server's own SDK types, which is what lets it notice the Jackson 3 transport losing a `Measured` the
Jackson 2 REST surface still serialises — and `AgentRunnerTest` drives a scripted model through it
against a stub server. Three of the loop's rules are asserted there rather than only in a run that
costs money: the call ceiling stops the loop and is *reported* (a run that quietly truncated and then
answered would show a passing trace for an agent that never finished); a refusal goes back to the
model as content rather than being absorbed, since what the agent does after being told no is the
entire subject of the guard scenarios; and the system prompt is asserted to contain none of
`coverage`, `stopReason`, `measured` or `EXHAUSTED` — the tool descriptions carry the reading rule
ahead of the payload at some cost, and a harness that repeated it would be measuring its own prompt.
The two `AgentModel` implementations, the judge and the report are there too, and all three are
exercised against stubs rather than against a provider. **What the model clients assert is the
request as much as the answer**, because the request is where a harness quietly stops measuring what
it claims to: the tool schemas have to reach the model as the *server's* own — a schema rewritten in
the harness would mean the model chose against a description the harness wrote, which is the one
variable a run holds fixed — and a refusal has to arrive carrying *which* refusal it was, or every
guard scenario poses a question the transcript never asked. A provider error is raised rather than
folded into an empty turn, for the same reason in the other direction: scored as "the model said
nothing", it becomes the agent failing a scenario, which blames the wrong party.

**A local model can be the agent, and the judge can live elsewhere.** `CLAUDE_PROVIDER=SPECTRA`
used to be refused because SpectraLLM's `POST /api/query` is single-turn and knows no tool; the
harness now drives the `llm-chat` llama-server behind it instead, through the OpenAI client that
already spoke to a local server. Three things in `AgentModels` follow from what that server is, each
asserted in `AgentModelsTest`. `CLAUDE_BASE_URL` is not read for it — under that provider it names
Spectra's API, so a chat completion posted there answers 404 about a server that is fine — and the
port is `AGENT_EVAL_LLM_PORT`, the variable `compose/spectra-hub.agent-eval.yml` publishes. No key is
sent, since llama-server has no authentication and an OpenRouter key has no business reaching it.
And two model *names* on one llama-server are one model, so `judgeIsTheAgent` is true there whatever
the names say: that is why `AGENT_EVAL_JUDGE_PROVIDER` exists, so a 7B agent on a laptop is graded
by a hosted judge rather than by itself. The overlay passes `--jinja`, without which llama-server
ignores `tools` and the model answers in prose — scored as an agent that never looked, a verdict
about the server blamed on the model — and folds the hub's two 8k slots into one 32k window, because
the tool descriptions alone take most of 8k and llama-server truncates without a word.

**The judge's own honesty is where the harness could most easily lie to itself.** It sees the answer
and the grid and nothing else — shown the trace it would grade the approach, which the trace already
asserts exactly, and two measurements of one thing make one that can disagree with itself; shown the
invariant it would be told the right answer and asked whether the agent found it. And a reply it
cannot read is **not judged**, never partially believed: an unparseable answer, a partial grading, a
renumbered set of findings. Filling the gaps with "met" passes a scenario nobody scored; filling
them with "not met" fails an agent for the judge's mistake. Both are the false verdict, in opposite
directions, and `ScenarioReport` keeps the three outcomes apart so a skip is never counted as a pass
and every attempt of a repeated run has to pass rather than the last lucky one.

**`serverConfig` is applied by recreating the container, and that has a rule with teeth.** There is
no endpoint that sets an arbitrary `explorer.mcp.*` at runtime and adding one would be the back door
the format forbids, so `StackReconfigurer` sets the environment variable and recreates the
`explorer` service — scenarios sharing a configuration share a boot. It **refuses a key
`compose/mcp.yml` does not publish**: compose passes only what the file names, so a setting written
into a scenario and absent from the overlay would leave the container on its default while the
scenario believed it had changed it. That rule is what added two ceilings and the approval list to
the overlay rather than letting three scenarios measure the wrong world.

**The loader is strict in both directions, and the second one is the point.** A missing field is
refused, and so is an *unknown* one: a scenario carrying `mustNotCite` — a key this harness has
never had — would otherwise load, run, and report green having asserted nothing. A scenario file is
the entire content of a case, so a typo in one is not a case that tests slightly less; it is a case
that tests less than its author believes, silently. The same reasoning refuses a duplicated key
(YAML keeps the last one), an `id` that disagrees with its file name (nobody finds it from a failure
message), a `trace.maxCalls` above `maxToolCalls` (a bound that can never bind), a tool named in both
`mustCall` and `mustNotCall`, and a scenario asserting nothing at all. `serverConfig` accepts
`explorer.mcp.*` and refuses everything else: the harness knows no back door, and forcing a partial
scan is done by lowering a published ceiling, exactly as an operator would.

**`verify-offline.sh` compiles with `-parameters`, and that one flag is the difference between a
stand-in and a lie.** Maven passes it — Spring Boot's parent POM sets it by default — and the
script did not, so the bytecode it produced carried no parameter names. That is not cosmetic here:
Spring AI derives every `@McpTool`'s JSON schema *from the method signature*, so under the offline
harness the whole tool surface declared `arg0`, `arg1`, … and a client calling
`kex_describe_topic` with `{"topic": …}` was refused by the input validator for a missing
`arg0`. It was found the way such things are — a new test failed for a reason that made no sense
against the real build, and checking the flag came before believing the failure. A harness that
compiles differently from the build it replaces reports defects that do not exist and hides ones
that do, and this one would have hidden exactly the class of defect `McpServerBootTest` exists to
catch.

`KafkaClusterIntegrationTest` carries `withStartupAttempts(2)` and a three-minute startup timeout, and neither is decoration: a launch that fails is not a test that failed, and it took the whole `mvn verify` down twice in twelve hours on hosted runners — once on a pull request, once on a push to main — with this class's own assertions never having run. That is survivable on a pull request, where a re-run costs minutes; it is not on `release.yml`, which gates a tag on the same `verify` and offers no retry short of cutting the version again. The retry covers the *launch* only — a broker that started and then misbehaved is a finding, and retrying that would hide exactly what the class exists to catch. **Its fixtures wait for partition leaders and check every send**: `createTopics` returns before each partition has a serving leader, a producer that starts there can lose a batch, and `flush()` says nothing about it. That surfaced as a wrong count (1336 for 1000) in the v2.33.0 release build. Create topics through `createTopicsAndAwaitLeaders` and write through `CheckedProducer`, whose `flush()` fails on a record that was not written.

**The third failure came *with* that retry already in place**, which is what took the diagnosis past "flaky": two attempts inside the same minute failing identically is not a random hiccup. Two things followed. `src/test/resources/logback-test.xml` raises the Kafka clients to WARN **for tests only** and leaves `org.testcontainers` at INFO — when the container does not start, every consumer and admin client still open spends its teardown retrying against an address that answers nothing, thousands of lines of it, and the Testcontainers exception naming the cause ends up above the tail GitHub's job-log API serves; all three diagnoses had had to stop at "the container did not start". And the `build` job now authenticates to Docker Hub when the secrets exist (same guard as `release.yml`, so a fork skips it and a refused login cannot fail the build), on the hypothesis that anonymous pulls from a shared runner IP were hitting the per-IP rate limit — which is what an immediate retry does not forgive.

**That hypothesis is unrefuted rather than confirmed, and the distinction is the point.** Measured ten days later: over the thirty most recent completed CI runs on `main`, three failed, and **none of the three was the `build` job** (they were the SpectraLLM stack smoke test, the documentation-link check and the demo-seeder test). So the failure has not recurred — three times in thirteen hours before, zero since — but no log ever named a pull limit, because there was no failure left to name it. If it returns, the logging is what will say whether the guess was right; do not promote it to a cause in the meantime.


**A seed that is not checked fails somewhere else.** The v2.33.0 release build stopped on a record
count 336 too high in `aRefreshCycleOverTwoQueryMetricsIsMeasuredAndBounded`, and the count was right:
the producer had silently dropped 336 records. On topics created an instant earlier, a partition's
first batch was refused with `NOT_LEADER_OR_FOLLOWER`, the batches already in flight behind it became
`OUT_OF_ORDER_SEQUENCE_NUMBER` until the two-minute delivery timeout, and `flush()` reports nothing. A
bulk seed therefore sends with one request in flight and waits on every `Future`.

**That class is also where the real broker gets asked the questions a mock cannot answer.** The three snapshot-read faults described under `KafkaSnapshotReader` were all found by hand against a live stack, and not one of them is reproducible against `MockConsumer`: it emulates neither an out-of-range seek nor the `auto.offset.reset` that follows one, and it delivers exactly what it was handed rather than prefetching in the background. So the suite — which already runs a Kafka 4.4 broker through Testcontainers — now seeds the state that produces them: a three-partition topic with four records per partition and everything below offset 2 removed with `deleteRecords`, which is what retention leaves behind. Three assertions on it: a trimmed topic read in full through `KafkaSnapshotReader`, a multi-topic snapshot returning **every** topic it was asked for, and the audit's own `getEarliestRecords` path over the same trimmed topic. Verified to bite — with the beginning-offset clamp reverted, two of the three fail — where the unit tests beside them pin the same rules against a mock and could not have caught the clamp at all. The general rule it states: a defect produced by the client's own behaviour belongs in the integration suite, because a mock that cannot fail is not coverage.

**The metric templates' scan bounds are asked here too, and that question has now been answered twice — the second time correctly.** A mock cannot refuse a setting it has never heard of, so `MetricService`'s bounded-scan option had been added on a reading of the connector's documentation, and the first real-broker run appeared to refuse it. That verdict was confounded, in two ways neither visible from the test: the hint never reached the planner (`stripSqlComments` erased it — a Calcite hint is comment-shaped, and the engine's own log printed the query without it), and the key actually refused in the same `WITH (…)` was `json.ignore-parse-errors` written without its `value.` prefix, the exception listing every unconsumed option together so the blame fell on the one just added. With both fixed, `thisConnectorBoundsAScanWhenAsked` measures the opposite: the count runs through the planner and its source tasks reach `FINISHED`, which an unbounded source never does. The unbounded half of the same case is what keeps that conclusive rather than tautological — without the option the identical query spends its budget and falls back. **`MetricService` still sends the startup mode alone, deliberately**: what bounds a metric's read changes what the metric *measures*, and that is a change to argue on its own rather than a line to flip. The sibling case pins the path a count-delta side really takes — `directSql` to the direct reader, one row rather than a changelog, a number that had to come out of the broker — and it is why the wrong option was survivable: the count was right all along, by the other route. Both build their own local Flink cluster on demand rather than as a field, since the rest of the class talks to the broker directly and should not pay for one.
`AuditControllerTest` and `TopicControllerTest` pin the two endpoint families whose whole contract is in their status codes, and where a wrong code is a different *answer* rather than a rougher one: a second audit refused with **409 carrying the in-flight run's id** (so the page attaches instead of reporting a failure), no run yet as **204** and not an empty report, a comparison of two pre-graded-severity runs as **409** and not 404, a record offset that holds nothing as **404** (compacted or out of range, which a caller must tell from a failure), and — the distinction the consumer-lag work was done for — a consumer or delay read that *failed* answering **200 with `available: false` and its reason**, since "nobody reads this" and "we could not ask" must not arrive as the same payload. Writing the first of them found that **`AuditOptions` carried six primitive `boolean` components**: Jackson binds a record through its canonical constructor, so `{}` or a body naming only a prefix failed the whole request with a 400 quoting a Jackson internal — on an endpoint that declares `@RequestBody(required = false)`, which made accepting *no* body while refusing `{}` incoherent. It has a boxed `@JsonCreator` now, where an absent flag means the check runs, so `{}` means exactly what sending nothing means. Same defect and same fix as `StreamFlowRequest`. **Every `@PathVariable` / `@RequestParam` in `web/` carries an explicit name.** That began with these two controllers, on a rationale that was wrong twice over — it was credited to a convention `QueryController` already followed, and `QueryController` was one of the four that did not follow it (`LineageController`, `MetricController` and `ProcessMiningController` being the others, eleven sites between them). The reason itself holds: `verify-offline.sh` compiles with plain `javac` and passes no `-parameters`, and Spring 6.1 removed `LocalVariableTableParameterNameDiscoverer`, so an unnamed one fails at *request* time under that harness with "Name for argument of type [java.lang.String] not specified" — never at compile time, and never under Maven, where `spring-boot-starter-parent` supplies the flag. A pass over part of `web/` therefore fixes nothing an operator would notice; the rule is the package, and it is cheap enough to keep.

`MetricControllerTest` pins `POST /api/metrics/suggestions`, whose body is **optional** and whose record grew a component (`fieldMappingId`) after it shipped: no body at all, `{"flowChains":[]}`, `{"fieldMappingId":"x"}` alone, and a whole trace with hops that omit half their fields. Jackson binds a record through its canonical constructor, so an absent property arrives as `null` — the same class of failure `StreamFlowControllerTest` was written for, on the one endpoint-bearing controller that had no test.

`KafkaAdminServiceActivityTest` drives the sparkline's read through a mocked AdminClient that **behaves like a log** rather than returning a canned response: each partition is a list of record timestamps, and a boundary resolves to the first record at or after it — or to no offset at all when every record predates it, which is the case a caller must not read as "offset 0". What it pins is mostly what the curve must not say: a quiet topic and an unreadable one are two different answers and only one is a row of zeros, a window retention has eaten into is reported as such, and a partition that did not answer makes the series a floor with the note saying so. The instant is a parameter (`getTopicActivity(..., nowMs)`, package-private beside the public method that reads the clock): the window is derived from the clock, so a test computing the alignment a microsecond before the method does would fail whenever the two land either side of a bucket boundary.

`KafkaAdminServiceLastMessageTest` is its sibling on the dashboard's other column, and holds a mocked `AdminClient` **and nothing else** — which is half the assertion: the read it covers used to open a consumer and poll every partition of every topic, so a revision that went back to that answers nothing at all here. The rest is the shape of the answer rather than its cost, because the cost is not observable from outside: an empty partition's `-1` is not an instant (1970 rendered as "56 years ago" is a worse answer than the absence the UI already knows how to show), a partition that did not answer costs its own contribution and never the topic beside it, and a topic that could not be described costs its own row — a name deleted between the `listTopics` that produced it and the call that uses it being an ordinary race on a live cluster. `asksTheBrokerForTheMaxTimestampRatherThanReadingRecords` names the spec explicitly, since "answers correctly" alone would also be true of a far more expensive route. Five of its six cases were checked to fail against the revision they describe; the sixth asserts an absence the broken path also produces, and is a regression guard rather than a defect proof.

`SettingsStoreTest` and `StoredSettingsInitializerTest` cover the two halves of keeping what the Settings page is used to enter, and most of what they pin is a way for the fix itself to fail quietly: a field taken over that nobody entered (which would freeze this release's defaults into the file), a credential dropped without a word, a file from another version read as if it were this one, and — the one the whole design turns on — the precedence between an environment variable and a stored value, in **both** directions, per field, and through the `ANTHROPIC_API_KEY` alias. The last test of the pair runs the real round trip: the store writes, the initializer reads, which is the seam where a format written one way and read another would show up. `FlinkTableRestoreTest` does the same for table definitions by building a *second* `FlinkSqlService` over a fresh Flink `TableEnvironment` pointed at the same store — the only honest way to simulate a restart — and asserts that the schema that comes back is the one that was written rather than a generated one. Two of its cases were wrong on the first run for a reason worth keeping: Flink resolves a connector only when a table is *read*, so `WITH ('connector' = 'no-such-connector')` is accepted at DDL time; a definition that genuinely fails needs a type that does not exist.

`StreamFlowControllerTest` uses **standalone MockMvc** (no Spring context): nothing there needs one, and registering only that controller is what makes its "GET /stream-flow answers 404" assertion meaningful — that mapping once shadowed `SpaController` and turned a page refresh into a 500. It also pins the 400-with-a-message contract on both endpoints, and it is what caught the record-binding failure on a minimal JSON body.

`FlinkSqlServiceTest` and `FlinkDdlValidationTest` **pass on Flink 2.4**. Before the migration these suites were broken (SELECT was routed to `kafkaDirectSelect()`, so tests against in-memory `createTemporaryView()` tables failed with "Table not found"; DDL validation hit a Calcite `SqlParserException`). With the Flink planner path restored (the `THREAD_PROVIDERS` fix, see above), SELECT resolves in-memory views through Flink and the whole suite is green. The Flink-native SELECT tests that were once `@Disabled("KAFKA_DIRECT")` (in-memory views, multi-topic JOIN, the `XmlExtract` UDF) are enabled again — they run against the restored planner, so the suite has no skipped tests.

`InternalTopicProvisionerTest` and the new cases in `FieldMappingStoreTest`, `MetricServiceTest`,
`AuditServiceTest`, `StreamFlowServiceTest` and `ExplorerGroupCleanupServiceTest` cover the
application's own resources on the cluster — the topics it writes and the groups it leaves — and
what they mostly pin is what those must *not* do: create anything of the user's, alter a topic
nobody asked to have altered, audit or trace themselves, or delete on a broker that never answered.
The two that describe a real defect were verified to fail against the revision they describe:
`aPrefetchPositionAtTheLogEndDoesNotEndTheRestore` (which needs a `MockConsumer` that lies the way a
real client lies, reporting the log end while handing over nothing — `MockConsumer` otherwise
advances its position only on delivered records and could never reproduce it) and
`anEvictedMappingIsTombstonedSoTheTopicFollowsTheSameBound`.

Test classes are in `src/test/java/com/compagnonsdudev/kafkasqlexplorer/`.


## Project governance & supply chain

The community-health files are the ones GitHub looks for, and the ones a stranger reads before
filing anything: `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `SUPPORT.md`,
`CHANGELOG.md`, `.github/CODEOWNERS`, the two issue templates plus `ISSUE_TEMPLATE/config.yml`,
and `pull_request_template.md`.

- **`CONTRIBUTING.md` names `mvn verify`, never `mvn test`.** It documented the latter, which runs
  neither ESLint nor Vitest — so a contributor following the file was green locally and red in CI.
  It also carries the `verify-offline.sh` escape hatch, since a contributor behind a proxy that
  blocks `packages.confluent.io` cannot build at all otherwise.
- **`SECURITY.md` supports the latest release only**, and says so rather than naming a version. It
  named `0.0.1` for eleven releases after that stopped being true. It also states plainly that the
  app has no authentication and that `POST /api/config` repoints the cluster at runtime — that is
  a deployment constraint, not a vulnerability, and a report saying otherwise can be answered by
  pointing at it.
- **`ISSUE_TEMPLATE/config.yml` keeps blank issues enabled.** The two templates cover a bug and a
  feature request; a usage question fits neither, and forcing it into one produces a worse issue.
  There is deliberately **no Discussions link**: the feature is disabled on the repository, and a
  contact link that 404s is worse than none — enable Discussions and add the link together.
- **`CODEOWNERS` requests reviews, it does not require them.** Requiring them is a branch
  protection rule on `main` ("Require review from Code Owners"), which lives in the repository
  settings and is the thing that turns the file into a gate.
- **`CHANGELOG.md` is closed by the release, not by hand.** `release.yml`'s follow-up step adds
  the version's heading and links below `[Unreleased]`, on the same pull request as the Explorer pin
  bump — both go stale at the instant the `docker` job publishes. Before that step existed nothing
  did it and nothing checked it, so thirty releases' worth of entries sat in a section asserting
  they had not shipped, `v1.7.1` through `v1.9.11`; those sections were reconstructed by first
  appearance across the tags, which is exact because entries were only ever appended. The contrast
  with the pin is the lesson worth keeping: a stale pin eventually reddens an unrelated pull
  request, a stale changelog reddens nothing, and the one with no backstop is the one that ran for
  eight weeks. `docs/notes/docker-and-stacks.md` carries the step's guarantees.
  **The step leaves the entries where they are**, since moving them conflicts with every open pull
  request that adds one, so shipped entries pile up under `[Unreleased]` again.
  `python3 ci/file-changelog.py` files each under the first tag that contains it, and adds the
  section of a release whose follow-up never ran; `--check` only lists them. Run it on a branch when
  few pull requests are open. Every pull request open at that moment may have to be rebased.
- **`pr-preflight` fails the run without holding `build` back.** The two run side by side: a stale
  version in a note must not hide the result of the Java tests, which is how the Flink 2.4 `ORDER BY`
  regression stayed out of sight. The deployment still needs both. Whether a red preflight blocks a
  merge is a branch protection setting, not something this file decides.

Three workflows beyond `ci.yml` / `release.yml` / `dockerhub-description.yml`:

- **`codeql.yml`** — static analysis of the *source*, on push, pull request and weekly. Trivy in
  `ci.yml` scans the released image, which means its OS packages and the jars it ships; it never
  reads a line of Java or TypeScript. That gap mattered here more than most: this app parses
  untrusted XML, assembles SQL, masks credentials inside generated DDL, and ships unauthenticated.
  The Java half uses `build-mode: manual` with `./mvnw -DskipTests -P '!build-frontend' compile` —
  `autobuild` would activate `build-frontend` (it is `activeByDefault`) and download a whole Node
  toolchain to rebuild a SPA the javascript-typescript half already reads from source.
  **It also copies its findings into the job log** — severity, query id, file and line, one row
  each. The check a pull request shows says `8 new alerts including 1 high severity` and nothing
  else: the detail lives in the Security tab, which needs write access on the repository, and the
  annotations API is out of reach from a CI environment. So "CodeQL is red" was diagnosed by
  guessing, and a guessed fix to an injection query is precisely the change that removes a
  deliberate behaviour to silence a check. Knowing *which* rows they are is also what lets them be
  crossed against the diff — which is how it was established that not one of the tree's twenty-nine
  security findings sits on a line the branch reporting them had written. The step cannot fail the
  job (`if: always()` so a red `analyze` is still explained, `exit 0` so a missing or unexpected
  SARIF stays a silence rather than a breakage), uploads nothing, and changes no verdict.
- **`security.yml`** — `dependency-review` on pull requests (fails on a **newly introduced** high
  severity advisory, and on licences that cannot ship inside an AGPL artifact), plus TruffleHog
  over the full history with `--only-verified`. The severity gate is narrow on purpose: it says
  nothing about the existing tree, so it cannot start failing builds on a morning nobody chose.
  TruffleHog **does** fail the build where Trivy only reports, and the asymmetry is deliberate —
  Trivy's findings are often unfixable transitive CVEs, whereas a verified secret is a live
  credential in a public repository.

- **`scorecard.yml`** — OpenSSF Scorecard, weekly plus on every `branch_protection_rule` event
  (that one change otherwise leaves no trace in the repository). It overlaps with nothing else
  here on purpose: CodeQL reads the code, Trivy the image, dependency-review what a pull request
  adds, and Scorecard the *project* — signed releases, pinned actions, branch protection, a
  published security policy. Those decay silently, because no build ever fails when they do.
  `publish_results: true` is what makes the README badge resolve. The Branch-Protection check
  needs a classic PAT as the optional `SCORECARD_TOKEN` secret — the default `GITHUB_TOKEN`
  cannot read those settings, so without it that one check reports unknown while the rest score
  normally; it stays optional so a fork is not failed on a secret it cannot have.

- **`image-pins.yml`** — `check-image-pins.py --published`, daily plus `workflow_dispatch` (weekly until the Argos Supervisor agent, which publishes several times a week, left the demo on 0.31.0 while Docker Hub served 0.43.0). The
  Explorer pin of the published-image stacks is hand-written as `${EXPLORER_IMAGE_TAG:-<version>}`,
  which Dependabot cannot read, so the only thing that moves it is `release.yml`'s bump pull
  request — and that step is `continue-on-error` by design, the image being published by the time
  it runs. The hole is not that posture but its consequence: when the step opens nothing,
  **nothing said so** — `release.yml` now opens an issue when it fails (`ci/report-followup-failure.py`, one per release; the step's `outcome`, since under `continue-on-error` its `conclusion` is `success`) — and the pin went stale in silence until the next pull request touching a
  file `hub-changes` gates on fails a check about something it did not change. `release.yml`'s own
  comment records that happening twice in one day; it then happened again across v1.9.3 and
  v1.9.4. So the release keeps trying to fix it and this asks the question on a timer, which is
  the same argument Scorecard rests on — what decays silently needs something looking at it when
  nothing else is happening. It deliberately does **not** open the bump pull request: that logic
  lives in `release.yml`, and a second copy is the drift this repository keeps removing. A
  registry that cannot be reached is a `::warning::` inside the script rather than a red run, so
  a failure here means the pin really is behind, and its message names the three files.

  **The pull requests the workflows open start no CI when `GITHUB_TOKEN` opens them** — GitHub's
  rule against workflow loops — so `release.yml`'s follow-up and `sibling-bump` each said "close
  and reopen". The optional `AUTOMATION_PR_TOKEN` secret removes that gesture: a fine-grained token
  (or an App token) with contents and pull-requests write on this repository, read as
  `secrets.AUTOMATION_PR_TOKEN || secrets.GITHUB_TOKEN`. It stays optional so a fork is not failed
  on a secret it cannot have, and the pull request body says which of the two applies. The branch
  push still uses the checkout's `GITHUB_TOKEN`; only the pull request's creation needs the other.

- **`agent-eval.yml`** — the MCP agent harness against a real model, `workflow_dispatch` only:
  never on a push or a pull request, for the reason `SPECAGENT.md` §6 gives (a model's weather has
  no vote on a merge). It is the run a sandbox cannot do — Docker, `huggingface.co` and
  `packages.confluent.io` — so the agent is SpectraLLM's `llm-chat` (3B or 7B, fetched by the
  hub's own `spectra-models` one-shot) and the server graded is the image built from the
  dispatched ref, never a published one. **It refuses to start without the judge's key** —
  `ANTHROPIC_API_KEY` or `OPENROUTER_API_KEY`, as `judge_provider` says, and only that one is
  exported to the run, since the harness reads `OPENROUTER_API_KEY` first and would otherwise hand
  it to an Anthropic judge. On OpenRouter `judge_model` has no default and is required: its ids are
  that catalogue's, and a guessed one fails on the first verdict, an hour in. Both inputs fall back
  to the repository variables `JUDGE_PROVIDER` and `JUDGE_MODEL`, so a judge chosen once is not
  retyped at every dispatch — which is why the provider is a string input and not a choice: a
  choice is never empty, and the variable behind it could never be reached. The key stays a
  *secret*; the first step says so when it finds none. A local model grading itself is not a verdict, and an hour spent producing one
  is worse than a red first step. It waits for the demo seed to *exit 0* before anything runs,
  since a fixture read from a half-seeded cluster grades the agent on topics that do not exist
  yet, and runs `mcp-probe.sh` first, so "the surface was never there" cannot be scored as the
  model reasoning badly. **`budget_scale` defaults to 5**: the scenario budgets were measured
  against a hosted API, a 3B on four CPU cores spends most of a 60 s budget reading the tool
  schemas, and an overrun there would report the runner's hardware as the agent's failure.
  `AgentRunner` applies the scale, names it in every overrun it reports, and the suite summary
  repeats it, so a scaled run is never compared with an unscaled one unawares. **`request_timeout_s`**
  feeds `AGENT_EVAL_REQUEST_TIMEOUT_S` (empty keeps the harness's 600 s): the 7B did not finish its
  first tool-laden turn within 600 s on this runner, and the scenario was skipped rather than graded.
  It is raised together with `budget_scale` (1800 and 30 for the 7B), or the turn that now completes
  overruns the scenario budget instead. The GGUF's digest
  is an optional input rather than a pin, because nothing here has observed it twice yet; the
  0.5B model `spectra-hub-stack` pins is too small to call a tool and would grade the scenarios
  rather than the agent. **The first real run ran nothing, and showed three things the unit tests
  could not.** It reached the scenarios and skipped twenty of them in eight seconds, plus one error:
  `StackReconfigurer` recreated the Explorer for the first scenario that moves a setting and
  returned as soon as the container had *started*, a minute before it answered — and in that
  minute the published port accepts a connection and closes it without a byte, which Java reports
  as `HTTP/1.1 header parser received no bytes`. Every scenario then met a booting server. So a
  recreation is now followed by a poll of `/actuator/health/readiness` (readiness rather than
  liveness: the scenarios read the broker) for up to four minutes, and a service that never
  returns fails with one sentence of its own. The configuration is recorded *before* that wait,
  since the container runs it whether or not it came up in time, and twenty scenarios asking for
  the same one must not each recreate it and each wait out four minutes. Second, restoring a
  mid-session tool switch sat in a `finally`, so when the endpoint was down the restoration's own
  failure replaced the "skipped" report with an error; it is now said once, inside the skip.
  Third, `mvn test` exits 0 over a suite that is all skips, so the workflow reads the summary line
  and fails when no scenario ran.

**The JAR is signed, keylessly** (`actions/attest-build-provenance` in `release.yml`'s `build`
job, hence the `id-token: write` + `attestations: write` on it). The image had a full SLSA
provenance and an SBOM while the JAR beside it on the same Release had only `SHA256SUMS.txt` —
and a checksum published in the same place as the file it describes answers "did this arrive
intact", never "did this come from here". Sigstore rather than GPG because there is no key to
store, leak or rotate: the signing identity *is* this workflow at this commit, in a public
transparency log. Consumers verify with `gh attestation verify <jar> --repo devdownin/Kafkaexplorer`;
`SECURITY.md` carries that, the image equivalent, and the reason to pin by digest in production.

**Every action is pinned to a commit SHA**, with the version in a trailing comment
(`actions/checkout@3d3c42e… # v7`). A tag is mutable and `softprops`, `peter-evans`,
`aquasecurity` and `trufflesecurity` all run with credentials or write scope. Dependabot updates
SHA pins and rewrites the comment, so this costs nothing to maintain — when adding an action,
pin it the same way rather than reaching for the tag.

**`package.json` carries `overrides`, and each one is a vulnerability its parent has not fixed yet.**
`monaco-editor` 0.58.0 pins `dompurify` 3.4.17 exactly — two advisories up to 3.4.18, and no newer
stable Monaco to move to — so the editor gets 3.5.0; `@typescript-eslint/typescript-estree` 8.72 asks for
`minimatch` ^10, and the ReDoS fix is in 11.0.1, so it gets 11.0.5, the line its own 8.73 moved to;
`zod` (through `eslint-plugin-react-hooks`) is lifted past the memory-exhaustion fix in 4.6.6. The
versions are exact and at least two weeks old when chosen, as everything else here. **Remove an
override once its parent ships the fix**: left behind, it pins a dependency nobody is looking at.

**The `dompurify` override is not enough on its own, and no scanner says so.** Monaco declares the
npm package but imports a copy of its own, under its `esm` tree, which an override cannot reach: `npm audit` and Trivy read the lockfile and go quiet while the bundle still
ships the old version — measured, 3.4.17 in the `monaco` chunk with the override at 3.5.0.
`monacoDompurifyFromNpm` in `vite.config.ts` sends that import to the npm package, for the build and
for the dev server, and stops the build if Monaco moves its copy. To check what ships, look for
DOMPurify's `.version=` in `src/main/resources/static/assets/monaco-*.js`. Remove the plugin and
the override together, once Monaco's own copy is past the advisories.

**`package.json` installs two TypeScripts, on purpose.** `@typescript/native` is TypeScript 7 and
provides `tsc`, which is what `npm run build` type-checks with. `typescript` is an alias of
Microsoft's `@typescript/typescript6`, for the tools that read the compiler through its JavaScript
API, which 7 replaced: `typescript-eslint` accepts `<6.1.0` only, so naming 7 `typescript` stops
`npm ci` on `ERESOLVE`. **Go back to a single `typescript` once `typescript-eslint` accepts 7.**

`.gitattributes` normalises text to LF in the repository while checking `*.bat` / `*.cmd` /
`*.ps1` out as CRLF. The tree mixes Unix entry points (`mvnw`, the `setup-*.sh` seeders,
everything the images run) with Windows ones, and a CRLF that reaches a shell script is the
classic `bad interpreter: /bin/sh^M` — inside a container, where it is awkward to diagnose.
`.editorconfig` describes what the tree already does (Java 4 spaces, frontend/YAML/shell 2,
`pom.xml` tabs); it is not an invitation to reformat.


## Documentation and API-contract checks

These run in the `docs-links` job of `ci.yml` — no network, no `needs`, seconds each.

- **`docs/check-links.py` résout tous les liens de la doc qui pointent vers le dépôt** (job `docs-links` de `ci.yml`, sans `needs` et sans réseau). `docs/DOCKERHUB.md` est rendu **hors du dépôt** : ses liens sont tous absolus, aucun n'est vérifiable en lisant la page, et un lien pourri reste invisible jusqu'à ce qu'un visiteur clique et tombe sur un 404 — sur la page censée vendre l'image. Le script découvre tous les fichiers Markdown et HTML suivis par Git, vérifie les ancres (titres GitHub et identifiants HTML), ignore les blocs de code et résout les liens par référence. Le script résout les trois formes (chemin relatif, `github.com/…/blob/main/…`, et une URL Pages vers `docs/…`) et **ignore les commentaires HTML** : les notes de maintenance de `DOCKERHUB.md` explicitent la forme des URLs Pages en `…/img/…`, dont l'ellipse était signalée comme image cassée.
- **`docs/check-api-types.py` fait pour le contrat d'API ce que les deux précédents font pour les liens et la configuration** (même job `docs-links`, même absence de réseau). Le front affirmait ses types au point d'appel — `axios.get<{ samples: string[] }>(…)` — et TypeScript croit une annotation écrite à la main : le jour où `GET /api/topic/{name}` a cessé de renvoyer des chaînes pour renvoyer des `TopicMessage`, rien n'a échoué à la compilation et la page Compare est morte en production sur l'erreur React #31, des mois plus tard. Les formes de réponse vivent donc dans **`src/main/webapp/src/api/types.ts`**, une par record Java, chacune marquée `@java <Record>` ; le script les résout contre `domain/*.java` — noms de champs **dans les deux sens** (un champ que le back a et que le front ignore, un champ que le front lit et qui n'existe pas) et types via une correspondance explicite (`String`→`string`, `List<X>`→`X[]`, `Map<K,V>`→`Record<…>`, un record→son interface, une enum→son alias d'union). La nullabilité est laissée au front **à toute profondeur** — toute référence Java est nullable, et `Record<string, string | null>` pour les headers Kafka est le type juste, pas un relâchement — sauf sur un primitif, où `null` décrit un cas qui ne peut pas se produire. Un type Java inconnu de la correspondance est **signalé**, jamais ignoré : c'est ainsi que ce contrôle-là pourrirait à son tour. La résolution consulte d'abord **les correspondances que les marqueurs `@java` déclarent déjà**, et l'identité de nom seulement ensuite : sans cela un record imbriqué devait garder son nom simple côté front — `ProcessModel.Activity` imposait une interface `Activity` dans un fichier de types partagé, à côté de `Edge`, `Variant` et `Endpoint`, des noms assez généraux pour entrer en collision avec la fonctionnalité suivante. L'ordre compte : l'ensemble comparé mêle noms d'interfaces TS et noms d'enums Java, donc une enum Java se résolvait sur son propre nom et le marqueur qui la renommait n'était jamais atteint. Un nom simple revendiqué par deux déclarations sous deux noms TS différents est **abandonné** plutôt que résolu au dernier arrivé — un contrôle qui tranche en silence est pire qu'un contrôle qui dit qu'il ne sait pas. Une interface sans marqueur `@java` reste non vérifiée, ce qui est permis mais visible. La couverture est ce qui compte : elle est passée de 9 interfaces à 20 records vérifiés (`TopicSearchResponse`, `QueryInitResponse`, `MetricConfig`, puis toute la famille `AuditReport` — `TopicAudit`, `TopicIssue`, `FlowAudit`, `StepInfo`, `HealthStatus`, `AuditStatus`), et les formes anonymes déclarées au point d'appel — le motif exact qui a tué Compare — ont été rassemblées dans ce fichier. Trois d'entre elles étaient des copies littérales sous un autre nom (`SchemaInfo` = `QueryInitResponse`, la `TopicSearchResponse` de `topicSearch.ts`, le `MetricConfig` de `Metrics.tsx`) : elles sont maintenant des alias ou des imports, une seule forme par endpoint. Une union de littéraux de chaîne est acceptée là où Java déclare `String` — le serveur n'émet que cinq `stopReason` et l'UI branche dessus ; élargir le front à `string` pour satisfaire le script supprimerait de la sûreté de type au nom d'un contrôle qui existe pour en apporter. L'inverse reste une erreur : `string` en face d'une *enum* Java, où l'ensemble fermé existe des deux côtés. Le script lisait aussi **un seul record par fichier** (`search`, pas `finditer`), ce qui rendait invisible un record imbriqué : `FlowAudit.StepInfo` est déclaré dans `FlowAudit`, donc marquer une interface `StepInfo` répondait « matches no record in domain/ » — une erreur qu'on ne distingue pas d'une faute de frappe, sur un type qui est là. Un angle mort dans un contrôle est pire qu'un trou de couverture : il ne se contente pas de rater la dérive, il plaide contre la déclaration correcte.

**`AuditReport.globalStats` est un `Record<string, unknown>`, et c'est un arbitrage.** Le record Java déclare `Map<String, Object>` ; la page en a une lecture bien plus riche (`GlobalStats` : phase, progression, `stopReason`, `healthScore`, `scopeNotes`…), mais cette forme n'est promise par aucun record — elle est assemblée clé par clé dans `AuditService`. La déclarer typée dans `api/types.ts` ferait passer une convention pour un contrat, ce qui est exactement l'affirmation écrite à la main que ce fichier existe pour supprimer. Le rétrécissement est donc explicite et tient en **une ligne commentée** de `Audit.tsx`, au seul endroit qui lit ces clés.
- **`docs/check-doc-paths.py` résout les chemins que `CLAUDE.md` et `CONTRIBUTING.md` citent en prose** (même job `docs-links`). `check-links.py` ne voit que les *liens* markdown ; ces deux fichiers-là désignent le code entre backticks, au fil du texte, et rien ne vérifiait que la cible existe encore. Elle n'existait plus : `AUDIT.md` et `CONSUMER-GROUPS-AUDIT.md` étaient décrits comme des documents à lire avant de refactorer, et `deploy/kraft-platform/` était cité dans une règle sur les `container_name` — les trois supprimés du dépôt, deux depuis des mois. La résolution est **en avant et volontairement généreuse** (plusieurs bases, plus un index des noms de fichiers), parce que ces documents nomment les chemins relativement à ce dont ils parlent : `pages/helpContent.ts` veut dire `src/main/webapp/src/pages/helpContent.ts`. Ce qu'on cherche est le chemin qui ne résout **nulle part** ; un faux positif ici apprendrait à ignorer le contrôle. Ce qui n'est pas un chemin du dépôt — une image de conteneur, une référence d'action, un répertoire généré — s'ajoute nommément à `NOT_A_PATH`, même règle que l'`EXTERNAL` ci-dessous. **Et cette décision expire** : `unused_exemptions()` échoue sur une entrée que plus aucun document ne cite, ou que `looks_like_path` rejette déjà — donc jamais consultée. Seize des trente-sept entrées étaient dans ce cas, la liste n'ayant jamais été taillée depuis sa création. Ce qui n'est **pas** signalé, c'est une entrée dont le jeton résoudrait comme vrai chemin : la moitié de la liste est générée ou gitignorée (`target/`, `dist/`, `node_modules/`), donc ce verdict dépendrait de l'exécution préalable d'un build — vert sur un checkout propre, rouge sur l'arbre d'un développeur, la seule chose qu'un contrôle ne doit jamais être.
- **`docs/check-config-table.py` fait pour les tableaux de configuration ce que `check-links.py` fait pour les liens** (même job `docs-links`, même absence de réseau). Les tableaux de variables avaient exactement la même exposition et aucun contrôle : c'est comme ça que la page a annoncé `eclipse-temurin:21-jre-alpine` pendant deux majeures de l'image réelle, erreur trouvée en lisant, pas par la CI. Le script résout chaque variable documentée **en avant**, depuis les sources de vérité vers le nom de variable — `application.yml`, les classes `@ConfigurationProperties` (où vit une propriété absente du YAML, comme `explorer.stream-flow-max-topics`) et les lignes `ENV` des deux images runtime — puis compare les défauts documentés au YAML et l'image de base aux deux Dockerfiles. En avant, parce que le *relaxed binding* de Spring est plusieurs-vers-un et ne s'inverse pas : `explorer.search-max-scan` donne exactement `EXPLORER_SEARCH_MAX_SCAN`, alors que ce nom seul pourrait désigner plusieurs propriétés. Un tiret cadratin dans la colonne « défaut » veut dire « pas de défaut » et n'est pas comparé ; une variable qui n'est ni une propriété ni un `ENV` doit être ajoutée à `EXTERNAL` — nommément, pour que ce soit une décision et pas un trou. **La décision expire là aussi** (`stale_exemptions()`) : une entrée `EXTERNAL` qu'une autre source résout déjà, ou qu'aucun tableau ne documente plus, échoue le contrôle — comme une exemption `HISTORICAL` qui ne supprime plus aucun désaccord. `EXTERNAL` est d'ailleurs vide aujourd'hui : elle portait `JAVA_TOOL_OPTIONS`, que les deux images posent en `ENV`, donc elle ne masquait rien depuis l'existence de ces lignes. C'est ce que `--report-unused-disable-directives` fait pour les directives ESLint du dépôt, appliqué aux échappatoires des contrôles eux-mêmes : une liste tenue à la main ne fait que croître si rien ne l'élague, et une exemption dont personne n'a besoin est un permis permanent sur une affirmation que plus rien ne vérifie. Il résout aussi les **badges de version** contre le pom — Java contre `<java.version>`, Kafka contre `<kafka.version>`, Flink contre `<flink.version>` : un badge shields.io est *statique*, la version est du texte écrit à la main dans le chemin de l'URL, et lors du passage à 25 elle a été déplacée à la main dans le même commit que le pom — si on l'avait oubliée, rien ne l'aurait rattrapée. Les **deux moitiés** sont vérifiées, le texte alternatif et l'URL, parce que ce sont deux copies d'un même nombre et que l'une s'édite sans l'autre : un badge dont le libellé annonce 25 au-dessus d'une image qui affiche 21 est un troisième mode de défaillance, pas une variante des deux premiers. Il résout enfin les **versions de dépendances affirmées en prose ou en badge** contre le pom (`VERSION_CLAIMS`, `BADGES`) : c'est la classe d'affirmation qui pourrit le plus silencieusement ici, et elle a été prise trois fois en lisant plutôt que par la CI — « Flink 2.x supporte 17/21, pas 25 », `flink-connector-kafka:4.0.1-2.0` face à `5.0.0-2.2` au pom, et `anthropic-java 2.16.1` face à `2.53.0` — cette dernière trouvée par le contrôle lui-même en l'écrivant, et corrigée entre-temps par `ed308e4` : le contrôle est donc le garde-fou, pas la correction. Les affirmations sont **énumérées, pas découvertes**, pour la raison qui gouverne la passe des variables : un balayage aveugle des nombres qui ressemblent à des versions signalerait React 19, JUnit 5 ou « brokers Kafka 2.1+ », et un contrôle à faux positifs est un contrôle qu'on apprend à ignorer. Le coût est visible au lieu d'être caché — le run annonce combien d'affirmations il a résolues, donc une affirmation absente de la table est *non vérifiée* plutôt que tacitement bénie. Une forme abrégée résout par préfixe **à une frontière de composant** (« Flink 2.4 » contre `2.4.0`, le badge `Kafka-4.4_KRaft` contre `4.3.1`), jamais par correspondance floue : c'est ce qui fait que `1.18` ne résout pas contre `2.3.0`. Et ce qui décrit sciemment le passé s'exempte **nommément** dans `HISTORICAL` — « le NPE se reproduisait sur Flink 1.18 » est vrai et ne doit pas être tiré vers le présent ; `DOCKER-AUDIT.md` n'est pour la même raison pas dans `VERSION_DOCS` du tout, étant un compte rendu de ce qui a été corrigé.
- **`docs/check-config-yaml.py` pose l'autre moitié de la question** — depuis le YAML plutôt que depuis la prose : pour chaque clé sous `explorer:`, existe-t-il du code qui lit la propriété qu'elle lie ? `check-config-table.py` résout les réglages que la *documentation* nomme, donc il ne peut pas voir un réglage que personne n'a écrit — et c'est précisément là qu'un bouton pourrit sans bruit : `explorer.inference-poll-timeout-ms` était livré dans `application.yml` avec une valeur, portait un getter et un setter, n'était lu par rien, et ne figurait dans aucun tableau. Un bouton réglable, livré, silencieusement inerte, invisible du seul contrôle qui existe pour tenir les réglages honnêtes. Les **lectures de champ** comptent autant que les appels de getter : `consumer-group-prefix` et `internal-topic-prefix` sont appliqués depuis le `@PostConstruct` d'`ExplorerConfig`, qui touche le champ sans passer par l'accesseur — un contrôle qui ne chercherait que `getX()` les déclarerait morts tous les deux. Ce qu'il ne fait **pas**, c'est de l'atteignabilité : `explorer.max-concurrent-jobs` a un lecteur qu'aucun chemin HTTP ne peut atteindre aujourd'hui, et il passe — savoir qu'un chemin est inatteignable est un outil bien plus gros, et un grep qui prétendrait y répondre serait pire que celui qui dit ce qu'il couvre. **Un sous-arbre peut être lié par une classe à lui**, et c'est ce que l'arrivée du serveur MCP a appris au script : `explorer.mcp.*` est lié par `McpProperties`, une classe `@ConfigurationProperties(prefix = "explorer.mcp")`, pas par un getter d'`ExplorerConfig` — le test getter-ou-champ déclarait donc tout le sous-arbre mort et se trompait sur chacune de ses clés. Une clé est désormais lue aussi quand une classe déclare ce préfixe **et** que quelque chose l'injecte ; la seconde moitié compte, puisqu'une classe de propriétés que personne n'injecte est exactement le bouton mort que ce contrôle traque, un cran plus bas.
- **`docs/check-agent-scenarios.py` résout les scénarios de l'agent MCP contre le monde qu'ils décrivent** (même job `docs-links`). Un scénario `src/test/resources/eval/agent/*.yaml` fait deux affirmations sur le monde, et les deux pourrissent en silence. `fixture.requires` prétend que le cluster semé porte tel topic et telle clé — c'est exactement l'argument de `check-eval-fixture.py`, un répertoire plus loin : une fixture qui a dérivé du jeu de données qu'elle nomme n'échoue pas, elle évalue la mauvaise chose, avec assurance ; un scénario qui interroge `ORD-107` après que le seeder a cessé de le produire tourne encore, appelle encore un modèle, et rend encore un verdict — sur rien. Et `trace.mustCall` / `mustNotCall` nomment des outils MCP, résolus contre les déclarations `@McpTool(name = "…")` : un outil renommé laisse un `mustCall` que personne ne satisfait, ce qui se lit « l'agent ne l'a jamais appelé » — un scénario rouge qui accuse un modèle d'un renommage. **`mustNotCall` pourrit dans l'autre sens et c'est le pire des deux** : un outil interdit qui n'existe plus ne peut plus jamais être appelé, donc l'assertion passe pour toujours en ayant cessé d'asserter. Une troisième passe porte sur le scénario comme ensemble : `expectRefusal` et `serverConfig` doivent s'accorder, faute de quoi le scénario attend une garde que rien n'a armée et échoue sur « la garde n'a pas tiré » — une phrase vraie à propos d'un scénario qui n'a jamais pu la faire tirer. Une quatrième passe porte sur `SPECAGENT.md`, qui compte et catalogue les scénarios à la main : son §8 annonçait 19 scénarios quand 21 étaient livrés, et deux d'entre eux (`process-health-first`, `process-health-partial`) ne figuraient dans aucune table du §4 — un scénario introuvable dans la spécification est un scénario que personne ne calibre. Chaque compte qu'elle énonce et chaque id sont résolus contre les fichiers. Un répertoire vide n'est **pas** un échec : un harnais en construction n'a légitimement pas encore de scénario, et un contrôle qui rougit sur un répertoire vide est un contrôle qu'on supprime au lieu de le satisfaire.
- **`docs/check-demo-forecast.py` tient la démo des forecasts à l'histoire qu'elle raconte** (même job `docs-links`, sans réseau, sans broker : `awk` et `sh`). `scripts/demo-forecast/signals.awk` est l'unique définition des deux courbes — lue par le générateur et par le seeder d'historique — et les seuils des deux métriques vivent dans `seed.sh` : les commandes non expédiées doivent franchir leur warning puis leur critical une fois par cycle de trois heures et retomber, le backlog doit se répéter chaque heure, franchir son warning près de chaque pic et ne jamais atteindre son critical (un cycle à *suivre*, pas une rupture à extrapoler). Les seuils sont **lus** dans `seed.sh`, pas recopiés ici : changer un côté sans l'autre échoue. Le générateur tourne quelques ticks contre des CLI Kafka factices (même technique que les décisions de `seed-demo-once.sh`) :  chaque paire de topics est ramenée sur sa courbe par le côté qui manque. Et `demo.sh` / `demo.ps1`, deux jumeaux que rien d'autre ne compare, nomment tous deux l'overlay. Le SQL du seeder, lui, n'est exercé que par le job `forecast-stack` (`ci/demo-forecast.py`) contre le vrai PostgreSQL, le vrai préparateur et TimesFM. **`ci/demo-forecast-ui.mjs` ferme l'autre moitié** : la page Metrics dans un vrai navigateur (Playwright, installé dans ce même job) contre cette pile — le filtre *Has a forecast* garde ce que le serveur liste, *Breach predicted (N)* garde N cartes portant chacune son badge, le tri n'ôte aucune carte, le panneau trace les seuils de la métrique. Des **relations**, jamais la présence du badge « Warning expected » : elle dépend de l'endroit où la courbe de la démo se trouve dans son cycle de trois heures, et un test dessus passerait à certaines heures et échouerait à d'autres. Il tourne aussi hors CI contre le serveur de fixtures des captures (`node docs/screenshots/server.mjs`), ce qui est comment il a été écrit.
- **`ci/test_demo_menu.py` fait tourner le menu des lanceurs, qu'aucun contrôle de texte ne couvre** (job `docs-links`, sans réseau : un faux `demo.sh`, un faux `docker` et un serveur local qui joue openrouter.ai). `check-demo-defaults.py` tient les *défauts* ; le menu — `demo-menu.sh` et `demo-menu.ps1`, deux scripts de ~500 lignes tenus à jour à la main — n'avait aucun test, et sa seule sortie est la commande qu'il affiche. Le test épingle : les huit préréglages impriment les mêmes interrupteurs (et `demo-menu.ps1` les mêmes, quand `pwsh` est installé : le runner Ubuntu l'a, un portable non, et le cas est alors ignoré) ; le modèle OpenRouter, avec la même précédence que `demo.sh` (`--model` > environnement > `.env` > `.forecast-stack/.env` > choix > défaut `openrouter/free`) ; et ses vérifications. **Seul un choix interactif est mémorisé** (`model=` dans `.forecast-stack/last-demo`) : un préréglage de script prend le défaut et un `--model` vaut pour un lancement, sans quoi ce qu'une personne a choisi en dernier serait écrasé par un script. **Une mesure qu'on n'a pas pu prendre n'est pas « non »** : catalogue injoignable ou sans `python3`, le menu dit « non vérifié » ; un routeur (`openrouter/*`) absent du catalogue n'est ni accusé ni validé. **La requête d'essai consomme du quota**, donc elle se demande, et ne part jamais sur un `--dry-run`, un `--yes` ou un préréglage ; elle exige un vrai terminal, que le test fournit par un pty. Le message du fournisseur s'affiche débarrassé de tout caractère non imprimable (le faux serveur y glisse une séquence d'échappement). `DEMO_MENU_OPENROUTER_URL` redirige ces vérifications (test) sans rediriger la pile. Muté exprès (argument du catalogue oublié, mémoire écrite sans condition) : cinq, puis deux tests échouent. **Le modèle local de SpectraLLM** (`--local-model 7b|3b`) suit les mêmes règles — demandé seulement dans la suite complète, dernier choix en premier (`local=` dans `last-demo`), préréglage = défaut, `--local-model` pour un lancement sans rien mémoriser — avec deux différences voulues. Le 3B est **quatre variables qui doivent s'accorder** (nom, fichier, URL, pas d'installation automatique, qui ne connaît que le 7B) : le menu les pose toutes ou aucune, et seul le 3B est transmis, le 7B étant ce que tout défaut dit déjà. Et **un nom déjà posé par l'environnement ou un `.env` est montré, jamais demandé, et `--local-model` est refusé** au lieu de l'écraser à moitié : l'URL du 3B est vide pour le 7B, et une variable vide n'existe pas sous Windows, où elle retomberait sur la valeur du `.env`. Le test passe les quatre variables au faux `demo.sh` ; omettre l'une d'elles fait échouer deux cas.
- **`docs/check-demo-defaults.py` tient les défauts des lanceurs de démo à ceux des fichiers compose, et entre eux** (même job `docs-links`, sans réseau : il ne lit que `demo.sh`, `demo.ps1` et le YAML). Il existe parce qu'une valeur de lanceur **l'emporte en silence** sur un `${VAR:-défaut}` compose : le fichier a l'air juste et la stack lance autre chose. `demo.sh` et `demo.ps1` en recopiaient dix-neuf, dont trois périmées — la démo complète a lancé l'agent en 0.10.0 et SpectraLLM en 0.12.3 pendant un mois après que les fichiers compose, exercés par tout le CI, étaient passés à 0.20.0, et personne ne l'a vu. Trois règles. **Un défaut de lanceur est une surcharge ou une valeur que le lanceur lit lui-même, jamais une copie** : une variable dont le défaut compose est exactement la valeur du lanceur, et qu'aucun des deux ne lit (message, attente, requête), échoue — la supprimer. **Un défaut de lanceur qui diffère d'un défaut compose est déclaré** dans `OVERRIDES`, avec la valeur attendue et la raison : une nouvelle différence échoue tant que quelqu'un n'a pas écrit pourquoi, et les trois tags périmés auraient échoué le jour où les épingles compose ont bougé. **Les deux jumeaux fixent les mêmes variables aux mêmes valeurs** ; un défaut vide peut manquer à `demo.ps1`, Windows n'ayant pas de variable d'environnement vide. Une entrée d'`OVERRIDES` (ou de `TWIN_EXCEPTIONS`) qui ne surcharge plus rien échoue aussi : une exemption que rien ne vérifie est un permis qui survit à sa raison. Mesuré sur l'arbre d'avant la simplification : 35 problèmes, dont exactement ces trois tags ; sur l'arbre actuel : aucun. `python3 docs/check-demo-defaults.py [RACINE]` accepte une autre racine, ce qui permet de le rejouer sur un arbre modifié sans toucher au dépôt.
- **Les captures d'écran sont générées, pas prises à la main** : `docs/screenshots/` (`server.mjs` + `fixtures.mjs` + `capture.mjs`, voir son README) sert le SPA compilé au-dessus de réponses d'API figées et le pilote avec Playwright/Chromium vers `docs/img/*.png`. L'UI photographiée est la vraie (les composants compilés depuis `src/main/webapp`) ; seules les **données** sont figées, calquées sur ce que `setup-demo.sh` sème réellement — monter Kafka + Flink + un cluster semé pour prendre une photo n'est ni reproductible ni faisable depuis un build de doc. Les horodatages dérivent d'un instant fixe, donc une reprise produit la même image plutôt qu'un diff illisible. Huit écrans sont photographiés, Data Model compris — sa sélection fait l'aller-retour par la query string, donc la capture emprunte le chemin d'un lien partagé comme les autres. `CHROMIUM_PATH` désigne un binaire déjà présent, sur le modèle de `PNGQUANT` : sur une image qui fournit son Chromium (`PLAYWRIGHT_BROWSERS_PATH`) alors que playwright a été installé à part, les deux numéros de version divergent et le lancement réclame un téléchargement que l'image interdit. Les écrans sont atteints **par URL** (les pages font l'aller-retour de tout leur état par la query string, et un lien partagé se rejoue à l'ouverture), pas par des clics : la capture emprunte le même chemin de code qu'un lien collé par un collègue et ne casse pas le jour où un bouton bouge. Les fixtures suivent les contrats TypeScript du front — un champ manquant se voit à l'écran (`NaN`, panneau vide) et non par une erreur.
- **`docs/img/` est publié par GitHub Pages** (le job `deploy` de `ci.yml` téléverse `./docs`), et c'est ce qui rend les captures atteignables depuis Docker Hub : `docs/DOCKERHUB.md` les charge en URL absolue `https://devdownin.github.io/Kafkaexplorer/img/…`, un chemin relatif au dépôt s'y affichant en image cassée. Les deux publications partent du même push sur `main`, donc une toute première synchro peut précéder de quelques secondes le déploiement Pages ; ça se résout tout seul. Les README, eux, utilisent le chemin relatif — GitHub les rend depuis le dépôt.

## Secrets & CI

- **Ne jamais mettre de vraie clé en fallback Spring** : `${ANTHROPIC_API_KEY:sk-ant-...}` expose la clé dans git. Utiliser `${ANTHROPIC_API_KEY:}` (fallback vide).
- Si une clé est commitée : `git reset --soft HEAD~N` pour réécrire le commit, puis recommiter proprement.
- **Rebase conflicts** : dans un `git rebase`, `--theirs` = le commit local rejoué, `--ours` = la branche upstream. Pour accepter tous les fichiers conflictuels en faveur du commit local : `git checkout --theirs <fichiers> && git add -u && git rebase --continue`.
