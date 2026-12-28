# Docker, compose stacks and image publishing — design notes

Extracted from `CLAUDE.md`. `DOCKER-AUDIT.md` is the full review; this is what has to
stay true. Read it before editing a compose file, either Dockerfile, or `release.yml`.

## Building without a local toolchain

Everything downloaded (Maven repository, npm cache, the Node toolchain frontend-maven-plugin
fetches) lands in the `build_cache` named volume, so the second run is fast; `down -v` resets it.
The source tree is bind-mounted, so `target/` appears in the checkout — root-owned on Linux, same
as the dev stack.

`compose/dev.yml` is the hot-reload stack (Kafka + `spring-boot:run` + Vite). Three things
about it are load-bearing: the backend runs with `-P '!build-frontend'` (the profile is
`activeByDefault`, so a plain `spring-boot:run` downloaded a whole Node toolchain into `target/` and
rebuilt the SPA on every container start); `node_modules` and `target/` are **named volumes
shadowing the bind mounts**, keeping Linux-native binaries and root-owned build output out of the
host checkout; and `VITE_PROXY_TARGET=http://backend:8080` is read by `vite.config.ts` — Vite's
proxy pointed at `localhost:8080`, which inside the frontend container is the frontend itself, so
every `/api` call in the dev stack was proxied into the void. The `~/.m2` bind mount it used to
carry is gone: requiring a Maven directory on the host defeats the point of the stack.

The production `Dockerfile` needs BuildKit (Docker 23+ default) for the `RUN --mount=type=cache` in
its frontend stage. Do not reorder the backend stage to copy sources before resolving dependencies —
that was the original layout, and it re-downloaded the whole Flink/Kafka/Spring tree on every source
edit. That stage resolves them into a **layer** (`dependency:go-offline` keyed on `pom.xml`, with an
in-image `-Dmaven.repo.local`) rather than a cache mount, because BuildKit cache mounts are not
exported with the layers: `cache-to: type=gha` carried none of it, so CI re-downloaded everything on
every run. The `|| true` on that step is deliberate — it is pure cache warming, the `package` below
runs online and fetches whatever go-offline missed, and a warming step must never fail a build. The
accepted cost is that a local build which *changes the pom* re-downloads, where the mount did not.
`.dockerignore` uses `**/node_modules`, not `node_modules/`: the latter only matches the repository
root, while the real one is at `src/main/webapp/node_modules`.

## The bundled stacks

All bundled compose stacks run **Kafka 4.4 in KRaft mode** (`apache/kafka:4.4.0`, single combined broker+controller node — no Zookeeper anywhere, `compose/image.yml` included). CI runs no broker of its own: `KafkaClusterIntegrationTest` starts one through Testcontainers (`apache/kafka-native:4.4.0`), which is also why it works on a developer machine. Prefer that over a workflow-level `services:` block if a new test needs a broker.

```bash
# Kafka 4.4 (KRaft) + Schema Registry + app + demo topics (recommended)
docker compose -f docker-compose.yml -f compose/schema-registry.yml up -d

# Kafka 4.4 (KRaft) + app + demo topics, without Schema Registry
docker compose up -d

# Demo data setup (creates 79 topics)
./setup-demo.sh localhost:9092

# Avro topics — needs Schema Registry and the Confluent CLI, so it is a separate
# script wired only into compose/schema-registry.yml
./setup-demo-avro.sh localhost:9092 http://localhost:8081

# Péage topics for the ksqlDB → Flink migration examples — opt-in, never seeded by a stack,
# so the 79 topics every document counts stay 79
./setup-demo-peage.sh localhost:9092
```

### One broker definition, one image

