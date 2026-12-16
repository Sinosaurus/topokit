import { describe, expect, it, vi } from 'vitest';
import {
  createTopoEngine,
  EventBus,
  VIEW_KEY_NONE,
  type TopoDocument,
} from '../index';
import { createEmptyDocument, deepMergeAttrs } from '../engine-defaults';

function makeDoc(): TopoDocument {
  const doc = createEmptyDocument();
  doc.graph.nodes = [
    { id: 'n1', type: 'router', label: 'R1', groupId: null, attrs: { status: 'normal' } },
    { id: 'n2', type: 'switch', label: 'S1', groupId: null, attrs: { status: 'warning' } },
    { id: 'n3', type: 'server', label: 'Srv1', groupId: 'g1', attrs: {} },
  ];
  doc.graph.edges = [
    { id: 'e1', type: 'fiber', source: 'n1', target: 'n2', directed: true, attrs: {} },
  ];
  doc.groups = [
    {
      id: 'g1',
      type: 'zone-group',
      label: 'G1',
      parentId: null,
      attrs: {},
      expandPolicy: { mode: 'auto', collapsePx: 24, expandPx: 48, manualStickiness: 'session' },
      aggregateEdges: 'none',
      emptyPolicy: 'keep',
    },
    {
      id: 'g2',
      type: 'zone-group',
      label: 'G2',
      parentId: null,
      attrs: {},
      expandPolicy: { mode: 'auto', collapsePx: 24, expandPx: 48, manualStickiness: 'session' },
      aggregateEdges: 'none',
      emptyPolicy: 'keep',
    },
  ];
  const view = doc.views[VIEW_KEY_NONE]!;
  view.positions = { n1: [0, 0], n2: [200, 0], n3: [100, 120] };
  view.groupFrames = {
    g1: { manualSize: { width: 180, height: 120 }, locked: false },
    g2: { manualSize: { width: 180, height: 120 }, locked: false },
  };
  view.groupUi = {
    g1: { state: 'expanded' },
    g2: { state: 'expanded' },
  };
  doc.styles.classes = [
    {
      id: 'highlight',
      name: 'Highlight',
      appliesTo: ['node'],
      props: { stroke: { literal: '#ff5500' }, strokeWidth: { literal: 3 } },
    },
  ];
  return doc;
}

