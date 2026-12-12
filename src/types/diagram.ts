export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PortSide = 'top' | 'right' | 'bottom' | 'left';

export type PortKind = 'in' | 'out' | 'bidirectional';

export interface Port {
  id: string;
  side: PortSide;
  /** Position along the side in [0.1, 0.9]; 0.5 is exact center. */
  offset: number;
  label?: string;
  kind?: PortKind;
}

export type BlockKind =
  | 'process'
  | 'system'
  | 'io'
  | 'decision'
  | 'database'
  | 'queue'
  | 'terminal'
  | 'service'
  | 'cloud'
  | 'junction'
  | 'group'
  | 'note';

export type BorderStyle = 'solid' | 'dashed' | 'dotted';

export interface BlockNode {
  id: string;
  kind: BlockKind;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  subtitle?: string;
  accentColor: string;
  fillColor?: string;
  borderStyle: BorderStyle;
  ports: Port[];
  locked?: boolean;
  zIndex: number;
}

export type RoutingMode = 'orthogonal' | 'bezier' | 'straight';

export type LineStyle = 'solid' | 'dashed' | 'dotted';

export type MarkerType = 'arrow' | 'open-arrow' | 'diamond' | 'circle' | 'none';

export interface ConnectionEdge {
  id: string;
  sourceBlockId: string;
  sourcePortId: string;
  targetBlockId: string;
  targetPortId: string;
  label?: string;
  routing: RoutingMode;
  lineStyle: LineStyle;
  color?: string;
  strokeWidth: number;
  startMarker: MarkerType;
  endMarker: MarkerType;
  animated?: boolean;
  /** Manual offset (in world px) for orthogonal middle segment tuning. */
  bendOffset?: number;
}

export type GridStyle = 'dots' | 'grid' | 'none';

export type ThemeMode = 'light' | 'dark';

export type ToolMode = 'select' | 'pan';

export interface CanvasSettings {
  gridSize: number;
  snapToGrid: boolean;
  smartGuides: boolean;
  gridStyle: GridStyle;
  defaultRouting: RoutingMode;
  showCrossingHalos: boolean;
  soundEffects: boolean;
  theme: ThemeMode;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export interface DiagramDocument {
  schemaVersion: 1;
  id: string;
  name: string;
  updatedAt: number;
  blocks: BlockNode[];
  edges: ConnectionEdge[];
  settings: CanvasSettings;
}

export interface PortAnchor {
  blockId: string;
  portId: string;
  side: PortSide;
  point: Point;
  normal: Point;
  label?: string;
}

export interface DraggableSegment {
  axis: 'x' | 'y';
  midpoint: Point;
  segmentIndex: number;
}

export interface RoutedEdge {
  edgeId: string;
  points: Point[];
  svgPath: string;
  labelPoint: Point;
  startPoint: Point;
  startNormal: Point;
  endPoint: Point;
  endNormal: Point;
  draggableSegment?: DraggableSegment;
}

export interface MagneticSnapResult {
  blockId: string;
  portId: string;
  side: PortSide;
  point: Point;
  normal: Point;
  distance: number;
  snappedToBlockBody: boolean;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  position: number;
  start: number;
  end: number;
  kind: 'align' | 'center' | 'spacing';
}

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface ConnectionDraft {
  mode: 'create' | 'rewire-source' | 'rewire-target';
  rewiringEdgeId?: string;
  sourceBlockId: string;
  sourcePortId: string;
  cursorWorld: Point;
  snappedTarget: MagneticSnapResult | null;
}

export interface QuickAddPrompt {
  worldPoint: Point;
  screenPoint: Point;
  fromBlockId: string;
  fromPortId: string;
}

export interface SelectionState {
  blockIds: string[];
  edgeIds: string[];
}

export interface DocumentMeta {
  id: string;
  name: string;
  updatedAt: number;
  blockCount: number;
  edgeCount: number;
}

export interface PaletteItem {
  kind: BlockKind;
  category: 'Core' | 'Engineering' | 'Annotation';
  name: string;
  description: string;
  defaultWidth: number;
  defaultHeight: number;
  defaultLabel: string;
  defaultSubtitle?: string;
  defaultAccent: string;
  defaultPorts: Array<{
    side: PortSide;
    offset: number;
    label?: string;
    kind?: PortKind;
  }>;
}

export interface DiagramTemplate {
  id: string;
  name: string;
  description: string;
  createDocument: () => DiagramDocument;
}

export type AlignAction =
  | 'left'
  | 'center-x'
  | 'right'
  | 'top'
  | 'center-y'
  | 'bottom'
  | 'distribute-x'
  | 'distribute-y';

export interface ClipboardData {
  blocks: BlockNode[];
  edges: ConnectionEdge[];
}

export interface DiagramAppState {
  document: DiagramDocument;
  documents: DocumentMeta[];
  viewport: Viewport;
  selection: SelectionState;
  toolMode: ToolMode;
  activeGuides: SnapGuide[];
  connectionDraft: ConnectionDraft | null;
  quickAddPrompt: QuickAddPrompt | null;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  lastSnapEventId: number;
  lastSavedAt: number;
  clipboard: ClipboardData | null;
}

export interface DiagramStoreAPI {
  getState: () => DiagramAppState;
  subscribe: (listener: () => void) => () => void;

