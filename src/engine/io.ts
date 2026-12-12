import type {
  BlockKind,
  BlockNode,
  BorderStyle,
  CanvasSettings,
  ConnectionEdge,
  DiagramDocument,
  GridStyle,
  LineStyle,
  MarkerType,
  Port,
  PortKind,
  PortSide,
  RoutedEdge,
  RoutingMode,
  ThemeMode,
} from '../types/diagram';
import { clamp, pointInRect } from './geometry';
import { routeEdge } from './router';
import { createDefaultSettings } from './templates';

// ---------------------------------------------------------------------------
// Validation constants & type guards
// ---------------------------------------------------------------------------

const VALID_BLOCK_KINDS: ReadonlySet<string> = new Set<BlockKind>([
  'process',
  'system',
  'io',
  'decision',
  'database',
  'queue',
  'terminal',
  'service',
  'cloud',
  'junction',
  'group',
  'note',
]);

const VALID_PORT_SIDES: ReadonlySet<string> = new Set<PortSide>([
  'top',
  'right',
  'bottom',
  'left',
]);

const VALID_PORT_KINDS: ReadonlySet<string> = new Set<PortKind>([
  'in',
  'out',
  'bidirectional',
]);

const VALID_BORDER_STYLES: ReadonlySet<string> = new Set<BorderStyle>([
  'solid',
  'dashed',
  'dotted',
]);

const VALID_ROUTING_MODES: ReadonlySet<string> = new Set<RoutingMode>([
  'orthogonal',
  'bezier',
  'straight',
]);

const VALID_LINE_STYLES: ReadonlySet<string> = new Set<LineStyle>([
  'solid',
  'dashed',
  'dotted',
]);

const VALID_MARKER_TYPES: ReadonlySet<string> = new Set<MarkerType>([
  'arrow',
  'open-arrow',
  'diamond',
  'circle',
  'none',
]);

const VALID_GRID_STYLES: ReadonlySet<string> = new Set<GridStyle>([
  'dots',
  'grid',
  'none',
]);

const VALID_THEME_MODES: ReadonlySet<string> = new Set<ThemeMode>([
  'light',
  'dark',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isBlockKind(value: unknown): value is BlockKind {
  return typeof value === 'string' && VALID_BLOCK_KINDS.has(value);
}

function isPortSide(value: unknown): value is PortSide {
  return typeof value === 'string' && VALID_PORT_SIDES.has(value);
}

function isPortKind(value: unknown): value is PortKind {
  return typeof value === 'string' && VALID_PORT_KINDS.has(value);
}

function isBorderStyle(value: unknown): value is BorderStyle {
  return typeof value === 'string' && VALID_BORDER_STYLES.has(value);
}

function isRoutingMode(value: unknown): value is RoutingMode {
  return typeof value === 'string' && VALID_ROUTING_MODES.has(value);
}

function isLineStyle(value: unknown): value is LineStyle {
  return typeof value === 'string' && VALID_LINE_STYLES.has(value);
}

function isMarkerType(value: unknown): value is MarkerType {
  return typeof value === 'string' && VALID_MARKER_TYPES.has(value);
}

function isGridStyle(value: unknown): value is GridStyle {
  return typeof value === 'string' && VALID_GRID_STYLES.has(value);
}

function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && VALID_THEME_MODES.has(value);
}

// ---------------------------------------------------------------------------
// 1. JSON Serialization & Parsing
// ---------------------------------------------------------------------------

export function serializeDocument(doc: DiagramDocument): string {
  return JSON.stringify(doc, null, 2);
}

function parsePort(
  raw: unknown,
  blockIndex: number,
  portIndex: number
): { ok: true; port: Port } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return {
      ok: false,
      error: `Block[${blockIndex}].ports[${portIndex}] must be an object.`,
    };
  }

  if (!isNonEmptyString(raw.id)) {
    return {
      ok: false,
      error: `Block[${blockIndex}].ports[${portIndex}] must have a non-empty string id.`,
    };
  }

  if (!isPortSide(raw.side)) {
    return {
      ok: false,
      error: `Block[${blockIndex}].ports[${portIndex}] has invalid side "${String(raw.side)}".`,
    };
  }

  if (!isFiniteNumber(raw.offset)) {
    return {
      ok: false,
      error: `Block[${blockIndex}].ports[${portIndex}] must have a finite numeric offset.`,
    };
  }

  if (raw.label !== undefined && typeof raw.label !== 'string') {
    return {
      ok: false,
      error: `Block[${blockIndex}].ports[${portIndex}].label must be a string if provided.`,
    };
  }

  if (raw.kind !== undefined && !isPortKind(raw.kind)) {
    return {
      ok: false,
      error: `Block[${blockIndex}].ports[${portIndex}] has invalid kind "${String(raw.kind)}".`,
    };
  }

  const port: Port = {
    id: raw.id,
    side: raw.side,
    offset: clamp(raw.offset, 0.05, 0.95),
  };

  if (raw.label !== undefined) {
    port.label = raw.label;
  }
  if (raw.kind !== undefined) {
    port.kind = raw.kind;
  }

  return { ok: true, port };
}

