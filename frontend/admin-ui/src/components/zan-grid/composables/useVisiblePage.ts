import { inject, onActivated, onBeforeUnmount, onDeactivated, onMounted, provide, ref, watch, type InjectionKey, type Ref } from 'vue';

const activityKey: InjectionKey<Ref<boolean>> = Symbol('pageActive');

/** Async views can mount after their KeepAlive parent has already been deactivated. */
export function usePageActivity() {
  const parent = inject(activityKey, null);
  if (parent) return parent;
  const active = ref(true);
  provide(activityKey, active);
  onActivated(() => { active.value = true; });
  onDeactivated(() => { active.value = false; });
  return active;
}

/** KeepAlive activation and document visibility are independent. Only run while both are active. */
export function useVisiblePage(resume: () => void, pause: () => void) {
  const active = usePageActivity();
  let visible = false;

  function update(next: boolean) {
    if (visible === next) return;
    visible = next;
    if (visible) resume();
    else pause();
  }

  function sync() {
    update(!document.hidden);
  }

  function setActive(value: boolean) {
    if (value) {
      document.addEventListener('visibilitychange', sync);
      sync();
    } else {
      document.removeEventListener('visibilitychange', sync);
      update(false);
    }
  }

  onMounted(() => setActive(active.value));
  watch(active, setActive, { flush: 'post' });
  onBeforeUnmount(() => setActive(false));

  return () => visible;
}
