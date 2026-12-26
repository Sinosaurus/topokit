import { describe, expect, it } from 'vitest';
import { createTopoEngine, type TopoDocument } from '@kaiyangjs/core';
import { buildSceneFrameIR } from '@kaiyangjs/scene';
import { buildPickSnapshotForDoc, computeEffectivePositionsForDoc } from '../scene-builder';

function createDoc(): TopoDocument {
  return {
    protocolVersion: '1.0',
    id: 'canvas-group-edges',
    meta: { createdAt: '2026-12-24T00:00:00Z', updatedAt: '2026-12-24T00:00:00Z', revision: 1 },
    activeView: 'default',
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
    groups: [
      {
        id: 'g1',
        parentId: null,
        label: 'Group 1',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
      {
        id: 'g2',
        parentId: null,
        label: 'Group 2',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
    ],
    zoneDimensions: [],
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n1', type: 'default-node', label: 'N1', groupId: 'g1', attrs: {} },
        { id: 'n2', type: 'default-node', label: 'N2', groupId: 'g2', attrs: {} },
        { id: 'n3', type: 'default-node', label: 'N3', groupId: null, attrs: {} },
      ],
      edges: [
        { id: 'e-gg', type: 'logical-link', source: 'g1', target: 'g2', directed: true, attrs: {} },
        { id: 'e-gn', type: 'logical-link', source: 'g1', target: 'n3', directed: true, attrs: {} },
        { id: 'e-nn', type: 'physical-link', source: 'n3', target: 'n2', directed: true, attrs: {} },
      ],
    },
    styles: { classes: [], classAssignments: {}, overrides: {}, encodings: [] },
    views: {
      default: {
        viewKey: 'default',
        positions: { n1: [120, 120], n2: [520, 120], n3: [320, 380] },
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
        layoutSeed: 42,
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
  };
}

describe('Canvas & SceneFrameIR group edges', () => {
  it('builds pickable geometry and connect handles for group↔group, group↔node, and node↔node-in-group edges', () => {
    const engine = createTopoEngine();
    engine.load(createDoc());
    const doc = engine.getDocument();
    const { positions } = computeEffectivePositionsForDoc(engine, doc, false, {
      dragMode: 'none',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
    });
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
      selection: ['g1'],
      zoom: 1,
      edgeAnchorMode: 'edge',
      connectable: true,
      interactionMode: 'select',
      hoverNodeId: 'g1',
    });

    expect(snap.edges.map((e) => e.id).sort()).toEqual(['e-gg', 'e-gn', 'e-nn']);
    for (const edge of snap.edges) {
      expect(edge.points.length).toBeGreaterThanOrEqual(2);
    }
    const groupConnectHandles = snap.handles.filter((h) => h.kind === 'connect-handle' && h.id === 'g1');
    expect(groupConnectHandles).toHaveLength(4);

    // SceneFrameIR (used by SVG/PNG export) also compiles all 3 edges
    const ir = buildSceneFrameIR(doc, engine.theme.getCurrent(), { zoom: 1 });
    expect(ir.edges.map((e) => e.id).sort()).toEqual(['e-gg', 'e-gn', 'e-nn']);
  });

  it('computes outside and styled badge hit boxes on both expanded and collapsed groups', () => {
    const doc = createDoc();
    doc.groups[0]!.attrs = {
      badges: [
        {
          id: 'g-out-1',
          text: '主',
          anchor: 'left-top',
          placement: 'outside',
          direction: 'row',
          margin: 2,
          gap: 3,
          shape: 'rounded',
          fill: '#10B981',
          stroke: '#047857',
          strokeWidth: 1.4,
          fontSize: 10,
          paddingX: 5,
        },
        {
          id: 'g-out-2',
          text: 'HA',
          anchor: 'left-top',
          placement: 'outside',
          direction: 'row',
          margin: 2,
          gap: 3,
          shape: 'pill',
          fill: '#7C3AED',
          stroke: '#5B21B6',
          strokeWidth: 1.4,
          fontSize: 10,
          paddingX: 6,
        },
      ],
    };
    const engine = createTopoEngine();
    engine.load(doc);
    const liveDoc = engine.getDocument();
    const { positions } = computeEffectivePositionsForDoc(engine, liveDoc, false, {
      dragMode: 'none',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
    });

    const expandedSnap = buildPickSnapshotForDoc(engine, liveDoc, positions, false, {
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
    const g1 = expandedSnap.groups.find((g) => g.id === 'g1')!;
    expect(g1.badges?.map((b) => b.id)).toEqual(['g-out-1', 'g-out-2']);
    // Outside left-top badges sit to the left of g1.frame.x
    expect(g1.badges![0]!.bounds.x + g1.badges![0]!.bounds.width).toBeLessThanOrEqual(g1.frame.x);

    // Collapsed group also preserves outside badge hit boxes
    engine.execute('group.toggle', { groupId: 'g1', state: 'collapsed' });
    const collapsedSnap = buildPickSnapshotForDoc(engine, engine.getDocument(), positions, false, {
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
    const collapsedNode = collapsedSnap.nodeById.get('g1')!;
    expect(collapsedNode.isCollapsedGroup).toBe(true);
    expect(collapsedNode.subPrimitives?.map((b) => b.id)).toEqual(['g-out-1', 'g-out-2']);
  });
});
