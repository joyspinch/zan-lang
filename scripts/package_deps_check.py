#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""packages/ 依赖门禁：包间不得成环，基础层不得向上依赖（WC §14/§17）。

从源码重建依赖图，核对 zan.pkg 的显式依赖及可选的 namespace_root 声明。
检查以下约束：

  1. 包依赖图无环（强连通分量大小必须为 1）；
  2. 基础层（FOUNDATION）只能依赖基础层——它们被几乎所有包依赖，向上依赖
     会把上层整包拖进每个程序的编译图。
  3. 声明 namespace_root 的包只能在该范围内声明类型，防止延迟索引漏掉源码。
     namespace_layout = "directory" 还要求声明逐段匹配目录，允许直属 Models/。

依赖解析口径（避免共享命名空间造成假边）：
  - 命名空间的"拥有者"= 声明它的包；目录路径派生的命名空间同样计入（包索引
    按目录派生命名空间找源文件）；
    stdlib 也算一个拥有者。
  - `using N` 只有一个拥有者且是别的包时，直接成边；
  - N 有多个拥有者（如 Gui.Component 跨 6 个包、System.Text 同时在 stdlib 与
    Zan.Text）时，只有当该文件（去掉注释与字符串后）真正引用了某拥有包在 N
    下声明的类型名，才成边。
  - 包内 `tests/` 目录不计（测试可依赖 Zan.Testing 等）。

