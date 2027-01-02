<template>
  <div v-if="enabled" class="zan-grid-pagination">
    <span class="zan-grid-page-total">共 {{ totalRows }} 条</span>
    <div class="zan-grid-page-controls" aria-label="分页">
      <button type="button" :disabled="currentPage <= 1" @click="$emit('update:currentPage', currentPage - 1)">上一页</button>
      <div class="zan-grid-page-list">
        <template v-for="(item, index) in pageItems" :key="`${item}-${index}`">
          <span v-if="item === 'ellipsis'" class="zan-grid-page-ellipsis">…</span>
          <button
            v-else
            type="button"
            class="zan-grid-page-number"
            :class="{ 'is-active': item === currentPage }"
            :aria-current="item === currentPage ? 'page' : undefined"
            @click="$emit('update:currentPage', item)"
          >
            {{ item }}
          </button>
        </template>
      </div>
      <label class="zan-grid-page-current">
        <span>跳至</span>
        <input
          class="zan-grid-page-input"
          type="number"
          min="1"
          :max="totalPages"
          :value="currentPage"
          @change="$emit('update:currentPage', ($event.target as HTMLInputElement).value)"
          @keydown.enter.prevent="$emit('update:currentPage', ($event.target as HTMLInputElement).value)"
        >
        <span>页</span>
      </label>
      <button type="button" :disabled="currentPage >= totalPages" @click="$emit('update:currentPage', currentPage + 1)">下一页</button>
    </div>
    <label class="zan-grid-page-size">
      <span>每页</span>
      <select :value="pageSize" @change="$emit('update:pageSize', ($event.target as HTMLSelectElement).value)">
        <option
          v-for="option in pageSizeOptions"
          :key="option"
          :value="option"
        >
          {{ option }}
        </option>
      </select>
    </label>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  enabled: boolean
  totalRows: number
  currentPage: number
  totalPages: number
  pageItems: Array<number | 'ellipsis'>
  pageSize: number
  pageSizeOptions: number[]
}>()

defineEmits<{
  (e: 'update:currentPage', value: string | number): void
  (e: 'update:pageSize', value: string | number): void
}>()
</script>

<style scoped>
.zan-grid-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 6px 10px;
  border-top: 1px solid var(--zan-grid-header-divider, #e5e7eb);
  background: var(--zan-grid-toolbar-bg);
  font-size: 12px;
  color: var(--zan-grid-secondary-text-color, #475569);
}

.zan-grid-page-total {
  white-space: nowrap;
}

.zan-grid-page-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.zan-grid-page-list {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.zan-grid-page-ellipsis {
  padding: 0 4px;
  color: var(--zan-grid-secondary-text-color, #64748b);
}

.zan-grid-page-current,
.zan-grid-page-size {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.zan-grid-page-input,
.zan-grid-page-size select {
  height: 24px;
  border: 1px solid var(--zan-grid-control-border, #d1d5db);
  background: var(--zan-grid-control-bg, #ffffff);
  color: var(--zan-grid-control-text, #111827);
  border-radius: 4px;
  padding: 0 6px;
  font-size: 12px;
  line-height: 22px;
  box-sizing: border-box;
}

.zan-grid-page-input {
  width: 48px;
  text-align: center;
}

.zan-grid-pagination button {
  height: 24px;
  min-width: 26px;
  border: 1px solid var(--zan-grid-control-border, #d1d5db);
  background: var(--zan-grid-control-bg, #ffffff);
  border-radius: 4px;
  padding: 0 8px;
  font-size: 12px;
  line-height: 22px;
  cursor: pointer;
  color: var(--zan-grid-control-text, #111827);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.zan-grid-pagination button.zan-grid-page-number {
  padding: 0 6px;
}

.zan-grid-pagination button.zan-grid-page-number.is-active {
  border-color: var(--zan-grid-accent-color, var(--zan-grid-accent, #2563eb));
  background: var(--zan-grid-accent-color, var(--zan-grid-accent, #2563eb));
  color: var(--zan-on-primary, #ffffff);
  font-weight: 600;
}

.zan-grid-pagination button:disabled {
  color: var(--zan-grid-disabled-text-color, #9ca3af);
  cursor: not-allowed;
}
</style>
