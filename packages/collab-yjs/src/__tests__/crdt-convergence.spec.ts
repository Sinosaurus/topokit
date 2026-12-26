import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  TOPO_PROTOCOL_VERSION,
  VIEW_KEY_NONE,
  createTopoEngine,
  serializeDocumentCanonical,
  type EdgeRecord,
  type GroupRecord,
  type IntegrityIssue,
  type NodeRecord,
  type TopoDocument,
} from '@kaiyangjs/core';
import { CrdtTopoDoc, InMemoryCollabHub, YjsCollabAdapter, createHlcClock, type CrdtCell } from '../index';
import { compareHlc } from '../hlc';
import { decodeKeySegment, encodeKeySegment } from '../crdt-types';
import type { CollabTransport } from '../transport-hub';

function makeBaseDoc(): TopoDocument {
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'doc-conv-test',
    meta: {
      title: 'Convergence Test',
      createdAt: '2026-12-08T00:00:00Z',
      updatedAt: '2026-12-08T00:00:00Z',
      revision: 1,
    },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n1', type: 'router', label: 'R1', attrs: { tier: 1 }, groupId: null },
        { id: 'n2', type: 'switch', label: 'S1', attrs: { tier: 2 }, groupId: null },
      ],
      edges: [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: { bw: 10 } }],
    },
    zoneDimensions: [],
    activeView: VIEW_KEY_NONE,
    groups: [
      {
        id: 'g1',
        parentId: null,
        label: 'G1',
        type: 'default-group',
        attrs: { zone: 'a' },
        expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
    ],
    views: {
      [VIEW_KEY_NONE]: {
        viewKey: VIEW_KEY_NONE,
        positions: { n1: [100, 100], n2: [300, 100] },
        pinned: {},
        layoutSpec: {
          root: { algorithm: 'grid' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 120,
            stability: 0.85,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: 42,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: false,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 8,
        },
      },
    },
    styles: { classes: [], encodings: [], classAssignments: {}, overrides: {} },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

function shuffleWithSeed<T>(items: readonly T[], orderSeed: number): T[] {
  const arr = [...items];
  let s = orderSeed >>> 0 || 1;
  const next = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

describe('CrdtTopoDoc round-trip and tombstone hygiene', () => {
  it('round-trips every field of NodeRecord, EdgeRecord, and GroupRecord', () => {
    const doc = makeBaseDoc();
    const richNode: NodeRecord = {
      id: 'n-rich',
      type: 'firewall',
      label: 'FW-Core',
      groupId: 'g-rich',
      rotation: 90,
      zIndex: 12,
      visible: false,
      ports: [
        { id: 'eth0', side: 'left', offset: 0.5, label: 'WAN' },
        { id: 'eth1', side: 'right', offset: 0.25 },
      ],
      attrs: { ip: '10.0.0.1', tags: ['sec', 'edge'], meta: { rack: 'A1' } },
    };
    const richEdge: EdgeRecord = {
      id: 'e-rich',
      type: 'fiber',
      source: 'n-rich',
      target: 'n1',
      sourcePort: 'eth1',
      targetPort: 'p0',
      directed: false,
      label: '100G',
      zIndex: 7,
      attrs: { vlan: 100, redundant: true },
    };
    const richGroup: GroupRecord = {
      id: 'g-rich',
      parentId: 'g1',
      label: 'DMZ',
      type: 'security-zone',
      attrs: { level: 3 },
      innerLayout: { algorithm: 'dagre', options: { direction: 'LR' } },
      expandPolicy: { mode: 'manual', expandPx: 600, collapsePx: 300, manualStickiness: 'persistent' },
      collapsedTemplate: 'summary-card',
      aggregateEdges: 'merge-all',
      emptyPolicy: 'auto-remove',
      zIndex: 4,
      visible: false,
    };

    doc.groups.push(richGroup);
    doc.graph.nodes.push(richNode);
    doc.graph.edges.push(richEdge);

    const crdt = new CrdtTopoDoc();
    const clock = createHlcClock('c-roundtrip', () => 10_000);
    const update = crdt.importDocument(doc, () => clock.tick());

    const peer = new CrdtTopoDoc();
    peer.mergeUpdate(update);
    const out = peer.toTopoDocument();

    expect(out.graph.nodes.find((n) => n.id === 'n-rich')).toEqual(richNode);
    expect(out.graph.edges.find((e) => e.id === 'e-rich')).toEqual(richEdge);
    expect(out.groups.find((g) => g.id === 'g-rich')).toEqual(richGroup);
  });

  it('clears stale optional fields and stale attrs on remove + re-add with the same ID', () => {
    const crdt = new CrdtTopoDoc();
    const clock = createHlcClock('c1', () => 1000);
    const next = () => clock.tick();

    crdt.importDocument(makeBaseDoc(), next);

    // Add rich node, edge, group
    crdt.applyAtomicOp(
      {
        op: 'group.add',
        group: {
          id: 'g-reuse',
          parentId: 'g1',
          label: 'Old Group',
          type: 'cluster',
          attrs: { oldGroupAttr: 'stale' },
          innerLayout: { algorithm: 'circular' },
          expandPolicy: { mode: 'manual', expandPx: 500, collapsePx: 250, manualStickiness: 'session' },
          collapsedTemplate: 'old-tpl',
          aggregateEdges: 'none',
          emptyPolicy: 'auto-remove',
          zIndex: 9,
          visible: false,
        },
      },
      next
    );
    crdt.applyAtomicOp(
      {
        op: 'node.add',
        node: {
          id: 'n-reuse',
          type: 'router',
          label: 'Old Node',
          groupId: 'g-reuse',
          rotation: 45,
          zIndex: 5,
          visible: false,
          ports: [{ id: 'p1', side: 'top' }],
          attrs: { oldAttr: 123 },
        },
      },
      next
    );
    crdt.applyAtomicOp(
      {
        op: 'edge.add',
        edge: {
          id: 'e-reuse',
          type: 'fiber',
          source: 'n-reuse',
          target: 'n1',
          sourcePort: 'p1',
          targetPort: 'p2',
          directed: true,
          label: 'Old Edge',
          zIndex: 8,
          attrs: { oldEdgeAttr: true },
        },
      },
      next
    );

    // Remove and re-add with minimal fields
    crdt.applyAtomicOp({ op: 'edge.remove', id: 'e-reuse' }, next);
    crdt.applyAtomicOp({ op: 'node.remove', id: 'n-reuse' }, next);
    crdt.applyAtomicOp({ op: 'group.remove', id: 'g-reuse' }, next);

    crdt.applyAtomicOp(
      {
        op: 'group.add',
        group: {
          id: 'g-reuse',
          parentId: null,
          type: 'default-group',
          attrs: { fresh: true },
          expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
          aggregateEdges: 'merge-by-type',
          emptyPolicy: 'keep',
        },
      },
      next
    );
    crdt.applyAtomicOp(
      {
        op: 'node.add',
        node: { id: 'n-reuse', type: 'server', groupId: null, attrs: { fresh: true } },
      },
      next
    );
    crdt.applyAtomicOp(
      {
        op: 'edge.add',
        edge: { id: 'e-reuse', type: 'link', source: 'n-reuse', target: 'n1', directed: false, attrs: {} },
      },
      next
    );

    const out = crdt.toTopoDocument();
    const node = out.graph.nodes.find((n) => n.id === 'n-reuse')!;
    expect(node).toEqual({ id: 'n-reuse', type: 'server', groupId: null, attrs: { fresh: true } });

    const edge = out.graph.edges.find((e) => e.id === 'e-reuse')!;
    expect(edge).toEqual({
      id: 'e-reuse',
      type: 'link',
      source: 'n-reuse',
      target: 'n1',
      directed: false,
      attrs: {},
    });

    const group = out.groups.find((g) => g.id === 'g-reuse')!;
    expect(group).toEqual({
      id: 'g-reuse',
      parentId: null,
      type: 'default-group',
      attrs: { fresh: true },
      expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    });
  });

  it('ignores older or equal HLC cells in mergeUpdate', () => {
    const doc = new CrdtTopoDoc();
    const clock = createHlcClock('c1', () => 2000);
    doc.importDocument(makeBaseDoc(), () => clock.tick());

    const staleCell: CrdtCell = {
      key: 'node:n1:label',
      value: 'STALE',
      deleted: false,
      hlc: { wall: 1000, logical: 0, clientId: 'c0' },
    };
    expect(doc.mergeUpdate({ cells: [staleCell] })).toEqual([]);
    expect(doc.toTopoDocument().graph.nodes.find((n) => n.id === 'n1')?.label).toBe('R1');
  });
});

describe('fast-check CRDT convergence properties', () => {
  const opArb = fc.oneof(
    fc.record({
      kind: fc.constant('label' as const),
      nodeId: fc.constantFrom('n1', 'n2', 'n3'),
      label: fc.string({ maxLength: 12 }),
    }),
    fc.record({
      kind: fc.constant('pos' as const),
      nodeId: fc.constantFrom('n1', 'n2', 'n3'),
      x: fc.integer({ min: -500, max: 500 }),
      y: fc.integer({ min: -500, max: 500 }),
    }),
    fc.record({
      kind: fc.constant('attr' as const),
      nodeId: fc.constantFrom('n1', 'n2'),
      key: fc.constantFrom('k1', 'k2', 'k3'),
      val: fc.oneof(fc.integer({ min: 0, max: 100 }), fc.boolean()),
    })
  );

  function applySampleOp(
    doc: CrdtTopoDoc,
    op:
      | { kind: 'label'; nodeId: string; label: string }
      | { kind: 'pos'; nodeId: string; x: number; y: number }
      | { kind: 'attr'; nodeId: string; key: string; val: number | boolean },
    next: () => ReturnType<ReturnType<typeof createHlcClock>['tick']>
  ): CrdtCell[] {
    if (op.kind === 'label') {
      return doc.applyAtomicOp({ op: 'node.update', id: op.nodeId, patch: { label: op.label } }, next);
    }
    if (op.kind === 'pos') {
      return doc.applyAtomicOp({ op: 'position.set', view: VIEW_KEY_NONE, id: op.nodeId, value: [op.x, op.y] }, next);
    }
    return doc.applyAtomicOp({ op: 'node.update', id: op.nodeId, patch: { attrs: { [op.key]: op.val } } }, next);
  }

  it('2-peer and 3-peer shuffled out-of-order mergeUpdate always converge to identical canonical docs', () => {
    fc.assert(
      fc.property(
        fc.array(opArb, { minLength: 1, maxLength: 10 }),
        fc.array(opArb, { minLength: 1, maxLength: 10 }),
        fc.array(opArb, { minLength: 0, maxLength: 8 }),
        fc.integer({ min: 1, max: 10_000 }),
        fc.integer({ min: 1, max: 10_000 }),
        (opsA, opsB, opsC, seed1, seed2) => {
          const base = makeBaseDoc();
          base.graph.nodes.push({ id: 'n3', type: 'server', label: 'S2', attrs: {}, groupId: null });

          const peerA = new CrdtTopoDoc();
          const peerB = new CrdtTopoDoc();
          const peerC = new CrdtTopoDoc();

          const initClock = createHlcClock('init', () => 1000);
          const initUpdate = peerA.importDocument(base, () => initClock.tick());
          peerB.mergeUpdate(initUpdate);
          peerC.mergeUpdate(initUpdate);

          let nowA = 2000;
          let nowB = 2000;
          let nowC = 2000;
          const clockA = createHlcClock('peer-a', () => nowA++);
          const clockB = createHlcClock('peer-b', () => nowB++);
          const clockC = createHlcClock('peer-c', () => nowC++);

          const cellsA = opsA.flatMap((op) => applySampleOp(peerA, op, () => clockA.tick()));
          const cellsB = opsB.flatMap((op) => applySampleOp(peerB, op, () => clockB.tick()));
          const cellsC = opsC.flatMap((op) => applySampleOp(peerC, op, () => clockC.tick()));

          const allCells = [...cellsA, ...cellsB, ...cellsC];
          // Deliver in different shuffled orders + duplicate delivery
          peerA.mergeUpdate({ cells: shuffleWithSeed([...cellsB, ...cellsC, ...allCells.slice(0, 2)], seed1) });
          peerB.mergeUpdate({ cells: shuffleWithSeed([...cellsC, ...cellsA, ...allCells.slice(-2)], seed2) });
          peerC.mergeUpdate({ cells: shuffleWithSeed([...cellsB, ...cellsA], seed1 ^ seed2) });

          const canonA = serializeDocumentCanonical(peerA.toTopoDocument());
          const canonB = serializeDocumentCanonical(peerB.toTopoDocument());
          const canonC = serializeDocumentCanonical(peerC.toTopoDocument());

          expect(canonA).toBe(canonB);
          expect(canonB).toBe(canonC);
        }
      ),
      { numRuns: 40 }
    );
  });

  it('encodeKeySegment/decodeKeySegment round-trips arbitrary strings', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (s) => {
        expect(decodeKeySegment(encodeKeySegment(s))).toBe(s);
      }),
      { numRuns: 80 }
    );
  });

  it('compareHlc defines a strict total order (reflexive, antisymmetric, transitive)', () => {
    const hlcArb = fc.record({
      wall: fc.integer({ min: 0, max: 5 }),
      logical: fc.integer({ min: 0, max: 5 }),
      clientId: fc.constantFrom('a', 'b', 'c'),
    });
    fc.assert(
      fc.property(hlcArb, hlcArb, hlcArb, (x, y, z) => {
        expect(compareHlc(x, x)).toBe(0);
        const xy = compareHlc(x, y);
        const yx = compareHlc(y, x);
        expect(Math.sign(xy) + Math.sign(yx)).toBe(0);
        if (xy <= 0 && compareHlc(y, z) <= 0) {
          expect(compareHlc(x, z)).toBeLessThanOrEqual(0);
        }
      }),
      { numRuns: 80 }
    );
  });
});

