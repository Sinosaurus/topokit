import { describe, expect, it, vi } from 'vitest';
import {
  VIEW_KEY_NONE,
  createTopoEngine,
  type AtomicOp,
  type ChangeSet,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
  type TopoDocument,
} from '@kaiyangjs/core';
import {
  CrdtTopoDoc,
  InMemoryCollabHub,
  YjsCollabAdapter,
  createHlcClock,
  diffDocumentsToAtomicOps,
  type CrdtCell,
  type YDocLike,
  type YMapLike,
} from '../index';

function makeSeedDoc(attrsPolicy: 'collab' | 'external' = 'collab'): TopoDocument {
  const doc = createTopoEngine().getDocument();
  doc.id = 'doc-full';
  doc.graph.attrsPolicy = attrsPolicy;
  doc.graph.nodes = [
    { id: 'n1', type: 'router', label: 'R1', groupId: null, attrs: { tier: 'core' } },
    { id: 'n2', type: 'switch', label: 'S1', groupId: null, attrs: { tier: 'edge' } },
  ];
  doc.graph.edges = [{ id: 'e1', type: 'fiber', source: 'n1', target: 'n2', directed: true, attrs: { bw: 100 } }];
  doc.views[VIEW_KEY_NONE]!.positions = { n1: [10, 20], n2: [200, 20] };
  return doc;
}

interface MockYMap<T> extends YMapLike<T> {
  readonly data: Map<string, T>;
  readonly observers: Set<(...args: unknown[]) => void>;
  readonly unobserveCalls: number;
  simulateRemoteSet(key: string, value: T, origin?: unknown): void;
}

function createMockYDoc() {
  const maps = new Map<string, MockYMap<unknown>>();
  const origins: unknown[] = [];

  const getOrCreateMap = <T>(name: string): MockYMap<T> => {
    let existing = maps.get(name);
    if (!existing) {
      const data = new Map<string, unknown>();
      const observers = new Set<(...args: unknown[]) => void>();
      let unobserveCalls = 0;
      const map: MockYMap<unknown> = {
        data,
        observers,
        get unobserveCalls() {
          return unobserveCalls;
        },
        get: (key) => data.get(key),
        set: (key, value) => {
          data.set(key, value);
        },
        delete: (key) => {
          data.delete(key);
        },
        forEach: (fn) => {
          data.forEach((v, k) => fn(v, k));
        },
        observe: (fn) => {
          observers.add(fn as (...args: unknown[]) => void);
        },
        unobserve: (fn) => {
          unobserveCalls += 1;
          observers.delete(fn as (...args: unknown[]) => void);
        },
        simulateRemoteSet: (key, value, origin = 'remote-peer') => {
          data.set(key, value);
          for (const obs of observers) {
            obs({ keysChanged: new Set([key]) }, { origin });
          }
        },
      };
      existing = map;
      maps.set(name, existing);
    }
    return existing as MockYMap<T>;
  };

  const ydoc: YDocLike = {
    getMap: <T>(name: string) => getOrCreateMap<T>(name),
    transact: (fn, origin) => {
      origins.push(origin);
      fn();
    },
  };

  return { ydoc, origins, getMap: getOrCreateMap };
}

