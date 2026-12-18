"""Exercise the self-host publisher with private files and a busy destination."""
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import publish_compiler as publisher


def check_mapped_image(work, compiler, dest):
    # An extra link to a running program would mask the last-link failure.
    # Build a private image and hold it open until the replacement is visible.
    source = work / 'Reader.zan'
    source.write_text('''using System;
class Reader {
    [DllImport("crt", EntryPoint = "getchar")]
    private static extern int ReadByte();
    static void Main() { Console.WriteLine(Reader.ReadByte()); }
}
''', encoding='utf-8')
    dest.parent.mkdir(parents=True, exist_ok=True)
    probe = work / 'link'
    try:
        os.link(source, probe)
    except OSError as error:
        print(f'Skipping live replacement on filesystem without hard links: {error}')
        return
    probe.unlink()
    subprocess.run([compiler, source, '--auto-stdlib', '--no-packages', '-O0',
                    '-o', dest], check=True)
    # A new process may already have mapped the image before link cleanup.
    staged = work / 'reader.next'
    dest.rename(staged)
    collect = publisher.collect_retired

    def launch_before_cleanup(target):
        assert not staged.exists()
        with subprocess.Popen([target], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as reader:
            try:
                collect(target)
                assert reader.poll() is None
            finally:
                output, _ = reader.communicate(b'A\n', timeout=10)
        assert reader.returncode == 0 and output.strip() == b'65'

    with mock.patch.object(publisher, 'collect_retired', side_effect=launch_before_cleanup) as cleanup:
        publisher.install(staged, dest)
        cleanup.assert_called_once_with(dest)
    collect(dest)
    assert dest.stat().st_nlink == 1
    next_build = work / 'next.exe'
    next_build.write_bytes(b'new version')
    with subprocess.Popen([dest], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as reader:
        try:
            publisher.promote(next_build, dest)
            assert reader.poll() is None
            assert dest.read_bytes() == b'new version'
        finally:
            output, _ = reader.communicate(b'Z\n', timeout=10)
    assert reader.returncode == 0 and output.strip() == b'90'
    publisher.promote(next_build, dest)  # Even a no-op must reap the old image.
    assert not dest.with_name(f'.{dest.name}.retired').exists()
    dest.unlink()


def check_retirement(dst):
    dst.chmod(stat.S_IREAD)
    try:
        assert not publisher.retain_image(dst)
    finally:
        dst.chmod(stat.S_IWRITE)
    folder = publisher.retired_dir(dst, create=True)
    unrelated = folder / 'keep'
    unrelated.write_bytes(b'unrelated')
    subdir = folder / ('a' * 32)
    subdir.mkdir()
    publisher.collect_retired(dst)
    assert unrelated.read_bytes() == b'unrelated' and subdir.is_dir()
    unrelated.unlink()
    subdir.rmdir()
    folder.rmdir()


def check_retry_failure(src, dst):
    src.write_bytes(b'candidate')
    dst.write_bytes(b'previous')
    denied = PermissionError('busy')
    denied.winerror = 5
    for supported in (True, False):
        with mock.patch.object(os, 'replace', side_effect=denied), \
             mock.patch.object(publisher, 'replace_windows_name', side_effect=denied), \
             mock.patch.object(os, 'link', wraps=os.link, side_effect=None if supported else denied) as link, \
             mock.patch.object(publisher.time, 'sleep'), \
             mock.patch.object(publisher.time, 'monotonic', side_effect=[0, 1, 31]):
            try:
                publisher.install(src, dst)
            except PermissionError:
                pass
            else:
                raise AssertionError('busy destination reported success')
            link.assert_called_once()
        assert src.read_bytes() == b'candidate' and dst.read_bytes() == b'previous'
        assert set(dst.parent.iterdir()) == {src, dst}


def check_short_reads(src, dst):
    busy = PermissionError('sharing violation')
    busy.winerror = 32
    waits = []
    switch = mock.Mock(side_effect=[False] * 1926 + [True])
    with mock.patch.object(publisher.time, 'sleep', side_effect=waits.append):
        publisher.retry_sharing_violation(switch, float('inf'))
    assert switch.call_count == 1927
    assert waits[:32] == [0.0005] * 32
    assert waits[32:256] == [0.001] + [0.002] * 223
    assert waits[256:384] == [0.004, 0.008] + [0.016] * 126
    assert waits[384:] == [0.032, 0.064, 0.128, 0.2, 0.2, 0.2]

    # The deadline also applies inside the first burst, before any sleep.
    switch = mock.Mock(return_value=False)
    with mock.patch.object(publisher.time, 'monotonic', side_effect=[1, 2]), \
         mock.patch.object(publisher.time, 'sleep') as sleep:
        try:
            publisher.retry_sharing_violation(switch, 2)
        except PermissionError as error:
            assert error.winerror == 32
        else:
            raise AssertionError('expired burst reported success')
        assert switch.call_count == 2
        sleep.assert_not_called()

    with mock.patch.object(publisher, 'replace_windows_name', side_effect=busy), \
         mock.patch.object(publisher, 'retain_image', side_effect=AssertionError('unexpected link')), \
         mock.patch.object(publisher.time, 'monotonic', side_effect=[0, 31]):
        try:
            publisher.install(src, dst)
        except PermissionError as error:
            assert error.winerror == 32
        else:
            raise AssertionError('sharing timeout reported success')
    assert src.read_bytes() == b'candidate' and dst.read_bytes() == b'previous'


def check_open_during_switch(src, dst):
    # Reproduce the precise race without relying on thread scheduling. Open
    # the new public name before the publisher closes its candidate handle.
    retry = publisher.retry_sharing_violation
    native = publisher.replace_windows_name
    reads, operations = [], []

    def track(source, target, operation, deadline):
        operations.append(operation)
        native(source, target, operation, deadline)

    def observe(switch, deadline):
        retry(switch, deadline)
        assert not src.exists()  # A subsequent build may now reuse this name.
        if operations[-1] == publisher.FILE_LINK_INFORMATION_EX:
            reads.append(dst.read_bytes())

    with mock.patch.object(publisher, 'replace_windows_name', side_effect=track), \
         mock.patch.object(publisher, 'retry_sharing_violation', side_effect=observe):
        publisher.install(src, dst)
    assert operations[0] == publisher.FILE_LINK_INFORMATION_EX
    if len(operations) == 1:
        assert reads == [b'candidate']
    assert dst.read_bytes() == b'candidate' and not src.exists()
    assert set(dst.parent.iterdir()) == {dst}


def check_busy_image(src, dest):
    unsupported = OSError('unsupported')
    unsupported.winerror = 87
    native = publisher.replace_windows_name
    attempted = []

    def fallback(source, target, operation, deadline):
        attempted.append(operation)
        assert target.read_bytes() == b'checked version'
        if operation == publisher.FILE_LINK_INFORMATION_EX:
            raise unsupported
        native(source, target, operation, deadline)

    with mock.patch.object(publisher, 'replace_windows_name', side_effect=fallback):
        publisher.promote(src, dest)
    assert attempted == [publisher.FILE_LINK_INFORMATION_EX, publisher.FILE_RENAME_INFORMATION_EX]


def check_legacy_fallback(src, dest):
    unsupported = OSError('unsupported')
    unsupported.winerror = 50
    with mock.patch.object(publisher, 'replace_windows_name', side_effect=unsupported) as native:
        publisher.install(src, dest)
        assert native.call_count == 2
    assert dest.read_bytes() == b'legacy' and not src.exists()


def check_failed_switch(src, dst):
    src.write_bytes(b'candidate')
    with mock.patch.object(publisher, 'replace_windows_name', return_value=None):
        try:
            publisher.install(src, dst)
        except RuntimeError:
            pass
        else:
            raise AssertionError('wrong target accepted')
    assert dst.read_bytes() == b'candidate' and src.exists()
    assert set(dst.parent.iterdir()) == {src, dst}


def test_publish(tmp_path):
    work = tmp_path
    src = work / 'stage2.exe'
    dst = work / 'compiler.exe'
    src.write_bytes(b'checked version')
    publisher.promote(src, dst)
    assert dst.read_bytes() == src.read_bytes()
    with mock.patch.object(publisher, 'install', side_effect=AssertionError('redundant write')):
        publisher.promote(src, dst)

    # Same size, same timestamps, changed bytes in the same publisher process.
    stamp = src.stat().st_mtime_ns
    src.write_bytes(b'changed version')
    os.utime(src, ns=(stamp, stamp))
    publisher.promote(src, dst)
    assert dst.read_bytes() == b'changed version'
    src.write_bytes(b'checked version')
    publisher.promote(src, dst)
    src.write_bytes(b'next version')
    with mock.patch.object(publisher, 'install', side_effect=PermissionError('busy')):
        try:
            publisher.promote(src, dst)
        except PermissionError:
            pass
        else:
            raise AssertionError('failed installation reported success')
    assert dst.read_bytes() == b'checked version'
    assert set(work.iterdir()) == {src, dst}

    # A successful API return without a change at the exact target path
    # must never advance the verification stamp.
    with mock.patch.object(publisher, 'install', return_value=None):
        try:
            publisher.promote(src, dst)
        except RuntimeError:
            pass
        else:
            raise AssertionError('stale compiler accepted as current')
    assert set(work.iterdir()) == {src, dst}

    if os.name == 'nt':
        # Cover all WCHAR offsets in an eight-byte aligned rename structure,
        # including a path that leaves no implicit trailing padding.
        for n in range(4):
            target = work / ('x' * n + 'compiler.exe')
            target.write_bytes(b'checked version')
            check_busy_image(src, target)
            assert target.read_bytes() == src.read_bytes()
            if target != dst:
                target.unlink()
    else:
        with dst.open('rb') as previous:
            publisher.promote(src, dst)
            assert previous.read() == b'checked version'
    assert dst.read_bytes() == src.read_bytes() == b'next version'
    assert set(work.iterdir()) == {src, dst}
    src.write_bytes(b'linked version')
    publisher.install(src, dst)
    assert dst.read_bytes() == b'linked version' and not src.exists()
    if os.name == 'nt':
        check_retry_failure(src, dst)
        check_retirement(dst)
        check_short_reads(src, dst)
        check_open_during_switch(src, dst)
        check_failed_switch(src, dst)
        src.write_bytes(b'legacy')
        check_legacy_fallback(src, dst)
        src.write_bytes(b'read-only seed')
        src.chmod(stat.S_IREAD)
        try:
            publisher.promote(src, dst)
            assert dst.read_bytes() == src.read_bytes()
            assert not dst.stat().st_file_attributes & stat.FILE_ATTRIBUTE_READONLY
            assert src.stat().st_file_attributes & stat.FILE_ATTRIBUTE_READONLY
        finally:
            src.chmod(stat.S_IWRITE)


if __name__ == '__main__':
    parent = Path(sys.argv[1])
    parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent, prefix='publish 编译器 ') as directory:
        test_publish(Path(directory))
        if os.name == 'nt' and len(sys.argv) > 2:
            check_mapped_image(Path(directory), sys.argv[2], Path(sys.argv[3]))