describe('Engine Commands, APIs, EventBus & deepMergeAttrs', () => {
  it('executes node.setPosition, node.pin, edge.setRoute, edge.reconnect', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());

    engine.execute('node.setPosition', { positions: [{ id: 'n1', value: [50, 60] }] });
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([50, 60]);

    engine.execute('node.pin', { ids: ['n1'], pin: { kind: 'hard', source: 'user' } });
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.pinned.n1?.kind).toBe('hard');

    engine.execute('edge.setRoute', {
      edgeId: 'e1',
      route: { mode: 'manual-bends', bends: [{ t: 0.5, n: 20, smooth: true }] },
    });
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.edgeRoutes?.e1?.mode).toBe('manual-bends');

    engine.execute('edge.reconnect', { edgeId: 'e1', end: 'target', nodeId: 'n3' });
    expect(engine.state.getEdge('e1')?.target).toBe('n3');

    engine.history.undo();
    expect(engine.state.getEdge('e1')?.target).toBe('n2');
  });

  it('executes group.addMembers, group.removeMembers, group.reparent, group.toggle, group.dissolve', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());

    engine.execute('group.addMembers', { groupId: 'g1', members: ['n2'] });
    expect(engine.state.getNode('n2')?.groupId).toBe('g1');

    engine.execute('group.removeMembers', { groupId: 'g1', members: ['n2'] });
    expect(engine.state.getNode('n2')?.groupId).toBeNull();

    engine.execute('group.reparent', { groupId: 'g1', parentId: 'g2' });
    expect(engine.state.getGroup('g1')?.parentId).toBe('g2');

    engine.execute('group.toggle', { groupId: 'g2', state: 'collapsed' });
    expect(engine.groups.getCollapsedIds().has('g2')).toBe(true);

    engine.execute('group.toggle', { groupId: 'g2', state: 'expanded' });
    expect(engine.groups.getCollapsedIds().has('g2')).toBe(false);

    engine.execute('group.dissolve', { groupId: 'g1', keepChildren: true });
    expect(engine.state.getGroup('g1')).toBeUndefined();
    expect(engine.state.getNode('n3')?.groupId).toBe('g2');
  });

  it('executes style.setOverride, style.assignClass, zone.setFrame, filter.set, theme.set', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());

    engine.execute('style.setOverride', {
      ids: ['n1'],
      props: { fill: { literal: '#112233' } },
      merge: true,
    });
    expect(engine.getDocument().styles.overrides.n1?.fill).toEqual({ literal: '#112233' });

    engine.execute('style.assignClass', {
      ids: ['n1'],
      classId: 'highlight',
      mode: 'add',
    });
    expect(engine.getDocument().styles.classAssignments.n1).toContain('highlight');

    engine.execute('style.assignClass', {
      ids: ['n1'],
      classId: 'highlight',
      mode: 'remove',
    });
    expect(engine.getDocument().styles.classAssignments.n1 ?? []).not.toContain('highlight');

    engine.execute('zone.setFrame', {
      zoneKey: 'prod',
      frame: { x: 0, y: 0, width: 300, height: 200 },
      locked: true,
    });
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.zoneFrames?.prod?.locked).toBe(true);

    engine.execute('filter.set', {
      clauses: [{ id: 'c1', label: 'Normal', enabled: true, expr: { op: 'eq', path: 'attrs.status', value: 'normal' } }],
      mode: 'dim',
      edgePolicy: 'hide-if-any-end-hidden',
      keepNeighbors: 0,
    });
    expect(engine.getDocument().filters?.mode).toBe('dim');

    engine.execute('theme.set', { themeId: 'light' });
    expect(engine.getDocument().theme.themeId).toBe('light');
  });

  it('supports selection, viewport, readonly, theme register/apply, groups.syncZoomCollapse, and dispose', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());

    engine.selection.set(['n1', 'n2']);
    expect(engine.selection.getIds()).toEqual(['n1', 'n2']);
    engine.selection.clear();
    expect(engine.selection.getIds()).toEqual([]);

    engine.viewport.setState({ x: 10, y: 20, zoom: 1.5 });
    expect(engine.viewport.getState()).toMatchObject({ x: 10, y: 20, zoom: 1.5 });

    engine.groups.syncZoomCollapse(0.2, new Map([['g1', 10]]));
    expect(['expanded', 'collapsed', 'zoom-collapsed', 'manual-collapsed']).toContain(
      engine.groups.getPhase('g1').phase
    );

    engine.setReadonly(true);
    expect(engine.isReadonly()).toBe(true);
    expect(() => engine.execute('node.move', { ids: ['n1'], delta: { x: 10, y: 10 } })).toThrow(/E_COMMAND_VETOED/);
    engine.setReadonly(false);

    engine.theme.register({
      id: 'custom-slate',
      name: 'Slate',
      colorScheme: 'dark',
      primitives: { bg: '#101418', fg: '#f0f4f8' },
      semantic: { 'color.canvas.bg': { ref: 'bg' }, 'color.text.primary': { ref: 'fg' } },
    });
    const applied = engine.theme.apply('custom-slate');
    expect(applied.id).toBe('custom-slate');
    expect(engine.theme.getCurrent().id).toBe('custom-slate');

    engine.dispose();
  });

  it('EventBus supports on, dispose, and emit', () => {
    const bus = new EventBus<{ ping: { n: number } }>();
    const onFn = vi.fn();

    const d = bus.on('ping', onFn);
    bus.emit('ping', { n: 1 });
    bus.emit('ping', { n: 2 });
    expect(onFn).toHaveBeenCalledTimes(2);

    d.dispose();
    bus.emit('ping', { n: 3 });
    expect(onFn).toHaveBeenCalledTimes(2);
  });

  it('deepMergeAttrs recursively merges plain objects and replaces arrays/primitives', () => {
    const merged = deepMergeAttrs(
      { nested: { a: 1, b: 2 }, tags: ['old'], keep: true },
      { nested: { b: 20, c: 3 }, tags: ['new'] }
    );
    expect(merged).toEqual({
      nested: { a: 1, b: 20, c: 3 },
      tags: ['new'],
      keep: true,
    });
  });
});