describe('CrdtTopoDoc.applyAtomicOp', () => {
  it('applies every supported AtomicOp variant accurately and projects deterministic TopoDocument state', () => {
    const crdt = new CrdtTopoDoc();
    const clock = createHlcClock('c1', () => 1000);
    const tick = () => clock.tick();

    const group: GroupRecord = {
      id: 'g1',
      parentId: null,
      label: 'Rack A',
      type: 'rack',
      attrs: { floor: 1 },
      expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 250, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    };
    const n1: NodeRecord = { id: 'n1', type: 'router', label: 'Core', groupId: 'g1', attrs: { rack: 'A', old: true } };
    const n2: NodeRecord = { id: 'n2', type: 'switch', label: 'Leaf', groupId: null, attrs: {} };
    const e1: EdgeRecord = { id: 'e1', type: 'fiber', source: 'n1', target: 'n2', directed: true, attrs: { bw: 40 } };

    const ops: AtomicOp[] = [
      { op: 'group.add', group },
      { op: 'group.update', id: 'g1', patch: { label: 'Rack A+', zIndex: 2, visible: false, attrs: { floor: 2 } } },
      { op: 'node.add', node: n1 },
      { op: 'node.add', node: n2 },
      {
        op: 'node.update',
        id: 'n1',
        patch: {
          type: 'core-router',
          label: 'Core-1',
          groupId: 'g1',
          ports: [{ id: 'p1', side: 'right', offset: 0.5 }],
          rotation: 90,
          zIndex: 5,
          visible: false,
          attrs: { rack: 'A2' },
        },
      },
      { op: 'edge.add', edge: e1 },
      {
        op: 'edge.update',
        id: 'e1',
        patch: {
          type: 'uplink',
          sourcePort: 'p1',
          targetPort: 'p2',
          directed: false,
          label: '100G',
          zIndex: 3,
          attrs: { bw: 100 },
        },
      },
      { op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [50, 75] },
      {
        op: 'pin.set',
        view: VIEW_KEY_NONE,
        id: 'n1',
        value: { kind: 'hard', source: 'user', at: { wall: 1000, logical: 0, clientId: 'c1' } },
      },
      {
        op: 'route.set',
        view: VIEW_KEY_NONE,
        id: 'e1',
        value: { mode: 'manual-bends', bends: [{ t: 0.5, n: 20, smooth: true }] },
      },
      {
        op: 'zoneFrame.set',
        view: VIEW_KEY_NONE,
        zoneKey: 'dmz',
        value: { frame: { x: 0, y: 0, width: 300, height: 200 }, locked: true, manualSize: true },
      },
      {
        op: 'groupFrame.set',
        view: VIEW_KEY_NONE,
        id: 'g1',
        value: { offset: { x: 10, y: 20 }, manualSize: { width: 180, height: 140 }, locked: false },
      },
      { op: 'groupUi.set', view: VIEW_KEY_NONE, id: 'g1', value: { state: 'collapsed' } },
      {
        op: 'view.layoutSpec.set',
        view: VIEW_KEY_NONE,
        value: {
          root: { algorithm: 'force' },
          incremental: {
            neighborhoodHops: 2,
            maxDisplacement: 80,
            stability: 0.9,
            fullRelayoutRatio: 0.4,
            compactOnRemove: true,
          },
        },
      },
      {
        op: 'view.settings.set',
        view: VIEW_KEY_NONE,
        value: {
          crossZoneGroup: 'hull-overlay',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: false,
          snapToGrid: true,
          gridSize: 20,
          maxParallelEdges: 4,
        },
      },
      {
        op: 'view.create',
        value: {
          viewKey: 'zone:region',
          positions: { n1: [11, 22] },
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
          layoutSeed: 99,
          settings: {
            crossZoneGroup: 'fragment',
            zoneDropPolicy: 'clamp',
            autoPinOnDrag: true,
            snapToGrid: false,
            gridSize: 10,
            maxParallelEdges: 8,
          },
        },
      },
      { op: 'doc.activeView.set', value: 'zone:region' },
      {
        op: 'dimension.upsert',
        value: {
          id: 'region',
          label: 'Region',
          resolver: { resolver: 'attr-value', params: { path: 'attrs.region' } },
          unmatched: 'other-zone',
          multiValue: 'first',
          arrangement: { kind: 'grid', columns: 'auto' },
          innerLayout: { algorithm: 'grid' },
          padding: 16,
          gap: 24,
          growAnchor: 'top-left',
          compactOnShrink: false,
          emptyPolicy: 'keep-empty',
        },
      },
      { op: 'style.override.set', id: 'n1', value: { fill: { literal: '#ff0000' } } },
      {
        op: 'style.class.upsert',
        value: { id: 'crit', name: 'Critical', appliesTo: ['node'], props: { stroke: { literal: '#ef4444' } } },
      },
      { op: 'style.assign', id: 'n1', classes: ['crit'] },
      {
        op: 'encoding.upsert',
        value: {
          id: 'enc-bw',
          appliesTo: 'edge',
          priority: 10,
          channels: {
            strokeWidth: { kind: 'constant', value: { literal: 4 } },
          },
        },
      },
      {
        op: 'filter.set',
        value: { clauses: [], mode: 'hide', edgePolicy: 'hide-if-any-end-hidden', keepNeighbors: 0 },
      },
      { op: 'legend.set', value: { sections: [], interaction: 'highlight', position: 'bottom-left' } },
      { op: 'theme.set', value: { themeId: 'light', densityId: 'compact', overridePolicy: 'keep' } },
      { op: 'extension.set', plugin: 'my-plugin', value: { enabled: true } },
    ];

    for (const op of ops) {
      crdt.applyAtomicOp(op, tick);
    }

    const doc = crdt.toTopoDocument();
    expect(doc.activeView).toBe('zone:region');
    expect(doc.theme).toEqual({ themeId: 'light', densityId: 'compact', overridePolicy: 'keep' });
    expect(doc.extensions).toEqual({ 'my-plugin': { enabled: true } });
    expect(doc.filters).toEqual({
      clauses: [],
      mode: 'hide',
      edgePolicy: 'hide-if-any-end-hidden',
      keepNeighbors: 0,
    });
    expect(doc.legend).toEqual({ sections: [], interaction: 'highlight', position: 'bottom-left' });
    expect(doc.zoneDimensions.map((d) => d.id)).toEqual(['region']);
    expect(doc.styles.overrides.n1).toEqual({ fill: { literal: '#ff0000' } });
    expect(doc.styles.classes.map((c) => c.id)).toEqual(['crit']);
    expect(doc.styles.classAssignments.n1).toEqual(['crit']);
    expect(doc.styles.encodings.map((e) => e.id)).toEqual(['enc-bw']);

    const projectedN1 = doc.graph.nodes.find((n) => n.id === 'n1')!;
    expect(projectedN1).toMatchObject({
      type: 'core-router',
      label: 'Core-1',
      groupId: 'g1',
      ports: [{ id: 'p1', side: 'right', offset: 0.5 }],
      rotation: 90,
      zIndex: 5,
      visible: false,
      attrs: { rack: 'A2' },
    });
    expect(projectedN1.attrs).not.toHaveProperty('old');

    const projectedE1 = doc.graph.edges.find((e) => e.id === 'e1')!;
    expect(projectedE1).toMatchObject({
      type: 'uplink',
      sourcePort: 'p1',
      targetPort: 'p2',
      directed: false,
      label: '100G',
      zIndex: 3,
      attrs: { bw: 100 },
    });

    const baseView = doc.views[VIEW_KEY_NONE]!;
    expect(baseView.positions.n1).toEqual([50, 75]);
    expect(baseView.pinned.n1).toEqual({
      kind: 'hard',
      source: 'user',
      at: { wall: 1000, logical: 0, clientId: 'c1' },
    });
    expect(baseView.edgeRoutes?.e1).toEqual({
      mode: 'manual-bends',
      bends: [{ t: 0.5, n: 20, smooth: true }],
    });
    expect(baseView.zoneFrames?.dmz).toEqual({
      frame: { x: 0, y: 0, width: 300, height: 200 },
      locked: true,
      manualSize: true,
    });
    expect(baseView.groupFrames?.g1).toEqual({
      offset: { x: 10, y: 20 },
      manualSize: { width: 180, height: 140 },
      locked: false,
    });
    expect(baseView.groupUi?.g1).toEqual({ state: 'collapsed' });
    expect(baseView.layoutSpec.root.algorithm).toBe('force');
    expect(baseView.settings.snapToGrid).toBe(true);
    expect(doc.views['zone:region']?.positions.n1).toEqual([11, 22]);

    // Apply all removal ops and verify clean tombstoning
    const removeOps: AtomicOp[] = [
      { op: 'edge.remove', id: 'e1' },
      { op: 'node.remove', id: 'n2' },
      { op: 'group.remove', id: 'g1' },
      { op: 'dimension.remove', id: 'region' },
      { op: 'style.class.remove', id: 'crit' },
      { op: 'encoding.remove', id: 'enc-bw' },
      { op: 'style.override.set', id: 'n1', value: null },
      { op: 'style.assign', id: 'n1', classes: [] },
      { op: 'filter.set', value: null },
      { op: 'legend.set', value: null },
      { op: 'extension.set', plugin: 'my-plugin', value: null },
    ];
    for (const op of removeOps) {
      crdt.applyAtomicOp(op, tick);
    }

    const after = crdt.toTopoDocument();
    expect(after.graph.edges).toHaveLength(0);
    expect(after.graph.nodes.map((n) => n.id)).toEqual(['n1']);
    expect(after.groups).toHaveLength(0);
    expect(after.zoneDimensions).toHaveLength(0);
    expect(after.styles.classes).toHaveLength(0);
    expect(after.styles.encodings).toHaveLength(0);
    expect(after.styles.overrides).toEqual({});
    expect(after.styles.classAssignments).toEqual({});
    expect(after.filters).toBeUndefined();
    expect(after.legend).toBeUndefined();
    expect(after.extensions).toBeUndefined();

    const diffRemove = diffDocumentsToAtomicOps(doc, {
      ...doc,
      activeView: VIEW_KEY_NONE,
      views: { [VIEW_KEY_NONE]: doc.views[VIEW_KEY_NONE]! },
    });
    expect(diffRemove).toContainEqual({ op: 'view.remove', view: 'zone:region' });

    crdt.applyAtomicOp({ op: 'doc.activeView.set', value: VIEW_KEY_NONE }, () => clock.tick());
    crdt.applyAtomicOp({ op: 'view.remove', view: 'zone:region' }, () => clock.tick());
    expect(crdt.toTopoDocument().views['zone:region']).toBeUndefined();
  });
});

