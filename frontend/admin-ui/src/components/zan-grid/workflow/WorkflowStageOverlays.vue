<script setup lang="ts">
import { NButton, NButtonGroup, NInput } from 'naive-ui';
import { PORT_TYPE_META, type WorkflowNodeTemplate } from './core/workflow-types';

export interface QuickAddPopupState {
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  fromNode: string;
  fromPort: string;
  fromType: string;
  keyword: string;
}

export interface ContextMenuState {
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  targetKind: 'stage' | 'node' | 'edge' | 'group';
  targetId: string;
}

export interface MinimapData {
  items: Array<{ id: string; x: number; y: number; w: number; h: number; color: string; selected: boolean }>;
  vpRect: { x: number; y: number; w: number; h: number };
}

defineProps<{
  marqueeVisible: boolean;
  marqueeStyle: Record<string, string | undefined>;
  wireWarning: { screenX: number; screenY: number; text: string } | null;
  quickAddPopup: QuickAddPopupState | null;
  quickAddOptions: Array<{ template: WorkflowNodeTemplate; targetPortId: string }>;
  contextMenu: ContextMenuState | null;
  zoomPercent: string;
  minimapWidth: number;
  minimapHeight: number;
  minimapData: MinimapData;
}>();

const emit = defineEmits<{
  closeQuickAdd: [];
  updateQuickAddKeyword: [value: string];
  quickAddEnter: [];
  createNodeFromQuickAdd: [template: WorkflowNodeTemplate, targetPortId: string];
  closeContextMenu: [];
  duplicateSelected: [];
  copySelection: [];
  groupSelected: [];
  deleteSelected: [stitch: boolean];
  pasteFromClipboard: [];
  autoLayout: [];
  stepZoom: [factor: number];
  resetZoom: [];
  fitToView: [];
  minimapClick: [event: MouseEvent];
}>();
</script>

