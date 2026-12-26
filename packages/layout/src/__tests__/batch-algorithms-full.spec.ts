import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@kaiyangjs/core';
import {
  runCircularLayout,
  runConcentricLayout,
  runForceLayout,
  runGridLayout,
  runLayeredLayout,
  runRadialLayout,
  type SimpleLayoutEdge,
  type SimpleLayoutNode,
} from '../batch-algorithms';

interface NamedGraph {
  name: string;
  nodes: SimpleLayoutNode[];
  edges: SimpleLayoutEdge[];
}

const TOPOLOGIES: NamedGraph[] = [
  { name: 'empty', nodes: [], edges: [] },
  { name: 'single', nodes: [{ id: 'only' }], edges: [] },
  {
    name: 'disconnected',
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
    edges: [{ id: 'e1', source: 'a', target: 'b' }],
  },
  {
    name: 'chain',
    nodes: [{ id: 'n1' }, { id: 'n2' }, { id: 'n3' }, { id: 'n4' }],
    edges: [
      { id: 'e1', source: 'n1', target: 'n2' },
      { id: 'e2', source: 'n2', target: 'n3' },
      { id: 'e3', source: 'n3', target: 'n4' },
    ],
  },
  {
    name: 'star',
    nodes: [{ id: 'hub' }, { id: 'l1' }, { id: 'l2' }, { id: 'l3' }, { id: 'l4' }],
    edges: [
      { id: 'e1', source: 'hub', target: 'l1' },
      { id: 'e2', source: 'hub', target: 'l2' },
      { id: 'e3', source: 'hub', target: 'l3' },
      { id: 'e4', source: 'hub', target: 'l4' },
    ],
  },
  {
    name: 'cycle',
    nodes: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }, { id: 'c4' }],
    edges: [
      { id: 'e1', source: 'c1', target: 'c2' },
      { id: 'e2', source: 'c2', target: 'c3' },
      { id: 'e3', source: 'c3', target: 'c4' },
      { id: 'e4', source: 'c4', target: 'c1' },
    ],
  },
  {
    name: 'dangling-edges',
    nodes: [{ id: 'x1' }, { id: 'x2' }, { id: 'x3' }],
    edges: [
      { id: 'e-valid', source: 'x1', target: 'x2' },
      { id: 'e-ghost-t', source: 'x1', target: 'missing-1' },
      { id: 'e-ghost-s', source: 'missing-2', target: 'x3' },
      { id: 'e-self', source: 'x2', target: 'x2' },
    ],
  },
];

const ALGORITHMS: Array<{
  name: string;
  run: (nodes: readonly SimpleLayoutNode[], edges: readonly SimpleLayoutEdge[]) => Record<string, Vec2>;
}> = [
  { name: 'grid', run: (nodes) => runGridLayout(nodes) },
  { name: 'layered-TB', run: (nodes, edges) => runLayeredLayout(nodes, edges, { direction: 'TB' }) },
  { name: 'layered-LR', run: (nodes, edges) => runLayeredLayout(nodes, edges, { direction: 'LR' }) },
  { name: 'radial', run: (nodes, edges) => runRadialLayout(nodes, edges) },
  { name: 'circular', run: (nodes) => runCircularLayout(nodes) },
  { name: 'concentric', run: (nodes, edges) => runConcentricLayout(nodes, edges) },
  { name: 'force', run: (nodes, edges) => runForceLayout(nodes, edges, { seed: 1337 }) },
];

function assertFiniteAndDistinct(pos: Record<string, Vec2>, nodes: readonly SimpleLayoutNode[]): void {
  expect(Object.keys(pos).sort()).toEqual(nodes.map((n) => n.id).sort());
  const seen = new Set<string>();
  for (const n of nodes) {
    const coord = pos[n.id];
    expect(coord).toBeDefined();
    expect(Number.isFinite(coord![0])).toBe(true);
    expect(Number.isFinite(coord![1])).toBe(true);
    const key = `${Math.round(coord![0] * 100)},${Math.round(coord![1] * 100)}`;
    expect(seen.has(key)).toBe(false);
    seen.add(key);
  }
}

describe('batch-algorithms.ts exhaustive topology matrix', () => {
  for (const algo of ALGORITHMS) {
    for (const topo of TOPOLOGIES) {
      it(`${algo.name} handles ${topo.name} deterministically with finite distinct coords`, () => {
        const first = algo.run(topo.nodes, topo.edges);
        const second = algo.run(topo.nodes, topo.edges);
        expect(first).toEqual(second);
        assertFiniteAndDistinct(first, topo.nodes);
      });
    }
  }
});

