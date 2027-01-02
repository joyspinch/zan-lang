<script setup lang="ts">
import { NButton, NCard, NCheckbox, NInput, NModal, NTag } from 'naive-ui';

interface CoderAiDraftItem {
  _checked?: boolean;
  name?: string;
  label?: string;
  kind?: string;
  widget?: string;
  [key: string]: unknown;
}

interface Props {
  show: boolean;
  desc: string;
  generating: boolean;
  applying: boolean;
  drafts: CoderAiDraftItem[];
}

defineProps<Props>();

const emit = defineEmits<{
  'update:show': [value: boolean];
  'update:desc': [value: string];
  generate: [];
  apply: [];
}>();
</script>

<template>
  <NModal :show="show" preset="dialog" title="AI 生成字段设计" style="width: 640px" @update:show="emit('update:show', $event)">
    <div class="flex flex-col gap-3 pt-2">
      <NInput
        :value="desc"
        type="textarea"
        :rows="3"
        placeholder="描述业务需求，例如：客户工单表，包含工单号、客户、优先级、状态、指派人、期望完成时间、备注..."
        @update:value="emit('update:desc', $event)"
      />
      <div class="flex justify-end">
        <NButton size="small" type="primary" :loading="generating" @click="emit('generate')">生成字段草案</NButton>
      </div>
      <div v-if="drafts.length" class="max-h-300px flex flex-col gap-1.5 overflow-auto">
        <NCard v-for="(d, idx) in drafts" :key="idx" size="small">
          <div class="flex items-center justify-between text-xs">
            <NCheckbox v-model:checked="d._checked">
              <span class="font-mono font-semibold">{{ d.name }}</span>
              <span class="ml-1.5">{{ d.label }}</span>
            </NCheckbox>
            <NTag size="tiny">{{ d.kind }} / {{ d.widget }}</NTag>
          </div>
        </NCard>
      </div>
    </div>
    <template #action>
      <NButton size="small" @click="emit('update:show', false)">取消</NButton>
      <NButton size="small" type="primary" :disabled="!drafts.length" :loading="applying" @click="emit('apply')">
        应用所选字段
      </NButton>
    </template>
  </NModal>
</template>
