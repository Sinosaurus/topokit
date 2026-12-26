import { describe, expect, it } from 'vitest';
import { createTopoEngine, type EdgeRecord, type NodeRecord, type TopoDocument } from '@kaiyangjs/core';
import { createMinimalDocument } from '@kaiyangjs/testing';
import {
  computeNHopNeighborhood,
  createPathfinderPlugin,
  findKShortestPaths,
  planAutoPeekExpand,
  searchTopologyElements,
} from '../index';

function makeGraph(nodes: NodeRecord[], edges: EdgeRecord[], groups?: TopoDocument['groups']): TopoDocument {
  return createMinimalDocument({
    groups: groups ?? [],
    graph: { attrsPolicy: 'collab', nodes, edges },
  });
}

function n(id: string, groupId: string | null = null, label?: string, attrs: NodeRecord['attrs'] = {}): NodeRecord {
  return { id, type: 'node', label: label ?? id, groupId, attrs };
}

function e(
  id: string,
  source: string,
  target: string,
  opts?: { directed?: boolean; cost?: number; type?: string; label?: string }
): EdgeRecord {
  return {
    id,
    type: opts?.type ?? 'link',
    source,
    target,
    directed: opts?.directed ?? true,
    label: opts?.label,
    attrs: opts?.cost !== undefined ? { cost: opts.cost } : {},
  };
}

