#!/usr/bin/env python3
"""Prepare AI/MCP SDK artifacts (zan-mcp, offline knowledge/, and llms.txt).

Cross-platform companion to scripts/gen_knowledge.ps1, scripts/gen_catalogs.ps1,
and scripts/gen_ai_index.ps1 so Linux, macOS, and Windows SDK archives all ship
the same out-of-the-box Agent/MCP experience.
"""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile


KNOWLEDGE_FILES = (
    "symbols.json",
    "gallery.json",
    "packages-catalog.json",
    "examples-catalog.json",
)
DRIVER_PLATFORMS = (
    "win-x64",
    "win-arm64",
    "linux-x64",
    "linux-arm64",
    "macos-x64",
    "macos-arm64",
    "android-arm64",
    "android-x64",
)


def exe_suffix() -> str:
    return ".exe" if os.name == "nt" else ""


def find_compiler(build: Path) -> Path:
    ext = exe_suffix()
    for name in (f"zanc2_stage2{ext}", f"zanc2{ext}", f"zanc{ext}"):
        cand = build / name
        if cand.is_file():
            return cand
    raise FileNotFoundError(f"No zanc compiler found in {build}")


def assert_non_empty(path: Path) -> None:
    if not path.is_file() or path.stat().st_size == 0:
        raise RuntimeError(f"Expected non-empty artifact missing: {path}")


