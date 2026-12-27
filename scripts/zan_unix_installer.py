"""Build native Debian and macOS installers.

Use {} for unsigned output. Linux accepts only {"gpg_fingerprint": "<full
fingerprint>"} for a debsigs origin signature. macOS accepts
{"installer_identity": "<exact installer certificate common name>"} with an
optional "notary_profile" Keychain profile for xcrun notarytool + stapler.
Configure private keys and unlocking through gpg-agent or Keychain. The
macOS caller is responsible for signing the input app before packaging.
"""
import os
from pathlib import Path
import plistlib
import re
import shutil
import struct
import subprocess
import tempfile
import unicodedata
import zlib
from xml.parsers.expat import ExpatError


def _run(tool, *args, stdout=subprocess.PIPE):
    result = subprocess.run(
        [tool, *map(str, args)], stdin=subprocess.DEVNULL, stdout=stdout,
        stderr=subprocess.PIPE, env={**os.environ, 'LC_ALL': 'C'}, timeout=600,
    )
    if result.returncode:
        detail = result.stderr.decode('utf-8', 'replace').strip()
        raise RuntimeError(f'{tool} failed ({result.returncode}): {detail}')
    return result.stdout


def _signer(target, signing):
    if not isinstance(signing, dict):
        raise ValueError('Expected a signing dictionary')
    if not signing:
        return None, None
    if target == 'linux':
        value = signing.get('gpg_fingerprint')
        if set(signing) != {'gpg_fingerprint'} or not isinstance(value, str):
            raise ValueError('Signing requires only gpg_fingerprint')
        if not re.fullmatch(r'[a-fA-F0-9]{40}(?:[a-fA-F0-9]{24})?', value):
            raise ValueError('Expected a full GPG fingerprint')
        return value.upper(), None
    allowed = {'installer_identity', 'notary_profile'}
    if not set(signing).issubset(allowed) or 'installer_identity' not in signing:
        raise ValueError('Signing requires installer_identity (and optional notary_profile)')
    value = signing.get('installer_identity')
    if not isinstance(value, str) or not value.strip() or not value.isprintable() or value.startswith('-'):
        raise ValueError('Expected an installer certificate common name')
    notary = signing.get('notary_profile')
    if notary is not None:
        if not isinstance(notary, str) or not notary.strip() or not notary.isprintable() or notary.startswith('-'):
            raise ValueError('Expected a notarytool keychain profile name')
    return value, notary


def _directory(root, *parts):
    # Do not propagate a private build user's umask into system directories.
    directory = root
    for part in parts:
        directory = directory / part
        directory.mkdir(exist_ok=True)
        directory.chmod(0o755)
    return directory


def _documents(extras, root, *parts):
    if not extras:
        return
    directory = _directory(root, *parts)
    for doc in extras:
        dest = directory / doc.name
        shutil.copyfile(doc, dest)
        dest.chmod(0o644)


def _deb_payload(package, dest, signed):
    # debsigs signs the concatenated member bodies, excluding ar headers/padding.
    members = ['debian-binary', 'control.tar.gz', 'data.tar.gz']
    expected = members + (['_gpgorigin'] if signed else [])
    if _run('ar', 't', package).decode().splitlines() != expected:
        raise RuntimeError('Unexpected Debian archive members')
    with dest.open('wb') as stream:
        _run('ar', 'p', package, *members, stdout=stream)


def _sign_deb(package, work, fingerprint):
    payload = work / 'payload'
    signature = work / '_gpgorigin'
    gpg = ('gpg', '--no-options', '--batch', '--no-tty')
    _deb_payload(package, payload, signed=False)
    _run(*gpg, '--local-user', fingerprint, '--output', signature, '--detach-sign', payload)
    _run('ar', 'q', package, signature)

    # Verify the bytes actually embedded in the finished archive. A signing
    # subkey may differ from the selected primary key (last VALIDSIG field).
    _deb_payload(package, payload, signed=True)
    signature.write_bytes(_run('ar', 'p', package, '_gpgorigin'))
    status = _run(*gpg, '--status-fd', '1', '--verify', signature, payload)
    valid = [line.split() for line in status.splitlines() if line.startswith(b'[GNUPG:] VALIDSIG ')]
    if len(valid) != 1 or len(valid[0]) < 3 or fingerprint.encode() not in (valid[0][2], valid[0][-1]):
        raise RuntimeError('Debian signature does not match the requested GPG key')


