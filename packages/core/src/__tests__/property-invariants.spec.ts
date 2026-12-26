import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  computeAlignedPositions,
  computeDistributedPositions,
  createTransactionEngine,
  diffDocuments,
  projectVisibleGraph,
  serializeDocumentCanonical,
  VIEW_KEY_NONE,
} from '@kaiyangjs/core';
import type { AlignableItem, AlignType, AtomicOp, GroupRecord, TopoDocument } from '@kaiyangjs/core';
import { createMinimalDocument } from '@kaiyangjs/testing';

function makeGroup(id: string, parentId: string | null = null, visible?: boolean): GroupRecord {
  return {
    id,
    parentId,
    label: id,
    type: 'default-group',
    attrs: {},
    expandPolicy: {
      mode: 'auto',
      expandPx: 420,
      collapsePx: 240,
      manualStickiness: 'ancestor-collapse',
    },
    aggregateEdges: 'merge-by-type',
    emptyPolicy: 'keep',
    ...(visible !== undefined ? { visible } : {}),
  };
}

function shuffleKeysDeep(value: unknown, seed: number): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v, i) => shuffleKeysDeep(v, seed + i * 31));
  const src = value as Record<string, unknown>;
  const keys = Object.keys(src);
  // Deterministic Fisher-Yates shuffle
  let s = seed >>> 0;
  for (let i = keys.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = keys[i]!;
    keys[i] = keys[j]!;
    keys[j] = tmp;
  }
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    out[k] = shuffleKeysDeep(src[k], s + k.length);
  }
  return out;
}

