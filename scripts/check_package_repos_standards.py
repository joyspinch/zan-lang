#!/usr/bin/env python3
"""Unified code-standards check and audit for independent package repos (zan-packages-split/*).

Usage:
  # Audit all independent package repos under --root (default: ../zan-packages-split)
  python3 -B scripts/check_package_repos_standards.py [--root <dir>]

  # Staged pre-commit gate inside a single independent package repo (called by scripts/hooks/pkg/pre-commit)
  python3 -B /path/to/zan-lang/scripts/check_package_repos_standards.py --staged
"""
import argparse
import os
from pathlib import Path
import re
import subprocess
import sys

SKIP_DIRS = {'.git', 'build', '_scratch', 'dist', 'tests', 'fixtures', 'node_modules', '__pycache__'}
BAD_DIR_NAMES = {'Misc', 'Common', 'Helpers', 'Utils'}
MAX_FILE_LINES = 3000
MAX_DIR_LOGICAL_UNITS = 15

DUNDER_RE = re.compile(r'\b__[A-Za-z0-9_]+')
PUB_TYPE_RE = re.compile(
    r'^\s*public\s+(?:partial\s+|static\s+|abstract\s+|sealed\s+)*(class|struct|interface|enum)\s+([A-Za-z_][A-Za-z0-9_]*)',
    re.M,
)
PUB_METHOD_RE = re.compile(
    r'^\s*public\s+(?:static\s+|virtual\s+|override\s+|abstract\s+|async\s+|new\s+|unsafe\s+)*[\w<>\[\],.?]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>]+>)?\s*\(',
    re.M,
)
NAMESPACE_RE = re.compile(r'^\s*namespace\s+([A-Za-z_][A-Za-z0-9_.]*)\s*;', re.M)
SKIP_METHOD_NAMES = {'if', 'for', 'foreach', 'while', 'switch', 'return', 'new', 'using', 'lock', 'catch'}
# Recognized external ABI / platform symbol prefixes allowed outside Zan internals
ALLOWED_DUNDER_PREFIXES = ('__wasi_', '__NATIVE_XCOMPONENT_OBJ__', '__metadata__')
# Compiler contract names mirrored from scripts/check_code_standards.py & AiStrictGate.zan
COMPILER_CONTRACT_NAMES = ('__AttrRoutes', '__ZanControlCatalog', '__Conn')


def strip_comments_and_strings(text):
    """Strip line/block comments and string/char literals while preserving line numbers."""
    out = []
    i, n = 0, len(text)
    while i < n:
        c = text[i]
        nxt = text[i + 1] if i + 1 < n else ''
        if c == '/' and nxt == '/':
            j = text.find('\n', i)
            if j < 0:
                break
            out.append('\n')
            i = j + 1
            continue
        if c == '/' and nxt == '*':
            j = text.find('*/', i + 2)
            end = j + 2 if j >= 0 else n
            out.append('\n' * text.count('\n', i, end))
            i = end
            continue
        if c == '"' or (c in '@$' and (nxt == '"' or (nxt in '@$' and text[i + 2:i + 3] == '"'))):
            k = i
            verbatim = False
            while text[k] != '"':
                verbatim = verbatim or text[k] == '@'
                k += 1
            k += 1
            while k < n:
                ch = text[k]
                if verbatim:
                    if ch == '"':
                        if text[k + 1:k + 2] == '"':
                            k += 2
                            continue
                        break
                elif ch == '\\':
                    k += 2
                    continue
                elif ch == '"' or ch == '\n':
                    break
                k += 1
            out.append('""' + '\n' * text.count('\n', i, min(k + 1, n)))
            i = k + 1
            continue
        if c == "'":
            k = i + 1
            k += 2 if text[k:k + 1] == '\\' else 1
            if text[k:k + 1] == "'":
                out.append("''")
                i = k + 1
                continue
        out.append(c)
        i += 1
    return ''.join(out)


def git_out(cwd, *args):
    res = subprocess.run(
        ['git', *args],
        cwd=cwd,
        capture_output=True,
        text=True,
        encoding='utf-8',
        errors='replace',
    )
    return res.returncode, res.stdout


