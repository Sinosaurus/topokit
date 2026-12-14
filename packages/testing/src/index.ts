import { TOPO_PROTOCOL_VERSION, VIEW_KEY_NONE } from '@nova-cbb/topo-core';
import type {
  EdgeRecord,
  NodeRecord,
  TopoDocument,
  ViewKey,
} from '@nova-cbb/topo-core';

/** 可控虚拟时钟：消除测试中的 setTimeout / Date.now 不确定性 */
export class FakeClock {
  private currentMs: number;

  constructor(startMs = 1_796_553_000_000) {
    this.currentMs = startMs;
  }

  now(): number {
    return this.currentMs;
  }

  advance(deltaMs: number): number {
    this.currentMs += deltaMs;
    return this.currentMs;
  }
}

/** 测试基础设施用确定性伪随机数（Mulberry32） */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 录制型无头渲染替身：用于在 Node 环境验证换肤/提交/零重绘不变量 */
export class RecordingRenderBackend {
  readonly paletteUploads: Array<{ slotCount: number; byteLength: number }> = [];
  readonly submittedFrames: Array<{ frameId: number; dirtyCount: number }> = [];
  private nextFrameId = 1;

  updatePalette(rgba: Uint8Array, slotCount: number): void {
    this.paletteUploads.push({ slotCount, byteLength: rgba.byteLength });
  }

  submitFrame(dirtyCount: number): void {
    this.submittedFrames.push({ frameId: this.nextFrameId++, dirtyCount });
  }

  reset(): void {
    this.paletteUploads.length = 0;
    this.submittedFrames.length = 0;
  }
}

/** 构造最小合法 TopoDocument（完全业务无关） */
export function createMinimalDocument(overrides?: Partial<TopoDocument>): TopoDocument {
  const activeView: ViewKey = overrides?.activeView ?? VIEW_KEY_NONE;
  const base: TopoDocument = {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'test-doc-001',
    meta: {
      title: 'Test Topology',
      createdAt: '2026-12-07T00:00:00Z',
      updatedAt: '2026-12-07T00:00:00Z',
      revision: 1,
    },
    graph: {
      attrsPolicy: 'collab',
      nodes: [],
      edges: [],
    },
    zoneDimensions: [],
    activeView,
    groups: [],
    views: {
      [activeView]: {
        viewKey: activeView,
        positions: {},
        pinned: {},
        layoutSpec: {
          root: { algorithm: 'grid' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 100,
            stability: 0.8,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: 42,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: true,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 8,
        },
      },
    },
    styles: {
      classes: [],
      encodings: [],
      classAssignments: {},
      overrides: {},
    },
    theme: {
      themeId: 'light',
      densityId: 'comfortable',
      overridePolicy: 'keep',
    },
  };
  return { ...base, ...overrides };
}

/** 生成确定性合成拓扑图（供单测与万级压测复用） */
export function generateSyntheticTopology(opts: {
  nodeCount: number;
  edgeCount: number;
  zoneCount?: number;
  seed?: number;
}): TopoDocument {
  const rand = createSeededRandom(opts.seed ?? 1337);
  const zoneCount = opts.zoneCount ?? 4;
  const nodes: NodeRecord[] = [];
  const edges: EdgeRecord[] = [];
  const positions: Record<string, [number, number]> = {};

  for (let i = 0; i < opts.nodeCount; i++) {
    const id = `n-${i}`;
    nodes.push({
      id,
      type: 'card',
      label: `Node ${i}`,
      groupId: null,
      attrs: {
        bucket: `z-${i % zoneCount}`,
        severity: i % 10 === 0 ? 'critical' : 'normal',
        load: Math.floor(rand() * 100),
      },
    });
    positions[id] = [Math.floor(rand() * 4000), Math.floor(rand() * 3000)];
  }

  for (let i = 0; i < opts.edgeCount && opts.nodeCount >= 2; i++) {
    const sIdx = Math.floor(rand() * opts.nodeCount);
    let tIdx = Math.floor(rand() * opts.nodeCount);
    if (tIdx === sIdx) tIdx = (sIdx + 1) % opts.nodeCount;
    edges.push({
      id: `e-${i}`,
      type: 'link',
      source: `n-${sIdx}`,
      target: `n-${tIdx}`,
      directed: true,
      attrs: {},
    });
  }

  const doc = createMinimalDocument({
    graph: { attrsPolicy: 'collab', nodes, edges },
  });
  doc.views[VIEW_KEY_NONE]!.positions = positions;
  return doc;
}

export {
  DEFAULT_CI_GATE_BUDGETS,
  evaluateCiGateReport,
  type CiGateBudgets,
  type CiGateEvaluation,
  type HeadlessBrowserSlaBudget,
  type HeadlessE2EReport,
  type HeadlessFunctionalCheck,
  type HeadlessStressSample,
} from './ci-gate';
export {
  runHeadlessBrowserGate,
  type HeadlessBrowserHandle,
  type HeadlessChromiumLauncher,
  type HeadlessPageHandle,
  type RunHeadlessGateOptions,
  type RunHeadlessGateResult,
} from './headless-e2e-driver';
