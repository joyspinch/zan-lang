<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  NAlert,
  NButton,
  NEmpty,
  NInput,
  NModal,
  NSpace,
  NSpin,
  NTabPane,
  NTabs,
  NTag
} from 'naive-ui';
import { ZanNaiveFormRenderer } from '@/components/zan-grid/forms/engine';
import '@/components/zan-grid/forms/engine/styles/index.css';
import { useEventListener } from '@vueuse/core';
import { isTopLayer } from '@/components/layer';
import { handleSaveShortcut } from '../forms/form-interaction';
import { getFormWidgetRegistry } from '../forms/widgets';
import { mapToneTagType, useDynamicFormTabs } from '../forms/useDynamicFormTabs';

interface Props {
  apiObj: string;
  conf: Record<string, unknown>;
}

const props = defineProps<Props>();
const zanFormWidgets = getFormWidgetRegistry();
const rootRef = ref<HTMLElement | null>(null);

const {
  loading,
  submitting,
  activeTab,
  readFailed,
  blocked,
  lastResult,
  promptState,
  title,
  subtitle,
  summaryCards,
  tabs,
  tabModels,
  updateTab,
  fetchLiveData,
  setTabFormRef,
  applyPreset,
  submitTab,
  runExtraAction,
  confirmPromptAction
} = useDynamicFormTabs({
  apiObj: computed(() => props.apiObj),
  conf: computed(() => props.conf)
});

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
  if (!rootRef.value?.offsetParent || promptState.visible || !isTopLayer() || document.querySelector('.n-modal, .n-dialog, .n-drawer')) return;
  const current = tabModels.value.find(tab => tab.key === activeTab.value);
  if (current && !current.hideSubmit) handleSaveShortcut(event, () => submitTab(current));
});
</script>

<template>
  <div ref="rootRef" class="dynamic-form-page h-full w-full overflow-hidden">
    <NSpin :show="loading">
      <div class="h-full w-full flex flex-col gap-16px">
        <div class="zan-page-heading flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-lg font-semibold">{{ title }}</h2>
            <p v-if="subtitle" class="mt-0.5 text-xs opacity-70">{{ subtitle }}</p>
          </div>
          <NSpace v-if="summaryCards.length" :size="8">
            <NTag
              v-for="(item, idx) in summaryCards"
              :key="idx"
              :type="mapToneTagType(item.tone)"
              size="medium"
              round
            >
              <span class="opacity-75">{{ item.label }}：</span>
              <span class="font-medium">{{ item.value }}</span>
            </NTag>
          </NSpace>
        </div>

        <div class="form-page-body">
          <NAlert v-if="readFailed" type="error" title="读取配置失败">
            <NButton :loading="loading" @click="fetchLiveData()">重新加载</NButton>
          </NAlert>
          <NEmpty v-else-if="!tabs.length" description="暂无配置项" />
          <NTabs v-else v-model:value="activeTab" type="line" animated @update:value="lastResult = null">
            <NTabPane v-for="tab in tabModels" :key="tab.key" :name="tab.key" :tab="tab.label"
              :display-directive="conf.submitAllTabs ? 'show' : 'if'">
              <div class="h-full flex flex-col">
                <div class="form-scroll flex flex-col gap-4 pt-2">
                  <NAlert v-if="tab.description" type="info" :show-icon="false">
                    {{ tab.description }}
                  </NAlert>

                  <div v-if="tab.presets?.length" class="flex flex-wrap items-center gap-2 rounded p-2.5 preset-bar">
                    <span class="text-xs font-medium opacity-70">官方预设：</span>
                    <NButton
                      v-for="(preset, pIdx) in tab.presets"
                      :key="pIdx"
                      size="tiny"
                      secondary
                      type="primary"
                      :disabled="blocked"
                      @click="applyPreset(preset)"
                    >
                      {{ preset.label }}
                    </NButton>
                  </div>

                  <ZanNaiveFormRenderer
                    :ref="el => setTabFormRef(tab.key, el as InstanceType<typeof ZanNaiveFormRenderer> | null)"
                    :model-value="tab.values"
                    :schema="tab.schema"
                    :disabled="blocked"
                    validation-locale="zh-CN"
                    :custom-components="zanFormWidgets"
                    :show-actions="false"
                    @update:model-value="updateTab(tab, $event)"
                  />

                  <NAlert
                    v-if="lastResult"
                    :type="lastResult.type"
                    :title="lastResult.title"
                    closable
                    @close="lastResult = null"
                  >
                    <pre v-if="lastResult.detail" class="mt-1 whitespace-pre-wrap text-xs opacity-85">{{ lastResult.detail }}</pre>
                  </NAlert>
                </div>
                <div class="form-actions flex flex-wrap items-center justify-between gap-2">
                  <NSpace>
                    <NButton
                      v-for="(act, aIdx) in tab.actions || []"
                      :key="aIdx"
                      size="small"
                      secondary
                      :type="act.type || 'info'"
                      :disabled="blocked"
                      @click="runExtraAction(act)"
                    >
                      {{ act.label }}
                    </NButton>
                  </NSpace>
                  <div v-if="!tab.hideSubmit" class="ml-auto flex items-center gap-3">
                    <span class="zan-kbd lt-sm:hidden">Ctrl / ⌘ S</span>
                    <NButton type="primary" :loading="submitting" :disabled="blocked" @click="submitTab(tab)">
                      {{ tab.submitLabel || '保存' }}
                    </NButton>
                  </div>
                </div>
              </div>
            </NTabPane>
          </NTabs>
        </div>
      </div>
    </NSpin>

    <NModal
      v-model:show="promptState.visible"
      preset="dialog"
      :title="promptState.action?.label || '操作'"
      :positive-text="'确定'"
      :negative-text="'取消'"
      :loading="promptState.busy"
      :close-on-esc="!promptState.busy"
      :mask-closable="!promptState.busy"
      :closable="!promptState.busy"
      :negative-button-props="{ disabled: promptState.busy }"
      @positive-click="confirmPromptAction"
    >
      <div class="flex flex-col gap-2 py-2">
        <div class="text-xs opacity-75">{{ promptState.action?.promptLabel || '请输入参数' }}</div>
        <NInput
          v-model:value="promptState.value"
          :placeholder="promptState.action?.promptPlaceholder || ''"
          :disabled="promptState.busy"
          @keydown.enter="!$event.isComposing && !$event.repeat && confirmPromptAction()"
        />
      </div>
    </NModal>
  </div>
</template>

<style scoped>
.preset-bar { background: color-mix(in srgb, var(--zan-ink) 4%, var(--zan-surface)); }
.form-actions {
  background: var(--zan-surface);
  padding-block: 12px;
  border-top: 1px solid var(--zan-line);
}
.form-page-body :deep(.n-tabs) { display: flex; flex-direction: column; }
.form-page-body {
  min-height: 0;
  flex: 1;
}
.dynamic-form-page :deep(.n-spin-container),
.dynamic-form-page :deep(.n-spin-content),
.form-page-body :deep(.n-tabs) { height: 100%; }
.form-page-body :deep(.n-tabs-pane-wrapper) { flex: 1; min-height: 0; }
.form-scroll { flex: 1; overflow: auto; padding-inline: 3px 10px; }
@media (max-height: 560px) {
  .dynamic-form-page { overflow: auto; }
  .dynamic-form-page :deep(.n-spin-container) { min-height: 460px; }
}
</style>
