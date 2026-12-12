import React, { useMemo, useRef } from 'react';
import { Map as MapIcon } from 'lucide-react';
import { diagramStore, getBlocksBounds, getPortAnchor, useDiagramStore } from '../engine';

export interface MinimapProps {
  open: boolean;
  onToggle: () => void;
  canvasSize: { width: number; height: number };
}

const MAP_WIDTH = 184;
const MAP_HEIGHT = 118;
const WORLD_PAD = 120;

export const Minimap: React.FC<MinimapProps> = ({ open, onToggle, canvasSize }) => {
  const blocks = useDiagramStore((s) => s.document.blocks);
  const edges = useDiagramStore((s) => s.document.edges);
  const selection = useDiagramStore((s) => s.selection);
  const viewport = useDiagramStore((s) => s.viewport);

  const svgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef(false);

  const selectedBlockSet = useMemo(() => new Set(selection.blockIds), [selection.blockIds]);

  const blockMap = useMemo(() => {
    const map = new Map<string, (typeof blocks)[number]>();
    for (const b of blocks) map.set(b.id, b);
    return map;
  }, [blocks]);

  const safeZoom = viewport.zoom || 1;
  const viewRect = useMemo(
    () => ({
      x: -viewport.x / safeZoom,
      y: -viewport.y / safeZoom,
      width: Math.max(canvasSize.width, 1) / safeZoom,
      height: Math.max(canvasSize.height, 1) / safeZoom,
    }),
    [viewport.x, viewport.y, safeZoom, canvasSize.width, canvasSize.height]
  );

  const transform = useMemo(() => {
    const contentBounds = getBlocksBounds(blocks);

    let minX = viewRect.x;
    let minY = viewRect.y;
    let maxX = viewRect.x + viewRect.width;
    let maxY = viewRect.y + viewRect.height;

    if (contentBounds) {
      minX = Math.min(minX, contentBounds.x);
      minY = Math.min(minY, contentBounds.y);
      maxX = Math.max(maxX, contentBounds.x + contentBounds.width);
      maxY = Math.max(maxY, contentBounds.y + contentBounds.height);
    }

    minX -= WORLD_PAD;
    minY -= WORLD_PAD;
    maxX += WORLD_PAD;
    maxY += WORLD_PAD;

    const worldW = Math.max(1, maxX - minX);
    const worldH = Math.max(1, maxY - minY);

    const scale = Math.min((MAP_WIDTH - 8) / worldW, (MAP_HEIGHT - 8) / worldH);
    const offsetX = (MAP_WIDTH - worldW * scale) / 2 - minX * scale;
    const offsetY = (MAP_HEIGHT - worldH * scale) / 2 - minY * scale;

    return { scale, offsetX, offsetY };
  }, [blocks, viewRect]);

  const panToClientPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;

    const worldX = (mx - transform.offsetX) / transform.scale;
    const worldY = (my - transform.offsetY) / transform.scale;

    const current = diagramStore.getState().viewport;
    diagramStore.setViewport({
      x: canvasSize.width / 2 - worldX * current.zoom,
      y: canvasSize.height / 2 - worldY * current.zoom,
      zoom: current.zoom,
    });
  };

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    event.preventDefault();
    event.stopPropagation();
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    panToClientPoint(event.clientX, event.clientY);
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    event.preventDefault();
    panToClientPoint(event.clientX, event.clientY);
  };

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const toMapX = (wx: number) => wx * transform.scale + transform.offsetX;
  const toMapY = (wy: number) => wy * transform.scale + transform.offsetY;

  return (
    <div className="minimap-dock">
      {open && (
        <div className="minimap-panel">
          <svg
            ref={svgRef}
            width={MAP_WIDTH}
            height={MAP_HEIGHT}
            viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
            className="minimap-svg"
            role="img"
            aria-label="Diagram Minimap"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            {/* Simplified edges */}
            {edges.map((edge) => {
              const srcBlock = blockMap.get(edge.sourceBlockId);
              const tgtBlock = blockMap.get(edge.targetBlockId);
              if (!srcBlock || !tgtBlock) return null;

              const srcPort = srcBlock.ports.find((p) => p.id === edge.sourcePortId);
              const tgtPort = tgtBlock.ports.find((p) => p.id === edge.targetPortId);

              const p1 = srcPort
                ? getPortAnchor(srcBlock, srcPort).point
                : { x: srcBlock.x + srcBlock.width / 2, y: srcBlock.y + srcBlock.height / 2 };
              const p2 = tgtPort
                ? getPortAnchor(tgtBlock, tgtPort).point
                : { x: tgtBlock.x + tgtBlock.width / 2, y: tgtBlock.y + tgtBlock.height / 2 };

              return (
                <line
                  key={edge.id}
                  x1={toMapX(p1.x)}
                  y1={toMapY(p1.y)}
                  x2={toMapX(p2.x)}
                  y2={toMapY(p2.y)}
                  stroke={edge.color || 'var(--edge-default)'}
                  strokeWidth={1}
                  strokeOpacity={0.55}
                />
              );
            })}

            {/* Blocks */}
            {blocks.map((block) => {
              const x = toMapX(block.x);
              const y = toMapY(block.y);
              const w = Math.max(2.5, block.width * transform.scale);
              const h = Math.max(2, block.height * transform.scale);
              const isSelected = selectedBlockSet.has(block.id);
              const isGroup = block.kind === 'group';

              return (
                <rect
                  key={block.id}
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  rx={1.2}
                  fill={isGroup ? 'transparent' : block.accentColor}
                  fillOpacity={isGroup ? 0 : isSelected ? 0.92 : 0.72}
                  stroke={isSelected ? 'var(--ink-primary)' : block.accentColor}
                  strokeWidth={isSelected ? 1.2 : isGroup ? 0.8 : 0.4}
                  strokeDasharray={isGroup ? '2 1.5' : undefined}
                />
              );
            })}

            {/* Live Viewport Indicator */}
            <rect
              className="minimap-viewport-rect"
              x={toMapX(viewRect.x)}
              y={toMapY(viewRect.y)}
              width={Math.max(8, viewRect.width * transform.scale)}
              height={Math.max(6, viewRect.height * transform.scale)}
              rx={2}
            />
          </svg>
        </div>
      )}

      <div className="status-pill">
        <span title="Blocks in diagram">
          {blocks.length} {blocks.length === 1 ? 'block' : 'blocks'}
        </span>
        <span aria-hidden="true">·</span>
        <span title="Connections in diagram">
          {edges.length} {edges.length === 1 ? 'edge' : 'edges'}
        </span>
        <span aria-hidden="true">·</span>
        <span title="Current Zoom">{Math.round(viewport.zoom * 100)}%</span>
        <button
          type="button"
          className={`icon-btn${open ? ' active' : ''}`}
          style={{ height: 20, minWidth: 20, padding: 0, marginRight: -4 }}
          onClick={onToggle}
          title={open ? 'Hide Minimap' : 'Show Minimap'}
          aria-label={open ? 'Hide Minimap' : 'Show Minimap'}
          aria-expanded={open}
        >
          <MapIcon size={12} />
        </button>
      </div>
    </div>
  );
};
