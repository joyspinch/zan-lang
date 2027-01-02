<script setup lang="ts">
import { NButton, NEmpty, NInput, NPopconfirm, NSpace, NSpin, NTag } from 'naive-ui';
import { sanitizeHtml } from '@/utils/browser/sanitize-html';
import type { WikiDocDetail, WikiDocFormState } from './wiki-types';

defineOptions({ name: 'WikiDocPane' });

defineProps<{
  loading: boolean;
  editMode: boolean;
  saving: boolean;
  aiWorking: boolean;
  aiReady: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  docForm: WikiDocFormState;
  currentDoc: WikiDocDetail | null;
}>();

const emit = defineEmits<{
  'cancel-edit': [];
  'save-doc': [];
  'open-history': [];
  'ai-organize': [];
  'start-edit': [];
  'delete-doc': [id: number];
}>();
</script>

<template>
  <div class="min-w-0 flex flex-1 flex-col overflow-auto">
    <NSpin :show="loading" class="h-full">
      <template v-if="editMode">
        <div class="flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h3 class="text-base font-semibold">{{ docForm.id ? '编辑文档' : '新建文档' }}</h3>
            <NSpace>
              <NButton size="small" @click="emit('cancel-edit')">取消</NButton>
              <NButton size="small" type="primary" :loading="saving" @click="emit('save-doc')">保存文档</NButton>
            </NSpace>
          </div>
          <NInput v-model:value="docForm.title" placeholder="文档标题" />
          <div class="flex gap-2">
            <NInput v-model:value="docForm.tags" placeholder="标签（逗号分隔）" />
            <NInput v-model:value="docForm.note" placeholder="修订说明（可选）" />
          </div>
          <NInput
            v-model:value="docForm.body"
            type="textarea"
            placeholder="使用 Markdown 编写文档正文..."
            :autosize="{ minRows: 18, maxRows: 30 }"
            class="font-mono"
          />
        </div>
      </template>

      <template v-else-if="currentDoc">
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-2.5 dark:border-white/10">
            <div>
              <h2 class="text-lg font-semibold">{{ currentDoc.title }}</h2>
              <div class="mt-1 flex flex-wrap items-center gap-2 text-xs opacity-65">
                <span>{{ currentDoc.spaceName }}</span>
                <span>· r{{ currentDoc.rev }}</span>
                <span>· 阅读 {{ currentDoc.views }}</span>
                <span>· 约 {{ currentDoc.minutes }} 分钟</span>
                <span>· {{ currentDoc.updatedBy }} 更新于 {{ currentDoc.updatedAt }}</span>
              </div>
            </div>
            <NSpace>
              <NButton size="small" secondary @click="emit('open-history')">修订历史</NButton>
              <NButton
                v-if="aiReady && canUpdate"
                size="small"
                secondary
                type="info"
                :loading="aiWorking"
                @click="emit('ai-organize')"
              >
                AI 整理
              </NButton>
              <NButton v-if="canUpdate" size="small" type="primary" @click="emit('start-edit')">编辑</NButton>
              <NPopconfirm v-if="canDelete" @positive-click="emit('delete-doc', currentDoc.id)">
                <template #trigger>
                  <NButton size="small" quaternary type="error">删除</NButton>
                </template>
                确定删除文档及其所有历史版本吗？
              </NPopconfirm>
            </NSpace>
          </div>
          <div v-if="currentDoc.tagList?.length" class="flex flex-wrap gap-1.5">
            <NTag v-for="t in currentDoc.tagList" :key="t" size="small" type="info">{{ t }}</NTag>
          </div>
          <div class="wiki-prose prose max-w-none text-sm leading-7" v-html="sanitizeHtml(currentDoc.bodyHtml)" />
        </div>
      </template>

      <NEmpty v-else class="py-24" description="选择左侧文档阅读，或点击「新建」撰写文档" />
    </NSpin>
  </div>
</template>
