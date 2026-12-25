import { describe, expect, it, vi } from 'vitest';
import { applyBindingTransform, createTopoEngine, evaluateFilterExpr, VIEW_KEY_NONE } from '../index';

describe('core regression tests', () => {
  it('readonly history.undo() and redo() throw E_COMMAND_VETOED', () => {
    const engine = createTopoEngine({ id: 'eng-ro-hist' });
    const errors: string[] = [];
    engine.events.on('error', (ev) => errors.push(ev.code));

    engine.transaction('add-n1', (apply) => {
      apply({ op: 'node.add', node: { id: 'n1', type: 'card', groupId: null, attrs: {} } });
    });
    engine.setReadonly(true);
    expect(() => engine.history.undo()).toThrow();
    expect(engine.state.getNode('n1')).toBeDefined();

    engine.setReadonly(false);
    expect(engine.history.undo()).not.toBeNull();
    expect(engine.state.getNode('n1')).toBeUndefined();

    engine.setReadonly(true);
    expect(() => engine.history.redo()).toThrow();
    expect(engine.state.getNode('n1')).toBeUndefined();
    expect(errors).toEqual(['E_COMMAND_VETOED', 'E_COMMAND_VETOED']);
  });

  it('group.dissolve({ keepChildren: false }) recursively removes nested child groups, nodes, and edges', () => {
    const engine = createTopoEngine({ id: 'eng-dissolve' });
    engine.transaction('seed', (apply) => {
      apply({
        op: 'group.add',
        group: {
          id: 'g-parent',
          parentId: null,
          type: 'default-group',
          attrs: {},
          expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
          aggregateEdges: 'merge-by-type',
          emptyPolicy: 'keep',
        },
      });
      apply({
        op: 'group.add',
        group: {
          id: 'g-child',
          parentId: 'g-parent',
          type: 'default-group',
          attrs: {},
          expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
          aggregateEdges: 'merge-by-type',
          emptyPolicy: 'keep',
        },
      });
      apply({ op: 'node.add', node: { id: 'n-parent', type: 'card', groupId: 'g-parent', attrs: {} } });
      apply({ op: 'node.add', node: { id: 'n-child', type: 'card', groupId: 'g-child', attrs: {} } });
      apply({ op: 'node.add', node: { id: 'n-out', type: 'card', groupId: null, attrs: {} } });
      apply({
        op: 'edge.add',
        edge: { id: 'e1', type: 'link', source: 'n-child', target: 'n-out', directed: true, attrs: {} },
      });
      apply({
        op: 'edge.add',
        edge: { id: 'e2', type: 'link', source: 'g-child', target: 'n-out', directed: true, attrs: {} },
      });
      apply({ op: 'position.set', view: VIEW_KEY_NONE, id: 'n-child', value: [10, 10] });
    });

    engine.execute('group.dissolve', { groupId: 'g-parent', keepChildren: false });

    expect(engine.state.getGroup('g-parent')).toBeUndefined();
    expect(engine.state.getGroup('g-child')).toBeUndefined();
    expect(engine.state.getNode('n-parent')).toBeUndefined();
    expect(engine.state.getNode('n-child')).toBeUndefined();
    expect(engine.state.getNode('n-out')).toBeDefined();
    expect(engine.state.getEdge('e1')).toBeUndefined();
    expect(engine.state.getEdge('e2')).toBeUndefined();
  });

  it('FilterExpr inGroup respects deep: false', () => {
    const target = { id: 'n1', type: 'router', attrs: {} };
    const ctx = {
      kind: 'node' as const,
      groupId: 'g-child',
      groupAncestors: new Set(['g-child', 'g-parent']),
    };
    expect(evaluateFilterExpr({ op: 'inGroup', groupIds: ['g-parent'], deep: true }, target, ctx)).toBe(true);
    expect(evaluateFilterExpr({ op: 'inGroup', groupIds: ['g-parent'], deep: false }, target, ctx)).toBe(false);
    expect(evaluateFilterExpr({ op: 'inGroup', groupIds: ['g-child'], deep: false }, target, ctx)).toBe(true);
  });

  it('binding-operators does not coerce null, empty string, or boolean to 0/1', () => {
    const target = { id: 'n1', type: 'router', attrs: {} };
    const numSpec = { op: 'number-format' as const, unit: 'count' as const };
    const rangeSpec = { op: 'range-map' as const, breaks: [10, 20], values: ['low', 'mid', 'high'] };

    for (const invalid of [null, '', '   ', false, true] as const) {
      expect(applyBindingTransform(invalid, numSpec, target)).toBeUndefined();
      expect(applyBindingTransform(invalid, rangeSpec, target)).toBeUndefined();
    }
    expect(applyBindingTransform(0, numSpec, target)).toBe('0');
    expect(applyBindingTransform(' 15 ', rangeSpec, target)).toBe('mid');
  });

  it('plugin unload runs disposers and clears plugin entry even if teardown throws', () => {
    const engine = createTopoEngine({ id: 'eng-plugin-unload' });
    const cleanup = vi.fn();
    engine.plugins.loadAll([
      {
        name: 'faulty-plugin',
        version: '1.0.0',
        setup(ctx) {
          ctx.onDispose(cleanup);
          return { ok: true };
        },
        teardown() {
          throw new Error('boom');
        },
      },
    ]);
    expect(() => engine.plugins.unload('faulty-plugin')).toThrow('boom');
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(engine.plugins.getApi('faulty-plugin')).toBeUndefined();
  });

  it('liveMetrics entries are pruned when nodes or edges are removed', () => {
    const engine = createTopoEngine({ id: 'eng-live-prune' });
    engine.transaction('seed', (apply) => {
      apply({ op: 'node.add', node: { id: 'n1', type: 'card', groupId: null, attrs: {} } });
      apply({ op: 'node.add', node: { id: 'n2', type: 'card', groupId: null, attrs: {} } });
      apply({
        op: 'edge.add',
        edge: { id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} },
      });
    });
    engine.liveMetrics.setNode('n1', { cpu: 80 });
    engine.liveMetrics.setNode('n2', { cpu: 40 });
    engine.liveMetrics.setEdge('e1', { util: 0.7 });

    engine.transaction('remove', (apply) => {
      apply({ op: 'edge.remove', id: 'e1' });
      apply({ op: 'node.remove', id: 'n1' });
    });

    expect(engine.liveMetrics.getNode('n1')).toBeUndefined();
    expect(engine.liveMetrics.getEdge('e1')).toBeUndefined();
    expect(engine.liveMetrics.getNode('n2')).toEqual({ cpu: 40 });
  });
});
