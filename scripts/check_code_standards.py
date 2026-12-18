#!/usr/bin/env python3
"""
scripts/check_code_standards.py

Incremental code standards enforcement gate for Zan repository.
Validates code changes against core quality baselines:
  1. No hand-written '__' double underscore identifiers in packages/stdlib/examples/templates.
  2. Strict unidirectional dependencies: stdlib/ must never depend on packages/ (using Zan.*).
  3. PascalCase naming for public types and methods in .zan files.
  4. File and function size limits to prevent monolithic bloat.
  5. Zan.Gui layering ratchet (scripts/gui_layer_rules.py + scripts/gui_layers_baseline.json):
     no new upward dependencies inside Zan.Gui, no new immediate-mode entry points or
     arbitration calls, no new legacy layout attributes, no new Signal* outside Zan.Gui.
  6. src/compiler_c must never gain new #include of packages/*/compiler hooks (B-ID222).
  7. Non-GUI packages (e.g. Zan.Hardware, Zan.Web, Zan.Data, Zan.Desktop) must never depend on Gui.* / Zan.Gui.*.
  8. Newly added package .zan files must align declared namespace with src/ directory path.
  9. Production filenames follow their main type. Check additions, renames and changed declarations.
 10. MVC/ORM anti-bloat ratchet: no new pure-shell BaseRepository<T> DAO subclasses, no redundant
     [Route("<convention>/[action]")] matching __AttrRoutes.ConventionPath, and no hardcoded
     self-route prefixes in ListPage/FormPage helpers.

Usage:
    python scripts/check_code_standards.py --staged          # Check staged git changes (pre-commit)
    python scripts/check_code_standards.py --audit-packages  # Print full-tree packages/ governance report
    python scripts/check_code_standards.py --audit-mvc       # Audit MVC/ORM pure-shell DAOs & hardcoded routes
    python scripts/check_code_standards.py --audit-names [path...]  # Inspect tracked production files in the index
    python scripts/check_code_standards.py [files...]        # Check specific files
"""

import os
import sys
import re
import subprocess
from typing import List, Tuple, Dict, Optional

if __package__:
    from . import staged_files
else:
    import staged_files

REPO_ROOT = staged_files.REPO_ROOT

# Folders where userland/application code resides and must follow strict rules
USERLAND_DIRS = ("packages", "stdlib", "examples", "templates")

# Excluded paths from '__' check (compiler codegen, low-level runtime internals, conformance tests)
UNDERSCORE_EXEMPT_DIRS = (
    os.path.join("src", "compiler"),
    os.path.join("src", "selfhost"),
    os.path.join("src", "runtime"),
    "tests",
    "_scratch",
    "build",
)

# Names the compiler itself recognises or synthesises. They keep their '__'
# spelling on purpose and are exempt from the '__' and PascalCase rules:
# __AttrRoutes (route registration, attr_routes.h), __ZanControlCatalog
# (control catalog, main_synth.c), __Conn (ORM entity-accessor connection hook
# looked up on the base chain, checker_decl.c).
COMPILER_CONTRACT_NAMES = ("__AttrRoutes", "__ZanControlCatalog", "__Conn")

MAX_NEW_FILE_LINES = 3000
MAX_FUNCTION_LINES = 400

def strip_comments_and_strings(line: str) -> str:
    """Remove string literals and line comments from a single line of source code."""
    # Replace escaped quotes first
    s = line.replace(r'\"', '  ')
    # Replace double-quoted string literals with spaces
    s = re.sub(r'"[^"]*"', '""', s)
    # Remove single-line comments
    s = re.sub(r'//.*$', '', s)
    return s


def check_double_underscore(rel_path: str, line_num: int, raw_line: str, stripped_line: str) -> Optional[str]:
    """Rule 1: Prohibit hand-written '__' double underscore identifiers."""
    norm_path = rel_path.replace("\\", "/")

    # Only apply to userland Zan sources
    if not norm_path.endswith(".zan"):
        return None
    if not any(norm_path.startswith(d + "/") for d in USERLAND_DIRS):
        return None
    if any(norm_path.startswith(ex.replace("\\", "/") + "/") for ex in UNDERSCORE_EXEMPT_DIRS):
        return None

    # Check for __ identifiers (e.g., __foo, __Bar_Baz)
    # Exclude special compiler-recognized intrinsics if any, but userland code shouldn't define them
    matches = re.findall(r'\b(__[a-zA-Z0-9_]+)\b', stripped_line)
    for m in matches:
        # Exclude common markdown fences or header separators if accidentally matched
        if m.startswith("___"):
            continue
        # Exclude compiler contracts and the runtime decimal ABI
        if m in COMPILER_CONTRACT_NAMES or (norm_path.startswith("stdlib/System/Decimal.zan") and m.startswith("__zan_decimal_")):
            continue
        return (
            f"手写代码严禁定义或使用 '__' 前缀标识符 ('{m}')。\n"
            f"       双下划线严格保留给编译器内部代码生成/ABI 注入，普通代码请使用普通命名或单下划线私有字段。"
        )
    return None


def check_stdlib_dependency(rel_path: str, line_num: int, raw_line: str, stripped_line: str) -> Optional[str]:
    """Rule 2: stdlib must never depend on external packages (using Zan.*)."""
    norm_path = rel_path.replace("\\", "/")

    if not (norm_path.startswith("stdlib/") and norm_path.endswith(".zan")):
        return None

    # Match 'using Zan.Foo;'
    m = re.match(r'^\s*using\s+Zan\.[a-zA-Z0-9_.]+\s*;', stripped_line)
    if m:
        return (
            f"标准库严禁反向依赖 packages ('{m.group(0).strip()}')。\n"
            f"       stdlib 是语言基石，反向引用扩展包会破坏编译闭包与 --no-packages 纯净环境。"
        )
    return None


