import { describe, expect, it } from 'vitest';
import { createTopoEngine, projectVisibleGraph, VIEW_KEY_NONE, type GroupRecord } from '@nova-cbb/topo-core';
import { createMinimalDocument } from '@nova-cbb/topo-testing';

function makeGroup(id: string, parentId: string | null, label: string): GroupRecord {
  return {
    id,
    parentId,
    label,
    type: 'default-group',
    attrs: {},
    expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
    aggregateEdges: 'merge-by-type',
    emptyPolicy: 'keep',
  };
}

function buildFixture() {
  const doc = createMinimalDocument({
    activeView: VIEW_KEY_NONE,
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n1', type: 'default', label: 'N1', groupId: 'g-child', attrs: {} },
        { id: 'n2', type: 'default', label: 'N2', groupId: 'g-child', attrs: {} },
        { id: 'n3', type: 'default', label: 'N3', groupId: null, attrs: {} },
      ],
      edges: [
        { id: 'e1', type: 'default', source: 'n1', target: 'n2', directed: true, attrs: {} },
        { id: 'e2', type: 'default', source: 'n2', target: 'n3', directed: true, attrs: {} },
        { id: 'e3', type: 'default', source: 'n1', target: 'n3', directed: true, attrs: {} },
      ],
    },
    groups: [
      makeGroup('g-parent', null, 'Parent'),
      makeGroup('g-child', 'g-parent', 'Child'),
      makeGroup('g-sibling', null, 'Sibling'),
    ],
  });
  doc.views[VIEW_KEY_NONE]!.positions = { n1: [100, 100], n2: [260, 100], n3: [500, 100] };
  return doc;
}

describe('element.setZOrder & nested group padding', () => {
  it('reorders nodes with front/back/forward/backward and supports undo/redo', () => {
    const engine = createTopoEngine();
    engine.load(buildFixture());

    // Bring n1 to front -> zIndex(n1) > zIndex(n2) & zIndex(n3)
    engine.execute('element.setZOrder', { ids: ['n1'], action: 'front' });
    const z1 = engine.state.getNode('n1')!.zIndex ?? 0;
    const z2 = engine.state.getNode('n2')!.zIndex ?? 0;
    const z3 = engine.state.getNode('n3')!.zIndex ?? 0;
    expect(z1).toBeGreaterThan(z2);
    expect(z1).toBeGreaterThan(z3);

    // Move n1 backward by 1 step -> below n3
    engine.execute('element.setZOrder', { ids: ['n1'], action: 'backward' });
    const z1AfterBack = engine.state.getNode('n1')!.zIndex ?? 0;
    const z3AfterBack = engine.state.getNode('n3')!.zIndex ?? 0;
    expect(z1AfterBack).toBeLessThan(z3AfterBack);

    // Send n3 to back -> smallest zIndex
    engine.execute('element.setZOrder', { ids: ['n3'], action: 'back' });
    expect(engine.state.getNode('n3')!.zIndex!).toBeLessThan(engine.state.getNode('n1')!.zIndex!);
    expect(engine.state.getNode('n3')!.zIndex!).toBeLessThan(engine.state.getNode('n2')!.zIndex!);

    // Move n3 forward by 1 step
    engine.execute('element.setZOrder', { ids: ['n3'], action: 'forward' });
    expect(engine.state.getNode('n3')!.zIndex!).toBeGreaterThan(engine.state.getNode('n2')!.zIndex!);

    // Undo restores previous order
    engine.history.undo();
    expect(engine.state.getNode('n3')!.zIndex!).toBeLessThan(engine.state.getNode('n2')!.zIndex!);
  });

  it('reorders edges and sibling groups independently', () => {
    const engine = createTopoEngine();
    engine.load(buildFixture());

    engine.execute('element.setZOrder', { ids: ['e1'], action: 'front' });
    expect(engine.state.getEdge('e1')!.zIndex!).toBeGreaterThan(engine.state.getEdge('e3')!.zIndex!);

    engine.execute('element.setZOrder', { ids: ['g-parent'], action: 'front' });
    expect(engine.state.getGroup('g-parent')!.zIndex!).toBeGreaterThan(
      engine.state.getGroup('g-sibling')!.zIndex!
    );
  });

  it('gives nested parent group progressive top padding so parent and child headers do not overlap', () => {
    const engine = createTopoEngine();
    engine.load(buildFixture());
    const vis = projectVisibleGraph(engine.getDocument(), new Set());
    const parentFrag = vis.groupFragments.find(f => f.groupId === 'g-parent');
    const childFrag = vis.groupFragments.find(f => f.groupId === 'g-child');
    expect(parentFrag).toBeDefined();
    expect(childFrag).toBeDefined();
    // Parent top edge must leave room (>= 24px) above child's top edge for the parent header bar
    expect(childFrag!.frame.y - parentFrag!.frame.y).toBeGreaterThanOrEqual(24);
    expect(childFrag!.frame.x - parentFrag!.frame.x).toBeGreaterThanOrEqual(12);
  });
});
