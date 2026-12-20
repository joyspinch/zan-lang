import type { WikiDocDetail, WikiDocFormState, WikiSpace, WikiSpaceModalState } from './wiki-types';

export interface WikiDeptOption {
  label: string;
  value: number;
}

export function buildDeptOptions(departments: unknown): WikiDeptOption[] {
  const list = Array.isArray(departments) ? departments : [];
  return [
    { label: '通用空间', value: 0 },
    ...list.map((d: any) => ({ label: String(d?.name ?? ''), value: Number(d?.id) }))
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
  revisions: Array<Record<string, any>>;
  canRollback: boolean;
} {
  if (!data || typeof data !== 'object') {
    return { revisions: [], canRollback: false };
  }
  const obj = data as Record<string, any>;
  return {
    revisions: Array.isArray(obj.revisions) ? obj.revisions : [],
    canRollback: Boolean(obj.canRollback)
  };
}
