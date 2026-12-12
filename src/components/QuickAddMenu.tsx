import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BLOCK_PALETTE, diagramStore, useDiagramStore } from '../engine';
import { BlockShapeIcon } from './PaletteSidebar';

const POPOVER_WIDTH = 240;
const POPOVER_MAX_HEIGHT = 328;
const VIEWPORT_MARGIN = 12;

export interface QuickAddMenuProps {
  boundsRef?: React.RefObject<HTMLDivElement | null>;
}

export const QuickAddMenu: React.FC<QuickAddMenuProps> = ({ boundsRef }) => {
  const prompt = useDiagramStore((s) => s.quickAddPrompt);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...BLOCK_PALETTE].sort((a, b) => {
      if (a.kind === 'group' && b.kind !== 'group') return 1;
      if (b.kind === 'group' && a.kind !== 'group') return -1;
      return 0;
    });
    if (!q) return sorted;
    return sorted.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.kind.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    if (!prompt) return;
    setQuery('');
    setActiveIndex(0);
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [prompt]);

  useEffect(() => {
    setActiveIndex((prev) => {
      if (items.length === 0) return 0;
      return Math.min(prev, items.length - 1);
    });
  }, [items.length]);

  useEffect(() => {
    if (!prompt) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && !containerRef.current.contains(target)) {
        diagramStore.closeQuickAdd();
      }
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => window.removeEventListener('pointerdown', handlePointerDown, true);
  }, [prompt]);

  if (!prompt) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const bounds = boundsRef?.current?.getBoundingClientRect();

  const minLeft = (bounds ? bounds.left : 0) + VIEWPORT_MARGIN;
  const maxLeft = Math.max(
    minLeft,
    (bounds ? bounds.right : vw) - POPOVER_WIDTH - VIEWPORT_MARGIN
  );
  const minTop = (bounds ? bounds.top : 0) + VIEWPORT_MARGIN;
  const maxTop = Math.max(
    minTop,
    (bounds ? bounds.bottom : vh) - POPOVER_MAX_HEIGHT - VIEWPORT_MARGIN
  );

  const left = Math.max(minLeft, Math.min(prompt.screenPoint.x + 8, maxLeft));
  const top = Math.max(minTop, Math.min(prompt.screenPoint.y - 24, maxTop));

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      diagramStore.closeQuickAdd();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (items.length > 0) {
        setActiveIndex((i) => (i + 1) % items.length);
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length > 0) {
        setActiveIndex((i) => (i - 1 + items.length) % items.length);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = items[activeIndex];
      if (chosen) {
        diagramStore.completeQuickAdd(chosen.kind);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className="quick-add-menu"
      role="dialog"
      aria-label="Quick Add Connected Block"
      style={{
        position: 'fixed',
        left,
        top,
        width: POPOVER_WIDTH,
        maxHeight: POPOVER_MAX_HEIGHT,
        zIndex: 60,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={handleKeyDown}
    >
      <div className="quick-add-header">
        <span>Connect Block</span>
        <kbd className="kbd" style={{ height: 16, fontSize: '9.5px' }}>
          Esc
        </kbd>
      </div>

      <input
        ref={inputRef}
        type="text"
        className="quick-add-search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIndex(0);
        }}
        placeholder="Search block type..."
        aria-label="Search block type"
      />

      <div className="quick-add-list" role="listbox">
        {items.length === 0 ? (
          <div
            style={{
              padding: '14px 8px',
              textAlign: 'center',
              fontSize: '12px',
              color: 'var(--ink-muted)',
            }}
          >
            No matching blocks
          </div>
        ) : (
          items.map((item, idx) => (
            <button
              key={item.kind}
              type="button"
              role="option"
              aria-selected={idx === activeIndex}
              className={`quick-add-item${idx === activeIndex ? ' active' : ''}`}
              style={{ justifyContent: 'flex-start' }}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => diagramStore.completeQuickAdd(item.kind)}
            >
              <BlockShapeIcon kind={item.kind} accent={item.defaultAccent} />
              <span
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  minWidth: 0,
                  flex: 1,
                }}
              >
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 550,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.name}
                </span>
                <span
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 400,
                    color: 'var(--ink-muted)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.description}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
};
