#!/usr/bin/env python3
"""
Compile and verify zero ARC memory leaks across every shipped example under examples/.

Symmetric to scripts/test_all_templates.py, this runner compiles all 15 example
projects (17 build targets across CLI, 3D, GUI desktop, and WebAssembly) into
isolated scratch directories under build/test_all_examples/, executes headless
runtime probes with `--check-leaks` for native targets, and verifies non-empty
published bundles for `--target web --publish` targets.

  python3 scripts/test_all_examples.py                         # all 15 examples (17 targets)
  python3 scripts/test_all_examples.py --filter 'gui_*'        # glob subset
  python3 scripts/test_all_examples.py --compile-only          # skip runtime probes
  python3 scripts/test_all_examples.py --dry-run               # list build commands only
  python3 scripts/test_all_examples.py --zanc build/zanc       # pick compiler binary
"""

import argparse
import fnmatch
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import zlib

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "build" / "test_all_examples"
EXE_SUFFIX = ".exe" if os.name == "nt" else ""


def default_zanc() -> Path:
    z1 = ROOT / "build" / f"zanc{EXE_SUFFIX}"
    if z1.is_file():
        return z1
    return ROOT / "build" / f"zanc2{EXE_SUFFIX}"


def build_env() -> dict:
    env = dict(os.environ)
    if sys.platform == "darwin":
        llvm_bins = [
            "/Users/qq/.homebrew/bin",
            "/Users/qq/.homebrew/opt/llvm/bin",
            "/Users/qq/.homebrew/opt/lld/bin",
            "/opt/homebrew/bin",
            "/opt/homebrew/opt/llvm/bin",
            "/opt/homebrew/opt/lld/bin",
        ]
        hb_libs = [
            "/Users/qq/.homebrew/opt/llvm/lib",
            "/Users/qq/.homebrew/lib",
            "/opt/homebrew/opt/llvm/lib",
            "/opt/homebrew/lib",
        ]
        bins = [p for p in llvm_bins if os.path.isdir(p)]
        if bins:
            env["PATH"] = os.pathsep.join(bins + [env.get("PATH", "")])
        libs = [p for p in hb_libs if os.path.isdir(p)]
        if libs:
            cur = env.get("DYLD_LIBRARY_PATH", "")
            env["DYLD_LIBRARY_PATH"] = os.pathsep.join(libs + ([cur] if cur else []))
            cur_lp = env.get("LIBRARY_PATH", "")
            env["LIBRARY_PATH"] = os.pathsep.join(libs + ([cur_lp] if cur_lp else []))
        for cand in (
            "/Users/qq/.homebrew/opt/llvm/lib/libLLVM.dylib",
            "/opt/homebrew/opt/llvm/lib/libLLVM.dylib",
        ):
            if os.path.isfile(cand):
                env.setdefault("ZAN_LLVM_LIB", cand)
                break
    return env


def write_silhouette_png(path: Path, width: int = 24, height: int = 32) -> None:
    """Write a minimal valid 8-bit RGBA PNG silhouette with transparent background."""
    rows = []
    cx = width / 2.0
    for y in range(height):
        t = y / max(1, height - 1)
        half_w = 3.0 + 5.0 * (0.5 + 0.5 * (1.0 - abs(2.0 * t - 1.0)))
        row = bytearray([0])  # filter type 0
        for x in range(width):
            inside = abs((x + 0.5) - cx) <= half_w
            if inside:
                row.extend((30, 40, 55, 255))
            else:
                row.extend((0, 0, 0, 0))
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def zan_sources(directory: Path, entry: Path) -> list[str]:
    srcs = [str(entry.resolve())]
    for z in sorted(directory.rglob("*.zan")):
        zr = str(z.resolve())
        if zr not in srcs:
            srcs.append(zr)
    return srcs


def chart_embed_args(charts_dir: Path) -> list[str]:
    args = ["--embed", f"{charts_dir / 'charts-registry.json'}=charts-registry.json"]
    for p in sorted((charts_dir / "options").glob("*.json")):
        args.extend(["--embed", f"{p}=options/{p.name}"])
    for p in sorted((charts_dir / "maps").glob("*.geojson")):
        args.extend(["--embed", f"{p}=maps/{p.name}"])
    return args


