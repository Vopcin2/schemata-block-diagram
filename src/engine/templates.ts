import type {
  BlockKind,
  BlockNode,
  CanvasSettings,
  ConnectionEdge,
  DiagramDocument,
  DiagramTemplate,
  PaletteItem,
  Port,
} from '../types/diagram';

let idCounter = 1;

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}_${rand}`;
}

export const ACCENT_SWATCHES: Array<{ name: string; value: string }> = [
  { name: 'Cobalt', value: '#2563eb' },
  { name: 'Teal', value: '#0d9488' },
  { name: 'Indigo', value: '#4f46e5' },
  { name: 'Emerald', value: '#059669' },
  { name: 'Amber', value: '#d97706' },
  { name: 'Rose', value: '#e11d48' },
  { name: 'Violet', value: '#7c3aed' },
  { name: 'Slate', value: '#475569' },
];

export const BLOCK_PALETTE: PaletteItem[] = [
  {
    kind: 'process',
    category: 'Core',
    name: 'Process',
    description: 'Computational step, transform, or stage',
    defaultWidth: 168,
    defaultHeight: 76,
    defaultLabel: 'Process',
    defaultSubtitle: 'Transform',
    defaultAccent: '#2563eb',
    defaultPorts: [
      { side: 'left', offset: 0.5, kind: 'in' },
      { side: 'right', offset: 0.5, kind: 'out' },
      { side: 'top', offset: 0.5, kind: 'bidirectional' },
      { side: 'bottom', offset: 0.5, kind: 'bidirectional' },
    ],
  },
  {
    kind: 'system',
    category: 'Core',
    name: 'Subsystem',
    description: 'Encapsulated module or hardware subsystem',
    defaultWidth: 184,
    defaultHeight: 84,
    defaultLabel: 'Subsystem',
    defaultSubtitle: 'Module',
    defaultAccent: '#4f46e5',
    defaultPorts: [
      { side: 'left', offset: 0.5, kind: 'in' },
      { side: 'right', offset: 0.5, kind: 'out' },
      { side: 'top', offset: 0.5, kind: 'bidirectional' },
      { side: 'bottom', offset: 0.5, kind: 'bidirectional' },
    ],
  },
  {
    kind: 'io',
    category: 'Core',
    name: 'Input / Output',
    description: 'External signal, feed, or output sink',
    defaultWidth: 164,
    defaultHeight: 72,
    defaultLabel: 'Signal I/O',
    defaultSubtitle: 'Interface',
    defaultAccent: '#0d9488',
    defaultPorts: [
      { side: 'left', offset: 0.5, kind: 'in' },
      { side: 'right', offset: 0.5, kind: 'out' },
      { side: 'bottom', offset: 0.5, kind: 'bidirectional' },
    ],
  },
  {
    kind: 'decision',
    category: 'Core',
    name: 'Decision',
    description: 'Conditional branch or quality gate',
    defaultWidth: 136,
    defaultHeight: 100,
    defaultLabel: 'Condition?',
    defaultAccent: '#d97706',
    defaultPorts: [
      { side: 'left', offset: 0.5, kind: 'in' },
      { side: 'top', offset: 0.5, kind: 'in' },
      { side: 'right', offset: 0.5, label: 'Yes', kind: 'out' },
      { side: 'bottom', offset: 0.5, label: 'No', kind: 'out' },
    ],
  },
  {
    kind: 'terminal',
    category: 'Core',
    name: 'Terminal',
    description: 'Start, end, client, or boundary endpoint',
    defaultWidth: 152,
    defaultHeight: 56,
    defaultLabel: 'Endpoint',
    defaultAccent: '#059669',
    defaultPorts: [
      { side: 'left', offset: 0.5, kind: 'in' },
      { side: 'right', offset: 0.5, kind: 'out' },
      { side: 'bottom', offset: 0.5, kind: 'bidirectional' },
    ],
  },
  {
    kind: 'service',
    category: 'Engineering',
    name: 'Service',
    description: 'Microservice, worker, or API component',
    defaultWidth: 180,
    defaultHeight: 80,
    defaultLabel: 'Service',
    defaultSubtitle: 'gRPC / HTTP',
    defaultAccent: '#2563eb',
    defaultPorts: [
      { side: 'left', offset: 0.5, kind: 'in' },
      { side: 'right', offset: 0.5, kind: 'out' },
      { side: 'top', offset: 0.5, kind: 'bidirectional' },
      { side: 'bottom', offset: 0.5, kind: 'bidirectional' },
    ],
  },
  {
    kind: 'database',
    category: 'Engineering',
    name: 'Database',
    description: 'Persistent datastore, cache, or warehouse',
    defaultWidth: 152,
    defaultHeight: 88,
    defaultLabel: 'Database',
    defaultSubtitle: 'Primary Store',
    defaultAccent: '#7c3aed',
    defaultPorts: [
      { side: 'left', offset: 0.5, kind: 'in' },
      { side: 'right', offset: 0.5, kind: 'out' },
      { side: 'top', offset: 0.5, kind: 'bidirectional' },
      { side: 'bottom', offset: 0.5, kind: 'bidirectional' },
    ],
  },
  {
    kind: 'queue',
    category: 'Engineering',
    name: 'Queue / Bus',
    description: 'Message broker, event stream, or buffer',
    defaultWidth: 176,
    defaultHeight: 68,
    defaultLabel: 'Event Queue',
    defaultSubtitle: 'Async Stream',
    defaultAccent: '#e11d48',
    defaultPorts: [
      { side: 'left', offset: 0.5, kind: 'in' },
      { side: 'right', offset: 0.5, kind: 'out' },
      { side: 'top', offset: 0.5, kind: 'bidirectional' },
      { side: 'bottom', offset: 0.5, kind: 'bidirectional' },
    ],
  },
  {
    kind: 'cloud',
    category: 'Engineering',
    name: 'Gateway / Cloud',
    description: 'Edge ingress, CDN, or external cloud',
    defaultWidth: 176,
    defaultHeight: 80,
    defaultLabel: 'API Gateway',
    defaultSubtitle: 'Edge Ingress',
    defaultAccent: '#0d9488',
    defaultPorts: [
      { side: 'left', offset: 0.5, kind: 'bidirectional' },
      { side: 'right', offset: 0.5, kind: 'bidirectional' },
      { side: 'top', offset: 0.5, kind: 'bidirectional' },
      { side: 'bottom', offset: 0.5, kind: 'bidirectional' },
    ],
  },
  {
    kind: 'junction',
    category: 'Engineering',
    name: 'Junction',
    description: 'Summing node, splitter, or signal mux',
    defaultWidth: 44,
    defaultHeight: 44,
    defaultLabel: 'Σ',
    defaultAccent: '#475569',
    defaultPorts: [
      { side: 'left', offset: 0.5, label: '+', kind: 'in' },
      { side: 'right', offset: 0.5, kind: 'out' },
      { side: 'top', offset: 0.5, kind: 'in' },
      { side: 'bottom', offset: 0.5, label: '−', kind: 'in' },
    ],
  },
  {
    kind: 'group',
    category: 'Annotation',
    name: 'Group Frame',
    description: 'Logical boundary or deployment zone',
    defaultWidth: 360,
    defaultHeight: 240,
    defaultLabel: 'Service Boundary',
    defaultSubtitle: 'Zone',
    defaultAccent: '#475569',
    defaultPorts: [
      { side: 'left', offset: 0.5, kind: 'bidirectional' },
      { side: 'right', offset: 0.5, kind: 'bidirectional' },
    ],
  },
  {
    kind: 'note',
    category: 'Annotation',
    name: 'Note',
    description: 'Engineering callout or design rationale',
    defaultWidth: 196,
    defaultHeight: 96,
    defaultLabel: 'Design Note',
    defaultSubtitle: 'Document assumptions or SLA targets.',
    defaultAccent: '#d97706',
    defaultPorts: [
      { side: 'left', offset: 0.5, kind: 'bidirectional' },
      { side: 'right', offset: 0.5, kind: 'bidirectional' },
    ],
  },
];

const PALETTE_BY_KIND = new Map<BlockKind, PaletteItem>(
  BLOCK_PALETTE.map((item) => [item.kind, item])
);

export function createDefaultSettings(): CanvasSettings {
  return {
    gridSize: 20,
    snapToGrid: true,
    smartGuides: true,
    gridStyle: 'dots',
    defaultRouting: 'orthogonal',
    showCrossingHalos: true,
    soundEffects: false,
    theme: 'light',
  };
}

export function createBlockFromKind(
  kind: BlockKind,
  x: number,
  y: number,
  zIndex: number
): BlockNode {
  const spec = PALETTE_BY_KIND.get(kind) ?? BLOCK_PALETTE[0];
  const blockId = generateId('blk');
  const ports: Port[] = spec.defaultPorts.map((p, idx) => ({
    id: `${blockId}_p${idx + 1}`,
    side: p.side,
    offset: p.offset,
    label: p.label,
    kind: p.kind,
  }));

  return {
    id: blockId,
    kind: spec.kind,
    x,
    y,
    width: spec.defaultWidth,
    height: spec.defaultHeight,
    label: spec.defaultLabel,
    subtitle: spec.defaultSubtitle,
    accentColor: spec.defaultAccent,
    borderStyle: kind === 'group' ? 'dashed' : 'solid',
    ports,
    zIndex,
  };
}

function makePort(
  id: string,
  side: Port['side'],
  offset = 0.5,
  kind: Port['kind'] = 'bidirectional',
  label?: string
): Port {
  return { id, side, offset, kind, label };
}

function makeEdge(
  id: string,
  sourceBlockId: string,
  sourcePortId: string,
  targetBlockId: string,
  targetPortId: string,
  opts: Partial<ConnectionEdge> = {}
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
    ...opts,
  };
}

function createMicroservicesDocument(): DiagramDocument {
  const blocks: BlockNode[] = [
    {
      id: 'ms_group_core',
      kind: 'group',
      x: 420,
      y: 60,
      width: 480,
      height: 380,
      label: 'Core Platform Cluster',
      subtitle: 'Kubernetes / mTLS Mesh',
      accentColor: '#475569',
      borderStyle: 'dashed',
      ports: [
        makePort('ms_group_l', 'left', 0.5),
        makePort('ms_group_r', 'right', 0.5),
      ],
      zIndex: 0,
    },
    {
      id: 'ms_client',
      kind: 'terminal',
      x: 40,
      y: 220,
      width: 140,
      height: 60,
      label: 'Web Client',
      subtitle: 'HTTPS / WSS',
      accentColor: '#059669',
      borderStyle: 'solid',
      ports: [
        makePort('ms_client_r', 'right', 0.5, 'out'),
        makePort('ms_client_b', 'bottom', 0.5, 'bidirectional'),
      ],
      zIndex: 2,
    },
    {
      id: 'ms_gateway',
      kind: 'cloud',
      x: 220,
      y: 210,
      width: 160,
      height: 80,
      label: 'API Gateway',
      subtitle: 'Rate Limit & TLS',
      accentColor: '#0d9488',
      borderStyle: 'solid',
      ports: [
        makePort('ms_gw_l', 'left', 0.5, 'in'),
        makePort('ms_gw_r1', 'right', 0.3, 'out'),
        makePort('ms_gw_r2', 'right', 0.7, 'out'),
        makePort('ms_gw_b', 'bottom', 0.5, 'bidirectional'),
      ],
      zIndex: 3,
    },
    {
      id: 'ms_auth',
      kind: 'service',
      x: 460,
      y: 120,
      width: 180,
      height: 80,
      label: 'Auth Service',
      subtitle: 'JWT / OIDC',
      accentColor: '#4f46e5',
      borderStyle: 'solid',
      ports: [
        makePort('ms_auth_l', 'left', 0.5, 'in'),
        makePort('ms_auth_r', 'right', 0.5, 'out'),
        makePort('ms_auth_b', 'bottom', 0.5, 'bidirectional'),
      ],
      zIndex: 4,
    },
    {
      id: 'ms_orders',
      kind: 'service',
      x: 460,
      y: 300,
      width: 180,
      height: 80,
      label: 'Order Service',
      subtitle: 'gRPC Domain API',
      accentColor: '#2563eb',
      borderStyle: 'solid',
      ports: [
        makePort('ms_ord_l', 'left', 0.5, 'in'),
        makePort('ms_ord_t', 'top', 0.5, 'in'),
        makePort('ms_ord_r1', 'right', 0.3, 'out'),
        makePort('ms_ord_r2', 'right', 0.7, 'out'),
      ],
      zIndex: 5,
    },
    {
      id: 'ms_queue',
      kind: 'queue',
      x: 700,
      y: 126,
      width: 170,
      height: 68,
      label: 'Event Bus',
      subtitle: 'Order & Audit Topics',
      accentColor: '#e11d48',
      borderStyle: 'solid',
      ports: [
        makePort('ms_q_l', 'left', 0.5, 'in'),
        makePort('ms_q_b', 'bottom', 0.5, 'in'),
        makePort('ms_q_r', 'right', 0.5, 'out'),
      ],
      zIndex: 6,
    },
    {
      id: 'ms_db',
      kind: 'database',
      x: 710,
      y: 296,
      width: 150,
      height: 88,
      label: 'Postgres DB',
      subtitle: 'Primary Ledger',
      accentColor: '#7c3aed',
      borderStyle: 'solid',
      ports: [
        makePort('ms_db_l', 'left', 0.5, 'in'),
        makePort('ms_db_r', 'right', 0.5, 'out'),
        makePort('ms_db_t', 'top', 0.5, 'bidirectional'),
      ],
      zIndex: 7,
    },
    {
      id: 'ms_worker',
      kind: 'process',
      x: 960,
      y: 122,
      width: 170,
      height: 76,
      label: 'Notify Worker',
      subtitle: 'Email / Webhook',
      accentColor: '#2563eb',
      borderStyle: 'solid',
      ports: [
        makePort('ms_wrk_l', 'left', 0.5, 'in'),
        makePort('ms_wrk_b', 'bottom', 0.5, 'out'),
      ],
      zIndex: 8,
    },
    {
      id: 'ms_note',
      kind: 'note',
      x: 950,
      y: 296,
      width: 190,
      height: 88,
      label: 'SLO Target',
      subtitle: 'p99 < 120ms end-to-end with async event fan-out.',
      accentColor: '#d97706',
      borderStyle: 'solid',
      ports: [makePort('ms_note_l', 'left', 0.5)],
      zIndex: 9,
    },
  ];

  const edges: ConnectionEdge[] = [
    makeEdge('ms_e1', 'ms_client', 'ms_client_r', 'ms_gateway', 'ms_gw_l', {
      label: 'HTTPS',
      color: '#059669',
    }),
    makeEdge('ms_e2', 'ms_gateway', 'ms_gw_r1', 'ms_auth', 'ms_auth_l', {
      label: 'Verify',
      color: '#4f46e5',
    }),
    makeEdge('ms_e3', 'ms_gateway', 'ms_gw_r2', 'ms_orders', 'ms_ord_l', {
      label: 'Route',
      color: '#2563eb',
    }),
    makeEdge('ms_e4', 'ms_auth', 'ms_auth_b', 'ms_orders', 'ms_ord_t', {
      label: 'Claims',
      lineStyle: 'dashed',
      color: '#4f46e5',
    }),
    makeEdge('ms_e5', 'ms_orders', 'ms_ord_r1', 'ms_queue', 'ms_q_b', {
      label: 'Publish',
      color: '#e11d48',
      animated: true,
    }),
    makeEdge('ms_e6', 'ms_orders', 'ms_ord_r2', 'ms_db', 'ms_db_l', {
      label: 'SQL R/W',
      color: '#7c3aed',
    }),
    makeEdge('ms_e7', 'ms_queue', 'ms_q_r', 'ms_worker', 'ms_wrk_l', {
      label: 'Consume',
      color: '#e11d48',
      animated: true,
    }),
  ];

  return {
    schemaVersion: 1,
    id: generateId('doc'),
    name: 'Microservice Architecture',
    updatedAt: Date.now(),
    blocks,
    edges,
    settings: createDefaultSettings(),
  };
}

function createControlLoopDocument(): DiagramDocument {
  const blocks: BlockNode[] = [
    {
      id: 'pid_ref',
      kind: 'terminal',
      x: 40,
      y: 168,
      width: 136,
      height: 56,
      label: 'Setpoint r(t)',
      accentColor: '#059669',
      borderStyle: 'solid',
      ports: [makePort('pid_ref_r', 'right', 0.5, 'out')],
      zIndex: 1,
    },
    {
      id: 'pid_sum',
      kind: 'junction',
      x: 240,
      y: 174,
      width: 44,
      height: 44,
      label: 'Σ',
      accentColor: '#475569',
      borderStyle: 'solid',
      ports: [
        makePort('pid_sum_l', 'left', 0.5, 'in', '+'),
        makePort('pid_sum_r', 'right', 0.5, 'out'),
        makePort('pid_sum_b', 'bottom', 0.5, 'in', '−'),
      ],
      zIndex: 2,
    },
    {
      id: 'pid_ctrl',
      kind: 'process',
      x: 360,
      y: 158,
      width: 170,
      height: 76,
      label: 'PID Controller',
      subtitle: 'Kp + Ki/s + Kd·s',
      accentColor: '#2563eb',
      borderStyle: 'solid',
      ports: [
        makePort('pid_ctrl_l', 'left', 0.5, 'in'),
        makePort('pid_ctrl_r', 'right', 0.5, 'out'),
      ],
      zIndex: 3,
    },
    {
      id: 'pid_act',
      kind: 'system',
      x: 600,
      y: 154,
      width: 164,
      height: 84,
      label: 'Actuator',
      subtitle: 'PWM Driver',
      accentColor: '#4f46e5',
      borderStyle: 'solid',
      ports: [
        makePort('pid_act_l', 'left', 0.5, 'in'),
        makePort('pid_act_r', 'right', 0.5, 'out'),
      ],
      zIndex: 4,
    },
    {
      id: 'pid_plant',
      kind: 'system',
      x: 840,
      y: 154,
      width: 176,
      height: 84,
      label: 'Plant Dynamics',
      subtitle: 'G(s) = 1 / (Js + b)',
      accentColor: '#0d9488',
      borderStyle: 'solid',
      ports: [
        makePort('pid_pl_l', 'left', 0.5, 'in'),
        makePort('pid_pl_r', 'right', 0.5, 'out'),
        makePort('pid_pl_b', 'bottom', 0.5, 'out'),
      ],
      zIndex: 5,
    },
    {
      id: 'pid_out',
      kind: 'io',
      x: 1080,
      y: 160,
      width: 144,
      height: 72,
      label: 'Output y(t)',
      subtitle: 'Measured State',
      accentColor: '#059669',
      borderStyle: 'solid',
      ports: [makePort('pid_out_l', 'left', 0.5, 'in')],
      zIndex: 6,
    },
    {
      id: 'pid_sensor',
      kind: 'process',
      x: 590,
      y: 340,
      width: 184,
      height: 76,
      label: 'Feedback Sensor',
      subtitle: 'H(s) Low-Pass Filter',
      accentColor: '#d97706',
      borderStyle: 'solid',
      ports: [
        makePort('pid_sen_r', 'right', 0.5, 'in'),
        makePort('pid_sen_l', 'left', 0.5, 'out'),
      ],
      zIndex: 7,
    },
  ];

  const edges: ConnectionEdge[] = [
    makeEdge('pid_e1', 'pid_ref', 'pid_ref_r', 'pid_sum', 'pid_sum_l', {
      label: 'r(t)',
    }),
    makeEdge('pid_e2', 'pid_sum', 'pid_sum_r', 'pid_ctrl', 'pid_ctrl_l', {
      label: 'e(t)',
      color: '#2563eb',
    }),
    makeEdge('pid_e3', 'pid_ctrl', 'pid_ctrl_r', 'pid_act', 'pid_act_l', {
      label: 'u(t)',
      color: '#4f46e5',
    }),
    makeEdge('pid_e4', 'pid_act', 'pid_act_r', 'pid_plant', 'pid_pl_l', {
      label: 'Force',
    }),
    makeEdge('pid_e5', 'pid_plant', 'pid_pl_r', 'pid_out', 'pid_out_l', {
      label: 'y(t)',
      color: '#059669',
    }),
    makeEdge('pid_e6', 'pid_plant', 'pid_pl_b', 'pid_sensor', 'pid_sen_r', {
      label: 'Sample',
      color: '#d97706',
    }),
    makeEdge('pid_e7', 'pid_sensor', 'pid_sen_l', 'pid_sum', 'pid_sum_b', {
      label: 'y_m(t)',
      color: '#d97706',
    }),
  ];

  return {
    schemaVersion: 1,
    id: generateId('doc'),
    name: 'PID Control Feedback Loop',
    updatedAt: Date.now(),
    blocks,
    edges,
    settings: createDefaultSettings(),
  };
}

function createDataPipelineDocument(): DiagramDocument {
  const blocks: BlockNode[] = [
    {
      id: 'dp_group',
      kind: 'group',
      x: 420,
      y: 80,
      width: 480,
      height: 360,
      label: 'Streaming Core',
      subtitle: 'Flink / Kafka Processing',
      accentColor: '#475569',
      borderStyle: 'dashed',
      ports: [
        makePort('dp_g_l', 'left', 0.5),
        makePort('dp_g_r', 'right', 0.5),
      ],
      zIndex: 0,
    },
    {
      id: 'dp_src',
      kind: 'io',
      x: 40,
      y: 164,
      width: 156,
      height: 72,
      label: 'Telemetry Feed',
      subtitle: 'IoT & App Events',
      accentColor: '#0d9488',
      borderStyle: 'solid',
      ports: [makePort('dp_src_r', 'right', 0.5, 'out')],
      zIndex: 1,
    },
    {
      id: 'dp_ingest',
      kind: 'cloud',
      x: 230,
      y: 160,
      width: 156,
      height: 80,
      label: 'Ingest Edge',
      subtitle: 'Schema Registry',
      accentColor: '#2563eb',
      borderStyle: 'solid',
      ports: [
        makePort('dp_ing_l', 'left', 0.5, 'in'),
        makePort('dp_ing_r', 'right', 0.5, 'out'),
      ],
      zIndex: 2,
    },
    {
      id: 'dp_kafka',
      kind: 'queue',
      x: 450,
      y: 166,
      width: 168,
      height: 68,
      label: 'Raw Events',
      subtitle: 'Kafka Topic',
      accentColor: '#e11d48',
      borderStyle: 'solid',
      ports: [
        makePort('dp_k_l', 'left', 0.5, 'in'),
        makePort('dp_k_r', 'right', 0.5, 'out'),
      ],
      zIndex: 3,
    },
    {
      id: 'dp_gate',
      kind: 'decision',
      x: 690,
      y: 150,
      width: 140,
      height: 100,
      label: 'Schema Valid?',
      accentColor: '#d97706',
      borderStyle: 'solid',
      ports: [
        makePort('dp_gate_l', 'left', 0.5, 'in'),
        makePort('dp_gate_r', 'right', 0.5, 'out', 'Valid'),
        makePort('dp_gate_b', 'bottom', 0.5, 'out', 'Invalid'),
      ],
      zIndex: 4,
    },
    {
      id: 'dp_dlq',
      kind: 'queue',
      x: 676,
      y: 332,
      width: 168,
      height: 68,
      label: 'Dead Letter Q',
      subtitle: 'Quarantine & Replay',
      accentColor: '#e11d48',
      borderStyle: 'solid',
      ports: [makePort('dp_dlq_t', 'top', 0.5, 'in')],
      zIndex: 5,
    },
    {
      id: 'dp_wh',
      kind: 'database',
      x: 960,
      y: 156,
      width: 156,
      height: 88,
      label: 'Warehouse',
      subtitle: 'Columnar OLAP',
      accentColor: '#7c3aed',
      borderStyle: 'solid',
      ports: [
        makePort('dp_wh_l', 'left', 0.5, 'in'),
        makePort('dp_wh_r', 'right', 0.5, 'out'),
      ],
      zIndex: 6,
    },
    {
      id: 'dp_bi',
      kind: 'terminal',
      x: 1170,
      y: 172,
      width: 148,
      height: 56,
      label: 'BI Metrics',
      accentColor: '#059669',
      borderStyle: 'solid',
      ports: [makePort('dp_bi_l', 'left', 0.5, 'in')],
      zIndex: 7,
    },
  ];

  const edges: ConnectionEdge[] = [
    makeEdge('dp_e1', 'dp_src', 'dp_src_r', 'dp_ingest', 'dp_ing_l', {
      label: 'JSON',
    }),
    makeEdge('dp_e2', 'dp_ingest', 'dp_ing_r', 'dp_kafka', 'dp_k_l', {
      label: 'Avro',
      animated: true,
    }),
    makeEdge('dp_e3', 'dp_kafka', 'dp_k_r', 'dp_gate', 'dp_gate_l', {
      label: 'Stream',
    }),
    makeEdge('dp_e4', 'dp_gate', 'dp_gate_r', 'dp_wh', 'dp_wh_l', {
      label: 'Valid',
      color: '#059669',
    }),
    makeEdge('dp_e5', 'dp_gate', 'dp_gate_b', 'dp_dlq', 'dp_dlq_t', {
      label: 'Invalid',
      color: '#e11d48',
      lineStyle: 'dashed',
    }),
    makeEdge('dp_e6', 'dp_wh', 'dp_wh_r', 'dp_bi', 'dp_bi_l', {
      label: 'Query',
      color: '#7c3aed',
    }),
  ];

  return {
    schemaVersion: 1,
    id: generateId('doc'),
    name: 'Event Data Pipeline',
    updatedAt: Date.now(),
    blocks,
    edges,
    settings: createDefaultSettings(),
  };
}

function createBlankDocument(): DiagramDocument {
  return {
    schemaVersion: 1,
    id: generateId('doc'),
    name: 'Untitled Diagram',
    updatedAt: Date.now(),
    blocks: [],
    edges: [],
    settings: createDefaultSettings(),
  };
}

export const DIAGRAM_TEMPLATES: DiagramTemplate[] = [
  {
    id: 'microservices',
    name: 'Microservice Architecture',
    description: 'Ingress gateway, domain services, event bus, and persistence layer.',
    createDocument: createMicroservicesDocument,
  },
  {
    id: 'control-loop',
    name: 'PID Control Feedback Loop',
    description: 'Closed-loop engineering control diagram with summing junction and sensor rail.',
    createDocument: createControlLoopDocument,
  },
  {
    id: 'data-pipeline',
    name: 'Event Data Pipeline',
    description: 'Streaming ingestion, validation gate, dead-letter queue, and analytics warehouse.',
    createDocument: createDataPipelineDocument,
  },
  {
    id: 'blank',
    name: 'Blank Canvas',
    description: 'Start fresh with an empty precision grid.',
    createDocument: createBlankDocument,
  },
];
