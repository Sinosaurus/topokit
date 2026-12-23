import {
  TOPO_PROTOCOL_VERSION,
  VIEW_KEY_NONE,
  type BuiltinLocaleId,
  type ElementId,
  type TelemetrySnapshot,
  type TopoDocument,
  type TopoEngineInstance,
} from '@nova-cbb/topo-core';
import type { TiledPngExportResult } from '@nova-cbb/topo-export-png';
import { resolveNodeTemplateSize } from '@nova-cbb/topo-scene';
import type { ActiveRenderBackend, InteractionMode, RendererPreference } from '@nova-cbb/topo-vue';

export interface E2EBridgeBindings {
  getEngine: () => TopoEngineInstance | null;
  getActiveBackend: () => ActiveRenderBackend;
  getLocale: () => BuiltinLocaleId;
  getThemeId: () => 'dark' | 'light';
  getZoneDim: () => string | null;
  getSelection: () => readonly ElementId[];
  getInteractionMode?: () => InteractionMode;
  setInteractionMode?: (mode: InteractionMode) => void;
  getSceneMetrics?: () => {
    positions: Record<string, [number, number]>;
    camera: { tx: number; ty: number; zoom: number };
  } | null;
  worldToScreen?: (worldPt: { x: number; y: number }) => { x: number; y: number };
  getTelemetrySnapshot: () => TelemetrySnapshot | null;
  setRenderer: (pref: RendererPreference) => void;
  setLocale: (loc: BuiltinLocaleId) => void;
  setTheme: (theme: 'dark' | 'light') => void;
  setCamera: (next: { tx?: number; ty?: number; zoom?: number }) => void;
  fitView: () => void;
  exportFullGraphPng: (opts?: {
    scale?: number;
    bandHeight?: number;
    maxTileWidth?: number;
  }) => Promise<TiledPngExportResult | null>;
  notifyDataChanged: () => void;
}

export interface PanZoomBenchmarkResult {
  backend: ActiveRenderBackend;
  frames: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  avgFps: number;
}

export interface TopoKitE2EHandle {
  getState(): {
    activeBackend: ActiveRenderBackend;
    locale: BuiltinLocaleId;
    themeId: 'dark' | 'light';
    zoneDim: string | null;
    selectedIds: readonly ElementId[];
    nodeCount: number;
    edgeCount: number;
    groupCount: number;
    telemetry: TelemetrySnapshot | null;
  };
  setRenderer(pref: RendererPreference): Promise<ActiveRenderBackend>;
  setLocale(loc: BuiltinLocaleId): Promise<string>;
  setTheme(theme: 'dark' | 'light'): Promise<string>;
  loadSyntheticScale(opts: { nodeCount: number; edgeCount: number; seed?: number }): Promise<{
    loadMs: number;
    nodeCount: number;
    edgeCount: number;
  }>;
  runPanZoomBenchmark(opts?: { frames?: number; backend?: RendererPreference }): Promise<PanZoomBenchmarkResult>;
  runTiledPngBenchmark(opts?: { scale?: number }): Promise<{
    durationMs: number;
    byteLength: number;
    width: number;
    height: number;
    dpi: number;
    bandCount: number;
    tileCount: number;
    clamped: boolean;
    hasPngSignature: boolean;
  }>;
  runA11yKeyboardCheck(): Promise<{
    hasRegionRole: boolean;
    ariaLabel: string;
    hasLiveRegion: boolean;
    tabSelectedId: string | null;
    movedDeltaX: number;
    undoRestored: boolean;
    escapeCleared: boolean;
  }>;
  runEdgeConnectCheck(): Promise<{
    portDragCreated: boolean;
    portDragUndone: boolean;
    connectModeCreated: boolean;
    connectModeUndone: boolean;
    detail: string;
  }>;
}

declare global {
  interface Window {
    __TOPOKIT_E2E__?: TopoKitE2EHandle;
  }
}