describe('YjsCollabAdapter lifecycle, undo cap, healing, and hub sync', () => {
  it('cleans up transport listeners when connect() fails and succeeds cleanly on retry', async () => {
    let attempts = 0;
    let activeUpdateListeners = 0;
    let activePresenceListeners = 0;
    let activeLeaveListeners = 0;
    let activeConnListeners = 0;

    const flakyTransport: CollabTransport = {
      connect: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('network down');
        return null;
      },
      disconnect: () => {},
      sendUpdate: () => {},
      sendPresence: () => {},
      onUpdate: () => {
        activeUpdateListeners += 1;
        return {
          dispose: () => {
            activeUpdateListeners -= 1;
          },
        };
      },
      onPresence: () => {
        activePresenceListeners += 1;
        return {
          dispose: () => {
            activePresenceListeners -= 1;
          },
        };
      },
      onPeerLeave: () => {
        activeLeaveListeners += 1;
        return {
          dispose: () => {
            activeLeaveListeners -= 1;
          },
        };
      },
      onConnectionChange: () => {
        activeConnListeners += 1;
        return {
          dispose: () => {
            activeConnListeners -= 1;
          },
        };
      },
      getOnlineClientIds: () => ['c1'],
    };

    const adapter = new YjsCollabAdapter({
      clientId: 'c1',
      user: { id: 'u1', name: 'Alice', color: '#38bdf8' },
      transport: flakyTransport,
    });

    await expect(adapter.connect(makeBaseDoc())).rejects.toThrow('network down');
    expect(adapter.status).toBe('offline');
    expect(activeUpdateListeners).toBe(0);
    expect(activePresenceListeners).toBe(0);
    expect(activeLeaveListeners).toBe(0);
    expect(activeConnListeners).toBe(0);

    await adapter.connect(makeBaseDoc());
    expect(adapter.status).toBe('live');
    expect(activeUpdateListeners).toBe(1);
    expect(activePresenceListeners).toBe(1);
    expect(activeLeaveListeners).toBe(1);
    expect(activeConnListeners).toBe(1);

    adapter.dispose();
    expect(activeUpdateListeners).toBe(0);
    expect(activePresenceListeners).toBe(0);
    expect(activeLeaveListeners).toBe(0);
    expect(activeConnListeners).toBe(0);
  });

  it('caps local undo and redo stacks at 200 entries', async () => {
    const hub = new InMemoryCollabHub();
    let now = 10_000;
    const adapter = new YjsCollabAdapter({
      clientId: 'c1',
      user: { id: 'u1', name: 'Alice', color: '#38bdf8' },
      transport: hub.createTransport('c1'),
      now: () => now,
      undoMergeWindowMs: 0,
    });
    await adapter.connect(makeBaseDoc());

    const total = 205;
    for (let i = 1; i <= total; i++) {
      now += 1000;
      adapter.pushLocal({
        txId: `tx-${i}`,
        label: `step-${i}`,
        origin: 'local',
        clientId: 'c1',
        hlc: { wall: now, logical: 0, clientId: 'c1' },
        ops: [
          {
            op: { op: 'node.update', id: 'n1', patch: { label: `L-${i}` } },
            inverse: { op: 'node.update', id: 'n1', patch: { label: i === 1 ? 'R1' : `L-${i - 1}` } },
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
    }

    let undone = 0;
    while (adapter.undoManager.undo()) undone += 1;
    expect(undone).toBe(200);
    // Oldest 5 entries were evicted, so undo stops at L-5
    expect(adapter.getDocumentSnapshot().graph.nodes.find((n) => n.id === 'n1')?.label).toBe('L-5');

    let redone = 0;
    while (adapter.undoManager.redo()) redone += 1;
    expect(redone).toBe(200);
    expect(adapter.getDocumentSnapshot().graph.nodes.find((n) => n.id === 'n1')?.label).toBe('L-205');

    adapter.dispose();
  });

  it('healStructuralAnomalies preserves group<->group and group<->node edges while removing true dangling edges', async () => {
    const hub = new InMemoryCollabHub();
    const issues: IntegrityIssue[] = [];
    const doc = makeBaseDoc();
    doc.groups.push({
      id: 'g2',
      parentId: null,
      label: 'G2',
      type: 'default-group',
      attrs: {},
      expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    });
    doc.graph.edges.push(
      { id: 'e-gn', type: 'link', source: 'g1', target: 'n1', directed: true, attrs: {} },
      { id: 'e-gg', type: 'link', source: 'g1', target: 'g2', directed: true, attrs: {} },
      { id: 'e-dangling', type: 'link', source: 'n1', target: 'ghost-node', directed: true, attrs: {} }
    );

    const adapter = new YjsCollabAdapter({
      clientId: 'a-elected',
      user: { id: 'u1', name: 'Alice', color: '#38bdf8' },
      transport: hub.createTransport('a-elected'),
      onIntegrityIssue: (issue) => issues.push(issue),
    });
    await adapter.connect(doc);

    const edgeIds = adapter
      .getDocumentSnapshot()
      .graph.edges.map((e) => e.id)
      .sort();
    expect(edgeIds).toEqual(['e-gg', 'e-gn', 'e1']);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.kind).toBe('dangling-edge');
    expect(issues[0]?.ids).toEqual(['e-dangling']);

    adapter.dispose();
  });

  it('syncs presence setLocal and document updates across peers via InMemoryCollabHub', async () => {
    const hub = new InMemoryCollabHub();
    const engA = createTopoEngine({ id: 'eng-a' });
    const engB = createTopoEngine({ id: 'eng-b' });
    engA.load(makeBaseDoc());

    const adapterA = new YjsCollabAdapter({
      clientId: 'peer-a',
      user: { id: 'u1', name: 'Alice', color: '#38bdf8' },
      transport: hub.createTransport('peer-a'),
      presenceThrottleMs: 0,
    });
    const adapterB = new YjsCollabAdapter({
      clientId: 'peer-b',
      user: { id: 'u2', name: 'Bob', color: '#22c55e' },
      transport: hub.createTransport('peer-b'),
      presenceThrottleMs: 0,
    });

    const syncedA = await adapterA.connect(engA.getDocument());
    const syncedB = await adapterB.connect(null);
    expect(serializeDocumentCanonical(syncedA)).toBe(serializeDocumentCanonical(syncedB));
    engB.load(syncedB);

    adapterA.presence.setLocal({ cursor: { x: 42, y: 84 }, selection: ['n1'] });
    expect(adapterB.presence.getAll().get('peer-a')?.cursor).toEqual({ x: 42, y: 84 });
    expect(adapterB.presence.getAll().get('peer-a')?.selection).toEqual(['n1']);

    adapterA.dispose();
    adapterB.dispose();
  });
});
