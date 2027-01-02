import { defineAsyncComponent, defineComponent, h, markRaw, ref, watch } from 'vue';
import { NSelect, type SelectOption } from 'naive-ui';
import type { LegacySelectOption } from './legacy-column-compat-core';

type SelectModelValue = string | number | Array<string | number> | null;

const IconPicker = defineAsyncComponent(() => import('@/components/common/IconPicker.vue'));

function normalizeSelectModelValue(value: unknown, multiple: boolean): SelectModelValue {
  if (multiple && typeof value === 'string') {
    return value.split(',').filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value as Array<string | number>;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    return value;
  }
  return null;
}

export const LegacySelectCellEditor = markRaw(
  defineComponent({
    name: 'LegacySelectCellEditor',
    props: {
      value: {
        type: null,
        default: null
      },
      options: {
        type: Array as () => LegacySelectOption[],
        default: () => []
      },
      multiple: {
        type: Boolean,
        default: false
      },
      commit: {
        type: Function,
        required: true
      }
    },
    setup(props) {
      const showMenu = ref(true);
      const model = ref<SelectModelValue>(normalizeSelectModelValue(props.value, props.multiple));

      watch(
        () => props.value,
        value => {
          model.value = normalizeSelectModelValue(value, props.multiple);
        }
      );

      const handleUpdate = (value: SelectModelValue) => {
        model.value = value;
        props.commit(props.multiple && Array.isArray(value) ? value.join(',') : value);
      };

      return () =>
        h(NSelect, {
          value: model.value,
          options: props.options as unknown as SelectOption[],
          multiple: props.multiple,
          show: showMenu.value,
          menuProps: {
            class: 'zan-grid-editor-popup'
          },
          filterable: true,
          clearable: true,
          consistentMenuWidth: false,
          size: 'small',
          'onUpdate:show': (value: boolean) => {
            showMenu.value = value;
          },
          'onUpdate:value': handleUpdate
        });
    }
  })
);

export const LegacyIconCellEditor = markRaw(
  defineComponent({
    name: 'LegacyIconCellEditor',
    props: {
      value: {
        type: String,
        default: ''
      },
      commit: {
        type: Function,
        required: true
      }
    },
    setup(props) {
      const model = ref(props.value);

      watch(
        () => props.value,
        value => {
          model.value = value;
        }
      );

      return () =>
        h(
          'div',
          {
            class: 'zan-grid-editor-popup',
            style: {
              position: 'relative',
              minWidth: '280px'
            }
          },
          [
            h(IconPicker, {
              modelValue: model.value,
              autoOpen: true,
              overlayClass: 'zan-grid-editor-popup',
              'onUpdate:modelValue': (value: string) => {
                model.value = value;
                props.commit(value);
              }
            })
          ]
        );
    }
  })
);
