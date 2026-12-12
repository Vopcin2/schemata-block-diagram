import { useRef, useSyncExternalStore } from 'react';
import type {
  AlignAction,
  BlockKind,
  BlockNode,
  CanvasSettings,
  ClipboardData,
  ConnectionDraft,
  ConnectionEdge,
  DiagramAppState,
  DiagramDocument,
  DiagramStoreAPI,
  DocumentMeta,
  MagneticSnapResult,
  Point,
  Port,
  PortSide,
  QuickAddPrompt,
  Rect,
  SelectionState,
  SnapGuide,
  ToolMode,
  Viewport,
} from '../types/diagram';
import {
  clamp,
  computeFitViewport,
  distance,
  getBlockPortAnchors,
  getBlocksBounds,
  getPortAnchor,
} from './geometry';
import { snapValueToGrid } from './snapping';
import {
  BLOCK_PALETTE,
  DIAGRAM_TEMPLATES,
  createBlockFromKind,
  generateId,
} from './templates';

const STORAGE_INDEX_KEY = 'schemata:index:v1';
const STORAGE_ACTIVE_KEY = 'schemata:activeId:v1';
const STORAGE_DOC_PREFIX = 'schemata:doc:v1:';
const MAX_HISTORY = 100;

function hasLocalStorage(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.localStorage !== 'undefined'
  );
}

function cloneDeep<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function toDocMeta(doc: DiagramDocument): DocumentMeta {
  return {
    id: doc.id,
    name: doc.name,
    updatedAt: doc.updatedAt,
    blockCount: doc.blocks.length,
    edgeCount: doc.edges.length,
  };
}

function readStoredDocuments(): {
  docsById: Map<string, DiagramDocument>;
  activeId: string | null;
} {
  const docsById = new Map<string, DiagramDocument>();
  if (!hasLocalStorage()) {
    return { docsById, activeId: null };
  }

  try {
    const rawIndex = window.localStorage.getItem(STORAGE_INDEX_KEY);
    const activeId = window.localStorage.getItem(STORAGE_ACTIVE_KEY);
    if (rawIndex) {
      const ids = JSON.parse(rawIndex);
      if (Array.isArray(ids)) {
        for (const id of ids) {
          if (typeof id !== 'string') continue;
          const rawDoc = window.localStorage.getItem(`${STORAGE_DOC_PREFIX}${id}`);
          if (!rawDoc) continue;
          try {
            const parsed = JSON.parse(rawDoc) as DiagramDocument;
            if (
              parsed &&
              parsed.schemaVersion === 1 &&
              typeof parsed.id === 'string' &&
              Array.isArray(parsed.blocks) &&
              Array.isArray(parsed.edges)
            ) {
              docsById.set(parsed.id, parsed);
            }
          } catch {
            // Skip malformed stored document
          }
        }
      }
    }
    return { docsById, activeId };
  } catch {
    return { docsById, activeId: null };
  }
}

function persistDocumentToStorage(
  doc: DiagramDocument,
  allIds: string[],
  activeId: string
): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(
      `${STORAGE_DOC_PREFIX}${doc.id}`,
      JSON.stringify(doc)
    );
    window.localStorage.setItem(STORAGE_INDEX_KEY, JSON.stringify(allIds));
    window.localStorage.setItem(STORAGE_ACTIVE_KEY, activeId);
  } catch {
    // Ignore storage quota / security errors gracefully
  }
}

function removeDocumentFromStorage(
  docId: string,
  remainingIds: string[],
  activeId: string
): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.removeItem(`${STORAGE_DOC_PREFIX}${docId}`);
    window.localStorage.setItem(STORAGE_INDEX_KEY, JSON.stringify(remainingIds));
    window.localStorage.setItem(STORAGE_ACTIVE_KEY, activeId);
  } catch {
    // Ignore storage errors gracefully
  }
}

function pruneSelection(
  selection: SelectionState,
  doc: DiagramDocument
): SelectionState {
  const blockIdsSet = new Set(doc.blocks.map((b) => b.id));
  const edgeIdsSet = new Set(doc.edges.map((e) => e.id));
  return {
    blockIds: selection.blockIds.filter((id) => blockIdsSet.has(id)),
    edgeIds: selection.edgeIds.filter((id) => edgeIdsSet.has(id)),
  };
}

