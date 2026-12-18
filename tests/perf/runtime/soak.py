"""Monitor the standalone soak.zan executable. Requires psutil. See README.md."""
import argparse
import csv
import os
from pathlib import Path
import subprocess
import tempfile
import time

import psutil


def sample(proc, elapsed):
    with proc.oneshot():
        mem = proc.memory_info()
        cpu = proc.cpu_times()
        return (round(elapsed, 3), mem.rss, getattr(mem, 'private', None),
                proc.num_threads(), proc.num_handles() if os.name == 'nt' else proc.num_fds(),
                round(cpu.user + cpu.system, 4))


def run(exe, seconds, out):
    out.parent.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, ZAN_RT_HARD='1', ZAN_SOAK_SECONDS=str(seconds))
    with tempfile.TemporaryFile() as log, out.open('w', newline='') as samples:
        writer = csv.writer(samples)
        writer.writerow(('seconds', 'rss_bytes', 'private_bytes', 'threads', 'handles_or_fds', 'cpu_s'))
        start = time.monotonic()
        proc = psutil.Popen([str(exe.resolve())], stdout=log, env=env)
        try:
            while proc.poll() is None:
                elapsed = time.monotonic() - start
                if elapsed > seconds + 60:
                    raise TimeoutError('soak timed out')
                try:
                    row = sample(proc, elapsed)
                except psutil.NoSuchProcess:
                    break
                writer.writerow(row)
                samples.flush()
                try:
                    proc.wait(timeout=1 if seconds <= 60 else 10)
                except psutil.TimeoutExpired:
                    pass
            if proc.wait(timeout=5) != 0:
                raise RuntimeError('soak failed, exit %s' % proc.returncode)
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()
        log.seek(0)
        times = []
        last = 0
        for line in log:
            if line.strip() == b'PASS soak':
                break
            index, elapsed, busy = map(int, line.split())
            if index != len(times) + 1 or elapsed <= last or not 0 <= busy <= elapsed - last:
                raise RuntimeError('invalid timing or round counter')
            times.append(busy)
            last = elapsed
        else:
            raise RuntimeError('missing PASS')
        if last < seconds * 1000000 or log.read().strip():
            raise RuntimeError('incomplete run or unexpected output')
        times.sort()
        print('rounds=%d elapsed_s=%.3f work_us p50=%d p99=%d max=%d' %
              (len(times), last / 1e6, times[len(times)//2], times[len(times)*99//100], times[-1]))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exe', type=Path)
    parser.add_argument('--seconds', type=int, default=60)
    parser.add_argument('--out', type=Path, default=Path('build/test-out/soak.csv'))
    args = parser.parse_args()
    if args.seconds < 1:
        parser.error('--seconds must be positive')
    run(args.exe, args.seconds, args.out)
