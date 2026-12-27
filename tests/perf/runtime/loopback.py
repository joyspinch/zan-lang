"""Closed-loop Linux TCP and HTTP benchmark, one outstanding message per connection."""
import argparse
import asyncio
import json
import math
import os
from pathlib import Path
import statistics
import struct
import time


async def connect():
    for _ in range(100):
        try:
            return await asyncio.open_connection("127.0.0.1", 19481)
        except ConnectionRefusedError:
            await asyncio.sleep(0.01)
    raise RuntimeError("listener did not start")


async def exchange(pair, data, http):
    reader, writer = pair
    request = b"GET " + data + b" HTTP/1.1\r\nHost: localhost\r\n\r\n" if http else data
    start = time.perf_counter_ns()
    writer.write(request)
    await writer.drain()
    if http:
        head = await reader.readuntil(b"\r\n\r\n")
        if not head.startswith(b"HTTP/1.1 200 "):
            raise RuntimeError(head[:80])
        lengths = [int(line.split(b":", 1)[1]) for line in head.lower().splitlines()
                   if line.startswith(b"content-length:")]
        if lengths != [len(data)]:
            raise RuntimeError(f"unexpected response length {lengths}")
    if await reader.readexactly(len(data)) != data:
        raise RuntimeError("response mismatch")
    return time.perf_counter_ns() - start


async def client(pair, index, rounds, size, http):
    samples = []
    pad = bytes(range(256)) * ((size + 255) // 256)
    for seq in range(rounds):
        payload = (f"/{index}/{seq}".encode() if http else
                   struct.pack("!II", index, seq) + pad[:size - 8])
        samples.append(await exchange(pair, payload, http))
    return samples


def snapshot(pid):
    proc = Path(f"/proc/{pid}")
    stat = (proc / "stat").read_text().rsplit(")", 1)[1].split()
    ticks = int(stat[11]) + int(stat[12])
    status = dict(line.split(":", 1) for line in (proc / "status").read_text().splitlines())
    return dict(fds=len(list((proc / "fd").iterdir())), rss_kib=int(status["VmRSS"].split()[0]),
                hwm_kib=int(status["VmHWM"].split()[0]), threads=int(status["Threads"]),
                cpu_s=ticks / os.sysconf("SC_CLK_TCK"))


async def run(args, mode, workers):
    http = mode == "http"
    total = args.clients * args.waves * (args.rounds + args.warmup if http else 1)
    env = dict(os.environ, BENCH_MODE=mode, BENCH_TOTAL=str(total), BENCH_CLIENTS=str(args.clients),
               ZAN_CO_WORKERS=str(workers), ZAN_RT_HARD="1")
    proc = await asyncio.create_subprocess_exec(os.path.join(".", args.server), env=env,
                                                stdout=asyncio.subprocess.PIPE)
    samples, drained = [], []
    elapsed = cpu = 0
    try:
        for wave in range(args.waves):
            pairs = await asyncio.gather(*(connect() for _ in range(args.clients)))

            async def batch(count):
                return await asyncio.gather(*(client(pair, wave * args.clients + i, count,
                                                     args.size, http) for i, pair in enumerate(pairs)))
            try:
                await batch(args.warmup)
                before = snapshot(proc.pid)
                start = time.perf_counter()
                results = await batch(args.rounds)
                elapsed += time.perf_counter() - start
                after = snapshot(proc.pid)
                cpu += after["cpu_s"] - before["cpu_s"]
                for result in results:
                    samples.extend(result)
            finally:
                for _, writer in pairs:
                    writer.close()
                await asyncio.gather(*(w.wait_closed() for _, w in pairs))
            if wave + 1 < args.waves:
                await asyncio.sleep(0.1)
                drained.append(snapshot(proc.pid))
        stdout, _ = await proc.communicate()
        if proc.returncode != 0 or stdout.strip() != str(total).encode():
            raise RuntimeError(f"server exit {proc.returncode}, expected {total}, received {stdout!r}")
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()
    samples.sort()
    n = len(samples)
    return dict(mode=mode, workers=workers, clients=args.clients, waves=args.waves,
                bytes=None if http else args.size, verified=n, seconds=round(elapsed, 4),
                rps=round(n / elapsed), server_cpu_s=round(cpu, 3), last_active=after,
                drained=drained, p50_us=round(statistics.median(samples) / 1000, 2),
                p95_us=round(samples[math.ceil(n * .95) - 1] / 1000, 2),
                p99_us=round(samples[math.ceil(n * .99) - 1] / 1000, 2),
                max_us=round(samples[-1] / 1000, 2))


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("server", type=Path)
    parser.add_argument("--modes", nargs="+", choices=["fresh", "reuse", "http"], default=["fresh", "reuse", "http"])
    parser.add_argument("--workers", nargs="+", type=int, default=[1, 4])
    parser.add_argument("--clients", type=int, default=32)
    parser.add_argument("--waves", type=int, default=3)
    parser.add_argument("--rounds", type=int, default=500)
    parser.add_argument("--warmup", type=int, default=25)
    parser.add_argument("--size", type=int, default=64)
    parser.add_argument("--repeat", type=int, default=2)
    args = parser.parse_args()
    if not 1 <= args.clients <= 128 or not 8 <= args.size <= 16384:
        parser.error("expected 1..128 clients and 8..16384 bytes")
    if min(args.rounds, args.waves, args.warmup, args.repeat, *args.workers) < 1:
        parser.error("counts must be positive")
    cases = [(m, w) for w in args.workers for m in args.modes]
    for i in range(args.repeat):
        for mode, workers in cases:
            result = await asyncio.wait_for(run(args, mode, workers), timeout=120)
            print(json.dumps(dict(iteration=i + 1, **result)), flush=True)
        cases.reverse()


if __name__ == "__main__":
    asyncio.run(main())
