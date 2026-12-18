import { defineComponent, h, markRaw, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import IconPicker from '@/components/common/IconPicker.vue';
import {
  type LegacyEditorConfig,
  type LegacySelectOption,
  normalizeLegacyOptions,
  resolveLegacyEditorConfig
} from './legacy-column-compat-core';

export type { LegacyEditorConfig, LegacySelectOption } from './legacy-column-compat-core';
export { normalizeLegacyOptions, resolveLegacyEditorConfig } from './legacy-column-compat-core';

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
      const model = ref<any>(props.multiple && typeof props.value === 'string' ? props.value.split(',').filter(Boolean) : props.value);

      watch(
        () => props.value,
        value => {
          model.value = props.multiple && typeof value === 'string' ? value.split(',').filter(Boolean) : value;
        }
      );

      const handleUpdate = (value: any) => {
        model.value = value;
        props.commit(props.multiple && Array.isArray(value) ? value.join(',') : value);
      };

      return () =>
        h(NSelect, {
          value: model.value,
          options: props.options as any,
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
