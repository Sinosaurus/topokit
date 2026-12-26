import { createRenderer, defineComponent, h, provide, ref, shallowRef, type Slots, type VNode } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createTopoEngine,
  defaultTopoClipboard,
  TelemetryCollector,
  VIEW_KEY_NONE,
  type ElementId,
  type HitTarget,
  type I18nProvider,
  type Point,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import { buildSceneFrameIR, DEFAULT_LOD_THRESHOLDS, resolveSemanticLodLevel, type SnapGuide } from '@kaiyangjs/scene';
import {
  buildPickSnapshotForDoc,
  type SceneDragViewState,
  computeEffectivePositionsForDoc,
  hitTestMacroClusterBubble,
  hitTestMacroEscapeNode,
  prepareMacroConstellationFrame,
  projectWorldToScreen,
  recordMacroRenderedHits,
  renderSceneEdges,
  resolveViewProjection,
  ScreenSpaceCollisionGrid,
  TopoWebGL2Renderer,
  unprojectScreenToWorld,
  type ViewMode,
  type WebGL2EdgeInstance,
  type WebGL2ShapeInstance,
} from '@kaiyangjs/canvas';
import {
  evaluateEasing,
  normalizeEdgeOrderLabel,
  resolveEdgeAnimation,
  resolveNodeAnimation,
} from '../../../canvas/src/animation-config';
import { renderMacroEscapeBeacons } from '../../../canvas/src/macro-constellation-escape';
import {
  drawFlowStyledEdge,
  enqueueOrDrawEdgeArrows,
  flushArrowTriBatches,
  flushC2dEdgeBatches,
  type ArrowTriBatch,
  type C2dEdgeBatch,
} from '../../../canvas/src/scene-edges-pass';
import {
  applyBillboard25D,
  computeFlowHighlightSets,
  computeFocusModeDimSet,
  drawExternalStubNodeCard,
  renderCanvasToolOverlays,
} from '../../../canvas/src/scene-renderer-passes';
import { drawInteractionDragOverlays } from '../../../canvas/src/scene-drag-overlays';
import {
  bindTopoViewEngineEvents,
  createTopoViewBridge,
  createTopoViewWindowListeners,
  setupTopoViewContainerObservers,
} from '../topo-view-mount';
import { createTopoViewSceneAdapters } from '../topo-view-scene';
import { createTopoViewCanvasToolHost, createTopoViewExposed } from '../topo-view-exposed';
import { resolvePointerHoverHit, tryHandleMacroPointerDown, tryStartHandleInteraction } from '../pointer-hit-dispatch';
import { createRenderPipeline } from '../render-pipeline';
import { createDeleteConfirmController, renderDeleteConfirmModal } from '../delete-confirm-modal';
import { dispatchContextMenuAtClientPoint } from '../topo-view-vnode';
import {
  applyDrillDownGroupChange,
  getActiveTopoViewInstanceCount,
  releaseTopoViewCaches,
  retainTopoViewCaches,
} from '../topo-view-lifecycle';
import { createTopoViewProjectionController } from '../topo-view-projection';
import { createInputHandlers } from '../input-handlers';
import { resolveShortcutAction } from '../keyboard-shortcuts';
import { createTopoViewActions } from '../topo-view-actions';
import { renderWorkbenchSlots } from '../workbench-slots';
import {
  useTopoBackend,
  useTopoEngine,
  useTopoHistory,
  useTopoLenses,
  useTopoSelection,
  useTopoTheme,
  useTopoViewport,
} from '../composables';
import { createInteractionState, TOPO_CTX_KEY, type ActiveRenderBackend, type TopoProvidedContext } from '../types';

interface RecordedOp {
  op: string;
  args: unknown[];
  globalAlpha: number;
  strokeStyle: unknown;
  fillStyle: unknown;
  lineWidth: number;
  lineDash: number[];
  font: string;
  textAlign: string;
}

function createRecordingCanvasCtx(width = 800, height = 600) {
  const ops: RecordedOp[] = [];
  let lineDash: number[] = [];
  const stack: Array<{
    globalAlpha: number;
    strokeStyle: unknown;
    fillStyle: unknown;
    lineWidth: number;
    lineDash: number[];
    font: string;
    textAlign: string;
  }> = [];

  const rec = (op: string, args: unknown[]) => {
    ops.push({
      op,
      args,
      globalAlpha: ctx.globalAlpha,
      strokeStyle: ctx.strokeStyle,
      fillStyle: ctx.fillStyle,
      lineWidth: ctx.lineWidth,
      lineDash: [...lineDash],
      font: ctx.font,
      textAlign: ctx.textAlign,
    });
  };

  const ctx = {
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
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    save() {
      stack.push({
        globalAlpha: ctx.globalAlpha,
        strokeStyle: ctx.strokeStyle,
        fillStyle: ctx.fillStyle,
        lineWidth: ctx.lineWidth,
        lineDash: [...lineDash],
        font: ctx.font,
        textAlign: ctx.textAlign,
      });
    },
    restore() {
      const prev = stack.pop();
      if (prev) {
        ctx.globalAlpha = prev.globalAlpha;
        ctx.strokeStyle = prev.strokeStyle;
        ctx.fillStyle = prev.fillStyle;
        ctx.lineWidth = prev.lineWidth;
        lineDash = prev.lineDash;
        ctx.font = prev.font;
        ctx.textAlign = prev.textAlign;
      }
    },
    setTransform: (...args: unknown[]) => rec('setTransform', args),
    transform: (...args: unknown[]) => rec('transform', args),
    translate: (...args: unknown[]) => rec('translate', args),
    scale: (...args: unknown[]) => rec('scale', args),
    rotate: (...args: unknown[]) => rec('rotate', args),
    beginPath: () => rec('beginPath', []),
    closePath: () => rec('closePath', []),
    moveTo: (x: number, y: number) => rec('moveTo', [x, y]),
    lineTo: (x: number, y: number) => rec('lineTo', [x, y]),
    quadraticCurveTo: (...args: unknown[]) => rec('quadraticCurveTo', args),
    bezierCurveTo: (...args: unknown[]) => rec('bezierCurveTo', args),
    arc: (...args: unknown[]) => rec('arc', args),
    arcTo: (...args: unknown[]) => rec('arcTo', args),
    ellipse: (...args: unknown[]) => rec('ellipse', args),
    rect: (...args: unknown[]) => rec('rect', args),
    roundRect: (...args: unknown[]) => rec('roundRect', args),
    clip: () => rec('clip', []),
    stroke: () => rec('stroke', []),
    fill: () => rec('fill', []),
    fillRect: (...args: unknown[]) => rec('fillRect', args),
    strokeRect: (...args: unknown[]) => rec('strokeRect', args),
    clearRect: (...args: unknown[]) => rec('clearRect', args),
    drawImage: (...args: unknown[]) => rec('drawImage', args),
    fillText: (text: string, x: number, y: number) => rec('fillText', [text, x, y]),
    strokeText: (text: string, x: number, y: number) => rec('strokeText', [text, x, y]),
    measureText: (text: string) => ({ width: text.length * 7 }),
    setLineDash: (segments: number[]) => {
      lineDash = [...segments];
      rec('setLineDash', [lineDash]);
    },
    getLineDash: () => [...lineDash],
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
      width: w,
      height: h,
    }),
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    ops,
    getSaveBalance: () => stack.length,
  };
}

function makeI18n(): I18nProvider {
  const dict: Record<string, string> = {
    'canvas.externalStubTag': 'External',
    'canvas.dropIntoGroup': 'Drop into {label}',
    'canvas.dropIntoZone': 'Drop into zone {label}',
    'canvas.detachAndDropIntoZone': 'Detach & drop into {label}',
    'canvas.detachToFree': 'Detach to free',
    'canvas.detachFromZone': 'Detach from zone',
    'canvas.detachSubgroup': 'Detach subgroup',
    'canvas.detachFromGroup': 'Detach from group',
    'canvas.drillDownRoot': 'Root',
    'canvas.drillDownExit': 'Exit',
    'canvas.aggregateEdge': 'Aggregated',
    'a11y.selectionEmpty': 'Selection cleared',
    'a11y.selectionSummary': '{count} selected: {labels}',
    'a11y.groupExpanded': 'Expanded {label}',
    'a11y.groupCollapsed': 'Collapsed {label}',
    'a11y.dragCancelled': 'Drag cancelled',
    'a11y.nodesMoved': 'Moved {count} by {dx},{dy}',
  };
  let locale = 'en-US';
  return {
    getLocale: () => locale,
    setLocale: (loc) => {
      locale = loc;
    },
    registerLocale: () => {},
    t: (key, params) => {
      let msg = dict[key] ?? key;
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          msg = msg.split(`{${k}}`).join(String(v));
        }
      }
      return msg;
    },
    onChange: () => ({ dispose: () => {} }),
  };
}

function makeBaseDoc(
  nodes: TopoDocument['graph']['nodes'],
  edges: TopoDocument['graph']['edges'],
  positions: Record<string, [number, number]>,
  groups: TopoDocument['groups'] = [],
  groupUi: Record<string, { state: 'expanded' | 'collapsed' }> = {}
): TopoDocument {
  const doc = createTopoEngine().getDocument();
  doc.groups = groups;
  doc.graph.nodes = nodes;
  doc.graph.edges = edges;
  doc.views[VIEW_KEY_NONE]!.positions = positions;
  doc.views[VIEW_KEY_NONE]!.groupUi = groupUi;
  return doc;
}

function makeSnapState(overrides: Partial<SceneDragViewState> = {}): SceneDragViewState {
  return {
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
    zoom: 1,
    edgeAnchorMode: 'edge',
    ...overrides,
  };
}

function makeGroup(id: string, label: string, parentId: string | null = null): TopoDocument['groups'][number] {
  return {
    id,
    parentId,
    label,
    type: 'default-group',
    attrs: {},
    expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
    aggregateEdges: 'merge-by-type',
    emptyPolicy: 'keep',
  };
}

function makeWebGL2StubCanvas() {
  const listeners = new Map<string, Set<EventListener>>();
  let contextLostFlag = false;
  const deleted = { buffers: 0, vaos: 0, programs: 0, shaders: 0 };
  let nextObjId = 1;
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
    TRIANGLE_STRIP: 0x0005,
    COLOR_BUFFER_BIT: 0x4000,
    createShader: () => ({ id: nextObjId++ }),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    deleteShader: () => {
      deleted.shaders += 1;
    },
    createProgram: () => ({ id: nextObjId++ }),
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    deleteProgram: () => {
      deleted.programs += 1;
    },
    getUniformLocation: (_p: unknown, name: string) => ({ name }),
    createBuffer: () => ({ id: nextObjId++ }),
    deleteBuffer: () => {
      deleted.buffers += 1;
    },
    bindBuffer: () => {},
    bufferData: () => {},
    bufferSubData: () => {},
    createVertexArray: () => ({ id: nextObjId++ }),
    deleteVertexArray: () => {
      deleted.vaos += 1;
    },
    bindVertexArray: () => {},
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    vertexAttribDivisor: () => {},
    enable: () => {},
    blendFunc: () => {},
    useProgram: () => {},
    uniform1f: () => {},
    uniform2f: () => {},
    uniform3f: () => {},
    drawArraysInstanced: () => {},
    viewport: () => {},
    clearColor: () => {},
    clear: () => {},
    isContextLost: () => contextLostFlag,
  };

  const canvas = {
    width: 800,
    height: 600,
    getContext: (kind: string) => (kind === 'webgl2' ? gl : null),
    addEventListener: (type: string, fn: EventListener) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener: (type: string, fn: EventListener) => {
      listeners.get(type)?.delete(fn);
    },
    dispatch: (type: string) => {
      let prevented = false;
      const ev = {
        type,
        preventDefault: () => {
          prevented = true;
        },
      } as unknown as Event;
      for (const fn of Array.from(listeners.get(type) ?? [])) {
        fn(ev);
      }
      return { prevented };
    },
    setContextLost: (lost: boolean) => {
      contextLostFlag = lost;
    },
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
    deleted,
  };
  return canvas;
}

