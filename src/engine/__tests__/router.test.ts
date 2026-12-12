import { describe, expect, it } from 'vitest';
import type {
  BlockKind,
  BlockNode,
  ConnectionEdge,
  Point,
  Port,
  Rect,
} from '../../types/diagram';
import { distance, getPortAnchor } from '../geometry';
import {
  findMagneticPort,
  findNearestPortOnBlock,
  routeDraftConnection,
  routeEdge,
} from '../router';

function makeBlock(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  options: {
    kind?: BlockKind;
    zIndex?: number;
    ports?: Port[];
  } = {}
): BlockNode {
  return {
    id,
    kind: options.kind ?? 'process',
    x,
    y,
    width,
    height,
    label: id,
    accentColor: '#2563eb',
    borderStyle: options.kind === 'group' ? 'dashed' : 'solid',
    zIndex: options.zIndex ?? 1,
    ports: options.ports ?? [
      { id: `${id}_l`, side: 'left', offset: 0.5, kind: 'in' },
      { id: `${id}_r`, side: 'right', offset: 0.5, kind: 'out' },
      { id: `${id}_t`, side: 'top', offset: 0.5, kind: 'bidirectional' },
      { id: `${id}_b`, side: 'bottom', offset: 0.5, kind: 'bidirectional' },
    ],
  };
}

function makeEdge(
  id: string,
  sourceBlockId: string,
  sourcePortId: string,
  targetBlockId: string,
  targetPortId: string,
  overrides: Partial<ConnectionEdge> = {}
): ConnectionEdge {
  return {
    id,
    sourceBlockId,
    sourcePortId,
    targetBlockId,
    targetPortId,
    routing: 'orthogonal',
    lineStyle: 'solid',
    strokeWidth: 2,
    startMarker: 'none',
    endMarker: 'arrow',
    ...overrides,
  };
}

function segmentIntersectsRectInterior(a: Point, b: Point, r: Rect): boolean {
  const eps = 1e-3;
  const left = r.x;
  const right = r.x + r.width;
  const top = r.y;
  const bottom = r.y + r.height;

  if (Math.abs(a.y - b.y) <= 0.01) {
    const y = (a.y + b.y) * 0.5;
    if (y <= top + eps || y >= bottom - eps) return false;
    const x1 = Math.min(a.x, b.x);
    const x2 = Math.max(a.x, b.x);
    return x2 > left + eps && x1 < right - eps;
  }

  if (Math.abs(a.x - b.x) <= 0.01) {
    const x = (a.x + b.x) * 0.5;
    if (x <= left + eps || x >= right - eps) return false;
    const y1 = Math.min(a.y, b.y);
    const y2 = Math.max(a.y, b.y);
    return y2 > top + eps && y1 < bottom - eps;
  }

  const x1 = Math.min(a.x, b.x);
  const x2 = Math.max(a.x, b.x);
  const y1 = Math.min(a.y, b.y);
  const y2 = Math.max(a.y, b.y);
  return x2 > left + eps && x1 < right - eps && y2 > top + eps && y1 < bottom - eps;
}

function polylineIntersectsRectInterior(points: Point[], rect: Rect): boolean {
  for (let i = 0; i < points.length - 1; i++) {
    if (segmentIntersectsRectInterior(points[i], points[i + 1], rect)) {
      return true;
    }
  }
  return false;
}

function computeExactArcLengthMidpoint(points: Point[]): Point {
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += distance(points[i], points[i + 1]);
  }
  const half = total * 0.5;
  let accum = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const segLen = distance(points[i], points[i + 1]);
    if (accum + segLen >= half) {
      const t = segLen > 1e-6 ? (half - accum) / segLen : 0;
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * t,
        y: points[i].y + (points[i + 1].y - points[i].y) * t,
      };
    }
    accum += segLen;
  }
  return points[points.length - 1];
}

function pointIsOnPolyline(pt: Point, points: Point[], tol = 1e-3): boolean {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const segLen = distance(a, b);
    const dSum = distance(a, pt) + distance(pt, b);
    if (Math.abs(dSum - segLen) <= tol) {
      return true;
    }
  }
  return false;
}

