import { defineComponent, h, markRaw } from 'vue';
import { NProgress, NSpace, NSwitch, NTag } from 'naive-ui';
import { useDictStore } from '@/store/modules/dict';
import { dictTone } from '@/utils/dict-color';
import type { LegacySelectOption } from '../table-core/legacy-column-compat-core';
import SvgIcon from '@/components/custom/svg-icon.vue';
import { clampProgressPercentage, formatIconLabel, normalizeSwitchValue } from './cell-helpers';

export const DictCell = markRaw(
  defineComponent({
    name: 'ZanTableDictCell',
    props: {
      value: {
        type: [String, Number],
        default: ''
      },
      dictKey: {
        type: String,
        default: ''
      },
      option: Object as () => LegacySelectOption,
      tone: String
    },
    setup(cellProps) {
      const dictStore = useDictStore();

      return () => {
        if (cellProps.value === null || cellProps.value === undefined || cellProps.value === '') {
          return h('span', { class: 'opacity-45' }, '-');
        }
        const dict = !cellProps.option && cellProps.dictKey ? dictStore.getDict(cellProps.dictKey) : null;
        const key = String(cellProps.value);
        const label = cellProps.option?.label ?? (dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : undefined);
        const tone = dictTone(cellProps.value, label, cellProps.tone ?? cellProps.option?.type, cellProps.dictKey);

        return h(
          NTag,
          {
            type: tone,
            size: 'small',
            bordered: false,
            'data-tone': tone
          },
          () => label ?? String(cellProps.value)
        );
      };
    }
  })
);

export const SwitchCell = markRaw(
  defineComponent({
    name: 'ZanTableSwitchCell',
    props: {
      value: {
        type: [Boolean, Number, String],
        default: 0
      },
      row: {
        type: Object,
        required: true
      },
      field: {
        type: String,
        required: true
      },
      disabled: {
        type: Boolean,
        default: false
      },
      onChange: {
        type: Function,
        required: true
      }
    },
    setup(cellProps) {
      return () =>
        h(NSwitch, {
          value: normalizeSwitchValue(cellProps.value),
          disabled: cellProps.disabled,
          size: 'small',
          'onUpdate:value': (value: boolean) => {
            if (cellProps.disabled) return;
            cellProps.onChange(cellProps.row, cellProps.field, value ? 1 : 0);
          }
        });
    }
  })
);

export const ImageCell = markRaw(
  defineComponent({
    name: 'ZanTableImageCell',
    props: {
      value: {
        type: String,
        default: ''
      }
    },
    setup(cellProps) {
      return () => {
        if (!cellProps.value) return h('span', '-');

        return h('img', {
          src: cellProps.value,
          alt: 'img',
          style: {
            width: '36px',
            height: '36px',
            objectFit: 'cover',
            borderRadius: '6px'
          }
        });
      };
    }
  })
);

export const IconCell = markRaw(
  defineComponent({
    name: 'ZanTableIconCell',
    props: {
      value: {
        type: String,
        default: ''
      }
    },
    setup(cellProps) {
      return () => {
        if (!cellProps.value || cellProps.value === '-') return h('span', { class: 'opacity-50' }, '—');
        return h('div', { class: 'inline-flex items-center gap-6px' }, [
          h(SvgIcon, { icon: cellProps.value, class: 'text-16px text-indigo-500 shrink-0' }),
          h('span', { class: 'text-12px opacity-70 truncate' }, formatIconLabel(cellProps.value))
        ]);
      };
    }
  })
);

export const TagCell = markRaw(
  defineComponent({
    name: 'ZanTagCell',
    props: {
      text: { type: String, default: '' },
      type: {
        type: String as () => 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error',
        default: 'default'
      },
      extraText: { type: String, default: '' }
    },
    setup(cellProps) {
      return () =>
        h(NSpace, { size: 4, align: 'center', wrap: false }, () => [
          h(NTag, { size: 'small', type: cellProps.type, bordered: false, 'data-tone': cellProps.type }, () => cellProps.text || '-'),
          cellProps.extraText ? h('span', { class: 'text-11px tabular-nums', style: { color: 'var(--zan-muted)' } }, cellProps.extraText) : null
        ]);
    }
  })
);

export const MediaInfoCell = markRaw(
  defineComponent({
    name: 'ZanTableMediaInfoCell',
    props: {
      row: { type: Object, required: true },
      title: { type: String, default: '' },
      subtitle: { type: String, default: '' },
      image: { type: String, default: '' },
      badge: { type: String, default: '' },
      badgeType: {
        type: String as () => 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error',
        default: 'info'
      }
    },
    setup(cellProps) {
      return () => {
        const hasImg = Boolean(cellProps.image && String(cellProps.image).trim());
        return h('div', { class: 'flex items-center gap-8px min-w-0 py-2px' }, [
          hasImg
            ? h('img', {
                src: cellProps.image,
                alt: cellProps.title || 'media',
                style: {
                  width: '36px',
                  height: '36px',
                  objectFit: 'cover',
                  borderRadius: '6px',
                  flexShrink: '0',
                  border: '1px solid rgba(128,128,128,0.16)'
                }
              })
            : null,
          h('div', { class: 'flex flex-col min-w-0 flex-1 leading-tight gap-2px' }, [
            h('div', { class: 'flex items-center gap-6px min-w-0' }, [
              h('span', { class: 'text-12px font-500 truncate' }, cellProps.title || '-'),
              cellProps.badge
                ? h(
                    NTag,
                    { size: 'tiny', type: cellProps.badgeType, bordered: false, class: 'shrink-0' },
                    () => cellProps.badge
                  )
                : null
            ]),
            cellProps.subtitle
              ? h('span', { class: 'text-11px text-gray-500 truncate tabular-nums' }, cellProps.subtitle)
              : null
          ])
        ]);
      };
    }
  })
);

export const ProgressCell = markRaw(
  defineComponent({
    name: 'ZanTableProgressCell',
    props: {
      value: { type: [Number, String], default: 0 },
      status: {
        type: String as () => 'default' | 'success' | 'warning' | 'error' | 'info',
        default: 'info'
      }
    },
    setup(cellProps) {
      return () => {
        const pct = clampProgressPercentage(cellProps.value);
        return h('div', { class: 'flex items-center gap-8px w-full' }, [
          h(NProgress, {
            type: 'line',
            percentage: pct,
            status: cellProps.status,
            showIndicator: false,
            height: 6,
            style: { flex: '1' }
          }),
          h('span', { class: 'text-11px tabular-nums opacity-75 shrink-0' }, `${pct}%`)
        ]);
      };
    }
  })
);
