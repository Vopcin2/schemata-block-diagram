import { describe, expect, it } from 'vitest';
import {
  BLOCK_PALETTE,
  DIAGRAM_TEMPLATES,
  createBlockFromKind,
  createDefaultSettings,
  exportToMermaid,
  exportToPngDataUrl,
  exportToSvg,
  parseDocument,
  serializeDocument,
} from '../index';
import type { DiagramDocument } from '../../types/diagram';

describe('io (JSON, SVG, Mermaid, PNG)', () => {
  it('round-trips a diagram document cleanly via serializeDocument and parseDocument', () => {
    const doc = DIAGRAM_TEMPLATES[0].createDocument();
    const json = serializeDocument(doc);
    const parsed = parseDocument(json);

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.document.id).toBe(doc.id);
      expect(parsed.document.name).toBe(doc.name);
      expect(parsed.document.blocks).toHaveLength(doc.blocks.length);
      expect(parsed.document.edges).toHaveLength(doc.edges.length);
      expect(parsed.document.settings.gridSize).toBe(doc.settings.gridSize);
    }
  });

  it('rejects malformed JSON and invalid document schemas without throwing', () => {
    expect(parseDocument('{not valid json').ok).toBe(false);
    expect(parseDocument('null').ok).toBe(false);
    expect(parseDocument(JSON.stringify({ schemaVersion: 2 })).ok).toBe(false);
    expect(
      parseDocument(
        JSON.stringify({
          schemaVersion: 1,
          id: 'd1',
          name: 'Bad Block',
          blocks: [{ id: 'b1', kind: 'unknown_kind', x: 0, y: 0, width: 100, height: 50, label: 'X', ports: [] }],
          edges: [],
        })
      ).ok
    ).toBe(false);
  });

  it('clamps out-of-range port offsets and merges missing settings defaults', () => {
    const raw = {
      schemaVersion: 1,
      id: 'doc_clamp',
      name: 'Clamp Test',
      updatedAt: 12345,
      blocks: [
        {
          id: 'b1',
          kind: 'process',
          x: 0,
          y: 0,
          width: 120,
          height: 60,
          label: 'A',
          accentColor: '#2563eb',
          borderStyle: 'solid',
          zIndex: 1,
          ports: [
            { id: 'p1', side: 'left', offset: -2 },
            { id: 'p2', side: 'right', offset: 9 },
          ],
        },
      ],
      edges: [],
      settings: { theme: 'dark' },
    };

    const result = parseDocument(JSON.stringify(raw));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.blocks[0].ports[0].offset).toBeGreaterThanOrEqual(0.05);
      expect(result.document.blocks[0].ports[1].offset).toBeLessThanOrEqual(0.95);
      expect(result.document.settings.theme).toBe('dark');
      expect(result.document.settings.gridSize).toBe(createDefaultSettings().gridSize);
    }
  });

  it('exports standalone SVG for all 12 block kinds, XML-escaped labels, markers, and both themes', () => {
    const blocks = BLOCK_PALETTE.map((item, idx) => {
      const b = createBlockFromKind(item.kind, (idx % 4) * 240, Math.floor(idx / 4) * 160, idx + 1);
      b.label = `${item.name} <A & B>`;
      return b;
    });

    const doc: DiagramDocument = {
      schemaVersion: 1,
      id: 'svg_test',
      name: 'All Shapes',
      updatedAt: Date.now(),
      blocks,
      edges: [
        {
          id: 'e1',
          sourceBlockId: blocks[0].id,
          sourcePortId: blocks[0].ports[1].id,
          targetBlockId: blocks[1].id,
          targetPortId: blocks[1].ports[0].id,
          label: 'Sync <1>',
          routing: 'orthogonal',
          lineStyle: 'dashed',
          color: '#e11d48',
          strokeWidth: 2,
          startMarker: 'circle',
          endMarker: 'arrow',
        },
      ],
      settings: { ...createDefaultSettings(), theme: 'light' },
    };

    const lightSvg = exportToSvg(doc);
    expect(lightSvg).toContain('<svg');
    expect(lightSvg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(lightSvg).toContain('<marker');
    expect(lightSvg).toContain('&lt;A &amp; B&gt;');
    expect(lightSvg).toContain('Sync &lt;1&gt;');
    expect(lightSvg).toContain('stroke-dasharray');
    expect(lightSvg).toContain('#e11d48');

    const darkSvg = exportToSvg({
      ...doc,
      settings: { ...doc.settings, theme: 'dark' },
    });
    expect(darkSvg).not.toBe(lightSvg);

    const emptySvg = exportToSvg(DIAGRAM_TEMPLATES.find((t) => t.id === 'blank')!.createDocument());
    expect(emptySvg).toContain('800');
    expect(emptySvg).toContain('600');
  });

  it('exports valid Mermaid flowchart LR syntax with subgraphs and edge styles', () => {
    const doc = DIAGRAM_TEMPLATES[0].createDocument();
    const mermaid = exportToMermaid(doc);

    expect(mermaid.startsWith('flowchart LR')).toBe(true);
    expect(mermaid).toContain('subgraph ');
    expect(mermaid).toContain('Core Platform Cluster');
    expect(mermaid).toContain('Web Client');
    expect(mermaid).toContain('API Gateway');
    expect(mermaid).toContain('HTTPS');
    expect(mermaid).toContain('-.'); // dashed Claims edge
  });

  it('rejects exportToPngDataUrl cleanly in Node environment', async () => {
    const doc = DIAGRAM_TEMPLATES[0].createDocument();
    await expect(exportToPngDataUrl(doc, 2)).rejects.toThrow(/browser/i);
  });
});
