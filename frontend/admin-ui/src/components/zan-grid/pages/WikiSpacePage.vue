<script setup lang="ts">
import { NButton, NEmpty, NInput, NPopconfirm, NSpin, NTag } from 'naive-ui';
import WikiRevisionDrawer from '../wiki/WikiRevisionDrawer.vue';
import WikiDocPane from '../wiki/WikiDocPane.vue';
import WikiSpaceModal from '../wiki/WikiSpaceModal.vue';
import { useWikiSpace, type WikiSpaceProps } from '../wiki/useWikiSpace';

const props = defineProps<WikiSpaceProps>();

const {
  loadingSpaces,
  loadingDocs,
  loadingDoc,
  saving,
  aiWorking,
  spaces,
  activeSpaceId,
  keyword,
  docs,
  currentDoc,
  editMode,
  docForm,
  spaceModal,
  historyDrawer,
  canCreate,
  canUpdate,
  canDelete,
  aiReady,
  deptOptions,
  loadDocs,
  selectSpace,
  openDoc,
  startNewDoc,
  startEditDoc,
  saveDoc,
  deleteDoc,
  runAiOrganize,
  openHistory,
  viewRevision,
  rollbackRevision,
  openSpaceModal,
  saveSpace,
  deleteSpace
} = useWikiSpace(props);
</script>

<template>
  <div class="wiki-space-page h-full min-h-560px flex gap-3 overflow-hidden p-2">
    <!-- Left: Spaces -->
    <div class="w-220px flex shrink-0 flex-col gap-2 border-r border-black/8 pr-2 dark:border-white/10">
      <div class="flex items-center justify-between">
        <span class="text-sm font-semibold">知识空间</span>
        <NButton v-if="canCreate" size="tiny" type="primary" @click="openSpaceModal()">新建</NButton>
      </div>
      <NSpin :show="loadingSpaces" class="min-h-0 flex-1 overflow-auto">
        <NEmpty v-if="!spaces.length" description="暂无空间" size="small" />
        <div v-else class="flex flex-col gap-1">
          <div
            v-for="sp in spaces"
            :key="sp.id"
            role="button"
            tabindex="0"
            :aria-current="activeSpaceId === sp.id ? 'true' : undefined"
            class="group flex cursor-pointer items-center justify-between rounded px-2.5 py-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary"
            :class="activeSpaceId === sp.id ? 'bg-primary/12 text-primary font-medium' : 'hover:bg-black/4 dark:hover:bg-white/6'"
            @click="selectSpace(sp.id)"
            @keydown.enter.self="selectSpace(sp.id)"
            @keydown.space.self.prevent="selectSpace(sp.id)"
          >
            <div class="min-w-0 flex-1 truncate">
              <div>{{ sp.name }}</div>
              <div v-if="sp.description" class="truncate text-[11px] opacity-60">{{ sp.description }}</div>
            </div>
            <div class="ml-1 flex items-center gap-1">
              <NTag size="tiny" round>{{ sp.count }}</NTag>
              <NButton v-if="canUpdate" size="tiny" quaternary @click.stop="openSpaceModal(sp)">改</NButton>
              <NPopconfirm v-if="canDelete" @positive-click="deleteSpace(sp.id)">
                <template #trigger>
                  <NButton size="tiny" quaternary type="error" @click.stop>删</NButton>
                </template>
                确定删除空间「{{ sp.name }}」？
              </NPopconfirm>
            </div>
          </div>
        </div>
      </NSpin>
    </div>

    <!-- Middle: Document List -->
    <div class="w-280px flex shrink-0 flex-col gap-2 border-r border-black/8 pr-2 dark:border-white/10">
      <div class="flex items-center gap-1.5">
        <NInput v-model:value="keyword" size="small" clearable placeholder="搜索文档..." @keyup.enter="loadDocs" />
        <NButton v-if="canCreate" size="small" type="primary" @click="startNewDoc">新建</NButton>
      </div>
      <NSpin :show="loadingDocs" class="min-h-0 flex-1 overflow-auto">
        <NEmpty v-if="!docs.length" description="该空间下暂无文档" size="small" />
        <div v-else class="flex flex-col gap-1.5">
          <button
            v-for="doc in docs"
            :key="doc.id"
            type="button"
            :aria-current="currentDoc?.id === doc.id ? 'true' : undefined"
            class="w-full cursor-pointer rounded border bg-transparent p-2.5 text-left text-xs text-inherit transition-colors focus-visible:outline-2 focus-visible:outline-primary"
            :class="currentDoc?.id === doc.id ? 'border-primary bg-primary/6' : 'border-black/8 hover:border-primary/40 dark:border-white/10'"
            @click="openDoc(doc.id)"
          >
            <div class="font-medium">{{ doc.title }}</div>
            <div v-if="doc.summary" class="mt-1 line-clamp-2 text-[11px] opacity-65">{{ doc.summary }}</div>
            <div class="mt-1.5 flex items-center justify-between text-[11px] opacity-55">
              <span>r{{ doc.rev }} · {{ doc.updatedBy || '—' }}</span>
              <span>{{ doc.updatedAt }}</span>
            </div>
          </button>
        </div>
      </NSpin>
    </div>

    <!-- Right: Reader / Editor -->
    <WikiDocPane
      :loading="loadingDoc"
      :edit-mode="editMode"
      :saving="saving"
      :ai-working="aiWorking"
      :ai-ready="aiReady"
      :can-update="canUpdate"
      :can-delete="canDelete"
      :doc-form="docForm"
      :current-doc="currentDoc"
      @cancel-edit="editMode = false"
      @save-doc="saveDoc"
      @open-history="openHistory"
      @ai-organize="runAiOrganize"
      @start-edit="startEditDoc"
      @delete-doc="deleteDoc"
    />

    <WikiSpaceModal :form="spaceModal" :dept-options="deptOptions" @save="saveSpace" />

    <WikiRevisionDrawer
      v-model:show="historyDrawer.visible"
      :loading="historyDrawer.loading"
      :revisions="historyDrawer.revisions"
      :preview-rev="historyDrawer.previewRev"
      :can-rollback="historyDrawer.canRollback"
      @close-preview="historyDrawer.previewRev = null"
      @view="viewRevision"
      @rollback="rollbackRevision"
    />
  </div>
</template>
