import { describe, expect, it, vi } from 'vitest';
import {
  createHighlightLens,
  createTopoEngine,
  type ElementId,
  type I18nProvider,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import { DEFAULT_LOD_THRESHOLDS, resolveViewProjection, type SnapGuide } from '@kaiyangjs/scene';
import { resolveFlowPalette } from '../canvas-primitives';
import { buildPickSnapshotForDoc } from '../scene-builder';
import { drawCollapsedGroupNodeCard } from '../scene-collapsed-group';
import { renderSceneEdges } from '../scene-edges';
import { getOrCreateSnapshotEdgeCache } from '../scene-edges-cache';
import { renderFixedAndSeparatedNodes } from '../scene-fixed-nodes';
import { drawEvaluatedSceneNode, type NodeRenderSharedContext } from '../scene-node-primitives';
import { renderSceneOverlaysAndWatermark, renderZonesAndGroups } from '../scene-overlays';
import { EMPTY_ID_SET } from '../scene-render-cache';
import { renderSceneOnContext, type SceneRendererDeps } from '../scene-renderer';
import { prepareMacroConstellationFrame } from '../macro-constellation-model';
import type { WebGL2EdgeInstance, WebGL2ShapeInstance } from '../webgl2-renderer';

interface RecordedCall {
  op: string;
  args: unknown[];
  globalAlpha: number;
  strokeStyle: unknown;
  fillStyle: unknown;
  lineWidth: number;
  lineDash: number[];
  font: string;
  globalCompositeOperation: string;
}

function createRecordingCanvasCtx(width = 800, height = 600) {
  let saveDepth = 0;
  let maxSaveDepth = 0;
  let saveCount = 0;
  let restoreCount = 0;
  let lineDash: number[] = [];
  const stateStack: Array<{
    globalAlpha: number;
    strokeStyle: unknown;
    fillStyle: unknown;
    lineWidth: number;
    lineDash: number[];
    font: string;
    globalCompositeOperation: string;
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
      globalCompositeOperation: ctxObj.globalCompositeOperation,
    });
  };

  const makeGradient = () => ({
    addColorStop: vi.fn(),
  });

  const ctxObj = {
    canvas: { width, height },
    globalAlpha: 1,
    strokeStyle: '#000000' as unknown,
    fillStyle: '#000000' as unknown,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    font: '12px system-ui, sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    globalCompositeOperation: 'source-over',
    save() {
      saveDepth += 1;
      saveCount += 1;
      if (saveDepth > maxSaveDepth) maxSaveDepth = saveDepth;
      stateStack.push({
        globalAlpha: ctxObj.globalAlpha,
        strokeStyle: ctxObj.strokeStyle,
        fillStyle: ctxObj.fillStyle,
        lineWidth: ctxObj.lineWidth,
        lineDash: [...lineDash],
        font: ctxObj.font,
        globalCompositeOperation: ctxObj.globalCompositeOperation,
      });
    },
    restore() {
      saveDepth -= 1;
      restoreCount += 1;
      const prev = stateStack.pop();
      if (prev) {
        ctxObj.globalAlpha = prev.globalAlpha;
        ctxObj.strokeStyle = prev.strokeStyle;
        ctxObj.fillStyle = prev.fillStyle;
        ctxObj.lineWidth = prev.lineWidth;
        lineDash = prev.lineDash;
        ctxObj.font = prev.font;
        ctxObj.globalCompositeOperation = prev.globalCompositeOperation;
      }
    },
    setTransform(...args: unknown[]) {
      record('setTransform', args);
    },
    transform(...args: unknown[]) {
      record('transform', args);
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
    bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number) {
      record('bezierCurveTo', [cp1x, cp1y, cp2x, cp2y, x, y]);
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
    strokeRect(x: number, y: number, w: number, h: number) {
      record('strokeRect', [x, y, w, h]);
    },
    clearRect(x: number, y: number, w: number, h: number) {
      record('clearRect', [x, y, w, h]);
    },
    fill(...args: unknown[]) {
      record('fill', args);
    },
    stroke(...args: unknown[]) {
      record('stroke', args);
    },
    clip(...args: unknown[]) {
      record('clip', args);
    },
    setLineDash(segments: number[]) {
      lineDash = [...segments];
      record('setLineDash', [lineDash]);
    },
    fillText(text: string, x: number, y: number, maxWidth?: number) {
      record('fillText', maxWidth !== undefined ? [text, x, y, maxWidth] : [text, x, y]);
    },
    measureText(text: string) {
      return { width: text.length * 7 };
    },
    drawImage(...args: unknown[]) {
      record('drawImage', args);
    },
    createRadialGradient() {
      return makeGradient();
    },
    createLinearGradient() {
      return makeGradient();
    },
  };

  return {
    ctx: ctxObj as unknown as CanvasRenderingContext2D,
    calls,
    get saveDepth() {
      return saveDepth;
    },
    get maxSaveDepth() {
      return maxSaveDepth;
    },
    get saveCount() {
      return saveCount;
    },
    get restoreCount() {
      return restoreCount;
    },
  };
}

const stubI18n: I18nProvider = {
  locale: 'en',
  t: (key: string, params?: Record<string, string | number>) => (params ? `${key}:${JSON.stringify(params)}` : key),
  setLocale: () => {},
  onChange: () => () => {},
} as unknown as I18nProvider;

function makeGroup(
  id: string,
  label: string,
  attrs: TopoDocument['groups'][number]['attrs'] = {}
): TopoDocument['groups'][number] {
  return {
    id,
    parentId: null,
    label,
    type: 'default-group',
    attrs,
    expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
    aggregateEdges: 'merge-by-type',
    emptyPolicy: 'keep',
  };
}

