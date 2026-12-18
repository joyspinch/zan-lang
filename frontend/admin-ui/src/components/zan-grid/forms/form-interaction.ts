type Values = Record<string, unknown>;
type FormKey = Pick<KeyboardEvent,
  'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'repeat' |
  'isComposing' | 'keyCode' | 'defaultPrevented' | 'preventDefault'
>;

export function handleSaveShortcut(event: FormKey, submit: () => void, allowEnter = false) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
  if (event.key.toLowerCase() !== 's' && !(allowEnter && event.key === 'Enter')) return;
  event.preventDefault();
  if (!event.repeat) submit();
}

// A renderer emits only active controls. Remove its inactive branches without touching other groups.
export function patchTabValues(target: Values, keys: Set<string>, values: Values) {
  for (const key of keys) {
    if (!Object.hasOwn(values, key)) delete target[key];
  }
  Object.assign(target, values);
}

export function mergeLiveValues(current: Values, response: Values, submitted?: Set<string>): Values {
  if (!submitted) return { ...current, ...response };
  const next = { ...current };
  for (const key of submitted) {
    if (Object.hasOwn(response, key)) next[key] = response[key];
  }
  return next;
}
