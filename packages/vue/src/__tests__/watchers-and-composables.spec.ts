import { effectScope, nextTick, reactive, ref, shallowRef } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine, TelemetryCollector, VIEW_KEY_NONE, type TopoDocument } from '@kaiyangjs/core';
import {
  buildPickSnapshotForDoc,
  computeEffectivePositionsForDoc,
  projectWorldToScreen,
  resolveViewProjection,
  type SceneDragViewState,
} from '@kaiyangjs/canvas';
import { setupTopoViewWatchers } from '../topo-view-watchers';
import { clampZoom, createViewportController, resolveZoomBounds } from '../viewport-controller';
import { createInteractionState } from '../types';

function makeDoc(): TopoDocument {
  const doc = createTopoEngine().getDocument();
  doc.graph.nodes = [
    {
      id: 'n1',
      type: 'device',
      label: 'N1',
      groupId: null,
      ports: [{ id: 'p-east', side: 'right', offset: 0.2 }],
      attrs: {},
    },
  ];
  doc.views[VIEW_KEY_NONE]!.positions = { n1: [200, 150] };
  return doc;
}

describe('topo-view-watchers', () => {
  function createHarness() {
    const scope = effectScope();
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const props = reactive<Record<string, unknown>>({
      document: undefined,
      theme: 'dark',
      zoneDimension: undefined,
      readonly: false,
      selection: undefined,
      edgeAnchorMode: 'edge',
      parallelGap: 24,
      connectable: false,
      interactionMode: 'select',
      resizable: true,
      rotatable: true,
      drillDownOptions: undefined,
      edgeWidthScale: 1,
      focusMode: false,
      highlightedIds: [],
      dimmedIds: [],
      macroConstellation: false,
      nodeAnimations: undefined,
      edgeAnimations: undefined,
      flowAnimation: undefined,
      lenses: undefined,
      locale: 'zh-CN',
      i18n: undefined,
      renderer: 'auto',
      viewMode: '2d',
      view3dConfig: undefined,
      drillDownGroupId: null,
      minZoom: 0.1,
      maxZoom: 3,
      lodConfig: undefined,
      autoGroupCollapseOnZoom: false,
    });

    const bridge = { syncProps: vi.fn() };
    const i18n = { setLocale: vi.fn(), t: (k: string) => k, locale: 'zh-CN' };
    const deps = {
      props: props as never,
      engineRef: shallowRef(engine),
      drillDownGroupIdRef: shallowRef<string | null>(null),
      viewModeMirror: shallowRef<'2d' | '2.5d'>('2d'),
      zoomMirror: shallowRef(1),
      cam: { tx: 0, ty: 0, zoom: 1 },
      getBridge: () => bridge as never,
      getInternalI18n: () => i18n as never,
      getEffectiveLodConfig: () => ({ l0MaxZoom: 0.25, l1MaxZoom: 0.5, l2MaxZoom: 0.85, detailMinZoom: 1.45 }),
      getResolvedView3D: () => ({
        mode: '2.5d' as const,
        pitch: 40,
        yaw: 0,
        nodeElevation: 16,
        groupExtrusion: 12,
        arcLift: 36,
        billboardNodes: true,
      }),
      getZoomBounds: () => resolveZoomBounds(props.minZoom as number, props.maxZoom as number),
      setLastSemanticLod: vi.fn(),
      syncAutoGroupCollapseIfNeeded: vi.fn(),
      syncPropLenses: vi.fn(),
      edgeAnimCtrl: {
        resetEdgeSuppression: vi.fn(),
        resetFlowSuppression: vi.fn(),
      },
      clearView3dOverride: vi.fn(),
      animateViewProjectionTo: vi.fn(),
      setViewMode: vi.fn(),
      setDrillDownGroup: vi.fn(),
      initOrSwitchBackend: vi.fn(),
      zoomToCenter: vi.fn(),
      invalidateStaticCache: vi.fn(),
      invalidateC2dCache: vi.fn(),
      ensureFlowLoop: vi.fn(),
      requestRender: vi.fn(),
    };

    scope.run(() => {
      setupTopoViewWatchers(deps);
    });

    return { scope, props, bridge, i18n, deps };
  }

  it('visual-only props do NOT call invalidateStaticCache or bridge.syncProps, while document/theme/selection DO', async () => {
    const h = createHarness();
    try {
      h.props.edgeWidthScale = 2;
      h.props.focusMode = true;
      h.props.highlightedIds = ['n1'];
      h.props.dimmedIds = ['n2'];
      await nextTick();

      expect(h.deps.invalidateStaticCache).not.toHaveBeenCalled();
      expect(h.bridge.syncProps).not.toHaveBeenCalled();
      expect(h.deps.invalidateC2dCache).toHaveBeenCalledTimes(1);
      expect(h.deps.ensureFlowLoop).toHaveBeenCalledTimes(1);
      expect(h.deps.requestRender).toHaveBeenCalledTimes(1);

      // Theme/selection change triggers static invalidation and bridge.syncProps
      h.props.theme = 'light';
      h.props.selection = ['n1'];
      await nextTick();
      expect(h.deps.invalidateStaticCache).toHaveBeenCalledTimes(1);
      expect(h.bridge.syncProps).toHaveBeenCalledTimes(1);
    } finally {
      h.scope.stop();
    }
  });

  it('animation prop changes reset suppression once (no duplicate watchers) and trigger flow loop + render', async () => {
    const h = createHarness();
    try {
      h.props.edgeAnimations = { e1: { enabled: true, effect: 'comet' } };
      await nextTick();
      expect(h.deps.edgeAnimCtrl.resetEdgeSuppression).toHaveBeenCalledTimes(1);
      expect(h.deps.ensureFlowLoop).toHaveBeenCalledTimes(1);
      expect(h.deps.requestRender).toHaveBeenCalledTimes(1);

      h.props.flowAnimation = { active: true, currentStep: 0, steps: [{ nodeIds: ['n1'], edgeIds: [] }] };
      await nextTick();
      expect(h.deps.edgeAnimCtrl.resetFlowSuppression).toHaveBeenCalledTimes(1);
      expect(h.deps.ensureFlowLoop).toHaveBeenCalledTimes(2);
      expect(h.deps.requestRender).toHaveBeenCalledTimes(2);
    } finally {
      h.scope.stop();
    }
  });

  it('routes minZoom/maxZoom, locale, viewMode, drillDownGroupId, and lodConfig watchers', async () => {
    const h = createHarness();
    try {
      h.deps.cam.zoom = 2.5;
      h.props.maxZoom = 2;
      await nextTick();
      expect(h.deps.zoomToCenter).toHaveBeenCalledWith(2.5);

      h.props.locale = 'en-US';
      await nextTick();
      expect(h.i18n.setLocale).toHaveBeenCalledWith('en-US');

      h.props.viewMode = '2.5d';
      await nextTick();
      expect(h.deps.setViewMode).toHaveBeenCalledWith('2.5d', { animate: true });

      h.props.drillDownGroupId = 'g1';
      await nextTick();
      expect(h.deps.setDrillDownGroup).toHaveBeenCalledWith('g1', false);

      h.props.lodConfig = { l0MaxZoom: 0.2, l1MaxZoom: 0.45, l2MaxZoom: 0.8 };
      await nextTick();
      expect(h.deps.setLastSemanticLod).toHaveBeenCalled();
      expect(h.deps.syncAutoGroupCollapseIfNeeded).toHaveBeenCalled();
    } finally {
      h.scope.stop();
    }
  });
});

