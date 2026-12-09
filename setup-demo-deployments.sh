#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (C) 2026 Kafka Explorer Contributors
#
# Seeds `ops.deployments`, the topic a CI/CD pipeline would publish one event per deployment to,
# so that `kex_deployment_events` answers READ on the demo instead of NOT_CONFIGURED.
#
#   ./setup-demo-deployments.sh [bootstrap-server] [topic]
#
# Run by compose/mcp.yml (the only stack that names the topic to the explorer). Separate from
# setup-demo.sh on purpose: that script seeds a fixed set the documentation, the audit scenarios
# and the MCP specification all count, and this topic is not a demo *dataset* but the stand-in
# for an operator's pipeline.
#
# Each event carries the `component_id` its component declares in catalog-info.yaml and the
# commit deployed, which is what lets an agent tie a deployment to the supervision manifest of
# that commit. One event carries neither, on purpose: a legacy pipeline that never declared an
# identity, which the tool must report as null rather than derive from the service name.
#
# Idempotent: a topic that already holds records is left alone, so a stack brought up again
# does not stack a second generation of deployments onto the first. A topic whose offsets
# cannot be read is left alone too — "could not ask" is not "empty".
#
# POSIX sh, no `date -d`: times are epoch milliseconds, which the tool reads as such.

BOOTSTRAP_SERVER=${1:-"localhost:9092"}
TOPIC=${2:-${EXPLORER_MCP_DEPLOYMENTS_TOPIC:-ops.deployments}}
KAFKA_BIN=${KAFKA_BIN:-}

tool() {
  # tool <name>: the Confluent spelling, the Apache image's path, or the bare script name.
  if [ -n "$KAFKA_BIN" ]; then echo "$KAFKA_BIN/$1.sh"; return; fi
  if command -v "$1" >/dev/null 2>&1; then echo "$1"; return; fi
  if [ -f "/opt/kafka/bin/$1.sh" ]; then echo "/opt/kafka/bin/$1.sh"; return; fi
  echo "$1.sh"
}
TOPICS_CMD=$(tool kafka-topics)
OFFSETS_CMD=$(tool kafka-get-offsets)
PRODUCER_CMD=$(tool kafka-console-producer)

echo "--- Deployment events ($TOPIC) ---"

attempt=0
until $TOPICS_CMD --bootstrap-server "$BOOTSTRAP_SERVER" --list >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 30 ]; then
    echo "  ! broker $BOOTSTRAP_SERVER unreachable: nothing seeded"
    exit 0
  fi
  sleep 2
done

if ! $TOPICS_CMD --bootstrap-server "$BOOTSTRAP_SERVER" --create --topic "$TOPIC" \
     --partitions 1 --replication-factor 1 --if-not-exists >/dev/null 2>&1; then
  echo "  ! could not create $TOPIC: nothing seeded"
  exit 0
fi

# A query that answers nothing is not an empty topic either: a partition always has an end offset.
if ! OFFSETS=$($OFFSETS_CMD --bootstrap-server "$BOOTSTRAP_SERVER" --topic "$TOPIC" --time -1 2>/dev/null) \
   || [ -z "$OFFSETS" ]; then
  echo "  ! end offsets of $TOPIC unreadable: left as it is (not read as empty)"
  exit 0
fi
END=0
for line in $OFFSETS; do
  END=$((END + ${line##*:}))
done
if [ "$END" -gt 0 ]; then
  echo "  $TOPIC already holds $END event(s): left as it is"
  exit 0
fi

NOW_MS=$(($(date +%s) * 1000))
ago() { echo $((NOW_MS - $1 * 60000)); }

BUF=$(mktemp 2>/dev/null || echo "/tmp/kse-deployments-$$")
trap 'rm -f "$BUF"' EXIT
event() {
  # event <key> <json> — the console producer's default key separator is a tab
  printf '%s\t%s\n' "$1" "$2" >> "$BUF"
}

event "order-service" "{\"service\":\"order-service\",\"component_id\":\"order-service\",\"version\":\"2.4.0\",\"commit\":\"3f2a9c1\",\"status\":\"SUCCEEDED\",\"environment\":\"prod\",\"actor\":\"ci-bot\",\"description\":\"Order validation rules\",\"timestamp\":$(ago 150)}"
event "billing-service" "{\"service\":\"billing-svc\",\"component_id\":\"billing-service\",\"version\":\"1.8.2\",\"commit\":\"9b1e44d\",\"status\":\"SUCCEEDED\",\"environment\":\"prod\",\"actor\":\"ci-bot\",\"description\":\"Invoice rounding fix\",\"timestamp\":$(ago 95)}"
event "shipping-service" "{\"service\":\"shipping\",\"component_id\":\"shipping-service\",\"version\":\"3.1.0\",\"commit\":\"c07d5e2\",\"status\":\"FAILED\",\"environment\":\"prod\",\"actor\":\"ci-bot\",\"description\":\"Carrier API v2\",\"timestamp\":$(ago 60)}"
event "shipping-service" "{\"service\":\"shipping\",\"component_id\":\"shipping-service\",\"version\":\"3.0.9\",\"commit\":\"a81f3b6\",\"status\":\"ROLLED_BACK\",\"environment\":\"prod\",\"actor\":\"ops-oncall\",\"description\":\"Rollback of 3.1.0\",\"timestamp\":$(ago 52)}"
event "order-service" "{\"service\":\"order-service\",\"component_id\":\"order-service\",\"version\":\"2.4.1\",\"commit\":\"7ac19f0\",\"status\":\"SUCCEEDED\",\"environment\":\"prod\",\"actor\":\"ci-bot\",\"description\":\"Enrichment timeout raised\",\"timestamp\":$(ago 20)}"
# A legacy pipeline: no component_id, no commit. kex_deployment_events reports both as null.
event "notifier" "{\"service\":\"notifier-image\",\"version\":\"2026.12.1\",\"status\":\"SUCCEEDED\",\"environment\":\"prod\",\"actor\":\"legacy-jenkins\",\"timestamp\":$(ago 10)}"

if $PRODUCER_CMD --bootstrap-server "$BOOTSTRAP_SERVER" --topic "$TOPIC" \
     --property parse.key=true < "$BUF" >/dev/null 2>&1; then
  echo "  6 deployment events written to $TOPIC (5 with component_id and commit, 1 legacy without)"
else
  echo "  ! could not produce to $TOPIC"
fi
