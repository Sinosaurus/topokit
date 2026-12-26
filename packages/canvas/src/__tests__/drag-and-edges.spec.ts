import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine, type TopoDocument } from '@kaiyangjs/core';
import { HybridSpatialIndex, rotatePointAround } from '@kaiyangjs/scene';
import { createInteractionState, type InteractionMutableState } from '../canvas-types';
import { commitActiveDragOnPointerUp } from '../pointer-drag-commit';
import { updateActiveDragOnPointerMove } from '../pointer-drag-move';
import { buildPickSnapshotForDoc } from '../scene-builder';
import { buildScenePickEdges } from '../scene-pick-edges';

function makeDoc(
  overrides?: Partial<TopoDocument['graph']>,
  viewOverrides?: Partial<TopoDocument['views'][string]>
): TopoDocument {
  return {
    protocolVersion: '1.0',
    id: 'drag-edges-test',
    meta: { createdAt: '2026-12-25T00:00:00Z', updatedAt: '2026-12-25T00:00:00Z', revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        {
          id: 'n1',
          type: 'device',
          label: 'N1',
          groupId: null,
          rotation: 0,
          ports: [{ id: 'p-east', side: 'right', offset: 0.25 }],
          attrs: {},
        },
        {
          id: 'n2',
          type: 'device',
          label: 'N2',
          groupId: null,
          rotation: 90,
          ports: [{ id: 'p-top', side: 'top', offset: 0.25 }],
          attrs: {},
        },
        {
          id: 'n3',
          type: 'device',
          label: 'N3',
          groupId: null,
          rotation: 0,
          attrs: {},
        },
      ],
      edges: [],
      ...overrides,
    },
    groups: [
      {
        id: 'g1',
        label: 'Group 1',
        type: 'default-group',
        parentId: null,
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
    ],
    zoneDimensions: [],
    activeView: 'default',
    views: {
      default: {
        viewKey: 'default',
        positions: { n1: [100, 100], n2: [400, 100], n3: [100, 350] },
        pinned: {},
        groupFrames: {
          g1: { offset: { x: 500, y: 200 }, manualSize: { width: 220, height: 140 } },
        },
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
        layoutSeed: 1,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: false,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 8,
        },
        ...viewOverrides,
      },
    },
    styles: { classes: [], classAssignments: {}, overrides: {}, encodings: [] },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

function makeIx(patch?: Partial<InteractionMutableState>): InteractionMutableState {
  return {
    ...createInteractionState(),
    dragThresholdPassed: true,
    ...patch,
  };
}

function makeSnap(engine: ReturnType<typeof createTopoEngine>) {
  const doc = engine.getDocument();
  const positions = doc.views[doc.activeView]!.positions;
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
    selection: ['n1', 'n2'],
    zoom: 1,
    edgeAnchorMode: 'edge',
  });
  return { doc, baseResolved: positions, snap };
}

function buildSpatialIndex(snap: ReturnType<typeof makeSnap>['snap']) {
  const idx = new HybridSpatialIndex();
  idx.rebuild(
    snap.nodes.map((n) => ({
      id: n.id,
      minX: n.bounds.x - 40,
      minY: n.bounds.y - 40,
      maxX: n.bounds.x + n.bounds.width + 40,
      maxY: n.bounds.y + n.bounds.height + 40,
      zIndex: n.zIndex,
      pickable: n.pickable,
    }))
  );
  return idx;
}