describe('viewport-controller: bounds & 2.5D billboard handle hit-testing', () => {
  it('re-exports clampZoom and resolveZoomBounds accurately', () => {
    expect(resolveZoomBounds(0.2, 4)).toEqual({ min: 0.2, max: 4 });
    expect(clampZoom(5, { min: 0.2, max: 4 })).toBe(4);
    expect(clampZoom(0.05, { min: 0.2, max: 4 })).toBe(0.2);
  });

  it('hit-tests rotate-handle and port (with primitiveId) in 2.5D billboard mode', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const ix = createInteractionState();
    const proj = resolveViewProjection({ tx: 0, ty: 0, zoom: 1 }, 800, 600, {
      pitchDeg: 40,
      yawDeg: 0,
      nodeElevation: 16,
      billboardNodes: true,
    });
    const dragState: SceneDragViewState = {
      dragMode: 'none',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
      draggingGroupIds: [],
      draggingBend: null,
      draggingOrtho: null,
      draggingEndpoint: null,
      resizingState: null,
      preDragGroupFrames: [],
      selection: ['n1'],
      zoom: 1,
      edgeAnchorMode: 'edge',
      connectable: true,
      rotatable: true,
    };

    const vc = createViewportController({
      ix,
      engineRef: shallowRef(engine),
      containerRef: ref({ clientWidth: 800, clientHeight: 600 } as unknown as HTMLDivElement),
      canvasRef: ref({
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      } as unknown as HTMLCanvasElement),
      selectionMirror: shallowRef(['n1']),
      zoomMirror: shallowRef(1),
      cam: { tx: 0, ty: 0, zoom: 1 },
      getEffectiveLodConfig: () => ({ l0MaxZoom: 0.25, l1MaxZoom: 0.5, l2MaxZoom: 0.85, detailMinZoom: 1.45 }),
      getEdgeAnchorMode: () => 'edge',
      getAutoGroupCollapseOnZoom: () => false,
      getConnectable: () => true,
      getViewProjection: () => proj,
      getTelemetry: () => new TelemetryCollector(),
      computeEffectivePositions: (doc, inc) => computeEffectivePositionsForDoc(engine, doc, Boolean(inc), dragState),
      buildPickSnapshot: (doc, pos, prev) => buildPickSnapshotForDoc(engine, doc, pos, Boolean(prev), dragState),
      invalidateC2dCache: vi.fn(),
      invalidateFlowCache: vi.fn(),
      requestRender: vi.fn(),
    });

    const { snap } = vc.getStaticScene(engine);
    const n1 = snap.nodeById.get('n1')!;
    const ncx = n1.bounds.x + n1.bounds.width * 0.5;
    const ncy = n1.bounds.y + n1.bounds.height * 0.5;
    const rotHandle = snap.handles.find((h) => h.kind === 'rotate-handle' && h.id === 'n1')!;
    const portHandle = snap.handles.find((h) => h.kind === 'port' && h.id === 'n1' && h.primitiveId === 'p-east')!;

    // Project handle positions from the elevated billboard plane back to ground world coordinates for runSpatialHitTest
    const projWorldPoint = (hPos: { x: number; y: number }) => {
      const sp = projectWorldToScreen(proj, ncx, ncy, proj.nodeElevation);
      const hx = sp.x + (hPos.x - ncx) * proj.zoom;
      const hy = sp.y + (hPos.y - ncy) * proj.zoom;
      return vc.toWorld(hx, hy);
    };

    const hitRot = vc.runSpatialHitTest(projWorldPoint(rotHandle.pos), snap);
    expect(hitRot.kind).toBe('rotate-handle');
    expect(hitRot.id).toBe('n1');

    const hitPort = vc.runSpatialHitTest(projWorldPoint(portHandle.pos), snap);
    expect(hitPort.kind).toBe('port');
    expect(hitPort.id).toBe('n1');
    expect(hitPort.primitiveId).toBe('p-east');
  });
});
