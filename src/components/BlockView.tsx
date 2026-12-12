import React, { useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import type { BlockNode, ConnectionDraft, Port, ResizeHandle } from '../types/diagram';

export interface BlockViewProps {
  block: BlockNode;
  selected: boolean;
  isSingleSelected: boolean;
  isDragging: boolean;
  isEditing: boolean;
  connectionDraft: ConnectionDraft | null;
  justConnectedPortKey: string | null;
  onPointerDown: (e: React.PointerEvent, block: BlockNode) => void;
  onDoubleClick: (e: React.MouseEvent, block: BlockNode) => void;
  onCommitEdit: (blockId: string, newLabel: string) => void;
  onCancelEdit: () => void;
  onPortPointerDown: (e: React.PointerEvent, block: BlockNode, port: Port) => void;
  onResizePointerDown: (e: React.PointerEvent, block: BlockNode, handle: ResizeHandle) => void;
}

const RESIZE_HANDLES: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

function getPortPositionStyle(port: Port): React.CSSProperties {
  const pct = `${Math.max(0, Math.min(1, port.offset)) * 100}%`;
  switch (port.side) {
    case 'top':
      return { left: pct, top: '0%' };
    case 'right':
      return { left: '100%', top: pct };
    case 'bottom':
      return { left: pct, top: '100%' };
    case 'left':
      return { left: '0%', top: pct };
  }
}

function getStrokeDasharray(style: BlockNode['borderStyle']): string | undefined {
  if (style === 'dashed') return '6 4';
  if (style === 'dotted') return '2 3';
  return undefined;
}

function renderShapeBackdrop(block: BlockNode, selected: boolean) {
  const dash = getStrokeDasharray(block.borderStyle);
  const strokeColor = selected ? 'var(--accent)' : 'var(--border-block)';
  const strokeWidth = selected ? 2 : 1.5;
  const fill = block.fillColor || 'var(--bg-block)';

  switch (block.kind) {
    case 'decision':
      return (
        <svg
          className="block-shape-svg"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon
            points="50,2 98,50 50,98 2,50"
            fill={fill}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <polygon
            points="50,6 93,50 50,94 7,50"
            fill="none"
            stroke={block.accentColor}
            strokeOpacity={0.28}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      );

    case 'io':
      return (
        <svg
          className="block-shape-svg"
          viewBox="0 0 160 80"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon
            points="16,2 158,2 144,78 2,78"
            fill={fill}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1="18"
            y1="2"
            x2="156"
            y2="2"
            stroke={block.accentColor}
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      );

    case 'database':
      return (
        <svg
          className="block-shape-svg"
          viewBox="0 0 140 90"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M 2,14 L 2,76 A 68,12 0 0 0 138,76 L 138,14 Z"
            fill={fill}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
            vectorEffect="non-scaling-stroke"
          />
          <ellipse
            cx="70"
            cy="14"
            rx="68"
            ry="12"
            fill={fill}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            vectorEffect="non-scaling-stroke"
          />
          <ellipse
            cx="70"
            cy="14"
            rx="68"
            ry="12"
            fill={block.accentColor}
            fillOpacity={0.14}
            stroke={block.accentColor}
            strokeOpacity={0.55}
            strokeWidth={1.25}
            vectorEffect="non-scaling-stroke"
          />
          <path
            d="M 2,26 A 68,12 0 0 0 138,26"
            fill="none"
            stroke={strokeColor}
            strokeOpacity={0.35}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      );

    case 'queue':
      return (
        <svg
          className="block-shape-svg"
          viewBox="0 0 160 72"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <rect
            x="2"
            y="2"
            width="156"
            height="68"
            rx="10"
            ry="10"
            fill={fill}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
            vectorEffect="non-scaling-stroke"
          />
          <rect
            x="128"
            y="3"
            width="29"
            height="66"
            rx="8"
            fill={block.accentColor}
            fillOpacity={0.1}
          />
          <line
            x1="128"
            y1="2"
            x2="128"
            y2="70"
            stroke={block.accentColor}
            strokeOpacity={0.55}
            strokeWidth={1.25}
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1="140"
            y1="2"
            x2="140"
            y2="70"
            stroke={block.accentColor}
            strokeOpacity={0.35}
            strokeWidth={1.25}
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1="150"
            y1="4"
            x2="150"
            y2="68"
            stroke={block.accentColor}
            strokeOpacity={0.22}
            strokeWidth={1.25}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      );

    case 'cloud':
      return (
        <svg
          className="block-shape-svg"
          viewBox="0 0 180 96"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M 42,88 L 142,88 C 162,88 176,75 176,58 C 176,43 165,31 150,29 C 146,13 130,4 112,6 C 98,7 86,14 80,24 C 74,18 64,15 54,17 C 39,20 29,32 30,46 C 15,49 4,60 4,73 C 4,82 20,88 42,88 Z"
            fill={fill}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      );

    default:
      return null;
  }
}

export const BlockView: React.FC<BlockViewProps> = React.memo(
  ({
    block,
    selected,
    isSingleSelected,
    isDragging,
    isEditing,
    connectionDraft,
    justConnectedPortKey,
    onPointerDown,
    onDoubleClick,
    onCommitEdit,
    onCancelEdit,
    onPortPointerDown,
    onResizePointerDown,
  }) => {
    const [draftLabel, setDraftLabel] = useState(block.label);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
      if (isEditing) {
        setDraftLabel(block.label);
        requestAnimationFrame(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        });
      }
    }, [isEditing, block.label]);

    const isSnapTargetBlock = connectionDraft?.snappedTarget?.blockId === block.id;
    const isSvgBacked =
      block.kind === 'decision' ||
      block.kind === 'io' ||
      block.kind === 'database' ||
      block.kind === 'queue' ||
      block.kind === 'cloud';

    const classNames = [
      'block-node',
      `kind-${block.kind}`,
      selected ? 'selected' : '',
      block.locked ? 'locked' : '',
      isDragging ? 'is-dragging' : '',
      isSnapTargetBlock ? 'is-snap-target' : '',
      isSvgBacked ? 'svg-backed' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const style: React.CSSProperties = {
      transform: `translate3d(${block.x}px, ${block.y}px, 0)`,
      width: `${block.width}px`,
      height: `${block.height}px`,
      zIndex: block.zIndex,
      ['--block-accent' as string]: block.accentColor,
      borderStyle: isSvgBacked ? 'none' : block.borderStyle,
      backgroundColor: !isSvgBacked && block.fillColor ? block.fillColor : undefined,
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        onCommitEdit(block.id, draftLabel.trim() || block.label);
      } else if (e.key === 'Escape') {
        onCancelEdit();
      }
    };

    return (
      <div
        className={classNames}
        style={style}
        data-block-id={block.id}
        data-block-kind={block.kind}
        onPointerDown={(e) => onPointerDown(e, block)}
        onDoubleClick={(e) => onDoubleClick(e, block)}
      >
        {isSvgBacked && renderShapeBackdrop(block, selected)}

        {block.kind === 'system' && (
          <div className="block-header-band">
            <span className="block-accent-dot" style={{ backgroundColor: block.accentColor }} />
            <span className="block-kind-tag">SYS</span>
          </div>
        )}

        {block.kind === 'group' ? (
          <div className="block-header-band">
            <span className="block-accent-dot" style={{ backgroundColor: block.accentColor }} />
            {isEditing ? (
              <input
                ref={inputRef}
                className="block-inline-input block-inline-input-group"
                value={draftLabel}
                onChange={(e) => setDraftLabel(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={() => onCommitEdit(block.id, draftLabel.trim() || block.label)}
                onPointerDown={(e) => e.stopPropagation()}
              />
            ) : (
              <span className="block-title">{block.label}</span>
            )}
            {block.subtitle && <span className="block-subtitle">{block.subtitle}</span>}
          </div>
        ) : (
          <div className="block-body">
            {isEditing ? (
              <input
                ref={inputRef}
                className="block-inline-input"
                value={draftLabel}
                onChange={(e) => setDraftLabel(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={() => onCommitEdit(block.id, draftLabel.trim() || block.label)}
                onPointerDown={(e) => e.stopPropagation()}
              />
            ) : (
              <>
                <div className="block-title">{block.label}</div>
                {block.subtitle && block.kind !== 'junction' && (
                  <div className="block-subtitle">{block.subtitle}</div>
                )}
              </>
            )}
          </div>
        )}

        {block.locked && (
          <span className="block-lock-badge" title="Locked">
            <Lock size={10} />
          </span>
        )}

        {/* Precision Perimeter Ports */}
        {block.ports.map((port) => {
          const isSnapped =
            connectionDraft?.snappedTarget?.blockId === block.id &&
            connectionDraft?.snappedTarget?.portId === port.id;
          const isSource =
            connectionDraft?.sourceBlockId === block.id &&
            connectionDraft?.sourcePortId === port.id;
          const isFlashing = justConnectedPortKey === `${block.id}:${port.id}`;

          return (
            <div
              key={port.id}
              className="port-hit"
              style={getPortPositionStyle(port)}
              data-port-id={port.id}
              data-side={port.side}
              data-snap-active={isSnapped ? 'true' : undefined}
              data-source-active={isSource ? 'true' : undefined}
              data-just-connected={isFlashing ? 'true' : undefined}
              onPointerDown={(e) => {
                e.stopPropagation();
                onPortPointerDown(e, block, port);
              }}
              title={port.label ? `Port: ${port.label} (drag to connect)` : 'Drag to connect'}
            >
              {isSnapped && <span className="port-snap-ring" />}
              <span
                className="port-dot"
                style={{ ['--port-accent' as string]: block.accentColor }}
              />
              {port.label && (
                <span className="port-label" data-side={port.side}>
                  {port.label}
                </span>
              )}
            </div>
          );
        })}

        {/* 8-Point Resize Handles on Single Non-Locked Selection */}
        {isSingleSelected && !block.locked && !isEditing && (
          <>
            {RESIZE_HANDLES.map((handle) => (
              <div
                key={handle}
                className={`resize-handle resize-${handle}`}
                data-resize-handle={handle}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onResizePointerDown(e, block, handle);
                }}
              />
            ))}
          </>
        )}
      </div>
    );
  }
);

BlockView.displayName = 'BlockView';
