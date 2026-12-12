import type {
  BlockNode,
  ConnectionEdge,
  DraggableSegment,
  MagneticSnapResult,
  Point,
  PortAnchor,
  Rect,
  RoutedEdge,
  RoutingMode,
} from '../types/diagram';
import { distance, expandRect, getPortAnchor, pointInRect } from './geometry';

const STUB = 22;
const OBSTACLE_MARGIN = 12;
const ENDPOINT_MARGIN = 10;
const OUTER_FRAME_PADDING = 32;
const CORNER_RADIUS = 8;
const BEND_PENALTY = 45;
const OBSTACLE_PENALTY = 100000;
const EPS = 1e-3;
const AXIS_EPS = 0.01;

// Cardinal directions: 0 = Right (+x), 1 = Down (+y), 2 = Left (-x), 3 = Up (-y)
const DIR_DX = [1, 0, -1, 0] as const;
const DIR_DY = [0, 1, 0, -1] as const;

class MinHeap {
  private readonly ids: number[] = [];
  private readonly fScores: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  push(id: number, f: number): void {
    const ids = this.ids;
    const fScores = this.fScores;
    let i = ids.length;
    ids.push(id);
    fScores.push(f);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (fScores[parent] <= f) break;
      ids[i] = ids[parent];
      fScores[i] = fScores[parent];
      i = parent;
    }
    ids[i] = id;
    fScores[i] = f;
  }

  pop(): number {
    const ids = this.ids;
    const fScores = this.fScores;
    const top = ids[0];
    const lastId = ids.pop()!;
    const lastF = fScores.pop()!;
    const len = ids.length;
    if (len > 0) {
      let i = 0;
      const half = len >> 1;
      while (i < half) {
        let child = (i << 1) + 1;
        const right = child + 1;
        if (right < len && fScores[right] < fScores[child]) {
          child = right;
        }
        if (lastF <= fScores[child]) break;
        ids[i] = ids[child];
        fScores[i] = fScores[child];
        i = child;
      }
      ids[i] = lastId;
      fScores[i] = lastF;
    }
    return top;
  }
}

function r2(v: number): number {
  const rounded = Number(v.toFixed(2));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function normalToDir(n: Point): number {
  if (Math.abs(n.x) >= Math.abs(n.y)) {
    return n.x >= 0 ? 0 : 2;
  }
  return n.y >= 0 ? 1 : 3;
}

function oppositeDir(dir: number): number {
  return (dir + 2) & 3;
}

function segmentIntersectsRectInterior(a: Point, b: Point, r: Rect): boolean {
  const left = r.x;
  const right = r.x + r.width;
  const top = r.y;
  const bottom = r.y + r.height;

  if (Math.abs(a.y - b.y) <= AXIS_EPS) {
    // Horizontal segment
    const y = (a.y + b.y) * 0.5;
    if (y <= top + EPS || y >= bottom - EPS) return false;
    const x1 = Math.min(a.x, b.x);
    const x2 = Math.max(a.x, b.x);
    return x2 > left + EPS && x1 < right - EPS;
  }

  if (Math.abs(a.x - b.x) <= AXIS_EPS) {
    // Vertical segment
    const x = (a.x + b.x) * 0.5;
    if (x <= left + EPS || x >= right - EPS) return false;
    const y1 = Math.min(a.y, b.y);
    const y2 = Math.max(a.y, b.y);
    return y2 > top + EPS && y1 < bottom - EPS;
  }

  // General bounding-box fallback for non-orthogonal segments
  const x1 = Math.min(a.x, b.x);
  const x2 = Math.max(a.x, b.x);
  const y1 = Math.min(a.y, b.y);
  const y2 = Math.max(a.y, b.y);
  return x2 > left + EPS && x1 < right - EPS && y2 > top + EPS && y1 < bottom - EPS;
}

function countSegmentObstacleHits(a: Point, b: Point, obstacles: Rect[]): number {
  if (Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS) {
    return 0;
  }
  let hits = 0;
  for (let i = 0; i < obstacles.length; i++) {
    if (segmentIntersectsRectInterior(a, b, obstacles[i])) {
      hits++;
    }
  }
  return hits;
}

function polylineHitsAnyObstacle(points: Point[], startIndex: number, endIndex: number, obstacles: Rect[]): boolean {
  for (let i = startIndex; i < endIndex; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS) continue;
    for (let j = 0; j < obstacles.length; j++) {
      if (segmentIntersectsRectInterior(a, b, obstacles[j])) {
        return true;
      }
    }
  }
  return false;
}

function isNonObstacleKind(block: BlockNode): boolean {
  return block.kind === 'group' || block.kind === 'note';
}

interface ObstacleSet {
  allInterior: Rect[];
  otherOnly: Rect[];
  sourceTight: Rect | null;
  targetTight: Rect | null;
}

