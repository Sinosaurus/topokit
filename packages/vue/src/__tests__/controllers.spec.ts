import { ref, shallowRef } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import {
  createTopoEngine,
  TelemetryCollector,
  VIEW_KEY_NONE,
  type HitTarget,
  type I18nProvider,
  type TopoDocument,
} from '@nova-cbb/topo-core';
import { createInputHandlers } from '../input-handlers';
import {
  buildPickSnapshotForDoc,
  computeEffectivePositionsForDoc,
  type SceneDragViewState,
} from '@nova-cbb/topo-canvas';
import { createViewportController } from '../viewport-controller';
import { createInteractionState, type InteractionMutableState } from '../types';

function makeIx(): InteractionMutableState {
  return createInteractionState();
}

function makeDoc(): TopoDocument {
  const doc = createTopoEngine().getDocument();
  doc.graph.nodes = [
    { id: 'n1', type: 'router', label: 'R1', groupId: null, attrs: {} },
    { id: 'n2', type: 'switch', label: 'S1', groupId: null, attrs: {} },
  ];
  doc.graph.edges = [{ id: 'e1', type: 'fiber', source: 'n1', target: 'n2', directed: true, attrs: {} }];
  doc.views[VIEW_KEY_NONE]!.positions = { n1: [0, 0], n2: [200, 0] };
  return doc;
}

describe('@nova-cbb/topo-vue viewport-controller & input-handlers', () => {
  it('viewport-controller converts screen/world coordinates, commits zoom, and fits view', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());

    const ix = makeIx();
    const engineRef = shallowRef(engine);
    const containerRef = ref({ clientWidth: 800, clientHeight: 600 } as unknown as HTMLDivElement);
    const canvasRef = ref({
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 800, height: 600 }),
    } as unknown as HTMLCanvasElement);
    const selectionMirror = shallowRef<readonly string[]>([]);
    const zoomMirror = shallowRef(1);
    const cam = { tx: 0, ty: 0, zoom: 1 };
    const requestRender = vi.fn();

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
      selection: [],
      zoom: 1,
      edgeAnchorMode: 'edge',
    };

    const vc = createViewportController({
      ix,
      engineRef,
      containerRef,
      canvasRef,
      selectionMirror,
      zoomMirror,
      cam,
      getEffectiveLodConfig: () => ({ l0MaxZoom: 0.25, l1MaxZoom: 0.5, l2MaxZoom: 0.85, detailMinZoom: 1 }),
      getEdgeAnchorMode: () => 'edge',
      getAutoGroupCollapseOnZoom: () => false,
      getTelemetry: () => new TelemetryCollector(),
      computeEffectivePositions: (doc, inc) => computeEffectivePositionsForDoc(engine, doc, Boolean(inc), dragState),
      buildPickSnapshot: (doc, pos, prev) => buildPickSnapshotForDoc(engine, doc, pos, Boolean(prev), dragState),
      invalidateC2dCache: vi.fn(),
      invalidateFlowCache: vi.fn(),
      requestRender,
    });

    const w = vc.toWorld(110, 120);
    expect(w).toEqual({ x: 100, y: 100 });

    const committed = vc.commitViewportZoom(2);
    expect(committed).toBe(2);
    expect(zoomMirror.value).toBe(2);

    vc.fitView();
    expect(requestRender).toHaveBeenCalled();
  });

  it('input-handlers processes Escape, Arrow nudge, Delete, and ignores editable targets', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());

    const ix = makeIx();
    const engineRef = shallowRef(engine);
    const canvasRef = ref({
      focus: vi.fn(),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    } as unknown as HTMLCanvasElement);
    const selectionMirror = shallowRef<readonly string[]>(['n1']);
    const hoverTarget = shallowRef<HitTarget | null>(null);
    const spacePanning = ref(false);
    const cam = { tx: 0, ty: 0, zoom: 1 };
    const emitSelection = vi.fn();
    const requestRender = vi.fn();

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
    };

    const handlers = createInputHandlers({
      ix,
      engineRef,
      canvasRef,
      selectionMirror,
      hoverTarget,
      spacePanning,
      cam,
      getInteractionMode: () => 'select',
      getWheelMode: () => 'zoom',
      getI18n: () => ({ t: (k: string) => k }) as unknown as I18nProvider,
      getStaticScene: (eng) => {
        const doc = eng.getDocument();
        const eff = computeEffectivePositionsForDoc(eng, doc, false, dragState);
        const snap = buildPickSnapshotForDoc(eng, doc, eff.positions, false, dragState);
        return { doc, baseResolved: eff.baseResolved, snap };
      },
      runSpatialHitTest: () => ({ kind: 'canvas', id: null, world: { x: 0, y: 0 } }),
      toWorld: (x, y) => ({ x, y }),
      cancelActiveDrag: vi.fn(),
      commitViewportZoom: (z) => {
        cam.zoom = z;
        return z;
      },
      zoomToCenter: vi.fn(),
      fitView: vi.fn(),
      openContextMenuAt: vi.fn(),
      markCameraInteracting: vi.fn(),
      requestRender,
      announceA11y: vi.fn(),
      emitSelection,
      emitViewportChange: vi.fn(),
    });

    // Editable target should be ignored on Delete
    const editableEvent = {
      key: 'Delete',
      target: { tagName: 'INPUT', isContentEditable: false },
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent;
    handlers.onKeyDown(editableEvent);
    expect(engine.state.getNode('n1')).toBeDefined();

    // ArrowRight nudges selected node n1
    const nudgeEvent = {
      key: 'ArrowRight',
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      target: { tagName: 'CANVAS', isContentEditable: false },
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent;
    handlers.onKeyDown(nudgeEvent);
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1![0]).toBeGreaterThan(0);

    // Escape clears selection
    engine.selection.set(['n1']);
    const escEvent = {
      key: 'Escape',
      target: { tagName: 'CANVAS', isContentEditable: false },
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent;
    handlers.onKeyDown(escEvent);
    expect(engine.selection.getIds()).toEqual([]);

    // Delete on canvas removes selected node
    selectionMirror.value = ['n1'];
    handlers.onKeyDown({
      key: 'Delete',
      target: { tagName: 'CANVAS', isContentEditable: false },
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent);
    expect(engine.state.getNode('n1')).toBeUndefined();
  });
});