def _desktop_png(icon):
    """Use a standalone PNG or the largest PNG frame in an application ICO."""
    if not isinstance(icon, Path) or not icon.is_file() or icon.stat().st_size > 8 * 1024 * 1024:
        raise ValueError('Expected a desktop icon up to 8 MiB')
    data = icon.read_bytes()
    magic = b'\x89PNG\r\n\x1a\n'
    expected = None
    if data.startswith(b'\0\0\1\0') and len(data) >= 6:
        count = int.from_bytes(data[4:6], 'little')
        if not 1 <= count <= 256 or len(data) < 6 + 16 * count:
            raise ValueError('Invalid ICO directory')
        frames = []
        for index in range(count):
            w, h, size, pos = struct.unpack_from('<BB6xII', data, 6 + 16 * index)
            if pos < 6 + 16 * count or not size or pos + size > len(data):
                raise ValueError('Invalid ICO image range')
            if w == h and data.startswith(magic, pos):
                frames.append((w or 256, pos, size))
        if not frames:
            raise ValueError('ICO requires a square PNG frame')
        expected, pos, size = max(frames)
        data = data[pos:pos+size]
    if not data.startswith(magic + b'\0\0\0\rIHDR') or len(data) < 45:
        raise ValueError('Expected a PNG icon')
    w, h = struct.unpack_from('>II', data, 16)
    if w != h or w not in (16, 22, 24, 32, 48, 64, 96, 128, 192, 256, 512) or expected not in (None, w):
        raise ValueError('Expected a square hicolor icon size')
    pos = 8
    pixels = False
    while pos + 12 <= len(data):
        size, kind = struct.unpack_from('>I4s', data, pos)
        end = pos + 8 + size
        if end + 4 > len(data) or zlib.crc32(data[pos+4:end]) != int.from_bytes(data[end:end+4], 'big'):
            raise ValueError('Corrupt desktop icon')
        if kind == b'IDAT' and size:
            pixels = True
        if kind == b'IEND':
            if pixels and not size and end + 4 == len(data):
                return w, data
            break
        pos = end + 4
    raise ValueError('Incomplete desktop icon')


def _desktop_entry(root, binary, app_id, name, icon):
    # Construct Exec from the installed basename. Do not accept shell commands,
    # field codes or launcher fragments from document files.
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._+-]*', binary.name):
        raise ValueError('Expected a simple Linux desktop executable name')
    size, png = _desktop_png(icon)
    icons = _directory(root, 'usr', 'share', 'icons', 'hicolor', f'{size}x{size}', 'apps')
    image = icons / f'{app_id}.png'
    image.write_bytes(png)
    image.chmod(0o644)
    entry = _directory(root, 'usr', 'share', 'applications') / f'{app_id}.desktop'
    title = name.strip().replace('\\', '\\\\')
    entry.write_text(
        f'[Desktop Entry]\nType=Application\nName={title}\nExec=/usr/bin/{binary.name}\n'
        f'Icon={app_id}\nTerminal=false\nCategories=Utility;\n', encoding='utf-8', newline='\n')
    entry.chmod(0o644)


def _recommendations(groups):
    """Accept unversioned Debian names only. Never embed raw control lines."""
    if not isinstance(groups, (list, tuple)):
        raise ValueError('Expected a list of recommended Debian packages')
    fields = []
    for group in groups:
        if not isinstance(group, str):
            raise ValueError('Expected a Debian package name')
        names = [part.strip(' ') for part in group.split('|')]
        if not all(re.fullmatch(r'[a-z0-9][a-z0-9+.-]+', name) for name in names):
            raise ValueError('Invalid recommended Debian package name')
        fields.append(' | '.join(names))
    return 'Recommends: ' + ', '.join(fields) + '\n' if fields else ''


