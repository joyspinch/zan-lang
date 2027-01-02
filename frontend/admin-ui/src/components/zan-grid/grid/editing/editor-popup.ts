export const EDITOR_INTERACTION_SELECTOR =
  '.zan-grid-cell-editor, .zan-grid-cell-editor-host, .zan-grid-editor-popup'

export const isEditorInteractionTarget = (target: EventTarget | null) => {
  if (
    !target ||
    typeof target !== 'object' ||
    !('closest' in target) ||
    typeof (target as { closest?: unknown }).closest !== 'function'
  ) {
    return false
  }

  return !!(target as { closest: (selector: string) => Element | null }).closest(
    EDITOR_INTERACTION_SELECTOR
  )
}