describe('pointer-drag-move', () => {
  it('handles rotate drag free, Shift 15° snap, and angle wrap into [0, 360)', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const scene = makeSnap(engine);
    const requestRender = vi.fn();
    const deps = {
      cam: { tx: 0, ty: 0, zoom: 1 },
      nodeSpatialIndex: buildSpatialIndex(scene.snap),
      getNodeSize: () => ({ width: 120, height: 60 }),
      getStaticScene: () => scene,
      requestRender,
    };

    const ix = makeIx({
      dragMode: 'rotate',
      rotatingState: {
        nodeId: 'n1',
        center: { x: 100, y: 100 },
        startAngle: 0,
        startRotation: 10,
        previewRotation: 10,
      },
    });

    // Free drag to +23° -> 33°
    const rad23 = (23 * Math.PI) / 180;
    const pt23 = { x: 100 + Math.cos(rad23) * 100, y: 100 + Math.sin(rad23) * 100 };
    expect(updateActiveDragOnPointerMove(engine, ix, pt23, false, deps, false)).toBe(true);
    expect(ix.rotatingState?.previewRotation).toBeCloseTo(33, 1);

    // Shift snap rounds to nearest 15° (30°)
    expect(updateActiveDragOnPointerMove(engine, ix, pt23, false, deps, true)).toBe(true);
    expect(ix.rotatingState?.previewRotation).toBe(30);

    // Negative delta wraps into [0, 360): 10 - 30 = -20 -> 340
    const radNeg30 = (-30 * Math.PI) / 180;
    const ptNeg = { x: 100 + Math.cos(radNeg30) * 100, y: 100 + Math.sin(radNeg30) * 100 };
    updateActiveDragOnPointerMove(engine, ix, ptNeg, false, deps, false);
    expect(ix.rotatingState?.previewRotation).toBeCloseTo(340, 1);
    expect(requestRender).toHaveBeenCalled();
  });

  it('clamps resize drag to minimum width/height for both nodes and groups', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const scene = makeSnap(engine);
    const deps = {
      cam: { tx: 0, ty: 0, zoom: 1 },
      nodeSpatialIndex: buildSpatialIndex(scene.snap),
      getNodeSize: () => ({ width: 120, height: 60 }),
      getStaticScene: () => scene,
      requestRender: vi.fn(),
    };

    const nodeIx = makeIx({
      dragMode: 'resize',
      downWorld: { x: 200, y: 200 },
      resizingState: {
        kind: 'node',
        id: 'n1',
        handleIndex: 4,
        startRect: { x: 40, y: 70, width: 120, height: 60 },
        previewRect: { x: 40, y: 70, width: 120, height: 60 },
        zoneOffset: [0, 0],
      },
    });
    updateActiveDragOnPointerMove(engine, nodeIx, { x: 0, y: 0 }, false, deps);
    expect(nodeIx.resizingState?.previewRect.width).toBe(96);
    expect(nodeIx.resizingState?.previewRect.height).toBe(44);

    const groupIx = makeIx({
      dragMode: 'resize',
      downWorld: { x: 720, y: 340 },
      resizingState: {
        kind: 'group',
        id: 'g1',
        handleIndex: 4,
        startRect: { x: 500, y: 200, width: 220, height: 140 },
        previewRect: { x: 500, y: 200, width: 220, height: 140 },
        zoneOffset: [0, 0],
      },
    });
    updateActiveDragOnPointerMove(engine, groupIx, { x: 510, y: 210 }, false, deps);
    expect(groupIx.resizingState?.previewRect.width).toBe(140);
    expect(groupIx.resizingState?.previewRect.height).toBe(80);
  });

  it('performs brush selection using spatial index', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const scene = makeSnap(engine);
    const ix = makeIx({ dragMode: 'brush', downWorld: { x: 0, y: 0 } });

    updateActiveDragOnPointerMove(engine, ix, { x: 200, y: 400 }, false, {
      cam: { tx: 0, ty: 0, zoom: 1 },
      nodeSpatialIndex: buildSpatialIndex(scene.snap),
      getNodeSize: () => ({ width: 120, height: 60 }),
      getStaticScene: () => scene,
      requestRender: vi.fn(),
    });

    expect(Array.from(engine.selection.getIds())).toEqual(expect.arrayContaining(['n1', 'n3']));
    expect(Array.from(engine.selection.getIds())).not.toContain('n2');
  });

  it('snaps connect and endpoint drags to rotated nodes and ports', () => {
    const engine = createTopoEngine();
    engine.load(
      makeDoc({
        edges: [{ id: 'e1', type: 'link', source: 'n1', target: 'n3', directed: true, attrs: {} }],
      })
    );
    const scene = makeSnap(engine);
    const deps = {
      cam: { tx: 0, ty: 0, zoom: 1 },
      nodeSpatialIndex: buildSpatialIndex(scene.snap),
      getNodeSize: () => ({ width: 120, height: 60 }),
      getStaticScene: () => scene,
      requestRender: vi.fn(),
    };

    const n2Pick = scene.snap.nodeById.get('n2')!;
    const n2Center = {
      x: n2Pick.bounds.x + n2Pick.bounds.width * 0.5,
      y: n2Pick.bounds.y + n2Pick.bounds.height * 0.5,
    };
    // Point inside rotated 90° bounds (top side in local space rotated 90° clockwise => right side in world space)
    const rotatedWorldPt = rotatePointAround(
      { x: n2Center.x, y: n2Center.y - n2Pick.bounds.height * 0.3 },
      n2Center,
      90
    );

    const connectIx = makeIx({
      dragMode: 'connect',
      connectingState: {
        sourceNodeId: 'n1',
        sourcePortId: 'p-east',
        sourceHandleIndex: 1,
        sourceWorld: { x: 160, y: 100 },
        previewWorld: rotatedWorldPt,
        hoverNodeId: null,
        hoverPortId: null,
      },
    });
    updateActiveDragOnPointerMove(engine, connectIx, rotatedWorldPt, false, deps);
    expect(connectIx.connectingState?.hoverNodeId).toBe('n2');

    // Snap directly to port handle on n2 if present
    const n2PortHandle = scene.snap.handles.find(
      (h) => h.kind === 'port' && h.id === 'n2' && h.primitiveId === 'p-top'
    );
    if (n2PortHandle) {
      updateActiveDragOnPointerMove(engine, connectIx, n2PortHandle.pos, false, deps);
      expect(connectIx.connectingState?.hoverNodeId).toBe('n2');
      expect(connectIx.connectingState?.hoverPortId).toBe('p-top');
    }

    const endpointIx = makeIx({
      dragMode: 'endpoint',
      draggingEndpoint: {
        edgeId: 'e1',
        end: 'target',
        previewWorld: rotatedWorldPt,
        hoverNodeId: null,
        hoverPortId: null,
      },
    });
    updateActiveDragOnPointerMove(engine, endpointIx, rotatedWorldPt, false, deps);
    expect(endpointIx.draggingEndpoint?.hoverNodeId).toBe('n2');
  });
});

