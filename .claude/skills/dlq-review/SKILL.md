---
name: dlq-review
description: Diagnose a dead-letter queue through the Kafka Explorer MCP server — why records land in a .dlq / .dlt topic, how many, since when, and from which source. Use when the user asks to analyse a DLQ/DLT, explain failing messages, or write a DLQ postmortem.
---

# Dead-letter queue review (Kafka Explorer MCP)

Read-only. Nothing is replayed, moved or deleted.

## Steps

1. **Identify the queue.** A topic ending in `.dlq` or `.dlt`; `kex_list_topics` if the name is unsure.
   Ask for the source topic if the user knows it — without it the failure **share** cannot be measured.
2. **Diagnose.** `kex_dlq_diagnosis(queueTopic, sourceTopic?, windowMs?, sampleSize?)`.
   Groups the sampled records by error; report the dominant causes and the rate.
3. **Policy and retention.** `kex_dlq_review(queueTopic, sourceTopic?)` — retry topics and whether
   the DLQ outlives its source (records that can no longer be replayed against it).
4. **Look at records.** `kex_preview_messages(queueTopic, n≈5)` for one example per dominant error;
   quote the error header/field, not the whole payload.
5. **Follow one failure upstream** (optional). Pick a key from step 4 and use the `trace-message`
   skill (`kex_trace_key`) to see where it came from and where it stopped.

## Report

- Volume and window, failure share (or "not measured: no source topic").
- Causes ranked by count, each with one example key and its error text.
- Retention / retry findings from step 3.
- Postmortem form when asked: impact, timeline (first/last DLQ record), cause, evidence, open questions.

## Rules

- A sample of N records is a sample: say "in the 20 records read", not "all failures".
- `coverage.stopReason` other than `EXHAUSTED` → partial read; say what was not read.
- Absent measurements are quoted with their `reason`, never shown as 0.
