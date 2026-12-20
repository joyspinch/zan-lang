<script setup lang="ts">
import { NButton, NForm, NFormItem, NInput, NInputNumber, NModal, NSelect } from 'naive-ui';
import type { WikiSpaceModalState } from './wiki-types';

defineOptions({ name: 'WikiSpaceModal' });

defineProps<{
  form: WikiSpaceModalState;
  deptOptions: Array<{ label: string; value: number }>;
}>();

const emit = defineEmits<{
  save: [];
}>();
</script>

<template>
  <NModal
    :show="form.visible"
    preset="dialog"
    :title="form.id ? '编辑空间' : '新建空间'"
    @update:show="val => (form.visible = val)"
  >
    <NForm label-placement="left" :label-width="76" size="small" class="pt-2">
      <NFormItem label="空间名称"><NInput v-model:value="form.name" /></NFormItem>
      <NFormItem label="描述"><NInput v-model:value="form.description" /></NFormItem>
      <NFormItem label="归属部门"><NSelect v-model:value="form.departmentId" :options="deptOptions" /></NFormItem>
      <NFormItem label="排序"><NInputNumber v-model:value="form.sortOrder" :min="0" class="w-full" /></NFormItem>
    </NForm>
    <template #action>
      <NButton size="small" @click="form.visible = false">取消</NButton>
      <NButton size="small" type="primary" @click="emit('save')">保存</NButton>
    </template>
  </NModal>
</template>