The broker (`kafka`), its volume-ownership fix (`kafka-data-init`) and the demo seeder
(`demo-setup`) are defined **once**, in `docker-compose.yml`. `compose/dev.yml` and
`compose/spectra-hub.yml` `extends` them rather than copying them: the hub stack carried its own
broker, 32 lines of which had already drifted from the base's (a healthcheck comment here, a
`start_interval` there), which is how a copy ends. Paths inherited through `extends` resolve
against the *extended* file's directory, so nothing in the extending file needs a `../`; the hub
adds only what is its own (`start_interval: 3s`, merged into the base's healthcheck) and the dev
stack replaces `volumes` with `!override`.

The image is `x-kafka-image: &kafka-image ${KAFKA_IMAGE:-apache/kafka:4.4.0}` at the top of the
base file, reached as `image: *kafka-image`; `compose/demo-forecast.yml`, the one overlay that runs
the broker image for its CLI tools, reads the same variable. `docs/check-image-pins.py` resolves
the alias, so the "nothing floats" rule still reads the real reference (an untagged anchor fails it).
Bumping Kafka is therefore two lines (`docker-compose.yml`, `compose/demo-forecast.yml`) plus
`.env.example`, where it used to be twelve. The standalone snippet in `docs/DOCKERHUB.md` and the
native broker image the Testcontainers test and CI use are separate on purpose: the first
is copied out of the repository, the second is the native build.

The resolved configuration (`docker compose config`) was compared before and after for the base,
dev, hub (with every overlay), schema-registry, forecast, demo and limits combinations: identical
but for the `x-kafka-image` key Compose echoes back.

### The prompt has to fit the model's window

`process-mining.prompt-char-budget` is 120 000 characters — ~30k tokens — and **the window
belongs to the endpoint, so nothing in this application can check that it fits** — with one
exception, added later and narrow: OpenRouter *publishes* each model's `context_length`, so there
the Test button compares the two and says which way it came out (`OpenRouterModelCatalog`, below).
Everywhere else the sentence stands as written, and even there it is a floor rather than a
calibration. It is sized for
the default provider, which is hosted and has the room; what it is wrong for is a **local** model,
which is therefore the thing that changes underfoot the day somebody switches to one — and it
changed in silence on the stack this was found on, `compose/ollama.yml`, since replaced by
`compose/llama-cpp.yml`: Ollama gave a model **4 096 tokens** unless the machine had the VRAM for
more, `OpenAiCompatibleLlmClient` sends `model` / `messages` / `max_tokens` / `temperature` /
`stream` and nothing that sets a window, and Ollama did not refuse the excess — it dropped the
oldest messages until the prompt fitted and logged it at DEBUG, i.e. nowhere on a default install.
Every Process Mining analysis there was therefore reasoning on a fraction of what it had been
handed, with nothing on screen or in the log naming the fraction. On llama.cpp the window is
`-c` divided across the `--parallel` slots, and the pinned build carries a refusal for a request
larger than its slot (`exceeds the available context size`, read in the binary, not observed on
a running server) — a failed analysis instead of a silently partial one, so the rule did not go
away with the runtime.
The bundled stacks set both halves together (`LLAMA_CPP_CONTEXT` / `LLM_CONTEXT` against
`PROCESS_MINING_PROMPT_CHAR_BUDGET`) and say so where they set them; the default in
`application.yml` is unchanged, since the provider it now ships pointed at can afford it, and
carries the rule beside it. Raising one without the other buys nothing or truncates again — and the KV cache is what a
wider window costs (~2 GB for a 7B at 16k).

### The SpectraLLM stack

Process Mining can be answered by a **local SpectraLLM** instance rather than llama.cpp or Anthropic
(`CLAUDE_PROVIDER=SPECTRA`, whose client posts to Spectra's single-turn `POST /api/query`). One
file wires the pair. There were two, and the deletion of the other is the point:

- **The developer stack is gone.** It `include:`d SpectraLLM's own compose from a sibling
  checkout (`SPECTRALLM_DIR`, default `../SpectraLLM`) and **built** the explorer from source,
  so running it needed that checkout on disk, a Maven build and an npm build — and it was the
  only file in the tree whose syntax could not be resolved without CI **fabricating a stub of
  somebody else's repository**, which is a check that tests the stub as much as the file. It was
  also never booted end to end by anything, where the hub stack has its own CI job. What it
  bought was following a live SpectraLLM checkout as you edit it; the replacement is to point
  the pins at what you built (`SPECTRA_IMAGE_TAG`, `EXPLORER_IMAGE_TAG` — already how every
  image in that stack is chosen), which is one variable rather than a second stack to maintain.
  Two things it taught are worth keeping, because they are traps rather than history. A service
  named identically to one carried by an `include:` **merges with it and inherits its profile**,
  so a profile-gated upstream `kafka` makes your broker vanish unless that profile is on —
  `depends_on` then stops resolving and the whole project is rejected as invalid, and
  `profiles: []` does not clear it; `extends` is what reuses a definition under a *different*
  name, which a second `-f` cannot do. And a broker renamed that way needs every setting that
  embeds the service name overridden with it (`KAFKA_CONTROLLER_QUORUM_VOTERS`,
  `KAFKA_ADVERTISED_LISTENERS`) — a broker advertising a name nothing can resolve does not
  refuse the connection, it accepts it and hands the client an address it cannot reach, which
  surfaces as a timeout somewhere else entirely.
- **`compose/spectra-hub.yml`** builds nothing. Both projects publish their images under
  `compagnonsdudev` on Docker Hub (`kafkaexplorer`, `spectrallm`, `spectrallm-frontend`), so a
  machine with only Docker runs the pair — no Maven, no npm, no SpectraLLM checkout, and
  nothing built. It does need **this** repository checked out, which the page it is
  advertised on used to deny: it mounts the demo seeder and the three service entrypoints,
  so a `curl -O` of the single file left Docker to create directories where those files
  should be. That was true before the entrypoints moved out of the YAML; extracting them
  made it definitive rather than introducing it, and `docs/DOCKERHUB.md` now says `git
  clone` where it said `curl`:

  ```bash
  docker compose -f compose/spectra-hub.yml pull
  docker compose -f compose/spectra-hub.yml up -d
  ```

  **The three services that run a shell take it from `scripts/spectra-hub/`**, not from a YAML
  literal: compose interpolates `${…}` inside an entrypoint, so every shell variable had to be
  written `$${…}` — around forty escapes across the three, and a single `$` written where two
  belong yields an empty string at runtime rather than an error, which is the failure mode with
  no symptom. They are mounted read-only, and `.gitattributes` pins `*.sh` to LF on every
  platform so a Windows checkout still mounts something the image's `/bin/sh` can run. Note what
  this is **not**: it is not a copy of upstream's `scripts/llm-chat-entrypoint.sh` — see the
  registry-pointer note below, which is exactly the thing this repository refuses to duplicate.
  These are our own three, and they were already ours; only their address changed.

  Four things in it are load-bearing. **The models live in a named volume** (`spectra_data`), not
  in `./data` as upstream: there is no SpectraLLM checkout here to hold that directory, and a
  bind mount created by Docker is root-owned while the API image runs as `spectra` — so a
  `spectra-data-init` one-shot settles ownership before anything else mounts it, the same idiom
  as `kafka-data-init` and for the same reason (`llm-chat` / `llm-embed` run a llama.cpp image
  that carries no `/app/data`, so one of them initialising that volume would leave it empty and
  root-owned). **`llm-chat` reads the registry pointer once, at start**, rather than watching it:
  upstream's supervisor lives in `scripts/llm-chat-entrypoint.sh`, which is not in this
  repository, and inlining a copy of it here would be a copy that drifts — so activating another
  model in the Spectra UI needs a `restart llm-chat`, which the file says. **Nothing waits on the
  first-boot model download** (~4.8 GB): `spectra-api` installs the chat model itself
  (`spectra.startup.auto-install-models`), a `spectra-models` one-shot fetches the embedding
  GGUF that the API does *not* install — with **`wget`, never `curl`**: the Spectra image
  installs both to run the llmfit installer and purges curl at the end of that same layer, so a
  curl there finds nothing at runtime, which is what the CI boot caught (`curl: not found`, and
  no model fetched, on a stack that otherwise looked healthy). It verifies a
  `SPECTRA_*_MODEL_SHA256` when one is pinned and deletes the file rather than serving it when
  the digest does not match, and it does **not** resume a partial transfer: `wget -c` with `-O`
  appends blindly when the server ignores a Range request, which yields the right size and the
  wrong bytes. The two llama.cpp containers poll until the file they serve appears — so the Explorer, the broker and the Spectra UI are up in seconds, and
  `up --wait` is the one thing not to use. **And the two prompt budgets are sized against each
  other**: `LLM_CONTEXT` (16384 over 2 slots = 8192 tokens a request is sure of) against the
  Explorer's `PROCESS_MINING_PROMPT_CHAR_BUDGET`, lowered to 16 000 from the shipped 120 000 —
  ~30k tokens does not fit in that window, and what a model cannot see it does not say it missed.
  Since llama.cpp 1.0 the two slots share one pool (`LLM_KV_PER_SLOT`, 12288:
  `--kv-unified --kv-unified-per-slot`), so a request may run past 8192 while the other slot
  leaves room, at the same memory. The budget stays sized to the 8192 floor: when the pool runs
  out llama-server fails *every* active request ("Context size has been exceeded"), so a budget
  sized to the cap would turn two concurrent analyses into two failures. Empty restores the
  fixed split, and the agent-eval overlay clears it so its single slot keeps the whole window.
  The request timeouts follow (`CLAUDE_REQUEST_TIMEOUT_SECONDS` / Spectra's generation timeout,
  300 s each): a 7B Q4 model on CPU takes minutes, and a request timeout is *terminal* on that
  path. Every image is pinned and overridable (`SPECTRA_IMAGE_TAG`, `EXPLORER_IMAGE_TAG`,
  `LLAMA_CPP_IMAGE_TAG`, `QDRANT_IMAGE_TAG`), and only three ports are published — Qdrant's
  is read *and write* access to the ingested corpus and llama-server has no authentication.

  **Keep `SPECTRA_API_KEY` unset unless you also pass it as `CLAUDE_API_KEY`.** Spectra's
  `ApiKeyFilter` accepts `X-API-Key` and `Authorization: Bearer` (which `SpectraLlmClient` sends),
  and the Spectra UI signs in through `/api/auth/session`. In the default loopback stack neither
  application requires authentication; `BIND_ADDR` keeps everything on `127.0.0.1`.

  **Three overlays sit beside it**, and each survives for one reason: what it changes cannot be expressed as a variable, which is the test the fourth failed.
  `compose/spectra-hub.gpu.yml` swaps both llama.cpp servers for the CUDA image *pinned to
  the same build number* (`server-cuda-v1.0.0-b12359-b1b770d` against `server-v1.0.0-b12359-b1b770d` — a floating `server-cuda`
  would put a different engine revision under a stack that pins everything else) and requests the
  devices; it is not safe to leave on where there is no GPU, which is precisely why it is an
  overlay. `compose/spectra-hub.limits.yml` is this stack's own limits file rather than a
  few lines added to `compose/limits.yml`: that one names `explorer` and `kafka`, and a
  service named in an overlay but absent from the base file becomes a new imageless service and
  fails the whole `up` — so this stack needs its own, and it bounds the **seven long-running
  services of its eleven** (the four it leaves out are one-shots that exit) instead of leaving the
  four heaviest unbounded. It deliberately sets **no `cpus` on the llama.cpp
  servers**: on CPU inference throughput *is* the core count.

  **A 3B chat model instead of the default 7B** — ~2 GB of weights rather than 4.7, half the
  memory, and an answer in a fraction of the time, which is what stops the 300 s timeouts
  being load-bearing — used to be a fourth overlay and is now **four lines of `.env`**. That
  is all it ever was: every value it set already had an interpolated default in the stack
  file, so the overlay expressed nothing a variable could not, which is exactly the test for
  whether something deserves to be a file. It is also why `spectra-models` fetches *two*
  models: `spectra-api` installs the default chat model itself and **only** that one, so
  serving another means naming its URL (`SPECTRA_CHAT_MODEL_URL`) and turning the
  auto-install off, together with the file name and the alias — the four have to agree, and
  `.env.example` sets them in one block for that reason.

  `compose/spectra-hub.mcp.yml` turns on SpectraLLM's read-only MCP server (`spectra_*` tools on
  `/mcp`, host port 8089). It has to set `SPECTRA_API_KEY`, because Spectra answers 503 on `/mcp`
  without one, and that key covers all of `/api/**`: the Explorer is handed the same value as
  `CLAUDE_API_KEY` and sends it as `X-API-Key` — it used to send only `Authorization: Bearer`,
  which Spectra's filter never reads, so any key at all silenced Process Mining with a 401 —
  while Spectra's own UI, which sends no key, answers 401 for as long as the overlay is on. Its
  `spectra-mcp-probe` one-shot (`--profile probe run --rm`) does the handshake and `tools/list`,
  and names a 404 as what it is: a `spectrallm` image older than the MCP server (0.10.0; the
  default `SPECTRA_IMAGE_TAG` is later), which an older pin in `.env` still produces.

  `compose/ecosystem.yml` adds the third project, the Argos Supervisor agent, on top of the pair and
  its `.mcp.yml`: it turns the Explorer's MCP server on (read-only, the bearer shared with the
  agent) and points the agent at both servers by service name. The host ports follow the plan
  the three READMEs share — 8080 Explorer, 8081 agent, 8088/8089 SpectraLLM UI/API, 9092 Kafka —
  which is why `SPECTRA_API_PORT` left 8081: the agent's own stack publishes there, and the two
  could not run on one machine. The agent's model is deliberately not in the stack (a 7B on CPU
  is what Process Mining can wait for, not what a tool loop can), so without a key it starts
  `DEGRADED` and says so. The section that presents the three is generated, not written: every
  README and Docker Hub page carries it between `ecosystem:start`/`end` markers, and
  `docs/check-ecosystem.py` — the same file in the three repositories — fails when one drifts;
  its `--siblings` mode, on the daily `image-pins` schedule, compares the script itself with the
  other two copies. CI boots the overlay in `ecosystem-stack` (Kafka, the Explorer and the agent,
  without SpectraLLM's half, which `spectra-hub-stack` already covers), and `check-image-pins.py`
  holds the SpectraLLM and agent pins to the same rules as the Explorer's.

  **The agent's supervision is pre-declared on the seeded flows.** The agent watches nothing it is
  not told about, so the demo's Control Center showed empty supervision views while `setup-demo.sh`
  had built every case they exist for. `compose/ecosystem.yml` declares four processes, by relaxed
  binding (`KEX_AGENT_SUPERVISION_PROCESSES_<n>_*`): order intake on `demo.orders.processor`
  (healthy), reporting on `demo.orders.reporting` (the STALLED group, the incident to show),
  validation with its retry and dead-letter topics, and payments beside `demo.payments.dlq`. Each
  names its topics and group in its hint — the agent's tools take them as structured arguments —
  and a DLQ names its source topic, so the dead-letter share is measured rather than guessed. Their
  links open the Explorer (`/topic/…`, `/dead-letter`). `docs/demo-agent-check.py` holds every topic
  and group a hint names to what the seeder creates, in both demo shapes, in `compose-lint`: a renamed
  topic would otherwise leave the agent measuring nothing, read as `UNKNOWN` with no visible cause.
  **The agent talks MCP 2026-07-28 to the Explorer** (agent 0.60.0 onwards,
  `KEX_MCP_KAFKA_EXPLORER_PROTOCOL=MODERN`): no `initialize`, no session, the version and capabilities on
  every request. The Explorer serves it beside 2025-11-25 on the same `/mcp`, through the same guards, so
  `LEGACY` puts the agent back on the older protocol without touching the Explorer.
  **The agent's read cache is on in the demo** (agent 0.50.0 onwards, `KEX_AGENT_TOOLS_READ_CACHE_ENABLED`,
  `false` turns it off): a conversation that asks for the topic list twice in a minute reads the cluster
  once. Supervision and automations bypass it — they conclude on the present state. Only what changes
  slowly is kept (topics and tables 60 s; a topic's configuration and description, a schema and the
  forecastable metrics 5 min), through `SPRING_APPLICATION_JSON`, because relaxed binding turns the
  underscores of a map key from an environment variable into dots. **Every other Explorer tool is
  declared at 0 s, and that is load-bearing**: the cache treats a tool it does not know as a possible
  write and empties what it holds for the connection, so an undeclared measurement tool would wipe the
  cache at every call. `docs/demo-agent-check.py` holds the list to the Explorer's `@McpTool` names in
  both directions, so a renamed or added tool fails `compose-lint` instead of silently uncaching. The
  cost, measured by the agent's conversation evaluation: a topic created less than 60 s ago can be
  answered missing.
  The cycle stays on demand (*Exécuter maintenant*): an autonomous one would spend the OpenRouter
  quota every five minutes. Names carry accents; the agent image's locale is UTF-8, which Java needs
  to read them from the environment (measured: under a POSIX locale they arrive mangled).

  `./demo.sh` is the one-command suite: `docker-compose.yml` with `schema-registry.yml`,
  `mcp.yml`, `forecasts.yml`, `compose/demo.yml`, `spectra-hub.mcp.yml`, `spectra-hub.ingest.yml`,
  `ecosystem.yml` and `compose/demo-llm.yml` last — Avro topics, MCP read-only, TimesFM with its
  PostgreSQL history, SpectraLLM indexing the demo topics, and the Argos Supervisor agent, the
  Explorer and the agent on OpenRouter. `spectra-hub.yml` cannot be layered beside
  `forecasts.yml`: Compose resolves every relative path against the first file's directory, and
  the first puts it in `compose/` (`../setup-demo.sh`) where the second resolves
  `compose/timesfm.yml` and `./services/timesfm` from the root — no `--project-directory`
  satisfies both. `demo.yml` therefore takes SpectraLLM's services from it by `extends`, the one
  construct that rebases a service's paths onto its own file, so nothing is copied. `demo-llm.yml`
  comes last because `spectra-hub.mcp.yml` hands the Explorer `CLAUDE_API_KEY`, which outranks
  `OPENROUTER_API_KEY` and would send SpectraLLM's key to OpenRouter. Schema Registry moves to
  8085, 8081 being the agent's. The script reuses `bin/forecast-stack.sh --prepare-only` for the
  generated credentials, so the MCP bearer the agent presents is the one the Explorer checks.
  `./demo.sh --no-spectra` (or `DEMO_SPECTRA=false`) swaps the four SpectraLLM files for
  `compose/demo-no-spectra.yml`, which extends the agent from `ecosystem.yml` and replaces only its
  `depends_on` with `!override` — `extends` carries the dependency on `spectra-api`, and Compose
  refuses a project that lacks it. `compose/demo-agent-no-spectra.yml`, layered right after it,
  withdraws the agent's SpectraLLM connection with `!reset`: left declared, the agent logged
  "MCP server 'spectrallm' unreachable" at every start of a demo that has no SpectraLLM. It is a file
  of its own because Compose applies a `!reset` before resolving that file's `extends`, and it can only
  remove keys from an environment written as a mapping — which is why `ecosystem.yml`'s agent
  environment is one now. `ecosystem.yml` still declares the connection, as `ecosystem-stack` asserts
  that the agent reports it unreachable rather than failing; the new file is checked in `compose-lint`
  on the one combination it exists for. `up` and `down` pass `--remove-orphans`, so switching modes on
  the one project does not leave SpectraLLM's containers running.

  `demo.ps1` is its Windows 11 twin; see [Windows 11: `demo.ps1` and `demo.cmd`](#windows-11-demops1-and-democmd).

  `compose/spectra-hub.ingest.yml` is the one that makes the pair more than a shared
  model — SpectraLLM consumes the topics and indexes what is *in* the messages, so the corpus
  answers questions with cited sources and the Explorer's audits can read it (`EXPLORER_USE_RAG`,
  whose collection defaults to the one the ingestion writes to, so one variable lines both halves
  up; with use-rag false Spectra answers directly and never looks at a collection). It is an
  overlay rather than a bare `SPECTRA_KAFKA_ENABLED=true` because the flag alone gets two things
  wrong on a cold stack, and both are **ordering** problems, which is what a compose file can
  express: a consumer subscribing to a topic that does not exist yet **creates** it
  (`allow.auto.create.topics` defaults to true and the demo broker allows it) with one partition
  instead of three, and `setup-demo.sh` then leaves the existing topic alone — the multi-partition
  dataset the key-narrowing and window features are calibrated on silently becomes
  single-partition; and indexing a record means embedding it, so on a first boot every record
  fails three times a second apart and lands in `<topic>.DLT`, a new topic on the cluster under
  exploration, while the embedding model is still downloading. The overlay waits for
  `demo-setup` to complete and for `llm-embed` to be healthy. Its accepted cost is stated where
  it is paid: the Spectra API, and therefore its UI, now waits for both — the Explorer does not,
  it still depends on the broker alone. Topic lists are explicit, with no patterns (Spring
  resolves a comma-separated list, and an **empty** list subscribes to a topic named `""` rather
  than to nothing, which fails at startup), and `internal.*` is excluded: that is the Explorer's
  own bookkeeping, not domain content.

`setup-demo.sh` is the sandbox every stack seeds, and it is written to exercise the features that
have no data otherwise. **Every business record carries a record key and Kafka headers**
(`correlation-id`, W3C `traceparent`, `source-system`, `event-type`, `produced-at`) — without them,
exact-key tracing, key-partition narrowing, HEADER search, log compaction and the audit's key-based
duplicate detection have nothing to run against, which is what the demo looked like before. The
order pipeline and `demo.orders.nested` are **multi-partition** (3 and 6), because "only this key's
partition" narrows nothing on a single-partition topic. `demo.payments.*` / `demo.shipments.*` are
correlated to the orders **by header only** — their payloads carry `PAY-`/`SHP-` references and
never the order id — so they are the dataset that proves the "search headers too" switch does
something. `demo.iot.sensors` and `demo.orders.nested` spread `event_time` over ~2 hours, which is
what makes `TUMBLE`/`HOP` return more than one bucket; with every record stamped "now" the whole
window feature collapsed into a single row. Duplicates (`ORD-103`/`ORD-105` redelivered) and poison
records *inside a healthy topic* (`demo.orders.3.enriched`) exist so the cluster audit reports
findings rather than a clean-room zero. **`demo.orders.2.retry.5m`, `demo.orders.2.dlt` and
`demo.payments.dlq`** exist for the same reason one notch over: nothing seeded here carried a retry
or a dead-letter name, so the Dashboard's retry marker and its dead-letter badge had no row to run
against on the very cluster the README recommends, and the documentation screenshots could never
show either. ORD-107 is received, retried twice and buried, so a trace on it crosses the three; the
payments side spells it `.dlq` **on purpose**, a cluster grown through more than one team carrying
both spellings, which is exactly what a rule recognising a single one lets through.