function makeBaseDoc(overrides?: {
  themeId?: 'dark' | 'light';
  nodes?: TopoDocument['graph']['nodes'];
  edges?: TopoDocument['graph']['edges'];
  groups?: TopoDocument['groups'];
  positions?: Record<string, [number, number]>;
}): TopoDocument {
  const nodes = overrides?.nodes ?? [
    { id: 'n1', type: 'device', label: 'Node One', groupId: null, attrs: {} },
    { id: 'n2', type: 'device', label: 'Node Two', groupId: null, attrs: {} },
    { id: 'n3', type: 'device', label: 'Node Three', groupId: null, attrs: {} },
  ];
  const edges = overrides?.edges ?? [
    { id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, label: 'Link 1-2', attrs: {} },
    { id: 'e2', type: 'link', source: 'n2', target: 'n3', directed: true, label: 'Link 2-3', attrs: {} },
  ];
  const positions = overrides?.positions ?? { n1: [0, 0], n2: [240, 0], n3: [240, 200] };
  return {
    protocolVersion: '1.0',
    id: 'canvas-full-render-test',
    meta: { createdAt: '2026-12-26T00:00:00Z', updatedAt: '2026-12-26T00:00:00Z', revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes,
      edges,
    },
    groups: overrides?.groups ?? [],
    zoneDimensions: [],
    activeView: 'default',
    views: {
      default: {
        viewKey: 'default',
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
        layoutSeed: 7,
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
    theme: { themeId: overrides?.themeId ?? 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

function makeSnapshot(engine: TopoEngineInstance, zoom = 1, selection: readonly ElementId[] = []) {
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
    selection,
    zoom,
    edgeAnchorMode: 'edge',
  });
  return { doc, positions, snap };
}

function makeSceneDeps(
  engine: TopoEngineInstance,
  overrides: Partial<SceneRendererDeps> = {}
): { deps: SceneRendererDeps; fixedBoxes: Array<{ id: ElementId; rect: Rect; rotation?: number }> } {
  let fixedBoxes: Array<{ id: ElementId; rect: Rect; rotation?: number }> = [];
  const deps: SceneRendererDeps = {
    engine,
    getEffectiveLodConfig: () => DEFAULT_LOD_THRESHOLDS,
    getI18n: () => stubI18n,
    getStaticScene: (eng) => {
      const { doc, snap } = makeSnapshot(eng, 1, overrides.selection ?? []);
      return { doc, zones: [], snap };
    },
    computeEffectivePositions: (doc) => ({
      positions: doc.views[doc.activeView]!.positions as Record<string, [number, number]>,
      zones: [],
    }),
    buildPickSnapshot: (doc, positions, previewDetach) =>
      buildPickSnapshotForDoc(engine, doc, positions, Boolean(previewDetach), {
        dragMode: 'none',
        dragDelta: { x: 0, y: 0 },
        draggingIds: [],
        draggingGroupIds: [],
        draggingBend: null,
        draggingOrtho: null,
        draggingEndpoint: null,
        resizingState: null,
        preDragGroupFrames: [],
        selection: overrides.selection ?? [],
        zoom: 1,
        edgeAnchorMode: 'edge',
      }),
    selection: [],
    hoverTarget: null,
    dragMode: 'none',
    curDragWorld: { x: 0, y: 0 },
    draggingIds: [],
    dropTargetGroupId: null,
    dropTargetZoneKey: null,
    detachFromGroup: false,
    detachFromZone: false,
    draggingEndpoint: null,
    resizingState: null,
    preDragZoneFrames: [],
    brushRect: null,
    activeSnapGuides: [],
    flowPhase: 0.25,
    setLastFixedHitBoxes: (boxes) => {
      fixedBoxes = boxes;
    },
    ...overrides,
  };
  return {
    deps,
    get fixedBoxes() {
      return fixedBoxes;
    },
  };
}

describe('scene-renderer: full 2D/2.5D renderSceneOnContext passes', () => {
  it('balances ctx.save/restore and renders dark and light themes with matching background fills', () => {
    for (const themeId of ['dark', 'light'] as const) {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc({ themeId }));
      const rec = createRecordingCanvasCtx();
      const { deps } = makeSceneDeps(engine);

      renderSceneOnContext(
        rec.ctx,
        { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 200, ty: 150, zoom: 1, includeOverlays: true },
        deps
      );

      expect(rec.saveDepth).toBe(0);
      expect(rec.saveCount).toBe(rec.restoreCount);
      const bgFill = rec.calls.find((c) => c.op === 'fillRect' && c.args[2] === 800 && c.args[3] === 600);
      expect(bgFill).toBeDefined();
      const theme = engine.theme.getCurrent();
      expect(theme.colorScheme).toBe(themeId);
    }
  });

  it('applies ground-plane transform and draws 2.5D node shadows when viewProjection is active', () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());
    const viewProj = resolveViewProjection({ tx: 300, ty: 220, zoom: 1 }, 800, 600, {
      pitchDeg: 52,
      yawDeg: -18,
      billboardNodes: true,
    });
    const rec = createRecordingCanvasCtx();
    const { deps } = makeSceneDeps(engine);

    renderSceneOnContext(
      rec.ctx,
      {
        pixelWidth: 800,
        pixelHeight: 600,
        dpr: 1,
        tx: 300,
        ty: 220,
        zoom: 1,
        includeOverlays: true,
        viewProjection: viewProj,
      },
      deps
    );

    expect(rec.saveDepth).toBe(0);
    expect(rec.calls.some((c) => c.op === 'transform')).toBe(true);
    expect(rec.calls.some((c) => c.op === 'ellipse')).toBe(true);
  });

  it('omits brush rectangle and flow step badges when includeOverlays is false, draws them when true', () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());
    const brushRect: Rect = { x: 10, y: 10, width: 120, height: 80 };
    const flowAnimation = {
      active: true,
      currentStep: 0,
      steps: [
        { nodeIds: ['n1'], edgeIds: ['e1'] },
        { nodeIds: ['n2'], edgeIds: ['e2'] },
      ],
    };

    const recOff = createRecordingCanvasCtx();
    const { deps: depsOff } = makeSceneDeps(engine, { brushRect, flowAnimation, selection: ['n1'] });
    renderSceneOnContext(
      recOff.ctx,
      { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 100, ty: 100, zoom: 1, includeOverlays: false },
      depsOff
    );
    expect(recOff.calls.some((c) => c.op === 'strokeRect' && c.args[0] === 10 && c.args[2] === 120)).toBe(false);
    expect(recOff.saveDepth).toBe(0);

    const recOn = createRecordingCanvasCtx();
    const { deps: depsOn } = makeSceneDeps(engine, { brushRect, flowAnimation, selection: ['n1'] });
    renderSceneOnContext(
      recOn.ctx,
      { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 100, ty: 100, zoom: 1, includeOverlays: true },
      depsOn
    );
    expect(recOn.calls.some((c) => c.op === 'strokeRect' && c.args[0] === 10 && c.args[2] === 120)).toBe(true);
    const stepTexts = recOn.calls.filter((c) => c.op === 'fillText').map((c) => c.args[0]);
    expect(stepTexts).toContain('1');
    expect(stepTexts).toContain('2');
    expect(recOn.saveDepth).toBe(0);
  });

  it('dims unrelated nodes when focusMode is enabled and a node is selected', () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());
    const rec = createRecordingCanvasCtx();
    const { deps } = makeSceneDeps(engine, { focusMode: true, selection: ['n1'] });

    renderSceneOnContext(
      rec.ctx,
      { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 100, ty: 100, zoom: 1, includeOverlays: true },
      deps
    );

    // n3 is not connected to n1, so it must be dimmed with alpha 0.2
    const dimmedNodeDraw = rec.calls.some(
      (c) => c.op === 'fillText' && c.args[0] === 'Node Three' && Math.abs(c.globalAlpha - 0.2) < 1e-4
    );
    expect(dimmedNodeDraw).toBe(true);
    expect(rec.saveDepth).toBe(0);
  });

  it('renders sequential, parallel, and activeSteps flowAnimation modes with balanced save/restore', () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());
    const baseSteps = [
      { nodeIds: ['n1'], edgeIds: ['e1'] },
      { nodeIds: ['n2'], edgeIds: ['e2'] },
      { nodeIds: ['n3'], edgeIds: [] },
    ];
    const cases = [
      { active: true, mode: 'sequential' as const, currentStep: 1, steps: baseSteps },
      { active: true, mode: 'parallel' as const, currentStep: -1, steps: baseSteps },
      { active: true, mode: 'sequential' as const, currentStep: 0, activeSteps: [0, 2], steps: baseSteps },
    ];

    for (const flowAnimation of cases) {
      const rec = createRecordingCanvasCtx();
      const { deps } = makeSceneDeps(engine, { flowAnimation });
      renderSceneOnContext(
        rec.ctx,
        { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 100, ty: 100, zoom: 1, includeOverlays: true },
        deps
      );
      expect(rec.saveDepth).toBe(0);
      const texts = rec.calls.filter((c) => c.op === 'fillText').map((c) => c.args[0]);
      expect(texts).toContain('1');
      expect(texts).toContain('2');
      expect(texts).toContain('3');
    }
  });

  it('collects bgShapes, edges, and fgShapes and sets clearColor when glCollectors is provided', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        groups: [makeGroup('g1', 'Group 1')],
        nodes: [
          { id: 'n1', type: 'device', label: 'Node 1', groupId: 'g1', attrs: {} },
          { id: 'n2', type: 'device', label: 'Node 2', groupId: null, attrs: {} },
        ],
        edges: [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }],
        positions: { n1: [0, 0], n2: [260, 0] },
      })
    );
    const glCollectors = {
      bgShapes: [] as WebGL2ShapeInstance[],
      edges: [] as WebGL2EdgeInstance[],
      fgShapes: [] as WebGL2ShapeInstance[],
      clearColor: [0, 0, 0, 0] as [number, number, number, number],
    };
    const rec = createRecordingCanvasCtx();
    const { deps } = makeSceneDeps(engine);

    renderSceneOnContext(
      rec.ctx,
      {
        pixelWidth: 800,
        pixelHeight: 600,
        dpr: 1,
        tx: 100,
        ty: 100,
        zoom: 1,
        includeOverlays: false,
        webglOverlayOnly: true,
      },
      deps,
      glCollectors
    );

    expect(rec.saveDepth).toBe(0);
    expect(glCollectors.bgShapes.length).toBeGreaterThanOrEqual(1);
    expect(glCollectors.edges.length).toBeGreaterThanOrEqual(1);
    expect(glCollectors.fgShapes.length).toBeGreaterThanOrEqual(1);
    expect(glCollectors.clearColor[3]).toBeGreaterThan(0);
  });
});

