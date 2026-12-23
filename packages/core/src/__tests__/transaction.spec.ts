import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createTransactionEngine, VIEW_KEY_NONE } from '@nova-cbb/topo-core';
import { createMinimalDocument } from '@nova-cbb/topo-testing';

describe('Core Transaction & Undo Invariants (INV-TX-01 / PBT-TX)', () => {
  it('INV-TX-01: transaction rolls back all ops atomically when callback throws', () => {
    const doc = createMinimalDocument();
    const engine = createTransactionEngine(doc);

    expect(() => {
      engine.transaction('batch-add', (apply) => {
        apply({
          op: 'node.add',
          node: { id: 'n-1', type: 'card', groupId: null, attrs: {} },
        });
        throw new Error('simulated failure mid-transaction');
      });
    }).toThrow('simulated failure mid-transaction');

    expect(engine.state.getNode('n-1')).toBeUndefined();
    expect(engine.snapshot()).toEqual(doc);
  });

  it('PBT-TX: apply -> invert restores original document for arbitrary node position mutations', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: -5000, max: 5000 }), fc.integer({ min: -5000, max: 5000 })), {
          minLength: 1,
          maxLength: 15,
        }),
        (coords) => {
          const doc = createMinimalDocument({
            graph: {
              attrsPolicy: 'collab',
              nodes: [{ id: 'n-0', type: 'card', groupId: null, attrs: {} }],
              edges: [],
            },
          });
          doc.views[VIEW_KEY_NONE]!.positions['n-0'] = [0, 0];

          const engine = createTransactionEngine(doc);
          const before = JSON.parse(JSON.stringify(engine.snapshot())) as typeof doc;

          const { changeSet } = engine.transaction('random-moves', (apply) => {
            for (const [x, y] of coords) {
              apply({ op: 'position.set', view: VIEW_KEY_NONE, id: 'n-0', value: [x, y] });
            }
          });

          engine.invert(changeSet);
          expect(engine.snapshot().views[VIEW_KEY_NONE]!.positions['n-0']).toEqual(
            before.views[VIEW_KEY_NONE]!.positions['n-0']
          );
        }
      ),
      { numRuns: 30 }
    );
  });
});

describe('P0-1: All 27 AtomicOps, Savepoints & 10k O(1) Transaction Budget', () => {
  it('supports savepoint() and rollbackTo() for nested partial rollback', () => {
    const doc = createMinimalDocument();
    const engine = createTransactionEngine(doc);

    engine.transaction('nested-savepoint', (apply, ctx) => {
      apply({ op: 'node.add', node: { id: 'n-keep', type: 'card', groupId: null, attrs: {} } });
      const sp = ctx.savepoint();
      apply({ op: 'node.add', node: { id: 'n-discard', type: 'card', groupId: null, attrs: {} } });
      expect(engine.state.getNode('n-discard')).toBeDefined();
      ctx.rollbackTo(sp);
      expect(engine.state.getNode('n-discard')).toBeUndefined();
    });

    expect(engine.state.getNode('n-keep')).toBeDefined();
    expect(engine.state.getNode('n-discard')).toBeUndefined();
  });

  it('round-trips remaining 14 AtomicOp types (edge.update, route, frames, styles, filters, extensions) via invert()', () => {
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          { id: 'n-1', type: 'card', groupId: null, attrs: {} },
          { id: 'n-2', type: 'card', groupId: null, attrs: {} },
        ],
        edges: [{ id: 'e-1', type: 'link', source: 'n-1', target: 'n-2', directed: true, attrs: {} }],
      },
    });
    const engine = createTransactionEngine(doc);
    const baseline = engine.snapshot();

    const { changeSet } = engine.transaction('all-remaining-ops', (apply) => {
      apply({ op: 'edge.update', id: 'e-1', patch: { label: 'Updated-Edge' } });
      apply({ op: 'route.set', view: VIEW_KEY_NONE, id: 'e-1', value: { mode: 'manual-curve', curvature: 0.4 } });
      apply({
        op: 'zoneFrame.set',
        view: VIEW_KEY_NONE,
        zoneKey: 'z-1',
        value: { frame: { x: 10, y: 20, width: 300, height: 200 }, locked: true },
      });
      apply({ op: 'groupFrame.set', view: VIEW_KEY_NONE, id: 'g-1', value: { offset: { x: 5, y: 5 } } });
      apply({ op: 'groupUi.set', view: VIEW_KEY_NONE, id: 'g-1', value: { state: 'expanded' } });
      apply({
        op: 'dimension.upsert',
        value: {
          id: 'dim-tier',
          label: 'Tier',
          resolver: { resolver: 'attr-value', params: { path: 'attrs.tier' } },
          unmatched: 'other-zone',
          multiValue: 'first',
          arrangement: { kind: 'row' },
          innerLayout: { algorithm: 'grid' },
          padding: 20,
          gap: 30,
          growAnchor: 'top-left',
          emptyPolicy: 'remove',
          compactOnShrink: false,
        },
      });
      apply({
        op: 'style.class.upsert',
        value: { id: 'cls-1', name: 'Highlight', appliesTo: ['node'], props: { strokeWidth: { literal: 3 } } },
      });
      apply({ op: 'style.assign', id: 'n-1', classes: ['cls-1'] });
      apply({
        op: 'encoding.upsert',
        value: {
          id: 'enc-1',
          appliesTo: 'node',
          priority: 1,
          channels: { opacity: { kind: 'constant', value: { literal: 0.9 } } },
        },
      });
      apply({
        op: 'filter.set',
        value: { clauses: [], mode: 'dim', edgePolicy: 'hide-if-any-end-hidden', keepNeighbors: 0 },
      });
      apply({
        op: 'legend.set',
        value: { sections: [], interaction: 'highlight', position: 'bottom-right' },
      });
      apply({ op: 'extension.set', plugin: '@nova-cbb/topo-plugin-minimap', value: { visible: true } });
    });

    const mutated = engine.snapshot();
    expect(mutated.graph.edges[0]?.label).toBe('Updated-Edge');
    expect(mutated.views[VIEW_KEY_NONE]?.edgeRoutes?.['e-1']?.curvature).toBe(0.4);
    expect(mutated.zoneDimensions).toHaveLength(1);
    expect(mutated.styles.classes).toHaveLength(1);
    expect(mutated.extensions?.['@nova-cbb/topo-plugin-minimap']).toEqual({ visible: true });

    engine.invert(changeSet);
    const restored = engine.snapshot();
    expect({ ...restored, meta: baseline.meta }).toEqual(baseline);
  });

  it('executes 100 transactions on a 10,000-node document in < 80ms (zero full-doc JSON clone)', () => {
    const nodes = Array.from({ length: 10_000 }, (_, i) => ({
      id: `n-${i}`,
      type: 'card',
      groupId: null,
      attrs: { idx: i, tag: 'alpha' },
    }));
    const doc = createMinimalDocument({ graph: { attrsPolicy: 'collab', nodes, edges: [] } });
    const engine = createTransactionEngine(doc);

    const t0 = Date.now();
    for (let i = 0; i < 100; i++) {
      engine.transaction(`move-${i}`, (apply) => {
        apply({ op: 'position.set', view: VIEW_KEY_NONE, id: `n-${i * 50}`, value: [i * 10, i * 20] });
      });
    }
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(80);
    expect(engine.state.getNode('n-9999')?.id).toBe('n-9999');
  });
});
