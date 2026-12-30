#!/usr/bin/env python3
"""
Compile every shipped project template from a scaffolded copy (macOS runner).

On Windows and other non-macOS hosts this forwards to scripts/gate_templates.ps1
(the canonical cross-platform gate). On macOS it reproduces the recipe of
tests/run_templates.cmake (the ctest `templates_build` gate) directly:

  scaffold = what ZanIDE.CreateProject does: copy the tree, substitute
             {{NAME}} in text files, rename the GUI pair src/App.{zan,html}
  compile  = build/zanc <entry> <all src/**/*.zan> --auto-stdlib
                        --package-project <repo> [--embed ...] [--emit-lib]
                        -o <out>

GUI/image/audio are pure Zan (packages/), and design .html files are runtime
assets (gen.embed -> --embed), not compiler inputs: there is no driver
library to link and no separate HTML code generator step.

  python3 scripts/test_all_templates.py                    # all templates
  python3 scripts/test_all_templates.py --filter 'gui/*'   # glob subset
  python3 scripts/test_all_templates.py --dry-run          # list commands only
  python3 scripts/test_all_templates.py --zanc build/zanc2 # pick the compiler

Scratch output goes to build/test_all_templates/<category>_<name>/.
"""

import argparse
import fnmatch
import glob
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

if __name__ == "__main__" and not sys.platform.startswith("darwin"):
    ps1 = os.path.join(ROOT, "scripts", "gate_templates.ps1")
    if os.path.exists(ps1):
        pwsh = "powershell" if sys.platform == "win32" else "pwsh"
        res = subprocess.run([pwsh, "-File", ps1] + sys.argv[1:])
        sys.exit(res.returncode)

ZANC = os.path.join(ROOT, "build", "zanc2")
WORK = os.path.join(ROOT, "build", "test_all_templates")
NAME = "TplProbe"
TEXT_EXTS = {".zan", ".proj", ".pkg", ".json", ".css", ".html", ".md", ".txt"}


def manifest_value(text, key):
    m = re.search(r"(?:^|[;\r\n])[ \t]*" + re.escape(key) + r"[ \t]*=[ \t]*([^;\r\n]*)", text)
    return m.group(1).strip() if m else ""


def scaffold(src_dir, out_dir, is_gui):
    if os.path.exists(out_dir):
        shutil.rmtree(out_dir)
    for dirpath, dirs, files in os.walk(src_dir):
        dirs[:] = [d for d in dirs if d not in {".zan-cache", ".zan-packages", ".git", "build"}]
        rel_dir = os.path.relpath(dirpath, src_dir)
        for f in files:
            rel = os.path.normpath(os.path.join(rel_dir, f))
            if rel in ("template.manifest", "manifest.txt"):
                continue
            dst = os.path.join(out_dir, rel)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            if os.path.splitext(f)[1] in TEXT_EXTS:
                with open(os.path.join(dirpath, f), encoding="utf-8") as fh:
                    body = fh.read()
                with open(dst, "w", encoding="utf-8") as fh:
                    fh.write(body.replace("{{NAME}}", NAME))
            else:
                shutil.copy2(os.path.join(dirpath, f), dst)
    if is_gui:
        for ext in ("zan", "html"):
            old = os.path.join(out_dir, "src", f"App.{ext}")
            if os.path.exists(old):
                os.rename(old, os.path.join(out_dir, "src", f"{NAME}.{ext}"))


def build_command(proj_text, out_dir):
    """Returns (command, artifact) for a scaffolded project, or raises ValueError."""
    kind = manifest_value(proj_text, "type")
    target = manifest_value(proj_text, "target") or "exe"
    entry = manifest_value(proj_text, "entry").replace("{{NAME}}", NAME)
    if kind == "gui" and entry == "src/App.zan" and os.path.exists(
            os.path.join(out_dir, "src", f"{NAME}.zan")):
        entry = f"src/{NAME}.zan"
    entry_path = os.path.join(out_dir, entry)
    if not os.path.isfile(entry_path):
        raise ValueError(f"manifest entry '{entry}' does not exist")

    # The entry is always the first input: zanc emits Main from it.
    srcs = [os.path.abspath(entry_path)]
    for z in sorted(glob.glob(os.path.join(out_dir, "src", "**", "*.zan"), recursive=True)):
        z = os.path.abspath(z)
        if z not in srcs:
            srcs.append(z)

    args = ["--auto-stdlib", "--package-project", ROOT]
    # A source checkout may have the standalone package repositories but no
    # restored SDK. Prefer the restored SDK whenever it exists.
    split = os.path.abspath(os.path.join(ROOT, "..", "zan-packages-split"))
    if (not os.path.isdir(os.path.join(ROOT, "packages")) and
            os.path.isfile(os.path.join(split, "zan-gui", "zan.pkg"))):
        args += ["--pkg-dir", split]
    embeds = manifest_value(proj_text, "gen.embed")
    for res in filter(None, (r.strip() for r in embeds.split(","))):
        res = res.replace("{{NAME}}", NAME)
        args += ["--embed", f"{os.path.join(out_dir, res)}={res}"]
    if kind == "web":
        artifact = os.path.join(out_dir, "site")
        args += ["--target", "web", "--publish"]
    elif target == "dll":
        artifact = os.path.join(out_dir, "out.dylib")
        args.append("--emit-lib")
    else:
        artifact = os.path.join(out_dir, "out")

    compiler = [ZANC]
    check = os.path.join(artifact, "app.wasm") if kind == "web" else artifact
    return compiler + srcs + ["-o", artifact] + args, check


