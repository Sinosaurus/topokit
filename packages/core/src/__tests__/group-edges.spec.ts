import { describe, expect, it } from 'vitest';
import { createTopoEngine, projectVisibleGraph, validateDocumentSemantic, type TopoDocument } from '@kaiyangjs/core';
import { createMinimalDocument } from '@kaiyangjs/testing';

function makeGroupEdgeDoc(): TopoDocument {
  return createMinimalDocument({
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
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n1', type: 'default-node', label: 'N1', groupId: 'g1', attrs: {} },
        { id: 'n2', type: 'default-node', label: 'N2', groupId: 'g2', attrs: {} },
        { id: 'n3', type: 'default-node', label: 'N3 Free', groupId: null, attrs: {} },
      ],
      edges: [
        { id: 'e-g1-g2', type: 'logical-link', source: 'g1', target: 'g2', directed: true, attrs: {} },
        { id: 'e-g1-n3', type: 'logical-link', source: 'g1', target: 'n3', directed: true, attrs: {} },
        { id: 'e-n3-n2', type: 'physical-link', source: 'n3', target: 'n2', directed: true, attrs: {} },
      ],
    },
    views: {
      none: {
        viewKey: 'none',
        positions: {
          n1: [120, 120],
          n2: [520, 120],
          n3: [320, 360],
        },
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
  });
}

describe('Group edges (group↔group, group↔node, node↔node-in-group)', () => {
  it('passes V-03 validation for group endpoints and still rejects unknown IDs', () => {
    const doc = makeGroupEdgeDoc();
    const res = validateDocumentSemantic(doc);
    expect(res.ok).toBe(true);

    const badDoc: TopoDocument = {
      ...doc,
      graph: {
        ...doc.graph,
        edges: [
          ...doc.graph.edges,
          { id: 'e-bad', type: 'logical-link', source: 'missing-id', target: 'g1', directed: true, attrs: {} },
        ],
      },
    };
    const badRes = validateDocumentSemantic(badDoc);
    expect(badRes.ok).toBe(false);
    expect(badRes.errors.some((i) => i.rule === 'V-03')).toBe(true);
  });

  it('projects group↔group, group↔node, and node↔node-in-group edges in both expanded and collapsed states', () => {
    const doc = makeGroupEdgeDoc();

    // Expanded: all 3 edges remain visible with their exact endpoints
    const expanded = projectVisibleGraph(doc, new Set());
    expect(expanded.visibleEdges.map((e) => e.id).sort()).toEqual(['e-g1-g2', 'e-g1-n3', 'e-n3-n2']);
    expect(expanded.visibleEdges.find((e) => e.id === 'e-g1-g2')).toMatchObject({ source: 'g1', target: 'g2' });
    expect(expanded.visibleEdges.find((e) => e.id === 'e-g1-n3')).toMatchObject({ source: 'g1', target: 'n3' });
    expect(expanded.visibleEdges.find((e) => e.id === 'e-n3-n2')).toMatchObject({ source: 'n3', target: 'n2' });

    // Collapsed g2: e-n3-n2 aggregates onto g2 while e-g1-g2 stays g1→g2
    const collapsed = projectVisibleGraph(doc, new Set(['g2']));
    expect(collapsed.visibleEdges.some((e) => e.source === 'g1' && e.target === 'g2')).toBe(true);
    expect(collapsed.visibleEdges.some((e) => e.source === 'g1' && e.target === 'n3')).toBe(true);
    expect(collapsed.visibleEdges.some((e) => e.source === 'n3' && e.target === 'g2')).toBe(true);
  });

  it('supports edge.reconnect to a group and cleans up group edges on group.dissolve', () => {
    const engine = createTopoEngine();
    engine.load(makeGroupEdgeDoc());
    engine.execute('edge.reconnect', { edgeId: 'e-n3-n2', end: 'target', nodeId: 'g1' });
    expect(engine.state.getEdge('e-n3-n2')?.target).toBe('g1');

    // Dissolving g1 removes edges directly attached to g1 (e-g1-g2, e-g1-n3, e-n3-n2)
    engine.execute('group.dissolve', { groupId: 'g1', keepChildren: true });
    expect(engine.state.getGroup('g1')).toBeUndefined();
    expect(engine.state.getEdge('e-g1-g2')).toBeUndefined();
    expect(engine.state.getEdge('e-g1-n3')).toBeUndefined();
    expect(engine.state.getEdge('e-n3-n2')).toBeUndefined();
    expect(validateDocumentSemantic(engine.getDocument()).ok).toBe(true);
  });

  it('keeps selected group-endpoint edges after structural changes and hides collapsed group-to-child edges', () => {
    const doc = makeGroupEdgeDoc();
    doc.graph.edges.push({
      id: 'e-g1-n1',
      type: 'logical-link',
      source: 'g1',
      target: 'n1',
      directed: true,
      attrs: {},
    });
    const engine = createTopoEngine();
    engine.load(doc);

    // Selecting group-endpoint edge stays intact when unrelated node visibility toggles (triggers pruneInvalidOrHiddenSelection)
    engine.selection.set(['e-g1-g2', 'e-g1-n3']);
    engine.visibility.hide(['n3']);
    expect(engine.selection.getIds()).toEqual(['e-g1-g2']);

    // Collapsing g1 hides the internal g1 -> n1 edge instead of leaving a self-loop
    const collapsed = projectVisibleGraph(engine.getDocument(), new Set(['g1']));
    expect(collapsed.visibleEdges.some((e) => e.id === 'e-g1-n1')).toBe(false);
    expect(collapsed.visibleEdges.some((e) => e.id === 'e-g1-g2')).toBe(true);
  });
});