function parseBlock(
  raw: unknown,
  index: number
): { ok: true; block: BlockNode } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: `Block at index ${index} must be an object.` };
  }

  if (!isNonEmptyString(raw.id)) {
    return {
      ok: false,
      error: `Block at index ${index} must have a non-empty string id.`,
    };
  }

  if (!isBlockKind(raw.kind)) {
    return {
      ok: false,
      error: `Block "${raw.id}" has invalid kind "${String(raw.kind)}".`,
    };
  }

  if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) {
    return {
      ok: false,
      error: `Block "${raw.id}" must have finite numeric x and y coordinates.`,
    };
  }

  if (
    !isFiniteNumber(raw.width) ||
    !isFiniteNumber(raw.height) ||
    raw.width <= 0 ||
    raw.height <= 0
  ) {
    return {
      ok: false,
      error: `Block "${raw.id}" must have positive finite width and height.`,
    };
  }

  if (typeof raw.label !== 'string') {
    return {
      ok: false,
      error: `Block "${raw.id}" must have a string label.`,
    };
  }

  if (raw.subtitle !== undefined && typeof raw.subtitle !== 'string') {
    return {
      ok: false,
      error: `Block "${raw.id}" subtitle must be a string if provided.`,
    };
  }

  if (raw.fillColor !== undefined && typeof raw.fillColor !== 'string') {
    return {
      ok: false,
      error: `Block "${raw.id}" fillColor must be a string if provided.`,
    };
  }

  if (raw.locked !== undefined && typeof raw.locked !== 'boolean') {
    return {
      ok: false,
      error: `Block "${raw.id}" locked must be a boolean if provided.`,
    };
  }

  if (!Array.isArray(raw.ports)) {
    return {
      ok: false,
      error: `Block "${raw.id}" must have a ports array.`,
    };
  }

  const ports: Port[] = [];
  for (let i = 0; i < raw.ports.length; i++) {
    const parsedPort = parsePort(raw.ports[i], index, i);
    if (!parsedPort.ok) {
      return parsedPort;
    }
    ports.push(parsedPort.port);
  }

  const accentColor = isNonEmptyString(raw.accentColor)
    ? raw.accentColor
    : '#2563eb';
  const borderStyle: BorderStyle = isBorderStyle(raw.borderStyle)
    ? raw.borderStyle
    : raw.kind === 'group'
      ? 'dashed'
      : 'solid';
  const zIndex = isFiniteNumber(raw.zIndex) ? raw.zIndex : index;

  const block: BlockNode = {
    id: raw.id,
    kind: raw.kind,
    x: raw.x,
    y: raw.y,
    width: raw.width,
    height: raw.height,
    label: raw.label,
    accentColor,
    borderStyle,
    ports,
    zIndex,
  };

  if (raw.subtitle !== undefined) {
    block.subtitle = raw.subtitle;
  }
  if (raw.fillColor !== undefined) {
    block.fillColor = raw.fillColor;
  }
  if (raw.locked !== undefined) {
    block.locked = raw.locked;
  }

  return { ok: true, block };
}

function parseEdge(
  raw: unknown,
  index: number
): { ok: true; edge: ConnectionEdge } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: `Edge at index ${index} must be an object.` };
  }

  if (!isNonEmptyString(raw.id)) {
    return {
      ok: false,
      error: `Edge at index ${index} must have a non-empty string id.`,
    };
  }

  if (!isNonEmptyString(raw.sourceBlockId)) {
    return {
      ok: false,
      error: `Edge "${raw.id}" must have a non-empty string sourceBlockId.`,
    };
  }

  if (!isNonEmptyString(raw.sourcePortId)) {
    return {
      ok: false,
      error: `Edge "${raw.id}" must have a non-empty string sourcePortId.`,
    };
  }

  if (!isNonEmptyString(raw.targetBlockId)) {
    return {
      ok: false,
      error: `Edge "${raw.id}" must have a non-empty string targetBlockId.`,
    };
  }

  if (!isNonEmptyString(raw.targetPortId)) {
    return {
      ok: false,
      error: `Edge "${raw.id}" must have a non-empty string targetPortId.`,
    };
  }

  if (!isRoutingMode(raw.routing)) {
    return {
      ok: false,
      error: `Edge "${raw.id}" has invalid routing "${String(raw.routing)}".`,
    };
  }

  if (!isLineStyle(raw.lineStyle)) {
    return {
      ok: false,
      error: `Edge "${raw.id}" has invalid lineStyle "${String(raw.lineStyle)}".`,
    };
  }

  if (!isMarkerType(raw.startMarker)) {
    return {
      ok: false,
      error: `Edge "${raw.id}" has invalid startMarker "${String(raw.startMarker)}".`,
    };
  }

  if (!isMarkerType(raw.endMarker)) {
    return {
      ok: false,
      error: `Edge "${raw.id}" has invalid endMarker "${String(raw.endMarker)}".`,
    };
  }

  if (!isFiniteNumber(raw.strokeWidth) || raw.strokeWidth <= 0) {
    return {
      ok: false,
      error: `Edge "${raw.id}" must have a positive finite strokeWidth.`,
    };
  }

  if (raw.label !== undefined && typeof raw.label !== 'string') {
    return {
      ok: false,
      error: `Edge "${raw.id}" label must be a string if provided.`,
    };
  }

  if (raw.color !== undefined && typeof raw.color !== 'string') {
    return {
      ok: false,
      error: `Edge "${raw.id}" color must be a string if provided.`,
    };
  }

  if (raw.animated !== undefined && typeof raw.animated !== 'boolean') {
    return {
      ok: false,
      error: `Edge "${raw.id}" animated must be a boolean if provided.`,
    };
  }

  if (raw.bendOffset !== undefined && !isFiniteNumber(raw.bendOffset)) {
    return {
      ok: false,
      error: `Edge "${raw.id}" bendOffset must be a finite number if provided.`,
    };
  }

  const edge: ConnectionEdge = {
    id: raw.id,
    sourceBlockId: raw.sourceBlockId,
    sourcePortId: raw.sourcePortId,
    targetBlockId: raw.targetBlockId,
    targetPortId: raw.targetPortId,
    routing: raw.routing,
    lineStyle: raw.lineStyle,
    strokeWidth: raw.strokeWidth,
    startMarker: raw.startMarker,
    endMarker: raw.endMarker,
  };

  if (raw.label !== undefined) {
    edge.label = raw.label;
  }
  if (raw.color !== undefined) {
    edge.color = raw.color;
  }
  if (raw.animated !== undefined) {
    edge.animated = raw.animated;
  }
  if (raw.bendOffset !== undefined) {
    edge.bendOffset = raw.bendOffset;
  }

  return { ok: true, edge };
}

