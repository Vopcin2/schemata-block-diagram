import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileCode2,
  FileJson,
  FilePlus2,
  GitBranch,
  Grid3X3,
  Hand,
  HelpCircle,
  Image,
  Magnet,
  Maximize2,
  Moon,
  MousePointer2,
  PanelLeft,
  PanelRight,
  Redo2,
  Sun,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { GridStyle } from '../types/diagram';
import { DIAGRAM_TEMPLATES, diagramStore, useDiagramStore } from '../engine';

export interface TopBarProps {
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onFitToView: () => void;
  onImportJson: () => void;
  onExportSvg: () => void;
  onExportPng: () => void;
  onExportJson: () => void;
  onExportMermaid: () => void;
  onToggleShortcuts: () => void;
  canvasSize: { width: number; height: number };
}

const GRID_STYLE_CYCLE: GridStyle[] = ['dots', 'grid', 'none'];
const GRID_STYLE_LABEL: Record<GridStyle, string> = {
  dots: 'Dot Grid',
  grid: 'Line Grid',
  none: 'No Grid',
};

export const TopBar: React.FC<TopBarProps> = ({
  leftCollapsed,
  rightCollapsed,
  onToggleLeft,
  onToggleRight,
  onFitToView,
  onImportJson,
  onExportSvg,
  onExportPng,
  onExportJson,
  onExportMermaid,
  onToggleShortcuts,
  canvasSize,
}) => {
  const docName = useDiagramStore((s) => s.document.name);
  const settings = useDiagramStore((s) => s.document.settings);
  const toolMode = useDiagramStore((s) => s.toolMode);
  const viewport = useDiagramStore((s) => s.viewport);
  const canUndo = useDiagramStore((s) => s.canUndo);
  const canRedo = useDiagramStore((s) => s.canRedo);
  const lastSavedAt = useDiagramStore((s) => s.lastSavedAt);

  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const templatesRef = useRef<HTMLDivElement>(null);
  const exportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!templatesOpen && !exportOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (templatesOpen && templatesRef.current && !templatesRef.current.contains(target)) {
        setTemplatesOpen(false);
      }
      if (exportOpen && exportRef.current && !exportRef.current.contains(target)) {
        setExportOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTemplatesOpen(false);
        setExportOpen(false);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [templatesOpen, exportOpen]);

  const zoomCenter = {
    x: Math.max(canvasSize.width, 320) / 2,
    y: Math.max(canvasSize.height, 240) / 2,
  };

  const handleZoomOut = () => {
    diagramStore.zoomAt(1 / 1.15, zoomCenter);
  };

  const handleZoomIn = () => {
    diagramStore.zoomAt(1.15, zoomCenter);
  };

  const handleResetZoom = () => {
    if (viewport.zoom > 0) {
      diagramStore.zoomAt(1 / viewport.zoom, zoomCenter);
    }
  };

  const handleCycleGrid = () => {
    const idx = GRID_STYLE_CYCLE.indexOf(settings.gridStyle);
    const next = GRID_STYLE_CYCLE[(idx + 1) % GRID_STYLE_CYCLE.length];
    diagramStore.updateSettings({ gridStyle: next });
  };

  const handleToggleTheme = () => {
    diagramStore.updateSettings({
      theme: settings.theme === 'dark' ? 'light' : 'dark',
    });
  };

  const savedTooltip = lastSavedAt
    ? `Saved locally at ${new Date(lastSavedAt).toLocaleTimeString()}`
    : 'Saved locally';

  return (
    <header className="topbar" role="banner">
      {/* Left: Palette toggle, Logo, Document Name, Saved Pill, Templates Dropdown */}
      <div className="topbar-left">
        <button
          type="button"
          className={`icon-btn${!leftCollapsed ? ' active' : ''}`}
          onClick={onToggleLeft}
          title={leftCollapsed ? 'Show Block Palette' : 'Hide Block Palette'}
          aria-label={leftCollapsed ? 'Show Block Palette' : 'Hide Block Palette'}
          aria-pressed={!leftCollapsed}
        >
          <PanelLeft size={16} />
        </button>

        <div className="brand-mark" title="Schemata — Precision Block Diagrams">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="1.5" y="2" width="5.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.5" />
            <rect x="9" y="9.5" width="5.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.5" />
            <path
              d="M7 4.25 H11.75 V9.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <input
          type="text"
          className="doc-name-input"
          value={docName}
          onChange={(e) => diagramStore.setDocumentName(e.target.value)}
          aria-label="Document Name"
          placeholder="Untitled Diagram"
          spellCheck={false}
        />

        <span className="save-pill" title={savedTooltip}>
          Saved
        </span>

        <div className="dropdown-wrap" ref={templatesRef}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setTemplatesOpen((o) => !o);
              setExportOpen(false);
            }}
            aria-expanded={templatesOpen}
            aria-haspopup="menu"
            title="New Diagram or Template"
          >
            <FilePlus2 size={13} />
            <span>New</span>
            <ChevronDown size={12} />
          </button>

          {templatesOpen && (
            <div
              className="dropdown-menu"
              role="menu"
              style={{ left: 0, right: 'auto', minWidth: 236 }}
            >
              <div
                style={{
                  padding: '5px 9px 4px',
                  fontSize: '10.5px',
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: 'var(--ink-muted)',
                }}
              >
                New from Template
              </div>
              {DIAGRAM_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  role="menuitem"
                  className="dropdown-item"
                  style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
                  onClick={() => {
                    diagramStore.newDocument(tpl.id);
                    setTemplatesOpen(false);
                  }}
                >
                  <span style={{ fontWeight: 550 }}>{tpl.name}</span>
                  <span style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>
                    {tpl.description}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Center: Select/Pan, Undo/Redo, Snap/Grid, Zoom/Fit */}
      <div className="topbar-center">
        <div className="tool-group" role="group" aria-label="Canvas Tool">
          <button
            type="button"
            className={`icon-btn${toolMode === 'select' ? ' active' : ''}`}
            onClick={() => diagramStore.setToolMode('select')}
            title="Select Tool (V)"
            aria-label="Select Tool"
            aria-pressed={toolMode === 'select'}
          >
            <MousePointer2 size={14} />
          </button>
          <button
            type="button"
            className={`icon-btn${toolMode === 'pan' ? ' active' : ''}`}
            onClick={() => diagramStore.setToolMode('pan')}
            title="Pan Tool (H)"
            aria-label="Pan Tool"
            aria-pressed={toolMode === 'pan'}
          >
            <Hand size={14} />
          </button>
        </div>

        <span className="topbar-divider" aria-hidden="true" />

        <div className="tool-group">
          <button
            type="button"
            className="icon-btn"
            onClick={() => diagramStore.undo()}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => diagramStore.redo()}
            disabled={!canRedo}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
          >
            <Redo2 size={14} />
          </button>
        </div>

        <span className="topbar-divider" aria-hidden="true" />

        <div className="tool-group">
          <button
            type="button"
            className={`icon-btn${settings.snapToGrid ? ' active' : ''}`}
            onClick={() =>
              diagramStore.updateSettings({ snapToGrid: !settings.snapToGrid })
            }
            title={settings.snapToGrid ? 'Snap to Grid: On' : 'Snap to Grid: Off'}
            aria-label="Toggle Snap to Grid"
            aria-pressed={settings.snapToGrid}
          >
            <Magnet size={14} />
          </button>
          <button
            type="button"
            className={`icon-btn${settings.gridStyle !== 'none' ? ' active' : ''}`}
            onClick={handleCycleGrid}
            title={`Grid Style: ${GRID_STYLE_LABEL[settings.gridStyle]} (Click to cycle)`}
            aria-label="Cycle Grid Style"
          >
            <Grid3X3 size={14} />
          </button>
        </div>

        <span className="topbar-divider" aria-hidden="true" />

        <div className="tool-group">
          <button
            type="button"
            className="icon-btn"
            onClick={handleZoomOut}
            title="Zoom Out (-)"
            aria-label="Zoom Out"
          >
            <ZoomOut size={14} />
          </button>
          <button
            type="button"
            className="zoom-readout"
            onClick={handleResetZoom}
            title="Reset Zoom to 100% (Ctrl+0)"
            aria-label="Reset Zoom to 100%"
          >
            {Math.round(viewport.zoom * 100)}%
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={handleZoomIn}
            title="Zoom In (+)"
            aria-label="Zoom In"
          >
            <ZoomIn size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onFitToView}
            title="Fit Diagram to View (F)"
            aria-label="Fit Diagram to View"
          >
            <Maximize2 size={13} />
          </button>
        </div>
      </div>

      {/* Right: Export Dropdown, Import, Theme, Shortcuts, Inspector Toggle */}
      <div className="topbar-right">
        <div className="dropdown-wrap" ref={exportRef}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setExportOpen((o) => !o);
              setTemplatesOpen(false);
            }}
            aria-expanded={exportOpen}
            aria-haspopup="menu"
            title="Export Diagram"
          >
            <Download size={13} />
            <span>Export</span>
            <ChevronDown size={12} />
          </button>

          {exportOpen && (
            <div className="dropdown-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="dropdown-item"
                onClick={() => {
                  setExportOpen(false);
                  onExportSvg();
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <FileCode2 size={14} />
                  <span>Export SVG</span>
                </span>
                <span style={{ fontSize: '10.5px', color: 'var(--ink-muted)' }}>Vector</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="dropdown-item"
                onClick={() => {
                  setExportOpen(false);
                  onExportPng();
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Image size={14} />
                  <span>Export PNG</span>
                </span>
                <span style={{ fontSize: '10.5px', color: 'var(--ink-muted)' }}>2x HiDPI</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="dropdown-item"
                onClick={() => {
                  setExportOpen(false);
                  onExportJson();
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <FileJson size={14} />
                  <span>Export JSON</span>
                </span>
                <span style={{ fontSize: '10.5px', color: 'var(--ink-muted)' }}>Ctrl+S</span>
              </button>
              <div className="dropdown-sep" />
              <button
                type="button"
                role="menuitem"
                className="dropdown-item"
                onClick={() => {
                  setExportOpen(false);
                  onExportMermaid();
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <GitBranch size={14} />
                  <span>Copy Mermaid</span>
                </span>
                <span style={{ fontSize: '10.5px', color: 'var(--ink-muted)' }}>.mmd</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={onImportJson}
          title="Import JSON Diagram"
          aria-label="Import JSON Diagram"
        >
          <Upload size={15} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={handleToggleTheme}
          title={settings.theme === 'dark' ? 'Switch to Light Studio' : 'Switch to Dark Blueprint'}
          aria-label="Toggle Theme"
        >
          {settings.theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onToggleShortcuts}
          title="Keyboard Shortcuts (?)"
          aria-label="Keyboard Shortcuts"
        >
          <HelpCircle size={15} />
        </button>

        <button
          type="button"
          className={`icon-btn${!rightCollapsed ? ' active' : ''}`}
          onClick={onToggleRight}
          title={rightCollapsed ? 'Show Inspector' : 'Hide Inspector'}
          aria-label={rightCollapsed ? 'Show Inspector' : 'Hide Inspector'}
          aria-pressed={!rightCollapsed}
        >
          <PanelRight size={16} />
        </button>
      </div>
    </header>
  );
};
