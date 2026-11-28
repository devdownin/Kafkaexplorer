Warning: truncated output (original token count: 25760)
Total output lines: 958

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
  `LLAMA_CPP_IMAGE_TAG`, `CHROMADB_IMAGE_TAG`), and only three ports are published — chromadb's
  is read *and write* access to the ingested corpus and llama-server has no authentication.

  **Do not set `SPECTRA_API_KEY` in that stack.** Spectra's `ApiKeyFilter` reads `X-API-Key`
  while `SpectraLlmClient` sends `Authorization: Bearer`, so a key there leaves the whole stack
  looking healthy while every Process Mining call answers 401. Neither application authenticates:
  what protects the stack is `BIND_ADDR` on the loopback.

  **Three overlays sit beside it**, and each survives for one reason: what it changes cannot be expressed as a variable, which is the test the fourth failed.
  `compose/spectra-hub.gpu.yml` swaps both llama.cpp servers for the CUDA image *pinned to
  the same build number* (`server-cuda-v1.0.0-b12359-b1b770d` against `server-v1.0.0-b12359-b1b770d` — a floating `server-cuda`
  would put a different engine revision under a stack that pins everything else) and requests the
  devices; it is not safe to leave on where there is no GPU, which is precisely why it is an
  overlay. `compose/spectra-hub.limits.yml` is this stack's own limits file rather than a
  few lines added to `compose/limits.yml`: that one names `explorer` and `kafka`, and a
  service named in an overlay but absent from the base file becomes a new imageless service and
  fails the whole `up` — so this stack needs its own, and it bounds the **seven long-running
  services of its eleven** (the four it leaves out are one-shots that exit) instead of leavi…17760 tokens truncated…ories of >=500 points each,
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
skipped required check blocks a merge for ever), because it pulls roughly 8.5 GB of model weights
across both packages; it always runs on a push to `main`. Each package has its own publishing
workflow, GHCR target and amd64-only build. Both deliberately omit a build cache: `type=gha` would
spend most of the repository's 10 GB cache quota on these weights. Tags follow
`forecast-image.yml`: a `v*` tag publishes the version, and `workflow_dispatch` with a `tag`
publishes exactly that one.

Unlike `kex-forecast`, **no licence condition travels with this image**: Gemma 3 was under Google's
own terms and Gemma 4 is Apache-2.0, which is what `EMBEDDED-LLM-SCOPE.md` §3 already weighed for
an AGPL project. `services/llama-cpp/licenses/NOTICE.md` carries the attributions.

**The optional Qwen3.5-4B package is separate** (`ghcr.io/devdownin/kex-llm-qwen35`):
`services/llama-cpp/Dockerfile.qwen35` pins the ggml-org Q4_K_M GGUF revision and SHA-256, and
`.github/workflows/llm-qwen35-image.yml` publishes it alongside release tags or on manual dispatch.
`compose/llama-cpp-qwen35-offline.yml` selects that package while keeping Gemma as the default.
`llm-offline` in `ci.yml` builds and boots both packages with `--network none`, then checks each
can answer and carries its licence notice. The Qwen package carries its own Apache-2.0 notice at
`services/llama-cpp/licenses-qwen35/NOTICE.md`.

**Not verified here:** the authoring environment had no Docker daemon, so the image has not been
built or booted outside CI; the model digest was checked against the Hub at the pinned revision,
and the overlay resolves.

## The demo on the local model, for both apps

`./demo.sh --local-llm` (`-LocalLlm`, `DEMO_LLM=local`) is the demo with **no OpenRouter key**: the
Explorer *and* the Kex-anHarness agent answer from the model the `kex-llm` image carries. It layers
`compose/llama-cpp.yml`, `compose/llama-cpp-offline.yml` and `compose/demo-kex-llm.yml` **last**, in place
of `compose/demo-llm.yml` — last for the reason that file already gives: `spectra-hub.mcp.yml` hands the
Explorer SpectraLLM's key as `CLAUDE_API_KEY`, which would otherwise be sent to llama-server as a bearer.

What `demo-kex-llm.yml` adds to the two existing overlays, and why each line is there:

- **`build: !reset null`.** The offline overlay keeps a `build:` so a checkout can rebuild the image; under
  `up --build` that would download 5 GB of weights from the Hub, and `pull --ignore-buildable` would skip
  the image in the prebuilt mode. The demo always runs the *published* package.
- **The agent on the same server.** Its provider stays `openai`; `OPENROUTER_BASE_URL` points it at
  `http://llama-cpp:8080/v1` (Kex-anHarness's `spring.ai.openai.base-url`), `OPENROUTER_MODEL` is the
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

`llama-cpp-model` downloads one GGUF (`LLAMA_CPP_MODEL_URL`, Gemma 4 E4B Q4_K_M from `unsloth/*`
by default) and `llama-cpp` serves it under `LLAMA_CPP_MODEL_NAME`; both consumers ask it:
`CLAUDE_MODEL` reads that alias and the assistant inherits `claude.*`. The stack used to pull two
— `qwen2.5-coder:7b` for Process Mining and Gemma 4 E4B for the assistant — until
`EMBEDDED-LLM-SCOPE.md` §7.2 measured Gemma on Process Mining as well and found it at least as good
on every count. One model means one download, one model resident, and one window and one timeout
for both (`CLAUDE_CONTEXT_WINDOW_TOKENS` from `LLAMA_CPP_CONTEXT`, the assistant inheriting
`CLAUDE_REQUEST_TIMEOUT_SECONDS`). `setup-llm.sh` / `setup-llm.ps1`, the host twins, start a
`llama-server` on the same default through `-hf`.

**`compose/local-ai.yml` is the two local models decided, and it is an overlay of overlays.** It
defines no service: it sets values on services `compose/forecasts.yml` and `compose/llama-cpp.yml`
define — the chat model (Qwen 2.5 7B Instruct, Q4_K_M, the URL pinned to a Hub revision and the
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