# Packages explicitly allowed to reference Gui.* / Zan.Gui.* namespaces
GUI_ALLOWED_PACKAGES = {
    "Zan.Industrial",
}


def check_non_gui_package_dependency(rel_path: str, line_num: int, raw_line: str, stripped_line: str) -> Optional[str]:
    """Rule 7: Non-GUI packages must never depend on Gui.* / Zan.Gui.*."""
    norm_path = rel_path.replace("\\", "/")
    if not (norm_path.startswith("packages/") and norm_path.endswith(".zan")):
        return None
    parts = norm_path.split("/")
    if len(parts) < 3:
        return None
    pkg_name = parts[1]
    if (
        pkg_name == "Zan.Gui"
        or pkg_name.startswith("Zan.Gui.")
        or pkg_name == "Zan.Game"
        or pkg_name.startswith("Zan.Game.")
        or pkg_name in GUI_ALLOWED_PACKAGES
    ):
        return None

    m = re.match(r'^\s*using\s+(?:Gui|Zan\.Gui)(?:\.[a-zA-Z0-9_.]+)?\s*;', stripped_line)
    if m:
        return (
            f"非 GUI 包 '{pkg_name}' 严禁依赖 GUI 命名空间 ('{m.group(0).strip()}')。\n"
            f"       在基础/硬件/服务端包中引入 Gui.* 会将 800+ UI 文件、zan_gui 驱动及窗口子系统拖入服务端编译闭包；"
            f"请使用依赖倒置接口（如 IHardwareHost）由上层宿主注入。"
        )
    return None


def check_compiler_package_include(rel_path: str, line_num: int, raw_line: str, stripped_line: str) -> Optional[str]:
    """Rule 6: src/compiler_c must not include packages/*/compiler hooks (B-ID222)."""
    norm_path = rel_path.replace("\\", "/")
    if not norm_path.startswith("src/compiler_c/"):
        return None
    if not (norm_path.endswith(".c") or norm_path.endswith(".h")):
        return None
    # Match on the raw line: strip_comments_and_strings erases the quoted
    # include path, which would silence this rule entirely.
    line_no_comment = re.sub(r'//.*$', '', raw_line)
    if not re.match(r'^\s*#include\s+"\.\./\.\./packages/', line_no_comment):
        return None
    inc = line_no_comment.strip()
    return (
        f"src/compiler_c 严禁新增对 packages/*/compiler 钩子头的 #include ('{inc}')。\n"
        f"       包以 C 钩子编进 zanc 的通道已废除（B-ID222，2026-11-19 裁定）："
        f"编译期扩展走包侧数据或 Zan 代码，编译器永不点名包。"
    )


def check_pascal_case_api(rel_path: str, line_num: int, raw_line: str, stripped_line: str) -> Optional[str]:
    """Rule 3: Public types and methods in .zan files must be PascalCase."""
    norm_path = rel_path.replace("\\", "/")

    if not norm_path.endswith(".zan"):
        return None
    if not (norm_path.startswith("packages/") or norm_path.startswith("stdlib/")):
        return None

    # 1. Check public types (class, struct, interface, enum)
    type_match = re.search(
        r'^\s*public\s+(?:static\s+|abstract\s+|sealed\s+|partial\s+)*(class|struct|interface|enum)\s+([a-zA-Z0-9_]+)',
        stripped_line
    )
    if type_match:
        kind = type_match.group(1)
        name = type_match.group(2)
        if name in COMPILER_CONTRACT_NAMES:
            return None
        # Must start with uppercase letter, and no underscores
        if not re.match(r'^[A-Z][a-zA-Z0-9]*$', name):
            return (
                f"公开{kind}命名必须使用 PascalCase (大驼峰且无下划线)，当前命名非法: '{name}'"
            )

    # 2. Check public methods
    # Skip C FFI extern declarations (native symbol names cannot be renamed)
    if re.search(r'\bextern\b', stripped_line):
        return None
    # Match: public [modifiers] ReturnType MethodName(
    method_match = re.search(
        r'^\s*public\s+(?:static\s+|async\s+|virtual\s+|override\s+|new\s+|unsafe\s+)*'
        r'(?:(?:[a-zA-Z0-9_<>,\s\[\]\?]+)\s+)?([a-zA-Z0-9_]+)\s*\(',
        stripped_line
    )
    if method_match:
        name = method_match.group(1)
        # Exclude language keywords, constructors, and operator overload contracts (op_*)
        excluded_keywords = {"operator", "this", "base", "delegate", "get", "set"}
        if (
            name not in excluded_keywords
            and not name.startswith("~")
            and not name.startswith("op_")
            and name not in COMPILER_CONTRACT_NAMES
        ):
            if not re.match(r'^[A-Z][a-zA-Z0-9]*$', name):
                return (
                    f"公开方法命名必须使用 PascalCase (大驼峰且无下划线)，当前命名非法: '{name}'"
                )

    return None