function assertStrictlyOrthogonal(points: Point[]): void {
  expect(points.length).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < points.length - 1; i++) {
    const dx = Math.abs(points[i + 1].x - points[i].x);
    const dy = Math.abs(points[i + 1].y - points[i].y);
    expect(dx <= 0.01 || dy <= 0.01).toBe(true);
  }
}

describe('routeEdge - orthogonal routing', () => {
  it('routes straight horizontal facing ports with 0 bends along exit/entry normals', () => {
    const src = makeBlock('a', 0, 100, 120, 80);
    const dst = makeBlock('b', 300, 100, 120, 80);
    const edge = makeEdge('e1', 'a', 'a_r', 'b', 'b_l');

    const routed = routeEdge(edge, [src, dst]);
    expect(routed).not.toBeNull();
    if (!routed) return;

    expect(routed.points).toHaveLength(2);
    expect(routed.startPoint).toEqual({ x: 120, y: 140 });
    expect(routed.endPoint).toEqual({ x: 300, y: 140 });
    expect(routed.startNormal).toEqual({ x: 1, y: 0 });
    expect(routed.endNormal).toEqual({ x: -1, y: 0 });
    expect(routed.points[0]).toEqual({ x: 120, y: 140 });
    expect(routed.points[1]).toEqual({ x: 300, y: 140 });
    expect(routed.svgPath).toBe('M 120 140 L 300 140');
    expect(routed.labelPoint).toEqual({ x: 210, y: 140 });
    expect(routed.draggableSegment).toBeUndefined();
  });

  it('routes vertical offset Z-shape with exact 22px stubs, rounded Q corners, draggableSegment axis x, and exact arc-length labelPoint on polyline', () => {
    // Gap between right port (120) and left port (164) is exactly 44px = 2 * 22px stub
    const src = makeBlock('a', 0, 60, 120, 80);
    const dst = makeBlock('b', 164, 220, 120, 80);
    const edge = makeEdge('e_z_stub', 'a', 'a_r', 'b', 'b_l');

    const routed = routeEdge(edge, [src, dst]);
    expect(routed).not.toBeNull();
    if (!routed) return;

    assertStrictlyOrthogonal(routed.points);
    expect(routed.points).toEqual([
      { x: 120, y: 100 },
      { x: 142, y: 100 },
      { x: 142, y: 260 },
      { x: 164, y: 260 },
    ]);

    // Verify exact 22px exit and entry stubs
    expect(routed.points[1].x - routed.points[0].x).toBe(22);
    expect(routed.points[3].x - routed.points[2].x).toBe(22);

    // Smooth rounded quadratic Bezier corners in SVG path
    const qMatches = routed.svgPath.match(/\bQ\b/g);
    expect(qMatches).toHaveLength(2);

    // Draggable vertical middle segment slides along axis 'x'
    expect(routed.draggableSegment).toEqual({
      axis: 'x',
      segmentIndex: 1,
      midpoint: { x: 142, y: 180 },
    });

    // Exact arc-length labelPoint sits strictly on the polyline
    const expectedMid = computeExactArcLengthMidpoint(routed.points);
    expect(routed.labelPoint.x).toBeCloseTo(expectedMid.x, 5);
    expect(routed.labelPoint.y).toBeCloseTo(expectedMid.y, 5);
    expect(pointIsOnPolyline(routed.labelPoint, routed.points)).toBe(true);
  });

  it('routes wide vertical offset Z-shape centered between stubs with draggableSegment axis x', () => {
    const src = makeBlock('a', 0, 60, 100, 80);
    const dst = makeBlock('b', 300, 200, 100, 80);
    const edge = makeEdge('e_z_wide', 'a', 'a_r', 'b', 'b_l');

    const routed = routeEdge(edge, [src, dst]);
    expect(routed).not.toBeNull();
    if (!routed) return;

    assertStrictlyOrthogonal(routed.points);
    expect(routed.points).toEqual([
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 240 },
      { x: 300, y: 240 },
    ]);
    expect(routed.svgPath).toContain('Q 200 100');
    expect(routed.svgPath).toContain('Q 200 240');
    expect(routed.draggableSegment).toEqual({
      axis: 'x',
      segmentIndex: 1,
      midpoint: { x: 200, y: 170 },
    });

    const expectedMid = computeExactArcLengthMidpoint(routed.points);
    expect(routed.labelPoint.x).toBeCloseTo(expectedMid.x, 5);
    expect(routed.labelPoint.y).toBeCloseTo(expectedMid.y, 5);
    expect(pointIsOnPolyline(routed.labelPoint, routed.points)).toBe(true);
  });

  it('routes L-shape orthogonal (right port to top port) with exact arc-length labelPoint', () => {
    const src = makeBlock('a', 0, 60, 100, 80); // right port at (100, 100)
    const dst = makeBlock('b', 200, 220, 120, 80); // top port at (260, 220)
    const edge = makeEdge('e_l', 'a', 'a_r', 'b', 'b_t');

    const routed = routeEdge(edge, [src, dst]);
    expect(routed).not.toBeNull();
    if (!routed) return;

    assertStrictlyOrthogonal(routed.points);
    expect(routed.points).toEqual([
      { x: 100, y: 100 },
      { x: 260, y: 100 },
      { x: 260, y: 220 },
    ]);
    expect(routed.svgPath).toContain('Q 260 100');

    // Total length = 160 + 120 = 280; half = 140 -> (100 + 140, 100) = (240, 100)
    const expectedMid = computeExactArcLengthMidpoint(routed.points);
    expect(expectedMid).toEqual({ x: 240, y: 100 });
    expect(routed.labelPoint.x).toBeCloseTo(240, 5);
    expect(routed.labelPoint.y).toBeCloseTo(100, 5);
    expect(pointIsOnPolyline(routed.labelPoint, routed.points)).toBe(true);
  });

  it('avoids a blocking process block placed directly between source and target', () => {
    const src = makeBlock('src', 0, 100, 120, 80);
    const obstacle = makeBlock('obs', 200, 90, 140, 100, { kind: 'process' });
    const dst = makeBlock('dst', 420, 100, 120, 80);
    const edge = makeEdge('e_obs', 'src', 'src_r', 'dst', 'dst_l');

    const routed = routeEdge(edge, [src, obstacle, dst]);
    expect(routed).not.toBeNull();
    if (!routed) return;

    assertStrictlyOrthogonal(routed.points);
    expect(routed.points.length).toBeGreaterThan(2);
    expect(polylineIntersectsRectInterior(routed.points, obstacle)).toBe(false);
    expect(polylineIntersectsRectInterior(routed.points, src)).toBe(false);
    expect(polylineIntersectsRectInterior(routed.points, dst)).toBe(false);

    // First segment must exit along +x and last segment must enter along +x (-endNormal)
    expect(routed.points[1].x).toBeGreaterThan(routed.points[0].x);
    expect(routed.points[1].y).toBeCloseTo(routed.points[0].y, 5);
    const n = routed.points.length;
    expect(routed.points[n - 1].x).toBeGreaterThan(routed.points[n - 2].x);
    expect(routed.points[n - 1].y).toBeCloseTo(routed.points[n - 2].y, 5);
  });

  it('ignores group and note blocks as obstacles so wires pass straight through', () => {
    const src = makeBlock('src', 0, 100, 120, 80);
    const group = makeBlock('grp', 160, 40, 120, 200, { kind: 'group', zIndex: 0 });
    const note = makeBlock('note', 300, 80, 120, 120, { kind: 'note', zIndex: 5 });
    const dst = makeBlock('dst', 480, 100, 120, 80);
    const edge = makeEdge('e_passthrough', 'src', 'src_r', 'dst', 'dst_l');

    const routed = routeEdge(edge, [src, group, note, dst]);
    expect(routed).not.toBeNull();
    if (!routed) return;

    expect(routed.points).toEqual([
      { x: 120, y: 140 },
      { x: 480, y: 140 },
    ]);
    expect(routed.svgPath).toBe('M 120 140 L 480 140');
  });

  it('routes feedback loops around block bodies without self-intersection', () => {
    const earlier = makeBlock('b1', 80, 100, 140, 80);
    const later = makeBlock('b2', 360, 100, 140, 80);
    const blocks = [earlier, later];

    // Right port of later block back to left port of earlier block
    const fbRightToLeft = makeEdge('e_fb_rl', 'b2', 'b2_r', 'b1', 'b1_l');
    const routedRL = routeEdge(fbRightToLeft, blocks);
    expect(routedRL).not.toBeNull();
    if (routedRL) {
      assertStrictlyOrthogonal(routedRL.points);
      expect(polylineIntersectsRectInterior(routedRL.points, earlier)).toBe(false);
      expect(polylineIntersectsRectInterior(routedRL.points, later)).toBe(false);
      // Exits rightward from b2_r
      expect(routedRL.points[1].x).toBeGreaterThan(routedRL.points[0].x);
      // Enters rightward into b1_l (-endNormal = (+1, 0))
      const n = routedRL.points.length;
      expect(routedRL.points[n - 1].x).toBeGreaterThan(routedRL.points[n - 2].x);
    }

    // Bottom port of later block back to bottom port of earlier block
    const fbBottomToBottom = makeEdge('e_fb_bb', 'b2', 'b2_b', 'b1', 'b1_b');
    const routedBB = routeEdge(fbBottomToBottom, blocks);
    expect(routedBB).not.toBeNull();
    if (routedBB) {
      assertStrictlyOrthogonal(routedBB.points);
      expect(polylineIntersectsRectInterior(routedBB.points, earlier)).toBe(false);
      expect(polylineIntersectsRectInterior(routedBB.points, later)).toBe(false);
      // Exits downward from b2_b
      expect(routedBB.points[1].y).toBeGreaterThan(routedBB.points[0].y);
      // Enters upward into b1_b (-endNormal = (0, -1))
      const n = routedBB.points.length;
      expect(routedBB.points[n - 1].y).toBeLessThan(routedBB.points[n - 2].y);
    }

    // Self-feedback loop on a single block (right port back to left port)
    const selfLoop = makeEdge('e_self', 'b1', 'b1_r', 'b1', 'b1_l');
    const routedSelf = routeEdge(selfLoop, [earlier]);
    expect(routedSelf).not.toBeNull();
    if (routedSelf) {
      assertStrictlyOrthogonal(routedSelf.points);
      expect(polylineIntersectsRectInterior(routedSelf.points, earlier)).toBe(false);
    }
  });

  it('applies bendOffset to shift draggable middle segment and update draggableSegment.midpoint', () => {
    // Axis 'x' (vertical middle segment)
    const src = makeBlock('a', 0, 60, 100, 80);
    const dst = makeBlock('b', 300, 220, 100, 80);
    const baseEdge = makeEdge('e_base', 'a', 'a_r', 'b', 'b_l');
    const shiftedEdge = makeEdge('e_shifted', 'a', 'a_r', 'b', 'b_l', {
      bendOffset: 35,
    });

    const baseRouted = routeEdge(baseEdge, [src, dst]);
    const shiftedRouted = routeEdge(shiftedEdge, [src, dst]);
    expect(baseRouted?.draggableSegment).toBeDefined();
    expect(shiftedRouted?.draggableSegment).toBeDefined();
    if (!baseRouted?.draggableSegment || !shiftedRouted?.draggableSegment) return;

    const idx = baseRouted.draggableSegment.segmentIndex;
    expect(shiftedRouted.draggableSegment.axis).toBe('x');
    expect(shiftedRouted.points[idx].x).toBeCloseTo(baseRouted.points[idx].x + 35, 5);
    expect(shiftedRouted.points[idx + 1].x).toBeCloseTo(
      baseRouted.points[idx + 1].x + 35,
      5
    );
    expect(shiftedRouted.draggableSegment.midpoint.x).toBeCloseTo(
      baseRouted.draggableSegment.midpoint.x + 35,
      5
    );
    expect(shiftedRouted.draggableSegment.midpoint.y).toBeCloseTo(
      baseRouted.draggableSegment.midpoint.y,
      5
    );

    // Axis 'y' (horizontal middle segment, e.g. bottom-to-top Z-shape)
    const topBlk = makeBlock('t', 100, 0, 100, 60); // bottom port (150, 60)
    const botBlk = makeBlock('bot', 260, 240, 100, 60); // top port (310, 240)
    const baseV = routeEdge(makeEdge('ev1', 't', 't_b', 'bot', 'bot_t'), [topBlk, botBlk]);
    const shiftedV = routeEdge(
      makeEdge('ev2', 't', 't_b', 'bot', 'bot_t', { bendOffset: -20 }),
      [topBlk, botBlk]
    );
    expect(baseV?.draggableSegment?.axis).toBe('y');
    expect(shiftedV?.draggableSegment?.axis).toBe('y');
    if (!baseV?.draggableSegment || !shiftedV?.draggableSegment) return;

    const vIdx = baseV.draggableSegment.segmentIndex;
    expect(shiftedV.points[vIdx].y).toBeCloseTo(baseV.points[vIdx].y - 20, 5);
    expect(shiftedV.points[vIdx + 1].y).toBeCloseTo(baseV.points[vIdx + 1].y - 20, 5);
    expect(shiftedV.draggableSegment.midpoint.y).toBeCloseTo(
      baseV.draggableSegment.midpoint.y - 20,
      5
    );
  });

  it('clamps corner radius to <= 0.45 * min(lenPrev, lenNext) when bends are very close', () => {
    // Vertical offset of 8px produces a middle segment of length 8 -> clamped radius = 0.45 * 8 = 3.6
    const src = makeBlock('a', 0, 60, 100, 80); // right port (100, 100)
    const dst = makeBlock('b', 300, 68, 100, 80); // left port (300, 108)
    const edge = makeEdge('e_tight', 'a', 'a_r', 'b', 'b_l');

    const routed = routeEdge(edge, [src, dst]);
    expect(routed).not.toBeNull();
    if (!routed) return;

    expect(routed.points).toEqual([
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 108 },
      { x: 300, y: 108 },
    ]);

    // Parse L <bx> <by> Q <cx> <cy> <ax> <ay> pairs
    const cornerRegex = /L (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) Q (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g;
    const matches = Array.from(routed.svgPath.matchAll(cornerRegex));
    expect(matches).toHaveLength(2);

    const maxAllowed = 0.45 * 8; // 3.6
    for (const m of matches) {
      const bx = Number(m[1]);
      const by = Number(m[2]);
      const cx = Number(m[3]);
      const cy = Number(m[4]);
      const ax = Number(m[5]);
      const ay = Number(m[6]);

      const rBefore = Math.hypot(cx - bx, cy - by);
      const rAfter = Math.hypot(ax - cx, ay - cy);
      expect(rBefore).toBeLessThanOrEqual(maxAllowed + 0.02);
      expect(rAfter).toBeLessThanOrEqual(maxAllowed + 0.02);
      expect(rBefore).toBeCloseTo(3.6, 2);
      expect(rAfter).toBeCloseTo(3.6, 2);
    }

    // Also ensure corners do not overlap on the 8px vertical segment (103.6 < 104.4)
    const firstAfterY = Number(matches[0][6]);
    const secondBeforeY = Number(matches[1][2]);
    expect(firstAfterY).toBeLessThan(secondBeforeY);
  });

  it('returns null if blocks or ports are missing and supports optional blocksById map', () => {
    const src = makeBlock('a', 0, 0, 100, 60);
    const dst = makeBlock('b', 240, 0, 100, 60);
    const blocks = [src, dst];
    const map = new Map<string, BlockNode>([
      [src.id, src],
      [dst.id, dst],
    ]);

    expect(routeEdge(makeEdge('e_bad_blk', 'missing', 'a_r', 'b', 'b_l'), blocks)).toBeNull();
    expect(routeEdge(makeEdge('e_bad_port', 'a', 'nope', 'b', 'b_l'), blocks)).toBeNull();

    const routedWithMap = routeEdge(makeEdge('e_map', 'a', 'a_r', 'b', 'b_l'), blocks, map);
    expect(routedWithMap).not.toBeNull();
    expect(routedWithMap?.startPoint).toEqual({ x: 100, y: 30 });
    expect(routedWithMap?.endPoint).toEqual({ x: 240, y: 30 });
  });
});

