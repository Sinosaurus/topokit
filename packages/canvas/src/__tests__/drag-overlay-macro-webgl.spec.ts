import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTopoEngine, type I18nProvider, type TopoDocument, type TopoEngineInstance } from '@kaiyangjs/core';
import { DEFAULT_LOD_THRESHOLDS, type SnapGuide } from '@kaiyangjs/scene';
import {
  clearCanvasImageCache,
  createLruCache,
  disposeOffscreenCanvas,
  getOrLoadCanvasImage,
} from '../canvas-image-cache';
import { renderDragDynamicOverlay } from '../drag-overlay';
import { captureViewportRgbaSnapshot, exportTopologyFullGraphPng, type RasterExportDeps } from '../export-raster';
import {
  clearMacroRenderedHits,
  distanceToQuadraticBezier,
  getMacroRenderedHits,
  hitTestMacroClusterLink,
  hitTestMacroEscapeNode,
  hitTestRenderedMacroOrb,
  recordMacroRenderedHits,
} from '../macro-constellation-hits';
import {
  getMacroClusterSummary,
  hasMacroConstellationCriticalPulse,
  prepareMacroConstellationFrame,
} from '../macro-constellation-model';
import {
  adaptColorForTheme,
  compactEscapeLabel,
  computeArcControlPoint,
  drawHealthRing,
  evalQuadPoint,
  hexOrCssWithAlpha,
} from '../macro-constellation-paint';
import { renderMacroConstellationOverlay } from '../macro-constellation-render';
import { clearNodeDecorationCaches, drawNodeOverlayIcon, drawNodeUnderlay } from '../node-decorations';
import { buildPickSnapshotForDoc } from '../scene-builder';
import { EMPTY_ID_SET } from '../scene-render-cache';
import { TopoWebGL2Renderer, type WebGL2EdgeInstance, type WebGL2ShapeInstance } from '../webgl2-renderer';

interface RecordedCall {
  op: string;
  args: unknown[];
  globalAlpha: number;
  strokeStyle: unknown;
  fillStyle: unknown;
  lineWidth: number;
  lineDash: number[];
  font: string;
}

function createRecordingCtx(width = 800, height = 600) {
  let saveDepth = 0;
  let lineDash: number[] = [];
  const stack: Array<{
    globalAlpha: number;
    strokeStyle: unknown;
    fillStyle: unknown;
    lineWidth: number;
    lineDash: number[];
    font: string;
  }> = [];
  const calls: RecordedCall[] = [];
  const record = (op: string, args: unknown[]) => {
    calls.push({
      op,
      args,
      globalAlpha: ctxObj.globalAlpha,
      strokeStyle: ctxObj.strokeStyle,
      fillStyle: ctxObj.fillStyle,
      lineWidth: ctxObj.lineWidth,
      lineDash: [...lineDash],
      font: ctxObj.font,
    });
  };
  const makeGrad = () => ({ addColorStop: vi.fn() });

  const ctxObj = {
    canvas: { width, height },
    globalAlpha: 1,
    strokeStyle: '#000000' as unknown,
    fillStyle: '#000000' as unknown,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '12px system-ui, sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetY: 0,
    save() {
      saveDepth += 1;
      stack.push({
        globalAlpha: ctxObj.globalAlpha,
        strokeStyle: ctxObj.strokeStyle,
        fillStyle: ctxObj.fillStyle,
        lineWidth: ctxObj.lineWidth,
        lineDash: [...lineDash],
        font: ctxObj.font,
      });
    },
    restore() {
      saveDepth -= 1;
      const prev = stack.pop();
      if (prev) {
        ctxObj.globalAlpha = prev.globalAlpha;
        ctxObj.strokeStyle = prev.strokeStyle;
        ctxObj.fillStyle = prev.fillStyle;
        ctxObj.lineWidth = prev.lineWidth;
        lineDash = prev.lineDash;
        ctxObj.font = prev.font;
      }
    },
    setTransform(...args: unknown[]) {
      record('setTransform', args);
    },
    translate(...args: unknown[]) {
      record('translate', args);
    },
    scale(...args: unknown[]) {
      record('scale', args);
    },
    rotate(...args: unknown[]) {
      record('rotate', args);
    },
    beginPath() {
      record('beginPath', []);
    },
    closePath() {
      record('closePath', []);
    },
    moveTo(x: number, y: number) {
      record('moveTo', [x, y]);
    },
    lineTo(x: number, y: number) {
      record('lineTo', [x, y]);
    },
    quadraticCurveTo(cpx: number, cpy: number, x: number, y: number) {
      record('quadraticCurveTo', [cpx, cpy, x, y]);
    },
    arc(x: number, y: number, r: number, s: number, e: number) {
      record('arc', [x, y, r, s, e]);
    },
    ellipse(x: number, y: number, rx: number, ry: number, rot: number, s: number, e: number) {
      record('ellipse', [x, y, rx, ry, rot, s, e]);
    },
    rect(x: number, y: number, w: number, h: number) {
      record('rect', [x, y, w, h]);
    },
    roundRect(x: number, y: number, w: number, h: number, r: number | number[]) {
      record('roundRect', [x, y, w, h, r]);
    },
    fillRect(x: number, y: number, w: number, h: number) {
      record('fillRect', [x, y, w, h]);
    },
    fill(...args: unknown[]) {
      record('fill', args);
    },
    stroke(...args: unknown[]) {
      record('stroke', args);
    },
    clip() {
      record('clip', []);
    },
    setLineDash(segments: number[]) {
      lineDash = [...segments];
      record('setLineDash', [lineDash]);
    },
    fillText(text: string, x: number, y: number) {
      record('fillText', [text, x, y]);
    },
    measureText(text: string) {
      return { width: text.length * 7 };
    },
    drawImage(...args: unknown[]) {
      record('drawImage', args);
    },
    createRadialGradient() {
      return makeGrad();
    },
    createLinearGradient() {
      return makeGrad();
    },
    getImageData(_x: number, _y: number, w: number, h: number) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
  };

  return {
    ctx: ctxObj as unknown as CanvasRenderingContext2D,
    calls,
    get saveDepth() {
      return saveDepth;
    },
  };
}

