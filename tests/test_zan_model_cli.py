"""End-to-end automated regression suite for `tools/zan-model` CLI.

Compiles `tools/zan-model/ModelTool.zan` + `Studio.zan` + `StudioVertex.zan` with `--check-leaks`
and verifies:
1. Every CLI invocation exits with the expected code (0 pass, 3 QA/tolerance gate fail,
   1 runtime/input fail, 2 usage fail) and emits zero ARC memory-leak or integrity errors.
2. `tools/zan-model/vase.pipe` passes `qa --craftsmanship` with zero `NEAR_GAP`,
   zero `INTERSECTING`, zero `floatingParts`, and 3 exact `CONTACT` pairs, plus valid PNG preview.
3. `tools/zan-model/crh380a.pipe` preserves legacy `inspect` & `verify` contracts while
   `qa` rejects its open decorative boundary edges (rc=3) and `step` refuses non-manifold shells (rc=1).
4. `.pipe` v2 parametric assembly (`units`, `let`, `def`, `for`, `on`, `align`, `cut_at`,
   half-edge semantic `chamfer` / `fillet`) passes `qa --craftsmanship` and `--summary`, while
   synthetic `NEAR_GAP` floating and `INTERSECTING` fixtures are rejected by `qa --craftsmanship` (rc=3).
5. `step`, `3mf` (with PKWARE ZIP CRC-32 + XML verification + `.3mf` round-trip `qa` and `preview`),
   `blueprint` (4-panel HLR SVG + bore diameter callouts + dark/iso-hidden options), and extension-routed
   `export` (`.step`, `.3mf`, `.svg`, `.glb`, `.obj`) produce standards-compliant outputs.
"""
import argparse
from contextlib import ExitStack
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)


def build_env():
    env = dict(os.environ)
    if sys.platform == "darwin":
        llvm_bins = ["/Users/qq/.homebrew/opt/llvm/bin", "/opt/homebrew/opt/llvm/bin"]
        llvm_libs = ["/Users/qq/.homebrew/opt/llvm/lib", "/opt/homebrew/opt/llvm/lib"]
        path_parts = [p for p in llvm_bins if os.path.isdir(p)]
        if path_parts:
            env["PATH"] = os.pathsep.join(path_parts + [env.get("PATH", "")])
        lib_parts = [p for p in llvm_libs if os.path.isdir(p)]
        if lib_parts:
            cur = env.get("DYLD_LIBRARY_PATH", "")
            env["DYLD_LIBRARY_PATH"] = os.pathsep.join(lib_parts + ([cur] if cur else []))
    return env


def resolve_pkg_dirs(root: Path, explicit_pkg_dir: Path | None) -> list[Path]:
    if explicit_pkg_dir is not None:
        return [explicit_pkg_dir.resolve()]
    locked_pkgs = root / "packages"
    if (locked_pkgs / "Zan.Modeling" / "src" / "Zan" / "Modeling" / "Exchange").is_dir():
        return [locked_pkgs.resolve()]
    sibling_split = root.parent / "zan-packages-split"
    if (sibling_split / "zan-modeling" / "src" / "Zan" / "Modeling" / "Exchange").is_dir():
        return [sibling_split.resolve()]
    if locked_pkgs.is_dir():
        return [locked_pkgs.resolve()]
    return []


def compile_zan_model_leaks(zanc: Path, root: Path, out_exe: Path, pkg_dirs: list[Path], env: dict):
    out_exe.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        str(zanc),
        str(root / "tools" / "zan-model" / "ModelTool.zan"),
        str(root / "tools" / "zan-model" / "Studio.zan"),
        str(root / "tools" / "zan-model" / "StudioVertex.zan"),
        "--auto-stdlib",
        "--stdlib-path",
        str(root / "stdlib"),
        "--package-project",
        str(root),
    ]
    for pd in pkg_dirs:
        cmd.extend(["--pkg-dir", str(pd)])
    cmd.extend(["-O2", "--check-leaks", "-o", str(out_exe)])
    res = subprocess.run(cmd, cwd=root, env=env, capture_output=True, text=True, timeout=240)
    if res.returncode != 0:
        raise AssertionError(
            f"Failed to compile zan-model with --check-leaks (rc={res.returncode}):\n"
            f"{res.stdout}\n{res.stderr}"
        )


