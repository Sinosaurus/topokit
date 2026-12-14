import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { resolveBendWorldPoint, routeParallelEdges } from '@nova-cbb/topo-scene';
import type { EdgeRecord } from '@nova-cbb/topo-core';

describe('Parallel Edge Routing & Bend Relative Coordinates (T-EDGE-01~03 / PBT-EDGE)', () => {
  it('T-EDGE-01: separates bidirectional parallel edges symmetrically with calibrated 2x control point offset', () => {
    const edges: EdgeRecord[] = [
      { id: 'e-1', type: 'link', source: 'a', target: 'b', directed: true, attrs: {} },
      { id: 'e-2', type: 'link', source: 'a', target: 'b', directed: true, attrs: {} },
      { id: 'e-3', type: 'link', source: 'b', target: 'a', directed: true, attrs: {} },
    ];
    const positions = { a: [0, 0] as [number, number], b: [200, 0] as [number, number] };
    const routed = routeParallelEdges(edges, positions, {}, { parallelGap: 24, maxParallelEdges: 8 });

    expect(routed).toHaveLength(3);
    const apexYs = routed.map(r => r.apexPoint.y).sort((x, y) => x - y);
    // True quadratic Bezier midpoint spacing equals parallelGap = 24
    expect(apexYs[1]! - apexYs[0]!).toBeCloseTo(24, 3);
    expect(apexYs[2]! - apexYs[1]!).toBeCloseTo(24, 3);
  });

  it('T-EDGE-02: bundles excess parallel edges beyond maxParallelEdges', () => {
    const edges: EdgeRecord[] = Array.from({ length: 15 }, (_, i) => ({
      id: `e-${i}`,
      type: 'link',
      source: 'a',
      target: 'b',
      directed: true,
      attrs: {},
    }));
    const positions = { a: [0, 0] as [number, number], b: [300, 0] as [number, number] };
    const routed = routeParallelEdges(edges, positions, {}, { parallelGap: 24, maxParallelEdges: 8 });

    const bundledCount = routed.filter(r => r.bundled).length;
    expect(bundledCount).toBeGreaterThan(0);
  });

  it('T-EDGE-03: handles coincident endpoints without producing NaN', () => {
    const res = resolveBendWorldPoint(
      { x: 100, y: 100 },
      { x: 100, y: 100 },
      { t: 0.5, n: 60, smooth: true }
    );
    expect(res.degenerated).toBe(true);
    expect(Number.isFinite(res.pt.x)).toBe(true);
    expect(Number.isFinite(res.pt.y)).toBe(true);
  });

  it('PBT-EDGE: all expanded parallel edges have pairwise distinct apex points >= gap', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 8 }), count => {
        const edges: EdgeRecord[] = Array.from({ length: count }, (_, i) => ({
          id: `e-${i}`,
          type: 'link',
          source: i % 2 === 0 ? 'a' : 'b',
          target: i % 2 === 0 ? 'b' : 'a',
          directed: true,
          attrs: {},
        }));
        const positions = { a: [0, 0] as [number, number], b: [400, 0] as [number, number] };
        const routed = routeParallelEdges(edges, positions, {}, { parallelGap: 20, maxParallelEdges: 8 });
        for (let i = 0; i < routed.length; i++) {
          for (let j = i + 1; j < routed.length; j++) {
            const dist = Math.hypot(
              routed[i]!.apexPoint.x - routed[j]!.apexPoint.x,
              routed[i]!.apexPoint.y - routed[j]!.apexPoint.y
            );
            expect(dist).toBeGreaterThanOrEqual(20 - 1e-3);
          }
        }
      }),
      { numRuns: 15 }
    );
  });
});


describe('P1-6/7: Self-Loop Water-Drop Routing & Short-Chord Adaptive Label Gap', () => {
  it('routes multiple self-loops (source === target) with distinct angles and finite control points', () => {
    const edges: EdgeRecord[] = [
      { id: 'loop-1', type: 'link', source: 'a', target: 'a', directed: true, attrs: {} },
      { id: 'loop-2', type: 'link', source: 'a', target: 'a', directed: true, attrs: {} },
    ];
    const routed = routeParallelEdges(edges, { a: [100, 100] }, {}, { parallelGap: 24, maxParallelEdges: 8 });
    expect(routed).toHaveLength(2);
    expect(routed[0]?.selfLoop).toBeDefined();
    expect(routed[1]?.selfLoop).toBeDefined();
    expect(routed[0]?.selfLoop?.radius).toBeLessThan(routed[1]!.selfLoop!.radius);
    expect(Number.isFinite(routed[0]!.selfLoop!.cp1.x)).toBe(true);
  });

  it('expands parallel gap automatically when chord is shorter than 2.2 * labelWidth', () => {
    const edges: EdgeRecord[] = [
      { id: 'e-short-1', type: 'link', source: 'a', target: 'b', directed: true, label: 'Trunk-A', attrs: {} },
      { id: 'e-short-2', type: 'link', source: 'a', target: 'b', directed: true, label: 'Trunk-B', attrs: {} },
    ];
    // Chord length = 100 < 2.2 * 80 (176), labelHeight = 28 -> effective gap must expand to >= 28 + 6 = 34
    const routed = routeParallelEdges(
      edges,
      { a: [0, 0], b: [0, 100] },
      {},
      { parallelGap: 20, maxParallelEdges: 8, labelWidth: 80, labelHeight: 28 }
    );
    const dist = Math.hypot(
      routed[0]!.apexPoint.x - routed[1]!.apexPoint.x,
      routed[0]!.apexPoint.y - routed[1]!.apexPoint.y
    );
    expect(dist).toBeGreaterThanOrEqual(34 - 1e-3);
  });
});
