<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import {
  NButton,
  NCard,
  NEmpty,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NModal,
  NPopconfirm,
  NSelect,
  NSpace,
  NSpin,
  NTag,
  useMessage
} from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { sanitizeHtml } from '@/utils/sanitize-html';
import WikiRevisionDrawer from './wiki/WikiRevisionDrawer.vue';

interface WikiSpace {
  id: number;
  name: string;
  description: string;
  icon: string;
  departmentId: number;
  sortOrder: number;
  status: number;
  count: number;
}

interface WikiDocSummary {
  id: number;
  spaceId: number;
  title: string;
  summary: string;
  tags: string;
  rev: number;
  views: number;
  status: number;
  updatedBy: string;
  updatedAt: string;
}

interface WikiDocDetail extends WikiDocSummary {
  spaceName: string;
  body: string;
  bodyHtml: string;
  tagList: string[];
  minutes: number;
}

interface Props {
  apiObj: string;
  conf: Record<string, any>;
}

const props = defineProps<Props>();
const message = useMessage();

const loadingSpaces = ref(false);
const loadingDocs = ref(false);
const loadingDoc = ref(false);
const saving = ref(false);
const aiWorking = ref(false);

const spaces = ref<WikiSpace[]>([]);
const activeSpaceId = ref<number>(0);
const keyword = ref('');
const docs = ref<WikiDocSummary[]>([]);
const currentDoc = ref<WikiDocDetail | null>(null);
const editMode = ref(false);

const docForm = reactive({
  id: 0,
  spaceId: 0,
  title: '',
  tags: '',
  body: '',
  note: '',
  status: 1
});

const spaceModal = reactive({
  visible: false,
  id: 0,
  name: '',
  description: '',
  icon: 'mdi:folder-outline',
  departmentId: 0,
  sortOrder: 1,
  status: 1
});

const historyDrawer = reactive({
  visible: false,
  loading: false,
  revisions: [] as Array<Record<string, any>>,
  canRollback: false,
  previewRev: null as Record<string, any> | null
});

const canCreate = computed(() => Boolean(props.conf?.canCreate));
const canUpdate = computed(() => Boolean(props.conf?.canUpdate));
const canDelete = computed(() => Boolean(props.conf?.canDelete));
const aiReady = computed(() => Boolean(props.conf?.aiReady));
const deptOptions = computed(() => {
  const list = Array.isArray(props.conf?.departments) ? props.conf.departments : [];
  return [{ label: '通用空间', value: 0 }, ...list.map((d: any) => ({ label: d.name, value: Number(d.id) }))];
});

function apiUrl(key: string, fallback: string) {
  return resolveCrudActionUrl(props.apiObj, String(props.conf?.[key] || fallback));
}

async function loadSpaces() {
  loadingSpaces.value = true;
  try {
    const { data, error } = await request({ url: apiUrl('spacesUrl', 'spaces'), method: 'POST', data: {} });
    if (!error && Array.isArray(data)) {
      spaces.value = data;
      if (!activeSpaceId.value && spaces.value.length > 0) {
        activeSpaceId.value = spaces.value[0].id;
      }
      await loadDocs();
    }
  } finally {
    loadingSpaces.value = false;
  }
}

async function loadDocs() {
  if (!activeSpaceId.value) {
    docs.value = [];
    return;
  }
  loadingDocs.value = true;
  try {
    const { data, error } = await request({
      url: apiUrl('docsUrl', 'docs'),
      method: 'POST',
      data: { spaceId: activeSpaceId.value, kw: keyword.value.trim() }
    });
    if (!error && Array.isArray(data)) {
      docs.value = data;
    }
  } finally {
    loadingDocs.value = false;
  }
}

async function selectSpace(id: number) {
  activeSpaceId.value = id;
  editMode.value = false;
  currentDoc.value = null;
  await loadDocs();
}

async function openDoc(id: number, incView = 1) {
  loadingDoc.value = true;
  editMode.value = false;
  try {
    const { data, error } = await request({
      url: apiUrl('docUrl', 'doc'),
      method: 'POST',
      data: { id, view: incView }
    });
    if (!error && data && typeof data === 'object') {
      currentDoc.value = data as WikiDocDetail;
    }
  } finally {
    loadingDoc.value = false;
  }
}