class CliRunner:
    def __init__(self, exe: Path, root: Path, work: Path, env: dict):
        self.exe = exe
        self.root = root
        self.work = work
        self.env = env
        self.call_index = 0

    def run(self, args: list[str], expected_rc: int = 0) -> str:
        self.call_index += 1
        leak_log = self.work / f"leak_{self.call_index}.log"
        run_env = dict(self.env, ZAN_LEAK_LOG=str(leak_log))
        res = subprocess.run(
            [str(self.exe), *args],
            cwd=self.root,
            env=run_env,
            capture_output=True,
            text=True,
            timeout=120,
        )
        combined = res.stdout + "\n" + res.stderr
        if leak_log.is_file():
            combined += "\n" + leak_log.read_text(encoding="utf-8", errors="replace")
        low = combined.lower()
        check("memory leak detected" not in low, f"Memory leak in {args}:\n{combined}")
        check("arc integrity failure" not in low, f"ARC integrity failure in {args}:\n{combined}")
        check(
            res.returncode == expected_rc,
            f"Expected exit code {expected_rc}, got {res.returncode} for {args}:\n{combined}",
        )
        return res.stdout.strip()

    def run_json(self, args: list[str], expected_rc: int = 0) -> dict:
        out = self.run(args, expected_rc=expected_rc)
        try:
            return json.loads(out)
        except json.JSONDecodeError as exc:
            raise AssertionError(f"Invalid JSON output for {args}:\n{out}") from exc


def verify_png_file(path: Path, expected_w: int, expected_h: int):
    check(path.is_file() and path.stat().st_size > 256, f"Missing or empty PNG: {path}")
    header = path.read_bytes()[:24]
    check(header[:8] == b"\x89PNG\r\n\x1a\n", f"Invalid PNG magic in {path}")
    check(header[12:16] == b"IHDR", f"Missing IHDR chunk in {path}")
    w, h = struct.unpack(">II", header[16:24])
    check((w, h) == (expected_w, expected_h), f"Expected {expected_w}x{expected_h} PNG, got {w}x{h}")


def exercise_cli_usage_and_errors(cli: CliRunner, work: Path):
    help_out = cli.run(["--help"], expected_rc=0)
    check("zan-model qa" in help_out and "zan-model step" in help_out, help_out)
    cli.run([], expected_rc=2)
    cli.run(["inspect", "tools/zan-model/vase.pipe", "--unknown-flag"], expected_rc=2)
    missing_err = cli.run(["inspect", str(work / "does_not_exist.pipe")], expected_rc=1)
    check("does not exist" in missing_err.lower(), missing_err)


def exercise_vase_craftsmanship(cli: CliRunner, work: Path):
    qa = cli.run_json(["qa", "tools/zan-model/vase.pipe", "--craftsmanship"], expected_rc=0)
    check(qa["valid"] is True and qa["watertight"] is True, qa)
    check(qa["cleanCraftsmanship"] is True, qa)
    check(qa["parts"] == 4 and qa["shells"] == 4 and qa["eulerGenus"] == 0, qa)
    check(qa["boundaryEdges"] == 0 and qa["nonManifoldEdges"] == 0, qa)
    check(qa["contactCount"] == 3 and qa["nearGapCount"] == 0 and qa["intersectingCount"] == 0, qa)
    check(qa["floatingParts"] == [], qa)
    names = [p["name"] for p in qa["partDetails"]]
    check(names == ["vessel", "collar", "foot", "plinth"], names)

    vase_png = work / "vase_preview.png"
    prev = cli.run_json(["preview", "tools/zan-model/vase.pipe", str(vase_png)], expected_rc=0)
    check(prev["parts"] == 4 and len(prev["sizeXYZ"]) == 3, prev)
    verify_png_file(vase_png, 1600, 1024)

    vase_step = cli.run_json(["step", "tools/zan-model/vase.pipe", str(work / "vase.step")], expected_rc=0)
    check(
        vase_step["validClosedBrep"] is True
        and vase_step["solids"] == 4
        and vase_step["unresolvedRefs"] == 0
        and vase_step["unpairedEdgeCurves"] == 0,
        vase_step,
    )
    vase_3mf = work / "vase.3mf"
    mf = cli.run_json(["3mf", "tools/zan-model/vase.pipe", str(vase_3mf)], expected_rc=0)
    check(mf["roundTripVerified"] is True and mf["watertight"] is True and mf["parts"] == 4, mf)
    vase_rt_qa = cli.run_json(["qa", str(vase_3mf), "--craftsmanship"], expected_rc=0)
    check(vase_rt_qa["cleanCraftsmanship"] is True and vase_rt_qa["contactCount"] == 3, vase_rt_qa)

    vase_svg = work / "vase.svg"
    svg = cli.run_json(["blueprint", "tools/zan-model/vase.pipe", str(vase_svg)], expected_rc=0)
    check(svg["watertight"] is True and svg["visibleSegments"] > 100 and vase_svg.is_file(), svg)