describe('scene-edges: batching, alpha, 2.5D/bundled labels, arrow-flow reflow, grow rail', () => {
  it('c2dBatches clones trimmed scratch points so multiple straight edges do not alias', () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());
    const { doc, snap } = makeSnapshot(engine, 1);
    const theme = engine.theme.getCurrent();
    const rec = createRecordingCanvasCtx();

    renderSceneEdges({
      ctx: rec.ctx,
      opts: { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 0, ty: 0, zoom: 1, includeOverlays: false },
      engine,
      doc,
      theme,
      semLod: 0,
      snapshot: snap,
      selectedSet: new Set(),
      hoverTarget: null,
      hiSet: null,
      dimSet: null,
      edgeWidthScale: 1,
      i18n: stubI18n,
      bgCss: '#0B101B',
      flowAnim: null,
      flowPalette: resolveFlowPalette(theme),
      flowColor: '#F97316',
      flowActiveEdges: new Set(),
      flowCompletedEdges: new Set(),
      flowPhase: 0,
      hasLiveMetrics: false,
      accentCss: '#38BDF8',
      textSec: '#94A3B8',
      viewMinX: -200,
      viewMinY: -200,
      viewMaxX: 600,
      viewMaxY: 600,
      runPluginRenderStage: () => {},
    });

    const moveTos = rec.calls.filter((c) => c.op === 'moveTo').map((c) => c.args as [number, number]);
    const lineTos = rec.calls.filter((c) => c.op === 'lineTo').map((c) => c.args as [number, number]);
    expect(moveTos.length).toBeGreaterThanOrEqual(2);
    expect(lineTos.length).toBeGreaterThanOrEqual(2);
    // Edge 1 runs horizontally (y ~ 0), Edge 2 runs vertically (x ~ 240)
    expect(Math.abs(moveTos[0]![0] - moveTos[1]![0]) + Math.abs(moveTos[0]![1] - moveTos[1]![1])).toBeGreaterThan(20);
  });

  it('arrowTriBatches preserves reduced alpha on hub-decluttered edges (degree >= 6)', () => {
    const nodes: TopoDocument['graph']['nodes'] = [
      { id: 'hub', type: 'device', label: 'Hub', groupId: null, attrs: {} },
    ];
    const edges: TopoDocument['graph']['edges'] = [];
    const positions: Record<string, [number, number]> = { hub: [0, 0] };
    for (let i = 0; i < 6; i++) {
      const id = `s${i}`;
      nodes.push({ id, type: 'device', label: id, groupId: null, attrs: {} });
      edges.push({ id: `e${i}`, type: 'link', source: 'hub', target: id, directed: true, attrs: {} });
      const ang = (i / 6) * Math.PI * 2;
      positions[id] = [Math.cos(ang) * 260, Math.sin(ang) * 260];
    }

    const engine = createTopoEngine();
    engine.load(makeBaseDoc({ nodes, edges, positions }));
    const { doc, snap } = makeSnapshot(engine, 1);
    const theme = engine.theme.getCurrent();
    const rec = createRecordingCanvasCtx();

    renderSceneEdges({
      ctx: rec.ctx,
      opts: { pixelWidth: 900, pixelHeight: 900, dpr: 1, tx: 450, ty: 450, zoom: 1, includeOverlays: false },
      engine,
      doc,
      theme,
      semLod: 2,
      snapshot: snap,
      selectedSet: new Set(),
      hoverTarget: null,
      hiSet: null,
      dimSet: null,
      edgeWidthScale: 1,
      i18n: stubI18n,
      bgCss: '#0B101B',
      flowAnim: null,
      flowPalette: resolveFlowPalette(theme),
      flowColor: '#F97316',
      flowActiveEdges: new Set(),
      flowCompletedEdges: new Set(),
      flowPhase: 0,
      hasLiveMetrics: false,
      accentCss: '#38BDF8',
      textSec: '#94A3B8',
      viewMinX: -500,
      viewMinY: -500,
      viewMaxX: 500,
      viewMaxY: 500,
      runPluginRenderStage: () => {},
    });

    // Hub degree 6..11 declutter factor is 0.56
    const arrowFills = rec.calls.filter((c) => c.op === 'fill');
    expect(arrowFills.length).toBeGreaterThanOrEqual(1);
    expect(arrowFills.some((c) => Math.abs(c.globalAlpha - 0.56) < 0.02)).toBe(true);
  });

  it('passes lifted drawPts to edge labels and order labels on 2.5D flying arcs', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        nodes: [
          { id: 'n1', type: 'device', label: 'A', groupId: null, attrs: {} },
          { id: 'n2', type: 'device', label: 'B', groupId: null, attrs: {} },
        ],
        edges: [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, label: 'ARC-LBL', attrs: {} }],
        positions: { n1: [0, 0], n2: [300, 0] },
      })
    );
    const { doc, snap } = makeSnapshot(engine, 1, ['e1']);
    const theme = engine.theme.getCurrent();
    const viewProj = resolveViewProjection({ tx: 400, ty: 300, zoom: 1 }, 800, 600, {
      pitchDeg: 52,
      yawDeg: 0,
      billboardNodes: true,
    });
    const rec = createRecordingCanvasCtx();

    renderSceneEdges({
      ctx: rec.ctx,
      opts: {
        pixelWidth: 800,
        pixelHeight: 600,
        dpr: 1,
        tx: 400,
        ty: 300,
        zoom: 1,
        includeOverlays: true,
        viewProjection: viewProj,
      },
      engine,
      doc,
      theme,
      semLod: 3,
      snapshot: snap,
      selectedSet: new Set(['e1']),
      hoverTarget: null,
      hiSet: null,
      dimSet: null,
      edgeWidthScale: 1,
      i18n: stubI18n,
      bgCss: '#0B101B',
      flowAnim: { active: true, currentStep: 0, steps: [{ nodeIds: ['n1', 'n2'], edgeIds: ['e1'] }] },
      edgeAnimations: { e1: { enabled: true, effect: 'dash', orderLabel: 'STEP-1' } },
      flowPalette: resolveFlowPalette(theme),
      flowColor: '#F97316',
      flowActiveEdges: new Set(['e1']),
      flowCompletedEdges: new Set(),
      flowPhase: 0.3,
      hasLiveMetrics: false,
      accentCss: '#38BDF8',
      textSec: '#94A3B8',
      viewMinX: -400,
      viewMinY: -400,
      viewMaxX: 600,
      viewMaxY: 600,
      runPluginRenderStage: () => {},
    });

    const labelCall = rec.calls.find((c) => c.op === 'fillText' && c.args[0] === 'ARC-LBL');
    const orderCall = rec.calls.find((c) => c.op === 'fillText' && c.args[0] === 'STEP-1');
    expect(labelCall).toBeDefined();
    expect(orderCall).toBeDefined();
    // Flat straight midpoint is y=0; lifted 2.5D flying arc shifts label away from y=0
    expect(Math.abs(labelCall!.args[2] as number)).toBeGreaterThan(10);
    expect(Math.abs(orderCall!.args[2] as number)).toBeGreaterThan(10);
  });

  it('passes bundled drawPts to edge labels for cross-cluster macro edges', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        groups: [makeGroup('g1', 'Cluster 1'), makeGroup('g2', 'Cluster 2')],
        nodes: [
          { id: 'n1', type: 'device', label: 'N1', groupId: 'g1', attrs: {} },
          { id: 'n2', type: 'device', label: 'N2', groupId: 'g2', attrs: {} },
          { id: 'n3', type: 'device', label: 'N3', groupId: 'g1', attrs: {} },
          { id: 'n4', type: 'device', label: 'N4', groupId: 'g2', attrs: {} },
        ],
        edges: [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, label: 'BUNDLED', attrs: {} }],
        positions: { n1: [0, 0], n3: [120, 400], n2: [500, 0], n4: [620, 400] },
      })
    );
    const { doc, snap } = makeSnapshot(engine, 0.25);
    const theme = engine.theme.getCurrent();
    const groupById = new Map(doc.groups.map((g) => [g.id, g]));
    const macroFrame = prepareMacroConstellationFrame({
      rawConfig: { minNodeCount: 2, bundleStrength: 1, showClusterBubbles: false },
      zoom: 0.25,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc,
      engine,
      zoneList: [],
      snapshot: snap,
      groupById,
      isLightTheme: false,
      hasLiveMetrics: false,
    });
    expect(macroFrame).not.toBeNull();

    const rec = createRecordingCanvasCtx();
    renderSceneEdges({
      ctx: rec.ctx,
      opts: { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 0, ty: 0, zoom: 0.25, includeOverlays: false },
      engine,
      doc,
      theme,
      semLod: 3,
      snapshot: snap,
      selectedSet: new Set(),
      hoverTarget: null,
      hiSet: null,
      dimSet: null,
      edgeWidthScale: 1,
      i18n: stubI18n,
      bgCss: '#0B101B',
      flowAnim: null,
      flowPalette: resolveFlowPalette(theme),
      flowColor: '#F97316',
      flowActiveEdges: new Set(),
      flowCompletedEdges: new Set(),
      flowPhase: 0,
      hasLiveMetrics: false,
      accentCss: '#38BDF8',
      textSec: '#94A3B8',
      viewMinX: -400,
      viewMinY: -400,
      viewMaxX: 900,
      viewMaxY: 900,
      macroFrame,
      runPluginRenderStage: () => {},
    });

    const lbl = rec.calls.find((c) => c.op === 'fillText' && c.args[0] === 'BUNDLED');
    expect(lbl).toBeDefined();
    // Unbundled midpoint is y=0; bundling pulls label downward toward cluster centers (~y=200)
    expect(lbl!.args[2] as number).toBeGreaterThan(20);
  });

  it('hides static endpoint triangle arrows when arrow-flow uses reflow mode', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        nodes: [
          { id: 'n1', type: 'device', label: 'A', groupId: null, attrs: {} },
          { id: 'n2', type: 'device', label: 'B', groupId: null, attrs: {} },
        ],
        edges: [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }],
        positions: { n1: [0, 0], n2: [260, 0] },
      })
    );
    const { doc, snap } = makeSnapshot(engine, 1);
    const theme = engine.theme.getCurrent();
    const rec = createRecordingCanvasCtx();

    renderSceneEdges({
      ctx: rec.ctx,
      opts: { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 0, ty: 0, zoom: 1, includeOverlays: true },
      engine,
      doc,
      theme,
      semLod: 3,
      snapshot: snap,
      selectedSet: new Set(),
      hoverTarget: null,
      hiSet: null,
      dimSet: null,
      edgeWidthScale: 1,
      i18n: stubI18n,
      bgCss: '#0B101B',
      flowAnim: { active: true, currentStep: 0, steps: [{ nodeIds: ['n1', 'n2'], edgeIds: ['e1'] }] },
      edgeAnimations: { e1: { enabled: true, effect: 'arrow-flow', reflow: true } },
      flowPalette: resolveFlowPalette(theme),
      flowColor: '#F97316',
      flowActiveEdges: new Set(['e1']),
      flowCompletedEdges: new Set(),
      flowPhase: 0.4,
      hasLiveMetrics: false,
      accentCss: '#38BDF8',
      textSec: '#94A3B8',
      viewMinX: -200,
      viewMinY: -200,
      viewMaxX: 500,
      viewMaxY: 500,
      runPluginRenderStage: () => {},
    });

    // Static arrowTriBatches would fill with arrowTo at the target border (x ≈ 190..210)
    const meta = snap.edgeMeta.get('e1')!;
    const staticArrowMove = rec.calls.some(
      (c) =>
        c.op === 'moveTo' &&
        Math.abs((c.args[0] as number) - meta.arrowTo.x) < 0.1 &&
        Math.abs((c.args[1] as number) - meta.arrowTo.y) < 0.1
    );
    expect(staticArrowMove).toBe(false);
  });

  it('draws a dashed guide rail when edge animation effect is grow', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        nodes: [
          { id: 'n1', type: 'device', label: 'A', groupId: null, attrs: {} },
          { id: 'n2', type: 'device', label: 'B', groupId: null, attrs: {} },
        ],
        edges: [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }],
        positions: { n1: [0, 0], n2: [260, 0] },
      })
    );
    const { doc, snap } = makeSnapshot(engine, 1);
    const theme = engine.theme.getCurrent();
    const rec = createRecordingCanvasCtx();

    renderSceneEdges({
      ctx: rec.ctx,
      opts: { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 0, ty: 0, zoom: 1, includeOverlays: true },
      engine,
      doc,
      theme,
      semLod: 3,
      snapshot: snap,
      selectedSet: new Set(),
      hoverTarget: null,
      hiSet: null,
      dimSet: null,
      edgeWidthScale: 1,
      i18n: stubI18n,
      bgCss: '#0B101B',
      flowAnim: { active: true, currentStep: 0, steps: [{ nodeIds: ['n1', 'n2'], edgeIds: ['e1'] }] },
      edgeAnimations: { e1: { enabled: true, effect: 'grow' } },
      flowPalette: resolveFlowPalette(theme),
      flowColor: '#F97316',
      flowActiveEdges: new Set(['e1']),
      flowCompletedEdges: new Set(),
      flowPhase: 0.4,
      hasLiveMetrics: false,
      accentCss: '#38BDF8',
      textSec: '#94A3B8',
      viewMinX: -200,
      viewMinY: -200,
      viewMaxX: 500,
      viewMaxY: 500,
      runPluginRenderStage: () => {},
    });

    const guideRailStroke = rec.calls.find(
      (c) =>
        c.op === 'stroke' &&
        c.lineDash.length === 2 &&
        c.lineDash[0] === 5 &&
        c.lineDash[1] === 5 &&
        Math.abs(c.globalAlpha - 0.2) < 1e-4 &&
        Math.abs(c.lineWidth - 2.2) < 1e-4
    );
    expect(guideRailStroke).toBeDefined();
  });
});

