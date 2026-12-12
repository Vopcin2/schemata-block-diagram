import { describe, expect, it } from 'vitest';
import type { DiagramDocument, MagneticSnapResult } from '../../types/diagram';
import { getPortAnchor, screenToWorld } from '../geometry';
import { diagramStore } from '../index';
import { createDiagramStore } from '../store';
import { createDefaultSettings } from '../templates';

describe('diagramStore singleton and starter initialization', () => {
  it('initializes exported diagramStore cleanly in Node with starter Microservice Architecture template', () => {
    const state = diagramStore.getState();
    expect(state.document.name).toBe('Microservice Architecture');
    expect(state.document.blocks.length).toBeGreaterThan(0);
    expect(state.document.edges.length).toBeGreaterThan(0);
    expect(state.documents.some((d) => d.id === state.document.id)).toBe(true);
  });

  it('creates fresh isolated store with Microservice Architecture template and empty history', () => {
    const store = createDiagramStore();
    const state = store.getState();

    expect(state.document.name).toBe('Microservice Architecture');
    expect(state.document.blocks.length).toBeGreaterThanOrEqual(8);
    expect(state.document.edges.length).toBeGreaterThanOrEqual(6);
    expect(state.canUndo).toBe(false);
    expect(state.canRedo).toBe(false);
    expect(state.undoCount).toBe(0);
    expect(state.redoCount).toBe(0);
  });
});

describe('history: standalone and transactional undo/redo', () => {
  it('supports standalone undo/redo and clears redo stack on new mutation', () => {
    const store = createDiagramStore();
    store.newDocument('blank');

    const blk = store.addBlock('process', 100, 100);
    expect(store.getState().document.blocks).toHaveLength(1);
    expect(store.getState().canUndo).toBe(true);
    expect(store.getState().undoCount).toBe(1);
    expect(store.getState().canRedo).toBe(false);

    store.updateBlock(blk.id, { label: 'Renamed' });
    expect(store.getState().undoCount).toBe(2);
    expect(store.getState().document.blocks[0].label).toBe('Renamed');

    store.undo();
    expect(store.getState().document.blocks[0].label).toBe('Process');
    expect(store.getState().canRedo).toBe(true);
    expect(store.getState().redoCount).toBe(1);

    store.redo();
    expect(store.getState().document.blocks[0].label).toBe('Renamed');
    expect(store.getState().canRedo).toBe(false);
    expect(store.getState().redoCount).toBe(0);

    // Undo once, then mutate -> redo stack must clear
    store.undo();
    expect(store.getState().canRedo).toBe(true);
    store.updateBlock(blk.id, { label: 'Branch B' });
    expect(store.getState().canRedo).toBe(false);
    expect(store.getState().redoCount).toBe(0);
    expect(store.getState().document.blocks[0].label).toBe('Branch B');
  });

  it('batches beginTransaction + 5 moveBlocks + commitTransaction into exactly 1 undo entry', () => {
    const store = createDiagramStore();
    const target = store.getState().document.blocks.find((b) => !b.locked)!;
    const origX = target.x;
    const origY = target.y;

    store.beginTransaction();
    for (let i = 0; i < 5; i++) {
      store.moveBlocks([target.id], 10, 5);
    }
    store.commitTransaction();

    const moved = store.getState().document.blocks.find((b) => b.id === target.id)!;
    expect(moved.x).toBe(origX + 50);
    expect(moved.y).toBe(origY + 25);
    expect(store.getState().undoCount).toBe(1);
    expect(store.getState().canUndo).toBe(true);

    // A single undo restores original coordinates completely
    store.undo();
    const restored = store.getState().document.blocks.find((b) => b.id === target.id)!;
    expect(restored.x).toBe(origX);
    expect(restored.y).toBe(origY);
    expect(store.getState().undoCount).toBe(0);
    expect(store.getState().canRedo).toBe(true);
  });

  it('does not push an undo entry for an empty transaction', () => {
    const store = createDiagramStore();
    store.beginTransaction();
    store.commitTransaction();
    expect(store.getState().undoCount).toBe(0);
    expect(store.getState().canUndo).toBe(false);
  });
});