def exercise_legacy_crh380a(cli: CliRunner, work: Path):
    info = cli.run_json(["inspect", "tools/zan-model/crh380a.pipe"], expected_rc=0)
    check(info["parts"] == 176 and info["vertices"] == 50468 and info["triangles"] == 93580, info)
    sx, sy, sz = info["sizeXYZ"]
    check(abs(sx - 3.38) < 1e-3 and abs(sy - 3.7) < 1e-3 and abs(sz - 26.5) < 1e-3, info["sizeXYZ"])

    cli.run(["verify", "tools/zan-model/crh380a.pipe", "3.38", "3.7", "26.5", "0.001"], expected_rc=0)
    cli.run(["verify", "tools/zan-model/crh380a.pipe", "3.38", "3.7", "24.0", "0.001"], expected_rc=3)

    open_qa = cli.run_json(["qa", "tools/zan-model/crh380a.pipe", "--no-contacts"], expected_rc=3)
    check(open_qa["watertight"] is False and open_qa["boundaryEdges"] > 0, open_qa)

    bad_step = work / "crh_open_fail.step"
    err = cli.run(["step", "tools/zan-model/crh380a.pipe", str(bad_step)], expected_rc=1)
    check("watertight manifold" in err.lower(), err)
    check(not bad_step.exists(), "Open-shell STEP failure must not leave a partial .step file")