def check_file_text(rel_path, text, is_new=False):
    errors = []
    warnings = []
    lines = text.count('\n') + 1 if text else 0

    if is_new and lines > MAX_FILE_LINES:
        errors.append(f'{rel_path}: new file has {lines} lines (limit {MAX_FILE_LINES}, WC §17.4)')

    parts = set(Path(rel_path).parts[:-1])
    bad_parts = sorted(parts & BAD_DIR_NAMES)
    if is_new and bad_parts:
        errors.append(f'{rel_path}: disallowed catch-all directory name(s) {bad_parts} (WC §17.8)')

    raw_lines = text.splitlines()
    code = strip_comments_and_strings(text)

    # Public type PascalCase (no underscore), exempting compiler contract types,
    # plus Master Law #4 check against stuttered `*Apis*Api*` codegen type names.
    for m in PUB_TYPE_RE.finditer(code):
        kind, name = m.group(1), m.group(2)
        if name in COMPILER_CONTRACT_NAMES:
            continue
        if not name[0].isupper() or '_' in name:
            errors.append(f'{rel_path}: public {kind} `{name}` must be PascalCase without underscores (WC §17.3)')
        if re.search(r'Apis[A-Z]\w*Api\b', name):
            errors.append(
                f'{rel_path}: public {kind} `{name}` contains stuttered `Apis...Api` codegen naming '
                f'(ZAN_STANDARD 母定律四：非二不抽，扁平门面)'
            )

    # Master Law #4: block pure single-JsonValue `*Param.zan` wrapper classes
    p = Path(rel_path)
    if p.name.endswith('Param.zan') and 'class ' in code:
        fields = re.findall(r'\b(?:public|private|internal)?\s*(JsonValue\??|[A-Za-z0-9_<>\[\].?]+)\s+([A-Za-z_][A-Za-z0-9_]*)\s*;', code)
        non_const_fields = [(t, n) for t, n in fields if t not in ('return', 'throw', 'using', 'namespace')]
        if len(non_const_fields) == 1 and non_const_fields[0][0].startswith('JsonValue'):
            errors.append(
                f'{rel_path}: pure single-JsonValue `*Param` wrapper class is prohibited; '
                f'pass scalar parameters or `JsonValue` directly (ZAN_STANDARD 母定律四)'
            )

    # Master Law #1: block stuttered `<Mod>/(Model|Models|Dao)/<Mod>` double-nested module directories
    dir_parts_raw = p.parts[:-1]
    for i in range(len(dir_parts_raw) - 2):
        if dir_parts_raw[i + 1] in ('Model', 'Models', 'Dao') and dir_parts_raw[i] == dir_parts_raw[i + 2]:
            errors.append(
                f'{rel_path}: stuttered directory `{dir_parts_raw[i]}/{dir_parts_raw[i + 1]}/{dir_parts_raw[i + 2]}` '
                f'violates topological isomorphism (ZAN_STANDARD 母定律一)'
            )

    # Public method PascalCase (no underscore), exempting operator overloads `op_*` & compiler contracts
    for m in PUB_METHOD_RE.finditer(code):
        name = m.group(1)
        if name in SKIP_METHOD_NAMES or name in COMPILER_CONTRACT_NAMES or name.startswith('op_'):
            continue
        if not name[0].isupper() or '_' in name:
            errors.append(f'{rel_path}: public method `{name}` must be PascalCase without underscores (WC §17.3)')

    # Hand-written __ identifiers outside comments and strings
    for idx, code_line in enumerate(code.splitlines(), 1):
        raw_line = raw_lines[idx - 1] if idx - 1 < len(raw_lines) else ''
        if 'zan-allow-dunder' in raw_line:
            continue
        for m in DUNDER_RE.finditer(code_line):
            tok = m.group(0)
            if tok in COMPILER_CONTRACT_NAMES or tok.startswith(ALLOWED_DUNDER_PREFIXES):
                continue
            errors.append(f'{rel_path}:{idx}: hand-written `__` identifier `{tok}` (WC §17.1)')

    # Directory namespace alignment check (soft warning for src/Zan/... layouts)
    if len(p.parts) >= 3 and p.parts[0] == 'src' and p.suffix == '.zan':
        ns_match = NAMESPACE_RE.search(code)
        if ns_match:
            ns = ns_match.group(1)
            dir_parts = list(p.parts[1:-1])
            if dir_parts and dir_parts[-1] == 'Models':
                dir_parts = dir_parts[:-1]
            expected_prefix = '.'.join(dir_parts)
            if expected_prefix and ns != expected_prefix and not ns.startswith(expected_prefix + '.'):
                warnings.append(
                    f'{rel_path}: namespace `{ns}` may not align with directory `{expected_prefix}` (WC §17.6)'
                )

    return errors, warnings


