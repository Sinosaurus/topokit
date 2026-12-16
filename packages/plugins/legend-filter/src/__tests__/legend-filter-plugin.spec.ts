import { describe, expect, it } from 'vitest';
import { createTopoEngine, VIEW_KEY_NONE, type TopoDocument } from '@nova-cbb/topo-core';
import {
  compileNodeFilterClauses,
  createLegendFilterPlugin,
  evaluateTopologyFilter,
} from '../index';

function makeFilterDoc(): TopoDocument {
  const doc = createTopoEngine().getDocument();
  doc.graph.nodes = [
    { id: 'n1', type: 'router', label: 'Core-1', groupId: null, attrs: { status: 'normal', cpu: 20 } },
    { id: 'n2', type: 'switch', label: 'Agg-2', groupId: null, attrs: { status: 'warning', cpu: 85 } },
    { id: 'n3', type: 'server', label: 'Edge-3', groupId: null, attrs: { status: 'critical', cpu: 95 } },
  ];
  doc.graph.edges = [
    { id: 'e1', type: 'fiber', source: 'n1', target: 'n2', directed: true, attrs: {} },
    { id: 'e2', type: 'copper', source: 'n2', target: 'n3', directed: true, attrs: {} },
  ];
  doc.views[VIEW_KEY_NONE]!.positions = { n1: [0, 0], n2: [100, 0], n3: [200, 0] };
  return doc;
}

describe('Legend Filter Plugin & Clause Compilation', () => {
  it('registers legend.build command via createLegendFilterPlugin', () => {
    const engine = createTopoEngine({ plugins: [createLegendFilterPlugin()] });
    engine.load(makeFilterDoc());

    const items = engine.plugins.executeCommand('legend.build', {});
    expect(Array.isArray(items)).toBe(true);
    expect((items as unknown[]).length).toBeGreaterThan(0);
  });

  it('compiles all sync operators (eq, neq, contains, startsWith, lt, in, regex)', () => {
    const doc = makeFilterDoc();
    const { syncPredicate, regexClauses } = compileNodeFilterClauses([
      { path: 'type', op: 'neq', value: 'server' },
      { path: 'label', op: 'contains', value: 'core' },
      { path: 'label', op: 'startsWith', value: 'Core' },
      { path: 'attrs.cpu', op: 'lt', value: 50 },
      { path: 'attrs.status', op: 'in', value: ['normal', 'warning'] },
      { path: 'label', op: 'regex', value: '^Core-\\d+$' },
    ]);

    expect(syncPredicate(doc.graph.nodes[0]!)).toBe(true);
    expect(syncPredicate(doc.graph.nodes[1]!)).toBe(false);
    expect(regexClauses).toHaveLength(1);
  });

  it('evaluates keyword, disabledLegendKeys, and unmatchedBehavior: hide', () => {
    const doc = makeFilterDoc();
    const res = evaluateTopologyFilter(doc, {
      keyword: 'Core',
      disabledLegendKeys: new Set(['edge:type:copper']),
      unmatchedBehavior: 'hide',
    });

    expect(res.matchedNodes.has('n1')).toBe(true);
    expect(res.hiddenNodes.has('n2')).toBe(true);
    expect(res.hiddenEdges.has('e2')).toBe(true);
  });
});