function buildObstacleSet(
  blocks: BlockNode[],
  sourceBlockId: string | null,
  targetBlockId: string | null,
  ignoreBlockIds?: Set<string>
): ObstacleSet {
  const allInterior: Rect[] = [];
  const otherOnly: Rect[] = [];
  let sourceTight: Rect | null = null;
  let targetTight: Rect | null = null;

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (isNonObstacleKind(b)) continue;
    if (ignoreBlockIds && ignoreBlockIds.has(b.id)) continue;

    const isSource = sourceBlockId !== null && b.id === sourceBlockId;
    const isTarget = targetBlockId !== null && b.id === targetBlockId;

    if (isSource || isTarget) {
      allInterior.push(expandRect(b, ENDPOINT_MARGIN));
      if (isSource) sourceTight = expandRect(b, 2);
      if (isTarget) targetTight = expandRect(b, 2);
    } else {
      const inflated = expandRect(b, OBSTACLE_MARGIN);
      allInterior.push(inflated);
      otherOnly.push(inflated);
    }
  }

  return { allInterior, otherOnly, sourceTight, targetTight };
}

function findBlockAtPointWithNormal(
  point: Point,
  normal: Point,
  blocks: BlockNode[],
  ignoreBlockIds?: Set<string>
): string | null {
  const tol = 2;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (isNonObstacleKind(b)) continue;
    if (ignoreBlockIds && ignoreBlockIds.has(b.id)) continue;
    if (
      point.x >= b.x - tol &&
      point.x <= b.x + b.width + tol &&
      point.y >= b.y - tol &&
      point.y <= b.y + b.height + tol
    ) {
      if (normal.x > 0.5 && Math.abs(point.x - (b.x + b.width)) <= tol) return b.id;
      if (normal.x < -0.5 && Math.abs(point.x - b.x) <= tol) return b.id;
      if (normal.y > 0.5 && Math.abs(point.y - (b.y + b.height)) <= tol) return b.id;
      if (normal.y < -0.5 && Math.abs(point.y - b.y) <= tol) return b.id;
    }
  }
  return null;
}

function dedupeConsecutivePoints(raw: Point[]): Point[] {
  if (raw.length === 0) return [];
  const out: Point[] = [{ x: raw[0].x, y: raw[0].y }];
  for (let i = 1; i < raw.length; i++) {
    const prev = out[out.length - 1];
    const curr = raw[i];
    if (Math.hypot(curr.x - prev.x, curr.y - prev.y) >= AXIS_EPS) {
      out.push({ x: curr.x, y: curr.y });
    }
  }
  const last = raw[raw.length - 1];
  if (out.length === 1) {
    out.push({ x: last.x, y: last.y });
  } else {
    out[out.length - 1] = { x: last.x, y: last.y };
  }
  return out;
}

function hasBacktrackOrNonOrthogonal(raw: Point[]): boolean {
  const pts = dedupeConsecutivePoints(raw);
  if (pts.length < 2) return false;

  let prevUx = 0;
  let prevUy = 0;
  let hasPrev = false;

  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    const dy = pts[i + 1].y - pts[i].y;
    const len = Math.hypot(dx, dy);
    if (len < AXIS_EPS) continue;

    // Must be strictly orthogonal
    if (Math.abs(dx) > AXIS_EPS && Math.abs(dy) > AXIS_EPS) {
      return true;
    }

    const ux = dx / len;
    const uy = dy / len;
    if (hasPrev) {
      const dot = prevUx * ux + prevUy * uy;
      if (dot < -0.5) {
        return true;
      }
    }
    prevUx = ux;
    prevUy = uy;
    hasPrev = true;
  }

  return false;
}

function simplifyOrthogonalPolyline(raw: Point[], startPoint: Point, endPoint: Point): Point[] {
  const deduped = dedupeConsecutivePoints(raw);
  if (deduped.length <= 2) {
    return [
      { x: startPoint.x, y: startPoint.y },
      { x: endPoint.x, y: endPoint.y },
    ];
  }

  const out: Point[] = [{ x: startPoint.x, y: startPoint.y }];

  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = out[out.length - 1];
    const curr = deduped[i];
    const next = deduped[i + 1];

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;

    const sameHorizontal = Math.abs(dy1) <= AXIS_EPS && Math.abs(dy2) <= AXIS_EPS;
    const sameVertical = Math.abs(dx1) <= AXIS_EPS && Math.abs(dx2) <= AXIS_EPS;
    const dot = dx1 * dx2 + dy1 * dy2;

    if ((sameHorizontal || sameVertical) && dot >= 0) {
      continue;
    }

    out.push({ x: curr.x, y: curr.y });
  }

  out.push({ x: endPoint.x, y: endPoint.y });
  return out;
}

function polylineLength(points: Point[]): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += distance(points[i], points[i + 1]);
  }
  return total;
}

function polylineMidpoint(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return { x: points[0].x, y: points[0].y };

  const total = polylineLength(points);
  if (total < 1e-6) {
    return { x: points[0].x, y: points[0].y };
  }

  const half = total * 0.5;
  let accum = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const segLen = distance(a, b);
    if (accum + segLen >= half) {
      const t = segLen > 1e-6 ? (half - accum) / segLen : 0;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
    accum += segLen;
  }

  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}