describe('viewport controls', () => {
  it('supports panBy, zoomAt preserving world point under cursor, and fitToView', () => {
    const store = createDiagramStore();
    store.setViewport({ x: 40, y: 20, zoom: 1 });

    store.panBy(15, -35);
    expect(store.getState().viewport).toEqual({ x: 55, y: -15, zoom: 1 });

    // zoomAt preserves world point under cursor
    const screenPoint = { x: 420, y: 310 };
    const worldBefore = screenToWorld(screenPoint, store.getState().viewport);
    store.zoomAt(1.5, screenPoint);
    const vpAfter = store.getState().viewport;
    expect(vpAfter.zoom).toBeCloseTo(1.5, 5);
    const worldAfter = screenToWorld(screenPoint, vpAfter);
    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 5);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 5);

    // Clamps zoom upper and lower bounds
    store.zoomAt(100, screenPoint);
    expect(store.getState().viewport.zoom).toBe(4);
    store.zoomAt(0.001, screenPoint);
    expect(store.getState().viewport.zoom).toBe(0.1);

    // fitToView centers blocks inside canvas dimensions
    store.fitToView(1280, 720);
    const fitted = store.getState().viewport;
    expect(fitted.zoom).toBeGreaterThanOrEqual(0.15);
    expect(fitted.zoom).toBeLessThanOrEqual(1.5);
    for (const blk of store.getState().document.blocks) {
      const sx1 = blk.x * fitted.zoom + fitted.x;
      const sy1 = blk.y * fitted.zoom + fitted.y;
      const sx2 = (blk.x + blk.width) * fitted.zoom + fitted.x;
      const sy2 = (blk.y + blk.height) * fitted.zoom + fitted.y;
      expect(sx1).toBeGreaterThanOrEqual(0);
      expect(sy1).toBeGreaterThanOrEqual(0);
      expect(sx2).toBeLessThanOrEqual(1280 + 1e-3);
      expect(sy2).toBeLessThanOrEqual(720 + 1e-3);
    }
  });
});

describe('block CRUD, z-order, locking, and resizing', () => {
  it('supports addBlock, updateBlock, updateBlocksBatch, moveBlocks (respecting locked), nudgeSelected, resizeBlock, bringToFront, sendToBack', () => {
    const store = createDiagramStore();
    store.newDocument('blank');

    const b1 = store.addBlock('process', 100, 100, { label: 'Alpha' });
    const b2 = store.addBlock('service', 300, 100, { label: 'Beta' });
    const b3 = store.addBlock('database', 500, 100, { label: 'Gamma', locked: true });

    expect(store.getState().document.blocks).toHaveLength(3);
    expect(store.getState().selection.blockIds).toEqual([b3.id]);

    // updateBlock
    store.updateBlock(b1.id, { subtitle: 'Core Step' });
    expect(store.getState().document.blocks.find((b) => b.id === b1.id)?.subtitle).toBe(
      'Core Step'
    );

    // updateBlocksBatch in single undo entry
    const undoBeforeBatch = store.getState().undoCount;
    store.updateBlocksBatch([
      { id: b1.id, patch: { accentColor: '#059669' } },
      { id: b2.id, patch: { accentColor: '#e11d48' } },
    ]);
    expect(store.getState().undoCount).toBe(undoBeforeBatch + 1);
    expect(store.getState().document.blocks.find((b) => b.id === b1.id)?.accentColor).toBe(
      '#059669'
    );
    expect(store.getState().document.blocks.find((b) => b.id === b2.id)?.accentColor).toBe(
      '#e11d48'
    );

    // moveBlocks moves unlocked blocks and ignores locked block
    store.moveBlocks([b1.id, b3.id], 25, -10);
    const b1AfterMove = store.getState().document.blocks.find((b) => b.id === b1.id)!;
    const b3AfterMove = store.getState().document.blocks.find((b) => b.id === b3.id)!;
    expect(b1AfterMove.x).toBe(125);
    expect(b1AfterMove.y).toBe(90);
    expect(b3AfterMove.x).toBe(500);
    expect(b3AfterMove.y).toBe(100);

    // nudgeSelected moves selected unlocked blocks
    store.selectBlocks([b1.id, b2.id, b3.id]);
    store.nudgeSelected(-5, 15);
    expect(store.getState().document.blocks.find((b) => b.id === b1.id)?.x).toBe(120);
    expect(store.getState().document.blocks.find((b) => b.id === b1.id)?.y).toBe(105);
    expect(store.getState().document.blocks.find((b) => b.id === b2.id)?.x).toBe(295);
    expect(store.getState().document.blocks.find((b) => b.id === b2.id)?.y).toBe(115);
    expect(store.getState().document.blocks.find((b) => b.id === b3.id)?.x).toBe(500);

    // resizeBlock respects min 20x20 and ignores locked block
    store.resizeBlock(b1.id, { x: 110, y: 100, width: 10, height: 15 });
    const b1Resized = store.getState().document.blocks.find((b) => b.id === b1.id)!;
    expect(b1Resized.x).toBe(110);
    expect(b1Resized.y).toBe(100);
    expect(b1Resized.width).toBe(20);
    expect(b1Resized.height).toBe(20);

    store.resizeBlock(b3.id, { x: 0, y: 0, width: 250, height: 250 });
    const b3Resized = store.getState().document.blocks.find((b) => b.id === b3.id)!;
    expect(b3Resized.x).toBe(500);
    expect(b3Resized.width).toBe(b3.width);

    // bringToFront & sendToBack
    store.bringToFront([b1.id]);
    const blocksAfterFront = store.getState().document.blocks;
    const z1Front = blocksAfterFront.find((b) => b.id === b1.id)!.zIndex;
    const maxOtherZ = Math.max(
      ...blocksAfterFront.filter((b) => b.id !== b1.id).map((b) => b.zIndex)
    );
    expect(z1Front).toBeGreaterThan(maxOtherZ);

    store.sendToBack([b1.id]);
    const blocksAfterBack = store.getState().document.blocks;
    const z1Back = blocksAfterBack.find((b) => b.id === b1.id)!.zIndex;
    const minOtherZ = Math.min(
      ...blocksAfterBack.filter((b) => b.id !== b1.id).map((b) => b.zIndex)
    );
    expect(z1Back).toBeLessThan(minOtherZ);
  });
});

