import { describe, expect, it } from 'vitest';
import {
  computeFitViewport,
  createBlockFromKind,
  getBlockPortAnchors,
  getBlocksBounds,
  getPortAnchor,
  pointInRect,
  rectIntersects,
  screenToWorld,
  worldToScreen,
} from '../index';
import type { BlockNode, Viewport } from '../../types/diagram';

describe('geometry', () => {
  it('round-trips screenToWorld and worldToScreen across zoom and pan', () => {
    const viewport: Viewport = { x: 145, y: -80, zoom: 1.75 };
    const worldPt = { x: 230, y: 410 };
    const screenPt = worldToScreen(worldPt, viewport);
    expect(screenPt.x).toBeCloseTo(230 * 1.75 + 145, 5);
    expect(screenPt.y).toBeCloseTo(410 * 1.75 - 80, 5);

    const back = screenToWorld(screenPt, viewport);
    expect(back.x).toBeCloseTo(worldPt.x, 5);
    expect(back.y).toBeCloseTo(worldPt.y, 5);
  });

  it('computes exact port anchors and outward normals on all 4 sides', () => {
    const block: BlockNode = {
      ...createBlockFromKind('process', 100, 200, 1),
      width: 200,
      height: 100,
      ports: [
        { id: 'pt', side: 'top', offset: 0.25 },
        { id: 'pr', side: 'right', offset: 0.5 },
        { id: 'pb', side: 'bottom', offset: 0.75 },
        { id: 'pl', side: 'left', offset: 0.4 },
      ],
    };

    const top = getPortAnchor(block, block.ports[0]);
    expect(top.point).toEqual({ x: 150, y: 200 });
    expect(top.normal).toEqual({ x: 0, y: -1 });

    const right = getPortAnchor(block, block.ports[1]);
    expect(right.point).toEqual({ x: 300, y: 250 });
    expect(right.normal).toEqual({ x: 1, y: 0 });

    const bottom = getPortAnchor(block, block.ports[2]);
    expect(bottom.point).toEqual({ x: 250, y: 300 });
    expect(bottom.normal).toEqual({ x: 0, y: 1 });

    const left = getPortAnchor(block, block.ports[3]);
    expect(left.point).toEqual({ x: 100, y: 240 });
    expect(left.normal).toEqual({ x: -1, y: 0 });

    const all = getBlockPortAnchors(block);
    expect(all).toHaveLength(4);
    expect(all.map((a) => a.portId)).toEqual(['pt', 'pr', 'pb', 'pl']);
  });

  it('computes union bounds for blocks and null for empty array', () => {
    expect(getBlocksBounds([])).toBeNull();

    const a = { ...createBlockFromKind('process', 50, 80, 1), width: 100, height: 60 };
    const b = { ...createBlockFromKind('process', 200, 20, 2), width: 120, height: 180 };
    expect(getBlocksBounds([a, b])).toEqual({
      x: 50,
      y: 20,
      width: 270,
      height: 180,
    });
  });

  it('evaluates rectIntersects and pointInRect accurately', () => {
    const r1 = { x: 0, y: 0, width: 100, height: 100 };
    const r2 = { x: 50, y: 50, width: 100, height: 100 };
    const touching = { x: 100, y: 0, width: 100, height: 100 };
    const disjoint = { x: 120, y: 120, width: 50, height: 50 };

    expect(rectIntersects(r1, r2)).toBe(true);
    expect(rectIntersects(r1, touching)).toBe(false);
    expect(rectIntersects(r1, disjoint)).toBe(false);

    expect(pointInRect({ x: 50, y: 50 }, r1)).toBe(true);
    expect(pointInRect({ x: 0, y: 100 }, r1)).toBe(true);
    expect(pointInRect({ x: 101, y: 50 }, r1)).toBe(false);
  });

  it('computes a centered fit viewport with clamped zoom', () => {
    expect(computeFitViewport([], 1000, 800)).toEqual({ x: 0, y: 0, zoom: 1 });

    const a = { ...createBlockFromKind('process', 0, 0, 1), width: 400, height: 200 };
    const b = { ...createBlockFromKind('process', 600, 400, 2), width: 400, height: 200 };
    // Combined bounds: x=0..1000, y=0..600 (1000 x 600), center = (500, 300)
    const vp = computeFitViewport([a, b], 1200, 800, 100);
    // avail: 1000 x 600 -> exact zoom = 1
    expect(vp.zoom).toBeCloseTo(1, 5);
    const screenCenter = worldToScreen({ x: 500, y: 300 }, vp);
    expect(screenCenter.x).toBeCloseTo(600, 4);
    expect(screenCenter.y).toBeCloseTo(400, 4);
  });
});