  // History / Transactions
  beginTransaction: () => void;
  commitTransaction: () => void;
  undo: () => void;
  redo: () => void;

  // Document management
  setDocumentName: (name: string) => void;
  updateSettings: (patch: Partial<CanvasSettings>) => void;
  newDocument: (templateId?: string) => void;
  loadDocumentById: (id: string) => void;
  deleteDocumentById: (id: string) => void;
  importDocument: (doc: DiagramDocument) => void;

  // Viewport & Tooling
  setViewport: (viewport: Viewport) => void;
  panBy: (dx: number, dy: number) => void;
  zoomAt: (factor: number, screenPoint: Point) => void;
  fitToView: (canvasWidth: number, canvasHeight: number) => void;
  setToolMode: (mode: ToolMode) => void;

  // Selection
  selectBlocks: (ids: string[], additive?: boolean) => void;
  selectEdges: (ids: string[], additive?: boolean) => void;
  setSelection: (selection: SelectionState) => void;
  selectAll: () => void;
  clearSelection: () => void;

  // Block operations
  addBlock: (kind: BlockKind, worldX: number, worldY: number, overrides?: Partial<BlockNode>) => BlockNode;
  updateBlock: (id: string, patch: Partial<Omit<BlockNode, 'id'>>) => void;
  updateBlocksBatch: (updates: Array<{ id: string; patch: Partial<Omit<BlockNode, 'id'>> }>) => void;
  moveBlocks: (ids: string[], dx: number, dy: number) => void;
  nudgeSelected: (dx: number, dy: number) => void;
  resizeBlock: (id: string, rect: Rect) => void;
  addPortToBlock: (blockId: string, side: PortSide, label?: string) => Port | null;
  updatePort: (blockId: string, portId: string, patch: Partial<Omit<Port, 'id'>>) => void;
  removePortFromBlock: (blockId: string, portId: string) => void;
  bringToFront: (ids: string[]) => void;
  sendToBack: (ids: string[]) => void;
  alignSelected: (action: AlignAction) => void;
  groupSelected: () => BlockNode | null;
  deleteSelected: () => void;
  duplicateSelected: () => void;
  copySelected: () => void;
  pasteClipboard: (offset?: Point) => void;

  // Edge operations
  addEdge: (
    sourceBlockId: string,
    sourcePortId: string,
    targetBlockId: string,
    targetPortId: string,
    overrides?: Partial<ConnectionEdge>
  ) => ConnectionEdge | null;
  updateEdge: (id: string, patch: Partial<Omit<ConnectionEdge, 'id'>>) => void;
  reverseEdge: (id: string) => void;
  rewireEdge: (
    edgeId: string,
    end: 'source' | 'target',
    newBlockId: string,
    newPortId: string
  ) => void;
  deleteEdge: (id: string) => void;

  // Transient crisp interaction state
  setActiveGuides: (guides: SnapGuide[]) => void;
  startConnectionDraft: (draft: ConnectionDraft) => void;
  updateConnectionDraft: (cursorWorld: Point, snappedTarget: MagneticSnapResult | null) => void;
  cancelConnectionDraft: () => void;
  completeConnectionDraft: (screenPoint?: Point) => { connected: boolean; openedQuickAdd: boolean };
  openQuickAdd: (prompt: QuickAddPrompt) => void;
  closeQuickAdd: () => void;
  completeQuickAdd: (kind: BlockKind) => BlockNode | null;
}
