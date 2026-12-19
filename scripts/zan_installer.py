#!/usr/bin/env python3
"""Package an already-built Zan app with the target platform's installation tools."""
import argparse
import errno
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import subprocess
import time

SUFFIXES = {'windows': '.msi', 'linux': '.deb', 'macos': '.pkg',
            'android': '.apk', 'ios': '.ipa', 'ohos': '.hap'}
MOBILE = {'android', 'ios', 'ohos'}


def options():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=SUFFIXES, required=True)
    parser.add_argument('--source', type=Path, required=True, help='Native executable, .app, or mobile package/archive')
    parser.add_argument('--out-dir', type=Path, required=True)
    parser.add_argument('--id', required=True, help='Stable reverse-DNS application ID')
    parser.add_argument('--name', required=True, help='Application name')
    parser.add_argument('--version', required=True, help='Numeric major.minor.patch')
    parser.add_argument('--publisher', help='MSI publisher (defaults to application name)')
    parser.add_argument('--arch', choices=['x64', 'arm64'])
    parser.add_argument('--extra', type=Path, action='append', default=[], help='Additional document (repeatable)')
    parser.add_argument('--desktop-icon', type=Path, help='Linux only: install a menu launcher and PNG or PNG-backed ICO icon')
    parser.add_argument('--deb-recommends', action='append', default=[], metavar='PACKAGE[|ALTERNATIVE]',
                        help='Linux only: recommended Debian package or alternatives (repeatable)')
    parser.add_argument('--signing', type=Path, help='Local JSON containing signing selectors, never passwords')
    return parser


def _unique_signing_fields(pairs):
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError('Duplicate signing option')
    return fields


def read_signing(path):
    if path is None:
        return {}
    data = json.loads(path.read_text(encoding='utf-8-sig'), object_pairs_hook=_unique_signing_fields)
    if data is None:
        return {}
    if not isinstance(data, dict) or any(not isinstance(v, str) or not v.strip() for v in data.values()):
        raise ValueError('Expected a JSON object with non-empty string signing options, null or {}')
    return data


def _sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def _matches(path, digest):
    # A Windows rename can expose the new name before the writer releases its
    # handle. Reopen the winner for verification, never replace or trust it.
    for attempt in range(6):
        if not path.is_symlink() and not path.exists():
            return False
        try:
            if path.is_symlink() or not path.is_file() or _sha256(path) != digest:
                raise RuntimeError('Installer output conflict: ' + path.name)
            return True
        except PermissionError as error:
            if os.name != 'nt' or error.errno != errno.EACCES or attempt == 5:
                raise
            time.sleep(0.005 * 2**attempt)


def _publish_once(staged, destination, digest):
    # Both paths are on the output volume. Never replace a concurrent winner.
    try:
        if os.name == 'nt':
            os.rename(staged, destination)
        else:
            os.link(staged, destination)
    except FileExistsError:
        if not _matches(destination, digest):
            raise


def package(args):
    target = args.target
    if not re.fullmatch(r'[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)+', args.id) or len(args.id) > 120:
        raise ValueError('Use a lowercase reverse-DNS application ID')
    for text in (args.name, args.publisher or args.name):
        if not re.fullmatch(r'[\w][\w .-]{0,62}', text) or text.endswith((' ', '.')):
            raise ValueError('Invalid name or publisher')
    if not re.fullmatch(r'(?:0|[1-9][0-9]{0,2})\.(?:0|[1-9][0-9]{0,2})\.(?:0|[1-9][0-9]{0,4})', args.version) or any(
            int(n) > limit for n, limit in zip(args.version.split('.'), [255, 255, 65535])):
        raise ValueError('Invalid version (maximum 255.255.65535)')
    source = args.source.resolve(strict=True)
    if args.desktop_icon is not None and target != 'linux':
        raise ValueError('--desktop-icon requires a Linux package')
    if args.deb_recommends and target != 'linux':
        raise ValueError('--deb-recommends requires a Linux package')
    icon = args.desktop_icon.resolve(strict=True) if args.desktop_icon is not None else None
    extras = [p.resolve(strict=True) for p in args.extra]
    if any(not p.is_file() for p in extras) or len({p.name.casefold() for p in [source, *extras]}) != len(extras)+1:
        raise ValueError('Extras must be unique files with distinct names')
    signing = read_signing(args.signing)
    if target in MOBILE:
        if extras or args.arch:
            raise ValueError('Mobile archives determine their own architecture and contents')
    elif not args.arch:
        raise ValueError('Specify --arch for desktop targets')
    dest = args.out_dir.resolve()
    if source.is_dir() and (dest == source or dest.is_relative_to(source)):
        raise ValueError('Output must be outside input bundle')
    dest.mkdir(parents=True, exist_ok=True)
    stem = f'{args.name}-{args.version}-{target}' + ('-' + args.arch if args.arch else '')
    with tempfile.TemporaryDirectory(prefix='.zan-package-', dir=dest) as scratch:
        output = Path(scratch) / ('installer' + SUFFIXES[target])
        if target == 'windows':
            from zan_windows_installer import build_windows
            build_windows(source, output, signing, args.id, args.name, args.version, args.arch, extras, args.publisher or args.name)
        elif target in MOBILE:
            from zan_mobile_installer import build_verified_mobile
            verified = build_verified_mobile(target, source, output, signing)
        else:
            from zan_unix_installer import build_unix
            build_unix(target, source, output, signing, args.id, args.name, args.version, args.arch,
                       extras, desktop_icon=icon, deb_recommends=args.deb_recommends)
        if output.is_symlink() or not output.is_file() or not output.stat().st_size:
            raise RuntimeError('Packaging produced no installation file')
        digest = _sha256(output)
        if target in MOBILE and digest != verified:
            raise RuntimeError('Mobile package changed after signature verification')
        final = dest / (stem + '-' + digest[:12] + output.suffix)
        checksum = final.with_name(final.name + '.sha256')
        config = args.signing.resolve(strict=True) if args.signing else None
        if any(p in [source, icon, config, *extras] for p in (final, checksum)):
            raise ValueError('Input would be overwritten')
        receipt = Path(scratch) / 'checksum'
        receipt.write_text(f'{digest}  {final.name}\n', encoding='utf-8')
        # The installer is the commit point. A retry can reuse an orphan receipt.
        present = _matches(final, digest)
        _publish_once(receipt, checksum, _sha256(receipt))
        if not present:
            _publish_once(output, final, digest)
        return final


if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))  # support python -I in SDK scripts
    cli = options()
    try:
        print(package(cli.parse_args()))
    except (ValueError, OSError, RuntimeError, subprocess.SubprocessError) as exc:
        cli.exit(1, f'zan-installer: {exc}\n')