def build_specs() -> list[dict]:
    """Return ordered compile + runtime verification specs covering all 15 examples."""
    ex = ROOT / "examples"
    pkg_flags = ["--auto-stdlib", "--stdlib-path", str(ROOT / "stdlib"), "--pkg-dir", str(ROOT / "packages")]

    specs = [
        {
            "id": "activex/DictionaryDemo",
            "kind": "native",
            "srcs": [str((ex / "activex" / "DictionaryDemo.zan").resolve())],
            "proj": ex / "activex",
            "extra": [],
            "runs": [
                {
                    "args": [],
                    "rc": (0,) if os.name == "nt" else None,
                    "expect_sub": None if os.name == "nt" else "PlatformNotSupportedException",
                }
            ],
        },
        {
            "id": "activex/SystemMonitorDemo",
            "kind": "native",
            "srcs": [str((ex / "activex" / "SystemMonitorDemo.zan").resolve())],
            "proj": ex / "activex",
            "extra": [],
            "runs": [] if os.name == "nt" else [{"args": [], "rc": (0,), "expect_sub": "ActiveX requires Windows"}],
        },
        {
            "id": "byte_decoder",
            "kind": "native",
            "srcs": zan_sources(ex / "byte_decoder", ex / "byte_decoder" / "ByteDecoderCli.zan"),
            "proj": ex / "byte_decoder",
            "extra": [],
            "runs": [
                {"args": [], "rc": (2,), "expect_sub": "usage: byte_decoder"},
                {"args": ["missing.safetensors", "hello", "4"], "rc": (1,), "expect_sub": "byte_decoder:"},
            ],
        },
        {
            "id": "desktop_companion",
            "kind": "native",
            "srcs": zan_sources(ex / "desktop_companion" / "src", ex / "desktop_companion" / "src" / "DesktopCompanion.zan"),
            "proj": ex / "desktop_companion",
            "extra": [
                "--embed",
                f"{ex / 'desktop_companion' / 'src' / 'PetOverlay.html'}=src/PetOverlay.html",
                "--embed",
                f"{ex / 'desktop_companion' / 'src' / 'CompanionPanel.html'}=src/CompanionPanel.html",
            ],
            "runs": [{"args": ["--self-test"], "rc": (0,), "expect_sub": "PASS DesktopCompanion Self-Test"}],
        },
        {
            "id": "digital_twin_monitor",
            "kind": "native",
            "srcs": zan_sources(
                ex / "digital_twin_monitor" / "src",
                ex / "digital_twin_monitor" / "src" / "DigitalTwinMonitor.zan",
            ),
            "proj": ex / "digital_twin_monitor",
            "extra": [],
            "runs": [
                {
                    "args_fn": lambda out_dir: [
                        "--self-test",
                        str(out_dir / "twin_overview.png"),
                        str(out_dir / "twin_drawer.png"),
                    ],
                    "rc": (0,),
                    "expect_sub": "PASS DigitalTwinMonitor Self-Test",
                    "expect_files": ["twin_overview.png", "twin_drawer.png"],
                }
            ],
        },
        {
            "id": "gui_charts",
            "kind": "native",
            "srcs": zan_sources(ex / "gui_charts", ex / "gui_charts" / "Charts.zan"),
            "proj": ex / "gui_charts",
            "extra": chart_embed_args(ex / "gui_charts"),
            "runs": [
                {
                    "args": ["--parsecheck"],
                    "cwd_out": True,
                    "rc": (0,),
                    "expect_files": ["_scratch/parsecheck.txt"],
                },
                {
                    "args": ["--census"],
                    "cwd_out": True,
                    "rc": (0,),
                    "expect_files": ["_scratch/census.txt"],
                    "forbid_file_sub": ("_scratch/census.txt", "EMPTY "),
                },
            ],
        },
        {
            "id": "gui_gallery",
            "kind": "native",
            "srcs": zan_sources(ex / "gui_gallery" / "src", ex / "gui_gallery" / "src" / "GuiGallery.zan"),
            "proj": ex / "gui_gallery",
            "extra": [],
            "runs": [{"args": ["--self-test"], "rc": (0,), "expect_sub": "PASS GuiGallery Self-Test"}],
        },
        {
            "id": "hikvision_vms",
            "kind": "native",
            "srcs": zan_sources(ex / "hikvision_vms" / "src", ex / "hikvision_vms" / "src" / "HikvisionVms.zan"),
            "proj": ex / "hikvision_vms",
            "extra": [
                "--embed",
                f"{ex / 'hikvision_vms' / 'src' / 'HikvisionVms.html'}=src/HikvisionVms.html",
            ],
            "runs": [{"args": ["--self-test"], "rc": (0,), "expect_sub": "PASS HikvisionVms Self-Test"}],
        },
        {
            "id": "image_to_profile",
            "kind": "native",
            "srcs": zan_sources(ex / "image_to_profile", ex / "image_to_profile" / "ImageToProfile.zan"),
            "proj": ex / "image_to_profile",
            "extra": [],
            "prep_fn": lambda out_dir: write_silhouette_png(out_dir / "front_fixture.png"),
            "runs": [
                {
                    "args_fn": lambda out_dir: [
                        str(out_dir / "front_fixture.png"),
                        "-",
                        "1.8",
                        "0.55",
                        "8",
                        str(out_dir / "GeneratedProfile.zan"),
                    ],
                    "rc": (0,),
                    "expect_sub": "front max px =",
                    "expect_files": ["GeneratedProfile.zan"],
                }
            ],
        },
        {
            "id": "qipao",
            "kind": "native",
            "srcs": zan_sources(ex / "qipao", ex / "qipao" / "Qipao.zan"),
            "proj": ex / "qipao",
            "extra": [],
            "runs": [
                {
                    "args_fn": lambda out_dir: [str(out_dir / "Lan")],
                    "rc": (0,),
                    "expect_files": ["Lan.png", "Lan-face.png", "Lan-clay.png"],
                }
            ],
        },
        {
            "id": "render3d_universal_showcase",
            "kind": "native",
            "srcs": zan_sources(
                ex / "render3d_universal_showcase",
                ex / "render3d_universal_showcase" / "Render3DUniversalShowcase.zan",
            ),
            "proj": ex / "render3d_universal_showcase",
            "extra": [],
            "runs": [{"args": [], "rc": (0,), "expect_sub": "[Metal-MSL-Contract] OK"}],
        },
        {
            "id": "render_stutter_free_demo",
            "kind": "native",
            "srcs": zan_sources(
                ex / "render_stutter_free_demo",
                ex / "render_stutter_free_demo" / "RenderStutterFreeDemo.zan",
            ),
            "proj": ex / "render_stutter_free_demo",
            "extra": ["-D", "ZAN_GUI_WITH_CPU"],
            "runs": [{"args": ["--bench", "20"], "rc": (0,), "expect_sub": "RESULT: PASS"}],
        },
        {
            "id": "web_canvas",
            "kind": "web",
            "srcs": [str((ex / "web_canvas" / "Reading.zan").resolve())],
            "proj": ROOT,
            "extra": ["--target", "web", "--web-canvas", "--publish"],
            "artifact_rel": "site/app.wasm",
            "out_arg_rel": "site",
        },
        {
            "id": "web_components/Tracker",
            "kind": "web_module",
            "srcs": [str((ex / "web_components" / "Tracker.zan").resolve())],
            "proj": ROOT,
            "extra": ["--target", "web", "--publish", "--web-component", "book-tracker"],
            "artifact_rel": "tracker",
            "out_arg_rel": "tracker",
        },
        {
            "id": "web_components/Board",
            "kind": "web",
            "srcs": [str((ex / "web_components" / "Board.zan").resolve())],
            "proj": ROOT,
            "extra_fn": lambda work_root: [
                "--target",
                "web",
                "--publish",
                "--web-module",
                str(work_root / "web_components_Tracker" / "tracker"),
            ],
            "artifact_rel": "site/app.wasm",
            "out_arg_rel": "site",
        },
        {
            "id": "web_counter/native",
            "kind": "native",
            "srcs": [str((ex / "web_counter" / "Counter.zan").resolve())],
            "proj": ex / "web_counter",
            "extra": [
                "--embed",
                f"{ex / 'web_counter' / 'Counter.html'}=Counter.html",
                "--embed",
                f"{ex / 'web_counter' / 'Counter.css'}=Counter.css",
            ],
            "runs": [],
        },
        {
            "id": "web_counter/web",
            "kind": "web",
            "srcs": [str((ex / "web_counter" / "Counter.zan").resolve())],
            "proj": ex / "web_counter",
            "extra": ["--target", "web", "--publish"],
            "artifact_rel": "site/app.wasm",
            "out_arg_rel": "site",
        },
    ]
    for s in specs:
        s["pkg_flags"] = pkg_flags
    return specs


