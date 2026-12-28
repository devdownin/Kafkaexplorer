# Guided forecasts

> Part of the [Argos suite](https://devdownin.github.io/Argos/): [Argos Portal](https://github.com/devdownin/Argos) · **Argos Explorer** · [Argos Supervisor](https://github.com/devdownin/Kex-anHarness) · [Argos Architect](https://github.com/devdownin/myarchitect) · [Argos RAG](https://github.com/devdownin/SpectraLLM) · [Argos Pocket](https://github.com/devdownin/kex-pocket)

The Metrics page's **Metrics Forecast** panel offers preparation diagnostics, candidate metrics,
a configuration assistant, history progress and a forecast summary. The pilot and read-only MCP
tools are enabled by default, with an empty approved catalogue. No forecast runs until sources,
durable history and TimesFM are explicitly configured.

## Dashboard investigation and saved views (UI/UX roadmap)

The Dashboard already provides topic search, activity sparklines, refresh controls and `Ctrl+K` navigation. The UI/UX enhancements under review are delivered separately:

- [PR #604](https://github.com/devdownin/Kafkaexplorer/pull/604): diagnostic overview of broker reachability, empty topics and dead-letter topics, with investigation links and remembered table page size.
- [PR #605](https://github.com/devdownin/Kafkaexplorer/pull/605): save and restore a local topic-filter view (search text, empty/dead-letter/internal-topic visibility).
- [PR #606](https://github.com/devdownin/Kafkaexplorer/pull/606): recently opened topics in the `Ctrl+K` palette.

These changes are **proposed, not guaranteed to be present in a published image** until their PRs are merged and a new image is released. Saved views and recent topics use browser-local storage, not server-side profiles. They do not change TimesFM configuration or forecast calculation.

## Companion agent: Argos Supervisor

[Argos Supervisor](https://github.com/devdownin/Kex-anHarness), formerly Kex, reads
Argos Explorer’s forecast tools through MCP. See its [forecast guide](https://github.com/devdownin/Kex-anHarness/blob/main/docs/TIMESFM.md)
for the agent’s Forecasts page and MCP diagnostics. Its published image keeps its former name,
[`compagnonsdudev/kex-agent-ai`](https://hub.docker.com/r/compagnonsdudev/kex-agent-ai).

## Start the complete local stack

From a repository checkout with Docker Compose v2 and OpenSSL installed:

```sh
bin/forecast-stack.sh
```

This builds Argos Explorer and the pinned CPU TimesFM adapter, starts the bundled Kafka broker and
PostgreSQL, and generates random database, inference and MCP credentials in a private local file.
Existing credentials and configuration are retained on subsequent runs. After the stack starts,
the script restarts Argos Explorer so changes to the mounted approval file take effect. The default TimesFM
allocation is 4 CPUs and 8 GiB RAM; the first startup downloads the pinned checkpoint and verifies
its SHA-256. The one-shot prefetch service has outbound access; the model worker runs on an
internal network. PostgreSQL and TimesFM have no host ports. Named volumes retain Kafka data,
PostgreSQL observations/results and model weights. `docker compose down -v` removes those volumes.

The web UI is at http://localhost:8080 by default. This is a local development stack: MCP uses an
explicit cleartext exception and a random bearer credential; review TLS and existing topic/group
scope policy for shared deployments. The local forecast environment allowlist starts at `local`.

```sh
# Generate configuration directories and secrets without starting containers:
bin/forecast-stack.sh --prepare-only
# Inspect health and logs without displaying interpolated secrets:
docker compose --env-file .forecast-stack/.env -f docker-compose.yml -f compose/forecasts.yml ps
docker compose --env-file .forecast-stack/.env -f docker-compose.yml -f compose/forecasts.yml logs timesfm forecast-postgres
```

The tracked `.env.example` documents overlay settings. The bootstrap script uses the generated
private environment file rather than overwriting an existing repository environment file.
The stack enables history from the first start and records every metric eligible for a forecast,
so the context of a forecast decided later is already filling. It also enables runtime approval:
the assistant starts a forecast without a file or a restart (`FORECAST_RUNTIME_APPROVAL=false`
keeps the export-only path). Database and model readiness alone do not make a metric forecastable.

### Without access to the Hugging Face Hub

`bin/forecast-stack.sh` downloads the two model checkpoints at first start. For a host that must
start with no route to the Hub, use the image that carries them:

```bash
bin/forecast-stack.sh --offline
```

It generates the credentials once, pulls the image and starts the stack. By hand, the same thing is
`bin/forecast-stack.sh --prepare-only` and then
`docker compose --env-file .forecast-stack/.env -f docker-compose.yml -f compose/forecasts.yml -f compose/forecast-offline.yml up -d`
— **all three files, and the credentials file**: the overlay only retargets what `compose/forecasts.yml`
defines, and without either of them the Explorer starts with no inference and the panel reads
"The forecast stack is not running".

Pulling the images is then the only network use (`docker save` / `docker load` carries them to a
host with no registry access). It also scores Timestral-28M beside TimesFM by default. **Timestral's
licence is not open source:** it excludes companies above USD 20 M monthly revenue; read
[`services/timesfm/licenses/NOTICE.md`](../services/timesfm/licenses/NOTICE.md) before using it.

## Windows: one-command Docker Compose startup

From a Windows Command Prompt or PowerShell in the repository root, with Docker Desktop
running (Compose v2):

```bat
run.bat
run.bat ps
run.bat logs explorer timesfm forecast-postgres
run.bat config
run.bat down
```

`run.bat` invokes the bundled `run.ps1` in a single PowerShell process; it does not
change system execution policy and requires no Git Bash or OpenSSL. It starts the same
`docker-compose.yml` + `compose/forecasts.yml` stack as `bin/forecast-stack.sh`,
including PostgreSQL history, the authenticated TimesFM CPU service, runtime approvals
and the Kafka demo broker. The first start builds the Explorer and TimesFM images,
downloads the pinned checkpoint and waits on Compose's PostgreSQL/TimesFM health
dependencies. On success the UI is at http://localhost:8080 (or `EXPLORER_PORT`).

On first use the launcher creates `.forecast-stack/.env` with random persistent
`FORECAST_POSTGRES_PASSWORD`, `TIMESFM_TOKEN`, and `EXPLORER_MCP_AUTH_TOKEN`
values and creates `.forecast-stack/config/forecasts.yml` if missing. Neither file
is overwritten on subsequent starts. Existing process environment variables take
precedence over the root `.env`, then the generated private file, then built-in
defaults. The launcher explicitly defaults `BIND_ADDR=127.0.0.1`,
`EXPLORER_PORT=8080`, `KAFKA_PORT=9092`,
`FORECAST_ENVIRONMENTS=local`, `FORECAST_CLUSTER_ID=local`,
`FORECAST_COLLECTOR_ID=kafkaexplorer`, `FORECAST_RUNTIME_APPROVAL=true`,
`TIMESFM_THREADS=4`, `TIMESFM_CPUS=4.0`,
`TIMESFM_MEM_LIMIT=8g`, `TIMESFM_TIMEOUT=35s` and
`TIMESTRAL_SHADOW_ENABLED=false`, along with the remaining Compose inputs.
See `.env.example` to override any value. Timestral is deliberately **not**
enabled automatically because of its separate model licence.

`run.bat config` validates the merged Compose files without starting containers;
`run.bat down` preserves downloaded models and forecast history volumes. A
healthy container does not imply that every metric already has enough historical
samples to produce a prediction. The Metrics page reports per-metric readiness.

## Configure and approve

1. Open **Metrics Forecast** and read the preparation checklist. When durable history and TimesFM are
   both off, it says so once — the stack is not running, start `bin/forecast-stack.sh` — with the
   individual checks folded underneath, since every other line then fails as a consequence. **Test PostgreSQL and TimesFM**
   runs bounded connection/readiness probes, cached for 30 seconds. It does not create database
   tables or run inference. Disabled dependencies are reported as configuration requirements.
   MCP tool availability comes from the server's actual published catalogue; agent connectivity
   must be verified from the agent itself.
2. Choose **Configure a forecast**, or **Prepare a forecast** on a metric card: both open the same
   assistant on the Metrics page. **Both are offered only when a forecasting model is configured**
   (`explorer.forecasting.inference.enabled`, TimesFM) and the pilot is on; without one the page
   offers neither and the panel says so. Timestral is not an alternative — it is the shadow scored
   beside TimesFM and exists only under the same switch. The candidate catalogue shows metadata eligibility and history
   enrollment separately. Unknown units, raw SQL scope, labelled values, non-scalar types, managed
   jobs and collection errors block the assistant. Correct the metric before proceeding. Every
   supported template fixes its unit: latencies are `milliseconds`, a cluster count `topics` or
   `brokers`, a count delta `records`, `ratio` or `percent` by its operation; a `unit` template
   parameter fills it only where the template leaves it open. SQL,
   DDL and credentials are not returned by this catalogue. The first 100 metrics are listed in
   deterministic ID order; truncation is explicit.
3. The second step asks for the environment and **all** source topics/groups, edited as removable
   chips (topics are suggested from the cluster catalogue; a name outside it is still accepted).
   Structured suggestions are not a SQL dependency analysis. Everything with a sound default is
   folded under **Advanced**, which opens by itself when one of its fields is invalid: the sampling
   interval (30 s to 15 min, suggested as the smallest that holds two collections of the metric),
   the repeating cycle (none, hourly, or daily where the interval fits it in 2 to 512 samples), the
   horizon — shown as a duration — the optional threshold, and the history cluster/collector
   identities prefilled from the running collector. Unit and series identity must match the actual
   collector; units are read-only and stale metric definitions are rejected. Counters use rates per
   second; optional thresholds use forecast output units.
4. Tick the source attestation, then choose **Start forecasting** — or **Validate and export** where
   runtime approval is off; the attestation is the confirmation, with no second dialog. Both run
   the same server validation: source completeness for known template resources, bounded
   horizons/cadences, history retention, configured series budgets and existing collection
   identities. The series requires one full quality block (120 realised points and six horizons,
   whichever is more) before approval, and its season comes from the chosen cycle, so
   `SEASONAL_NAIVE` is a distinct baseline. A started series is kept in PostgreSQL and scheduled at
   the next cycle; **Stop forecasting this series** in the panel withdraws it.
5. **Export YAML instead** (or the only path, when runtime approval is off) lists the next steps in
   order and offers **Copy configuration** beside the download. Save the file as
   `.forecast-stack/config/forecasts.yml`, review its merge with your deployment, then rerun
   `bin/forecast-stack.sh`. For an existing non-Docker deployment, merge the file into the
   application's external Spring configuration and restart. The YAML preserves existing approvals,
   enrollment, interval, retention and series budget, and includes no database credentials or
   inference token; export changes no running configuration. Configure PostgreSQL credentials and
   inference separately using the [history runbook](notes/timesfm-history.md). Review MCP
   environment, topic and group scope policies; neither path broadens them.

## Wait for a usable result

Each metric card with a forecast says where it stands instead of offering to prepare another:
collecting history (with the points counted and an estimate of the first forecast), observing
(quality points realised against the block, and when approval could follow if that block passes),
ready to approve, approved, degraded, or what blocks it. The estimates come from the sampling
interval and are worded as estimates.

A first forecast needs 128 points, or one whole cycle when the chosen cycle is longer; the context
then grows to 512 as history accumulates, and the forecast uses what exists rather than waiting
for all of it. Activation is unaffected: it still waits for a judged quality block. The panel shows
the selected series as one timeline — history, forecast, quality, approval — with the step in
progress marked, what it waits for and an estimate; **History window and sources** keeps observed
points against 512, missing/imputed points, preparation state and rejection reason; irregular, stale, scope-changed, invalid or reset data can keep it
inadmissible.
Database failure shows unknown progress rather than a zero-valued measurement. The next cycle is
a scheduler estimate, not a promised first-result date: a rotating bounded queue and shared lease
can defer a series. Progress reads are restricted to declared series and never request inference.

The summary leads with trend, horizon, predicted threshold breach and realised quality. Trend is
last predicted Q50 minus the last measured value. Breaches use an explicit operator threshold and
a conservative Q10/Q90 bound; unavailable, unconfigured and unevaluated policies are distinct.
A breach from another result is not presented for the displayed forecast. Sources, history window
and baseline comparisons remain available in expandable details; the raw persisted result is a
**Copy raw result (JSON)** button rather than a page of JSON.

New predictions start in SHADOW, labelled **Observing** on the page (**Approved** for ACTIVE; the
pilot's term is the badge's tooltip). Approval still requires separate operator confirmation,
measured realised quality and all baseline comparisons, and the page states what still blocks it
before the button is pressed. Forecasts send no alerts. Nominal quantiles
are not guaranteed confidence. See the [pilot runbook](notes/timesfm-pilot.md) for quality gates,
source authorization, persistence and failover behavior.

## Alerting on a predicted threshold

The Metrics page reads each forecast against its metric's own warning and critical thresholds and
says so on the card ("Warning expected in ~12 min"), but it sends nothing: a predicted threshold is a
reading of the forecast, not an alert. The same reading is published for Prometheus, so an operator can
alert on it in Alertmanager:

```promql
# A critical threshold the median forecast reaches within half an hour
explorer_forecast_threshold_eta_seconds{level="critical", likelihood="expected"} < 1800
```

`explorer_forecast_threshold_eta_seconds{metric_id, level, likelihood}` is the number of seconds until the
first predicted point at or past the threshold; `level` is `warning` or `critical`, `likelihood` is
`expected` (the median reaches it) or `possible` (only the edge of the 80 % band does). A series exists
only while a threshold is predicted within the horizon, and a counter's rate forecast is never compared
with its thresholds. It is recomputed after each forecast-pilot cycle, so a threshold edited on a metric
shows at the next cycle. The value floors at zero and a forecast that stops being refreshed keeps saying
zero: pair the rule with `explorer_metric_last_success_timestamp_seconds`, as the card's own alert rule
does. The reading is `ForecastThresholdReach`, the server twin of the page's `forecastBreach.ts`.

## From the Metrics page

- **Forecast all eligible** creates the missing forecasts in one confirmed batch, one after the other, and
  names each metric that was not started with the server's reason (the last series slot taken, for example).
- **Try a threshold**, in the forecast panel, draws a value and says when this forecast would reach it — on
  the median, or on the edge of the 80 % band — without saving anything.
- A card says how far a new forecast moved its predicted threshold ("4 min sooner than the previous forecast").
- **Notify me** raises a browser notification when a forecast newly predicts a threshold, while the page is
  open. It is local to that browser; for alerts that reach people, use the Prometheus series above.

## Operator API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/forecasts/preparation` | Configuration and actual MCP catalogue checks; no remote probe |
| `POST /api/forecasts/preparation/probe` | Cached bounded PostgreSQL connection and TimesFM health probes |
| `GET /api/forecasts/candidates` | Bounded metadata catalogue without SQL/DDL/secrets, and the forecasting models (primary and shadow: checkpoint, revision, adapter, on/off) |
| `POST /api/forecasts/configuration` | Validate confirmed declaration and export YAML; no runtime mutation |
| `POST /api/forecasts/series` | Same validation, then approve at runtime (`runtime-approval` on; 409 names why not) |
| `DELETE /api/forecasts/series/{seriesId}` | Withdraw a series approved at runtime; configured series refuse with 409 |
| `GET /api/forecasts/{seriesId}/progress` | Fresh bounded history preparation for an approved source |

These endpoints use the application's existing operator REST boundary. No setup, enrollment,
configuration write or inference-on-read MCP tool has been added; runtime approval is a REST
gesture of the operator, off unless the deployment turns it on.

### Starting from a metric card

Select **Prepare a forecast** on the Metrics page. The assistant selects that metric
from the current candidate catalogue and prepopulates the captured unit and known
source topics/groups. Eligibility blockers still apply; source attestation is required. The card
action itself applies nothing.

### CI stack smoke

The `forecast-stack` CI job builds the verified release JAR and the pinned CPU
TimesFM image, then starts an isolated `forecast-ci` Compose project with PostgreSQL.
`ci/forecast-stack.py` creates a real consumer time-lag metric, checks that it is recorded before
any approval, restarts Explorer once on a one-minute cycle, approves the series at runtime through
`POST /api/forecasts/series` and requires a real observation in PostgreSQL.
It then inserts **512 synthetic historical buckets** to exercise TimesFM immediately,
and requires a READY/TIMESFM/SHADOW result readable through authenticated MCP.
This verifies integration, not forecasting accuracy, realised quality or activation.
The ephemeral project's volumes are removed at the end. Run this driver only against
an isolated disposable stack, never against an existing deployment.

## Forecast directly from an existing metric

On **Metrics**, use **Prepare a forecast** on a compatible metric. The existing metric is the source of the forecast: the assistant reuses its identity, unit and collection configuration instead of asking for a new metric. An ineligible metric has a disabled action; check the preparation diagnostics for missing history, unsupported metric types or unavailable inference.

After successful preparation, the action is disabled to avoid creating a duplicate forecast. The metric chart retains the observed series and extends it with a visually distinct forecast segment; where available, forecast uncertainty is displayed separately from measured values. The forecast is not historical observation, and no threshold or alert is activated automatically. Review the forecast status and quality before enabling operational use.

For a reproducible local environment, run `bin/forecast-stack.sh` and follow the [forecast setup guide](https://github.com/devdownin/Kafkaexplorer/blob/main/docs/forecasts.md). The stack uses PostgreSQL for durable observations and TimesFM for inference; Timestral is a shadow comparison, not an alternative primary inference engine.