Two constraints when extending it: **one producer call per topic, not per message** (a JVM start
costs ~1.5 s, and docker-compose blocks the app on this container — the per-message version spent
minutes seeding 400 records), and **no `bc`, no `date -d`, no `${var,,}`** — it runs inside the
busybox-based `apache/kafka` image as well as on macOS. Money is integer cents through `printf`,
and event times are epoch seconds (the query engine reads any value below 10^10 as seconds).
Header values must contain no comma, colon or tab: `kafka-console-producer` parses headers as
`k1:v1,k2:v2` ahead of a `key<TAB>value` line, which is why timestamps travel as epoch millis.
`DEMO_HOP_DELAY` (default 2 s) is the real pause between the traced order's hops — record
timestamps come from the broker at produce time, so a real pause is the only way to give Stream
Flow a hop latency to chart; set it to 0 for the fastest seeding and flat latencies.

`seed-demo-once.sh` is the `demo-setup` entrypoint in every stack: it waits for the broker, then seeds **unless the marker topic `internal.demo.seeded` is present *and* the demo data is still there**, creating that marker after a successful run. Both halves are needed because they answer different questions and only one of them expires: the marker is a *topic*, and a topic never goes away, while the records it vouches for are deleted by retention. A stack brought back up past that point came back with eighty topic names, no records in any of them, and a seeder that skipped for ever — the state this file was found in, with Process Mining profiling an empty cluster while everything looked healthy, and the documented way out (`down -v`) also wiping the explorer's own volume and the operator's stored settings with it. So a canary topic (`demo.orders.1.received`, end offsets minus beginning offsets over its partitions) is checked for records. **It has four answers, not two, and "we could not ask" is its own** (`canary_state`: `populated` / `empty` / `absent` / `unknown`). A topic that is provably empty, or gone altogether, has lost its data and is seeded again — topics do not expire, records do. A read that *failed* says nothing about the data, and folding it into "empty" looks like the safe direction and is not: it is not paid once but at **every** `up`, each replay adding one more generation of duplicates to the dataset the audit's duplicate detection and the Stream Flow traces are calibrated against, which is the exact damage the marker exists to prevent. The marker's presence is itself evidence that a seed once succeeded, so on an unreadable canary that evidence stands — loudly, with the one command that forces a re-seed. The topic list is read once for both questions, retried three times, and if it cannot be read at all the script seeds nothing and says so: it cannot see the marker either, so seeding would be seeding blind, and a compose one-shot runs again at the next `up` anyway. `KAFKA_BIN` and `SETUP_SCRIPT` are overridable so those decisions can be exercised against stub CLIs, which is what `seed-demo-once.test.sh` does — seven cases, no broker and no daemon, run by the `seeder-logic` job. Two of them are measurements the seeder must act on and three are non-answers it must not mistake for one; each was checked to fail against the revision it describes. A broker would cost minutes here and prove nothing extra: what is under test is a decision taken from two command outputs, and a claim about how Kafka itself behaves belongs in `KafkaClusterIntegrationTest`. Kafka data lives in a named volume that survives `docker compose down`, and Compose re-runs a one-shot on every `up`, so the seeder used to replay its ~400 records into topics that already held them — a minute repaid at each start, and one extra generation of duplicates each time, which silently changes what the audit's duplicate detection and the Stream Flow traces report on a dataset calibrated to report a known value. `down -v` wipes the volume and therefore the marker.

KRaft single-node notes: the `apache/kafka` image takes the cluster id via the `CLUSTER_ID` env var (a `KAFKA_CLUSTER_ID` var would be translated into an ignored `cluster.id` server property); all internal-topic replication factors (`offsets`, `transaction state`, share-group state) are pinned to 1 and `__consumer_offsets` runs with a single partition for faster startup. Kafka data persists in a named `kafka_data` volume (`KAFKA_LOG_DIRS=/var/lib/kafka/data`) so `internal.*` topics survive `docker compose down` (`down -v` resets); the image runs as non-root `appuser`, so a `kafka-data-init` one-shot service chowns the volume before the broker starts — don't remove it.

## Starting and stopping the stacks

`DOCKER-AUDIT.md` is the full review; the load-bearing points:

- **The app depends on the broker only.** It used to also wait for `demo-setup: service_completed_successfully` (and, in the LLM stack, for the multi-gigabyte `ollama-pull-model`), so the UI was unreachable for the whole seed — for data it does not need to boot. The Dashboard polls every 30s, so topics appear as they are created. Keep the seeder beside the app, not in front of it.
- **The broker healthcheck is `interval: 30s`, not 5s.** `kafka-broker-api-versions.sh` starts a JVM, and Docker runs a healthcheck for the container's whole life — at 5s that was roughly a fifth of a core, permanently. `start_period: 30s` covers the boot, where failures don't count against `retries`. `start_interval` would give back both but needs Docker 25+/Compose 2.20+, which the main stacks deliberately don't require.
- **`stop_grace_period` is set everywhere and is not decoration.** Docker's default is 10s; the app gets 35s, which is `spring.lifecycle.timeout-per-shutdown-phase` (15s of graceful web shutdown) plus `ShutdownBudget.TOTAL_MS` (10s of bean destruction) plus the JVM's exit. Raise either and you must raise the grace period, or Docker SIGKILLs exactly what they were meant to protect. The broker gets 30s so a stopping KRaft node finishes its flush instead of being SIGKILLed into a log recovery on the next start.
- **`ShutdownBudget` is one deadline shared by every executor pool**, not five seconds each. Six services own a pool (`FlinkSqlService`, `StreamFlowService`, `FlinkRuntimeCoordinator`, `AuditService` ×2, `KafkaLiveConsumer` ×2) and bean destruction is sequential, so the private waits added up to ~35s and grew by five seconds with every pool the codebase gained. The first pool destroyed starts the clock; the rest inherit what is left, with a 500 ms floor each so the last one is not interrupted the instant the budget runs out. Use it for any new pool — do not reintroduce a private `awaitTermination`.
- **Liveness and readiness are split, and the container healthcheck targets liveness.** The project uses `kafka-clients` directly rather than `spring-kafka`, so Boot auto-configures no Kafka health indicator and `/actuator/health` reported UP whatever the broker was doing. `KafkaHealthIndicator` (bean id `kafka`, a 2s `describeCluster` probe) joins the **readiness** group only: an unreachable broker means "not ready to answer queries", not "restart this process" — the UI still serves and the Settings page can repoint the app, which is what an operator needs at that moment. `HealthProbesTest` pins both groups against the real context, because a typo in the `include` would leave the group absent and the HEALTHCHECK reading a 404 as a dead container.
- **Published ports bind to `${BIND_ADDR:-127.0.0.1}` and are parameterized** (`EXPLORER_PORT`, `KAFKA_PORT`, `SCHEMA_REGISTRY_PORT`, `VITE_PORT` — see `.env.example`, which compose reads from a root `.env` automatically). The app has no authentication and `POST /api/config` can repoint the Kafka cluster at runtime; the Docker default of `0.0.0.0` offered that to the whole LAN on a plain `up`. Expose deliberately with `BIND_ADDR=0.0.0.0 docker compose up -d`. `KAFKA_PORT` also rewrites the broker's advertised `PLAINTEXT_HOST` listener — without that, a host client told to use the new port is redirected straight back to 9092 by the broker itself.
- **Base images are pinned by digest** (`tag@sha256:…`, tag kept in front — it is the only thing that says what the digest is), with Dependabot's `docker` ecosystem grouped so the bumps still arrive. Pinning without that would trade reproducibility for a frozen JRE, which is a worse deal than either.
- **Every `close()` on a Kafka client at shutdown is bounded** (`AdminClient`, the audit-history and metrics-config producers, the live consumers): the no-arg overloads wait without a deadline, and shutdown is exactly when the broker is likely gone — an unbounded close hands the JVM to the SIGKILL mid-teardown. `KafkaLiveConsumer.shutdown()` also completes the SSE emitters of sessions whose polling task never reached `finishSession()`.
- **The app writes under `/app` and both paths are volumes**: `logs/` (`logging.file.name`) and `data/` (`explorer.settings-store-path`, `explorer.flink-table-store-path` — the Settings page's own input and the hand-written `CREATE TABLE`s were lost on every recreate; `explorer.flink-job-store-path` was the third and went with the Dashboard's job table). They are named volumes, never a bind-mounted *file*: `./Kafkaexplorer.log:/app/logs/kafkaexplorer.log` pointed at a path absent from the checkout, so Docker created a directory there and Logback could not open its log at all. That broken mount was also the stated reason the runtime image stayed root; both images now run as `USER 10001:10001`, owning `/app/logs` and `/app/data`, and a named volume inherits that ownership where a host bind mount would not.
- **Both runtime images ship the JAR as Spring Boot's four layers**, most stable first (`dependencies` → `spring-boot-loader` → `snapshot-dependencies` → `application`), extracted with `-Djarmode=tools … extract --layers --launcher` (the Boot 3.3+ entry point; `layertools` is gone). There is no fat JAR in the image any more, so the entrypoint is `java org.springframework.boot.loader.launch.JarLauncher`, and a patch release re-pushes only the small application layer instead of a few hundred megabytes that are ~95% identical to the previous version's. Keep the four COPY lines in that order — a COPY invalidates every layer after it. **A Class Data Sharing archive is built on top of them**, by a training run in the runtime stage (`-XX:ArchiveClassesAtExit` with `-Dspring.context.exit=onRefresh`, which refreshes the context and exits without opening a port). Measured against this exact layout — the extracted layers behind `JarLauncher`, with no broker listening: **7.74 s without it, 6.39 s with**, and 12 911 of the 24 343 classes loaded are served from the archive, application classes included. Three things about it are load-bearing. It is dumped in the **runtime** stage rather than a `--platform=$BUILDPLATFORM` one like the extractor, because a CDS archive is architecture-specific — so the arm64 variant produces its own under emulation, which is the real cost of this alongside ~90 MB of image. The flag goes on the **ENTRYPOINT, not into `JAVA_TOOL_OPTIONS`**: that variable is documented as replaced wholesale when an operator sets one, so a container started with a tuned `-XX:MaxRAMPercentage` would have silently dropped the archive and paid the 90 MB anyway. And it stays on the JVM default `-Xshare:auto`, so a JVM that cannot map the archive starts normally instead of refusing to boot over an optimisation — which is exactly why `ci.yml` runs `-Xshare:on` against it once in the `release-image` job: that leniency is also what would let a mis-wiring ship 90 MB buying nothing, in silence.
- `release.yml` publishes `linux/amd64,linux/arm64` (free here — a JRE base plus architecture-independent bytecode, and the extraction stage is pinned to `--platform=$BUILDPLATFORM` so it is not replayed under QEMU) and gates `latest` on the absence of a `-` in the tag, so a `v1.3.0-rc1` no longer becomes what `docker run …/kafkaexplorer` pulls.
- **One base, and everything else is an overlay of it.** The tree carried **sixteen** compose
  files, of which *five* answered the same question — "how do I run this?" — by restating each
  other: `docker-compose.yml`, `-kafka4`, `-llm`, `-spectra` and `.release` were all **bases**,
  each with its own copy of the explorer service, and the first refactor had already reduced
  their brokers to `extends:` after `docker compose config` reported the copies byte-identical.
  Being separate *bases* was the remaining cost, and it was not only duplication: Schema
  Registry and Ollama **could never run together**, because two bases cannot be layered.
  There is now **one base file at the repository root** and everything else in `compose/`:

  | File | Kind | What it is |
  |---|---|---|
  | `docker-compose.yml` | base | Kafka 4.4 KRaft + explorer + demo seeder. The one everything layers onto. |
  | `compose/schema-registry.yml` | overlay | Schema Registry + the Avro seeder. Was `docker-compose-kafka4.yml`. |
  | `compose/llama-cpp.yml` | overlay | One local llama.cpp model (a GGUF: `LLAMA_CPP_MODEL_FILE` / `_NAME` / `_URL`, Qwen3.5-4B by default) for Process Mining **and** the SQL & metric assistant. Was `compose/ollama.yml`, and `docker-compose-llm.yml` before that. |
  | `compose/mcp.yml` | overlay | The MCP server on, its guards as variables, a smoke probe, and `ops.deployments` seeded for `kex_deployment_events`. |
  | `compose/image.yml` | overlay | Run the published image instead of building. Was `docker-compose.release.yml`. |
  | `compose/limits.yml` | overlay | Opt-in `mem_limit` / `cpus`. |
  | `compose/ci.yml` | overlay | CI-only, layered on `image.yml`. |
  | `compose/dev.yml` | standalone | Hot reload: broker + `spring-boot:run` + Vite. |
  | `compose/build.yml` | standalone | One-shot toolchain (`run --rm`), not a stack. |
  | `compose/spectra-hub.yml` + `.gpu` / `.ingest` / `.limits` / `.mcp` | standalone + overlays | The SpectraLLM pair, from published images. |
  | `compose/spectra-hub.agent-eval.yml` | overlay | The hub's `llm-chat` as the MCP agent harness's model: `--jinja`, one 32k slot, loopback port. |

  **`compose/mcp.yml` is the only overlay whose main switch is NOT a variable.** Every guard it
  sets is interpolated — the scope prefixes, the deny-list, the rate limit, the DLP mode, the
  console's "Try it" — at exactly the value `application.yml` ships, so a scenario moves one of
  them from `.env` and the rest stay where the posture put them. `EXPLORER_MCP_ENABLED=true` is
  written flat, because a file named `mcp.yml` that could be layered with MCP off would be a name
  that is a suggestion.

  **It also stands in for a CI/CD pipeline**: `deployments-setup` seeds `ops.deployments` with six
  deployment events (five with `component_id` and `commit`, one legacy without) and the explorer
  reads it through `EXPLORER_MCP_DEPLOYMENTS_TOPIC`, so `kex_deployment_events` answers `READ`
  on the demo rather than `NOT_CONFIGURED`. It is `setup-demo-deployments.sh`, not part of
  `setup-demo.sh`, so the 79 topics every document counts stay 79 — and outside `demo.`, being an
  operator's topic rather than a dataset. Idempotent on the same reading as `seed-demo-once.sh`:
  a topic that holds records is left alone, and an offset query that failed or answered nothing
  is *not* an empty topic, since replaying would double the deployments an agent correlates a
  symptom with. `setup-demo-deployments.test.sh` runs those decisions against stubbed CLIs in the
  `seeder-logic` job.

  **Two of its variables are a credential and a transport exception, and both deserve reading
  before this stack leaves a laptop.** `/mcp` now requires a bearer token, so the overlay sets
  `EXPLORER_MCP_AUTH_TOKEN` — with a **published default**, `dev-only-mcp-token`, which protects
  nothing and exists so the compose-configuration check runs self-contained; any stack reachable by
  more than its author must export its own (`openssl rand -hex 32`). And it sets
  `EXPLORER_MCP_REQUIRE_TLS=false` flat, not as a variable: this is a loopback development stack
  served over cleartext HTTP, and the application refuses to carry a bearer token over a non-secure
  request otherwise. A deployment that keeps either of those defaults is protected by `BIND_ADDR`
  and by nothing else — which is the same sentence this paragraph carried when there was no token
  at all, and it is still the one that matters.

  **And it ships a probe, because a failed scenario has two causes with one symptom.** The
  `mcp-probe` one-shot (profile `probe`, so `up -d` never starts it) does the full JSON-RPC
  handshake, a `tools/list`, and one real `kex_list_topics` call, then asserts that the answer
  carries a `coverage` envelope. It reads the JSON with `grep` and that is deliberate: it asserts
  a field is *present*, never what it holds — what the values mean is the agent harness's question
  (`SPECAGENT.md`), and a parser written in `sh` would be a second, worse one. **It names the cause
  by the status it got**, because every way this endpoint refuses has a different remedy: 401 and
  403 the credential, 426 the transport (`EXPLORER_MCP_REQUIRE_TLS`), 503 a server with no token
  configured at all, 404 and 405 an overlay that was not layered, so `/mcp` is bound by nothing.
  One message listing all of them would send an operator to check three settings when the server
  has already said which. A deny-list that emptied `tools/list` is the other failure it names. It also unescapes once before reading, since a tool
  answer is a JSON document carried inside a JSON string. **Its failures are what is tested**, by
  `mcp-probe.test.sh` (eleven cases, the `mcp-probe-logic` job, python3 and curl and nothing else),
  because a diagnostic that reports OK against a server which answered nothing useful is worse
  than none: it moves the blame for a failed scenario onto the model. Both shapes of a correct
  answer are covered rather than one — streamable HTTP may reply with an SSE frame or with plain
  JSON, the server chooses, and reading only one of them is a probe that works until the transport
  is reconfigured.

  **The `kafka4` name was a lie worth removing.** Every stack here runs Kafka 4.4 in KRaft —
  `docker-compose.yml` included — so a file named for that advertised a choice that had stopped
  existing, on the stack the README recommends, which is the first thing a newcomer reads. What
  it adds is a Schema Registry, and it is named for that now.

  **Where relative paths resolve is the one rule to know**, and it was measured rather than
  assumed. Compose sets the *project directory* to the directory of the **first `-f` file**, and
  every `./…` in *any* of the layered files resolves against that — so an overlay under
  `compose/` mounting `./setup-demo-avro.sh` gets the repository root, because the base always
  comes first. A **standalone** file under `compose/` is its own project directory, so its paths
  carry `../` and it must declare `name:` explicitly, or its volumes would come back under a
  `compose_` prefix and a warm Maven cache would be silently discarded. Paths inherited through
  **`extends`** are the exception: they resolve against the *extended* file's directory, which
  is why `compose/dev.yml` inherits the base broker without a single `../`.

  **`compose/dev.yml` no longer restates the broker either** — it was the last verbatim copy in
  the tree, sixty lines of KRaft settings duplicated so that *one* thing could differ, the name
  of the data volume. `extends` merges sequences, so the base's `kafka_data` mount and this
  file's `kafka_data_dev` would both land on `/var/lib/kafka/data`; **`volumes: !override`** is
  what replaces the list outright, and it works with `extends` (verified, not assumed). The dev
  broker keeps its existing volume name, so nobody loses a broker to the refactor.

  **`compose/image.yml` needs `build: !reset null`**, and that is what makes it an overlay
  rather than a base: without it the base's `build: .` survives the merge and `up` compiles the
  source tree and tags the result with the published image's name — the opposite of the point.
  `compose/ci.yml` now layers on top of it, so the file real deployments use is exercised on
  every CI run instead of only by `compose-lint`.

  **Two files were deleted outright.** `docker-compose-spectra.yml` — see the SpectraLLM
  section above. And `docker-compose-spectra-hub.small.yml`, which set four values that already
  had interpolated defaults in the stack file: it expressed **nothing a variable could not**,
  which is the test for whether something deserves to be a file at all. It is four lines of
  `.env.example` now.

  The whole transform is verifiable the way the previous one was: `docker compose config` over
  every stack is **unchanged**, with one deliberate exception — the explorer no longer waits on
  `schema-registry: service_healthy`, which contradicted this file's own rule that the app
  depends on the broker and nothing else.
