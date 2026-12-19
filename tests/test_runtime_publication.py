"""Check Windows runtime cache publication with a supplied SDK compiler and disposable output."""
import argparse
import ctypes
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def exercise(compiler, root):
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith('ZAN_')}
    cache = root / 'runtime'
    cache.mkdir()
    env.update(ZAN_RUNTIME_CACHE_DIR=str(cache), ZAN_CACHE_DIR=str(root / 'cache'),
               TEMP=str(root), TMP=str(root), LOCALAPPDATA=str(root))
    code = root / 'hello.zan'
    code.write_text('using System;\nclass Program { static void Main(string[] args) { Console.WriteLine(args[0]); } }\n')
    core = cache / 'zanc2_zanrt_core.obj'
    stamp = cache / 'zanc2_zanrt_core.obj.stamp'
    report = dict(compiler=digest(compiler), source=digest(code), runs={}, evidence={})

    def run(name, success=True):
        exe = root / (name + '.exe')
        log_path = root / (name + '.log')
        command = [str(compiler), str(code), '--auto-stdlib', '--strict-runtime', '-v', '-o', str(exe)]
        with log_path.open('xb') as log:
            proc = subprocess.run(command, cwd=root, env=env, timeout=90, stdout=log, stderr=subprocess.STDOUT)
        report['runs'][name] = proc.returncode
        row = report['evidence'][name] = dict(command=command, log=digest(log_path))
        if proc.returncode != (0 if success else 1) or success != exe.is_file():
            raise ValueError(f'Unexpected {name} status {proc.returncode}')
        if success:
            output = root / (name + '.out')
            output.write_bytes(subprocess.check_output([exe, name], cwd=root, env=env, timeout=15))
            if output.read_bytes().splitlines() != [name.encode()]:
                raise ValueError('Program output mismatch')
            row.update(program=digest(exe), output=digest(output))

    run('cold')
    identity = stamp.read_bytes()
    when = core.stat().st_mtime_ns
    run('warm')
    if not identity or stamp.read_bytes() != identity or core.stat().st_mtime_ns != when:
        raise ValueError('Warm build replaced a valid cache entry')
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateFileW.restype = ctypes.c_void_p

    def check_entry(artifact, prefix, magic, diagnostic):
        marker = artifact.with_name(artifact.name + '.stamp')
        lock = artifact.with_name(artifact.name + '.lock')
        original = marker.read_bytes()
        if len(original) != 32 or not artifact.read_bytes().startswith(magic):
            raise ValueError(f'Invalid initial cache entry {artifact.name}')
        stale = b'incomplete'
        marker.write_bytes(stale)
        previous = digest(artifact)
        handle = kernel.CreateFileW(str(lock), 0x40000000, 0, None, 4, 0x80, None)
        if handle == ctypes.c_void_p(-1).value:
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            run(prefix + 'locked', False)
            log = (root / (prefix + 'locked.log')).read_bytes()
            if diagnostic not in log or artifact.name.encode() not in log:
                raise ValueError('Missing link failure or expected runtime build step')
            if marker.read_bytes() != stale or digest(artifact) != previous or list(cache.glob('*.tmp.*')):
                raise ValueError('Lock contention damaged a cache entry or left temporary files')
        finally:
            kernel.CloseHandle(ctypes.c_void_p(handle))
        run(prefix + 'repaired')
        if marker.read_bytes() != original or not artifact.read_bytes().startswith(magic):
            raise ValueError('Did not repair a stale stamp')
        # Simulate a stop after moving the artifact and before committing the stamp.
        marker.unlink()
        artifact.write_bytes(stale)
        run(prefix + 'interrupted')
        if (marker.read_bytes() != original or not artifact.read_bytes().startswith(magic)
                or list(cache.glob('*.tmp.*'))):
            raise ValueError('Did not recover an interrupted publication')
        report[artifact.name] = dict(stamp=digest(marker), artifact=digest(artifact))

    check_entry(core, '', b'\x64\x86', b'[K0001] linking failed: cannot build pure-Zan core runtime')
    check_entry(cache / 'libzantimer.a', 'archive-', b'!<arch>\n',
                b'zanc2: error: cannot build pure-Zan runtime unit timer')
    report.update(stamp=digest(stamp), core=digest(core))
    if digest(compiler) != report['compiler']:
        raise ValueError('Compiler changed during test')
    (root / 'report.json').write_text(json.dumps(report, indent=2))
    print('PASS', report['compiler'], report['runs'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compiler', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if os.name != 'nt':
        parser.error('Windows required')
    folder = Path(tempfile.mkdtemp(prefix='runtime-publication-', dir=args.out.resolve(strict=True)))
    print(folder, flush=True)
    exercise(args.compiler.resolve(strict=True), folder)