用法：python3 scripts/package_deps_check.py [--root REPO] [--graph]
退出码：0 干净；1 有违规（逐条打到 stdout）。
"""

import argparse
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

# 基础层：只能依赖本集合内的包。新增基础包或放宽时改这里并写明理由。
FOUNDATION = {
    "Zan.IO",
    "Zan.Text",
    "Zan.Json",
    "Zan.Security",
    "Zan.Diagnostics",
    "Zan.Linq",
    "Zan.Testing",
}

# S25 确定性隔离门禁：Zan.Game 核心包不得反向依赖 GUI/Markup/Socket（已拆至 Zan.Game.Gui / Zan.Game.Net）。
S25_FORBIDDEN_DEPS = {
    "Zan.Game": {"Zan.Gui", "Zan.Gui.Markup", "Zan.Net"},
}

NS_RE = re.compile(r"^\s*namespace\s+([\w.]+)\s*;", re.M)
USING_RE = re.compile(r"^\s*using\s+([\w.]+)\s*;", re.M)
TYPE_RE = re.compile(
    r"^\s*(?:(?:public|internal|private|protected|static|abstract|sealed|partial)\s+)*"
    r"(?:class|struct|interface|enum|delegate\s+[\w<>\[\],. ]+?)\s+([A-Za-z_]\w*)",
    re.M,
)
STRIP_RE = re.compile(
    r'""".*?"""|@\$?"(?:[^"]|"")*"|'
    r'//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])\'', re.S
)
IDENT_RE = re.compile(r"[A-Za-z_]\w*")
STDLIB = "<stdlib>"


def read(path):
    return path.read_text(encoding="utf-8", errors="replace")


def namespace_settings(manifest):
    """Match PackageDiscovery.ReadPackageHeader, including the first section boundary."""
    root = layout = ""
    for line in manifest.lstrip("\ufeff").splitlines():
        if line.lstrip().startswith("["):
            break
        key, _, value = line.partition("=")
        key = key.strip().lower()
        value = value.partition("#")[0].strip().strip('"')
        if key == "namespace_root":
            root = value
        elif key == "namespace_layout":
            layout = value
    return root, layout


def check_namespace_root(text, root, directory=None):
    """Check every declaration against the scope and any explicit directory contract."""
    if not root:
        return None
    clean = STRIP_RE.sub(" ", text)
    names = re.findall(r"\bnamespace\s+(\w+(?:\s*\.\s*\w+)*)\s*[;{]", clean)
    if not names:
        return f"no namespace declaration for namespace_root {root}"
    for raw in names:
        name = "".join(raw.split())
        if name != root and not name.startswith(root + "."):
            return f"namespace {name} outside namespace_root {root}"
        if directory is not None:
            expected = tuple(name.split("."))
            if directory not in (expected, expected + ("Models",)):
                return f"namespace {name} requires {'/'.join(expected)}/ or its direct Models/ directory"
    return None


def scan_owner(owner, src_roots, owners, types, errors, ns_root="", layout=""):
    """登记 owner 拥有的命名空间及其下声明的类型名。"""
    if layout and layout != "directory":
        errors.append(f"{owner}/zan.pkg: unknown namespace_layout {layout!r}")
    if layout and not ns_root:
        errors.append(f"{owner}/zan.pkg: namespace_layout requires namespace_root")
    for src_root in src_roots:
        for f in src_root.rglob("*.zan"):
            text = read(f)
            directory = f.parent.relative_to(src_root).parts
            error = check_namespace_root(text, ns_root, directory if layout == "directory" else None)
            if error:
                errors.append(f"{owner}/src/{f.relative_to(src_root).as_posix()}: {error}")
            m = NS_RE.search(text)
            declared = m.group(1) if m else ""
            dns = ".".join(directory)
            for ns in {declared, dns} - {""}:
                owners[ns].add(owner)
            if declared:
                for t in TYPE_RE.finditer(text):
                    types[(declared, owner)].add(t.group(1))


def build_graph(root):
    pkg_root = root / "packages"
    owners = defaultdict(set)
    types = defaultdict(set)
    errors = []
    scan_owner(STDLIB, [root / "stdlib"], owners, types, errors)
    packages = sorted(p.name for p in pkg_root.iterdir() if (p / "zan.pkg").is_file())
    for p in packages:
        src = pkg_root / p / "src"
        if src.is_dir():
            ns_root, layout = namespace_settings(read(src.parent / "zan.pkg"))
            scan_owner(p, [src], owners, types, errors, ns_root, layout)

    deps = defaultdict(set)
    evidence = {}
    for p in packages:
        src = pkg_root / p / "src"
        if not src.is_dir():
            continue
        for f in src.rglob("*.zan"):
            text = read(f)
            idents = None
            used = [u.group(1) for u in USING_RE.finditer(text)]
            # 本文件所在命名空间无需 using 即可见：共享命名空间（Gui.Component）
            # 里对别包类型的隐式引用同样成边。
            m = NS_RE.search(text)
            if m:
                used.append(m.group(1))
            for ns in used:
                own = owners.get(ns, set()) - {p}
                if not own:
                    continue
                if len(owners[ns]) == 1:
                    hits = own
                else:
                    if idents is None:
                        idents = set(IDENT_RE.findall(STRIP_RE.sub(" ", text)))
                    hits = {q for q in own if q != STDLIB and types.get((ns, q), set()) & idents}
                for q in hits - {STDLIB}:
                    if q not in deps[p]:
                        deps[p].add(q)
                        evidence[(p, q)] = f"{f.relative_to(root).as_posix()} (using {ns})"
    return packages, deps, evidence, errors


def sccs(nodes, deps):
    index, low, stack, on, out = {}, {}, [], set(), []
    counter = [0]

    def visit(v):
        index[v] = low[v] = counter[0]
        counter[0] += 1
        stack.append(v)
        on.add(v)
        for w in sorted(deps.get(v, ())):
            if w not in index:
                visit(w)
                low[v] = min(low[v], low[w])
            elif w in on:
                low[v] = min(low[v], index[w])
        if low[v] == index[v]:
            comp = []
            while True:
                w = stack.pop()
                on.discard(w)
                comp.append(w)
                if w == v:
                    break
            out.append(sorted(comp))

    sys.setrecursionlimit(10000)
    for v in nodes:
        if v not in index:
            visit(v)
    return out


def parse_declared_deps(pkg_file):
    """Parse explicit [dependencies] / [deps] section from zan.pkg."""
    text = read(pkg_file)
    declared = {}
    in_deps = False
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("["):
            in_deps = line in ("[dependencies]", "[deps]")
            continue
        if in_deps and "=" in line:
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"')
            if k:
                declared[k] = v
    return declared


def sync_manifests(root, packages, deps):
    """Write explicit [dependencies] sections into packages/*/zan.pkg (preserving other sections)."""
    pkg_root = root / "packages"
    versions = {}
    for p in packages:
        m = re.search(r'^\s*version\s*=\s*"([^"]+)"', read(pkg_root / p / "zan.pkg"), re.M)
        versions[p] = m.group(1) if m else "1.0.0"

    updated = 0
    for p in packages:
        pf = pkg_root / p / "zan.pkg"
        raw = pf.read_text(encoding="utf-8")
        eol = "\r\n" if "\r\n" in raw else "\n"
        lines = raw.splitlines()
        # Strip any existing [dependencies]/[deps] section
        out = []
        skip = False
        for line in lines:
            st = line.strip()
            if st.startswith("["):
                if st in ("[dependencies]", "[deps]"):
                    skip = True
                    continue
                skip = False
            if not skip:
                out.append(line)
        while out and out[-1].strip() == "":
            out.pop()
        dep_list = sorted(deps.get(p, ()))
        if dep_list:
            out.append("")
            out.append("[dependencies]")
            for q in dep_list:
                out.append(f'{q} = "^{versions.get(q, "1.0.0")}"')
        new_text = eol.join(out) + eol
        if new_text != raw:
            pf.write_text(new_text, encoding="utf-8")
            updated += 1
    return updated


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=str(Path(__file__).resolve().parent.parent))
    ap.add_argument("--graph", action="store_true", help="打印完整依赖图")
    ap.add_argument("--sync-manifests", action="store_true", help="同步显式 [dependencies] 到 packages/*/zan.pkg")
    args = ap.parse_args()
    root = Path(args.root)

    if (root / "tools/sdk_packages/zan.lock").is_file():
        if args.sync_manifests:
            sys.exit("Edit manifests in the standalone package repositories, then refresh tools/sdk_packages/zan.lock.")
        if subprocess.call([sys.executable, "-I", "-B", str(root / "scripts/restore_sdk_packages.py"), "--dev"]):
            return 1
    packages, deps, evidence, errors = build_graph(root)
    if args.sync_manifests:
        n = sync_manifests(root, packages, deps)
        print(f"package-deps: synced [dependencies] in {n} zan.pkg manifests")

    for comp in sccs(packages, deps):
        if len(comp) > 1:
            edges = [
                f"    {a} -> {b}: {evidence[(a, b)]}"
                for a in comp for b in sorted(deps[a]) if b in comp
            ]
            errors.append("dependency cycle: " + " <-> ".join(comp) + "\n" + "\n".join(edges))

    for p in sorted(FOUNDATION):
        for q in sorted(deps.get(p, ())):
            if q not in FOUNDATION:
                errors.append(
                    f"foundation package {p} depends on non-foundation {q}: {evidence[(p, q)]}"
                )

    for p, forbidden in sorted(S25_FORBIDDEN_DEPS.items()):
        for q in sorted(deps.get(p, ())):
            if q in forbidden:
                errors.append(
                    f"S25 isolation violation: {p} must not depend on {q}: {evidence[(p, q)]}"
                )

    pkg_root = root / "packages"
    for p in packages:
        declared = set(parse_declared_deps(pkg_root / p / "zan.pkg").keys())
        actual = set(deps.get(p, ()))
        missing = sorted(actual - declared)
        if missing:
            detail = ", ".join(f"{q} ({evidence[(p, q)]})" for q in missing)
            errors.append(
                f"{p}/zan.pkg missing [dependencies] entries: {detail} (run scripts/package_deps_check.py --sync-manifests)"
            )

    if args.graph:
        for p in packages:
            print(f"{p} -> {', '.join(sorted(deps.get(p, ()))) or '-'}")

    if errors:
        for e in errors:
            print("package-deps: " + e)
        return 1
    print(f"package-deps OK: {len(packages)} packages, no cycles, foundation layer closed, namespace roots checked, manifests synced")
    return 0


if __name__ == "__main__":
    sys.exit(main())
