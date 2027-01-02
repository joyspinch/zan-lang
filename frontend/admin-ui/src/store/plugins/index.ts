import { isRef, toRaw } from 'vue';
import type { PiniaPluginContext } from 'pinia';
import { SetupStoreId } from '@/enum';

function cloneStoreState<T>(input: T, seen = new WeakMap<object, any>()): T {
  const raw = (isRef(input) ? input.value : toRaw(input)) as any;
  if (raw === null || typeof raw !== 'object') {
    return raw;
  }
  if (seen.has(raw)) {
    return seen.get(raw);
  }
  if (raw instanceof Date) {
    return new Date(raw.getTime()) as any;
  }
  if (raw instanceof RegExp) {
    return new RegExp(raw.source, raw.flags) as any;
  }
  if (raw instanceof Set) {
    const out = new Set();
    seen.set(raw, out);
    raw.forEach(item => out.add(cloneStoreState(item, seen)));
    return out as any;
  }
  if (raw instanceof Map) {
    const out = new Map();
    seen.set(raw, out);
    raw.forEach((v, k) => out.set(cloneStoreState(k, seen), cloneStoreState(v, seen)));
    return out as any;
  }
  if (Array.isArray(raw)) {
    const out: any[] = [];
    seen.set(raw, out);
    for (let i = 0; i < raw.length; i += 1) {
      out[i] = cloneStoreState(raw[i], seen);
    }
    return out as any;
  }
  const proto = Object.getPrototypeOf(raw);
  if (proto !== null && proto !== Object.prototype) {
    return raw;
  }
  const out: Record<string, any> = {};
  seen.set(raw, out);
  for (const key of Object.keys(raw)) {
    out[key] = cloneStoreState(raw[key], seen);
  }
  return out as T;
}

/**
 * Reset the state of Pinia stores written with setup syntax (Vue Proxy & VNode safe).
 */
export function resetSetupStore(context: PiniaPluginContext) {
  const setupSyntaxIds = Object.values(SetupStoreId) as string[];

  if (setupSyntaxIds.includes(context.store.$id)) {
    const defaultStore = cloneStoreState(context.store.$state);

    context.store.$reset = () => {
      context.store.$patch(cloneStoreState(defaultStore));
    };
  }
}
