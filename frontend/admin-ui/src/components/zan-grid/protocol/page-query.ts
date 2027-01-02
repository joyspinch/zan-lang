/** One active read per page. Completed reads are never cached. */
export function createPageQuery<T>() {
  let active: { key: string; input: T; controller: AbortController } | undefined;

  function cancel() {
    const previous = active;
    active = undefined;
    previous?.controller.abort();
    return previous?.input;
  }

  function start(input: T, force = false) {
    const key = JSON.stringify(input);
    if (!force && active?.key === key) return;
    cancel();
    const controller = new AbortController();
    active = { key, input, controller };
    return {
      key,
      signal: controller.signal,
      finish() {
        if (active?.controller !== controller) return false;
        active = undefined;
        return true;
      }
    };
  }

  return { start, cancel };
}
