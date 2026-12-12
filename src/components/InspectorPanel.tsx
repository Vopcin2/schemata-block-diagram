import React from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowLeftRight,
  BringToFront,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileCode2,
  FileJson,
  GitBranch,
  Group,
  Image,
  Lock,
  Plus,
  RotateCcw,
  SendToBack,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  AlignAction,
  BlockKind,
  BlockNode,
  BorderStyle,
  ConnectionEdge,
  GridStyle,
  LineStyle,
  MarkerType,
  PortSide,
  RoutingMode,
} from '../types/diagram';
import {
  ACCENT_SWATCHES,
  BLOCK_PALETTE,
  DIAGRAM_TEMPLATES,
  diagramStore,
  useDiagramStore,
} from '../engine';

export interface InspectorPanelProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  onExportSvg: () => void;
  onExportPng: () => void;
  onExportJson: () => void;
  onExportMermaid: () => void;
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
}

const BORDER_STYLES: Array<{ value: BorderStyle; label: string }> = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
];

const ROUTING_MODES: Array<{ value: RoutingMode; label: string }> = [
  { value: 'orthogonal', label: 'Ortho' },
  { value: 'bezier', label: 'Bezier' },
  { value: 'straight', label: 'Straight' },
];

const LINE_STYLES: Array<{ value: LineStyle; label: string }> = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
];

const MARKER_OPTIONS: Array<{ value: MarkerType; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'arrow', label: 'Arrow' },
  { value: 'open-arrow', label: 'Open Arrow' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'circle', label: 'Circle' },
];

const STROKE_WIDTHS = [1.5, 2, 2.5, 3.5];
const GRID_SIZES = [12, 16, 20, 24];
const GRID_STYLES: Array<{ value: GridStyle; label: string }> = [
  { value: 'dots', label: 'Dots' },
  { value: 'grid', label: 'Grid' },
  { value: 'none', label: 'None' },
];

const PORT_SIDES: Array<{ side: PortSide; short: string; label: string }> = [
  { side: 'top', short: 'T', label: 'Top' },
  { side: 'right', short: 'R', label: 'Right' },
  { side: 'bottom', short: 'B', label: 'Bottom' },
  { side: 'left', short: 'L', label: 'Left' },
];

function getSwatchColor(
  swatch: string | { name?: string; value?: string; color?: string; hex?: string }
): { name: string; value: string } {
  if (typeof swatch === 'string') {
    return { name: swatch, value: swatch };
  }
  const value = swatch.value ?? swatch.color ?? swatch.hex ?? '#2563eb';
  return { name: swatch.name ?? value, value };
}

function parseNumericInput(raw: string, fallback: number): number {
  const num = Number(raw);
  return Number.isFinite(num) ? num : fallback;
}

