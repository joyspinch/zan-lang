import type { WikiDocDetail, WikiDocFormState, WikiSpace, WikiSpaceModalState } from './wiki-types';

type UnknownRecord = Record<string, unknown>;

export interface WikiDeptOption {
  label: string;
  value: number;
}

export function buildDeptOptions(departments: unknown): WikiDeptOption[] {
  const list = Array.isArray(departments) ? departments : [];
  return [
    { label: '通用空间', value: 0 },
    ...list.map(raw => {
      const d = raw && typeof raw === 'object' ? (raw as UnknownRecord) : {};
      return { label: String(d.name ?? ''), value: Number(d.id) };
    })
  ];
}

export function resolveInitialActiveSpaceId(currentId: number, spaces: WikiSpace[]): number {
  if (currentId) return currentId;
  return spaces.length > 0 ? spaces[0].id : 0;
}

export function buildNewDocForm(spaceId: number): WikiDocFormState {
  return {
    id: 0,
    spaceId,
    title: '',
    tags: '',
    body: '',
    note: '',
    status: 1
  };
}

export function buildEditDocForm(doc: WikiDocDetail): WikiDocFormState {
  return {
    id: doc.id,
    spaceId: doc.spaceId,
    title: doc.title,
    tags: doc.tags || '',
    body: doc.body || '',
    note: '',
    status: doc.status
  };
}

export function buildSpaceModalState(space?: WikiSpace): WikiSpaceModalState {
  return {
    visible: true,
    id: space?.id || 0,
    name: space?.name || '',
    description: space?.description || '',
    icon: space?.icon || 'mdi:folder-outline',
    departmentId: space?.departmentId || 0,
    sortOrder: space?.sortOrder || 1,
    status: space?.status ?? 1
  };
}

export function normalizeHistoryResponse(data: unknown): {
  revisions: UnknownRecord[];
  canRollback: boolean;
} {
  if (!data || typeof data !== 'object') {
    return { revisions: [], canRollback: false };
  }
  const obj = data as UnknownRecord;
  return {
    revisions: Array.isArray(obj.revisions) ? (obj.revisions as UnknownRecord[]) : [],
    canRollback: Boolean(obj.canRollback)
  };
}
