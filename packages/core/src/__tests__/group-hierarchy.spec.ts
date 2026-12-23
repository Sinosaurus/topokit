import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { normalizeGroupForest, planDropIntoGroup, stepGroupZoomState, VIEW_KEY_NONE } from '@nova-cbb/topo-core';
import type { EngineStateReadonly, GroupRecord } from '@nova-cbb/topo-core';

function makeGroup(id: string, parentId: string | null): GroupRecord {
  return {
    id,
    parentId,
    type: 'default-group',
    attrs: {},
    expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
    aggregateEdges: 'merge-by-type',
    emptyPolicy: 'keep',
  };
}

describe('Group Forest, Zoom Hysteresis & Drop-Into-Group (INV-GROUP-01~04)', () => {
  it('T-GROUP-02: zoom hysteresis prevents jitter in [collapsePx, expandPx) and respects manual override', () => {
    const g = makeGroup('g-1', null);
    // W_world = 400 -> expand at zoom >= 1.2, collapse at zoom < 0.8
    const s1 = stepGroupZoomState({
      group: g,
      worldWidth: 400,
      zoom: 1.25,
      phase: 'collapsed',
      control: 'auto',
      ancestorCollapsed: false,
    });
    expect(s1.phase === 'expanding' || s1.phase === 'expanded').toBe(true);

    // Fluctuating inside hysteresis zone [0.8, 1.2) keeps expanded
    const s2 = stepGroupZoomState({
      group: g,
      worldWidth: 400,
      zoom: 0.9,
      phase: 'expanded',
      control: 'auto',
      ancestorCollapsed: false,
    });
    expect(s2.phase).toBe('expanded');

    // Manual collapsed ignores zoom = 2.0
    const s3 = stepGroupZoomState({
      group: g,
      worldWidth: 400,
      zoom: 2.0,
      phase: 'collapsed',
      control: 'manual-collapsed',
      ancestorCollapsed: false,
    });
    expect(s3.phase).toBe('collapsed');
  });

  it('INV-GROUP-04 / PBT-GROUP: breaks cycles deterministically by max lexicographical id & clamps depth <= 8', () => {
    const g1 = makeGroup('g-a', 'g-b');
    const g2 = makeGroup('g-b', 'g-a');

    const res1 = normalizeGroupForest([g1, g2], 8);
    const res2 = normalizeGroupForest([g2, g1], 8); // permuted input order

    expect(res1.brokenCycles).toContain('g-b');
    expect(res1.groups.find((g) => g.id === 'g-b')?.parentId).toBeNull();
    expect(res2.groups.find((g) => g.id === 'g-b')?.parentId).toBeNull();

    // Property test: arbitrary parent pointers always normalize to an acyclic forest of depth <= 8
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -1, max: 11 }), { minLength: 3, maxLength: 12 }), (parents) => {
        const groups = parents.map((p, idx) => makeGroup(`g-${idx}`, p >= 0 && p < parents.length ? `g-${p}` : null));
        const norm = normalizeGroupForest(groups, 8);
        const byId = new Map(norm.groups.map((g) => [g.id, g]));
        for (const g of norm.groups) {
          let depth = 1;
          let cur = g.parentId;
          const seen = new Set([g.id]);
          while (cur) {
            expect(seen.has(cur)).toBe(false);
            seen.add(cur);
            cur = byId.get(cur)?.parentId ?? null;
            depth++;
          }
          expect(depth).toBeLessThanOrEqual(8);
        }
      }),
      { numRuns: 30 }
    );
  });

  it('T-GROUP-03: planDropIntoGroup blocks ancestor-into-descendant cycles and lifts minimal roots only', () => {
    const gTarget = makeGroup('g-target', null);
    const gSub = makeGroup('g-sub', null);
    const mockState: EngineStateReadonly = {
      revision: 1,
      activeView: VIEW_KEY_NONE,
      getNode: (id) => (id === 'n-in-sub' ? { id: 'n-in-sub', type: 'card', groupId: 'g-sub', attrs: {} } : undefined),
      getEdge: () => undefined,
      getGroup: (id) => (id === 'g-target' ? gTarget : id === 'g-sub' ? gSub : undefined),
      getView: () => ({
        viewKey: VIEW_KEY_NONE,
        positions: { 'n-in-sub': [10, 10] },
        pinned: {},
        layoutSpec: {
          root: { algorithm: 'grid' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 100,
            stability: 0.8,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: 1,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: true,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 8,
        },
      }),
      edgesOf: () => [],
      childrenOf: () => ({ groups: [], nodes: [] }),
      ancestorsOf: () => [],
      projection: () => ({
        dimensionId: null,
        zones: new Map(),
        nodeZone: new Map(),
        hiddenNodes: new Set(),
        revision: 1,
      }),
    };

    // Dragging both g-sub and its child n-in-sub into g-target must NOT flatten n-in-sub out of g-sub
    const ops = planDropIntoGroup(['g-sub', 'n-in-sub'], 'g-target', { x: 50, y: 20 }, mockState);
    expect(ops).not.toBeNull();
    expect(ops?.some((o) => o.op === 'group.update' && o.id === 'g-sub' && o.patch.parentId === 'g-target')).toBe(true);
    expect(ops?.some((o) => o.op === 'node.update' && o.id === 'n-in-sub')).toBe(false);
  });
});