<template>
  <!-- Shift 框选矩形 -->
  <div v-if="marqueeVisible" class="wf-marquee" :style="marqueeStyle" />

  <!-- 连线不兼容即时提示气泡 -->
  <div
    v-if="wireWarning"
    class="wf-wire-warn"
    :style="{ left: `${wireWarning.screenX}px`, top: `${wireWarning.screenY}px` }"
  >
    {{ wireWarning.text }}
  </div>

  <!-- 拖线落空快捷创建兼容节点菜单 -->
  <div
    v-if="quickAddPopup"
    class="wf-quick-add"
    :style="{ left: `${quickAddPopup.screenX}px`, top: `${quickAddPopup.screenY}px` }"
    @pointerdown.stop
  >
    <div class="mb-6px flex items-center justify-between text-11px font-600 opacity-70">
      <span>
        连接兼容节点 ({{ PORT_TYPE_META[quickAddPopup.fromType as keyof typeof PORT_TYPE_META]?.label || quickAddPopup.fromType }})
      </span>
      <button
        type="button"
        class="cursor-pointer border-0 bg-transparent text-inherit opacity-60 hover:opacity-100"
        @click="emit('closeQuickAdd')"
      >
        ✕
      </button>
    </div>
    <NInput
      :value="quickAddPopup.keyword"
      size="tiny"
      placeholder="筛选兼容节点，回车创建..."
      autofocus
      @update:value="emit('updateQuickAddKeyword', $event)"
      @keydown.enter.prevent="emit('quickAddEnter')"
    />
    <div class="mt-6px max-h-180px overflow-y-auto">
      <button
        v-for="opt in quickAddOptions"
        :key="opt.template.type"
        type="button"
        class="wf-quick-item"
        @click="emit('createNodeFromQuickAdd', opt.template, opt.targetPortId)"
      >
        <span class="wf-palette-dot" :style="{ backgroundColor: opt.template.color || 'rgb(var(--primary-color))' }" />
        <span class="truncate text-12px font-500">{{ opt.template.title }}</span>
      </button>
      <div v-if="quickAddOptions.length === 0" class="py-8px text-center text-11.5px opacity-55">
        无匹配兼容节点
      </div>
    </div>
  </div>

  <!-- 右键上下文菜单 -->
  <div
    v-if="contextMenu"
    class="wf-ctx-menu"
    :style="{ left: `${contextMenu.screenX}px`, top: `${contextMenu.screenY}px` }"
    @pointerdown.stop
  >
    <template v-if="contextMenu.targetKind === 'node'">
      <button type="button" class="wf-ctx-item" @click="emit('duplicateSelected'); emit('closeContextMenu')">
        复制节点 (Ctrl+D)
      </button>
      <button type="button" class="wf-ctx-item" @click="emit('copySelection'); emit('closeContextMenu')">
        跨端复制 (Ctrl+C)
      </button>
      <button type="button" class="wf-ctx-item" @click="emit('groupSelected')">
        编组选中节点 (Ctrl+G)
      </button>
      <button type="button" class="wf-ctx-item" @click="emit('deleteSelected', true)">
        缝合删除 (Shift+Del)
      </button>
      <button type="button" class="wf-ctx-item is-danger" @click="emit('deleteSelected', false)">
        删除节点 (Del)
      </button>
    </template>
    <template v-else-if="contextMenu.targetKind === 'edge'">
      <button type="button" class="wf-ctx-item is-danger" @click="emit('deleteSelected', false)">
        断开连线 (Del)
      </button>
    </template>
    <template v-else-if="contextMenu.targetKind === 'group'">
      <button type="button" class="wf-ctx-item is-danger" @click="emit('deleteSelected', false)">
        解散分组 (Del)
      </button>
    </template>
    <template v-else>
      <button type="button" class="wf-ctx-item" @click="emit('pasteFromClipboard'); emit('closeContextMenu')">
        粘贴节点 (Ctrl+V)
      </button>
      <button type="button" class="wf-ctx-item" @click="emit('autoLayout'); emit('closeContextMenu')">
        一键拓扑整理
      </button>
      <button type="button" class="wf-ctx-item" @click="emit('fitToView'); emit('closeContextMenu')">
        适配视口 (F)
      </button>
    </template>
  </div>

  <!-- 左下角视口缩放 HUD -->
  <div class="wf-hud" @pointerdown.stop>
    <NButtonGroup size="tiny">
      <NButton @click="emit('stepZoom', 1 / 1.15)">−</NButton>
      <NButton class="tabular-nums" @click="emit('resetZoom')">{{ zoomPercent }}</NButton>
      <NButton @click="emit('stepZoom', 1.15)">+</NButton>
      <NButton @click="emit('fitToView')">适应</NButton>
    </NButtonGroup>
    <span class="text-11px opacity-55 lt-md:hidden">Alt+划断边 · 拖线落空建节点 · Shift+Del 缝合删 · Ctrl+G 编组</span>
  </div>

  <!-- 右下角交互式小地图 -->
  <div class="wf-minimap" title="点击跳转视口" @pointerdown.stop @click="emit('minimapClick', $event)">
    <svg :width="minimapWidth" :height="minimapHeight">
      <rect
        v-for="item in minimapData.items"
        :key="item.id"
        :x="item.x"
        :y="item.y"
        :width="item.w"
        :height="item.h"
        rx="2"
        :fill="item.selected ? 'rgb(var(--primary-color))' : item.color"
        :opacity="item.selected ? 0.95 : 0.45"
      />
      <rect
        :x="minimapData.vpRect.x"
        :y="minimapData.vpRect.y"
        :width="minimapData.vpRect.w"
        :height="minimapData.vpRect.h"
        rx="2"
        fill="rgb(var(--primary-color) / 0.08)"
        stroke="rgb(var(--primary-color))"
        stroke-width="1"
      />
    </svg>
  </div>
</template>

<style scoped>
.wf-palette-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex-shrink: 0;
}

.wf-marquee {
  position: absolute;
  border: 1px solid rgb(var(--primary-color));
  background: rgb(var(--primary-color) / 0.1);
  border-radius: 4px;
  pointer-events: none;
}

.wf-hud {
  position: absolute;
  left: 12px;
  bottom: 12px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 8px;
  border-radius: 8px;
  border: 1px solid rgb(var(--base-text-color) / 0.1);
  background: color-mix(in srgb, rgb(var(--container-bg-color)) 92%, transparent);
  backdrop-filter: blur(8px);
}

.wf-minimap {
  position: absolute;
  right: 12px;
  bottom: 12px;
  padding: 4px;
  border-radius: 8px;
  border: 1px solid rgb(var(--base-text-color) / 0.12);
  background: color-mix(in srgb, rgb(var(--container-bg-color)) 90%, transparent);
  backdrop-filter: blur(8px);
  cursor: pointer;
}

.wf-wire-warn {
  position: absolute;
  z-index: 30;
  pointer-events: none;
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 11.5px;
  color: #fff;
  background: #dc2626;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
}

.wf-quick-add,
.wf-ctx-menu {
  position: absolute;
  z-index: 35;
  width: 218px;
  padding: 8px;
  border-radius: 9px;
  border: 1px solid rgb(var(--base-text-color) / 0.14);
  background: rgb(var(--container-bg-color));
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.18);
}

.wf-ctx-menu {
  width: 184px;
  padding: 5px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.wf-quick-item,
.wf-ctx-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.wf-quick-item:hover,
.wf-ctx-item:hover {
  background: rgb(var(--primary-color) / 0.1);
}

.wf-ctx-item.is-danger {
  color: #dc2626;
}
</style>