describe('scene-edges-cache: invalidation and reuse', () => {
  it('reuses cache when snapshot/theme/liveVer match and invalidates on theme, liveVer, or snapshot change', () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());
    const { snap: snap1 } = makeSnapshot(engine, 1);
    const theme1 = engine.theme.getCurrent();

    const c1 = getOrCreateSnapshotEdgeCache(snap1, theme1, 0);
    c1.evals.set('e1', {
      edgeEval: { color: '#fff' } as never,
      isPersistentFlow: false,
      effectiveEdgeAttrs: {},
    });
    expect(c1.bounds.length).toBe(snap1.edges.length * 4);
    expect(c1.bounds[0]).toBeLessThan(c1.bounds[2]!);

    // Same key -> reused with evals intact
    const c2 = getOrCreateSnapshotEdgeCache(snap1, theme1, 0);
    expect(c2).toBe(c1);
    expect(c2.evals.has('e1')).toBe(true);

    // LiveMetrics version change -> evals cleared, bounds kept
    const c3 = getOrCreateSnapshotEdgeCache(snap1, theme1, 1);
    expect(c3).toBe(c1);
    expect(c3.liveVer).toBe(1);
    expect(c3.evals.size).toBe(0);

    // Theme reference change -> evals cleared
    c3.evals.set('e1', {
      edgeEval: { color: '#aaa' } as never,
      isPersistentFlow: false,
      effectiveEdgeAttrs: {},
    });
    const theme2 = { ...theme1 };
    const c4 = getOrCreateSnapshotEdgeCache(snap1, theme2, 1);
    expect(c4.theme).toBe(theme2);
    expect(c4.evals.size).toBe(0);

    // New snapshot (e.g. revision/zoom change) -> fresh cache object
    const { snap: snap2 } = makeSnapshot(engine, 2);
    const c5 = getOrCreateSnapshotEdgeCache(snap2, theme2, 1);
    expect(c5).not.toBe(c1);
  });
});

