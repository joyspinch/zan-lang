#!/usr/bin/env python3
"""Verify that runnable Zan/C# code blocks in README.md and README.zh-CN.md
compile and run cleanly in both default and --publish modes, and that READMEs
do not reintroduce known stale claims (copy-on-write collections, Stage0 C).
"""

import argparse
import os
import platform
import re
import subprocess
import sys
import tempfile

FENCE_RE = re.compile(r"```(?:csharp|zan)\r?\n(.*?)```", re.DOTALL)

FORBIDDEN_PHRASES = [
    ("copy-on-write", "README claims copy-on-write collections (SPEC.md defines shared references)"),
    ("写时复制", "README.zh-CN claims 写时复制 collections (SPEC.md defines shared references)"),
    ("*_c/", "README references retired Stage0 C *_c/ directory"),
]


def check_readme(zanc, repo_root, readme_rel, work_root):
    path = os.path.join(repo_root, readme_rel)
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()

    lower = text.lower()
    for phrase, reason in FORBIDDEN_PHRASES:
        if phrase.lower() in lower:
            raise AssertionError(f"{readme_rel}: {reason} (found {phrase!r})")

    blocks = [m.group(1) for m in FENCE_RE.finditer(text)]
    runnable = [b for b in blocks if "static void Main" in b]
    if not runnable:
        raise AssertionError(f"{readme_rel}: expected at least one runnable Main example")

    exe_ext = ".exe" if platform.system() == "Windows" else ""
    os.makedirs(work_root, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="readme_ex_", dir=work_root) as tmp:
        for idx, code in enumerate(runnable):
            src = os.path.join(tmp, f"ex_{idx}.zan")
            with open(src, "w", encoding="utf-8") as f:
                f.write(code)
            outputs = {}
            for mode, extra in [("default", []), ("publish", ["--publish"])]:
                exe = os.path.join(tmp, f"ex_{idx}_{mode}{exe_ext}")
                cmd = [zanc, src, "--auto-stdlib", *extra, "-o", exe]
                comp = subprocess.run(cmd, cwd=repo_root, capture_output=True, text=True)
                if comp.returncode != 0:
                    raise AssertionError(
                        f"{readme_rel} block #{idx} ({mode}) failed to compile:\n"
                        f"CMD: {' '.join(cmd)}\nSTDOUT:\n{comp.stdout}\nSTDERR:\n{comp.stderr}"
                    )
                run = subprocess.run([exe], cwd=tmp, capture_output=True, text=True)
                if run.returncode != 0:
                    raise AssertionError(
                        f"{readme_rel} block #{idx} ({mode}) exited {run.returncode}:\n"
                        f"STDOUT:\n{run.stdout}\nSTDERR:\n{run.stderr}"
                    )
                if not run.stdout.strip():
                    raise AssertionError(f"{readme_rel} block #{idx} ({mode}) produced empty stdout")
                outputs[mode] = run.stdout
            if outputs["default"] != outputs["publish"]:
                raise AssertionError(
                    f"{readme_rel} block #{idx} output mismatch between default and publish:\n"
                    f"default: {outputs['default']!r}\npublish: {outputs['publish']!r}"
                )
    return len(runnable)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--zanc", required=True)
    parser.add_argument("--root", required=True)
    parser.add_argument("--work", required=True)
    args = parser.parse_args()

    total = 0
    for rel in ("README.md", "README.zh-CN.md"):
        count = check_readme(args.zanc, args.root, rel, args.work)
        total += count
        print(f"OK: {rel} ({count} runnable example(s) verified in default & --publish)")
    print(f"PASSED: {total} README example(s) compiled and ran cleanly.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
