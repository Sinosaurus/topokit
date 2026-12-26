import { describe, expect, it, vi } from 'vitest';
import {
  CommandVetoError,
  createTopoEngine,
  DEFAULT_ALIGN_NODE_SIZE,
  PluginHost,
  TelemetryCollector,
  VIEW_KEY_NONE,
  type PerfWarningPayload,
  type TopoDocument,
  type TopoPluginDefinition,
} from '../index';
import { createEmptyDocument } from '../engine-defaults';

function makeBaseDoc(): TopoDocument {
  const doc = createEmptyDocument();
  doc.graph.nodes = [
    {
      id: 'n1',
      type: 'router',
      label: 'Router-1',
      groupId: null,
      zIndex: 1,
      attrs: { status: 'normal', nested: { a: 1, b: 2 } },
    },
    { id: 'n2', type: 'switch', label: 'Switch-1', groupId: null, zIndex: 2, attrs: { status: 'warning' } },
    { id: 'n3', type: 'server', label: 'Server-1', groupId: 'g1', zIndex: 3, attrs: { cpu: 42 } },
    { id: 'n4', type: 'server', label: 'Server-2', groupId: null, zIndex: 4, attrs: {} },
  ];
  doc.graph.edges = [
    {
      id: 'e1',
      type: 'fiber',
      source: 'n1',
      target: 'n2',
      directed: true,
      zIndex: 1,
      attrs: { bw: 10, meta: { p: 1 } },
    },
    { id: 'e2', type: 'fiber', source: 'n2', target: 'n3', directed: false, zIndex: 2, attrs: {} },
  ];
  doc.groups = [
    {
      id: 'g1',
      type: 'cluster',
      label: 'Cluster-1',
      parentId: null,
      zIndex: 1,
      attrs: {},
      expandPolicy: { mode: 'auto', collapsePx: 100, expandPx: 200, manualStickiness: 'session' },
      aggregateEdges: 'none',
      emptyPolicy: 'keep',
    },
    {
      id: 'g2',
      type: 'cluster',
      label: 'Cluster-2',
      parentId: null,
      zIndex: 2,
      attrs: {},
      expandPolicy: { mode: 'auto', collapsePx: 100, expandPx: 200, manualStickiness: 'persistent' },
      aggregateEdges: 'none',
      emptyPolicy: 'keep',
    },
  ];
  const view = doc.views[VIEW_KEY_NONE]!;
  view.positions = { n1: [100, 100], n2: [300, 100], n3: [500, 100], n4: [200, 300] };
  return doc;
}