function makeNodeShared(
  ctx: CanvasRenderingContext2D,
  engine: TopoEngineInstance,
  overrides: Partial<NodeRenderSharedContext> = {}
): NodeRenderSharedContext {
  const doc = engine.getDocument();
  const theme = engine.theme.getCurrent();
  return {
    ctx,
    opts: { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 0, ty: 0, zoom: 1, includeOverlays: true },
    engine,
    doc,
    theme,
    lodCfg: DEFAULT_LOD_THRESHOLDS,
    i18n: stubI18n,
    lensState: engine.lenses.compose(),
    selectedSet: EMPTY_ID_SET,
    hiSet: EMPTY_ID_SET,
    dimSet: EMPTY_ID_SET,
    hoverTarget: null,
    draggingEndpoint: null,
    hasLiveMetrics: false,
    flowAnim: null,
    flowPalette: resolveFlowPalette(theme),
    flowColor: '#F97316',
    flowActiveNodes: EMPTY_ID_SET,
    flowCompletedNodes: EMPTY_ID_SET,
    flowPhase: 0,
    fixedScale: 1,
    bgCss: '#0B101B',
    bgRgba: [0.04, 0.06, 0.1, 1],
    surfaceCss: '#172134',
    borderDefault: '#38BDF8',
    textPrim: '#F1F5F9',
    textSec: '#94A3B8',
    accentCss: '#38BDF8',
    surfaceRgba: [0.09, 0.13, 0.2, 1],
    borderDefaultRgba: [0.22, 0.74, 0.97, 1],
    ...overrides,
  };
}