describe('port CRUD', () => {
  it('evenly spaces ports on the same side, clamps updatePort offset, and removes attached edges on removePortFromBlock', () => {
    const store = createDiagramStore();
    store.newDocument('blank');

    const a = store.addBlock('process', 0, 0, {
      ports: [{ id: 'a_r1', side: 'right', offset: 0.5, kind: 'out' }],
    });
    const b = store.addBlock('process', 300, 0, {
      ports: [{ id: 'b_l1', side: 'left', offset: 0.5, kind: 'in' }],
    });

    // Adding a 2nd right port spaces the 2 right ports at 1/3 and 2/3
    const p2 = store.addPortToBlock(a.id, 'right', 'Out 2');
    expect(p2).not.toBeNull();
    let rightPorts = store
      .getState()
      .document.blocks.find((blk) => blk.id === a.id)!
      .ports.filter((p) => p.side === 'right');
    expect(rightPorts.map((p) => p.offset)).toEqual([0.333, 0.667]);

    // Adding a 3rd right port spaces the 3 right ports at 0.25, 0.5, 0.75
    const p3 = store.addPortToBlock(a.id, 'right', 'Out 3');
    expect(p3).not.toBeNull();
    rightPorts = store
      .getState()
      .document.blocks.find((blk) => blk.id === a.id)!
      .ports.filter((p) => p.side === 'right');
    expect(rightPorts.map((p) => p.offset)).toEqual([0.25, 0.5, 0.75]);

    // updatePort clamps offset to [0.1, 0.9]
    store.updatePort(a.id, 'a_r1', { offset: -0.5, label: 'Clamped Low' });
    expect(
      store
        .getState()
        .document.blocks.find((blk) => blk.id === a.id)!
        .ports.find((p) => p.id === 'a_r1')
    ).toMatchObject({ offset: 0.1, label: 'Clamped Low' });

    store.updatePort(a.id, 'a_r1', { offset: 1.8 });
    expect(
      store
        .getState()
        .document.blocks.find((blk) => blk.id === a.id)!
        .ports.find((p) => p.id === 'a_r1')?.offset
    ).toBe(0.9);

    // Connect an edge to a_r1 and another edge to p2
    const e1 = store.addEdge(a.id, 'a_r1', b.id, 'b_l1');
    const e2 = store.addEdge(a.id, p2!.id, b.id, 'b_l1');
    expect(e1).not.toBeNull();
    expect(e2).not.toBeNull();
    expect(store.getState().document.edges).toHaveLength(2);

    // Removing a_r1 removes e1 while keeping e2
    store.removePortFromBlock(a.id, 'a_r1');
    const updatedA = store.getState().document.blocks.find((blk) => blk.id === a.id)!;
    expect(updatedA.ports.some((p) => p.id === 'a_r1')).toBe(false);
    expect(store.getState().document.edges.map((e) => e.id)).toEqual([e2!.id]);
  });
});