def run_staged():
    rc, top = git_out(os.getcwd(), 'rev-parse', '--show-toplevel')
    if rc != 0 or not top.strip():
        return 0
    repo = top.strip()

    rc, diff = git_out(repo, 'diff', '--cached', '--name-status', '-z')
    if rc != 0:
        return 0

    tokens = diff.split('\0')
    entries = []
    i = 0
    while i < len(tokens) and tokens[i]:
        status = tokens[i]
        i += 1
        if status.startswith(('R', 'C')):
            if i + 1 < len(tokens):
                _old = tokens[i]
                new = tokens[i + 1]
                entries.append((status[0], new))
                i += 2
        else:
            if i < len(tokens):
                entries.append((status[0], tokens[i]))
                i += 1

    all_errors = []
    all_warnings = []
    for status, rel in entries:
        if status == 'D' or not rel.endswith('.zan'):
            continue
        rc, content = git_out(repo, 'show', f':{rel}')
        if rc != 0:
            continue
        errs, warns = check_file_text(rel, content, is_new=(status == 'A'))
        # Only fail staged check on newly introduced errors relative to HEAD when modifying existing files
        if status == 'M':
            rc_h, head_content = git_out(repo, 'show', f'HEAD:{rel}')
            if rc_h == 0:
                head_errs, _ = check_file_text(rel, head_content, is_new=False)
                norm_head = {re.sub(r':\d+:', ':<L>:', e) for e in head_errs}
                errs = [e for e in errs if re.sub(r':\d+:', ':<L>:', e) not in norm_head]
        all_errors.extend(errs)
        all_warnings.extend(warns)

    for w in all_warnings[:10]:
        sys.stderr.write(f'[WARN] {w}\n')
    if all_errors:
        sys.stderr.write('zan-pkg-gate: blocked by code standards (WC §17):\n')
        for e in all_errors:
            sys.stderr.write(f'  [FAIL] {e}\n')
        sys.stderr.write('  Bypass only for proven false positives with `git commit --no-verify` + reason.\n')
        return 1
    return 0


