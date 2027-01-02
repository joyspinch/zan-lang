<script setup lang="ts">
import { NButton, NCheckbox, NEmpty, NInput, NInputNumber, NPopconfirm, NSelect, NSpace, NSpin, NTag } from 'naive-ui';
import { type GenColumnItem, type GenTableItem, KIND_OPTIONS, WIDGET_OPTIONS } from './coder-types';

defineOptions({ name: 'CoderColumnGrid' });

defineProps<{
  table: GenTableItem;
  columns: GenColumnItem[];
  loading: boolean;
  busy: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  aiReady: boolean;
}>();

const emit = defineEmits<{
  'add-column': [];
  'edit-column': [col: GenColumnItem];
  'delete-column': [id: number];
  'inline-patch': [col: GenColumnItem, field: string, value: unknown];
  'open-ai': [];
  migrate: [];
  'open-data': [];
  preview: [];
  'build-code': [];
  'toggle-own': [];
}>();
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-2.5 dark:border-white/10">
    <div>
      <div class="flex items-center gap-2">
        <h2 class="text-base font-semibold">{{ table.title }}</h2>
        <NTag size="small" class="font-mono">{{ table.tableName }}</NTag>
        <NTag size="small" type="info">{{ table.entityName }}</NTag>
      </div>
    </div>
    <NSpace>
      <NButton v-if="canCreate" size="small" type="primary" @click="emit('add-column')">新增字段</NButton>
      <NButton v-if="aiReady && canUpdate" size="small" secondary type="info" @click="emit('open-ai')">
        AI 生成字段
      </NButton>
      <NButton v-if="canUpdate" size="small" secondary type="success" :loading="busy" @click="emit('migrate')">
        同步数据库
      </NButton>
      <NButton v-if="table.migrated === 1" size="small" secondary @click="emit('open-data')">管理数据</NButton>
      <NButton size="small" secondary @click="emit('preview')">预览源码</NButton>
      <NButton v-if="canUpdate" size="small" secondary type="warning" :loading="busy" @click="emit('build-code')">
        生成代码
      </NButton>
      <NButton v-if="canUpdate" size="small" quaternary @click="emit('toggle-own')">
        {{ table.generatedAt > 0 ? '取消接管' : '标记接管' }}
      </NButton>
    </NSpace>
  </div>

  <NSpin :show="loading" class="min-h-0 flex-1">
    <NEmpty v-if="!columns.length" class="py-16" description="暂无字段，点击「新增字段」或「AI 生成字段」开始设计" />
    <div v-else class="overflow-x-auto">
      <table class="w-full border-collapse text-xs">
        <thead>
          <tr class="border-b border-black/10 text-left opacity-70 dark:border-white/10">
            <th class="p-2">字段名</th>
            <th class="p-2">显示名</th>
            <th class="p-2">类型</th>
            <th class="p-2">控件</th>
            <th class="p-2">列表</th>
            <th class="p-2">筛选</th>
            <th class="p-2">新增</th>
            <th class="p-2">编辑</th>
            <th class="p-2">必填</th>
            <th class="p-2">排序</th>
            <th class="p-2 text-right">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="col in columns" :key="col.id" class="border-b border-black/6 dark:border-white/8">
            <td class="p-2 font-mono font-medium">{{ col.name }}</td>
            <td class="p-2" style="min-width: 110px">
              <NInput
                :value="col.label"
                size="tiny"
                :disabled="!canUpdate"
                @update:value="v => (col.label = v)"
                @blur="emit('inline-patch', col, 'label', col.label)"
              />
            </td>
            <td class="p-2" style="min-width: 100px">
              <NSelect
                :value="col.kind"
                size="tiny"
                :disabled="!canUpdate"
                :options="KIND_OPTIONS"
                @update:value="v => emit('inline-patch', col, 'kind', v)"
              />
            </td>
            <td class="p-2" style="min-width: 105px">
              <NSelect
                :value="col.widget"
                size="tiny"
                :disabled="!canUpdate"
                :options="WIDGET_OPTIONS"
                @update:value="v => emit('inline-patch', col, 'widget', v)"
              />
            </td>
            <td class="p-2">
              <NCheckbox
                :checked="col.inList === 1"
                :disabled="!canUpdate"
                @update:checked="v => emit('inline-patch', col, 'inList', v)"
              />
            </td>
            <td class="p-2">
              <NCheckbox
                :checked="col.inFilter === 1"
                :disabled="!canUpdate"
                @update:checked="v => emit('inline-patch', col, 'inFilter', v)"
              />
            </td>
            <td class="p-2">
              <NCheckbox
                :checked="col.inCreate === 1"
                :disabled="!canUpdate"
                @update:checked="v => emit('inline-patch', col, 'inCreate', v)"
              />
            </td>
            <td class="p-2">
              <NCheckbox
                :checked="col.inEdit === 1"
                :disabled="!canUpdate"
                @update:checked="v => emit('inline-patch', col, 'inEdit', v)"
              />
            </td>
            <td class="p-2">
              <NCheckbox
                :checked="col.required === 1"
                :disabled="!canUpdate"
                @update:checked="v => emit('inline-patch', col, 'required', v)"
              />
            </td>
            <td class="p-2" style="width: 72px">
              <NInputNumber
                :value="col.sortOrder"
                size="tiny"
                :show-button="false"
                :disabled="!canUpdate"
                @update:value="v => emit('inline-patch', col, 'sortOrder', v ?? 0)"
              />
            </td>
            <td class="p-2 text-right">
              <NSpace justify="end" :size="4">
                <NButton v-if="canUpdate" size="tiny" quaternary @click="emit('edit-column', col)">详情</NButton>
                <NPopconfirm v-if="canDelete" @positive-click="emit('delete-column', col.id)">
                  <template #trigger>
                    <NButton size="tiny" quaternary type="error">删</NButton>
                  </template>
                  确定从设计中移除字段「{{ col.name }}」？
                </NPopconfirm>
              </NSpace>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </NSpin>
</template>