describe('algorithm-specific invariants', () => {
  it('runConcentricLayout excludes dangling edges from degree ranking', () => {
    const nodes: SimpleLayoutNode[] = [{ id: 'core' }, { id: 'leafA' }, { id: 'leafB' }, { id: 'noisy' }];
    const edges: SimpleLayoutEdge[] = [
      // core has real degree 2
      { id: 'e1', source: 'core', target: 'leafA' },
      { id: 'e2', source: 'core', target: 'leafB' },
      // noisy has 0 real edges and 5 dangling edges
      { id: 'd1', source: 'noisy', target: 'ghost-1' },
      { id: 'd2', source: 'noisy', target: 'ghost-2' },
      { id: 'd3', source: 'noisy', target: 'ghost-3' },
      { id: 'd4', source: 'ghost-4', target: 'noisy' },
      { id: 'd5', source: 'ghost-5', target: 'noisy' },
    ];
    const center = { x: 500, y: 400 };
    const pos = runConcentricLayout(nodes, edges, { center, ringGap: 180 });

    expect(pos.core).toEqual([center.x, center.y]);
    expect(Math.hypot(pos.noisy![0] - center.x, pos.noisy![1] - center.y)).toBeGreaterThanOrEqual(179.99);
  });

  it('runRadialLayout selects hub root, honors explicit centerNodeId, and places disconnected nodes on outer ring', () => {
    const nodes: SimpleLayoutNode[] = [
      { id: 'hub' },
      { id: 'a' },
      { id: 'b' },
      { id: 'c' },
      { id: 'd' },
      { id: 'island' },
    ];
    const edges: SimpleLayoutEdge[] = [
      { id: 'e1', source: 'hub', target: 'a' },
      { id: 'e2', source: 'hub', target: 'b' },
      { id: 'e3', source: 'hub', target: 'd' },
      { id: 'e4', source: 'b', target: 'c' },
    ];
    const center = { x: 400, y: 300 };

    const autoPos = runRadialLayout(nodes, edges, { center, ringGap: 160 });
    expect(autoPos.hub).toEqual([400, 300]);
    const dist = (id: string) => Math.hypot(autoPos[id]![0] - center.x, autoPos[id]![1] - center.y);
    expect(dist('a')).toBeLessThan(dist('c'));
    expect(dist('c')).toBeLessThan(dist('island'));

    const explicitPos = runRadialLayout(nodes, edges, { center, centerNodeId: 'c', ringGap: 160 });
    expect(explicitPos.c).toEqual([400, 300]);
    expect(Number.isFinite(explicitPos.island![0])).toBe(true);

    // Invalid centerNodeId falls back to lexicographically first node (sortedNodes[0])
    const fallbackPos = runRadialLayout(nodes, edges, { center, centerNodeId: 'does-not-exist', ringGap: 160 });
    expect(fallbackPos.a).toEqual([400, 300]);
  });

  it('runLayeredLayout respects DAG topological ordering in both TB and LR directions and honors hard pins', () => {
    const nodes: SimpleLayoutNode[] = [{ id: 'src' }, { id: 'mid1' }, { id: 'mid2' }, { id: 'sink' }];
    const edges: SimpleLayoutEdge[] = [
      { id: 'e1', source: 'src', target: 'mid1' },
      { id: 'e2', source: 'mid1', target: 'mid2' },
      { id: 'e3', source: 'mid2', target: 'sink' },
      { id: 'e4', source: 'src', target: 'sink' },
      { id: 'self', source: 'mid1', target: 'mid1' },
    ];

    const tb = runLayeredLayout(nodes, edges, { direction: 'TB' });
    expect(tb.src![1]).toBeLessThan(tb.mid1![1]);
    expect(tb.mid1![1]).toBeLessThan(tb.mid2![1]);
    expect(tb.mid2![1]).toBeLessThan(tb.sink![1]);

    const lr = runLayeredLayout(nodes, edges, { direction: 'LR' });
    expect(lr.src![0]).toBeLessThan(lr.mid1![0]);
    expect(lr.mid1![0]).toBeLessThan(lr.mid2![0]);
    expect(lr.mid2![0]).toBeLessThan(lr.sink![0]);

    const hardPins = new Map<string, Vec2>([['mid2', [999, -50]]]);
    const pinned = runLayeredLayout(nodes, edges, { direction: 'TB', hardPins });
    expect(pinned.mid2).toEqual([999, -50]);
  });

  it('runForceLayout changes positions with different seeds and keeps hard pins fixed', () => {
    const nodes: SimpleLayoutNode[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    const edges: SimpleLayoutEdge[] = [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'c' },
      { id: 'e3', source: 'c', target: 'd' },
    ];
    const hardPins = new Map<string, Vec2>([['a', [100, 100]]]);

    const r1 = runForceLayout(nodes, edges, { seed: 1, hardPins });
    const r2 = runForceLayout(nodes, edges, { seed: 1, hardPins });
    const r3 = runForceLayout(nodes, edges, { seed: 999, hardPins });

    expect(r1).toEqual(r2);
    expect(r1).not.toEqual(r3);
    expect(r1.a).toEqual([100, 100]);
    expect(r3.a).toEqual([100, 100]);
  });
});
