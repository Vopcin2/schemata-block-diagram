import React, { useMemo } from 'react';
import {
  ArrowLeftRight,
  Copy,
  Layers,
  Lock,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { BlockNode, RoutingMode } from '../types/diagram';
import {
  ACCENT_SWATCHES,
  diagramStore,
  getBlocksBounds,
  getPortAnchor,
  routeEdge,
  useDiagramStore,
  worldToScreen,
} from '../engine';

export interface ContextToolbarProps {
  canvasSize: { width: number; height: number };
  isInteracting: boolean;
}

const ROUTING_OPTIONS: Array<{ value: RoutingMode; label: string }> = [
  { value: 'orthogonal', label: 'Ortho' },
  { value: 'bezier', label: 'Bezier' },
  { value: 'straight', label: 'Straight' },
];

function getSwatchColor(
  swatch: string | { name?: string; value?: string; color?: string; hex?: string }
): { name: string; value: string } {
  if (typeof swatch === 'string') return { name: swatch, value: swatch };
  const value = swatch.value ?? swatch.color ?? swatch.hex ?? '#2563eb';
  return { name: swatch.name ?? value, value };
}

export const ContextToolbar: React.FC<ContextToolbarProps> = ({
  canvasSize,
  isInteracting,
}) => {
  const blocks = useDiagramStore((s) => s.document.blocks);
  const edges = useDiagramStore((s) => s.document.edges);
  const selection = useDiagramStore((s) => s.selection);
  const viewport = useDiagramStore((s) => s.viewport);
  const connectionDraft = useDiagramStore((s) => s.connectionDraft);

  const selectedBlocks = useMemo(() => {
    if (selection.blockIds.length === 0) return [];
    const idSet = new Set(selection.blockIds);
    return blocks.filter((b) => idSet.has(b.id));
  }, [blocks, selection.blockIds]);

  const singleEdge = useMemo(() => {
    if (selection.blockIds.length > 0 || selection.edgeIds.length !== 1) return null;
    return edges.find((e) => e.id === selection.edgeIds[0]) ?? null;
  }, [edges, selection.blockIds.length, selection.edgeIds]);

  const swatches = useMemo(() => ACCENT_SWATCHES.slice(0, 6).map(getSwatchColor), []);

  if (isInteracting || connectionDraft) return null;
  if (selectedBlocks.length === 0 && !singleEdge) return null;

  let anchorX = canvasSize.width / 2;
  let anchorTop = 16;
  let estHalfWidth = 148;

  if (selectedBlocks.length > 0) {
    const bounds = getBlocksBounds(selectedBlocks);
    if (!bounds) return null;
    const topCenter = worldToScreen(
      { x: bounds.x + bounds.width / 2, y: bounds.y },
      viewport
    );
    const bottomCenter = worldToScreen(
      { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height },
      viewport
    );
    anchorX = topCenter.x;
    anchorTop = topCenter.y - 48;
    if (anchorTop < 10) {
      anchorTop = bottomCenter.y + 12;
    }
    estHalfWidth = 154;
  } else if (singleEdge) {
    const routed = routeEdge(singleEdge, blocks);
    let worldMid = routed?.labelPoint ?? null;
    if (!worldMid) {
      const src = blocks.find((b) => b.id === singleEdge.sourceBlockId);
      const tgt = blocks.find((b) => b.id === singleEdge.targetBlockId);
      if (src && tgt) {
        const sp = src.ports.find((p) => p.id === singleEdge.sourcePortId);
        const tp = tgt.ports.find((p) => p.id === singleEdge.targetPortId);
        const p1 = sp
          ? getPortAnchor(src, sp).point
          : { x: src.x + src.width / 2, y: src.y + src.height / 2 };
        const p2 = tp
          ? getPortAnchor(tgt, tp).point
          : { x: tgt.x + tgt.width / 2, y: tgt.y + tgt.height / 2 };
        worldMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      }
    }
    if (!worldMid) return null;
    const screenMid = worldToScreen(worldMid, viewport);
    anchorX = screenMid.x;
    anchorTop = screenMid.y - 48;
    if (anchorTop < 10) {
      anchorTop = screenMid.y + 18;
    }
    estHalfWidth = 156;
  }

  const maxW = Math.max(canvasSize.width, 340);
  const maxH = Math.max(canvasSize.height, 200);
  const clampedLeft = Math.max(
    estHalfWidth + 10,
    Math.min(anchorX, maxW - estHalfWidth - 10)
  );
  const clampedTop = Math.max(10, Math.min(anchorTop, maxH - 48));

  // Block selection toolbar
  if (selectedBlocks.length > 0) {
    const allLocked = selectedBlocks.every((b: BlockNode) => Boolean(b.locked));
    const singleAccent =
      selectedBlocks.length === 1 ? selectedBlocks[0].accentColor.toLowerCase() : null;

    const applyAccent = (color: string) => {
      if (selectedBlocks.length === 1) {
        diagramStore.updateBlock(selectedBlocks[0].id, { accentColor: color });
      } else {
        diagramStore.updateBlocksBatch(
          selectedBlocks.map((b) => ({ id: b.id, patch: { accentColor: color } }))
        );
      }
    };

    const toggleLock = () => {
      const nextLocked = !allLocked;
      if (selectedBlocks.length === 1) {
        diagramStore.updateBlock(selectedBlocks[0].id, { locked: nextLocked });
      } else {
        diagramStore.updateBlocksBatch(
          selectedBlocks.map((b) => ({ id: b.id, patch: { locked: nextLocked } }))
        );
      }
    };

    return (
      <div
        className="context-toolbar"
        role="toolbar"
        aria-label="Selected Block Actions"
        style={{
          left: `${clampedLeft}px`,
          top: `${clampedTop}px`,
          transform: 'translateX(-50%)',
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        {swatches.map((sw) => (
          <button
            key={sw.value}
            type="button"
            className={`swatch-dot${singleAccent === sw.value.toLowerCase() ? ' active' : ''}`}
            style={{ backgroundColor: sw.value }}
            title={`Accent: ${sw.name}`}
            aria-label={`Set accent ${sw.name}`}
            onClick={() => applyAccent(sw.value)}
          />
        ))}

        <span className="context-divider" aria-hidden="true" />

        <button
          type="button"
          className="icon-btn"
          title="Duplicate (Ctrl+D)"
          aria-label="Duplicate"
          onClick={() => diagramStore.duplicateSelected()}
        >
          <Copy size={14} />
        </button>

        <button
          type="button"
          className={`icon-btn${allLocked ? ' active' : ''}`}
          title={allLocked ? 'Unlock' : 'Lock'}
          aria-label={allLocked ? 'Unlock' : 'Lock'}
          onClick={toggleLock}
        >
          {allLocked ? <Unlock size={14} /> : <Lock size={14} />}
        </button>

        <button
          type="button"
          className="icon-btn"
          title="Bring to Front"
          aria-label="Bring to Front"
          onClick={() => diagramStore.bringToFront(selectedBlocks.map((b) => b.id))}
        >
          <Layers size={14} />
        </button>

        <span className="context-divider" aria-hidden="true" />

        <button
          type="button"
          className="icon-btn danger"
          title="Delete (Del)"
          aria-label="Delete"
          onClick={() => diagramStore.deleteSelected()}
        >
          <Trash2 size={14} />
        </button>
      </div>
    );
  }

  // Single Edge selection toolbar
  if (singleEdge) {
    return (
      <div
        className="context-toolbar"
        role="toolbar"
        aria-label="Selected Edge Actions"
        style={{
          left: `${clampedLeft}px`,
          top: `${clampedTop}px`,
          transform: 'translateX(-50%)',
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="segmented-control" role="group" aria-label="Edge Routing">
          {ROUTING_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`segmented-btn${singleEdge.routing === opt.value ? ' active' : ''}`}
              onClick={() =>
                diagramStore.updateEdge(singleEdge.id, { routing: opt.value })
              }
            >
              {opt.label}
            </button>
          ))}
        </div>

        <span className="context-divider" aria-hidden="true" />

        <button
          type="button"
          className="icon-btn"
          title="Reverse Direction"
          aria-label="Reverse Direction"
          onClick={() => diagramStore.reverseEdge(singleEdge.id)}
        >
          <ArrowLeftRight size={14} />
        </button>

        <button
          type="button"
          className={`icon-btn${singleEdge.animated ? ' active' : ''}`}
          title="Toggle Signal Flow Animation"
          aria-label="Toggle Signal Flow Animation"
          aria-pressed={Boolean(singleEdge.animated)}
          onClick={() =>
            diagramStore.updateEdge(singleEdge.id, {
              animated: !singleEdge.animated,
            })
          }
        >
          <Sparkles size={14} />
        </button>

        <span className="context-divider" aria-hidden="true" />

        <button
          type="button"
          className="icon-btn danger"
          title="Delete Connection (Del)"
          aria-label="Delete Connection"
          onClick={() => diagramStore.deleteEdge(singleEdge.id)}
        >
          <Trash2 size={14} />
        </button>
      </div>
    );
  }

  return null;
};
