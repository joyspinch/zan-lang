<script setup lang="ts">
import { NButton, NCard, NDrawer, NDrawerContent, NPopconfirm, NSpace, NSpin, NTag } from 'naive-ui';
import { sanitizeHtml } from '@/utils/browser/sanitize-html';

interface WikiRevisionItem {
  rev?: unknown;
  editor?: unknown;
  createdAt?: unknown;
  note?: unknown;
  current?: unknown;
  bodyHtml?: unknown;
  [key: string]: unknown;
}

interface Props {
  show: boolean;
  loading: boolean;
  revisions: WikiRevisionItem[];
  previewRev: WikiRevisionItem | null;
  canRollback: boolean;
}

defineProps<Props>();

const emit = defineEmits<{
  'update:show': [value: boolean];
  closePreview: [];
  view: [rev: number];
  rollback: [rev: number];
}>();
</script>

<template>
  <NDrawer :show="show" :width="560" placement="right" @update:show="emit('update:show', $event)">
    <NDrawerContent title="修订历史" closable>
      <NSpin :show="loading">
        <div v-if="previewRev" class="mb-4 rounded border border-primary/30 p-3">
          <div class="mb-2 flex items-center justify-between text-xs font-medium">
            <span>预览 r{{ previewRev.rev }}（{{ previewRev.editor }} · {{ previewRev.createdAt }}）</span>
            <NButton size="tiny" @click="emit('closePreview')">关闭预览</NButton>
          </div>
          <div class="max-h-300px overflow-auto text-xs leading-6" v-html="sanitizeHtml(String(previewRev.bodyHtml ?? ''))" />
        </div>
        <div class="flex flex-col gap-2">
          <NCard v-for="rev in revisions" :key="String(rev.rev ?? '')" size="small">
            <div class="flex items-center justify-between text-xs">
              <div>
                <span class="font-semibold">r{{ rev.rev }}</span>
                <NTag v-if="rev.current" size="tiny" type="success" class="ml-1.5">当前</NTag>
                <span class="ml-2 opacity-70">{{ rev.note || '编辑' }}</span>
              </div>
              <NSpace :size="6">
                <NButton size="tiny" secondary @click="emit('view', Number(rev.rev))">查看</NButton>
                <NPopconfirm v-if="canRollback && !rev.current" @positive-click="emit('rollback', Number(rev.rev))">
                  <template #trigger>
                    <NButton size="tiny" type="warning" secondary>回滚</NButton>
                  </template>
                  回滚到 r{{ rev.rev }} 将生成新版本，确定继续？
                </NPopconfirm>
              </NSpace>
            </div>
            <div class="mt-1 text-[11px] opacity-55">{{ rev.editor }} · {{ rev.createdAt }}</div>
          </NCard>
        </div>
      </NSpin>
    </NDrawerContent>
  </NDrawer>
</template>
