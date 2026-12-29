#!/usr/bin/env python3
"""Guard the public MCP guide's HTML-to-JavaScript integration.

The separate graph controller must actually be loaded and all of its controls
must exist. Syntax validation of mcp-guide.js alone cannot detect a detached
script or missing DOM elements.
"""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
html = (ROOT / "mcp-guide.html").read_text(encoding="utf-8")
js = (ROOT / "mcp-guide.js").read_text(encoding="utf-8")

script_tags = re.findall(r"<script\b[^>]*>", html, re.IGNORECASE)
external = [tag for tag in script_tags if re.search(r'\bsrc=["\']mcp-guide\.js["\']', tag)]
assert len(external) == 1, "mcp-guide.html must load mcp-guide.js exactly once"
assert len(script_tags) == 1, "mcp-guide.html still has an obsolete inline graph controller"

html_ids = re.findall(r'\bid="([^"]+)"', html)
assert len(html_ids) == len(set(html_ids)), "Duplicate HTML ids in MCP guide"
required_ids = set(re.findall(r'getElementById\(["\']([^"\']+)["\']\)', js))
missing = required_ids.difference(html_ids)
assert not missing, f"Missing DOM targets required by mcp-guide.js: {sorted(missing)}"

node_ids = re.findall(r'data-node="([^"]+)"', html)
expected_nodes = ["request", "entry", "agent", "policy", "client",
                  "server", "backend", "evidence", "answer"]
assert node_ids == expected_nodes, f"MCP graph nodes differ from the reference path: {node_ids}"

lens_ids = set(re.findall(r'data-lens="([^"]+)"', html))
assert lens_ids == {"all", "human", "agent", "guard", "transport", "service", "evidence"}, (
    f"Unexpected responsibility lenses: {sorted(lens_ids)}"
)
scenario_ids = set(re.findall(r'data-scenario="([^"]+)"', html))
assert scenario_ids == {"incident", "forecast", "skill"}, (
    f"Unexpected scenario buttons: {sorted(scenario_ids)}"
)

# Guard code <-> SPEC-MCP.md consistency and read-only tool annotation completeness.
repo_root = ROOT.parent
spec_text = (repo_root / "SPEC-MCP.md").read_text(encoding="utf-8")
mcp_root = repo_root / "src/main/java/com/compagnonsdudev/kafkasqlexplorer/mcp"

code_tools: set[str] = set()
missing_idempotent: list[str] = []
for java_file in sorted((mcp_root / "tools").glob("*.java")):
    src = java_file.read_text(encoding="utf-8")
    for match in re.finditer(r'@McpTool\s*\((.*?)\)\s*(?:public|private|protected)', src, re.S):
        block = match.group(1)
        name_m = re.search(r'name\s*=\s*"([^"]+)"', block)
        assert name_m, f"Unnamed @McpTool in {java_file.name}"
        tool_name = name_m.group(1)
        code_tools.add(tool_name)
        if "readOnlyHint = true" in block and "idempotentHint = true" not in block:
            missing_idempotent.append(f"{java_file.name}:{tool_name}")

assert not missing_idempotent, f"Read-only @McpTool missing idempotentHint=true: {missing_idempotent}"
missing_from_spec = sorted(t for t in code_tools if f"`{t}`" not in spec_text)
assert not missing_from_spec, f"MCP tools missing from SPEC-MCP.md: {missing_from_spec}"

for res_file in sorted(mcp_root.rglob("*.java")):
    src = res_file.read_text(encoding="utf-8")
    for uri in re.findall(r'@McpResource\s*\([^)]*uri\s*=\s*"([^"]+)"', src, re.S):
        assert uri in spec_text, f"MCP resource URI missing from SPEC-MCP.md: {uri}"
    for pname in re.findall(r'@McpPrompt\s*\([^)]*name\s*=\s*"([^"]+)"', src, re.S):
        assert f"`{pname}`" in spec_text, f"MCP prompt missing from SPEC-MCP.md: {pname}"

print(f"Public MCP guide & SPEC-MCP.md: {len(code_tools)} tools, resources, prompts and annotations are consistent")
