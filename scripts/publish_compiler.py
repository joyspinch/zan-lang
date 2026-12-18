"""Install a complete compiler without taking its public path offline."""
import argparse
from contextlib import ExitStack, suppress
from functools import lru_cache
import os
from pathlib import Path
import re
import shutil
import stat
import tempfile
import time
import uuid


# Windows FILE_INFORMATION_CLASS. Link replacement publishes the candidate
# without holding a DELETE handle on the file behind its new public name.
FILE_LINK_INFORMATION_EX = 72
FILE_RENAME_INFORMATION_EX = 65
UNSUPPORTED = (1, 50, 87)  # invalid function, not supported, invalid parameter


@lru_cache(maxsize=1)
def windows_file_api():
    import ctypes as ct
    import ctypes.wintypes as wt

    kernel = ct.WinDLL("kernel32", use_last_error=True)
    kernel.CreateFileW.argtypes = [wt.LPCWSTR, wt.DWORD, wt.DWORD, wt.LPVOID,
                                   wt.DWORD, wt.DWORD, wt.HANDLE]
    kernel.CreateFileW.restype = wt.HANDLE
    kernel.CloseHandle.argtypes = [wt.HANDLE]
    nt = ct.WinDLL("ntdll")
    nt.NtSetInformationFile.argtypes = [wt.HANDLE, wt.LPVOID, wt.LPVOID, wt.DWORD, ct.c_int]
    nt.RtlNtStatusToDosError.argtypes = [wt.LONG]
    nt.RtlNtStatusToDosError.restype = wt.DWORD
    return kernel, nt


def replace_windows_name(src, dst, operation, deadline):
    import ctypes as ct
    import ctypes.wintypes as wt

    kernel, nt = windows_file_api()

    def open_handle(stack, path, access, flags=0):
        # Share read/write/delete, OPEN_EXISTING.
        handle = kernel.CreateFileW(str(path), access, 7, None, 3, flags, None)
        if handle == wt.HANDLE(-1).value:
            raise ct.WinError(ct.get_last_error())
        stack.callback(kernel.CloseHandle, handle)
        return handle

    # FILE_LINK_INFORMATION and FILE_RENAME_INFORMATION share this layout.
    # Use a directory handle and counted UTF-16 leaf name for DOS and UNC paths.
    name = dst.name.encode("utf-16-le")

    class NameInfo(ct.Structure):
        _fields_ = [("flags", wt.DWORD), ("root", wt.HANDLE), ("size", wt.DWORD),
                    ("name", ct.c_byte * len(name))]

    # REPLACE_IF_EXISTS | POSIX_SEMANTICS. IO_STATUS_BLOCK has two pointer-sized fields.
    info = NameInfo(1 | 2, None, len(name))
    ct.memmove(ct.addressof(info) + NameInfo.name.offset, name, len(name))
    result = (ct.c_void_p * 2)()
    access = 0 if operation == FILE_LINK_INFORMATION_EX else 0x10000  # DELETE
    with ExitStack() as handles:
        info.root = open_handle(handles, dst.parent, 0, 0x02000000)  # FILE_FLAG_BACKUP_SEMANTICS
        handle = open_handle(handles, src, access)
        set_name = nt.NtSetInformationFile
        buffer, size = ct.byref(info), ct.sizeof(info)

        def switch():
            status = set_name(handle, result, buffer, size, operation)
            if status == -1073741757:  # STATUS_SHARING_VIOLATION (0xC0000043)
                return False
            if status:
                raise ct.WinError(nt.RtlNtStatusToDosError(status))
            return True

        retry_sharing_violation(switch, deadline)


def retired_dir(dst, *, create=False):
    folder = dst.with_name(f".{dst.name}.retired")
    if create:
        folder.mkdir(exist_ok=True)
    if folder.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise OSError(f"Refusing to follow redirected directory {folder}")
    return folder


def collect_retired(dst):
    if os.name != "nt":
        return
    # Normally there is no directory. Never scan the entire build tree.
    with suppress(OSError):
        folder = retired_dir(dst)
        with os.scandir(folder) as entries:
            for entry in entries:
                with suppress(OSError):  # Still mapped. Retry on the next publication.
                    if re.fullmatch(r"[0-9a-f]{32}", entry.name) and entry.is_file(follow_symlinks=False):
                        os.unlink(entry.path)
        folder.rmdir()