const stubI18n: I18nProvider = {
  locale: 'en',
  t: (key: string, params?: Record<string, string | number>) => (params ? `${key}:${JSON.stringify(params)}` : key),
  setLocale: () => {},
  onChange: () => () => {},
} as unknown as I18nProvider;

function makeGroup(id: string, label: string): TopoDocument['groups'][number] {
  return {
    id,
    parentId: null,
    label,
    type: 'default-group',
    attrs: {},
    expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
    aggregateEdges: 'merge-by-type',
    emptyPolicy: 'keep',
  };
}

function makeDoc(overrides?: {
  nodes?: TopoDocument['graph']['nodes'];
  edges?: TopoDocument['graph']['edges'];
  groups?: TopoDocument['groups'];
  positions?: Record<string, [number, number]>;
}): TopoDocument {
  return {
    protocolVersion: '1.0',
    id: 'drag-macro-webgl-spec',
    meta: { createdAt: '2026-12-26T00:00:00Z', updatedAt: '2026-12-26T00:00:00Z', revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: overrides?.nodes ?? [
        { id: 'a', type: 'device', label: 'A', groupId: null, attrs: {} },
        { id: 'b', type: 'device', label: 'B', groupId: null, attrs: {} },
      ],
      edges: overrides?.edges ?? [{ id: 'e1', type: 'link', source: 'a', target: 'b', directed: true, attrs: {} }],
    },
    groups: overrides?.groups ?? [],
    zoneDimensions: [],
    activeView: 'default',
    views: {
      default: {
        viewKey: 'default',
        positions: overrides?.positions ?? { a: [0, 0], b: [300, 0] },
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
        layoutSeed: 3,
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
    styles: { classes: [], classAssignments: {}, overrides: {}, encodings: [] },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

function makeSnap(engine: TopoEngineInstance, zoom = 1) {
  const doc = engine.getDocument();
  const positions = doc.views[doc.activeView]!.positions as Record<string, [number, number]>;
  const snap = buildPickSnapshotForDoc(engine, doc, positions, false, {
    dragMode: 'none',
    dragDelta: { x: 0, y: 0 },
    draggingIds: [],
    draggingGroupIds: [],
    draggingBend: null,
    draggingOrtho: null,
    draggingEndpoint: null,
    resizingState: null,
    preDragGroupFrames: [],
    selection: [],
    zoom,
    edgeAnchorMode: 'edge',
  });
  return { doc, positions, snap };
}

describe('drag-overlay: rotation, badges, spacing guides, incident edges', () => {
  it('applies ctx.rotate for rotated dragged node, draws full badge fields, spacing guides, and shifts incident edges by dragDelta', () => {
    const engine = createTopoEngine();
    engine.load(
      makeDoc({
        nodes: [
          {
            id: 'a',
            type: 'device',
            label: 'Dragged',
            groupId: null,
            rotation: 60,
            attrs: {
              badges: [
                {
                  id: 'bdg',
                  text: 'HOT',
                  anchor: 'top-right',
                  shape: 'pill',
                  icon: 'warning',
                  fill: '#EF4444',
                  stroke: '#FDE047',
                  strokeWidth: 2,
                  fontSize: 11,
                  opacity: 0.7,
                },
              ],
            },
          },
          { id: 'b', type: 'device', label: 'Fixed', groupId: null, attrs: {} },
        ],
        edges: [{ id: 'e1', type: 'link', source: 'a', target: 'b', directed: true, attrs: {} }],
        positions: { a: [0, 0], b: [300, 0] },
      })
    );
    const { doc, positions, snap } = makeSnap(engine, 1);
    const guides: SnapGuide[] = [
      { kind: 'spacing-x', pos: 80, from: 20, to: 140 },
      { kind: 'spacing-y', pos: 220, from: 10, to: 90 },
    ];
    const dragDelta = { x: 50, y: 40 };
    const rec = createRecordingCtx();

    renderDragDynamicOverlay(rec.ctx, 1, {
      engine,
      cam: { tx: 0, ty: 0, zoom: 1 },
      edgeAnchorMode: 'edge',
      getI18n: () => stubI18n,
      getEffectiveLodConfig: () => DEFAULT_LOD_THRESHOLDS,
      getStaticScene: () => ({ doc, baseResolved: positions, snap }),
      dragDelta,
      curDragWorld: { x: 50, y: 40 },
      draggingIds: ['a'],
      dragDynamicNodeSet: new Set(['a']),
      dragIncidentEdgeIds: new Set(['e1']),
      preDragPositions: positions,
      preDragGroupFrames: [],
      preDragZoneFrames: [],
      dropTargetGroupId: null,
      dropTargetZoneKey: null,
      detachFromGroup: false,
      detachFromZone: false,
      activeSnapGuides: guides,
    });

    expect(rec.saveDepth).toBe(0);
    // 60 deg = PI/3
    expect(rec.calls.some((c) => c.op === 'rotate' && Math.abs((c.args[0] as number) - Math.PI / 3) < 1e-4)).toBe(true);
    // Badge full fields: opacity 0.7, stroke #FDE047, fontSize 11
    expect(
      rec.calls.some((c) => c.op === 'stroke' && c.strokeStyle === '#FDE047' && Math.abs(c.globalAlpha - 0.7) < 0.02)
    ).toBe(true);
    expect(rec.calls.some((c) => c.op === 'fillText' && c.args[0] === 'HOT' && c.font.includes('11'))).toBe(true);
    // Incident edge starts shifted right/down near node 'a' at (50, 40) (not origin (0, 0))
    const edgeMove = rec.calls.find(
      (c) =>
        c.op === 'moveTo' && (c.args[0] as number) > 40 && (c.args[0] as number) < 160 && (c.args[1] as number) > 10
    );
    expect(edgeMove).toBeDefined();
    // spacing-x & spacing-y segments + ticks
    const moves = rec.calls.filter((c) => c.op === 'moveTo').map((c) => c.args as [number, number]);
    expect(moves).toContainEqual([20, 80]);
    expect(moves).toContainEqual([220, 10]);
  });

  it('isolates throwing afterNodes plugin layers and preserves save/restore balance', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const engine = createTopoEngine();
    engine.load(makeDoc());
    engine.plugins.registerRenderLayer({
      id: 'bad-layer',
      stage: 'afterNodes',
      render: () => {
        throw new Error('boom');
      },
    });
    const { doc, positions, snap } = makeSnap(engine, 1);
    const rec = createRecordingCtx();

    renderDragDynamicOverlay(rec.ctx, 1, {
      engine,
      cam: { tx: 0, ty: 0, zoom: 1 },
      edgeAnchorMode: 'edge',
      getI18n: () => stubI18n,
      getEffectiveLodConfig: () => DEFAULT_LOD_THRESHOLDS,
      getStaticScene: () => ({ doc, baseResolved: positions, snap }),
      dragDelta: { x: 10, y: 0 },
      curDragWorld: { x: 10, y: 0 },
      draggingIds: ['a'],
      dragDynamicNodeSet: new Set(['a']),
      dragIncidentEdgeIds: new Set(['e1']),
      preDragPositions: positions,
      preDragGroupFrames: [],
      preDragZoneFrames: [],
      dropTargetGroupId: null,
      dropTargetZoneKey: null,
      detachFromGroup: false,
      detachFromZone: false,
      activeSnapGuides: [],
    });

    expect(rec.saveDepth).toBe(0);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});

describe('node-decorations: underlay shapes and overlay icons preserve save/restore balance', () => {
  it('draws rect, ellipse, polygon, rotated, and dashed underlays without throwing', () => {
    clearNodeDecorationCaches();
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const theme = engine.theme.getCurrent();
    const bounds = { x: 100, y: 100, width: 120, height: 60 };
    const configs = [
      { shape: 'rect', fill: '#1E293B', stroke: '#38BDF8', strokeWidth: 2, dash: [4, 4], rotation: 15 },
      { shape: 'ellipse', fill: 'rgba(56,189,248,0.2)', stroke: '#38BDF8', strokeWidth: 1.5 },
      { shape: 'hexagon', fill: '#0F172A', stroke: '#10B981', strokeWidth: 1.5, cornerRadius: 4 },
      { shape: 'diamond', fill: '#0F172A', stroke: '#F59E0B', strokeWidth: 1.5 },
      { shape: 'cloud', fill: '#1E293B', stroke: '#94A3B8', strokeWidth: 1 },
    ];

    for (const cfg of configs) {
      const rec = createRecordingCtx();
      drawNodeUnderlay(rec.ctx, bounds, cfg, theme, 0.85, engine);
      expect(rec.saveDepth).toBe(0);
    }
  });

  it('draws all built-in overlay icons and fallback text with balanced save/restore', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const theme = engine.theme.getCurrent();
    const bounds = { x: 100, y: 100, width: 120, height: 60 };
    const icons = ['cross', 'check', 'warning', 'ban', 'pause', 'lock', 'question', 'OK'];

    for (const icon of icons) {
      const rec = createRecordingCtx();
      drawNodeOverlayIcon(
        rec.ctx,
        bounds,
        { icon, color: '#EF4444', backdrop: '#0F172A', strokeColor: '#FFFFFF' },
        theme,
        1
      );
      expect(rec.saveDepth).toBe(0);
    }
  });
});

describe('macro-constellation: paint, hits, render, liveMetrics cache, critical pulse', () => {
  it('evaluates paint helpers with exact hand-checked values', () => {
    expect(hexOrCssWithAlpha('#38BDF8', 0.5)).toBe('rgba(56, 189, 248, 0.500)');
    expect(hexOrCssWithAlpha('#FFF', 0.25)).toBe('rgba(255, 255, 255, 0.250)');
    expect(hexOrCssWithAlpha('rgb(1,2,3)', 0.5)).toBe('rgb(1,2,3)');

    expect(evalQuadPoint(0, 0, 50, 100, 100, 0, 0)).toEqual([0, 0]);
    expect(evalQuadPoint(0, 0, 50, 100, 100, 0, 0.5)).toEqual([50, 50]);
    expect(evalQuadPoint(0, 0, 50, 100, 100, 0, 1)).toEqual([100, 0]);

    const [cx, cy] = computeArcControlPoint(0, 0, 200, 0, 100, 200, 1);
    expect(cx).toBeCloseTo(100, 3);
    expect(cy).toBeGreaterThan(0);

    expect(adaptColorForTheme('#38BDF8', true)).toBe('#0284C7');
    expect(adaptColorForTheme('#38BDF8', false)).toBe('#38BDF8');
    expect(compactEscapeLabel('East·Node-4', 'East')).toBe('Node-4');
    expect(compactEscapeLabel('Standalone', 'East')).toBe('Standalone');

    const rec = createRecordingCtx();
    drawHealthRing(
      rec.ctx,
      100,
      100,
      30,
      {
        id: 'c1',
        label: 'C1',
        cx: 0,
        cy: 0,
        worldRadius: 100,
        memberCount: 10,
        alertCount: 2,
        warnCount: 1,
        accentColor: '#38BDF8',
      },
      '#38BDF8',
      false,
      false,
      '#38BDF8'
    );
    expect(rec.calls.some((c) => c.op === 'stroke' && c.strokeStyle === '#EF4444')).toBe(true);
    expect(rec.calls.some((c) => c.op === 'stroke' && c.strokeStyle === '#F59E0B')).toBe(true);
  });

  it('hit-tests rendered escape nodes (pillBox priority), cluster links, and cluster orbs', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const { snap } = makeSnap(engine, 1);

    expect(distanceToQuadraticBezier(50, 0, 0, 0, 50, 0, 100, 0)).toBeCloseTo(0, 3);
    expect(distanceToQuadraticBezier(50, 10, 0, 0, 50, 0, 100, 0)).toBeCloseTo(10, 3);

    recordMacroRenderedHits(snap, {
      active: true,
      orbs: [
        { clusterId: 'grp:g1', groupId: 'g1', sx: 100, sy: 100, radius: 30, labelBox: { x: 70, y: 138, w: 60, h: 18 } },
      ],
      escapes: [
        {
          nodeId: 'esc1',
          clusterId: 'grp:g1',
          sx: 200,
          sy: 100,
          beaconRadius: 6,
          pillBox: { x: 210, y: 90, w: 80, h: 20 },
        },
      ],
      links: [
        {
          linkId: 'agg:mc:g1|g2',
          sourceClusterId: 'grp:g1',
          targetClusterId: 'grp:g2',
          x0: 100,
          y0: 100,
          cx: 200,
          cy: 100,
          x2: 300,
          y2: 100,
          edgeCount: 5,
        },
      ],
    });

    expect(hitTestMacroEscapeNode(snap, 250, 100)).toBe('esc1'); // inside pillBox
    expect(hitTestMacroEscapeNode(snap, 200, 100)).toBe('esc1'); // inside beacon
    expect(hitTestMacroEscapeNode(snap, 500, 500)).toBeNull();
    expect(hitTestRenderedMacroOrb(snap, 100, 100)?.groupId).toBe('g1'); // inside orb
    expect(hitTestRenderedMacroOrb(snap, 100, 146)?.groupId).toBe('g1'); // inside labelBox
    expect(hitTestMacroClusterLink(snap, 200, 102)?.linkId).toBe('agg:mc:g1|g2');

    clearMacroRenderedHits(snap);
    expect(getMacroRenderedHits(snap)).toBeUndefined();
  });

  it('renders constellation overlay, caches topology by liveMetrics.getVersion(), and detects critical pulse', () => {
    const engine = createTopoEngine();
    engine.load(
      makeDoc({
        groups: [makeGroup('g1', 'Core'), makeGroup('g2', 'Edge')],
        nodes: [
          { id: 'n1', type: 'device', label: 'Core-1', groupId: 'g1', attrs: {} },
          { id: 'n2', type: 'device', label: 'Core-2', groupId: 'g1', attrs: {} },
          { id: 'n3', type: 'device', label: 'Edge-1', groupId: 'g2', attrs: {} },
          { id: 'n4', type: 'device', label: 'Edge-2', groupId: 'g2', attrs: {} },
        ],
        edges: [
          { id: 'e1', type: 'link', source: 'n1', target: 'n3', directed: true, attrs: {} },
          { id: 'e2', type: 'link', source: 'n2', target: 'n4', directed: true, attrs: {} },
        ],
        positions: { n1: [0, 0], n2: [80, 60], n3: [500, 0], n4: [580, 60] },
      })
    );
    const { doc, snap } = makeSnap(engine, 0.2);
    const groupById = new Map(doc.groups.map((g) => [g.id, g]));
    const rawConfig = { minNodeCount: 2, enableVisualEscape: true, showClusterBubbles: true };

    const f1 = prepareMacroConstellationFrame({
      rawConfig,
      zoom: 0.2,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc,
      engine,
      zoneList: [],
      snapshot: snap,
      groupById,
      isLightTheme: false,
      hasLiveMetrics: false,
    })!;
    expect(f1.hasCriticalAlerts).toBe(false);
    expect(
      hasMacroConstellationCriticalPulse({
        rawConfig,
        zoom: 0.2,
        lodCfg: DEFAULT_LOD_THRESHOLDS,
        doc,
        engine,
        snapshot: snap,
      })
    ).toBe(false);

    // Same version -> cached cluster array reference reused
    const f1Again = prepareMacroConstellationFrame({
      rawConfig,
      zoom: 0.2,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc,
      engine,
      zoneList: [],
      snapshot: snap,
      groupById,
      isLightTheme: false,
      hasLiveMetrics: false,
    })!;
    expect(f1Again.clusters).toBe(f1.clusters);

    // Patch liveMetrics -> version bump invalidates topology cache and flags critical alert
    engine.liveMetrics.setNode('n1', { status: 'critical' });
    const f2 = prepareMacroConstellationFrame({
      rawConfig,
      zoom: 0.2,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc,
      engine,
      zoneList: [],
      snapshot: snap,
      groupById,
      isLightTheme: false,
      hasLiveMetrics: true,
    })!;
    expect(f2.clusters).not.toBe(f1.clusters);
    expect(f2.hasCriticalAlerts).toBe(true);
    expect(f2.totalAlertCount).toBe(1);
    expect(getMacroClusterSummary(snap, 'g1')?.alertCount).toBe(1);
    expect(
      hasMacroConstellationCriticalPulse({
        rawConfig,
        zoom: 0.2,
        lodCfg: DEFAULT_LOD_THRESHOLDS,
        doc,
        engine,
        snapshot: snap,
      })
    ).toBe(true);

    // Render full overlay in dark mode and record hits
    const rec = createRecordingCtx();
    renderMacroConstellationOverlay({
      ctx: rec.ctx,
      opts: { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 200, ty: 200, zoom: 0.2, includeOverlays: true },
      frame: f2,
      snapshot: snap,
      isLightTheme: false,
      flowPhase: 0.3,
      selectedSet: EMPTY_ID_SET,
      dimSet: EMPTY_ID_SET,
    });
    expect(rec.saveDepth).toBe(0);
    const hits = getMacroRenderedHits(snap);
    expect(hits?.active).toBe(true);
    expect(hits?.orbs.length).toBe(2);
    expect(hits?.links.length).toBe(1);
    expect(hits?.escapes.length).toBe(1);
  });
});

describe('export-raster: viewport snapshot and tiled full-graph PNG export', () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;

  afterEach(() => {
    (globalThis as unknown as { document?: unknown }).document = origDoc;
    (globalThis as unknown as { window?: unknown }).window = origWin;
  });

  function installDomMocks(ctx: CanvasRenderingContext2D | null, dpr = 2) {
    (globalThis as unknown as { window: unknown }).window = { devicePixelRatio: dpr };
    (globalThis as unknown as { document: unknown }).document = {
      createElement: (tag: string) => {
        if (tag !== 'canvas') throw new Error(`unexpected tag ${tag}`);
        return {
          width: 0,
          height: 0,
          getContext: () => ctx,
        };
      },
    };
  }

  it('captureViewportRgbaSnapshot handles null guards and returns scaled RGBA buffer', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const drawSceneOnContext = vi.fn();
    const rec = createRecordingCtx();
    installDomMocks(rec.ctx, 2);

    const baseDeps: RasterExportDeps = {
      getEngine: () => engine,
      getContainer: () => ({ clientWidth: 400, clientHeight: 300 }) as HTMLDivElement,
      getCamera: () => ({ tx: 10, ty: 20, zoom: 1.5 }),
      getI18n: () => stubI18n,
      getTelemetry: () => ({ record: vi.fn() }) as never,
      computeEffectivePositions: (doc) => ({
        positions: doc.views[doc.activeView]!.positions as Record<string, [number, number]>,
        zones: [],
      }),
      buildPickSnapshot: () => makeSnap(engine, 1).snap,
      drawSceneOnContext,
    };

    expect(captureViewportRgbaSnapshot({ ...baseDeps, getContainer: () => null })).toBeNull();
    expect(captureViewportRgbaSnapshot({ ...baseDeps, getEngine: () => null })).toBeNull();

    const snap = captureViewportRgbaSnapshot(baseDeps)!;
    expect(snap.width).toBe(800);
    expect(snap.height).toBe(600);
    expect(snap.rgba.byteLength).toBe(800 * 600 * 4);
    expect(drawSceneOnContext).toHaveBeenCalledWith(
      rec.ctx,
      expect.objectContaining({ pixelWidth: 800, pixelHeight: 600, dpr: 2, includeOverlays: false })
    );

    installDomMocks(null, 1);
    expect(captureViewportRgbaSnapshot(baseDeps)).toBeNull();
  });

  it('exportTopologyFullGraphPng computes bounds, rasterizes tiles, and records exportMs telemetry', async () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const rec = createRecordingCtx();
    installDomMocks(rec.ctx, 1);
    const recordTelemetry = vi.fn();
    const drawSceneOnContext = vi.fn();

    const deps: RasterExportDeps = {
      getEngine: () => engine,
      getContainer: () => ({ clientWidth: 400, clientHeight: 300 }) as HTMLDivElement,
      getCamera: () => ({ tx: 0, ty: 0, zoom: 1 }),
      getI18n: () => stubI18n,
      getTelemetry: () => ({ record: recordTelemetry }) as never,
      computeEffectivePositions: (doc) => ({
        positions: doc.views[doc.activeView]!.positions as Record<string, [number, number]>,
        zones: [],
      }),
      buildPickSnapshot: () => makeSnap(engine, 1).snap,
      drawSceneOnContext,
    };

    expect(await exportTopologyFullGraphPng({ ...deps, getEngine: () => null })).toBeNull();

    const result = await exportTopologyFullGraphPng(deps, { scale: 1, padding: 20, watermark: 'TEST WM' });
    expect(result).not.toBeNull();
    expect(result!.png.length).toBeGreaterThan(8);
    // PNG magic signature: 89 50 4E 47 0D 0A 1A 0A
    expect(Array.from(result!.png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(drawSceneOnContext).toHaveBeenCalled();
    expect(drawSceneOnContext.mock.calls[0]![1].watermark?.text).toBe('TEST WM');
    expect(recordTelemetry).toHaveBeenCalledWith('exportMs', expect.any(Number));
  });
});

describe('canvas-image-cache: Image loading, error handling, LRU eviction, clear', () => {
  const origImage = (globalThis as { Image?: unknown }).Image;

  afterEach(() => {
    clearCanvasImageCache();
    (globalThis as { Image?: unknown }).Image = origImage;
  });

  it('evicts oldest LRU entry, disposes offscreen canvas, and caches image load/error states', () => {
    const evicted: string[] = [];
    const lru = createLruCache<string, string>(2, (v) => evicted.push(v));
    lru.set('k1', 'v1');
    lru.set('k2', 'v2');
    lru.get('k1');
    lru.set('k3', 'v3');
    expect(evicted).toEqual(['v2']);

    const mockCanvas = { width: 512, height: 256 } as HTMLCanvasElement;
    disposeOffscreenCanvas(mockCanvas);
    expect(mockCanvas.width).toBe(1);
    expect(mockCanvas.height).toBe(1);

    const created: Array<{ src: string; crossOrigin?: string; onload?: () => void; onerror?: () => void }> = [];
    (globalThis as { Image: unknown }).Image = class MockImage {
      crossOrigin?: string;
      onload?: () => void;
      onerror?: () => void;
      src = '';
      constructor() {
        created.push(this);
      }
    };

    expect(getOrLoadCanvasImage('')).toBeNull();

    const cb = vi.fn();
    const e1 = getOrLoadCanvasImage('https://example.com/a.png', cb)!;
    expect(e1.status).toBe('loading');
    expect(created[0]!.crossOrigin).toBe('anonymous');
    created[0]!.onload!();
    expect(e1.status).toBe('loaded');
    expect(cb).toHaveBeenCalledTimes(1);

    // Cache hit does not allocate a new Image
    expect(getOrLoadCanvasImage('https://example.com/a.png')).toBe(e1);
    expect(created).toHaveLength(1);

    // Data URI does not set crossOrigin; onerror marks error and drops listeners
    const errCb = vi.fn();
    const eData = getOrLoadCanvasImage('data:image/png;base64,AA==', errCb)!;
    expect(created[1]!.crossOrigin).toBeUndefined();
    created[1]!.onerror!();
    expect(eData.status).toBe('error');
    expect(errCb).not.toHaveBeenCalled();

    // Clearing cache forces fresh load
    clearCanvasImageCache();
    getOrLoadCanvasImage('https://example.com/a.png');
    expect(created).toHaveLength(3);
  });
});

function createMockWebGL2Context(options?: { failShaderCompile?: boolean }) {
  let lost = false;
  let nextId = 1;
  const deleted = { vaos: 0, buffers: 0, programs: 0, shaders: 0 };
  const shaders: Array<{ type: number; source: string }> = [];
  const instancedCalls: Array<{ mode: number; first: number; count: number; instanceCount: number }> = [];
  const viewports: Array<[number, number, number, number]> = [];
  const clearColors: Array<[number, number, number, number]> = [];

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    DYNAMIC_DRAW: 0x88e8,
    FLOAT: 0x1406,
    BLEND: 0x0be2,
    SRC_ALPHA: 0x0302,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    COLOR_BUFFER_BIT: 0x4000,
    TRIANGLE_STRIP: 0x0005,
    createShader: (type: number) => ({ id: nextId++, type }),
    shaderSource: (s: { type: number }, src: string) => {
      shaders.push({ type: s.type, source: src });
    },
    compileShader: vi.fn(),
    getShaderParameter: () => !options?.failShaderCompile,
    getShaderInfoLog: () => (options?.failShaderCompile ? 'mock compile error' : ''),
    deleteShader: () => {
      deleted.shaders += 1;
    },
    createProgram: () => ({ id: nextId++ }),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    deleteProgram: () => {
      deleted.programs += 1;
    },
    getUniformLocation: (_prog: unknown, name: string) => ({ name }),
    createBuffer: () => ({ id: nextId++ }),
    deleteBuffer: () => {
      deleted.buffers += 1;
    },
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    bufferSubData: vi.fn(),
    createVertexArray: () => ({ id: nextId++ }),
    deleteVertexArray: () => {
      deleted.vaos += 1;
    },
    bindVertexArray: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    vertexAttribDivisor: vi.fn(),
    enable: vi.fn(),
    blendFunc: vi.fn(),
    useProgram: vi.fn(),
    uniform2f: vi.fn(),
    uniform3f: vi.fn(),
    uniform1f: vi.fn(),
    viewport: (x: number, y: number, w: number, h: number) => viewports.push([x, y, w, h]),
    clearColor: (r: number, g: number, b: number, a: number) => clearColors.push([r, g, b, a]),
    clear: vi.fn(),
    drawArraysInstanced: (mode: number, first: number, count: number, instanceCount: number) => {
      instancedCalls.push({ mode, first, count, instanceCount });
    },
    isContextLost: () => lost,
    setContextLost: (v: boolean) => {
      lost = v;
    },
  };

  return {
    gl: gl as unknown as WebGL2RenderingContext,
    setLost: (v: boolean) => {
      lost = v;
    },
    deleted,
    shaders,
    instancedCalls,
    viewports,
    clearColors,
  };
}

function createMockWebGLCanvas(gl: WebGL2RenderingContext | null) {
  const listeners = new Map<string, Set<(e: Event) => void>>();
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => gl,
    addEventListener: (type: string, fn: (e: Event) => void) => {
      let s = listeners.get(type);
      if (!s) {
        s = new Set();
        listeners.set(type, s);
      }
      s.add(fn);
    },
    removeEventListener: (type: string, fn: (e: Event) => void) => {
      listeners.get(type)?.delete(fn);
    },
    dispatch: (type: string) => {
      let prevented = false;
      const ev = {
        preventDefault: () => {
          prevented = true;
        },
      } as unknown as Event;
      listeners.get(type)?.forEach((fn) => fn(ev));
      return prevented;
    },
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
  };
  return canvas as unknown as HTMLCanvasElement & {
    dispatch: (type: string) => boolean;
    listenerCount: (type: string) => number;
  };
}

