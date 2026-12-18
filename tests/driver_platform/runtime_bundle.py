"""Build and exercise a host runtime, or verify a prebuilt cross-target matrix."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'tests/codegen/runtime_from_source.zan'


def run(*args, reject=None, env=None):
    result = subprocess.run(args, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding='utf-8', errors='replace', timeout=180, env=env)
    if reject is None:
        if result.returncode or re.search(r"'\+(aes|pclmul)' is not a recognized feature", result.stdout):
            raise RuntimeError(result.stdout[-3500:])
    elif result.returncode == 0 or reject not in result.stdout:
        raise RuntimeError(f'expected rejection {reject!r}: {result.stdout}')
    return result.stdout


def auto_env(root):
    env = dict(os.environ, ZAN_RUNTIME_BUNDLE_ROOT=str(root))
    for name in ('ZAN_RUNTIME_OBJ', 'ZAN_RUNTIME_EXTRA_OBJS', 'ZAN_RUNTIME_SRC', 'ZAN_ACCEL_SRC'):
        env.pop(name, None)
    return env


def check_inventory():
    # The platform shims (e.g. WASI exception tag) and third-party libraries remain.
    retired = re.compile(r'(?:libzancrypto\.a|zan_(?:crypto|embed_api|inflate)\.o|zanrt_(?!ehtag\.)\w+\.(?:obj|o))$')
    stale = [p for p in (ROOT / 'toolchain').rglob('*') if retired.fullmatch(p.name)]
    for path in (ROOT / 'packages').glob('Zan.*/src/**/drivers/**/libzan_*.*'):
        if re.search(rb'(?:gui_runtime|zan_(?:image|video|audio|game))\.c\x00', path.read_bytes()):
            stale.append(path)
    if stale:
        raise RuntimeError(f'obsolete runtime or C driver: {stale}')


def verify_files(directory, wasm):
    lines = (directory / 'zan-runtime.sha256').read_text(encoding='utf-8').splitlines()
    if not lines[0].startswith('# zan-runtime-v1 '):
        raise RuntimeError('missing versioned target header')
    names = set()
    for line in lines[1:]:
        digest, name = line.split('  ')
        if name != Path(name).name or name in names:
            raise RuntimeError(f'bad entry {name!r}')
        names.add(name)
        data = (directory / name).read_bytes()
        if not data or hashlib.sha256(data).hexdigest() != digest:
            raise RuntimeError(f'invalid digest: {name}')
        if re.search(rb'(?:rt_(?:io|hw_\w+|sync|timer|decimal)|zan_inflate)\.c\x00', data):
            raise RuntimeError(f'old C object in {name}')
    if len(names) != (10 if wasm else 13) or not {'libzancrypto.a', 'libzantimer.a', 'libzancrash.a'} <= names:
        raise RuntimeError(f'incomplete runtime: {names}')


def exercise(zanc, directory, output, target, auto=False):
    host = target == 'host'
    verify_files(directory, target == 'wasm32')
    args = [zanc, SOURCE, '--auto-stdlib', '--no-packages', '--target', target, '--verbose', '-o', output]
    if not auto:
        args += ['--runtime-dir', directory]
    log = run(*args, env=auto_env(directory.parent) if auto else None).replace('\\', '/')
    if auto and '[runtime] selected ' not in log:
        raise RuntimeError(f'no automatic runtime selection: {log}')
    for name in ('libzantimer.a', 'libzancrash.a', 'libzancrypto.a'):
        if (directory / name).as_posix() not in log:
            raise RuntimeError(f'linker did not consume {name}: {log}')
    if not output.is_file() or not output.stat().st_size:
        raise RuntimeError(f'missing linked consumer for {target}')
    if host:
        expected = SOURCE.with_suffix('.out').read_text(encoding='utf-8').strip()
        actual = run(output).strip()
        if actual != expected:
            raise RuntimeError(actual)
        # Even an unused archive must be verified. Never modify a supplied kit.
        archive = directory / 'libzancrypto.a'
        data = archive.read_bytes()
        try:
            archive.write_bytes(data[:-1] + bytes([data[-1] ^ 1]))
            run(*args, reject='SHA-256 mismatch')
            archive.unlink()
            run(*args, reject='missing pure-Zan runtime artifact')
        finally:
            archive.write_bytes(data)
        run(*args, '--runtime-from-source', reject='cannot be combined')
        run(*args, '--runtime-obj', archive, reject='cannot be combined')
        manifest = directory / 'zan-runtime.sha256'
        original = manifest.read_bytes()
        try:
            manifest.write_bytes(original.replace(b'cpu=', b'cpu=wrong-', 1))
            run(*args, reject='SHA-256 mismatch')
            manifest.unlink()
            run(*args, reject='missing runtime manifest')
        finally:
            manifest.write_bytes(original)
    print('runtime OK', target, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--zanc', type=Path, required=True)
    parser.add_argument('--work', type=Path, required=True)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--wasm-node', type=Path)
    mode.add_argument('--matrix', type=Path, help='verify the output of the pure_zan_runtime target')
    args = parser.parse_args()
    check_inventory()
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    zanc = args.zanc.resolve()
    if args.wasm_node:
        directory = work / 'runtime bundles' / 'wasm32'
        output = work / 'runtime.wasm'
        run(zanc, '--target', 'wasm32', '--precompile-runtime', directory)
        exercise(zanc, directory, output, 'wasm32', auto=True)
        # A 64-bit atomic load of a 32-bit destructor table pointer let LLVM
        # elide the closure destructor. Check the weak witness after release.
        actual = run(args.wasm_node, '--no-warnings', ROOT / 'tests/wasm32/wasi_run.mjs', output)
        if actual.strip() != SOURCE.with_suffix('.out').read_text(encoding='utf-8').strip():
            raise RuntimeError(actual)
        env = auto_env(directory.parent)
        args = [zanc, SOURCE, '--target', 'wasm32-wasi', '--auto-stdlib', '--no-packages',
                '--verbose', '-o', output]
        if '[runtime] selected ' not in run(*args, env=env):
            raise RuntimeError('WASI alias did not select the wasm32 bundle')
        manifest = directory / 'zan-runtime.sha256'
        original = manifest.read_bytes()
        try:
            manifest.unlink()
            run(*args, env=env, reject='missing runtime manifest')
            if '[runtime] selected ' in run(*args, '--runtime-from-source', env=env):
                raise RuntimeError('automatic bundle overrode source mode')
            published = [zanc, ROOT / 'tests/wasm32/delegate_fnptr.zan', *args[2:], '--publish']
            if '[runtime] selected ' in run(*published, env=env):
                raise RuntimeError('automatic bundle overrode publish mode')
        finally:
            manifest.write_bytes(original)
    elif args.matrix:
        targets = ('win-x64', 'win-arm64', 'android-x64', 'android-arm64', 'linux-x64', 'linux-arm64',
                   'linux-x64-musl', 'linux-arm64-musl', 'ohos-x64', 'ohos-arm64', 'macos-x64',
                   'macos-arm64', 'ios-arm64', 'wasm32')
        for target in targets:
            suffix = '.exe' if target.startswith('win-') else '.wasm' if target == 'wasm32' else ''
            exercise(zanc, args.matrix.resolve() / target, work / (target + suffix), target, auto=True)
        run(zanc, SOURCE, '--auto-stdlib', '--target', 'linux-arm64', '--runtime-dir',
            args.matrix.resolve() / 'linux-x64', '-o', work / 'wrong-arch', reject='SHA-256 mismatch')
    else:
        directory = work / 'host runtime'
        run(zanc, '--precompile-runtime', directory)
        exercise(zanc, directory, work / ('runtime.exe' if os.name == 'nt' else 'runtime'), 'host')


if __name__ == '__main__':
    main()
