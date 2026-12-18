import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
from gui_frame_trace import analyse, display_rate, main, report, system_cpu_percent


def compute(seq, begin, end):
    return dict(kind='compute', sequence=str(seq), begin_us=str(begin), end_us=str(end))


def draw(frame, seq, start, swap_return):
    return dict(kind='draw', frame=str(frame), sequence=str(seq), callback_us=str(start - 1),
                begin_us=str(start), end_us=str(start + 10), present_us=str(start + 11),
                blit_us=str(start + 12), swap_us=str(start + 13), returned_us=str(swap_return))


class TraceTest(unittest.TestCase):
    def test_gl_blit_span_belongs_to_returning_frame_and_is_not_additive(self):
        rows = [compute(0, 1, 5), dict(draw(0, 0, 10, 100), gl_blit_span_us='999'),
                dict(draw(1, 0, 200, 300), gl_blit_span_us='0'),
                dict(draw(2, 0, 400, 41000), gpu_span_us='300', gl_blit_span_us='52'),
                draw(3, 0, 41100, 41200)]
        result, _ = analyse(rows, warmup=1)
        spans = result['steady_us']['gl_blit_span']
        self.assertEqual((spans['n'], spans['max']), (2, 52))
        slow = result['slow_returns'][0]
        self.assertEqual((slow['next_frame'], slow['gpu_span_us'], slow['gl_blit_span_us']), (2, 300, 52))
        self.assertEqual(sum(slow['parts_us'].values()), 40700)
        rows[2]['gl_blit_span_us'] = '-1'
        with self.assertRaisesRegex(ValueError, 'gl_blit_span'):
            analyse(rows, warmup=1)

    def test_layer_dispatch_excludes_already_busy_worker(self):
        rows = [compute(0, 1, 5), draw(0, 0, 10, 100),
                dict(draw(1, 0, 40000, 41000), layer_wait_us='110', layer_signal_us='160', layer_resume_us='39990'),
                dict(draw(2, 0, 42000, 43000), layer_wait_us='41010', layer_signal_us='40500', layer_resume_us='41012')]
        result, events = analyse(rows, warmup=0)
        self.assertEqual(result['steady_us']['layer_dispatch']['max'], 39830)
        self.assertEqual(result['steady_us']['layer_backlog']['max'], 512)
        self.assertEqual(result['steady_us']['backlog_in_swap']['max'], 500)
        self.assertEqual(result['steady_us']['layer_signal_interval']['max'], 40340)
        self.assertEqual(result['slow_returns'][0]['layer_dispatch_us'], 39830)
        self.assertEqual(result['slow'][0]['layer_dispatch_us'], 39830)
        self.assertEqual(sum(result['slow'][0]['parts_us'].values()), 39990)
        rows[-1]['layer_resume_us'] = '42001'
        with self.assertRaisesRegex(ValueError, 'layer wake'):
            analyse(rows, warmup=0)

    def test_backlog_clips_to_previous_submit_and_excludes_earlier_draw(self):
        rows = [compute(0, 1, 5), draw(0, 0, 10, 40000),
                dict(draw(1, 0, 40020, 40100), layer_wait_us='40002', layer_signal_us='15', layer_resume_us='40005')]
        for control, key in [(False, 'backlog_in_swap'), (True, 'backlog_in_flush')]:
            result, _ = analyse(rows, warmup=0, flush_only=control)
            self.assertEqual(result['steady_us'][key]['max'], 39977)
            self.assertFalse(result['slow_returns'])
            self.assertEqual(result['slow'][0][key + '_us'], 39977)
            self.assertEqual(sum(result['slow'][0]['parts_us'].values()), 40010)

    def test_late_display_signal_precedes_animation_wake(self):
        rows = [compute(0, 1, 5), draw(0, 0, 10, 100), compute(1, 40000, 40005),
                dict(draw(1, 1, 40010, 40100), layer_wait_us='110', layer_signal_us='39900', layer_resume_us='39910')]
        result, _ = analyse(rows, warmup=0, animation=True)
        parts = result['slow_returns'][0]['parts_us']
        self.assertEqual((parts['planned_wait'], parts['display_overrun'], parts['resume_render']), (16667, 23123, 10))
        self.assertEqual(sum(parts.values()), 40000)

    def test_scene_last_input_separates_parallel_producer_wait_from_dispatch(self):
        rows = [compute(0, 1, 5), draw(0, 0, 10, 100),
                dict(compute(1, 39000, 39005), wait_us='110', due_us='16000', timeout_us='15890', awake_us='39000'),
                dict(draw(1, 1, 40010, 40100), layer_wait_us='110', layer_signal_us='39010',
                     layer_resume_us='39910', layer_snapshot='0')]
        result, _ = analyse(rows, warmup=0)
        slow = result['slow_returns'][0]
        self.assertEqual((slow['layer_source'], slow['largest']), ('display', 'display_overrun'))
        self.assertEqual(slow['parts_us']['resume_render'], 900)
        self.assertNotIn('wait_overrun', slow['parts_us'])
        self.assertEqual(result['steady_us']['wait_overrun']['max'], 23000)
        self.assertEqual(sum(slow['parts_us'].values()), 40000)
        rows[-1]['layer_snapshot'] = '1'
        slow = analyse(rows, warmup=0)[0]['slow_returns'][0]
        self.assertEqual((slow['layer_source'], slow['largest']), ('snapshot', 'wait_overrun'))
        self.assertEqual(slow['parts_us']['resume_render'], 900)
        self.assertEqual(sum(slow['parts_us'].values()), 40000)

    def test_joint_lateness_is_not_charged_to_the_last_input(self):
        rows = [compute(0, 1, 5), draw(0, 0, 10, 100),
                dict(compute(1, 39000, 39005), wait_us='110', due_us='16000', timeout_us='15890', awake_us='39000'),
                dict(draw(1, 1, 40010, 40100), layer_wait_us='110', layer_signal_us='39044',
                     layer_resume_us='39910', layer_snapshot='0', layer_first_us='39010')]
        for snapshot, metric, tail in [('0', 'snapshot_to_display', 'display_overrun'),
                                       ('1', 'display_to_snapshot', 'wait_overrun')]:
            rows[-1].update(layer_snapshot=snapshot, layer_first_us='39010' if snapshot == '0' else '38900')
            result, events = analyse(rows, warmup=0)
            slow = result['slow_returns'][0]
            parts = slow['parts_us']
            diff = 34 if snapshot == '0' else 144
            self.assertEqual(slow[metric + '_us'], diff)
            self.assertEqual(result['steady_us'][metric]['max'], diff)
            self.assertEqual(next(e['dur'] for e in events if e['name'] == metric), diff)
            self.assertEqual(parts['both_inputs_late'], 39044 - diff - 16777)
            self.assertEqual(parts[tail], 34 if snapshot == '0' else 100 + 777)
            self.assertEqual(sum(parts.values()), 40000)
        rows[-1]['layer_first_us'] = '39045'
        with self.assertRaisesRegex(ValueError, 'first layer input'):
            analyse(rows, warmup=0)

    def test_submit_cycles_match_the_return_and_are_not_microseconds(self):
        rows = [compute(0, 1, 5), draw(0, 0, 10, 100), dict(draw(1, 0, 16700, 40000), submit_cycles='28000')]
        result, _ = analyse(rows, warmup=0)
        self.assertEqual(result['submit_cycles']['n'], 1)
        self.assertEqual(result['slow_returns'][0]['submit_cycles'], 28000)
        self.assertNotIn('submit_cycles', result['steady_us'])
        self.assertEqual(sum(result['slow_returns'][0]['parts_us'].values()), 39900)
        rows[1]['submit_cycles'] = '-1'
        with self.assertRaisesRegex(ValueError, 'submit cycle'):
            analyse(rows, warmup=0)

    def test_previous_swap_not_next_draw(self):
        rows = [compute(0, 1, 5), compute(1, 15, 45000), compute(2, 45001, 45002),
                draw(0, 0, 10, 50000), draw(1, 2, 50001, 0)]
        result, events = analyse(rows, warmup=0)
        slow = result['slow'][0]
        self.assertEqual((slow['frame'], slow['largest']), (0, 'swap'))
        self.assertEqual(slow['parts_us']['compute_overlap'], 0)
        self.assertEqual(sum(slow['parts_us'].values()), slow['interval_us'])
        self.assertEqual(result['skipped'], 1)
        self.assertEqual(result['missing_present'], 1)
        self.assertEqual(result['steady_us']['swap_entry_interval'], {'n': 0})
        self.assertEqual(result['steady_us']['gpu_span'], {'n': 0})
        self.assertEqual(sum(e['name'] == 'compute' for e in events), 3)

    def test_overlap_not_double_counted(self):
        rows = [compute(0, 1, 5), compute(1, 20, 90000), draw(0, 0, 10, 10000),
                draw(1, 1, 90001, 91000), draw(2, 1, 110001, 111000)]
        result, _ = analyse(rows, warmup=0)
        slow = result['slow'][0]
        self.assertEqual(slow['parts_us']['compute_overlap'], 80000)
        self.assertEqual(sum(slow['parts_us'].values()), 89991)
        self.assertEqual(result['repeated'], 1)
        self.assertEqual(analyse(rows, warmup=1)[0]['slow'], [])

    def test_replaced_slow_snapshot(self):
        rows = [compute(0, 1, 5), compute(1, 100, 80100), compute(2, 80101, 80102),
                draw(0, 0, 10, 90), draw(1, 2, 80103, 80150)]
        slow = analyse(rows, 0)[0]['slow'][0]
        self.assertEqual(slow['largest'], 'compute_overlap')
        self.assertEqual(slow['compute_sequences'], [1, 2])
        self.assertEqual(slow['parts_us']['compute_overlap'], 80001)

    def test_late_wake_separate_from_pacing(self):
        late = dict(compute(1, 37136, 37137), wait_us='100', due_us='13962',
                    timeout_ms='14', awake_us='37134')
        rows = [compute(0, 1, 5), late, draw(0, 0, 10, 8000), draw(1, 1, 37158, 37200)]
        result, events = analyse(rows, 0)
        slow = result['slow'][0]
        self.assertEqual(slow['largest'], 'wait_overrun')
        self.assertEqual(slow['parts_us']['planned_wait'], 5962)
        self.assertEqual(slow['parts_us']['timeout_rounding'], 138)
        self.assertEqual(slow['parts_us']['wait_overrun'], 23034)
        self.assertEqual(slow['start_late_us'], 23172)
        self.assertEqual(slow['ready_to_draw_us'], 21)
        self.assertEqual(sum(slow['parts_us'].values()), slow['interval_us'])
        self.assertEqual(sum(e['name'] == 'wait overrun' for e in events), 1)
        late['awake_us'] = '13900'
        with self.assertRaises(ValueError):
            analyse(rows, 0)

    def test_producer_timer_overruns_do_not_count_the_budget_twice(self):
        late = dict(compute(1, 37136, 37137), wait_us='100', due_us='13962', timeout_us='13863',
                    awake_us='37134', timer_armed_us='14100', timer_return_us='37120')
        rows = [compute(0, 1, 5), late, draw(0, 0, 10, 8000), draw(1, 1, 37158, 37200)]
        result, _ = analyse(rows, 0)
        slow, stats = result['slow_returns'][0], result['steady_us']
        self.assertEqual(stats['timer_setup']['max'], 14000)
        self.assertEqual(stats['wait_overrun']['max'], 23171)
        self.assertEqual(slow['largest'], 'wait_return_late')
        self.assertEqual([slow['parts_us'][k] for k in ('setup_overrun', 'wait_return_late', 'after_wait_late')],
                         [137, 23020, 14])
        self.assertEqual(sum(slow['parts_us'].values()), slow['interval_us'])
        late.update(timer_armed_us='0', timer_return_us='13960')
        stats = analyse(rows, 0)[0]['steady_us']
        self.assertNotIn('timer_setup', stats)
        self.assertEqual(stats['after_wait_late']['max'], 23171)
        for value in ('0', '99', '37135'):
            late['timer_return_us'] = value
            with self.assertRaisesRegex(ValueError, 'producer timer'):
                analyse(rows, 0)

    def test_precise_wait_and_flush_control(self):
        late = dict(compute(1, 37136, 37137), wait_us='100', due_us='13962',
                    timeout_us='13862', awake_us='37134')
        rows = [compute(0, 1, 5), late, draw(0, 0, 10, 8000), draw(1, 1, 37158, 37200)]
        result, events = analyse(rows, 0, flush_only=True)
        parts = result['slow'][0]['parts_us']
        self.assertEqual(parts['wait_overrun'], 23172)
        self.assertNotIn('timeout_rounding', parts)
        self.assertEqual(parts['flush'], 7977)
        self.assertEqual(result['slow_returns'][0]['flush_us'], 29)
        self.assertEqual(result['steady_us']['flush_entry_interval']['p50'], 37148)
        self.assertNotIn('swap_return_interval', result['steady_us'])
        self.assertNotIn('swap', [e['name'] for e in events])

    def test_high_refresh_and_concurrent_ui(self):
        rows = [compute(0, 1, 5), compute(1, 10000, 10001),
                dict(kind='ui', begin_us='1000', end_us='30000'),
                draw(0, 0, 10, 11000), draw(1, 1, 12000, 12200)]
        self.assertEqual(analyse(rows, 0)[0]['slow'], [])
        result, _ = analyse(rows, 0, budget=1_000_000/144)
        slow = result['slow'][0]
        self.assertEqual(slow['largest'], 'swap')
        self.assertEqual(slow['ui_overlap_us'], 11000)
        self.assertEqual(result['draws_during_ui_stalls'], 1)
        self.assertEqual(result['steady_us']['swap_return_interval']['max'], 1200)
        self.assertEqual(sum(slow['parts_us'].values()), slow['interval_us'])

    def test_fences_match_the_submitted_frame(self):
        first = dict(draw(0, 0, 10, 120), previous_fence='0', current_fence='2',
                     blit_end_us='23', swap_us='100')
        second = dict(draw(1, 1, 30010, 40000), draw_fence='2', previous_fence='1', current_fence='2',
                      blit_end_us='30023', swap_us='30050')
        rows = [compute(0, 1, 5), compute(1, 30000, 30001), first, second]
        result, events = analyse(rows, 0)
        self.assertEqual(result['fences']['previous_fence']['ready'], 1)
        self.assertEqual(result['fences']['current_fence']['pending'], 2)
        self.assertEqual(result['slow_returns'][0]['draw_fence'], 'pending')
        self.assertEqual(result['slow_returns'][0]['previous_fence'], 'ready')
        self.assertEqual(result['slow_returns'][0]['current_fence'], 'pending')
        parts = result['slow'][0]['parts_us']
        self.assertEqual((parts['before_submit'], parts['blit'], parts['swap']), (77, 1, 20))
        self.assertEqual(sum(parts.values()), 30000)
        self.assertEqual(sum(e['name'] == 'before_submit' for e in events), 2)
        second['previous_fence'] = '-1'
        with self.assertRaises(ValueError):
            analyse(rows, 0)

    def test_slow_return_with_regular_draws(self):
        rows = [compute(0, 1, 5), compute(1, 6900, 6901),
                draw(0, 0, 10, 100), draw(1, 1, 7010, 14000)]
        result, _ = analyse(rows, 0, budget=1_000_000/144)
        self.assertEqual(result['slow'], [])
        self.assertEqual(result['slow_returns'][0]['interval_us'], 13900)
        self.assertEqual(result['slow_returns'][0]['swap_us'], 6977)
        self.assertEqual(result['steady_us']['swap_entry_interval']['p99'], 7000)
        self.assertEqual(result['slow_returns'][0]['duration_change_us'], 6900)

    def test_return_uses_current_stages_and_shared_pacing_gap(self):
        late = dict(compute(1, 7000, 7001), wait_us='100', due_us='6900',
                    timeout_us='6800', awake_us='7000')
        last = dict(draw(1, 1, 7010, 14000), blit_end_us='13000', swap_us='13900')
        result, _ = analyse([compute(0, 1, 5), late, draw(0, 0, 10, 200), last],
                            0, budget=1_000_000/144)
        self.assertEqual(result['slow'], [])
        item = result['slow_returns'][0]
        self.assertEqual(item['entry_interval_us'], 13877)
        self.assertEqual(item['duration_change_us'], -77)
        self.assertEqual(item['largest'], 'blit')
        self.assertEqual(item['parts_us']['planned_wait'], 6700)
        self.assertEqual(item['parts_us']['wait_overrun'], 100)
        self.assertEqual(item['parts_us']['before_submit'], 900)
        self.assertEqual(item['parts_us']['swap'], 100)
        self.assertEqual(sum(item['parts_us'].values()), item['interval_us'])

    def test_fence_wait_overlaps_cpu_stages(self):
        first = dict(draw(0, 0, 10, 30000), fence_wait_us='29000')
        last = dict(draw(1, 1, 30010, 60000), fence_wait_us='28000')
        rows = [compute(0, 1, 5), compute(1, 30000, 30001), first, last]
        result, _ = analyse(rows, 0)
        self.assertEqual(result['steady_us']['fence_wait']['max'], 29000)
        self.assertEqual(result['slow_returns'][0]['fence_wait_us'], 28000)
        self.assertEqual(result['slow'][0]['fence_wait_us'], 29000)
        self.assertEqual(sum(result['slow'][0]['parts_us'].values()), 30000)
        last['fence_wait_us'] = '31000'
        with self.assertRaises(ValueError):
            analyse(rows, 0)

    def test_scene_slot_wait_overlaps_producer_and_uses_latest_snapshot(self):
        late = dict(compute(2, 39000, 39005), wait_us='10100', due_us='38990',
                    timeout_us='28890', awake_us='38999')
        last = dict(draw(1, 2, 40010, 40100), slot_begin_us='1000', slot_end_us='40000',
                    fence_wait_us='0')
        rows = [compute(0, 1, 5), compute(1, 900, 10100), late, draw(0, 0, 10, 100), last]
        result, events = analyse(rows, 0)
        parts = result['slow'][0]['parts_us']
        self.assertEqual(result['skipped'], 1)
        self.assertEqual(parts['compute_overlap'], 100)
        self.assertEqual(parts['slot_wait'], 39000)
        self.assertEqual((result['slot_waits'], result['computed_during_slot_wait']), (1, 1))
        self.assertEqual(sum(parts.values()), 40000)
        self.assertEqual(result['slow_returns'][0]['slot_wait_us'], 39000)
        self.assertEqual(result['slow_returns'][0]['age_at_return_us'], 1095)
        self.assertEqual(result['steady_us']['age_at_return']['max'], 1095)
        self.assertEqual([e['dur'] for e in events if e['name'] == 'slot_wait'], [39000])
        last['slot_begin_us'] = '99'
        with self.assertRaisesRegex(ValueError, 'scene slot'):
            analyse(rows, 0)

    def test_d3d12_wait_matches_submission_not_draw_distance(self):
        first = dict(draw(0, 0, 10, 100), submit_fence='7', blit_end_us='23',
                     gpu_begin_us='5000', gpu_blit_us='5500', gpu_end_us='37000')
        middle = dict(draw(1, 1, 300, 400), submit_fence='9')
        last = dict(draw(2, 2, 40010, 40100), slot_begin_us='1000', slot_end_us='40000',
                    slot_fence='7', fence_wait_us='0')
        rows = [compute(0, 1, 5), compute(1, 120, 130), compute(2, 900, 905), first, middle, last]
        result, events = analyse(rows, 0)
        slow = result['slow_returns'][0]
        self.assertEqual(slow['slot_target'], dict(frame=0, fence=7, end_to_wake_us=3000,
            parts_us=dict(before_gpu=4000, gpu_draw=500, gpu_blit=31500, after_gpu=3000)))
        self.assertEqual(sum(slow['parts_us'].values()), slow['interval_us'])
        self.assertEqual(result['steady_us']['submit_to_gpu']['max'], 4977)
        self.assertEqual(result['steady_us']['gpu_span']['max'], 32000)
        self.assertEqual([e['dur'] for e in events if e.get('tid') == 5 and e['ph'] == 'X'], [500, 31500])
        last['slot_fence'] = '9'
        self.assertNotIn('slot_target', analyse(rows, 0)[0]['slow_returns'][0])
        first['gpu_end_us'] = '0'
        with self.assertRaisesRegex(ValueError, 'GPU timestamps'):
            analyse(rows, 0)

    def test_d3d12_gpu_gap_despite_on_time_present_returns(self):
        first = dict(draw(0, 0, 10, 100), submit_fence='5', blit_end_us='23',
                     gpu_begin_us='500', gpu_blit_us='700', gpu_end_us='1000')
        second = dict(draw(1, 1, 16677, 16767), submit_fence='6', blit_end_us='16690',
                      gpu_begin_us='41000', gpu_blit_us='41200', gpu_end_us='41400')
        rows = [compute(0, 1, 5), compute(1, 15000, 15005), first, second]
        result, _ = analyse(rows, 0)
        self.assertFalse(result['slow_returns'])
        self.assertEqual(result['steady_us']['gpu_end_interval']['max'], 40400)
        gap = result['slow_gpu'][0]
        self.assertEqual(gap['interval_us'], gap['submit_interval_us'] + gap['latency_change_us'] + gap['span_change_us'])
        self.assertEqual(gap['latency_change_us'], 23833)
        self.assertEqual(gap['span_change_us'], -100)
        rows.insert(3, draw(1, 0, 300, 400))
        second['frame'] = '2'
        self.assertFalse(analyse(rows, 0)[0]['slow_gpu'])

    def test_d3d12_clock_skew_is_signed_and_wait_is_clipped(self):
        first = dict(draw(0, 0, 10, 100), submit_fence='1', blit_end_us='23',
                     gpu_begin_us='20', gpu_blit_us='500', gpu_end_us='40002')
        last = dict(draw(1, 1, 40010, 40100), slot_begin_us='1000', slot_end_us='40000',
                    slot_fence='1', fence_wait_us='0')
        result, _ = analyse([compute(0, 1, 5), compute(1, 900, 905), first, last], 0)
        self.assertEqual(result['steady_us']['submit_to_gpu']['max'], -3)
        target = result['slow_returns'][0]['slot_target']
        self.assertEqual(target['end_to_wake_us'], -2)
        self.assertEqual(target['parts_us'], dict(before_gpu=0, gpu_draw=0, gpu_blit=39000, after_gpu=0))

    def test_slot_wait_without_replacement_and_inconsistent_csv(self):
        last = dict(draw(1, 1, 40010, 40100), slot_begin_us='1000', slot_end_us='40000',
                    fence_wait_us='0')
        rows = [compute(0, 1, 5), compute(1, 900, 905), draw(0, 0, 10, 100), last]
        result, _ = analyse(rows, 0)
        self.assertEqual((result['slot_waits'], result['computed_during_slot_wait']), (1, 0))
        self.assertEqual(result['steady_us']['age_at_return']['max'], 39195)
        for bad in ({None: ['extra']}, {'slot_end_us': None}):
            with self.assertRaisesRegex(ValueError, 'column count'):
                analyse([*rows, bad], 0)

    def test_system_cpu_uses_capacity_and_skips_invalid_intervals(self):
        samples = [dict(system_total_us=total, system_idle_us=idle) for total, idle in
                   [(0, 0), (400, 300), (800, 300), (800, 300), (1100, 700), (0, 0), (400, 400)]]
        self.assertEqual(system_cpu_percent(samples), [25, 100, 0])
        self.assertEqual(system_cpu_percent([samples[0], {}, samples[1]]), [])

    def test_dxgi_observations_are_not_display_timestamps(self):
        rows = [compute(0, 1, 5)]
        for i, (present, refresh) in enumerate([(1, 8), (2, 10), (2, 10), (3, 12), (5, 14),
                                                (0, 0), (7, 80), (1, 2), (2, 3)]):
            rows.append(dict(draw(i, 0, 100*i+10, 100*i+60), dxgi_last=str(i+4),
                             dxgi_status='-1' if i == 5 else '0', dxgi_present=str(present),
                             dxgi_refresh=str(refresh)))
        result, _ = analyse(rows, warmup=1, dxgi_stats=True)
        dx = result['dxgi']
        self.assertEqual(dx['id_gap']['n'], 7)
        self.assertEqual((dx['unchanged'], dx['id_jumps'], dx['discontinuities'], dx['unavailable']), (1, 1, 1, 1))
        self.assertEqual((dx['refresh_step']['n'], dx['multiple_refreshes']), (2, 1))
        self.assertIsNone(analyse(rows)[0]['dxgi'])
        rows[-1]['dxgi_last'] = '0'
        self.assertEqual(analyse(rows, 1, dxgi_stats=True)[0]['dxgi']['unavailable'], 2)

    def test_reject_incompatible_backend_options(self):
        for args in (['--late-acquire'], ['--dxgi-stats'], ['--backend', 'd3d12'], ['--dxgi-adapter', 'Intel'],
                     ['--backend', 'd3d12', '--workload', 'rect', '--fences'],
                     ['--backend', 'd3d12', '--workload', 'rect', '--dxgi-stats', '--flush-only'],
                     ['--preflush', '--flush-only']):
            with patch.dict(os.environ, clear=True), patch.object(sys, 'platform', 'win32'), \
                 patch.object(sys, 'argv', ['trace', __file__, '--out', 'unused', *args]), \
                 patch('argparse.ArgumentParser.error', side_effect=ValueError) as error:
                with self.assertRaises(ValueError):
                    main()
                self.assertRegex(error.call_args[0][0], 'D3D12|--dxgi-adapter|--preflush')

    def test_reject_unconfirmed_adapter(self):
        with tempfile.TemporaryDirectory() as out, patch.dict(os.environ, clear=True,
                ZAN_FRAME_BACKEND='d3d12', ZAN_FRAME_DXGI_ADAPTER='Intel'):
            directory = Path(out)
            (directory / 'frames.csv').write_text('')
            for log in ('gl_renderer=Intel', 'dxgi_adapter=NVIDIA'):
                (directory / 'probe.log').write_text(log)
                with patch('gui_frame_trace.analyse', return_value=({}, [])), \
                     self.assertRaisesRegex(ValueError, 'confirm requested d3d12'):
                    report(directory, 'scene', 'none', False, 'rect', 60)
            # A mixed-case substring should pass adapter verification and reach the frame checks.
            (directory / 'probe.log').write_text('dxgi_adapter=INTEL UHD Graphics')
            with patch('gui_frame_trace.analyse', return_value=({}, [])), \
                 self.assertRaisesRegex(ValueError, 'incomplete or incompatible probe'):
                report(directory, 'scene', 'none', False, 'rect', 60)

    def test_display_rate_limits_the_draw_budget(self):
        self.assertEqual(display_rate(144, '59.94'), 59.94)
        self.assertEqual(display_rate(30, '144'), 30)
        for unknown in ('', 'nan', '0'):
            self.assertEqual(display_rate(60, unknown), 60)

    def test_animation_is_sampled_on_render_track(self):
        rows = [compute(0, 1, 5), compute(1, 40000, 40001),
                draw(0, 0, 10, 90), draw(1, 1, 40003, 40040)]
        summary, events = analyse(rows, 0, animation=True)
        self.assertEqual([e['tid'] for e in events if e['name'] == 'sample'], [4, 4])
        self.assertEqual(summary['steady_us']['start_late']['n'], 0)
        self.assertEqual(summary['steady_us']['wait_overrun']['n'], 0)
        for args in (['--ms-wait'], ['--stall', 'compute']):
            with patch.dict(os.environ, clear=True), \
                 patch.object(sys, 'argv', ['trace', __file__, '--out', 'unused', *args]), \
                 patch('argparse.ArgumentParser.error', side_effect=ValueError) as error:
                with self.assertRaises(ValueError):
                    main()
                self.assertIn('no compute thread', error.call_args[0][0])

    def test_unknown_gap_and_bad_clock(self):
        rows = [compute(0, 1, 5), draw(0, 0, 10, 0), draw(1, 0, 40000, 40100)]
        self.assertEqual(analyse(rows, 0)[0]['slow'][0]['largest'], 'unattributed_gap')
        rows[1]['returned_us'] = '12'
        with self.assertRaises(ValueError):
            analyse(rows)


if __name__ == '__main__':
    unittest.main()