function makeFakeWindow() {
  const listeners = new Map<string, Set<EventListener>>();
  return {
    devicePixelRatio: 1,
    addEventListener: (type: string, fn: EventListener) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener: (type: string, fn: EventListener) => {
      listeners.get(type)?.delete(fn);
    },
    dispatch: (type: string, event: unknown) => {
      for (const fn of Array.from(listeners.get(type) ?? [])) {
        fn(event as Event);
      }
    },
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
    setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id),
  };
}

interface TestVNode {
  kind: 'el' | 'text' | 'comment';
  tag?: string;
  props: Record<string, unknown>;
  text?: string;
  children: TestVNode[];
}

function mountVNode(vnode: VNode) {
  const root: TestVNode = { kind: 'el', tag: 'root', props: {}, children: [] };
  const renderer = createRenderer<TestVNode, TestVNode>({
    createElement: (tag) => ({ kind: 'el', tag, props: {}, children: [] }),
    createText: (text) => ({ kind: 'text', props: {}, text, children: [] }),
    createComment: (text) => ({ kind: 'comment', props: {}, text, children: [] }),
    setText: (node, text) => {
      node.text = text;
    },
    setElementText: (node, text) => {
      node.text = text;
      node.children = [];
    },
    patchProp: (el, key, _prev, next) => {
      el.props[key] = next;
    },
    insert: (child, parent, anchor) => {
      const idx = anchor ? parent.children.indexOf(anchor) : -1;
      if (idx >= 0) parent.children.splice(idx, 0, child);
      else parent.children.push(child);
    },
    remove: (child) => {
      const idx = root.children.indexOf(child);
      if (idx >= 0) root.children.splice(idx, 1);
    },
    parentNode: () => root,
    nextSibling: () => null,
  });
  renderer.render(vnode, root);
  return { root, unmount: () => renderer.render(null, root) };
}

function findByClass(node: TestVNode, cls: string): TestVNode | null {
  if (typeof node.props.class === 'string' && node.props.class.split(/\s+/).includes(cls)) return node;
  for (const ch of node.children) {
    const found = findByClass(ch, cls);
    if (found) return found;
  }
  return null;
}

