<script setup lang="ts">
import { computed } from 'vue';
import { useTabStore } from '@/store/modules/tab';
import { useTaskStore } from '@/store/modules/task';

const tabs = useTabStore();
const tasks = useTaskStore();
const running = computed(() => tasks.backgroundTasks.filter(task => task.status === 'running' || task.status === 'pending'));
const failed = computed(() => tasks.backgroundTasks.filter(task => task.status === 'error'));
</script>

<template>
  <section v-if="tabs.resumeTabs.length || running.length || failed.length || tasks.minimizedLayers.length" class="resume-work">
    <h3>继续工作</h3>
    <button v-if="failed.length" class="failed" type="button" @click="tasks.drawerVisible = true">
      <icon-lucide-circle-alert /> {{ failed.length }} 项任务失败
    </button>
    <button v-if="running.length" type="button" @click="tasks.drawerVisible = true">
      <icon-lucide-list-checks /> {{ running.length }} 项任务处理中
    </button>
    <button v-for="item in tasks.minimizedLayers" :key="item.id" type="button" @click="tasks.restoreMinimizedLayer(item.id)">
      <icon-lucide-panels-top-left /> <span class="truncate">{{ item.name }}</span>
    </button>
    <RouterLink v-for="tab in tabs.resumeTabs" :key="tab.id" :to="tab.fullPath">
      <SvgIcon :icon="tab.icon" :local-icon="tab.localIcon" />
      <span class="truncate">{{ tab.newLabel || tab.label }}</span>
    </RouterLink>
  </section>
</template>

<style scoped>
.resume-work { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
h3 { font-size: 14px; font-weight: 600; margin: 0 8px 0 0; }
a, button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: min(240px, 100%);
  padding: 6px 10px;
  border-radius: 6px;
  color: var(--zan-accent);
  background: var(--zan-active);
  font-size: 13px;
}
.failed { color: rgb(var(--error-color)); background: rgb(var(--error-color) / 10%); }
a:hover, button:hover { box-shadow: inset 0 0 0 1px currentColor; }
</style>
