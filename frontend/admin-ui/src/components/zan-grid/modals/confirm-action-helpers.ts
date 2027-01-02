type UnknownRecord = Record<string, unknown>;

export function interpolateTemplate(template: string, row: UnknownRecord = {}): string {
  return template.replace(/\{([^}]+)\}/g, (_, key: string) => {
    const val = row[key.trim()];
    return val === undefined || val === null ? '' : String(val);
  });
}

export function parseArgsTemplate(template: string, row: UnknownRecord = {}): Record<string, string> {
  const out: Record<string, string> = {};
  const resolved = interpolateTemplate(template, row).trim();
  if (!resolved) return out;
  new URLSearchParams(resolved).forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

export interface BuildConfirmPayloadInput {
  chooseRow: readonly UnknownRecord[];
  innerKey: string;
  data?: UnknownRecord;
  params?: UnknownRecord;
  contextParams?: UnknownRecord;
}

export function buildConfirmActionPayload(input: BuildConfirmPayloadInput): UnknownRecord {
  const firstRow = input.chooseRow[0] || {};
  const ids = input.chooseRow
    .map(row => row?.id ?? row?.ID ?? row?.Id ?? row?.[input.innerKey])
    .filter(v => v !== undefined && v !== null && String(v).trim() !== '')
    .map(v => String(v));

  const presetPayload: UnknownRecord =
    input.data?.payload && typeof input.data.payload === 'object'
      ? { ...(input.data.payload as UnknownRecord) }
      : {};
  const templateArgs = input.data?.argsTemplate
    ? parseArgsTemplate(String(input.data.argsTemplate), firstRow)
    : {};

  const body: UnknownRecord = {
    ...(input.contextParams || {}),
    ...(input.params || {}),
    ...presetPayload,
    ...templateArgs
  };

  if (ids.length > 0) {
    body.ids = ids.join(',');
    if (ids.length === 1 && body.id === undefined) {
      body.id = ids[0];
    }
    body.data = [...input.chooseRow];
  }

  return body;
}

export function resolveConfirmActionTarget(
  data: UnknownRecord | undefined,
  normalizedAction: string
): string {
  return String(
    data?.actionUrl ||
      data?.ActionUrl ||
      data?.deleteUrl ||
      data?.DeleteUrl ||
      data?.url ||
      (normalizedAction === 'delete' ? 'batch' : normalizedAction)
  ).trim();
}

export function isSessionSwitchPayload(data: unknown): data is UnknownRecord {
  if (!data || typeof data !== 'object') return false;
  const rec = data as UnknownRecord;
  return Boolean(
    (typeof rec.token === 'string' && rec.token.trim().length > 0) ||
      rec.activeTenantId !== undefined
  );
}

export function isMathGuardAnswerValid(
  answer: string,
  expected: number,
  requireDangerGuard: boolean
): boolean {
  if (!requireDangerGuard) return true;
  const value = answer.trim();
  return /^\d+$/.test(value) && Number(value) === expected;
}
