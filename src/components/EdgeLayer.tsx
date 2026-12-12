import React, { useMemo } from 'react';
import type {
  BlockNode,
  ConnectionDraft,
  ConnectionEdge,
  DraggableSegment,
  MarkerType,
  RoutedEdge,
  RoutingMode,
} from '../types/diagram';
import { getPortAnchor, routeDraftConnection, routeEdge } from '../engine';

export interface EdgeLayerProps {
  blocks: BlockNode[];
  edges: ConnectionEdge[];
  selectedEdgeIds: string[];
  connectionDraft: ConnectionDraft | null;
  defaultRouting: RoutingMode;
  showCrossingHalos: boolean;
  editingEdgeId: string | null;
  justConnectedEdgeId: string | null;
  onEdgePointerDown: (e: React.PointerEvent, edge: ConnectionEdge) => void;
  onEdgeDoubleClick: (e: React.MouseEvent, edge: ConnectionEdge, routed: RoutedEdge) => void;
  onEdgeRewireStart: (
    e: React.PointerEvent,
    edge: ConnectionEdge,
    end: 'source' | 'target'
  ) => void;
  onEdgeBendStart: (
    e: React.PointerEvent,
    edge: ConnectionEdge,
    segment: DraggableSegment
  ) => void;
}

function sanitizeMarkerId(color: string): string {
  return color.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function getMarkerUrl(marker: MarkerType, colorKey: string): string | undefined {
  if (marker === 'none') return undefined;
  return `url(#mk-${marker}-${colorKey})`;
}

function getLineDasharray(edge: ConnectionEdge): string | undefined {
  if (edge.animated) {
    return edge.lineStyle === 'dotted' ? '2 6' : '7 5';
  }
  if (edge.lineStyle === 'dashed') return '7 5';
  if (edge.lineStyle === 'dotted') return '2 4';
  return undefined;
}

function renderMarkerDefsForColor(color: string, colorKey: string) {
  return (
    <React.Fragment key={colorKey}>
      <marker
        id={`mk-arrow-${colorKey}`}
        viewBox="0 0 10 10"
        refX="8.5"
        refY="5"
        markerWidth="6.5"
        markerHeight="6.5"
        orient="auto-start-reverse"
        markerUnits="strokeWidth"
      >
        <path d="M 1 1.6 L 9 5 L 1 8.4 L 2.8 5 Z" fill={color} />
      </marker>
      <marker
        id={`mk-open-arrow-${colorKey}`}
        viewBox="0 0 10 10"
        refX="8.2"
        refY="5"
        markerWidth="6.5"
        markerHeight="6.5"
        orient="auto-start-reverse"
        markerUnits="strokeWidth"
      >
        <path
          d="M 1.6 1.8 L 8.5 5 L 1.6 8.2"
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </marker>
      <marker
        id={`mk-diamond-${colorKey}`}
        viewBox="0 0 10 10"
        refX="8.5"
        refY="5"
        markerWidth="7"
        markerHeight="7"
        orient="auto-start-reverse"
        markerUnits="strokeWidth"
      >
        <path d="M 1 5 L 5 2 L 9 5 L 5 8 Z" fill={color} />
      </marker>
      <marker
        id={`mk-circle-${colorKey}`}
        viewBox="0 0 10 10"
        refX="5"
        refY="5"
        markerWidth="5.5"
        markerHeight="5.5"
        orient="auto-start-reverse"
        markerUnits="strokeWidth"
      >
        <circle cx="5" cy="5" r="3" fill={color} />
      </marker>
    </React.Fragment>
  );
}

export const EdgeLayer: React.FC<EdgeLayerProps> = React.memo(
  ({
    blocks,
    edges,
    selectedEdgeIds,
    connectionDraft,
    defaultRouting,
    showCrossingHalos,
    editingEdgeId,
    justConnectedEdgeId,
    onEdgePointerDown,
    onEdgeDoubleClick,
    onEdgeRewireStart,
    onEdgeBendStart,
  }) => {
    const selectedSet = useMemo(() => new Set(selectedEdgeIds), [selectedEdgeIds]);

    const routedEntries = useMemo(() => {
      const list: Array<{ edge: ConnectionEdge; routed: RoutedEdge }> = [];
      for (const edge of edges) {
        const routed = routeEdge(edge, blocks);
        if (routed && routed.svgPath) {
          list.push({ edge, routed });
        }
      }
      return list;
    }, [edges, blocks]);

    const draftRouted = useMemo(() => {
      if (!connectionDraft) return null;
      const sourceBlock = blocks.find((b) => b.id === connectionDraft.sourceBlockId);
      if (!sourceBlock) return null;
      const sourcePort = sourceBlock.ports.find((p) => p.id === connectionDraft.sourcePortId);
      if (!sourcePort) return null;

      const sourceAnchor = getPortAnchor(sourceBlock, sourcePort);
      const snapped = connectionDraft.snappedTarget;
      const targetPoint = snapped ? snapped.point : connectionDraft.cursorWorld;
      const targetNormal = snapped ? snapped.normal : null;
      const rewiringEdge = connectionDraft.rewiringEdgeId
        ? edges.find((e) => e.id === connectionDraft.rewiringEdgeId)
        : undefined;
      const routing = rewiringEdge?.routing ?? defaultRouting;

      return routeDraftConnection(sourceAnchor, targetPoint, targetNormal, routing, blocks);
    }, [connectionDraft, blocks, edges, defaultRouting]);

    // Collect distinct colors for crisp SVG marker defs
    const markerColors = useMemo(() => {
      const map = new Map<string, string>();
      map.set('default', 'var(--edge-default)');
      map.set('accent', 'var(--accent)');
      for (const { edge } of routedEntries) {
        if (edge.color) {
          map.set(sanitizeMarkerId(edge.color), edge.color);
        }
      }
      return Array.from(map.entries());
    }, [routedEntries]);

    return (
      <svg className="canvas-edges-svg" aria-label="Diagram Connections">
        <defs>
          {markerColors.map(([key, color]) => renderMarkerDefsForColor(color, key))}
        </defs>

        {routedEntries.map(({ edge, routed }) => {
          const isSelected = selectedSet.has(edge.id);
          const isRewiringThis = connectionDraft?.rewiringEdgeId === edge.id;
          const isFlashing = justConnectedEdgeId === edge.id;

          const colorKey = isSelected
            ? 'accent'
            : edge.color
              ? sanitizeMarkerId(edge.color)
              : 'default';
          const strokeColor = isSelected
            ? 'var(--accent)'
            : edge.color || 'var(--edge-default)';
          const strokeWidth = isSelected ? Math.max(edge.strokeWidth, 2.2) : edge.strokeWidth;
          const dashArray = getLineDasharray(edge);

          const labelText = edge.label?.trim();
          const estLabelWidth = labelText ? Math.max(38, labelText.length * 6.8 + 16) : 0;

          return (
            <g
              key={edge.id}
              className={`edge-group${isSelected ? ' selected' : ''}${isRewiringThis ? ' rewiring' : ''}`}
              data-edge-id={edge.id}
            >
              {/* Crisp crossing halo under-stroke */}
              {showCrossingHalos && (
                <path
                  className="edge-halo"
                  d={routed.svgPath}
                  fill="none"
                  stroke="var(--edge-halo)"
                  strokeWidth={strokeWidth + 6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Generous invisible 16px hit target */}
              <path
                className="edge-hit"
                d={routed.svgPath}
                fill="none"
                stroke="transparent"
                strokeWidth={16}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onEdgePointerDown(e, edge);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onEdgeDoubleClick(e, edge, routed);
                }}
              />

              {/* Subtle glow underneath selected wire */}
              {isSelected && (
                <path
                  className="edge-selection-glow"
                  d={routed.svgPath}
                  fill="none"
                  stroke="var(--accent-ring)"
                  strokeWidth={strokeWidth + 5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Visible precision wire */}
              <path
                className={[
                  'edge-path',
                  isSelected ? 'selected' : '',
                  edge.animated ? 'animated' : '',
                  isFlashing ? 'just-connected' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                d={routed.svgPath}
                fill="none"
                stroke={strokeColor}
                strokeWidth={strokeWidth}
                strokeDasharray={dashArray}
                strokeLinecap="round"
                strokeLinejoin="round"
                markerStart={getMarkerUrl(edge.startMarker, colorKey)}
                markerEnd={getMarkerUrl(edge.endMarker, colorKey)}
              />

              {/* Crisp wire label badge */}
              {labelText && editingEdgeId !== edge.id && (
                <g
                  className="edge-label-group"
                  transform={`translate(${routed.labelPoint.x}, ${routed.labelPoint.y})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onEdgePointerDown(e, edge);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onEdgeDoubleClick(e, edge, routed);
                  }}
                >
                  <rect
                    className="edge-label-pill"
                    x={-estLabelWidth / 2}
                    y={-11}
                    width={estLabelWidth}
                    height={22}
                    rx={6}
                    ry={6}
                  />
                  <text
                    className="edge-label-text"
                    x={0}
                    y={0.5}
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {labelText}
                  </text>
                </g>
              )}

              {/* Selected Edge Precision Handles: Source/Target Rewire + Orthogonal Bend */}
              {isSelected && !isRewiringThis && (
                <>
                  {routed.draggableSegment && (
                    <g
                      className={`edge-bend-handle axis-${routed.draggableSegment.axis}`}
                      transform={`translate(${routed.draggableSegment.midpoint.x}, ${routed.draggableSegment.midpoint.y})`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onEdgeBendStart(e, edge, routed.draggableSegment!);
                      }}
                    >
                      <rect
                        x={routed.draggableSegment.axis === 'x' ? -5 : -11}
                        y={routed.draggableSegment.axis === 'x' ? -11 : -5}
                        width={routed.draggableSegment.axis === 'x' ? 10 : 22}
                        height={routed.draggableSegment.axis === 'x' ? 22 : 10}
                        rx={5}
                        ry={5}
                      />
                    </g>
                  )}

                  <circle
                    className="edge-end-handle"
                    cx={routed.startPoint.x}
                    cy={routed.startPoint.y}
                    r={5.5}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onEdgeRewireStart(e, edge, 'source');
                    }}
                  >
                    <title>Drag to rewire source port</title>
                  </circle>

                  <circle
                    className="edge-end-handle"
                    cx={routed.endPoint.x}
                    cy={routed.endPoint.y}
                    r={5.5}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onEdgeRewireStart(e, edge, 'target');
                    }}
                  >
                    <title>Drag to rewire target port</title>
                  </circle>
                </>
              )}
            </g>
          );
        })}

        {/* Live Magnetic Routed Preview Wire */}
        {connectionDraft && draftRouted && draftRouted.svgPath && (
          <g className="edge-draft-group">
            <path
              className="edge-draft-glow"
              d={draftRouted.svgPath}
              fill="none"
              stroke="var(--accent-ring)"
              strokeWidth={6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              className={`edge-draft-path${connectionDraft.snappedTarget ? ' snapped' : ''}`}
              d={draftRouted.svgPath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={2.2}
              strokeDasharray={connectionDraft.snappedTarget ? undefined : '6 4'}
              strokeLinecap="round"
              strokeLinejoin="round"
              markerEnd="url(#mk-arrow-accent)"
            />
            {connectionDraft.snappedTarget ? (
              <g
                transform={`translate(${connectionDraft.snappedTarget.point.x}, ${connectionDraft.snappedTarget.point.y})`}
              >
                <circle className="draft-snap-reticle" r={10} fill="none" stroke="var(--accent)" strokeWidth={1.5} />
                <circle r={4} fill="var(--accent)" />
              </g>
            ) : (
              <circle
                cx={connectionDraft.cursorWorld.x}
                cy={connectionDraft.cursorWorld.y}
                r={3.5}
                fill="var(--accent)"
                opacity={0.75}
              />
            )}
          </g>
        )}
      </svg>
    );
  }
);

EdgeLayer.displayName = 'EdgeLayer';
