"""Visible-window regression for the mixed 2D/3D demo. Run on an active desktop."""
import argparse
import csv
import os
import statistics
import subprocess
from pathlib import Path


def report(name, values, unit='us'):
    values.sort()
    print(f'{name} ({unit}) mean {statistics.mean(values):.1f} '
          f'p99 {values[(len(values) * 99 - 1) // 100]:.0f} max {values[-1]:.0f}')


def check_swaps(lines, period, require_gpu=False, require_stats=False):
    records = [r[1:] for r in csv.reader(lines) if r and r[0] == 'SWAP']
    if not records:
        if require_gpu or require_stats:
            raise ValueError('missing SWAP records, build with ZAN_FRAME_TRACE')
        return
    fields = records[0]
    swaps = [dict(zip(fields, map(int, row), strict=True)) for row in records[1:]]
    stages = ['prepare_us', 'call_us', 'return_us']
    if 'bind_us' in fields:
        stages[1:1] = ['bind_us', 'blit_us']
    if len(swaps) < 2 or any(r['prepare_us'] <= 0 or any(r[a] > r[b] for a, b in zip(stages, stages[1:]))
                             for r in swaps):
        raise ValueError('missing or incomplete swap timestamps')
    intervals = [b['return_us'] - a['return_us'] for a, b in zip(swaps, swaps[1:])]
    if min(intervals) <= 0:
        raise ValueError('unordered swap returns')
    print(f'swaps {len(swaps)}, intervals over 1.5 refresh periods {sum(d > 1.5 * period for d in intervals)}')
    report('swap interval', intervals)
    report('absolute interval error', [abs(d - period) for d in intervals])
    if 'bind_us' in fields:
        report('window bind', [r['bind_us'] - r['prepare_us'] for r in swaps])
        report('blit encoding', [r['blit_us'] - r['bind_us'] for r in swaps])
        report('blit to swap', [r['call_us'] - r['blit_us'] for r in swaps])
    report('swap call', [r['return_us'] - r['call_us'] for r in swaps])
    if 'fence_wait_us' in fields and any(r['fence'] for r in swaps):
        for field in ('fence_wait_us', 'slot_wait_us'):
            waits = [r[field] for r in swaps]
            if min(waits) < 0:
                raise ValueError(f'invalid {field}')
            print(f'{field} nonzero {sum(t > 0 for t in waits)}, over one refresh {sum(t > period for t in waits)}')
            report(field.removesuffix('_us').replace('_', ' '), waits)
    cycles = [r['call_cycles'] for r in swaps if r.get('call_cycles', 0) > 0]
    if cycles:
        report('swap thread', cycles, 'cycles')
    gpu = [r for r in swaps if r.get('gpu_end_us', 0)]
    if require_gpu and not gpu:
        raise ValueError('missing D3D12 GPU timestamps')
    if gpu:
        if any(not 0 < r['gpu_start_us'] <= r['gpu_draw_us'] <= r['gpu_end_us'] for r in gpu):
            raise ValueError('invalid GPU timestamps')
        extra = sum(b['fence'] != a['fence'] + 1 for a, b in zip(swaps, swaps[1:]))
        print(f'GPU samples {len(gpu)}, non-unit fence steps {extra}')
        # Submit returns just before Present. The GPU can already be running at this point.
        start_delta = [r['gpu_start_us'] - r['call_us'] for r in gpu]
        print(f'GPU starts over one refresh after Present entry {sum(t > period for t in start_delta)}')
        report('GPU start minus Present entry', start_delta)
        report('GPU draw (last command list)', [r['gpu_draw_us'] - r['gpu_start_us'] for r in gpu])
        report('GPU window blit', [r['gpu_end_us'] - r['gpu_draw_us'] for r in gpu])
    stats = [r for r in swaps if r.get('present_id', 0) and r['stats_hr'] == 0]
    if require_stats and not stats:
        raise ValueError('missing DXGI frame statistics')
    if stats:
        consecutive = [(a, b) for a, b in zip(stats, stats[1:]) if b['present_id'] == a['present_id'] + 1]
        gaps = [b['present_id'] for a, b in consecutive if b['refresh_id'] > a['refresh_id'] + 1]
        print(f'DXGI samples {len(stats)}, consecutive present IDs {len(consecutive)}, refresh gaps {len(gaps)}')
        if gaps and gpu:
            # DXGI reports a displayed frame several submissions later. Match by ID, not row.
            submitted = {r['last_present']: r for r in gpu if r['last_present']}
            matched = [submitted[i] for i in gaps if i in submitted]
            print(f'GPU timestamps for refresh gaps {len(matched)}/{len(gaps)}')
            if matched:
                r = max(matched, key=lambda s: s['gpu_end_us'] - s['call_us'])
                print(f"Longest Present entry to GPU end at gap (us) ID {r['last_present']} "
                      f"total {r['gpu_end_us'] - r['call_us']} start delta {r['gpu_start_us'] - r['call_us']} "
                      f"draw {r['gpu_draw_us'] - r['gpu_start_us']} blit {r['gpu_end_us'] - r['gpu_draw_us']}")
        distances = [r['last_present'] - r['present_id'] for r in stats if r['last_present'] >= r['present_id']]
        if distances:
            report('DXGI submitted minus displayed', distances, 'present IDs')


def check(text, frames, worker):
    lines = text.splitlines()
    start = next(i for i, line in enumerate(lines) if line.startswith('WINDOW '))
    print(lines[start])
    rows = [list(map(int, row)) for row in csv.reader(lines[start + 2:]) if row and row[0].isdigit()]
    if len(rows) != frames:
        raise ValueError(f'expected {frames} frames, got {len(rows)}')
    for i, (step, update, begin, present, end, threaded, submitted, images) in enumerate(rows):
        if not (0 < update <= begin <= present <= end) or (i and update < rows[i - 1][4]):
            raise ValueError(f'invalid timestamps at frame {i}')
        if i and step != rows[i - 1][0] + 1:
            raise ValueError(f'expected one scene update at frame {i}, got {step - rows[i - 1][0]}')
        if not submitted or (worker and not threaded):
            raise ValueError(f'missing 3D submission or requested render thread at frame {i}')
    if rows[-1][-1] != 6:
        raise ValueError('images did not load')
    print(f'worker frames {sum(r[5] for r in rows)}, one update per frame')
    report('update interval', [b[1] - a[1] for a, b in zip(rows, rows[1:])])
    report('update to begin', [r[2] - r[1] for r in rows])
    report('begin to present', [r[3] - r[2] for r in rows])
    report('UI submit', [r[4] - r[3] for r in rows])
    for line in lines:
        if line.startswith('ADAPTER '):
            print(line)
    check_swaps(lines, 1e6 / float(lines[start].split()[1].split('=')[1]),
                os.getenv('ZAN_FRAME_GPU') == '1', os.getenv('ZAN_FRAME_DXGI_STATS') == '1')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exe', type=Path)
    parser.add_argument('--frames', type=int, default=360)
    parser.add_argument('--render-thread', action='store_true')
    args = parser.parse_args()
    cmd = [str(args.exe.resolve()), '--window-bench', str(args.frames)]
    if args.render_thread:
        cmd.append('--render-thread')
    data = subprocess.check_output(cmd, timeout=30 + args.frames / 10, text=True, encoding='utf-8')
    check(data, args.frames, args.render_thread)
