#!/usr/bin/env python3
"""
单源诊断编号生成器 / 门禁（B-ID187、B-ID251）。

`docs/DIAGNOSTIC_CODES.md` 是两代编译器**全部**诊断编号的唯一事实源。

产物：
  1. `src/compiler/Base/DiagCodes.zan` —— 纯 Zan 编译器的编号注册表（由本表生成）。
  2. `src/compiler_c/diag_codes.h` —— **不再生成**。它属冻结 C 归档，重新生成需要
     `ZAN_ALLOW_STAGE0_C=1` 放行，而放行只允许"自举致命维护"用。门禁改为**语义
     比对**：C 头的编号集合与号值必须与本表 E/W 行一致；注释文本不再权威（冻结
     归档无法跟随本表的描述演进）。

门禁（`--check`）：
  a. 本表可解析：编号在**家族内**唯一（`L0001` 与 `E0001` 是两个不同的码），
     级别合法。
  b. 纯 Zan 注册表与本表零漂移。
  c. 冻结 C 头的编号集合 / 号值与本表 E/W 行一致。
  d. 使用侧：`src/compiler/**.zan` 里出现的每个编号都在本表里（未登记码 = 拼错
     或漏登记）。
  e. 反向：本表里不属于 C 头集合的行必须真的被使用（僵尸行 = 登记了却没人发）。

用法：
  python scripts/gen_diag_codes.py           # 生成/覆盖纯 Zan 注册表
  python scripts/gen_diag_codes.py --check   # 校验表完整性与零漂移（CI/CTest 门禁）
"""
import argparse
import os
import re
import sys

HEADER_RE = re.compile(r"^\|\s*号\s*\|\s*级\s*\|\s*消息\s*\|\s*$")
SEP_RE = re.compile(r"^\|[\s\-|:]+\|\s*$")
ROW_RE = re.compile(r"^\|\s*([A-Z][0-9]{4})\s*\|\s*([EWN])\s*\|\s*(.+?)\s*\|\s*$")
LEVELS = ("E", "W", "N")

# The heading under which the pure-Zan compiler's own families live.  Rows
# below it belong to the pure-Zan compiler; every other code table is the
# Stage0 C host's (frozen) number space.
PURE_ZAN_SECTION = "纯 Zan 编译器诊断码"

# Not a diagnostic code: the JSON renderer's placeholder ruleId for a
# diagnostic without a number.  Documented in the table so it is not mistaken
# for an unregistered code; the scan and the gate exclude it by name.
NOT_CODES = {"Z0000"}

# The generated registry lives inside src/compiler/ and contains every code
# as a quoted literal -- scanning it would make "registered but never
# emitted" vacuously true.
GENERATED_FILE_NAME = "DiagCodes.zan"

ZAN_REGISTRY = os.path.join("src", "compiler", "Base", "DiagCodes.zan")


def parse_table(md_path):
    """Parse every code table in the markdown file.

    Only tables whose header is "| 号 | 级 | 消息 |" are code tables; other
    tables (e.g. the family legend) are skipped.  Inside a code table a row
    that does not match the row shape is an error -- that is how a typo in a
    code row gets caught.

    Each entry carries the generation it belongs to: rows below the
    pure-Zan section belong to the pure-Zan compiler, every other row is the
    Stage0 C host's (frozen) number space.
    """
    with open(md_path, "r", encoding="utf-8") as f:
        lines = f.read().splitlines()

    entries = []
    seen = {}
    errors = []
    in_table = False
    in_pure_zan = False

    for lineno, line in enumerate(lines, 1):
        if line.startswith("#"):
            in_pure_zan = PURE_ZAN_SECTION in line
            in_table = False
            continue
        if HEADER_RE.match(line):
            in_table = True
            continue
        if not in_table:
            continue
        if SEP_RE.match(line):
            continue
        if not line.startswith("|"):
            in_table = False
            continue
        m = ROW_RE.match(line)
        if not m:
            errors.append(f"{md_path}:{lineno}: malformed code row: {line}")
            continue
        code_id, level, msg = m.group(1), m.group(2), m.group(3)
        num = int(code_id[1:], 10)
        if code_id in seen:
            prev_line, prev_id = seen[code_id]
            errors.append(
                f"{md_path}:{lineno}: duplicate code {code_id} (already at line {prev_line})")
        else:
            seen[code_id] = (lineno, code_id)
        if not msg.strip():
            errors.append(f"{md_path}:{lineno}: empty message for {code_id}")
        entries.append((code_id, level, num, msg.strip(), in_pure_zan))

    if errors:
        for e in errors:
            print(e, file=sys.stderr)
        raise SystemExit(1)
    if not entries:
        print(f"{md_path}: no diagnostic rows found", file=sys.stderr)
        raise SystemExit(1)
    entries.sort(key=lambda item: (item[0], item[2]))
    return entries


