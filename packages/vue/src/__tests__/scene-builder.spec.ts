import { describe, expect, it } from 'vitest';
import { createTopoEngine, VIEW_KEY_NONE, type TopoDocument } from '@nova-cbb/topo-core';
import {
  buildPickSnapshotForDoc,
  computeEffectivePositionsForDoc,
  computeGroupWorldWidthsForEngine,
  getNodeBoxSize,
  type SceneDragViewState,
} from '@nova-cbb/topo-canvas';

function makeSceneDoc(): TopoDocument {
  const doc = createTopoEngine().getDocument();
  doc.graph.nodes = [
    { id: 'n1', type: 'router', label: 'R1', groupId: 'g1', attrs: {} },
    { id: 'n2', type: 'switch', label: 'S1', groupId: 'g1', attrs: { size: { width: 220, height: 80 } } },
    { id: 'n3', type: 'server', label: 'Srv', groupId: null, attrs: {} },
  ];
  doc.graph.edges = [
    { id: 'e1', type: 'fiber', source: 'n1', target: 'n2', directed: true, attrs: {} },
    { id: 'e2', type: 'fiber', source: 'n1', target: 'n3', directed: true, attrs: {} },
  ];
  doc.groups = [
    {
      id: 'g1',
      type: 'zone-group',
      label: 'Rack 1',
      parentId: null,
      attrs: {},
      expandPolicy: { mode: 'auto', collapsePx: 24, expandPx: 48, manualStickiness: 'session' },
      aggregateEdges: 'none',
      emptyPolicy: 'keep',
    },
  ];
  doc.views[VIEW_KEY_NONE]!.positions = {
    n1: [0, 0],
    n2: [200, 0],
    n3: [400, 100],
  };
  return doc;
}

function makeDragState(overrides?: Partial<SceneDragViewState>): SceneDragViewState {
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

describe('@nova-cbb/topo-vue scene-builder', () => {
  it('getNodeBoxSize respects attrs.size override and falls back to template defaults', () => {
    const engine = createTopoEngine();
    expect(getNodeBoxSize(engine, 'router')).toEqual({ width: 164, height: 64 });
    expect(getNodeBoxSize(engine, 'switch', { size: { width: 220, height: 80 } })).toEqual({ width: 220, height: 80 });
  });

  it('computeEffectivePositionsForDoc applies dragDelta only when includeDragDelta=true', () => {
    const engine = createTopoEngine();
    const doc = makeSceneDoc();
    engine.load(doc);

    const drag = makeDragState({
      dragMode: 'node',
      dragDelta: { x: 25, y: -15 },
      draggingIds: ['n1'],
    });

    const base = computeEffectivePositionsForDoc(engine, doc, false, drag);
    expect(base.positions.n1).toEqual([0, 0]);

    const moved = computeEffectivePositionsForDoc(engine, doc, true, drag);
    expect(moved.positions.n1).toEqual([25, -15]);
    expect(moved.positions.n2).toEqual([200, 0]);
  });

  it('computeGroupWorldWidthsForEngine computes bounding width across group members', () => {
    const engine = createTopoEngine();
    engine.load(makeSceneDoc());
    const widths = computeGroupWorldWidthsForEngine(engine);
    expect(widths.get('g1')).toBeGreaterThan(220);
  });

  it('buildPickSnapshotForDoc builds nodes, groups, edges, and handles for hit-testing', () => {
    const engine = createTopoEngine();
    const doc = makeSceneDoc();
    engine.load(doc);

    const positions = doc.views[VIEW_KEY_NONE]!.positions;
    const snap = buildPickSnapshotForDoc(
      engine,
      doc,
      positions,
      false,
      makeDragState({ selection: ['n1'] })
    );

    expect(snap.nodes).toHaveLength(3);
    expect(snap.groups).toHaveLength(1);
    expect(snap.edges).toHaveLength(2);
    // Selected node n1 should emit 8 resize handles
    expect(snap.handles.filter(h => h.kind === 'resize-handle' && h.id === 'n1')).toHaveLength(8);
  });
});