describe('scene-collapsed-group: badges, hover ring, drop hover, overlayDirtyRef', () => {
  it('draws collapsed group card with badges, badge hover ring, and drop hover styling', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        groups: [
          makeGroup('g1', 'Edge Cluster', {
            badges: [{ id: 'b1', text: '3', anchor: 'top-right', fill: '#EF4444' }],
          }),
        ],
        nodes: [
          { id: 'n1', type: 'device', label: 'A', groupId: 'g1', attrs: {} },
          { id: 'n2', type: 'device', label: 'B', groupId: 'g1', attrs: {} },
        ],
        edges: [],
        positions: { n1: [0, 0], n2: [100, 0] },
      })
    );
    engine.execute('group.toggle', { groupId: 'g1', state: 'collapsed' });
    const { doc, snap } = makeSnapshot(engine, 1);
    const pn = snap.nodes.find((n) => n.isCollapsedGroup && n.id === 'g1')!;
    expect(pn).toBeDefined();
    const groupById = new Map(doc.groups.map((g) => [g.id, g]));

    const rec = createRecordingCanvasCtx();
    const shortI18n: I18nProvider = {
      ...stubI18n,
      t: (key: string) => (key === 'canvas.dropIntoGroupShort' ? 'Drop' : key),
    };
    const shared = makeNodeShared(rec.ctx, engine, {
      i18n: shortI18n,
      hoverTarget: { kind: 'group', id: 'g1', primitiveId: 'b1', world: { x: 0, y: 0 } },
    });
    drawCollapsedGroupNodeCard(shared, pn, groupById, 'g1');

    expect(rec.saveDepth).toBe(0);
    // Drop hover uses dashed inner border [6, 4] and drop hint text
    expect(rec.calls.some((c) => c.op === 'setLineDash' && (c.args[0] as number[])[0] === 6)).toBe(true);
    expect(rec.calls.some((c) => c.op === 'fillText' && c.args[0] === 'Drop')).toBe(true);
    // Hover ring on badge strokes with accentCss (#38BDF8)
    expect(rec.calls.some((c) => c.op === 'stroke' && c.strokeStyle === '#38BDF8' && c.lineWidth === 2)).toBe(true);
  });

  it('skips destination-out punch when overlayDirtyRef is false and punches when true', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        groups: [makeGroup('g1', 'Grp')],
        nodes: [{ id: 'n1', type: 'device', label: 'A', groupId: 'g1', attrs: {} }],
        edges: [],
        positions: { n1: [0, 0] },
      })
    );
    engine.execute('group.toggle', { groupId: 'g1', state: 'collapsed' });
    const { doc, snap } = makeSnapshot(engine, 1);
    const pn = snap.nodes.find((n) => n.isCollapsedGroup && n.id === 'g1')!;
    const groupById = new Map(doc.groups.map((g) => [g.id, g]));

    const glClean = {
      bgShapes: [],
      edges: [],
      fgShapes: [] as WebGL2ShapeInstance[],
      clearColor: [0, 0, 0, 1] as [number, number, number, number],
    };
    const recClean = createRecordingCanvasCtx();
    drawCollapsedGroupNodeCard(
      makeNodeShared(recClean.ctx, engine, {
        opts: {
          pixelWidth: 800,
          pixelHeight: 600,
          dpr: 1,
          tx: 0,
          ty: 0,
          zoom: 1,
          includeOverlays: true,
          webglOverlayOnly: true,
        },
        glCollectors: glClean,
        overlayDirtyRef: { value: false },
      }),
      pn,
      groupById,
      null
    );
    expect(recClean.calls.some((c) => c.globalCompositeOperation === 'destination-out')).toBe(false);
    expect(glClean.fgShapes.length).toBeGreaterThanOrEqual(1);

    const glDirty = {
      bgShapes: [],
      edges: [],
      fgShapes: [] as WebGL2ShapeInstance[],
      clearColor: [0, 0, 0, 1] as [number, number, number, number],
    };
    const recDirty = createRecordingCanvasCtx();
    drawCollapsedGroupNodeCard(
      makeNodeShared(recDirty.ctx, engine, {
        opts: {
          pixelWidth: 800,
          pixelHeight: 600,
          dpr: 1,
          tx: 0,
          ty: 0,
          zoom: 1,
          includeOverlays: true,
          webglOverlayOnly: true,
        },
        glCollectors: glDirty,
        overlayDirtyRef: { value: true },
      }),
      pn,
      groupById,
      null
    );
    expect(recDirty.calls.some((c) => c.globalCompositeOperation === 'destination-out')).toBe(true);
  });
});

describe('scene-fixed-nodes: fixed-scale rendering, dispersion lines, hitBox rotation', () => {
  it('scales fixed nodes, draws dispersion connector lines when separated, and records rotation on nextFixedHitBoxes', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        nodes: [
          { id: 'f1', type: 'device', label: 'F1', groupId: null, rotation: 30, attrs: { fixedSize: true } },
          { id: 'f2', type: 'device', label: 'F2', groupId: null, rotation: 0, attrs: { fixedSize: true } },
        ],
        edges: [{ id: 'e1', type: 'link', source: 'f1', target: 'f2', directed: true, attrs: {} }],
        positions: { f1: [100, 100], f2: [110, 105] },
      })
    );
    const { snap } = makeSnapshot(engine, 0.25);
    const theme = engine.theme.getCurrent();
    const rec = createRecordingCanvasCtx();
    const fixedScale = 4; // 1 / 0.25
    const nodeShared = makeNodeShared(rec.ctx, engine, {
      opts: { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 0, ty: 0, zoom: 0.25, includeOverlays: true },
      fixedScale,
    });
    const f1Pn = snap.nodeById.get('f1')!;
    const f2Pn = snap.nodeById.get('f2')!;
    const f1Rec = engine.state.getNode('f1')!;
    const f2Rec = engine.state.getNode('f2')!;

    const result = renderFixedAndSeparatedNodes({
      ctx: rec.ctx,
      opts: { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 0, ty: 0, zoom: 0.25, includeOverlays: true },
      engine,
      theme,
      lensState: engine.lenses.compose(),
      nodeShared,
      specialFixedIds: new Set(['f1', 'f2']),
      specialFixedQueue: [
        { pn: f1Pn, nodeRec: f1Rec },
        { pn: f2Pn, nodeRec: f2Rec },
      ],
      excludeEdges: undefined,
      fixedScale,
      flowStepBadgeByNode: new Map([
        ['f1', 1],
        ['f2', 2],
      ]),
      flowActiveEdges: new Set(['e1']),
      flowCompletedEdges: EMPTY_ID_SET,
      flowAnim: null,
      flowPalette: resolveFlowPalette(theme),
      flowColor: '#F97316',
      flowPhase: 0.5,
      textSec: '#94A3B8',
      accentCss: '#38BDF8',
      is25d: false,
      beginBillboard25D: () => false,
    });

    expect(rec.saveDepth).toBe(0);
    // Dispersion connector uses dashed line [4 * fixedScale, 4 * fixedScale] = [16, 16]
    expect(rec.calls.some((c) => c.op === 'setLineDash' && (c.args[0] as number[])[0] === 16)).toBe(true);
    // Fixed scale applied
    expect(rec.calls.some((c) => c.op === 'scale' && c.args[0] === 4 && c.args[1] === 4)).toBe(true);
    expect(result.lastFixedHitBoxes).toHaveLength(2);

    const hb1 = result.lastFixedHitBoxes.find((h) => h.id === 'f1')!;
    const hb2 = result.lastFixedHitBoxes.find((h) => h.id === 'f2')!;
    expect(hb1.rotation).toBe(30);
    expect(hb2.rotation).toBeUndefined();
    expect(hb1.rect.width).toBeCloseTo(f1Pn.bounds.width * 4, 4);
    expect(hb1.rect.height).toBeCloseTo(f1Pn.bounds.height * 4, 4);
  });
});

