import type {
  BlockNode,
  CanvasSettings,
  Point,
  Rect,
  ResizeHandle,
  SnapGuide,
} from '../types/diagram';
import { getBlocksBounds } from './geometry';

export function snapValueToGrid(value: number, gridSize: number): number {
  if (gridSize <= 0) return value;
  return Math.round(value / gridSize) * gridSize;
}

interface AxisAnchor {
  value: number;
  isCenter: boolean;
}

function getRectXAnchors(r: Rect): AxisAnchor[] {
  return [
    { value: r.x, isCenter: false },
    { value: r.x + r.width / 2, isCenter: true },
    { value: r.x + r.width, isCenter: false },
  ];
}

function getRectYAnchors(r: Rect): AxisAnchor[] {
  return [
    { value: r.y, isCenter: false },
    { value: r.y + r.height / 2, isCenter: true },
    { value: r.y + r.height, isCenter: false },
  ];
}

function mergeGuides(guides: SnapGuide[]): SnapGuide[] {
  const merged = new Map<string, SnapGuide>();
  for (const g of guides) {
    const key = `${g.axis}:${Math.round(g.position * 2)}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...g });
    } else {
      existing.start = Math.min(existing.start, g.start);
      existing.end = Math.max(existing.end, g.end);
      if (g.kind === 'center') {
        existing.kind = 'center';
      }
    }
  }
  return Array.from(merged.values());
}

export function computeDragSnap(
  movingIds: Set<string>,
  proposedDelta: Point,
  blocks: BlockNode[],
  settings: CanvasSettings,
  snapThresholdWorld: number
): { snappedDelta: Point; guides: SnapGuide[] } {
  const movingBlocks = blocks.filter((b) => movingIds.has(b.id) && !b.locked);
  const origBounds = getBlocksBounds(movingBlocks);
  if (!origBounds) {
    return { snappedDelta: { ...proposedDelta }, guides: [] };
  }

  const staticBlocks = blocks.filter((b) => !movingIds.has(b.id));
  const proposedRect: Rect = {
    x: origBounds.x + proposedDelta.x,
    y: origBounds.y + proposedDelta.y,
    width: origBounds.width,
    height: origBounds.height,
  };

  let bestDx: number | null = null;
  let bestDistX = snapThresholdWorld + 1e-6;
  let bestDy: number | null = null;
  let bestDistY = snapThresholdWorld + 1e-6;

  if (settings.smartGuides && staticBlocks.length > 0) {
    const movingX = getRectXAnchors(proposedRect);
    const movingY = getRectYAnchors(proposedRect);

    for (const target of staticBlocks) {
      const targetX = getRectXAnchors(target);
      for (const m of movingX) {
        for (const t of targetX) {
          const dist = Math.abs(t.value - m.value);
          if (dist < bestDistX) {
            bestDistX = dist;
            bestDx = t.value - m.value;
          }
        }
      }

      const targetY = getRectYAnchors(target);
      for (const m of movingY) {
        for (const t of targetY) {
          const dist = Math.abs(t.value - m.value);
          if (dist < bestDistY) {
            bestDistY = dist;
            bestDy = t.value - m.value;
          }
        }
      }
    }
  }

  let finalDx = proposedDelta.x;
  let finalDy = proposedDelta.y;

  if (bestDx !== null) {
    finalDx = proposedDelta.x + bestDx;
  } else if (settings.snapToGrid) {
    const snappedX = snapValueToGrid(proposedRect.x, settings.gridSize);
    finalDx = snappedX - origBounds.x;
  }

  if (bestDy !== null) {
    finalDy = proposedDelta.y + bestDy;
  } else if (settings.snapToGrid) {
    const snappedY = snapValueToGrid(proposedRect.y, settings.gridSize);
    finalDy = snappedY - origBounds.y;
  }

  const guides: SnapGuide[] = [];
  if (settings.smartGuides && staticBlocks.length > 0) {
    const snappedRect: Rect = {
      x: origBounds.x + finalDx,
      y: origBounds.y + finalDy,
      width: origBounds.width,
      height: origBounds.height,
    };
    const snappedXAnchors = getRectXAnchors(snappedRect);
    const snappedYAnchors = getRectYAnchors(snappedRect);
    const eps = 0.5;

    for (const target of staticBlocks) {
      if (bestDx !== null) {
        const targetX = getRectXAnchors(target);
        for (const m of snappedXAnchors) {
          for (const t of targetX) {
            if (Math.abs(m.value - t.value) <= eps) {
              guides.push({
                axis: 'x',
                position: t.value,
                start: Math.min(snappedRect.y, target.y),
                end: Math.max(
                  snappedRect.y + snappedRect.height,
                  target.y + target.height
                ),
                kind: m.isCenter && t.isCenter ? 'center' : 'align',
              });
            }
          }
        }
      }

      if (bestDy !== null) {
        const targetY = getRectYAnchors(target);
        for (const m of snappedYAnchors) {
          for (const t of targetY) {
            if (Math.abs(m.value - t.value) <= eps) {
              guides.push({
                axis: 'y',
                position: t.value,
                start: Math.min(snappedRect.x, target.x),
                end: Math.max(
                  snappedRect.x + snappedRect.width,
                  target.x + target.width
                ),
                kind: m.isCenter && t.isCenter ? 'center' : 'align',
              });
            }
          }
        }
      }
    }
  }

  return {
    snappedDelta: { x: finalDx, y: finalDy },
    guides: mergeGuides(guides),
  };
}

export function computeResizeSnap(
  rect: Rect,
  handle: ResizeHandle,
  otherBlocks: BlockNode[],
  settings: CanvasSettings,
  minWidth: number,
  minHeight: number
): { rect: Rect; guides: SnapGuide[] } {
  const snapThreshold = 8;
  const moveWest = handle.includes('w');
  const moveEast = handle.includes('e');
  const moveNorth = handle.includes('n');
  const moveSouth = handle.includes('s');

  let left = rect.x;
  let right = rect.x + rect.width;
  let top = rect.y;
  let bottom = rect.y + rect.height;

  // First enforce minimum dimensions relative to the stationary edge
  if (right - left < minWidth) {
    if (moveWest && !moveEast) {
      left = right - minWidth;
    } else {
      right = left + minWidth;
    }
  }
  if (bottom - top < minHeight) {
    if (moveNorth && !moveSouth) {
      top = bottom - minHeight;
    } else {
      bottom = top + minHeight;
    }
  }

  let snappedXEdge: number | null = null;
  let snappedYEdge: number | null = null;
  const rawGuides: SnapGuide[] = [];

  // Snap horizontal active edge
  if (moveWest || moveEast) {
    const edgeVal = moveWest ? left : right;
    let bestTarget: number | null = null;
    let bestDist = snapThreshold + 1e-6;

    if (settings.smartGuides && otherBlocks.length > 0) {
      for (const b of otherBlocks) {
        const candidates = [b.x, b.x + b.width / 2, b.x + b.width];
        for (const c of candidates) {
          const dist = Math.abs(c - edgeVal);
          if (dist < bestDist) {
            bestDist = dist;
            bestTarget = c;
          }
        }
      }
    }

    if (bestTarget !== null) {
      if (moveWest && right - bestTarget >= minWidth) {
        left = bestTarget;
        snappedXEdge = bestTarget;
      } else if (moveEast && bestTarget - left >= minWidth) {
        right = bestTarget;
        snappedXEdge = bestTarget;
      }
    } else if (settings.snapToGrid) {
      const gridVal = snapValueToGrid(edgeVal, settings.gridSize);
      if (moveWest) {
        left = Math.min(gridVal, right - minWidth);
      } else if (moveEast) {
        right = Math.max(gridVal, left + minWidth);
      }
    }
  }

  // Snap vertical active edge
  if (moveNorth || moveSouth) {
    const edgeVal = moveNorth ? top : bottom;
    let bestTarget: number | null = null;
    let bestDist = snapThreshold + 1e-6;

    if (settings.smartGuides && otherBlocks.length > 0) {
      for (const b of otherBlocks) {
        const candidates = [b.y, b.y + b.height / 2, b.y + b.height];
        for (const c of candidates) {
          const dist = Math.abs(c - edgeVal);
          if (dist < bestDist) {
            bestDist = dist;
            bestTarget = c;
          }
        }
      }
    }

    if (bestTarget !== null) {
      if (moveNorth && bottom - bestTarget >= minHeight) {
        top = bestTarget;
        snappedYEdge = bestTarget;
      } else if (moveSouth && bestTarget - top >= minHeight) {
        bottom = bestTarget;
        snappedYEdge = bestTarget;
      }
    } else if (settings.snapToGrid) {
      const gridVal = snapValueToGrid(edgeVal, settings.gridSize);
      if (moveNorth) {
        top = Math.min(gridVal, bottom - minHeight);
      } else if (moveSouth) {
        bottom = Math.max(gridVal, top + minHeight);
      }
    }
  }

  const finalRect: Rect = {
    x: left,
    y: top,
    width: Math.max(minWidth, right - left),
    height: Math.max(minHeight, bottom - top),
  };

  const eps = 0.5;
  if (settings.smartGuides && otherBlocks.length > 0) {
    for (const b of otherBlocks) {
      if (snappedXEdge !== null) {
        const xs = [
          { v: b.x, c: false },
          { v: b.x + b.width / 2, c: true },
          { v: b.x + b.width, c: false },
        ];
        for (const x of xs) {
          if (Math.abs(x.v - snappedXEdge) <= eps) {
            rawGuides.push({
              axis: 'x',
              position: x.v,
              start: Math.min(finalRect.y, b.y),
              end: Math.max(finalRect.y + finalRect.height, b.y + b.height),
              kind: x.c ? 'center' : 'align',
            });
          }
        }
      }
      if (snappedYEdge !== null) {
        const ys = [
          { v: b.y, c: false },
          { v: b.y + b.height / 2, c: true },
          { v: b.y + b.height, c: false },
        ];
        for (const y of ys) {
          if (Math.abs(y.v - snappedYEdge) <= eps) {
            rawGuides.push({
              axis: 'y',
              position: y.v,
              start: Math.min(finalRect.x, b.x),
              end: Math.max(finalRect.x + finalRect.width, b.x + b.width),
              kind: y.c ? 'center' : 'align',
            });
          }
        }
      }
    }
  }

  return {
    rect: finalRect,
    guides: mergeGuides(rawGuides),
  };
}
