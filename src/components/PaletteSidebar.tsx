import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import type { BlockKind, PaletteItem } from '../types/diagram';
import { BLOCK_PALETTE, diagramStore, screenToWorld, snapValueToGrid } from '../engine';

export interface PaletteSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  canvasSize: { width: number; height: number };
}

export interface BlockShapeIconProps {
  kind: BlockKind;
  accent?: string;
  className?: string;
}

export const BlockShapeIcon: React.FC<BlockShapeIconProps> = ({
  kind,
  accent = '#2563eb',
  className,
}) => {
  const stroke = accent;
  const fill = `${accent}1A`;

  const renderShape = () => {
    switch (kind) {
      case 'process':
        return (
          <>
            <rect x="2" y="3" width="24" height="14" rx="2.5" fill={fill} stroke={stroke} strokeWidth="1.4" />
            <line x1="2.5" y1="5.2" x2="25.5" y2="5.2" stroke={stroke} strokeWidth="1.6" />
          </>
        );
      case 'system':
        return (
          <>
            <rect x="2" y="2.5" width="24" height="15" rx="2" fill={fill} stroke={stroke} strokeWidth="1.4" />
            <line x1="6" y1="2.5" x2="6" y2="17.5" stroke={stroke} strokeWidth="1.2" />
            <line x1="22" y1="2.5" x2="22" y2="17.5" stroke={stroke} strokeWidth="1.2" />
          </>
        );
      case 'io':
        return (
          <polygon
            points="6,3 26,3 22,17 2,17"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        );
      case 'decision':
        return (
          <polygon
            points="14,2 26,10 14,18 2,10"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        );
      case 'database':
        return (
          <>
            <path
              d="M5 5.5 C5 3.6 9 2.5 14 2.5 C19 2.5 23 3.6 23 5.5 L23 14.5 C23 16.4 19 17.5 14 17.5 C9 17.5 5 16.4 5 14.5 Z"
              fill={fill}
              stroke={stroke}
              strokeWidth="1.4"
            />
            <ellipse cx="14" cy="5.5" rx="9" ry="2.6" fill="none" stroke={stroke} strokeWidth="1.2" />
          </>
        );
      case 'queue':
        return (
          <>
            <rect x="2" y="4" width="24" height="12" rx="2" fill={fill} stroke={stroke} strokeWidth="1.4" />
            <line x1="8" y1="4" x2="8" y2="16" stroke={stroke} strokeWidth="1.1" />
            <line x1="14" y1="4" x2="14" y2="16" stroke={stroke} strokeWidth="1.1" />
            <line x1="20" y1="4" x2="20" y2="16" stroke={stroke} strokeWidth="1.1" />
          </>
        );
      case 'terminal':
        return (
          <rect x="2" y="4" width="24" height="12" rx="6" fill={fill} stroke={stroke} strokeWidth="1.4" />
        );
      case 'service':
        return (
          <>
            <rect x="2" y="3" width="24" height="14" rx="2.5" fill={fill} stroke={stroke} strokeWidth="1.4" />
            <rect x="2" y="3" width="3.5" height="14" rx="1" fill={stroke} />
          </>
        );
      case 'cloud':
        return (
          <path
            d="M8.5 16.5 H20.5 C23 16.5 25 14.7 25 12.4 C25 10.3 23.3 8.6 21.1 8.4 C20.4 5.5 17.8 3.5 14.6 3.5 C11.5 3.5 9 5.5 8.4 8.2 C5.4 8.5 3 10.6 3 13 C3 15 4.8 16.5 8.5 16.5 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        );
      case 'junction':
        return (
          <>
            <line x1="3" y1="10" x2="9" y2="10" stroke={stroke} strokeWidth="1.3" />
            <line x1="19" y1="10" x2="25" y2="10" stroke={stroke} strokeWidth="1.3" />
            <line x1="14" y1="2.5" x2="14" y2="5.5" stroke={stroke} strokeWidth="1.3" />
            <line x1="14" y1="14.5" x2="14" y2="17.5" stroke={stroke} strokeWidth="1.3" />
            <circle cx="14" cy="10" r="4.8" fill={fill} stroke={stroke} strokeWidth="1.5" />
          </>
        );
      case 'group':
        return (
          <>
            <rect
              x="2"
              y="3"
              width="24"
              height="14"
              rx="2"
              fill={fill}
              stroke={stroke}
              strokeWidth="1.3"
              strokeDasharray="3 2"
            />
            <rect x="4" y="5" width="8" height="2.4" rx="0.8" fill={stroke} opacity="0.75" />
          </>
        );
      case 'note':
        return (
          <>
            <path
              d="M4 2.5 H19 L24 7.5 V17.5 H4 Z"
              fill={fill}
              stroke={stroke}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path d="M19 2.5 V7.5 H24" fill="none" stroke={stroke} strokeWidth="1.2" strokeLinejoin="round" />
          </>
        );
    }
  };

  return (
    <svg
      width="28"
      height="20"
      viewBox="0 0 28 20"
      className={className}
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      {renderShape()}
    </svg>
  );
};

const CATEGORIES: Array<PaletteItem['category']> = ['Core', 'Engineering', 'Annotation'];
const RAIL_KINDS: BlockKind[] = [
  'process',
  'system',
  'io',
  'decision',
  'database',
  'service',
  'group',
  'note',
];

export const PaletteSidebar: React.FC<PaletteSidebarProps> = ({
  collapsed,
  onToggleCollapse,
  canvasSize,
}) => {
  const [query, setQuery] = useState('');

  const handleInsertBlock = (item: PaletteItem) => {
    const state = diagramStore.getState();
    const center = screenToWorld(
      {
        x: Math.max(canvasSize.width, 320) / 2,
        y: Math.max(canvasSize.height, 240) / 2,
      },
      state.viewport
    );

    let x = center.x - item.defaultWidth / 2;
    let y = center.y - item.defaultHeight / 2;
    const { snapToGrid, gridSize } = state.document.settings;

    if (snapToGrid) {
      x = snapValueToGrid(x, gridSize);
      y = snapValueToGrid(y, gridSize);
    }

    const stagger = snapToGrid ? Math.max(gridSize * 2, 24) : 24;
    let attempts = 0;
    while (
      attempts < 12 &&
      state.document.blocks.some(
        (b) => Math.abs(b.x - x) < 12 && Math.abs(b.y - y) < 12
      )
    ) {
      x += stagger;
      y += stagger;
      attempts += 1;
    }

    diagramStore.addBlock(item.kind, x, y);
  };

  const handleDragStart = (event: React.DragEvent, kind: BlockKind) => {
    event.dataTransfer.setData('application/x-schemata-block', kind);
    event.dataTransfer.effectAllowed = 'copy';
  };

  const filteredByCategory = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CATEGORIES.map((category) => {
      const items = BLOCK_PALETTE.filter((item) => {
        if (item.category !== category) return false;
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.kind.toLowerCase().includes(q)
        );
      });
      return { category, items };
    }).filter((group) => group.items.length > 0);
  }, [query]);

  const railItems = useMemo(
    () =>
      RAIL_KINDS.map((kind) => BLOCK_PALETTE.find((p) => p.kind === kind)).filter(
        (p): p is PaletteItem => Boolean(p)
      ),
    []
  );

  if (collapsed) {
    return (
      <aside className="palette-sidebar collapsed" aria-label="Block Palette">
        <div className="palette-collapsed-rail">
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleCollapse}
            title="Expand Block Palette"
            aria-label="Expand Block Palette"
          >
            <ChevronRight size={15} />
          </button>
          <div
            style={{
              width: 22,
              height: 1,
              backgroundColor: 'var(--border-subtle)',
              margin: '2px 0',
            }}
          />
          {railItems.map((item) => (
            <button
              key={item.kind}
              type="button"
              className="icon-btn"
              style={{ width: 32, height: 28, padding: 2 }}
              draggable
              onDragStart={(e) => handleDragStart(e, item.kind)}
              onClick={() => handleInsertBlock(item)}
              title={`${item.name} — Click or drag onto canvas`}
              aria-label={`Add ${item.name}`}
            >
              <BlockShapeIcon kind={item.kind} accent={item.defaultAccent} />
            </button>
          ))}
        </div>
      </aside>
    );
  }

  return (
    <aside className="palette-sidebar" aria-label="Block Palette">
      <div className="sidebar-header">
        <span className="sidebar-title">Components</span>
        <button
          type="button"
          className="icon-btn"
          style={{ height: 24, minWidth: 24, padding: 0 }}
          onClick={onToggleCollapse}
          title="Collapse Palette"
          aria-label="Collapse Palette"
        >
          <ChevronLeft size={14} />
        </button>
      </div>

      <div className="palette-search-wrap">
        <Search size={13} />
        <input
          type="text"
          className="palette-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter blocks..."
          aria-label="Filter blocks"
          style={query ? { paddingRight: 24 } : undefined}
        />
        {query && (
          <button
            type="button"
            className="icon-btn"
            style={{
              position: 'absolute',
              right: 14,
              top: '50%',
              transform: 'translateY(-50%)',
              width: 20,
              minWidth: 20,
              height: 20,
              padding: 0,
            }}
            onClick={() => setQuery('')}
            aria-label="Clear filter"
          >
            <X size={12} />
          </button>
        )}
      </div>

      <div className="palette-scroll">
        {filteredByCategory.length === 0 ? (
          <div
            style={{
              padding: '20px 8px',
              textAlign: 'center',
              fontSize: '12px',
              color: 'var(--ink-muted)',
            }}
          >
            No matching blocks
          </div>
        ) : (
          filteredByCategory.map(({ category, items }) => (
            <section key={category} className="palette-group">
              <div className="palette-group-title">{category}</div>
              <div className="palette-grid">
                {items.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    className="palette-card"
                    draggable
                    onDragStart={(e) => handleDragStart(e, item.kind)}
                    onClick={() => handleInsertBlock(item)}
                    title={item.description}
                  >
                    <div className="palette-card-preview">
                      <BlockShapeIcon kind={item.kind} accent={item.defaultAccent} />
                    </div>
                    <span className="palette-card-name">{item.name}</span>
                    <span className="palette-card-desc">{item.description}</span>
                  </button>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </aside>
  );
};