describe('pointer-drag-commit', () => {
  it('skips rotate commit when delta < 0.1° and commits when >= 0.1°', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const deps = {
      getEdgeAnchorMode: () => 'edge' as const,
      computeEffectivePositions: (doc: TopoDocument) => ({ positions: doc.views[doc.activeView]!.positions }),
    };

    const revBefore = engine.state.revision;
    commitActiveDragOnPointerUp(
      engine,
      makeIx({
        dragMode: 'rotate',
        rotatingState: {
          nodeId: 'n1',
          center: { x: 100, y: 100 },
          startAngle: 0,
          startRotation: 10,
          previewRotation: 10.05,
        },
      }),
      deps
    );
    expect(engine.state.revision).toBe(revBefore);

    commitActiveDragOnPointerUp(
      engine,
      makeIx({
        dragMode: 'rotate',
        rotatingState: {
          nodeId: 'n1',
          center: { x: 100, y: 100 },
          startAngle: 0,
          startRotation: 10,
          previewRotation: 45,
        },
      }),
      deps
    );
    expect(engine.state.getNode('n1')?.rotation).toBe(45);
  });

  it('commits connect to rotated node, group, and port', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const emitEdgeCreate = vi.fn();
    const deps = {
      getEdgeAnchorMode: () => 'edge' as const,
      getStaticScene: (eng: typeof engine) => makeSnap(eng),
      emitEdgeCreate,
      computeEffectivePositions: (doc: TopoDocument) => ({ positions: doc.views[doc.activeView]!.positions }),
    };

    // Connect n1 (port p-east) -> rotated n2 (no target port => computes targetAnchor in local frame)
    commitActiveDragOnPointerUp(
      engine,
      makeIx({
        dragMode: 'connect',
        connectingState: {
          sourceNodeId: 'n1',
          sourcePortId: 'p-east',
          sourceHandleIndex: null,
          sourceWorld: { x: 160, y: 100 },
          previewWorld: { x: 400, y: 50 },
          hoverNodeId: 'n2',
          hoverPortId: null,
        },
      }),
      deps
    );
    expect(emitEdgeCreate).toHaveBeenCalledTimes(1);
    const created1 = emitEdgeCreate.mock.calls[0]![0].edge;
    expect(created1.sourcePort).toBe('p-east');
    expect(created1.target).toBe('n2');
    const route1 = engine.getDocument().views.default!.edgeRoutes?.[created1.id];
    expect(route1?.targetAnchor).toBeDefined();

    // Connect n1 -> group g1
    commitActiveDragOnPointerUp(
      engine,
      makeIx({
        dragMode: 'connect',
        connectingState: {
          sourceNodeId: 'n1',
          sourcePortId: undefined,
          sourceHandleIndex: 1,
          sourceWorld: { x: 160, y: 100 },
          previewWorld: { x: 520, y: 270 },
          hoverNodeId: 'g1',
          hoverPortId: null,
        },
      }),
      deps
    );
    expect(emitEdgeCreate).toHaveBeenCalledTimes(2);
    expect(emitEdgeCreate.mock.calls[1]![0].targetNodeId).toBe('g1');

    // Connect n1 -> n2 port p-top
    commitActiveDragOnPointerUp(
      engine,
      makeIx({
        dragMode: 'connect',
        connectingState: {
          sourceNodeId: 'n1',
          sourcePortId: undefined,
          sourceHandleIndex: 0,
          sourceWorld: { x: 100, y: 70 },
          previewWorld: { x: 430, y: 100 },
          hoverNodeId: 'n2',
          hoverPortId: 'p-top',
        },
      }),
      deps
    );
    expect(emitEdgeCreate.mock.calls[2]![0].edge.targetPort).toBe('p-top');
  });

  it('reconnects endpoint clearing old port and commits bend in relative coordinates', () => {
    const engine = createTopoEngine();
    engine.load(
      makeDoc({
        edges: [
          {
            id: 'e1',
            type: 'link',
            source: 'n1',
            target: 'n2',
            sourcePort: 'p-east',
            targetPort: 'p-top',
            directed: true,
            attrs: {},
          },
        ],
      })
    );
    const deps = {
      getEdgeAnchorMode: () => 'edge' as const,
      getStaticScene: (eng: typeof engine) => makeSnap(eng),
      computeEffectivePositions: (doc: TopoDocument) => ({ positions: doc.views[doc.activeView]!.positions }),
    };

    commitActiveDragOnPointerUp(
      engine,
      makeIx({
        dragMode: 'endpoint',
        draggingEndpoint: {
          edgeId: 'e1',
          end: 'target',
          previewWorld: { x: 100, y: 320 },
          hoverNodeId: 'n3',
          hoverPortId: null,
        },
      }),
      deps
    );
    const updatedEdge = engine.state.getEdge('e1')!;
    expect(updatedEdge.target).toBe('n3');
    expect(updatedEdge.targetPort).toBeUndefined();

    // Commit bend relative coords
    commitActiveDragOnPointerUp(
      engine,
      makeIx({
        dragMode: 'bend',
        draggingBend: {
          edgeId: 'e1',
          index: -1,
          smooth: true,
          previewWorld: { x: 150, y: 225 },
        },
      }),
      deps
    );
    const route = engine.getDocument().views.default!.edgeRoutes?.e1;
    expect(route?.mode).toBe('manual-bends');
    expect(route?.bends).toHaveLength(1);
    expect(route!.bends![0]!.t).toBeCloseTo(0.5, 2);
    expect(route!.bends![0]!.smooth).toBe(true);
  });
});