describe('CrdtTopoDoc.bindToYDoc', () => {
  it('merges initial Y.Map cells, writes outbound local edits with origin topo-crdt, ignores own origins, applies remote updates, and unobserves on re-bind', () => {
    const crdt = new CrdtTopoDoc();
    const clock = createHlcClock('local', () => 2000);
    crdt.applyAtomicOp({ op: 'doc.activeView.set', value: VIEW_KEY_NONE }, () => clock.tick());

    const docA = createMockYDoc();
    const mapA = docA.getMap<CrdtCell>('topo_crdt_cells');
    const seededRemoteCell: CrdtCell = {
      key: 'doc:id',
      value: 'from-yjs-a',
      deleted: false,
      hlc: { wall: 2100, logical: 0, clientId: 'peer-a' },
    };
    mapA.data.set(seededRemoteCell.key, seededRemoteCell);

    crdt.bindToYDoc(docA.ydoc, 'topo_crdt_cells');
    expect(crdt.toTopoDocument().id).toBe('from-yjs-a');
    expect(mapA.get('doc:activeView')?.value).toBe(VIEW_KEY_NONE);
    expect(docA.origins).toContain('topo-crdt-init');

    // Local mutation writes back to Y.Map with origin 'topo-crdt'
    docA.origins.length = 0;
    crdt.applyAtomicOp(
      { op: 'theme.set', value: { themeId: 'light', densityId: 'compact', overridePolicy: 'keep' } },
      () => clock.tick()
    );
    expect(docA.origins).toEqual(['topo-crdt']);
    expect(mapA.get('doc:theme')?.value).toEqual({ themeId: 'light', densityId: 'compact', overridePolicy: 'keep' });

    // Own origins must be ignored by observer
    const mergeSpy = vi.spyOn(crdt, 'mergeUpdate');
    mapA.simulateRemoteSet(
      'doc:id',
      { key: 'doc:id', value: 'ignored-own', deleted: false, hlc: { wall: 9999, logical: 0, clientId: 'local' } },
      'topo-crdt'
    );
    mapA.simulateRemoteSet(
      'doc:id',
      { key: 'doc:id', value: 'ignored-init', deleted: false, hlc: { wall: 9999, logical: 1, clientId: 'local' } },
      'topo-crdt-init'
    );
    expect(mergeSpy).not.toHaveBeenCalled();

    // Remote origin applies cleanly into crdt cells
    mapA.simulateRemoteSet(
      'doc:id',
      { key: 'doc:id', value: 'from-remote', deleted: false, hlc: { wall: 3000, logical: 0, clientId: 'peer-b' } },
      'ws-remote'
    );
    expect(mergeSpy).toHaveBeenCalledTimes(1);
    expect(crdt.toTopoDocument().id).toBe('from-remote');

    // Re-binding unobserves previous map
    const docB = createMockYDoc();
    crdt.bindToYDoc(docB.ydoc, 'topo_crdt_cells');
    expect(mapA.unobserveCalls).toBe(1);
    expect(mapA.observers.size).toBe(0);
    expect(docB.getMap<CrdtCell>('topo_crdt_cells').get('doc:id')?.value).toBe('from-remote');
  });
});

