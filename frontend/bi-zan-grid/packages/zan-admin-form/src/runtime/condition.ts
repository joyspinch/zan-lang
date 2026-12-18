import type { ZanFormCondition, ZanFormConditions, ZanFormData } from '../schema/types';
import { deepEqual } from './equal';

const UNSAFE_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

function getValue(data: ZanFormData, path: string): unknown {
  return path.split('.').reduce<unknown>((value, segment) => {
    if (!segment || UNSAFE_SEGMENTS.has(segment)) return undefined;
    if (value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, segment)) {
      return (value as Record<string, unknown>)[segment];
    }
    return undefined;
  }, data);
}

export function evaluateCondition(condition: ZanFormCondition, data: ZanFormData): boolean {
  const value = getValue(data, condition.field);

  if (typeof condition.exists === 'boolean') {
    const exists = value !== undefined && value !== null && value !== '';
    if (exists !== condition.exists) return false;
  }

  if ('equals' in condition && !deepEqual(value, condition.equals)) return false;
  if ('notEquals' in condition && deepEqual(value, condition.notEquals)) return false;
  if (condition.in && !condition.in.some(item => deepEqual(item, value))) return false;
  if (condition.notIn && condition.notIn.some(item => deepEqual(item, value))) return false;

  return true;
}

export function matchesConditions(conditions: ZanFormConditions | undefined, data: ZanFormData): boolean {
  if (!conditions) return true;
  const conditionList = Array.isArray(conditions) ? conditions : [conditions];
  return conditionList.every(condition => evaluateCondition(condition, data));
}

export function isVisible(conditions: ZanFormConditions | undefined, data: ZanFormData): boolean {
  return matchesConditions(conditions, data);
}
