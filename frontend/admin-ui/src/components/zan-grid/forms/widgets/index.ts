import { markRaw, type Component } from 'vue';
import type { ZanFormCustomComponentRegistry } from '@/components/zan-grid/forms/engine';
import Matrix7x24Field from './Matrix7x24Field.vue';
import PermMatrixField from './PermMatrixField.vue';
import RegionGridField from './RegionGridField.vue';
import TablePickerField from './TablePickerField.vue';

const registry: ZanFormCustomComponentRegistry = {
  'table-picker': markRaw(TablePickerField),
  'matrix-7x24': markRaw(Matrix7x24Field),
  'region-grid': markRaw(RegionGridField),
  'perm-matrix': markRaw(PermMatrixField)
};

export function registerFormWidget(name: string, component: Component) {
  if (!name) return;
  registry[name] = markRaw(component);
}

export function getFormWidgetRegistry(): ZanFormCustomComponentRegistry {
  return registry;
}
