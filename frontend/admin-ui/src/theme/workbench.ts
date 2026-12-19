import type { GlobalThemeOverrides } from 'naive-ui';
import { getRgb, transformColorWithOpacity } from '@sa/color';
import { controlForeground } from './contrast';

/** Common colors must be parseable by Naive UI's color utilities. Component properties can use live CSS tokens. */
export function workbenchTheme(surface: string, ink: string, primary: string, compact: boolean) {
  const neutral = (amount: number) => transformColorWithOpacity(ink, amount, surface);
  const muted = neutral(0.69);
  const hover = neutral(0.055);
  const divider = neutral(0.1);
  const border = neutral(0.18);
  const accent = 'var(--zan-accent)';
  const selected = 'var(--zan-active)';
  const onPrimary = controlForeground(getRgb(primary));
  const popupShadow = 'var(--zan-popup-shadow)';
  const panelPadding = compact ? '10px 14px' : '14px 20px';
  const statusBackground = (tone: string) => `color-mix(in srgb, rgb(var(--${tone}-color)) 10%, var(--zan-surface))`;
  return {
    common: {
      textColor1: ink,
      textColor2: ink,
      textColor3: muted,
      placeholderColor: muted,
      iconColor: muted,
      closeIconColor: muted,
      closeIconColorHover: ink,
      dividerColor: divider,
      borderColor: border,
      inputColor: surface,
      inputColorDisabled: hover,
      actionColor: neutral(0.035),
      hoverColor: hover,
      pressedColor: divider,
      tabColor: hover,
      tableHeaderColor: hover,
      boxShadow2: popupShadow,
      boxShadow3: popupShadow
    },
    Drawer: {
      color: surface, titleFontSize: '16px', titleFontWeight: '600',
      headerPadding: panelPadding, footerPadding: panelPadding, bodyPadding: panelPadding, closeSize: '28px'
    },
    Dialog: { color: surface, titleFontSize: '16px', titleFontWeight: '600', closeSize: '28px' },
    Modal: { color: surface, textColor: ink },
    Button: { textColorPrimary: onPrimary },
    Tag: {
      color: divider, colorBordered: divider, textColor: ink,
      colorPrimary: statusBackground('primary'), colorBorderedPrimary: statusBackground('primary'), textColorPrimary: accent,
      colorInfo: statusBackground('info'), colorBorderedInfo: statusBackground('info'), textColorInfo: 'var(--zan-status-info-text)',
      colorSuccess: statusBackground('success'), colorBorderedSuccess: statusBackground('success'), textColorSuccess: 'var(--zan-status-success-text)',
      colorWarning: statusBackground('warning'), colorBorderedWarning: statusBackground('warning'), textColorWarning: 'var(--zan-status-warning-text)',
      colorError: statusBackground('error'), colorBorderedError: statusBackground('error'), textColorError: 'var(--zan-status-error-text)'
    },
    Input: { color: surface, colorFocus: surface, border: `1px solid ${border}` },
    InternalSelection: { color: surface, colorActive: surface, border: `1px solid ${border}` },
    InternalSelectMenu: {
      color: surface, optionColorActive: selected, optionColorActivePending: selected,
      optionTextColorActive: accent, optionCheckColor: accent
    },
    Dropdown: { optionColorActive: selected, optionTextColorActive: accent, optionTextColorChildActive: accent },
    TreeSelect: { menuColor: surface },
    Tree: {
      nodeHeight: compact ? '28px' : '34px', nodeWrapperPadding: '0',
      nodeColorActive: selected, nodeColorHover: hover, nodeTextColor: ink, arrowColor: muted
    },
    DatePicker: {
      panelColor: surface, calendarDaysTextColor: muted, itemTextColorActive: onPrimary,
      itemTextColorCurrent: accent, itemColorIncluded: selected, itemColorActive: primary
    },
    TimePicker: { panelColor: surface, itemTextColorActive: accent },
    Checkbox: { color: surface, checkMarkColor: onPrimary },
    Radio: { buttonTextColorActive: accent, buttonTextColorHover: accent, buttonColorActive: selected },
    Pagination: {
      itemSizeSmall: compact ? '24px' : '28px', itemColorActive: selected, itemColorActiveHover: selected,
      itemTextColorActive: accent, itemTextColorHover: accent, itemColorHover: hover,
      itemBorderActive: '1px solid rgb(var(--primary-color) / 36%)', jumperTextColor: muted
    },
    Upload: {
      draggerColor: neutral(0.035), draggerBorder: `1px dashed ${neutral(0.32)}`,
      draggerBorderHover: `1px dashed ${accent}`, itemColorHover: hover, itemIconColor: muted
    },
    Empty: { textColor: muted, iconColor: neutral(0.5), extraTextColor: ink },
    Spin: { color: accent, textColor: muted },
    Skeleton: { color: neutral(0.06), colorEnd: neutral(0.13) }
  } satisfies GlobalThemeOverrides;
}
