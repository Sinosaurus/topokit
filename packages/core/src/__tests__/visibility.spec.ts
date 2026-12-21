import { describe, expect, it } from 'vitest';
import { createTopoEngine, VIEW_KEY_NONE, type GroupRecord } from '@nova-cbb/topo-core';
import { createMinimalDocument } from '@nova-cbb/topo-testing';

function makeGroup(id: string, parentId: string | null, label: string): GroupRecord {
  return {
    id,
    parentId,
    label,
    type: 'default-group',
    attrs: {},
    expandPolicy: {
      mode: 'manual',
      expandPx: 480,
      collapsePx: 320,
      manualStickiness: 'ancestor-collapse',
    },
    aggregateEdges: 'merge-by-type',
    emptyPolicy: 'keep',
  };
}

function createFixtureDoc() {
  const doc = createMinimalDocument({
    activeView: VIEW_KEY_NONE,
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n1', type: 'server', label: 'Node 1', groupId: 'g-root', attrs: {} },
        { id: 'n2', type: 'server', label: 'Node 2', groupId: 'g-child', attrs: {} },
        { id: 'n3', type: 'server', label: 'Node 3', groupId: null, attrs: {} },
      ],
      edges: [
        { id: 'e12', source: 'n1', target: 'n2', type: 'link', directed: true, attrs: {} },
        { id: 'e23', source: 'n2', target: 'n3', type: 'link', directed: true, attrs: {} },
        { id: 'e13', source: 'n1', target: 'n3', type: 'link', directed: true, attrs: {} },
      ],
    },
    groups: [makeGroup('g-root', null, '根分组'), makeGroup('g-child', 'g-root', '子分组')],
  });
  doc.views[VIEW_KEY_NONE]!.positions = {
    n1: [0, 0],
    n2: [150, 0],
    n3: [300, 0],
  };
  return doc;
}

