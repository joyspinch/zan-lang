import type { GridColumnLayout } from '@/components/zan-grid/grid';
import type { ColumnPresetItem } from '../../protocol/protocol-normalizer';

export interface ColumnChooserOption {
  field: string;
  pinned?: 'left' | 'right';
  label: string;
}

export function buildColumnChooserOptions(
  layout: GridColumnLayout[],
  columnLabels: Map<string, string>,
  search: string
): ColumnChooserOption[] {
  const query = search.trim().toLowerCase();
  return layout
    .map(({ field, pinned }) => ({
      field,
      pinned,
      label: columnLabels.get(field) || field
    }))
    .filter(item => !query || `${item.label} ${item.field}`.toLowerCase().includes(query));
}

export function resolveActiveColumnPresetKey(
  presets: ColumnPresetItem[],
  visibleDataFields: string[]
): string | undefined {
  const visible = new Set(visibleDataFields);
  return presets.find(
    preset => preset.fields.length === visible.size && preset.fields.every(f => visible.has(f))
  )?.key;
}

export function applyVisibleColumnSet(
  layout: GridColumnLayout[],
  values: (string | number)[]
): GridColumnLayout[] {
  const visible = new Set(values);
  return layout.map(item => ({ ...item, hide: !visible.has(item.field) }));
}

export function applyColumnPin(
  layout: GridColumnLayout[],
  field: string,
  value: string
): GridColumnLayout[] {
  const pinned = value === 'left' || value === 'right' ? value : undefined;
  return layout.map(item => (item.field === field ? { ...item, pinned } : item));
}
