import { ref, shallowRef } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import {
  createTopoEngine,
  TelemetryCollector,
  TOPO_PROTOCOL_VERSION,
  VIEW_KEY_NONE,
  type ElementId,
  type HitTarget,
  type I18nProvider,
  type Point,
  type TopoDocument,
} from '@kaiyangjs/core';
import { createPointerController } from '../pointer-controller';
import { buildPickSnapshotForDoc, computeEffectivePositionsForDoc, getNodeBoxSize } from '@kaiyangjs/canvas';
import {
  buildStaticSceneCacheKey,
  createViewportController,
  type StaticSceneCacheKeyInput,
} from '../viewport-controller';
import { createInteractionState, type InteractionMode } from '../types';

function makeThreeNodeDoc(withEdge = false): TopoDocument {
  const now = '2026-12-22T00:00:00Z';
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'interaction-chains-test',
    meta: { title: 'Interaction Chains', createdAt: now, updatedAt: now, domainPacks: [], revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n1', type: 'device-card', label: 'A', groupId: null, attrs: {} },
        { id: 'n2', type: 'device-card', label: 'B', groupId: null, attrs: {} },
        { id: 'n3', type: 'device-card', label: 'C', groupId: null, attrs: {} },
      ],
      edges: withEdge
        ? [{ id: 'e1', type: 'physical-link', source: 'n1', target: 'n2', directed: true, attrs: {} }]
        : [],
    },
    groups: [],
    zoneDimensions: [],
    activeView: VIEW_KEY_NONE,
    views: {
      [VIEW_KEY_NONE]: {
        viewKey: VIEW_KEY_NONE,
        positions: { n1: [150, 200], n2: [450, 200], n3: [450, 400] },
        pinned: {},
        edgeRoutes: {},
        layoutSpec: {
          root: { algorithm: 'dagre' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 120,
            stability: 0.85,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: 1,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: false,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 6,
        },
      },
    },
    styles: { classes: [], classAssignments: {}, encodings: [], overrides: {} },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

function makePointerEvent(x: number, y: number, opts?: Partial<PointerEvent>): PointerEvent {
  return {
    clientX: x,
    clientY: y,
    button: 0,
    pointerId: 1,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    preventDefault: vi.fn(),
    ...opts,
  } as unknown as PointerEvent;
}

function createFullHarness(options?: {
  connectable?: boolean;
  resizable?: boolean;
  interactionMode?: InteractionMode;
  withEdge?: boolean;
  readonly?: boolean;
  selection?: ElementId[];
}) {
  const engine = createTopoEngine();
  engine.load(makeThreeNodeDoc(options?.withEdge ?? false));
  if (options?.readonly) engine.setReadonly(true);

  const ix = createInteractionState();
  const engineRef = shallowRef(engine);
  const containerRef = ref({
    clientWidth: 1000,
    clientHeight: 700,
    focus: vi.fn(),
  } as unknown as HTMLDivElement);
  const canvasRef = ref({
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 700 }),
    setPointerCapture: vi.fn(),
  } as unknown as HTMLCanvasElement);
  const selectionMirror = shallowRef<readonly ElementId[]>(options?.selection ?? []);
  if (options?.selection?.length) engine.selection.set(options.selection);
  const hoverTarget = shallowRef<HitTarget | null>(null);
  const hoverScreen = ref<Point>({ x: 0, y: 0 });
  const spacePanning = ref(false);
  const zoomMirror = shallowRef(1);
  const cam = { tx: 0, ty: 0, zoom: 1 };

  const connectable = ref(options?.connectable ?? false);
  const resizable = ref(options?.resizable ?? true);
  const interactionMode = ref<InteractionMode>(options?.interactionMode ?? 'select');
  const drillDownGroupId = ref<ElementId | null>(null);
  const edgeAnchorMode = ref<'edge' | 'center'>('edge');

  const emitEdgeCreate = vi.fn();
  const emitSelection = vi.fn((ids: readonly ElementId[]) => {
    selectionMirror.value = ids;
  });
  engine.events.on('selection:change', ({ ids }) => {
    selectionMirror.value = [...ids];
  });
  const requestRender = vi.fn();

  const getHoverNodeId = (): ElementId | null =>
    hoverTarget.value?.kind === 'node' || hoverTarget.value?.kind === 'connect-handle'
      ? (hoverTarget.value.id ?? null)
      : null;

  const getLod = () => ({ l0MaxZoom: 0.25, l1MaxZoom: 0.5, l2MaxZoom: 0.85, detailMinZoom: 1 });

  const buildSnapshot = (doc: TopoDocument, positions: Record<string, [number, number]>, previewDetachNodes = false) =>
    buildPickSnapshotForDoc(engine, doc, positions, previewDetachNodes, {
      dragMode: ix.dragMode,
      dragDelta: ix.dragDelta,
      draggingIds: ix.draggingIds,
      draggingGroupIds: ix.draggingGroupIds,
      draggingBend: ix.draggingBend,
      draggingOrtho: ix.draggingOrtho,
      draggingEndpoint: ix.draggingEndpoint,
      resizingState: ix.resizingState,
      preDragGroupFrames: ix.preDragGroupFrames,
      selection: selectionMirror.value,
      zoom: cam.zoom,
      edgeAnchorMode: edgeAnchorMode.value,
      lodThresholds: getLod(),
      drillDownGroupId: drillDownGroupId.value,
      connectable: connectable.value,
      resizable: resizable.value,
      interactionMode: interactionMode.value,
      hoverNodeId: getHoverNodeId(),
    });

  const viewportCtrl = createViewportController({
    ix,
    engineRef,
    containerRef,
    canvasRef,
    selectionMirror,
    zoomMirror,
    cam,
    getEffectiveLodConfig: getLod,
    getEdgeAnchorMode: () => edgeAnchorMode.value,
    getAutoGroupCollapseOnZoom: () => false,
    getDrillDownGroupId: () => drillDownGroupId.value,
    getConnectable: () => connectable.value,
    getResizable: () => resizable.value,
    getInteractionMode: () => interactionMode.value,
    getHoverNodeId,
    getTelemetry: () => new TelemetryCollector(),
    computeEffectivePositions: (doc, inc) =>
      computeEffectivePositionsForDoc(engine, doc, Boolean(inc), {
        dragMode: ix.dragMode,
        dragDelta: ix.dragDelta,
        draggingIds: ix.draggingIds,
      }),
    buildPickSnapshot: buildSnapshot,
    invalidateC2dCache: vi.fn(),
    invalidateFlowCache: vi.fn(),
    requestRender,
  });

  const pointerCtrl = createPointerController({
    ix,
    engineRef,
    containerRef,
    canvasRef,
    selectionMirror,
    hoverTarget,
    hoverScreen,
    spacePanning,
    cam,
    nodeSpatialIndex: viewportCtrl.nodeSpatialIndex,
    getNodeSize: getNodeBoxSize,
    getEdgeAnchorMode: () => edgeAnchorMode.value,
    getInteractionMode: () => interactionMode.value,
    getI18n: () => ({ t: (k: string) => k }) as unknown as I18nProvider,
    getStaticScene: viewportCtrl.getStaticScene,
    computeEffectivePositions: (doc, inc) =>
      computeEffectivePositionsForDoc(engine, doc, Boolean(inc), {
        dragMode: ix.dragMode,
        dragDelta: ix.dragDelta,
        draggingIds: ix.draggingIds,
      }),
    buildPickSnapshot: buildSnapshot,
    runSpatialHitTest: viewportCtrl.runSpatialHitTest,
    toWorld: viewportCtrl.toWorld,
    invalidateStaticCache: viewportCtrl.invalidateStaticCache,
    invalidateC2dCache: vi.fn(),
    markCameraInteracting: vi.fn(),
    requestRender,
    announceA11y: vi.fn(),
    emitSelection,
    emitViewportChange: vi.fn(),
    getDefaultEdgeType: () => 'physical-link',
    getDefaultEdgeDirected: () => true,
    emitEdgeCreate,
  });

  const dragWorld = (from: Point, to: Point) => {
    pointerCtrl.onPointerMove(makePointerEvent(from.x, from.y));
    pointerCtrl.onPointerDown(makePointerEvent(from.x, from.y));
    const midX = (from.x + to.x) * 0.5;
    const midY = (from.y + to.y) * 0.5;
    pointerCtrl.onPointerMove(makePointerEvent(midX, midY));
    pointerCtrl.onPointerMove(makePointerEvent(to.x, to.y));
    pointerCtrl.onPointerUp(makePointerEvent(to.x, to.y));
  };

  return {
    engine,
    ix,
    cam,
    selectionMirror,
    hoverTarget,
    connectable,
    resizable,
    interactionMode,
    drillDownGroupId,
    edgeAnchorMode,
    emitEdgeCreate,
    viewportCtrl,
    pointerCtrl,
    dragWorld,
  };
}