describe('alignSelected (all 8 actions) and groupSelected', () => {
  function setupThreeBlocks() {
    const store = createDiagramStore();
    store.newDocument('blank');
    const b1 = store.addBlock('process', 100, 100, { width: 80, height: 40 });
    const b2 = store.addBlock('process', 260, 190, { width: 120, height: 60 });
    const b3 = store.addBlock('process', 520, 340, { width: 100, height: 80 });
    store.selectBlocks([b1.id, b2.id, b3.id]);
    return { store, ids: [b1.id, b2.id, b3.id] as const };
  }

  it('aligns left, center-x, and right accurately', () => {
    // left: minX = 100
    {
      const { store, ids } = setupThreeBlocks();
      store.alignSelected('left');
      const blks = ids.map((id) => store.getState().document.blocks.find((b) => b.id === id)!);
      expect(blks.map((b) => b.x)).toEqual([100, 100, 100]);
    }

    // right: maxRight = 520 + 100 = 620 -> x = [540, 500, 520]
    {
      const { store, ids } = setupThreeBlocks();
      store.alignSelected('right');
      const blks = ids.map((id) => store.getState().document.blocks.find((b) => b.id === id)!);
      expect(blks.map((b) => b.x + b.width)).toEqual([620, 620, 620]);
      expect(blks.map((b) => b.x)).toEqual([540, 500, 520]);
    }

    // center-x: (100 + 620) / 2 = 360 -> centers all at 360
    {
      const { store, ids } = setupThreeBlocks();
      store.alignSelected('center-x');
      const blks = ids.map((id) => store.getState().document.blocks.find((b) => b.id === id)!);
      expect(blks.map((b) => b.x + b.width / 2)).toEqual([360, 360, 360]);
    }
  });

  it('aligns top, center-y, and bottom accurately', () => {
    // top: minY = 100
    {
      const { store, ids } = setupThreeBlocks();
      store.alignSelected('top');
      const blks = ids.map((id) => store.getState().document.blocks.find((b) => b.id === id)!);
      expect(blks.map((b) => b.y)).toEqual([100, 100, 100]);
    }

    // bottom: maxBottom = 340 + 80 = 420
    {
      const { store, ids } = setupThreeBlocks();
      store.alignSelected('bottom');
      const blks = ids.map((id) => store.getState().document.blocks.find((b) => b.id === id)!);
      expect(blks.map((b) => b.y + b.height)).toEqual([420, 420, 420]);
      expect(blks.map((b) => b.y)).toEqual([380, 360, 340]);
    }

    // center-y: (100 + 420) / 2 = 260
    {
      const { store, ids } = setupThreeBlocks();
      store.alignSelected('center-y');
      const blks = ids.map((id) => store.getState().document.blocks.find((b) => b.id === id)!);
      expect(blks.map((b) => b.y + b.height / 2)).toEqual([260, 260, 260]);
    }
  });

  it('distributes horizontally (distribute-x) and vertically (distribute-y) with equal gaps', () => {
    // distribute-x: span = 620 - 100 = 520, totalWidth = 80 + 120 + 100 = 300, gap = 110
    {
      const { store, ids } = setupThreeBlocks();
      store.alignSelected('distribute-x');
      const [b1, b2, b3] = ids.map(
        (id) => store.getState().document.blocks.find((b) => b.id === id)!
      );
      expect(b1.x).toBe(100);
      expect(b2.x).toBe(290); // 100 + 80 + 110
      expect(b3.x).toBe(520); // 290 + 120 + 110
      expect(b2.x - (b1.x + b1.width)).toBeCloseTo(b3.x - (b2.x + b2.width), 5);
    }

    // distribute-y: span = 420 - 100 = 320, totalHeight = 40 + 60 + 80 = 180, gap = 70
    {
      const { store, ids } = setupThreeBlocks();
      store.alignSelected('distribute-y');
      const [b1, b2, b3] = ids.map(
        (id) => store.getState().document.blocks.find((b) => b.id === id)!
      );
      expect(b1.y).toBe(100);
      expect(b2.y).toBe(210); // 100 + 40 + 70
      expect(b3.y).toBe(340); // 210 + 60 + 70
      expect(b2.y - (b1.y + b1.height)).toBeCloseTo(b3.y - (b2.y + b2.height), 5);
    }
  });

  it('groupSelected creates a group framing selected blocks with padding and lower zIndex', () => {
    const { store, ids } = setupThreeBlocks();
    const minExistingZ = Math.min(...store.getState().document.blocks.map((b) => b.zIndex));

    const group = store.groupSelected();
    expect(group).not.toBeNull();
    if (!group) return;

    // Bounds of 3 blocks: x [100, 620] (w=520), y [100, 420] (h=320)
    // Padding: padX=32, padTop=48, padBottom=32
    expect(group.kind).toBe('group');
    expect(group.x).toBe(100 - 32);
    expect(group.y).toBe(100 - 48);
    expect(group.width).toBe(520 + 64);
    expect(group.height).toBe(320 + 48 + 32);
    expect(group.zIndex).toBeLessThan(minExistingZ);
    expect(store.getState().selection.blockIds).toEqual([group.id]);

    // Nothing selected returns null
    store.clearSelection();
    expect(store.groupSelected()).toBeNull();
    expect(ids).toHaveLength(3);
  });
});

