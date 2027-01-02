<script setup lang="ts">
import { computed, ref } from 'vue';
import SvgIcon from '@/components/custom/svg-icon.vue';
import ZanSimpleGrid from '../pages/ZanSimpleGrid.vue';
import type { SimpleGridColumn } from '../protocol/types';

interface Props {
  innerKey?: string;
  innerName?: string;
  title?: string;
  keyValue?: string;
  dataList?: Array<Record<string, unknown>>;
}

const props = withDefaults(defineProps<Props>(), {
  dataList: () => [],
  innerKey: '',
  innerName: '',
  title: '',
  keyValue: ''
});

const showAll = ref(false);

const displayKey = computed(() => {
  const preferredKey = props.innerKey || props.keyValue;
  const firstItem = props.dataList[0];

  if (!firstItem) return preferredKey || 'id';
  if (preferredKey && firstItem[preferredKey] !== undefined) return preferredKey;

  const commonKeys = ['RoleName', 'DictName', 'Name', 'name', 'Title', 'title', 'ID', 'id'];
  const fallbackKey = commonKeys.find(key => firstItem[key] !== undefined);

  return fallbackKey || Object.keys(firstItem)[0] || 'id';
});

const displayTitle = computed(() => props.innerName || displayKey.value || '数据');

const previewText = computed(() => {
  const firstItem = props.dataList[0];
  if (!firstItem) return '';

  return firstItem[displayKey.value] || firstItem.Name || firstItem.name || firstItem.ID || firstItem.id || '未知';
});

const columns = computed<SimpleGridColumn[]>(() => [
  {
    title: displayTitle.value,
    key: displayKey.value,
    width: 220
  }
]);
</script>

<template>
  <div v-if="dataList.length > 0" class="data-alert-float">
    <div class="custom-alert">
      <div class="alert-content">
        已选择{{ title }}({{ dataList.length }}条)：
        <span v-if="!showAll">{{ previewText }}</span>
      </div>
      <div v-if="dataList.length > 1" class="toggle-btn" @click="showAll = !showAll">
        <span class="toggle-text">
          <SvgIcon
            :icon="showAll ? 'material-symbols:keyboard-arrow-up' : 'material-symbols:keyboard-arrow-down'"
            :size="14"
          />
          {{ showAll ? '收起' : '全部' }}
        </span>
      </div>
      <ZanSimpleGrid v-if="showAll" :columns="columns" :rows="dataList" :height="200" :row-height="30" />
    </div>
  </div>
  <div v-if="dataList.length > 0" class="spacer">&nbsp;</div>
</template>

<style scoped>
.data-alert-float {
  width: 100%;
  position: absolute;
  left: 0;
  top: 0;
  right: 0;
  z-index: 100;
  background-color: rgb(var(--container-bg-color));
}

.custom-alert {
  position: relative;
  width: 100%;
  padding: 5px;
  color: rgb(var(--base-text-color));
}

.alert-content {
  width: calc(100% - 65px);
  overflow: hidden;
  height: 25px;
}

.toggle-btn {
  position: absolute;
  right: 5px;
  top: 5px;
  width: 60px;
  text-align: right;
  cursor: pointer;
  user-select: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: 25px;
  color: rgb(var(--primary-color));
}

.toggle-text {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0 5px;
  font-size: 13px;
  white-space: nowrap;
}

.toggle-btn:hover {
  opacity: 0.8;
}

.spacer {
  height: 25px;
  display: block;
}
</style>
