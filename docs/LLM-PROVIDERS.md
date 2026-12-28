# LLM Provider Guide (Process Mining)

> Part of the [Argos suite](https://devdownin.github.io/Argos/): [Argos Portal](https://github.com/devdownin/Argos) · **Argos Explorer** · [Argos Supervisor](https://github.com/devdownin/Kex-anHarness) · [Argos Architect](https://github.com/devdownin/myarchitect) · [Argos RAG](https://github.com/devdownin/SpectraLLM) · [Argos Pocket](https://github.com/devdownin/kex-pocket)

Argos Explorer's AI-assisted auditing works with cloud **and** fully local LLMs. Pick the option that matches your constraints — everything is also editable live from the **Config** page, which includes a **Test LLM** button to verify connectivity.

**The default is Option A, OpenRouter**, which is a *hosted* endpoint: the message digests Process
Mining builds leave your machine. If that is not acceptable, Option C and Option D keep everything
on your own network, and the Config page states which of the two you are on — read off the
resolved address, not off the provider's name, so a llama.cpp server on another box counts as
remote.

## Quick reference — supported providers

| Provider (`CLAUDE_PROVIDER`) | Kind | API key env var | Default base URL | Default model | `structured-output: AUTO` | API key required |
|---|---|---|---|---|---|---|
| `OPENROUTER` *(default)* | Hosted gateway | `OPENROUTER_API_KEY` | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini` | Yes | Yes |
| `ANTHROPIC` | Direct vendor | `ANTHROPIC_API_KEY` | `https://api.anthropic.com` | `claude-3-5-sonnet-20241022` | Yes | Yes |
| `OPENAI` | Direct vendor | `OPENAI_API_KEY` | `https://api.openai.com/v1` | `gpt-4o-mini` | Yes | Yes |
| `GEMINI` | Direct vendor | `GEMINI_API_KEY` | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-flash` | Yes | Yes |
| `MISTRAL` | Direct vendor | `MISTRAL_API_KEY` | `https://api.mistral.ai/v1` | `mistral-small-latest` | Yes | Yes |
| `LLAMA_CPP` | Local server | *(optional)* | `http://localhost:8083/v1` | `qwen3.5-4b` | Yes | No |
| `OPENAI_COMPATIBLE` | Custom gateway | *(optional)* | *(none — required)* | *(none)* | No (use `ON` if supported) | No |
| `SPECTRA` | Local RAG + LLM | *(optional)* | `http://localhost:8080` | *(served by SpectraLLM)* | No | No |

> **Fastest way to switch & verify:** open **Config** (`http://localhost:8080`), pick the provider
> (base URL and default model auto-fill), paste your API key, click **Save**, then click
> **Test LLM**. When multiple vendor key environment variables exist on the same host, set
> `CLAUDE_API_KEY` explicitly — it outranks all vendor-specific fallbacks.

## Option A: OpenRouter (default — one key, many hosted models)

[OpenRouter](https://openrouter.ai) is a gateway in front of most hosted vendors, which makes it
the cheapest way to *try* several models against your own topics without opening an account with
each of them. It is also what this application ships pointed at, so the setup is one variable —
everything else is already the default:

```bash
export OPENROUTER_API_KEY='sk-or-v1-…'
```

```bash
docker run -p 127.0.0.1:8080:8080 \
  -e KAFKA_BOOTSTRAP_SERVERS=host.docker.internal:9092 \
  -e OPENROUTER_API_KEY=sk-or-v1-… \
  compagnonsdudev/kafkaexplorer:latest
```

The shipped values, for reference — nothing here needs to be written out unless you are changing it:

```yaml
claude:
  provider: OPENROUTER
  api-key: ${OPENROUTER_API_KEY:${OPENAI_API_KEY:${GEMINI_API_KEY:${MISTRAL_API_KEY:${ANTHROPIC_API_KEY:}}}}}
  base-url: https://openrouter.ai/api/v1
  model: openai/gpt-4o-mini        # OpenRouter names models vendor/model
```

Each vendor's conventional environment variable is read in fallback order
(`OPENROUTER_API_KEY` → `OPENAI_API_KEY` → `GEMINI_API_KEY` → `MISTRAL_API_KEY` →
`ANTHROPIC_API_KEY`) so a key exported under its vendor's name works out of the box, and
`CLAUDE_API_KEY` outranks all of them on a machine that exports several. Pick any slug from
[openrouter.ai/models](https://openrouter.ai/models); the default is cheap, current and supports
schemas, which makes it a starting point rather than a recommendation.

Three things worth knowing before you point it at a production cluster:

- **The key is required.** An anonymous request is a 401, so the Config page marks the field
  mandatory for this provider and Process Mining refuses up front instead of failing on the first
  analysed window.
- **Your messages go to whichever vendor serves the model.** This is a hosted gateway with a second
  hop behind it: the digests Process Mining builds leave your network, and the connection banner on
  the Config page says "remote inference" accordingly. If that is not acceptable, Option C or D.
- **Structured output depends on the model, not on OpenRouter.** Only some models — and only some
  of the upstream providers serving them — implement `response_format`. The app sends the schema
  anyway, and a model that refuses it gets one unconstrained retry — and is remembered as
  schema-less only if that retry then succeeds, *for that model alone*, so trying another one is not
  penalised by the first. The condition matters: a 400 says the request body was not understood and
  not which field of it, so a model perfectly capable of schemas can draw one over `max_tokens` or
  `temperature`, and a refusal the retry does not reproduce teaches nothing. `claude.structured-output:
  OFF` skips the probe entirely; the JSON is then recovered from the answer the way it is for
  SpectraLLM.

Requests carry OpenRouter's two attribution headers (`HTTP-Referer`, `X-Title`) naming this
project. They are sent to OpenRouter only, and they say nothing about your deployment, your
cluster or your messages.

### Where your messages are allowed to go

This is the one place in the application where "where does my data go" has an answer better than a
warning. OpenRouter can constrain routing at its own layer, so the shipped configuration asks it to:

```yaml
claude:
  openrouter-data-collection: DENY   # the default
```

`DENY` restricts routing to upstream providers that do **not** retain or train on what is sent, and
the Settings banner then states that property instead of merely warning that inference is remote.
The cost is stated where it is paid: a model served only by data-collecting providers stops being
routable, and OpenRouter reports that with the same 404 it uses for a mistyped slug — so the error
message names this setting, or an operator would spend the afternoon checking a model name that was
correct all along. Set `ALLOW` to widen the choice of models back.

Both pages that call a model say which of four cases you are in, in the same words —
`Stays on this host`, `No retention`, `Retention allowed`, `Governed by the endpoint` — because a
policy that reads differently depending on the screen is not a policy. Note what the sentence is
about: it states what **this deployment enforces**, not what a given model **declares**. Those are
different claims, and only the first is one this application can stand behind. `No retention` is
therefore never shown outside OpenRouter — on Anthropic, an arbitrary gateway or a remote llama.cpp server
the question has an answer, but it belongs to the endpoint's own terms and nothing here can impose
or observe it, so the UI says exactly that instead of guessing.

Its sibling is deliberately **off**:

```yaml
claude:
  openrouter-require-parameters: false   # the default
  openrouter-max-price-usd-per-million: 0   # no ceiling; a ceiling is refused at routing time
```

`true` routes only to providers implementing every parameter sent, which turns structured output
from something discovered by a refusal into a routing guarantee. It is opt-in for the same reason
`structured-output: AUTO` leaves an unknown gateway alone: a model whose providers lack schema
support becomes *unroutable* rather than degrading, and that arrives as "no endpoints found" — not
as the 400 or 422 the per-model fallback can act on. Turn it on when you know your model is served
with schema support.

### Picking a model without knowing its name

Pick any slug from [openrouter.ai/models](https://openrouter.ai/models) — or don't, and let the
Settings page list them. **Browse models** asks OpenRouter for the models that can actually do this
job and shows them cheapest first: it filters on text output, on schema support, and on a context
window large enough for this deployment's own prompt budget plus its answer. Each row carries the
window, the published prices per million tokens, and a projected cost per analysed window.

Three things about that list are deliberate:

- **It states what it filtered by.** A filtered view presented as "the models" is the same lie as a
  truncated list presented as complete, so the criteria are printed above the rows and a checkbox
  widens the list to models without schema support. An empty list under stated criteria is a
  different answer from a catalogue that could not be read, and the page says which one it is.
- **The projected cost is a projection.** Everywhere else in this application a money figure is
  *read* from the provider's own accounting, because no price table lives here. This one is
  published prices multiplied by the same deliberately optimistic token estimate used elsewhere, so
  it can understate — the note under the list says so, and what an analysis really cost is still
  read back afterwards.
- **It is only fetched when you open it.** Nothing is asked of the gateway to render the Settings
  page.

**Test LLM applies nothing.** It probes the model in the form — including one you have just typed
and not saved — and says `Candidate reachable…` when what it tested is not what the deployment is
running. Previously the page had to save the form before it could probe, so trying a model
repointed the live deployment and, where settings are persisted, wrote it to disk. You can now try
three models and keep none.

**Only the model is tried unsaved.** The endpoint and the key always come from the saved
configuration, and that is deliberate: this application has no authentication, so a probe that let
its caller choose the URL would let anyone use the server as an HTTP client — and, since a blank
key falls back to the configured one, send your API key wherever they liked. Changing provider or
base URL therefore still goes through **Save**, and the page says so beside the button when your
form has moved ahead of what is running.

### What each analysis cost

OpenRouter prices every response, so Process Mining shows the real figure beside the token counts —
the last window and the running session total — rather than an estimate. It is read from the
provider's own accounting: this application keeps no price table, so a model that reports no cost
(the OpenAI API, llama.cpp, SpectraLLM) shows none rather than a zero, and a session containing one
unpriced call reports no total at all instead of one that understates the bill.

Two breakdowns travel beside it, both measurements rather than promises. **Cached prompt tokens**
say whether the provider served part of your prompt from its cache. **Reasoning tokens** say how
much of the answer the model spent deliberating before writing anything — already counted inside
the output tokens, so it explains a bill rather than adding to it. That one is worth watching on a
reasoning model: it is the number that shows `claude.max-tokens` being eaten by deliberation
*before* a run fails with a truncated answer, which is the failure this application otherwise only
reports after the fact. Both are shown only when non-zero, and a provider that reports neither
shows neither — an absent figure is never rendered as a zero.

### What the Test button can tell you here

On every other provider, **Test LLM** proves that something answered — which is worth knowing, and
is not the question you have when Process Mining misbehaves. That one is whether the slug you typed
can do this job, and OpenRouter is the only provider here that publishes the answer, so on it the
button says four more things about the model actually configured:

- **Whether it emits text at all.** An embeddings, rerank or speech model cannot answer a Process
  Mining prompt, and the gateway reports that with the same 404 it uses for a mistyped slug — so
  without this you would spend the afternoon checking a model name that was right.
- **What its schema support really is**, in three grades rather than two. `response_format` and
  `structured_outputs` are listed separately, and the interesting case is a model that has the
  first and not the second: it *accepts* the schema field and then ignores it. Nothing fails, so
  the per-model fallback described above never fires, and the JSON comes back as prose to be
  recovered. That is a guarantee that silently is not one, which is why it is named on screen
  rather than left to be discovered.
- **Whether the prompt budget fits its context window.** `process-mining.prompt-char-budget` is
  compared against the published `context_length`, plus `claude.max-tokens` — the answer is
  generated into the same window. Read it as a **floor**: the estimate is deliberately optimistic,
  so a budget it passes may still not fit, while one it rejects certainly does not.
- **Whether reasoning can be turned off.** On a model where it cannot, part of every answer's token
  budget goes to deliberation by construction — the cause of a truncated answer, visible here
  before a run fails rather than after.

Two things it deliberately does not do. It is asked **only when you press the button**, never on an
analysis, and only against OpenRouter's own host — pointing the provider at a corporate proxy
withholds the lookup rather than posting a vendor-specific path at it. And a lookup that fails says
so: "we asked and the answer is no" and "we could not ask" are different answers, and only the
first should change what you do next.

### When the failure is not the gateway's, and not yours

One model on OpenRouter is served by several upstream providers; the choice is made per call, it is
not announced, and it varies. When one of them fails, its answer comes back under OpenRouter's own
status — so a 400 can describe something that happened somewhere else entirely, on a request that
was fine. Observed here on `liquid/lfm-2.5-2.6b:free`: the byte-identical body failed through one
provider and succeeded through another minutes later.

The error therefore names the provider it was relayed from and says another attempt may route
elsewhere, rather than telling you to go and audit a request body that is correct. A model served
by a single provider is the one worth replacing. The half of this you cannot see is the more
important one: such a refusal is **not remembered against the model**, where a schema refusal the
endpoint itself issues still is — one provider's bad afternoon must not leave every later analysis
running with unconstrained decoding and nothing on screen saying why.

## Option B: Anthropic Claude (direct)

Create a key at https://console.anthropic.com/ and set:

```bash
CLAUDE_PROVIDER=ANTHROPIC
ANTHROPIC_API_KEY=sk-ant-…
CLAUDE_MODEL=claude-3-5-sonnet-20241022
```

```bash
docker run -p 127.0.0.1:8080:8080 \
  -e KAFKA_BOOTSTRAP_SERVERS=host.docker.internal:9092 \
  -e CLAUDE_PROVIDER=ANTHROPIC \
  -e ANTHROPIC_API_KEY=sk-ant-… \
  -e CLAUDE_MODEL=claude-3-5-sonnet-20241022 \
  compagnonsdudev/kafkaexplorer:latest
```

The base URL fills itself in (`https://api.anthropic.com`) when you switch provider and have not
set one.

## Option B2: OpenAI (direct)

Create a key at https://platform.openai.com/api-keys and set:

```bash
CLAUDE_PROVIDER=OPENAI
OPENAI_API_KEY=sk-…
CLAUDE_BASE_URL=https://api.openai.com/v1
CLAUDE_MODEL=gpt-4o-mini
```

```bash
docker run -p 127.0.0.1:8080:8080 \
  -e KAFKA_BOOTSTRAP_SERVERS=host.docker.internal:9092 \
  -e CLAUDE_PROVIDER=OPENAI \
  -e OPENAI_API_KEY=sk-… \
  -e CLAUDE_BASE_URL=https://api.openai.com/v1 \
  -e CLAUDE_MODEL=gpt-4o-mini \
  compagnonsdudev/kafkaexplorer:latest
```

Structured output (`response_format: json_schema`) is enabled under `AUTO`, and the API key is
required. When you switch to **OpenAI** in the Config page, the base URL and default model fill
themselves in.

## Option B3: Google Gemini (direct)

Create a key at https://aistudio.google.com/apikey and set:

```bash
CLAUDE_PROVIDER=GEMINI
GEMINI_API_KEY=AIza…
CLAUDE_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
CLAUDE_MODEL=gemini-2.5-flash
```

```bash
docker run -p 127.0.0.1:8080:8080 \
  -e KAFKA_BOOTSTRAP_SERVERS=host.docker.internal:9092 \
  -e CLAUDE_PROVIDER=GEMINI \
  -e GEMINI_API_KEY=AIza… \
  -e CLAUDE_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai \
  -e CLAUDE_MODEL=gemini-2.5-flash \
  compagnonsdudev/kafkaexplorer:latest
```

Argos Explorer calls Google Gemini's official OpenAI-compatible endpoint
(`https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`, without appending
`/v1`), with structured output enabled under `AUTO` and `GEMINI_API_KEY` required. When you switch
to **Google Gemini** in the Config page, the base URL and default model fill themselves in.

## Option B4: Mistral AI (direct)

Create a key at https://console.mistral.ai/api-keys and set:

```bash
CLAUDE_PROVIDER=MISTRAL
MISTRAL_API_KEY=…
CLAUDE_BASE_URL=https://api.mistral.ai/v1
CLAUDE_MODEL=mistral-small-latest
```

```bash
docker run -p 127.0.0.1:8080:8080 \
  -e KAFKA_BOOTSTRAP_SERVERS=host.docker.internal:9092 \
  -e CLAUDE_PROVIDER=MISTRAL \
  -e MISTRAL_API_KEY=… \
  -e CLAUDE_BASE_URL=https://api.mistral.ai/v1 \
  -e CLAUDE_MODEL=mistral-small-latest \
  compagnonsdudev/kafkaexplorer:latest
```

Structured output (`response_format: json_schema`) is enabled under `AUTO`, and `MISTRAL_API_KEY` is
required. When you switch to **Mistral AI** in the Config page, the base URL and default model fill
themselves in.

### Dedicated model for the SQL Assistant

By default the Flink SQL Assistant reuses `claude.*`. To point it at a different model or provider
(for example `GEMINI` or `MISTRAL` while Process Mining uses `ANTHROPIC` or `OPENAI`), override
`EXPLORER_ASSISTANT_PROVIDER` / `EXPLORER_ASSISTANT_MODEL` (remember that switching to a different
endpoint drops the inherited `claude.api-key` by design for security, so configure the provider on
the same endpoint or set `claude.api-key` for that host).

## Option C: Open Source / Local (llama.cpp, vLLM, LM Studio)

This is the option that keeps every byte on your machine, and the one to pick if the hosted
default is not acceptable. Note the two settings that have to move together — see the window
section just below, which is the trap this option carries.

1. Run your model on a llama.cpp server — not on its default port, 8080, which is this
   application's (`./setup-llm.sh` does this step and the next for you):
```bash
llama-server -hf ggml-org/Qwen3.5-4B-GGUF:Q4_K_M --alias qwen3.5-4b --port 8083 -c 16384 --parallel 1 --reasoning off
```
2. Update `src/main/resources/application.yml`:
```yaml
claude:
  provider: LLAMA_CPP                 # OPENAI_COMPATIBLE for vLLM, LM Studio or a gateway
  base-url: http://localhost:8083/v1
  model: qwen3.5-4b                   # the --alias the server answers under
```

**Name the provider you are actually running.** Both values speak the same OpenAI dialect and reach
the same client, so it is tempting to read them as interchangeable — they are not, and the
difference lands on the setting a small model needs most. `claude.structured-output` defaults to
`AUTO`, which sends a JSON Schema where support is known — `ANTHROPIC`, `LLAMA_CPP`, `OPENROUTER` — and
deliberately leaves `OPENAI_COMPATIBLE` alone, since some gateways answer 400 to a `response_format`
they do not implement (see the paragraph under Option A). Writing `OPENAI_COMPATIBLE` in front of a
llama.cpp server therefore turns constrained decoding off, silently, on exactly the class of model that is
most likely to wrap its JSON in prose. Use `OPENAI_COMPATIBLE` for vLLM, LM Studio or anything else
whose schema support you have not established — and `claude.structured-output: ON` once you have.

A one-command stack with llama.cpp pre-wired is available:
```bash
docker compose -f docker-compose.yml -f compose/llama-cpp.yml up -d
```

Going further on this option — which engine, which model at which quantisation, how small models
behave on constrained JSON, and how to tell that a prompt was silently truncated — is covered in
the [open-source LLM guide](LLM_OPEN_SOURCE_GUIDE.md) *(en français)*.

### The prompt has to fit the model's window

This is the one setting a local deployment gets wrong silently, and the reason it is a *local*
problem is that the shipped budget is sized for the shipped provider: a hosted model has room for
it, so moving to Option C is exactly the moment the two numbers stop agreeing. A local server gives the
model the window it was started with (llama-server: `-c`, **divided across its `--parallel`
slots**); the app's OpenAI-compatible request carries `model`, `messages`, `max_tokens`,
`temperature` and `stream` — nothing that could change that window; and
`process-mining.prompt-char-budget` is 120 000 characters, about 30 000 tokens. What does not fit
is refused or cut down to what fits, depending on the server and its settings — and where it is
cut, the analysis reasons on a fraction of what it was given, and nothing says which fraction.

Set both halves together — the bundled stack does:

```bash
LLAMA_CPP_CONTEXT=16384              # llama-server's -c, for LLAMA_CPP_PARALLEL=1 slot
PROCESS_MINING_PROMPT_CHAR_BUDGET=16000   # ~4k tokens, leaving the rest of the window for the answer
```

Raising one without the other buys nothing, or stops fitting again. A wider window costs KV cache —
roughly 2 GB for a 7B model at 16k. The same arithmetic applies to vLLM (`--max-model-len`) and
to LM Studio's context slider.

## Option D: SpectraLLM (local, private, domain-tuned)
Audit Kafka exchanges with a self-hosted [SpectraLLM](https://github.com/devdownin/SpectraLLM)
instance — a fully local RAG + fine-tuning platform. Argos Explorer calls SpectraLLM's
`POST /api/query` endpoint; no API key leaves your network.
```yaml
claude:
  provider: SPECTRA
  base-url: http://localhost:8080  # SpectraLLM API (e.g. http://spectra-api:8080 in Docker)
  use-rag: false                   # true = also retrieve from SpectraLLM's ingested corpus
  collection: ""                   # optional: a specific SpectraLLM collection to retrieve from
```
The `model` field is ignored — SpectraLLM serves whichever model it is configured to run.
Set `use-rag: true` to enrich the audit with SpectraLLM's document corpus; leave it `false`
to ground the analysis solely on the sampled Kafka messages.

When RAG is enabled, the Process Mining results show an **Evidence — cited sources** panel:
the corpus passages SpectraLLM grounded the audit on (with source file and relevance score),
turning each verdict into something verifiable.

**Combined stack, nothing built** — Kafka (with demo topics) + Argos Explorer + a full local
SpectraLLM instance, all from the images both projects publish under `compagnonsdudev`. No
SpectraLLM checkout, no Maven, no npm. It does need **this** repository, whose demo seeder and
three service entrypoints the stack mounts:

```bash
docker compose -f compose/spectra-hub.yml pull
docker compose -f compose/spectra-hub.yml up -d
```

Explorer UI → http://localhost:8080 · SpectraLLM UI → http://localhost:8088 · SpectraLLM API →
http://localhost:8089. The first boot downloads ~4.8 GB of model weights in the background and
**nothing waits for it**, so both interfaces answer in seconds and Process Mining starts working
once the weights land. Plan for ~16 GB of RAM.

Four overlays sit beside it, each layered onto that file:

| Overlay | What it changes |
|---|---|
| [`…gpu.yml`](../compose/spectra-hub.gpu.yml) | Both llama.cpp servers on CUDA — minutes per analysis become seconds. |
| [`…limits.yml`](../compose/spectra-hub.limits.yml) | Memory limits on the seven long-running services. The four it leaves out are one-shots that exit. |
| [`…ingest.yml`](../compose/spectra-hub.ingest.yml) | SpectraLLM indexes the topics themselves, so the corpus answers questions about what is *in* your messages — and `CLAUDE_USE_RAG=true` lets the audits read it. |
| [`…mcp.yml`](../compose/spectra-hub.mcp.yml) | SpectraLLM's read-only MCP server on `http://localhost:8089/mcp` (`spectra_*` tools), behind `SPECTRA_API_KEY`. Needs SpectraLLM 0.10.0 or later (the default pin carries it); Spectra's own UI answers 401 while it is on. |

**A 3B chat model instead of the 7B** — ~2 GB of weights rather than 4.7, half the memory and an
answer in a fraction of the time — used to be a fourth overlay and is now four lines of `.env`.
That is all it ever was: every value it set already had an interpolated default in the stack
file, so the overlay expressed nothing a variable could not. The four have to be set together.

```dotenv
LLM_CHAT_MODEL_NAME=qwen2.5-3b-instruct
LLM_CHAT_MODEL_FILE=Qwen2.5-3B-Instruct-Q4_K_M.gguf
SPECTRA_CHAT_MODEL_URL=https://huggingface.co/bartowski/Qwen2.5-3B-Instruct-GGUF/resolve/main/Qwen2.5-3B-Instruct-Q4_K_M.gguf
SPECTRA_AUTO_INSTALL_MODELS=false
```

**Do not set `SPECTRA_API_KEY` on that stack**: SpectraLLM's filter reads `X-API-Key` while this
application sends `Authorization: Bearer`, so a key there leaves everything looking healthy while
every Process Mining call answers 401. Neither application authenticates — keep the ports on the
loopback (`BIND_ADDR`, the default) or put something authenticating in front.

**There used to be a second, developer variant** (`docker-compose-spectra.yml`) that built the
Explorer from source and `include:`d SpectraLLM's own compose from a checkout beside this
repository. It is gone. Running it required that checkout on disk, a Maven build and an npm
build, and it was the only file in the tree whose syntax CI could not check without fabricating
a stub of somebody else's project — while the stack above is the one CI actually boots end to
end. If you are developing SpectraLLM itself, point the pins at the image you just built rather
than at a second stack: `SPECTRA_IMAGE_TAG` and `EXPLORER_IMAGE_TAG` are already how every image
here is chosen.

## The SQL & metric assistant (a second consumer of the model)

Process Mining is not the only thing that can call the model configured above. The editor's ask bar,
its **Suggest a fix** button and the Metrics editor's **Describe the metric** box go through the
SQL & metric assistant (`explorer.assistant.*`). It is **off by default**, because the default
provider is hosted and the assistant would otherwise send table and column names to a third party
nobody chose. It never sends a message value, and it never runs or saves what it proposes.

| Setting | Default | Meaning |
|---|---|---|
| `explorer.assistant.enabled` (`EXPLORER_ASSISTANT_ENABLED`) | `false` | On in `compose/llama-cpp.yml` and in `./demo.sh` |
| `provider`, `base-url`, `model` (`EXPLORER_ASSISTANT_*`) | blank | Blank inherits `claude.*`. Naming another endpoint **drops the `claude.*` key**: a key never follows a different host |
| `request-timeout-seconds` | 0 | 0 inherits `claude.request-timeout-seconds`: one budget for every call. Terminal — a slow model is not retried |
| `prompt-char-budget` | 12 000 | About 3 000 tokens, capped by `claude.context-window-tokens` when the window is declared |

**One window for both consumers.** `claude.context-window-tokens` (`CLAUDE_CONTEXT_WINDOW_TOKENS`, 0 = not declared) is the serving endpoint's context window. Declared, it caps Process Mining's and the assistant's prompt budgets at `(window − max-tokens) × 3` characters, so neither can outgrow what the server will read. `compose/llama-cpp.yml` passes `LLAMA_CPP_CONTEXT` into it, so the server's window and the application's ceiling come from one variable. Settings shows the declared window, the ceiling, and what the assistant really calls, with a **Test the assistant model** button beside the existing **Test LLM**.

**Which model.** `EMBEDDED-LLM-SCOPE.md` §7.1 measured four local models on 50 questions, running
every accepted statement against the seeder's data, on four CPU cores with no GPU:

| Model (Q4_K_M) | Correct | Accepted but wrong | p95 | Peak memory |
|---|---|---|---|---|
| **Gemma 4 E4B** (`gemma4:e4b`) | 96 % | 4 % | 40 s | 8.7 GB |
| Qwen3-4B-Instruct-2507 | 94 % | 2 % | 37 s | 6.4 GB |
| Gemma 4 E2B | 88 % | 4 % | 36 s | 5.1 GB |

**One model for both consumers.** Measured on Process Mining's seeded pipeline too (§7.2), Gemma 4
E4B did at least as well as the previous `qwen2.5-coder:7b` on every count (format, pipeline,
planted facts found, anomalies), which is why `compose/llama-cpp.yml` serves one model, the Q4_K_M GGUF named by
`LLAMA_CPP_MODEL_FILE` / `LLAMA_CPP_MODEL_URL` (Gemma 4 E4B until 2026-12-25, Qwen3.5-4B since: see the next section), for Process Mining and the assistant alike — one download, one window, one
timeout. `qwen2.5-coder:7b` was the weakest on the assistant's questions (68 %, v1 prompt). Use the E2B GGUF on a small machine. The latency is the one thing that depends on your hardware: measure it with
`bin/llm-eval.sh`, which runs the assistant's 50 cases and Process Mining's seeded pipeline against whichever models you name and prints one line per model.

## Recommended Lightweight Models
*Reviewed 2026-12-25. All of these are Apache 2.0.*

**By default, on a CPU** (16 GB of RAM, no GPU): **Qwen3.5-4B** (Q4_K_M, ~3 GB), one model for the
Explorer and for the Argos Supervisor agent. It is the default of `compose/llama-cpp.yml`, `compose/local-ai.yml`, `setup-llm.sh` / `setup-llm.ps1` and the agent's
`ollama` profile.

**What is measured here and what is not.** Qwen3.5-4B has not been through this repository's evals yet.
It is chosen for tool calling, which the agent depends on, on publisher scores: TAU2 79.9 for
[Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) against 42.2 for
[Gemma 4 E4B](https://huggingface.co/google/gemma-4-E4B-it). The two publishers did not necessarily run
TAU2 the same way, and Qwen's model thinks by default where these stacks turn thinking off. For the
Explorer alone, Gemma 4 E4B stays the model measured best (table above): `.env.example` has the three
values that bring it back.

```bash
llama-server -hf ggml-org/Qwen3.5-4B-GGUF:Q4_K_M --alias qwen3.5-4b --port 8083 \
  -c 32768 --parallel 1 --reasoning off
```

This window is 32 768 because an agent sends every tool schema with each call; 16 384, the stacks' default,
is enough for the Explorer alone. Measure on the machine that will serve:
`MODELS="ggml-org/Qwen3.5-4B-GGUF:Q4_K_M" bin/llm-eval.sh`. That covers the Explorer; the agent's side is
in Argos Supervisor (`docs/CONFIGURATION.md`).

**Option: a GPU with 8 GB.** Qwen3.5-9B (Q4_K_M, 5.68 GB) can then serve both. The 9B scores 66.1 on
BFCL-V4 against 50.3 for the 4B. That it fits in 8 GB with this window is an estimate, not a run: out of
memory, lower `-c`, then go back to the 4B.

```bash
# needs a llama-server built for your GPU
llama-server -hf unsloth/Qwen3.5-9B-GGUF:Q4_K_M --alias qwen3.5-9b --port 8083 \
  -c 32768 --parallel 1 --n-gpu-layers 99 --reasoning off
```

Whatever the size, check the two numbers above against each other: a 3B model with a 4k window
sees less of your messages than a 7B with 16k, and neither of them says so.

## When the model answers nothing

A small reasoning model can spend its whole output allowance deliberating and never reach the
answer. What comes back is a 200, a well-formed body and no content at all — a shape that reads
like a broken endpoint and is not one. Measured on a free slug this application was run against:
3 562 of 7 089 output tokens went on reasoning in the runs that *succeeded*.

Both halves of the Process Mining pipeline now say which case it is rather than reporting the
symptom:

| What you see | What it means | What to change |
|---|---|---|
| *stopped at its output limit after N output token(s), M of them spent reasoning* | The provider stated the cap was hit (`finish_reason: length`). | Raise `CLAUDE_MAX_TOKENS`, or pick a model that does not think before answering. |
| *generated N output token(s) but no answer, and did not say why it stopped* | Same symptom, no confirmation from the provider — so it is reported as the counts it is, not paraphrased into a verdict. | Usually the same fix; the reasoning-token figure beside each run says how close you are. |
| *spent its whole output budget reasoning and never reached an answer* | The answer opened a `<think>` block and stopped inside it. | As above. |
| *carried no message content* | None of the above could be established from the body. | Check the endpoint and the model, as before. |

The **profiling** step reports its failures the same way, and that distinction is worth knowing
before you go looking at Kafka: a profiling run that *did not happen* (no key, unreachable
endpoint, unreadable answer) is now reported as a failure naming its cause, where it used to come
back as "no topics profiled" — the same answer as a genuine run over topics that hold no messages,
and the two send you to opposite places.


## Offline Qwen3.5 package

The `ghcr.io/devdownin/kex-llm-qwen35` image bundles Qwen3.5-4B (Q4_K_M), with model weights pinned by Hub revision and SHA-256. It carries the default model; `ghcr.io/devdownin/kex-llm` carries Gemma 4 E4B. To select the package, add the Qwen overlay after the local LLM stack:

```sh
docker compose -f docker-compose.yml -f compose/llama-cpp.yml -f compose/llama-cpp-qwen35-offline.yml up -d
```

The image can also be built locally from the repository root; its first build downloads the pinned model. GitHub Actions validates the image offline on pull requests and publishes it to GHCR on version tags or a manual workflow dispatch. The interactive `demo-menu.sh` and `demo-menu.cmd` offer Qwen beside Gemma and OpenRouter; the direct launcher switches are `./demo.sh --prebuilt --qwen35-llm` and `demo.cmd -Prebuilt -Qwen35Llm`.