describe('copy, paste, and duplicate', () => {
  it('copies/pastes and duplicates with new IDs, preserved internal edges, excluded external edges, and shifted coordinates', () => {
    const store = createDiagramStore();
    store.newDocument('blank');

    const a = store.addBlock('process', 100, 100, { label: 'A' });
    const b = store.addBlock('service', 340, 100, { label: 'B' });
    const c = store.addBlock('database', 580, 100, { label: 'C' });

    const internalEdge = store.addEdge(a.id, a.ports[1].id, b.id, b.ports[0].id, {
      label: 'A->B',
    })!;
    const externalEdge = store.addEdge(b.id, b.ports[1].id, c.id, c.ports[0].id, {
      label: 'B->C',
    })!;
    expect(internalEdge).toBeTruthy();
    expect(externalEdge).toBeTruthy();

    // Select only A and B -> copy + paste with custom offset
    store.selectBlocks([a.id, b.id]);
    store.copySelected();
    store.pasteClipboard({ x: 40, y: 60 });

    const afterPaste = store.getState();
    expect(afterPaste.document.blocks).toHaveLength(5);
    expect(afterPaste.document.edges).toHaveLength(3);
    expect(afterPaste.selection.blockIds).toHaveLength(2);
    expect(afterPaste.selection.edgeIds).toHaveLength(1);

    const pastedBlocks = afterPaste.document.blocks.filter((blk) =>
      afterPaste.selection.blockIds.includes(blk.id)
    );
    const pastedA = pastedBlocks.find((blk) => blk.label === 'A')!;
    const pastedB = pastedBlocks.find((blk) => blk.label === 'B')!;
    expect(pastedA.id).not.toBe(a.id);
    expect(pastedB.id).not.toBe(b.id);
    expect(pastedA.x).toBe(a.x + 40);
    expect(pastedA.y).toBe(a.y + 60);
    expect(pastedB.x).toBe(b.x + 40);
    expect(pastedB.y).toBe(b.y + 60);

    const pastedEdge = afterPaste.document.edges.find(
      (e) => e.id === afterPaste.selection.edgeIds[0]
    )!;
    expect(pastedEdge.id).not.toBe(internalEdge.id);
    expect(pastedEdge.sourceBlockId).toBe(pastedA.id);
    expect(pastedEdge.targetBlockId).toBe(pastedB.id);
    expect(pastedEdge.label).toBe('A->B');

    // duplicateSelected shifts by default (32, 32) and clones internal edge
    store.duplicateSelected();
    const afterDup = store.getState();
    expect(afterDup.document.blocks).toHaveLength(7);
    expect(afterDup.document.edges).toHaveLength(4);
    const dupBlocks = afterDup.document.blocks.filter((blk) =>
      afterDup.selection.blockIds.includes(blk.id)
    );
    const dupA = dupBlocks.find((blk) => blk.label === 'A')!;
    expect(dupA.id).not.toBe(pastedA.id);
    expect(dupA.x).toBe(pastedA.x + 32);
    expect(dupA.y).toBe(pastedA.y + 32);
  });
});