describe('engine-commands exhaustive coverage', () => {
  describe('graph.applyPatch', () => {
    it('adds nodes and edges with ports, rotation, sourcePort, and targetPort', () => {
      const engine = createTopoEngine();
      const cs = engine.execute('graph.applyPatch', {
        attrsMerge: 'deep-merge',
        cascade: 'remove-edges',
        upsertNodes: [
          {
            id: 'a',
            type: 'router',
            label: 'A',
            groupId: null,
            rotation: 90,
            ports: [{ id: 'p1', label: 'eth0', side: 'right', offset: 0.5 }],
            attrs: { role: 'core' },
          },
          {
            id: 'b',
            type: 'switch',
            label: 'B',
            groupId: null,
            ports: [{ id: 'p2', label: 'eth1', side: 'left', offset: 0.5 }],
            attrs: {},
          },
        ],
        upsertEdges: [
          {
            id: 'ab',
            type: 'link',
            source: 'a',
            target: 'b',
            sourcePort: 'p1',
            targetPort: 'p2',
            directed: true,
            label: '10G',
            attrs: { active: true },
          },
        ],
      });

      expect(cs).not.toBeNull();
      expect(engine.state.getNode('a')?.rotation).toBe(90);
      expect(engine.state.getNode('a')?.ports).toEqual([{ id: 'p1', label: 'eth0', side: 'right', offset: 0.5 }]);
      expect(engine.state.getEdge('ab')?.sourcePort).toBe('p1');
      expect(engine.state.getEdge('ab')?.targetPort).toBe('p2');
    });

    it('deep-merges attrs by default and preserves omitted node fields on update', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());
      engine.execute('node.setPorts', {
        nodeId: 'n1',
        ports: [{ id: 'eth0', side: 'right', offset: 0.5 }],
      });
      engine.execute('node.rotate', { ids: ['n1'], rotation: 45 });

      engine.execute('graph.applyPatch', {
        attrsMerge: 'deep-merge',
        cascade: 'remove-edges',
        upsertNodes: [{ id: 'n1', type: 'core-router', groupId: null, attrs: { nested: { b: 99, c: 3 } } }],
      });

      const updated = engine.state.getNode('n1')!;
      expect(updated.type).toBe('core-router');
      expect(updated.label).toBe('Router-1');
      expect(updated.rotation).toBe(45);
      expect(updated.ports).toEqual([{ id: 'eth0', side: 'right', offset: 0.5 }]);
      expect(updated.attrs).toEqual({ status: 'normal', nested: { a: 1, b: 99, c: 3 } });
    });

    it('supports shallow-merge and replace modes for node and edge attrsMerge', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());

      engine.execute('graph.applyPatch', {
        attrsMerge: 'shallow-merge',
        cascade: 'remove-edges',
        upsertNodes: [{ id: 'n1', type: 'router', groupId: null, attrs: { nested: { c: 3 } } }],
        upsertEdges: [
          { id: 'e1', type: 'fiber', source: 'n1', target: 'n2', directed: true, attrs: { meta: { q: 2 } } },
        ],
      });
      expect(engine.state.getNode('n1')?.attrs).toEqual({ status: 'normal', nested: { c: 3 } });
      expect(engine.state.getEdge('e1')?.attrs).toEqual({ bw: 10, meta: { q: 2 } });

      engine.execute('graph.applyPatch', {
        attrsMerge: 'replace',
        cascade: 'remove-edges',
        upsertNodes: [{ id: 'n1', type: 'router', groupId: null, attrs: { only: true } }],
        upsertEdges: [{ id: 'e1', type: 'fiber', source: 'n1', target: 'n2', directed: false, attrs: { fresh: 1 } }],
      });
      expect(engine.state.getNode('n1')?.attrs).toEqual({ only: true });
      expect(engine.state.getEdge('e1')?.attrs).toEqual({ fresh: 1 });
      expect(engine.state.getEdge('e1')?.directed).toBe(false);
    });

    it('deletes dangling edges on node remove and rejects when cascade is reject', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());

      expect(() =>
        engine.execute('graph.applyPatch', { attrsMerge: 'deep-merge', removeNodes: ['n2'], cascade: 'reject' })
      ).toThrow('E_DANGLING_EDGE');
      expect(engine.state.getNode('n2')).toBeDefined();
      expect(engine.state.getEdge('e1')).toBeDefined();
      expect(engine.state.getEdge('e2')).toBeDefined();

      engine.execute('graph.applyPatch', {
        attrsMerge: 'deep-merge',
        cascade: 'remove-edges',
        removeNodes: ['n2'],
      });
      expect(engine.state.getNode('n2')).toBeUndefined();
      expect(engine.state.getEdge('e1')).toBeUndefined();
      expect(engine.state.getEdge('e2')).toBeUndefined();
    });

    it('returns null when patch produces zero atomic operations', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());
      expect(
        engine.execute('graph.applyPatch', {
          attrsMerge: 'deep-merge',
          cascade: 'remove-edges',
          removeEdges: ['missing-edge'],
        })
      ).toBeNull();
    });
  });

  describe('node.move', () => {
    it('moves without grid snap and auto-pins when autoPinOnDrag is enabled', () => {
      const engine = createTopoEngine({ now: () => 1700000000000 });
      engine.load(makeBaseDoc());

      engine.execute('node.move', { ids: ['n1'], delta: { x: 13, y: 27 } });

      const view = engine.getDocument().views[VIEW_KEY_NONE]!;
      expect(view.positions.n1).toEqual([113, 127]);
      expect(view.pinned.n1).toEqual({
        kind: 'hard',
        source: 'user',
        at: { wall: 1700000000000, logical: 0, clientId: 'local' },
      });
    });

    it('snaps coordinates to gridSize when snap is true', () => {
      const engine = createTopoEngine();
      const doc = makeBaseDoc();
      doc.views[VIEW_KEY_NONE]!.settings.gridSize = 25;
      engine.load(doc);

      engine.execute('node.move', { ids: ['n1'], delta: { x: 14, y: 12 }, snap: true });
      // (100+14)=114 -> round(114/25)*25 = 125; (100+12)=112 -> round(112/25)*25 = 100
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([125, 100]);
    });

    it('skips auto-pin when autoPinOnDrag is false or origin is layout', () => {
      const engine = createTopoEngine();
      const doc = makeBaseDoc();
      doc.views[VIEW_KEY_NONE]!.settings.autoPinOnDrag = false;
      engine.load(doc);

      engine.execute('node.move', { ids: ['n1'], delta: { x: 10, y: 0 } });
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.pinned.n1).toBeUndefined();

      const engineAuto = createTopoEngine();
      engineAuto.load(makeBaseDoc());
      engineAuto.execute('node.move', { ids: ['n1'], delta: { x: 10, y: 0 } }, { origin: 'layout' });
      expect(engineAuto.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([110, 100]);
      expect(engineAuto.getDocument().views[VIEW_KEY_NONE]!.pinned.n1).toBeUndefined();
    });
  });

  describe('node.setPosition and node.pin', () => {
    it('updates multiple nodes atomically and restores exact old coordinates on undo', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());

      engine.execute('node.setPosition', {
        positions: [
          { id: 'n1', value: [12, 34] },
          { id: 'n2', value: [56, 78] },
        ],
      });
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([12, 34]);
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n2).toEqual([56, 78]);

      engine.history.undo();
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([100, 100]);
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n2).toEqual([300, 100]);
    });

    it('applies hard pin, soft pin, and clears pin with null', () => {
      const engine = createTopoEngine({ now: () => 1234 });
      engine.load(makeBaseDoc());

      engine.execute('node.pin', { ids: ['n1'], pin: { kind: 'hard', source: 'user' } });
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.pinned.n1?.kind).toBe('hard');

      engine.execute('node.pin', { ids: ['n1'], pin: { kind: 'soft', source: 'layout' } });
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.pinned.n1).toEqual({
        kind: 'soft',
        source: 'layout',
        at: { wall: 1234, logical: 0, clientId: 'local' },
      });

      engine.execute('node.pin', { ids: ['n1'], pin: null });
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.pinned.n1).toBeUndefined();
    });
  });

  describe('node.setPorts', () => {
    it('adds, replaces, empties ports and cleans dangling sourcePort/targetPort including self-loops', () => {
      const engine = createTopoEngine();
      const doc = makeBaseDoc();
      doc.graph.edges.push({
        id: 'loop',
        type: 'fiber',
        source: 'n1',
        target: 'n1',
        sourcePort: 'p-old',
        targetPort: 'p-keep',
        directed: true,
        attrs: {},
      });
      doc.graph.edges[0]!.sourcePort = 'p-old';
      doc.graph.edges[0]!.targetPort = 'p-n2';
      engine.load(doc);

      engine.execute('node.setPorts', {
        nodeId: 'n1',
        ports: [
          { id: 'p-keep', side: 'top', offset: 0.5 },
          { id: 'p-new', side: 'bottom', offset: 0.5 },
        ],
      });
      expect(engine.state.getNode('n1')?.ports).toHaveLength(2);
      expect(engine.state.getEdge('e1')?.sourcePort).toBeUndefined();
      expect(engine.state.getEdge('e1')?.targetPort).toBe('p-n2');
      expect(engine.state.getEdge('loop')?.sourcePort).toBeUndefined();
      expect(engine.state.getEdge('loop')?.targetPort).toBe('p-keep');

      engine.execute('node.setPorts', { nodeId: 'n1', ports: [] });
      expect(engine.state.getNode('n1')?.ports).toEqual([]);
      expect(engine.state.getEdge('loop')?.targetPort).toBeUndefined();
    });

    it('rejects duplicate port IDs and unknown nodes', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());

      expect(() =>
        engine.execute('node.setPorts', {
          nodeId: 'n1',
          ports: [
            { id: 'dup', side: 'left', offset: 0.5 },
            { id: 'dup', side: 'right', offset: 0.5 },
          ],
        })
      ).toThrow('E_SEMANTIC');

      expect(() =>
        engine.execute('node.setPorts', {
          nodeId: 'nonexistent',
          ports: [],
        })
      ).toThrow('E_SEMANTIC');
    });
  });

  describe('node.rotate', () => {
    it('supports absolute, relative, negative normalization, and 360 wrapping to 0', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());

      engine.execute('node.rotate', { ids: ['n1'], rotation: 90 });
      expect(engine.state.getNode('n1')?.rotation).toBe(90);

      engine.execute('node.rotate', { ids: ['n1'], rotation: 45, relative: true });
      expect(engine.state.getNode('n1')?.rotation).toBe(135);

      engine.execute('node.rotate', { ids: ['n1'], rotation: -30 });
      expect(engine.state.getNode('n1')?.rotation).toBe(330);

      engine.execute('node.rotate', { ids: ['n1'], rotation: 30, relative: true });
      expect(engine.state.getNode('n1')?.rotation).toBe(0);
    });

    it('treats non-finite rotations and empty ids as no-ops without creating history entries', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());

      engine.execute('node.rotate', { ids: ['n1'], rotation: Number.NaN });
      engine.execute('node.rotate', { ids: ['n1'], rotation: Number.POSITIVE_INFINITY });
      engine.execute('node.rotate', { ids: [], rotation: 90 });

      expect(engine.history.canUndo).toBe(false);
      expect(engine.state.getNode('n1')?.rotation).toBeUndefined();
    });
  });

  describe('node.align and node.distribute', () => {
    it('no-ops with fewer than 2 nodes and falls back to DEFAULT_ALIGN_NODE_SIZE when sizes omitted', () => {
      const engine = createTopoEngine();
      const doc = makeBaseDoc();
      doc.views[VIEW_KEY_NONE]!.positions = { n1: [100, 100], n2: [240, 200], n3: [500, 400] };
      engine.load(doc);

      engine.execute('node.align', { ids: ['n1'], type: 'left' });
      engine.execute('node.distribute', { ids: ['n1'], axis: 'horizontal', gap: 20 });
      engine.execute('node.distribute', { ids: ['n1', 'n2'], axis: 'horizontal' });
      expect(engine.history.canUndo).toBe(false);

      // Default size is 140x56 (half 70x28). n1 left=30, n2 right=310, n3 right=570 -> centerX=300
      expect(DEFAULT_ALIGN_NODE_SIZE).toEqual({ width: 140, height: 56 });
      engine.execute('node.align', { ids: ['n1', 'n2', 'n3'], type: 'center-x' });
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([300, 100]);
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n2).toEqual([300, 200]);
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n3).toEqual([300, 400]);

      engine.history.undo();
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([100, 100]);
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n2).toEqual([240, 200]);
    });

    it('aligns using explicit sizes, distributes with explicit gap, and respects view override', () => {
      const engine = createTopoEngine();
      const doc = makeBaseDoc();
      doc.views['alt-view'] = {
        viewKey: 'alt-view',
        positions: { n1: [0, 0], n2: [100, 40], n3: [300, 80] },
        pinned: {},
        layoutSpec: doc.views[VIEW_KEY_NONE]!.layoutSpec,
        layoutSeed: 42,
        settings: { ...doc.views[VIEW_KEY_NONE]!.settings },
      };
      engine.load(doc);

      engine.execute('node.distribute', {
        ids: ['n1', 'n2', 'n3'],
        axis: 'horizontal',
        gap: 20,
        view: 'alt-view',
        sizes: {
          n1: { width: 40, height: 20 },
          n2: { width: 60, height: 20 },
          n3: { width: 40, height: 20 },
        },
      });
      // n1 fixed at 0 (right=20); gap=20 -> n2 left=40, center=70 (right=100); gap=20 -> n3 left=120, center=140
      expect(engine.getDocument().views['alt-view']!.positions.n1).toEqual([0, 0]);
      expect(engine.getDocument().views['alt-view']!.positions.n2).toEqual([70, 40]);
      expect(engine.getDocument().views['alt-view']!.positions.n3).toEqual([140, 80]);
      // Active view untouched
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions.n2).toEqual([300, 100]);

      engine.history.undo();
      expect(engine.getDocument().views['alt-view']!.positions.n2).toEqual([100, 40]);
    });
  });

  describe('group commands', () => {
    it('creates a group, attaches members, rejects cyclic addMembers, and removes members to parentId', () => {
      const engine = createTopoEngine({ now: () => 100 });
      engine.load(makeBaseDoc());

      const childGid = engine.execute('group.create', {
        label: 'SubGroup',
        parentId: 'g1',
        members: ['n4'],
      });
      expect(engine.state.getGroup(childGid)?.parentId).toBe('g1');
      expect(engine.state.getNode('n4')?.groupId).toBe(childGid);
      expect(engine.groups.getPhase(childGid)).toEqual({ phase: 'expanded', control: 'auto' });

      expect(() => engine.execute('group.addMembers', { groupId: childGid, members: ['g1'] })).toThrow('E_SEMANTIC');

      engine.execute('group.removeMembers', { groupId: childGid, members: ['n4'] });
      expect(engine.state.getNode('n4')?.groupId).toBe('g1');
    });

    it('reparents groups and rejects self or descendant cycles', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());

      engine.execute('group.reparent', { groupId: 'g2', parentId: 'g1' });
      expect(engine.state.getGroup('g2')?.parentId).toBe('g1');

      expect(() => engine.execute('group.reparent', { groupId: 'g2', parentId: 'g2' })).toThrow('E_SEMANTIC');
      expect(() => engine.execute('group.reparent', { groupId: 'g1', parentId: 'g2' })).toThrow('E_SEMANTIC');
    });

    it('dissolves group with keepChildren=true lifting children and removing group-endpoint edges', () => {
      const engine = createTopoEngine();
      const doc = makeBaseDoc();
      doc.groups[1]!.parentId = 'g1';
      doc.graph.edges.push({
        id: 'eg',
        type: 'link',
        source: 'g1',
        target: 'n1',
        directed: false,
        attrs: {},
      });
      engine.load(doc);

      engine.execute('group.dissolve', { groupId: 'g1', keepChildren: true });

      expect(engine.state.getGroup('g1')).toBeUndefined();
      expect(engine.state.getNode('n3')?.groupId).toBeNull();
      expect(engine.state.getGroup('g2')?.parentId).toBeNull();
      expect(engine.state.getEdge('eg')).toBeUndefined();
    });

    it('dissolves group with keepChildren=false recursively removing descendant groups, nodes, and edges', () => {
      const engine = createTopoEngine();
      const doc = makeBaseDoc();
      doc.groups[1]!.parentId = 'g1';
      doc.graph.nodes.push({ id: 'n5', type: 'server', label: 'Nested', groupId: 'g2', attrs: {} });
      doc.graph.edges.push(
        { id: 'e-nested', type: 'link', source: 'n5', target: 'n1', directed: false, attrs: {} },
        { id: 'e-grp', type: 'link', source: 'g2', target: 'n4', directed: false, attrs: {} }
      );
      engine.load(doc);

      engine.execute('group.dissolve', { groupId: 'g1', keepChildren: false });

      expect(engine.state.getGroup('g1')).toBeUndefined();
      expect(engine.state.getGroup('g2')).toBeUndefined();
      expect(engine.state.getNode('n3')).toBeUndefined();
      expect(engine.state.getNode('n5')).toBeUndefined();
      expect(engine.state.getEdge('e2')).toBeUndefined();
      expect(engine.state.getEdge('e-nested')).toBeUndefined();
      expect(engine.state.getEdge('e-grp')).toBeUndefined();
      expect(engine.state.getNode('n1')).toBeDefined();
    });

    it('toggles group state across expanded, collapsed, and auto and persists only for persistent stickiness', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());
      const events: Array<{ groupId: string; phase: string; control: string }> = [];
      engine.events.on('group:phase', (ev) => events.push(ev));

      engine.execute('group.toggle', { groupId: 'g1', state: 'collapsed' });
      expect(engine.groups.getPhase('g1')).toEqual({ phase: 'collapsed', control: 'manual-collapsed' });
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.groupUi?.g1).toBeUndefined();

      engine.execute('group.toggle', { groupId: 'g1', state: 'auto' });
      // Preserves current phase ('collapsed') while reverting control to 'auto'
      expect(engine.groups.getPhase('g1')).toEqual({ phase: 'collapsed', control: 'auto' });

      engine.execute('group.toggle', { groupId: 'g2', state: 'collapsed' });
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.groupUi?.g2).toEqual({ state: 'collapsed' });

      engine.execute('group.toggle', { groupId: 'g2', state: 'auto' });
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.groupUi?.g2).toBeUndefined();

      expect(events).toEqual([
        { groupId: 'g1', phase: 'collapsed', control: 'manual-collapsed' },
        { groupId: 'g1', phase: 'collapsed', control: 'auto' },
        { groupId: 'g2', phase: 'collapsed', control: 'manual-collapsed' },
        { groupId: 'g2', phase: 'collapsed', control: 'auto' },
      ]);
    });

    it('binds/unbinds/syncs members by bounds, skipping hidden and nested nodes, and supports AABB sizes', () => {
      const engine = createTopoEngine();
      const doc = makeBaseDoc();
      // Put n1 inside [0..150, 0..150], n2 at [300,100] (outside), n3 inside g1 (nested), n4 hidden at [50,50]
      doc.graph.nodes[3]!.visible = false;
      doc.views[VIEW_KEY_NONE]!.positions = {
        n1: [80, 80],
        n2: [180, 80],
        n3: [50, 50],
        n4: [50, 50],
      };
      engine.load(doc);

      expect(() =>
        engine.execute('group.bindByBounds', { groupId: 'unknown', bounds: { x: 0, y: 0, width: 100, height: 100 } })
      ).toThrow('E_SEMANTIC');

      // Point check: only n1 qualifies (n3 is nested in g1, n4 is hidden)
      const bindRes = engine.execute('group.bindByBounds', {
        groupId: 'g2',
        bounds: { x: 0, y: 0, width: 150, height: 150 },
        mode: 'bind',
      });
      expect(bindRes).toEqual({ added: ['n1'], removed: [] });
      expect(engine.state.getNode('n1')?.groupId).toBe('g2');
      expect(engine.state.getNode('n3')?.groupId).toBe('g1');
      expect(engine.state.getNode('n4')?.groupId).toBeNull();

      // AABB check: n2 at x=180 with width=80 spans [140..220], overlapping [0..150]
      const syncRes = engine.execute('group.bindByBounds', {
        groupId: 'g2',
        bounds: { x: 0, y: 0, width: 150, height: 150 },
        sizes: { n1: { width: 20, height: 20 }, n2: { width: 80, height: 20 } },
        mode: 'sync',
      });
      expect(syncRes).toEqual({ added: ['n2'], removed: [] });

      // Unbind n1 and n2 when bounds move away
      const unbindRes = engine.execute('group.bindByBounds', {
        groupId: 'g2',
        bounds: { x: 900, y: 900, width: 50, height: 50 },
        mode: 'unbind',
      });
      expect(unbindRes).toEqual({ added: [], removed: ['n1', 'n2'] });
      expect(engine.state.getNode('n1')?.groupId).toBeNull();
      expect(engine.state.getNode('n2')?.groupId).toBeNull();
    });
  });

  describe('edge.setRoute and edge.reconnect', () => {
    it('sets and clears edge route override with null', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());

      engine.execute('edge.setRoute', {
        edgeId: 'e1',
        route: { mode: 'orthogonal', cornerRadius: 8 },
      });
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.edgeRoutes?.e1).toEqual({
        mode: 'orthogonal',
        cornerRadius: 8,
      });

      engine.execute('edge.setRoute', { edgeId: 'e1', route: null });
      expect(engine.getDocument().views[VIEW_KEY_NONE]!.edgeRoutes?.e1).toBeUndefined();
    });

    it('reconnects edge endpoints to nodes or groups with ports and rejects missing targets', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());

      engine.execute('edge.reconnect', { edgeId: 'e1', end: 'source', nodeId: 'g1', port: 'gp-out' });
      expect(engine.state.getEdge('e1')?.source).toBe('g1');
      expect(engine.state.getEdge('e1')?.sourcePort).toBe('gp-out');

      engine.execute('edge.reconnect', { edgeId: 'e1', end: 'target', nodeId: 'n4', port: 'p-in' });
      expect(engine.state.getEdge('e1')?.target).toBe('n4');
      expect(engine.state.getEdge('e1')?.targetPort).toBe('p-in');

      expect(() => engine.execute('edge.reconnect', { edgeId: 'e1', end: 'target', nodeId: 'missing' })).toThrow(
        'E_SEMANTIC'
      );
    });
  });

  describe('style.setOverride and element.setZOrder', () => {
    it('supports merge=true, merge=false, and clearing override with empty props', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());

      engine.execute('style.setOverride', {
        ids: ['n1'],
        props: { fill: { literal: '#111111' }, stroke: { literal: '#222222' } },
        merge: false,
      });
      engine.execute('style.setOverride', {
        ids: ['n1'],
        props: { strokeWidth: { literal: 4 } },
        merge: true,
      });
      expect(engine.getDocument().styles.overrides.n1).toEqual({
        fill: { literal: '#111111' },
        stroke: { literal: '#222222' },
        strokeWidth: { literal: 4 },
      });

      engine.execute('style.setOverride', {
        ids: ['n1'],
        props: { fill: { literal: '#aaaaaa' } },
        merge: false,
      });
      expect(engine.getDocument().styles.overrides.n1).toEqual({ fill: { literal: '#aaaaaa' } });

      engine.execute('style.setOverride', { ids: ['n1'], props: {}, merge: false });
      expect(engine.getDocument().styles.overrides.n1).toBeUndefined();
    });

    it('reorders nodes, edges, and sibling groups across front, back, forward, and backward', () => {
      const engine = createTopoEngine();
      const doc = makeBaseDoc();
      doc.groups.push({
        id: 'g3',
        type: 'cluster',
        label: 'Child-1',
        parentId: 'g1',
        zIndex: 1,
        attrs: {},
        expandPolicy: { mode: 'auto', collapsePx: 100, expandPx: 200, manualStickiness: 'session' },
        aggregateEdges: 'none',
        emptyPolicy: 'keep',
      });
      engine.load(doc);

      // Nodes initial order: [n1(1), n2(2), n3(3), n4(4)]
      engine.execute('element.setZOrder', { ids: ['n1'], action: 'front' });
      expect(engine.getDocument().graph.nodes.map((n) => [n.id, n.zIndex])).toEqual([
        ['n1', 4],
        ['n2', 1],
        ['n3', 2],
        ['n4', 3],
      ]);

      engine.execute('element.setZOrder', { ids: ['n1'], action: 'back' });
      expect(engine.state.getNode('n1')?.zIndex).toBe(1);

      engine.execute('element.setZOrder', { ids: ['n1'], action: 'forward' });
      expect(engine.state.getNode('n1')?.zIndex).toBe(2);
      expect(engine.state.getNode('n2')?.zIndex).toBe(1);

      engine.execute('element.setZOrder', { ids: ['n1'], action: 'backward' });
      expect(engine.state.getNode('n1')?.zIndex).toBe(1);
      expect(engine.state.getNode('n2')?.zIndex).toBe(2);

      // Edges: [e1(1), e2(2)] -> swap e1 forward
      engine.execute('element.setZOrder', { ids: ['e1'], action: 'forward' });
      expect(engine.state.getEdge('e1')?.zIndex).toBe(2);
      expect(engine.state.getEdge('e2')?.zIndex).toBe(1);

      // Sibling root groups: [g1(1), g2(2)] swapped without affecting child g3(1)
      engine.execute('element.setZOrder', { ids: ['g1'], action: 'front' });
      expect(engine.state.getGroup('g1')?.zIndex).toBe(2);
      expect(engine.state.getGroup('g2')?.zIndex).toBe(1);
      expect(engine.state.getGroup('g3')?.zIndex).toBe(1);

      // Unknown id is a no-op
      const revBefore = engine.state.revision;
      engine.execute('element.setZOrder', { ids: ['missing-id'], action: 'front' });
      expect(engine.state.revision).toBe(revBefore);
    });
  });

  describe('theme.set', () => {
    it('merges partial theme ref updates and keeps existing fields intact', () => {
      const engine = createTopoEngine({ theme: 'dark' });
      const themeEvents: string[] = [];
      engine.events.on('theme:change', (ev) => themeEvents.push(ev.themeId));

      engine.execute('theme.set', { themeId: 'light' });
      expect(engine.theme.getCurrent().id).toBe('light');
      expect(engine.getDocument().theme).toEqual({
        themeId: 'light',
        densityId: 'comfortable',
        overridePolicy: 'auto-contrast',
      });
      expect(themeEvents).toEqual(['light']);

      expect(() => engine.execute('theme.set', { themeId: 'no-such-theme' })).toThrow('E_THEME_INVALID');
    });

    it('does not mutate currentTheme or emit theme:change when transaction is vetoed', () => {
      const vetoPlugin: TopoPluginDefinition = {
        name: 'veto-theme',
        version: '1.0.0',
        setup(ctx) {
          ctx.txHooks.registerLocal('block-theme', (tx) => {
            if (tx.label === 'theme.set') {
              tx.veto('theme locked');
            }
          });
        },
      };
      const engine = createTopoEngine({ theme: 'dark', plugins: [vetoPlugin] });
      const onThemeChange = vi.fn();
      engine.events.on('theme:change', onThemeChange);

      expect(() => engine.execute('theme.set', { themeId: 'light' })).toThrow(CommandVetoError);
      expect(engine.theme.getCurrent().id).toBe('dark');
      expect(engine.getDocument().theme.themeId).toBe('dark');
      expect(onThemeChange).not.toHaveBeenCalled();
    });
  });

  describe('view.create undo', () => {
    it('removes a newly created view when undone and restores it on redo', () => {
      const engine = createTopoEngine();
      engine.load(makeBaseDoc());
      expect(engine.getDocument().views['zone:custom']).toBeUndefined();

      engine.transaction('create view', (apply) => {
        apply({
          op: 'view.create',
          value: {
            viewKey: 'zone:custom',
            positions: { n1: [12, 34] },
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
            layoutSeed: 7,
            settings: {
              crossZoneGroup: 'fragment',
              zoneDropPolicy: 'clamp',
              autoPinOnDrag: true,
              snapToGrid: false,
              gridSize: 10,
              maxParallelEdges: 8,
            },
          },
        });
      });
      expect(engine.getDocument().views['zone:custom']).toBeDefined();

      engine.history.undo();
      expect(engine.getDocument().views['zone:custom']).toBeUndefined();

      engine.history.redo();
      expect(engine.getDocument().views['zone:custom']?.positions.n1).toEqual([12, 34]);
    });
  });
});