function mergeSettings(raw: unknown): CanvasSettings {
  const defaults = createDefaultSettings();
  if (!isRecord(raw)) {
    return defaults;
  }

  return {
    gridSize:
      isFiniteNumber(raw.gridSize) && raw.gridSize > 0
        ? raw.gridSize
        : defaults.gridSize,
    snapToGrid:
      typeof raw.snapToGrid === 'boolean'
        ? raw.snapToGrid
        : defaults.snapToGrid,
    smartGuides:
      typeof raw.smartGuides === 'boolean'
        ? raw.smartGuides
        : defaults.smartGuides,
    gridStyle: isGridStyle(raw.gridStyle) ? raw.gridStyle : defaults.gridStyle,
    defaultRouting: isRoutingMode(raw.defaultRouting)
      ? raw.defaultRouting
      : defaults.defaultRouting,
    showCrossingHalos:
      typeof raw.showCrossingHalos === 'boolean'
        ? raw.showCrossingHalos
        : defaults.showCrossingHalos,
    soundEffects:
      typeof raw.soundEffects === 'boolean'
        ? raw.soundEffects
        : defaults.soundEffects,
    theme: isThemeMode(raw.theme) ? raw.theme : defaults.theme,
  };
}

export function parseDocument(
  json: string
): { ok: true; document: DiagramDocument } | { ok: false; error: string } {
  if (typeof json !== 'string') {
    return { ok: false, error: 'Document input must be a JSON string.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON syntax';
    return { ok: false, error: `Failed to parse JSON: ${message}` };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Document root must be a JSON object.' };
  }

  if (parsed.schemaVersion !== 1) {
    return {
      ok: false,
      error: `Unsupported schemaVersion "${String(parsed.schemaVersion)}". Expected 1.`,
    };
  }

  if (!isNonEmptyString(parsed.id)) {
    return { ok: false, error: 'Document must have a non-empty string id.' };
  }

  if (typeof parsed.name !== 'string') {
    return { ok: false, error: 'Document must have a string name.' };
  }

  if (!Array.isArray(parsed.blocks)) {
    return { ok: false, error: 'Document must have a blocks array.' };
  }

  if (!Array.isArray(parsed.edges)) {
    return { ok: false, error: 'Document must have an edges array.' };
  }

  const blocks: BlockNode[] = [];
  for (let i = 0; i < parsed.blocks.length; i++) {
    const res = parseBlock(parsed.blocks[i], i);
    if (!res.ok) {
      return res;
    }
    blocks.push(res.block);
  }

  const edges: ConnectionEdge[] = [];
  for (let i = 0; i < parsed.edges.length; i++) {
    const res = parseEdge(parsed.edges[i], i);
    if (!res.ok) {
      return res;
    }
    edges.push(res.edge);
  }

  const updatedAt = isFiniteNumber(parsed.updatedAt)
    ? parsed.updatedAt
    : Date.now();

  const document: DiagramDocument = {
    schemaVersion: 1,
    id: parsed.id,
    name: parsed.name,
    updatedAt,
    blocks,
    edges,
    settings: mergeSettings(parsed.settings),
  };

  return { ok: true, document };
}

// ---------------------------------------------------------------------------
// 2. Standalone SVG Export
// ---------------------------------------------------------------------------

interface SvgThemePalette {
  canvasBg: string;
  blockFill: string;
  blockBorder: string;
  textPrimary: string;
  textSecondary: string;
  defaultEdgeColor: string;
  groupFill: string;
  groupFillOpacity: string;
  groupBadgeBg: string;
  noteFill: string;
  noteFoldFill: string;
  noteBorder: string;
  labelPillFill: string;
  labelPillBorder: string;
  labelPillText: string;
  shadowOpacity: string;
}

const LIGHT_SVG_THEME: SvgThemePalette = {
  canvasBg: '#f8fafc',
  blockFill: '#ffffff',
  blockBorder: '#cbd5e1',
  textPrimary: '#0f172a',
  textSecondary: '#475569',
  defaultEdgeColor: '#475569',
  groupFill: '#f1f5f9',
  groupFillOpacity: '0.72',
  groupBadgeBg: '#ffffff',
  noteFill: '#fffbeb',
  noteFoldFill: '#fde68a',
  noteBorder: '#d97706',
  labelPillFill: '#ffffff',
  labelPillBorder: '#cbd5e1',
  labelPillText: '#1e293b',
  shadowOpacity: '0.08',
};

const DARK_SVG_THEME: SvgThemePalette = {
  canvasBg: '#0f172a',
  blockFill: '#1e293b',
  blockBorder: '#334155',
  textPrimary: '#f8fafc',
  textSecondary: '#94a3b8',
  defaultEdgeColor: '#94a3b8',
  groupFill: '#1e293b',
  groupFillOpacity: '0.48',
  groupBadgeBg: '#0f172a',
  noteFill: '#422006',
  noteFoldFill: '#713f12',
  noteBorder: '#d97706',
  labelPillFill: '#0f172a',
  labelPillBorder: '#334155',
  labelPillText: '#e2e8f0',
  shadowOpacity: '0.32',
};

const SVG_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

function dashArrayForStyle(style: BorderStyle | LineStyle): string {
  switch (style) {
    case 'dashed':
      return '7 5';
    case 'dotted':
      return '2 4';
    case 'solid':
      return '';
  }
}

function renderMarkerDefs(colorToKey: Map<string, string>): string {
  const parts: string[] = [];

  for (const [color, key] of colorToKey.entries()) {
    const safeColor = escapeXml(color);

    parts.push(
      `    <marker id="marker-arrow-${key}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse">`,
      `      <path d="M 1 1.5 L 9.5 5 L 1 8.5 L 3 5 Z" fill="${safeColor}" />`,
      `    </marker>`,
      `    <marker id="marker-open-arrow-${key}" viewBox="0 0 10 10" refX="8.8" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse">`,
      `      <path d="M 1.5 1.5 L 9 5 L 1.5 8.5" fill="none" stroke="${safeColor}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />`,
      `    </marker>`,
      `    <marker id="marker-diamond-${key}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse">`,
      `      <path d="M 1 5 L 5 1.5 L 9 5 L 5 8.5 Z" fill="${safeColor}" />`,
      `    </marker>`,
      `    <marker id="marker-circle-${key}" viewBox="0 0 10 10" refX="7.8" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse">`,
      `      <circle cx="5" cy="5" r="3" fill="${safeColor}" />`,
      `    </marker>`
    );
  }

  return parts.join('\n');
}

function renderCenteredLabelBlock(
  cx: number,
  cy: number,
  label: string,
  subtitle: string | undefined,
  theme: SvgThemePalette,
  maxWidth: number
): string {
  const safeLabel = escapeXml(label);
  const hasSubtitle = subtitle !== undefined && subtitle.trim().length > 0;
  const lines: string[] = [];

  if (hasSubtitle) {
    const safeSub = escapeXml(truncateText(subtitle, maxWidth, 6.2));
    lines.push(
      `      <text x="${fmt(cx)}" y="${fmt(cy - 8)}" text-anchor="middle" dominant-baseline="central" font-family="${SVG_FONT_FAMILY}" font-size="13" font-weight="600" fill="${theme.textPrimary}">${safeLabel}</text>`,
      `      <text x="${fmt(cx)}" y="${fmt(cy + 10)}" text-anchor="middle" dominant-baseline="central" font-family="${SVG_FONT_FAMILY}" font-size="10.5" font-weight="400" fill="${theme.textSecondary}">${safeSub}</text>`
    );
  } else {
    lines.push(
      `      <text x="${fmt(cx)}" y="${fmt(cy)}" text-anchor="middle" dominant-baseline="central" font-family="${SVG_FONT_FAMILY}" font-size="13" font-weight="600" fill="${theme.textPrimary}">${safeLabel}</text>`
    );
  }

  return lines.join('\n');
}

function truncateText(text: string, maxWidth: number, charWidth: number): string {
  const maxChars = Math.max(8, Math.floor(maxWidth / charWidth));
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

function renderBlockSvg(block: BlockNode, theme: SvgThemePalette): string {
  const { x, y, width: w, height: h, kind, label, subtitle } = block;
  const accent = escapeXml(block.accentColor || '#2563eb');
  const fill = escapeXml(block.fillColor || theme.blockFill);
  const dash = dashArrayForStyle(block.borderStyle);
  const dashAttr = dash ? ` stroke-dasharray="${dash}"` : '';
  const cx = x + w / 2;
  const cy = y + h / 2;

  const lines: string[] = [];
  const filterAttr = kind === 'group' ? '' : ' filter="url(#block-shadow)"';
  lines.push(
    `    <g data-block-id="${escapeXml(block.id)}" data-block-kind="${kind}"${filterAttr}>`
  );

  switch (kind) {
    case 'process': {
      lines.push(
        `      <rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="8" ry="8" fill="${fill}" stroke="${theme.blockBorder}" stroke-width="1.5"${dashAttr} />`,
        `      <rect x="${fmt(x + 4)}" y="${fmt(y + 8)}" width="4" height="${fmt(Math.max(8, h - 16))}" rx="2" fill="${accent}" />`,
        renderCenteredLabelBlock(cx + 3, cy, label, subtitle, theme, w - 24)
      );
      break;
    }

    case 'service': {
      lines.push(
        `      <rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="8" ry="8" fill="${fill}" stroke="${theme.blockBorder}" stroke-width="1.5"${dashAttr} />`,
        `      <rect x="${fmt(x + 8)}" y="${fmt(y + 4)}" width="${fmt(Math.max(12, w - 16))}" height="4" rx="2" fill="${accent}" />`,
        renderCenteredLabelBlock(cx, cy + 3, label, subtitle, theme, w - 20)
      );
      break;
    }

    case 'system': {
      const inset = 5;
      lines.push(
        `      <rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="8" ry="8" fill="${fill}" stroke="${accent}" stroke-width="1.75"${dashAttr} />`,
        `      <rect x="${fmt(x + inset)}" y="${fmt(y + inset)}" width="${fmt(Math.max(2, w - inset * 2))}" height="${fmt(Math.max(2, h - inset * 2))}" rx="4" ry="4" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="1" />`,
        renderCenteredLabelBlock(cx, cy, label, subtitle, theme, w - 24)
      );
      break;
    }

    case 'io': {
      const skew = Math.min(18, w * 0.14);
      const pts = [
        `${fmt(x + skew)},${fmt(y)}`,
        `${fmt(x + w)},${fmt(y)}`,
        `${fmt(x + w - skew)},${fmt(y + h)}`,
        `${fmt(x)},${fmt(y + h)}`,
      ].join(' ');
      lines.push(
        `      <polygon points="${pts}" fill="${fill}" stroke="${accent}" stroke-width="1.75" stroke-linejoin="round"${dashAttr} />`,
        renderCenteredLabelBlock(cx, cy, label, subtitle, theme, w - skew * 2 - 12)
      );
      break;
    }

    case 'decision': {
      const pts = [
        `${fmt(cx)},${fmt(y)}`,
        `${fmt(x + w)},${fmt(cy)}`,
        `${fmt(cx)},${fmt(y + h)}`,
        `${fmt(x)},${fmt(cy)}`,
      ].join(' ');
      lines.push(
        `      <polygon points="${pts}" fill="${fill}" stroke="${accent}" stroke-width="1.75" stroke-linejoin="round"${dashAttr} />`,
        renderCenteredLabelBlock(cx, cy, label, subtitle, theme, w * 0.65)
      );
      break;
    }

    case 'database': {
      const rx = w / 2;
      const ry = Math.min(13, h * 0.18);
      const bodyPath = [
        `M ${fmt(x)} ${fmt(y + ry)}`,
        `L ${fmt(x)} ${fmt(y + h - ry)}`,
        `A ${fmt(rx)} ${fmt(ry)} 0 0 0 ${fmt(x + w)} ${fmt(y + h - ry)}`,
        `L ${fmt(x + w)} ${fmt(y + ry)}`,
        'Z',
      ].join(' ');
      const textCy = y + ry + (h - ry) / 2;
      lines.push(
        `      <path d="${bodyPath}" fill="${fill}" stroke="${accent}" stroke-width="1.75"${dashAttr} />`,
        `      <ellipse cx="${fmt(cx)}" cy="${fmt(y + ry)}" rx="${fmt(rx)}" ry="${fmt(ry)}" fill="${fill}" stroke="${accent}" stroke-width="1.75"${dashAttr} />`,
        `      <ellipse cx="${fmt(cx)}" cy="${fmt(y + ry)}" rx="${fmt(Math.max(1, rx - 1))}" ry="${fmt(Math.max(1, ry - 1))}" fill="${accent}" fill-opacity="0.14" stroke="none" />`,
        renderCenteredLabelBlock(cx, textCy, label, subtitle, theme, w - 16)
      );
      break;
    }

    case 'queue': {
      const rx = Math.min(13, w * 0.14);
      const ry = h / 2;
      const barrelPath = [
        `M ${fmt(x + rx)} ${fmt(y)}`,
        `L ${fmt(x + w - rx)} ${fmt(y)}`,
        `A ${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x + w - rx)} ${fmt(y + h)}`,
        `L ${fmt(x + rx)} ${fmt(y + h)}`,
        `A ${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x + rx)} ${fmt(y)}`,
        'Z',
      ].join(' ');
      const textCx = x + (w - rx) / 2;
      lines.push(
        `      <path d="${barrelPath}" fill="${fill}" stroke="${accent}" stroke-width="1.75"${dashAttr} />`,
        `      <ellipse cx="${fmt(x + w - rx)}" cy="${fmt(cy)}" rx="${fmt(rx)}" ry="${fmt(ry)}" fill="${accent}" fill-opacity="0.14" stroke="${accent}" stroke-width="1.5" />`,
        renderCenteredLabelBlock(textCx, cy, label, subtitle, theme, w - rx * 2 - 14)
      );
      break;
    }

    case 'terminal': {
      const r = h / 2;
      lines.push(
        `      <rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" ry="${fmt(r)}" fill="${fill}" stroke="${accent}" stroke-width="1.75"${dashAttr} />`,
        renderCenteredLabelBlock(cx, cy, label, subtitle, theme, w - r)
      );
      break;
    }

    case 'cloud': {
      const r = Math.min(26, h * 0.38);
      const archW = Math.min(44, w * 0.34);
      const archX = cx - archW / 2;
      lines.push(
        `      <rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" ry="${fmt(r)}" fill="${fill}" stroke="${accent}" stroke-width="1.75"${dashAttr} />`,
        `      <rect x="${fmt(x + 3)}" y="${fmt(y + 3)}" width="${fmt(Math.max(2, w - 6))}" height="${fmt(Math.max(2, h - 6))}" rx="${fmt(Math.max(2, r - 3))}" ry="${fmt(Math.max(2, r - 3))}" fill="${accent}" fill-opacity="0.06" stroke="none" />`,
        `      <path d="M ${fmt(archX)} ${fmt(y + 9)} Q ${fmt(cx)} ${fmt(y + 2)} ${fmt(archX + archW)} ${fmt(y + 9)}" fill="none" stroke="${accent}" stroke-width="1.6" stroke-linecap="round" stroke-opacity="0.65" />`,
        renderCenteredLabelBlock(cx, cy + 2, label, subtitle, theme, w - 24)
      );
      break;
    }

    case 'junction': {
      const radius = Math.min(w, h) / 2;
      const symbol = escapeXml(label || 'Σ');
      lines.push(
        `      <circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(radius)}" fill="${fill}" stroke="${accent}" stroke-width="1.75"${dashAttr} />`,
        `      <text x="${fmt(cx)}" y="${fmt(cy)}" text-anchor="middle" dominant-baseline="central" font-family="${SVG_FONT_FAMILY}" font-size="16" font-weight="700" fill="${theme.textPrimary}">${symbol}</text>`
      );
      break;
    }

    case 'group': {
      const groupFill = escapeXml(block.fillColor || theme.groupFill);
      const groupOpacity = block.fillColor ? '0.28' : theme.groupFillOpacity;
      const groupDash = dash || '7 5';
      const badgeLabel = label || 'Group';
      const badgeW = Math.min(
        Math.max(72, badgeLabel.length * 7.2 + 24),
        Math.max(72, w - 24)
      );
      const badgeH = 24;
      const badgeX = x + 12;
      const badgeY = y + 10;

      lines.push(
        `      <rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="12" ry="12" fill="${groupFill}" fill-opacity="${groupOpacity}" stroke="${accent}" stroke-width="1.5" stroke-dasharray="${groupDash}" />`,
        `      <rect x="${fmt(badgeX)}" y="${fmt(badgeY)}" width="${fmt(badgeW)}" height="${fmt(badgeH)}" rx="6" ry="6" fill="${theme.groupBadgeBg}" stroke="${accent}" stroke-opacity="0.55" stroke-width="1" />`,
        `      <circle cx="${fmt(badgeX + 10)}" cy="${fmt(badgeY + badgeH / 2)}" r="3" fill="${accent}" />`,
        `      <text x="${fmt(badgeX + 18)}" y="${fmt(badgeY + badgeH / 2)}" dominant-baseline="central" font-family="${SVG_FONT_FAMILY}" font-size="11" font-weight="600" fill="${theme.textPrimary}">${escapeXml(badgeLabel)}</text>`
      );

      if (subtitle && subtitle.trim().length > 0) {
        lines.push(
          `      <text x="${fmt(badgeX + badgeW + 10)}" y="${fmt(badgeY + badgeH / 2)}" dominant-baseline="central" font-family="${SVG_FONT_FAMILY}" font-size="10.5" font-weight="400" fill="${theme.textSecondary}">${escapeXml(subtitle)}</text>`
        );
      }
      break;
    }

    case 'note': {
      const fold = Math.min(18, w * 0.18, h * 0.28);
      const noteFill = escapeXml(block.fillColor || theme.noteFill);
      const noteBorder = escapeXml(block.accentColor || theme.noteBorder);
      const bodyPts = [
        `${fmt(x)},${fmt(y)}`,
        `${fmt(x + w - fold)},${fmt(y)}`,
        `${fmt(x + w)},${fmt(y + fold)}`,
        `${fmt(x + w)},${fmt(y + h)}`,
        `${fmt(x)},${fmt(y + h)}`,
      ].join(' ');
      const foldPts = [
        `${fmt(x + w - fold)},${fmt(y)}`,
        `${fmt(x + w - fold)},${fmt(y + fold)}`,
        `${fmt(x + w)},${fmt(y + fold)}`,
      ].join(' ');
      const padX = x + 12;

      lines.push(
        `      <polygon points="${bodyPts}" fill="${noteFill}" stroke="${noteBorder}" stroke-width="1.5" stroke-linejoin="round"${dashAttr} />`,
        `      <polygon points="${foldPts}" fill="${theme.noteFoldFill}" stroke="${noteBorder}" stroke-width="1.2" stroke-linejoin="round" />`,
        `      <text x="${fmt(padX)}" y="${fmt(y + 22)}" dominant-baseline="central" font-family="${SVG_FONT_FAMILY}" font-size="12.5" font-weight="600" fill="${theme.textPrimary}">${escapeXml(label)}</text>`
      );

      if (subtitle && subtitle.trim().length > 0) {
        const wrapped = wrapTextLines(subtitle, Math.max(14, Math.floor((w - 24) / 6.1)), 3);
        for (let i = 0; i < wrapped.length; i++) {
          lines.push(
            `      <text x="${fmt(padX)}" y="${fmt(y + 42 + i * 15)}" dominant-baseline="central" font-family="${SVG_FONT_FAMILY}" font-size="10.5" font-weight="400" fill="${theme.textSecondary}">${escapeXml(wrapped[i])}</text>`
          );
        }
      }
      break;
    }
  }

  lines.push('    </g>');
  return lines.join('\n');
}

function wrapTextLines(
  text: string,
  maxCharsPerLine: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const result: string[] = [];
  let current = '';

  for (const word of words) {
    if (result.length >= maxLines) break;
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxCharsPerLine || current.length === 0) {
      current = next;
    } else {
      result.push(current);
      current = word;
    }
  }

  if (current && result.length < maxLines) {
    result.push(current);
  } else if (current && result.length === maxLines) {
    const last = result[maxLines - 1];
    result[maxLines - 1] = last.endsWith('…') ? last : `${last.slice(0, Math.max(1, maxCharsPerLine - 1))}…`;
  }

  return result;
}

function renderEdgeSvg(
  edge: ConnectionEdge,
  routed: RoutedEdge,
  theme: SvgThemePalette,
  colorToKey: Map<string, string>
): string {
  const stroke = edge.color || theme.defaultEdgeColor;
  const colorKey = colorToKey.get(stroke) ?? 'c0';
  const dash = dashArrayForStyle(edge.lineStyle);

  const attrs: string[] = [
    `d="${escapeXml(routed.svgPath)}"`,
    'fill="none"',
    `stroke="${escapeXml(stroke)}"`,
    `stroke-width="${fmt(edge.strokeWidth)}"`,
    'stroke-linecap="round"',
    'stroke-linejoin="round"',
  ];

  if (dash) {
    attrs.push(`stroke-dasharray="${dash}"`);
  }
  if (edge.startMarker !== 'none') {
    attrs.push(`marker-start="url(#marker-${edge.startMarker}-${colorKey})"`);
  }
  if (edge.endMarker !== 'none') {
    attrs.push(`marker-end="url(#marker-${edge.endMarker}-${colorKey})"`);
  }

  const lines: string[] = [
    `    <g data-edge-id="${escapeXml(edge.id)}">`,
    `      <path ${attrs.join(' ')} />`,
  ];

  if (edge.label && edge.label.trim().length > 0) {
    const labelText = edge.label.trim();
    const lx = routed.labelPoint.x;
    const ly = routed.labelPoint.y;
    const pillW = Math.max(32, labelText.length * 6.8 + 16);
    const pillH = 22;

    lines.push(
      `      <rect x="${fmt(lx - pillW / 2)}" y="${fmt(ly - pillH / 2)}" width="${fmt(pillW)}" height="${fmt(pillH)}" rx="11" ry="11" fill="${theme.labelPillFill}" stroke="${theme.labelPillBorder}" stroke-width="1" />`,
      `      <text x="${fmt(lx)}" y="${fmt(ly)}" text-anchor="middle" dominant-baseline="central" font-family="${SVG_FONT_FAMILY}" font-size="11" font-weight="500" fill="${theme.labelPillText}">${escapeXml(labelText)}</text>`
    );
  }

  lines.push('    </g>');
  return lines.join('\n');
}

export function exportToSvg(doc: DiagramDocument): string {
  const theme =
    doc.settings?.theme === 'dark' ? DARK_SVG_THEME : LIGHT_SVG_THEME;

  const blocksById = new Map<string, BlockNode>();
  for (const block of doc.blocks) {
    blocksById.set(block.id, block);
  }

  const routedPairs: Array<{ edge: ConnectionEdge; routed: RoutedEdge }> = [];
  for (const edge of doc.edges) {
    const routed = routeEdge(edge, doc.blocks, blocksById);
    if (routed) {
      routedPairs.push({ edge, routed });
    }
  }

  // Compute tight bounds across all blocks and routed edge coordinates
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includePoint = (px: number, py: number): void => {
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  };

  for (const block of doc.blocks) {
    includePoint(block.x, block.y);
    includePoint(block.x + block.width, block.y + block.height);
  }

  for (const { routed } of routedPairs) {
    includePoint(routed.startPoint.x, routed.startPoint.y);
    includePoint(routed.endPoint.x, routed.endPoint.y);
    includePoint(routed.labelPoint.x, routed.labelPoint.y);
    for (const pt of routed.points) {
      includePoint(pt.x, pt.y);
    }
  }

  const padding = 48;
  let vx = 0;
  let vy = 0;
  let vw = 800;
  let vh = 600;

  if (Number.isFinite(minX) && Number.isFinite(minY)) {
    vx = Math.floor(minX - padding);
    vy = Math.floor(minY - padding);
    vw = Math.max(1, Math.ceil(maxX - minX + padding * 2));
    vh = Math.max(1, Math.ceil(maxY - minY + padding * 2));
  }

  // Collect unique edge colors for crisp per-color markers
  const colorToKey = new Map<string, string>();
  colorToKey.set(theme.defaultEdgeColor, 'c0');
  let colorIndex = 1;
  for (const { edge } of routedPairs) {
    const stroke = edge.color || theme.defaultEdgeColor;
    if (!colorToKey.has(stroke)) {
      colorToKey.set(stroke, `c${colorIndex++}`);
    }
  }

  // Partition and sort blocks by zIndex
  const groupBlocks = doc.blocks
    .filter((b) => b.kind === 'group')
    .sort((a, b) => a.zIndex - b.zIndex);
  const contentBlocks = doc.blocks
    .filter((b) => b.kind !== 'group')
    .sort((a, b) => a.zIndex - b.zIndex);

  const svgLines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}" role="img" aria-label="${escapeXml(doc.name || 'Block Diagram')}">`,
    `  <title>${escapeXml(doc.name || 'Block Diagram')}</title>`,
    '  <defs>',
    `    <filter id="block-shadow" x="-10%" y="-10%" width="125%" height="130%">`,
    `      <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="${theme.shadowOpacity}" />`,
    '    </filter>',
    renderMarkerDefs(colorToKey),
    '  </defs>',
    `  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${theme.canvasBg}" />`,
  ];

  if (groupBlocks.length > 0) {
    svgLines.push('  <g id="layer-groups">');
    for (const block of groupBlocks) {
      svgLines.push(renderBlockSvg(block, theme));
    }
    svgLines.push('  </g>');
  }

  if (contentBlocks.length > 0) {
    svgLines.push('  <g id="layer-blocks">');
    for (const block of contentBlocks) {
      svgLines.push(renderBlockSvg(block, theme));
    }
    svgLines.push('  </g>');
  }

  if (routedPairs.length > 0) {
    svgLines.push('  <g id="layer-edges">');
    for (const { edge, routed } of routedPairs) {
      svgLines.push(renderEdgeSvg(edge, routed, theme, colorToKey));
    }
    svgLines.push('  </g>');
  }

  svgLines.push('</svg>');
  return svgLines.join('\n');
}

