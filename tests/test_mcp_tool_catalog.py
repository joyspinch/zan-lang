#!/usr/bin/env python3
"""
ZT-03: Verify MCP tool catalog consistency between:
  1. Static source: McpToolCatalog.zan registrations vs McpServer.Transport.zan dispatch.
  2. Live runtime: build/zan-mcp --stdio tools/list output contains required analysis tools
     with valid inputSchema and zero duplicates.
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG_FILE = ROOT / "tools" / "mcp_server" / "McpToolCatalog.zan"
TRANSPORT_FILE = ROOT / "tools" / "mcp_server" / "McpServer.Transport.zan"
REQUIRED_TOOLS = {
    "zan_call_chain",
    "zan_blast_radius",
    "zan_type_hierarchy",
    "zan_arch_check",
    "zan_find_refs",
}


def check_source_consistency() -> None:
    catalog_src = CATALOG_FILE.read_text(encoding="utf-8")
    transport_src = TRANSPORT_FILE.read_text(encoding="utf-8")

    catalog_names = re.findall(r'NewTool\(\s*"([^"]+)"', catalog_src)
    assert len(catalog_names) == len(set(catalog_names)), (
        f"Duplicate tool registration in McpToolCatalog.zan: {catalog_names}"
    )
    catalog_set = set(catalog_names)

    missing_required = REQUIRED_TOOLS - catalog_set
    assert not missing_required, f"Missing required tools in catalog: {missing_required}"

    # Extract all canonical zan_* tool names dispatched in McpServer.Transport.zan
    dispatched_zan = set(re.findall(r'name\s*==\s*"(zan_[a-z0-9_]+)"', transport_src))
    undiscovered = dispatched_zan - catalog_set
    assert not undiscovered, (
        f"Dispatched zan_* tools missing from McpToolCatalog.zan: {sorted(undiscovered)}"
    )
    catalog_zan = {n for n in catalog_set if n.startswith("zan_")}
    unwired = catalog_zan - dispatched_zan
    assert not unwired, (
        f"Registered zan_* tools in McpToolCatalog.zan not dispatched in McpServer.Transport.zan: {sorted(unwired)}"
    )
    print(
        f"[OK] Source consistency: {len(catalog_set)} catalog tools, "
        f"all {len(dispatched_zan)} zan_* tools bidirectionally wired."
    )


def check_live_tools_list() -> None:
    exe = ROOT / "build" / ("zan-mcp.exe" if os.name == "nt" else "zan-mcp")
    if not exe.exists():
        print(f"[SKIP] Live check skipped (binary not found: {exe})")
        return

    requests = [
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "catalog-test", "version": "1.0"},
            },
        },
        {"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
    ]
    payload = "\n".join(json.dumps(r) for r in requests) + "\n"
    proc = subprocess.run(
        [str(exe), "--stdio", str(ROOT)],
        input=payload,
        text=True,
        capture_output=True,
        timeout=30,
    )
    assert proc.returncode == 0, f"zan-mcp exited {proc.returncode}: {proc.stderr}"

    responses = [json.loads(line) for line in proc.stdout.splitlines() if line.strip().startswith("{")]
    tools_resp = next((r for r in responses if r.get("id") == 2), None)
    assert tools_resp is not None, f"No tools/list response in output: {proc.stdout[:500]}"
    tools = tools_resp["result"]["tools"]
    names = [t["name"] for t in tools]
    assert len(names) == len(set(names)), "Duplicate tool names in live tools/list"

    missing = REQUIRED_TOOLS - set(names)
    assert not missing, f"Missing required tools in live tools/list: {missing}"

    for t in tools:
        if t["name"] in REQUIRED_TOOLS:
            schema = t.get("inputSchema", {})
            assert schema.get("type") == "object", f"Bad inputSchema for {t['name']}"
            assert "properties" in schema, f"Missing properties in {t['name']}"

    print(
        f"[OK] Live tools/list: {len(names)} tools returned; "
        f"required tools verified: {sorted(REQUIRED_TOOLS)}"
    )


if __name__ == "__main__":
    check_source_consistency()
    check_live_tools_list()