def _deb(source, package, work, signer, app_id, name, version, arch, extras, desktop_icon, recommendations):
    if not source.is_file() or not os.access(source, os.X_OK):
        raise ValueError('Linux input must be an executable file')
    with source.open('rb') as stream:
        header = stream.read(64)
    machine = {'x64': 62, 'arm64': 183}[arch]
    if not header.startswith(b'#!') and (
        len(header) != 64 or not header.startswith(b'\x7fELF\x02\x01') or
        int.from_bytes(header[16:18], 'little') not in (2, 3) or  # ET_EXEC or PIE
        int.from_bytes(header[18:20], 'little') != machine
    ):
        raise ValueError('Expected a matching 64-bit Linux ELF executable or script')

    root = _directory(work, 'root')
    control = _directory(root, 'DEBIAN') / 'control'
    deb_arch = 'amd64' if arch == 'x64' else 'arm64'
    package_id = app_id.lower()
    email = os.getenv('ZAN_DEB_EMAIL', 'noreply@example.invalid')
    if not re.fullmatch(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', email):
        raise ValueError('Invalid ZAN_DEB_EMAIL address')
    control.write_text(
        f'Package: {package_id}\nVersion: {version}\nArchitecture: {deb_arch}\n'
        f'Maintainer: {name} <{email}>\n{recommendations}Description: {name}\n',
        encoding='utf-8',
    )
    control.chmod(0o644)
    binary = _directory(root, 'usr', 'bin') / source.name
    shutil.copyfile(source, binary)
    binary.chmod(0o755)
    if desktop_icon is not None:
        _desktop_entry(root, binary, app_id, name, desktop_icon)
    _documents(extras, root, 'usr', 'share', 'doc', package_id)
    _run('dpkg-deb', '--root-owner-group', '-Zgzip', '--build', root, package)
    if signer:
        _sign_deb(package, work, signer)
    _run('dpkg-deb', '--info', package)


def _pkg(source, package, work, signer, notary_profile, app_id, version, arch, extras):
    if not source.is_dir() or source.suffix != '.app':
        raise ValueError('macOS input must be an .app directory')
    contents = source / 'Contents'
    try:
        info = plistlib.loads((contents / 'Info.plist').read_bytes())
    except (OSError, plistlib.InvalidFileException, ExpatError) as exc:
        raise ValueError('Invalid application Info.plist') from exc
    executable = info.get('CFBundleExecutable') if isinstance(info, dict) else None
    if not isinstance(executable, str) or not executable or Path(executable).name != executable:
        raise ValueError('Invalid CFBundleExecutable')
    binary = contents / 'MacOS' / executable
    if not binary.is_file() or not os.access(binary, os.X_OK):
        raise ValueError('Missing application executable')
    _run('lipo', binary, '-verify_arch', 'x86_64' if arch == 'x64' else 'arm64')

    root = _directory(work, 'root')
    applications = _directory(root, 'Applications')
    _run('ditto', source, applications / source.name)
    _documents(extras, root, 'Library', 'Application Support', app_id, 'Documentation')
    options = ['--sign', signer] if signer else []
    _run('pkgbuild', '--root', root, '--install-location', '/', '--identifier', app_id,
         '--version', version, '--ownership', 'recommended', *options, package)
    if signer:
        report = _run('pkgutil', '--check-signature', package).decode('utf-8', 'replace')
        leaf = re.search(r'(?m)^[ \t]*1\.[ \t]+(.+)$', report)
        signed = re.search(r'(?m)^[ \t]*Status: signed by ', report)
        if not signed or not leaf or leaf[1].strip() != signer:
            raise RuntimeError('Installer signature does not match the requested certificate')
    if notary_profile:
        notary_out = _run('xcrun', 'notarytool', 'submit', package,
                          '--keychain-profile', notary_profile, '--wait').decode('utf-8', 'replace')
        if not re.search(r'(?im)^[ \t]*status:[ \t]*Accepted\b', notary_out):
            raise RuntimeError('macOS notarization was not accepted by Apple notary service')
        _run('xcrun', 'stapler', 'staple', package)
        _run('xcrun', 'stapler', 'validate', package)


def build_unix(target: str, source: Path, output: Path, signing: dict, app_id: str,
               name: str, version: str, arch: str, extras: list, *, desktop_icon=None, deb_recommends=()) -> None:
    """Publish a single installer after successful packaging and requested verification."""
    if target not in ('linux', 'macos') or arch not in ('x64', 'arm64'):
        raise ValueError('Expected linux/macos and x64/arm64')
    suffix = '.deb' if target == 'linux' else '.pkg'
    if not isinstance(output, Path) or output.suffix != suffix or not isinstance(source, Path):
        raise ValueError(f'Expected Path inputs and a {suffix} output')
    if not isinstance(app_id, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.-]+', app_id):
        raise ValueError('Invalid application identifier')
    if not isinstance(name, str) or not name.strip() or not name.isprintable():
        raise ValueError('Invalid application name')
    if not isinstance(version, str) or not re.fullmatch(r'[0-9]+(?:\.[0-9]+)*', version):
        raise ValueError('Invalid package version')
    signer, notary_profile = _signer(target, signing)
    recommendations = _recommendations(deb_recommends)
    if target != 'linux' and recommendations:
        raise ValueError('Package recommendations require Linux')
    if desktop_icon is not None and (target != 'linux' or not isinstance(desktop_icon, Path)
                                     or desktop_icon.resolve() == output.resolve()):
        raise ValueError('Desktop icons require a distinct Linux input')
    if not isinstance(extras, list) or not all(isinstance(doc, Path) for doc in extras):
        raise ValueError('Expected a list of document paths')
    try:
        names = set()
        for doc in extras:
            key = unicodedata.normalize('NFC', doc.name).casefold()
            if not doc.is_file() or key in names:
                raise ValueError('Expected documents with distinct filenames')
            names.add(key)
        output = output.absolute()
        if output.is_symlink() or output.resolve() in {p.resolve() for p in [source, *extras]}:
            raise ValueError('Output must be distinct from the inputs')
        if target == 'macos' and source.resolve() in output.resolve().parents:
            raise ValueError('Output must be outside the app bundle')
        # Use the native temp filesystem for Unix permissions, even when
        # publishing to a shared Windows volume from WSL.
        with tempfile.TemporaryDirectory(prefix='zan-unix-') as tmp, \
                tempfile.TemporaryDirectory(dir=output.parent) as staging:
            work = Path(tmp)
            package = Path(staging).absolute() / ('installer' + suffix)
            if target == 'linux':
                _deb(source, package, work, signer, app_id, name, version, arch, extras, desktop_icon, recommendations)
            else:
                _pkg(source.resolve(), package, work, signer, notary_profile, app_id, version, arch, extras)
            if package.is_symlink() or not package.is_file() or not package.stat().st_size:
                raise RuntimeError('No installer produced')
            package.replace(output)
    except (OSError, subprocess.SubprocessError) as exc:
        raise RuntimeError(f'Unable to build {suffix} installer: {exc}') from exc