describe('TelemetryCollector', () => {
  it('computes exact hand-checked quantiles, ignores invalid samples, and caps the ring window', () => {
    const warnings: PerfWarningPayload[] = [];
    const tel = new TelemetryCollector({
      windowSize: 16,
      frameWarnMs: 50,
      hitTestWarnMs: 2,
      memoryWarnBytes: 1024,
      onWarning: (w) => warnings.push(w),
    });

    // Push 20 values: 1..20. Window size is 16 -> buffer retains 5..20 (16 items).
    for (let i = 1; i <= 20; i++) tel.record('frameMs', i);
    // NaN and negative values are ignored
    tel.record('frameMs', Number.NaN);
    tel.record('frameMs', -5);

    const frame = tel.snapshot().metrics.frameMs;
    expect(frame.count).toBe(20);
    // Retained sorted slice: [5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]
    // p50 idx = ceil(0.5*16)-1 = 7 -> 12
    // p95 idx = ceil(0.95*16)-1 = 15 -> 20
    // p99 idx = ceil(0.99*16)-1 = 15 -> 20
    // mean = (5+20)*16/2 / 16 = 12.5
    expect(frame.p50).toBe(12);
    expect(frame.p95).toBe(20);
    expect(frame.p99).toBe(20);
    expect(frame.max).toBe(20);
    expect(frame.mean).toBe(12.5);

    expect(tel.checkMemoryWatermark(512)).toBe(false);
    expect(tel.checkMemoryWatermark(2048)).toBe(true);
    expect(warnings.map((w) => w.kind)).toEqual(['memory-watermark']);

    tel.recordContextLost();
    tel.recordBackendFallback();
    tel.reset();
    const afterReset = tel.snapshot();
    expect(afterReset.metrics.frameMs).toEqual({ count: 0, p50: 0, p95: 0, p99: 0, max: 0, mean: 0 });
    expect(afterReset.counters).toEqual({ contextLostCount: 0, backendFallbackCount: 0, warningCount: 0 });
    expect(afterReset.lastMemoryBytes).toBe(0);
  });

  it('ignores non-finite Infinity without emitting a frame-budget warning', () => {
    const warnings: PerfWarningPayload[] = [];
    const tel = new TelemetryCollector({ frameWarnMs: 50, onWarning: (w) => warnings.push(w) });
    tel.record('frameMs', Number.POSITIVE_INFINITY);
    expect(tel.snapshot().metrics.frameMs.count).toBe(0);
    expect(warnings).toEqual([]);
  });
});