def run_audit(root):
    root = Path(root).resolve()
    if not root.is_dir():
        sys.stderr.write(f'error: root directory not found: {root}\n')
        return 2

    repos = sorted(p for p in root.iterdir() if p.is_dir() and (p / '.git').exists())
    total_files = 0
    hooks_set = 0
    dirty_repos = []
    over_3000 = []
    bad_dirs = []
    pub_bad = []
    pub_method_bad = []
    dunder_files = []
    dense_sdk = []
    dense_non_sdk = []
    stuttered_api_types = []
    json_param_wrappers = []
    split_model_dirs = []
    stuttered_mod_dirs = []

    for repo in repos:
        rc, hp = git_out(repo, 'config', '--get', 'core.hooksPath')
        if rc == 0 and hp.strip():
            hooks_set += 1
        rc, st = git_out(repo, 'status', '--porcelain')
        if rc == 0 and st.strip():
            dirty_repos.append((repo.name, len(st.splitlines())))

        for dp, dns, fns in os.walk(repo):
            dns[:] = [d for d in dns if d not in SKIP_DIRS]
            rel_dp = os.path.relpath(dp, root)
            if 'Model' in dns and 'Models' in dns:
                split_model_dirs.append(rel_dp)
            dp_parts = Path(rel_dp).parts
            if len(dp_parts) >= 3 and dp_parts[-2] in ('Model', 'Models', 'Dao') and dp_parts[-3] == dp_parts[-1]:
                stuttered_mod_dirs.append(rel_dp)
            for d in dns:
                if d in BAD_DIR_NAMES:
                    bad_dirs.append(os.path.join(rel_dp, d))
            zan_fns = [f for f in fns if f.endswith('.zan')]
            if zan_fns:
                logical = {f[:-4].split('.')[0] for f in zan_fns}
                if len(logical) > MAX_DIR_LOGICAL_UNITS:
                    if repo.name.startswith('zan-sdk-'):
                        dense_sdk.append((len(logical), rel_dp))
                    else:
                        dense_non_sdk.append((len(logical), rel_dp))
            for f in zan_fns:
                total_files += 1
                fp = os.path.join(dp, f)
                rel_fp = os.path.relpath(fp, root)
                try:
                    text = Path(fp).read_text(encoding='utf-8', errors='ignore')
                except OSError:
                    continue
                lines = text.count('\n') + 1 if text else 0
                if lines > MAX_FILE_LINES:
                    over_3000.append((lines, rel_fp))
                raw_lines = text.splitlines()
                code = strip_comments_and_strings(text)
                for m in PUB_TYPE_RE.finditer(code):
                    kind, name = m.group(1), m.group(2)
                    if name in COMPILER_CONTRACT_NAMES:
                        continue
                    if not name[0].isupper() or '_' in name:
                        pub_bad.append((rel_fp, kind, name))
                    if re.search(r'Apis[A-Z]\w*Api\b', name):
                        stuttered_api_types.append((rel_fp, name))
                if f.endswith('Param.zan') and 'class ' in code:
                    fields = re.findall(
                        r'\b(?:public|private|internal)?\s*(JsonValue\??|[A-Za-z0-9_<>\[\].?]+)\s+([A-Za-z_][A-Za-z0-9_]*)\s*;',
                        code,
                    )
                    non_const_fields = [(t, n) for t, n in fields if t not in ('return', 'throw', 'using', 'namespace')]
                    if len(non_const_fields) == 1 and non_const_fields[0][0].startswith('JsonValue'):
                        json_param_wrappers.append(rel_fp)
                for m in PUB_METHOD_RE.finditer(code):
                    name = m.group(1)
                    if name in SKIP_METHOD_NAMES or name in COMPILER_CONTRACT_NAMES or name.startswith('op_'):
                        continue
                    if not name[0].isupper() or '_' in name:
                        pub_method_bad.append((rel_fp, name))
                hits = []
                for idx, code_line in enumerate(code.splitlines(), 1):
                    raw_line = raw_lines[idx - 1] if idx - 1 < len(raw_lines) else ''
                    if 'zan-allow-dunder' in raw_line:
                        continue
                    for m in DUNDER_RE.finditer(code_line):
                        tok = m.group(0)
                        if tok not in COMPILER_CONTRACT_NAMES and not tok.startswith(ALLOWED_DUNDER_PREFIXES):
                            hits.append(tok)
                if hits:
                    dunder_files.append((rel_fp, len(hits), sorted(set(hits))[:3]))

    print(f'Packages: {len(repos)} (git hooks configured: {hooks_set}/{len(repos)}, dirty: {len(dirty_repos)})')
    print(f'Total .zan files (excl tests/build): {total_files}')
    print(f'Files > {MAX_FILE_LINES} lines: {len(over_3000)}')
    for ln, p in sorted(over_3000, reverse=True)[:10]:
        print(f'  {ln:5d}  {p}')
    print(f'Disallowed catch-all dirs (Misc/Common/Helpers/Utils): {len(bad_dirs)}')
    for d in sorted(bad_dirs):
        print(f'  {d}')
    print(f'Sibling Model/Models split dirs: {len(split_model_dirs)}')
    for d in sorted(split_model_dirs):
        print(f'  {d}')
    print(f'Stuttered <Mod>/(Model|Dao)/<Mod> dirs: {len(stuttered_mod_dirs)}')
    for d in sorted(stuttered_mod_dirs):
        print(f'  {d}')
    print(f'Public types violating PascalCase: {len(pub_bad)}')
    for p, k, n in pub_bad:
        print(f'  {k} {n}  ({p})')
    print(f'Stuttered Apis...Api public types: {len(stuttered_api_types)}')
    for p, n in stuttered_api_types[:10]:
        print(f'  {n}  ({p})')
    print(f'Pure single-JsonValue *Param wrappers: {len(json_param_wrappers)}')
    for p in json_param_wrappers[:10]:
        print(f'  {p}')
    print(f'Public methods violating PascalCase (excl op_*): {len(pub_method_bad)}')
    for p, n in pub_method_bad[:10]:
        print(f'  {n}  ({p})')
    print(f'Files with real non-exempt `__` identifiers: {len(dunder_files)}')
    for p, c, sample in sorted(dunder_files, key=lambda x: -x[1])[:12]:
        print(f'  {c:3d}  {p}  {sample}')
    print(f'Dirs > {MAX_DIR_LOGICAL_UNITS} logical units: SDK={len(dense_sdk)}, non-SDK={len(dense_non_sdk)}')
    for cnt, d in sorted(dense_non_sdk, reverse=True)[:10]:
        print(f'  {cnt:3d}  {d}')
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--staged', action='store_true', help='run incremental pre-commit check in current repo')
    parser.add_argument(
        '--root',
        type=Path,
        default=Path(__file__).resolve().parents[2] / 'zan-packages-split',
        help='root folder containing independent package git repos',
    )
    args = parser.parse_args()
    if args.staged:
        return run_staged()
    return run_audit(args.root)


if __name__ == '__main__':
    raise SystemExit(main())