function startNewDoc() {
  if (!activeSpaceId.value) {
    message.warning('请先创建并选择一个知识库空间');
    return;
  }
  docForm.id = 0;
  docForm.spaceId = activeSpaceId.value;
  docForm.title = '';
  docForm.tags = '';
  docForm.body = '';
  docForm.note = '';
  docForm.status = 1;
  editMode.value = true;
}

function startEditDoc() {
  if (!currentDoc.value) return;
  docForm.id = currentDoc.value.id;
  docForm.spaceId = currentDoc.value.spaceId;
  docForm.title = currentDoc.value.title;
  docForm.tags = currentDoc.value.tags || '';
  docForm.body = currentDoc.value.body || '';
  docForm.note = '';
  docForm.status = currentDoc.value.status;
  editMode.value = true;
}

async function saveDoc() {
  if (!docForm.title.trim() || !docForm.body.trim()) {
    message.warning('标题和正文不能为空');
    return;
  }
  saving.value = true;
  try {
    const { error, response } = await request({
      url: apiUrl('saveUrl', 'save'),
      method: 'POST',
      data: { ...docForm }
    });
    if (!error) {
      message.success((response?.data as any)?.msg || '文档已保存');
      editMode.value = false;
      await loadSpaces();
      if (docForm.id > 0) await openDoc(docForm.id, 0);
    }
  } finally {
    saving.value = false;
  }
}

async function deleteDoc(id: number) {
  const { error } = await request({
    url: apiUrl('deleteUrl', 'delete'),
    method: 'POST',
    data: { id }
  });
  if (!error) {
    message.success('文档已删除');
    currentDoc.value = null;
    editMode.value = false;
    await loadSpaces();
  }
}

async function runAiOrganize() {
  if (!currentDoc.value) return;
  aiWorking.value = true;
  try {
    const { error, response } = await request({
      url: apiUrl('aiOrganizeUrl', 'aiorganize'),
      method: 'POST',
      data: { id: currentDoc.value.id }
    });
    if (!error) {
      message.success((response?.data as any)?.msg || 'AI 整理完成');
      await openDoc(currentDoc.value.id, 0);
      await loadDocs();
    }
  } finally {
    aiWorking.value = false;
  }
}

async function openHistory() {
  if (!currentDoc.value) return;
  historyDrawer.visible = true;
  historyDrawer.loading = true;
  historyDrawer.previewRev = null;
  try {
    const { data, error } = await request({
      url: apiUrl('historyUrl', 'history'),
      method: 'POST',
      data: { id: currentDoc.value.id }
    });
    if (!error && data && typeof data === 'object') {
      historyDrawer.revisions = Array.isArray((data as any).revisions) ? (data as any).revisions : [];
      historyDrawer.canRollback = Boolean((data as any).canRollback);
    }
  } finally {
    historyDrawer.loading = false;
  }
}

async function viewRevision(rev: number) {
  if (!currentDoc.value) return;
  const { data, error } = await request({
    url: apiUrl('revisionUrl', 'revision'),
    method: 'POST',
    data: { id: currentDoc.value.id, rev }
  });
  if (!error && data && typeof data === 'object') {
    historyDrawer.previewRev = data as Record<string, any>;
  }
}

async function rollbackRevision(rev: number) {
  if (!currentDoc.value) return;
  const { error, response } = await request({
    url: apiUrl('rollbackUrl', 'rollback'),
    method: 'POST',
    data: { id: currentDoc.value.id, rev }
  });
  if (!error) {
    message.success((response?.data as any)?.msg || '已回滚');
    historyDrawer.visible = false;
    await openDoc(currentDoc.value.id, 0);
    await loadDocs();
  }
}

function openSpaceModal(space?: WikiSpace) {
  spaceModal.id = space?.id || 0;
  spaceModal.name = space?.name || '';
  spaceModal.description = space?.description || '';
  spaceModal.icon = space?.icon || 'mdi:folder-outline';
  spaceModal.departmentId = space?.departmentId || 0;
  spaceModal.sortOrder = space?.sortOrder || 1;
  spaceModal.status = space?.status ?? 1;
  spaceModal.visible = true;
}

async function saveSpace() {
  if (!spaceModal.name.trim()) {
    message.warning('空间名称不能为空');
    return;
  }
  const { error } = await request({
    url: apiUrl('spaceSaveUrl', 'spacesave'),
    method: 'POST',
    data: { ...spaceModal }
  });
  if (!error) {
    message.success('空间已保存');
    spaceModal.visible = false;
    await loadSpaces();
  }
}