def split_args(text, open_idx):
    """Split a call's argument list at top-level commas."""
    depth = 0
    i = open_idx
    args = []
    start = open_idx + 1
    n = len(text)
    while i < n:
        c = text[i]
        if c == '"':
            i += 1
            while i < n:
                if text[i] == "\\":
                    i += 2
                    continue
                if text[i] == '"':
                    break
                i += 1
        elif c == "(":
            depth += 1
        elif c == ")":
            depth -= 1
            if depth == 0:
                args.append(text[start:i])
                return args
        elif c == "," and depth == 1:
            args.append(text[start:i])
            start = i + 1
        i += 1
    return args


def scan_emitted(compiler_dir):
    """Every quoted [A-Z]NNNN literal in the pure-Zan compiler sources.

    Whole-file scan on purpose: a line-based scan misses cross-line call
    sites and codes held in variables, and the gate must not inherit the
    scan's blind spots.
    """
    emitted = {}
    pattern = re.compile(r'"([A-Z][0-9]{4})"')
    for root, _dirs, files in os.walk(compiler_dir):
        for fn in sorted(files):
            if not fn.endswith(".zan"):
                continue
            if fn == GENERATED_FILE_NAME:
                continue        # the registry holds every code as a literal
            path = os.path.join(root, fn)
            with open(path, "r", encoding="utf-8", errors="replace") as fh:
                text = fh.read()
            for m in pattern.finditer(text):
                code = m.group(1)
                if code in NOT_CODES:
                    continue
                emitted.setdefault(code, []).append(
                    "%s:%d" % (os.path.relpath(path, compiler_dir),
                               text.count("\n", 0, m.start()) + 1))
    return emitted


def c_header_entries(c_path):
    """The frozen C header's ZAN_DIAG_<code> = <number> entries."""
    out = {}
    if not os.path.exists(c_path):
        return out
    pattern = re.compile(r"^\s*ZAN_DIAG_([A-Z][0-9]{4})\s*=\s*(\d+)\s*,",
                         re.MULTILINE)
    with open(c_path, "r", encoding="utf-8", errors="replace") as fh:
        for m in pattern.finditer(fh.read()):
            out[m.group(1)] = int(m.group(2), 10)
    return out


def sanitize(msg):
    s = msg.replace("*/", "* /").replace("\r", " ").replace("\n", " ")
    if len(s) > 96:
        s = s[:93] + "..."
    return s


