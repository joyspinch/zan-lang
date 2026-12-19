import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/store/modules/auth';
import { useShellStore } from '@/store/modules/shell';
import { getAuthorization } from '@/service/request/shared';
import { request } from '@/service/request';
import {
  notifyKindLabel,
  parseSseUnreadCount,
  parseUnreadPayload,
  resolveNotifyNavigation,
  type NotifyItem
} from './notify-helpers';

export function useNotifyBell() {
  const router = useRouter();
  const authStore = useAuthStore();
  const shellStore = useShellStore();

  const visible = ref(false);
  const loading = ref(false);
  const marking = ref(false);
  const unreadCount = ref(0);
  const items = ref<NotifyItem[]>([]);
  let pending: AbortController | null = null;
  let eventSource: EventSource | null = null;

  const cfg = computed(() => shellStore.notifyConfig);

  function closeStream() {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
  }

  async function fetchUnread(silent = true) {
    const unreadUrl = cfg.value?.unreadUrl;
    if (!unreadUrl || !authStore.isLogin) return;
    if (pending && silent) return;
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    loading.value = !silent;
    try {
      const headers: Record<string, string> = {};
      const auth = getAuthorization();
      if (auth) headers.Authorization = auth;
      const res = await fetch(unreadUrl, {
        method: 'GET',
        signal: controller.signal,
        headers,
        credentials: 'same-origin'
      });
      if (!res.ok) return;
      const raw = await res.json();
      if (controller.signal.aborted) return;
      const parsed = parseUnreadPayload(raw);
      unreadCount.value = parsed.count;
      items.value = parsed.items;
    } catch {
      // ignore background polling errors
    } finally {
      if (pending === controller) {
        loading.value = false;
        pending = null;
      }
    }
  }

  function connectStream() {
    closeStream();
    const streamUrl = cfg.value?.streamUrl;
    if (!streamUrl || !authStore.isLogin || typeof EventSource === 'undefined') return;
    try {
      const es = new EventSource(streamUrl, { withCredentials: true });
      es.addEventListener('unread', (ev: MessageEvent) => {
        const nextCount = parseSseUnreadCount(ev.data);
        if (nextCount !== null) {
          unreadCount.value = nextCount;
          if (visible.value) fetchUnread(true);
        }
      });
      es.onerror = () => {
        closeStream();
      };
      eventSource = es;
    } catch {
      // fallback to polling only
    }
  }

  async function markRead(id = 0) {
    const readUrl = cfg.value?.readUrl;
    if (!readUrl || marking.value) return;
    marking.value = true;
    try {
      const { error } = await request({
        url: readUrl,
        method: 'post',
        data: id > 0 ? { id } : {}
      });
      if (!error && cfg.value?.readUrl === readUrl) await fetchUnread(false);
    } finally {
      marking.value = false;
    }
  }

  async function handleItemClick(item: NotifyItem) {
    visible.value = false;
    if (item.id > 0 && cfg.value?.readUrl) {
      markRead(item.id).catch(() => {});
    }
    const nav = resolveNotifyNavigation(item.link, cfg.value?.pagePath || '');
    if (nav.mode === 'route') {
      router.push(nav.target);
    } else if (nav.mode === 'external') {
      window.open(nav.target, '_blank', 'noopener,noreferrer');
    }
  }

  function openNotifyCenter() {
    visible.value = false;
    if (cfg.value?.pagePath) {
      router.push(cfg.value.pagePath);
    }
  }

  watch(visible, show => {
    if (show) fetchUnread(false);
  });

  watch(
    [() => cfg.value?.unreadUrl, () => cfg.value?.streamUrl, () => authStore.isLogin],
    ([url, , loggedIn], _, onCleanup) => {
      unreadCount.value = 0;
      items.value = [];
      if (!url || !loggedIn) return;
      let timer: ReturnType<typeof setInterval> | null = null;
      let lastFetchAt = 0;

      const pollIfNeeded = (force = false) => {
        if (document.hidden) return;
        const sseOpen = Boolean(eventSource && eventSource.readyState === EventSource.OPEN);
        if (sseOpen && !force) return;
        lastFetchAt = Date.now();
        fetchUnread();
      };

      const stopTimer = () => {
        if (timer !== null) {
          clearInterval(timer);
          timer = null;
        }
      };

      const startTimer = () => {
        if (timer !== null || document.hidden) return;
        timer = setInterval(() => pollIfNeeded(false), 60000);
      };

      const handleVisibilityChange = () => {
        if (document.hidden) {
          stopTimer();
          return;
        }
        if (!eventSource || eventSource.readyState === EventSource.CLOSED) {
          connectStream();
        }
        if (Date.now() - lastFetchAt >= 30000) {
          pollIfNeeded(true);
        }
        startTimer();
      };

      lastFetchAt = Date.now();
      fetchUnread();
      connectStream();
      startTimer();
      document.addEventListener('visibilitychange', handleVisibilityChange);
      onCleanup(() => {
        stopTimer();
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        pending?.abort();
        pending = null;
        closeStream();
      });
    },
    { immediate: true }
  );

  return {
    authStore,
    cfg,
    visible,
    loading,
    marking,
    unreadCount,
    items,
    kindLabel: notifyKindLabel,
    markRead,
    handleItemClick,
    openNotifyCenter
  };
}