const ToggleSwitchRow: React.FC<{
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <div className="toggle-row">
    <span>{label}</span>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`toggle-switch${checked ? ' on' : ''}`}
      onClick={() => onChange(!checked)}
    />
  </div>
);

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  collapsed,
  onToggleCollapse,
  onExportSvg,
  onExportPng,
  onExportJson,
  onExportMermaid,
  onNotify,
}) => {
  const doc = useDiagramStore((s) => s.document);
  const documents = useDiagramStore((s) => s.documents);
  const selection = useDiagramStore((s) => s.selection);

  if (collapsed) {
    return (
      <aside className="inspector-panel collapsed" aria-label="Inspector">
        <div className="palette-collapsed-rail">
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleCollapse}
            title="Expand Inspector"
            aria-label="Expand Inspector"
          >
            <ChevronLeft size={15} />
          </button>
        </div>
      </aside>
    );
  }

  const selectedBlocks: BlockNode[] = selection.blockIds
    .map((id) => doc.blocks.find((b) => b.id === id))
    .filter((b): b is BlockNode => Boolean(b));

  const selectedEdges: ConnectionEdge[] = selection.edgeIds
    .map((id) => doc.edges.find((e) => e.id === id))
    .filter((e): e is ConnectionEdge => Boolean(e));

  const singleBlock =
    selectedBlocks.length === 1 && selectedEdges.length === 0 ? selectedBlocks[0] : null;
  const singleEdge =
    selectedEdges.length === 1 && selectedBlocks.length === 0 ? selectedEdges[0] : null;
  const multiBlocks = selectedBlocks.length > 1;

  const swatches = ACCENT_SWATCHES.map(getSwatchColor);

  const renderHeader = (title: string, badge?: string) => (
    <div className="sidebar-header">
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        <span className="sidebar-title">{title}</span>
        {badge && (
          <span
            style={{
              padding: '1px 6px',
              borderRadius: '9999px',
              backgroundColor: 'var(--bg-panel-subtle)',
              border: '1px solid var(--border-subtle)',
              fontFamily: 'var(--font-mono)',
              fontSize: '10px',
              color: 'var(--ink-secondary)',
              whiteSpace: 'nowrap',
            }}
          >
            {badge}
          </span>
        )}
      </div>
      <button
        type="button"
        className="icon-btn"
        style={{ height: 24, minWidth: 24, padding: 0 }}
        onClick={onToggleCollapse}
        title="Collapse Inspector"
        aria-label="Collapse Inspector"
      >
        <ChevronRight size={14} />
      </button>
    </div>
  );

  // 1. Single Block Selected
  if (singleBlock) {
    const block = singleBlock;
    return (
      <aside className="inspector-panel" aria-label="Block Inspector">
        {renderHeader('Block', block.kind)}
        <div className="inspector-scroll">
          {/* Content */}
          <section className="inspector-section">
            <div className="inspector-section-title">Content</div>
            <label className="field-row">
              <span className="field-label">Label</span>
              <input
                type="text"
                className="text-input"
                value={block.label}
                onChange={(e) =>
                  diagramStore.updateBlock(block.id, { label: e.target.value })
                }
              />
            </label>
            <label className="field-row">
              <span className="field-label">Subtitle</span>
              <input
                type="text"
                className="text-input"
                value={block.subtitle ?? ''}
                placeholder="Optional metadata"
                onChange={(e) =>
                  diagramStore.updateBlock(block.id, {
                    subtitle: e.target.value || undefined,
                  })
                }
              />
            </label>
            <label className="field-row">
              <span className="field-label">Kind</span>
              <select
                className="select-input"
                value={block.kind}
                onChange={(e) =>
                  diagramStore.updateBlock(block.id, {
                    kind: e.target.value as BlockKind,
                  })
                }
              >
                {BLOCK_PALETTE.map((item) => (
                  <option key={item.kind} value={item.kind}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </section>

          {/* Geometry */}
          <section className="inspector-section">
            <div className="inspector-section-title">Geometry</div>
            <div className="field-grid-2">
              <label className="field-row" style={{ marginBottom: 0 }}>
                <span className="field-label">X</span>
                <input
                  type="number"
                  className="num-input"
                  value={Math.round(block.x)}
                  onChange={(e) =>
                    diagramStore.updateBlock(block.id, {
                      x: parseNumericInput(e.target.value, block.x),
                    })
                  }
                />
              </label>
              <label className="field-row" style={{ marginBottom: 0 }}>
                <span className="field-label">Y</span>
                <input
                  type="number"
                  className="num-input"
                  value={Math.round(block.y)}
                  onChange={(e) =>
                    diagramStore.updateBlock(block.id, {
                      y: parseNumericInput(e.target.value, block.y),
                    })
                  }
                />
              </label>
              <label className="field-row" style={{ marginBottom: 0 }}>
                <span className="field-label">W</span>
                <input
                  type="number"
                  min={24}
                  className="num-input"
                  value={Math.round(block.width)}
                  onChange={(e) =>
                    diagramStore.resizeBlock(block.id, {
                      x: block.x,
                      y: block.y,
                      width: Math.max(24, parseNumericInput(e.target.value, block.width)),
                      height: block.height,
                    })
                  }
                />
              </label>
              <label className="field-row" style={{ marginBottom: 0 }}>
                <span className="field-label">H</span>
                <input
                  type="number"
                  min={24}
                  className="num-input"
                  value={Math.round(block.height)}
                  onChange={(e) =>
                    diagramStore.resizeBlock(block.id, {
                      x: block.x,
                      y: block.y,
                      width: block.width,
                      height: Math.max(24, parseNumericInput(e.target.value, block.height)),
                    })
                  }
                />
              </label>
            </div>
          </section>

          {/* Appearance */}
          <section className="inspector-section">
            <div className="inspector-section-title">Appearance</div>
            <div className="field-row">
              <span className="field-label">Accent Color</span>
              <div className="swatch-grid">
                {swatches.map((sw) => {
                  const active = block.accentColor.toLowerCase() === sw.value.toLowerCase();
                  return (
                    <button
                      key={sw.value}
                      type="button"
                      className={`swatch-dot${active ? ' active' : ''}`}
                      style={{ backgroundColor: sw.value }}
                      title={sw.name}
                      aria-label={`Accent ${sw.name}`}
                      onClick={() =>
                        diagramStore.updateBlock(block.id, { accentColor: sw.value })
                      }
                    />
                  );
                })}
                <input
                  type="color"
                  value={block.accentColor}
                  onChange={(e) =>
                    diagramStore.updateBlock(block.id, { accentColor: e.target.value })
                  }
                  title="Custom Color"
                  aria-label="Custom Accent Color"
                  style={{
                    width: 22,
                    height: 22,
                    padding: 0,
                    border: '1px solid var(--border-strong)',
                    borderRadius: '9999px',
                    background: 'none',
                    cursor: 'pointer',
                  }}
                />
              </div>
            </div>

            <div className="field-row">
              <span className="field-label">Border Style</span>
              <div className="segmented-control">
                {BORDER_STYLES.map((st) => (
                  <button
                    key={st.value}
                    type="button"
                    className={`segmented-btn${block.borderStyle === st.value ? ' active' : ''}`}
                    onClick={() =>
                      diagramStore.updateBlock(block.id, { borderStyle: st.value })
                    }
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Actions */}
          <section className="inspector-section">
            <div className="inspector-section-title">Actions</div>
            <div className="field-grid-2">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  diagramStore.updateBlock(block.id, { locked: !block.locked })
                }
              >
                {block.locked ? <Unlock size={12} /> : <Lock size={12} />}
                <span>{block.locked ? 'Unlock' : 'Lock'}</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => diagramStore.duplicateSelected()}
              >
                <Copy size={12} />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => diagramStore.bringToFront([block.id])}
              >
                <BringToFront size={12} />
                <span>Front</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => diagramStore.sendToBack([block.id])}
              >
                <SendToBack size={12} />
                <span>Back</span>
              </button>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              style={{
                width: '100%',
                color: 'var(--danger)',
                borderColor: 'var(--danger-soft)',
              }}
              onClick={() => diagramStore.deleteSelected()}
            >
              <Trash2 size={12} />
              <span>Delete Block</span>
            </button>
          </section>

          {/* Ports Manager */}
          <section className="inspector-section">
            <div className="inspector-section-title">
              <span>Ports</span>
              <span style={{ fontFamily: 'var(--font-mono)' }}>{block.ports.length}</span>
            </div>

            {block.ports.length === 0 ? (
              <div
                style={{
                  padding: '6px 0 8px',
                  fontSize: '11.5px',
                  color: 'var(--ink-muted)',
                }}
              >
                No ports configured.
              </div>
            ) : (
              <div className="port-list" style={{ marginBottom: 8 }}>
                {block.ports.map((port) => {
                  const pct = Math.round(port.offset * 100);
                  return (
                    <div
                      key={port.id}
                      className="port-row"
                      style={{ flexDirection: 'column', alignItems: 'stretch', gap: 5 }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <input
                          type="text"
                          className="text-input"
                          style={{ height: 24, fontSize: '11.5px', flex: 1, minWidth: 0 }}
                          value={port.label ?? ''}
                          placeholder="Label"
                          aria-label="Port label"
                          onChange={(e) =>
                            diagramStore.updatePort(block.id, port.id, {
                              label: e.target.value || undefined,
                            })
                          }
                        />
                        <div className="tool-group" role="group" aria-label="Port Side">
                          {PORT_SIDES.map((ps) => (
                            <button
                              key={ps.side}
                              type="button"
                              className={`icon-btn${port.side === ps.side ? ' active' : ''}`}
                              style={{
                                height: 20,
                                minWidth: 19,
                                padding: 0,
                                fontSize: '10px',
                                fontFamily: 'var(--font-mono)',
                              }}
                              title={ps.label}
                              onClick={() =>
                                diagramStore.updatePort(block.id, port.id, {
                                  side: ps.side,
                                })
                              }
                            >
                              {ps.short}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          className="icon-btn danger"
                          style={{ height: 22, minWidth: 22, padding: 0 }}
                          onClick={() => diagramStore.removePortFromBlock(block.id, port.id)}
                          title="Remove Port"
                          aria-label="Remove Port"
                        >
                          <X size={12} />
                        </button>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '0 2px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: '10.5px',
                            color: 'var(--ink-muted)',
                            flexShrink: 0,
                          }}
                        >
                          Pos
                        </span>
                        <input
                          type="range"
                          min={10}
                          max={90}
                          step={5}
                          value={pct}
                          aria-label="Port offset percentage"
                          style={{ flex: 1, accentColor: 'var(--accent)' }}
                          onChange={(e) =>
                            diagramStore.updatePort(block.id, port.id, {
                              offset: Number(e.target.value) / 100,
                            })
                          }
                        />
                        <span
                          style={{
                            width: 30,
                            textAlign: 'right',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '10.5px',
                            color: 'var(--ink-secondary)',
                          }}
                        >
                          {pct}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="port-side-btns" style={{ marginBottom: 0 }}>
              {PORT_SIDES.map((ps) => (
                <button
                  key={ps.side}
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: '0 4px', gap: 2, fontSize: '11px' }}
                  onClick={() => diagramStore.addPortToBlock(block.id, ps.side)}
                  title={`Add port on ${ps.label} side`}
                >
                  <Plus size={10} />
                  <span>{ps.label}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </aside>
    );
  }

  // 2. Single Edge Selected
  if (singleEdge) {
    const edge = singleEdge;
    return (
      <aside className="inspector-panel" aria-label="Connection Inspector">
        {renderHeader('Connection', edge.routing)}
        <div className="inspector-scroll">
          <section className="inspector-section">
            <div className="inspector-section-title">Label</div>
            <label className="field-row">
              <span className="field-label">Wire Label</span>
              <input
                type="text"
                className="text-input"
                value={edge.label ?? ''}
                placeholder="e.g. REST / TLS, 12V, Yes"
                onChange={(e) =>
                  diagramStore.updateEdge(edge.id, {
                    label: e.target.value || undefined,
                  })
                }
              />
            </label>
          </section>

          <section className="inspector-section">
            <div className="inspector-section-title">Routing &amp; Style</div>

            <div className="field-row">
              <span className="field-label">Routing</span>
              <div className="segmented-control">
                {ROUTING_MODES.map((rm) => (
                  <button
                    key={rm.value}
                    type="button"
                    className={`segmented-btn${edge.routing === rm.value ? ' active' : ''}`}
                    onClick={() =>
                      diagramStore.updateEdge(edge.id, { routing: rm.value })
                    }
                  >
                    {rm.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-row">
              <span className="field-label">Line Style</span>
              <div className="segmented-control">
                {LINE_STYLES.map((ls) => (
                  <button
                    key={ls.value}
                    type="button"
                    className={`segmented-btn${edge.lineStyle === ls.value ? ' active' : ''}`}
                    onClick={() =>
                      diagramStore.updateEdge(edge.id, { lineStyle: ls.value })
                    }
                  >
                    {ls.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-row">
              <span className="field-label">Stroke Width</span>
              <div className="segmented-control">
                {STROKE_WIDTHS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    className={`segmented-btn${edge.strokeWidth === w ? ' active' : ''}`}
                    onClick={() =>
                      diagramStore.updateEdge(edge.id, { strokeWidth: w })
                    }
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="inspector-section">
            <div className="inspector-section-title">Markers</div>
            <div className="field-grid-2">
              <label className="field-row" style={{ marginBottom: 0 }}>
                <span className="field-label">Start</span>
                <select
                  className="select-input"
                  value={edge.startMarker}
                  onChange={(e) =>
                    diagramStore.updateEdge(edge.id, {
                      startMarker: e.target.value as MarkerType,
                    })
                  }
                >
                  {MARKER_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-row" style={{ marginBottom: 0 }}>
                <span className="field-label">End</span>
                <select
                  className="select-input"
                  value={edge.endMarker}
                  onChange={(e) =>
                    diagramStore.updateEdge(edge.id, {
                      endMarker: e.target.value as MarkerType,
                    })
                  }
                >
                  {MARKER_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          <section className="inspector-section">
            <div className="inspector-section-title">Appearance</div>
            <div className="field-row">
              <span className="field-label">Wire Color</span>
              <div className="swatch-grid">
                {swatches.map((sw) => {
                  const active = edge.color?.toLowerCase() === sw.value.toLowerCase();
                  return (
                    <button
                      key={sw.value}
                      type="button"
                      className={`swatch-dot${active ? ' active' : ''}`}
                      style={{ backgroundColor: sw.value }}
                      title={sw.name}
                      aria-label={`Wire color ${sw.name}`}
                      onClick={() =>
                        diagramStore.updateEdge(edge.id, { color: sw.value })
                      }
                    />
                  );
                })}
                <button
                  type="button"
                  className={`btn btn-sm${!edge.color ? ' btn-primary' : ''}`}
                  style={{ height: 22, padding: '0 7px', fontSize: '10.5px' }}
                  title="Reset to theme wire color"
                  onClick={() =>
                    diagramStore.updateEdge(edge.id, { color: undefined })
                  }
                >
                  Auto
                </button>
              </div>
            </div>

            <ToggleSwitchRow
              label="Animated Signal Flow"
              checked={Boolean(edge.animated)}
              onChange={(next) =>
                diagramStore.updateEdge(edge.id, { animated: next })
              }
            />
          </section>

          <section className="inspector-section">
            <div className="inspector-section-title">Actions</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm"
                style={{ width: '100%' }}
                onClick={() => diagramStore.reverseEdge(edge.id)}
              >
                <ArrowLeftRight size={12} />
                <span>Reverse Direction</span>
              </button>
              {edge.bendOffset !== undefined && edge.bendOffset !== 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ width: '100%' }}
                  onClick={() =>
                    diagramStore.updateEdge(edge.id, { bendOffset: 0 })
                  }
                >
                  <RotateCcw size={12} />
                  <span>Reset Bend Offset</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  width: '100%',
                  color: 'var(--danger)',
                  borderColor: 'var(--danger-soft)',
                }}
                onClick={() => diagramStore.deleteEdge(edge.id)}
              >
                <Trash2 size={12} />
                <span>Delete Connection</span>
              </button>
            </div>
          </section>
        </div>
      </aside>
    );
  }

  // 3. Multiple Blocks Selected
  if (multiBlocks) {
    const alignItems: Array<{
      action: AlignAction;
      title: string;
      icon: React.ReactNode;
    }> = [
      { action: 'left', title: 'Align Left', icon: <AlignStartVertical size={14} /> },
      { action: 'center-x', title: 'Align Center X', icon: <AlignCenterVertical size={14} /> },
      { action: 'right', title: 'Align Right', icon: <AlignEndVertical size={14} /> },
      { action: 'top', title: 'Align Top', icon: <AlignStartHorizontal size={14} /> },
      { action: 'center-y', title: 'Align Center Y', icon: <AlignCenterHorizontal size={14} /> },
      { action: 'bottom', title: 'Align Bottom', icon: <AlignEndHorizontal size={14} /> },
    ];

    return (
      <aside className="inspector-panel" aria-label="Multi-Selection Inspector">
        {renderHeader('Selection', `${selectedBlocks.length} blocks`)}
        <div className="inspector-scroll">
          <section className="inspector-section">
            <div className="inspector-section-title">Align &amp; Distribute</div>
            <div className="align-grid" style={{ marginBottom: 6 }}>
              {alignItems.map((item) => (
                <button
                  key={item.action}
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: 0 }}
                  title={item.title}
                  aria-label={item.title}
                  onClick={() => diagramStore.alignSelected(item.action)}
                >
                  {item.icon}
                </button>
              ))}
            </div>
            <div className="field-grid-2" style={{ marginBottom: 0 }}>
              <button
                type="button"
                className="btn btn-sm"
                title="Distribute Horizontally"
                onClick={() => diagramStore.alignSelected('distribute-x')}
              >
                <AlignHorizontalDistributeCenter size={12} />
                <span>Distribute X</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                title="Distribute Vertically"
                onClick={() => diagramStore.alignSelected('distribute-y')}
              >
                <AlignVerticalDistributeCenter size={12} />
                <span>Distribute Y</span>
              </button>
            </div>
          </section>

          <section className="inspector-section">
            <div className="inspector-section-title">Container</div>
            <button
              type="button"
              className="btn btn-sm"
              style={{ width: '100%' }}
              onClick={() => {
                const group = diagramStore.groupSelected();
                if (group) {
                  onNotify('Grouped selection into container', 'success');
                }
              }}
            >
              <Group size={13} />
              <span>Group into Container</span>
            </button>
          </section>

          <section className="inspector-section">
            <div className="inspector-section-title">Batch Accent Color</div>
            <div className="swatch-grid">
              {swatches.map((sw) => (
                <button
                  key={sw.value}
                  type="button"
                  className="swatch-dot"
                  style={{ backgroundColor: sw.value }}
                  title={`Apply ${sw.name} to all selected`}
                  aria-label={`Apply ${sw.name}`}
                  onClick={() =>
                    diagramStore.updateBlocksBatch(
                      selectedBlocks.map((b) => ({
                        id: b.id,
                        patch: { accentColor: sw.value },
                      }))
                    )
                  }
                />
              ))}
            </div>
          </section>

          <section className="inspector-section">
            <div className="inspector-section-title">Actions</div>
            <div className="field-grid-2" style={{ marginBottom: 0 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => diagramStore.duplicateSelected()}
              >
                <Copy size={12} />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  color: 'var(--danger)',
                  borderColor: 'var(--danger-soft)',
                }}
                onClick={() => diagramStore.deleteSelected()}
              >
                <Trash2 size={12} />
                <span>Delete</span>
              </button>
            </div>
          </section>
        </div>
      </aside>
    );
  }

  // 4. Canvas & Document Inspector (nothing selected)
  const settings = doc.settings;

  return (
    <aside className="inspector-panel" aria-label="Document & Canvas Inspector">
      {renderHeader('Canvas')}
      <div className="inspector-scroll">
        <section className="inspector-section">
          <div className="inspector-section-title">Document</div>
          <label className="field-row">
            <span className="field-label">Name</span>
            <input
              type="text"
              className="text-input"
              value={doc.name}
              onChange={(e) => diagramStore.setDocumentName(e.target.value)}
            />
          </label>
        </section>

        <section className="inspector-section">
          <div className="inspector-section-title">
            <span>Saved Diagrams</span>
            <span style={{ fontFamily: 'var(--font-mono)' }}>{documents.length}</span>
          </div>
          <div className="doc-list" style={{ marginBottom: 8 }}>
            {documents.map((meta) => {
              const isCurrent = meta.id === doc.id;
              return (
                <div
                  key={meta.id}
                  className={`doc-item${isCurrent ? ' active' : ''}`}
                  style={{ padding: '4px 6px' }}
                >
                  <button
                    type="button"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      flex: 1,
                      minWidth: 0,
                      textAlign: 'left',
                    }}
                    onClick={() => {
                      if (!isCurrent) {
                        diagramStore.loadDocumentById(meta.id);
                      }
                    }}
                  >
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {meta.name || 'Untitled'}
                    </span>
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '10.5px',
                        color: 'var(--ink-muted)',
                        flexShrink: 0,
                      }}
                    >
                      {meta.blockCount}b·{meta.edgeCount}e
                    </span>
                  </button>
                  {documents.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn danger"
                      style={{ height: 22, minWidth: 22, padding: 0 }}
                      title="Delete Diagram"
                      aria-label={`Delete ${meta.name}`}
                      onClick={() => {
                        diagramStore.deleteDocumentById(meta.id);
                        onNotify('Deleted diagram', 'info');
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <label className="field-row">
            <span className="field-label">New from Template</span>
            <select
              className="select-input"
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  diagramStore.newDocument(e.target.value);
                  onNotify('Created diagram from template', 'success');
                }
              }}
            >
              <option value="" disabled>
                Choose a template...
              </option>
              {DIAGRAM_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
          </label>
        </section>

        <section className="inspector-section">
          <div className="inspector-section-title">Canvas Settings</div>

          <div className="field-row">
            <span className="field-label">Grid Style</span>
            <div className="segmented-control">
              {GRID_STYLES.map((gs) => (
                <button
                  key={gs.value}
                  type="button"
                  className={`segmented-btn${settings.gridStyle === gs.value ? ' active' : ''}`}
                  onClick={() =>
                    diagramStore.updateSettings({ gridStyle: gs.value })
                  }
                >
                  {gs.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field-row">
            <span className="field-label">Grid Size</span>
            <div className="segmented-control">
              {GRID_SIZES.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  className={`segmented-btn${settings.gridSize === sz ? ' active' : ''}`}
                  onClick={() => diagramStore.updateSettings({ gridSize: sz })}
                >
                  {sz}px
                </button>
              ))}
            </div>
          </div>

          <div className="field-row">
            <span className="field-label">Default Routing</span>
            <div className="segmented-control">
              {ROUTING_MODES.map((rm) => (
                <button
                  key={rm.value}
                  type="button"
                  className={`segmented-btn${settings.defaultRouting === rm.value ? ' active' : ''}`}
                  onClick={() =>
                    diagramStore.updateSettings({ defaultRouting: rm.value })
                  }
                >
                  {rm.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ marginTop: 4 }}>
            <ToggleSwitchRow
              label="Snap to Grid"
              checked={settings.snapToGrid}
              onChange={(snapToGrid) => diagramStore.updateSettings({ snapToGrid })}
            />
            <ToggleSwitchRow
              label="Smart Guides"
              checked={settings.smartGuides}
              onChange={(smartGuides) => diagramStore.updateSettings({ smartGuides })}
            />
            <ToggleSwitchRow
              label="Crossing Halos"
              checked={settings.showCrossingHalos}
              onChange={(showCrossingHalos) =>
                diagramStore.updateSettings({ showCrossingHalos })
              }
            />
            <ToggleSwitchRow
              label="Snap Click Sound"
              checked={settings.soundEffects}
              onChange={(soundEffects) => diagramStore.updateSettings({ soundEffects })}
            />
          </div>
        </section>

        <section className="inspector-section">
          <div className="inspector-section-title">Quick Export</div>
          <div className="export-grid">
            <button type="button" className="btn btn-sm" onClick={onExportSvg}>
              <FileCode2 size={12} />
              <span>SVG</span>
            </button>
            <button type="button" className="btn btn-sm" onClick={onExportPng}>
              <Image size={12} />
              <span>PNG</span>
            </button>
            <button type="button" className="btn btn-sm" onClick={onExportJson}>
              <FileJson size={12} />
              <span>JSON</span>
            </button>
            <button type="button" className="btn btn-sm" onClick={onExportMermaid}>
              <GitBranch size={12} />
              <span>Mermaid</span>
            </button>
          </div>
        </section>
      </div>
    </aside>
  );
};
