<script setup lang="ts">
import { NButton, NCheckbox, NForm, NFormItem, NInput, NInputNumber, NModal, NSelect, NSpace, NSwitch } from 'naive-ui';
import { type ColModalState, FILTER_OP_OPTIONS, KIND_OPTIONS, WIDGET_OPTIONS } from './coder-types';

defineOptions({ name: 'CoderColumnModal' });

defineProps<{
  form: ColModalState;
}>();

const emit = defineEmits<{
  save: [];
}>();
</script>

<template>
  <NModal
    :show="form.visible"
    preset="dialog"
    :title="form.id ? '编辑字段详情' : '新增字段'"
    style="width: 540px"
    @update:show="val => (form.visible = val)"
  >
    <NForm label-placement="left" :label-width="90" size="small" class="pt-2">
      <NFormItem label="字段名"><NInput v-model:value="form.name" placeholder="小写下划线，如 order_no" /></NFormItem>
      <NFormItem label="中文标签"><NInput v-model:value="form.label" placeholder="如 订单号" /></NFormItem>
      <NFormItem label="存储类型"><NSelect v-model:value="form.kind" :options="KIND_OPTIONS" /></NFormItem>
      <NFormItem label="字段长度">
        <NInputNumber v-model:value="form.size" :min="0" :max="4000" class="w-full" />
      </NFormItem>
      <NFormItem label="表单控件"><NSelect v-model:value="form.widget" :options="WIDGET_OPTIONS" /></NFormItem>
      <NFormItem label="筛选算子"><NSelect v-model:value="form.filterOp" :options="FILTER_OP_OPTIONS" /></NFormItem>
      <NFormItem label="字典类型"><NInput v-model:value="form.dictType" placeholder="可选，如 order_status" /></NFormItem>
      <NFormItem label="关联表"><NInput v-model:value="form.relTable" placeholder="可选，如 biz_customer" /></NFormItem>
      <NFormItem label="默认值"><NInput v-model:value="form.defValue" /></NFormItem>
      <NFormItem label="行为开关">
        <NSpace>
          <NCheckbox v-model:checked="form.inList">列表</NCheckbox>
          <NCheckbox v-model:checked="form.inFilter">筛选</NCheckbox>
          <NCheckbox v-model:checked="form.inCreate">新增</NCheckbox>
          <NCheckbox v-model:checked="form.inEdit">编辑</NCheckbox>
          <NCheckbox v-model:checked="form.required">必填</NCheckbox>
          <NSwitch v-model:value="form.nullable" size="small">
            <template #checked>可空</template>
            <template #unchecked>非空</template>
          </NSwitch>
        </NSpace>
      </NFormItem>
    </NForm>
    <template #action>
      <NButton size="small" @click="form.visible = false">取消</NButton>
      <NButton size="small" type="primary" @click="emit('save')">保存</NButton>
    </template>
  </NModal>
</template>
