<template>
  <span class="status-pill" data-testid="status-pill" :class="statusClass">{{ label }}</span>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  value: string
}>()

const normalizedStatus = computed(() => {
  const statusValue = String(props.value || '').trim().toLowerCase()
  if (statusValue === 'active' || statusValue === '启用') {
    return 'active'
  }
  if (statusValue === 'paused' || statusValue === '暂停') {
    return 'paused'
  }
  if (statusValue === 'blocked' || statusValue === '禁用') {
    return 'blocked'
  }
  return 'unknown'
})

const label = computed(() => {
  if (normalizedStatus.value === 'active') {
    return '启用'
  }
  if (normalizedStatus.value === 'paused') {
    return '暂停'
  }
  if (normalizedStatus.value === 'blocked') {
    return '禁用'
  }
  return '未知'
})

const statusClass = computed(() => {
  if (normalizedStatus.value === 'active') {
    return 'is-active'
  }
  if (normalizedStatus.value === 'paused') {
    return 'is-paused'
  }
  if (normalizedStatus.value === 'blocked') {
    return 'is-blocked'
  }
  return 'is-unknown'
})
</script>

<style scoped>
.status-pill {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  justify-content: center;
  min-height: 24px;
  padding: 0 8px;
  font-size: 11px;
  line-height: 1;
  font-weight: 600;
  white-space: nowrap;
}

.is-active {
  color: #065f46;
  background: #d1fae5;
}

.is-paused {
  color: #92400e;
  background: #fef3c7;
}

.is-blocked {
  color: #991b1b;
  background: #fee2e2;
}

.is-unknown {
  color: #374151;
  background: #e5e7eb;
}
</style>
