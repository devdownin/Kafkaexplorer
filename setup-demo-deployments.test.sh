#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (C) 2026 Kafka Explorer Contributors
#
# What setup-demo-deployments.sh decides and writes, against stubbed Kafka CLIs.
#
# Same reasoning as seed-demo-once.test.sh: the script takes a decision from one offset
# reading, and the branch that matters is the reading that failed — counted as "empty", it
# would add six more deployments at every `up`, and an agent correlating a symptom with the
# deployments before it would find twice as many as happened. The events themselves are
# checked too, since they are the demo's only source of component_id and commit.
#
# Run it directly: ./setup-demo-deployments.test.sh
set -eu

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SEEDER="${SEEDER:-$HERE/setup-demo-deployments.sh}"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
FAILURES=0

mkdir -p "$WORK/bin"
cat > "$WORK/bin/kafka-topics.sh" <<'STUB'
#!/bin/sh
case "$*" in
  *--list*) [ "${LIST_FAILS:-no}" = yes ] && exit 1; exit 0 ;;
  *--create*) echo "$*" >> "$STUB_LOG"; exit 0 ;;
esac
exit 0
STUB
cat > "$WORK/bin/kafka-get-offsets.sh" <<'STUB'
#!/bin/sh
[ "${OFFSETS_FAIL:-no}" = yes ] && exit 1
[ "${OFFSETS_SILENT:-no}" = yes ] && exit 0
for l in ${STUB_ENDS:-}; do echo "$l"; done
exit 0
STUB
cat > "$WORK/bin/kafka-console-producer.sh" <<'STUB'
#!/bin/sh
echo "produce $*" >> "$STUB_LOG"
cat >> "$STUB_RECORDS"
STUB
# The broker-wait loop sleeps between attempts; a case about an unreachable broker should
# not spend a minute proving it.
cat > "$WORK/bin/sleep" <<'STUB'
#!/bin/sh
exit 0
STUB
chmod +x "$WORK/bin/"*

# run <case> <expect: writes|skips> [VAR=value ...]
run() {
  name=$1
  expectation=$2
  shift 2
  : > "$WORK/log"
  : > "$WORK/records"
  set +e
  out=$(env PATH="$WORK/bin:$PATH" KAFKA_BIN="$WORK/bin" STUB_LOG="$WORK/log" STUB_RECORDS="$WORK/records" \
    "$@" sh "$SEEDER" localhost:9092 2>&1)
  code=$?
  set -e
  LAST_OUT=$out
  wrote=no
  grep -q '^produce ' "$WORK/log" && wrote=yes
  if [ "$code" -ne 0 ]; then
    printf '✗ %s\n  exited %s\n%s\n' "$name" "$code" "$out"
    FAILURES=$((FAILURES + 1)); return
  fi
  if [ "$expectation" != "$( [ "$wrote" = yes ] && echo writes || echo skips )" ]; then
    printf '✗ %s\n  expected it to %s\n%s\n' "$name" "$expectation" "$out"
    FAILURES=$((FAILURES + 1)); return
  fi
  printf '✓ %s (%s)\n' "$name" "$expectation"
}

says() {
  case "$LAST_OUT" in
    *"$1"*) ;;
    *) printf '✗   ...but it never said "%s"\n' "$1"; FAILURES=$((FAILURES + 1)) ;;
  esac
}

check() {
  # check <description> <command...> — an assertion about the records just written.
  description=$1
  shift
  if ! "$@"; then
    printf '✗   ...%s\n' "$description"
    FAILURES=$((FAILURES + 1))
  fi
}

run "an empty topic gets the demo deployments" writes STUB_ENDS="ops.deployments:0:0"
check "six records were not written" test "$(wc -l < "$WORK/records")" -eq 6
check "the topic was not created first" grep -q -- "--create --topic ops.deployments" "$WORK/log"
check "a record is not key<TAB>JSON" python3 -c '
import json, sys
rows = [l.rstrip("\n").split("\t", 1) for l in open(sys.argv[1], encoding="utf-8")]
events = [json.loads(v) for _, v in rows]
declared = [e for e in events if "component_id" in e]
assert len(declared) == 5 and all(e.get("commit") for e in declared), declared
legacy = [e for e in events if "component_id" not in e]
assert len(legacy) == 1 and "commit" not in legacy[0], legacy
assert all(isinstance(e["timestamp"], int) and e["service"] for e in events)
assert all(k for k, _ in rows)
' "$WORK/records"

run "a topic named by the stack's variable is the one seeded" writes \
  STUB_ENDS="ci.deploys:0:0" EXPLORER_MCP_DEPLOYMENTS_TOPIC=ci.deploys
check "the variable's topic was not used" grep -q -- "--topic ci.deploys" "$WORK/log"

run "a topic that already holds events is left alone" skips STUB_ENDS="ops.deployments:0:6"
says "already holds 6"

run "an offset query that failed is not an empty topic" skips OFFSETS_FAIL=yes
says "unreadable"

run "an offset query that answered nothing is not an empty topic" skips OFFSETS_SILENT=yes
says "unreadable"

run "an unreachable broker seeds nothing and does not fail the stack" skips LIST_FAILS=yes
says "unreachable"

if [ "$FAILURES" -ne 0 ]; then
  printf '\n%s case(s) failed\n' "$FAILURES"
  exit 1
fi
printf '\nEvery decision of the deployments seeder holds.\n'
