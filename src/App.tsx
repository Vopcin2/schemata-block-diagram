import React, { useCallback, useRef, useState } from 'react';
import {
  diagramStore,
  exportToMermaid,
  exportToPngDataUrl,
  exportToSvg,
  parseDocument,
  serializeDocument,
  useDiagramStore,
} from './engine';
import { useSnapSound } from './hooks/useSnapSound';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useProjectSync } from './hooks/useProjectSync';
import { TopBar } from './components/TopBar';
import { PaletteSidebar } from './components/PaletteSidebar';
import { Canvas } from './components/Canvas';
import { InspectorPanel } from './components/InspectorPanel';
import { Minimap } from './components/Minimap';
import { ShortcutsModal } from './components/ShortcutsModal';

interface ToastState {
  id: number;
  message: string;
  kind: 'info' | 'success' | 'error';
}

function slugifyFileName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'schemata-diagram';
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function triggerDataUrlDownload(dataUrl: string, filename: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export const App: React.FC = () => {
  const theme = useDiagramStore((s) => s.document.settings.theme);

  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [minimapOpen, setMinimapOpen] = useState(true);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 1000, height: 700 });
  const [toast, setToast] = useState<ToastState | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useSnapSound();

  const showToast = useCallback(
    (message: string, kind: 'info' | 'success' | 'error' = 'info') => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      const next: ToastState = { id: Date.now(), message, kind };
      setToast(next);
      toastTimerRef.current = window.setTimeout(() => {
        setToast((cur) => (cur?.id === next.id ? null : cur));
      }, 2600);
    },
    []
  );

  useProjectSync(showToast);

  const handleFitToView = useCallback(() => {
    if (canvasSize.width > 0 && canvasSize.height > 0) {
      diagramStore.fitToView(canvasSize.width, canvasSize.height);
    }
  }, [canvasSize.width, canvasSize.height]);

  const handleExportSvg = useCallback(() => {
    try {
      const doc = diagramStore.getState().document;
      const svg = exportToSvg(doc);
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      triggerBlobDownload(blob, `${slugifyFileName(doc.name)}.svg`);
      showToast('Exported SVG diagram', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'SVG export failed', 'error');
    }
  }, [showToast]);

  const handleExportPng = useCallback(async () => {
    try {
      const doc = diagramStore.getState().document;
      const dataUrl = await exportToPngDataUrl(doc, 2);
      triggerDataUrlDownload(dataUrl, `${slugifyFileName(doc.name)}.png`);
      showToast('Exported 2x PNG image', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PNG export failed', 'error');
    }
  }, [showToast]);

  const handleExportJson = useCallback(() => {
    try {
      const doc = diagramStore.getState().document;
      const json = serializeDocument(doc);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      triggerBlobDownload(blob, `${slugifyFileName(doc.name)}.schemata.json`);
      showToast('Saved JSON diagram file', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'JSON export failed', 'error');
    }
  }, [showToast]);

  const handleExportMermaid = useCallback(async () => {
    try {
      const doc = diagramStore.getState().document;
      const mermaid = exportToMermaid(doc);
      let copied = false;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
          await navigator.clipboard.writeText(mermaid);
          copied = true;
        } catch {
          copied = false;
        }
      }
      const blob = new Blob([mermaid], { type: 'text/plain;charset=utf-8' });
      triggerBlobDownload(blob, `${slugifyFileName(doc.name)}.mmd`);
      showToast(
        copied ? 'Mermaid copied to clipboard & downloaded' : 'Downloaded Mermaid (.mmd) file',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Mermaid export failed', 'error');
    }
  }, [showToast]);

  const handleTriggerImport = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      const reader = new FileReader();
      reader.onload = () => {
        try {
          const text = String(reader.result ?? '');
          const parsed = parseDocument(text);
          if (!parsed.ok) {
            showToast(parsed.error || 'Invalid Schemata JSON file', 'error');
            return;
          }
          diagramStore.importDocument(parsed.document);
          if (canvasSize.width > 0 && canvasSize.height > 0) {
            requestAnimationFrame(() => {
              diagramStore.fitToView(canvasSize.width, canvasSize.height);
            });
          }
          showToast(`Imported "${parsed.document.name}"`, 'success');
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Failed to parse JSON', 'error');
        }
      };
      reader.onerror = () => showToast('Could not read file', 'error');
      reader.readAsText(file);
    },
    [canvasSize.height, canvasSize.width, showToast]
  );

  useKeyboardShortcuts({
    onFitToView: handleFitToView,
    onOpenShortcuts: () => setShortcutsOpen((v) => !v),
    onExportJson: handleExportJson,
    onNotify: showToast,
  });

  return (
    <div className="app-shell" data-theme={theme}>
      <TopBar
        leftCollapsed={leftCollapsed}
        rightCollapsed={rightCollapsed}
        onToggleLeft={() => setLeftCollapsed((v) => !v)}
        onToggleRight={() => setRightCollapsed((v) => !v)}
        onFitToView={handleFitToView}
        onImportJson={handleTriggerImport}
        onExportSvg={handleExportSvg}
        onExportPng={handleExportPng}
        onExportJson={handleExportJson}
        onExportMermaid={handleExportMermaid}
        onToggleShortcuts={() => setShortcutsOpen((v) => !v)}
        canvasSize={canvasSize}
      />

      <div className="workspace-body">
        <PaletteSidebar
          collapsed={leftCollapsed}
          onToggleCollapse={() => setLeftCollapsed((v) => !v)}
          canvasSize={canvasSize}
        />

        <main className="canvas-stage">
          <Canvas onSizeChange={setCanvasSize} onNotify={showToast} />
          <Minimap
            open={minimapOpen}
            onToggle={() => setMinimapOpen((v) => !v)}
            canvasSize={canvasSize}
          />
        </main>

        <InspectorPanel
          collapsed={rightCollapsed}
          onToggleCollapse={() => setRightCollapsed((v) => !v)}
          onExportSvg={handleExportSvg}
          onExportPng={handleExportPng}
          onExportJson={handleExportJson}
          onExportMermaid={handleExportMermaid}
          onNotify={showToast}
        />
      </div>

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />

      {toast && (
        <div className="toast-container" role="status" aria-live="polite">
          <div className={`toast-pill ${toast.kind}`}>{toast.message}</div>
        </div>
      )}
    </div>
  );
};

export default App;
