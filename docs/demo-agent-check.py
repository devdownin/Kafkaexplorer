#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (C) 2026 Kafka Explorer Contributors
"""Validate the processes the demo's agent supervises against what the seeder creates.
Usage: docker compose <the files a demo with the agent layers> config --format json | python3 docs/demo-agent-check.py

The agent watches nothing it is not told about, so compose/ecosystem.yml declares its processes,
each naming its topics and consumer group in a hint. Those names live in two places — the hint here,
setup-demo.sh there — and a seeder that renames a topic leaves the agent watching something that does
not exist: no error at start, an empty measurement, and a supervision view that reads UNKNOWN for a
reason nobody can see. So every topic and group a hint names must be one setup-demo.sh creates.
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
seeder = (ROOT / 'setup-demo.sh').read_text(encoding='utf-8')
agent = json.load(sys.stdin)['services']['agent']['environment']

processes = {}
for key, value in agent.items():
    match = re.fullmatch(r'KEX_AGENT_SUPERVISION_PROCESSES_(\d+)_(.+)', key)
    if match:
        processes.setdefault(int(match.group(1)), {})[match.group(2)] = value

assert processes, 'The agent supervises nothing: its supervision views stay empty for the whole demo'
assert sorted(processes) == list(range(len(processes))), \
    f'Process indexes must run from 0 without a gap, or Spring binds a list with holes: {sorted(processes)}'

ids = [process.get('ID') for process in processes.values()]
assert len(set(ids)) == len(ids), f'Two processes share an id: {ids}'

for index, process in sorted(processes.items()):
    name = process.get('ID', f'#{index}')
    for field in ('ID', 'NAME', 'HINT'):
        assert process.get(field), f'Process {name} has no {field.lower()}'
    topics = re.findall(r'demo\.[A-Za-z0-9._-]*[A-Za-z0-9]', process['HINT'])
    assert topics, f'Process {name} names no topic: its tools would get no structured argument'
    for topic in topics:
        assert topic in seeder, f'Process {name} names {topic}, which setup-demo.sh does not create'
    group = re.search(r'consumer group (\S+)', process['HINT'])
    if group:
        assert f'--group "{group.group(1)}"' in seeder, \
            f'Process {name} names the group {group.group(1)}, which setup-demo.sh never consumes with'
    for key, url in process.items():
        if key.startswith('LINKS_') and key.endswith('_URL'):
            # The agent refuses to start on anything but an absolute http(s) URL.
            assert re.match(r'https?://', url), f'Process {name}: link {url} is not an absolute http(s) URL'

print(f'· the agent supervises {len(processes)} processes, each on topics and groups the seeder creates')

# The read cache knows tools by name, and a name it does not know is treated as a possible write that
# empties what it holds for the connection. A typo here is therefore silent twice over: the tool it
# meant goes uncached, and every call to it wipes the rest. So the names must be exactly the Explorer's.
if agent.get('KEX_AGENT_TOOLS_READ_CACHE_ENABLED', 'false') == 'true':
    ttl = json.loads(agent['SPRING_APPLICATION_JSON'])['kex']['agent']['tools']['read-cache']['ttl']
    sources = '\n'.join(path.read_text(encoding='utf-8')
                        for path in (ROOT / 'src/main/java').rglob('*.java') if '/mcp/' in path.as_posix())
    tools = set(re.findall(r'@McpTool\(\s*name\s*=\s*"(kex_[a-z_]+)"', sources))
    assert tools, 'No @McpTool found: the scan path is wrong'
    unknown = sorted(set(ttl) - tools)
    assert not unknown, f'The read cache names tools the Explorer does not have: {unknown}'
    missing = sorted(tools - set(ttl))
    assert not missing, (f'Explorer tools missing from the read cache, which would empty it at each call: {missing}'
                         ' (declare them, at 0s if they must not be kept)')
    kept = sorted(name for name, value in ttl.items() if value not in ('0', '0s'))
    print(f'· the read cache knows all {len(tools)} Explorer tools and keeps {len(kept)}: {", ".join(kept)}')