describe('routeEdge - bezier and straight routing', () => {
  it('routes bezier edge with C command, exact endpoints, and exact cubic Bezier t=0.5 labelPoint', () => {
    const src = makeBlock('a', 0, 100, 100, 80); // right port (100, 140), normal (1, 0)
    const dst = makeBlock('b', 300, 260, 100, 80); // left port (300, 300), normal (-1, 0)
    const edge = makeEdge('e_bez', 'a', 'a_r', 'b', 'b_l', { routing: 'bezier' });

    const routed = routeEdge(edge, [src, dst]);
    expect(routed).not.toBeNull();
    if (!routed) return;

    expect(routed.svgPath).toMatch(/^M 100 140 C .+ 300 300$/);
    expect(routed.points[0]).toEqual(routed.startPoint);
    expect(routed.points[routed.points.length - 1]).toEqual(routed.endPoint);

    // Parse control points from SVG C command and evaluate exact cubic Bezier at t = 0.5
    const match = routed.svgPath.match(
      /^M (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) C (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?), (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?), (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)$/
    );
    expect(match).not.toBeNull();
    if (!match) return;

    const p0 = { x: Number(match[1]), y: Number(match[2]) };
    const cp1 = { x: Number(match[3]), y: Number(match[4]) };
    const cp2 = { x: Number(match[5]), y: Number(match[6]) };
    const p3 = { x: Number(match[7]), y: Number(match[8]) };

    const expectedMid = {
      x: 0.125 * p0.x + 0.375 * cp1.x + 0.375 * cp2.x + 0.125 * p3.x,
      y: 0.125 * p0.y + 0.375 * cp1.y + 0.375 * cp2.y + 0.125 * p3.y,
    };

    expect(routed.labelPoint.x).toBeCloseTo(expectedMid.x, 1);
    expect(routed.labelPoint.y).toBeCloseTo(expectedMid.y, 1);
  });

  it('routes straight edge with M ... L ..., 2 points, and exact midpoint labelPoint', () => {
    const src = makeBlock('a', 0, 0, 100, 80); // right port (100, 40)
    const dst = makeBlock('b', 340, 200, 100, 80); // left port (340, 240)
    const edge = makeEdge('e_str', 'a', 'a_r', 'b', 'b_l', { routing: 'straight' });

    const routed = routeEdge(edge, [src, dst]);
    expect(routed).not.toBeNull();
    if (!routed) return;

    expect(routed.points).toEqual([
      { x: 100, y: 40 },
      { x: 340, y: 240 },
    ]);
    expect(routed.svgPath).toBe('M 100 40 L 340 240');
    expect(routed.labelPoint).toEqual({ x: 220, y: 140 });
    expect(routed.draggableSegment).toBeUndefined();
  });
});