def parse_staged_diff() -> Dict[str, List[Tuple[int, str]]]:
    """Parse git diff --cached -U0 to obtain added lines per file."""
    cmd = ["git", "diff", "--cached", "-U0"]
    res = subprocess.run(cmd, cwd=REPO_ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if res.returncode != 0:
        return {}

    files_added_lines: Dict[str, List[Tuple[int, str]]] = {}
    current_file = None
    current_line_num = 0

    for line in res.stdout.splitlines():
        if line.startswith("+++ b/"):
            current_file = line[6:].strip()
            if current_file not in files_added_lines:
                files_added_lines[current_file] = []
        elif line.startswith("@@ "):
            # Example: @@ -10,0 +15,3 @@ or @@ -10 +15 @@
            m = re.search(r'\+([0-9]+)(?:,([0-9]+))?', line)
            if m:
                current_line_num = int(m.group(1))
        elif line.startswith("+") and not line.startswith("+++"):
            if current_file:
                files_added_lines[current_file].append((current_line_num, line[1:]))
                current_line_num += 1

    return files_added_lines


PREFIX_ALIGNED_PACKAGES = {
    "Zan.Ai",
    "Zan.AppUpdate",
    "Zan.Barcode",
    "Zan.Bench",
    "Zan.Bitable.Core",
    "Zan.Caching",
    "Zan.Cli",
    "Zan.Commercial",
    "Zan.Companion",
    "Zan.Configuration",
    "Zan.Data",
    "Zan.DataFrame",
    "Zan.Desktop",
    "Zan.Diagnostics",
    "Zan.Docx",
    "Zan.Drawing",
    "Zan.Formats",
    "Zan.Game",
    "Zan.Game.Arpg",
    "Zan.Game.Board",
    "Zan.Game.Cards",
    "Zan.Game.Extraction",
    "Zan.Game.Factory",
    "Zan.Game.Gui",
    "Zan.Game.Idle",
    "Zan.Game.Net",
    "Zan.Game.Tactics",
    "Zan.Globalization",
    "Zan.Gui",
    "Zan.Gui.Barcode",
    "Zan.Gui.Browser",
    "Zan.Gui.Cad",
    "Zan.Gui.Cef",
    "Zan.Gui.Charts",
    "Zan.Gui.DataTable",
    "Zan.Gui.Firefox",
    "Zan.Gui.Markup",
    "Zan.Gui.Media",
    "Zan.Gui.Testing",
    "Zan.Gui.WebView",
    "Zan.Gui.Workflow",
    "Zan.Gui.Workplace",
    "Zan.Hardware",
    "Zan.Hosting",
    "Zan.IO",
    "Zan.Industrial",
    "Zan.Jobs",
    "Zan.Json",
    "Zan.Kafka",
    "Zan.Linq",
    "Zan.Mapping",
    "Zan.Media",
    "Zan.Messaging",
    "Zan.Mvc",
    "Zan.Net",
    "Zan.Office.Collab",
    "Zan.Office.Collab.Net",
    "Zan.Office.Core",
    "Zan.Office.Format",
    "Zan.Office.Pdf",
    "Zan.Office.Workflow",
    "Zan.Oss",
    "Zan.Pdf",
    "Zan.Pptx",
    "Zan.RabbitMQ",
    "Zan.Render3D",
    "Zan.Resilience",
    "Zan.Resources",
    "Zan.Scripting",
    "Zan.Sdk.Core",
    "Zan.Sdk.Hikvision",
    "Zan.Sdk.Jd",
    "Zan.Sdk.Jushuitan",
    "Zan.Sdk.OceanEngine",
    "Zan.Sdk.Steam",
    "Zan.Sdk.Taobao",
    "Zan.Sdk.Wechat",
    "Zan.Security",
    "Zan.Ssh",
    "Zan.Tensor",
    "Zan.Testing",
    "Zan.Text",
    "Zan.TextLayout",
    "Zan.Validation",
    "Zan.Web",
    "Zan.Web3",
    "Zan.Workflow",
    "Zan.Xlsx",
    "Zan.Xml",
}


def check_new_package_namespace_alignment(rel_path: str, lines: List[str]) -> Optional[str]:
    """Rule 8: Newly added .zan files under packages/<Pkg>/src/<Dir>/ must declare
    a namespace matching their directory path (Models/ leaf folder may use parent ns),
    and aligned packages must enforce package-name == root-dir == namespace-prefix."""
    norm = rel_path.replace("\\", "/")
    if not norm.endswith(".zan") or not norm.startswith("packages/"):
        return None
    m = re.match(r"^packages/([^/]+)/src/(.+)/[^/]+\.zan$", norm)
    if not m:
        return None
    pkg_name = m.group(1)
    dir_rel = m.group(2)
    dir_ns = dir_rel.replace("/", ".")
    allowed = {dir_ns}
    parts = dir_rel.split("/")
    if parts[-1] == "Models" and len(parts) >= 2:
        allowed.add(".".join(parts[:-1]))
    clean = declaration_text('\n'.join(line.rstrip('\r\n') for line in lines))
    match = re.search(r'(?:^|;)\s*namespace\s+([\w.]+)\s*[;{]', clean, re.M)
    decl_ns = match[1] if match else None
    if not decl_ns:
        return None
    if pkg_name in PREFIX_ALIGNED_PACKAGES and decl_ns != pkg_name and not decl_ns.startswith(pkg_name + "."):
        return (
            f"已归位包 '{pkg_name}' 的源码命名空间 '{decl_ns}' 必须以包名作为前缀（期望 '{pkg_name}' 或 '{pkg_name}.*'）。"
        )
    if decl_ns not in allowed:
        return (
            f"包源码命名空间 '{decl_ns}' 与目录 '{dir_rel}' 不一致（期望 {' 或 '.join(sorted(allowed))}）。\n"
            f"       请按精确命名空间导入规范（WC §18）将目录与 namespace 对齐，避免把独立模块堆进扁平根命名空间。"
        )
    return None


# Mask before counting braces. Preserve physical lines even inside multi-line
# literals. The same text is used for type and function declarations.
_NON_CODE = re.compile(
    r'//[^\n]*|/\*.*?\*/|""".*?"""|@\$?"(?:[^"]|"")*"|'
    r'"(?:[^"\\\n]|\\.)*"|\'(?:[^\'\\\n]|\\.)*\'', re.S)


def declaration_text(text: str) -> str:
    return _NON_CODE.sub(lambda m: ' ' + '\n' * m.group().count('\n'), text.lstrip('\ufeff'))


def oversized_methods(text: str) -> List[Tuple[str, str, int, int]]:
    """Return (owner, signature, start, size) for unambiguous block methods."""
    if text.count('\n') < MAX_FUNCTION_LINES:
        return []
    found = []
    scopes = []
    branches = []
    header = []
    start = 0
    for line_no, line in enumerate(declaration_text(text).split('\n'), 1):
        line = line.strip()
        if not line:
            continue
        if line.startswith('#'):
            # Start each conditional arm with the same lexical scopes. Don't
            # infer a span across incompatible alternatives.
            directive = line.split('(', 1)[0].split()[0]
            if directive == '#if':
                branches.append((scopes[:], []))
            elif branches and directive in ('#elif', '#else', '#endif'):
                before, arms = branches[-1]
                arms.append(scopes)
                if directive == '#endif':
                    branches.pop()
                    if any(arm != scopes for arm in arms):
                        scopes = before
                else:
                    scopes = before[:]
            header.clear()
            continue
        if not header and line.startswith('[') and line.endswith(']'):
            continue
        for part in re.split(r'([{};])', line):
            part = part.strip()
            if not part:
                continue
            if part not in ('{', '}', ';'):
                if not header:
                    start = line_no
                header.append(part)
                continue
            if part == '{':
                decl = ' '.join(header)
                container = re.search(r'\b(?:namespace|class|struct|record|interface)\s+([\w.]+)', decl)
                signature = ''
                if not container and all(scope[0] for scope in scopes):
                    decl = re.sub(r'^(?:\[[^\]]+\]\s*)+', '', decl)
                    prefix, paren, tail = decl.partition('(')
                    if paren and ')' in tail and '=' not in prefix and '=>' not in tail:
                        signature = re.sub(r'\s+', '', decl)
                scopes.append((container[1] if container else '', signature, start if signature else 0))
            elif part == '}' and scopes:
                _, signature, first = scopes.pop()
                size = line_no - first + 1
                if signature and size > MAX_FUNCTION_LINES:
                    owner = '.'.join(scope[0] for scope in scopes)
                    found.append((owner, signature, first, size))
            header.clear()
    return found


def function_violations(path: str, text: str, base: str = '') -> List[str]:
    methods = oversized_methods(text)
    if not methods:
        return []
    # Pair overloads and repeated conditional declarations one-to-one.
    limits = {}
    for owner, signature, _, size in oversized_methods(base):
        limits.setdefault((owner, signature), []).append(size)
    for sizes in limits.values():
        sizes.sort()
    violations = []
    for owner, signature, first, size in sorted(methods, key=lambda m: -m[3]):
        sizes = limits.get((owner, signature))
        limit = sizes.pop() if sizes else MAX_FUNCTION_LINES
        if size > limit:
            violations.append(f'[FAIL] {path}:{first} - 函数共 {size} 行，超过 {MAX_FUNCTION_LINES} 行上限'
                              f'（本次允许至 {limit} 行）。请按职责拆分。')
    return violations


_TYPE_HEADER = re.compile(
    r'(?:\[[^\]]*\]\s*)*'
    r'(?P<mods>(?:(?:public|internal|private|protected|static|abstract|sealed|partial|readonly|ref|async)\s+)*)'
    r'(?:(?P<kind>class|struct|interface|enum|record)\s+(?P<name>[^\W\d]\w*)'
    r'|delegate\s+[^(;]+?\b(?P<delegate>[^\W\d]\w*)\s*(?:<[^>]+>)?\s*\()')


def top_level_declarations(text: str):
    """Yield declarations at file or namespace scope, ignoring nested types."""
    clean = re.sub(r'^\s*#[^\n]*', '', declaration_text(text), flags=re.M)
    scopes = []
    start = 0
    for delimiter in re.finditer(r'[{};]', clean):
        header = clean[start:delimiter.start()].strip()
        start = delimiter.end()
        token = delimiter.group()
        if token == '}':
            if scopes:
                scopes.pop()
            continue
        if all(scopes):
            match = _TYPE_HEADER.match(header)
            if match:
                mods = match['mods'].split()
                yield (match['name'] or match['delegate'], match['kind'] or 'delegate',
                       'partial' in mods, 'public' in mods)
        if token == '{':
            scopes.append(bool(re.fullmatch(r'namespace\s+[\w.]+', header)))


def extract_top_level_types(lines: List[str]) -> List[Tuple[str, str, bool]]:
    text = '\n'.join(line.rstrip('\r\n') for line in lines)
    return [decl[:3] for decl in top_level_declarations(text)]


def production_source(path: str) -> bool:
    parts = path.replace('\\', '/').split('/')
    if not path.endswith('.zan') or any(p in ('tests', 'fixtures') for p in parts[:-1]):
        return False
    if parts[0] == 'packages':
        return len(parts) >= 4 and parts[2] == 'src'
    if parts[:2] == ['templates', 'library'] and parts[-1] == 'lib.zan':
        return False
    if parts[0] in ('templates', 'examples'):
        return parts[-1] != 'main.zan'
    return parts[0] in ('src', 'stdlib', 'tools')


def filename_issue(path: str, text: str) -> Optional[str]:
    if not production_source(path):
        return None
    if path.replace('\\', '/').startswith('templates/'):
        # The template expander substitutes the project name and renames App.zan.
        text = text.replace('{{NAME}}', 'App')
    types = list(top_level_declarations(text))
    if not types:
        return None
    directory, filename = path.replace('\\', '/').rsplit('/', 1)
    stem = filename[:-4]
    candidates = [t for t in types if t[1] != 'delegate'] or types
    public = [t for t in candidates if t[3]]
    # Several public helpers can wrap an internal implementation named after the file.
    primary = public if len(public) == 1 else candidates
    if any(stem == name or (partial and stem.startswith(name + '.') and all(stem.split('.')))
           for name, _, partial, _ in primary):
        return None
    if all(t[1] == 'delegate' for t in types) and stem.endswith('Delegates'):
        return None
    if directory.endswith('/Models') and stem.endswith('Models'):
        return None
    names = list(dict.fromkeys(t[0] for t in primary))
    if len(names) == 1:
        expected = names[0] + '.zan'
        if any(t[2] for t in primary):
            expected += ' 或 ' + names[0] + '.<职责>.zan'
        return f'文件名 {filename} 与主类型不一致，期望 {expected}'
    return '文件名与顶层类型不一致，请按主类型拆分或命名 ' + ', '.join(names)


def naming_violations(path: str, text: str, base: Optional[str] = None) -> Dict[str, str]:
    """Only unchanged historical mismatches at the same path are grandfathered."""
    if not production_source(path):
        return {}
    issues = {}
    error = filename_issue(path, text)
    if error and (base is None or error != filename_issue(path, base)):
        issues["filename"] = error
    if path.replace('\\', '/').startswith('packages/'):
        error = check_new_package_namespace_alignment(path, text.splitlines())
        if error and (base is None or error != check_new_package_namespace_alignment(path, base.splitlines())):
            issues["namespace"] = error
    return issues


def audit_names(paths: List[str]) -> int:
    """Read one index snapshot in batches. No writes, even with a dirty worktree."""
    raw = staged_files.git(['ls-files', '--stage', '-z', '--', *(paths or ['*.zan'])])
    files = []
    for record in raw.decode('utf-8').split('\0'):
        if record:
            meta, path = record.split('\t', 1)
            mode, oid, stage = meta.split()
            if stage == '0' and mode.startswith('100') and production_source(path):
                files.append((path, oid))
    counts = {}
    for start in range(0, len(files), 256):
        batch = files[start:start + 256]
        blobs = staged_files.git_batch_read([oid for _, oid in batch])
        for path, oid in batch:
            text = staged_files.normalize(blobs[oid])
            if text is None:
                raise RuntimeError(f'无法读取 {path}')
            row = counts.setdefault(path.split('/')[0], [0, 0, 0, 0])
            row[0] += 1
            errors = naming_violations(path, text)
            if errors:
                row[1] += 1
                for rule, error in errors.items():
                    row[2 if rule == 'filename' else 3] += 1
                    print(f'{path}: {error.splitlines()[0]}')
    counts['Total'] = [sum(row[i] for row in counts.values()) for i in range(4)]
    for area, (total, affected, names, namespaces) in counts.items():
        print(f'{area}: files={total} affected={affected} filename={names} namespace={namespaces}')
    return 0


_MVC_STRIP_NS = {"zan", "mvc", "controller", "controllers"}
_DAO_BOILERPLATE_METHODS = {"ById", "All", "Count", "Insert", "Delete"}


def _mvc_convention_path(ns: str, cls: str) -> str:
    parts = [p.lower() for p in ns.split(".") if p.lower() not in _MVC_STRIP_NS]
    short = cls[:-10] if cls.endswith("Controller") and len(cls) > 10 else cls
    short_l = short.lower()
    if parts and parts[-1] == "api" and len(short_l) > 3 and short_l.endswith("api"):
        short_l = short_l[:-3]
    parts.append(short_l)
    return "/" + "/".join(parts)


def _mvc_hygiene_findings(rel_path: str, text: str) -> List[Tuple[str, str]]:
    """Return (key, message) pairs for Rule 10 MVC/ORM anti-bloat checks."""
    norm = rel_path.replace("\\", "/")
    if not norm.endswith(".zan"):
        return []
    if not (norm.startswith("packages/Zan.Mvc/src/") or norm.startswith("templates/server/")):
        return []
    findings: List[Tuple[str, str]] = []
    clean = declaration_text(text)

    # 10a. Pure-shell DAO/Repo subclass of BaseRepository<T> (standalone or inline)
    for m in re.finditer(r"\bclass\s+(\w+)\s*:\s*BaseRepository<([\w\.]+)>\s*\{", clean):
        cls, model = m.group(1), m.group(2)
        depth = 0
        body_start = m.end() - 1
        i = body_start
        while i < len(clean):
            ch = clean[i]
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    break
            i += 1
        body = clean[body_start + 1 : i]
        methods = re.findall(
            r"(?:public|protected|private|internal)?\s*(?:static\s+)?(?:async\s+)?[\w<>\[\]\.]+\s+(\w+)\s*\(",
            body,
        )
        non_ctor = [x for x in methods if x != cls and x not in ("if", "for", "while", "switch", "catch", "return")]
        extra = [x for x in non_ctor if x not in _DAO_BOILERPLATE_METHODS]
        if not extra:
            findings.append((
                f"shell-dao:{cls}",
                f"禁止新增空壳仓储子类 '{cls} : BaseRepository<{model}>'（无自定义业务查询方法）。\n"
                f"       请直接在控制器中使用 this.Repo<{model}>() 或在服务层使用 new BaseRepository<{model}>(db)。",
            ))

    # 10b / 10c. Redundant convention [Route] and hardcoded self-URLs in ListPage/FormPage
    ns_m = re.search(r"(?:^|;)\s*namespace\s+([\w\.]+)\s*;", clean, re.M)
    cls_m = re.search(r"(?:public\s+|internal\s+)?(?:partial\s+)?class\s+(\w+)\s*:", clean)
    if ns_m and cls_m:
        conv = _mvc_convention_path(ns_m.group(1), cls_m.group(1))
        rel_conv = conv.lstrip("/")
        if re.search(rf'^\[Route\("{re.escape(rel_conv)}/\[action\]"\)\]', text, re.M):
            findings.append((
                f"redundant-route:{rel_conv}",
                f"控制器路由 [Route(\"{rel_conv}/[action]\")] 与约定路由 '{conv}' 完全一致，属于冗余硬编码。请直接省略该特性。",
            ))
        cls_name = cls_m.group(1)
        short = cls_name[:-10].lower() if cls_name.endswith("Controller") and len(cls_name) > 10 else cls_name.lower()
        if conv == f"/{short}" and re.search(r'^\[Route\("\[controller\]/\[action\]"\)\]', text, re.M):
            findings.append((
                f"redundant-route:{short}",
                f"控制器路由 [Route(\"[controller]/[action]\")] 与约定路由 '{conv}' 完全一致，属于冗余硬编码。请直接省略该特性。",
            ))
        if re.search(
            rf'^[ \t]*\[Route\("{re.escape(conv)}"\)\]\r?\n(?=(?:[ \t]*\[[^\n]+\]\r?\n)*[ \t]*(?:public\s+)?(?:async\s+)?void\s+Index\s*\()',
            text,
            re.M,
        ):
            findings.append((
                f"redundant-index-route:{conv}",
                f"Index() 上的 [Route(\"{conv}\")] 与约定路由一致，请直接省略该特性。",
            ))
        for m in re.finditer(
            rf'(TbarAdd|TbarCustom|TbarDownload|OpsEdit|OpsDel|Ops|TbarAct|FormPage\.Of)\([^;\n]*"{re.escape(conv)}/([^"/]+)"',
            text,
        ):
            helper, action = m.group(1), m.group(2)
            findings.append((
                f"self-url:{helper}:{action}",
                f"{helper}(...) 硬编码了本控制器前缀 '{conv}/{action}'。请改用无参重载或相对动作名 '{action}'。",
            ))
    return findings


def mvc_hygiene_violations(rel_path: str, text: str, base: Optional[str] = None) -> List[str]:
    """Incremental Rule 10 check: block newly introduced MVC/ORM boilerplate."""
    cur = _mvc_hygiene_findings(rel_path, text)
    if not cur:
        return []
    old_keys = {k for k, _ in _mvc_hygiene_findings(rel_path, base)} if base is not None else set()
    out = []
    seen = set()
    for k, msg in cur:
        if k in old_keys or k in seen:
            continue
        seen.add(k)
        out.append(f"[FAIL] {rel_path}:1 - {msg}")
    return out


def audit_mvc() -> int:
    """Audit packages/Zan.Mvc and templates/server for Rule 10 MVC/ORM hygiene."""
    roots = [os.path.join(REPO_ROOT, "packages", "Zan.Mvc", "src"), os.path.join(REPO_ROOT, "templates", "server")]
    counts = {"files": 0, "shell_dao": 0, "redundant_route": 0, "self_url": 0}
    for root in roots:
        if not os.path.isdir(root):
            continue
        for dp, _, fns in os.walk(root):
            for fn in sorted(fns):
                if not fn.endswith(".zan"):
                    continue
                full = os.path.join(dp, fn)
                rel = os.path.relpath(full, REPO_ROOT).replace("\\", "/")
                counts["files"] += 1
                text = open(full, "r", encoding="utf-8", errors="replace").read()
                for k, msg in _mvc_hygiene_findings(rel, text):
                    if k.startswith("shell-dao:"):
                        counts["shell_dao"] += 1
                    elif k.startswith("redundant-"):
                        counts["redundant_route"] += 1
                    elif k.startswith("self-url:"):
                        counts["self_url"] += 1
                    print(f"{rel}: {msg.splitlines()[0]}")
    print(
        f"MVC audit: files={counts['files']} shell_dao={counts['shell_dao']} "
        f"redundant_route={counts['redundant_route']} self_url={counts['self_url']}"
    )
    return 0


def line_violations(path: str, number: int, line: str) -> List[str]:
    stripped = strip_comments_and_strings(line)
    violations = []
    for check in (check_double_underscore, check_stdlib_dependency, check_non_gui_package_dependency,
                  check_compiler_package_include, check_pascal_case_api):
        err = check(path, number, line, stripped)
        if err:
            violations.append(f"[FAIL] {path}:{number} - {err}")
    return violations


def check_staged() -> int:
    """Run all checks against git staged changes."""
    staged_diff = parse_staged_diff()
    changes = staged_files.staged_entries()

    # Read the index, including partially staged files. A rename keeps the old
    # path as its baseline. Read short production files too for naming comparisons.
    entries = [(kind, path, old or path) for kind, path, old in changes
               if path.endswith('.zan') or (kind == 'A' and path.endswith(('.c', '.h')))]
    staged = staged_files.git_batch_read([':' + path for _, path, _ in entries])
    baseline = staged_files.git_batch_read([
        'HEAD:' + old for kind, path, old in entries if kind in ('M', 'R')
        and ((kind == 'M' and production_source(path)) or
             (staged[':' + path] or b'').count(b'\n') >= MAX_FUNCTION_LINES)])
    violations = []
    for kind, path, old in entries:
        text = staged_files.normalize(staged[':' + path]) or ''
        if path.endswith('.zan'):
            base = staged_files.normalize(baseline.get('HEAD:' + old)) or ''
            violations.extend(function_violations(path, text, base))
            for error in naming_violations(path, text, base if kind == 'M' else None).values():
                violations.append(f'[FAIL] {path}:1 - {error}')
            violations.extend(mvc_hygiene_violations(path, text, base if kind == 'M' else None))
        if kind != 'A':
            continue
        lines = text.splitlines()
        if len(lines) > MAX_NEW_FILE_LINES:
            violations.append(
                f"[FAIL] {path}:1 - 新建文件行数 ({len(lines)} 行) 超过 {MAX_NEW_FILE_LINES} 行门禁上限。\n"
                f"       请按模块职责拆分，禁止新增巨石单体文件。"
            )

    # 2. Check added lines across staged diffs
    for rel_path, added_lines in staged_diff.items():
        for line_num, raw_line in added_lines:
            violations.extend(line_violations(rel_path, line_num, raw_line))

    # 3. Zan.Gui layering ratchet (whole-file counts vs. baseline, see gui_layer_rules.py).
    #    A crash in the checker itself must not block every commit in the repo: report it loudly
    #    and let the commit through.
    try:
        if __package__:
            from . import gui_layer_rules
        else:
            import gui_layer_rules
        violations.extend(gui_layer_rules.check_staged(changes))
    except Exception as exc:  # noqa: BLE001 - tool failure is reported, not fatal
        sys.stderr.write(f"[WARN] Zan.Gui 分层机检自身出错，本次已跳过：{exc}\n")

    if violations:
        sys.stderr.write("=" * 70 + "\n")
        sys.stderr.write("【代码规范门禁拦截】发现不符合规范的代码，提交已被拒绝：\n")
        sys.stderr.write("=" * 70 + "\n\n")
        for v in violations:
            sys.stderr.write(v + "\n\n")
        sys.stderr.write("请修正上述违规项后重新提交。\n")
        return 1

    return 0


def check_files(paths: List[str]) -> int:
    """Run checks directly on whole files."""
    violations = []
    for p in paths:
        rel_path = os.path.relpath(p, REPO_ROOT)
        if not os.path.isfile(p):
            continue
        with open(p, "r", encoding="utf-8", errors="replace") as f:
            lines = f.readlines()

        if rel_path.endswith(".zan"):
            text = "".join(lines)
            violations.extend(function_violations(rel_path, text))
            for error in naming_violations(rel_path, text).values():
                violations.append(f'[FAIL] {rel_path}:1 - {error}')
            violations.extend(mvc_hygiene_violations(rel_path, text))
        for idx, raw_line in enumerate(lines, start=1):
            violations.extend(line_violations(rel_path, idx, raw_line))

    if violations:
        sys.stderr.write(f"发现 {len(violations)} 处规范违规：\n")
        for v in violations:
            sys.stderr.write(v + "\n")
        return 1

    print("代码规范检查通过，零违规。")
    return 0


def audit_packages() -> int:
    """Audit all packages/*/src/**/*.zan for namespace, filename-type, and code standard compliance."""
    pkg_root = os.path.join(REPO_ROOT, "packages")
    pkgs = sorted(d for d in os.listdir(pkg_root) if os.path.isdir(os.path.join(pkg_root, d)))
    totals = {"files": 0, "ns_mm": 0, "fn_mm": 0, "pascal": 0, "dunder": 0, "non_gui": 0}
    rows = []
    for pkg in pkgs:
        src = os.path.join(pkg_root, pkg, "src")
        if not os.path.isdir(src):
            continue
        st = {"files": 0, "ns_mm": 0, "fn_mm": 0, "pascal": 0, "dunder": 0, "non_gui": 0}
        for dp, _, fns in os.walk(src):
            for fn in sorted(fns):
                if not fn.endswith(".zan"):
                    continue
                full = os.path.join(dp, fn)
                rel = os.path.relpath(full, REPO_ROOT).replace("\\", "/")
                with open(full, "r", encoding="utf-8", errors="replace") as f:
                    lines = f.readlines()
                st["files"] += 1
                if check_new_package_namespace_alignment(rel, lines):
                    st["ns_mm"] += 1
                if filename_issue(rel, "".join(lines)):
                    st["fn_mm"] += 1
                for idx, raw in enumerate(lines, start=1):
                    s = strip_comments_and_strings(raw)
                    if check_double_underscore(rel, idx, raw, s):
                        st["dunder"] += 1
                    if check_non_gui_package_dependency(rel, idx, raw, s):
                        st["non_gui"] += 1
                    if check_pascal_case_api(rel, idx, raw, s):
                        st["pascal"] += 1
        for k in totals:
            totals[k] += st[k]
        if any(st[k] > 0 for k in ("ns_mm", "fn_mm", "pascal", "dunder", "non_gui")):
            rows.append((pkg, st))

    clean_count = len(pkgs) - len(rows)
    print(f"Packages audited: {len(pkgs)} (100% clean: {clean_count}, with remaining debt: {len(rows)})")
    print(
        f"Totals: files={totals['files']} ns_mm={totals['ns_mm']} fn_mm={totals['fn_mm']} "
        f"pascal={totals['pascal']} dunder={totals['dunder']} non_gui={totals['non_gui']}"
    )
    if rows:
        print(f"\n{'Package':<24} {'Files':>5} {'NsMM':>5} {'FnMM':>5} {'Pasc':>5} {'__':>4} {'NGui':>4}")
        for pkg, st in rows:
            print(
                f"{pkg:<24} {st['files']:>5} {st['ns_mm']:>5} {st['fn_mm']:>5} "
                f"{st['pascal']:>5} {st['dunder']:>4} {st['non_gui']:>4}"
            )
    return 0


def audit_route_map(args: List[str]) -> int:
    """Print Route -> Controller -> Source -> DB Table traceability map."""
    if args:
        scan_roots = [os.path.abspath(a) for a in args]
    else:
        scan_roots = [
            os.path.join(REPO_ROOT, "packages", "Zan.Mvc", "src"),
            os.path.join(REPO_ROOT, "templates", "server"),
        ]
    lookup_roots = list(dict.fromkeys([os.path.join(REPO_ROOT, "packages", "Zan.Mvc", "src")] + scan_roots))

    model_to_table: Dict[str, str] = {}
    dao_to_model: Dict[str, str] = {}
    prop_to_table: Dict[str, str] = {}

    for root in lookup_roots:
        if not os.path.isdir(root):
            continue
        for dp, _, fns in os.walk(root):
            for fn in sorted(fns):
                if not fn.endswith(".zan"):
                    continue
                full = os.path.join(dp, fn)
                text = open(full, "r", encoding="utf-8", errors="replace").read()
                for m in re.finditer(
                    r'\[Table\((?:Name\s*=\s*)?"([^"]+)"\)\][\s\S]{0,200}?\bclass\s+(\w+)',
                    text,
                ):
                    model_to_table[m.group(2)] = m.group(1)
                for m in re.finditer(r'\bclass\s+(\w+)\s*:\s*BaseRepository<([\w\.]+)>', text):
                    dao_to_model[m.group(1)] = m.group(2).split(".")[-1]

    for root in lookup_roots:
        if not os.path.isdir(root):
            continue
        for dp, _, fns in os.walk(root):
            for fn in sorted(fns):
                if not fn.endswith(".zan"):
                    continue
                full = os.path.join(dp, fn)
                text = open(full, "r", encoding="utf-8", errors="replace").read()
                for m in re.finditer(r'\bBaseRepository<([\w\.]+)>\s+(\w+)\s*\{', text):
                    mdl = m.group(1).split(".")[-1]
                    prop_to_table[m.group(2)] = model_to_table.get(mdl, mdl)
                for m in re.finditer(r'\b(\w+Dao)\s+(\w+)\s*\{', text):
                    mdl = dao_to_model.get(m.group(1))
                    if mdl:
                        prop_to_table[m.group(2)] = model_to_table.get(mdl, mdl)

    ctrl_bases = {
        "Controller", "AppController", "AdminController", "ApiController",
        "AdminApiController", "CrudScreenController", "Zan.Mvc.AdminApiController",
        "LicAdminController", "CollabAdminController",
    }
    rows: List[Tuple[str, str, str, str]] = []
    seen_tables = set()

    for root in scan_roots:
        if not os.path.isdir(root):
            continue
        for dp, _, fns in os.walk(root):
            for fn in sorted(fns):
                if not fn.endswith(".zan"):
                    continue
                full = os.path.join(dp, fn)
                rel = os.path.relpath(full, REPO_ROOT).replace("\\", "/")
                text = open(full, "r", encoding="utf-8", errors="replace").read()
                clean = declaration_text(text)
                ns_m = re.search(r'(?:^|;)\s*namespace\s+([\w\.]+)\s*;', clean, re.M)
                cls_m = re.search(
                    r'(?:public\s+|internal\s+)?(?:partial\s+)?class\s+(\w+)\s*:\s*([\w\.]+)',
                    clean,
                )
                if not ns_m or not cls_m:
                    continue
                cls_name, base_name = cls_m.group(1), cls_m.group(2)
                if base_name not in ctrl_bases and not base_name.endswith("Controller"):
                    continue
                if re.search(rf'\babstract\s+class\s+{re.escape(cls_name)}\b', clean):
                    continue

                raw_cls_m = re.search(
                    rf'(?:public\s+|internal\s+)?(?:partial\s+)?class\s+{re.escape(cls_name)}\s*:',
                    text,
                )
                cls_pos = raw_cls_m.start() if raw_cls_m else 0
                cls_line = text[:cls_pos].count("\n") + 1
                header_slice = text[max(0, cls_pos - 400):cls_pos]
                rt_m = re.search(r'\[Route\("([^"]+)"\)\]', header_slice)
                if rt_m:
                    raw_rt = rt_m.group(1).replace("/[action]", "").strip("/")
                    base_route = "/" + raw_rt if raw_rt else "/"
                else:
                    base_route = _mvc_convention_path(ns_m.group(1), cls_name)

                tables = []
                def add_tbl(t: str) -> None:
                    if t and t not in tables:
                        tables.append(t)
                        seen_tables.add(t)

                for m in re.finditer(r'(?:Repo|BaseRepository)<([\w\.]+)>', text):
                    mdl = m.group(1).split(".")[-1]
                    add_tbl(model_to_table.get(mdl, mdl))
                for m in re.finditer(r'\b(\w+Dao)\b', text):
                    mdl = dao_to_model.get(m.group(1))
                    if mdl:
                        add_tbl(model_to_table.get(mdl, mdl))
                for m in re.finditer(r'\bthis\.(\w+)\b', text):
                    t = prop_to_table.get(m.group(1))
                    if t:
                        add_tbl(t)
                for m in re.finditer(r'CrudConf\.Of\(\s*"([^"]+)"', text):
                    add_tbl(m.group(1))
                for m in re.finditer(r'(?:DbTable\.Of\([^,]+,|\.Table\()\s*"([^"]+)"', text):
                    add_tbl(m.group(1))

                tbl_str = ", ".join(tables) if tables else "-"
                rows.append((base_route, cls_name, f"{rel}:{cls_line}", tbl_str))

    rows.sort(key=lambda r: (r[0], r[2]))
    print(f"{'Route':<34} {'Controller':<24} {'Tables':<32} Source")
    for rt, cls_name, loc, tbl_str in rows:
        print(f"{rt:<34} {cls_name:<24} {tbl_str:<32} {loc}")
    print(f"\nRoute map: controllers={len(rows)} tables={len(seen_tables)}")
    return 0


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--staged":
        sys.exit(check_staged())
    elif len(sys.argv) > 1 and sys.argv[1] == "--audit-names":
        sys.exit(audit_names(sys.argv[2:]))
    elif len(sys.argv) > 1 and sys.argv[1] == "--audit-packages":
        sys.exit(audit_packages())
    elif len(sys.argv) > 1 and sys.argv[1] == "--audit-mvc":
        sys.exit(audit_mvc())
    elif len(sys.argv) > 1 and sys.argv[1] == "--route-map":
        sys.exit(audit_route_map(sys.argv[2:]))
    elif len(sys.argv) > 1:
        sys.exit(check_files(sys.argv[1:]))
    else:
        # Default to checking staged if in git repo
        sys.exit(check_staged())


if __name__ == "__main__":
    main()