describe('scene-node-primitives: ports, rotation, per-node lens cache, badge hover ring', () => {
  it('renders rotated node ports with labels and highlights hovered port', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        nodes: [
          {
            id: 'n1',
            type: 'device',
            label: 'Router',
            groupId: null,
            rotation: 45,
            ports: [{ id: 'eth0', side: 'right', offset: 0.5, label: 'eth0' }],
            attrs: {
              badges: [{ id: 'bdg1', text: 'OK', anchor: 'top-left', fill: '#10B981' }],
            },
          },
        ],
        edges: [],
        positions: { n1: [100, 100] },
      })
    );
    const { snap } = makeSnapshot(engine, 1);
    const pn = snap.nodeById.get('n1')!;
    const nodeRec = engine.state.getNode('n1')!;
    const rec = createRecordingCanvasCtx();
    const glCollectors = {
      bgShapes: [],
      edges: [],
      fgShapes: [] as WebGL2ShapeInstance[],
      clearColor: [0, 0, 0, 1] as [number, number, number, number],
    };

    drawEvaluatedSceneNode(
      makeNodeShared(rec.ctx, engine, {
        glCollectors,
        hoverTarget: { kind: 'port', id: 'n1', primitiveId: 'eth0', world: { x: 0, y: 0 } },
      }),
      pn,
      nodeRec,
      false
    );

    expect(rec.saveDepth).toBe(0);
    // 45 deg = PI/4
    expect(rec.calls.some((c) => c.op === 'rotate' && Math.abs((c.args[0] as number) - Math.PI / 4) < 1e-4)).toBe(true);
    // Hovered port fills with #10B981
    expect(rec.calls.some((c) => c.op === 'fill' && c.fillStyle === '#10B981')).toBe(true);
    // Port label rendered at zoom=1 >= 0.72
    expect(rec.calls.some((c) => c.op === 'fillText' && c.args[0] === 'eth0')).toBe(true);
    // Rotated node skips WebGL shape collector
    expect(glCollectors.fgShapes).toHaveLength(0);
  });

  it('does not disable nodeEvalCache for unrelated nodes when a 1-node lens is active', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        nodes: [
          { id: 'a', type: 'device', label: 'A', groupId: null, attrs: {} },
          { id: 'b', type: 'device', label: 'B', groupId: null, attrs: {} },
        ],
        edges: [],
        positions: { a: [0, 0], b: [200, 0] },
      })
    );
    engine.lenses.set(
      createHighlightLens('one-node-lens', ['a'], {
        unmatchedPolicy: 'keep',
        nodeStyle: { stroke: { literal: '#F43F5E' } },
      })
    );
    const lensState = engine.lenses.compose();
    expect(lensState.nodeStyles.has('a')).toBe(true);
    expect(lensState.nodeStyles.has('b')).toBe(false);

    const { snap } = makeSnapshot(engine, 1);
    const nodeEvalCache = new Map();
    const rec = createRecordingCanvasCtx();
    const shared = makeNodeShared(rec.ctx, engine, { lensState, nodeEvalCache });

    drawEvaluatedSceneNode(shared, snap.nodeById.get('a')!, engine.state.getNode('a')!, false);
    drawEvaluatedSceneNode(shared, snap.nodeById.get('b')!, engine.state.getNode('b')!, false);

    expect(nodeEvalCache.has('a')).toBe(false);
    expect(nodeEvalCache.has('b')).toBe(true);
  });

  it('draws badge hover ring when hoverTarget matches a node badge primitiveId', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        nodes: [
          {
            id: 'n1',
            type: 'device',
            label: 'BadgeHost',
            groupId: null,
            attrs: { badges: [{ id: 'hot', text: '9', anchor: 'top-right', fill: '#EF4444' }] },
          },
        ],
        edges: [],
        positions: { n1: [100, 100] },
      })
    );
    const { snap } = makeSnapshot(engine, 1);
    const rec = createRecordingCanvasCtx();
    drawEvaluatedSceneNode(
      makeNodeShared(rec.ctx, engine, {
        hoverTarget: { kind: 'node', id: 'n1', primitiveId: 'hot', world: { x: 0, y: 0 } },
      }),
      snap.nodeById.get('n1')!,
      engine.state.getNode('n1')!,
      false
    );

    expect(rec.calls.some((c) => c.op === 'stroke' && c.strokeStyle === '#38BDF8' && c.lineWidth === 2)).toBe(true);
    expect(rec.saveDepth).toBe(0);
  });
});

