export const NON_EDITABLE_COLUMN_TYPES = new Set([
  'button',
  'image',
  'media-info',
  'media',
  'tag',
  'tags',
  'progress',
  'switch',
  'boolean',
  'bool'
]);

export function isColumnEditableByType(editable: unknown, componentType: string): boolean {
  return Boolean(editable) && !NON_EDITABLE_COLUMN_TYPES.has(componentType);
}

export function resolveColumnBaseWidth(column: { width?: unknown; flex?: unknown }): number {
  const width = Number(column?.width);
  if (width) return width;
  const flex = Number(column?.flex);
  if (flex) return Math.max(120, flex * 120);
  return 140;
}

export function estimateActionLabelPx(label: string): number {
  let px = 8;
  for (const ch of label) {
    px += /[\u4e00-\u9fa5]/.test(ch) ? 12.5 : 7.2;
  }
  return px;
}

export function computeAutoActionColumnWidth(actionList: Array<Record<string, unknown>>): number {
  const primaryButtons = actionList.slice(0, 2);
  const primaryWidth = primaryButtons.reduce(
    (sum, btn) => sum + estimateActionLabelPx(String(btn?.Name || btn?.name || btn?.Action || '操作')),
    0
  );
  const overflowWidth = actionList.length > 2 ? 52 : 0;
  const gapsWidth = Math.max(0, primaryButtons.length + (actionList.length > 2 ? 1 : 0) - 1) * 8;
  return Math.max(92, Math.min(280, Math.ceil(primaryWidth + overflowWidth + gapsWidth + 28)));
}
