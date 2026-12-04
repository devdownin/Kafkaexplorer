---
name: trace-message
description: Follow one business key (order id, customer id, correlation id…) across Kafka topics through the Kafka Explorer MCP server — where it went, how long each hop took, where it stopped. Use when the user asks "where is order X", "did message Y reach topic Z", or why two keys behaved differently.
---

# Trace a message across topics (Kafka Explorer MCP)

Read-only.

## Steps

1. **Pick the mode** for `kex_trace_key(value, mode, …)`:
   - `EXACT_KEY` — the value is the Kafka record key (fastest).
   - `FIELD` + `path` — the value sits in the payload: `order.id`, `$.items[0].sku` or `/order/id`
     (the server infers dotted / JSONPath / XPath from the path itself).
   - `HEADER` + `headerName` — a correlation header.
   - `ANY` — key, payload and headers; widest and slowest. Default only if nothing is known.
   Do not pass `path` or `headerName` for a mode that does not use them: the server refuses it.
   Narrow with `topics` and `withinMinutes` whenever the user knows them.
2. **Read the result.**
   - `hops` in order, with the hop marked `slowest`.
   - `clockSkew` means two brokers disagree on time, not that a message went backwards.
   - Empty `hops` with `stopReason` ≠ `EXHAUSTED` → **not found in what was read**, not "never sent".
3. **Continue a partial trace.** If a `resumeToken` is returned, `kex_resume_trace(resumeToken)`
   before concluding anything.
4. **Compare** (when the user has a good and a bad key). `kex_compare_traces(valueA, valueB, mode, …)`
   — report the first hop where they diverge.

## Report

- Path: topic → topic → … with timestamps and per-hop latency; the slowest hop named.
- Where it stopped, and whether that is a real stop or the edge of what was read.
- For a comparison: the divergence point and what differs there.

## Rules

- Never claim a message is absent from a topic that was not fully read.
- If the key ended in a `.dlq`/`.dlt` topic, hand over to the `dlq-review` skill.
