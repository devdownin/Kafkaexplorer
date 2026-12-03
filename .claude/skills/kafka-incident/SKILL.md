---
name: kafka-incident
description: Triage a Kafka incident through the Kafka Explorer MCP server — a topic that stopped moving, a consumer falling behind, a process stage gone quiet. Use when the user reports lag, a stuck consumer, missing data downstream, or asks "what is wrong with topic X / group Y".
---

# Kafka incident triage (Kafka Explorer MCP)

Read-only. Every step uses `kex_*` tools; nothing is reset, replayed or reconfigured.

## Steps

1. **Scope.** Get the topic(s) and, if known, the consumer group and the window (default 15 min).
   Unknown topic name → `kex_list_topics` first; never guess one.
2. **Who reads it.** `kex_consumer_lag(topic, groupId?)`. Report the `verdict` per group, not the raw lag:
   - `STALLED` — records waiting and no member assigned: nothing will drain them. The likely culprit.
   - `UNKNOWN` — the group could not be read; its numbers are absent, **not zero**.
   - `AHEAD` — offset reset or recreated topic.
   - Lag 0 on a `STALLED` group is not "up to date".
   Add `includePartitions=true` only if one partition is suspected; `includeTimeLag=true` only if the backlog's age matters.
3. **Diagnose the suspect group.** `kex_diagnose_consumer(topic, groupId)` for the group step 2 flagged.
4. **Is data flowing at all.** `kex_topic_activity(topics=[…in process order], windowMs)`.
   A silent upstream topic moves the cause upstream; say so.
5. **Evidence pack** (when the incident spans a process). `kex_incident_evidence(process, topics, groupIds, windowMs)`.

## Report

- One line: the probable cause, with the verdict or measurement that supports it.
- A short table: topic / group / verdict / lag / last activity.
- What was **not** measured, and why (a `Measured` value with `measured=false` — quote its `reason`).
- Next read-only check if the cause is not established. Never recommend an offset reset as fact.

## Rules

- `coverage.stopReason` other than `EXHAUSTED` → "not found in what was read", never "does not exist".
- A failed measurement is never zero.
- A refused tool (read-only mode, scope, quarantine) is reported as refused, not worked around.