function buildRoundedOrthogonalPath(points: Point[], cornerRadius = CORNER_RADIUS): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${r2(points[0].x)} ${r2(points[0].y)}`;
  }
  if (points.length === 2) {
    return `M ${r2(points[0].x)} ${r2(points[0].y)} L ${r2(points[1].x)} ${r2(points[1].y)}`;
  }

  const parts: string[] = [`M ${r2(points[0].x)} ${r2(points[0].y)}`];

  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const lenPrev = Math.hypot(dx1, dy1);

    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const lenNext = Math.hypot(dx2, dy2);

    if (lenPrev < AXIS_EPS || lenNext < AXIS_EPS) {
      parts.push(`L ${r2(curr.x)} ${r2(curr.y)}`);
      continue;
    }

    const ux1 = dx1 / lenPrev;
    const uy1 = dy1 / lenPrev;
    const ux2 = dx2 / lenNext;
    const uy2 = dy2 / lenNext;

    const cross = Math.abs(ux1 * uy2 - uy1 * ux2);
    if (cross < AXIS_EPS) {
      parts.push(`L ${r2(curr.x)} ${r2(curr.y)}`);
      continue;
    }

    const r = Math.min(cornerRadius, 0.45 * lenPrev, 0.45 * lenNext);
    if (r < 0.1) {
      parts.push(`L ${r2(curr.x)} ${r2(curr.y)}`);
      continue;
    }

    const beforeX = curr.x - ux1 * r;
    const beforeY = curr.y - uy1 * r;
    const afterX = curr.x + ux2 * r;
    const afterY = curr.y + uy2 * r;

    parts.push(
      `L ${r2(beforeX)} ${r2(beforeY)} Q ${r2(curr.x)} ${r2(curr.y)} ${r2(afterX)} ${r2(afterY)}`
    );
  }

  const last = points[points.length - 1];
  parts.push(`L ${r2(last.x)} ${r2(last.y)}`);
  return parts.join(' ');
}

interface CanonicalCandidate {
  points: Point[];
  bends: number;
  length: number;
  priority: number;
}

function tryCanonicalOrthogonal(
  startPoint: Point,
  startNormal: Point,
  endPoint: Point,
  endNormal: Point,
  sStub: Point,
  eStub: Point,
  obstacles: ObstacleSet
): Point[] | null {
  const candidates: CanonicalCandidate[] = [];

  const addCandidate = (
    raw: Point[],
    interiorStartIdx: number,
    interiorEndIdx: number,
    priority: number,
    obstacleList: Rect[]
  ): void => {
    if (hasBacktrackOrNonOrthogonal(raw)) return;
    if (polylineHitsAnyObstacle(raw, interiorStartIdx, interiorEndIdx, obstacleList)) return;

    const simplified = simplifyOrthogonalPolyline(raw, startPoint, endPoint);
    if (simplified.length < 2) return;

    // Verify simplified first segment aligns with startNormal and last aligns with -endNormal
    const firstDx = simplified[1].x - simplified[0].x;
    const firstDy = simplified[1].y - simplified[0].y;
    const firstLen = Math.hypot(firstDx, firstDy);
    if (firstLen > AXIS_EPS) {
      const dotStart = (firstDx * startNormal.x + firstDy * startNormal.y) / firstLen;
      if (dotStart < 0.5) return;
    }

    const n = simplified.length;
    const lastDx = simplified[n - 1].x - simplified[n - 2].x;
    const lastDy = simplified[n - 1].y - simplified[n - 2].y;
    const lastLen = Math.hypot(lastDx, lastDy);
    if (lastLen > AXIS_EPS) {
      const dotEnd = (lastDx * -endNormal.x + lastDy * -endNormal.y) / lastLen;
      if (dotEnd < 0.5) return;
    }

    candidates.push({
      points: simplified,
      bends: Math.max(0, simplified.length - 2),
      length: polylineLength(simplified),
      priority,
    });
  };

  // Special case: facing ports with small gap (< 2 * STUB)
  const facingDot = startNormal.x * endNormal.x + startNormal.y * endNormal.y;
  const dxTotal = endPoint.x - startPoint.x;
  const dyTotal = endPoint.y - startPoint.y;
  const forwardGap = dxTotal * startNormal.x + dyTotal * startNormal.y;
  const perpOffset = Math.abs(dxTotal * startNormal.y - dyTotal * startNormal.x);

  if (facingDot < -0.5 && forwardGap > AXIS_EPS) {
    if (perpOffset <= AXIS_EPS) {
      // Collinear facing: direct 0-bend wire
      const direct: Point[] = [startPoint, endPoint];
      if (!polylineHitsAnyObstacle(direct, 0, 1, obstacles.otherOnly)) {
        addCandidate(direct, 0, 0, 0, []);
      }
    } else if (forwardGap < STUB * 2 && forwardGap >= 16) {
      // Close offset facing: adaptive mid-stub Z-shape to avoid massive detour
      const tightObstacles: Rect[] = [...obstacles.otherOnly];
      if (obstacles.sourceTight) tightObstacles.push(obstacles.sourceTight);
      if (obstacles.targetTight) tightObstacles.push(obstacles.targetTight);
      if (Math.abs(startNormal.x) > 0.5) {
        const midX = (startPoint.x + endPoint.x) * 0.5;
        const raw: Point[] = [
          startPoint,
          { x: midX, y: startPoint.y },
          { x: midX, y: endPoint.y },
          endPoint,
        ];
        addCandidate(raw, 1, 2, 0, tightObstacles);
      } else {
        const midY = (startPoint.y + endPoint.y) * 0.5;
        const raw: Point[] = [
          startPoint,
          { x: startPoint.x, y: midY },
          { x: endPoint.x, y: midY },
          endPoint,
        ];
        addCandidate(raw, 1, 2, 0, tightObstacles);
      }
    }
  }

  // 1. Direct segment between sStub and eStub (0-bend collinear OR 2-bend aligned same-side)
  if (Math.abs(sStub.x - eStub.x) <= AXIS_EPS || Math.abs(sStub.y - eStub.y) <= AXIS_EPS) {
    addCandidate([startPoint, sStub, eStub, endPoint], 1, 2, 0, obstacles.allInterior);
  }

  // 2. 1-bend L-shapes between sStub and eStub
  // Priority 1 so balanced mid-Z wins over stub-hugging Z when both have 2 bends and equal length,
  // while a true 1-bend L-shape still beats any 2-bend Z-shape on fewer bends.
  const lCorner1: Point = { x: eStub.x, y: sStub.y };
  const lCorner2: Point = { x: sStub.x, y: eStub.y };
  addCandidate([startPoint, sStub, lCorner1, eStub, endPoint], 1, 3, 1, obstacles.allInterior);
  addCandidate([startPoint, sStub, lCorner2, eStub, endPoint], 1, 3, 1, obstacles.allInterior);

  // 3. 2-bend balanced Z-shapes between sStub and eStub
  const midX = (sStub.x + eStub.x) * 0.5;
  const midY = (sStub.y + eStub.y) * 0.5;
  addCandidate(
    [startPoint, sStub, { x: midX, y: sStub.y }, { x: midX, y: eStub.y }, eStub, endPoint],
    1,
    4,
    0,
    obstacles.allInterior
  );
  addCandidate(
    [startPoint, sStub, { x: sStub.x, y: midY }, { x: eStub.x, y: midY }, eStub, endPoint],
    1,
    4,
    0,
    obstacles.allInterior
  );

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (a.bends !== b.bends) return a.bends - b.bends;
    if (Math.abs(a.length - b.length) > 0.5) return a.length - b.length;
    return a.priority - b.priority;
  });

  return candidates[0].points;
}

function buildAxisGridCoords(
  pinned: number[],
  extra: number[],
  minVal: number,
  maxVal: number
): number[] {
  const entries: Array<{ value: number; pinned: boolean }> = [];

  for (let i = 0; i < pinned.length; i++) {
    entries.push({ value: pinned[i], pinned: true });
  }
  for (let i = 0; i < extra.length; i++) {
    entries.push({ value: extra[i], pinned: false });
  }
  entries.push({ value: minVal - OUTER_FRAME_PADDING, pinned: false });
  entries.push({ value: maxVal + OUTER_FRAME_PADDING, pinned: false });

  entries.sort((a, b) => a.value - b.value || (a.pinned ? -1 : 1));

  const deduped: Array<{ value: number; pinned: boolean }> = [];
  for (let i = 0; i < entries.length; i++) {
    const curr = entries[i];
    if (deduped.length === 0) {
      deduped.push(curr);
      continue;
    }
    const prev = deduped[deduped.length - 1];
    const diff = Math.abs(curr.value - prev.value);

    if (curr.pinned && prev.pinned) {
      if (diff >= 1e-6) {
        deduped.push(curr);
      }
    } else if (curr.pinned && !prev.pinned) {
      if (diff < 0.5) {
        deduped[deduped.length - 1] = curr;
      } else {
        deduped.push(curr);
      }
    } else if (!curr.pinned && prev.pinned) {
      if (diff >= 0.5) {
        deduped.push(curr);
      }
    } else {
      if (diff >= 0.5) {
        deduped.push(curr);
      }
    }
  }

  // Add corridor midpoints between separated grid lines when grid is compact
  const coords = deduped.map((e) => e.value);
  if (coords.length <= 44) {
    const withMidlines: number[] = [];
    for (let i = 0; i < coords.length; i++) {
      withMidlines.push(coords[i]);
      if (i < coords.length - 1) {
        const gap = coords[i + 1] - coords[i];
        if (gap >= 24 && withMidlines.length < 72) {
          withMidlines.push((coords[i] + coords[i + 1]) * 0.5);
        }
      }
    }
    return withMidlines;
  }

  return coords;
}

function findNearestCoordIndex(coords: number[], value: number): number {
  let lo = 0;
  let hi = coords.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (coords[mid] < value) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  if (lo > 0 && Math.abs(coords[lo - 1] - value) < Math.abs(coords[lo] - value)) {
    return lo - 1;
  }
  return lo;
}

function routeOrthogonalAStar(
  startPoint: Point,
  startNormal: Point,
  endPoint: Point,
  endNormal: Point,
  sStub: Point,
  eStub: Point,
  obstacles: Rect[]
): Point[] {
  const extraX: number[] = [(sStub.x + eStub.x) * 0.5];
  const extraY: number[] = [(sStub.y + eStub.y) * 0.5];

  let minX = Math.min(startPoint.x, endPoint.x, sStub.x, eStub.x);
  let maxX = Math.max(startPoint.x, endPoint.x, sStub.x, eStub.x);
  let minY = Math.min(startPoint.y, endPoint.y, sStub.y, eStub.y);
  let maxY = Math.max(startPoint.y, endPoint.y, sStub.y, eStub.y);

  for (let i = 0; i < obstacles.length; i++) {
    const r = obstacles[i];
    const rRight = r.x + r.width;
    const rBottom = r.y + r.height;
    extraX.push(r.x, rRight);
    extraY.push(r.y, rBottom);
    if (r.x < minX) minX = r.x;
    if (rRight > maxX) maxX = rRight;
    if (r.y < minY) minY = r.y;
    if (rBottom > maxY) maxY = rBottom;
  }

  const xs = buildAxisGridCoords([sStub.x, eStub.x], extraX, minX, maxX);
  const ys = buildAxisGridCoords([sStub.y, eStub.y], extraY, minY, maxY);

  const W = xs.length;
  const H = ys.length;
  const startIx = findNearestCoordIndex(xs, sStub.x);
  const startIy = findNearestCoordIndex(ys, sStub.y);
  const endIx = findNearestCoordIndex(xs, eStub.x);
  const endIy = findNearestCoordIndex(ys, eStub.y);

  const startDir = normalToDir(startNormal);
  const endOutDir = normalToDir(endNormal);
  const endEnterDir = oppositeDir(endOutDir);

  const totalStates = W * H * 4;
  const goalState = totalStates;

  const gScore = new Float64Array(totalStates + 1);
  gScore.fill(Infinity);
  const parent = new Int32Array(totalStates + 1);
  parent.fill(-1);
  const closed = new Uint8Array(totalStates + 1);

  const heap = new MinHeap();
  const startState = ((startIy * W + startIx) << 2) | startDir;
  const startH = Math.abs(xs[startIx] - xs[endIx]) + Math.abs(ys[startIy] - ys[endIy]);
  gScore[startState] = 0;
  heap.push(startState, startH);

  const endX = xs[endIx];
  const endY = ys[endIy];
  const segA: Point = { x: 0, y: 0 };
  const segB: Point = { x: 0, y: 0 };

  while (heap.size > 0) {
    const state = heap.pop();
    if (closed[state]) continue;
    closed[state] = 1;

    if (state === goalState) {
      break;
    }

    const dir = state & 3;
    const cell = state >> 2;
    const ix = cell % W;
    const iy = (cell - ix) / W;
    const currG = gScore[state];

    // Check arrival at end stub vertex
    if (ix === endIx && iy === endIy && dir !== endOutDir) {
      const finalTurnCost = dir !== endEnterDir ? BEND_PENALTY : 0;
      const candG = currG + finalTurnCost;
      if (candG < gScore[goalState]) {
        gScore[goalState] = candG;
        parent[goalState] = state;
        heap.push(goalState, candG);
      }
    }

    const currX = xs[ix];
    const currY = ys[iy];
    const revDir = oppositeDir(dir);

    for (let nd = 0; nd < 4; nd++) {
      if (nd === revDir) continue;
      const nix = ix + DIR_DX[nd];
      const niy = iy + DIR_DY[nd];
      if (nix < 0 || nix >= W || niy < 0 || niy >= H) continue;

      const nextState = ((niy * W + nix) << 2) | nd;
      if (closed[nextState]) continue;

      const nextX = xs[nix];
      const nextY = ys[niy];
      const segLen = Math.abs(nextX - currX) + Math.abs(nextY - currY);
      const bendCost = nd !== dir ? BEND_PENALTY : 0;

      segA.x = currX;
      segA.y = currY;
      segB.x = nextX;
      segB.y = nextY;
      const hits = countSegmentObstacleHits(segA, segB, obstacles);
      const obstacleCost = hits * OBSTACLE_PENALTY;

      const candG = currG + segLen + bendCost + obstacleCost;
      if (candG < gScore[nextState]) {
        gScore[nextState] = candG;
        parent[nextState] = state;
        const h = Math.abs(nextX - endX) + Math.abs(nextY - endY);
        heap.push(nextState, candG + h);
      }
    }
  }

  if (parent[goalState] === -1) {
    // Defensive fallback (should not occur because obstacle penalty is soft)
    return simplifyOrthogonalPolyline(
      [startPoint, sStub, { x: sStub.x, y: eStub.y }, eStub, endPoint],
      startPoint,
      endPoint
    );
  }

  const reversedGridPoints: Point[] = [];
  let curr = parent[goalState];
  while (curr !== -1) {
    const cell = curr >> 2;
    const ix = cell % W;
    const iy = (cell - ix) / W;
    reversedGridPoints.push({ x: xs[ix], y: ys[iy] });
    curr = parent[curr];
  }
  reversedGridPoints.reverse();

  const raw: Point[] = [startPoint, ...reversedGridPoints, endPoint];
  return simplifyOrthogonalPolyline(raw, startPoint, endPoint);
}

function findBestDraggableSegment(points: Point[]): DraggableSegment | undefined {
  // Exclude first segment (index 0) and last segment (index points.length - 2)
  if (points.length < 4) return undefined;

  const minIdx = 1;
  const maxIdx = points.length - 3;
  const midIdx = (minIdx + maxIdx) * 0.5;

  let bestIdx = -1;
  let bestLen = -1;
  let bestAxis: 'x' | 'y' = 'x';

  for (let i = minIdx; i <= maxIdx; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const dx = Math.abs(p1.x - p2.x);
    const dy = Math.abs(p1.y - p2.y);

    let axis: 'x' | 'y' | null = null;
    if (dx < AXIS_EPS && dy >= AXIS_EPS) {
      axis = 'x';
    } else if (dy < AXIS_EPS && dx >= AXIS_EPS) {
      axis = 'y';
    } else if (dx < AXIS_EPS) {
      axis = 'x';
    } else if (dy < AXIS_EPS) {
      axis = 'y';
    }

    if (axis === null) continue;

    const len = Math.hypot(dx, dy);
    const isLonger = len > bestLen + AXIS_EPS;
    const isTieCloserToMid =
      Math.abs(len - bestLen) <= AXIS_EPS &&
      (bestIdx === -1 || Math.abs(i - midIdx) < Math.abs(bestIdx - midIdx));

    if (bestIdx === -1 || isLonger || isTieCloserToMid) {
      bestIdx = i;
      bestLen = len;
      bestAxis = axis;
    }
  }

  if (bestIdx === -1) return undefined;

  const p1 = points[bestIdx];
  const p2 = points[bestIdx + 1];
  return {
    axis: bestAxis,
    segmentIndex: bestIdx,
    midpoint: {
      x: (p1.x + p2.x) * 0.5,
      y: (p1.y + p2.y) * 0.5,
    },
  };
}

function routeOrthogonalCore(
  startPoint: Point,
  startNormal: Point,
  endPoint: Point,
  endNormal: Point,
  blocks: BlockNode[],
  sourceBlockId: string | null,
  targetBlockId: string | null,
  bendOffset: number | undefined,
  ignoreBlockIds?: Set<string>
): { points: Point[]; svgPath: string; labelPoint: Point; draggableSegment?: DraggableSegment } {
  const sStub: Point = {
    x: startPoint.x + startNormal.x * STUB,
    y: startPoint.y + startNormal.y * STUB,
  };
  const eStub: Point = {
    x: endPoint.x + endNormal.x * STUB,
    y: endPoint.y + endNormal.y * STUB,
  };

  const obstacles = buildObstacleSet(blocks, sourceBlockId, targetBlockId, ignoreBlockIds);

  let points =
    tryCanonicalOrthogonal(startPoint, startNormal, endPoint, endNormal, sStub, eStub, obstacles) ??
    routeOrthogonalAStar(
      startPoint,
      startNormal,
      endPoint,
      endNormal,
      sStub,
      eStub,
      obstacles.allInterior
    );

  // Clone points before applying bendOffset
  points = points.map((p) => ({ x: p.x, y: p.y }));

  let draggableSegment = findBestDraggableSegment(points);

  if (draggableSegment && bendOffset !== undefined && Math.abs(bendOffset) > 1e-6) {
    const idx = draggableSegment.segmentIndex;
    if (draggableSegment.axis === 'x') {
      points[idx].x += bendOffset;
      points[idx + 1].x += bendOffset;
    } else {
      points[idx].y += bendOffset;
      points[idx + 1].y += bendOffset;
    }

    draggableSegment = {
      axis: draggableSegment.axis,
      segmentIndex: idx,
      midpoint: {
        x: (points[idx].x + points[idx + 1].x) * 0.5,
        y: (points[idx].y + points[idx + 1].y) * 0.5,
      },
    };
  }

  const svgPath = buildRoundedOrthogonalPath(points, CORNER_RADIUS);
  const labelPoint = polylineMidpoint(points);

  return {
    points,
    svgPath,
    labelPoint,
    draggableSegment,
  };
}

function evalCubicBezier(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

function sampleCubicBezier(p0: Point, cp1: Point, cp2: Point, p3: Point): Point[] {
  const samples: Point[] = [];
  for (let i = 0; i <= 8; i++) {
    if (i === 0) {
      samples.push({ x: p0.x, y: p0.y });
    } else if (i === 8) {
      samples.push({ x: p3.x, y: p3.y });
    } else {
      samples.push(evalCubicBezier(p0, cp1, cp2, p3, i / 8));
    }
  }
  return samples;
}

function routeBezierCore(
  startPoint: Point,
  startNormal: Point,
  endPoint: Point,
  endNormal: Point
): { points: Point[]; svgPath: string; labelPoint: Point } {
  const dist = distance(startPoint, endPoint);
  const handleLen = Math.max(40, Math.min(180, dist * 0.45));

  const cp1: Point = {
    x: startPoint.x + startNormal.x * handleLen,
    y: startPoint.y + startNormal.y * handleLen,
  };
  const cp2: Point = {
    x: endPoint.x + endNormal.x * handleLen,
    y: endPoint.y + endNormal.y * handleLen,
  };

  const points = sampleCubicBezier(startPoint, cp1, cp2, endPoint);
  const labelPoint = evalCubicBezier(startPoint, cp1, cp2, endPoint, 0.5);
  const svgPath = `M ${r2(startPoint.x)} ${r2(startPoint.y)} C ${r2(cp1.x)} ${r2(cp1.y)}, ${r2(cp2.x)} ${r2(cp2.y)}, ${r2(endPoint.x)} ${r2(endPoint.y)}`;

  return { points, svgPath, labelPoint };
}

function routeStraightCore(
  startPoint: Point,
  endPoint: Point
): { points: Point[]; svgPath: string; labelPoint: Point } {
  const points: Point[] = [
    { x: startPoint.x, y: startPoint.y },
    { x: endPoint.x, y: endPoint.y },
  ];
  const svgPath = `M ${r2(startPoint.x)} ${r2(startPoint.y)} L ${r2(endPoint.x)} ${r2(endPoint.y)}`;
  const labelPoint: Point = {
    x: (startPoint.x + endPoint.x) * 0.5,
    y: (startPoint.y + endPoint.y) * 0.5,
  };
  return { points, svgPath, labelPoint };
}

export function routeEdge(
  edge: ConnectionEdge,
  blocks: BlockNode[],
  blocksById?: Map<string, BlockNode>
): RoutedEdge | null {
  const sourceBlock = blocksById
    ? blocksById.get(edge.sourceBlockId)
    : blocks.find((b) => b.id === edge.sourceBlockId);
  const targetBlock = blocksById
    ? blocksById.get(edge.targetBlockId)
    : blocks.find((b) => b.id === edge.targetBlockId);

  if (!sourceBlock || !targetBlock) return null;

  const sourcePort = sourceBlock.ports.find((p) => p.id === edge.sourcePortId);
  const targetPort = targetBlock.ports.find((p) => p.id === edge.targetPortId);

  if (!sourcePort || !targetPort) return null;

  const sourceAnchor = getPortAnchor(sourceBlock, sourcePort);
  const targetAnchor = getPortAnchor(targetBlock, targetPort);

  if (edge.routing === 'straight') {
    const res = routeStraightCore(sourceAnchor.point, targetAnchor.point);
    return {
      edgeId: edge.id,
      points: res.points,
      svgPath: res.svgPath,
      labelPoint: res.labelPoint,
      startPoint: sourceAnchor.point,
      startNormal: sourceAnchor.normal,
      endPoint: targetAnchor.point,
      endNormal: targetAnchor.normal,
    };
  }

  if (edge.routing === 'bezier') {
    const res = routeBezierCore(
      sourceAnchor.point,
      sourceAnchor.normal,
      targetAnchor.point,
      targetAnchor.normal
    );
    return {
      edgeId: edge.id,
      points: res.points,
      svgPath: res.svgPath,
      labelPoint: res.labelPoint,
      startPoint: sourceAnchor.point,
      startNormal: sourceAnchor.normal,
      endPoint: targetAnchor.point,
      endNormal: targetAnchor.normal,
    };
  }

  const res = routeOrthogonalCore(
    sourceAnchor.point,
    sourceAnchor.normal,
    targetAnchor.point,
    targetAnchor.normal,
    blocks,
    sourceBlock.id,
    targetBlock.id,
    edge.bendOffset
  );

  return {
    edgeId: edge.id,
    points: res.points,
    svgPath: res.svgPath,
    labelPoint: res.labelPoint,
    startPoint: sourceAnchor.point,
    startNormal: sourceAnchor.normal,
    endPoint: targetAnchor.point,
    endNormal: targetAnchor.normal,
    draggableSegment: res.draggableSegment,
  };
}

export function routeDraftConnection(
  sourceAnchor: PortAnchor,
  targetPoint: Point,
  targetNormal: Point | null,
  routing: RoutingMode,
  blocks: BlockNode[],
  ignoreBlockIds?: Set<string>
): { points: Point[]; svgPath: string } {
  const startPoint = sourceAnchor.point;
  const startNormal = sourceAnchor.normal;

  if (routing === 'straight') {
    const res = routeStraightCore(startPoint, targetPoint);
    return { points: res.points, svgPath: res.svgPath };
  }

  if (targetNormal !== null) {
    if (routing === 'bezier') {
      const res = routeBezierCore(startPoint, startNormal, targetPoint, targetNormal);
      return { points: res.points, svgPath: res.svgPath };
    }

    const targetBlockId = findBlockAtPointWithNormal(
      targetPoint,
      targetNormal,
      blocks,
      ignoreBlockIds
    );
    const res = routeOrthogonalCore(
      startPoint,
      startNormal,
      targetPoint,
      targetNormal,
      blocks,
      sourceAnchor.blockId,
      targetBlockId,
      undefined,
      ignoreBlockIds
    );
    return { points: res.points, svgPath: res.svgPath };
  }

  // Free-floating cursor (targetNormal === null)
  if (routing === 'bezier') {
    const dist = distance(startPoint, targetPoint);
    const handleLen = Math.max(40, Math.min(180, dist * 0.45));
    const cp1: Point = {
      x: startPoint.x + startNormal.x * handleLen,
      y: startPoint.y + startNormal.y * handleLen,
    };

    let cp2: Point;
    if (dist > 1e-4) {
      const pullLen = Math.min(handleLen * 0.65, dist * 0.35);
      const ux = (startPoint.x - targetPoint.x) / dist;
      const uy = (startPoint.y - targetPoint.y) / dist;
      cp2 = {
        x: targetPoint.x + ux * pullLen,
        y: targetPoint.y + uy * pullLen,
      };
    } else {
      cp2 = { x: targetPoint.x, y: targetPoint.y };
    }

    const points = sampleCubicBezier(startPoint, cp1, cp2, targetPoint);
    const svgPath = `M ${r2(startPoint.x)} ${r2(startPoint.y)} C ${r2(cp1.x)} ${r2(cp1.y)}, ${r2(cp2.x)} ${r2(cp2.y)}, ${r2(targetPoint.x)} ${r2(targetPoint.y)}`;
    return { points, svgPath };
  }

  // Free-floating orthogonal preview: clean jitter-free L or Z from sStub
  const dist = distance(startPoint, targetPoint);
  const stubLen = Math.min(STUB, dist * 0.5);
  const sStub: Point = {
    x: startPoint.x + startNormal.x * stubLen,
    y: startPoint.y + startNormal.y * stubLen,
  };

  const forward =
    (targetPoint.x - sStub.x) * startNormal.x + (targetPoint.y - sStub.y) * startNormal.y;

  let raw: Point[];
  if (Math.abs(startNormal.x) >= Math.abs(startNormal.y)) {
    // Horizontal port exit
    if (forward >= 0) {
      raw = [startPoint, sStub, { x: targetPoint.x, y: startPoint.y }, targetPoint];
    } else {
      raw = [startPoint, sStub, { x: sStub.x, y: targetPoint.y }, targetPoint];
    }
  } else {
    // Vertical port exit
    if (forward >= 0) {
      raw = [startPoint, sStub, { x: startPoint.x, y: targetPoint.y }, targetPoint];
    } else {
      raw = [startPoint, sStub, { x: targetPoint.x, y: sStub.y }, targetPoint];
    }
  }

  const points = simplifyOrthogonalPolyline(raw, startPoint, targetPoint);
  const svgPath = buildRoundedOrthogonalPath(points, CORNER_RADIUS);
  return { points, svgPath };
}

export function findNearestPortOnBlock(pointWorld: Point, block: BlockNode): PortAnchor | null {
  if (block.ports.length === 0) return null;

  let bestAnchor: PortAnchor | null = null;
  let bestDist = Infinity;

  for (let i = 0; i < block.ports.length; i++) {
    const anchor = getPortAnchor(block, block.ports[i]);
    const d = distance(pointWorld, anchor.point);
    if (d < bestDist) {
      bestDist = d;
      bestAnchor = anchor;
    }
  }

  return bestAnchor;
}

export function findMagneticPort(
  cursorWorld: Point,
  blocks: BlockNode[],
  sourceBlockId: string,
  sourcePortId: string,
  captureRadiusWorld: number
): MagneticSnapResult | null {
  // Pass 1: closest port across all blocks within captureRadiusWorld
  let best: MagneticSnapResult | null = null;

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    for (let j = 0; j < block.ports.length; j++) {
      const port = block.ports[j];
      if (block.id === sourceBlockId && port.id === sourcePortId) continue;

      const anchor = getPortAnchor(block, port);
      const d = distance(cursorWorld, anchor.point);
      if (d <= captureRadiusWorld && (best === null || d < best.distance)) {
        best = {
          blockId: block.id,
          portId: port.id,
          side: anchor.side,
          point: anchor.point,
          normal: anchor.normal,
          distance: d,
          snappedToBlockBody: false,
        };
      }
    }
  }

  if (best !== null) {
    return best;
  }

  // Pass 2: block body capture in descending zIndex order (excluding groups & sourceBlockId)
  const orderedBlocks = blocks
    .map((block, index) => ({ block, index }))
    .sort((a, b) => b.block.zIndex - a.block.zIndex || b.index - a.index);

  for (let i = 0; i < orderedBlocks.length; i++) {
    const block = orderedBlocks[i].block;
    if (block.kind === 'group' || block.id === sourceBlockId) continue;
    if (block.ports.length === 0) continue;

    if (pointInRect(cursorWorld, expandRect(block, 6))) {
      const nearest = findNearestPortOnBlock(cursorWorld, block);
      if (nearest) {
        return {
          blockId: nearest.blockId,
          portId: nearest.portId,
          side: nearest.side,
          point: nearest.point,
          normal: nearest.normal,
          distance: distance(cursorWorld, nearest.point),
          snappedToBlockBody: true,
        };
      }
    }
  }

  return null;
}
