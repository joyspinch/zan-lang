import { defineComponent, h, markRaw, type VNode } from 'vue';
import { NButton, NDropdown, NPopconfirm, NSpace } from 'naive-ui';
import { getButtonType } from '../table-core/column-helpers';
import { matchesConditionRules, type RowSelectableRule } from '../protocol/protocol-normalizer';
import { isDestructiveActionName, resolveInlineActionType, splitInlineRowActions } from './cell-helpers';

type UnknownRecord = Record<string, unknown>;

export const ActionButtonsCell = markRaw(
  defineComponent({
    name: 'ZanTableActionButtonsCell',
    props: {
      buttons: {
        type: Array as () => UnknownRecord[],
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
            cellProps.buttons
              .filter(btn =>
                matchesConditionRules(
                  cellProps.row as UnknownRecord,
                  (btn?.visibleWhen ?? btn?.VisibleWhen) as RowSelectableRule | null | undefined
                )
              )
              .map((button, index) =>
                h(
                  NButton,
                  {
                    key: `${String(button.Action || button.Name || index)}`,
                    size: 'tiny',
                    type: getButtonType(typeof button.Type === 'string' ? button.Type : undefined),
                    onClick: () => cellProps.onAction(button, cellProps.row)
                  },
                  () => String(button.Name || button.Action || `操作${index + 1}`)
                )
              )
        );
    }
  })
);

export const InlineRowActionsCell = markRaw(
  defineComponent({
    name: 'ZanTableInlineRowActionsCell',
    props: {
      actions: {
        type: Array as () => UnknownRecord[],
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
      return () => {
        const { primaryButtons, overflowButtons } = splitInlineRowActions(
          cellProps.actions,
          cellProps.row as UnknownRecord
        );
        if (primaryButtons.length === 0 && overflowButtons.length === 0) return null;

        const children: VNode[] = primaryButtons.map((btn, idx) =>
          h(
            NButton,
            {
              key: `inline-${String(btn.Action || btn.Name || idx)}`,
              size: 'tiny',
              text: true,
              type: resolveInlineActionType(btn),
              style: { fontSize: '12px', padding: '0 4px' },
              onClick: (e: MouseEvent) => {
                e.stopPropagation();
                cellProps.onAction(btn, cellProps.row);
              }
            },
            () => String(btn.Name || btn.name || btn.Action || '操作')
          )
        );

        if (overflowButtons.length > 0) {
          const dropdownOptions = overflowButtons.map((btn, idx) => ({
            key: String(idx),
            label: String(btn.Name || btn.name || btn.Action || `操作${idx + 1}`),
            props: isDestructiveActionName(String(btn.Name || btn.name || ''))
              ? { style: { color: 'var(--zan-status-error-text)' } }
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