describe('YjsCollabAdapter', () => {
  it('pushLocal reads getAttrsPolicy directly without calling toTopoDocument and enforces external attrsPolicy', async () => {
    const hub = new InMemoryCollabHub();
    const adapter = new YjsCollabAdapter({
      clientId: 'c1',
      user: { id: 'u1', name: 'Alice', color: '#38bdf8' },
      transport: hub.createTransport('c1'),
    });
    await adapter.connect(makeSeedDoc('external'));

    const snapshotSpy = vi.spyOn(adapter.crdtDoc, 'toTopoDocument');
    const policySpy = vi.spyOn(adapter.crdtDoc, 'getAttrsPolicy');

    const makeCs = (origin: ChangeSet['origin'], op: AtomicOp): ChangeSet => ({
      txId: `tx-${Math.random()}`,
      label: 'test',
      origin,
      clientId: 'c1',
      hlc: { wall: Date.now(), logical: 0, clientId: 'c1' },
      ops: [{ op, inverse: op }],
      impact: {
        nodes: { added: [], removed: [], updated: [] },
        edges: { added: [], removed: [], updated: [] },
        groups: { added: [], removed: [], updated: [] },
        geometryChanged: false,
        structureChanged: false,
        styleChanged: false,
        viewChanged: false,
      },
    });

    // Rejects local-origin attrs mutation on node or edge
    expect(() =>
      adapter.pushLocal(makeCs('local', { op: 'node.update', id: 'n1', patch: { attrs: { tier: 'bad' } } }))
    ).toThrow('E_COLLAB_DENIED');
    expect(() =>
      adapter.pushLocal(makeCs('local', { op: 'edge.update', id: 'e1', patch: { attrs: { bw: 999 } } }))
    ).toThrow('E_COLLAB_DENIED');

    // Allows non-attrs mutation and external/system-origin attrs mutations
    adapter.pushLocal(makeCs('local', { op: 'node.update', id: 'n1', patch: { label: 'AllowedLabel' } }));
    adapter.pushLocal(makeCs('external', { op: 'node.update', id: 'n1', patch: { attrs: { tier: 'synced' } } }));
    adapter.pushLocal(makeCs('system', { op: 'edge.update', id: 'e1', patch: { attrs: { bw: 400 } } }));

    expect(policySpy).toHaveBeenCalled();
    expect(snapshotSpy).not.toHaveBeenCalled();

    const finalDoc = adapter.getDocumentSnapshot();
    expect(finalDoc.graph.nodes.find((n) => n.id === 'n1')?.label).toBe('AllowedLabel');
    expect(finalDoc.graph.nodes.find((n) => n.id === 'n1')?.attrs.tier).toBe('synced');
    expect(finalDoc.graph.edges.find((e) => e.id === 'e1')?.attrs.bw).toBe(400);

    adapter.dispose();
  });

  it('merges incoming remote updates, emits remote ChangeSet, round-trips local undo/redo, and cleans up on dispose', async () => {
    const hub = new InMemoryCollabHub();
    const adapterA = new YjsCollabAdapter({
      clientId: 'client-a',
      user: { id: 'a', name: 'A', color: '#38bdf8' },
      transport: hub.createTransport('client-a'),
      undoMergeWindowMs: 0,
    });
    const adapterB = new YjsCollabAdapter({
      clientId: 'client-b',
      user: { id: 'b', name: 'B', color: '#f43f5e' },
      transport: hub.createTransport('client-b'),
      undoMergeWindowMs: 0,
    });

    await adapterA.connect(makeSeedDoc());
    await adapterB.connect(null);

    const remoteEventsA: ChangeSet[] = [];
    const remoteEventsB: ChangeSet[] = [];
    adapterA.onRemote((cs) => remoteEventsA.push(cs));
    adapterB.onRemote((cs) => remoteEventsB.push(cs));

    // Push local change from A -> B receives remote ChangeSet
    adapterA.pushLocal({
      txId: 'tx-1',
      label: 'rename-n1',
      origin: 'local',
      clientId: 'client-a',
      hlc: { wall: Date.now(), logical: 0, clientId: 'client-a' },
      ops: [
        {
          op: { op: 'node.update', id: 'n1', patch: { label: 'R1-Updated' } },
          inverse: { op: 'node.update', id: 'n1', patch: { label: 'R1' } },
        },
      ],
      impact: {
        nodes: { added: [], removed: [], updated: ['n1'] },
        edges: { added: [], removed: [], updated: [] },
        groups: { added: [], removed: [], updated: [] },
        geometryChanged: false,
        structureChanged: false,
        styleChanged: false,
        viewChanged: false,
      },
    });

    expect(remoteEventsB).toHaveLength(1);
    expect(remoteEventsB[0]?.origin).toBe('remote');
    expect(remoteEventsB[0]?.clientId).toBe('client-a');
    expect(adapterB.getDocumentSnapshot().graph.nodes.find((n) => n.id === 'n1')?.label).toBe('R1-Updated');

    // Undo on A reverts both A and B; Redo reapplies both
    expect(adapterA.undoManager.canUndo()).toBe(true);
    expect(adapterA.undoManager.undo()).toBe(true);
    expect(adapterA.getDocumentSnapshot().graph.nodes.find((n) => n.id === 'n1')?.label).toBe('R1');
    expect(adapterB.getDocumentSnapshot().graph.nodes.find((n) => n.id === 'n1')?.label).toBe('R1');
    expect(remoteEventsA[remoteEventsA.length - 1]?.origin).toBe('history');

    expect(adapterA.undoManager.canRedo()).toBe(true);
    expect(adapterA.undoManager.redo()).toBe(true);
    expect(adapterA.getDocumentSnapshot().graph.nodes.find((n) => n.id === 'n1')?.label).toBe('R1-Updated');
    expect(adapterB.getDocumentSnapshot().graph.nodes.find((n) => n.id === 'n1')?.label).toBe('R1-Updated');

    // dispose cleans up presence, transport, listeners, and blocks subsequent connect/pushLocal
    const statusEvents: string[] = [];
    adapterA.onStatus((s) => statusEvents.push(s));
    const presenceDisposeSpy = vi.spyOn(adapterA.presence as Required<typeof adapterA.presence>, 'dispose');
    adapterA.dispose();

    expect(presenceDisposeSpy).toHaveBeenCalledTimes(1);
    expect(adapterA.status).toBe('offline');
    expect(statusEvents).toEqual(['offline']);
    await expect(adapterA.connect(null)).rejects.toThrow('E_COLLAB_DENIED');

    const prevCountB = remoteEventsB.length;
    adapterA.pushLocal({
      txId: 'tx-after-dispose',
      label: 'noop',
      origin: 'local',
      clientId: 'client-a',
      hlc: { wall: Date.now(), logical: 1, clientId: 'client-a' },
      ops: [{ op: { op: 'node.remove', id: 'n2' }, inverse: { op: 'node.remove', id: 'n2' } }],
      impact: {
        nodes: { added: [], removed: ['n2'], updated: [] },
        edges: { added: [], removed: [], updated: [] },
        groups: { added: [], removed: [], updated: [] },
        geometryChanged: false,
        structureChanged: true,
        styleChanged: false,
        viewChanged: false,
      },
    });
    expect(remoteEventsB).toHaveLength(prevCountB);

    adapterB.dispose();
  });
});