describe('routeDraftConnection', () => {
  it('enters strictly along targetNormal when snapped (targetNormal !== null)', () => {
    const src = makeBlock('a', 0, 100, 100, 80);
    const dst = makeBlock('b', 280, 240, 120, 80);
    const sourceAnchor = getPortAnchor(src, src.ports[1]); // right port (100, 140)
    const targetAnchor = getPortAnchor(dst, dst.ports[2]); // top port (340, 240), normal (0, -1)

    const ortho = routeDraftConnection(
      sourceAnchor,
      targetAnchor.point,
      targetAnchor.normal,
      'orthogonal',
      [src, dst]
    );
    assertStrictlyOrthogonal(ortho.points);
    expect(ortho.points[0]).toEqual(sourceAnchor.point);
    const n = ortho.points.length;
    expect(ortho.points[n - 1]).toEqual(targetAnchor.point);

    // Entering top port means final segment goes strictly downward: dx === 0, dy > 0 (-targetNormal)
    const lastDx = ortho.points[n - 1].x - ortho.points[n - 2].x;
    const lastDy = ortho.points[n - 1].y - ortho.points[n - 2].y;
    expect(Math.abs(lastDx)).toBeLessThan(1e-3);
    expect(lastDy).toBeGreaterThan(0);

    // Snapped bezier draft
    const bez = routeDraftConnection(
      sourceAnchor,
      targetAnchor.point,
      targetAnchor.normal,
      'bezier',
      [src, dst]
    );
    expect(bez.svgPath).toMatch(/^M 100 140 C .+ 340 240$/);
    expect(bez.points[0]).toEqual(sourceAnchor.point);
    expect(bez.points[bez.points.length - 1]).toEqual(targetAnchor.point);
  });

  it('produces smooth orthogonal, bezier, and straight previews when free-floating (targetNormal === null)', () => {
    const src = makeBlock('a', 100, 100, 100, 80);
    const rightAnchor = getPortAnchor(src, src.ports[1]); // (200, 140), normal (1, 0)
    const bottomAnchor = getPortAnchor(src, src.ports[3]); // (150, 180), normal (0, 1)

    // Orthogonal forward
    const orthoForward = routeDraftConnection(
      rightAnchor,
      { x: 340, y: 240 },
      null,
      'orthogonal',
      [src]
    );
    assertStrictlyOrthogonal(orthoForward.points);
    expect(orthoForward.points[0]).toEqual({ x: 200, y: 140 });
    expect(orthoForward.points[orthoForward.points.length - 1]).toEqual({ x: 340, y: 240 });
    expect(orthoForward.svgPath).toContain('Q');

    // Orthogonal behind the port
    const orthoBehind = routeDraftConnection(
      rightAnchor,
      { x: 50, y: 260 },
      null,
      'orthogonal',
      [src]
    );
    assertStrictlyOrthogonal(orthoBehind.points);
    expect(orthoBehind.points[0]).toEqual({ x: 200, y: 140 });
    expect(orthoBehind.points[1].x).toBeGreaterThan(200);
    expect(orthoBehind.points[orthoBehind.points.length - 1]).toEqual({ x: 50, y: 260 });

    // Orthogonal vertical exit
    const orthoVertical = routeDraftConnection(
      bottomAnchor,
      { x: 280, y: 300 },
      null,
      'orthogonal',
      [src]
    );
    assertStrictlyOrthogonal(orthoVertical.points);
    expect(orthoVertical.points[0]).toEqual({ x: 150, y: 180 });
    expect(orthoVertical.points[orthoVertical.points.length - 1]).toEqual({ x: 280, y: 300 });

    // Bezier free-floating
    const bez = routeDraftConnection(
      rightAnchor,
      { x: 340, y: 240 },
      null,
      'bezier',
      [src]
    );
    expect(bez.svgPath).toMatch(/^M 200 140 C .+ 340 240$/);
    expect(bez.points[0]).toEqual({ x: 200, y: 140 });
    expect(bez.points[bez.points.length - 1]).toEqual({ x: 340, y: 240 });

    // Straight free-floating
    const straight = routeDraftConnection(
      rightAnchor,
      { x: 340, y: 240 },
      null,
      'straight',
      [src]
    );
    expect(straight.points).toEqual([
      { x: 200, y: 140 },
      { x: 340, y: 240 },
    ]);
    expect(straight.svgPath).toBe('M 200 140 L 340 240');
  });
});