def exercise_cad_qa_and_exporters(cli: CliRunner, work: Path):
    mount_pipe = work / "mount.pipe"
    mount_pipe.write_text(
        'units("mm")\n'
        "let plate_w = 120\n"
        "let plate_d = 80\n"
        "let plate_h = 12\n"
        "def boss(r, h) = cylinder(r, h, 24) | chamfer(\"top_rim\", 1.5)\n"
        "@drill = cylinder(5, 30, 24)\n"
        "plate = box(plate_w, plate_h, plate_d)\n"
        '  | fillet("vertical", 10, 4)\n'
        "  | cut_at(@drill, -42, -24, 42, -24, -42, 24, 42, 24)\n"
        '  | chamfer("top_rim & inner_rim", 1.2)\n'
        '  | fillet("top_rim & outer_rim", 2.0, 3)\n'
        "  | rgb(72, 118, 178)\n"
        "  | material(1)\n"
        "housing = box(54, 22, 44)\n"
        '  | fillet("all", 3.0, 3)\n'
        '  | on(@plate, "top")\n'
        "  | rgb(214, 220, 228)\n"
        "  | material(2)\n"
        "bosses = for(ix, -1, 2, 2, boss(7, 14) | on(@plate, \"top\") | align(\"x\", \"center\", @plate, ix * 41) | rgb(217, 119, 6) | material(3))\n",
        encoding="utf-8",
    )

    # 1. Strict craftsmanship QA & summary output
    qa = cli.run_json(["qa", str(mount_pipe), "--craftsmanship"], expected_rc=0)
    check(qa["unit"] == "mm" and qa["watertight"] is True and qa["cleanCraftsmanship"] is True, qa)
    check(qa["parts"] == 4 and qa["eulerGenus"] == 4, qa)
    check(qa["contactCount"] == 3 and qa["nearGapCount"] == 0 and qa["intersectingCount"] == 0, qa)
    check(qa["floatingParts"] == [], qa)
    check(qa["partDetails"][0]["name"] == "plate" and qa["partDetails"][0]["eulerGenus"] == 4, qa["partDetails"][0])
    sx, sy, sz = qa["sizeXYZ"]
    check(abs(sx - 120.0) < 1e-3 and abs(sy - 34.0) < 1e-3 and abs(sz - 80.0) < 1e-3, qa["sizeXYZ"])

    summary = cli.run(["qa", str(mount_pipe), "--summary"], expected_rc=0)
    check(summary.startswith("OK parts=4 WT=ok") and "contacts=[" in summary, summary)

    # 2. Negative craftsmanship gates: NEAR_GAP floating boss & INTERSECTING penetrating boss
    gap_pipe = work / "floating_gap.pipe"
    gap_pipe.write_text(
        'units("mm")\n'
        "base = box(60, 10, 60)\n"
        'floating_boss = cylinder(8, 12, 24) | on(@base, "top", 0.35)\n',
        encoding="utf-8",
    )
    gap_wt = cli.run_json(["qa", str(gap_pipe)], expected_rc=0)
    check(gap_wt["watertight"] is True and gap_wt["cleanCraftsmanship"] is False, gap_wt)
    gap_fail = cli.run_json(["qa", str(gap_pipe), "--craftsmanship"], expected_rc=3)
    check(gap_fail["nearGapCount"] == 1 and gap_fail["floatingParts"] == ["floating_boss"], gap_fail)

    pen_pipe = work / "penetrating.pipe"
    pen_pipe.write_text(
        'units("mm")\n'
        "base = box(60, 10, 60)\n"
        'sunk_boss = cylinder(8, 12, 24) | on(@base, "top", -2.5)\n',
        encoding="utf-8",
    )
    pen_fail = cli.run_json(["qa", str(pen_pipe), "--craftsmanship"], expected_rc=3)
    check(pen_fail["intersectingCount"] == 1 and pen_fail["contacts"][0]["kind"] == "INTERSECTING", pen_fail)
    check(pen_fail["contacts"][0]["penetrationDepth"] > 2.0, pen_fail)

    # 3. STEP AP214 analytic B-Rep export
    step_file = work / "mount.step"
    step_res = cli.run_json(["step", str(mount_pipe), str(step_file), "name=PrecisionMount"], expected_rc=0)
    check(step_res["validClosedBrep"] is True and step_res["unit"] == "mm", step_res)
    check(step_res["products"] == 4 and step_res["solids"] == 4 and step_res["closedShells"] == 4, step_res)
    check(step_res["advancedFaces"] == 72, step_res)
    check(
        (step_res["planes"], step_res["cylinders"], step_res["cones"], step_res["spheres"], step_res["tori"])
        == (16, 32, 12, 8, 4),
        step_res,
    )
    check(step_res["circleEdges"] == 32 and step_res["unresolvedRefs"] == 0 and step_res["unpairedEdgeCurves"] == 0, step_res)
    step_raw = step_file.read_text(encoding="utf-8")
    check(
        step_raw.startswith("ISO-10303-21;")
        and "AUTOMOTIVE_DESIGN" in step_raw
        and "SI_UNIT(.MILLI., .METRE.)" in step_raw
        and "COLOUR_RGB(" in step_raw
        and step_raw.rstrip().endswith("END-ISO-10303-21;"),
        "STEP AP214 header/footer or schema mismatch",
    )

    # 4. 3MF OPC ZIP manufacturing package + CRC-32 + .3mf round-trip QA & preview
    threemf_file = work / "mount.3mf"
    mf_res = cli.run_json(["3mf", str(mount_pipe), str(threemf_file)], expected_rc=0)
    check(mf_res["roundTripVerified"] is True and mf_res["watertight"] is True, mf_res)
    check(mf_res["coordFrame"] == "ZUpFromYUp" and mf_res["unit"] == "mm", mf_res)
    check(mf_res["parts"] == 4 and mf_res["eulerGenus"] == 4, mf_res)
    with zipfile.ZipFile(threemf_file, "r") as zf:
        check(zf.testzip() is None, "3MF ZIP CRC-32 verification failed")
        check(set(zf.namelist()) == {"[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model"}, zf.namelist())
        model_root = ET.fromstring(zf.read("3D/3dmodel.model"))
        check(model_root.attrib.get("unit") == "millimeter", model_root.attrib)

    rt_qa = cli.run_json(["qa", str(threemf_file), "--craftsmanship"], expected_rc=0)
    check(rt_qa["watertight"] is True and rt_qa["cleanCraftsmanship"] is True, rt_qa)
    check(rt_qa["contactCount"] == 3 and rt_qa["partDetails"][0]["eulerGenus"] == 4, rt_qa)
    check(abs(rt_qa["volume"] - qa["volume"]) < 0.5, (rt_qa["volume"], qa["volume"]))

    rt_png = work / "mount_rt_preview.png"
    cli.run_json(["preview", str(threemf_file), str(rt_png)], expected_rc=0)
    verify_png_file(rt_png, 1600, 1024)

    # 5. SVG 4-view HLR engineering blueprint & smart `export` extension dispatch
    svg_light = work / "mount_light.svg"
    svg_res = cli.run_json(
        ["blueprint", str(mount_pipe), str(svg_light), "title=PRECISION MOUNT", "dwg=ZAN-MNT-01"],
        expected_rc=0,
    )
    check(svg_res["watertight"] is True and svg_res["eulerGenus"] == 4, svg_res)
    check(
        svg_res["visibleSegments"] > 900
        and svg_res["hiddenSegments"] > 1000
        and svg_res["centerlineSegments"] == 12,
        svg_res,
    )
    ET.parse(svg_light)
    svg_text = svg_light.read_text(encoding="utf-8")
    for token in ("FRONT VIEW", "TOP VIEW", "RIGHT VIEW", "ISOMETRIC VIEW", "4x Ø10.0", "WT: PASS (G=4)", "ZAN-MNT-01"):
        check(token in svg_text, f"Missing expected blueprint annotation {token!r}")

    svg_dark = work / "mount_dark.svg"
    dark_res = cli.run_json(
        ["export", str(mount_pipe), str(svg_dark), "--dark", "--iso-hidden", "size=1600x1100"],
        expected_rc=0,
    )
    check(dark_res["darkTheme"] is True and dark_res["width"] == 1600 and dark_res["height"] == 1100, dark_res)
    check(dark_res["hiddenSegments"] > svg_res["hiddenSegments"], (dark_res, svg_res))

    routed_glb = work / "routed.glb"
    cli.run_json(["export", str(mount_pipe), str(routed_glb)], expected_rc=0)
    check(routed_glb.read_bytes()[:4] == b"glTF", "Invalid GLB magic header")

    routed_obj = work / "routed.obj"
    cli.run_json(["export", str(mount_pipe), str(routed_obj)], expected_rc=0)
    obj_text = routed_obj.read_text(encoding="utf-8")
    check("o part_0\n" in obj_text and "\nf " in obj_text, "Invalid OBJ export structure")

    routed_step = work / "routed.step"
    routed_step_res = cli.run_json(["export", str(mount_pipe), str(routed_step)], expected_rc=0)
    check(routed_step_res["validClosedBrep"] is True and routed_step.is_file(), routed_step_res)

    routed_3mf = work / "routed.3mf"
    routed_3mf_res = cli.run_json(["export", str(mount_pipe), str(routed_3mf)], expected_rc=0)
    check(routed_3mf_res["roundTripVerified"] is True and routed_3mf.is_file(), routed_3mf_res)