- **No `container_name`, and the app service is `explorer` in every stack.** `container_name` is daemon-global, so the shared `kafka` / `kafka-sql-explorer` names meant two stacks could never coexist and switching files without a `down` first collided; compose derives `<project>-<service>-<n>` instead, and `docker compose -p other … up` gives a second independent stack. The project name still defaults to the directory, so `kafka_data` keeps its name and already-seeded topics survive. Address services by service name (`docker compose logs kafka`). The `app` → `explorer` rename removes an inconsistency and is what lets an overlay target the service at all — a name present in an overlay but absent from the base file becomes a new, imageless service and fails the whole `up`.
- **Resource limits are an opt-in overlay** (`compose/limits.yml`, layered onto `docker-compose.yml` and anything layered with it — it used to have to name four separate bases, and forgetting a fifth was silent). Not in the stacks themselves, because a limit set too low is worse than none — the JVM is OOM-killed instead of running a GC. But without *any* limit, `-XX:MaxRAMPercentage=75.0` reads the host's memory, so on a 32 GB workstation the JVM believes it may take 24 GB: `mem_limit` is what gives that flag a meaning. Use `mem_limit`/`cpus`, never a `deploy:` block — that is Swarm syntax, silently ignored by `docker compose up`.
- **Every compose file is parsed by CI** (`compose-lint` in `ci.yml`), each overlay layered onto
  its base rather than alone — an overlay on its own is a set of services with no image. Twelve
  files shipped here and the build parsed none of them; the job found what was then
  `docker-compose-kafka4.yml`, the stack this file recommends, refusing to start at all since
  the day two volume mounts were
  added without their top-level declarations (`service "explorer" refers to undefined volume
  explorer_logs: invalid compose project`). It takes seconds, needs no daemon and pulls nothing,
  and it **fails on a compose file that no combination names**, so a new stack cannot be added
  without being checked. It also no longer fabricates a stub of SpectraLLM's own compose, that
  having been needed by exactly one file which no longer exists — a check whose fixture is an
  invention of somebody else's repository is partly testing the invention.