describe('pathfinder comprehensive unit suite', () => {
  describe('computeNHopNeighborhood', () => {
    const cycleDoc = makeGraph(
      [n('a'), n('b'), n('c'), n('d'), n('isolated')],
      [
        e('ab', 'a', 'b', { directed: true }),
        e('bc', 'b', 'c', { directed: true }),
        e('ca', 'c', 'a', { directed: true }),
        e('cd', 'c', 'd', { directed: true }),
      ]
    );

    it('handles hops = 0 (seed only), hops = 1, hops = 2, and cycles', () => {
      const h0 = computeNHopNeighborhood(cycleDoc, ['a'], { maxHops: 0 });
      expect(Array.from(h0.nodeIds)).toEqual(['a']);
      expect(h0.hopByNode.get('a')).toBe(0);
      expect(h0.edgeIds.size).toBe(0);

      const h1Both = computeNHopNeighborhood(cycleDoc, ['a'], { maxHops: 1, direction: 'both' });
      expect(Array.from(h1Both.nodeIds).sort()).toEqual(['a', 'b', 'c']);
      expect(h1Both.nodeIds.has('isolated')).toBe(false);
      expect(h1Both.nodeIds.has('d')).toBe(false);

      const h2Both = computeNHopNeighborhood(cycleDoc, ['a'], { maxHops: 2, direction: 'both' });
      expect(Array.from(h2Both.nodeIds).sort()).toEqual(['a', 'b', 'c', 'd']);
      expect(h2Both.hopByNode.get('d')).toBe(2);
      expect(h2Both.nodeIds.has('isolated')).toBe(false);
    });

    it('respects directed out vs in traversal and missing seeds', () => {
      const h1Out = computeNHopNeighborhood(cycleDoc, ['a'], { maxHops: 1, direction: 'out' });
      expect(Array.from(h1Out.nodeIds).sort()).toEqual(['a', 'b']);

      const h1In = computeNHopNeighborhood(cycleDoc, ['a'], { maxHops: 1, direction: 'in' });
      expect(Array.from(h1In.nodeIds).sort()).toEqual(['a', 'c']);

      const missing = computeNHopNeighborhood(cycleDoc, ['does-not-exist'], { maxHops: 2 });
      expect(missing.seedIds).toEqual([]);
      expect(missing.nodeIds.size).toBe(0);
      expect(missing.edgeIds.size).toBe(0);
    });

    it('applies edgeFilter predicate and isolates disconnected components', () => {
      const doc = makeGraph(
        [n('s'), n('m1'), n('m2'), n('x')],
        [e('e1', 's', 'm1', { type: 'fast' }), e('e2', 's', 'm2', { type: 'slow' })]
      );
      const res = computeNHopNeighborhood(doc, ['s'], {
        maxHops: 2,
        edgeFilter: (edge) => edge.type === 'fast',
      });
      expect(Array.from(res.nodeIds).sort()).toEqual(['m1', 's']);
      expect(Array.from(res.edgeIds)).toEqual(['e1']);
    });
  });

  describe('findKShortestPaths (Dijkstra + Yen loopless K-shortest)', () => {
    it('prefers lower-weight multi-hop detour over high-weight direct edge and handles self-loops', () => {
      const doc = makeGraph(
        [n('s'), n('a'), n('b'), n('t')],
        [
          e('direct', 's', 't', { cost: 20 }),
          e('loop', 's', 's', { cost: 0.5 }),
          e('sa', 's', 'a', { cost: 2 }),
          e('ab', 'a', 'b', { cost: 3 }),
          e('bt', 'b', 't', { cost: 4 }),
        ]
      );

      const best = findKShortestPaths(doc, 's', 't', { k: 1, respectDirected: true, weightAttr: 'cost' });
      expect(best).toHaveLength(1);
      expect(best[0]).toEqual({ nodeIds: ['s', 'a', 'b', 't'], edgeIds: ['sa', 'ab', 'bt'], totalCost: 9 });

      const sameNode = findKShortestPaths(doc, 's', 's', { k: 3 });
      expect(sameNode).toEqual([{ nodeIds: ['s'], edgeIds: [], totalCost: 0 }]);
    });

    it('returns empty for unreachable targets, missing endpoints, and empty graphs', () => {
      const empty = makeGraph([], []);
      expect(findKShortestPaths(empty, 'a', 'b')).toEqual([]);

      const disconnected = makeGraph([n('a'), n('b'), n('c')], [e('ab', 'a', 'b', { directed: true })]);
      expect(findKShortestPaths(disconnected, 'a', 'c')).toEqual([]);
      expect(findKShortestPaths(disconnected, 'b', 'a', { respectDirected: true })).toEqual([]);
      expect(findKShortestPaths(disconnected, 'b', 'a', { respectDirected: false })).toHaveLength(1);
      expect(findKShortestPaths(disconnected, 'a', 'missing')).toEqual([]);
    });

    it('breaks equal-weight ties deterministically by edgeId', () => {
      const doc = makeGraph(
        [n('s'), n('p1'), n('p2'), n('t')],
        [
          e('e-z1', 's', 'p1', { cost: 1 }),
          e('e-z2', 'p1', 't', { cost: 1 }),
          e('e-a1', 's', 'p2', { cost: 1 }),
          e('e-a2', 'p2', 't', { cost: 1 }),
        ]
      );
      const first = findKShortestPaths(doc, 's', 't', { k: 1, weightAttr: 'cost' });
      expect(first[0]!.edgeIds).toEqual(['e-a1', 'e-a2']);
      const secondRun = findKShortestPaths(doc, 's', 't', { k: 1, weightAttr: 'cost' });
      expect(secondRun).toEqual(first);
    });

    it('guarantees loopless, non-decreasing, unique paths and handles k larger than available simple paths', () => {
      const doc = makeGraph(
        [n('s'), n('a'), n('b'), n('c'), n('t')],
        [
          e('sa', 's', 'a', { cost: 1, directed: false }),
          e('at', 'a', 't', { cost: 5, directed: false }),
          e('sb', 's', 'b', { cost: 2, directed: false }),
          e('bt', 'b', 't', { cost: 2, directed: false }),
          e('ab', 'a', 'b', { cost: 1, directed: false }),
          e('sc', 's', 'c', { cost: 4, directed: false }),
          e('ct', 'c', 't', { cost: 4, directed: false }),
        ]
      );

      const paths = findKShortestPaths(doc, 's', 't', { k: 10, weightAttr: 'cost' });
      expect(paths.length).toBeGreaterThanOrEqual(3);
      expect(paths.length).toBeLessThanOrEqual(10);

      const sigs = new Set<string>();
      for (let i = 0; i < paths.length; i++) {
        const p = paths[i]!;
        // Loopless check
        expect(new Set(p.nodeIds).size).toBe(p.nodeIds.length);
        // Unique edge signature check
        const sig = p.edgeIds.join('->');
        expect(sigs.has(sig)).toBe(false);
        sigs.add(sig);
        // Strictly non-decreasing costs
        if (i > 0) {
          expect(p.totalCost).toBeGreaterThanOrEqual(paths[i - 1]!.totalCost);
        }
      }
    });
  });

  describe('searchTopologyElements, planAutoPeekExpand & plugin registration', () => {
    it('plans multi-level ancestor group expansion top-down and handles search edge cases', () => {
      const doc = makeGraph(
        [n('target', 'g-leaf', 'TargetSrv', { ip: '10.9.8.7' })],
        [e('e-lbl', 'target', 'target', { label: 'self-mgmt' })],
        [
          {
            id: 'g-root',
            type: 'default-group',
            label: 'RootGrp',
            parentId: null,
            attrs: {},
            expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
            aggregateEdges: 'merge-by-type',
            emptyPolicy: 'keep',
          },
          {
            id: 'g-mid',
            type: 'default-group',
            label: 'MidGrp',
            parentId: 'g-root',
            attrs: {},
            expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
            aggregateEdges: 'merge-by-type',
            emptyPolicy: 'keep',
          },
          {
            id: 'g-leaf',
            type: 'default-group',
            label: 'LeafGrp',
            parentId: 'g-mid',
            attrs: {},
            expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
            aggregateEdges: 'merge-by-type',
            emptyPolicy: 'keep',
          },
        ]
      );

      expect(planAutoPeekExpand(doc, 'target', new Set(['g-leaf', 'g-root']))).toEqual(['g-root', 'g-leaf']);
      expect(searchTopologyElements(doc, '   ')).toEqual([]);
      expect(searchTopologyElements(doc, '10.9.8.7')[0]!.matchedField).toBe('attrs.ip');
      expect(searchTopologyElements(doc, 'midgrp')[0]!.kind).toBe('group');
      expect(searchTopologyElements(doc, 'self-mgmt')[0]!.kind).toBe('edge');

      const engine = createTopoEngine({ plugins: [createPathfinderPlugin()] });
      engine.load(doc);
      expect(
        engine.plugins.executeCommand('pathfinder.nHop', { seedNodeIds: ['target'], opts: { maxHops: 1 } })
      ).toBeTruthy();
      expect(
        engine.plugins.executeCommand<unknown, unknown[]>('pathfinder.shortestPath', {
          sourceId: 'target',
          targetId: 'target',
          k: 1,
        })
      ).toHaveLength(1);
      engine.dispose();
    });
  });
});
