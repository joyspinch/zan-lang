<template>
  <select
    class="status-editor"
    :value="String(value || '')"
    @mousedown.stop
    @change="commit(($event.target as HTMLSelectElement).value)"
    @blur="commit(($event.target as HTMLSelectElement).value)"
    @keydown.esc.prevent="cancel()"
  >
    <option v-for="item in options" :key="item" :value="item">{{ item }}</option>
  </select>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  value: string
  options?: string[]
  commit: (value: string) => void
  cancel: () => void
}>(), {
  options: () => ['启用', '暂停', '禁用']
})

const { value, options, commit, cancel } = props
</script>

<style scoped>
.status-editor {
  width: 100%;
  border: 1px solid #93c5fd;
  border-radius: 4px;
  padding: 2px 4px;
  font-size: 12px;
}
</style>
