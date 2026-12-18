"""Capture the Zan frame probe and export a Perfetto-compatible JSON trace.
See tests/perf/gui/README.md in the Zan.Gui repository for building the probe and interpreting results.
"""
import argparse
import csv
import json
import os
from pathlib import Path
import subprocess
import sys
import time


def isolated_desktop():
    """Run this command on a private, never activated desktop. Fail closed on errors."""
    import ctypes as c
    from ctypes import wintypes as w

    class Startup(c.Structure):
        _fields_ = [('cb', w.DWORD), ('reserved', w.LPWSTR), ('desktop', w.LPWSTR),
                    ('title', w.LPWSTR), ('fields', w.DWORD * 8),
                    ('show', w.WORD), ('reserved_size', w.WORD), ('reserved2', w.LPVOID),
                    ('handles', w.HANDLE * 3)]

    class Process(c.Structure):
        _fields_ = [('process', w.HANDLE), ('thread', w.HANDLE), ('pid', w.DWORD), ('tid', w.DWORD)]

    u = c.WinDLL('user32', use_last_error=True)
    k = c.WinDLL('kernel32', use_last_error=True)
    u.CreateDesktopW.restype = u.GetThreadDesktop.restype = w.HANDLE
    name = os.environ.get('ZAN_TRACE_DESKTOP')
    if name:
        buf = c.create_unicode_buffer(128)
        desk = w.HANDLE(u.GetThreadDesktop(k.GetCurrentThreadId()))
        if not u.GetUserObjectInformationW(desk, 2, buf, c.sizeof(buf), None) or buf.value != name:
            raise RuntimeError('Could not verify isolated desktop')
        return
    name = 'ZanTrace' + str(os.getpid())
    handle = u.CreateDesktopW(name, None, None, 0, 0x1ff, None)
    if not handle:
        raise c.WinError(c.get_last_error())
    try:
        os.environ['ZAN_TRACE_DESKTOP'] = name
        si, pi = Startup(), Process()
        si.cb, si.desktop = c.sizeof(si), name
        cmd = c.create_unicode_buffer(subprocess.list2cmdline([sys.executable, '-B', *sys.argv]))
        if not k.CreateProcessW(None, cmd, None, None, False, 0x08000000, None, None,
                                c.byref(si), c.byref(pi)):
            raise c.WinError(c.get_last_error())
        k.CloseHandle(w.HANDLE(pi.thread))
        try:
            k.WaitForSingleObject(w.HANDLE(pi.process), -1)
            code = w.DWORD()
            if not k.GetExitCodeProcess(w.HANDLE(pi.process), c.byref(code)) or code.value:
                raise RuntimeError('Probe failed. Check the output directory for logs.')
        finally:
            k.CloseHandle(w.HANDLE(pi.process))
    finally:
        u.CloseDesktop(w.HANDLE(handle))
    return True


