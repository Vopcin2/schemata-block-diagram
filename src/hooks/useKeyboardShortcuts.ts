import { useEffect, useRef } from 'react';
import { diagramStore } from '../engine';

export interface KeyboardShortcutHandlers {
  onFitToView: () => void;
  onOpenShortcuts: () => void;
  onExportJson: () => void;
  onNotify?: (msg: string, kind?: 'info' | 'success' | 'error') => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers): void {
  const handlersRef = useRef<KeyboardShortcutHandlers>(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const editable = isEditableElement(event.target);

      if (event.key === 'Escape') {
        if (editable && event.target instanceof HTMLElement) {
          event.target.blur();
        }
        const state = diagramStore.getState();
        if (state.connectionDraft) {
          diagramStore.cancelConnectionDraft();
        }
        if (state.quickAddPrompt) {
          diagramStore.closeQuickAdd();
        }
        if (!editable && (state.selection.blockIds.length > 0 || state.selection.edgeIds.length > 0)) {
          diagramStore.clearSelection();
        }
        return;
      }

      if (editable) return;

      const mod = event.ctrlKey || event.metaKey;
      const key = event.key;
      const lower = key.toLowerCase();

      // Undo / Redo
      if (mod && lower === 'z' && !event.shiftKey) {
        event.preventDefault();
        diagramStore.undo();
        return;
      }
      if ((mod && lower === 'y') || (mod && lower === 'z' && event.shiftKey)) {
        event.preventDefault();
        diagramStore.redo();
        return;
      }

      // Copy / Paste / Duplicate / Select All / Save JSON
      if (mod && lower === 'c') {
        const { selection } = diagramStore.getState();
        if (selection.blockIds.length > 0 || selection.edgeIds.length > 0) {
          event.preventDefault();
          diagramStore.copySelected();
          handlersRef.current.onNotify?.('Copied to clipboard', 'info');
        }
        return;
      }
      if (mod && lower === 'v') {
        if (diagramStore.getState().clipboard) {
          event.preventDefault();
          diagramStore.pasteClipboard();
        }
        return;
      }
      if (mod && lower === 'd') {
        event.preventDefault();
        diagramStore.duplicateSelected();
        return;
      }
      if (mod && lower === 'a') {
        event.preventDefault();
        diagramStore.selectAll();
        return;
      }
      if (mod && lower === 's') {
        event.preventDefault();
        handlersRef.current.onExportJson();
        return;
      }

      // Reset zoom to 100%
      if (mod && key === '0') {
        event.preventDefault();
        const { viewport } = diagramStore.getState();
        if (viewport.zoom > 0) {
          diagramStore.zoomAt(1 / viewport.zoom, {
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
          });
        }
        return;
      }

      // Zoom in / out (with or without Ctrl/Cmd)
      if (key === '+' || key === '=') {
        event.preventDefault();
        diagramStore.zoomAt(1.15, {
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
        });
        return;
      }
      if (key === '-' || key === '_') {
        event.preventDefault();
        diagramStore.zoomAt(1 / 1.15, {
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
        });
        return;
      }

      // Delete / Backspace
      if (!mod && (key === 'Delete' || key === 'Backspace')) {
        const { selection } = diagramStore.getState();
        if (selection.blockIds.length > 0 || selection.edgeIds.length > 0) {
          event.preventDefault();
          diagramStore.deleteSelected();
        }
        return;
      }

      // Arrow nudging
      if (
        !mod &&
        (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight')
      ) {
        const state = diagramStore.getState();
        if (state.selection.blockIds.length === 0) return;
        event.preventDefault();
        const { snapToGrid, gridSize } = state.document.settings;
        const step = event.altKey
          ? 1
          : event.shiftKey
            ? snapToGrid
              ? gridSize * 2
              : 20
            : snapToGrid
              ? gridSize
              : 4;
        const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
        const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
        diagramStore.nudgeSelected(dx, dy);
        return;
      }

      // Tool modes & view shortcuts (no Ctrl/Cmd/Alt)
      if (!mod && !event.altKey) {
        if (lower === 'v') {
          diagramStore.setToolMode('select');
          return;
        }
        if (lower === 'h') {
          diagramStore.setToolMode('pan');
          return;
        }
        if (lower === 'f') {
          event.preventDefault();
          handlersRef.current.onFitToView();
          return;
        }
        if (key === '?') {
          event.preventDefault();
          handlersRef.current.onOpenShortcuts();
          return;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