// ---------------------------------------------------------------------------
// 3. Mermaid Flowchart Export
// ---------------------------------------------------------------------------

const MERMAID_RESERVED_IDS: ReadonlySet<string> = new Set([
  'end',
  'subgraph',
  'graph',
  'flowchart',
  'class',
  'classdef',
  'style',
  'linkstyle',
  'click',
  'direction',
  'default',
]);

function createMermaidIdMap(blocks: BlockNode[]): Map<string, string> {
  const used = new Set<string>();
  const map = new Map<string, string>();

  for (const block of blocks) {
    let base = block.id.replace(/[^A-Za-z0-9_]/g, '_');
    if (base.length === 0 || !/^[A-Za-z]/.test(base)) {
      base = `n_${base}`;
    }
    if (MERMAID_RESERVED_IDS.has(base.toLowerCase())) {
      base = `n_${base}`;
    }

    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base}_${suffix++}`;
    }

    used.add(candidate);
    map.set(block.id, candidate);
  }

  return map;
}

function escapeMermaidLabel(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/"/g, '&quot;').trim();
}

function formatMermaidNode(mermaidId: string, block: BlockNode): string {
  const label = escapeMermaidLabel(block.label) || block.kind;

  switch (block.kind) {
    case 'decision':
      return `${mermaidId}{"${label}"}`;
    case 'database':
      return `${mermaidId}[("${label}")]`;
    case 'terminal':
      return `${mermaidId}(["${label}"])`;
    case 'io':
      return `${mermaidId}[/"${label}"/]`;
    case 'system':
      return `${mermaidId}[["${label}"]]`;
    case 'junction':
      return `${mermaidId}(("${label}"))`;
    case 'queue':
    case 'process':
    case 'service':
    case 'cloud':
    case 'note':
    case 'group':
      return `${mermaidId}["${label}"]`;
  }
}

function formatMermaidEdge(
  srcId: string,
  dstId: string,
  edge: ConnectionEdge
): string {
  const hasStart = edge.startMarker !== 'none';
  const hasEnd = edge.endMarker !== 'none';
  const isDashed = edge.lineStyle === 'dashed' || edge.lineStyle === 'dotted';
  const label = edge.label ? escapeMermaidLabel(edge.label) : '';

  if (isDashed) {
    if (hasStart && hasEnd) {
      return label
        ? `${srcId} <-. "${label}" .-> ${dstId}`
        : `${srcId} <-.-> ${dstId}`;
    }
    if (!hasStart && !hasEnd) {
      return label
        ? `${srcId} -. "${label}" .- ${dstId}`
        : `${srcId} -.- ${dstId}`;
    }
    if (hasStart && !hasEnd) {
      return label
        ? `${srcId} <-. "${label}" .- ${dstId}`
        : `${srcId} <-.- ${dstId}`;
    }
    return label
      ? `${srcId} -. "${label}" .-> ${dstId}`
      : `${srcId} -.-> ${dstId}`;
  }

  if (hasStart && hasEnd) {
    return label
      ? `${srcId} <-->|"${label}"| ${dstId}`
      : `${srcId} <--> ${dstId}`;
  }
  if (!hasStart && !hasEnd) {
    return label
      ? `${srcId} ---|"${label}"| ${dstId}`
      : `${srcId} --- ${dstId}`;
  }
  if (hasStart && !hasEnd) {
    return label
      ? `${srcId} <--|"${label}"| ${dstId}`
      : `${srcId} <-- ${dstId}`;
  }
  return label
    ? `${srcId} -->|"${label}"| ${dstId}`
    : `${srcId} --> ${dstId}`;
}

export function exportToMermaid(doc: DiagramDocument): string {
  const idMap = createMermaidIdMap(doc.blocks);
  const groups = doc.blocks.filter((b) => b.kind === 'group');
  const nonGroups = doc.blocks.filter((b) => b.kind !== 'group');

  // Assign each non-group block to the smallest containing group (by center point)
  const groupChildren = new Map<string, BlockNode[]>();
  for (const g of groups) {
    groupChildren.set(g.id, []);
  }

  const ungrouped: BlockNode[] = [];

  for (const block of nonGroups) {
    const center = {
      x: block.x + block.width / 2,
      y: block.y + block.height / 2,
    };

    let bestGroup: BlockNode | null = null;
    let bestArea = Infinity;

    for (const g of groups) {
      if (pointInRect(center, g)) {
        const area = g.width * g.height;
        if (area < bestArea) {
          bestArea = area;
          bestGroup = g;
        }
      }
    }

    if (bestGroup) {
      groupChildren.get(bestGroup.id)?.push(block);
    } else {
      ungrouped.push(block);
    }
  }

  // Track groups directly referenced by edges in case an empty group has wires
  const edgeReferencedIds = new Set<string>();
  for (const edge of doc.edges) {
    edgeReferencedIds.add(edge.sourceBlockId);
    edgeReferencedIds.add(edge.targetBlockId);
  }

  const lines: string[] = ['flowchart LR'];

  for (const block of ungrouped) {
    const mId = idMap.get(block.id);
    if (mId) {
      lines.push(`  ${formatMermaidNode(mId, block)}`);
    }
  }

  for (const group of groups) {
    const children = groupChildren.get(group.id) ?? [];
    const groupMid = idMap.get(group.id);
    if (!groupMid) continue;

    if (children.length > 0) {
      const groupLabel = escapeMermaidLabel(group.label) || 'Group';
      lines.push(`  subgraph ${groupMid} ["${groupLabel}"]`);
      for (const child of children) {
        const childMid = idMap.get(child.id);
        if (childMid) {
          lines.push(`    ${formatMermaidNode(childMid, child)}`);
        }
      }
      lines.push('  end');
    } else if (edgeReferencedIds.has(group.id)) {
      lines.push(`  ${formatMermaidNode(groupMid, group)}`);
    }
  }

  for (const edge of doc.edges) {
    const srcId = idMap.get(edge.sourceBlockId);
    const dstId = idMap.get(edge.targetBlockId);
    if (srcId && dstId) {
      lines.push(`  ${formatMermaidEdge(srcId, dstId, edge)}`);
    }
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 4. PNG Data URL Export (Browser Canvas)
// ---------------------------------------------------------------------------

function extractSvgDimensions(svg: string): { width: number; height: number } {
  const widthMatch = /\bwidth="(\d+(?:\.\d+)?)"/.exec(svg);
  const heightMatch = /\bheight="(\d+(?:\.\d+)?)"/.exec(svg);
  const width = widthMatch ? Number(widthMatch[1]) : 800;
  const height = heightMatch ? Number(heightMatch[1]) : 600;
  return {
    width: Number.isFinite(width) && width > 0 ? width : 800,
    height: Number.isFinite(height) && height > 0 ? height : 600,
  };
}

export function exportToPngDataUrl(
  doc: DiagramDocument,
  scale = 2
): Promise<string> {
  if (typeof document === 'undefined') {
    return Promise.reject(
      new Error('PNG export requires a browser environment')
    );
  }

  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 2;
  const svgString = exportToSvg(doc);
  const { width, height } = extractSvgDimensions(svgString);

  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    let objectUrl: string | null = null;

    const cleanup = (): void => {
      if (objectUrl !== null && typeof URL !== 'undefined') {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    };

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * safeScale));
        canvas.height = Math.max(1, Math.round(height * safeScale));

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          reject(new Error('Failed to obtain 2D canvas rendering context'));
          return;
        }

        ctx.scale(safeScale, safeScale);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/png');
        cleanup();
        resolve(dataUrl);
      } catch (err) {
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    img.onerror = () => {
      cleanup();
      reject(new Error('Failed to load SVG into image for PNG export'));
    };

    if (
      typeof Blob !== 'undefined' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    ) {
      const blob = new Blob([svgString], {
        type: 'image/svg+xml;charset=utf-8',
      });
      objectUrl = URL.createObjectURL(blob);
      img.src = objectUrl;
    } else {
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;
    }
  });
}
