import { describe, expect, it } from 'vitest'
import { EDITOR_INTERACTION_SELECTOR, isEditorInteractionTarget } from './editorPopup'

describe('isEditorInteractionTarget', () => {
  it('matches inline editor hosts and teleported editor popups', () => {
    const inlineEditor = {
      closest: (selector: string) =>
        selector === EDITOR_INTERACTION_SELECTOR ? ({ className: 'zan-grid-cell-editor-host' } as Element) : null
    }

    const popupChild = {
      closest: (selector: string) =>
        selector === EDITOR_INTERACTION_SELECTOR ? ({ className: 'zan-grid-editor-popup' } as Element) : null
    }

    const outsideTarget = {
      closest: () => null
    }

    expect(EDITOR_INTERACTION_SELECTOR.includes('zan-grid-editor-popup')).toBe(true)
    expect(isEditorInteractionTarget(inlineEditor as unknown as EventTarget)).toBe(true)
    expect(isEditorInteractionTarget(popupChild as unknown as EventTarget)).toBe(true)
    expect(isEditorInteractionTarget(outsideTarget as unknown as EventTarget)).toBe(false)
  })
})