def main():
    global ZANC
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[1])
    ap.add_argument("--filter", default="", help="glob on <category>/<name>, e.g. 'gui/*'")
    ap.add_argument("--dry-run", action="store_true", help="scaffold and print commands only")
    ap.add_argument("--timeout", type=int, default=600, help="seconds per compile")
    ap.add_argument("--zanc", default=ZANC, help="compiler to build with (default: build/zanc2)")
    opts = ap.parse_args()
    ZANC = os.path.abspath(opts.zanc)

    if not os.path.exists(ZANC):
        print(f"Error: {ZANC} not found (build zanc first)")
        return 2

    projs = sorted(glob.glob(os.path.join(ROOT, "templates", "*", "*", "zan.proj")))
    selected = []
    for proj in projs:
        rel = os.path.relpath(os.path.dirname(proj), os.path.join(ROOT, "templates"))
        if not opts.filter or fnmatch.fnmatchcase(rel, opts.filter):
            selected.append((rel, proj))
    if not selected:
        print(f"no templates matched --filter '{opts.filter}'")
        return 1

    os.makedirs(WORK, exist_ok=True)
    results = {}
    for rel, proj in selected:
        src_dir = os.path.dirname(proj)
        out_dir = os.path.join(WORK, rel.replace("/", "_"))
        with open(proj, encoding="utf-8") as fh:
            proj_text = fh.read()
        if re.search(r"(?:^|[;\r\n])[ \t]*(platform|publishPlatforms)[ \t]*=[ \t]*[^; \t\r\n]",
                     proj_text):
            results[rel] = ("FAIL", "template must not pin a platform")
            print(f"[FAIL] {rel}: {results[rel][1]}")
            continue
        scaffold(src_dir, out_dir, manifest_value(proj_text, "type") == "gui")
        try:
            cmd, artifact = build_command(proj_text, out_dir)
        except ValueError as ex:
            results[rel] = ("FAIL", str(ex))
            print(f"[FAIL] {rel}: {ex}")
            continue
        if opts.dry_run:
            print(f"[DRY] {rel}: " + " ".join(cmd))
            results[rel] = ("DRY", None)
            continue
        try:
            comp = subprocess.run(cmd, cwd=out_dir, capture_output=True, text=True,
                                  timeout=opts.timeout)
            rc, log = comp.returncode, (comp.stderr or "") + (comp.stdout or "")
        except subprocess.TimeoutExpired:
            rc, log = "timeout", f"timed out after {opts.timeout}s"
        with open(os.path.join(out_dir, "build.log"), "w", encoding="utf-8") as fh:
            fh.write(log)
        if rc == 0 and (not os.path.isfile(artifact) or os.path.getsize(artifact) == 0):
            rc = f"compiler exited 0 but artifact is missing/empty: {artifact}"
        if rc == 0:
            results[rel] = ("PASS", None)
            print(f"[PASS] {rel} -> {artifact}")
        else:
            tail = "\n".join(log.strip().splitlines()[-8:])
            results[rel] = ("FAIL", rc)
            print(f"[FAIL] {rel} ({rc}; log={out_dir}/build.log)\n{tail}")

    total = len(results)
    passed = sum(1 for s, _ in results.values() if s in ("PASS", "DRY"))
    print("\n==================================================")
    print(f"Overall Result: {passed}/{total} templates "
          f"{'listed' if opts.dry_run else 'PASS'}")
    print("==================================================")
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
