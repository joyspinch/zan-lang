#!/usr/bin/env python3
"""Regression test: an empty first compilation unit (nodeId == 0, Unit.A == fileId == 0)
must not trigger self-recursion / SIGSEGV in frontend AST walkers (MacroExpander,
JsonCodecDesugarer)."""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile


def run_check(zanc: str, stdlib: str, files: list[str]) -> None:
    cmd = [zanc, "--check-only", "--no-pkg-gen", "--no-packages", "--auto-stdlib", "--stdlib-path", stdlib, *files]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if proc.returncode != 0:
        sys.stderr.write(f"FAIL (rc={proc.returncode}): {' '.join(cmd)}\n")
        if proc.stdout:
            sys.stderr.write(proc.stdout + "\n")
        if proc.stderr:
            sys.stderr.write(proc.stderr + "\n")
        raise SystemExit(1)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--zanc", required=True)
    parser.add_argument("--root", required=True)
    args = parser.parse_args()

    stdlib = os.path.join(args.root, "stdlib")
    with tempfile.TemporaryDirectory(prefix="zan_empty_unit_") as tmp:
        empty_unit = os.path.join(tmp, "EmptyFirst.zan")
        with open(empty_unit, "w", encoding="utf-8") as f:
            f.write("#if NEVER_DEFINED_PLATFORM\nclass Ignored {}\n#endif\n")

        macro_unit = os.path.join(tmp, "MacroUser.zan")
        with open(macro_unit, "w", encoding="utf-8") as f:
            f.write(
                "using System;\n"
                "macro DoubleIt(x) => ((x) + (x));\n"
                "class MacroApp {\n"
                "    public static int Main() {\n"
                "        int v = DoubleIt!(21);\n"
                "        return v == 42 ? 0 : 1;\n"
                "    }\n"
                "}\n"
            )
        run_check(args.zanc, stdlib, [empty_unit, macro_unit])

        json_iface = os.path.join(tmp, "IJsonStaticCodec.zan")
        with open(json_iface, "w", encoding="utf-8") as f:
            f.write(
                "namespace Zan.Json;\n"
                "using System;\n"
                "public class JsonException : Exception {\n"
                "    public JsonException(string msg) : base(msg) {}\n"
                "}\n"
                "public interface IJsonStaticCodec {}\n"
                "public class JsonScratch {\n"
                "    public static StringBuilder RentWriteSb(out JsonScratch? owner) { owner = null; return new StringBuilder(); }\n"
                "    public static void ReleaseWriteSb(JsonScratch? owner, StringBuilder sb) {}\n"
                "    public static byte[] CopySbToBytes(StringBuilder sb) { return new byte[0]; }\n"
                "}\n"
                "public class JsonDoc {\n"
                "    public int slotCount;\n"
                "    public int root;\n"
                "    public int KindAt(int at) { return 5; }\n"
                "    public int Count(int at) { return 0; }\n"
                "    public int FirstChild(int at) { return -1; }\n"
                "    public int NextSibling(int at) { return -1; }\n"
                "    public int FirstProperty(int at) { return -1; }\n"
                "    public int NextProperty(int p) { return -1; }\n"
                "    public int PropertyValue(int p) { return -1; }\n"
                "    public bool PropertyNameEquals(int p, string name) { return false; }\n"
                "    public int IntAt(int at, int defVal) { return defVal; }\n"
                "}\n"
                "public class Json {\n"
                "    public static JsonDoc BorrowDocForStatic(string json, out JsonScratch sc) { sc = new JsonScratch(); return new JsonDoc(); }\n"
                "    public static void ReleaseDocForStatic(JsonDoc doc, JsonScratch sc) {}\n"
                "    public static string Serialize<T>(T value) { return \"\"; }\n"
                "}\n"
            )

        json_user = os.path.join(tmp, "JsonUser.zan")
        with open(json_user, "w", encoding="utf-8") as f:
            f.write(
                "using System;\n"
                "using Zan.Json;\n"
                "class Item { public int Id; }\n"
                "class JsonApp {\n"
                "    public static void Run() {\n"
                "        Item it = new Item();\n"
                "        string s = Json.Serialize<Item>(it);\n"
                "        Console.WriteLine(s);\n"
                "    }\n"
                "}\n"
            )
        run_check(args.zanc, stdlib, [empty_unit, json_iface, json_user])

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
