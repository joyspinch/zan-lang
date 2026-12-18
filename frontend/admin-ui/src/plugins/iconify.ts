import { addAPIProvider, addCollection } from '@iconify/vue';

/** Setup the iconify offline */
export function setupIconifyOffline() {
  for (const icons of ZAN_SHELL_ICONS) addCollection(icons);
  const { VITE_ICONIFY_URL } = import.meta.env;

  if (VITE_ICONIFY_URL) {
    addAPIProvider('', { resources: [VITE_ICONIFY_URL] });
  }
}
