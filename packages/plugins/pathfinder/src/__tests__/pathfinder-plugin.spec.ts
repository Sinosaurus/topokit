import { describe, expect, it } from 'vitest';
import { createTopoEngine, VIEW_KEY_NONE, type TopoDocument } from '@nova-cbb/topo-core';
import {
  computeNHopNeighborhood,
  createPathfinderPlugin,
  findKShortestPaths,
  planAutoPeekExpand,
  searchTopologyElements,
} from '../index';

function makeGraph(): TopoDocument {
  const doc = createTopoEngine().getDocument();
  doc.graph.nodes = [
    { id: 'a', type: 'router', label: 'Gateway-A', groupId: null, attrs: {} },
    { id: 'b', type: 'switch', label: 'Core-B', groupId: 'g-inner', attrs: {} },
    { id: 'c', type: 'server', label: 'App-C', groupId: 'g-inner', attrs: {} },
    { id: 'd', type: 'server', label: 'Isolated-D', groupId: null, attrs: {} },
  ];
  doc.graph.edges = [
    { id: 'e1', type: 'fiber', source: 'a', target: 'b', directed: true, attrs: { cost: 2 } },
    { id: 'e2', type: 'fiber', source: 'b', target: 'c', directed: true, attrs: { cost: 5 } },
    { id: 'e3', type: 'fiber', source: 'a', target: 'c', directed: true, attrs: { cost: 20 } },
  ];
  doc.groups = [
    {
      id: 'g-outer',
      type: 'zone-group',
      label: 'Outer Zone',
      parentId: null,
      attrs: {},
      expandPolicy: { mode: 'auto', collapsePx: 24, expandPx: 48, manualStickiness: 'session' },
      aggregateEdges: 'none',
      emptyPolicy: 'keep',
    },
    {
      id: 'g-inner',
      type: 'zone-group',
      label: 'Inner Rack',
      parentId: 'g-outer',
      attrs: {},
      expandPolicy: { mode: 'auto', collapsePx: 24, expandPx: 48, manualStickiness: 'session' },
      aggregateEdges: 'none',
      emptyPolicy: 'keep',
    },
  ];
  doc.views[VIEW_KEY_NONE]!.positions = {
    a: [0, 0],
    b: [100, 0],
    c: [200, 0],
    d: [300, 0],
  };
  return doc;
}

describe('Pathfinder Plugin & Edge-Case Helpers', () => {
  it('registers pathfinder.nHop and pathfinder.shortestPath commands via createPathfinderPlugin', () => {
    const engine = createTopoEngine({ plugins: [createPathfinderPlugin()] });
    engine.load(makeGraph());

    const nHop = engine.plugins.executeCommand<
      { seedNodeIds: string[]; opts?: { maxHops?: number } },
      ReturnType<typeof computeNHopNeighborhood> | null
    >('pathfinder.nHop', { seedNodeIds: ['a'], opts: { maxHops: 1 } });
    expect(nHop?.nodeIds.has('b')).toBe(true);

    const ksp = engine.plugins.executeCommand<
      { sourceId: string; targetId: string; k?: number },
      ReturnType<typeof findKShortestPaths> | null
    >('pathfinder.shortestPath', { sourceId: 'a', targetId: 'c', k: 2 });
    expect(ksp).toHaveLength(2);
  });

  it('respects directed traversal, edgeFilter, weightAttr, and unreachable/same-node queries', () => {
    const doc = makeGraph();

    const inOnly = computeNHopNeighborhood(doc, ['b'], { maxHops: 1, direction: 'in' });
    expect(inOnly.nodeIds.has('a')).toBe(true);
    expect(inOnly.nodeIds.has('c')).toBe(false);

    // Filter out both e1 (a->b) and e2 (b->c) so b is completely unreachable
    const filtered = computeNHopNeighborhood(doc, ['a'], {
      maxHops: 2,
      edgeFilter: (e) => e.id === 'e3',
    });
    expect(filtered.nodeIds.has('b')).toBe(false);
    expect(filtered.nodeIds.has('c')).toBe(true);

    const weighted = findKShortestPaths(doc, 'a', 'c', {
      k: 2,
      respectDirected: true,
      weightAttr: 'cost',
    });
    expect(weighted[0]?.nodeIds).toEqual(['a', 'b', 'c']);
    expect(weighted[0]?.totalCost).toBe(7);

    expect(findKShortestPaths(doc, 'a', 'a')).toEqual([{ nodeIds: ['a'], edgeIds: [], totalCost: 0 }]);
    expect(findKShortestPaths(doc, 'a', 'd')).toEqual([]);
  });

  it('searchTopologyElements searches nodes, groups, edges and respects maxResults', () => {
    const doc = makeGraph();
    expect(searchTopologyElements(doc, '')).toEqual([]);

    const hits = searchTopologyElements(doc, 'Zone', { maxResults: 5 });
    expect(hits.some((h) => h.kind === 'group' && h.id === 'g-outer')).toBe(true);

    const limited = searchTopologyElements(doc, 'e', { maxResults: 2 });
    expect(limited.length).toBeLessThanOrEqual(2);
  });

  it('planAutoPeekExpand returns top-down ancestor groups to expand', () => {
    const doc = makeGraph();
    const toExpand = planAutoPeekExpand(doc, 'c', new Set(['g-outer', 'g-inner']));
    expect(toExpand).toEqual(['g-outer', 'g-inner']);
  });
});