describe('scene-overlays: spacing guides, 2.5D rotate-handle, group titles/badges, flow badges', () => {
  it('draws spacing-x and spacing-y snap guide main segments and perpendicular end ticks', () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());
    const { doc, snap } = makeSnapshot(engine, 1);
    const theme = engine.theme.getCurrent();
    const guides: SnapGuide[] = [
      { kind: 'spacing-x', pos: 120, from: 100, to: 200 },
      { kind: 'spacing-y', pos: 300, from: 50, to: 150 },
    ];
    const rec = createRecordingCanvasCtx();

    renderSceneOverlaysAndWatermark({
      ctx: rec.ctx,
      opts: { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 0, ty: 0, zoom: 1, includeOverlays: true },
      engine,
      doc,
      i18n: stubI18n,
      snapshot: snap,
      flowAnim: null,
      flowPalette: resolveFlowPalette(theme),
      flowColor: '#F97316',
      flowStepBadgeByNode: new Map(),
      flowActiveNodes: EMPTY_ID_SET,
      flowCompletedNodes: EMPTY_ID_SET,
      specialFixedIds: EMPTY_ID_SET,
      fixedDispersions: new Map(),
      fixedScale: 1,
      hoverTarget: null,
      dragMode: 'node',
      curDragWorld: { x: 0, y: 0 },
      draggingEndpoint: null,
      resizingState: null,
      groupById: new Map(),
      activeSnapGuides: guides,
      dropTargetGroupId: null,
      dropTargetZoneKey: null,
      detachFromGroup: false,
      detachFromZone: false,
      preDragZoneFrames: [],
      brushRect: null,
      accentCss: '#38BDF8',
      textSec: '#94A3B8',
      runPluginRenderStage: () => {},
    });

    const moveTos = rec.calls.filter((c) => c.op === 'moveTo').map((c) => c.args as [number, number]);
    const lineTos = rec.calls.filter((c) => c.op === 'lineTo').map((c) => c.args as [number, number]);
    // spacing-x main span + 2 ticks (tick=4 at zoom=1)
    expect(moveTos).toContainEqual([100, 120]);
    expect(lineTos).toContainEqual([200, 120]);
    expect(moveTos).toContainEqual([100, 116]);
    expect(lineTos).toContainEqual([100, 124]);
    // spacing-y main span + 2 ticks
    expect(moveTos).toContainEqual([300, 50]);
    expect(lineTos).toContainEqual([300, 150]);
    expect(moveTos).toContainEqual([296, 50]);
    expect(lineTos).toContainEqual([304, 50]);
  });

  it('projects 2.5D rotate-handle stem and circle using node elevation', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        nodes: [{ id: 'n1', type: 'device', label: 'A', groupId: null, rotation: 0, attrs: {} }],
        edges: [],
        positions: { n1: [100, 100] },
      })
    );
    const { doc, snap } = makeSnapshot(engine, 1, ['n1']);
    const rotHandle = snap.handles.find((h) => h.kind === 'rotate-handle' && h.id === 'n1');
    expect(rotHandle).toBeDefined();

    const viewProj = resolveViewProjection({ tx: 200, ty: 200, zoom: 1 }, 800, 600, {
      pitchDeg: 52,
      yawDeg: 0,
      billboardNodes: true,
    });
    const theme = engine.theme.getCurrent();
    const rec = createRecordingCanvasCtx();

    renderSceneOverlaysAndWatermark({
      ctx: rec.ctx,
      opts: {
        pixelWidth: 800,
        pixelHeight: 600,
        dpr: 1,
        tx: 200,
        ty: 200,
        zoom: 1,
        includeOverlays: true,
        viewProjection: viewProj,
      },
      engine,
      doc,
      i18n: stubI18n,
      snapshot: snap,
      flowAnim: null,
      flowPalette: resolveFlowPalette(theme),
      flowColor: '#F97316',
      flowStepBadgeByNode: new Map(),
      flowActiveNodes: EMPTY_ID_SET,
      flowCompletedNodes: EMPTY_ID_SET,
      specialFixedIds: EMPTY_ID_SET,
      fixedDispersions: new Map(),
      fixedScale: 1,
      hoverTarget: { kind: 'rotate-handle', id: 'n1', world: { x: 0, y: 0 } },
      dragMode: 'none',
      curDragWorld: { x: 0, y: 0 },
      draggingEndpoint: null,
      resizingState: null,
      groupById: new Map(),
      activeSnapGuides: [],
      dropTargetGroupId: null,
      dropTargetZoneKey: null,
      detachFromGroup: false,
      detachFromZone: false,
      preDragZoneFrames: [],
      brushRect: null,
      accentCss: '#38BDF8',
      textSec: '#94A3B8',
      runPluginRenderStage: () => {},
    });

    // Hovered rotate handle radius in screen pixels is 6.5
    expect(rec.calls.some((c) => c.op === 'arc' && c.args[2] === 6.5)).toBe(true);
    expect(rec.calls.some((c) => c.op === 'setTransform')).toBe(true);
  });

  it('renders vertical-lr, top, and bottom group titles plus group badges with hover ring', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        groups: [
          makeGroup('gv', 'VERT', {
            titlePosition: 'left',
            badges: [{ id: 'gb1', text: 'G', anchor: 'top-right', fill: '#0EA5E9' }],
          }),
          makeGroup('gt', 'TOP', { titlePosition: 'top' }),
          makeGroup('gb', 'BOTTOM', { titlePosition: 'bottom' }),
        ],
        nodes: [
          { id: 'n1', type: 'device', label: 'A', groupId: 'gv', attrs: {} },
          { id: 'n2', type: 'device', label: 'B', groupId: 'gt', attrs: {} },
          { id: 'n3', type: 'device', label: 'C', groupId: 'gb', attrs: {} },
        ],
        edges: [],
        positions: { n1: [0, 0], n2: [320, 0], n3: [640, 0] },
      })
    );
    const { doc, snap } = makeSnapshot(engine, 1);
    const theme = engine.theme.getCurrent();
    const rec = createRecordingCanvasCtx();

    renderZonesAndGroups({
      ctx: rec.ctx,
      opts: { pixelWidth: 1000, pixelHeight: 600, dpr: 1, tx: 0, ty: 0, zoom: 1, includeOverlays: true },
      engine,
      doc,
      theme,
      i18n: stubI18n,
      zoneList: [],
      snapshot: snap,
      selectedSet: EMPTY_ID_SET,
      hoverTarget: { kind: 'group', id: 'gv', primitiveId: 'gb1', world: { x: 0, y: 0 } },
      previewDetach: false,
      draggingIds: [],
      dropTargetGroupId: null,
      dropTargetZoneKey: null,
      detachFromGroup: false,
      zoneBg: 'rgba(20,30,48,0.65)',
      zoneBorder: '#334155',
      zoneBgRgba: [0.08, 0.12, 0.19, 0.65],
      zoneBorderRgba: [0.2, 0.25, 0.33, 1],
      textPrim: '#F1F5F9',
      textSec: '#94A3B8',
      accentCss: '#38BDF8',
      semLod: 3,
    });

    const texts = rec.calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));
    // Vertical title renders one character per fillText call
    expect(texts).toContain('V');
    expect(texts).toContain('E');
    expect(texts).toContain('R');
    expect(texts).toContain('T');
    // Top and bottom titles render as line strings
    const topCall = rec.calls.find((c) => c.op === 'fillText' && String(c.args[0]).includes('TOP'));
    const botCall = rec.calls.find((c) => c.op === 'fillText' && String(c.args[0]).includes('BOTTOM'));
    expect(topCall).toBeDefined();
    expect(botCall).toBeDefined();
    expect(botCall!.args[2] as number).toBeGreaterThan(topCall!.args[2] as number);
    // Group badge hover ring stroked with accentCss
    expect(rec.calls.some((c) => c.op === 'stroke' && c.strokeStyle === '#38BDF8' && c.lineWidth === 2)).toBe(true);
    expect(rec.saveDepth).toBe(0);
  });
});