function buildDocumentsMeta(docsById: Map<string, DiagramDocument>): DocumentMeta[] {
  return Array.from(docsById.values())
    .map(toDocMeta)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function getTemplateById(templateId?: string) {
  if (!templateId) {
    return (
      DIAGRAM_TEMPLATES.find((t) => t.id === 'blank') ?? DIAGRAM_TEMPLATES[0]
    );
  }
  return (
    DIAGRAM_TEMPLATES.find((t) => t.id === templateId) ?? DIAGRAM_TEMPLATES[0]
  );
}

function pickOptimalFacingPort(
  newBlock: BlockNode,
  sourcePoint: Point,
  sourceNormal: Point
): Port | null {
  if (newBlock.ports.length === 0) return null;

  const anchors = getBlockPortAnchors(newBlock);
  const blockCenter: Point = {
    x: newBlock.x + newBlock.width / 2,
    y: newBlock.y + newBlock.height / 2,
  };
  const toSourceX = sourcePoint.x - blockCenter.x;
  const toSourceY = sourcePoint.y - blockCenter.y;
  const len = Math.hypot(toSourceX, toSourceY) || 1;
  const dirToSource = { x: toSourceX / len, y: toSourceY / len };

  let bestPort: Port = newBlock.ports[0];
  let bestScore = -Infinity;

  for (let i = 0; i < anchors.length; i++) {
    const anchor = anchors[i];
    const port = newBlock.ports[i];
    // Favor ports whose outward normal points toward the source block
    const towardScore =
      anchor.normal.x * dirToSource.x + anchor.normal.y * dirToSource.y;
    // Also slightly favor directly opposing the source exit normal
    const opposeScore =
      -(anchor.normal.x * sourceNormal.x + anchor.normal.y * sourceNormal.y);
    // Closer port breaks ties
    const distPenalty = distance(anchor.point, sourcePoint) * 0.001;
    const score = towardScore * 2 + opposeScore * 0.75 - distPenalty;

    if (score > bestScore) {
      bestScore = score;
      bestPort = port;
    }
  }

  return bestPort;
}

export function createDiagramStore(): DiagramStoreAPI {
  const { docsById, activeId } = readStoredDocuments();

  let initialDoc: DiagramDocument;
  if (docsById.size === 0) {
    const starter =
      DIAGRAM_TEMPLATES.find((t) => t.id === 'microservices') ??
      DIAGRAM_TEMPLATES[0];
    initialDoc = starter.createDocument();
    docsById.set(initialDoc.id, initialDoc);
    persistDocumentToStorage(initialDoc, [initialDoc.id], initialDoc.id);
  } else {
    initialDoc =
      (activeId ? docsById.get(activeId) : undefined) ??
      Array.from(docsById.values()).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  }

  const listeners = new Set<() => void>();
  let undoStack: DiagramDocument[] = [];
  let redoStack: DiagramDocument[] = [];
  let txDepth = 0;
  let txInitialSnapshot: DiagramDocument | null = null;
  let txDirty = false;

  let state: DiagramAppState = {
    document: cloneDeep(initialDoc),
    documents: buildDocumentsMeta(docsById),
    viewport: { x: 0, y: 0, zoom: 1 },
    selection: { blockIds: [], edgeIds: [] },
    toolMode: 'select',
    activeGuides: [],
    connectionDraft: null,
    quickAddPrompt: null,
    canUndo: false,
    canRedo: false,
    undoCount: 0,
    redoCount: 0,
    lastSnapEventId: 0,
    lastSavedAt: initialDoc.updatedAt,
    clipboard: null,
  };

  function emit(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  function pushUndo(snapshot: DiagramDocument): void {
    undoStack.push(snapshot);
    if (undoStack.length > MAX_HISTORY) {
      undoStack.shift();
    }
    redoStack = [];
  }

  function syncHistoryFlags(): Pick<
    DiagramAppState,
    'canUndo' | 'canRedo' | 'undoCount' | 'redoCount'
  > {
    return {
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
      undoCount: undoStack.length,
      redoCount: redoStack.length,
    };
  }

  function commitDocumentState(
    nextDoc: DiagramDocument,
    options: {
      recordHistory?: boolean;
      selection?: SelectionState;
      extraState?: Partial<DiagramAppState>;
    } = {}
  ): void {
    const { recordHistory = true, selection, extraState } = options;

    if (recordHistory) {
      if (txDepth > 0) {
        txDirty = true;
      } else {
        pushUndo(cloneDeep(state.document));
      }
    }

    const now = Date.now();
    const stampedDoc: DiagramDocument = {
      ...nextDoc,
      updatedAt: now,
    };

    docsById.set(stampedDoc.id, cloneDeep(stampedDoc));
    persistDocumentToStorage(
      stampedDoc,
      Array.from(docsById.keys()),
      stampedDoc.id
    );

    const nextSelection = selection
      ? pruneSelection(selection, stampedDoc)
      : pruneSelection(state.selection, stampedDoc);

    state = {
      ...state,
      ...extraState,
      document: stampedDoc,
      documents: buildDocumentsMeta(docsById),
      selection: nextSelection,
      lastSavedAt: now,
      ...syncHistoryFlags(),
    };

    emit();
  }

  function getState(): DiagramAppState {
    return state;
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  // --- History / Transactions ---

  function beginTransaction(): void {
    if (txDepth === 0) {
      txInitialSnapshot = cloneDeep(state.document);
      txDirty = false;
    }
    txDepth += 1;
  }

  function commitTransaction(): void {
    if (txDepth <= 0) return;
    txDepth -= 1;

    if (txDepth === 0) {
      const snapshot = txInitialSnapshot;
      const dirty = txDirty;
      txInitialSnapshot = null;
      txDirty = false;

      if (dirty && snapshot) {
        pushUndo(snapshot);
        state = {
          ...state,
          ...syncHistoryFlags(),
        };
        emit();
      }
    }
  }

  function undo(): void {
    if (txDepth > 0) {
      txDepth = 1;
      commitTransaction();
    }
    if (undoStack.length === 0) return;

    redoStack.push(cloneDeep(state.document));
    const previous = undoStack.pop()!;
    const restored = cloneDeep(previous);

    docsById.set(restored.id, cloneDeep(restored));
    persistDocumentToStorage(restored, Array.from(docsById.keys()), restored.id);

    state = {
      ...state,
      document: restored,
      documents: buildDocumentsMeta(docsById),
      selection: pruneSelection(state.selection, restored),
      activeGuides: [],
      connectionDraft: null,
      quickAddPrompt: null,
      lastSavedAt: Date.now(),
      ...syncHistoryFlags(),
    };
    emit();
  }

  function redo(): void {
    if (redoStack.length === 0) return;

    undoStack.push(cloneDeep(state.document));
    const next = redoStack.pop()!;
    const restored = cloneDeep(next);

    docsById.set(restored.id, cloneDeep(restored));
    persistDocumentToStorage(restored, Array.from(docsById.keys()), restored.id);

    state = {
      ...state,
      document: restored,
      documents: buildDocumentsMeta(docsById),
      selection: pruneSelection(state.selection, restored),
      activeGuides: [],
      connectionDraft: null,
      quickAddPrompt: null,
      lastSavedAt: Date.now(),
      ...syncHistoryFlags(),
    };
    emit();
  }

  // --- Document Management ---

  function setDocumentName(name: string): void {
    if (name === state.document.name) return;
    commitDocumentState({
      ...state.document,
      name,
    });
  }

  function updateSettings(patch: Partial<CanvasSettings>): void {
    const nextSettings: CanvasSettings = {
      ...state.document.settings,
      ...patch,
    };
    commitDocumentState(
      {
        ...state.document,
        settings: nextSettings,
      },
      { recordHistory: false }
    );
  }

  function switchActiveDocument(doc: DiagramDocument): void {
    undoStack = [];
    redoStack = [];
    txDepth = 0;
    txInitialSnapshot = null;
    txDirty = false;

    const cloned = cloneDeep(doc);
    docsById.set(cloned.id, cloneDeep(cloned));
    persistDocumentToStorage(cloned, Array.from(docsById.keys()), cloned.id);

    state = {
      ...state,
      document: cloned,
      documents: buildDocumentsMeta(docsById),
      viewport: { x: 0, y: 0, zoom: 1 },
      selection: { blockIds: [], edgeIds: [] },
      activeGuides: [],
      connectionDraft: null,
      quickAddPrompt: null,
      lastSavedAt: cloned.updatedAt,
      ...syncHistoryFlags(),
    };
    emit();
  }

  function newDocument(templateId?: string): void {
    const template = getTemplateById(templateId);
    const created = template.createDocument();
    // Preserve user theme preference across new documents
    created.settings.theme = state.document.settings.theme;
    switchActiveDocument(created);
  }

  function loadDocumentById(id: string): void {
    const target = docsById.get(id);
    if (!target) return;
    switchActiveDocument(target);
  }

  function deleteDocumentById(id: string): void {
    if (!docsById.has(id)) return;
    docsById.delete(id);

    let nextActive: DiagramDocument;
    if (docsById.size === 0) {
      nextActive = getTemplateById('blank').createDocument();
      nextActive.settings.theme = state.document.settings.theme;
      docsById.set(nextActive.id, cloneDeep(nextActive));
      persistDocumentToStorage(
        nextActive,
        Array.from(docsById.keys()),
        nextActive.id
      );
    } else if (state.document.id === id) {
      nextActive = Array.from(docsById.values()).sort(
        (a, b) => b.updatedAt - a.updatedAt
      )[0];
    } else {
      nextActive = state.document;
    }

    removeDocumentFromStorage(id, Array.from(docsById.keys()), nextActive.id);

    if (state.document.id === id) {
      switchActiveDocument(nextActive);
    } else {
      state = {
        ...state,
        documents: buildDocumentsMeta(docsById),
      };
      emit();
    }
  }

  function importDocument(doc: DiagramDocument): void {
    const cloned = cloneDeep(doc);
    cloned.updatedAt = Date.now();
    switchActiveDocument(cloned);
  }

  // --- Viewport & Tooling ---

  function setViewport(viewport: Viewport): void {
    const clampedZoom = clamp(viewport.zoom, 0.1, 4);
    state = {
      ...state,
      viewport: {
        x: viewport.x,
        y: viewport.y,
        zoom: clampedZoom,
      },
    };
    emit();
  }

  function panBy(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    state = {
      ...state,
      viewport: {
        ...state.viewport,
        x: state.viewport.x + dx,
        y: state.viewport.y + dy,
      },
    };
    emit();
  }

  function zoomAt(factor: number, screenPoint: Point): void {
    if (factor <= 0 || !Number.isFinite(factor)) return;
    const oldZoom = state.viewport.zoom;
    const newZoom = clamp(oldZoom * factor, 0.1, 4);
    if (Math.abs(newZoom - oldZoom) < 1e-6) return;

    const worldX = (screenPoint.x - state.viewport.x) / oldZoom;
    const worldY = (screenPoint.y - state.viewport.y) / oldZoom;

    state = {
      ...state,
      viewport: {
        x: screenPoint.x - worldX * newZoom,
        y: screenPoint.y - worldY * newZoom,
        zoom: newZoom,
      },
    };
    emit();
  }

  function fitToView(canvasWidth: number, canvasHeight: number): void {
    const nextViewport = computeFitViewport(
      state.document.blocks,
      canvasWidth,
      canvasHeight
    );
    setViewport(nextViewport);
  }

  function setToolMode(mode: ToolMode): void {
    if (state.toolMode === mode) return;
    state = {
      ...state,
      toolMode: mode,
    };
    emit();
  }

  // --- Selection ---

  function selectBlocks(ids: string[], additive = false): void {
    const validSet = new Set(state.document.blocks.map((b) => b.id));
    const filtered = ids.filter((id) => validSet.has(id));

    const nextBlockIds = additive
      ? Array.from(new Set([...state.selection.blockIds, ...filtered]))
      : Array.from(new Set(filtered));
    const nextEdgeIds = additive ? state.selection.edgeIds : [];

    state = {
      ...state,
      selection: {
        blockIds: nextBlockIds,
        edgeIds: nextEdgeIds,
      },
    };
    emit();
  }

  function selectEdges(ids: string[], additive = false): void {
    const validSet = new Set(state.document.edges.map((e) => e.id));
    const filtered = ids.filter((id) => validSet.has(id));

    const nextBlockIds = additive ? state.selection.blockIds : [];
    const nextEdgeIds = additive
      ? Array.from(new Set([...state.selection.edgeIds, ...filtered]))
      : Array.from(new Set(filtered));

    state = {
      ...state,
      selection: {
        blockIds: nextBlockIds,
        edgeIds: nextEdgeIds,
      },
    };
    emit();
  }

  function setSelection(selection: SelectionState): void {
    const pruned = pruneSelection(
      {
        blockIds: Array.from(new Set(selection.blockIds)),
        edgeIds: Array.from(new Set(selection.edgeIds)),
      },
      state.document
    );
    state = {
      ...state,
      selection: pruned,
    };
    emit();
  }

  function selectAll(): void {
    state = {
      ...state,
      selection: {
        blockIds: state.document.blocks.map((b) => b.id),
        edgeIds: state.document.edges.map((e) => e.id),
      },
    };
    emit();
  }

  function clearSelection(): void {
    if (
      state.selection.blockIds.length === 0 &&
      state.selection.edgeIds.length === 0
    ) {
      return;
    }
    state = {
      ...state,
      selection: { blockIds: [], edgeIds: [] },
    };
    emit();
  }

  // --- Block Operations ---

  function addBlock(
    kind: BlockKind,
    worldX: number,
    worldY: number,
    overrides?: Partial<BlockNode>
  ): BlockNode {
    const existingZ = state.document.blocks.map((b) => b.zIndex);
    const nextZ =
      kind === 'group'
        ? Math.min(0, ...(existingZ.length > 0 ? existingZ : [0])) - 1
        : (existingZ.length > 0 ? Math.max(...existingZ) : 0) + 1;

    const base = createBlockFromKind(kind, worldX, worldY, nextZ);
    const created: BlockNode = {
      ...base,
      ...overrides,
      id: overrides?.id ?? base.id,
      ports: overrides?.ports ? cloneDeep(overrides.ports) : base.ports,
    };

    commitDocumentState(
      {
        ...state.document,
        blocks: [...state.document.blocks, created],
      },
      {
        selection: { blockIds: [created.id], edgeIds: [] },
      }
    );

    return created;
  }

  function updateBlock(id: string, patch: Partial<Omit<BlockNode, 'id'>>): void {
    const idx = state.document.blocks.findIndex((b) => b.id === id);
    if (idx === -1) return;

    const nextBlocks = state.document.blocks.slice();
    nextBlocks[idx] = {
      ...nextBlocks[idx],
      ...patch,
      id,
    };

    commitDocumentState({
      ...state.document,
      blocks: nextBlocks,
    });
  }

  function updateBlocksBatch(
    updates: Array<{ id: string; patch: Partial<Omit<BlockNode, 'id'>> }>
  ): void {
    if (updates.length === 0) return;
    const patchMap = new Map(updates.map((u) => [u.id, u.patch]));
    let changed = false;

    const nextBlocks = state.document.blocks.map((block) => {
      const patch = patchMap.get(block.id);
      if (!patch) return block;
      changed = true;
      return {
        ...block,
        ...patch,
        id: block.id,
      };
    });

    if (!changed) return;
    commitDocumentState({
      ...state.document,
      blocks: nextBlocks,
    });
  }

  function moveBlocks(ids: string[], dx: number, dy: number): void {
    if (ids.length === 0 || (dx === 0 && dy === 0)) return;
    const idSet = new Set(ids);
    let changed = false;

    const nextBlocks = state.document.blocks.map((block) => {
      if (!idSet.has(block.id) || block.locked) return block;
      changed = true;
      return {
        ...block,
        x: block.x + dx,
        y: block.y + dy,
      };
    });

    if (!changed) return;
    commitDocumentState({
      ...state.document,
      blocks: nextBlocks,
    });
  }

  function nudgeSelected(dx: number, dy: number): void {
    moveBlocks(state.selection.blockIds, dx, dy);
  }

  function resizeBlock(id: string, rect: Rect): void {
    const target = state.document.blocks.find((b) => b.id === id);
    if (!target || target.locked) return;
    updateBlock(id, {
      x: rect.x,
      y: rect.y,
      width: Math.max(20, rect.width),
      height: Math.max(20, rect.height),
    });
  }

  function addPortToBlock(
    blockId: string,
    side: PortSide,
    label?: string
  ): Port | null {
    const block = state.document.blocks.find((b) => b.id === blockId);
    if (!block) return null;

    const newPort: Port = {
      id: generateId('port'),
      side,
      offset: 0.5,
      label,
      kind: 'bidirectional',
    };

    const sameSideIndices: number[] = [];
    const nextPorts = block.ports.map((p, idx) => {
      if (p.side === side) sameSideIndices.push(idx);
      return { ...p };
    });
    sameSideIndices.push(nextPorts.length);
    nextPorts.push(newPort);

    const totalOnSide = sameSideIndices.length;
    for (let i = 0; i < totalOnSide; i++) {
      const portIndex = sameSideIndices[i];
      const offset = clamp(
        Number(((i + 1) / (totalOnSide + 1)).toFixed(3)),
        0.1,
        0.9
      );
      nextPorts[portIndex].offset = offset;
    }

    updateBlock(blockId, { ports: nextPorts });
    return nextPorts[nextPorts.length - 1];
  }

  function updatePort(
    blockId: string,
    portId: string,
    patch: Partial<Omit<Port, 'id'>>
  ): void {
    const block = state.document.blocks.find((b) => b.id === blockId);
    if (!block) return;

    const idx = block.ports.findIndex((p) => p.id === portId);
    if (idx === -1) return;

    const nextPorts = block.ports.slice();
    const updated: Port = {
      ...nextPorts[idx],
      ...patch,
      id: portId,
    };
    if (patch.offset !== undefined) {
      updated.offset = clamp(patch.offset, 0.1, 0.9);
    }
    nextPorts[idx] = updated;
    updateBlock(blockId, { ports: nextPorts });
  }

  function removePortFromBlock(blockId: string, portId: string): void {
    const block = state.document.blocks.find((b) => b.id === blockId);
    if (!block) return;
    if (!block.ports.some((p) => p.id === portId)) return;

    const nextBlocks = state.document.blocks.map((b) =>
      b.id === blockId
        ? { ...b, ports: b.ports.filter((p) => p.id !== portId) }
        : b
    );
    const nextEdges = state.document.edges.filter(
      (e) =>
        !(e.sourceBlockId === blockId && e.sourcePortId === portId) &&
        !(e.targetBlockId === blockId && e.targetPortId === portId)
    );

    commitDocumentState({
      ...state.document,
      blocks: nextBlocks,
      edges: nextEdges,
    });
  }

  function bringToFront(ids: string[]): void {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const maxZ = state.document.blocks.reduce(
      (max, b) => Math.max(max, b.zIndex),
      0
    );
    let cursor = maxZ + 1;

    const nextBlocks = state.document.blocks.map((b) =>
      idSet.has(b.id) ? { ...b, zIndex: cursor++ } : b
    );

    commitDocumentState({
      ...state.document,
      blocks: nextBlocks,
    });
  }

  function sendToBack(ids: string[]): void {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const minZ = state.document.blocks.reduce(
      (min, b) => Math.min(min, b.zIndex),
      0
    );
    let cursor = minZ - idSet.size;

    const nextBlocks = state.document.blocks.map((b) =>
      idSet.has(b.id) ? { ...b, zIndex: cursor++ } : b
    );

    commitDocumentState({
      ...state.document,
      blocks: nextBlocks,
    });
  }

  function alignSelected(action: AlignAction): void {
    const selectedSet = new Set(state.selection.blockIds);
    const targets = state.document.blocks.filter(
      (b) => selectedSet.has(b.id) && !b.locked
    );

    if (action === 'distribute-x' || action === 'distribute-y') {
      if (targets.length < 3) return;
    } else if (targets.length < 2) {
      return;
    }

    const posMap = new Map<string, { x: number; y: number }>();

    if (action === 'left') {
      const minX = Math.min(...targets.map((b) => b.x));
      for (const b of targets) posMap.set(b.id, { x: minX, y: b.y });
    } else if (action === 'right') {
      const maxRight = Math.max(...targets.map((b) => b.x + b.width));
      for (const b of targets) {
        posMap.set(b.id, { x: maxRight - b.width, y: b.y });
      }
    } else if (action === 'center-x') {
      const minX = Math.min(...targets.map((b) => b.x));
      const maxRight = Math.max(...targets.map((b) => b.x + b.width));
      const centerX = (minX + maxRight) / 2;
      for (const b of targets) {
        posMap.set(b.id, { x: centerX - b.width / 2, y: b.y });
      }
    } else if (action === 'top') {
      const minY = Math.min(...targets.map((b) => b.y));
      for (const b of targets) posMap.set(b.id, { x: b.x, y: minY });
    } else if (action === 'bottom') {
      const maxBottom = Math.max(...targets.map((b) => b.y + b.height));
      for (const b of targets) {
        posMap.set(b.id, { x: b.x, y: maxBottom - b.height });
      }
    } else if (action === 'center-y') {
      const minY = Math.min(...targets.map((b) => b.y));
      const maxBottom = Math.max(...targets.map((b) => b.y + b.height));
      const centerY = (minY + maxBottom) / 2;
      for (const b of targets) {
        posMap.set(b.id, { x: b.x, y: centerY - b.height / 2 });
      }
    } else if (action === 'distribute-x') {
      const sorted = targets.slice().sort((a, b) => a.x - b.x);
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const span = last.x + last.width - first.x;
      const totalWidth = sorted.reduce((acc, b) => acc + b.width, 0);
      const gap = (span - totalWidth) / (sorted.length - 1);
      let cursorX = first.x;
      for (const b of sorted) {
        posMap.set(b.id, { x: cursorX, y: b.y });
        cursorX += b.width + gap;
      }
    } else if (action === 'distribute-y') {
      const sorted = targets.slice().sort((a, b) => a.y - b.y);
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const span = last.y + last.height - first.y;
      const totalHeight = sorted.reduce((acc, b) => acc + b.height, 0);
      const gap = (span - totalHeight) / (sorted.length - 1);
      let cursorY = first.y;
      for (const b of sorted) {
        posMap.set(b.id, { x: b.x, y: cursorY });
        cursorY += b.height + gap;
      }
    }

    const nextBlocks = state.document.blocks.map((b) => {
      const next = posMap.get(b.id);
      return next ? { ...b, x: next.x, y: next.y } : b;
    });

    commitDocumentState({
      ...state.document,
      blocks: nextBlocks,
    });
  }

  function groupSelected(): BlockNode | null {
    const selectedSet = new Set(state.selection.blockIds);
    const selectedBlocks = state.document.blocks.filter((b) =>
      selectedSet.has(b.id)
    );
    const bounds = getBlocksBounds(selectedBlocks);
    if (!bounds) return null;

    const minZ = state.document.blocks.reduce(
      (min, b) => Math.min(min, b.zIndex),
      0
    );
    const padX = 32;
    const padTop = 48;
    const padBottom = 32;

    const groupBlock = createBlockFromKind(
      'group',
      bounds.x - padX,
      bounds.y - padTop,
      minZ - 1
    );
    groupBlock.width = bounds.width + padX * 2;
    groupBlock.height = bounds.height + padTop + padBottom;
    groupBlock.label = 'Group';

    commitDocumentState(
      {
        ...state.document,
        blocks: [...state.document.blocks, groupBlock],
      },
      {
        selection: { blockIds: [groupBlock.id], edgeIds: [] },
      }
    );

    return groupBlock;
  }

  function deleteSelected(): void {
    const selectedBlockSet = new Set(state.selection.blockIds);
    const selectedEdgeSet = new Set(state.selection.edgeIds);

    const deletedBlockIds = new Set(
      state.document.blocks
        .filter((b) => selectedBlockSet.has(b.id) && !b.locked)
        .map((b) => b.id)
    );

    if (deletedBlockIds.size === 0 && selectedEdgeSet.size === 0) return;

    const nextBlocks = state.document.blocks.filter(
      (b) => !deletedBlockIds.has(b.id)
    );
    const nextEdges = state.document.edges.filter(
      (e) =>
        !selectedEdgeSet.has(e.id) &&
        !deletedBlockIds.has(e.sourceBlockId) &&
        !deletedBlockIds.has(e.targetBlockId)
    );

    commitDocumentState(
      {
        ...state.document,
        blocks: nextBlocks,
        edges: nextEdges,
      },
      {
        selection: { blockIds: [], edgeIds: [] },
      }
    );
  }

  function extractClipboardPayload(): ClipboardData | null {
    const selectedBlockSet = new Set(state.selection.blockIds);
    const blocks = state.document.blocks.filter((b) =>
      selectedBlockSet.has(b.id)
    );
    if (blocks.length === 0) return null;

    const edges = state.document.edges.filter(
      (e) =>
        selectedBlockSet.has(e.sourceBlockId) &&
        selectedBlockSet.has(e.targetBlockId)
    );

    return {
      blocks: cloneDeep(blocks),
      edges: cloneDeep(edges),
    };
  }

  function insertClonedPayload(payload: ClipboardData, offset: Point): void {
    if (payload.blocks.length === 0) return;

    const maxZ = state.document.blocks.reduce(
      (max, b) => Math.max(max, b.zIndex),
      0
    );

    const blockIdMap = new Map<string, string>();
    const portIdMap = new Map<string, string>();

    const sortedBlocks = payload.blocks
      .slice()
      .sort((a, b) => a.zIndex - b.zIndex);

    let nextZ = maxZ + 1;
    const newBlocks: BlockNode[] = sortedBlocks.map((b) => {
      const newBlockId = generateId('blk');
      blockIdMap.set(b.id, newBlockId);
      const newPorts: Port[] = b.ports.map((p) => {
        const newPortId = generateId('port');
        portIdMap.set(`${b.id}:${p.id}`, newPortId);
        return { ...p, id: newPortId };
      });

      return {
        ...b,
        id: newBlockId,
        x: b.x + offset.x,
        y: b.y + offset.y,
        locked: false,
        zIndex: b.kind === 'group' ? b.zIndex : nextZ++,
        ports: newPorts,
      };
    });

    const newEdges: ConnectionEdge[] = [];
    for (const e of payload.edges) {
      const srcBlock = blockIdMap.get(e.sourceBlockId);
      const tgtBlock = blockIdMap.get(e.targetBlockId);
      const srcPort = portIdMap.get(`${e.sourceBlockId}:${e.sourcePortId}`);
      const tgtPort = portIdMap.get(`${e.targetBlockId}:${e.targetPortId}`);
      if (!srcBlock || !tgtBlock || !srcPort || !tgtPort) continue;

      newEdges.push({
        ...e,
        id: generateId('edge'),
        sourceBlockId: srcBlock,
        sourcePortId: srcPort,
        targetBlockId: tgtBlock,
        targetPortId: tgtPort,
      });
    }

    commitDocumentState(
      {
        ...state.document,
        blocks: [...state.document.blocks, ...newBlocks],
        edges: [...state.document.edges, ...newEdges],
      },
      {
        selection: {
          blockIds: newBlocks.map((b) => b.id),
          edgeIds: newEdges.map((e) => e.id),
        },
      }
    );
  }

  function copySelected(): void {
    const payload = extractClipboardPayload();
    if (!payload) return;
    state = {
      ...state,
      clipboard: payload,
    };
    emit();
  }

  function pasteClipboard(offset: Point = { x: 32, y: 32 }): void {
    if (!state.clipboard) return;
    insertClonedPayload(state.clipboard, offset);
  }

  function duplicateSelected(): void {
    const payload = extractClipboardPayload();
    if (!payload) return;
    insertClonedPayload(payload, { x: 32, y: 32 });
  }

  // --- Edge Operations ---

  function addEdge(
    sourceBlockId: string,
    sourcePortId: string,
    targetBlockId: string,
    targetPortId: string,
    overrides?: Partial<ConnectionEdge>
  ): ConnectionEdge | null {
    if (sourceBlockId === targetBlockId && sourcePortId === targetPortId) {
      return null;
    }

    const srcBlock = state.document.blocks.find((b) => b.id === sourceBlockId);
    const tgtBlock = state.document.blocks.find((b) => b.id === targetBlockId);
    if (!srcBlock || !tgtBlock) return null;
    if (!srcBlock.ports.some((p) => p.id === sourcePortId)) return null;
    if (!tgtBlock.ports.some((p) => p.id === targetPortId)) return null;

    const duplicate = state.document.edges.some(
      (e) =>
        e.sourceBlockId === sourceBlockId &&
        e.sourcePortId === sourcePortId &&
        e.targetBlockId === targetBlockId &&
        e.targetPortId === targetPortId
    );
    if (duplicate) return null;

    const edge: ConnectionEdge = {
      id: overrides?.id ?? generateId('edge'),
      sourceBlockId,
      sourcePortId,
      targetBlockId,
      targetPortId,
      routing: state.document.settings.defaultRouting,
      lineStyle: 'solid',
      strokeWidth: 2,
      startMarker: 'none',
      endMarker: 'arrow',
      ...overrides,
    };

    commitDocumentState({
      ...state.document,
      edges: [...state.document.edges, edge],
    });

    return edge;
  }

  function updateEdge(
    id: string,
    patch: Partial<Omit<ConnectionEdge, 'id'>>
  ): void {
    const idx = state.document.edges.findIndex((e) => e.id === id);
    if (idx === -1) return;

    const nextEdges = state.document.edges.slice();
    nextEdges[idx] = {
      ...nextEdges[idx],
      ...patch,
      id,
    };

    commitDocumentState({
      ...state.document,
      edges: nextEdges,
    });
  }

  function reverseEdge(id: string): void {
    const edge = state.document.edges.find((e) => e.id === id);
    if (!edge) return;
    updateEdge(id, {
      sourceBlockId: edge.targetBlockId,
      sourcePortId: edge.targetPortId,
      targetBlockId: edge.sourceBlockId,
      targetPortId: edge.sourcePortId,
    });
  }

  function rewireEdge(
    edgeId: string,
    end: 'source' | 'target',
    newBlockId: string,
    newPortId: string
  ): void {
    const edge = state.document.edges.find((e) => e.id === edgeId);
    if (!edge) return;

    const targetBlock = state.document.blocks.find((b) => b.id === newBlockId);
    if (!targetBlock || !targetBlock.ports.some((p) => p.id === newPortId)) {
      return;
    }

    const nextSrcBlock = end === 'source' ? newBlockId : edge.sourceBlockId;
    const nextSrcPort = end === 'source' ? newPortId : edge.sourcePortId;
    const nextTgtBlock = end === 'target' ? newBlockId : edge.targetBlockId;
    const nextTgtPort = end === 'target' ? newPortId : edge.targetPortId;

    if (nextSrcBlock === nextTgtBlock && nextSrcPort === nextTgtPort) {
      return;
    }

    const duplicate = state.document.edges.some(
      (e) =>
        e.id !== edgeId &&
        e.sourceBlockId === nextSrcBlock &&
        e.sourcePortId === nextSrcPort &&
        e.targetBlockId === nextTgtBlock &&
        e.targetPortId === nextTgtPort
    );
    if (duplicate) return;

    updateEdge(edgeId, {
      sourceBlockId: nextSrcBlock,
      sourcePortId: nextSrcPort,
      targetBlockId: nextTgtBlock,
      targetPortId: nextTgtPort,
      bendOffset: undefined,
    });
  }

  function deleteEdge(id: string): void {
    if (!state.document.edges.some((e) => e.id === id)) return;
    commitDocumentState({
      ...state.document,
      edges: state.document.edges.filter((e) => e.id !== id),
    });
  }

  // --- Transient Crisp Interaction State ---

  function setActiveGuides(guides: SnapGuide[]): void {
    if (guides.length === 0 && state.activeGuides.length === 0) return;
    state = {
      ...state,
      activeGuides: guides,
    };
    emit();
  }

  function startConnectionDraft(draft: ConnectionDraft): void {
    state = {
      ...state,
      connectionDraft: draft,
      quickAddPrompt: null,
    };
    emit();
  }

  function updateConnectionDraft(
    cursorWorld: Point,
    snappedTarget: MagneticSnapResult | null
  ): void {
    if (!state.connectionDraft) return;
    const prevSnap = state.connectionDraft.snappedTarget;
    const snapChanged =
      snappedTarget !== null &&
      (prevSnap === null ||
        prevSnap.blockId !== snappedTarget.blockId ||
        prevSnap.portId !== snappedTarget.portId);

    state = {
      ...state,
      connectionDraft: {
        ...state.connectionDraft,
        cursorWorld,
        snappedTarget,
      },
      lastSnapEventId: snapChanged
        ? state.lastSnapEventId + 1
        : state.lastSnapEventId,
    };
    emit();
  }

  function cancelConnectionDraft(): void {
    if (!state.connectionDraft) return;
    state = {
      ...state,
      connectionDraft: null,
    };
    emit();
  }

  function completeConnectionDraft(screenPoint?: Point): {
    connected: boolean;
    openedQuickAdd: boolean;
  } {
    const draft = state.connectionDraft;
    if (!draft) {
      return { connected: false, openedQuickAdd: false };
    }

    if (draft.snappedTarget) {
      const target = draft.snappedTarget;

      if (draft.mode === 'create') {
        state = { ...state, connectionDraft: null };
        const edge = addEdge(
          draft.sourceBlockId,
          draft.sourcePortId,
          target.blockId,
          target.portId
        );
        if (edge) {
          state = {
            ...state,
            selection: { blockIds: [], edgeIds: [edge.id] },
            lastSnapEventId: state.lastSnapEventId + 1,
          };
          emit();
          return { connected: true, openedQuickAdd: false };
        }
        emit();
        return { connected: false, openedQuickAdd: false };
      }

      if (draft.mode === 'rewire-source' && draft.rewiringEdgeId) {
        state = { ...state, connectionDraft: null };
        rewireEdge(
          draft.rewiringEdgeId,
          'source',
          target.blockId,
          target.portId
        );
        state = {
          ...state,
          selection: { blockIds: [], edgeIds: [draft.rewiringEdgeId] },
          lastSnapEventId: state.lastSnapEventId + 1,
        };
        emit();
        return { connected: true, openedQuickAdd: false };
      }

      if (draft.mode === 'rewire-target' && draft.rewiringEdgeId) {
        state = { ...state, connectionDraft: null };
        rewireEdge(
          draft.rewiringEdgeId,
          'target',
          target.blockId,
          target.portId
        );
        state = {
          ...state,
          selection: { blockIds: [], edgeIds: [draft.rewiringEdgeId] },
          lastSnapEventId: state.lastSnapEventId + 1,
        };
        emit();
        return { connected: true, openedQuickAdd: false };
      }
    }

    // No snapped target: check if we should open quick-add prompt
    if (draft.mode === 'create' && screenPoint) {
      const sourceBlock = state.document.blocks.find(
        (b) => b.id === draft.sourceBlockId
      );
      const sourcePort = sourceBlock?.ports.find(
        (p) => p.id === draft.sourcePortId
      );
      if (sourceBlock && sourcePort) {
        const anchor = getPortAnchor(sourceBlock, sourcePort);
        const movedDist = distance(anchor.point, draft.cursorWorld);
        if (movedDist > 24) {
          state = {
            ...state,
            connectionDraft: null,
            quickAddPrompt: {
              worldPoint: { ...draft.cursorWorld },
              screenPoint: { ...screenPoint },
              fromBlockId: draft.sourceBlockId,
              fromPortId: draft.sourcePortId,
            },
          };
          emit();
          return { connected: false, openedQuickAdd: true };
        }
      }
    }

    state = {
      ...state,
      connectionDraft: null,
    };
    emit();
    return { connected: false, openedQuickAdd: false };
  }

  function openQuickAdd(prompt: QuickAddPrompt): void {
    state = {
      ...state,
      quickAddPrompt: prompt,
      connectionDraft: null,
    };
    emit();
  }

  function closeQuickAdd(): void {
    if (!state.quickAddPrompt) return;
    state = {
      ...state,
      quickAddPrompt: null,
    };
    emit();
  }

  function completeQuickAdd(kind: BlockKind): BlockNode | null {
    const prompt = state.quickAddPrompt;
    if (!prompt) return null;

    const sourceBlock = state.document.blocks.find(
      (b) => b.id === prompt.fromBlockId
    );
    const sourcePort = sourceBlock?.ports.find(
      (p) => p.id === prompt.fromPortId
    );

    if (!sourceBlock || !sourcePort) {
      closeQuickAdd();
      return null;
    }

    const sourceAnchor = getPortAnchor(sourceBlock, sourcePort);
    const spec =
      BLOCK_PALETTE.find((item) => item.kind === kind) ?? BLOCK_PALETTE[0];

    let targetX = prompt.worldPoint.x - spec.defaultWidth / 2;
    let targetY = prompt.worldPoint.y - spec.defaultHeight / 2;

    if (state.document.settings.snapToGrid) {
      targetX = snapValueToGrid(targetX, state.document.settings.gridSize);
      targetY = snapValueToGrid(targetY, state.document.settings.gridSize);
    }

    beginTransaction();
    const createdBlock = addBlock(kind, targetX, targetY);
    const facingPort = pickOptimalFacingPort(
      createdBlock,
      sourceAnchor.point,
      sourceAnchor.normal
    );
    if (facingPort) {
      addEdge(
        prompt.fromBlockId,
        prompt.fromPortId,
        createdBlock.id,
        facingPort.id
      );
    }
    state = {
      ...state,
      selection: { blockIds: [createdBlock.id], edgeIds: [] },
      quickAddPrompt: null,
      lastSnapEventId: state.lastSnapEventId + 1,
    };
    commitTransaction();
    emit();

    return createdBlock;
  }

  return {
    getState,
    subscribe,
    beginTransaction,
    commitTransaction,
    undo,
    redo,
    setDocumentName,
    updateSettings,
    newDocument,
    loadDocumentById,
    deleteDocumentById,
    importDocument,
    setViewport,
    panBy,
    zoomAt,
    fitToView,
    setToolMode,
    selectBlocks,
    selectEdges,
    setSelection,
    selectAll,
    clearSelection,
    addBlock,
    updateBlock,
    updateBlocksBatch,
    moveBlocks,
    nudgeSelected,
    resizeBlock,
    addPortToBlock,
    updatePort,
    removePortFromBlock,
    bringToFront,
    sendToBack,
    alignSelected,
    groupSelected,
    deleteSelected,
    duplicateSelected,
    copySelected,
    pasteClipboard,
    addEdge,
    updateEdge,
    reverseEdge,
    rewireEdge,
    deleteEdge,
    setActiveGuides,
    startConnectionDraft,
    updateConnectionDraft,
    cancelConnectionDraft,
    completeConnectionDraft,
    openQuickAdd,
    closeQuickAdd,
    completeQuickAdd,
  };
}

export const diagramStore: DiagramStoreAPI = createDiagramStore();

export function useDiagramStore<T>(
  selector: (state: DiagramAppState) => T
): T {
  const cacheRef = useRef<{
    initialized: boolean;
    state: DiagramAppState | null;
    value: T | undefined;
  }>({
    initialized: false,
    state: null,
    value: undefined,
  });

  const getSnapshot = (): T => {
    const currentState = diagramStore.getState();
    if (cacheRef.current.initialized && cacheRef.current.state === currentState) {
      return cacheRef.current.value as T;
    }
    const nextValue = selector(currentState);
    if (
      cacheRef.current.initialized &&
      Object.is(cacheRef.current.value, nextValue)
    ) {
      cacheRef.current.state = currentState;
      return cacheRef.current.value as T;
    }
    cacheRef.current = {
      initialized: true,
      state: currentState,
      value: nextValue,
    };
    return nextValue;
  };

  return useSyncExternalStore(diagramStore.subscribe, getSnapshot, getSnapshot);
}