describe('edge operations', () => {
  it('supports addEdge (rejecting self-port & duplicates), reverseEdge, rewireEdge (rejecting self-port & duplicates), and deleteEdge', () => {
    const store = createDiagramStore();
    store.newDocument('blank');

    const a = store.addBlock('process', 0, 0);
    const b = store.addBlock('process', 240, 0);
    const c = store.addBlock('process', 480, 0);

    // Reject self-port
    expect(store.addEdge(a.id, a.ports[1].id, a.id, a.ports[1].id)).toBeNull();

    // Valid edge
    const e1 = store.addEdge(a.id, a.ports[1].id, b.id, b.ports[0].id, { bendOffset: 24 });
    expect(e1).not.toBeNull();
    if (!e1) return;

    // Reject exact duplicate
    expect(store.addEdge(a.id, a.ports[1].id, b.id, b.ports[0].id)).toBeNull();

    // reverseEdge swaps source and target
    store.reverseEdge(e1.id);
    let currentE1 = store.getState().document.edges.find((e) => e.id === e1.id)!;
    expect(currentE1.sourceBlockId).toBe(b.id);
    expect(currentE1.sourcePortId).toBe(b.ports[0].id);
    expect(currentE1.targetBlockId).toBe(a.id);
    expect(currentE1.targetPortId).toBe(a.ports[1].id);

    // Reverse back to a -> b
    store.reverseEdge(e1.id);

    // Add second edge a -> c
    const e2 = store.addEdge(a.id, a.ports[1].id, c.id, c.ports[0].id)!;
    expect(e2).not.toBeNull();

    // rewireEdge rejects self-port
    store.rewireEdge(e1.id, 'target', a.id, a.ports[1].id);
    currentE1 = store.getState().document.edges.find((e) => e.id === e1.id)!;
    expect(currentE1.targetBlockId).toBe(b.id);

    // rewireEdge rejects duplicate of e2
    store.rewireEdge(e1.id, 'target', c.id, c.ports[0].id);
    currentE1 = store.getState().document.edges.find((e) => e.id === e1.id)!;
    expect(currentE1.targetBlockId).toBe(b.id);

    // Valid rewireEdge updates target and resets bendOffset
    store.rewireEdge(e1.id, 'target', c.id, c.ports[2].id);
    currentE1 = store.getState().document.edges.find((e) => e.id === e1.id)!;
    expect(currentE1.targetBlockId).toBe(c.id);
    expect(currentE1.targetPortId).toBe(c.ports[2].id);
    expect(currentE1.bendOffset).toBeUndefined();

    // deleteEdge removes edge and prunes selection
    store.selectEdges([e1.id]);
    store.deleteEdge(e1.id);
    expect(store.getState().document.edges.some((e) => e.id === e1.id)).toBe(false);
    expect(store.getState().selection.edgeIds).toEqual([]);
  });
});