describe('full interaction chains (hover -> getStaticScene -> hitTest -> pointer events)', () => {
  it('emits connect-handles on hover for unselected node when connectable=true and creates edge via port drag', () => {
    const h = createFullHarness({ connectable: true, interactionMode: 'select' });

    // Before hovering any node, no connect handles should exist
    const initialSnap = h.viewportCtrl.getStaticScene(h.engine).snap;
    expect(initialSnap.handles.filter((pt) => pt.kind === 'connect-handle')).toHaveLength(0);

    // Hover over unselected node n1 (center 150, 200)
    h.pointerCtrl.onPointerMove(makePointerEvent(150, 200));
    expect(h.hoverTarget.value?.kind).toBe('node');
    expect(h.hoverTarget.value?.id).toBe('n1');

    // Static scene MUST invalidate on hoverNodeId change and expose 4 connect handles
    const hoveredSnap = h.viewportCtrl.getStaticScene(h.engine).snap;
    const n1Ports = hoveredSnap.handles.filter((pt) => pt.kind === 'connect-handle' && pt.id === 'n1');
    expect(n1Ports).toHaveLength(4);

    // Drag from n1's right port midpoint to n2 center (450, 200)
    const rightPort = n1Ports.find((p) => p.index === 1)!;
    h.dragWorld(rightPort.pos, { x: 450, y: 200 });

    const edges = h.engine.getDocument().graph.edges;
    expect(edges).toHaveLength(1);
    expect(edges[0]!.source).toBe('n1');
    expect(edges[0]!.target).toBe('n2');
    expect(h.emitEdgeCreate).toHaveBeenCalledTimes(1);

    // Undo / Redo round-trip
    h.engine.history.undo();
    expect(h.engine.getDocument().graph.edges).toHaveLength(0);
    h.engine.history.redo();
    expect(h.engine.getDocument().graph.edges).toHaveLength(1);
  });

  it('prevents resize-handle from shadowing connect-handle on single-selected connectable node', () => {
    const h = createFullHarness({ connectable: true, interactionMode: 'select', selection: ['n1'] });

    const snap = h.viewportCtrl.getStaticScene(h.engine).snap;
    const n1Connect = snap.handles.filter((pt) => pt.kind === 'connect-handle' && pt.id === 'n1');
    const n1Resize = snap.handles.filter((pt) => pt.kind === 'resize-handle' && pt.id === 'n1');

    // 4 midpoint connect handles + 4 corner resize handles (0, 2, 4, 6) — zero overlap
    expect(n1Connect).toHaveLength(4);
    expect(n1Resize.map((r) => r.index).sort()).toEqual([0, 2, 4, 6]);

    // Hit-testing right midpoint MUST hit connect-handle, NOT resize-handle
    const rightPort = n1Connect.find((p) => p.index === 1)!;
    const midHit = h.viewportCtrl.runSpatialHitTest(rightPort.pos, snap);
    expect(midHit.kind).toBe('connect-handle');
    expect(midHit.id).toBe('n1');

    // Dragging right midpoint creates an edge without resizing n1
    const origSize = h.engine.state.getNode('n1')?.attrs?.size;
    h.dragWorld(rightPort.pos, { x: 450, y: 200 });
    expect(h.engine.getDocument().graph.edges).toHaveLength(1);
    expect(h.engine.state.getNode('n1')?.attrs?.size).toEqual(origSize);

    // Re-select n1 and drag SE corner to verify corner resizing still works
    h.engine.selection.set(['n1']);
    const snap2 = h.viewportCtrl.getStaticScene(h.engine).snap;
    const seCorner = snap2.handles.find((pt) => pt.kind === 'resize-handle' && pt.id === 'n1' && pt.index === 4)!;
    h.dragWorld(seCorner.pos, { x: seCorner.pos.x + 40, y: seCorner.pos.y + 24 });
    expect(h.engine.getDocument().graph.edges).toHaveLength(1);
    const resizedSize = h.engine.state.getNode('n1')?.attrs?.size as { width: number; height: number };
    expect(resizedSize.width).toBeGreaterThan(164);
    expect(resizedSize.height).toBeGreaterThan(64);
  });

  it('connects from node body in interactionMode=connect and moves node after switching back to select', () => {
    const h = createFullHarness({ connectable: false, interactionMode: 'connect', selection: ['n1'] });

    // In connect mode, node resize handles are suppressed
    const connectSnap = h.viewportCtrl.getStaticScene(h.engine).snap;
    expect(connectSnap.handles.filter((pt) => pt.kind === 'resize-handle' && pt.id === 'n1')).toHaveLength(0);
    expect(connectSnap.handles.filter((pt) => pt.kind === 'connect-handle' && pt.id === 'n1')).toHaveLength(4);

    // Drag from n1 center directly to n2 center
    h.dragWorld({ x: 150, y: 200 }, { x: 450, y: 200 });
    expect(h.engine.getDocument().graph.edges).toHaveLength(1);
    expect(h.engine.getDocument().graph.edges[0]!.target).toBe('n2');

    // Switch back to select mode without manually invalidating cache
    h.interactionMode.value = 'select';
    h.engine.selection.set(['n1']);
    const selectSnap = h.viewportCtrl.getStaticScene(h.engine).snap;
    expect(selectSnap.handles.filter((pt) => pt.kind === 'connect-handle')).toHaveLength(0);
    expect(selectSnap.handles.filter((pt) => pt.kind === 'resize-handle' && pt.id === 'n1')).toHaveLength(8);

    // Dragging n1 body now moves it instead of creating a second edge (clear of snap tolerance)
    h.dragWorld({ x: 150, y: 200 }, { x: 200, y: 290 });
    expect(h.engine.getDocument().graph.edges).toHaveLength(1);
    expect(h.engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([200, 290]);
  });

  it('reconnects an existing edge endpoint and keeps readonly mode safe', () => {
    const h = createFullHarness({ withEdge: true, selection: ['e1'] });
    const snap = h.viewportCtrl.getStaticScene(h.engine).snap;
    const targetHandle = snap.handles.find((pt) => pt.kind === 'edge-endpoint' && pt.id === 'e1' && pt.index === 1);
    expect(targetHandle).toBeDefined();

    // Drag target endpoint handle from n2 to n3 (450, 400)
    h.dragWorld(targetHandle!.pos, { x: 450, y: 400 });
    expect(h.engine.state.getEdge('e1')?.target).toBe('n3');

    // Readonly mode must hide connect/resize handles even if connectable=true
    const ro = createFullHarness({ connectable: true, interactionMode: 'connect', readonly: true, selection: ['n1'] });
    const roSnap = ro.viewportCtrl.getStaticScene(ro.engine).snap;
    expect(roSnap.handles).toHaveLength(0);
    ro.dragWorld({ x: 150, y: 200 }, { x: 450, y: 200 });
    expect(ro.engine.getDocument().graph.edges).toHaveLength(0);
    expect(ro.cam.tx).not.toBe(0);
  });

  it('invalidates static scene cache for every key field and avoids thrashing on hover when non-connectable', () => {
    const base: StaticSceneCacheKeyInput = {
      revision: 1,
      activeView: VIEW_KEY_NONE,
      collapsedKey: '',
      selKey: '',
      zoomBucket: 20,
      edgeAnchorMode: 'edge',
      readonly: false,
      drillKey: '',
      connectable: false,
      interactionMode: 'select',
      hoverPortNodeId: '',
    };
    const baseKey = buildStaticSceneCacheKey(base);
    const mutations: Array<Partial<StaticSceneCacheKeyInput>> = [
      { revision: 2 },
      { activeView: 'zone:sec' },
      { collapsedKey: 'g1' },
      { selKey: 'n1' },
      { zoomBucket: 25 },
      { edgeAnchorMode: 'center' },
      { readonly: true },
      { drillKey: 'g1' },
      { connectable: true },
      { resizable: false },
      { interactionMode: 'connect' },
      { hoverPortNodeId: 'n1' },
    ];
    for (const patch of mutations) {
      expect(buildStaticSceneCacheKey({ ...base, ...patch })).not.toBe(baseKey);
    }

    // Hovering in non-connectable select mode should reuse the exact same cached snapshot instance
    const h = createFullHarness({ connectable: false, interactionMode: 'select' });
    const s1 = h.viewportCtrl.getStaticScene(h.engine).snap;
    h.hoverTarget.value = { kind: 'node', id: 'n1', world: { x: 150, y: 200 } };
    const s2 = h.viewportCtrl.getStaticScene(h.engine).snap;
    expect(s2).toBe(s1);

    // Enabling connectable MUST immediately return a new snapshot
    h.connectable.value = true;
    const s3 = h.viewportCtrl.getStaticScene(h.engine).snap;
    expect(s3).not.toBe(s1);
    expect(s3.handles.filter((pt) => pt.kind === 'connect-handle' && pt.id === 'n1')).toHaveLength(4);
  });

  it('toggles resize handles via resizable switch and supports compact circular custom node resizing', () => {
    const h = createFullHarness({ connectable: true, resizable: false, selection: ['n1'] });
    const disabledSnap = h.viewportCtrl.getStaticScene(h.engine).snap;
    expect(disabledSnap.handles.filter((pt) => pt.kind === 'resize-handle')).toHaveLength(0);
    expect(disabledSnap.handles.filter((pt) => pt.kind === 'connect-handle' && pt.id === 'n1')).toHaveLength(4);

    // Turning resizable back on immediately exposes corner resize handles
    h.resizable.value = true;
    const enabledSnap = h.viewportCtrl.getStaticScene(h.engine).snap;
    expect(enabledSnap.handles.filter((pt) => pt.kind === 'resize-handle' && pt.id === 'n1')).toHaveLength(4);

    // Compact 68x68 circle custom node should still emit resize handles at zoom=0.55 and keep 1:1 circle aspect
    h.engine.plugins.registerNodeTemplate({
      type: 'circle-icon',
      size: { width: 68, height: 68 },
      shape: 'circle',
      primitives: [],
    });
    h.engine.transaction('add-circle-node', (apply) => {
      apply({ op: 'node.add', node: { id: 'c1', type: 'circle-icon', label: 'Circle', groupId: null, attrs: {} } });
      apply({ op: 'position.set', view: VIEW_KEY_NONE, id: 'c1', value: [250, 260] });
    });
    h.cam.zoom = 0.55;
    h.engine.selection.set(['c1']);
    const cSnap = h.viewportCtrl.getStaticScene(h.engine).snap;
    const se = cSnap.handles.find((pt) => pt.kind === 'resize-handle' && pt.id === 'c1' && pt.index === 4);
    expect(se).toBeDefined();

    h.cam.zoom = 1;
    const cSnap1x = h.viewportCtrl.getStaticScene(h.engine).snap;
    const se1x = cSnap1x.handles.find((pt) => pt.kind === 'resize-handle' && pt.id === 'c1' && pt.index === 4)!;
    h.dragWorld(se1x.pos, { x: se1x.pos.x + 30, y: se1x.pos.y + 12 });
    const resized = h.engine.state.getNode('c1')?.attrs?.size as { width: number; height: number };
    expect(resized.width).toBe(resized.height);
    expect(resized.width).toBeGreaterThan(68);
  });
});