describe('findNearestPortOnBlock and findMagneticPort', () => {
  it('findNearestPortOnBlock picks nearest port and returns null if block has no ports', () => {
    const blk = makeBlock('b', 100, 100, 120, 80);
    const nearLeft = findNearestPortOnBlock({ x: 105, y: 142 }, blk);
    expect(nearLeft?.portId).toBe('b_l');

    const nearTop = findNearestPortOnBlock({ x: 162, y: 98 }, blk);
    expect(nearTop?.portId).toBe('b_t');

    const nearBottom = findNearestPortOnBlock({ x: 155, y: 185 }, blk);
    expect(nearBottom?.portId).toBe('b_b');

    const portless = makeBlock('empty', 0, 0, 100, 60, { ports: [] });
    expect(findNearestPortOnBlock({ x: 50, y: 30 }, portless)).toBeNull();
  });

  it('findMagneticPort snaps directly to port within captureRadiusWorld with snappedToBlockBody: false', () => {
    const src = makeBlock('src', 0, 100, 100, 80);
    const dst = makeBlock('dst', 240, 100, 100, 80); // left port at (240, 140)

    const snap = findMagneticPort({ x: 228, y: 145 }, [src, dst], 'src', 'src_r', 20);
    expect(snap).not.toBeNull();
    expect(snap?.blockId).toBe('dst');
    expect(snap?.portId).toBe('dst_l');
    expect(snap?.side).toBe('left');
    expect(snap?.point).toEqual({ x: 240, y: 140 });
    expect(snap?.normal).toEqual({ x: -1, y: 0 });
    expect(snap?.snappedToBlockBody).toBe(false);
  });

  it('findMagneticPort body-snaps inside non-group block or within 6px margin with snappedToBlockBody: true', () => {
    const src = makeBlock('src', 0, 100, 100, 80);
    const dst = makeBlock('dst', 240, 100, 160, 100);
    // Center of dst is (320, 150); distances to ports are 50..80 (> captureRadiusWorld = 16)
    const insideSnap = findMagneticPort({ x: 325, y: 120 }, [src, dst], 'src', 'src_r', 16);
    expect(insideSnap).not.toBeNull();
    expect(insideSnap?.blockId).toBe('dst');
    expect(insideSnap?.portId).toBe('dst_t');
    expect(insideSnap?.snappedToBlockBody).toBe(true);

    // 5px outside top-left corner (within 6px margin, far from any port)
    const marginSnap = findMagneticPort({ x: 236, y: 96 }, [src, dst], 'src', 'src_r', 16);
    expect(marginSnap).not.toBeNull();
    expect(marginSnap?.blockId).toBe('dst');
    expect(marginSnap?.snappedToBlockBody).toBe(true);

    // 10px outside corner (outside 6px margin and outside captureRadiusWorld)
    const miss = findMagneticPort({ x: 230, y: 90 }, [src, dst], 'src', 'src_r', 16);
    expect(miss).toBeNull();
  });

  it('findMagneticPort never snaps to exact (sourceBlockId, sourcePortId) and never body-snaps to group or sourceBlockId', () => {
    const src = makeBlock('src', 0, 100, 160, 100);
    const grp = makeBlock('grp', 240, 60, 260, 200, { kind: 'group', zIndex: 0 });
    const blocks = [src, grp];

    // Right on top of source port (160, 150): must NOT snap to (src, src_r)
    const onSourcePort = findMagneticPort({ x: 160, y: 150 }, blocks, 'src', 'src_r', 20);
    expect(onSourcePort).toBeNull();

    // Inside source block body (far from all ports): must NOT body-snap to sourceBlockId
    const insideSource = findMagneticPort({ x: 80, y: 150 }, blocks, 'src', 'src_r', 16);
    expect(insideSource).toBeNull();

    // Inside group block body (far from group ports): must NOT body-snap to group
    const insideGroup = findMagneticPort({ x: 370, y: 160 }, blocks, 'src', 'src_r', 16);
    expect(insideGroup).toBeNull();
  });

  it('findMagneticPort prefers higher zIndex when two block bodies overlap', () => {
    const src = makeBlock('src', 0, 0, 80, 60, { zIndex: 1 });
    const lower = makeBlock('low', 200, 100, 200, 140, { zIndex: 2 });
    const higher = makeBlock('high', 220, 110, 200, 140, { zIndex: 10 });

    // Point inside overlap region, far from all ports (> 16px)
    const cursor = { x: 310, y: 175 };
    const snap = findMagneticPort(cursor, [src, lower, higher], 'src', 'src_r', 16);
    expect(snap).not.toBeNull();
    expect(snap?.blockId).toBe('high');
    expect(snap?.snappedToBlockBody).toBe(true);

    // Reverse input array order to confirm zIndex wins over array position
    const snapReversed = findMagneticPort(cursor, [higher, lower, src], 'src', 'src_r', 16);
    expect(snapReversed).not.toBeNull();
    expect(snapReversed?.blockId).toBe('high');
    expect(snapReversed?.snappedToBlockBody).toBe(true);
  });
});