function nextFrames(count = 2): Promise<void> {
  return new Promise((resolve) => {
    let left = count;
    const step = () => {
      left -= 1;
      if (left <= 0) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return Math.round((sorted[idx] ?? 0) * 1000) / 1000;
}

function buildSyntheticStressDoc(nodeCount: number, edgeCount: number, seed = 42): TopoDocument {
  let state = seed >>> 0;
  const rand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const cols = Math.max(4, Math.ceil(Math.sqrt(nodeCount)));
  const nodes: TopoDocument['graph']['nodes'] = [];
  const edges: TopoDocument['graph']['edges'] = [];
  const positions: Record<string, [number, number]> = {};
  const deviceTypes = ['router', 'firewall', 'switch', 'server'] as const;
  const statuses = ['up', 'up', 'up', 'degraded', 'down'] as const;

  for (let i = 0; i < nodeCount; i++) {
    const id = `bench-n-${i}`;
    const col = i % cols;
    const row = Math.floor(i / cols);
    nodes.push({
      id,
      type: 'device-card',
      label: `Node-${i}`,
      groupId: null,
      attrs: {
        deviceType: deviceTypes[i % deviceTypes.length]!,
        mgmtIp: `10.${(i >> 8) & 255}.${(i >> 4) & 15}.${i & 255 || 1}`,
        status: statuses[i % statuses.length]!,
        alarmCount: i % 17 === 0 ? 2 : 0,
        metrics: { cpu: Math.floor(rand() * 100) },
      },
    });
    positions[id] = [col * 220 + (rand() - 0.5) * 30, row * 120 + (rand() - 0.5) * 20];
  }

  for (let i = 0; i < edgeCount && nodeCount >= 2; i++) {
    const sIdx = i % nodeCount;
    const tIdx = (sIdx + 1 + Math.floor(rand() * Math.min(12, nodeCount - 1))) % nodeCount;
    edges.push({
      id: `bench-e-${i}`,
      type: i % 3 === 0 ? 'logical-link' : 'physical-link',
      source: `bench-n-${sIdx}`,
      target: `bench-n-${tIdx}`,
      directed: i % 2 === 0,
      attrs: {},
    });
  }

  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: `bench-${nodeCount}n-${edgeCount}e`,
    meta: {
      title: `Stress Benchmark (${nodeCount} nodes / ${edgeCount} edges)`,
      createdAt: '2026-12-12T00:00:00Z',
      updatedAt: '2026-12-12T00:00:00Z',
      revision: 1,
    },
    graph: { attrsPolicy: 'collab', nodes, edges },
    zoneDimensions: [],
    activeView: VIEW_KEY_NONE,
    groups: [],
    views: {
      [VIEW_KEY_NONE]: {
        viewKey: VIEW_KEY_NONE,
        positions,
        pinned: {},
        layoutSpec: {
          root: { algorithm: 'grid' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 120,
            stability: 0.85,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: seed,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: false,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 8,
        },
      },
    },
    styles: { classes: [], encodings: [], classAssignments: {}, overrides: {} },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

export function installE2EBridge(bindings: E2EBridgeBindings): () => void {
  const handle: TopoKitE2EHandle = {
    getState() {
      const eng = bindings.getEngine();
      const doc = eng?.getDocument();
      return {
        activeBackend: bindings.getActiveBackend(),
        locale: bindings.getLocale(),
        themeId: bindings.getThemeId(),
        zoneDim: bindings.getZoneDim(),
        selectedIds: bindings.getSelection(),
        nodeCount: doc?.graph.nodes.length ?? 0,
        edgeCount: doc?.graph.edges.length ?? 0,
        groupCount: doc?.groups.length ?? 0,
        telemetry: bindings.getTelemetrySnapshot(),
      };
    },

    async setRenderer(pref) {
      bindings.setRenderer(pref);
      await nextFrames(3);
      return bindings.getActiveBackend();
    },

    async setLocale(loc) {
      bindings.setLocale(loc);
      await nextFrames(2);
      const root = document.querySelector('.topo-view-root');
      return root?.getAttribute('aria-label') ?? '';
    },

    async setTheme(theme) {
      bindings.setTheme(theme);
      await nextFrames(2);
      return bindings.getThemeId();
    },

    async loadSyntheticScale(opts) {
      const eng = bindings.getEngine();
      if (!eng) throw new Error('Engine not ready');
      const doc = buildSyntheticStressDoc(opts.nodeCount, opts.edgeCount, opts.seed ?? 42);
      const t0 = performance.now();
      eng.load(doc);
      bindings.notifyDataChanged();
      bindings.fitView();
      await nextFrames(3);
      return {
        loadMs: Math.round((performance.now() - t0) * 100) / 100,
        nodeCount: doc.graph.nodes.length,
        edgeCount: doc.graph.edges.length,
      };
    },

    async runPanZoomBenchmark(opts) {
      const frames = Math.max(10, opts?.frames ?? 40);
      if (opts?.backend) {
        bindings.setRenderer(opts.backend);
        await nextFrames(3);
      }

      const durations: number[] = [];
      let prevTs = performance.now();

      for (let i = 0; i < frames; i++) {
        const angle = (i / frames) * Math.PI * 2;
        const zoom = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(angle));
        const tx = 120 + Math.cos(angle) * 260;
        const ty = 100 + Math.sin(angle) * 180;
        bindings.setCamera({ tx, ty, zoom });
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const now = performance.now();
        durations.push(now - prevTs);
        prevTs = now;
      }

      const sorted = [...durations].sort((a, b) => a - b);
      const mean = durations.reduce((s, v) => s + v, 0) / durations.length;
      return {
        backend: bindings.getActiveBackend(),
        frames,
        p50Ms: quantile(sorted, 0.5),
        p95Ms: quantile(sorted, 0.95),
        p99Ms: quantile(sorted, 0.99),
        maxMs: quantile(sorted, 1),
        avgFps: mean > 0 ? Math.round((1000 / mean) * 10) / 10 : 0,
      };
    },

    async runTiledPngBenchmark(opts) {
      const t0 = performance.now();
      const res = await bindings.exportFullGraphPng({ scale: opts?.scale ?? 2 });
      const durationMs = Math.round((performance.now() - t0) * 100) / 100;
      if (!res) throw new Error('exportFullGraphPng returned null');
      const sig = Array.from(res.png.subarray(0, 8));
      const hasPngSignature =
        sig.length === 8 &&
        sig[0] === 137 &&
        sig[1] === 80 &&
        sig[2] === 78 &&
        sig[3] === 71 &&
        sig[4] === 13 &&
        sig[5] === 10 &&
        sig[6] === 26 &&
        sig[7] === 10;
      return {
        durationMs,
        byteLength: res.png.byteLength,
        width: res.plan.width,
        height: res.plan.height,
        dpi: res.plan.dpi,
        bandCount: res.bandCount,
        tileCount: res.tileCount,
        clamped: res.plan.clamped,
        hasPngSignature,
      };
    },

    async runA11yKeyboardCheck() {
      const eng = bindings.getEngine();
      const root = document.querySelector<HTMLElement>('.topo-view-root');
      if (!eng || !root) throw new Error('TopoView root not mounted');

      const hasRegionRole = root.getAttribute('role') === 'region';
      const ariaLabel = root.getAttribute('aria-label') ?? '';
      const hasLiveRegion = Boolean(root.querySelector('[role="status"][aria-live="polite"]'));

      eng.selection.clear();
      root.focus();
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      await nextFrames(1);

      const tabSelectedId = eng.selection.getIds()[0] ?? null;
      const viewKey = eng.state.activeView;
      const beforePos = tabSelectedId ? eng.state.getView(viewKey)?.positions[tabSelectedId] : undefined;
      const beforeX = beforePos?.[0] ?? 0;

      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      await nextFrames(1);
      const afterPos = tabSelectedId ? eng.state.getView(viewKey)?.positions[tabSelectedId] : undefined;
      const movedDeltaX = (afterPos?.[0] ?? 0) - beforeX;

      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
      await nextFrames(1);
      const undoPos = tabSelectedId ? eng.state.getView(viewKey)?.positions[tabSelectedId] : undefined;
      const undoRestored = Math.abs((undoPos?.[0] ?? 0) - beforeX) < 0.01;

      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await nextFrames(1);
      const escapeCleared = eng.selection.getIds().length === 0;

      return {
        hasRegionRole,
        ariaLabel,
        hasLiveRegion,
        tabSelectedId,
        movedDeltaX,
        undoRestored,
        escapeCleared,
      };
    },

    async runEdgeConnectCheck() {
      const eng = bindings.getEngine();
      const canvas =
        document.querySelector<HTMLCanvasElement>('.topo-view-root canvas:last-of-type') ??
        document.querySelector<HTMLCanvasElement>('.topo-view-root canvas');
      if (!eng || !canvas) throw new Error('TopoView canvas not mounted');
      const metrics = bindings.getSceneMetrics?.();
      if (!metrics || !bindings.worldToScreen) {
        throw new Error('Scene metrics or worldToScreen unavailable');
      }

      const doc = eng.getDocument();
      const collapsed = eng.groups.getCollapsedIds();
      const visibleNodes = doc.graph.nodes.filter((n) => {
        if (n.visible === false) return false;
        if (!metrics.positions[n.id]) return false;
        if (n.groupId && collapsed.has(n.groupId)) return false;
        return true;
      });
      if (visibleNodes.length < 2) {
        return {
          portDragCreated: false,
          portDragUndone: false,
          connectModeCreated: false,
          connectModeUndone: false,
          detail: 'visible nodes < 2',
        };
      }

      const src = visibleNodes[0]!;
      const tgt = visibleNodes[1]!;
      const sp = metrics.positions[src.id]!;
      const tp = metrics.positions[tgt.id]!;
      const sz = resolveNodeTemplateSize(
        eng.plugins.getNodeTemplate(src.type),
        undefined,
        src.attrs as Record<string, unknown>
      );
      const rect = canvas.getBoundingClientRect();
      const toClient = (world: { x: number; y: number }) => {
        const sc = bindings.worldToScreen!(world);
        return { x: rect.left + sc.x, y: rect.top + sc.y };
      };
      const dragCanvas = async (fromW: { x: number; y: number }, toW: { x: number; y: number }) => {
        const from = toClient(fromW);
        const to = toClient(toW);
        const mid = { x: (from.x + to.x) * 0.5, y: (from.y + to.y) * 0.5 };
        canvas.dispatchEvent(
          new PointerEvent('pointermove', { clientX: from.x, clientY: from.y, pointerId: 1, bubbles: true })
        );
        await nextFrames(2);
        canvas.dispatchEvent(
          new PointerEvent('pointerdown', { clientX: from.x, clientY: from.y, button: 0, pointerId: 1, bubbles: true })
        );
        await nextFrames(1);
        canvas.dispatchEvent(
          new PointerEvent('pointermove', { clientX: mid.x, clientY: mid.y, pointerId: 1, bubbles: true })
        );
        canvas.dispatchEvent(
          new PointerEvent('pointermove', { clientX: to.x, clientY: to.y, pointerId: 1, bubbles: true })
        );
        canvas.dispatchEvent(
          new PointerEvent('pointerup', { clientX: to.x, clientY: to.y, button: 0, pointerId: 1, bubbles: true })
        );
        await nextFrames(2);
      };

      const prevMode = bindings.getInteractionMode?.() ?? 'select';
      const baseEdges = eng.getDocument().graph.edges.length;
      eng.selection.clear();

      // 1) select + connectable: hover node and drag from right port midpoint
      bindings.setInteractionMode?.('select');
      await nextFrames(2);
      await dragCanvas({ x: sp[0], y: sp[1] }, { x: sp[0], y: sp[1] });
      const rightPortWorld = { x: sp[0] + sz.width * 0.5, y: sp[1] };
      await dragCanvas(rightPortWorld, { x: tp[0], y: tp[1] });
      const portDragCreated = eng.getDocument().graph.edges.length === baseEdges + 1;
      if (portDragCreated) {
        eng.history.undo();
        await nextFrames(2);
      }
      const portDragUndone = eng.getDocument().graph.edges.length === baseEdges;

      // 2) interactionMode='connect': drag directly from node center to target center
      bindings.setInteractionMode?.('connect');
      await nextFrames(2);
      await dragCanvas({ x: sp[0], y: sp[1] }, { x: tp[0], y: tp[1] });
      const connectModeCreated = eng.getDocument().graph.edges.length === baseEdges + 1;
      if (connectModeCreated) {
        eng.history.undo();
        await nextFrames(2);
      }
      const connectModeUndone = eng.getDocument().graph.edges.length === baseEdges;

      bindings.setInteractionMode?.(prevMode);
      eng.selection.clear();
      await nextFrames(1);

      return {
        portDragCreated,
        portDragUndone,
        connectModeCreated,
        connectModeUndone,
        detail: `${src.id}→${tgt.id} port=${portDragCreated}/${portDragUndone} mode=${connectModeCreated}/${connectModeUndone}`,
      };
    },
  };

  window.__TOPOKIT_E2E__ = handle;
  return () => {
    if (window.__TOPOKIT_E2E__ === handle) {
      delete window.__TOPOKIT_E2E__;
    }
  };
}