def run_step(cmd: list[str], cwd: Path, label: str) -> None:
    proc = subprocess.run(
        cmd,
        cwd=str(cwd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(f"{label} failed (exit {proc.returncode}):\n{detail}")


def build_zan_mcp(repo: Path, build: Path, compiler: Path) -> Path:
    ext = exe_suffix()
    mcp_exe = build / f"zan-mcp{ext}"
    if mcp_exe.exists():
        mcp_exe.unlink()
    source_dirs = (
        "tools/mcp_server",
        "tools/shared/gallery",
        "tools/shared/semantic_index",
    )
    sources = [
        str(p)
        for rel in source_dirs
        for p in sorted((repo / rel).glob("*.zan"), key=lambda x: x.name)
    ]
    if not sources:
        raise RuntimeError("No zan-mcp source files found under tools/mcp_server")
    cmd = [
        str(compiler),
        *sources,
        "--auto-stdlib",
        "--stdlib-path",
        str(repo / "stdlib"),
        "--package-project",
        str(repo),
        "--publish",
        "-o",
        str(mcp_exe),
    ]
    run_step(cmd, repo, "zan-mcp build")
    assert_non_empty(mcp_exe)
    print(f"MCP_BUILD_OK -> {mcp_exe} ({mcp_exe.stat().st_size} bytes)")
    return mcp_exe


def generate_symbols(repo: Path, compiler: Path, out_dir: Path) -> None:
    repomap_dir = repo / "tools/repomap"
    sources = sorted(repomap_dir.rglob("*.zan"), key=lambda p: p.as_posix())
    if not sources:
        raise RuntimeError(f"RepoMap sources missing under {repomap_dir}")
    ext = exe_suffix()
    with tempfile.TemporaryDirectory(prefix="zan-knowledge-") as tmp:
        tmp_path = Path(tmp)
        repomap_exe = tmp_path / f"repomap{ext}"
        cmd = [
            str(compiler),
            *(str(s) for s in sources),
            "--auto-stdlib",
            "--stdlib-path",
            str(repo / "stdlib"),
            "--no-packages",
            "-o",
            str(repomap_exe),
        ]
        run_step(cmd, repo, "repomap build")
        assert_non_empty(repomap_exe)

        work_dir = tmp_path / "work"
        work_dir.mkdir()
        scan_specs = [f"stdlib={(repo / 'stdlib').resolve().as_posix()}"]
        packages_dir = repo / "packages"
        if packages_dir.is_dir():
            for pkg_dir in sorted(
                (p for p in packages_dir.iterdir() if p.is_dir()),
                key=lambda p: p.name,
            ):
                src_dir = pkg_dir / "src"
                if src_dir.is_dir():
                    scan_specs.append(
                        f"packages/{pkg_dir.name}/src={src_dir.resolve().as_posix()}"
                    )
        run_step([str(repomap_exe), "--no-refs", *scan_specs], work_dir, "repomap scan")
        sym_src = work_dir / ".zanmap/symbols.json"
        assert_non_empty(sym_src)
        sym_dst = out_dir / "symbols.json"
        shutil.copyfile(sym_src, sym_dst)
        print(f"KNOWLEDGE_INDEX_OK -> {sym_dst} ({sym_dst.stat().st_size} bytes)")


def generate_gallery(repo: Path, mcp_exe: Path, out_dir: Path) -> None:
    seed = repo / "tools/mcp_server/gallery.json"
    assert_non_empty(seed)
    run_step(
        [
            str(mcp_exe),
            "--gen-knowledge",
            "--root",
            str(repo),
            "--out",
            str(out_dir),
            "--seed",
            str(seed),
        ],
        repo,
        "zan-mcp --gen-knowledge",
    )
    gallery_dst = out_dir / "gallery.json"
    assert_non_empty(gallery_dst)
    print(f"KNOWLEDGE_GALLERY_OK -> {gallery_dst} ({gallery_dst.stat().st_size} bytes)")


def generate_catalogs(repo: Path, out_dir: Path) -> None:
    packages_dir = repo / "packages"
    package_entries = []
    if packages_dir.is_dir():
        for pkg_dir in sorted(
            (p for p in packages_dir.iterdir() if p.is_dir()),
            key=lambda p: p.name,
        ):
            pkg_name = pkg_dir.name
            desc = ""
            ver = "1.0.0"
            lic = "MIT"
            manifest = pkg_dir / "zan.pkg"
            if manifest.is_file():
                raw = manifest.read_text(encoding="utf-8", errors="replace")
                try:
                    parsed = json.loads(raw)
                    if isinstance(parsed, dict):
                        if parsed.get("description"):
                            desc = str(parsed["description"])
                        if parsed.get("version"):
                            ver = str(parsed["version"])
                        if parsed.get("license"):
                            lic = str(parsed["license"])
                except json.JSONDecodeError:
                    for line in raw.splitlines():
                        trim = line.strip()
                        m = re.match(r'^version\s*=\s*"(.*)"', trim)
                        if m:
                            ver = m.group(1)
                            continue
                        m = re.match(r'^description\s*=\s*"(.*)"', trim)
                        if m:
                            desc = m.group(1)
                            continue
                        m = re.match(r'^license\s*=\s*"(.*)"', trim)
                        if m:
                            lic = m.group(1)
            if not desc:
                readme = pkg_dir / "README.md"
                if readme.is_file():
                    for line in readme.read_text(
                        encoding="utf-8", errors="replace"
                    ).splitlines():
                        trim = line.strip()
                        if trim and not trim.startswith("#"):
                            desc = trim
                            break

            namespaces: list[str] = []
            seen_ns: set[str] = set()
            src_dir = pkg_dir / "src"
            if src_dir.is_dir():
                for zan_file in sorted(src_dir.rglob("*.zan"), key=lambda p: p.as_posix()):
                    rel_dir = zan_file.parent.relative_to(src_dir).as_posix()
                    if rel_dir and rel_dir != ".":
                        ns = rel_dir.replace("/", ".")
                        if ns not in seen_ns:
                            seen_ns.add(ns)
                            namespaces.append(ns)
            if not namespaces:
                namespaces = [pkg_name]

            has_drivers = False
            platforms: list[str] = []
            seen_plat: set[str] = set()
            for dm in sorted(pkg_dir.rglob("driver.manifest"), key=lambda p: p.as_posix()):
                has_drivers = True
                parent = dm.parent
                for plat in DRIVER_PLATFORMS:
                    if (parent / plat).exists() and plat not in seen_plat:
                        seen_plat.add(plat)
                        platforms.append(plat)

            package_entries.append(
                {
                    "name": pkg_name,
                    "version": ver,
                    "description": desc,
                    "license": lic,
                    "namespaces": namespaces,
                    "has_native_drivers": has_drivers,
                    "platforms": platforms,
                }
            )

    packages_json = out_dir / "packages-catalog.json"
    packages_json.write_text(
        json.dumps(package_entries, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(f"KNOWLEDGE_PACKAGES_OK -> {packages_json} ({len(package_entries)} packages)")

    examples_dir = repo / "examples"
    example_entries = []
    if examples_dir.is_dir():
        for ex_dir in sorted(
            (p for p in examples_dir.iterdir() if p.is_dir()),
            key=lambda p: p.name,
        ):
            ex_id = ex_dir.name
            title = ex_id
            desc = ""
            readme = ex_dir / "README.md"
            if readme.is_file():
                for line in readme.read_text(
                    encoding="utf-8", errors="replace"
                ).splitlines():
                    trim = line.strip()
                    if trim.startswith("# "):
                        title = trim[2:].strip()
                    elif not desc and trim and not trim.startswith(("#", "`")):
                        desc = trim

            entry = ""
            for cand in (
                "src/main.zan",
                "src/App.zan",
                "main.zan",
                "App.zan",
                f"src/{ex_id}.zan",
            ):
                if (ex_dir / cand).is_file():
                    entry = f"examples/{ex_id}/{cand}"
                    break
            if not entry:
                zan_files = sorted(ex_dir.rglob("*.zan"), key=lambda p: p.as_posix())
                if zan_files:
                    entry = zan_files[0].relative_to(repo).as_posix()

            tags = [ex_id]
            low = ex_id.lower()
            if any(k in low for k in ("gui", "charts", "gallery")):
                tags.append("gui")
            if any(k in low for k in ("net", "http")):
                tags.append("network")
            if any(k in low for k in ("db", "sql")):
                tags.append("database")
            if "audio" in low:
                tags.append("media")
            if any(k in low for k in ("format", "crypto")):
                tags.append("data")

            example_entries.append(
                {
                    "id": ex_id,
                    "name": title,
                    "description": desc,
                    "entry": entry,
                    "readme": f"examples/{ex_id}/README.md",
                    "tags": tags,
                }
            )

    examples_json = out_dir / "examples-catalog.json"
    examples_json.write_text(
        json.dumps(example_entries, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(f"KNOWLEDGE_EXAMPLES_OK -> {examples_json} ({len(example_entries)} examples)")


def skill_summary(skill_md: Path) -> str:
    for line in skill_md.read_text(encoding="utf-8", errors="replace").splitlines()[:8]:
        m = re.match(r"^description:\s*(.+)$", line)
        if m:
            return m.group(1).strip()
    return ""


def generate_llms_txt(sdk: Path, version: str = "") -> Path:
    if not sdk.is_dir():
        raise FileNotFoundError(f"SDK directory does not exist: {sdk}")
    if not version:
        vfile = sdk / "VERSION"
        version = vfile.read_text(encoding="utf-8").strip() if vfile.is_file() else "unknown"

    def staged(rel: str) -> bool:
        return (sdk / rel).exists()

    is_win = staged("toolchain/zanc.exe") or staged("tools/zan-mcp.exe")
    ext = ".exe" if is_win else ""
    mcp_rel = f"tools/zan-mcp{ext}"
    zanc_rel = f"toolchain/zanc{ext}"
    zan_rel = f"toolchain/zan{ext}"

    lines = [
        f"# Zan SDK {version}",
        "",
        "> Zan SDK with the compiler and developer tools. Keep projects outside this folder;",
        "> point an AI client at a project, or read this file plus the paths",
        "> below. Paths are relative to this folder (the SDK root).",
        "",
        "## Start",
    ]
    start_entries = (
        ("README.txt", "SDK layout and toolchain quickstart"),
        ("README.CN.txt", "Chinese version of README.txt"),
        ("AI_README.md", "how AI uses this SDK (in Chinese) -- setup, MCP tool catalog, skills, knowledge base"),
        ("docs/AI_ONBOARDING.md", "connect ZCode / Cursor / Copilot / Windsurf (MCP config, zan-lsp, zan-dap)"),
    )
    for rel, desc in start_entries:
        if staged(rel):
            lines.append(f"- [{rel}]({rel}): {desc}")
    web_entries = (
        ("templates/web/web-orders/README.md", "Build a routed WebAssembly order desk", "with --target web --publish"),
        ("examples/web_counter/README.md", "Publish a static HTML/CSS page with WebAssembly", "using --target web --publish"),
        ("examples/web_canvas/README.md", "Embed Zan.Gui controls in a static page", "using --target web --web-canvas --publish"),
        ("examples/web_components/README.md", "Publish reusable Web Components and lazy WASM modules", "using --web-component and --web-module"),
    )
    for rel, label, suffix in web_entries:
        if staged(rel):
            lines.append(f"- [{label}]({rel}) {suffix}")
    lines.append("")

    lines.append("## Rules for AI agents")
    if staged("ai/AGENTS.md"):
        lines.append("- [ai/AGENTS.md](ai/AGENTS.md): the rules --init-agent installs into a project (template; placeholders intact here)")
    if staged(mcp_rel):
        lines.append(f"- Call {mcp_rel} --stdio <project> and ask zan_start_here first: project layout, build/test commands, rules, tool catalog in one response")
        lines.append("- The client starts this stdio server itself on project open (config written by --init-agent); no daemon to run by hand")
        lines.append(f"- No MCP in your session? Run {mcp_rel} --init-agent <project> once and reopen the project; until then work from this file plus {zanc_rel}")
    else:
        lines.append(f"- Work from this file plus {zan_rel if staged(zan_rel) else zanc_rel} and ai/skills/")
    lines.append("")

    lines.append("## Tools")
    if staged(mcp_rel):
        lines.append(f"- {mcp_rel}: MCP server (stdio or HTTP). zan_start_here / zan_api_search / zan_example / zan_compile / zan_build_project + workspace file access. Flags: --read-only, --no-exec, --sdk-root")
    if staged(zan_rel):
        lines.append(f"- {zan_rel}: unified CLI facade (build / publish / run / test / bench / new / pkg / check / fmt / doc / upgrade)")
    if staged(zanc_rel):
        out_sample = "out.exe" if is_win else "out"
        lines.append(f"- {zanc_rel}: the compiler. Compile a program: {zanc_rel} <entry.zan> --auto-stdlib -o {out_sample} (add --publish for release)")
    cli_desc = (
        ("zan-pm", "package manager"),
        ("zan-lsp", "language server (LSP over stdio, for external editors)"),
        ("zan-dap", "debug adapter (DAP over stdio, for external editors)"),
        ("zanfmt", "source formatter"),
        ("zandoc", "documentation generator"),
        ("zan-check", "one-command check report (compile + leak gate, JSON)"),
    )
    for cli, desc in cli_desc:
        rel = f"toolchain/{cli}{ext}"
        if staged(rel):
            lines.append(f"- {rel}: {desc}")
    lines.append("")

    know = [
        f"knowledge/{k}"
        for k in (
            "symbols.json",
            "gallery.json",
            "packages-catalog.json",
            "examples-catalog.json",
            "gallery.seed.json",
        )
        if staged(f"knowledge/{k}")
    ]
    if know:
        lines.append("## Knowledge (generated API index)")
        lines.append(
            "- "
            + ", ".join(know)
            + ": offline API index + example/package catalogs behind zan_api_search / zan_example; generated from the shipped stdlib and packages, not hand-written"
        )
        lines.append("")

    skills_dir = sdk / "ai/skills"
    if skills_dir.is_dir():
        lines.append("## Skills")
        for skill_dir in sorted(
            (p for p in skills_dir.iterdir() if p.is_dir()),
            key=lambda p: p.name,
        ):
            md = skill_dir / "SKILL.md"
            if md.is_file():
                summary = skill_summary(md)
                rel = f"ai/skills/{skill_dir.name}/SKILL.md"
                if summary:
                    lines.append(f"- [{rel}]({rel}): {summary}")
                else:
                    lines.append(f"- [{rel}]({rel})")
        lines.append("")

    doc_lines = [
        f"docs/{d}"
        for d in ("AI_ONBOARDING.md", "ai-assist.md", "MCP_HOSTING.md", "AI_DEV_INFRASTRUCTURE.md")
        if staged(f"docs/{d}")
    ]
    if doc_lines:
        lines.append("## Docs")
        for d in doc_lines:
            lines.append(f"- {d}")
        lines.append("")

    tmpl_dir = sdk / "templates"
    if tmpl_dir.is_dir():
        tmpl_count = sum(1 for p in tmpl_dir.iterdir() if p.is_dir())
        if tmpl_count > 0:
            lines.append("## Projects")
            lines.append(f"- templates/: {tmpl_count} project templates (template.manifest per folder)")
            if staged("examples"):
                lines.append("- examples/: build-verified sample programs (the zan_example tool serves these)")
            lines.append("")

    out = sdk / "llms.txt"
    out.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(f"AI_INDEX_OK -> {out} ({len(lines)} lines)")
    return out


def prepare(repo: Path, build: Path) -> None:
    repo = repo.resolve()
    build = build.resolve()
    compiler = find_compiler(build)
    knowledge = build / "knowledge"
    knowledge.mkdir(parents=True, exist_ok=True)
    for name in KNOWLEDGE_FILES:
        stale = knowledge / name
        if stale.exists():
            stale.unlink()

    mcp_exe = build_zan_mcp(repo, build, compiler)
    generate_symbols(repo, compiler, knowledge)
    generate_gallery(repo, mcp_exe, knowledge)
    generate_catalogs(repo, knowledge)
    for name in KNOWLEDGE_FILES:
        assert_non_empty(knowledge / name)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="mode", required=True)

    p_prep = sub.add_parser("prepare", help="Compile zan-mcp and generate offline knowledge/*.json")
    p_prep.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[1])
    p_prep.add_argument("--build", type=Path, required=True)

    p_llms = sub.add_parser("llms-txt", help="Generate llms.txt inside a staged SDK directory")
    p_llms.add_argument("--sdk", type=Path, required=True)
    p_llms.add_argument("--version", default="")

    args = parser.parse_args()
    if args.mode == "prepare":
        prepare(args.repo, args.build)
    else:
        generate_llms_txt(args.sdk.resolve(), args.version)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, RuntimeError, ValueError) as exc:
        print(f"prepare_sdk_ai failed: {exc}", file=sys.stderr)
        raise SystemExit(1)
