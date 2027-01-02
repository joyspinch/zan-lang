<script setup lang="ts">
import { defineAsyncComponent } from 'vue';

interface Props {
  apiObj: string;
  tableName?: string;
  tableParams?: Record<string, unknown>;
}

withDefaults(defineProps<Props>(), {
  tableName: '',
  tableParams: () => ({})
});

const AsyncZanTable = defineAsyncComponent(() => import('../ZanTable.vue'));
</script>

<template>
  <div class="zan-subtable-modal-body">
    <AsyncZanTable
      :api-obj="apiObj"
      :table-name="tableName"
      :table-params="tableParams"
      :embedded="true"
    />
  </div>
</template>

<style scoped>
.zan-subtable-modal-body {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 560px;
  padding: 12px 14px;
  box-sizing: border-box;
  overflow: hidden;
}
</style>