describe('connection draft and quick-add flow', () => {
  it('completes connection draft in create, rewire-source, and rewire-target modes and increments lastSnapEventId', () => {
    const store = createDiagramStore();
    store.newDocument('blank');

    const a = store.addBlock('process', 0, 100);
    const b = store.addBlock('service', 300, 100);
    const c = store.addBlock('database', 600, 100);

    const bLeftAnchor = getPortAnchor(b, b.ports[0]);
    const snapToB: MagneticSnapResult = {
      blockId: b.id,
      portId: b.ports[0].id,
      side: bLeftAnchor.side,
      point: bLeftAnchor.point,
      normal: bLeftAnchor.normal,
      distance: 2,
      snappedToBlockBody: false,
    };

    const snapId0 = store.getState().lastSnapEventId;
    store.startConnectionDraft({
      mode: 'create',
      sourceBlockId: a.id,
      sourcePortId: a.ports[1].id,
      cursorWorld: bLeftAnchor.point,
      snappedTarget: snapToB,
    });

    const createRes = store.completeConnectionDraft({ x: 300, y: 140 });
    expect(createRes).toEqual({ connected: true, openedQuickAdd: false });
    expect(store.getState().connectionDraft).toBeNull();
    expect(store.getState().document.edges).toHaveLength(1);
    const createdEdgeId = store.getState().document.edges[0].id;
    expect(store.getState().selection.edgeIds).toEqual([createdEdgeId]);
    expect(store.getState().lastSnapEventId).toBe(snapId0 + 1);

    // rewire-target mode -> rewire edge target to c_left
    const cLeftAnchor = getPortAnchor(c, c.ports[0]);
    const snapToC: MagneticSnapResult = {
      blockId: c.id,
      portId: c.ports[0].id,
      side: cLeftAnchor.side,
      point: cLeftAnchor.point,
      normal: cLeftAnchor.normal,
      distance: 1,
      snappedToBlockBody: false,
    };
    const snapId1 = store.getState().lastSnapEventId;
    store.startConnectionDraft({
      mode: 'rewire-target',
      rewiringEdgeId: createdEdgeId,
      sourceBlockId: a.id,
      sourcePortId: a.ports[1].id,
      cursorWorld: cLeftAnchor.point,
      snappedTarget: snapToC,
    });
    const rewireTargetRes = store.completeConnectionDraft();
    expect(rewireTargetRes).toEqual({ connected: true, openedQuickAdd: false });
    expect(store.getState().document.edges[0].targetBlockId).toBe(c.id);
    expect(store.getState().document.edges[0].targetPortId).toBe(c.ports[0].id);
    expect(store.getState().lastSnapEventId).toBe(snapId1 + 1);

    // rewire-source mode -> rewire edge source to b_right
    const bRightAnchor = getPortAnchor(b, b.ports[1]);
    const snapToBRight: MagneticSnapResult = {
      blockId: b.id,
      portId: b.ports[1].id,
      side: bRightAnchor.side,
      point: bRightAnchor.point,
      normal: bRightAnchor.normal,
      distance: 1,
      snappedToBlockBody: false,
    };
    const snapId2 = store.getState().lastSnapEventId;
    store.startConnectionDraft({
      mode: 'rewire-source',
      rewiringEdgeId: createdEdgeId,
      sourceBlockId: c.id,
      sourcePortId: c.ports[0].id,
      cursorWorld: bRightAnchor.point,
      snappedTarget: snapToBRight,
    });
    const rewireSourceRes = store.completeConnectionDraft();
    expect(rewireSourceRes).toEqual({ connected: true, openedQuickAdd: false });
    expect(store.getState().document.edges[0].sourceBlockId).toBe(b.id);
    expect(store.getState().document.edges[0].sourcePortId).toBe(b.ports[1].id);
    expect(store.getState().lastSnapEventId).toBe(snapId2 + 1);
  });

  it('cancels short drags (<= 24px), opens quickAddPrompt on drags > 24px, and completes quick-add in a single undoable transaction', () => {
    const store = createDiagramStore();
    store.newDocument('blank');

    const src = store.addBlock('process', 100, 100);
    const rightPort = src.ports.find((p) => p.side === 'right')!;
    const anchor = getPortAnchor(src, rightPort);

    // Short drag (<= 24px) cancels cleanly without opening quickAddPrompt
    store.startConnectionDraft({
      mode: 'create',
      sourceBlockId: src.id,
      sourcePortId: rightPort.id,
      cursorWorld: { x: anchor.point.x + 15, y: anchor.point.y + 5 },
      snappedTarget: null,
    });
    const shortRes = store.completeConnectionDraft({ x: 300, y: 150 });
    expect(shortRes).toEqual({ connected: false, openedQuickAdd: false });
    expect(store.getState().connectionDraft).toBeNull();
    expect(store.getState().quickAddPrompt).toBeNull();

    // Long drag (> 24px) with screenPoint opens quickAddPrompt
    const dropWorld = { x: anchor.point.x + 220, y: anchor.point.y };
    const dropScreen = { x: 520, y: 240 };
    store.startConnectionDraft({
      mode: 'create',
      sourceBlockId: src.id,
      sourcePortId: rightPort.id,
      cursorWorld: dropWorld,
      snappedTarget: null,
    });
    const longRes = store.completeConnectionDraft(dropScreen);
    expect(longRes).toEqual({ connected: false, openedQuickAdd: true });
    expect(store.getState().connectionDraft).toBeNull();
    expect(store.getState().quickAddPrompt).toEqual({
      worldPoint: dropWorld,
      screenPoint: dropScreen,
      fromBlockId: src.id,
      fromPortId: rightPort.id,
    });

    // completeQuickAdd creates block centered near worldPoint, connects optimal facing port (left),
    // increments lastSnapEventId, closes prompt, and undoing ONCE removes BOTH block and edge!
    const snapBefore = store.getState().lastSnapEventId;
    const undoBefore = store.getState().undoCount;

    const added = store.completeQuickAdd('service');
    expect(added).not.toBeNull();
    if (!added) return;

    const stateAfterAdd = store.getState();
    expect(stateAfterAdd.quickAddPrompt).toBeNull();
    expect(stateAfterAdd.lastSnapEventId).toBe(snapBefore + 1);
    expect(stateAfterAdd.undoCount).toBe(undoBefore + 1);
    expect(stateAfterAdd.document.blocks).toHaveLength(2);
    expect(stateAfterAdd.document.edges).toHaveLength(1);

    // Centered near worldPoint (within one gridSize = 20px due to snapToGrid)
    const blockCenterX = added.x + added.width / 2;
    const blockCenterY = added.y + added.height / 2;
    expect(Math.abs(blockCenterX - dropWorld.x)).toBeLessThanOrEqual(20);
    expect(Math.abs(blockCenterY - dropWorld.y)).toBeLessThanOrEqual(20);

    // Connected to optimal facing port (left side of the new block to the right of source)
    const edge = stateAfterAdd.document.edges[0];
    expect(edge.sourceBlockId).toBe(src.id);
    expect(edge.sourcePortId).toBe(rightPort.id);
    expect(edge.targetBlockId).toBe(added.id);
    const connectedPort = added.ports.find((p) => p.id === edge.targetPortId)!;
    expect(connectedPort.side).toBe('left');

    // Single undo removes BOTH the newly created block and the newly created edge
    store.undo();
    expect(store.getState().document.blocks.map((b) => b.id)).toEqual([src.id]);
    expect(store.getState().document.edges).toHaveLength(0);
  });
});