def render_zan_registry(entries):
    """The pure-Zan compiler's diagnostic-code registry."""
    by_family = {}
    for code_id, level, num, _msg, _pz in entries:
        by_family.setdefault(code_id[0], []).append((code_id, level))

    out = [
        "// AUTO-GENERATED from docs/DIAGNOSTIC_CODES.md by scripts/gen_diag_codes.py.",
        "// DO NOT EDIT MANUALLY — edit docs/DIAGNOSTIC_CODES.md and re-run the generator.",
        "//",
        "// The single source of truth for diagnostic codes is docs/DIAGNOSTIC_CODES.md.",
        "// The number is unique WITHIN a family: L0001 and E0001 are different codes.",
        "using System;",
        "using System.Collections.Generic;",
        "",
        "namespace Zan.Compiler.Base;",
        "",
        "/// <summary>",
        "/// Diagnostic-code registry: every code of both compiler generations.",
        "/// Generated from docs/DIAGNOSTIC_CODES.md -- edit the table, not this file.",
        "/// </summary>",
        "public class DiagCodes {",
        "    public const int CodeCount = %d;" % len(entries),
        "",
    ]
    for code_id, _level, _num, _msg, _pz in entries:
        out.append('    public const string %s = "%s";' % (code_id, code_id))
    out.extend([
        "",
        "    private static HashSet<string> knownCodes = null;",
        "    private static HashSet<string> warningCodes = null;",
        "    private static HashSet<string> noteCodes = null;",
        "",
        "    /// <summary>该编号是否已登记。</summary>",
        "    public static bool IsKnownCode(string code) {",
        "        if (code == null || code.Length == 0) { return false; }",
        "        return DiagCodes.Known().Contains(code);",
        "    }",
        "",
        "    /// <summary>该编号是否是告警级。</summary>",
        "    public static bool IsWarningCode(string code) {",
        "        if (code == null || code.Length == 0) { return false; }",
        "        return DiagCodes.Warnings().Contains(code);",
        "    }",
        "",
        "    /// <summary>该编号是否是提示级。</summary>",
        "    public static bool IsNoteCode(string code) {",
        "        if (code == null || code.Length == 0) { return false; }",
        "        return DiagCodes.Notes().Contains(code);",
        "    }",
        "",
        "    /// <summary>该编号是否是错误级。</summary>",
        "    public static bool IsErrorCode(string code) {",
        "        return DiagCodes.IsKnownCode(code)",
        "            && !DiagCodes.IsWarningCode(code)",
        "            && !DiagCodes.IsNoteCode(code);",
        "    }",
        "",
        "    private static HashSet<string> Known() {",
        "        if (DiagCodes.knownCodes == null) {",
        "            DiagCodes.knownCodes = new HashSet<string>();",
    ])
    for family in sorted(by_family):
        out.append("            DiagCodes.Add%s(DiagCodes.knownCodes);" % family)
    out.extend([
        "        }",
        "        return DiagCodes.knownCodes;",
        "    }",
        "",
        "    private static HashSet<string> Warnings() {",
        "        if (DiagCodes.warningCodes == null) {",
        "            DiagCodes.warningCodes = new HashSet<string>();",
    ])
    for family in sorted(by_family):
        if any(level == "W" for _c, level in by_family[family]):
            out.append("            DiagCodes.AddWarnings%s(DiagCodes.warningCodes);" % family)
    out.extend([
        "        }",
        "        return DiagCodes.warningCodes;",
        "    }",
        "",
        "    private static HashSet<string> Notes() {",
        "        if (DiagCodes.noteCodes == null) {",
        "            DiagCodes.noteCodes = new HashSet<string>();",
    ])
    for family in sorted(by_family):
        if any(level == "N" for _c, level in by_family[family]):
            out.append("            DiagCodes.AddNotes%s(DiagCodes.noteCodes);" % family)
    out.extend([
        "        }",
        "        return DiagCodes.noteCodes;",
        "    }",
        "",
    ])
    for family in sorted(by_family):
        codes = by_family[family]
        out.append("    private static void Add%s(HashSet<string> codes) {" % family)
        for code_id, _level in codes:
            out.append('        codes.Add("%s");' % code_id)
        out.append("    }")
        out.append("")
        warns = [c for c, level in codes if level == "W"]
        if warns:
            out.append("    private static void AddWarnings%s(HashSet<string> codes) {" % family)
            for code_id in warns:
                out.append('        codes.Add("%s");' % code_id)
            out.append("    }")
            out.append("")
        notes = [c for c, level in codes if level == "N"]
        if notes:
            out.append("    private static void AddNotes%s(HashSet<string> codes) {" % family)
            for code_id in notes:
                out.append('        codes.Add("%s");' % code_id)
            out.append("    }")
            out.append("")
    if out[-1] == "":
        out.pop()
    out.extend([
        "}",
        "",
    ])
    return "\n".join(out)