describe('Canvas & Vue Feature Regression Suite [FEAT-25..FEAT-44]', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    while (getActiveTopoViewInstanceCount() > 0) {
      releaseTopoViewCaches();
    }
  });

  it('[FEAT-25] dual backend init emits backend:change and increments telemetry fallback even when default is already canvas2d', () => {
    const fakeWin = makeFakeWindow();
    vi.stubGlobal('window', fakeWin);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(16);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});

    const engine = createTopoEngine();
    const telemetry = new TelemetryCollector();
    const activeBackendMirror = shallowRef<ActiveRenderBackend>('canvas2d');
    const glCanvasRef = ref<HTMLCanvasElement | null>(null);
    const engineEvents: Array<{ kind: string; reason: string }> = [];
    const emitted: Array<{ kind: ActiveRenderBackend; reason: string }> = [];
    engine.events.on('backend:change', (payload) => engineEvents.push(payload));

    const pipeline = createRenderPipeline({
      ix: createInteractionState(),
      engineRef: shallowRef(engine),
      containerRef: ref(null),
      glCanvasRef,
      canvasRef: ref(null),
      activeBackendMirror,
      cam: { tx: 0, ty: 0, zoom: 1 },
      initialRendererPref: 'auto',
      getFlowAnimation: () => null,
      getTelemetry: () => telemetry,
      drawSceneOnContext: () => {},
      drawDragDynamicOverlay: () => {},
      emitBackendChange: (p) => emitted.push(p),
    });

    // 1. gl-canvas-missing from default 'canvas2d'
    pipeline.initOrSwitchBackend('webgl2', 'init');
    expect(activeBackendMirror.value).toBe('canvas2d');
    expect(engineEvents).toEqual([{ kind: 'canvas2d', reason: 'gl-canvas-missing' }]);
    expect(emitted).toEqual([{ kind: 'canvas2d', reason: 'gl-canvas-missing' }]);
    expect(telemetry.snapshot().counters.backendFallbackCount).toBe(1);

    // 2. webgl2-unavailable from default 'canvas2d'
    glCanvasRef.value = { getContext: () => null } as unknown as HTMLCanvasElement;
    pipeline.initOrSwitchBackend('auto', 'init');
    expect(activeBackendMirror.value).toBe('canvas2d');
    expect(engineEvents).toEqual([
      { kind: 'canvas2d', reason: 'gl-canvas-missing' },
      { kind: 'canvas2d', reason: 'webgl2-unavailable' },
    ]);
    expect(emitted).toHaveLength(2);
    expect(emitted[1]).toEqual({ kind: 'canvas2d', reason: 'webgl2-unavailable' });
    expect(telemetry.snapshot().counters.backendFallbackCount).toBe(2);

    pipeline.dispose();
  });

  it('[FEAT-26] WebGL2 renderer recovers from webglcontextlost/restored and frees GPU resources and listeners on dispose', () => {
    const stubCanvas = makeWebGL2StubCanvas();
    const onContextLost = vi.fn();
    const onContextRestored = vi.fn();
    const renderer = new TopoWebGL2Renderer(stubCanvas as unknown as HTMLCanvasElement, {
      onContextLost,
      onContextRestored,
    });

    expect(stubCanvas.listenerCount('webglcontextlost')).toBe(1);
    expect(stubCanvas.listenerCount('webglcontextrestored')).toBe(1);
    expect(renderer.isLost()).toBe(false);

    const lostResult = stubCanvas.dispatch('webglcontextlost');
    expect(lostResult.prevented).toBe(true);
    expect(onContextLost).toHaveBeenCalledTimes(1);
    expect(renderer.isLost()).toBe(true);
    expect(
      renderer.render({
        cssWidth: 800,
        cssHeight: 600,
        dpr: 1,
        camera: { tx: 0, ty: 0, zoom: 1 },
        clearColor: [0, 0, 0, 1],
        bgShapes: [],
        edges: [],
        fgShapes: [],
      })
    ).toBe(false);

    stubCanvas.setContextLost(false);
    stubCanvas.dispatch('webglcontextrestored');
    expect(onContextRestored).toHaveBeenCalledTimes(1);
    expect(renderer.isLost()).toBe(false);
    expect(
      renderer.render({
        cssWidth: 800,
        cssHeight: 600,
        dpr: 1,
        camera: { tx: 0, ty: 0, zoom: 1 },
        clearColor: [0, 0, 0, 1],
        bgShapes: [
          {
            cx: 100,
            cy: 100,
            w: 40,
            h: 20,
            radius: 4,
            strokeWidth: 1,
            shapeKind: 0,
            fill: [1, 1, 1, 1],
            stroke: [0, 0, 0, 1],
          },
        ] satisfies WebGL2ShapeInstance[],
        edges: [
          {
            p0x: 0,
            p0y: 0,
            p1x: 50,
            p1y: 10,
            p2x: 100,
            p2y: 0,
            width: 1,
            dashPeriod: 0,
            color: [1, 0, 0, 1],
          },
        ] satisfies WebGL2EdgeInstance[],
        fgShapes: [],
      })
    ).toBe(true);

    renderer.dispose();
    expect(stubCanvas.listenerCount('webglcontextlost')).toBe(0);
    expect(stubCanvas.listenerCount('webglcontextrestored')).toBe(0);
    expect(stubCanvas.deleted.vaos).toBe(3);
    expect(stubCanvas.deleted.buffers).toBe(5);
    expect(stubCanvas.deleted.programs).toBe(2);

    // Idempotent second dispose does not double-delete
    renderer.dispose();
    expect(stubCanvas.deleted.vaos).toBe(3);
    expect(stubCanvas.deleted.programs).toBe(2);
  });

  it('[FEAT-27] 4-level semantic LOD transitions strictly across l0/l1/l2/l3 thresholds and honors ignoreLod', () => {
    const custom = { l0MaxZoom: 0.25, l1MaxZoom: 0.5, l2MaxZoom: 0.85, detailMinZoom: 1.4 };
    expect(resolveSemanticLodLevel(0.249, custom)).toBe(0);
    expect(resolveSemanticLodLevel(0.25, custom)).toBe(1);
    expect(resolveSemanticLodLevel(0.499, custom)).toBe(1);
    expect(resolveSemanticLodLevel(0.5, custom)).toBe(2);
    expect(resolveSemanticLodLevel(0.849, custom)).toBe(2);
    expect(resolveSemanticLodLevel(0.85, custom)).toBe(3);

    const engine = createTopoEngine();
    const doc = makeBaseDoc([{ id: 'n1', type: 'device', label: 'Core', groupId: null, attrs: {} }], [], {
      n1: [100, 100],
    });
    engine.load(doc);
    const theme = engine.theme.getCurrent();

    const lod0Frame = buildSceneFrameIR(doc, theme, { zoom: 0.12, lodThresholds: custom });
    expect(lod0Frame.lodLevel).toBe(0);

    const forcedFull = buildSceneFrameIR(doc, theme, { zoom: 0.12, lodThresholds: custom, ignoreLod: true });
    expect(forcedFull.lodLevel).toBe(3);
  });

  it('[FEAT-28] macro constellation renders escape beacons with orbit tether, suppresses hub dots at deep L0, hits accurately, and invalidates on liveMetrics version change', () => {
    const engine = createTopoEngine();
    const groups = [makeGroup('g1', 'Cluster A'), makeGroup('g2', 'Cluster B')];
    const nodes: TopoDocument['graph']['nodes'] = [];
    const positions: Record<string, [number, number]> = {};
    for (let i = 0; i < 6; i++) {
      const id = `a${i}`;
      nodes.push({
        id,
        type: 'device',
        label: `Cluster A-Node-${i}`,
        groupId: 'g1',
        attrs: i === 0 ? { status: 'critical' } : {},
      });
      positions[id] = [100 + (i % 3) * 20, 100 + Math.floor(i / 3) * 20];
    }
    for (let i = 0; i < 6; i++) {
      const id = `b${i}`;
      nodes.push({ id, type: 'device', label: `Cluster B-Node-${i}`, groupId: 'g2', attrs: {} });
      positions[id] = [600 + (i % 3) * 20, 100 + Math.floor(i / 3) * 20];
    }
    const edges: TopoDocument['graph']['edges'] = [
      { id: 'e-cross', type: 'link', source: 'a0', target: 'b0', directed: true, attrs: {} },
    ];
    const doc = makeBaseDoc(nodes, edges, positions, groups, {
      g1: { state: 'expanded' },
      g2: { state: 'expanded' },
    });
    engine.load(doc);

    const snap = buildPickSnapshotForDoc(engine, doc, positions, false, makeSnapState({ zoom: 0.12 }));
    const groupById = new Map(doc.groups.map((g) => [g.id, g]));
    const frame1 = prepareMacroConstellationFrame({
      rawConfig: { minNodeCount: 6, showClusterBubbles: true, enableVisualEscape: true, maxEscapeLabels: 6 },
      zoom: 0.12,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc,
      engine,
      zoneList: [],
      snapshot: snap,
      groupById,
      isLightTheme: false,
      hasLiveMetrics: true,
    });
    expect(frame1).not.toBeNull();
    expect(frame1!.clusters).toHaveLength(2);
    expect(frame1!.clusterLinks).toHaveLength(1);
    expect(frame1!.clusterLinks[0]!.edgeCount).toBe(1);
    expect(frame1!.escapedNodes.some((n) => n.id === 'a0' && n.level === 'critical')).toBe(true);

    // liveMetrics version bump must invalidate cached cluster topology
    const beforeCritical = frame1!.totalAlertCount;
    engine.liveMetrics.setNode('b0', { status: 'critical' });
    const frame2 = prepareMacroConstellationFrame({
      rawConfig: { minNodeCount: 6, showClusterBubbles: true, enableVisualEscape: true, maxEscapeLabels: 6 },
      zoom: 0.12,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc,
      engine,
      zoneList: [],
      snapshot: snap,
      groupById,
      isLightTheme: false,
      hasLiveMetrics: true,
    });
    expect(frame2!.totalAlertCount).toBe(beforeCritical + 1);
    expect(frame2!.escapedNodes.some((n) => n.id === 'b0' && n.level === 'critical')).toBe(true);

    // Render escape beacons with parent orb overlapping a0 to trigger orbit tether,
    // and ensure a deep-L0 hub node is skipped when unselected.
    const { ctx, ops, getSaveBalance } = createRecordingCanvasCtx(800, 600);
    const frameWithHub = {
      ...frame2!,
      lodState: { ...frame2!.lodState, clusterMix: 0.9, showEscapeLabels: true },
      escapedNodes: [
        ...frame2!.escapedNodes,
        {
          id: 'hub-hidden',
          label: 'HiddenHub',
          clusterId: 'grp:g1',
          cx: 120,
          cy: 120,
          level: 'hub' as const,
          score: 10,
          degree: 12,
        },
      ],
    };
    const screenPosByCluster = new Map([
      ['grp:g1', { sx: 120, sy: 120, r: 40 }],
      ['grp:g2', { sx: 620, sy: 120, r: 40 }],
    ]);
    const hits = renderMacroEscapeBeacons({
      ctx,
      frame: frameWithHub,
      cssW: 800,
      cssH: 600,
      isLightTheme: false,
      flowPhase: 0.25,
      pulse: 0.5,
      themeAccent: '#38BDF8',
      shouldDrawBubbles: true,
      selectedSet: new Set(),
      dimSet: new Set(),
      hoveredEscapeNodeId: null,
      hasClusterSpotlight: false,
      activeFocusClusterIds: new Set(),
      neighborClusterIds: new Set(),
      screenPosByCluster,
      toScreen: (wx, wy) => [wx, wy],
      grid: new ScreenSpaceCollisionGrid(),
    });
    expect(getSaveBalance()).toBe(0);
    expect(hits.some((h) => h.nodeId === 'hub-hidden')).toBe(false);
    const a0Hit = hits.find((h) => h.nodeId === 'a0')!;
    expect(a0Hit).toBeDefined();
    // Orbit displacement pushes beacon outside parent orb radius 40 + coreR 5.4 + 10 = 55.4
    expect(Math.hypot(a0Hit.sx - 120, a0Hit.sy - 120)).toBeGreaterThanOrEqual(55);
    expect(ops.some((o) => o.op === 'setLineDash' && (o.args[0] as number[]).join(',') === '2,2')).toBe(true);
    expect(a0Hit.pillBox).toBeDefined();

    // Hit testing escape node & cluster bubble via real rendered hit registry
    recordMacroRenderedHits(snap, {
      orbs: [{ clusterId: 'grp:g1', groupId: 'g1', sx: 120, sy: 120, radius: 40 }],
      escapes: hits,
      links: [],
      active: true,
    });
    expect(hitTestMacroEscapeNode(snap, a0Hit.sx, a0Hit.sy, 2)).toBe('a0');
    const bubbleHit = hitTestMacroClusterBubble({
      screenX: 120,
      screenY: 120,
      zoom: 0.12,
      tx: 0,
      ty: 0,
      rawConfig: { minNodeCount: 6, showClusterBubbles: true },
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc,
      engine,
      snapshot: snap,
    });
    expect(bubbleHit).toBe('g1');
  });

  it('[FEAT-29] 2.5D isometric projection round-trips world/screen coordinates and cancels pending mode tween on dispose', () => {
    const cam = { tx: 120, ty: 80, zoom: 1.25 };
    const proj = resolveViewProjection(cam, 800, 600, {
      pitchDeg: 42,
      yawDeg: -22,
      nodeElevation: 18,
      groupExtrusion: 12,
      arcLift: 40,
      billboardNodes: true,
    });
    expect(proj.active).toBe(true);

    const worldPt = { x: 245, y: -110 };
    const scr = projectWorldToScreen(proj, worldPt.x, worldPt.y, 0);
    const back = unprojectScreenToWorld(proj, scr.x, scr.y);
    expect(back.x).toBeCloseTo(worldPt.x, 4);
    expect(back.y).toBeCloseTo(worldPt.y, 4);

    // Elevation shifts screen point along upward projection vector
    const lifted = projectWorldToScreen(proj, worldPt.x, worldPt.y, 20);
    expect(Math.hypot(lifted.x - scr.x, lifted.y - scr.y)).toBeGreaterThan(5);

    // Tween cancel on dispose
    const cancelled: number[] = [];
    let rafSeq = 10;
    vi.stubGlobal('requestAnimationFrame', () => ++rafSeq);
    vi.stubGlobal('cancelAnimationFrame', (id: number) => cancelled.push(id));

    const viewModeMirror = shallowRef<ViewMode>('2d');
    const ctrl = createTopoViewProjectionController({
      cam,
      containerRef: ref({ clientWidth: 800, clientHeight: 600 } as HTMLDivElement),
      viewModeMirror,
      getPropView3dConfig: () => ({ pitch: 40, yaw: 15 }),
      invalidateC2dCache: () => {},
      requestRender: () => {},
      onViewModeChanged: () => {},
    });
    ctrl.setViewMode('2.5d', { animate: true });
    expect(viewModeMirror.value).toBe('2.5d');
    ctrl.dispose();
    expect(cancelled).toContain(11);
  });

  it('[FEAT-30] animation-config handles sequential, parallel, activeSteps, arrow-flow, reflow, grow, pulse, order labels, and clamping', () => {
    const seqAnim = resolveEdgeAnimation({
      edgeId: 'e2',
      flowAnim: {
        active: true,
        mode: 'sequential',
        currentStep: 1,
        steps: [
          { nodeIds: ['n1'], edgeIds: ['e1'] },
          { nodeIds: ['n2'], edgeIds: ['e2'] },
        ],
        showEdgeOrder: true,
        effect: 'grow',
        direction: 'ping-pong',
        speed: 99,
        packetCount: 12,
      },
      isFlowActive: true,
    });
    expect(seqAnim).not.toBeNull();
    expect(seqAnim!.effect).toBe('grow');
    expect(seqAnim!.direction).toBe('ping-pong');
    expect(seqAnim!.reflow).toBe(true);
    expect(seqAnim!.speed).toBe(6); // clamped max
    expect(seqAnim!.packetCount).toBe(6); // clamped max
    expect(seqAnim!.orderLabel?.text).toBe('2');

    // Explicit prop arrow-flow overrides attr and disables reflow for bidirectional
    const overridden = resolveEdgeAnimation({
      edgeId: 'e1',
      propConfig: { enabled: true, effect: 'arrow-flow', direction: 'bidirectional', speed: 0.01, packetCount: 0 },
      attrRaw: { enabled: true, effect: 'dot', speed: 3 },
      isFlowActive: true,
    });
    expect(overridden!.effect).toBe('arrow-flow');
    expect(overridden!.reflow).toBeUndefined();
    expect(overridden!.speed).toBe(0.1); // clamped min
    expect(overridden!.packetCount).toBe(1); // clamped min

    // Disabled prop completely suppresses flow animation
    expect(
      resolveEdgeAnimation({
        edgeId: 'e1',
        propConfig: { enabled: false },
        isFlowActive: true,
      })
    ).toBeNull();

    // Order label position aliases & clamping
    expect(normalizeEdgeOrderLabel({ text: 'A', position: 'start', radius: 2, fontSize: 50, borderWidth: 9 })).toEqual({
      text: 'A',
      position: 0.2,
      offset: undefined,
      background: undefined,
      color: '#FFFFFF',
      borderColor: '#FFFFFF',
      borderWidth: 4,
      fontSize: 20,
      shape: 'circle',
      radius: 7,
    });
    expect(normalizeEdgeOrderLabel({ text: 'B', position: 0.99 })!.position).toBe(0.94);

    // Node pulse animation clamping
    const nodeAnim = resolveNodeAnimation({
      attrRaw: { enabled: true, effect: 'pulse', speed: 10, intensity: 5 },
      isNodeFlowActive: false,
    });
    expect(nodeAnim).toEqual({ enabled: true, effect: 'pulse', color: undefined, speed: 6, intensity: 2 });

    // Easing checks (hand-derived literals)
    expect(evaluateEasing(0.5, 'linear')).toBe(0.5);
    expect(evaluateEasing(0.5, 'ease-out')).toBeCloseTo(0.875, 6);
    expect(evaluateEasing(0.5, 'ease-in-out')).toBeCloseTo(0.5, 6);
    expect(evaluateEasing(2, 'linear')).toBe(1);
    expect(evaluateEasing(-1, 'linear')).toBe(0);
  });

  it('[FEAT-31] scene-edges-pass preserves trimmed clone coordinates, hub-declutter alpha, arrow-flow static arrow suppression, and batch flushing', () => {
    const engine = createTopoEngine();
    // Hub h0 with 6 outgoing edges triggers hub-declutter (maxEndDeg >= 6 -> alpha 0.56)
    const nodes: TopoDocument['graph']['nodes'] = [
      { id: 'h0', type: 'device', label: 'Hub', groupId: null, attrs: {} },
    ];
    const edges: TopoDocument['graph']['edges'] = [];
    const positions: Record<string, [number, number]> = { h0: [300, 300] };
    for (let i = 0; i < 6; i++) {
      const nid = `s${i}`;
      nodes.push({ id: nid, type: 'device', label: `Spoke ${i}`, groupId: null, attrs: {} });
      positions[nid] = [100 + i * 90, i < 3 ? 100 : 500];
      edges.push({
        id: `e${i}`,
        type: 'link',
        source: 'h0',
        target: nid,
        directed: true,
        attrs:
          i === 0
            ? { animation: { enabled: true, effect: 'arrow-flow', direction: 'ping-pong' } }
            : i === 1
              ? { animation: { enabled: true, effect: 'dash-dot', direction: 'forward' } }
              : {},
      });
    }
    const doc = makeBaseDoc(nodes, edges, positions);
    engine.load(doc);
    const snap = buildPickSnapshotForDoc(engine, doc, positions, false, makeSnapState({ zoom: 1 }));
    const theme = engine.theme.getCurrent();
    const { ctx, ops } = createRecordingCanvasCtx(800, 600);

    const drew = renderSceneEdges({
      ctx,
      opts: {
        pixelWidth: 800,
        pixelHeight: 600,
        dpr: 1,
        tx: 0,
        ty: 0,
        zoom: 1,
        includeOverlays: true,
        webglOverlayOnly: false,
      },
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
      i18n: makeI18n(),
      bgCss: '#0B101B',
      flowAnim: null,
      edgeAnimations: null,
      flowPalette: {
        highlightColor: '#38BDF8',
        persistentColor: '#22D3EE',
        glowColor: 'rgba(56,189,248,0.2)',
      } as never,
      flowColor: '#38BDF8',
      flowActiveEdges: new Set(),
      flowCompletedEdges: new Set(),
      flowPhase: 0.3,
      hasLiveMetrics: false,
      accentCss: '#38BDF8',
      textSec: '#94A3B8',
      viewMinX: -100,
      viewMinY: -100,
      viewMaxX: 900,
      viewMaxY: 700,
      runPluginRenderStage: () => {},
    });
    expect(drew).toBe(true);

    // Hub-decluttered plain edges e2..e5 must preserve alpha = 0.56 (not reset to 1)
    const declutterStrokes = ops.filter((o) => o.op === 'stroke' && Math.abs(o.globalAlpha - 0.56) < 0.02);
    expect(declutterStrokes.length).toBeGreaterThanOrEqual(1);

    // Distinct moveTo coordinates for batched trimmed edges prove trimmed clone integrity (no scratch aliasing)
    const moveTos = ops
      .filter((o) => o.op === 'moveTo')
      .map((o) => `${Math.round(o.args[0] as number)},${Math.round(o.args[1] as number)}`);
    expect(new Set(moveTos).size).toBeGreaterThanOrEqual(4);

    // Verify arrow-flow with ping-pong suppresses static triangle arrow whereas forward dash-dot keeps it
    const arrowBatches = new Map<string, ArrowTriBatch>();
    const directCtx = createRecordingCanvasCtx(400, 400);
    enqueueOrDrawEdgeArrows({
      ctx: directCtx.ctx,
      arrowTriBatches: arrowBatches,
      arrowColor: '#38BDF8',
      arrowAlpha: 0.56,
      arrowSz: 8,
      arrowTarget: 'triangle',
      arrowSource: 'none',
      arrowFrom: { x: 0, y: 0 },
      arrowTo: { x: 50, y: 0 },
      sourceArrowFrom: { x: 50, y: 0 },
      sourceArrowTo: { x: 0, y: 0 },
    });
    flushArrowTriBatches(directCtx.ctx, arrowBatches);
    expect(directCtx.ops.some((o) => o.op === 'fill' && Math.abs(o.globalAlpha - 0.56) < 0.01)).toBe(true);

    // Verify direct flushC2dEdgeBatches resets dash when transitioning from dashed to solid
    const c2dBatches = new Map<string, C2dEdgeBatch>([
      [
        'dashed',
        {
          color: '#fff',
          width: 2,
          alpha: 0.5,
          dash: [4, 2],
          items: [{ pts: new Float32Array([0, 0, 10, 0]), curveKind: 0 }],
        },
      ],
      [
        'solid',
        {
          color: '#fff',
          width: 2,
          alpha: 0.56,
          dash: [],
          items: [{ pts: new Float32Array([0, 10, 10, 10]), curveKind: 0 }],
        },
      ],
    ]);
    const batchRec = createRecordingCanvasCtx(200, 200);
    flushC2dEdgeBatches(batchRec.ctx, c2dBatches, 3);
    const dashOps = batchRec.ops.filter((o) => o.op === 'setLineDash');
    expect(dashOps).toHaveLength(2);
    expect(dashOps[0]!.args[0]).toEqual([4, 2]);
    expect(dashOps[1]!.args[0]).toEqual([]);

    // Confirm e0 (arrow-flow ping-pong) did NOT enqueue a static arrow at e0's target while e1 did
    const e0Meta = snap.edgeMeta.get('e0')!;
    const e1Meta = snap.edgeMeta.get('e1')!;
    const e0TipDrawn = ops.some(
      (o) =>
        o.op === 'moveTo' &&
        Math.abs((o.args[0] as number) - e0Meta.arrowTo.x) < 1.5 &&
        Math.abs((o.args[1] as number) - e0Meta.arrowTo.y) < 1.5
    );
    const e1TipDrawn = ops.some(
      (o) =>
        o.op === 'moveTo' &&
        Math.abs((o.args[0] as number) - e1Meta.arrowTo.x) < 1.5 &&
        Math.abs((o.args[1] as number) - e1Meta.arrowTo.y) < 1.5
    );
    expect(e0TipDrawn).toBe(false);
    expect(e1TipDrawn).toBe(true);

    // Smoke drawFlowStyledEdge with grow mode
    const growRec = createRecordingCanvasCtx(200, 200);
    drawFlowStyledEdge({
      ctx: growRec.ctx,
      edgeId: 'e1',
      doc,
      drawPts: new Float32Array([0, 0, 100, 0]),
      renderCurveKind: 0,
      meta: { mode: 'straight' },
      isFlowActive: true,
      resolvedEdgeAnim: { enabled: true, effect: 'grow', direction: 'forward', speed: 1, packetCount: 1 },
      edgeFlowColor: '#38BDF8',
      flowPhase: 0.4,
      showArrows: true,
      edgeEval: { arrowTarget: 'triangle', arrowSource: 'none' } as never,
      arrowSz: 8,
      arrowColor: '#38BDF8',
    });
    expect(growRec.ops.some((o) => o.op === 'setLineDash' && (o.args[0] as number[]).join(',') === '5,5')).toBe(true);
  });

  it('[FEAT-32] scene-renderer-passes computes focus dim sets, flow highlight sets, external stub card, and isolates canvas tool errors', () => {
    const engine = createTopoEngine();
    const doc = makeBaseDoc(
      [
        { id: 'n1', type: 'device', label: 'N1', groupId: null, attrs: {} },
        { id: 'n2', type: 'device', label: 'N2', groupId: null, attrs: {} },
        { id: 'n3', type: 'device', label: 'N3', groupId: null, attrs: {} },
      ],
      [{ id: 'e12', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }],
      { n1: [100, 100], n2: [300, 100], n3: [500, 300] }
    );
    engine.load(doc);
    const snap = buildPickSnapshotForDoc(
      engine,
      doc,
      doc.views[VIEW_KEY_NONE]!.positions,
      false,
      makeSnapState({ zoom: 1 })
    );

    // Focus mode hovering n1 keeps n1, n2, e12 and dims only n3
    const dimSet = computeFocusModeDimSet({
      baseDimSet: new Set(),
      hoverTarget: { kind: 'node', id: 'n1', world: { x: 100, y: 100 } },
      selectedSet: new Set(),
      snapshot: snap,
    });
    expect(dimSet.has('n1')).toBe(false);
    expect(dimSet.has('n2')).toBe(false);
    expect(dimSet.has('e12')).toBe(false);
    expect(dimSet.has('n3')).toBe(true);

    // Flow highlights with activeSteps + lens edge flow
    const flowSets = computeFlowHighlightSets({
      lensEdgeFlows: new Map([['e-lens', { enabled: true }]]),
      flowAnim: {
        active: true,
        mode: 'sequential',
        currentStep: 0,
        activeSteps: [0, 2],
        steps: [
          { nodeIds: ['n1'], edgeIds: ['e12'] },
          { nodeIds: ['n2'], edgeIds: ['e23'] },
          { nodeIds: ['n3'], edgeIds: ['e34'] },
        ],
      },
    });
    expect(flowSets.flowActiveNodes.has('n1')).toBe(true);
    expect(flowSets.flowActiveNodes.has('n2')).toBe(false);
    expect(flowSets.flowActiveNodes.has('n3')).toBe(true);
    expect(flowSets.flowActiveEdges.has('e-lens')).toBe(true);
    expect(flowSets.flowStepBadgeByNode.get('n3')).toBe(3);

    // External stub card + 2.5D billboard guard
    const { ctx, ops, getSaveBalance } = createRecordingCanvasCtx(800, 600);
    const usedBb = applyBillboard25D({
      ctx,
      is25d: false,
      dpr: 1,
      zoom: 1,
      isLightTheme: false,
      bounds: { x: 10, y: 10, width: 120, height: 48 },
      elevation: 16,
      alphaMulForRim: 1,
    });
    expect(usedBb).toBe(false);
    drawExternalStubNodeCard({
      ctx,
      pn: {
        id: '__ext__:g2',
        bounds: { x: 20, y: 20, width: 140, height: 50 },
        isExternalStub: true,
        externalLabel: 'Upstream Spine',
      } as never,
      is25d: false,
      isLightTheme: false,
      alphaMul: 1,
      isSel: false,
      isHoverStub: true,
      surfaceCss: '#0F172A',
      accentCss: '#38BDF8',
      textPrim: '#F8FAFC',
      textSec: '#64748B',
      i18n: makeI18n(),
      beginBillboard25D: () => false,
    });
    expect(getSaveBalance()).toBe(0);
    expect(ops.some((o) => o.op === 'fillText' && String(o.args[0]).includes('External'))).toBe(true);
    expect(ops.some((o) => o.op === 'fillText' && o.args[0] === 'Upstream Spine')).toBe(true);

    // Canvas tool overlay error isolation: throwing tool 1 must not prevent tool 2 from painting
    const tool2Painted = vi.fn();
    engine.plugins.registerCanvasTool({
      id: 'bad-tool',
      renderCanvas: () => {
        throw new Error('boom');
      },
    });
    engine.plugins.registerCanvasTool({
      id: 'good-tool',
      renderCanvas: (c, frame) => {
        const ctx2d = c as CanvasRenderingContext2D;
        ctx2d.save();
        tool2Painted(frame.width, frame.height);
        ctx2d.restore();
      },
    });
    expect(() =>
      renderCanvasToolOverlays({
        ctx,
        engine,
        zoom: 1,
        dpr: 1,
        width: 800,
        height: 600,
        flowPhase: 0,
        includeOverlays: true,
        isLightTheme: false,
        is25d: false,
      })
    ).not.toThrow();
    expect(tool2Painted).toHaveBeenCalledWith(800, 600);
  });

  it('[FEAT-33] scene-drag-overlays renders rotate pill, connect preview with port snap, resize pill, spacing guides, drop pill, and brush rect', () => {
    const engine = createTopoEngine();
    const doc = makeBaseDoc(
      [
        { id: 'n1', type: 'device', label: 'Src', groupId: null, attrs: {} },
        {
          id: 'n2',
          type: 'device',
          label: 'Tgt',
          groupId: null,
          ports: [{ id: 'p-left', side: 'left', offset: 0.5 }],
          attrs: {},
        },
      ],
      [],
      { n1: [100, 100], n2: [360, 100] },
      [makeGroup('g1', 'Zone Alpha')],
      { g1: { state: 'expanded' } }
    );
    engine.load(doc);
    const snap = buildPickSnapshotForDoc(
      engine,
      doc,
      doc.views[VIEW_KEY_NONE]!.positions,
      false,
      makeSnapState({ zoom: 1 })
    );
    const baseOpts = {
      pixelWidth: 800,
      pixelHeight: 600,
      dpr: 1,
      tx: 0,
      ty: 0,
      zoom: 1,
      includeOverlays: true,
      webglOverlayOnly: false,
    };
    const common = {
      engine,
      i18n: makeI18n(),
      snapshot: snap,
      groupById: new Map([['g1', { label: 'Zone Alpha' }]]),
      preDragZoneFrames: [{ zoneKey: 'z1', label: 'DMZ', frame: { x: 0, y: 0, width: 200, height: 200 } }],
      opts: baseOpts,
      accentCss: '#38BDF8',
      isBillboard25D: false,
      curDragWorld: { x: 150, y: 120 },
      resizingState: null,
      activeSnapGuides: [] as readonly SnapGuide[],
      dropTargetGroupId: null as ElementId | null,
      dropTargetZoneKey: null as string | null,
      detachFromGroup: false,
      detachFromZone: false,
      brushRect: null as Rect | null,
    };

    // 1. Rotate degree pill
    const rot = createRecordingCanvasCtx();
    drawInteractionDragOverlays({
      ...common,
      ctx: rot.ctx,
      dragMode: 'rotate',
      rotatingState: {
        nodeId: 'n1',
        center: { x: 100, y: 100 },
        startAngle: 0,
        startRotation: 0,
        previewRotation: 44.6,
      },
    });
    expect(rot.ops.some((o) => o.op === 'fillText' && o.args[0] === '45°')).toBe(true);

    // 2. Connect preview with port snap turns green (#10B981)
    const conn = createRecordingCanvasCtx();
    drawInteractionDragOverlays({
      ...common,
      ctx: conn.ctx,
      dragMode: 'connect',
      connectingState: {
        sourceNodeId: 'n1',
        sourceHandleIndex: null,
        sourceWorld: { x: 182, y: 100 },
        previewWorld: { x: 300, y: 150 },
        hoverNodeId: 'n2',
        hoverPortId: 'p-left',
      },
    });
    expect(conn.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#10B981')).toBe(true);

    // 3. Resize dim pill + spacing-x / spacing-y guides + brush rect
    const rsz = createRecordingCanvasCtx();
    drawInteractionDragOverlays({
      ...common,
      ctx: rsz.ctx,
      dragMode: 'resize',
      resizingState: {
        kind: 'node',
        id: 'n1',
        handleIndex: 4,
        startRect: { x: 10, y: 10, width: 100, height: 50 },
        previewRect: { x: 10, y: 10, width: 180.4, height: 79.6 },
        zoneOffset: [0, 0],
      },
      activeSnapGuides: [
        { kind: 'spacing-x', pos: 100, from: 150, to: 210 },
        { kind: 'spacing-y', pos: 200, from: 80, to: 140 },
      ],
      brushRect: { x: 50, y: 60, width: 120, height: 80 },
    });
    expect(rsz.ops.some((o) => o.op === 'fillText' && o.args[0] === '180 × 80')).toBe(true);
    expect(rsz.ops.some((o) => o.op === 'stroke' && o.strokeStyle === '#F43F5E')).toBe(true);
    expect(rsz.ops.some((o) => o.op === 'strokeRect' && o.args[0] === 50 && o.args[2] === 120)).toBe(true);

    // 4. Drop-into-group & drop-into-zone pills
    const dropG = createRecordingCanvasCtx();
    drawInteractionDragOverlays({ ...common, ctx: dropG.ctx, dragMode: 'node', dropTargetGroupId: 'g1' });
    expect(dropG.ops.some((o) => o.op === 'fillText' && o.args[0] === 'Drop into Zone Alpha')).toBe(true);

    const dropZ = createRecordingCanvasCtx();
    drawInteractionDragOverlays({ ...common, ctx: dropZ.ctx, dragMode: 'node', dropTargetZoneKey: 'z1' });
    expect(dropZ.ops.some((o) => o.op === 'fillText' && o.args[0] === 'Drop into zone DMZ')).toBe(true);
  });

  it('[FEAT-34] topo-view-mount binds all 8 engine events, syncs bridge, observes container resize/visibility, and handles Space pan + blur cancel', async () => {
    const fakeWin = makeFakeWindow();
    vi.stubGlobal('window', fakeWin);
    vi.stubGlobal('Node', class FakeNode {});

    const engine = createTopoEngine();
    const doc = makeBaseDoc(
      [{ id: 'n1', type: 'device', label: 'NodeOne', groupId: 'g1', attrs: {} }],
      [],
      { n1: [100, 100] },
      [makeGroup('g1', 'GrpOne')],
      { g1: { state: 'expanded' } }
    );
    engine.load(doc);

    const drillDownGroupIdRef = shallowRef<ElementId | null>('g1');
    const selectionMirror = shallowRef<readonly ElementId[]>([]);
    const canUndoMirror = ref(false);
    const canRedoMirror = ref(false);
    const themeIdMirror = ref('dark');
    const cameraMirror = shallowRef({ x: 0, y: 0, zoom: 1 });
    const activeLensIdsMirror = shallowRef<readonly string[]>([]);
    const slotAnchorTick = ref(0);
    const announceA11y = vi.fn();
    const invalidateStaticCache = vi.fn();
    const invalidateC2dCache = vi.fn();
    const setDrillDownGroup = vi.fn();
    const ensureFlowLoop = vi.fn();
    const fitView = vi.fn();
    const requestRender = vi.fn();
    const onChange = vi.fn();
    const onHistoryChange = vi.fn();
    const onViewportChange = vi.fn();

    bindTopoViewEngineEvents({
      engine,
      drillDownGroupIdRef,
      selectionMirror,
      canUndoMirror,
      canRedoMirror,
      themeIdMirror,
      cameraMirror,
      activeLensIdsMirror,
      slotAnchorTick,
      hasPopoverOrOverlaySlot: () => true,
      getI18n: makeI18n,
      announceA11y,
      invalidateStaticCache,
      invalidateC2dCache,
      setDrillDownGroup,
      ensureFlowLoop,
      fitView,
      requestRender,
      onChange,
      onHistoryChange,
      onViewportChange,
    });

    // 1. change + hidden drillDownGroup triggers setDrillDownGroup(null)
    engine.visibility.hide(['g1']);
    expect(onChange).toHaveBeenCalled();
    expect(setDrillDownGroup).toHaveBeenCalledWith(null);
    expect(slotAnchorTick.value).toBeGreaterThanOrEqual(1);

    // 2. history:change
    engine.events.emit('history:change', { canUndo: true, canRedo: true });
    expect(canUndoMirror.value).toBe(true);
    expect(canRedoMirror.value).toBe(true);
    expect(onHistoryChange).toHaveBeenCalledWith({ canUndo: true, canRedo: true });

    // 3. selection:change
    engine.selection.set(['n1']);
    expect(selectionMirror.value).toEqual(['n1']);
    expect(announceA11y).toHaveBeenCalledWith('1 selected: NodeOne');

    // 4. theme:change
    engine.events.emit('theme:change', { themeId: 'light', version: 2 });
    expect(themeIdMirror.value).toBe('light');

    // 5. group:phase
    engine.events.emit('group:phase', { groupId: 'g1', phase: 'collapsed', control: 'manual-collapsed' });
    expect(announceA11y).toHaveBeenCalledWith('Collapsed GrpOne');

    // 6. viewport:change
    engine.events.emit('viewport:change', { x: 25, y: 50, zoom: 1.5, lodLevel: 3 });
    expect(cameraMirror.value).toEqual({ x: 25, y: 50, zoom: 1.5 });
    expect(onViewportChange).toHaveBeenCalled();

    // 7. lens:change
    engine.events.emit('lens:change', { activeIds: ['health'] });
    expect(activeLensIdsMirror.value).toEqual(['health']);

    // 8. zone:dimension-change
    fitView.mockClear();
    engine.events.emit('zone:dimension-change', { from: null, to: 'region' });
    expect(fitView).toHaveBeenCalledTimes(1);

    // Bridge init
    const initBackend = vi.fn();
    const syncLenses = vi.fn();
    const bridge = createTopoViewBridge({
      engine,
      props: {
        theme: 'dark',
        readonly: true,
        lenses: [{ id: 'l1', priority: 1, enabled: true, nodeRules: [] }],
        renderer: 'canvas2d',
      },
      syncPropLenses: syncLenses,
      initOrSwitchBackend: initBackend,
      onSelectionEmit: () => {},
    });
    expect(engine.isReadonly()).toBe(true);
    expect(syncLenses).toHaveBeenCalledTimes(1);
    expect(initBackend).toHaveBeenCalledWith('canvas2d', 'init');
    bridge.dispose();

    // Container observers (ResizeObserver + IntersectionObserver)
    let roCb!: (entries: Array<{ contentRect: { width: number; height: number } }>) => void;
    let ioCb!: (entries: Array<{ isIntersecting: boolean }>) => void;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: typeof roCb) {
          roCb = cb;
        }
        observe() {}
        disconnect() {}
      }
    );
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: typeof ioCb) {
          ioCb = cb;
        }
        observe() {}
        disconnect() {}
      }
    );
    let initialSized = false;
    const applyInitVp = vi.fn();
    const setVisible = vi.fn();
    const obs = setupTopoViewContainerObservers({
      container: {} as HTMLDivElement,
      getInitialSized: () => initialSized,
      setInitialSized: (v) => {
        initialSized = v;
      },
      applyInitialViewport: applyInitVp,
      invalidateC2dCache,
      requestRender,
      setElementVisible: setVisible,
    });
    expect(obs.resizeObs).not.toBeNull();
    expect(obs.intersectionObs).not.toBeNull();
    roCb([{ contentRect: { width: 640, height: 480 } }]);
    expect(initialSized).toBe(true);
    expect(applyInitVp).toHaveBeenCalledTimes(1);
    ioCb([{ isIntersecting: false }]);
    expect(setVisible).toHaveBeenCalledWith(false);

    // Window listeners: Space pan inside container vs editable target + blur cancel
    const FakeNodeCtor = globalThis.Node as unknown as new () => object;
    const innerEl = Object.assign(new FakeNodeCtor(), { tagName: 'CANVAS' });
    const containerEl = { contains: (target: unknown) => target === innerEl } as unknown as HTMLDivElement;
    const spacePanning = ref(false);
    const ix = createInteractionState();
    const cancelActiveDrag = vi.fn();
    const winListeners = createTopoViewWindowListeners({
      containerRef: ref(containerEl),
      spacePanning,
      ix,
      cancelActiveDrag,
    });
    winListeners.attach();
    const preventDefault = vi.fn();
    fakeWin.dispatch('keydown', { code: 'Space', key: ' ', target: innerEl, repeat: false, preventDefault });
    expect(spacePanning.value).toBe(true);
    expect(preventDefault).toHaveBeenCalledTimes(1);

    ix.dragMode = 'node';
    fakeWin.dispatch('blur', {});
    expect(spacePanning.value).toBe(false);
    expect(cancelActiveDrag).toHaveBeenCalledTimes(1);
    winListeners.detach();
    expect(fakeWin.listenerCount('keydown')).toBe(0);
  });

  it('[FEAT-35] topo-view-scene adapters build snapshots, suppress group handles in L0 macro mode, draw scene and drag overlays, and handle raster exports', async () => {
    const engine = createTopoEngine();
    const groups = [makeGroup('g1', 'G1'), makeGroup('g2', 'G2')];
    const nodes: TopoDocument['graph']['nodes'] = [];
    const positions: Record<string, [number, number]> = {};
    for (let i = 0; i < 6; i++) {
      nodes.push({ id: `n${i}`, type: 'device', label: `N${i}`, groupId: i < 3 ? 'g1' : 'g2', attrs: {} });
      positions[`n${i}`] = [i * 80, 100];
    }
    const doc = makeBaseDoc(nodes, [], positions, groups, {
      g1: { state: 'expanded' },
      g2: { state: 'expanded' },
    });
    engine.load(doc);

    const onBeforeDragOverlay = vi.fn();
    const cam = { tx: 0, ty: 0, zoom: 0.1 };
    const ix = createInteractionState();
    const adapters = createTopoViewSceneAdapters({
      engineRef: shallowRef(engine),
      containerRef: ref(null),
      selectionMirror: shallowRef<readonly ElementId[]>(['g1']),
      hoverTarget: shallowRef<HitTarget | null>(null),
      drillDownGroupIdRef: shallowRef<ElementId | null>(null),
      cam,
      ix,
      getEffectiveLodConfig: () => DEFAULT_LOD_THRESHOLDS,
      getI18n: makeI18n,
      getTelemetry: () => new TelemetryCollector(),
      getViewProjection: () => resolveViewProjection(cam, 800, 600, { pitchDeg: 0, yawDeg: 0 }),
      getHoverNodeId: () => null,
      computeEffectivePositions: (d, inc = true) =>
        computeEffectivePositionsForDoc(engine, d, inc, {
          dragMode: ix.dragMode,
          dragDelta: ix.dragDelta,
          draggingIds: ix.draggingIds,
        }),
      getEdgeAnchorMode: () => 'edge',
      getParallelGap: () => 24,
      getResizable: () => true,
      getRotatable: () => true,
      getConnectable: () => false,
      getInteractionMode: () => 'select',
      getDrillDownOptions: () => null,
      getMacroConstellation: () => ({ minNodeCount: 4, showClusterBubbles: true }),
      getHighlightedIds: () => undefined,
      getDimmedIds: () => undefined,
      getEdgeWidthScale: () => 1,
      getFocusMode: () => false,
      getNodeAnimations: () => null,
      edgeAnimCtrl: {
        getEffectiveFlowAnimation: () => null,
        getEffectiveEdgeAnimations: () => null,
      } as never,
      getViewportCtrl: () =>
        ({
          getStaticScene: () => ({
            doc,
            zones: [],
            snap: adapters.buildPickSnapshot(doc, positions, false),
          }),
          setLastFixedHitBoxes: () => {},
        }) as never,
      getFlowPhase: () => 0,
      onImageLoaded: () => {},
      onBeforeDragOverlay,
    });

    const macroSnap = adapters.buildPickSnapshot(doc, positions, false);
    expect(macroSnap.handles.filter((h) => h.id === 'g1')).toHaveLength(0);

    const { ctx } = createRecordingCanvasCtx(800, 600);
    adapters.drawSceneOnContext(ctx, {
      pixelWidth: 800,
      pixelHeight: 600,
      dpr: 1,
      tx: 0,
      ty: 0,
      zoom: 1,
      includeOverlays: true,
      webglOverlayOnly: false,
    });
    adapters.drawDragDynamicOverlay(ctx, 1);
    expect(onBeforeDragOverlay).toHaveBeenCalledTimes(1);

    // Zero-DOM null container safely returns null for captureRgbaSnapshot;
    // exportFullGraphPng returns null when offscreen 2d context is unavailable.
    expect(adapters.captureRgbaSnapshot()).toBeNull();
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    });
    expect(await adapters.exportFullGraphPng()).toBeNull();
  });

  it('[FEAT-36] topo-view-exposed provides canvas tool host projection and wires copy/cut/paste, focusNode, fitView, zoomToCenter, setViewMode, bindGroupByBounds, and telemetry', () => {
    const engine = createTopoEngine();
    const doc = makeBaseDoc(
      [
        { id: 'n1', type: 'device', label: 'A', groupId: null, attrs: {} },
        { id: 'n2', type: 'device', label: 'B', groupId: null, attrs: {} },
      ],
      [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }],
      { n1: [100, 100], n2: [140, 100] },
      [makeGroup('g1', 'Box')],
      { g1: { state: 'expanded' } }
    );
    engine.load(doc);
    const cam = { tx: 20, ty: 30, zoom: 2 };
    const requestRender = vi.fn();
    const invalidateC2dCache = vi.fn();
    const ensureFlowLoop = vi.fn();

    const host = createTopoViewCanvasToolHost({
      engineRef: shallowRef(engine),
      cam,
      requestRender,
      invalidateC2dCache,
      ensureFlowLoop,
      toWorld: (cx, cy) => ({ x: cx - 20, y: cy - 30 }),
      getViewProjection: () => resolveViewProjection(cam, 800, 600, { pitchDeg: 0, yawDeg: 0 }),
    });
    expect(host.projectWorldToScreen(10, 20)).toEqual({ x: 40, y: 70 });
    expect(host.isReadonly()).toBe(false);
    host.requestRender();
    expect(requestRender).toHaveBeenCalledTimes(1);

    const telemetry = new TelemetryCollector();
    telemetry.recordBackendFallback();
    const focusNode = vi.fn();
    const fitView = vi.fn();
    const zoomToCenter = vi.fn();
    const setViewMode = vi.fn();
    const bindGroupByBounds = vi.fn(() => ({ added: ['n1'], removed: [] }));
    const actions = createTopoViewActions({
      getEngine: () => engine,
      getSelection: () => ['n1'],
      getNodeSize: () => ({ width: 120, height: 50 }),
      getStaticScene: () => ({
        snap: buildPickSnapshotForDoc(
          engine,
          engine.getDocument(),
          engine.getDocument().views[VIEW_KEY_NONE]!.positions,
          false,
          makeSnapState({ zoom: 1 })
        ),
      }),
    });

    const exposed = createTopoViewExposed({
      engineRef: shallowRef(engine),
      getTelemetry: () => telemetry,
      activeBackendMirror: shallowRef<ActiveRenderBackend>('canvas2d'),
      drillDownGroupIdRef: shallowRef<ElementId | null>(null),
      viewModeMirror: shallowRef<ViewMode>('2d'),
      setViewMode,
      getViewProjection: () => resolveViewProjection(cam, 800, 600, { pitchDeg: 0, yawDeg: 0 }),
      setDrillDownGroup: () => {},
      edgeAnimCtrl: {
        removeAnimatedEdges: vi.fn(),
        clearAnimatedEdges: vi.fn(),
        setAnimatedEdges: vi.fn(),
        getAnimatedEdgeIds: () => [],
      } as never,
      deleteConfirmCtrl: { requestDelete: vi.fn() } as never,
      actions: { ...actions, bindGroupByBounds },
      worldToScreen: (pt) => pt,
      screenToWorld: (pt) => pt,
      fitView,
      focusNode,
      setCamera: vi.fn(),
      zoomToCenter,
      getZoomBounds: () => ({ min: 0.1, max: 3.5 }),
      initOrSwitchBackend: vi.fn(),
      openContextMenuAt: vi.fn(),
      getSceneMetrics: () => ({}) as never,
      captureRgbaSnapshot: () => null,
      exportFullGraphPng: async () => null,
    });

    expect(exposed.copy(['n1'])).toBe(true);
    expect(exposed.paste({ x: 50, y: 50 })).toBe(true);
    expect(engine.getDocument().graph.nodes).toHaveLength(3);
    expect(exposed.cut(['n1'])).toBe(true);
    expect(engine.state.getNode('n1')).toBeUndefined();

    exposed.focusNode('n2');
    exposed.fitView();
    exposed.zoomToCenter(1.5);
    exposed.setViewMode('2.5d');
    exposed.bindGroupByBounds('g1', 'sync', { x: 0, y: 0, width: 300, height: 200 });
    expect(focusNode).toHaveBeenCalledWith('n2');
    expect(fitView).toHaveBeenCalledTimes(1);
    expect(zoomToCenter).toHaveBeenCalledWith(1.5);
    expect(setViewMode).toHaveBeenCalledWith('2.5d');
    expect(bindGroupByBounds).toHaveBeenCalledWith('g1', 'sync', { x: 0, y: 0, width: 300, height: 200 });
    expect(exposed.getTelemetrySnapshot().counters.backendFallbackCount).toBe(1);
  });

  it('[FEAT-37] pointer-hit-dispatch respects macro escape priority, handle interaction modes, and hover hit resolution', () => {
    const engine = createTopoEngine();
    const groups = [makeGroup('g1', 'Cluster 1'), makeGroup('g2', 'Cluster 2')];
    const nodes: TopoDocument['graph']['nodes'] = [];
    const positions: Record<string, [number, number]> = {};
    for (let i = 0; i < 6; i++) {
      nodes.push({ id: `n${i}`, type: 'device', label: `N${i}`, groupId: i < 3 ? 'g1' : 'g2', attrs: {} });
      positions[`n${i}`] = [100 + (i % 3) * 10, i < 3 ? 100 : 400];
    }
    const doc = makeBaseDoc(nodes, [], positions, groups, {
      g1: { state: 'expanded' },
      g2: { state: 'expanded' },
    });
    engine.load(doc);
    const snap = buildPickSnapshotForDoc(
      engine,
      doc,
      positions,
      false,
      makeSnapState({ zoom: 1, resizable: true, rotatable: true })
    );
    recordMacroRenderedHits(snap, {
      orbs: [],
      escapes: [{ nodeId: 'n0', clusterId: 'grp:g1', sx: 200, sy: 150, beaconRadius: 8 }],
      links: [],
      active: true,
    });

    // 1. Macro pointer down prioritizes escape beacon over bubble & pan
    const ixMacro = createInteractionState();
    ixMacro.downScreen = { x: 200, y: 150 };
    ixMacro.downWorld = { x: 200, y: 150 };
    const selMirror = shallowRef<readonly ElementId[]>([]);
    const consumed = tryHandleMacroPointerDown({
      e: { shiftKey: false } as PointerEvent,
      ix: ixMacro,
      engine,
      selectionMirror: selMirror,
      cam: { tx: 0, ty: 0, zoom: 0.1 },
      doc,
      snap,
      macroCfg: { minNodeCount: 4, showClusterBubbles: true },
      lodCfg: DEFAULT_LOD_THRESHOLDS,
    });
    expect(consumed).toBe(true);
    expect(ixMacro.downHit?.kind).toBe('node');
    expect(ixMacro.downHit?.id).toBe('n0');
    expect(engine.selection.getIds()).toEqual(['n0']);

    // 2. Hover hit resolution prioritizes escape beacon in L0 macro mode
    const hoverEsc = resolvePointerHoverHit({
      engine,
      doc,
      snap,
      curScreen: { x: 200, y: 150 },
      curWorld: { x: 200, y: 150 },
      cam: { tx: 0, ty: 0, zoom: 0.1 },
      macroCfg: { minNodeCount: 4, showClusterBubbles: true },
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      runSpatialHitTest: () => ({ kind: 'canvas', id: null, world: { x: 200, y: 150 } }),
    });
    expect(hoverEsc.kind).toBe('node');
    expect(hoverEsc.id).toBe('n0');

    // 3. Handle interactions: group-toggle, rotate-handle, port, resize-handle
    const ixH = createInteractionState();
    ixH.downWorld = { x: 120, y: 80 };
    expect(
      tryStartHandleInteraction({
        hit: { kind: 'group-toggle', id: 'g1', world: ixH.downWorld },
        ix: ixH,
        engine,
        doc,
        snap,
        zoneOffsets: {},
      })
    ).toBe(true);
    expect(engine.groups.getPhase('g1').phase).toBe('collapsed');

    const ixRot = createInteractionState();
    ixRot.downWorld = { x: 200, y: 100 };
    expect(
      tryStartHandleInteraction({
        hit: { kind: 'rotate-handle', id: 'n3', world: ixRot.downWorld },
        ix: ixRot,
        engine,
        doc,
        snap,
        zoneOffsets: {},
      })
    ).toBe(true);
    expect(ixRot.dragMode).toBe('rotate');

    const ixPort = createInteractionState();
    ixPort.downWorld = { x: 150, y: 400 };
    expect(
      tryStartHandleInteraction({
        hit: { kind: 'port', id: 'n3', primitiveId: 'p1', world: ixPort.downWorld },
        ix: ixPort,
        engine,
        doc,
        snap,
        zoneOffsets: {},
      })
    ).toBe(true);
    expect(ixPort.dragMode).toBe('connect');
    expect(ixPort.connectingState?.sourcePortId).toBe('p1');

    const ixRsz = createInteractionState();
    ixRsz.downWorld = { x: 200, y: 450 };
    expect(
      tryStartHandleInteraction({
        hit: { kind: 'resize-handle', id: 'n3', index: 4, world: ixRsz.downWorld },
        ix: ixRsz,
        engine,
        doc,
        snap,
        zoneOffsets: {},
      })
    ).toBe(true);
    expect(ixRsz.dragMode).toBe('resize');
  });

  it('[FEAT-38] delete confirmation modal opens for multi-select/group, confirm deletes, cancel preserves graph', async () => {
    const engine = createTopoEngine();
    const doc = makeBaseDoc(
      [
        { id: 'n1', type: 'device', label: 'A', groupId: 'g1', attrs: {} },
        { id: 'n2', type: 'device', label: 'B', groupId: null, attrs: {} },
      ],
      [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }],
      { n1: [0, 0], n2: [200, 0] },
      [makeGroup('g1', 'G1')],
      { g1: { state: 'expanded' } }
    );
    engine.load(doc);
    const sel = shallowRef<readonly ElementId[]>(['n1', 'n2', 'g1']);
    const emitBefore = vi.fn();
    const emitCancel = vi.fn();
    const ctrl = createDeleteConfirmController({
      getEngine: () => engine,
      getSelection: () => sel.value,
      getConfirmDelete: () => true,
      getLocale: () => 'en-US',
      emitSelection: (ids) => {
        sel.value = ids;
      },
      emitBeforeDelete: emitBefore,
      emitDeleteCancel: emitCancel,
    });

    // Cancel path leaves graph completely untouched
    const cancelPromise = ctrl.requestDelete();
    expect(ctrl.pendingDialog.value).not.toBeNull();
    expect(ctrl.pendingDialog.value!.payload.nodeIds).toEqual(['n1', 'n2']);
    expect(ctrl.pendingDialog.value!.payload.groupIds).toEqual(['g1']);
    expect(
      renderDeleteConfirmModal({
        dialog: ctrl.pendingDialog.value,
        isLight: false,
        onConfirm: () => {},
        onCancel: () => {},
      })
    ).not.toBeNull();
    ctrl.cancelPendingDelete();
    expect(await cancelPromise).toBe(false);
    expect(emitCancel).toHaveBeenCalledTimes(1);
    expect(engine.getDocument().graph.nodes).toHaveLength(2);

    // Confirm path deletes nodes & cascades edges
    const confirmPromise = ctrl.requestDelete(['n1', 'n2', 'g1']);
    ctrl.confirmPendingDelete();
    expect(await confirmPromise).toBe(true);
    expect(engine.getDocument().graph.nodes).toHaveLength(0);
    expect(engine.getDocument().graph.edges).toHaveLength(0);
    expect(emitBefore).toHaveBeenCalledTimes(2);
  });

  it('[FEAT-39] context menu dispatch selects concrete hit, ignores agg: IDs, and populates target and coordinates', () => {
    const engine = createTopoEngine();
    const doc = makeBaseDoc([{ id: 'n1', type: 'device', label: 'N1', groupId: null, attrs: {} }], [], {
      n1: [100, 100],
    });
    engine.load(doc);
    const canvas = { getBoundingClientRect: () => ({ left: 10, top: 20 }) } as unknown as HTMLCanvasElement;
    const emitContextmenu = vi.fn();

    // Concrete node hit auto-selects n1
    dispatchContextMenuAtClientPoint({
      clientX: 110,
      clientY: 120,
      engine,
      canvas,
      selection: [],
      toWorld: (cx, cy) => ({ x: cx - 10, y: cy - 20 }),
      hitTestAtWorld: () => ({ kind: 'node', id: 'n1', world: { x: 100, y: 100 } }),
      emitContextmenu,
    });
    expect(engine.selection.getIds()).toEqual(['n1']);
    expect(emitContextmenu).toHaveBeenCalledWith({
      target: { kind: 'node', id: 'n1', world: { x: 100, y: 100 } },
      world: { x: 100, y: 100 },
      screen: { x: 100, y: 100 },
      client: { x: 110, y: 120 },
    });

    // agg: edge ID must NOT overwrite selection
    dispatchContextMenuAtClientPoint({
      clientX: 210,
      clientY: 220,
      engine,
      canvas,
      selection: ['n1'],
      toWorld: (cx, cy) => ({ x: cx - 10, y: cy - 20 }),
      hitTestAtWorld: () => ({ kind: 'edge', id: 'agg:g1->g2', world: { x: 200, y: 200 } }),
      emitContextmenu,
    });
    expect(engine.selection.getIds()).toEqual(['n1']);
    expect(emitContextmenu).toHaveBeenLastCalledWith(
      expect.objectContaining({ target: expect.objectContaining({ id: 'agg:g1->g2' }) })
    );
  });

  it('[FEAT-40] drill-down expands collapsed group, clears hover, builds breadcrumb chain, and exits when ancestor hidden', () => {
    const engine = createTopoEngine();
    const doc = makeBaseDoc(
      [{ id: 'n1', type: 'device', label: 'Inner', groupId: 'g-child', attrs: {} }],
      [],
      { n1: [100, 100] },
      [makeGroup('g-root', 'Region'), makeGroup('g-child', 'Rack', 'g-root')],
      { 'g-root': { state: 'expanded' }, 'g-child': { state: 'collapsed' } }
    );
    engine.load(doc);

    const drillRef = shallowRef<ElementId | null>(null);
    const hoverTarget = shallowRef<HitTarget | null>({ kind: 'node', id: 'n1', world: { x: 100, y: 100 } });
    const onChanged = vi.fn();

    applyDrillDownGroupChange({
      nextId: 'g-child',
      emitEvents: true,
      engine,
      drillDownGroupIdRef: drillRef,
      hoverTarget,
      invalidateStaticCache: () => {},
      invalidateC2dCache: () => {},
      fitView: () => {},
      requestRender: () => {},
      onChanged,
    });
    expect(engine.groups.getPhase('g-child').phase).toBe('expanded');
    expect(drillRef.value).toBe('g-child');
    expect(hoverTarget.value).toBeNull();
    expect(onChanged).toHaveBeenCalledWith('g-child');

    // Breadcrumb slot receives full ancestor chain [Region, Rack]
    let capturedChain: Array<{ id: ElementId; label: string }> = [];
    renderWorkbenchSlots({
      slots: {
        breadcrumb: (p: { chain: Array<{ id: ElementId; label: string }> }) => {
          capturedChain = p.chain;
          return h('span', 'crumb');
        },
      } as unknown as Slots,
      engine,
      i18n: makeI18n(),
      selection: [],
      hoverTarget: null,
      hoverScreen: { x: 0, y: 0 },
      drillDownGroupId: drillRef.value,
      setDrillDownGroup: () => {},
      resolveTargetWorld: () => null,
      worldToScreen: (pt) => pt,
      screenToWorld: (pt) => pt,
    });
    expect(capturedChain).toEqual([
      { id: 'g-root', label: 'Region' },
      { id: 'g-child', label: 'Rack' },
    ]);

    // bindTopoViewEngineEvents exits drill-down automatically when ancestor becomes hidden
    bindTopoViewEngineEvents({
      engine,
      drillDownGroupIdRef: drillRef,
      selectionMirror: shallowRef([]),
      canUndoMirror: ref(false),
      canRedoMirror: ref(false),
      themeIdMirror: ref('dark'),
      cameraMirror: shallowRef({ x: 0, y: 0, zoom: 1 }),
      activeLensIdsMirror: shallowRef([]),
      slotAnchorTick: ref(0),
      hasPopoverOrOverlaySlot: () => false,
      getI18n: makeI18n,
      announceA11y: () => {},
      invalidateStaticCache: () => {},
      invalidateC2dCache: () => {},
      setDrillDownGroup: (id) => {
        drillRef.value = id;
      },
      ensureFlowLoop: () => {},
      fitView: () => {},
      requestRender: () => {},
      onChange: () => {},
      onHistoryChange: () => {},
      onViewportChange: () => {},
    });
    engine.visibility.hide(['g-root']);
    expect(drillRef.value).toBeNull();
  });

  it('[FEAT-41] keyboard shortcuts support Tab, Arrow, Enter, Esc, Ctrl/Cmd+C/X/V/Z, and custom keyboardBindKey including null disable', () => {
    const engine = createTopoEngine();
    const doc = makeBaseDoc(
      [
        { id: 'n1', type: 'device', label: 'One', groupId: null, attrs: {} },
        { id: 'n2', type: 'device', label: 'Two', groupId: null, attrs: {} },
      ],
      [],
      { n1: [100, 100], n2: [300, 100] },
      [makeGroup('g1', 'Grp')],
      { g1: { state: 'expanded' } }
    );
    engine.load(doc);
    const sel = shallowRef<readonly ElementId[]>([]);
    engine.events.on('selection:change', ({ ids }) => {
      sel.value = ids;
    });
    const onCopy = vi.fn(() => true);
    const onCut = vi.fn(() => true);
    const onPaste = vi.fn(() => true);
    const customBind = { copy: null, delete: 'k' } as const;

    const handlers = createInputHandlers({
      ix: createInteractionState(),
      engineRef: shallowRef(engine),
      canvasRef: ref(null),
      selectionMirror: sel,
      hoverTarget: shallowRef(null),
      spacePanning: ref(false),
      cam: { tx: 0, ty: 0, zoom: 1 },
      getInteractionMode: () => 'select',
      getWheelMode: () => 'auto',
      getI18n: makeI18n,
      getStaticScene: () => ({
        doc: engine.getDocument(),
        baseResolved: engine.getDocument().views[VIEW_KEY_NONE]!.positions,
        snap: buildPickSnapshotForDoc(
          engine,
          engine.getDocument(),
          engine.getDocument().views[VIEW_KEY_NONE]!.positions,
          false,
          makeSnapState({ zoom: 1 })
        ),
      }),
      runSpatialHitTest: () => ({ kind: 'canvas', id: null, world: { x: 0, y: 0 } }),
      toWorld: (x, y) => ({ x, y }),
      cancelActiveDrag: () => {},
      commitViewportZoom: (z) => z,
      zoomToCenter: () => {},
      fitView: () => {},
      openContextMenuAt: () => {},
      markCameraInteracting: () => {},
      requestRender: () => {},
      announceA11y: () => {},
      emitSelection: () => {},
      emitViewportChange: () => {},
      getKeyboardBindKey: () => customBind,
      onCopy,
      onCut,
      onPaste,
    });

    const mkEv = (key: string, mods: Partial<KeyboardEvent> = {}) =>
      ({
        key,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        preventDefault: vi.fn(),
        ...mods,
      }) as unknown as KeyboardEvent;

    // Null binding disables copy
    handlers.onKeyDown(mkEv('c', { ctrlKey: true }));
    expect(onCopy).not.toHaveBeenCalled();
    expect(resolveShortcutAction({ key: 'c', ctrlKey: true }, { copy: null })).toBeNull();
    expect(resolveShortcutAction({ key: 'k' }, { delete: 'k' })).toBe('delete');

    // Tab cycles selection to n1
    handlers.onKeyDown(mkEv('Tab'));
    expect(sel.value).toEqual(['n1']);

    // ArrowRight moves n1 by +10, Undo reverts back to 100
    handlers.onKeyDown(mkEv('ArrowRight'));
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([110, 100]);
    handlers.onKeyDown(mkEv('z', { metaKey: true }));
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([100, 100]);

    // Ctrl+X / Ctrl+V call cut/paste
    handlers.onKeyDown(mkEv('x', { ctrlKey: true }));
    handlers.onKeyDown(mkEv('v', { ctrlKey: true }));
    expect(onCut).toHaveBeenCalledTimes(1);
    expect(onPaste).toHaveBeenCalledTimes(1);

    // Enter toggles selected group collapsed/expanded
    engine.selection.set(['g1']);
    handlers.onKeyDown(mkEv('Enter'));
    expect(engine.groups.getPhase('g1').phase).toBe('collapsed');

    // Escape clears selection
    handlers.onKeyDown(mkEv('Escape'));
    expect(sel.value).toEqual([]);
  });

  it('[FEAT-42] clipboard copy/cut/paste clones nodes with internal and group edges, offsets pasted positions, and blocks cut in readonly mode', () => {
    const engine = createTopoEngine();
    const doc = makeBaseDoc(
      [
        { id: 'n1', type: 'device', label: 'A', groupId: 'g1', attrs: {} },
        { id: 'n2', type: 'device', label: 'B', groupId: 'g1', attrs: {} },
      ],
      [{ id: 'e12', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }],
      { n1: [100, 120], n2: [260, 120] },
      [makeGroup('g1', 'Cluster')],
      { g1: { state: 'expanded' } }
    );
    engine.load(doc);

    const actions = createTopoViewActions({
      getEngine: () => engine,
      getSelection: () => ['g1', 'n1', 'n2'],
      getNodeSize: () => ({ width: 120, height: 50 }),
      getStaticScene: () => ({
        snap: buildPickSnapshotForDoc(
          engine,
          engine.getDocument(),
          engine.getDocument().views[VIEW_KEY_NONE]!.positions,
          false,
          makeSnapState({ zoom: 1 })
        ),
      }),
    });

    expect(actions.copy()).toBe(true);
    expect(defaultTopoClipboard.read()).not.toBeNull();
    expect(actions.paste({ x: 40, y: 60 })).toBe(true);

    const afterPaste = engine.getDocument();
    expect(afterPaste.graph.nodes).toHaveLength(4);
    expect(afterPaste.groups).toHaveLength(2);
    expect(afterPaste.graph.edges).toHaveLength(2);

    const pastedNode = afterPaste.graph.nodes.find((n) => n.id !== 'n1' && n.id !== 'n2' && n.label === 'A')!;
    expect(afterPaste.views[VIEW_KEY_NONE]!.positions[pastedNode.id]).toEqual([140, 180]);

    // Readonly cut guard leaves document untouched
    engine.setReadonly(true);
    expect(actions.cut(['n1'])).toBe(false);
    expect(engine.state.getNode('n1')).toBeDefined();
  });

  it('[FEAT-43] workbench slots flip tooltip near edges, prioritize selection over hover in popover, and render minimap/inspector/overlay/breadcrumb', () => {
    const engine = createTopoEngine();
    const doc = makeBaseDoc(
      [
        { id: 'n1', type: 'device', label: 'Selected', groupId: 'g1', attrs: {} },
        { id: 'n2', type: 'device', label: 'Hovered', groupId: null, attrs: {} },
      ],
      [],
      { n1: [100, 100], n2: [700, 500] },
      [makeGroup('g1', 'Rack')],
      { g1: { state: 'expanded' } }
    );
    engine.load(doc);

    let popoverTargetId: string | null = null;
    const vnodes = renderWorkbenchSlots({
      slots: {
        tooltip: () => h('span', 'tip'),
        popover: (p: { targetId: string }) => {
          popoverTargetId = p.targetId;
          return h('span', 'pop');
        },
        minimap: () => h('span', 'mini'),
        inspector: () => h('span', 'insp'),
        overlay: () => h('span', 'ov'),
        breadcrumb: () => h('span', 'bc'),
      } as unknown as Slots,
      engine,
      i18n: makeI18n(),
      selection: ['n1'],
      hoverTarget: { kind: 'node', id: 'n2', world: { x: 700, y: 500 } },
      hoverScreen: { x: 760, y: 560 },
      containerWidth: 800,
      containerHeight: 600,
      drillDownGroupId: 'g1',
      setDrillDownGroup: () => {},
      resolveTargetWorld: (id) => {
        const pos = engine.getDocument().views[VIEW_KEY_NONE]!.positions[id];
        return pos ? { x: pos[0], y: pos[1] } : null;
      },
      worldToScreen: (pt) => pt,
      screenToWorld: (pt) => pt,
    });

    const mounted = mountVNode(h('div', {}, vnodes));
    const tip = findByClass(mounted.root, 'topo-slot-tooltip')!;
    const tipStyle = tip.props.style as Record<string, string>;
    expect(tipStyle.left).toBe('746px'); // 760 - 14 flipped X
    expect(tipStyle.top).toBe('546px'); // 560 - 14 flipped Y
    expect(tipStyle.transform).toContain('translateX(-100%)');
    expect(tipStyle.transform).toContain('translateY(-100%)');

    // Selection (n1) takes precedence over hover (n2) in popover
    expect(popoverTargetId).toBe('n1');
    expect(findByClass(mounted.root, 'topo-slot-minimap')).not.toBeNull();
    expect(findByClass(mounted.root, 'topo-slot-inspector')).not.toBeNull();
    expect(findByClass(mounted.root, 'topo-slot-breadcrumb')).not.toBeNull();
    expect(findByClass(mounted.root, 'topo-slot-popover')).not.toBeNull();
    mounted.unmount();
  });

  it('[FEAT-44] useTopo* composables stay reactive with createTopoEngine() and retain/releaseTopoViewCaches ref-counts safely', () => {
    const engine = createTopoEngine();
    const doc = makeBaseDoc([{ id: 'n1', type: 'device', label: 'N1', groupId: null, attrs: {} }], [], {
      n1: [100, 100],
    });
    engine.load(doc);

    const selection = shallowRef<readonly ElementId[]>([]);
    const canUndo = shallowRef(false);
    const canRedo = shallowRef(false);
    const zoom = shallowRef(1);
    const camera = shallowRef({ x: 0, y: 0, zoom: 1 });
    const activeLensIds = shallowRef<readonly string[]>([]);
    const themeId = shallowRef('dark');
    const backend = shallowRef<ActiveRenderBackend>('canvas2d');

    engine.events.on('selection:change', ({ ids }) => {
      selection.value = ids;
    });
    engine.events.on('history:change', (st) => {
      canUndo.value = st.canUndo;
      canRedo.value = st.canRedo;
    });
    engine.events.on('lens:change', ({ activeIds }) => {
      activeLensIds.value = activeIds;
    });
    engine.events.on('theme:change', ({ themeId: t }) => {
      themeId.value = t;
    });

    const ctx: TopoProvidedContext = {
      engine: shallowRef<TopoEngineInstance | null>(engine),
      selection,
      canUndo,
      canRedo,
      zoom,
      camera,
      hoverTarget: shallowRef(null),
      activeLensIds,
      drillDownGroupId: shallowRef(null),
      themeId,
      backend,
      worldToScreen: (pt: Point) => ({ x: pt.x * zoom.value, y: pt.y * zoom.value }),
      screenToWorld: (pt: Point) => ({ x: pt.x / zoom.value, y: pt.y / zoom.value }),
      fitView: vi.fn(),
    };

    let captured!: {
      eng: ReturnType<typeof useTopoEngine>;
      sel: ReturnType<typeof useTopoSelection>;
      hist: ReturnType<typeof useTopoHistory>;
      vp: ReturnType<typeof useTopoViewport>;
      lenses: ReturnType<typeof useTopoLenses>;
      theme: ReturnType<typeof useTopoTheme>;
      bk: ReturnType<typeof useTopoBackend>;
    };
    const Child = defineComponent({
      setup() {
        captured = {
          eng: useTopoEngine(),
          sel: useTopoSelection(),
          hist: useTopoHistory(),
          vp: useTopoViewport(),
          lenses: useTopoLenses(),
          theme: useTopoTheme(),
          bk: useTopoBackend(),
        };
        return () => h('div');
      },
    });
    const Parent = defineComponent({
      setup() {
        provide(TOPO_CTX_KEY, ctx);
        return () => h(Child);
      },
    });
    const mounted = mountVNode(h(Parent));

    expect(captured.eng.value).toBe(engine);
    engine.selection.set(['n1']);
    expect(captured.sel.selectedIds.value).toEqual(['n1']);
    engine.execute('node.move', { ids: ['n1'], delta: { x: 20, y: 0 }, snap: false });
    expect(captured.hist.canUndo.value).toBe(true);
    captured.hist.undo();
    expect(captured.hist.canRedo.value).toBe(true);
    captured.lenses.set({ id: 'health', priority: 1, enabled: true, nodeRules: [] });
    expect(captured.lenses.activeLensIds.value).toContain('health');
    captured.theme.apply('light');
    expect(captured.theme.current.value).toBe('light');
    expect(captured.bk.value).toBe('canvas2d');
    expect(captured.vp.worldToScreen({ x: 10, y: 20 })).toEqual({ x: 10, y: 20 });
    mounted.unmount();

    // Cache ref-count safety (never negative even on extra release)
    expect(getActiveTopoViewInstanceCount()).toBe(0);
    retainTopoViewCaches();
    retainTopoViewCaches();
    expect(getActiveTopoViewInstanceCount()).toBe(2);
    releaseTopoViewCaches();
    expect(getActiveTopoViewInstanceCount()).toBe(1);
    releaseTopoViewCaches();
    expect(getActiveTopoViewInstanceCount()).toBe(0);
    releaseTopoViewCaches();
    expect(getActiveTopoViewInstanceCount()).toBe(0);
  });
});
