import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BlockKind,
  BlockNode,
  ConnectionEdge,
  DraggableSegment,
  Point,
  Port,
  Rect,
  ResizeHandle,
  RoutedEdge,
} from '../types/diagram';
import {
  computeDragSnap,
  computeResizeSnap,
  diagramStore,
  findMagneticPort,
  rectIntersects,
  routeEdge,
  screenToWorld,
  snapValueToGrid,
  useDiagramStore,
} from '../engine';
import { BlockView } from './BlockView';
import { EdgeLayer } from './EdgeLayer';
import { ContextToolbar } from './ContextToolbar';
import { QuickAddMenu } from './QuickAddMenu';

export interface CanvasProps {
  onSizeChange: (size: { width: number; height: number }) => void;
  onNotify?: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

type InteractionState =
  | { kind: 'idle' }
  | { kind: 'pan'; lastClientX: number; lastClientY: number }
  | {
      kind: 'drag-blocks';
      blockIds: string[];
      startWorld: Point;
      initialPositions: Record<string, Point>;
      lastAppliedDelta: Point;
      moved: boolean;
    }
  | {
      kind: 'resize-block';
      blockId: string;
      handle: ResizeHandle;
      startWorld: Point;
      initialRect: Rect;
      moved: boolean;
    }
  | { kind: 'connect'; startedAt: number }
  | {
      kind: 'bend-edge';
      edgeId: string;
      axis: 'x' | 'y';
      startWorld: Point;
      initialOffset: number;
      moved: boolean;
    }
  | {
      kind: 'marquee';
      startWorld: Point;
      currentWorld: Point;
      additive: boolean;
      initialSelectedIds: string[];
    };

const MIN_BLOCK_W = 52;
const MIN_BLOCK_H = 40;

export const Canvas: React.FC<CanvasProps> = ({ onSizeChange }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const interactionRef = useRef<InteractionState>({ kind: 'idle' });
  const lastFittedDocIdRef = useRef<string | null>(null);

  const docId = useDiagramStore((s) => s.document.id);
  const blocks = useDiagramStore((s) => s.document.blocks);
  const edges = useDiagramStore((s) => s.document.edges);
  const settings = useDiagramStore((s) => s.document.settings);
  const viewport = useDiagramStore((s) => s.viewport);
  const selection = useDiagramStore((s) => s.selection);
  const toolMode = useDiagramStore((s) => s.toolMode);
  const activeGuides = useDiagramStore((s) => s.activeGuides);
  const connectionDraft = useDiagramStore((s) => s.connectionDraft);

  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const [draggingBlockIds, setDraggingBlockIds] = useState<Set<string>>(new Set());
  const [marqueeRect, setMarqueeRect] = useState<Rect | null>(null);

  // Inline editing state
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [editingEdge, setEditingEdge] = useState<{
    id: string;
    point: Point;
    value: string;
  } | null>(null);
  const edgeInputRef = useRef<HTMLInputElement>(null);

  // Crisp connection flash state
  const [justConnectedEdgeId, setJustConnectedEdgeId] = useState<string | null>(null);
  const [justConnectedPortKey, setJustConnectedPortKey] = useState<string | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  // Track canvas container size
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const size = { width: Math.round(rect.width), height: Math.round(rect.height) };
      setCanvasSize(size);
      onSizeChange(size);
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onSizeChange]);

  // Auto-fit viewport whenever the active document changes and canvas is measured
  useEffect(() => {
    if (canvasSize.width > 80 && canvasSize.height > 80 && lastFittedDocIdRef.current !== docId) {
      lastFittedDocIdRef.current = docId;
      diagramStore.fitToView(canvasSize.width, canvasSize.height);
    }
  }, [docId, canvasSize.width, canvasSize.height]);

  // Focus inline edge label editor when opened
  useEffect(() => {
    if (editingEdge) {
      requestAnimationFrame(() => {
        edgeInputRef.current?.focus();
        edgeInputRef.current?.select();
      });
    }
  }, [editingEdge?.id]);

  // Spacebar temporary pan mode
  useEffect(() => {
    const isEditable = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && !isEditable(e.target)) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };
    const onBlur = () => setSpacePressed(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Wheel zoom centered on cursor
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const localPt: Point = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };

      // Pinch-to-zoom (ctrlKey) or regular wheel zoom
      const delta = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY;
      const intensity = e.ctrlKey ? 0.008 : 0.0018;
      const factor = Math.exp(-delta * intensity);
      diagramStore.zoomAt(factor, localPt);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const clientToWorld = useCallback((clientX: number, clientY: number): Point => {
    const el = containerRef.current;
    const state = diagramStore.getState();
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return screenToWorld(
      { x: clientX - rect.left, y: clientY - rect.top },
      state.viewport
    );
  }, []);

  const triggerConnectionFlash = useCallback((edgeId: string | null, portKey: string | null) => {
    if (flashTimerRef.current) {
      window.clearTimeout(flashTimerRef.current);
    }
    setJustConnectedEdgeId(edgeId);
    setJustConnectedPortKey(portKey);
    flashTimerRef.current = window.setTimeout(() => {
      setJustConnectedEdgeId(null);
      setJustConnectedPortKey(null);
    }, 520);
  }, []);

  // Global window pointermove & pointerup handler for active canvas interactions
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const active = interactionRef.current;
      if (active.kind === 'idle') return;

      const state = diagramStore.getState();

      if (active.kind === 'pan') {
        const dx = e.clientX - active.lastClientX;
        const dy = e.clientY - active.lastClientY;
        active.lastClientX = e.clientX;
        active.lastClientY = e.clientY;
        diagramStore.panBy(dx, dy);
        return;
      }

      const worldPt = clientToWorld(e.clientX, e.clientY);

      if (active.kind === 'drag-blocks') {
        const rawDx = worldPt.x - active.startWorld.x;
        const rawDy = worldPt.y - active.startWorld.y;

        if (!active.moved && Math.hypot(rawDx, rawDy) < 2) return;
        if (!active.moved) {
          active.moved = true;
          setIsInteracting(true);
          setDraggingBlockIds(new Set(active.blockIds));
          diagramStore.beginTransaction();
        }

        // Build blocks snapshot with moving blocks at their initial drag positions
        const movingSet = new Set(active.blockIds);
        const blocksAtStart = state.document.blocks.map((b) => {
          const init = active.initialPositions[b.id];
          return init ? { ...b, x: init.x, y: init.y } : b;
        });

        const snapThresholdWorld = Math.max(4, 7 / state.viewport.zoom);
        const snap = computeDragSnap(
          movingSet,
          { x: rawDx, y: rawDy },
          blocksAtStart,
          state.document.settings,
          snapThresholdWorld
        );
        const snappedDx = snap.snappedDelta.x;
        const snappedDy = snap.snappedDelta.y;

        const stepDx = snappedDx - active.lastAppliedDelta.x;
        const stepDy = snappedDy - active.lastAppliedDelta.y;
        if (stepDx !== 0 || stepDy !== 0) {
          active.lastAppliedDelta = { x: snappedDx, y: snappedDy };
          diagramStore.moveBlocks(active.blockIds, stepDx, stepDy);
        }
        diagramStore.setActiveGuides(snap.guides);
        return;
      }

      if (active.kind === 'resize-block') {
        const dx = worldPt.x - active.startWorld.x;
        const dy = worldPt.y - active.startWorld.y;
        if (!active.moved && Math.hypot(dx, dy) < 1.5) return;
        if (!active.moved) {
          active.moved = true;
          setIsInteracting(true);
          diagramStore.beginTransaction();
        }

        const { x, y, width, height } = active.initialRect;
        let nextX = x;
        let nextY = y;
        let nextW = width;
        let nextH = height;

        const h = active.handle;
        if (h.includes('e')) {
          nextW = Math.max(MIN_BLOCK_W, width + dx);
        }
        if (h.includes('w')) {
          const clampedDx = Math.min(dx, width - MIN_BLOCK_W);
          nextX = x + clampedDx;
          nextW = width - clampedDx;
        }
        if (h.includes('s')) {
          nextH = Math.max(MIN_BLOCK_H, height + dy);
        }
        if (h.includes('n')) {
          const clampedDy = Math.min(dy, height - MIN_BLOCK_H);
          nextY = y + clampedDy;
          nextH = height - clampedDy;
        }

        const otherBlocks = state.document.blocks.filter((b) => b.id !== active.blockId);
        const snap = computeResizeSnap(
          { x: nextX, y: nextY, width: nextW, height: nextH },
          active.handle,
          otherBlocks,
          state.document.settings,
          MIN_BLOCK_W,
          MIN_BLOCK_H
        );

        diagramStore.resizeBlock(active.blockId, snap.rect);
        diagramStore.setActiveGuides(snap.guides);
        return;
      }

      if (active.kind === 'connect') {
        const draft = state.connectionDraft;
        if (!draft) return;
        const captureRadius = Math.max(22, 30 / state.viewport.zoom);
        const snapped = findMagneticPort(
          worldPt,
          state.document.blocks,
          draft.sourceBlockId,
          draft.sourcePortId,
          captureRadius
        );
        diagramStore.updateConnectionDraft(worldPt, snapped);
        return;
      }

      if (active.kind === 'bend-edge') {
        const delta =
          active.axis === 'x'
            ? worldPt.x - active.startWorld.x
            : worldPt.y - active.startWorld.y;
        if (!active.moved && Math.abs(delta) < 1.5) return;
        if (!active.moved) {
          active.moved = true;
          setIsInteracting(true);
          diagramStore.beginTransaction();
        }
        const rawOffset = active.initialOffset + delta;
        const nextOffset = state.document.settings.snapToGrid
          ? snapValueToGrid(rawOffset, Math.max(4, state.document.settings.gridSize / 2))
          : Math.round(rawOffset);
        diagramStore.updateEdge(active.edgeId, { bendOffset: nextOffset });
        return;
      }

      if (active.kind === 'marquee') {
        active.currentWorld = worldPt;
        const rect: Rect = {
          x: Math.min(active.startWorld.x, worldPt.x),
          y: Math.min(active.startWorld.y, worldPt.y),
          width: Math.abs(worldPt.x - active.startWorld.x),
          height: Math.abs(worldPt.y - active.startWorld.y),
        };
        setMarqueeRect(rect);

        const hitIds = state.document.blocks
          .filter((b) =>
            rectIntersects(rect, { x: b.x, y: b.y, width: b.width, height: b.height })
          )
          .map((b) => b.id);

        const nextBlockIds = active.additive
          ? Array.from(new Set([...active.initialSelectedIds, ...hitIds]))
          : hitIds;
        diagramStore.setSelection({ blockIds: nextBlockIds, edgeIds: [] });
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const active = interactionRef.current;
      if (active.kind === 'idle') return;
      interactionRef.current = { kind: 'idle' };

      if (active.kind === 'pan') {
        setIsPanning(false);
        setIsInteracting(false);
        return;
      }

      if (active.kind === 'drag-blocks') {
        if (active.moved) {
          diagramStore.commitTransaction();
        }
        diagramStore.setActiveGuides([]);
        setDraggingBlockIds(new Set());
        setIsInteracting(false);
        return;
      }

      if (active.kind === 'resize-block') {
        if (active.moved) {
          diagramStore.commitTransaction();
        }
        diagramStore.setActiveGuides([]);
        setIsInteracting(false);
        return;
      }

      if (active.kind === 'bend-edge') {
        if (active.moved) {
          diagramStore.commitTransaction();
        }
        setIsInteracting(false);
        return;
      }

      if (active.kind === 'marquee') {
        setMarqueeRect(null);
        setIsInteracting(false);
        return;
      }

      if (active.kind === 'connect') {
        const prevState = diagramStore.getState();
        const prevDraft = prevState.connectionDraft;
        const prevEdgeIds = new Set(prevState.document.edges.map((ed) => ed.id));
        const res = diagramStore.completeConnectionDraft({ x: e.clientX, y: e.clientY });
        setIsInteracting(false);

        if (res.connected) {
          const nextEdges = diagramStore.getState().document.edges;
          const newEdge = nextEdges.find((ed) => !prevEdgeIds.has(ed.id));
          const flashEdgeId = newEdge?.id ?? prevDraft?.rewiringEdgeId ?? null;
          const flashPortKey = prevDraft?.snappedTarget
            ? `${prevDraft.snappedTarget.blockId}:${prevDraft.snappedTarget.portId}`
            : null;
          triggerConnectionFlash(flashEdgeId, flashPortKey);
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [clientToWorld, triggerConnectionFlash]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return;

    // Close inline editors & popups on background click
    if (editingBlockId) setEditingBlockId(null);
    if (editingEdge) {
      diagramStore.updateEdge(editingEdge.id, { label: editingEdge.value.trim() || undefined });
      setEditingEdge(null);
    }
    if (diagramStore.getState().quickAddPrompt) {
      diagramStore.closeQuickAdd();
    }

    // Middle mouse, Space+Drag, or Pan tool mode -> Pan
    if (e.button === 1 || spacePressed || toolMode === 'pan') {
      e.preventDefault();
      interactionRef.current = {
        kind: 'pan',
        lastClientX: e.clientX,
        lastClientY: e.clientY,
      };
      setIsPanning(true);
      setIsInteracting(true);
      return;
    }

    if (e.button !== 0) return;

    // Start marquee selection on empty canvas
    const worldPt = clientToWorld(e.clientX, e.clientY);
    const additive = e.shiftKey;
    const currentSelected = diagramStore.getState().selection.blockIds;
    if (!additive) {
      diagramStore.clearSelection();
    }
    interactionRef.current = {
      kind: 'marquee',
      startWorld: worldPt,
      currentWorld: worldPt,
      additive,
      initialSelectedIds: additive ? [...currentSelected] : [],
    };
    setIsInteracting(true);
  };

  const handleBlockPointerDown = useCallback(
    (e: React.PointerEvent, block: BlockNode) => {
      if (e.button === 1 || spacePressed || toolMode === 'pan') {
        return; // Let canvas pan handler pick it up
      }
      if (e.button !== 0) return;
      e.stopPropagation();

      if (editingBlockId && editingBlockId !== block.id) {
        setEditingBlockId(null);
      }
      if (editingEdge) {
        diagramStore.updateEdge(editingEdge.id, { label: editingEdge.value.trim() || undefined });
        setEditingEdge(null);
      }
      if (diagramStore.getState().quickAddPrompt) {
        diagramStore.closeQuickAdd();
      }

      const state = diagramStore.getState();
      const alreadySelected = state.selection.blockIds.includes(block.id);

      let nextSelectedIds: string[];
      if (e.shiftKey) {
        diagramStore.selectBlocks([block.id], true);
        nextSelectedIds = diagramStore.getState().selection.blockIds;
      } else if (!alreadySelected) {
        diagramStore.selectBlocks([block.id], false);
        nextSelectedIds = [block.id];
      } else {
        nextSelectedIds = state.selection.blockIds;
      }

      // Prepare block drag for all unlocked selected blocks
      const latestBlocks = diagramStore.getState().document.blocks;
      const draggable = latestBlocks.filter(
        (b) => nextSelectedIds.includes(b.id) && !b.locked
      );
      if (draggable.length === 0 || block.locked) return;

      const initialPositions: Record<string, Point> = {};
      for (const b of draggable) {
        initialPositions[b.id] = { x: b.x, y: b.y };
      }

      interactionRef.current = {
        kind: 'drag-blocks',
        blockIds: draggable.map((b) => b.id),
        startWorld: clientToWorld(e.clientX, e.clientY),
        initialPositions,
        lastAppliedDelta: { x: 0, y: 0 },
        moved: false,
      };
    },
    [clientToWorld, editingBlockId, editingEdge, spacePressed, toolMode]
  );

  const handleBlockDoubleClick = useCallback((e: React.MouseEvent, block: BlockNode) => {
    e.stopPropagation();
    if (block.locked) return;
    setEditingEdge(null);
    setEditingBlockId(block.id);
  }, []);

  const handleCommitBlockEdit = useCallback((blockId: string, newLabel: string) => {
    diagramStore.updateBlock(blockId, { label: newLabel });
    setEditingBlockId(null);
  }, []);

  const handleCancelBlockEdit = useCallback(() => {
    setEditingBlockId(null);
  }, []);

  const handlePortPointerDown = useCallback(
    (e: React.PointerEvent, block: BlockNode, port: Port) => {
      if (e.button !== 0 || spacePressed || toolMode === 'pan') return;
      e.preventDefault();
      if (diagramStore.getState().quickAddPrompt) {
        diagramStore.closeQuickAdd();
      }
      const worldPt = clientToWorld(e.clientX, e.clientY);
      diagramStore.startConnectionDraft({
        mode: 'create',
        sourceBlockId: block.id,
        sourcePortId: port.id,
        cursorWorld: worldPt,
        snappedTarget: null,
      });
      interactionRef.current = { kind: 'connect', startedAt: Date.now() };
      setIsInteracting(true);
    },
    [clientToWorld, spacePressed, toolMode]
  );

  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent, block: BlockNode, handle: ResizeHandle) => {
      if (e.button !== 0 || block.locked) return;
      e.preventDefault();
      interactionRef.current = {
        kind: 'resize-block',
        blockId: block.id,
        handle,
        startWorld: clientToWorld(e.clientX, e.clientY),
        initialRect: {
          x: block.x,
          y: block.y,
          width: block.width,
          height: block.height,
        },
        moved: false,
      };
    },
    [clientToWorld]
  );

  const handleEdgePointerDown = useCallback(
    (e: React.PointerEvent, edge: ConnectionEdge) => {
      if (e.button !== 0 || spacePressed || toolMode === 'pan') return;
      setEditingBlockId(null);
      if (editingEdge && editingEdge.id !== edge.id) {
        diagramStore.updateEdge(editingEdge.id, { label: editingEdge.value.trim() || undefined });
        setEditingEdge(null);
      }
      diagramStore.selectEdges([edge.id], e.shiftKey);
    },
    [editingEdge, spacePressed, toolMode]
  );

  const handleEdgeDoubleClick = useCallback(
    (_e: React.MouseEvent, edge: ConnectionEdge, routed: RoutedEdge) => {
      setEditingBlockId(null);
      setEditingEdge({
        id: edge.id,
        point: routed.labelPoint,
        value: edge.label ?? '',
      });
    },
    []
  );

  const handleEdgeRewireStart = useCallback(
    (e: React.PointerEvent, edge: ConnectionEdge, end: 'source' | 'target') => {
      if (e.button !== 0) return;
      e.preventDefault();
      const worldPt = clientToWorld(e.clientX, e.clientY);
      // Anchor stays on the OPPOSITE end while dragging this end
      const anchorBlockId = end === 'target' ? edge.sourceBlockId : edge.targetBlockId;
      const anchorPortId = end === 'target' ? edge.sourcePortId : edge.targetPortId;

      diagramStore.startConnectionDraft({
        mode: end === 'source' ? 'rewire-source' : 'rewire-target',
        rewiringEdgeId: edge.id,
        sourceBlockId: anchorBlockId,
        sourcePortId: anchorPortId,
        cursorWorld: worldPt,
        snappedTarget: null,
      });
      interactionRef.current = { kind: 'connect', startedAt: Date.now() };
      setIsInteracting(true);
    },
    [clientToWorld]
  );

  const handleEdgeBendStart = useCallback(
    (e: React.PointerEvent, edge: ConnectionEdge, segment: DraggableSegment) => {
      if (e.button !== 0) return;
      e.preventDefault();
      interactionRef.current = {
        kind: 'bend-edge',
        edgeId: edge.id,
        axis: segment.axis,
        startWorld: clientToWorld(e.clientX, e.clientY),
        initialOffset: edge.bendOffset ?? 0,
        moved: false,
      };
    },
    [clientToWorld]
  );

  // Drag-and-drop block creation from PaletteSidebar
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes('application/x-schemata-block')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const kind = e.dataTransfer.getData('application/x-schemata-block') as BlockKind;
    if (!kind) return;
    e.preventDefault();
    const worldPt = clientToWorld(e.clientX, e.clientY);
    const created = diagramStore.addBlock(kind, worldPt.x, worldPt.y);
    // Center the newly dropped block around the exact cursor drop point
    const centeredX = settings.snapToGrid
      ? snapValueToGrid(worldPt.x - created.width / 2, settings.gridSize)
      : Math.round(worldPt.x - created.width / 2);
    const centeredY = settings.snapToGrid
      ? snapValueToGrid(worldPt.y - created.height / 2, settings.gridSize)
      : Math.round(worldPt.y - created.height / 2);
    diagramStore.updateBlock(created.id, { x: centeredX, y: centeredY });
  };

  // Smooth scaled background grid style
  const backgroundStyle = useMemo<React.CSSProperties>(() => {
    if (settings.gridStyle === 'none') {
      return {};
    }
    let step = settings.gridSize * viewport.zoom;
    while (step < 10) step *= 2;
    while (step > 96) step /= 2;

    const posX = `${viewport.x}px`;
    const posY = `${viewport.y}px`;

    if (settings.gridStyle === 'dots') {
      const dotR = viewport.zoom >= 1.25 ? 1.35 : 1.1;
      return {
        backgroundImage: `radial-gradient(circle, var(--dot-color) ${dotR}px, transparent ${dotR}px)`,
        backgroundSize: `${step}px ${step}px`,
        backgroundPosition: `${posX} ${posY}`,
      };
    }

    // Precision architectural grid
    const majorStep = step * 4;
    return {
      backgroundImage: [
        'linear-gradient(to right, var(--grid-line) 1px, transparent 1px)',
        'linear-gradient(to bottom, var(--grid-line) 1px, transparent 1px)',
        'linear-gradient(to right, var(--border-subtle) 1px, transparent 1px)',
        'linear-gradient(to bottom, var(--border-subtle) 1px, transparent 1px)',
      ].join(', '),
      backgroundSize: `${step}px ${step}px, ${step}px ${step}px, ${majorStep}px ${majorStep}px, ${majorStep}px ${majorStep}px`,
      backgroundPosition: `${posX} ${posY}, ${posX} ${posY}, ${posX} ${posY}, ${posX} ${posY}`,
    };
  }, [settings.gridSize, settings.gridStyle, viewport.x, viewport.y, viewport.zoom]);

  const selectedBlockSet = useMemo(() => new Set(selection.blockIds), [selection.blockIds]);

  // Sort blocks so groups always stay gracefully behind standard blocks at equal zIndex
  const sortedBlocks = useMemo(() => {
    return [...blocks].sort((a, b) => {
      const aGroup = a.kind === 'group' ? 0 : 1;
      const bGroup = b.kind === 'group' ? 0 : 1;
      if (aGroup !== bGroup) return aGroup - bGroup;
      return a.zIndex - b.zIndex;
    });
  }, [blocks]);

  // Keep edge inline editor synced if edge still exists
  const activeEditingEdgePoint = useMemo(() => {
    if (!editingEdge) return null;
    const edge = edges.find((ed) => ed.id === editingEdge.id);
    if (!edge) return null;
    const routed = routeEdge(edge, blocks);
    return routed?.labelPoint ?? editingEdge.point;
  }, [editingEdge, edges, blocks]);

  const viewportClasses = [
    'canvas-viewport',
    toolMode === 'pan' || spacePressed ? 'mode-pan' : '',
    isPanning ? 'is-panning' : '',
    connectionDraft ? 'is-connecting' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={containerRef}
      className={viewportClasses}
      style={backgroundStyle}
      onPointerDown={handleCanvasPointerDown}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Transformed Infinite World Plane */}
      <div
        className="canvas-world"
        style={{
          transform: `translate3d(${viewport.x}px, ${viewport.y}px, 0) scale(${viewport.zoom})`,
        }}
      >
        {/* Group containers behind wires */}
        {sortedBlocks
          .filter((b) => b.kind === 'group')
          .map((block) => (
            <BlockView
              key={block.id}
              block={block}
              selected={selectedBlockSet.has(block.id)}
              isSingleSelected={
                selection.blockIds.length === 1 &&
                selection.edgeIds.length === 0 &&
                selectedBlockSet.has(block.id)
              }
              isDragging={draggingBlockIds.has(block.id)}
              isEditing={editingBlockId === block.id}
              connectionDraft={connectionDraft}
              justConnectedPortKey={justConnectedPortKey}
              onPointerDown={handleBlockPointerDown}
              onDoubleClick={handleBlockDoubleClick}
              onCommitEdit={handleCommitBlockEdit}
              onCancelEdit={handleCancelBlockEdit}
              onPortPointerDown={handlePortPointerDown}
              onResizePointerDown={handleResizePointerDown}
            />
          ))}

        {/* Precision SVG Edge & Connection Draft Layer */}
        <EdgeLayer
          blocks={blocks}
          edges={edges}
          selectedEdgeIds={selection.edgeIds}
          connectionDraft={connectionDraft}
          defaultRouting={settings.defaultRouting}
          showCrossingHalos={settings.showCrossingHalos}
          editingEdgeId={editingEdge?.id ?? null}
          justConnectedEdgeId={justConnectedEdgeId}
          onEdgePointerDown={handleEdgePointerDown}
          onEdgeDoubleClick={handleEdgeDoubleClick}
          onEdgeRewireStart={handleEdgeRewireStart}
          onEdgeBendStart={handleEdgeBendStart}
        />

        {/* Foreground Blocks */}
        {sortedBlocks
          .filter((b) => b.kind !== 'group')
          .map((block) => (
            <BlockView
              key={block.id}
              block={block}
              selected={selectedBlockSet.has(block.id)}
              isSingleSelected={
                selection.blockIds.length === 1 &&
                selection.edgeIds.length === 0 &&
                selectedBlockSet.has(block.id)
              }
              isDragging={draggingBlockIds.has(block.id)}
              isEditing={editingBlockId === block.id}
              connectionDraft={connectionDraft}
              justConnectedPortKey={justConnectedPortKey}
              onPointerDown={handleBlockPointerDown}
              onDoubleClick={handleBlockDoubleClick}
              onCommitEdit={handleCommitBlockEdit}
              onCancelEdit={handleCancelBlockEdit}
              onPortPointerDown={handlePortPointerDown}
              onResizePointerDown={handleResizePointerDown}
            />
          ))}

        {/* Inline Edge Label Editor */}
        {editingEdge && activeEditingEdgePoint && (
          <input
            ref={edgeInputRef}
            className="edge-label-editor"
            style={{
              left: `${activeEditingEdgePoint.x}px`,
              top: `${activeEditingEdgePoint.y}px`,
            }}
            value={editingEdge.value}
            placeholder="Wire label…"
            onChange={(e) => setEditingEdge({ ...editingEdge, value: e.target.value })}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                diagramStore.updateEdge(editingEdge.id, {
                  label: editingEdge.value.trim() || undefined,
                });
                setEditingEdge(null);
              } else if (e.key === 'Escape') {
                setEditingEdge(null);
              }
            }}
            onBlur={() => {
              diagramStore.updateEdge(editingEdge.id, {
                label: editingEdge.value.trim() || undefined,
              });
              setEditingEdge(null);
            }}
          />
        )}

        {/* Smart Alignment Guides Overlay */}
        {activeGuides.length > 0 && (
          <svg className="canvas-guides-svg" aria-hidden="true">
            {activeGuides.map((g, idx) =>
              g.axis === 'x' ? (
                <line
                  key={`gx-${idx}`}
                  className={`snap-guide-line kind-${g.kind}`}
                  x1={g.position}
                  y1={g.start}
                  x2={g.position}
                  y2={g.end}
                />
              ) : (
                <line
                  key={`gy-${idx}`}
                  className={`snap-guide-line kind-${g.kind}`}
                  x1={g.start}
                  y1={g.position}
                  x2={g.end}
                  y2={g.position}
                />
              )
            )}
          </svg>
        )}

        {/* Rubber-band Marquee Selection Rectangle */}
        {marqueeRect && marqueeRect.width > 1 && marqueeRect.height > 1 && (
          <div
            className="marquee-rect"
            style={{
              left: `${marqueeRect.x}px`,
              top: `${marqueeRect.y}px`,
              width: `${marqueeRect.width}px`,
              height: `${marqueeRect.height}px`,
            }}
          />
        )}
      </div>

      {/* Screen-space Floating Overlays */}
      <ContextToolbar canvasSize={canvasSize} isInteracting={isInteracting} />
      <QuickAddMenu boundsRef={containerRef} />
    </div>
  );
};