describe('scene-pick-edges', () => {
  it('routes straight, orthogonal, manual-bends (smooth & sharp), and auto-curve parallel fan-out with ports', () => {
    const engine = createTopoEngine();
    engine.load(
      makeDoc(
        {
          edges: [
            { id: 'e-straight', type: 'link', source: 'n1', target: 'n3', directed: true, attrs: {} },
            { id: 'e-ortho', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} },
            { id: 'e-smooth', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} },
            { id: 'e-sharp', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} },
            {
              id: 'e-auto-1',
              type: 'link',
              source: 'n1',
              target: 'n2',
              sourcePort: 'p-east',
              targetPort: 'p-top',
              directed: true,
              attrs: {},
            },
            { id: 'e-auto-2', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} },
          ],
        },
        {
          edgeRoutes: {
            'e-straight': { mode: 'straight' },
            'e-ortho': { mode: 'orthogonal', cornerRadius: 8 },
            'e-smooth': { mode: 'manual-bends', bends: [{ t: 0.5, n: 40, smooth: true }] },
            'e-sharp': {
              mode: 'manual-bends',
              bends: [
                { t: 0.35, n: -30, smooth: false },
                { t: 0.65, n: -30, smooth: false },
              ],
            },
          },
        }
      )
    );
    const doc = engine.getDocument();
    const positions = doc.views.default!.positions;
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
      selection: ['e-straight', 'e-ortho', 'e-smooth', 'e-sharp', 'e-auto-1'],
      zoom: 1,
      edgeAnchorMode: 'edge',
    });

    const result = buildScenePickEdges({
      doc,
      engine,
      activeVisibleEdges: snap.vis.visibleEdges,
      nodeById: snap.nodeById,
      effectivePositions: positions,
      overrides: doc.views.default!.edgeRoutes ?? {},
      maxParallelEdges: 8,
      selectedSet: new Set(['e-straight', 'e-ortho', 'e-smooth', 'e-sharp', 'e-auto-1']),
      edgeAnchorMode: 'edge',
      zoom: 1,
      draggingBend: null,
      draggingOrtho: null,
      draggingEndpoint: null,
    });

    const byId = new Map(result.edges.map((e) => [e.id, e]));
    expect(byId.get('e-straight')?.curveKind).toBe(0);
    expect(byId.get('e-straight')?.points.length).toBe(4);
    expect(result.edgeMeta.get('e-ortho')?.mode).toBe('orthogonal');
    expect(byId.get('e-smooth')?.curveKind).toBe(1);
    expect(result.edgeMeta.get('e-smooth')?.smooth).toBe(true);
    expect(byId.get('e-sharp')?.curveKind).toBe(0);
    expect(result.edgeMeta.get('e-sharp')?.smooth).toBe(false);
    expect(byId.get('e-sharp')?.points.length).toBe(8);
    expect(byId.get('e-auto-1')?.curveKind).toBe(1);
    expect(byId.get('e-auto-2')?.curveKind).toBe(1);
    expect(result.handles.some((h) => h.kind === 'overlay-handle' && h.id === 'e-ortho')).toBe(true);
    expect(result.handles.some((h) => h.kind === 'edge-endpoint' && h.id === 'e-straight')).toBe(true);
  });

  it('uses rotated node side selection for autoFanAnchors and previews draggingEndpoint on rotated node', () => {
    const engine = createTopoEngine();
    engine.load(
      makeDoc({
        edges: [
          { id: 'f1', type: 'link', source: 'n2', target: 'n1', directed: true, attrs: {} },
          { id: 'f2', type: 'link', source: 'n2', target: 'n3', directed: true, attrs: {} },
        ],
      })
    );
    const doc = engine.getDocument();
    const positions = doc.views.default!.positions;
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
      zoom: 1,
      edgeAnchorMode: 'edge',
    });

    const fanned = buildScenePickEdges({
      doc,
      engine,
      activeVisibleEdges: snap.vis.visibleEdges,
      nodeById: snap.nodeById,
      effectivePositions: positions,
      overrides: {},
      maxParallelEdges: 8,
      selectedSet: new Set(),
      edgeAnchorMode: 'edge',
      zoom: 1,
      draggingBend: null,
      draggingOrtho: null,
      draggingEndpoint: null,
    });
    const f1 = fanned.edges.find((e) => e.id === 'f1')!;
    const f2 = fanned.edges.find((e) => e.id === 'f2')!;
    expect(f1.points[0] !== f2.points[0] || f1.points[1] !== f2.points[1]).toBe(true);

    // Drag endpoint preview snapping onto rotated node n2
    const preview = buildScenePickEdges({
      doc,
      engine,
      activeVisibleEdges: snap.vis.visibleEdges,
      nodeById: snap.nodeById,
      effectivePositions: positions,
      overrides: {},
      maxParallelEdges: 8,
      selectedSet: new Set(['f1']),
      edgeAnchorMode: 'edge',
      zoom: 1,
      draggingBend: null,
      draggingOrtho: null,
      draggingEndpoint: {
        edgeId: 'f1',
        end: 'target',
        previewWorld: { x: 400, y: 60 },
        hoverNodeId: 'n2',
        hoverPortId: null,
      },
    });
    const pf1 = preview.edges.find((e) => e.id === 'f1')!;
    for (const v of pf1.points) expect(Number.isFinite(v)).toBe(true);
    expect(Math.hypot(pf1.points[4]! - 400, pf1.points[5]! - 100)).toBeGreaterThan(10);
  });
});