def write_or_check(path, expected, check_only):
    if check_only:
        if not os.path.exists(path):
            print(f"DRIFT: missing generated file {path}", file=sys.stderr)
            return False
        with open(path, "r", encoding="utf-8", newline="") as f:
            actual = f.read().replace("\r\n", "\n")
        if actual != expected:
            print(f"DRIFT: {path} is out of sync with docs/DIAGNOSTIC_CODES.md "
                  f"(run scripts/gen_diag_codes.py)", file=sys.stderr)
            return False
        return True
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(expected)
    return True


def main():
    ap = argparse.ArgumentParser(
        description="Generate the pure-Zan diagnostic-code registry from "
                    "docs/DIAGNOSTIC_CODES.md and check the whole chain")
    ap.add_argument("--root", default="", help="Repo root directory (default: parent of scripts/)")
    ap.add_argument("--check", action="store_true",
                    help="Verify the generated artifacts and both usage directions")
    args = ap.parse_args()

    root = args.root or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    md_path = os.path.join(root, "docs", "DIAGNOSTIC_CODES.md")
    registry_path = os.path.join(root, ZAN_REGISTRY)
    c_path = os.path.join(root, "src", "compiler_c", "diag_codes.h")
    compiler_dir = os.path.join(root, "src", "compiler")

    entries = parse_table(md_path)
    registry = render_zan_registry(entries)

    ok = write_or_check(registry_path, registry, args.check)
    if not ok:
        raise SystemExit(1)

    problems = []

    # --- the frozen C header: semantic comparison, comments are not authoritative
    # The C header mirrors the C host's rows only; the pure-Zan families (L/P/S/
    # C/D/K/A/W22xx) live in their own number space and the frozen archive
    # cannot grow them. Once src/compiler_c is retired after bootstrap seed
    # transition, only the pure-Zan registry and emitted codes are checked.
    c_entries = {}
    if os.path.exists(c_path):
        c_entries = c_header_entries(c_path)
        docs_c_host = {code: num for code, _l, num, _m, pz in entries if not pz}
        missing = sorted(set(docs_c_host) - set(c_entries))
        extra = sorted(set(c_entries) - set(docs_c_host))
        renumbered = sorted(c for c in set(c_entries) & set(docs_c_host)
                            if c_entries[c] != docs_c_host[c])
        if missing:
            problems.append("C header lacks codes present in the docs table: %s" % missing[:10])
        if extra:
            problems.append("C header has codes absent from the docs table: %s" % extra[:10])
        if renumbered:
            problems.append("C header renumbers codes: %s" % renumbered[:10])

    # --- usage direction: every code the pure-Zan compiler emits must be registered
    emitted = scan_emitted(compiler_dir)
    registered = set(code for code, _l, _n, _m, _pz in entries)
    unregistered = sorted(set(emitted) - registered)
    if unregistered:
        problems.append("codes emitted by src/compiler but not registered: %s" % unregistered[:10])

    # --- reverse direction: the pure-Zan families' rows must actually be used
    # (the C host's rows are the C host's business -- its compiler is frozen)
    pure_zan_rows = set(code for code, _l, _n, _m, pz in entries if pz)
    zombie = sorted(pure_zan_rows - set(emitted))
    if zombie:
        problems.append("registered pure-Zan codes that src/compiler never emits: %s" % zombie[:10])

    if problems:
        for p in problems:
            print("DRIFT: %s" % p, file=sys.stderr)
        raise SystemExit(1)

    if args.check:
        print("[PASS] diag_codes sync check (%d codes: docs table == %s; "
              "frozen C header %d codes semantically equal; %d codes emitted by "
              "src/compiler all registered)" %
              (len(entries), ZAN_REGISTRY.replace("\\", "/"), len(c_entries), len(emitted)))
    else:
        print("[OK] generated %s (%d codes)" % (ZAN_REGISTRY.replace("\\", "/"), len(entries)))


if __name__ == "__main__":
    main()
