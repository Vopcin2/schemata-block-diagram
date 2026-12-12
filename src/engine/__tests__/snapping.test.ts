import { describe, expect, it } from 'vitest';
import {
  computeDragSnap,
  computeResizeSnap,
  createBlockFromKind,
  createDefaultSettings,
  snapValueToGrid,
} from '../index';
import type { BlockNode } from '../../types/diagram';

function makeBlock(id: string, x: number, y: number, width: number, height: number): BlockNode {
  return {
    ...createBlockFromKind('process', x, y, 1),
    id,
    width,
    height,
  };
}

describe('snapping', () => {
  it('snaps values cleanly to grid size', () => {
    expect(snapValueToGrid(29, 20)).toBe(20);
    expect(snapValueToGrid(31, 20)).toBe(40);
    expect(snapValueToGrid(-12, 20)).toBe(-20);
    expect(snapValueToGrid(17, 0)).toBe(17);
  });

  it('applies grid snapping when smart guides are disabled', () => {
    const settings = { ...createDefaultSettings(), snapToGrid: true, smartGuides: false, gridSize: 20 };
    const b1 = makeBlock('b1', 100, 100, 120, 60);
    const { snappedDelta, guides } = computeDragSnap(
      new Set(['b1']),
      { x: 13, y: 27 },
      [b1],
      settings,
      8
    );

    expect(snappedDelta).toEqual({ x: 20, y: 20 });
    expect(guides).toEqual([]);
  });

  it('snaps to smart alignment guides (left, center, top) with exact world spans', () => {
    const settings = { ...createDefaultSettings(), snapToGrid: true, smartGuides: true, gridSize: 20 };
    const anchor = makeBlock('anchor', 200, 100, 100, 80); // x: 200..300 (center 250), y: 100..180 (mid 140)
    const moving = makeBlock('moving', 50, 300, 100, 80);

    // Propose moving x from 50 to 196 (within 8px of anchor.x = 200) and y from 300 to 313
    const res = computeDragSnap(
      new Set(['moving']),
      { x: 146, y: 13 },
      [anchor, moving],
      settings,
      8
    );

    // X snaps via smart guide to x = 200 (delta 150)
    expect(res.snappedDelta.x).toBe(150);
    // Y falls back to grid snap (313 -> 320 => delta 20)
    expect(res.snappedDelta.y).toBe(20);

    const xGuide = res.guides.find((g) => g.axis === 'x' && g.position === 200);
    expect(xGuide).toBeDefined();
    expect(xGuide?.start).toBe(100);
    expect(xGuide?.end).toBe(400);
  });

  it('detects center alignment guide with kind center', () => {
    const settings = { ...createDefaultSettings(), snapToGrid: false, smartGuides: true };
    const anchor = makeBlock('anchor', 100, 50, 200, 60); // center x = 200
    const moving = makeBlock('moving', 20, 200, 100, 60); // width 100 -> needs x=150 for center 200

    // Propose moving x to 147 (center = 197, 3px from 200)
    const res = computeDragSnap(
      new Set(['moving']),
      { x: 127, y: 0 },
      [anchor, moving],
      settings,
      6
    );

    expect(res.snappedDelta.x).toBe(130); // 20 + 130 = 150 -> center 200
    const centerGuide = res.guides.find((g) => g.axis === 'x' && g.position === 200);
    expect(centerGuide).toBeDefined();
    expect(centerGuide?.kind).toBe('center');
  });

  it('computes resize snapping with minWidth/minHeight clamping and smart guides', () => {
    const settings = { ...createDefaultSettings(), snapToGrid: true, smartGuides: true, gridSize: 20 };
    const refBlock = makeBlock('ref', 300, 100, 100, 80); // left=300, right=400, bottom=180

    // Dragging east handle near ref.left (300)
    const eastRes = computeResizeSnap(
      { x: 100, y: 220, width: 196, height: 80 },
      'e',
      [refBlock],
      settings,
      80,
      40
    );
    expect(eastRes.rect.x).toBe(100);
    expect(eastRes.rect.width).toBe(200); // right snapped to 300
    expect(eastRes.guides.some((g) => g.axis === 'x' && g.position === 300)).toBe(true);

    // Dragging west handle past minWidth must anchor right edge
    const westClamp = computeResizeSnap(
      { x: 250, y: 200, width: 30, height: 80 },
      'w',
      [],
      { ...settings, snapToGrid: false, smartGuides: false },
      80,
      40
    );
    expect(westClamp.rect.width).toBe(80);
    expect(westClamp.rect.x + westClamp.rect.width).toBe(280);

    // Dragging north handle past minHeight must anchor bottom edge
    const northClamp = computeResizeSnap(
      { x: 100, y: 260, width: 120, height: 15 },
      'n',
      [],
      { ...settings, snapToGrid: false, smartGuides: false },
      80,
      48
    );
    expect(northClamp.rect.height).toBe(48);
    expect(northClamp.rect.y + northClamp.rect.height).toBe(275);
  });
});