def retain_image(dst):
    # NTFS can refuse to remove the last name of a mapped executable.
    # Keep one extra name, never take the public path offline.
    try:
        # A read-only link would be just as hard to remove as the original.
        info = dst.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_file_attributes & stat.FILE_ATTRIBUTE_READONLY:
            return False
        os.link(dst, retired_dir(dst, create=True) / uuid.uuid4().hex)
        return True
    except OSError:
        return False  # No hard links here. Wait for the reader instead.


def retry_sharing_violation(switch, deadline):
    # Spend the first 1024 attempts in short bursts to catch gaps between
    # readers. Keep polling at most 16 ms apart for the next two seconds
    # before switching to the slow path for a persistently mapped file.
    delay = 0.0005
    burst = 0
    while True:
        burst += 1
        attempts = 16 if burst <= 64 else 4 if burst <= 256 else 1
        for _ in range(attempts):
            if switch():
                return
            if time.monotonic() >= deadline:
                import ctypes as ct
                raise ct.WinError(32)
        time.sleep(delay)
        if burst >= 32:
            cap = 0.002 if burst < 256 else 0.016 if burst < 384 else 0.2
            delay = min(delay * 2, cap)


def switch_windows(src, dst):
    deadline = time.monotonic() + 30
    delay = 0.005
    attempted_link = False
    operation = FILE_LINK_INFORMATION_EX
    while True:
        try:
            if operation is None:
                os.replace(src, dst)
            else:
                replace_windows_name(src, dst, operation, deadline)
            return
        except OSError as error:
            if operation is not None and error.winerror in UNSUPPORTED:
                # Old systems may support rename but not link replacement.
                operation = FILE_RENAME_INFORMATION_EX if operation == FILE_LINK_INFORMATION_EX else None
                continue
            if error.winerror not in (5, 32) or time.monotonic() >= deadline:
                raise
            if error.winerror == 5 and not attempted_link:
                attempted_link = True
                if retain_image(dst):
                    continue
            time.sleep(delay)
            delay = min(delay * 2, 0.2)


def install(src, dst):
    if os.name != "nt" or os.path.abspath(src).casefold() == os.path.abspath(dst).casefold():
        os.replace(src, dst)
        return

    # Never leave a writable .next name linked to the public image, even if
    # the process exits immediately after the switch. Writers are serialized.
    candidate = src.lstat()
    excluded = stat.FILE_ATTRIBUTE_READONLY | stat.FILE_ATTRIBUTE_REPARSE_POINT
    if not stat.S_ISREG(candidate.st_mode) or candidate.st_file_attributes & excluded:
        # A read-only link cannot be collected. Preserve rename semantics for symlinks.
        os.replace(src, dst)
        return
    staged = retired_dir(dst, create=True) / uuid.uuid4().hex
    os.rename(src, staged)
    try:
        switch_windows(staged, dst)
    except OSError:
        # Restore before collection. If the restore itself fails, keep the file.
        os.rename(staged, src)
        collect_retired(dst)
        raise
    if not os.path.samestat(candidate, dst.stat()):
        if staged.exists():
            os.rename(staged, src)
        collect_retired(dst)
        raise RuntimeError(f"Compiler replacement did not reach {dst}")
    collect_retired(dst)


def same_content(src, dst):
    # A rebuilt image can keep its length and timestamp. Never reuse a cached
    # comparison when deciding whether to publish or advance the build stamp.
    if src.stat().st_size != dst.stat().st_size:
        return False
    with src.open('rb') as left, dst.open('rb') as right:
        while True:
            chunk = left.read(256 * 1024)
            if chunk != right.read(256 * 1024):
                return False
            if not chunk:
                return True


def promote(src, dst):
    if dst.is_file() and same_content(src, dst):
        collect_retired(dst)
        return
    with tempfile.NamedTemporaryFile(dir=dst.parent, prefix=dst.name + ".", delete=False) as f:
        candidate = Path(f.name)
    try:
        # Keep the private Windows copy writable even for a read-only seed.
        if os.name == "nt":
            shutil.copyfile(src, candidate)
        else:
            shutil.copy(src, candidate)
        install(candidate, dst)
        if not same_content(src, dst):
            raise RuntimeError(f"Installed compiler differs from {src}: {dst}")
    finally:
        candidate.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["install", "promote"])
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    (install if args.action == "install" else promote)(args.source, args.destination)