def verify_no_leaks(combined: str, leak_log: Path) -> str | None:
    text = combined
    if leak_log.is_file():
        text += "\n" + leak_log.read_text(encoding="utf-8", errors="replace")
    low = text.lower()
    if "memory leak detected" in low:
        return "ARC memory leak detected:\n" + "\n".join(text.strip().splitlines()[-16:])
    if "arc integrity failure" in low:
        return "ARC integrity failure:\n" + "\n".join(text.strip().splitlines()[-16:])
    return None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[1])
    ap.add_argument("--filter", default="", help="glob filter on target id, e.g. 'gui_*' or 'web_*'")
    ap.add_argument("--compile-only", action="store_true", help="compile targets without running headless probes")
    ap.add_argument("--dry-run", action="store_true", help="print compile commands only")
    ap.add_argument("--keep-work", action="store_true", help="retain build/test_all_examples scratch outputs")
    ap.add_argument("--timeout", type=int, default=300, help="seconds per compile or runtime probe")
    ap.add_argument("--zanc", type=Path, default=default_zanc(), help="path to zanc compiler executable")
    opts = ap.parse_args()

    zanc = opts.zanc.resolve()
    if not zanc.is_file():
        print(f"Error: compiler not found at {zanc}", file=sys.stderr)
        return 2

    specs = build_specs()
    selected = [s for s in specs if not opts.filter or fnmatch.fnmatchcase(s["id"], opts.filter)]
    # Ensure web_components/Tracker runs before web_components/Board if Board is selected
    if any(s["id"] == "web_components/Board" for s in selected) and not any(
        s["id"] == "web_components/Tracker" for s in selected
    ):
        tracker = next(s for s in specs if s["id"] == "web_components/Tracker")
        selected.insert(0, tracker)

    if not selected:
        print(f"No example targets matched --filter '{opts.filter}'", file=sys.stderr)
        return 1

    env = build_env()
    WORK.mkdir(parents=True, exist_ok=True)
    results: dict[str, tuple[str, str | None]] = {}

    try:
        for spec in selected:
            tid = spec["id"]
            out_dir = WORK / tid.replace("/", "_")
            if out_dir.exists():
                shutil.rmtree(out_dir)
            out_dir.mkdir(parents=True, exist_ok=True)
            (out_dir / "_scratch").mkdir(parents=True, exist_ok=True)

            extra = list(spec.get("extra", []))
            if "extra_fn" in spec:
                extra.extend(spec["extra_fn"](WORK))

            if spec["kind"] == "native":
                out_arg = out_dir / f"out{EXE_SUFFIX}"
                artifact = out_arg
                leak_flags = ["--check-leaks"]
            else:
                out_arg = out_dir / spec["out_arg_rel"]
                artifact = out_dir / spec["artifact_rel"]
                leak_flags = []

            cmd = (
                [str(zanc)]
                + spec["srcs"]
                + spec["pkg_flags"]
                + ["--package-project", str(spec["proj"].resolve())]
                + extra
                + leak_flags
                + ["-o", str(out_arg)]
            )

            if opts.dry_run:
                print(f"[DRY] {tid}: " + " ".join(cmd), flush=True)
                results[tid] = ("DRY", None)
                continue

            try:
                comp = subprocess.run(cmd, cwd=ROOT, env=env, capture_output=True, text=True, timeout=opts.timeout)
                rc = comp.returncode
                log = (comp.stdout or "") + "\n" + (comp.stderr or "")
            except subprocess.TimeoutExpired:
                results[tid] = ("FAIL", f"compile timed out after {opts.timeout}s")
                print(f"[FAIL] {tid}: {results[tid][1]}", flush=True)
                continue

            (out_dir / "build.log").write_text(log, encoding="utf-8")
            if rc != 0:
                tail = "\n".join(log.strip().splitlines()[-12:])
                results[tid] = ("FAIL", f"compile rc={rc}")
                print(f"[FAIL] {tid} (compile rc={rc}):\n{tail}", flush=True)
                continue

            if spec["kind"] == "web_module":
                has_files = out_arg.exists() and (
                    out_arg.is_file() or any(p.is_file() and p.stat().st_size > 0 for p in out_arg.rglob("*"))
                )
                if not has_files:
                    results[tid] = ("FAIL", f"missing web component output at {out_arg}")
                    print(f"[FAIL] {tid}: {results[tid][1]}", flush=True)
                    continue
            else:
                if not artifact.is_file() or artifact.stat().st_size == 0:
                    results[tid] = ("FAIL", f"missing or empty artifact: {artifact}")
                    print(f"[FAIL] {tid}: {results[tid][1]}", flush=True)
                    continue

            # Run headless --check-leaks probes for native targets
            run_err = None
            runs = [] if opts.compile_only else spec.get("runs", [])
            if runs and "prep_fn" in spec:
                spec["prep_fn"](out_dir)

            for r_idx, r_spec in enumerate(runs, 1):
                r_args = r_spec["args_fn"](out_dir) if "args_fn" in r_spec else list(r_spec.get("args", []))
                run_cwd = out_dir if r_spec.get("cwd_out") else ROOT
                leak_log = out_dir / f"leak_{r_idx}.log"
                run_env = dict(env, ZAN_LEAK_LOG=str(leak_log))
                try:
                    proc = subprocess.run(
                        [str(artifact), *r_args],
                        cwd=run_cwd,
                        env=run_env,
                        capture_output=True,
                        text=True,
                        timeout=opts.timeout,
                    )
                except subprocess.TimeoutExpired:
                    run_err = f"runtime probe #{r_idx} timed out after {opts.timeout}s"
                    break

                r_out = (proc.stdout or "") + "\n" + (proc.stderr or "")
                (out_dir / f"run_{r_idx}.log").write_text(r_out, encoding="utf-8")

                leak_issue = verify_no_leaks(r_out, leak_log)
                if leak_issue:
                    run_err = f"probe #{r_idx} {leak_issue}"
                    break

                expected_rcs = r_spec.get("rc")
                if expected_rcs is not None and proc.returncode not in expected_rcs:
                    tail = "\n".join(r_out.strip().splitlines()[-12:])
                    run_err = f"probe #{r_idx} expected rc in {expected_rcs}, got {proc.returncode}:\n{tail}"
                    break

                expect_sub = r_spec.get("expect_sub")
                if expect_sub and expect_sub not in r_out:
                    tail = "\n".join(r_out.strip().splitlines()[-12:])
                    run_err = f"probe #{r_idx} missing expected output {expect_sub!r}:\n{tail}"
                    break

                for rel_f in r_spec.get("expect_files", []):
                    fp = out_dir / rel_f
                    if not fp.is_file() or fp.stat().st_size == 0:
                        run_err = f"probe #{r_idx} did not produce non-empty {rel_f}"
                        break
                if run_err:
                    break

                forbid = r_spec.get("forbid_file_sub")
                if forbid:
                    rel_f, bad_token = forbid
                    body = (out_dir / rel_f).read_text(encoding="utf-8", errors="replace")
                    if bad_token in body:
                        run_err = f"probe #{r_idx} found forbidden {bad_token!r} in {rel_f}:\n{body}"
                        break

            if run_err:
                results[tid] = ("FAIL", run_err)
                print(f"[FAIL] {tid}: {run_err}", flush=True)
            else:
                probe_tag = f"compile + {len(runs)} leak-free probe(s)" if runs else "compile"
                results[tid] = ("PASS", None)
                print(f"[PASS] {tid} ({probe_tag})", flush=True)
    finally:
        if not opts.keep_work and not opts.dry_run and all(s == "PASS" for s, _ in results.values()):
            shutil.rmtree(WORK, ignore_errors=True)

    total = len(results)
    passed = sum(1 for s, _ in results.values() if s in ("PASS", "DRY"))
    print("\n==================================================", flush=True)
    print(
        f"Overall Result: {passed}/{total} example targets {'listed' if opts.dry_run else 'PASS (0 ARC leaks)'}",
        flush=True,
    )
    print("==================================================", flush=True)
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