async function deleteSpace(id: number) {
  const { error } = await request({
    url: apiUrl('spaceDeleteUrl', 'spacedelete'),
    method: 'POST',
    data: { id }
  });
  if (!error) {
    message.success('空间已删除');
    if (activeSpaceId.value === id) activeSpaceId.value = 0;
    await loadSpaces();
  }
}

onMounted(() => {
  loadSpaces();
});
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
    <div class="min-w-0 flex flex-1 flex-col overflow-auto">
      <NSpin :show="loadingDoc" class="h-full">
        <template v-if="editMode">
          <div class="flex flex-col gap-3">
            <div class="flex items-center justify-between">
              <h3 class="text-base font-semibold">{{ docForm.id ? '编辑文档' : '新建文档' }}</h3>
              <NSpace>
                <NButton size="small" @click="editMode = false">取消</NButton>
                <NButton size="small" type="primary" :loading="saving" @click="saveDoc">保存文档</NButton>
              </NSpace>
            </div>
            <NInput v-model:value="docForm.title" placeholder="文档标题" />
            <div class="flex gap-2">
              <NInput v-model:value="docForm.tags" placeholder="标签（逗号分隔）" />
              <NInput v-model:value="docForm.note" placeholder="修订说明（可选）" />
            </div>
            <NInput
              v-model:value="docForm.body"
              type="textarea"
              placeholder="使用 Markdown 编写文档正文..."
              :autosize="{ minRows: 18, maxRows: 30 }"
              class="font-mono"
            />
          </div>
        </template>

        <template v-else-if="currentDoc">
          <div class="flex flex-col gap-3">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-2.5 dark:border-white/10">
              <div>
                <h2 class="text-lg font-semibold">{{ currentDoc.title }}</h2>
                <div class="mt-1 flex flex-wrap items-center gap-2 text-xs opacity-65">
                  <span>{{ currentDoc.spaceName }}</span>
                  <span>· r{{ currentDoc.rev }}</span>
                  <span>· 阅读 {{ currentDoc.views }}</span>
                  <span>· 约 {{ currentDoc.minutes }} 分钟</span>
                  <span>· {{ currentDoc.updatedBy }} 更新于 {{ currentDoc.updatedAt }}</span>
                </div>
              </div>
              <NSpace>
                <NButton size="small" secondary @click="openHistory">修订历史</NButton>
                <NButton v-if="aiReady && canUpdate" size="small" secondary type="info" :loading="aiWorking" @click="runAiOrganize">
                  AI 整理
                </NButton>
                <NButton v-if="canUpdate" size="small" type="primary" @click="startEditDoc">编辑</NButton>
                <NPopconfirm v-if="canDelete" @positive-click="deleteDoc(currentDoc.id)">
                  <template #trigger>
                    <NButton size="small" quaternary type="error">删除</NButton>
                  </template>
                  确定删除文档及其所有历史版本吗？
                </NPopconfirm>
              </NSpace>
            </div>
            <div v-if="currentDoc.tagList?.length" class="flex flex-wrap gap-1.5">
              <NTag v-for="t in currentDoc.tagList" :key="t" size="small" type="info">{{ t }}</NTag>
            </div>
            <div class="wiki-prose prose max-w-none text-sm leading-7" v-html="sanitizeHtml(currentDoc.bodyHtml)" />
          </div>
        </template>

        <NEmpty v-else class="py-24" description="选择左侧文档阅读，或点击「新建」撰写文档" />
      </NSpin>
    </div>

    <!-- Space Modal -->
    <NModal v-model:show="spaceModal.visible" preset="dialog" :title="spaceModal.id ? '编辑空间' : '新建空间'">
      <NForm label-placement="left" :label-width="76" size="small" class="pt-2">
        <NFormItem label="空间名称"><NInput v-model:value="spaceModal.name" /></NFormItem>
        <NFormItem label="描述"><NInput v-model:value="spaceModal.description" /></NFormItem>
        <NFormItem label="归属部门"><NSelect v-model:value="spaceModal.departmentId" :options="deptOptions" /></NFormItem>
        <NFormItem label="排序"><NInputNumber v-model:value="spaceModal.sortOrder" :min="0" class="w-full" /></NFormItem>
      </NForm>
      <template #action>
        <NButton size="small" @click="spaceModal.visible = false">取消</NButton>
        <NButton size="small" type="primary" @click="saveSpace">保存</NButton>
      </template>
    </NModal>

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
