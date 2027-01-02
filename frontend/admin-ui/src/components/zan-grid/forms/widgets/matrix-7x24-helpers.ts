export interface MatrixPreset {
  label: string;
  matrix?: number[][];
  fill?: { days: number[]; startHour: number; endHour: number; value: number }[];
}

export interface MatrixNormalizeOptions {
  binaryOnly: boolean;
  maxValue: number;
  defaultCell: number;
}

export type MatrixDayMode = 'all' | 'weekday' | 'weekend';

export const MATRIX_DAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const MATRIX_HOURS = Array.from({ length: 24 }, (_, i) => i);

export const DEFAULT_MATRIX_PRESETS: MatrixPreset[] = [
  { label: '全天 100%', fill: [{ days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 23, value: 100 }] },
  {
    label: '日间高峰',
    fill: [
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 7, value: 50 },
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 8, endHour: 22, value: 120 },
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 23, endHour: 23, value: 80 }
    ]
  },
  {
    label: '晚间冲刺',
    fill: [
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 8, value: 0 },
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 9, endHour: 18, value: 100 },
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 19, endHour: 23, value: 150 }
    ]
  },
  { label: '全部清零', fill: [{ days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 23, value: 0 }] }
];

export function normalizeMatrixVal(val: number, opts: MatrixNormalizeOptions): number {
  const n = Number(val);
  if (opts.binaryOnly) return n < 100 ? 0 : 100;
  if (!Number.isFinite(n)) return opts.defaultCell;
  return Math.max(0, Math.min(opts.maxValue, Math.round(n)));
}

export function makeEmptyMatrix(fill: number, opts: MatrixNormalizeOptions): number[][] {
  const v = normalizeMatrixVal(fill, opts);
  return Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => v));
}

export function normalizeMatrixData(raw: unknown, opts: MatrixNormalizeOptions): number[][] {
  if (Array.isArray(raw) && raw.length === 7 && Array.isArray(raw[0])) {
    return raw.map(row =>
      Array.from({ length: 24 }, (_, h) => normalizeMatrixVal(Number((row as unknown[])[h] ?? opts.defaultCell), opts))
    );
  }
  return makeEmptyMatrix(opts.defaultCell, opts);
}

export function cycleMatrixCell(
  matrix: readonly number[][],
  dayIdx: number,
  hourIdx: number,
  steps: readonly number[]
): number[][] {
  const next = matrix.map(r => [...r]);
  const current = next[dayIdx][hourIdx];
  const idx = steps.indexOf(current);
  next[dayIdx][hourIdx] = steps[(idx + 1) % steps.length];
  return next;
}

export function applyMatrixBatchFill(
  matrix: readonly number[][],
  input: { dayMode: MatrixDayMode; startHour: number; endHour: number; fillValue: number },
  opts: MatrixNormalizeOptions
): number[][] {
  const days =
    input.dayMode === 'weekday' ? [0, 1, 2, 3, 4] : input.dayMode === 'weekend' ? [5, 6] : [0, 1, 2, 3, 4, 5, 6];
  const s = Math.max(0, Math.min(23, Number(input.startHour || 0)));
  const e = Math.max(s, Math.min(23, Number(input.endHour ?? 23)));
  const next = matrix.map(r => [...r]);
  const v = normalizeMatrixVal(Number(input.fillValue ?? 100), opts);
  days.forEach(d => {
    for (let h = s; h <= e; h += 1) {
      next[d][h] = v;
    }
  });
  return next;
}

export function applyMatrixPreset(preset: MatrixPreset, opts: MatrixNormalizeOptions): number[][] {
  if (preset.matrix && preset.matrix.length === 7) {
    return preset.matrix.map(r => r.map(v => normalizeMatrixVal(v, opts)));
  }
  const next = makeEmptyMatrix(opts.defaultCell, opts);
  (preset.fill || []).forEach(rule => {
    const v = normalizeMatrixVal(rule.value, opts);
    rule.days.forEach(d => {
      if (d < 0 || d > 6) return;
      for (let h = Math.max(0, rule.startHour); h <= Math.min(23, rule.endHour); h += 1) {
        next[d][h] = v;
      }
    });
  });
  return next;
}