describe('PluginHost', () => {
  it('loads plugins in Kahn dependency order with enforce priority ties broken stably', () => {
    const order: string[] = [];
    const makePlugin = (
      name: string,
      opts?: { enforce?: 'pre' | 'normal' | 'post'; dependsOn?: string[] }
    ): TopoPluginDefinition => ({
      name,
      version: '1.0.0',
      enforce: opts?.enforce,
      dependsOn: opts?.dependsOn,
      setup() {
        order.push(name);
      },
    });

    const host = new PluginHost();
    host.loadAll([
      makePlugin('post-a', { enforce: 'post' }),
      makePlugin('consumer', { enforce: 'pre', dependsOn: ['base'] }),
      makePlugin('normal-a'),
      makePlugin('base', { enforce: 'normal' }),
      makePlugin('pre-a', { enforce: 'pre' }),
    ]);

    expect(order).toEqual(['pre-a', 'normal-a', 'base', 'consumer', 'post-a']);
  });

  it('throws on missing dependency and cyclic plugin dependencies', () => {
    const host = new PluginHost();
    expect(() => host.loadAll([{ name: 'needs-x', version: '1.0.0', dependsOn: ['x'], setup: () => {} }])).toThrow(
      'missing dependency "x"'
    );

    expect(() =>
      host.loadAll([
        { name: 'a', version: '1.0.0', dependsOn: ['b'], setup: () => {} },
        { name: 'b', version: '1.0.0', dependsOn: ['a'], setup: () => {} },
      ])
    ).toThrow('Cyclic plugin dependency');
  });

  it('registers, rejects duplicate command ids, executes, and disposes commands', () => {
    const host = new PluginHost();
    const d1 = host.registerCommand({ id: 'cmd.echo', handler: (v: string) => `v1:${v}` });
    expect(host.executeCommand('cmd.echo', 'hi')).toBe('v1:hi');

    expect(() => host.registerCommand({ id: 'cmd.echo', handler: (v: string) => `v2:${v}` })).toThrow(
      'E_PLUGIN_COMMAND'
    );
    expect(host.executeCommand('cmd.echo', 'hi')).toBe('v1:hi');

    d1.dispose();
    expect(() => host.executeCommand('cmd.echo', 'hi')).toThrow('E_PLUGIN_COMMAND');

    // Re-registration succeeds after previous command is disposed
    const d2 = host.registerCommand({ id: 'cmd.echo', handler: (v: string) => `v2:${v}` });
    expect(host.executeCommand('cmd.echo', 'hi')).toBe('v2:hi');
    d2.dispose();
  });

  it('runs veto hook only on local tx and rolls back applied ops without affecting remote origin', () => {
    const vetoPlugin: TopoPluginDefinition = {
      name: 'guard',
      version: '1.0.0',
      setup(ctx) {
        ctx.txHooks.registerLocal('no-forbidden', (tx) => {
          if (tx.state.getNode('forbidden')) {
            tx.veto('forbidden node blocked');
          }
        });
      },
    };
    const engine = createTopoEngine({ plugins: [vetoPlugin] });

    expect(() =>
      engine.execute('graph.applyPatch', {
        attrsMerge: 'deep-merge',
        cascade: 'remove-edges',
        upsertNodes: [{ id: 'forbidden', type: 'box', groupId: null, attrs: {} }],
      })
    ).toThrow(CommandVetoError);
    expect(engine.state.getNode('forbidden')).toBeUndefined();

    engine.execute(
      'graph.applyPatch',
      {
        attrsMerge: 'deep-merge',
        cascade: 'remove-edges',
        upsertNodes: [{ id: 'forbidden', type: 'box', groupId: null, attrs: {} }],
      },
      { origin: 'remote' }
    );
    expect(engine.state.getNode('forbidden')).toBeDefined();
  });

  it('sorts renderLayers by order and runs disposers in LIFO order even when teardown throws', () => {
    const disposed: string[] = [];
    const plugin: TopoPluginDefinition = {
      name: 'throw-teardown',
      version: '1.0.0',
      setup(ctx) {
        ctx.renderLayers.register({ id: 'l2', stage: 'afterNodes', order: 10, render: () => {} });
        ctx.renderLayers.register({ id: 'l1', stage: 'afterNodes', order: 2, render: () => {} });
        ctx.onDispose(() => disposed.push('first'));
        ctx.onDispose(() => disposed.push('second'));
      },
      teardown() {
        throw new Error('teardown-failed');
      },
    };

    const host = new PluginHost();
    host.loadAll([plugin]);
    expect(host.getRenderLayers('afterNodes').map((l) => l.id)).toEqual(['l1', 'l2']);

    expect(() => host.unload('throw-teardown')).toThrow('teardown-failed');
    expect(disposed).toEqual(['second', 'first']);
    expect(host.getRenderLayers('afterNodes')).toHaveLength(0);
    expect(host.listPlugins()).toEqual([]);
  });
});