describe('node and group visibility control', () => {
  it('hides and shows individual nodes and filters incident edges', () => {
    const engine = createTopoEngine();
    engine.load(createFixtureDoc());

    expect(engine.visibility.isNodeVisible('n1')).toBe(true);
    expect(engine.visibility.getHiddenIds()).toEqual({ nodes: [], groups: [] });

    engine.visibility.hide(['n1']);
    expect(engine.visibility.isNodeVisible('n1')).toBe(false);
    expect(engine.visibility.isNodeVisible('n2')).toBe(true);
    expect(engine.visibility.getHiddenIds()).toEqual({ nodes: ['n1'], groups: [] });

    const proj = engine.getVisibleProjection();
    expect(proj.hiddenNodes.has('n1')).toBe(true);
    expect(proj.visibleNodes.has('n1')).toBe(false);
    expect(proj.visibleNodes.has('n2')).toBe(true);
    expect(proj.visibleNodes.has('n3')).toBe(true);
    // Only e23 remains visible
    expect(proj.visibleEdges.map(e => e.id)).toEqual(['e23']);

    engine.visibility.show(['n1']);
    expect(engine.visibility.isNodeVisible('n1')).toBe(true);
    expect(engine.state.getNode('n1')?.visible).toBeUndefined();
    expect(engine.getVisibleProjection().visibleEdges).toHaveLength(3);
  });

  it('hides group along with nested child groups, descendant nodes, and edges', () => {
    const engine = createTopoEngine();
    engine.load(createFixtureDoc());

    engine.visibility.hide(['g-root']);
    expect(engine.visibility.isGroupVisible('g-root')).toBe(false);
    expect(engine.visibility.isGroupVisible('g-child')).toBe(false);
    expect(engine.visibility.isNodeVisible('n1')).toBe(false);
    expect(engine.visibility.isNodeVisible('n2')).toBe(false);
    expect(engine.visibility.isNodeVisible('n3')).toBe(true);

    const proj = engine.getVisibleProjection();
    expect(proj.hiddenGroups.has('g-root')).toBe(true);
    expect(proj.hiddenGroups.has('g-child')).toBe(true);
    expect(proj.hiddenNodes.has('n1')).toBe(true);
    expect(proj.hiddenNodes.has('n2')).toBe(true);
    expect(proj.groupFragments).toHaveLength(0);
    expect(Array.from(proj.visibleNodes)).toEqual(['n3']);
    expect(proj.visibleEdges).toHaveLength(0);

    // Explicitly hidden list only contains g-root
    expect(engine.visibility.getHiddenIds()).toEqual({ nodes: [], groups: ['g-root'] });

    engine.visibility.showAll();
    expect(engine.visibility.isGroupVisible('g-root')).toBe(true);
    expect(engine.visibility.isGroupVisible('g-child')).toBe(true);
    expect(engine.visibility.isNodeVisible('n2')).toBe(true);
    expect(engine.getVisibleProjection().groupFragments).toHaveLength(2);
  });

  it('excludes hidden collapsed groups and their aggregated edges', () => {
    const engine = createTopoEngine();
    engine.load(createFixtureDoc());
    engine.execute('group.toggle', { groupId: 'g-root', state: 'collapsed' });

    const beforeHide = engine.getVisibleProjection();
    expect(beforeHide.hiddenGroups.has('g-root')).toBe(false);
    expect(beforeHide.visibleEdges).toHaveLength(1);
    expect(beforeHide.visibleEdges[0]?.source).toBe('g-root');
    expect(beforeHide.visibleEdges[0]?.target).toBe('n3');

    engine.visibility.hide(['g-root']);
    const afterHide = engine.getVisibleProjection();
    expect(afterHide.hiddenGroups.has('g-root')).toBe(true);
    expect(afterHide.hiddenNodes.has('n1')).toBe(true);
    expect(afterHide.hiddenNodes.has('n2')).toBe(true);
    expect(Array.from(afterHide.visibleNodes)).toEqual(['n3']);
    expect(afterHide.visibleEdges).toHaveLength(0);
  });

  it('prunes hidden nodes and group descendants from selection and supports undo/redo', () => {
    const engine = createTopoEngine();
    engine.load(createFixtureDoc());
    engine.selection.set(['n1', 'n2', 'n3']);
    expect(engine.selection.getIds()).toEqual(['n1', 'n2', 'n3']);

    engine.visibility.hide(['g-root']);
    expect(engine.selection.getIds()).toEqual(['n3']);

    expect(engine.history.canUndo).toBe(true);
    engine.history.undo();
    expect(engine.visibility.isGroupVisible('g-root')).toBe(true);
    expect(engine.visibility.isNodeVisible('n1')).toBe(true);
    expect(engine.state.getGroup('g-root')?.visible).toBeUndefined();

    engine.history.redo();
    expect(engine.visibility.isGroupVisible('g-root')).toBe(false);
    expect(engine.visibility.isNodeVisible('n2')).toBe(false);
  });

  it('preserves explicit visible=false in graph.applyPatch', () => {
    const engine = createTopoEngine();
    engine.load(createFixtureDoc());
    engine.execute('graph.applyPatch', {
      upsertNodes: [
        { id: 'n4', type: 'server', label: 'Hidden Server', groupId: null, visible: false, attrs: {} },
      ],
      cascade: 'remove-edges',
      attrsMerge: 'shallow-merge',
    });

    expect(engine.visibility.isNodeVisible('n4')).toBe(false);
    expect(engine.getVisibleProjection().visibleNodes.has('n4')).toBe(false);

    engine.execute('element.setVisible', { ids: ['n4'], visible: true });
    expect(engine.visibility.isNodeVisible('n4')).toBe(true);
    expect(engine.getVisibleProjection().visibleNodes.has('n4')).toBe(true);
  });

  it('prunes hidden selection on raw transaction commit and redo, and excludes hidden nodes from zone projection', () => {
    const doc = createFixtureDoc();
    doc.graph.nodes[0]!.attrs = { tier: 'core' };
    doc.graph.nodes[1]!.attrs = { tier: 'core' };
    doc.graph.nodes[2]!.attrs = { tier: 'edge' };
    doc.zoneDimensions.push({
      id: 'byTier',
      label: 'By Tier',
      resolver: { resolver: 'attr-value', params: { path: 'attrs.tier' } },
      unmatched: 'other-zone',
      multiValue: 'first',
      arrangement: { kind: 'row' },
      innerLayout: { algorithm: 'grid' },
      padding: 20,
      gap: 32,
      growAnchor: 'top-left',
      emptyPolicy: 'remove',
      compactOnShrink: false,
    });
    doc.activeView = 'zone:byTier';
    doc.views['zone:byTier'] = { ...doc.views[VIEW_KEY_NONE]!, viewKey: 'zone:byTier' };

    const engine = createTopoEngine();
    engine.load(doc);
    expect(engine.zones.getProjection().zones.has('core')).toBe(true);

    engine.selection.set(['n1', 'n3']);
    // 通过底层 transaction 隐藏整个分组（不经过 visibility.hide 包装）
    engine.transaction('raw-hide-group', apply => {
      apply({ op: 'group.update', id: 'g-root', patch: { visible: false } });
    });
    expect(engine.selection.getIds()).toEqual(['n3']);
    // core 分区内所有节点都被隐藏且 emptyPolicy='remove'，core 分区自动移除
    expect(engine.zones.getProjection().zones.has('core')).toBe(false);
    expect(engine.zones.getProjection().zones.has('edge')).toBe(true);

    engine.history.undo();
    expect(engine.zones.getProjection().zones.has('core')).toBe(true);
    engine.selection.set(['n2', 'n3']);
    engine.history.redo();
    expect(engine.selection.getIds()).toEqual(['n3']);
  });
});
