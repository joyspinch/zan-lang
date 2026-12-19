<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useWindowSize } from '@vueuse/core';
import { useRouter } from 'vue-router';
import { NBadge, NButton, NEmpty, NPopover, NScrollbar, NSpin, NTag } from 'naive-ui';
import { useAuthStore } from '@/store/modules/auth';
import { useShellStore } from '@/store/modules/shell';
import { getAuthorization } from '@/service/request/shared';
import { request } from '@/service/request';

defineOptions({
  name: 'NotifyBell'
});

interface NotifyItem {
  id: number;
  kind: string;
  content: string;
  link: string;
  createdAt: string;
}

const { width } = useWindowSize();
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

function kindLabel(kind: string): string {
  if (kind === 'assign') return '派工';
  if (kind === 'mention') return '提及';
  if (kind === 'done') return '流程';
  if (kind === 'alert') return '告警';
  if (kind === 'message') return '私信';
  return '通知';
}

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
    const body = raw && typeof raw === 'object' && 'data' in raw && raw.data && typeof raw.data === 'object' ? raw.data : raw;
    unreadCount.value = Math.max(0, Number(body?.count ?? 0) || 0);
    const list = Array.isArray(body?.items) ? body.items : [];
    items.value = list.map((it: any, idx: number) => ({
      id: Number(it?.id ?? idx + 1) || 0,
      kind: String(it?.kind || ''),
      content: String(it?.content || '').trim(),
      link: String(it?.link || '').trim(),
      createdAt: String(it?.createdAt || '').trim()
    }));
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
      try {
        const parsed = JSON.parse(String(ev.data || '{}'));
        const nextCount = Number(parsed?.count);
        if (Number.isFinite(nextCount)) {
          unreadCount.value = Math.max(0, nextCount);
          if (visible.value) fetchUnread(true);
        }
      } catch {
        // ignore malformed event payload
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
  const target = item.link || cfg.value?.pagePath || '';
  if (!target) return;
  if (target.startsWith('/')) {
    router.push(target);
  } else if (target.startsWith('http://') || target.startsWith('https://')) {
    window.open(target, '_blank', 'noopener,noreferrer');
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
</script>

<template>
  <NPopover
    v-if="cfg?.unreadUrl && authStore.isLogin"
    v-model:show="visible"
    trigger="click"
    placement="bottom-end"
    :width="Math.min(360, width - 16)"
    raw
  >
    <template #trigger>
      <div class="relative">
        <ButtonIcon id="shell-notify-bell-btn" tooltip-content="消息通知">
          <icon-lucide-bell />
        </ButtonIcon>
        <NBadge
          v-if="unreadCount > 0"
          :value="unreadCount"
          :max="99"
          class="pointer-events-none absolute -right-1 -top-1"
        />
      </div>
    </template>
    <div class="rounded-8px bg-[var(--n-color)] p-12px shadow-lg border border-black/8 dark:border-white/10">
      <div class="mb-10px flex items-center justify-between">
        <span class="text-14px font-semibold">未读通知 ({{ unreadCount }})</span>
        <div class="flex items-center gap-6px">
          <NButton
            v-if="unreadCount > 0 && cfg?.readUrl"
            size="tiny"
            quaternary
            type="primary"
            :loading="marking"
            @click="markRead(0)"
          >
            全部已读
          </NButton>
          <NButton v-if="cfg?.pagePath" size="tiny" quaternary @click="openNotifyCenter">
            全部消息
          </NButton>
        </div>
      </div>
      <NSpin :show="loading">
        <NEmpty v-if="items.length === 0" size="small" description="暂无未读通知" class="py-20px" />
        <NScrollbar v-else style="max-height: 300px">
          <div class="flex flex-col gap-6px">
            <button
              v-for="item in items"
              :key="`${item.id}-${item.content}`"
              type="button"
              class="w-full cursor-pointer rounded-6px border-0 bg-transparent px-10px py-8px text-left text-inherit transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-primary dark:hover:bg-white/8"
              @click="handleItemClick(item)"
            >
              <div class="flex items-center justify-between gap-8px">
                <NTag size="tiny" :bordered="false" type="info">{{ kindLabel(item.kind) }}</NTag>
                <span v-if="item.createdAt" class="text-11px opacity-55">{{ item.createdAt }}</span>
              </div>
              <div class="mt-4px text-13px leading-snug break-all">{{ item.content }}</div>
            </button>
          </div>
        </NScrollbar>
      </NSpin>
    </div>
  </NPopover>
</template>
