import type { BlockNode, Point, Port, PortAnchor, PortSide, Rect, Viewport } from '../types/diagram';

export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function expandRect(r: Rect, padding: number): Rect {
  return {
    x: r.x - padding,
    y: r.y - padding,
    width: r.width + padding * 2,
    height: r.height + padding * 2,
  };
}

export function sideNormal(side: PortSide): Point {
  switch (side) {
    case 'top':
      return { x: 0, y: -1 };
    case 'right':
      return { x: 1, y: 0 };
    case 'bottom':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
  }
}

export function screenToWorld(point: Point, viewport: Viewport): Point {
  const zoom = viewport.zoom || 1;
  return {
    x: (point.x - viewport.x) / zoom,
    y: (point.y - viewport.y) / zoom,
  };
}

export function worldToScreen(point: Point, viewport: Viewport): Point {
  return {
    x: point.x * viewport.zoom + viewport.x,
    y: point.y * viewport.zoom + viewport.y,
  };
}

export function getPortAnchor(block: BlockNode, port: Port): PortAnchor {
  const offset = clamp(port.offset, 0, 1);
  let point: Point;

  switch (port.side) {
    case 'top':
      point = { x: block.x + block.width * offset, y: block.y };
      break;
    case 'right':
      point = { x: block.x + block.width, y: block.y + block.height * offset };
      break;
    case 'bottom':
      point = { x: block.x + block.width * offset, y: block.y + block.height };
      break;
    case 'left':
      point = { x: block.x, y: block.y + block.height * offset };
      break;
  }

  return {
    blockId: block.id,
    portId: port.id,
    side: port.side,
    point,
    normal: sideNormal(port.side),
    label: port.label,
  };
}

export function getBlockPortAnchors(block: BlockNode): PortAnchor[] {
  return block.ports.map((port) => getPortAnchor(block, port));
}

export function getBlocksBounds(blocks: BlockNode[]): Rect | null {
  if (blocks.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const block of blocks) {
    if (block.x < minX) minX = block.x;
    if (block.y < minY) minY = block.y;
    const right = block.x + block.width;
    const bottom = block.y + block.height;
    if (right > maxX) maxX = right;
    if (bottom > maxY) maxY = bottom;
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function rectIntersects(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

export function pointInRect(p: Point, r: Rect): boolean {
  return (
    p.x >= r.x &&
    p.x <= r.x + r.width &&
    p.y >= r.y &&
    p.y <= r.y + r.height
  );
}

export function computeFitViewport(
  blocks: BlockNode[],
  canvasWidth: number,
  canvasHeight: number,
  padding = 64
): Viewport {
  if (blocks.length === 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return { x: 0, y: 0, zoom: 1 };
  }

  const bounds = getBlocksBounds(blocks);
  if (!bounds) {
    return { x: 0, y: 0, zoom: 1 };
  }

  const availW = Math.max(1, canvasWidth - padding * 2);
  const availH = Math.max(1, canvasHeight - padding * 2);
  const contentW = Math.max(1, bounds.width);
  const contentH = Math.max(1, bounds.height);

  const zoom = clamp(Math.min(availW / contentW, availH / contentH), 0.15, 1.5);
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;

  return {
    x: canvasWidth / 2 - centerX * zoom,
    y: canvasHeight / 2 - centerY * zoom,
    zoom,
  };
}