- **The images the stacks pull are checked too** (`docs/check-image-pins.py`, in the
  `docs-links` job): nothing floats (`curlimages/curl:latest` sat two services below the comment
  claiming Ollama was "the only floating tag left in the tree"), the llama.cpp CPU and CUDA tags
  name the **same build** (the GPU overlay must change the hardware, not the engine's revision),
  and the Explorer pin does not name a release **nobody has published yet**. That default is
  hand-written and Dependabot cannot read a `${VAR:-1.8.9}` form, so nothing else would ever
  move it — but whether it has gone *stale* is a question for the **registry**, not for the git
  tags, and that half is `--published`, run in the `spectra-hub-stack` job. A tag exists the
  moment it is pushed and the image only when the release workflow finishes: asking the tags
  made this check demand a bump to an image that was still building, and a release whose
  publication *failed* — which has happened here — would leave a tag with no image behind it,
  blocking every pull request on a bump that could never be made. So the offline half gates
  every PR, the registry half runs where the network is already a dependency, and a registry
  that cannot be reached is reported rather than failing the build: "we asked and it is stale"
  and "we could not ask" are different answers. It needs tags, hence `fetch-tags` on both jobs'
  checkouts, and it fails rather than skipping when they are absent.
- **The documentation checks are discovered, not listed** (`for check in docs/check-*.py`).
  That step was six `- run:` lines, so a seventh script would have been executed by nothing
  until somebody remembered to add one — the same structural argument `compose-lint` was
  rewritten for, left standing one job below it. What each check answers is now a comment block
  above the loop rather than a line beside each invocation. `check-image-pins.py --published`
  stays a separate step in `spectra-hub-stack`: it takes an argument and needs the network.
- **The stacks are also checked against `.env.example`, and against themselves**
  (`docs/check-compose.py`, in the `docs-links` job). `.env.example` exists so that changing
  where a stack is published does not mean editing six compose files, which only holds if it
  lists them all — **five variables had a default in compose and no line there**
  (`SPECTRALLM_DIR`, `SPECTRA_JAVA_OPTS`, `LLM_EMBED_MODEL_NAME`, `LLM_EMBED_PARALLEL`,
  `LLM_EMBED_EXTRA_ARGS`), and nothing noticed, because `check-config-table.py` resolves
  `application.yml` and the Dockerfiles and never reads a compose file. The reverse is checked
  too: a documented knob no stack reads invites an operator to set a value that changes
  nothing. Defaults are compared against **the set the stacks use** rather than one value, so
  an overlay that changes one deliberately (`LLM_EMBED_EXTRA_ARGS` is empty in the base and
  `--n-gpu-layers 99` in the GPU one) is not a finding, while the ordinary single-default case
  stays an exact comparison. The interpolation scan is hand-rolled rather than a regex for two
  reasons a regex gets wrong: `$${…}` is a literal `$` for a shell inside an entrypoint and is
  not an interpolation at all, and a default can itself be one (`${A:-${B:-c}}`), which
  `[^}]*` truncates at the first brace and attributes to the wrong variable. **And the third
  pass is not documentation**: it asserts that `PROCESS_MINING_PROMPT_CHAR_BUDGET` fits the
  window the stack serves — the context divided by `--parallel` slots, for both stacks that
  run a llama-server (`LLAMA_CPP_*` here, `LLM_*` on the SpectraLLM hub). Those two halves are written in three files, each with a
  comment saying it is "kept in step" with the others, and nothing executes a comment; a prompt
  that exceeds the window is dropped in silence and logged at DEBUG rather than refused. The
  4 characters-per-token ratio is deliberately optimistic, so a budget it passes may still not
  fit while one it rejects certainly does not — a floor, not a calibration.
- **The published-images stack is booted too** (`spectra-hub-stack`), and **on a pull request
  that touches it**. It used to run on main and `workflow_dispatch` only — it pulls ~2 GB to test
  a deployment file whose content does not move with the code, the same trade-off as the arm64
  boot — and the cost of that was measured rather than guessed: **five of six consecutive `main`
  runs were red on this job**, every failure found *after* a merge, each costing a merge, a fix
  and a second merge. The trade is right for every pull request and wrong for the handful that
  edit those files, so a `hub-changes` job makes the distinction from a plain `git diff`. It is a
  job with an `if:` and deliberately **not** a `paths:` filter: `paths:` makes a job *skip*, and
  a required check that skips blocks a merge for ever, where a job whose `if:` is false reports
  success. The file list includes `ci.yml` (this job is defined there), the seeders and
  `.env.example` (the stack mounts and reads them). **The model fetch is not allowed to redden
  `main` on somebody else's outage**: it reaches `huggingface.co`, and a red default branch
  meaning "HuggingFace was unavailable" is indistinguishable from one meaning "the stack broke".
  A failed *transfer* warns and skips the end-to-end assertion; every other failure of the
  fetcher still fails the job — which is why the outcome is read from the fetcher's own message
  and not from its exit code, a mismatched digest being a substituted file rather than a network
  problem. The same rule `check-image-pins.py --published` already applies to the registry: "we
  asked and it is stale" and "we could not ask" are different answers. The CI model is **pinned
  by digest** (`CI_CHAT_MODEL_SHA256`, observed on two independent downloads before being
  written down), which also stops the fetcher's verification branch from being code CI never
  runs. It runs with
  `SPECTRA_AUTO_INSTALL_MODELS=false`, because the interesting assertion about a missing model is
  that the containers **wait** for it rather than crash-looping — which is what the inline
  entrypoints exist for. It also pins the wiring nothing else can: that `GET /api/config` really
  reports `SPECTRA` and `http://spectra-api:8080` (so a renamed variable fails here, not in
  production), and that the UI reaches the API through nginx's `/api/` proxy — whose upstream is
  baked into the published image, which is what forces the service to keep the name `spectra-api`.
  It then drops a **0.5B model** into the volume — through the stack's own `spectra-models`
  one-shot, so the fetcher is exercised rather than bypassed — and asserts that
  `POST /api/config/test-llm` answers `ok`. That is the assertion the job existed without: a
  Process Mining call really travelling explorer → spectra-api → llm-chat and coming back, which
  is what would have caught the `X-API-Key` / `Bearer` mismatch this stack documents instead of
  leaving it a paragraph nobody executes.
- **CI runs the stack, it does not merely build it.** The `docker` job starts `docker-compose.yml` over the image it just built (`compose/ci.yml` supplies it) and asserts the deployment contract: the container reaches `healthy`, both probes answer UP, `/api/dashboard` responds, the process runs as uid 10001, `/app/logs/kafkaexplorer.log` is non-empty, a second seeding run skips, and the app's exit code after `stop` is not 137 (SIGKILL). Each assertion corresponds to a bug that lived here for months precisely because nothing ever ran these files. A second job, `release-image`, builds `Dockerfile.release` from the `build` job's JAR and boots it with no broker — that file used to be exercised for the first time by the release itself. **That job is also where the startup audit's findings are guarded**, because it is the one place in CI that runs the app with *no broker* — the `docker` job's stack has a healthy one, so the failure mode measured there cannot occur in it. After liveness it holds the container for a fixed 30 s window and asserts three things: the log stays under **5 000 lines** (the flood was ~2 300 lines a second from a single class, so a return of it is ~70 000 in that window — the ceiling sits more than tenfold from both, deliberately, because a gate that flakes is a gate people learn to ignore); the startup summary names the broker that did not answer; and each of the two state restores reports itself, naming its topic, since both used to fail at DEBUG and therefore silently.

### Autoroutes on the demo's Kafka (`--autoroutes`)

[Autoroutes](https://github.com/SteelDevAndroid/autoroutes) publishes toll passages (`toll-events`) and live
road traffic (`tra.*`) to Kafka; `demo.sh --autoroutes` (`demo.ps1 -Autoroutes`, the menu's last question)
starts it on the demo's broker so the Explorer reads those topics. What is load-bearing:

- **Autoroutes owns the overlay, the demo only names its network.** Its `compose.kafka-partage.yaml` keeps
  its broker off and attaches every Kafka client to an external network; the demo passes
  `KAFKA_SHARED_NETWORK=<project>_default` and `KAFKA_SHARED_BOOTSTRAP_SERVERS=kafka:29092`, the listener
  `docker-compose.yml` advertises to containers. `kafka:9092` would answer and then send the clients to
  `localhost:9092`, the host listener. A service Autoroutes adds later is attached there, not here.
- **A project of its own** (`<project>-autoroutes`, `-p` explicit because the demo exports
  `COMPOSE_PROJECT_NAME`): its PostgreSQL volume is not the demo's, and a `reset` of one is not a `reset` of
  the other by accident. `down` and `reset` stop it first anyway: Docker refuses to remove a network a
  container still uses.
- **Always built from the checkout**: Autoroutes publishes no collector image. Hence never offline, and the
  checkout is checked before the demo starts rather than after its build.
- **Ports**: its 8080 and 8081 are the Explorer's and the agent's here, so its frontend and backend move to
  8070 and 8071.

### Kex Pocket Android client (`--kex-pocket`)

[Kex Pocket](https://github.com/devdownin/kex-pocket) is the companion Android 15+ mobile client for Argos Supervisor.
`demo.sh --kex-pocket` (`demo.ps1 -KexPocket`, or the interactive prompt in `demo-menu.sh` / `demo-menu.ps1`)
builds and optionally installs it beside the demo:

- **Sibling checkout, checked before `up`**: `KEX_POCKET_DIR` defaults to `../kex-pocket` and must contain
  `gradlew` (`gradlew.bat` on Windows) and `app/build.gradle.kts`. Because Gradle resolves dependencies online,
  `--kex-pocket` is refused with `--offline`.
- **Flavor selection (`KEX_POCKET_FLAVOR`, default `auto`)**: picks `prod` when the Argos Supervisor agent runs
  in the demo (passing `-PkexApiBaseUrl` and `-PkexA2aBaseUrl` pointing at `http://127.0.0.1:<KEX_AGENT_PORT>/`,
  overridable via `KEX_POCKET_API_URL` and `KEX_POCKET_A2A_URL`) or `mock` when the agent is off (`--no-agent`).
- **ADB install & port reverse**: locates `adb` via `PATH`, `ANDROID_HOME`, `ANDROID_SDK_ROOT` or `sdk.dir` in
  `local.properties`. When a device or emulator is connected, it sets `adb reverse tcp:<KEX_AGENT_PORT> tcp:<KEX_AGENT_PORT>`
  (for `prod`), installs the debug APK with `adb install -r`, and launches `com.kex.pocket.MainActivity`. If no
  device is attached, it leaves the Docker stack running and prints the APK path with the manual `adb` commands.
- **Cleanup**: `down` and `reset` remove the `adb reverse` mapping when `adb` is present, without uninstalling the app.

## Windows 11: `demo.ps1` and `demo.cmd`

`demo.ps1` is the PowerShell twin of `demo.sh`, so that the one-command suite needs nothing on
Windows 11 but Docker Desktop on its WSL 2 backend — no Git Bash, no openssl, no curl. It layers
the same compose files in the same order, sets the same defaults, and resolves them with the same
precedence: process environment, then `.env` at the root, then `.forecast-stack/.env`, then the
script's own value, the first one found winning. The subcommands are the same; the one spelling
that differs is `-NoSpectra` for `--no-spectra`, a PowerShell switch rather than a parsed string.

**Nothing checks that the two scripts agree**, so they are edited together. A compose file added
to one list, or a default moved on one side, is a stack that silently differs by platform — and
the Windows half is the one CI never runs. What has to match: the `files` list and its two
branches, every line of the block that sets the demo's values, the `DEMO_SPECTRA` validation, the
three waits and their budgets, and the `--remove-orphans` on `up`, `down` and `reset`.

**That block holds overrides and reads, never copies.** A line is there because the demo changes the
compose files' own default (OpenRouter rather than Anthropic, Schema Registry on 8085 beside the
agent, the Timestral shadow off) or because the script reads the value itself, for a message or a
request. Every other default — image tags, thread counts, timeouts, the forecast identities — is the
compose files' `${VAR:-…}`, written once. The block used to restate thirty-one of them, and three
had drifted: the demo ran the agent at 0.10.0, SpectraLLM at 0.12.3 and the Explorer at 2.9.1 for a
month after the compose files, which CI exercises, had moved to 0.20.0, 0.20.0 and 2.9.4, with
nothing to say so. Measured by rendering `docker compose config` for the eight modes before and
after dropping them: three identical, and in the five others the only difference was those three
tags. A new default goes in the compose file; it goes in the script only when it is an override or
something the script prints.

**`demo.cmd` exists for the execution policy.** Windows 11 client editions refuse to run an
unsigned script by default, so `.\demo.ps1` fails before its first line on a fresh machine.
`demo.cmd` calls `powershell.exe -NoProfile -ExecutionPolicy Bypass -File demo.ps1 %*`: the bypass
is scoped to that one process, nothing in the registry or the user's policy changes, and it runs
from a `cmd` prompt or a double-click as well as from PowerShell. `-NoProfile` keeps a user's
profile — aliases, a `docker` function, a changed `$ErrorActionPreference` — out of the run.

**It writes the forecast credentials itself.** `bin/forecast-stack.sh --prepare-only` needs bash
and openssl, which is exactly what a Windows machine with only Docker Desktop lacks, so
`Initialize-ForecastStack` does the same job: three 32-byte secrets from
`RandomNumberGenerator`, hex-encoded like `openssl rand -hex 32`, written once and never
overwritten, plus the empty `.forecast-stack/config/forecasts.yml`. The format is the contract between the two
scripts — either can start a stack the other prepared — and it is **UTF-8 without a BOM, with LF**:
a BOM glued to the first key makes `FORECAST_POSTGRES_PASSWORD` an unknown name to Compose and to
`demo.sh`'s loader alike, and PostgreSQL then refuses to start with an empty password. Hence
`[IO.File]::WriteAllText` with `UTF8Encoding($false)`; `Set-Content -Encoding UTF8` writes a BOM on
Windows PowerShell 5.1. There is no `chmod 600` equivalent: the file sits in the user's checkout,
under the ACLs of their profile.

**Windows PowerShell 5.1 is the target, not PowerShell 7.** 5.1 ships with Windows 11 and 7 does
not, so the script avoids what 7 added (`??`, the ternary, `&&` between pipelines) and minds
three behaviours 5.1 does not share with it:

- It reads a BOM-less script as the ANSI code page, so the script is kept **ASCII**: one em dash
  would come out as mojibake in every message that carries it.
- Under `$ErrorActionPreference = 'Stop'`, redirecting a native command's stderr turns each line
  into an error record and throws. `docker compose` writes its progress to stderr, so its output
  is never redirected; the one redirect, on `docker compose version`, is a command that writes to
  stdout.
- `$env:X = ''` *removes* `X` rather than setting it empty — Windows has no empty environment
  variable. An empty default such as `OPENROUTER_API_KEY` is therefore left unset, and the compose
  files' own `${VAR:-}` defaults cover it.

**Line endings are settled by `.gitattributes`, and the stack does not depend on them.** A Windows
checkout gets `*.ps1` and `*.cmd` as CRLF and every `*.sh` the containers run as LF; the seeders'
entrypoints strip `\r` anyway, so a checkout made with `core.autocrlf=true` before the attributes
applied still boots.

**Memory is the usual first failure on Windows.** Docker Desktop gives the WSL 2 VM half of the
host's memory by default, and TimesFM alone is capped at 8 GB (`TIMESFM_MEM_LIMIT`), with
SpectraLLM's 7B chat model on top. On a 16 GB machine either raise `memory=` under `[wsl2]` in
`%UserProfile%\.wslconfig` or run `-NoSpectra`; the script says so before it starts.

What has been verified, and what has not: the script was exercised under PowerShell 7.4 on Linux
against a stub `docker` — every subcommand's file list compared with `demo.sh`'s in both modes,
the precedence, the exit codes, the waits against a local HTTP server, and the generated `.env`
read back by `demo.sh`. **It has not run on Windows 11 or under Windows PowerShell 5.1**; the
rules above are what keeps it compatible, not a run that proved it.

## Typical local dev workflow

1. `docker compose up -d kafka` — the broker alone. The base file is enough: it carries the broker,
   and layering `compose/schema-registry.yml` here changed nothing, since that overlay adds services
   rather than touching `kafka`. Add `schema-registry` to the service list if you are working on Avro.
2. `./mvnw spring-boot:run` — start backend on port 8080
3. `cd src/main/webapp && npm run dev` — start frontend dev server (port 5173)


## Docker : GHCR & Docker Hub

- Image publiée sur **`ghcr.io/devdownin/kafkaexplorer`** *et* **`docker.io/compagnonsdudev/kafkaexplorer`** via `.github/workflows/release.yml` au push d'un tag `v*`. **Un seul build** alimente les deux : `metadata-action` reçoit les deux noms dans `images`, `build-push-action` pousse les manifests aux deux registres. Un second `build-push-action` recompilerait l'image, et deux builds peuvent diverger.
- **Les deux namespaces diffèrent volontairement** : GHCR suit l'organisation GitHub (`devdownin`, imposé — `ghcr.io/${{ github.repository }}`), Docker Hub suit le compte Docker Hub (`compagnonsdudev`, qui est le propriétaire du `DOCKERHUB_USERNAME`). Un push vers `docker.io/<ns>/…` n'est autorisé que si `<ns>` est le compte connecté ou une organisation dont il est membre : changer le nom du dépôt sans changer le compte donne un 403 à l'étape de push, pas au login.
- Docker Hub est **optionnel et détecté**, pas supposé : le contexte `secrets` n'existe pas dans un `if` de job, donc l'étape `Is Docker Hub configured?` pose une fois `steps.hub.outputs.enabled` (à partir de `DOCKERHUB_USERNAME` + `DOCKERHUB_TOKEN`, passés par `env` — les interpoler dans le script les mettrait dans la ligne de commande), et le nom `docker.io/…` porte `enable=` sur cette sortie. Un fork, ou ce dépôt avant que les secrets existent, publie sur GHCR seul au lieu d'échouer sur un login qu'il n'a jamais demandé. Le dépôt Docker Hub vient de la variable `vars.DOCKERHUB_REPOSITORY` (défaut `compagnonsdudev/kafkaexplorer`), donc un fork republie sous son propre namespace sans toucher au fichier.
- Le job `docker` dépend du job `build`, récupère le JAR via `actions/upload-artifact` / `actions/download-artifact` et le copie dans `Dockerfile.release` : l'image publiée contient exactement le JAR attaché à la Release, et n'est pas une seconde compilation non testée.
- Tags générés : `{{version}}` (ex: `0.0.3`), `{{major}}.{{minor}}`, `latest` (jamais sur une pré-version — le garde est le tiret dans le nom du tag). Plateformes : `linux/amd64,linux/arm64`.
- **Les labels ne suffisent pas en multi-arch : il faut les annotations.** Un `labels:` est écrit dans la *config* de chaque image de plateforme, et un push multi-arch publie un **index** par-dessus, qui n'en porte aucun — or GHCR lit `org.opencontainers.image.source` sur l'index pour rattacher le package au dépôt. La sortie `annotations` de `metadata-action` existait et n'était pas branchée ; elle est maintenant générée en `manifest,index` (`DOCKER_METADATA_ANNOTATIONS_LEVELS`, en `env` sur l'étape `meta`) et passée à `build-push-action`. Les deux niveaux, parce que le registre décide lequel il lit et que cette image part vers deux registres.
- **`provenance` et `sbom` sont déclarés, pas laissés au défaut de buildx** (`mode=max` + `true`). Un push multi-arch embarque des attestations dans tous les cas ; ce qui restait non choisi, c'est leur contenu. Le coût est visible et assumé : une attestation voyage comme un manifeste supplémentaire dans l'index, que Docker Hub et GHCR affichent tous deux comme une plateforme **`unknown/unknown`** à côté de amd64 et arm64 — ce qui ressemble à un build cassé pour qui lit la liste des tags, d'où le paragraphe qui l'explique dans `docs/DOCKERHUB.md`. Inverser l'arbitrage, c'est `provenance: false` + `sbom: false` sur ces deux lignes et rien d'autre.
- **Le digest publié est ajouté aux notes de la Release** (`append_body`, d'où le `contents: write` sur le job `docker`). La Release portait `SHA256SUMS.txt` pour le JAR — le seul fichier vérifiable — pendant que l'image, l'artefact que la plupart des gens consomment réellement, n'offrait rien à épingler. Un tag est mutable : *rien ne le republie ici* est une promesse sur notre comportement, pas une propriété. Le digest en est une, et c'est ce que la page recommande en production.
- **`linux/arm64` est vérifié aux deux bouts, et pas au même endroit par hasard.** `platforms:` était une demande que rien ne contrôlait, alors que la page vend l'arm64 comme tournant nativement. `release.yml` se contente d'affirmer que la plateforme est **présente** dans l'index publié (`buildx imagetools inspect --raw` + `jq`, en filtrant les manifestes `unknown` des attestations) ; c'est `ci.yml` qui la **démarre**, sous QEMU, en exigeant liveness + `aarch64` + uid 10001. Dans cet ordre parce qu'au moment où un job de release pourrait sonder une image, elle est déjà poussée : l'information n'est plus actionnable. La CI, elle, échoue avant que le tag existe. Pas sur les pull requests (une JVM sous émulation prend des minutes, et cet étage ne bouge qu'avec un digest de base) — mesuré à ~110 s au premier run, pour un budget de 900 s.
- **`docs/DOCKERHUB.md` EST la page de présentation Docker Hub**, poussée par `.github/workflows/dockerhub-description.yml` (push sur `main` touchant ce fichier, ou `workflow_dispatch`). Éditer la page sur hub.docker.com ne sert à rien : la synchro suivante l'écrase. Deux contraintes propres à ce fichier, absentes du README : Docker Hub le rend hors du dépôt, donc **tous les liens doivent être absolus**, et aucune image du dépôt n'y est atteignable (seul shields.io l'est). Le workflow est délibérément séparé de `release.yml` — corriger une phrase de la page ne doit pas demander de couper une version. `enable-url-completion` est **désactivé** : l'option réécrit les liens relatifs en absolus, ce dont cette page n'a aucun besoin (ils sont déjà tous absolus, et `check-links.py` casse le build sinon), pendant que ses modes de défaillance documentés sont le code inline et les liens contenant des crochets — dont la page est presque entièrement faite.
- **Diagnostiquer un échec de la synchro par l'étape où il tombe**, parce qu'ils ne veulent pas dire la même chose et que ce fichier a longtemps annoncé le mauvais. Un **404** à la pose de la description signifie que le dépôt Docker Hub n'existe pas encore : il est créé par le premier `docker push`, donc par la première release. Un **401 à l'étape `Acquiring token`** est antérieur à tout ça — c'est le login lui-même qui est refusé, et le dépôt peut très bien exister. Dans ce cas les deux secrets sont forcément présents (sans quoi le garde `Is Docker Hub configured?` aurait sauté l'étape), et les causes sont : un PAT read-only (voir plus bas), un `DOCKERHUB_USERNAME` qui n'est pas le compte de login (une organisation, ou le namespace du dépôt), un mot de passe au lieu d'un PAT sur un compte à 2FA, ou une espace/un retour ligne collé dans le secret. Ne pas consigner ici l'état du jour : la première rédaction de ce paragraphe affirmait « le dépôt est vide, aucune release n'a jamais tourné, la page n'est pas en ligne », et les trois étaient faux le soir même (`v1.5.0` publiée, trois tags sur Docker Hub, page synchronisée). Le diagnostic se périme moins vite que le constat.
- **Un token Docker Hub invalide fait tomber la publication GHCR avec lui** — c'est ce qui a tué la release `v1.4.0`, et c'est le contraire de ce que le garde `Is Docker Hub configured?` est censé garantir. Le job se déroule ainsi : `Logging into ghcr.io... Login Succeeded!`, puis `Logging into docker.io... unauthorized: incorrect username or password`, et le job s'arrête **avant de construire quoi que ce soit** — aucune image nulle part, alors que GHCR était parfaitement disponible. Le garde ne vérifie que la *présence* des deux secrets, pas qu'ils fonctionnent : un secret présent mais périmé passe le test et casse tout. Un registre optionnel ne doit pas pouvoir faire échouer un registre obligatoire. **C'est corrigé** : l'étape `Log in to Docker Hub` porte `continue-on-error: true`, une étape `Report a refused Docker Hub login` émet un `::warning::` nommant les causes probables, et le nom `docker.io/…` de `metadata-action` est conditionné à `steps.hub_login.outcome == 'success'` — donc un login refusé (comme un login sauté faute de secrets) sort simplement le nom de la liste et le build pousse vers GHCR seul. `outcome` et non `conclusion` : `conclusion` vaut `success` pour une étape en `continue-on-error` qui vient d'échouer. Le garde `Is Docker Hub configured?` reste utile mais ne prouve que la *présence* des secrets ; c'est l'`outcome` du login qui prouve qu'ils fonctionnent.
- **Le cache de build est scopé par Dockerfile** (`type=gha,scope=source-image` pour le `Dockerfile` multi-stage, `scope=release-image` pour `Dockerfile.release`). `type=gha` n'a qu'une portée par défaut : deux jeux de couches sans rapport — dont l'un porte le dépôt Maven et `node_modules` — réécrivaient tour à tour le même manifeste de cache, chaque export `mode=max` invalidant celui de l'autre. `mode=max` n'a de sens que pour le build depuis les sources (ce sont les étapes builder qui coûtent : `npm ci`, `go-offline`, `mvn package`) ; `Dockerfile.release` est en `mode=min`, son unique étape builder étant de toute façon invalidée par chaque nouveau JAR.
- **`release.yml` ne fait que *lire* ce cache** (`cache-from` seul) : il est alimenté par `ci.yml`, qui construit les deux mêmes fichiers à chaque run. GitHub rend les caches de la branche par défaut lisibles depuis n'importe quelle ref, donc un push sur `main` laisse le build d'un tag déjà chaud — y compris le `RUN adduser` de l'étage runtime, que `release.yml` rejouerait sinon sous QEMU pour la variante arm64. Une ref qui build deux fois par an n'a pas à réécrire un cache que la CI entretient.
- Le job `release-image` de `ci.yml` passe par Buildx et non plus par un `docker build` nu : le driver `docker` par défaut ne sait exporter aucun cache, et c'était la seule image du dépôt reconstruite à froid à chaque fois.
- **`Dockerfile.release.dockerignore`** réduit le contexte à `app.jar`, le seul fichier que ce Dockerfile copie. BuildKit lit `<dockerfile>.dockerignore` **à la place** du `.dockerignore` racine (il ne s'y ajoute pas), d'où le `*` + `!app.jar` plutôt qu'une liste d'exclusions. Ça corrige surtout un doublon : CI et `release.yml` téléchargent l'artefact dans `dist/` puis le copient en `app.jar`, donc les mêmes centaines de mégaoctets voyageaient deux fois dans chaque contexte (`dist/` est aussi entré dans le `.dockerignore` racine, pour un Docker antérieur à cette fonctionnalité — où la dégradation est simplement l'absence de gain, pas une casse).
- Coût assumé, pas un oubli : le job `docker` de `ci.yml` recompile tout depuis les sources alors que le job `build` vient de le faire via `mvn verify`. C'est ce qui garantit que le `Dockerfile` multi-stage ne pourrit pas — la rupture `"/app/dist": not found` a vécu jusqu'à un tag précisément parce que rien ne construisait cette image.
- **`release.yml` valide le tag avant de construire quoi que ce soit** (job `guard`). Trois échecs muets sont sortis de ce seul mécanisme : un tag en majuscule (`V1.3`) ne correspond à aucun filtre — ils sont sensibles à la casse — donc il ne déclenche *rien*, en silence ; un tag à deux composantes (`v1.1`, `v1.2`) n'est pas du semver, donc `metadata-action` n'émet aucun tag de version et l'image ne sort qu'en `latest`, ce qu'on découvre des mois plus tard en tirant `:1.2` ; et l'historique a dérivé (`0.0.1`, `0.0.2`, `v0.0.3`, `v0.1.0`, `v1.1`, `v1.2`, `V1.3`). Le déclencheur inclut donc `V*` **pour que le garde puisse refuser** un tag majuscule au lieu de l'ignorer, et le message d'erreur nomme lequel des trois cas s'applique.
- **La release ouvre la PR qui rattrape le dépôt : le pin de la stack hub, et le changelog.** `compose/spectra-hub.yml` nomme l'image de l'Explorer à la main (`${EXPLORER_IMAGE_TAG:-…}`), Dependabot ne sait pas lire cette forme, et le pin devient périmé à l'instant précis où le job `docker` publie — le seul endroit du dépôt qui sache qu'une version vient d'exister. Laissé à la main, ce n'est pas la release qui s'en aperçoit : c'est **la pull request suivante qui touche un fichier surveillé par `hub-changes`** et qui échoue sur `check-image-pins.py --published`, à propos de quelque chose qu'elle n'a pas changé — arrivé deux fois en une journée, sur deux branches sans rapport. L'étape ouvre donc une **pull request**, jamais un push sur `main` : toutes les entrées de `main` sont des merge commits relus, et cette PR touche les fichiers de la stack, donc `hub-changes` déclenche `spectra-hub-stack` et la nouvelle valeur est vérifiée **contre le registre** avant d'être fusionnée — le mécanisme qui signale le problème est celui qui valide la correction. Trois garde-fous : elle ne s'exécute que sur un tag **stable** (même règle que `latest` — une pré-version ne déplace pas le pin de la stack que les gens exécutent), elle est **best-effort** (`continue-on-error` : l'image est déjà publiée, une release ne doit pas être déclarée en échec parce qu'un suivi n'a pas pu s'ouvrir), et elle est écrite avec `git` et `gh` plutôt qu'une action tierce — c'est le chemin de release, qui porte déjà `contents: write` et un login registre. Elle a besoin de `pull-requests: write` sur le job et du réglage « Allow GitHub Actions to create and approve pull requests » ; s'il manque, la branche est poussée et un `::warning::` nomme le réglage.

  **Le changelog est fermé sur la même branche, et c'est le même défaut vu d'un autre côté.** Rien ne
  renommait `## [Unreleased]` au moment d'une release et aucun contrôle ne lit ce fichier, donc les
  entrées s'y empilaient en affirmant qu'elles n'étaient pas sorties — **trente versions** ainsi,
  `v1.7.1` à `v1.9.11`, le dernier titre de version du fichier huit semaines derrière le dernier tag.
  La différence avec le pin est instructive : un pin périmé finit par faire échouer la pull request
  suivante, un changelog périmé n'échoue nulle part, et c'est celui qui n'avait pas de garde-fou qui a
  duré le plus longtemps. Une seule branche porte les deux, les deux devenant faux au même instant et
  pour la même raison. Trois précautions propres à cette moitié : elle est **idempotente** (une section
  `[X.Y.Z]` déjà présente n'est pas refilée, donc une relance ne duplique rien — le bump du pin l'est
  désormais aussi, un pin qui nomme déjà la version cherchée n'étant plus confondu avec un pin
  introuvable, ce qui faisait mourir une release rejouée sur « has it been renamed? ») ; une release qui n'a
  rien inscrit reçoit quand même un titre renvoyant à ses notes, une version absente se lisant comme
  une version perdue ; et son échec **ne peut pas emporter le bump du pin** — le pin décide de l'image
  que les gens exécutent, donc le script du changelog tourne dans son propre processus, la PR s'ouvre
  avec ce qui a marché, et un `::error::` final dit ce qui n'a pas marché plutôt que de laisser une
  étape verte le sous-entendre. Les liens de comparaison sont dérivés du fichier lui-même (la référence
  `[Unreleased]:` nomme déjà le tag précédent) et non de `git describe`, qui demanderait l'historique
  des tags que ce clone superficiel ne récupère volontairement pas.
- **Le JAR publié porte la version du tag**, pas celle du pom : `release.yml` réécrit directement l'élément `<version>` du projet dans la copie locale du `pom.xml` du runner (hors ligne en Python, sans commit ni plugin Maven supplémentaire) avant le `verify`, puis met en cache `~/.m2/wrapper` avec une reprise bornée sur `./mvnw --version`. Le pom du dépôt reste en `0.0.1-SNAPSHOT` — c'est la version de développement et couper une release ne doit pas demander de la bousculer — mais une Release taguée `v1.1` attachait `kafka-sql-explorer-0.0.1-SNAPSHOT.jar` : le seul fichier que l'utilisateur télécharge n'avait aucun rapport avec la version sur laquelle il venait de cliquer.
- Secrets/variables attendus (Settings → Secrets and variables → Actions) : secret `DOCKERHUB_USERNAME` (le compte, pas l'organisation), secret `DOCKERHUB_TOKEN` (**PAT scope Read, Write, Delete** — l'API de description refuse un token read-only, et l'échec ressemble à un 401 sur un token pourtant valide : c'est le premier suspect quand la synchro tombe en 401, voir le diagnostic plus haut), variable `DOCKERHUB_REPOSITORY` (optionnelle).
- Lancement local : `docker run -p 127.0.0.1:8080:8080 -e KAFKA_BOOTSTRAP_SERVERS=localhost:9092 -e ANTHROPIC_API_KEY=sk-ant-... compagnonsdudev/kafkaexplorer:latest`. La variable est `KAFKA_BOOTSTRAP_SERVERS`, pas `SPRING_KAFKA_BOOTSTRAP_SERVERS` : le préfixe de configuration est `kafka.`, pas `spring.kafka.` (le projet utilise `kafka-clients` directement, pas `spring-kafka`), donc l'ancienne forme ne se liait à rien et l'app restait sur `localhost:9092`. Publier sur la loopback : l'app n'a **aucune authentification** et `POST /api/config` repointe le cluster à chaud.


## Complete local forecasting stack

`compose/forecasts.yml` extends the existing CPU model service and adds durable PostgreSQL.
`bin/forecast-stack.sh` generates credentials once with restrictive permissions and preserves
reviewed configuration on rerun, then explicitly restarts Argos Explorer to load bind-file changes. A one-shot prefetch service downloads and verifies the pinned
model on an outbound network; the worker starts only after prefetch completion and has only
the internal network. The app waits for PostgreSQL and model health but leaves history capture
disabled until selected metric IDs are approved in external configuration.
See the [operator walkthrough](../forecasts.md) for preparation, mounting the export and health checks.

Hugging Face’s auxiliary cache (Xet metadata and logs) also needs writable storage.
`HF_HOME=/models` keeps it on the named model volume alongside the checkpoint. Passing
`cache_dir=/models` to `hf_hub_download` alone does not relocate Xet: its default under
`/app/.cache` fails when the TimesFM container root filesystem is read-only.

### The forecast demo's overlay: `compose/demo-forecast.yml`

`./demo.sh` layers it after `forecasts.yml` (`demo.ps1` too — the twins name the same files, which
`docs/check-demo-forecast.py` compares). **`./demo.sh --forecast` (`-Forecast`, `DEMO_MODE=forecast`) starts
that and nothing else**: the base, Schema Registry, MCP, the forecast stack and this overlay, with
`demo.yml`, `ecosystem.yml`, `demo-llm.yml` and the SpectraLLM files left out — the agent and the hosted
model are what want a key, and nothing the demo shows uses them. So the whole command is `./demo.sh
--forecast`: every variable has a default there, the SQL assistant (which needs that model) defaults to off,
and the credentials are generated on the first run as ever. The mode is resolved **after** the `.env`
files, as `DEMO_SPECTRA` is, so a `DEMO_MODE` set there is honoured; the flag outranks it. It leaves the
default mode, the whole suite, exactly as it was. **Why it exists:** the demo's topics are seeded once and stand
still, so a metric over them has one value for ever, and a forecast needs 128 recorded points — two hours
at the minute the Explorer samples. A demo that cannot show its main feature for two hours does not show
it. Two services, each in an image the stack already pulls:

- **`demo-live`** (the Kafka image) keeps five topic pairs moving — `orders → shipped`, `requests → processed`,
  `imports → indexed`, `events → archived`, `tickets → resolved` — one line each in a `PAIRS` table, the one
  place to add a sixth. Three of the curves are there to show a forecast doing something different (a noisy
  trend, a series with nothing to say, a level that shifts); the first two are the story.
  Each pair is held on its curve by reading the end offsets and producing the difference to whichever side
  is short — **stateless**, so a restart or a second copy resumes the curve. The producers are long-lived
  and fed through named pipes, a `sleep` holding each write end open (a numbered descriptor is one digit in
  `sh`, and ten topics need more): one process per record would spend its time in the JVM's start-up. **The two
  topics of a pair share their keys** (the k-th record of `shipped` is `orders-k`, written now): a key traced in
  Stream Flow is found in both, and the time between them is how long it waited.
- **`demo-forecast-seed`** (the PostgreSQL image: `psql`, `wget`, `sed` and `awk`, nothing to install)
  creates the five metrics by `POST /api/metrics` (an upsert by id), waits for the Explorer to record each
  for real once, and **clones that first real observation (its `value` component: a metric is recorded as
  several, each its own series) nine hours back** with its own `collectorRunId`
  `demo-seed-<n>`. Cloning is the same technique `ci/forecast-stack.py` uses, and it is the only way to
  get the series id, unit, definition version and scope exactly right without re-deriving them in shell.
  A series that already holds seeded rows is left alone, and a metric not recorded for real is not seeded.
  The unshipped-orders forecast is then started from the candidate catalogue, as the card's button does
  it; the four others are left to the button or to *Forecast all eligible*, which is the feature the demo is for.

**The five curves are one file.** `scripts/demo-forecast/signals.awk` is read by both services, and its
functions depend on the epoch alone, never on when the demo started: otherwise the seeded past and the
live traffic would be two signals with a jump at the join, which a forecast reads as a regime change. The
seeded point is the value the live metric reads then, since the metric *is* the signal.

**Choices that look arbitrary.** The two metrics are *offset-counted deltas*, and that is not a taste: the
Explorer records a measurement as forecastable only when it is complete (`MetricObservationJournal`), and
a transit latency, a consumer delay or a raw-SQL metric never is — a first version of this demo built on a
transit latency and would have shown a forecast button that could never produce one. The difference of two
end offsets is complete, exact, and holdable on any curve with no timestamp to back-date. The overlay has **no `depends_on: forecast-postgres`**: the CI that resolves every
overlay beside the base alone would refuse an undefined service, and the script asks PostgreSQL and the
Explorer whether they answer, which is the readiness that matters. Each script is copied through `sed`
before it runs, as the seeders' entrypoints do, so a CRLF checkout does not break it.

**The noise is a function of the minute.** `noise()` (the sine hash) takes the minute and nothing else, so the
seeded past and the live future agree minute for minute, whichever awk computes them, and a restart resumes the
same signal. The jitter series' noise is what the `check` reads its 80 % band claim from; a noisy reading may be
twice its noise away from the curve at a minute's edge, which `ci/demo-forecast.py` allows for per metric.

**What checks it.** `docs/check-demo-forecast.py` (curves against the thresholds read from `seed.sh`, the
generator against stub CLIs — first topics pre-filled, so the keys given to the second can be compared — the twin scripts) and the `forecast-stack` job's `ci/demo-forecast.py`: the
overlay on the real stack, the seeded rows beside the recorded ones, a TimesFM result from each metric.
The seeder's SQL was also run against a real PostgreSQL and its rows read back through the real
`MetricSeriesPreparer` (512 observed points, none missing) before it shipped.

## Prebuilt demo operational gates and scenario control

The no-build launchers check Docker Compose 2.24+, Docker Engine memory, the
application's published ports and the locally cached images before startup.
An explicit offline mode skips pulls and uses `--no-build --pull never`; it fails
fast if an image is missing. Unlike the older single HTTP check, readiness
requires a successful seeder exit, five histories of >=500 points each,
a healthy TimesFM service and a READY forecast. `doctor` and `verify` expose
the checks as CLI actions on Linux/macOS and Windows.

`compose/demo-forecast.yml` uses a dedicated named `demo_control` volume,
initialized by `demo-control-init` and mounted read-only in `demo-live` as
`/demo-control` and read-write in Explorer as `/app/demo-control`. The CLI and
browser scenario actions write the same `demo-scenario.conf` (normal, overload,
incident, recover, seasonal); `live.sh` reads it on each tick and calls the
shared `signals.awk` override, changing real producer outputs, not the seed's
cloned PostgreSQL observations. No Docker socket is exposed to the UI.
The published-image CI workflow, `.github/workflows/forecast-prebuilt-smoke.yml`,
verifies this operational contract independently of source builds.

## No-build forecast demo: the published images

`./demo-forecast.sh` / `.\demo-forecast.cmd` wrap `demo.sh --forecast --prebuilt`
and `demo.ps1 -Forecast -Prebuilt`. They reuse the existing generated secrets,
defaults, live traffic and history seeding, but layer
`compose/forecast-offline.yml`, `compose/demo-forecast-prebuilt.yml` and
`compose/image.yml` in that order after the standard forecast stack.
The prebuilt-specific overlay removes the `build:` of both TimesFM and the
profiled prefetch helper; `compose/image.yml` does the same for Explorer.
The launcher runs `config --quiet`, then `pull`, then
`up -d --no-build --pull never` — a missing image stops the operation rather
than silently building one. `docs/forecast-prebuilt-check.py`, run by
`compose-lint`, asserts the effective Compose model has no active build
definitions, retains the live-history services, and keeps model prefetch disabled.
The pinned image includes Timestral with a restricted licence; see
`services/timesfm/licenses/NOTICE.md` and
[metrics demo scenarios](../metrics-demo-scenarios.md).

## The forecast stack with no download at start

`compose/forecast-offline.yml` is an overlay of `compose/forecasts.yml` (like `local-ai.yml`, it
only retargets services that file defines, so it is checked on that one combination, by
`docs/forecast-offline-check.py`) that runs `ghcr.io/devdownin/kex-forecast`: the `offline` target
of `services/timesfm/Dockerfile`, with TimesFM 2.5 **and** one Timestral checkpoint (Mistral AI)
inside the image — the 28M on the plain tags, the 5M / 123M / 209M on tags suffixed
`-timestral-<size>`, one per `TIMESTRAL_MODEL` value (`docs/notes/timesfm-pilot.md` says why). The
pin is the image's own: the overlay removes `TIMESTRAL_REVISION` / `TIMESTRAL_SHA256` rather than
restating the 28M's. The default image downloads on first start through `kex_timesfm.prefetch`; the offline one
runs that same prefetch **at build time**, so the SHA-256 checks that guard the volume guard the
image, and a pin that stops matching fails the build rather than a start. After it, `HF_HUB_OFFLINE=1`
and a `CMD` that calls `/app/.venv/bin/uvicorn` directly: `uv run` would resolve the environment
again at start, which is network access. The overlay does four things and nothing else: it points
`timesfm` at the image (keeping `build:` with `target: offline`, so a checkout builds the same
thing), **drops the `/models` volume** (an empty named volume mounted there hides the baked
checkpoints — the one way to break this silently), moves the prefetch service to the `prefetch`
profile and removes the worker's wait for it, and sets the Timestral pin and the shadow on.
The Dockerfile's build arguments and the overlay's defaults are the same two values; change them together.

**CI runs it with the network removed.** The `forecast-stack` job builds the target and starts it
with `--network none --read-only`, then waits for `/health/ready` *and* `/health/shadow/ready` —
the second is what proves the Timestral checkpoint loaded from the image, since a shadow worker
that fails stays its own failure and the primary alone would answer. It also asserts the licence
files are in the image.

**Published by its own workflow** (`forecast-image.yml`), not a job of `release.yml`: GHCR only,
linux/amd64 only, and a failure there must not fail an Explorer release. A `v*` tag publishes the
version (and `latest` when stable); `workflow_dispatch` with a `tag` publishes exactly that tag from
the branch it runs on, which is how the version `FORECAST_IMAGE_TAG` defaults to can exist before
the next release.

**The licence is the real constraint, not the build.** Timestral's modified MIT licence permits
redistribution with its notice, which travels in `/licenses`, but withdraws every right from a
company whose monthly revenue exceeded USD 20 million. An image that carries the weights therefore
carries that condition to everyone who runs it, which is why the default stack still downloads and
leaves the acceptance to the operator, why this image is not on Docker Hub, and why the overlay's
header says so. `services/timesfm/licenses/NOTICE.md` is the statement.

**Not verified here:** the authoring environment had no Docker daemon, so the image has not been
built or booted outside CI. The Timestral revision and digest were checked against the Hub
(`49b2640…`, `dfc83c62…`); the offline check and the compose resolution run, the boot does not.

## The local LLM with no download at start

`compose/llama-cpp-offline.yml` is an overlay of `compose/llama-cpp.yml` (checked on that one
combination, by `docs/llm-offline-check.py`) that runs `ghcr.io/devdownin/kex-llm`:
`services/llama-cpp/Dockerfile`, the pinned llama.cpp build **by digest** plus the model
`EMBEDDED-LLM-SCOPE.md` retained for both Process Mining and the assistant — Gemma 4 E4B, Q4_K_M,
**Apache-2.0**, downloaded at the Hub revision the Dockerfile names and checked against its SHA-256
at build time. The entrypoint is `scripts/llama-cpp/serve.sh`, the file the downloading stack
mounts, so the Dockerfile is built from the **repository root** (`Dockerfile.dockerignore` trims
that context to two paths) rather than copying it. The overlay drops the `llama_cpp_models` volume
(an empty named volume there would hide the baked weights), moves `llama-cpp-model` to the
`download` profile, and states the model name once more; everything else — provider, window, prompt
budget, timeout, assistant on — is `llama-cpp.yml`'s.

**CI boots it with `--network none`** (`llm-offline` in `ci.yml`): it waits for `/health`, then
asks for a completion and asserts the answer is not empty — healthy says the weights loaded, an
answer says they work. The job is **gated by a diff inside its steps**, not a `paths:` filter (a
skipped required check blocks a merge for ever), because it pulls a 5 GB model; it always runs on a
push to `main`. **Published by its own workflow** (`llm-image.yml`), GHCR and amd64 only, with **no
build cache**: the weights are one 5 GB layer, and `type=gha` would spend half the repository's
10 GB cache quota on it. Tags follow `forecast-image.yml`: a `v*` tag publishes the version, and
`workflow_dispatch` with a `tag` publishes exactly that one.

Unlike `kex-forecast`, **no licence condition travels with this image**: Gemma 3 was under Google's
own terms and Gemma 4 is Apache-2.0, which is what `EMBEDDED-LLM-SCOPE.md` §3 already weighed for
an AGPL project. `services/llama-cpp/licenses/NOTICE.md` carries the attributions.

**Not verified here:** the authoring environment had no Docker daemon, so the image has not been
built or booted outside CI; the model digest was checked against the Hub at the pinned revision,
and the overlay resolves.

## The demo on the local model, for both apps

`./demo.sh --local-llm` (`-LocalLlm`, `DEMO_LLM=local`) is the demo with **no OpenRouter key**: the
Explorer *and* the Argos Supervisor agent answer from the model the `kex-llm` image carries. It layers
`compose/llama-cpp.yml`, `compose/llama-cpp-offline.yml` and `compose/demo-kex-llm.yml` **last**, in place
of `compose/demo-llm.yml` — last for the reason that file already gives: `spectra-hub.mcp.yml` hands the
Explorer SpectraLLM's key as `CLAUDE_API_KEY`, which would otherwise be sent to llama-server as a bearer.

What `demo-kex-llm.yml` adds to the two existing overlays, and why each line is there:

- **`build: !reset null`.** The offline overlay keeps a `build:` so a checkout can rebuild the image; under
  `up --build` that would download 5 GB of weights from the Hub, and `pull --ignore-buildable` would skip
  the image in the prebuilt mode. The demo always runs the *published* package.
- **The agent on the same server.** Its provider stays `openai`; `OPENROUTER_BASE_URL` points it at
  `http://llama-cpp:8080/v1` (Argos Supervisor's `spring.ai.openai.base-url`), `OPENROUTER_MODEL` is the
  alias the server answers under, and `OPENROUTER_API_KEY` is a placeholder — llama-server checks no key,
  and the agent refuses an empty one. It needs tool calling, which llama-server serves from the model's
  chat template; **whether Gemma 4 E4B drives the agent's tool loop well is not known**.
- **The Explorer's bearer** (`EXPLORER_MCP_AUTH_TOKEN`), which `demo-llm.yml` used to set and
  `forecasts.yml` leaves empty (503 for the agent), and an empty `CLAUDE_API_KEY`.
- **A 32 768-token window** instead of `llama-cpp.yml`'s 16 384, declared once (`LLAMA_CPP_CONTEXT`) for
  the server and for the Explorer's `CLAUDE_CONTEXT_WINDOW_TOKENS`: the agent sends its tools and its
  system prompt on every turn. **One slot serves both apps**, so an analysis and a chat turn queue.
- **Four agent limits, not two.** The exchange (`KEX_AGENT_REQUESTTIMEOUT`, 600 s; shipped 120 s), the async
  request around it (`SPRING_MVC_ASYNC_REQUESTTIMEOUT`, 650 s; shipped 150 s), **the client's own cap on one
  call to the model** (`SPRING_AI_OPENAI_TIMEOUT`, 600 s; Spring AI's default is 60 s and it covers the whole
  call, stream included — the first limit to cut a slow answer) and **its retries** (`SPRING_AI_OPENAI_MAXRETRIES`,
  0; the default of 3 replays the whole prompt on a model that has just shown it is slow). All by Spring's
  relaxed binding, so they reach the published agent image whatever its version. An earlier version of this
  overlay moved only the first two.
- **The agent's follow-up questions are off** (`KEX_AGENT_SUGGESTIONS_ENABLED: "false"`). They are a second
  model call after every chat answer; on the one slot both apps share, that doubles the wait. The agent's own
  `ollama` / `vllm` profiles turn them off for the same reason, and this overlay reaches llama-server through
  the OpenAI provider, so it has to say so itself. The menu's recap also warns, before the run, that a first
  answer on CPU takes minutes: discovered during the run, that reads as a hang.

`docs/demo-kex-llm-check.py` asserts all of it on the **resolved** model, in `compose-lint` and in
`ci/test_demo_menu.py`: the overlay resolves cleanly while an app points somewhere else, which is what it
exists to catch. SpectraLLM, in the full suite, keeps its own models: it is a third app with its own
chat and embedding weights, not one of the two this switch moves.

**Not verified here:** the authoring environment had no Docker daemon. `docker compose config` resolves
both shapes (agent without SpectraLLM, full suite) and the check passes on them; nothing has been booted,
so the window, the timeouts and the agent's behaviour on this model are choices, not measurements.

## The SQL & metric assistant in the stacks

`explorer.assistant.enabled` ships **false**, because `claude.provider` ships as a hosted gateway
and the assistant would send table and column names to a third party nobody chose. Two stacks turn
it on, for opposite reasons, and each says in the UI which it is (`ClaudeConfig.isLocalDeployment()`
read off the assistant's *effective* address): `compose/llama-cpp.yml` because there nothing leaves the
host, and `compose/demo-llm.yml` because the demo already sends Process Mining's digests to
OpenRouter — there the editor's ask bar says the names leave the host, and with no
`OPENROUTER_API_KEY` the assistant reports a configuration problem and the editor shows nothing
(the Help page says why). `EXPLORER_ASSISTANT_ENABLED` (default `true` in the demo, `false` turns it
off) is exported by `demo.sh` and defaulted by `demo.ps1` — the two edited together, as ever.

`llama-cpp-model` downloads one GGUF (`LLAMA_CPP_MODEL_URL`, Qwen3.5-4B Q4_K_M from `ggml-org/*`
by default) and `llama-cpp` serves it under `LLAMA_CPP_MODEL_NAME`; both consumers ask it:
`CLAUDE_MODEL` reads that alias and the assistant inherits `claude.*`. The stack used to pull two
— `qwen2.5-coder:7b` for Process Mining and Gemma 4 E4B for the assistant — until
`EMBEDDED-LLM-SCOPE.md` §7.2 measured Gemma on Process Mining as well and found it at least as good
on every count. **Since 2026-12-25 the default is Qwen3.5-4B**, chosen so that the Explorer and the
Argos Supervisor agent share one model, on tool-calling scores and not on §7's evals, which it has not
been through. It thinks by default, so `LLAMA_CPP_EXTRA_ARGS` defaults to `--reasoning off`; the overlay
used to blank the image's own value, which left the Qwen demo thinking. One model means one download, one model resident, and one window and one timeout
for both (`CLAUDE_CONTEXT_WINDOW_TOKENS` from `LLAMA_CPP_CONTEXT`, the assistant inheriting
`CLAUDE_REQUEST_TIMEOUT_SECONDS`). `setup-llm.sh` / `setup-llm.ps1`, the host twins, start a
`llama-server` on the same default through `-hf`.

**`compose/local-ai.yml` is the two local models decided, and it is an overlay of overlays.** It
defines no service: it sets values on services `compose/forecasts.yml` and `compose/llama-cpp.yml`
define — the chat model (Qwen3.5-4B, Q4_K_M, the URL pinned to a Hub revision and the
file to its SHA-256) and the Timestral pin with `shadow.enabled` — as plain values rather than
`${…:-default}`, the file being the choice. So it cannot resolve alone on the base, and
`compose-lint` checks it on the one combination `bin/local-ai-stack.sh` runs instead of through
the `OVERLAYS` table. Each value is written twice because two services read it, which is the
mirror this tree keeps removing: `docs/local-ai-stack-check.py` reads the *resolved* document and
fails when the downloader and the server disagree on the file, the server and the Explorer on the
alias, or the prefetch and the worker on the pin — three ways of starting and never answering.
**The Timestral pin is committed here and nowhere else**, against the rule that accepting its
licence is a deployment decision (`docs/notes/timesfm-pilot.md`): this file is that decision made
for whoever starts it, its header says so before anything else, and every other stack still ships
the pin empty. The pin and the GGUF digest were read from the Hub's API; **the stack was not
started** where it was written (no Docker daemon), so neither download nor the shadow's first
score has been observed.

**llama.cpp replaced Ollama here** (`compose/ollama.yml`, the `OLLAMA` provider, `OLLAMA_*`
variables). The tree already ran and pinned llama.cpp for SpectraLLM, so it carried two inference
servers for one job; and the evals that chose the model were measured on Q4_K_M GGUF weights from
`unsloth/*`, which is what this stack now downloads rather than a registry tag standing for them.
What it changes for an operator: a model is a file, an alias and a URL instead of a tag; the port
is 8083 on the loopback only, llama-server having no authentication and 8080 being the Explorer's;
the explorer waits for the server to be *started*, not healthy, because it is unhealthy for the
whole first download; and `claude.provider: OLLAMA` is refused at boot by `RetiredProviderGuard`
with the name to write instead. **Not exercised against a live llama-server in this repository's
CI or in the session that wrote it** (no Docker daemon there): `docker compose config` resolves,
`check-compose.py` holds the budget to the window, and the server's flags are the ones
`scripts/spectra-hub/llm-chat.sh` already runs in the `spectra-hub-stack` job on the same pinned
image — but the first `up` of this overlay is the first time it serves.


The Qwen3.5-4B package is published as `ghcr.io/devdownin/kex-llm-qwen35` (each `v*` release publishes its own version; the overlay pins 2.15.0 — the 0.1.0 it pinned first was never published) and selected with `compose/llama-cpp-qwen35-offline.yml` or the Qwen option in `demo-menu.sh` / `demo-menu.cmd`; `./demo.sh --local-llm` still runs the Gemma package.
