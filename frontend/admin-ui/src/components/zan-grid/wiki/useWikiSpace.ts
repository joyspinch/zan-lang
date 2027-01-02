import { computed, onMounted, reactive, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import type {
  WikiDocDetail,
  WikiDocFormState,
  WikiDocSummary,
  WikiSpace,
  WikiSpaceModalState
} from './wiki-types';
import {
  buildDeptOptions,
  buildEditDocForm,
  buildNewDocForm,
  buildSpaceModalState,
  normalizeHistoryResponse,
  resolveInitialActiveSpaceId
} from './wiki-helpers';

type UnknownRecord = Record<string, unknown>;

function extractResponseMsg(response: unknown, fallback: string): string {
  const data = (response as { data?: { msg?: unknown } } | undefined)?.data;
  return typeof data?.msg === 'string' && data.msg ? data.msg : fallback;
}

export interface WikiSpaceProps {
  apiObj: string;
  conf: UnknownRecord;
}

export function useWikiSpace(props: WikiSpaceProps) {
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

  const docForm = reactive<WikiDocFormState>({
    id: 0,
    spaceId: 0,
    title: '',
    tags: '',
    body: '',
    note: '',
    status: 1
  });

  const spaceModal = reactive<WikiSpaceModalState>({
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
    revisions: [] as UnknownRecord[],
    canRollback: false,
    previewRev: null as UnknownRecord | null
  });

  const canCreate = computed(() => Boolean(props.conf?.canCreate));
  const canUpdate = computed(() => Boolean(props.conf?.canUpdate));
  const canDelete = computed(() => Boolean(props.conf?.canDelete));
  const aiReady = computed(() => Boolean(props.conf?.aiReady));
  const deptOptions = computed(() => buildDeptOptions(props.conf?.departments));

  function apiUrl(key: string, fallback: string) {
    return resolveCrudActionUrl(props.apiObj, String(props.conf?.[key] || fallback));
  }

  async function loadSpaces() {
    loadingSpaces.value = true;
    try {
      const { data, error } = await request({ url: apiUrl('spacesUrl', 'spaces'), method: 'POST', data: {} });
      if (!error && Array.isArray(data)) {
        spaces.value = data;
        activeSpaceId.value = resolveInitialActiveSpaceId(activeSpaceId.value, spaces.value);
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
    Object.assign(docForm, buildNewDocForm(activeSpaceId.value));
    editMode.value = true;
  }

  function startEditDoc() {
    if (!currentDoc.value) return;
    Object.assign(docForm, buildEditDocForm(currentDoc.value));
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
        message.success(extractResponseMsg(response, '文档已保存'));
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
        message.success(extractResponseMsg(response, 'AI 整理完成'));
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
        const parsed = normalizeHistoryResponse(data);
        historyDrawer.revisions = parsed.revisions;
        historyDrawer.canRollback = parsed.canRollback;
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
      historyDrawer.previewRev = data as UnknownRecord;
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
      message.success(extractResponseMsg(response, '已回滚'));
      historyDrawer.visible = false;
      await openDoc(currentDoc.value.id, 0);
      await loadDocs();
    }
  }

  function openSpaceModal(space?: WikiSpace) {
    Object.assign(spaceModal, buildSpaceModalState(space));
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

  return {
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
  };
}
