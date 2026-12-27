"""Run the Zan.Net listener cancellation fixture in separate Linux processes."""
import argparse
import os
from pathlib import Path
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("--expected", type=Path,
                        default=Path("packages/Zan.Net/tests/conformance/tcp_listener_cancel.out"))
    parser.add_argument("--repeat", type=int, default=10)
    args = parser.parse_args()
    if args.repeat < 1:
        parser.error("repeat must be positive")
    expected = args.expected.read_text(encoding="utf-8-sig").splitlines()
    for workers in (1, 4):
        for backend in ("default", "epoll"):
            env = dict(os.environ, ZAN_CO_WORKERS=str(workers), ZAN_RT_HARD="1")
            env.pop("ZAN_IO_URING", None)
            if backend == "epoll":
                env["ZAN_IO_URING"] = "0"
            label = f"workers={workers} backend={backend}"
            for attempt in range(1, args.repeat + 1):
                proc = subprocess.run([os.path.join(".", args.exe)], env=env, capture_output=True,
                                      encoding="utf-8", timeout=20)
                if proc.returncode or proc.stderr or proc.stdout.splitlines() != expected:
                    raise RuntimeError(f"{label} attempt={attempt} exit={proc.returncode}\n"
                                       f"{proc.stdout}{proc.stderr}")
            print(f"PASS {label} runs={args.repeat}", flush=True)


if __name__ == "__main__":
    main()
