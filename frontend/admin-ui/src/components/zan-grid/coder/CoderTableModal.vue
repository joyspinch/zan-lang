<script setup lang="ts">
import { NButton, NCheckbox, NForm, NFormItem, NInput, NInputNumber, NModal, NSpace } from 'naive-ui';
import type { TableModalState } from './coder-types';

defineOptions({ name: 'CoderTableModal' });

defineProps<{
  form: TableModalState;
}>();

const emit = defineEmits<{
  save: [];
}>();
</script>

<template>
  <NModal
    :show="form.visible"
    preset="dialog"
    :title="form.id ? '编辑表信息' : '新建业务表'"
    style="width: 520px"
    @update:show="val => (form.visible = val)"
  >
    <NForm label-placement="left" :label-width="90" size="small" class="pt-2">
      <NFormItem label="物理表名"><NInput v-model:value="form.tableName" placeholder="如 biz_orders" /></NFormItem>
      <NFormItem label="中文名称"><NInput v-model:value="form.title" placeholder="如 订单管理" /></NFormItem>
      <NFormItem label="实体类名"><NInput v-model:value="form.entityName" placeholder="留空自动 Pascal 化" /></NFormItem>
      <NFormItem label="路由分区"><NInput v-model:value="form.section" placeholder="如 content" /></NFormItem>
      <NFormItem label="每页条数">
        <NInputNumber v-model:value="form.pageSize" :min="5" :max="200" class="w-full" />
      </NFormItem>
      <NFormItem label="开放能力">
        <NSpace>
          <NCheckbox v-model:checked="form.hasCreate">新增</NCheckbox>
          <NCheckbox v-model:checked="form.hasEdit">编辑</NCheckbox>
          <NCheckbox v-model:checked="form.hasDelete">删除</NCheckbox>
          <NCheckbox v-model:checked="form.exportEnabled">导出</NCheckbox>
          <NCheckbox v-model:checked="form.apiEnabled">开放 API</NCheckbox>
          <NCheckbox v-model:checked="form.menuEnabled">显示菜单</NCheckbox>
        </NSpace>
      </NFormItem>
    </NForm>
    <template #action>
      <NButton size="small" @click="form.visible = false">取消</NButton>
      <NButton size="small" type="primary" @click="emit('save')">保存</NButton>
    </template>
  </NModal>
</template>
