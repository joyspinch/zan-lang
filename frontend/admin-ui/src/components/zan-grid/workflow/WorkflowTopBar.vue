<script setup lang="ts">
import { ref } from 'vue';
import { NButton, NSelect, NTooltip, type SelectOption } from 'naive-ui';

defineOptions({ name: 'WorkflowTopBar' });

interface Props {
  name: string;
  readOnly?: boolean;
  showPalette?: boolean;
  showInspector?: boolean;
  showScenarioSelect?: boolean;
  activeScenario?: string;
  scenarioOptions?: SelectOption[];
  canUndo?: boolean;
  canRedo?: boolean;
  canGroup?: boolean;
  snapEnabled?: boolean;
  wheelMode?: 'mouse' | 'trackpad';
  saving?: boolean;
  running?: boolean;
  runCacheSize?: number;
}

withDefaults(defineProps<Props>(), {
  readOnly: false,
  showPalette: true,
  showInspector: true,
  showScenarioSelect: true,
  activeScenario: 'ai-video',
  scenarioOptions: () => [],
  canUndo: false,
  canRedo: false,
  canGroup: false,
  snapEnabled: true,
  wheelMode: 'mouse',
  saving: false,
  running: false,
  runCacheSize: 0
});

const emit = defineEmits<{
  'update:name': [value: string];
  'toggle-palette': [];
  'toggle-inspector': [];
  'switch-scenario': [value: string];
  undo: [];
  redo: [];
  'group-selected': [];
  'auto-layout': [];
  'toggle-snap': [];
  'toggle-wheel-mode': [];
  'import-file': [file: File];
  save: [];
  'clear-run-cache': [];
  run: [];
}>();

const fileInputRef = ref<HTMLInputElement | null>(null);

function triggerImportFile() {
  fileInputRef.value?.click();
}

function handleNameInput(ev: Event) {
  emit('update:name', (ev.target as HTMLInputElement).value);
}

function handleFileChange(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) {
    emit('import-file', file);
  }
  input.value = '';
}
</script>

<template>
  <header class="wf-topbar">
    <div class="flex min-w-0 items-center gap-10px">
      <NButton size="small" quaternary @click="emit('toggle-palette')">
        {{ showPalette ? '收起节点库' : '节点库' }}
      </NButton>
      <input
        :value="name"
        class="wf-title-input"
        :readonly="readOnly"
        aria-label="工作流名称"
        @input="handleNameInput"
      />
      <NSelect
        v-if="showScenarioSelect"
        :value="activeScenario"
        :options="scenarioOptions"
        size="small"
        style="width: 176px"
        @update:value="val => emit('switch-scenario', String(val))"
      />
    </div>

    <div class="flex items-center gap-6px">
      <NTooltip trigger="hover">
        <template #trigger>
          <NButton size="small" quaternary :disabled="!canUndo" @click="emit('undo')">撤销</NButton>
        </template>
        Ctrl+Z
      </NTooltip>
      <NTooltip trigger="hover">
        <template #trigger>
          <NButton size="small" quaternary :disabled="!canRedo" @click="emit('redo')">重做</NButton>
        </template>
        Ctrl+Y
      </NTooltip>
      <NButton size="small" quaternary :disabled="readOnly || !canGroup" @click="emit('group-selected')">
        编组
      </NButton>
      <NButton size="small" quaternary :disabled="readOnly" @click="emit('auto-layout')">自动整理</NButton>
      <NButton size="small" :type="snapEnabled ? 'primary' : 'default'" quaternary @click="emit('toggle-snap')">
        {{ snapEnabled ? '网格吸附: 开' : '网格吸附: 关' }}
      </NButton>
      <NButton size="small" quaternary @click="emit('toggle-wheel-mode')">
        {{ wheelMode === 'mouse' ? '滚轮: 缩放' : '触控板: 平移' }}
      </NButton>
      <NButton size="small" quaternary @click="triggerImportFile">导入</NButton>
      <input ref="fileInputRef" type="file" accept=".json,.zanflow.json" class="hidden" @change="handleFileChange" />
      <NButton size="small" :loading="saving" @click="emit('save')">保存 / 导出</NButton>
      <NTooltip v-if="runCacheSize > 0" trigger="hover">
        <template #trigger>
          <NButton size="small" quaternary @click="emit('clear-run-cache')">清缓存({{ runCacheSize }})</NButton>
        </template>
        再次运行时未变动上游节点自动命中缓存跳过
      </NTooltip>
      <NButton size="small" :type="running ? 'error' : 'primary'" @click="emit('run')">
        {{ running ? '停止' : '运行试跑' }}
      </NButton>
      <NButton size="small" quaternary @click="emit('toggle-inspector')">
        {{ showInspector ? '收起属性' : '属性' }}
      </NButton>
    </div>
  </header>
</template>

<style scoped>
.wf-topbar {
  height: 46px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 12px;
  border-bottom: 1px solid rgb(var(--base-text-color) / 0.09);
  background: rgb(var(--container-bg-color));
}

.wf-title-input {
  width: 210px;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 13.5px;
  font-weight: 600;
  background: transparent;
  color: rgb(var(--base-text-color));
  outline: none;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.wf-title-input:hover,
.wf-title-input:focus {
  border-color: rgb(var(--base-text-color) / 0.16);
  background: rgb(var(--base-text-color) / 0.03);
}
</style>