import { projectVisibleGraph } from '@nova-cbb/topo-core';
import { createMinimalDocument } from '@nova-cbb/topo-testing';

describe('P0-3 & P1-7: Figure-8 Shared Cycles & Cross-Zone Group Fragments', () => {
  it('breaks figure-8 shared double cycles cleanly without infinite loop', () => {
    // g-1 -> g-2 -> g-1 AND g-3 -> g-2, plus g-2 -> g-3 if mutated: test figure-8 g-a -> g-b -> g-c -> g-a with shortcut
    const groups: GroupRecord[] = [
      makeGroup('g-a', 'g-b'),
      makeGroup('g-b', 'g-c'),
      makeGroup('g-c', 'g-b'),
      makeGroup('g-d', 'g-a'),
    ];
    const norm = normalizeGroupForest(groups, 8);
    const byId = new Map(norm.groups.map((g) => [g.id, g]));
    for (const g of norm.groups) {
      let cur = g.parentId;
      const seen = new Set([g.id]);
      while (cur) {
        expect(seen.has(cur)).toBe(false);
        seen.add(cur);
        cur = byId.get(cur)?.parentId ?? null;
      }
    }
  });

  it('T-GROUP-01: generates cross-zone GroupFragments (1/2 and 2/2) in fragment mode', () => {
    const doc = createMinimalDocument({
      activeView: 'zone:tier',
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          { id: 'n-1', type: 'card', groupId: 'g-cross', attrs: { tier: 'z1' } },
          { id: 'n-2', type: 'card', groupId: 'g-cross', attrs: { tier: 'z2' } },
        ],
        edges: [],
      },
      zoneDimensions: [
        {
          id: 'tier',
          label: 'Tier',
          resolver: { resolver: 'attr-value', params: { path: 'attrs.tier' } },
          unmatched: 'other-zone',
          multiValue: 'first',
          arrangement: { kind: 'row' },
          innerLayout: { algorithm: 'grid' },
          padding: 20,
          gap: 40,
          growAnchor: 'top-left',
          emptyPolicy: 'remove',
          compactOnShrink: false,
        },
      ],
      groups: [makeGroup('g-cross', null)],
    });
    doc.views['zone:tier']!.positions = { 'n-1': [100, 100], 'n-2': [500, 100] };

    const vis = projectVisibleGraph(doc, new Set());
    expect(vis.groupFragments).toHaveLength(2);
    expect(vis.groupFragments[0]?.total).toBe(2);
    expect(vis.groupFragments.map((f) => f.zoneKey).sort()).toEqual(['z1', 'z2']);
  });
});
