<script setup lang="ts">
import { useWindowSize } from '@vueuse/core';
import { NBadge, NButton, NEmpty, NPopover, NScrollbar, NSpin, NTag } from 'naive-ui';
import { useNotifyBell } from './useNotifyBell';

defineOptions({
  name: 'NotifyBell'
});

const { width } = useWindowSize();
const {
  authStore,
  cfg,
  visible,
  loading,
  marking,
  unreadCount,
  items,
  kindLabel,
  markRead,
  handleItemClick,
  openNotifyCenter
} = useNotifyBell();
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
