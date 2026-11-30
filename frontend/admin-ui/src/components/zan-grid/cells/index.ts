import { defineComponent, h, markRaw } from 'vue';
import { NButton, NDropdown, NPopconfirm, NSpace, NSwitch, NTag } from 'naive-ui';
import { useDictStore } from '@/store/modules/dict';
import { getDictColor } from '@/utils/dictColor';
import SvgIcon from '@/components/custom/svg-icon.vue';
import { getButtonType } from '../column-helpers';

export const ActionButtonsCell = markRaw(
  defineComponent({
    name: 'ZanTableActionButtonsCell',
    props: {
      buttons: {
        type: Array as () => any[],
        default: () => []
      },
      row: {
        type: Object,
        required: true
      },
      onAction: {
        type: Function,
        required: true
      }
    },
    setup(cellProps) {
      return () =>
        h(
          NSpace,
          { size: 4 },
          () =>
            cellProps.buttons.map((button, index) =>
              h(
                NButton,
                {
                  key: `${button.Action || button.Name || index}`,
                  size: 'tiny',
                  type: getButtonType(button.Type),
                  onClick: () => cellProps.onAction(button, cellProps.row)
                },
                () => button.Name || button.Action || `操作${index + 1}`
              )
            )
        );
    }
  })
);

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
      options: {
        type: Array as () => Array<{ value: any; label: string }>,
        default: () => []
      }
    },
    setup(cellProps) {
      const dictStore = useDictStore();

      return () => {
        const matched = (cellProps.options || []).find(opt => String(opt.value) === String(cellProps.value));
        const label =
          matched?.label ||
          (cellProps.dictKey ? dictStore.getDictLabel(cellProps.dictKey, cellProps.value) : '') ||
          String(cellProps.value ?? '-');
        const colorConfig = getDictColor(cellProps.value, label);
        const tagType = colorConfig.type === 'info' ? 'default' : colorConfig.type;

        return h(
          NTag,
          {
            type: tagType as any,
            size: 'small',
            bordered: false,
            style: {
              background: colorConfig.bgColor,
              color: colorConfig.color,
              border: 'none'
            }
          },
          () => label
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
      const normalizeValue = (value: any) => value === true || value === 1 || value === '1' || value === 'true';

      return () =>
        h(NSwitch, {
          value: normalizeValue(cellProps.value),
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

export const InlineRowActionsCell = markRaw(
  defineComponent({
    name: 'ZanTableInlineRowActionsCell',
    props: {
      actions: {
        type: Array as () => any[],
        default: () => []
      },
      row: {
        type: Object,
        required: true
      },
      onAction: {
        type: Function,
        required: true
      }
    },
    setup(cellProps) {
      const getLinkType = (btn: any): 'primary' | 'error' | 'warning' | 'success' | 'info' | 'default' => {
        const t = String(btn?.Type || btn?.type || '').toLowerCase();
        const name = String(btn?.Name || btn?.name || '');
        if (t === 'danger' || t === 'error' || /删除|移除|移出|下线/.test(name)) return 'error';
        if (t === 'warning' || /禁用|停用|重置/.test(name)) return 'warning';
        if (t === 'success' || /启用/.test(name)) return 'success';
        return 'primary';
      };

      return () => {
        const list = Array.isArray(cellProps.actions) ? cellProps.actions : [];
        if (list.length === 0) return null;

        const primaryButtons = list.slice(0, 2);
        const overflowButtons = list.slice(2);

        const children: any[] = primaryButtons.map((btn, idx) =>
          h(
            NButton,
            {
              key: `inline-${btn.Action || btn.Name || idx}`,
              size: 'tiny',
              text: true,
              type: getLinkType(btn),
              style: { fontSize: '12px', padding: '0 4px' },
              onClick: (e: MouseEvent) => {
                e.stopPropagation();
                cellProps.onAction(btn, cellProps.row);
              }
            },
            () => btn.Name || btn.name || btn.Action || '操作'
          )
        );

        if (overflowButtons.length > 0) {
          const dropdownOptions = overflowButtons.map((btn, idx) => ({
            key: String(idx),
            label: btn.Name || btn.name || btn.Action || `操作${idx + 1}`,
            props: /删除|移除|移出|下线/.test(String(btn.Name || btn.name || ''))
              ? { style: { color: '#d03050' } }
              : undefined
          }));

          children.push(
            h(
              NDropdown,
              {
                trigger: 'click',
                placement: 'bottom-end',
                options: dropdownOptions,
                onSelect: (key: string | number) => {
                  const target = overflowButtons[Number(key)];
                  if (target) cellProps.onAction(target, cellProps.row);
                }
              },
              {
                default: () =>
                  h(
                    NButton,
                    {
                      size: 'tiny',
                      text: true,
                      type: 'primary',
                      style: { fontSize: '12px', padding: '0 4px' },
                      onClick: (e: MouseEvent) => e.stopPropagation()
                    },
                    () => '更多 ▾'
                  )
              }
            )
          );
        }

        return h(NSpace, { size: 6, align: 'center', wrap: false }, () => children);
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
          h('span', { class: 'text-12px opacity-70 truncate' }, cellProps.value.replace(/^mdi:/, ''))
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
          h(NTag, { size: 'small', type: cellProps.type, bordered: false }, () => cellProps.text || '-'),
          cellProps.extraText ? h('span', { class: 'text-11px text-gray-500 tabular-nums' }, cellProps.extraText) : null
        ]);
    }
  })
);

export interface RowLinkItem {
  label: string;
  type?: 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error';
  disabled?: boolean;
  confirm?: string;
  onClick: () => void;
}

export const RowLinksCell = markRaw(
  defineComponent({
    name: 'ZanRowLinksCell',
    props: {
      items: { type: Array as () => RowLinkItem[], default: () => [] }
    },
    setup(cellProps) {
      return () =>
        h(
          NSpace,
          { size: 6, align: 'center', wrap: false },
          () =>
            cellProps.items.map((item, idx) => {
              const btn = h(
                NButton,
                {
                  key: `${item.label}_${idx}`,
                  size: 'tiny',
                  text: true,
                  type: item.type || 'primary',
                  disabled: item.disabled,
                  onClick: (e: MouseEvent) => {
                    e.stopPropagation();
                    if (!item.confirm) item.onClick();
                  }
                },
                () => item.label
              );
              if (item.confirm) {
                return h(
                  NPopconfirm,
                  { onPositiveClick: item.onClick },
                  {
                    trigger: () => btn,
                    default: () => item.confirm
                  }
                );
              }
              return btn;
            })
        );
    }
  })
);
