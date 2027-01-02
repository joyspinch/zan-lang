<script setup lang="ts">
import { computed } from 'vue';
import { NButton, NEmpty, NPopconfirm, NSpin, NTag } from 'naive-ui';
import { useLayerScope } from '../layer-helper';
import SubTableModal from '../modals/SubTableModal.vue';
import CoderPreviewDrawer from '../coder/CoderPreviewDrawer.vue';
import CoderAiDesignModal from '../coder/CoderAiDesignModal.vue';
import CoderColumnGrid from '../coder/CoderColumnGrid.vue';
import CoderTableModal from '../coder/CoderTableModal.vue';
import CoderColumnModal from '../coder/CoderColumnModal.vue';
import { useCoderWorkbench } from '../coder/useCoderWorkbench';

interface Props {
  apiObj: string;
  conf: Record<string, unknown>;
}

const props = defineProps<Props>();
const { openNaiveLayer } = useLayerScope();

const canCreate = computed(() => Boolean(props.conf?.canCreate));
const canUpdate = computed(() => Boolean(props.conf?.canUpdate));
const canDelete = computed(() => Boolean(props.conf?.canDelete));
const aiReady = computed(() => Boolean(props.conf?.aiReady));

const {
  loadingTables,
  loadingCols,
  busy,
  tables,
  activeTable,
  columns,
  tableModal,
  colModal,
  previewDrawer,
  aiModal,
  selectTable,
  openTableModal,
  saveTable,
  deleteTable,
  openColModal,
  saveColumn,
  deleteColumn,
  inlinePatchColumn,
  migrateTable,
  buildCode,
  toggleOwn,
  openPreview,
  runAiDesign,
  applyAiDrafts
} = useCoderWorkbench({
  getApiObj: () => props.apiObj,
  getConf: () => props.conf
});

function openDataScreen() {
  if (!activeTable.value) return;
  const base = String(props.conf?.dataBaseUrl || '/admin/monitor/data');
  openNaiveLayer({
    title: `${activeTable.value.title} (${activeTable.value.tableName}) · 数据管理`,
    component: SubTableModal,
    componentProps: {
      apiObj: base,
      tableName: activeTable.value.title,
      tableParams: { t: activeTable.value.tableName }
    },
    area: ['1120px', '680px'],
    maxmin: true,
    resize: true,
    shade: true,
    shadeClose: false,
    closeBtn: true,
    onErrorContext: { action: 'OpenDataModal', tableName: activeTable.value.tableName }
  });
}
</script>

<template>
  <div class="coder-workbench-page h-full min-h-560px flex gap-3 overflow-hidden p-2">
    <!-- Left: Tables -->
    <div class="w-260px flex shrink-0 flex-col gap-2 border-r border-black/8 pr-2 dark:border-white/10">
      <div class="flex items-center justify-between">
        <span class="text-sm font-semibold">业务表设计</span>
        <NButton v-if="canCreate" size="tiny" type="primary" @click="openTableModal()">新建表</NButton>
      </div>
      <NSpin :show="loadingTables" class="min-h-0 flex-1 overflow-auto">
        <NEmpty v-if="!tables.length" description="暂无业务表设计" size="small" />
        <div v-else class="flex flex-col gap-1.5">
          <div
            v-for="t in tables"
            :key="t.id"
            class="cursor-pointer rounded border p-2.5 text-xs transition-colors"
            :class="
              activeTable?.id === t.id
                ? 'border-primary bg-primary/8'
                : 'border-black/8 hover:border-primary/40 dark:border-white/10'
            "
            @click="selectTable(t)"
          >
            <div class="flex items-center justify-between gap-1">
              <span class="truncate font-semibold">{{ t.title }}</span>
              <NTag size="tiny" :type="t.migrated === 1 ? 'success' : 'default'">
                {{ t.migrated === 1 ? '已同步' : '草稿' }}
              </NTag>
            </div>
            <div class="mt-0.5 truncate font-mono text-[11px] opacity-65">{{ t.tableName }} · {{ t.columns }} 列</div>
            <div class="mt-1.5 flex items-center justify-end gap-1">
              <NButton v-if="canUpdate" size="tiny" quaternary @click.stop="openTableModal(t)">设置</NButton>
              <NPopconfirm v-if="canDelete" @positive-click="deleteTable(t.id)">
                <template #trigger>
                  <NButton size="tiny" quaternary type="error" @click.stop>删</NButton>
                </template>
                仅删除设计记录，保留物理表，确定？
              </NPopconfirm>
            </div>
          </div>
        </div>
      </NSpin>
    </div>

    <!-- Right: Column Designer -->
    <div class="min-w-0 flex flex-1 flex-col gap-3 overflow-auto">
      <CoderColumnGrid
        v-if="activeTable"
        :table="activeTable"
        :columns="columns"
        :loading="loadingCols"
        :busy="busy"
        :can-create="canCreate"
        :can-update="canUpdate"
        :can-delete="canDelete"
        :ai-ready="aiReady"
        @add-column="openColModal()"
        @edit-column="openColModal"
        @delete-column="deleteColumn"
        @inline-patch="inlinePatchColumn"
        @open-ai="aiModal.visible = true"
        @migrate="migrateTable"
        @open-data="openDataScreen"
        @preview="openPreview"
        @build-code="buildCode(0)"
        @toggle-own="toggleOwn"
      />
      <NEmpty v-else class="py-24" description="选择或新建一张业务表开始设计" />
    </div>

    <CoderTableModal :form="tableModal" @save="saveTable" />
    <CoderColumnModal :form="colModal" @save="saveColumn" />

    <CoderPreviewDrawer
      v-model:show="previewDrawer.visible"
      :loading="previewDrawer.loading"
      :exists-note="previewDrawer.existsNote"
      :files="previewDrawer.files"
      :can-update="canUpdate"
      @force-rebuild="buildCode(1)"
    />

    <CoderAiDesignModal
      v-model:show="aiModal.visible"
      v-model:desc="aiModal.desc"
      :generating="aiModal.generating"
      :applying="aiModal.applying"
      :drafts="aiModal.drafts"
      @generate="runAiDesign"
      @apply="applyAiDrafts"
    />
  </div>
</template>