describe('Core Property-Based Invariants (fast-check)', () => {
  it('TransactionEngine round-trip: random CRUD op sequence followed by invert() restores canonical document', () => {
    const opStepArb = fc.oneof(
      fc.record({
        kind: fc.constant('node.add' as const),
        idx: fc.integer({ min: 0, max: 5 }),
        label: fc.string({ maxLength: 8 }),
      }),
      fc.record({
        kind: fc.constant('node.update' as const),
        idx: fc.integer({ min: 0, max: 5 }),
        label: fc.string({ maxLength: 8 }),
      }),
      fc.record({
        kind: fc.constant('position.set' as const),
        idx: fc.integer({ min: 0, max: 5 }),
        x: fc.integer({ min: -500, max: 500 }),
        y: fc.integer({ min: -500, max: 500 }),
      }),
      fc.record({
        kind: fc.constant('edge.add' as const),
        idx: fc.integer({ min: 0, max: 5 }),
        s: fc.integer({ min: 0, max: 5 }),
        t: fc.integer({ min: 0, max: 5 }),
      }),
      fc.record({
        kind: fc.constant('edge.update' as const),
        idx: fc.integer({ min: 0, max: 5 }),
        label: fc.string({ maxLength: 8 }),
      }),
      fc.record({
        kind: fc.constant('group.add' as const),
        idx: fc.integer({ min: 0, max: 3 }),
        label: fc.string({ maxLength: 8 }),
      }),
      fc.record({
        kind: fc.constant('group.update' as const),
        idx: fc.integer({ min: 0, max: 3 }),
        label: fc.string({ maxLength: 8 }),
      }),
      fc.record({ kind: fc.constant('node.remove' as const), idx: fc.integer({ min: 0, max: 5 }) }),
      fc.record({ kind: fc.constant('edge.remove' as const), idx: fc.integer({ min: 0, max: 5 }) })
    );

    fc.assert(
      fc.property(fc.array(opStepArb, { minLength: 1, maxLength: 20 }), (steps) => {
        const baseDoc = createMinimalDocument({
          graph: {
            attrsPolicy: 'collab',
            nodes: [
              { id: 'n-0', type: 'card', groupId: null, label: 'init-0', attrs: {} },
              { id: 'n-1', type: 'card', groupId: null, label: 'init-1', attrs: {} },
            ],
            edges: [
              { id: 'e-0', type: 'link', source: 'n-0', target: 'n-1', directed: true, label: 'e-init', attrs: {} },
            ],
          },
          groups: [makeGroup('g-0', null)],
        });
        baseDoc.views[VIEW_KEY_NONE]!.positions = { 'n-0': [10, 20], 'n-1': [100, 200] };

        const engine = createTransactionEngine(baseDoc);
        const beforeCanonical = serializeDocumentCanonical({
          ...engine.snapshot(),
          meta: { ...engine.snapshot().meta, revision: 0 },
        });

        const existingNodes = new Set(['n-0', 'n-1']);
        const existingEdges = new Set(['e-0']);
        const existingGroups = new Set(['g-0']);

        const { changeSet } = engine.transaction('pbt-crud', (apply) => {
          const safeApply = (op: AtomicOp) => apply(op);
          for (const st of steps) {
            if (st.kind === 'node.add') {
              const id = `n-${st.idx}`;
              if (!existingNodes.has(id)) {
                existingNodes.add(id);
                safeApply({ op: 'node.add', node: { id, type: 'card', groupId: null, label: st.label, attrs: {} } });
              }
            } else if (st.kind === 'node.update') {
              const id = `n-${st.idx}`;
              if (existingNodes.has(id)) {
                safeApply({ op: 'node.update', id, patch: { label: st.label } });
              }
            } else if (st.kind === 'position.set') {
              const id = `n-${st.idx}`;
              if (existingNodes.has(id)) {
                safeApply({ op: 'position.set', view: VIEW_KEY_NONE, id, value: [st.x, st.y] });
              }
            } else if (st.kind === 'edge.add') {
              const id = `e-${st.idx}`;
              const src = `n-${st.s}`;
              const dst = `n-${st.t}`;
              if (!existingEdges.has(id) && existingNodes.has(src) && existingNodes.has(dst)) {
                existingEdges.add(id);
                safeApply({
                  op: 'edge.add',
                  edge: { id, type: 'link', source: src, target: dst, directed: true, attrs: {} },
                });
              }
            } else if (st.kind === 'edge.update') {
              const id = `e-${st.idx}`;
              if (existingEdges.has(id)) {
                safeApply({ op: 'edge.update', id, patch: { label: st.label } });
              }
            } else if (st.kind === 'group.add') {
              const id = `g-${st.idx}`;
              if (!existingGroups.has(id)) {
                existingGroups.add(id);
                safeApply({ op: 'group.add', group: makeGroup(id, null) });
              }
            } else if (st.kind === 'group.update') {
              const id = `g-${st.idx}`;
              if (existingGroups.has(id)) {
                safeApply({ op: 'group.update', id, patch: { label: st.label } });
              }
            } else if (st.kind === 'node.remove') {
              const id = `n-${st.idx}`;
              if (existingNodes.has(id)) {
                existingNodes.delete(id);
                safeApply({ op: 'node.remove', id });
              }
            } else if (st.kind === 'edge.remove') {
              const id = `e-${st.idx}`;
              if (existingEdges.has(id)) {
                existingEdges.delete(id);
                safeApply({ op: 'edge.remove', id });
              }
            }
          }
        });

        engine.invert(changeSet);
        const afterSnap = engine.snapshot();
        // Compare document state modulo meta.revision and node/edge/group array ordering
        const normalizeOrder = (d: TopoDocument): TopoDocument => ({
          ...d,
          meta: { ...d.meta, revision: 0 },
          graph: {
            ...d.graph,
            nodes: [...d.graph.nodes].sort((a, b) => a.id.localeCompare(b.id)),
            edges: [...d.graph.edges].sort((a, b) => a.id.localeCompare(b.id)),
          },
          groups: [...d.groups].sort((a, b) => a.id.localeCompare(b.id)),
        });

        const normBefore = serializeDocumentCanonical(normalizeOrder(baseDoc));
        const normAfter = serializeDocumentCanonical(normalizeOrder(afterSnap));
        expect(normAfter).toBe(normBefore);
        expect(beforeCanonical.length).toBeGreaterThan(0);
      }),
      { numRuns: 50 }
    );
  });

  it('computeAlignedPositions is idempotent for all 6 AlignType values', () => {
    const itemArb = fc.record({
      x: fc.integer({ min: -1000, max: 1000 }),
      y: fc.integer({ min: -1000, max: 1000 }),
      width: fc.integer({ min: 10, max: 200 }),
      height: fc.integer({ min: 10, max: 200 }),
    });
    const alignTypeArb = fc.constantFrom<AlignType>('left', 'right', 'top', 'bottom', 'center-x', 'center-y');

    fc.assert(
      fc.property(fc.array(itemArb, { minLength: 0, maxLength: 12 }), alignTypeArb, (rawItems, alignType) => {
        const items: AlignableItem[] = rawItems.map((it, idx) => ({ id: `n-${idx}`, ...it }));
        const firstPass = computeAlignedPositions(items, alignType);
        const patchMap = new Map(firstPass.map((p) => [p.id, p.value]));
        const aligned: AlignableItem[] = items.map((it) => {
          const next = patchMap.get(it.id);
          return next ? { ...it, x: next[0], y: next[1] } : it;
        });
        expect(computeAlignedPositions(aligned, alignType)).toEqual([]);
      }),
      { numRuns: 60 }
    );
  });

  it('computeDistributedPositions preserves order and enforces equal net gap for >= 3 items', () => {
    const itemArb = fc.record({
      x: fc.integer({ min: -500, max: 500 }),
      y: fc.integer({ min: -500, max: 500 }),
      width: fc.integer({ min: 10, max: 120 }),
      height: fc.integer({ min: 10, max: 120 }),
    });
    const axisArb = fc.constantFrom<'horizontal' | 'vertical'>('horizontal', 'vertical');

    fc.assert(
      fc.property(
        fc.array(itemArb, { minLength: 3, maxLength: 10 }),
        axisArb,
        fc.option(fc.integer({ min: -20, max: 80 }), { nil: undefined }),
        (rawItems, axis, gap) => {
          const items: AlignableItem[] = rawItems.map((it, idx) => ({ id: `i-${idx}`, ...it }));
          const sortedBefore = [...items].sort((a, b) => {
            const p = axis === 'horizontal' ? a.x - b.x : a.y - b.y;
            if (Math.abs(p) > 1e-6) return p;
            return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
          });

          const updates = computeDistributedPositions(items, axis, gap);
          const patch = new Map(updates.map((u) => [u.id, u.value]));
          const after = sortedBefore.map((it) => {
            const v = patch.get(it.id);
            return v ? { ...it, x: v[0], y: v[1] } : it;
          });

          const gaps: number[] = [];
          for (let i = 0; i < after.length - 1; i++) {
            const a = after[i]!;
            const b = after[i + 1]!;
            const g =
              axis === 'horizontal'
                ? b.x - b.width / 2 - (a.x + a.width / 2)
                : b.y - b.height / 2 - (a.y + a.height / 2);
            gaps.push(g);
          }

          for (let i = 1; i < gaps.length; i++) {
            expect(gaps[i]!).toBeCloseTo(gaps[0]!, 4);
          }
          if (gap !== undefined) {
            expect(gaps[0]!).toBeCloseTo(gap, 4);
          }
        }
      ),
      { numRuns: 60 }
    );
  });

  it('projectVisibleGraph ensures no visible edge dangles and no visible node/group is hidden', () => {
    fc.assert(
      fc.property(
        fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }), // group visible flags
        fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }), // group collapsed flags
        fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }), // node visible flags
        fc.array(fc.tuple(fc.integer({ min: 0, max: 5 }), fc.integer({ min: 0, max: 5 })), {
          minLength: 1,
          maxLength: 10,
        }),
        (gVis, gCol, nVis, edgePairs) => {
          const groups: GroupRecord[] = [
            makeGroup('g-0', null, gVis[0]),
            makeGroup('g-1', 'g-0', gVis[1]),
            makeGroup('g-2', null, gVis[2]),
            makeGroup('g-3', 'g-2', gVis[3]),
          ];
          const nodes = nVis.map((vis, idx) => ({
            id: `n-${idx}`,
            type: 'card',
            groupId: idx < 4 ? `g-${idx}` : null,
            visible: vis,
            attrs: {},
          }));
          const edges = edgePairs.map(([s, t], idx) => ({
            id: `e-${idx}`,
            type: idx % 2 === 0 ? 'link' : 'ctrl',
            source: `n-${s}`,
            target: `n-${t}`,
            directed: true,
            attrs: {},
          }));
          const doc = createMinimalDocument({
            groups,
            graph: { attrsPolicy: 'collab', nodes, edges },
          });

          const collapsed = new Set<string>();
          gCol.forEach((c, i) => {
            if (c) collapsed.add(`g-${i}`);
          });

          const proj = projectVisibleGraph(doc, collapsed);

          // Every visible node must not be hidden
          for (const nid of proj.visibleNodes) {
            expect(proj.hiddenNodes.has(nid)).toBe(false);
          }

          // Every expanded group fragment must not be hidden
          for (const frag of proj.groupFragments) {
            expect(proj.hiddenGroups.has(frag.groupId)).toBe(false);
          }

          // Every visible edge endpoint must be a visible node or non-hidden collapsed group
          const validReps = new Set<string>(proj.visibleNodes);
          for (const gid of collapsed) {
            if (!proj.hiddenGroups.has(gid)) validReps.add(gid);
          }
          for (const ve of proj.visibleEdges) {
            expect(validReps.has(ve.source)).toBe(true);
            expect(validReps.has(ve.target)).toBe(true);
          }
        }
      ),
      { numRuns: 60 }
    );
  });

  it('serializeDocumentCanonical & diffDocuments are invariant to object key insertion order', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10000 }),
        fc.integer({ min: 1, max: 10000 }),
        fc.dictionary(fc.string({ minLength: 1, maxLength: 6 }), fc.oneof(fc.integer(), fc.string(), fc.boolean())),
        (seedA, seedB, extraAttrs) => {
          const doc = createMinimalDocument({
            graph: {
              attrsPolicy: 'collab',
              nodes: [{ id: 'n-1', type: 'card', groupId: null, attrs: extraAttrs }],
              edges: [],
            },
          });
          const shuffledA = shuffleKeysDeep(doc, seedA) as TopoDocument;
          const shuffledB = shuffleKeysDeep(doc, seedB) as TopoDocument;

          expect(serializeDocumentCanonical(shuffledA)).toBe(serializeDocumentCanonical(shuffledB));
          expect(diffDocuments(shuffledA, shuffledB).summary.totalChanges).toBe(0);
        }
      ),
      { numRuns: 40 }
    );
  });
});