def windows_usage(proc):
    import ctypes as c
    from ctypes import wintypes as w

    class Memory(c.Structure):
        _fields_ = [('size', w.DWORD), ('faults', w.DWORD), ('peak', c.c_size_t),
                    ('working', c.c_size_t), ('other', c.c_size_t * 6), ('private', c.c_size_t)]

    mem = Memory()
    mem.size = c.sizeof(mem)
    handle = w.HANDLE(int(proc._handle))
    times = [c.c_longlong() for _ in range(4)]
    if (c.windll.psapi.GetProcessMemoryInfo(handle, c.byref(mem), mem.size) and
            c.windll.kernel32.GetProcessTimes(handle, *[c.byref(t) for t in times])):
        usage = dict(cpu_us=(times[2].value+times[3].value)//10, working_bytes=mem.working,
                     private_bytes=mem.private, peak_working_bytes=mem.peak)
        idle, kernel, user = c.c_uint64(), c.c_uint64(), c.c_uint64()
        if c.windll.kernel32.GetSystemTimes(c.byref(idle), c.byref(kernel), c.byref(user)):
            # Kernel time includes idle time. Keep both cumulative counters for replay.
            usage.update(system_idle_us=idle.value//10, system_total_us=(kernel.value+user.value)//10)
        return usage
    return {}


def system_cpu_percent(samples):
    busy = []
    for prev, cur in zip(samples, samples[1:]):
        if not all('system_total_us' in s and 'system_idle_us' in s for s in (prev, cur)):
            continue
        total = cur['system_total_us'] - prev['system_total_us']
        idle = cur['system_idle_us'] - prev['system_idle_us']
        if total > 0 and 0 <= idle <= total:
            busy.append(round(100 * (total - idle) / total, 2))
    return busy


def capture(exe, directory, stall, gpu, mode, workload, hz):
    env = dict(os.environ, ZAN_GUI_BACKEND=os.environ.get('ZAN_FRAME_BACKEND', 'gl'), ZAN_FRAME_WORKLOAD=workload, ZAN_FRAME_STALL=stall,
               ZAN_FRAME_HZ=str(hz), ZAN_FRAME_GPU=str(int(gpu)), ZAN_FRAME_DOUBLE='0', ZAN_FRAME_PROF='0',
               ZAN_FRAME_ANIMATION=str(int(mode == 'animation')),
               ZAN_FRAME_WORKER=str(int(mode == 'worker')), ZAN_FRAME_SCENE=str(int(mode == 'scene')))
    with (directory / 'frames.csv').open('wb') as out, (directory / 'probe.log').open('wb') as log:
        with subprocess.Popen([str(exe.resolve())], cwd=directory, stdout=out, stderr=log, env=env) as proc:
            samples = []
            started = time.monotonic_ns()
            try:
                for _ in range(90):
                    try:
                        code = proc.wait(timeout=1)
                        if code:
                            raise RuntimeError(f'probe exited with code {code}')
                        return samples
                    except subprocess.TimeoutExpired:
                        if sys.platform == 'win32':
                            usage = windows_usage(proc)
                            if usage:
                                samples.append(dict(elapsed_us=(time.monotonic_ns()-started)//1000, **usage))
                raise TimeoutError('probe exceeded 90 s')
            finally:
                if proc.poll() is None:
                    proc.kill()


def stats(values):
    v = sorted(values)
    if not v:
        return {'n': 0}
    return {'n': len(v), 'p50': v[len(v)//2], 'p99': v[(99*len(v)-1)//100], 'max': v[-1]}


def dxgi_statistics(draws):
    # A query can repeat the previous observation or miss intermediate updates.
    # Never infer display times from Present return timestamps.
    gaps, refresh_steps = [], []
    previous = None
    unchanged = unavailable = resets = jumps = 0
    for row in draws:
        if not row.get('returned_us') or row.get('dxgi_status') != 0:
            unavailable += 1
            previous = None
            continue
        last, present, refresh = (row.get(key, 0) for key in ('dxgi_last', 'dxgi_present', 'dxgi_refresh'))
        if not 0 < present <= last or refresh <= 0:
            unavailable += 1
            previous = None
            continue
        gaps.append(last - present)
        if previous:
            dp, dr = present - previous[0], refresh - previous[1]
            if dp == dr == 0:
                unchanged += 1
            elif dp <= 0 or dr <= 0:
                resets += 1
            elif dp > 1:
                jumps += 1
            else:
                refresh_steps.append(dr)
        previous = present, refresh
    return dict(id_gap=stats(gaps), refresh_step=stats(refresh_steps), unchanged=unchanged,
                multiple_refreshes=sum(step > 1 for step in refresh_steps),
                id_jumps=jumps, discontinuities=resets, unavailable=unavailable)


def slot_breakdown(left, right, target):
    # Clip the target submission's GPU timeline to this CPU wait. The two clocks
    # are calibrated, so preserve signed skew in submit_to_gpu and end_to_wake.
    marks = [target[key] for key in ('gpu_begin_us', 'gpu_blit_us', 'gpu_end_us')]
    boundaries = [left, *(min(right, max(left, t)) for t in marks), right]
    keys = ('before_gpu', 'gpu_draw', 'gpu_blit', 'after_gpu')
    parts = {key: b-a for key, a, b in zip(keys, boundaries, boundaries[1:])}
    return dict(frame=target['frame'], fence=target['submit_fence'], parts_us=parts,
                end_to_wake_us=right-marks[-1])


def analyse(rows, warmup=60, budget=16667, flush_only=False, animation=False, dxgi_stats=False):
    submit = 'flush' if flush_only else 'swap'
    return_interval = submit + '_return_interval'
    entry_interval = submit + '_entry_interval'
    events, draws, computed, schedule = [], [], {}, {}
    samples = {key: [] for key in ('compute', 'draw', 'setup', 'bind', 'blit', submit, 'gpu_span', 'start_late',
                                  'wait_overrun', 'ready_to_draw', entry_interval, return_interval, 'interval')}
    samples['before_submit'] = []
    samples['fence_wait'] = []
    samples['slot_wait'] = []
    samples['age_at_return'] = []
    states = ('unknown', 'ready', 'pending', 'error')
    fences = {k: dict.fromkeys(states, 0) for k in ('draw_fence', 'previous_fence', 'current_fence')}
    missing, repeats, skipped = 0, 0, 0
    slot_waits = refreshed = 0
    submissions = {}
    slow_gpu = []
    pauses = []

    def span(track, name, start, end, **args):
        if start < 0 or end < start:
            raise ValueError(f'invalid {name} timestamps {start}..{end}')
        events.append(dict(ph='X', pid=1, tid=track, name=name, ts=start, dur=end-start, args=args))

    for row in rows:
        if None in row or None in row.values():
            raise ValueError('inconsistent frame trace column count')
        kind = row['kind']
        r = {k: int(v) for k, v in row.items() if k != 'kind' and v}
        a, b = r['begin_us'], r['end_us']
        if kind == 'ui':
            span(1, 'UI stall', a, b)
            pauses.append((a, b))
        elif kind == 'compute':
            seq = r['sequence']
            if seq in computed:
                raise ValueError('duplicate computation')
            computed[seq] = a, b
            if r.get('due_us'):
                due, wait, awake = r['due_us'], r['wait_us'], r['awake_us']
                # Older captures store whole milliseconds.
                timeout = r['timeout_us'] if 'timeout_us' in r else r['timeout_ms'] * 1000
                if not 0 <= wait <= due <= awake <= a or bool(wait) != (timeout > 0):
                    raise ValueError('invalid producer schedule')
                deadline = wait + timeout
                armed, returned = r.get('timer_armed_us', 0), r.get('timer_return_us', 0)
                if (armed or returned) and not (wait and wait <= (armed or wait) <= returned <= awake):
                    raise ValueError('invalid producer timer boundaries')
                if 'timer_return_us' in r and wait and not returned:
                    raise ValueError('missing producer timer return')
                schedule[seq] = (wait, due, deadline, awake, armed, returned)
            span(4 if animation else (2 if seq else 1), 'sample' if animation else 'compute', a, b, sequence=seq)
        elif kind == 'draw':
            if r['frame'] != len(draws):
                raise ValueError('missing or reordered draw')
            draws.append(r)
        else:
            raise ValueError('Build frame_pipeline.zan with -D ZAN_FRAME_TRACE')
    spans = sorted(computed.values())
    if any(end > following for (_, end), (following, _) in zip(spans, spans[1:])):
        raise ValueError('overlapping calculations on a single producer')
    if len(draws) < 2 or not computed:
        raise ValueError('incomplete trace')
    start = draws[min(warmup, len(draws)-1)]['begin_us']
    samples['compute'] = [b-a for a,b in computed.values() if a >= start]
    waits = []
    for seq, (wait, due, deadline, awake, armed, returned) in schedule.items():
        if awake >= start:
            samples['start_late'].append(awake-due)
        if wait:
            if seq-1 in computed and wait < computed[seq-1][1]:
                raise ValueError('producer wait overlaps previous computation')
            if awake >= start:
                samples['wait_overrun'].append(max(0, awake-deadline))
            rounded = min(deadline, awake)
            phases = [('planned_wait', wait, due), ('timeout_rounding', due, rounded)]
            if returned:
                # Charge only the portion beyond the requested timeout. A delayed
                # return can include time runnable but not yet scheduled by the OS.
                setup_end = max(rounded, armed)
                wait_end = max(rounded, returned)
                if armed and awake >= start:
                    samples.setdefault('timer_setup', []).append(armed-wait)
                phases.extend([('setup_overrun', rounded, setup_end),
                               ('wait_return_late', setup_end, wait_end),
                               ('after_wait_late', wait_end, awake)])
                if awake >= start:
                    for key, left, right in phases[2:]:
                        samples.setdefault(key, []).append(right-left)
            else:
                phases.append(('wait_overrun', rounded, awake))
            for key, left, right in phases:
                span(2, key.replace('_', ' '), left, right, sequence=seq)
                if right > left:
                    waits.append((key, left, right))

    def breakdown(stages, gap):
        parts = {**stages, **gap}
        largest = max((key for key in parts if key != 'planned_wait'), key=parts.get)
        return dict(largest=largest, parts_us=parts)

    submit_cycles = []
    slow, startup, slow_returns = [], [], []
    for i, r in enumerate(draws):
        seq = r['sequence']
        a, b = r['begin_us'], r['end_us']
        tag = dict(frame=i, sequence=seq)
        wake = {}
        signal, wait_start, resume = (r.get(key, 0) for key in ('layer_signal_us', 'layer_wait_us', 'layer_resume_us'))
        first_input = r.get('layer_first_us', 0)
        if first_input and (animation or 'layer_snapshot' not in r or not 0 < first_input <= signal):
            raise ValueError('invalid first layer input')
        if signal or wait_start or resume:
            if not (0 < signal <= resume <= r['callback_us'] and 0 < wait_start <= resume):
                raise ValueError('invalid layer wake timestamps')
            if 'layer_snapshot' in r:
                if r['layer_snapshot'] not in (0, 1) or (animation and r['layer_snapshot']):
                    raise ValueError('invalid layer signal source')
                wake['layer_source'] = 'snapshot' if r['layer_snapshot'] else 'display'
            if first_input:
                # Coalesced notifications refer to the first pending input, not necessarily the drawn snapshot.
                metric = 'display_to_snapshot' if r['layer_snapshot'] else 'snapshot_to_display'
                wake[metric + '_us'] = signal - first_input
                if i >= warmup:
                    samples.setdefault(metric, []).append(signal - first_input)
                span(6, metric, first_input, signal, **tag)
            # A notification arriving during the preceding draw cannot measure a sleeping worker's wakeup.
            metric = 'layer_dispatch' if wait_start <= signal else 'layer_backlog'
            wake[metric + '_us'] = resume - signal
            if i >= warmup:
                samples.setdefault(metric, []).append(resume - signal)
            if signal < wait_start and i and draws[i-1].get('returned_us'):
                # A queued wake can be held up by the preceding swap. Clip to its actual boundaries.
                prev = draws[i-1]
                overlap_us = max(0, min(wait_start, prev['returned_us']) - max(signal, prev['swap_us']))
                wake['backlog_in_' + submit + '_us'] = overlap_us
                if i >= warmup:
                    samples.setdefault('backlog_in_' + submit, []).append(overlap_us)
            if i and draws[i-1].get('layer_signal_us'):
                interval = signal - draws[i-1]['layer_signal_us']
                if interval < 0:
                    raise ValueError('non-monotonic layer signals')
                wake['layer_signal_interval_us'] = interval
                if i > warmup:
                    samples.setdefault('layer_signal_interval', []).append(interval)
            tag.update(wake)
            span(6, metric, signal, resume, **tag)
        markers = [r.get(key, 0) for key in ('gpu_begin_us', 'gpu_blit_us', 'gpu_end_us')]
        if any(markers):
            first, blit, end = markers
            fence = r.get('submit_fence', 0)
            if not (0 < first <= blit <= end and fence > 0 and r.get('blit_end_us')) or fence in submissions:
                raise ValueError('invalid D3D12 GPU timestamps or submission fence')
            submissions[fence] = r
            tag['submit_fence'] = fence
            r['gpu_span_us'] = end-first
            span(5, 'GPU draw', first, blit, **tag)
            span(5, 'GPU back buffer', blit, end, **tag)
            if i >= warmup:
                samples.setdefault('submit_to_gpu', []).append(first-r['blit_end_us'])
                samples.setdefault('gpu_draw', []).append(blit-first)
                samples.setdefault('gpu_blit', []).append(end-blit)
            if i > warmup and draws[i-1].get('gpu_end_us'):
                prev = draws[i-1]
                interval = end-prev['gpu_end_us']
                samples.setdefault('gpu_end_interval', []).append(interval)
                if interval > budget * 1.5:
                    # A GPU gap can be invisible to the asynchronous CPU Present call.
                    submit_gap = r['blit_end_us']-prev['blit_end_us']
                    latency = first-r['blit_end_us']
                    previous_latency = prev['gpu_begin_us']-prev['blit_end_us']
                    slow_gpu.append(dict(frame=i-1, next_frame=i, interval_us=interval,
                                         submit_interval_us=submit_gap, submit_to_gpu_us=latency,
                                         latency_change_us=latency-previous_latency,
                                         span_change_us=end-first-prev['gpu_span_us'],
                                         gpu_draw_us=blit-first, gpu_blit_us=end-blit))
        for key in fences:
            state = r.get(key, 0)
            if state not in range(len(states)):
                raise ValueError('invalid fence status')
            tag[key] = states[state]
            if i >= warmup and r.get('returned_us'):
                fences[key][states[state]] += 1
        if seq in computed and computed[seq][1] > r['callback_us']:
            raise ValueError('draw before snapshot completion')
        if seq in computed:
            tag['ready_to_draw_us'] = a-computed[seq][1]
            if i >= warmup:
                samples['ready_to_draw'].append(tag['ready_to_draw_us'])
            if r.get('returned_us'):
                tag['age_at_return_us'] = r['returned_us']-computed[seq][1]
                if i >= warmup:
                    samples['age_at_return'].append(tag['age_at_return_us'])
        left_slot, right_slot = r.get('slot_begin_us', 0), r.get('slot_end_us', 0)
        if left_slot or right_slot:
            if not 0 < left_slot <= right_slot <= r['callback_us'] or (i and left_slot < draws[i-1].get('returned_us', 0)):
                raise ValueError('invalid scene slot wait')
            if i >= warmup and right_slot > left_slot:
                slot_waits += 1
                if seq in computed and left_slot < computed[seq][1] <= right_slot:
                    refreshed += 1
            target = submissions.get(r.get('slot_fence'))
            if target is not None and target['frame'] < i:
                detail = slot_breakdown(left_slot, right_slot, target)
                tag['slot_target'] = detail
                if i >= warmup and right_slot > left_slot:
                    for stage, duration in detail['parts_us'].items():
                        samples.setdefault('slot_' + stage, []).append(duration)
            span(4, 'slot_wait', left_slot, right_slot, **tag)
        if 'fence_wait_us' in r and r.get('returned_us'):
            if 'slot_begin_us' in r:
                tag['slot_wait_us'] = right_slot-left_slot
                if i >= warmup:
                    samples['slot_wait'].append(tag['slot_wait_us'])
            wait_us = r['fence_wait_us']
            if not 0 <= wait_us <= r['returned_us'] - a:
                raise ValueError('invalid fence wait')
            tag['fence_wait_us'] = wait_us
            if i >= warmup:
                samples['fence_wait'].append(wait_us)
        if 'submit_cycles' in r:
            if r['submit_cycles'] <= 0 or not r.get('returned_us'):
                raise ValueError('invalid submit cycle count')
            tag['submit_cycles'] = r['submit_cycles']
            if i >= warmup:
                submit_cycles.append(r['submit_cycles'])
        for metric in ('gpu_span', 'gl_blit_span'):
            key = metric + '_us'
            if key in r:
                if r[key] < 0:
                    raise ValueError(f'invalid {metric} duration')
                tag[key] = r[key]
                if i >= warmup:
                    samples.setdefault(metric, []).append(r[key])
        span(3, 'callback to draw', r['callback_us'], a, **tag)
        span(4, 'draw', a, b, **tag)
        r['stages'] = {'draw': b-a}
        if i >= warmup:
            samples['draw'].append(b-a)
        if r.get('returned_us'):
            points = [b, r['present_us'], r['blit_us'], r.get('blit_end_us', r['swap_us']),
                      r['swap_us'], r['returned_us']]
            for key, begin, end in zip(('setup','bind','blit','before_submit',submit), points, points[1:]):
                span(4, key, begin, end, **tag)
                r['stages'][key] = end-begin
                if i >= warmup:
                    samples[key].append(end-begin)
        else:
            missing += 1
        if not i:
            continue
        prev = draws[i-1]
        delta = seq-prev['sequence']
        repeats += delta == 0
        skipped += max(0, delta-1)
        # Both intervals include the gap from the previous return to this draw.
        # Draw-to-draw includes the previous frame's stages, return-to-return the current ones.
        ret = prev.get('returned_us', 0)
        return_delta = 0
        elapsed = a-prev['begin_us']
        if delta < 0 or max(prev['end_us'], prev.get('returned_us', 0)) > a:
            raise ValueError('non-monotonic draw clock')
        if i > warmup:
            samples['interval'].append(elapsed)
            if r.get('returned_us') and prev.get('returned_us'):
                return_delta = r['returned_us']-prev['returned_us']
                entry_delta = r['swap_us'] - prev['swap_us']
                samples[entry_interval].append(entry_delta)
                samples[return_interval].append(return_delta)
        if i > warmup and max(elapsed, return_delta) <= budget * 1.5:
            continue
        parts = {}
        overlap = {}
        if ret:
            # Producer work can overlap the renderer's wait for a free slot.
            # Attribute that span once, keeping the producer timeline intact.
            gap = a-ret
            if left_slot:
                parts['slot_wait'] = right_slot-left_slot
                gap -= parts['slot_wait']

            # Only the last input releases the worker. Producer sleeps can run in
            # parallel with a display wait or the worker's return from the semaphore.
            source = wake.get('layer_source', 'display' if animation else None)
            blocked = resume
            late_start = late_end = 0
            if source and signal and wait_start >= ret and (not left_slot or left_slot >= resume):
                blocked = max(signal, wait_start)
                parts['resume_render'] = resume - blocked
                expected = (prev.get('layer_signal_us') or wait_start) + round(budget)
                cut = max(wait_start, min(signal, expected))
                # After the budget, neither input was ready until the first one arrived.
                # Keep this overlap separate from the tail attributable to one input.
                if first_input > cut:
                    parts['both_inputs_late'] = first_input - cut
                    if source == 'snapshot':
                        late_start, late_end = cut, first_input
                        gap -= late_end - late_start
                if source == 'display':
                    parts['planned_wait'] = cut - wait_start
                    parts['display_overrun'] = max(0, signal - max(first_input, cut))
                    blocked = wait_start
                gap -= resume - blocked

            def in_gap(left, right):
                overlap = max(0, min(right, a) - max(left, ret))
                overlap -= max(0, min(right, right_slot) - max(left, left_slot))
                overlap -= max(0, min(right, late_end) - max(left, late_start))
                return overlap - max(0, min(right, resume) - max(left, blocked))

            # A slow computation may already have been replaced before the draw.
            # Include every producer interval, even when its snapshot was skipped.
            overlap = {n: in_gap(ca, cb) for n, (ca, cb) in computed.items()
                       if ca < a and cb > ret and cb > ca}
            parts['compute_overlap'] = sum(overlap.values())
            gap -= parts['compute_overlap']
            for key, left, right in waits:
                length = in_gap(left, right)
                if length > 0:
                    parts[key] = parts.get(key, 0) + length
                    gap -= length
            if gap < 0:
                raise ValueError('overlapping producer intervals')
            parts['unattributed_gap'] = gap
        else:
            parts['unattributed_gap'] = a-prev['end_us']
        if return_delta > budget * 1.5:
            keys = (*fences, 'fence_wait_us', 'slot_wait_us', 'age_at_return_us', 'slot_target', 'submit_cycles',
                    'gpu_span_us', 'gl_blit_span_us', *wake)
            slow_returns.append(dict(frame=i-1, next_frame=i, interval_us=return_delta,
                                     entry_interval_us=entry_delta, duration_change_us=return_delta-entry_delta,
                                     draw_interval_us=elapsed, **breakdown(r['stages'], parts),
                                     **{k: tag[k] for k in keys if k in tag},
                                     **{submit + '_us': r['stages'][submit]}))
        if i > warmup and elapsed <= budget * 1.5:
            continue
        item = dict(frame=i-1, next_frame=i, interval_us=elapsed, sequence_step=delta,
                    compute_sequences=list(overlap), **breakdown(prev['stages'], parts))
        # UI runs independently in scene mode. Do not add overlap to the interval total.
        item.update(wake)
        item['ui_overlap_us'] = sum(max(0, min(end, a) - max(begin, prev['begin_us']))
                                    for begin, end in pauses)
        if seq in computed:
            item['ready_to_draw_us'] = a-computed[seq][1]
        if seq in schedule:
            _, due, _, awake, _, _ = schedule[seq]
            item['start_late_us'] = awake-due
        if 'fence_wait_us' in prev:
            item['fence_wait_us'] = prev['fence_wait_us']
        if i <= warmup:
            startup.append(item)
        else:
            slow.append(item)
    origin = min(e['ts'] for e in events)
    for event in events:
        event['ts'] -= origin
    for tid, name in enumerate(('UI', 'Compute', 'Callback latency', 'Render', 'GPU', 'Layer wake'), 1):
        events.append(dict(ph='M', pid=1, tid=tid, name='thread_name', args={'name': name}))
    return dict(dxgi=dxgi_statistics(draws[warmup:]) if dxgi_stats else None,
                frames=len(draws), fences=fences, missing_present=missing, repeated=repeats, skipped=skipped,
                slot_waits=slot_waits, computed_during_slot_wait=refreshed,
                first_callback_to_draw_us=draws[0]['begin_us']-draws[0]['callback_us'],
                ui_stalls=len(pauses), draws_during_ui_stalls=sum(
                    begin <= r['begin_us'] < end for begin, end in pauses for r in draws),
                unobserved_sequences=sum(d['sequence'] not in computed for d in draws),
                submit_cycles=stats(submit_cycles),
                steady_us={k: stats(v) for k,v in samples.items()}, startup=startup,
                slow_gpu=sorted(slow_gpu, key=lambda r: -r['interval_us']),
                slow_returns=sorted(slow_returns, key=lambda r: -r['interval_us']),
                slow=sorted(slow, key=lambda r: -r['interval_us'])), events


def display_rate(target_hz, refresh):
    try:
        hz = float(refresh)
    except ValueError:
        return target_hz
    return min(target_hz, hz) if 24 <= hz <= 1000 else target_hz


def report(directory, mode, stall, gpu, workload, hz, usage=None):
    flush_only = os.environ.get('ZAN_FRAME_FLUSH_ONLY') == '1'
    submit = 'flush' if flush_only else 'swap'
    dxgi_stats = os.environ.get('ZAN_FRAME_DXGI_STATS') == '1'
    log = (directory / 'probe.log').read_text(encoding='utf-8', errors='replace')
    refresh = next((s.partition('=')[2] for s in log.splitlines() if s.startswith('refresh_hz=')), '')
    rate = display_rate(hz, refresh)
    with (directory / 'frames.csv').open(encoding='utf-8-sig', newline='') as f:
        result, events = analyse(csv.DictReader(f), budget=1_000_000/rate, flush_only=flush_only,
                                 animation=mode == 'animation', dxgi_stats=dxgi_stats)
    backend = os.environ.get('ZAN_FRAME_BACKEND', 'gl')
    adapter_key = 'dxgi_adapter=' if backend == 'd3d12' else 'gl_renderer='
    result['renderer'] = next((s.partition('=')[2] for s in log.splitlines() if s.startswith(adapter_key)), '')
    adapter = os.environ.get('ZAN_FRAME_DXGI_ADAPTER', '')
    if not result['renderer'] or (backend == 'd3d12' and adapter.lower() not in result['renderer'].lower()):
        raise ValueError(f'could not confirm requested {backend} device, see probe.log')
    intervals = [int(line.partition('=')[2]) for line in log.splitlines() if line.startswith('wgl_swap_interval=')]
    if intervals:
        result['wgl_swap_intervals'] = sorted(set(intervals))
    result['backend'] = backend
    result['refresh_hz'] = refresh
    empty = next((line.partition('=')[2] for line in log.splitlines() if line.startswith('empty_scene_wakes=')), None)
    if empty is not None:
        result['empty_scene_wakes'] = int(empty)
    result['canvas_px'] = next((s.partition('=')[2] for s in log.splitlines() if s.startswith('canvas_px=')), '')
    if flush_only != ('flush_only=1' in log.splitlines()):
        raise ValueError('probe does not match requested swap mode')
    for flag in ('fences', 'preflush', 'late_acquire', 'dxgi_stats'):
        requested = os.environ.get('ZAN_FRAME_' + flag.upper()) == '1'
        if requested != (flag + '=1' in log.splitlines()):
            raise ValueError(f'probe does not match requested {flag} mode')
        result[flag + '_requested'] = requested
    result['submission'] = submit
    result['force_ms_wait'] = os.environ.get('ZAN_FRAME_MS_WAIT') == '1'
    result['capture_desktop'] = 'private' if os.environ.get('ZAN_TRACE_DESKTOP') else 'current'
    if f'target_hz={hz}' not in log.splitlines() or 'compute_dropped=0' not in log.splitlines():
        raise ValueError('incomplete or incompatible probe, rebuild with -D ZAN_FRAME_TRACE')
    if (mode == 'animation') != ('animation=1' in log.splitlines()):
        raise ValueError('probe does not match requested animation mode')
    scheduled = result['steady_us']['start_late']['n'] > 0
    if result['frames'] != 601 or result['unobserved_sequences'] or scheduled != (mode != 'animation'):
        raise ValueError('missing computation or schedule records')
    result['process_samples'] = usage or []
    result['capture'] = dict(mode=mode, stall=stall, workload=workload, gpu_requested=gpu,
                             warmup=60, target_hz=hz, budget_hz=rate, budget_us=1_000_000/rate, slow_us=1_500_000/rate)
    resources = ''
    if usage and len(usage) > 1:
        first, last = usage[0], usage[-1]
        cpu = 100 * (last['cpu_us']-first['cpu_us']) / (last['elapsed_us']-first['elapsed_us'])
        result['cpu_one_core_pct_after_first_sample'] = cpu or None
        cpu_text = f'{cpu:.2f}% of one CPU core' if cpu else 'CPU time counter unchanged (coarse sampling)'
        resources = (f"After first sample: {cpu_text}. Last working set "
                     f"{last['working_bytes']/2**20:.1f} MiB, private {last['private_bytes']/2**20:.1f} MiB.")
        system = system_cpu_percent(usage)
        if system:
            result['system_cpu_pct'] = stats(system)
            resources += (f" System CPU busy P50 {result['system_cpu_pct']['p50']:.1f}%, "
                          f"max {max(system):.1f}% over {len(system)} sample intervals.")
    (directory / 'summary.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    (directory / 'trace.json').write_text(json.dumps({'traceEvents': events}), encoding='utf-8')
    text = [result['renderer'], f'{backend}, {mode}, {workload}, target {hz} Hz, budget {rate:g} Hz, stall {stall}',
            f"Canvas {result['canvas_px'] or '?'} px, window refresh {result['refresh_hz'] or '?'} Hz",
            f"{result['frames']} draws, {result['missing_present']} unmatched presents, "
            f"{result['repeated']} repeats, {result['skipped']} skipped snapshots",
            'steady, microseconds      samples      P50      P99      max']
    if empty is not None:
        text.insert(-1, f'{empty} scene callbacks without a new snapshot')
    for name, stats_row in result['steady_us'].items():
        text.append(f"{name:<27}{stats_row['n']:>6}" + ''.join(f"{stats_row.get(k,'-'):>9}" for k in ('p50','p99','max')))
    cycles = result['submit_cycles']
    if cycles['n']:
        text.append(f"Render thread cycles around {submit}, {cycles['n']} samples, "
                    f"P50 {cycles['p50']}, P99 {cycles['p99']}, max {cycles['max']}")
    text.append(f"First callback to draw: {result['first_callback_to_draw_us']} us")
    if intervals:
        text.append(f"WGL swap intervals reported by driver: {result['wgl_swap_intervals']}")
    if flush_only:
        text.insert(0, 'CONTROL ONLY: commands submitted without swap or display')
    if result['dxgi_stats_requested']:
        dx = result['dxgi']
        gap = dx['id_gap']
        text.append(f"DXGI submitted minus reported present ID, {gap['n']} samples, "
                    f"P50 {gap.get('p50', '-')}, P99 {gap.get('p99', '-')}, unavailable {dx['unavailable']}")
        text.append(f"DXGI consecutive IDs {dx['refresh_step']['n']}, spanning multiple refreshes {dx['multiple_refreshes']}, "
                    f"unchanged observations {dx['unchanged']}, ID jumps {dx['id_jumps']}, discontinuities {dx['discontinuities']}")
    if result['late_acquire_requested']:
        text.insert(0, 'CONTROL: select snapshot before acquiring D3D12 upload slot')
    if result['preflush_requested']:
        text.insert(0, 'CONTROL: glFlush before swap')
    if result['fences_requested']:
        for key, counts in result['fences'].items():
            text.append(f'{key}: {counts}')
    if result['force_ms_wait']:
        text.insert(0, 'CONTROL: millisecond waits')
    if result['ui_stalls']:
        text.append(f"{result['draws_during_ui_stalls']} draws started during {result['ui_stalls']} UI stalls")
    if gpu and not result['steady_us']['gpu_span']['n']:
        text.append('GPU timestamps unavailable or no completed samples')
    if resources:
        text.append(resources)

    def layer_times(item):
        source = f", last input {item['layer_source']}" if 'layer_source' in item else ''
        return source + ''.join(f', {key} {item[key]} us' for key in (
            'display_to_snapshot_us', 'snapshot_to_display_us', 'layer_signal_interval_us',
            'layer_dispatch_us', 'layer_backlog_us', 'backlog_in_' + submit + '_us') if key in item)

    for key in ('startup','slow'):
        group = result[key]
        text.append(f'{key}: {len(group)} intervals' + (f' over {1500/rate:g} ms' if key == 'slow' else ''))
        for item in sorted(group, key=lambda e: -e['interval_us'])[:5]:
            stage = item['largest']
            wait = f", fence wait {item['fence_wait_us']} us" if 'fence_wait_us' in item else ''
            text.append(f"  {item['frame']} -> {item['next_frame']}  {item['interval_us']} us, "
                        f"largest excluding planned wait: {stage} {item['parts_us'][stage]} us{wait}, sequence step {item['sequence_step']}{layer_times(item)}")
    text.append(f"Slow {submit} returns: {len(result['slow_returns'])} intervals over {1500/rate:g} ms")
    if result['fences_requested']:
        for key in result['fences']:
            counts = {state: sum(s[key] == state for s in result['slow_returns']) for state in result['fences'][key]}
            text.append(f'  slow returns {key}: {counts}')
    for item in result['slow_returns'][:5]:
        wait = ''.join(f', {key} {item[key]} us' for key in ('slot_wait_us', 'fence_wait_us', 'age_at_return_us') if key in item)
        text.append(f"  {item['frame']} -> {item['next_frame']}  {item['interval_us']} us, "
                    f"{submit} entry interval {item['entry_interval_us']} us, duration change {item['duration_change_us']:+d} us, "
                    f"draw interval {item['draw_interval_us']} us, next {submit} {item[submit + '_us']} us{wait}{layer_times(item)}")
        stage = item['largest']
        text.append(f"    largest excluding planned wait: {stage} {item['parts_us'][stage]} us")
        if 'submit_cycles' in item:
            text.append(f"    render thread cycles around {submit}: {item['submit_cycles']}")
        if 'gl_blit_span_us' in item:
            text.append(f"    GL GPU spans: draw {item.get('gpu_span_us', '-')} us, window blit {item['gl_blit_span_us']} us")
        if 'slot_target' in item:
            target = item['slot_target']
            text.append(f"    waiting for frame {target['frame']}, fence {target['fence']}: "
                        + ', '.join(f'{k} {v} us' for k,v in target['parts_us'].items()))
    if backend == 'd3d12':
        if gpu and 'gpu_end_interval' in result['steady_us']:
            text.append(f"Slow GPU end intervals: {len(result['slow_gpu'])} over {1500/rate:g} ms")
            for item in result['slow_gpu'][:5]:
                text.append(f"  {item['frame']} -> {item['next_frame']}  {item['interval_us']} us, "
                            f"submission interval {item['submit_interval_us']} us, "
                            f"submit to GPU {item['submit_to_gpu_us']} us ({item['latency_change_us']:+d}), "
                            f"GPU draw {item['gpu_draw_us']} us, back buffer {item['gpu_blit_us']} us "
                            f"(span change {item['span_change_us']:+d})")
            text.append('GPU markers cover the presenting command list. submit_to_gpu includes submission. '
                        'after_gpu includes query resolve, fence completion and CPU wakeup.')
        if mode == 'scene' and not result['late_acquire_requested']:
            text.append(f"Steady draws using a snapshot completed during slot wait: "
                        f"{result['computed_during_slot_wait']} of {result['slot_waits']} timed waits")
        text.append('D3D12: blit includes encoding, before_submit includes queue submission.'
                    + ('' if flush_only else ' swap covers DXGI Present.'))
        text.append('Fence wait is a subset of CPU stages. Do not add it to their sum.')
    text.append('Overlap does not imply blocking. GPU markers do not measure physical display times.')
    (directory / 'report.txt').write_text('\n'.join(text) + '\n', encoding='utf-8')
    return '\n'.join(text)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exe', type=Path, help='frame_pipeline executable built with -D ZAN_FRAME_TRACE')
    parser.add_argument('--out', type=Path, required=True, help='new output directory')
    parser.add_argument('--stall', choices=('none','ui','compute','render'), default='none')
    parser.add_argument('--mode', choices=('animation','scene','worker','inline'), default='animation')
    parser.add_argument('--backend', choices=('gl','d3d12'), default='gl')
    parser.add_argument('--late-acquire', action='store_true', help='D3D12 scene control: select snapshot before slot availability')
    parser.add_argument('--dxgi-stats', action='store_true', help='query DXGI present and refresh counters after each Present')
    parser.add_argument('--dxgi-adapter', default='', help='require a D3D12 adapter name containing this string (case-insensitive)')
    parser.add_argument('--workload', choices=('clear','rect','cube'), default='cube')
    parser.add_argument('--hz', type=int, default=60, help='target computation and drawing rate (30-240)')
    parser.add_argument('--gpu', action='store_true', help='enable asynchronous GL or D3D12 timestamps')
    parser.add_argument('--fences', action='store_true', help='poll GL fences with zero timeout')
    parser.add_argument('--preflush', action='store_true', help='submit GL commands before swapping')
    parser.add_argument('--flush-only', action='store_true', help='Windows private desktop control: submit without swapping')
    parser.add_argument('--ms-wait', action='store_true', help='force legacy Windows millisecond waits for A/B testing')
    parser.add_argument('--visible', action='store_true', help='on Windows use the current desktop')
    args = parser.parse_args()
    if not 30 <= args.hz <= 240:
        parser.error('--hz must be in 30..240')
    if args.backend == 'd3d12' and (sys.platform != 'win32' or args.workload == 'cube' or
                                    args.fences or args.preflush):
        parser.error('D3D12 comparison requires Windows and clear or rect without GL options')
    if args.dxgi_stats and args.flush_only:
        parser.error('D3D12 --dxgi-stats requires presentation, remove --flush-only')
    if args.late_acquire and (args.backend != 'd3d12' or args.mode not in ('scene', 'animation')):
        parser.error('--late-acquire requires D3D12 scene or animation mode')
    if args.mode == 'animation' and (args.ms_wait or args.stall == 'compute'):
        parser.error('animation has no compute thread, use --mode scene')
    os.environ['ZAN_FRAME_LATE_ACQUIRE'] = str(int(args.late_acquire))
    if (args.dxgi_adapter or args.dxgi_stats) and args.backend != 'd3d12':
        parser.error('--dxgi-adapter and --dxgi-stats require --backend d3d12')
    os.environ['ZAN_FRAME_DXGI_STATS'] = str(int(args.dxgi_stats))
    os.environ['ZAN_FRAME_DXGI_ADAPTER'] = args.dxgi_adapter
    os.environ['ZAN_FRAME_BACKEND'] = args.backend
    if args.flush_only and (args.visible or sys.platform != 'win32'):
        parser.error('--flush-only requires a Windows private desktop')
    if args.preflush and args.flush_only:
        parser.error('--preflush requires normal swaps')
    os.environ['ZAN_FRAME_FENCES'] = str(int(args.fences))
    os.environ['ZAN_FRAME_PREFLUSH'] = str(int(args.preflush))
    os.environ['ZAN_FRAME_FLUSH_ONLY'] = str(int(args.flush_only))
    os.environ['ZAN_FRAME_MS_WAIT'] = str(int(args.ms_wait))
    if args.visible:
        os.environ.pop('ZAN_TRACE_DESKTOP', None)
    if args.out.exists():
        parser.error('use a new output directory')
    if not args.exe.is_file():
        parser.error(f'missing executable {args.exe}')
    isolated = sys.platform == 'win32' and not args.visible
    if isolated and not os.environ.get('ZAN_TRACE_DESKTOP'):
        print(f'Capturing on a private desktop. Output in {args.out}', flush=True)
    if isolated and isolated_desktop():
        print((args.out / 'report.txt').read_text(encoding='utf-8'))
        return
    args.out.mkdir(parents=True)
    try:
        usage = capture(args.exe, args.out, args.stall, args.gpu, args.mode, args.workload, args.hz)
        text = report(args.out, args.mode, args.stall, args.gpu, args.workload, args.hz, usage)
    except Exception as error:
        (args.out / 'error.txt').write_text(str(error), encoding='utf-8')
        raise
    if not isolated:
        print(text)


if __name__ == '__main__':
    main()
