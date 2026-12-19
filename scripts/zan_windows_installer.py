"""Per-user MSI packaging for Zan applications using WiX 5 and optional Authenticode."""
import hashlib
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import uuid
import xml.etree.ElementTree as ET


def run_tool(tool, *args, cwd):
    result = subprocess.run([tool, *args], cwd=cwd, check=False, timeout=300)
    if result.returncode:
        raise RuntimeError(f'{Path(tool).name} returned {result.returncode}')


def get_tool(name):
    exe = shutil.which(os.environ.get('ZAN_' + name.upper(), name))
    if not exe:
        raise RuntimeError(f'Install {name} or set ZAN_{name.upper()} to its executable')
    return str(Path(exe).resolve())


def sign_windows(path, signing):
    if not signing:
        return
    thumb = signing.get('thumbprint', '')
    if set(signing) - {'thumbprint', 'timestamp'} or not re.fullmatch('[0-9a-fA-F]{40}', thumb):
        raise ValueError('Windows signing requires a certificate store SHA-1 thumbprint')
    options = ['/sha1', thumb, '/fd', 'SHA256']
    if 'timestamp' in signing:
        url = signing['timestamp']
        if not re.fullmatch(r'https?://[A-Za-z0-9.-]+(?::[0-9]+)?(?:/[A-Za-z0-9._~/-]*)?', url):
            raise ValueError('Invalid timestamp server URL')
        options.extend(['/tr', url, '/td', 'SHA256'])
    tool = get_tool('signtool')
    run_tool(tool, 'sign', *options, path, cwd=path.parent)
    run_tool(tool, 'verify', '/pa', '/all', path, cwd=path.parent)


def check_pe(path, arch):
    with path.open('rb') as f:
        if path.suffix.lower() != '.exe' or f.read(2) != b'MZ':
            raise ValueError('Windows input must be a PE executable')
        f.seek(60)
        offset = f.read(4)
        if len(offset) != 4:
            raise ValueError('Truncated PE executable')
        f.seek(struct.unpack('<I', offset)[0])
        if f.read(6) != b'PE\0\0' + {'x64': b'\x64\x86', 'arm64': b'\x64\xaa'}[arch]:
            raise ValueError('PE architecture mismatch')
        f.seek(16, 1)
        flags = f.read(2)
        if len(flags) != 2 or int.from_bytes(flags, 'little') & 0x2002 != 2:
            raise ValueError('Expected an executable, not a DLL')


def make_wxs(app_id, name, version, publisher, files):
    def guid(key):
        return str(uuid.uuid5(uuid.NAMESPACE_URL, 'zan:msi:' + app_id + ':' + key))
    add = ET.SubElement
    root = ET.Element('Wix', xmlns='http://wixtoolset.org/schemas/v4/wxs')
    pkg = add(root, 'Package', Name=name, Manufacturer=publisher, Version=version,
              Scope='perUser', UpgradeCode=guid('upgrade'), Compressed='yes')
    add(pkg, 'MajorUpgrade', DowngradeErrorMessage='A newer version of [ProductName] is already installed.',
        Schedule='afterInstallInitialize', AllowSameVersionUpgrades='yes')
    add(pkg, 'MediaTemplate', EmbedCab='yes')
    local = add(pkg, 'StandardDirectory', Id='LocalAppDataFolder')
    programs = add(local, 'Directory', Id='Programs', Name='Programs')
    folder = add(programs, 'Directory', Id='INSTALLDIR', Name=app_id)
    add(pkg, 'StandardDirectory', Id='ProgramMenuFolder')
    feature = add(pkg, 'Feature', Id='Main', Title=name, Level='1')
    for i, path in enumerate(files):
        key = path.name.casefold()
        cid = 'Payload' + str(i)
        component = add(folder, 'Component', Id=cid, Guid=guid('file:' + key))
        add(component, 'File', Id='File' + str(i), Source='payload/' + path.name)
        add(component, 'RegistryValue', Root='HKCU', Key='Software\\' + app_id + '\\Installer',
            Name=key, Type='integer', Value='1', KeyPath='yes')
        if i == 0:
            add(component, 'Shortcut', Id='Launch', Name=name, Directory='ProgramMenuFolder',
                Target='[#File0]', WorkingDirectory='INSTALLDIR')
            add(component, 'RemoveFolder', Id='RemoveAppFolder', Directory='INSTALLDIR', On='uninstall')
            add(component, 'RemoveFolder', Id='RemoveProgramsIfEmpty', Directory='Programs', On='uninstall')
        add(feature, 'ComponentRef', Id=cid)
    return ET.ElementTree(root)


def build_windows(source, output, signing, app_id, name, version, arch, extras, publisher):
    check_pe(source, arch)
    if os.name != 'nt':
        raise RuntimeError('MSI packaging requires Windows and WiX 5')
    work = output.parent
    wix = get_tool('wix')
    payload = work / 'payload'
    payload.mkdir()
    files = []
    for origin in [source, *extras]:
        if re.search(r'[<>:"/\\|?*\[\]$!\x00-\x1f]', origin.name) or origin.name.endswith((' ', '.')):
            raise ValueError('Unsupported MSI filename')
        dest = payload / origin.name
        shutil.copyfile(origin, dest)
        files.append(dest)
    sign_windows(files[0], signing)
    make_wxs(app_id, name, version, publisher, files).write(work / 'app.wxs', encoding='utf-8')
    run_tool(wix, 'build', 'app.wxs', '-arch', arch, '-pdbtype', 'none', '-o', output.name, cwd=work)
    sign_windows(output, signing)
    # Read back the embedded cabinet without altering the host installation.
    run_tool(wix, 'msi', 'decompile', output.name, '-x', 'unpacked', '-o', 'verify.wxs', cwd=work)
    def digest(path):
        with path.open('rb') as stream:
            return hashlib.file_digest(stream, 'sha256').digest()
    extracted = [p for p in (work / 'unpacked').rglob('*') if p.is_file()]
    if sorted(map(digest, extracted)) != sorted(map(digest, files)):
        raise RuntimeError('Embedded MSI files differ from staged payload')
