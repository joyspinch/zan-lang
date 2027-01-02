import { ref, type Ref } from 'vue';
import { useEventListener } from '@vueuse/core';
import { isTopLayer } from '@/components/layer';
import { handleSaveShortcut } from '../forms/form-interaction';

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export interface UseWorkflowShortcutsOptions {
  stageRef: Ref<HTMLElement | null>;
  onSave: () => void | Promise<void>;
  onEscape: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onDuplicate: () => void;
  onGroup: () => void;
  onCopy: () => void | Promise<void>;
  onPaste: () => void | Promise<void>;
  onDelete: (stitch: boolean) => void;
  onFitToView: () => void;
  onShowPalette: () => void;
}

export function useWorkflowShortcuts(options: UseWorkflowShortcutsOptions) {
  const spaceHeld = ref(false);

  useEventListener(window, 'keydown', (ev: KeyboardEvent) => {
    if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229) return;
    if (isEditableTarget(ev.target) && !((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's')) return;
    if (!options.stageRef.value?.offsetParent || !isTopLayer() || document.querySelector('.n-modal, .n-dialog, .n-drawer')) return;

    if (ev.code === 'Space') {
      spaceHeld.value = true;
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      handleSaveShortcut(ev, options.onSave);
      return;
    }
    if (ev.key === 'Escape') {
      options.onEscape();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      options.onUndo();
    } else if ((ev.ctrlKey || ev.metaKey) && (ev.key.toLowerCase() === 'y' || (ev.shiftKey && ev.key.toLowerCase() === 'z'))) {
      ev.preventDefault();
      options.onRedo();
    } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd') {
      ev.preventDefault();
      options.onDuplicate();
    } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'g') {
      ev.preventDefault();
      options.onGroup();
    } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'c') {
      ev.preventDefault();
      void options.onCopy();
    } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'v') {
      ev.preventDefault();
      void options.onPaste();
    } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      options.onDelete(ev.shiftKey);
    } else if (!ev.ctrlKey && !ev.metaKey && ev.key.toLowerCase() === 'f') {
      ev.preventDefault();
      options.onFitToView();
    } else if (ev.shiftKey && ev.key.toLowerCase() === 'a') {
      ev.preventDefault();
      options.onShowPalette();
    }
  });

  useEventListener(window, 'keyup', (ev: KeyboardEvent) => {
    if (ev.code === 'Space') spaceHeld.value = false;
  });

  return {
    spaceHeld
  };
}
