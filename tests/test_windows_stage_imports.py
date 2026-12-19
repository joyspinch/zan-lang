"""Check both Windows SDK cross sysroots and link the file staging fixture.

Requires llvm-readobj. No generated program is executed.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check(sdk, output, reader):
    compiler = sdk / 'toolchain/zanc.exe'
    fixture = Path(__file__).resolve().parent / 'conformance/file_write_new.zan'
    stage = sdk / 'stdlib/System/IO/WindowsFileStage.zan'
    inputs = {p: sha(p) for p in (compiler, fixture, stage)}
    report = dict(compiler=inputs[compiler], source=inputs[fixture], stage=inputs[stage],
                  targets={}, executed=False)
    for target, machine in [('win-arm64', 'ARM64'), ('win-x64', 'AMD64')]:
        archive = sdk / 'toolchain' / target / 'mingw/lib/libntdll.a'
        inputs[archive] = sha(archive)
        root = output / target
        root.mkdir()
        cache = root / 'runtime'
        cache.mkdir()
        env = {k: v for k, v in os.environ.items() if not k.upper().startswith('ZAN_')}
        env.update(ZAN_RUNTIME_CACHE_DIR=str(cache), ZAN_CACHE_DIR=str(root / 'cache'))
        exe = root / 'staging.exe'
        deps = root / 'inputs.txt'
        with (root / 'build.log').open('xb') as log:
            subprocess.run([compiler, fixture, '--auto-stdlib', '--target', target, '--checked',
                            '--strict-runtime', '--emit-deps', deps, '-O2', '-o', exe],
                           cwd=root, env=env, check=True, timeout=240, stdout=log, stderr=subprocess.STDOUT)
        if stage not in {Path(p) for p in deps.read_text(encoding='utf-8-sig').splitlines()}:
            raise ValueError(f'{target} did not use the selected SDK stage')
        for name, path in [('archive', archive), ('program', exe)]:
            flags = ['--file-headers'] + (['--coff-imports'] if name == 'program' else [])
            text = subprocess.check_output([reader, *flags, path], timeout=30).decode('utf-8')
            (root / (name + '.txt')).write_text(text, encoding='utf-8')
            if 'IMAGE_FILE_MACHINE_' + machine not in text:
                raise ValueError(f'{target} wrong {name} machine')
            if name == 'archive':
                present = re.search(r'(?im)^Symbol: __imp_NtSetInformationFile\s*$', text)
            else:
                present = re.search(r'(?i)Name: ntdll\.dll\s[^}]*Symbol: NtSetInformationFile\s', text)
            if not present:
                raise ValueError(f'{target} missing NTFS publication import in {name}')
        report['targets'][target] = dict(archive=inputs[archive], exe=sha(exe), dependencies=sha(deps))
    if any(sha(p) != expected for p, expected in inputs.items()):
        raise ValueError('SDK or staging fixture changed during the check')
    (output / 'report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sdk', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--reader', default='llvm-readobj')
    args = parser.parse_args()
    directory = Path(tempfile.mkdtemp(prefix='windows-stage-', dir=args.out.resolve(strict=True)))
    print(directory, flush=True)
    check(args.sdk.resolve(strict=True), directory, args.reader)
    print('PASS Windows staging imports, compile only')