def main():
    default_root = Path(__file__).resolve().parents[1]
    exe_suffix = ".exe" if os.name == "nt" else ""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=default_root, help="path to zan-lang repository root")
    parser.add_argument("--zanc", type=Path, help="path to zanc compiler executable")
    parser.add_argument("--exe", type=Path, help="optional output path for compiled zan-model binary")
    parser.add_argument("--pkg-dir", type=Path, help="optional package container directory")
    parser.add_argument("--work", type=Path, help="optional working directory for temporary test artifacts")
    args = parser.parse_args()

    root = args.root.resolve()
    zanc = (args.zanc or (root / "build" / f"zanc{exe_suffix}")).resolve()
    check(zanc.is_file(), f"Compiler binary not found: {zanc}")
    pkg_dirs = resolve_pkg_dirs(root, args.pkg_dir)
    check(len(pkg_dirs) > 0, "No package directory found (expected ../zan-packages-split or packages/)")

    env = build_env()
    with ExitStack() as stack:
        if args.work is not None:
            args.work.mkdir(parents=True, exist_ok=True)
            work = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix="zan-model-cli-", dir=args.work))).resolve()
        else:
            work = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix="zan-model-cli-"))).resolve()

        exe = args.exe.resolve() if args.exe is not None else (work / f"zan-model-leaks{exe_suffix}")
        compile_zan_model_leaks(zanc, root, exe, pkg_dirs, env)

        cli = CliRunner(exe, root, work, env)
        exercise_cli_usage_and_errors(cli, work)
        exercise_vase_craftsmanship(cli, work)
        exercise_legacy_crh380a(cli, work)
        exercise_cad_qa_and_exporters(cli, work)

    print("zan-model CLI: QA craftsmanship gates, vase.pipe contact fix, and STEP/3MF/SVG round-trip passed (0 leaks)")


if __name__ == "__main__":
    main()
