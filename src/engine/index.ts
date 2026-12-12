// Barrel exports for Schemata block diagram logic engine

export { diagramStore, useDiagramStore } from './store';

export {
  screenToWorld,
  worldToScreen,
  getPortAnchor,
  getBlockPortAnchors,
  getBlocksBounds,
  rectIntersects,
  pointInRect,
  computeFitViewport,
} from './geometry';

export {
  routeEdge,
  routeDraftConnection,
  findMagneticPort,
  findNearestPortOnBlock,
} from './router';

export {
  snapValueToGrid,
  computeDragSnap,
  computeResizeSnap,
} from './snapping';

export {
  BLOCK_PALETTE,
  ACCENT_SWATCHES,
  DIAGRAM_TEMPLATES,
  createBlockFromKind,
  createDefaultSettings,
} from './templates';

export {
  serializeDocument,
  parseDocument,
  exportToSvg,
  exportToMermaid,
  exportToPngDataUrl,
} from './io';
