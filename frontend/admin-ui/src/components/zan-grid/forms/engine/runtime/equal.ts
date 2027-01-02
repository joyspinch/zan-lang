export function deepEqual(left: unknown, right: unknown, seen = new WeakMap<object, WeakSet<object>>()): boolean {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return false;
  }

  if (left instanceof Date && right instanceof Date) {
    return Object.is(left.getTime(), right.getTime());
  }

  if (Array.isArray(left) !== Array.isArray(right)) return false;

  let visited = seen.get(left);
  if (visited?.has(right)) return true;
  if (!visited) {
    visited = new WeakSet();
    seen.set(left, visited);
  }
  visited.add(right);

  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
      if (!deepEqual(left[i], right[i], seen)) return false;
    }
    return true;
  }

  const leftKeys = Object.keys(left as Record<string, unknown>);
  const rightKeys = Object.keys(right as Record<string, unknown>);
  if (leftKeys.length !== rightKeys.length) return false;

  for (const key of leftKeys) {
    if (!Object.prototype.hasOwnProperty.call(right, key)) return false;
    if (!deepEqual((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key], seen)) {
      return false;
    }
  }

  return true;
}

export function cloneDefaultValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(item => cloneDefaultValue(item)) as unknown as T;
  if (value instanceof Date) return new Date(value.getTime()) as unknown as T;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    copy[k] = cloneDefaultValue(v);
  }
  return copy as T;
}
