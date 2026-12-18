import type { ZanFormData, ZanFormSchema } from '../schema/types';

const UNSAFE_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

function isSafeSegment(segment: string): boolean {
  return segment.length > 0 && !UNSAFE_SEGMENTS.has(segment);
}

function readPath(data: ZanFormData, path: string): unknown {
  return path.split('.').reduce<unknown>((value, segment) => {
    if (!isSafeSegment(segment)) return undefined;
    if (value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, segment)) {
      return (value as Record<string, unknown>)[segment];
    }
    return undefined;
  }, data);
}

function writePath(data: ZanFormData, path: string, value: unknown) {
  const segments = path.split('.');
  if (segments.some(segment => !isSafeSegment(segment))) {
    return;
  }

  let cursor = data;

  for (const segment of segments.slice(0, -1)) {
    const next = Object.prototype.hasOwnProperty.call(cursor, segment) ? cursor[segment] : undefined;
    if (!next || typeof next !== 'object' || Array.isArray(next)) {
      cursor[segment] = {};
    }
    cursor = cursor[segment] as ZanFormData;
  }

  cursor[segments[segments.length - 1]] = value;
}

export function resolveExpression(expression: string, values: ZanFormData, context: ZanFormData = {}): unknown {
  if (expression === '$form') return values;
  if (expression === '$context') return context;
  if (expression.startsWith('$form.')) return readPath(values, expression.slice('$form.'.length));
  if (expression.startsWith('$context.')) return readPath(context, expression.slice('$context.'.length));
  return expression;
}

export function buildSubmitPayload(schema: ZanFormSchema, values: ZanFormData, context: ZanFormData = {}): ZanFormData {
  const submit = schema.submit;
  const payload: ZanFormData = submit?.includeFormData ? { ...values } : {};

  if (submit?.includeContext) {
    payload.context = { ...context };
  }

  Object.entries(submit?.map || {}).forEach(([payloadPath, expression]) => {
    const value = resolveExpression(expression, values, context);
    if (value !== undefined) {
      writePath(payload, payloadPath, value);
    }
  });

  return payload;
}
