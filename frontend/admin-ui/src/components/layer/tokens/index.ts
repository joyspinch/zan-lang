import { InjectionKey, Ref } from 'vue'

export const zIndexKey: InjectionKey<Ref<number>> = Symbol('zIndex')

let index = 99999

export function setBaseIndex(base: number) {
  if (typeof base === 'number' && Number.isFinite(base)) {
    index = Math.floor(base) - 1
  }
}

export function nextIndex() {
  return ++index
}