describe('webgl2-renderer: init, shader padding, batches, context loss, dispose', () => {
  it('initializes shaders with stroke-width culling padding, uploads/draws 3 batches, resizes, and disposes GL resources', () => {
    const mock = createMockWebGL2Context();
    const canvas = createMockWebGLCanvas(mock.gl);
    const renderer = new TopoWebGL2Renderer(canvas);

    // Verify EDGE_VS and SHAPE_VS include stroke width padding in culling bounds
    const edgeVs = mock.shaders.find((s) => s.source.includes('edgePadPx'));
    const shapeVs = mock.shaders.find((s) => s.source.includes('shapePadPx'));
    expect(edgeVs?.source).toContain('max(0.5, aStyle.x * uCamera.z * 0.5) + 2.0');
    expect(shapeVs?.source).toContain('aParams.y * uCamera.z + 2.0');

    const shape: WebGL2ShapeInstance = {
      cx: 100,
      cy: 100,
      w: 80,
      h: 40,
      radius: 6,
      strokeWidth: 2,
      shapeKind: 0,
      fill: [0.1, 0.2, 0.3, 1],
      stroke: [0.2, 0.7, 0.9, 1],
    };
    const edge: WebGL2EdgeInstance = {
      p0x: 0,
      p0y: 0,
      p1x: 50,
      p1y: 20,
      p2x: 100,
      p2y: 0,
      width: 2,
      dashPeriod: 8,
      color: [0.5, 0.6, 0.7, 1],
    };

    const ok = renderer.render({
      cssWidth: 640,
      cssHeight: 480,
      dpr: 2,
      camera: { tx: 10, ty: 20, zoom: 1 },
      clearColor: [0.04, 0.06, 0.1, 1],
      bgShapes: [shape],
      edges: [edge, edge],
      fgShapes: [shape, shape, shape],
    });

    expect(ok).toBe(true);
    expect(canvas.width).toBe(1280);
    expect(canvas.height).toBe(960);
    expect(mock.viewports).toEqual([[0, 0, 1280, 960]]);
    expect(mock.instancedCalls.map((c) => c.instanceCount)).toEqual([1, 2, 3]);

    // Dispose frees 3 VAOs, 5 buffers, 2 programs and removes context event listeners
    renderer.dispose();
    expect(mock.deleted).toEqual({ vaos: 3, buffers: 5, programs: 2, shaders: 4 });
    expect(canvas.listenerCount('webglcontextlost')).toBe(0);
    expect(canvas.listenerCount('webglcontextrestored')).toBe(0);
    expect(
      renderer.render({
        cssWidth: 100,
        cssHeight: 100,
        dpr: 1,
        camera: { tx: 0, ty: 0, zoom: 1 },
        clearColor: [0, 0, 0, 1],
        bgShapes: [],
        edges: [],
        fgShapes: [],
      })
    ).toBe(false);
  });

  it('handles webglcontextlost/restored and guards on gl.isContextLost()', () => {
    const mock = createMockWebGL2Context();
    const canvas = createMockWebGLCanvas(mock.gl);
    const onLost = vi.fn();
    const onRestored = vi.fn();
    const renderer = new TopoWebGL2Renderer(canvas, { onContextLost: onLost, onContextRestored: onRestored });

    const prevented = canvas.dispatch('webglcontextlost');
    expect(prevented).toBe(true);
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(renderer.isLost()).toBe(true);
    expect(
      renderer.render({
        cssWidth: 400,
        cssHeight: 300,
        dpr: 1,
        camera: { tx: 0, ty: 0, zoom: 1 },
        clearColor: [0, 0, 0, 1],
        bgShapes: [],
        edges: [],
        fgShapes: [],
      })
    ).toBe(false);

    canvas.dispatch('webglcontextrestored');
    expect(onRestored).toHaveBeenCalledTimes(1);
    expect(renderer.isLost()).toBe(false);
    expect(
      renderer.render({
        cssWidth: 400,
        cssHeight: 300,
        dpr: 1,
        camera: { tx: 0, ty: 0, zoom: 1 },
        clearColor: [0, 0, 0, 1],
        bgShapes: [],
        edges: [],
        fgShapes: [],
      })
    ).toBe(true);

    // Raw gl.isContextLost() guard prevents draw & delete calls during dispose
    mock.setLost(true);
    expect(renderer.isLost()).toBe(true);
    const deletedBefore = { ...mock.deleted };
    renderer.dispose();
    expect(mock.deleted.vaos).toBe(deletedBefore.vaos);
    expect(mock.deleted.buffers).toBe(deletedBefore.buffers);
  });

  it('throws E_WEBGL2_SHADER on shader compile failure and E_BACKEND_UNAVAILABLE when context is missing', () => {
    const badCanvas = createMockWebGLCanvas(null);
    expect(() => new TopoWebGL2Renderer(badCanvas)).toThrow(/E_BACKEND_UNAVAILABLE/);

    const failMock = createMockWebGL2Context({ failShaderCompile: true });
    const failCanvas = createMockWebGLCanvas(failMock.gl);
    expect(() => new TopoWebGL2Renderer(failCanvas)).toThrow(/E_WEBGL2_SHADER.*mock compile error/);
    expect(failMock.deleted.shaders).toBe(1);
  });
});
