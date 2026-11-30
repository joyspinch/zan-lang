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
  justify-content: center;
  gap: 10px;
  padding: 8px;
  border-top: 1px solid var(--zan-grid-header-divider, #e5e7eb);
  background: var(--zan-grid-toolbar-bg);
}

.zan-grid-pagination button {
  border: 1px solid var(--zan-grid-control-border);
  background: var(--zan-grid-control-bg);
  border-radius: 4px;
  padding: 4px 8px;
  font-size: 12px;
  cursor: pointer;
  color: var(--zan-grid-control-text);
}

.zan-grid-pagination button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