describe('document management', () => {
  it('supports newDocument(control-loop), newDocument(blank), loadDocumentById, deleteDocumentById, and importDocument', () => {
    const store = createDiagramStore();
    const initialId = store.getState().document.id;

    // newDocument('control-loop')
    store.newDocument('control-loop');
    const controlId = store.getState().document.id;
    expect(controlId).not.toBe(initialId);
    expect(store.getState().document.name).toBe('PID Control Feedback Loop');
    expect(store.getState().document.blocks.length).toBeGreaterThan(0);
    expect(store.getState().canUndo).toBe(false);

    // newDocument('blank')
    store.newDocument('blank');
    const blankId = store.getState().document.id;
    expect(store.getState().document.name).toBe('Untitled Diagram');
    expect(store.getState().document.blocks).toHaveLength(0);
    expect(store.getState().document.edges).toHaveLength(0);
    expect(store.getState().documents).toHaveLength(3);

    // loadDocumentById
    store.loadDocumentById(controlId);
    expect(store.getState().document.id).toBe(controlId);
    expect(store.getState().document.name).toBe('PID Control Feedback Loop');

    // importDocument
    const importedDoc: DiagramDocument = {
      schemaVersion: 1,
      id: 'doc_imported_custom',
      name: 'Imported Schematic',
      updatedAt: 1700000000000,
      blocks: [
        {
          id: 'imp_b1',
          kind: 'process',
          x: 60,
          y: 60,
          width: 160,
          height: 80,
          label: 'Imported Node',
          accentColor: '#2563eb',
          borderStyle: 'solid',
          ports: [{ id: 'imp_p1', side: 'right', offset: 0.5 }],
          zIndex: 1,
        },
      ],
      edges: [],
      settings: createDefaultSettings(),
    };
    store.importDocument(importedDoc);
    expect(store.getState().document.id).toBe('doc_imported_custom');
    expect(store.getState().document.name).toBe('Imported Schematic');
    expect(store.getState().document.blocks).toHaveLength(1);
    expect(store.getState().documents).toHaveLength(4);

    // deleteDocumentById on inactive document keeps active document
    store.deleteDocumentById(blankId);
    expect(store.getState().document.id).toBe('doc_imported_custom');
    expect(store.getState().documents.some((d) => d.id === blankId)).toBe(false);

    // deleteDocumentById on active document switches to another stored document
    store.deleteDocumentById('doc_imported_custom');
    expect(store.getState().document.id).not.toBe('doc_imported_custom');
    expect(store.getState().documents).toHaveLength(2);

    // Deleting all remaining documents creates a fresh blank document
    for (const meta of store.getState().documents.slice()) {
      store.deleteDocumentById(meta.id);
    }
    expect(store.getState().documents).toHaveLength(1);
    expect(store.getState().document.name).toBe('Untitled Diagram');
    expect(store.getState().document.blocks).toHaveLength(0);
  });
});
