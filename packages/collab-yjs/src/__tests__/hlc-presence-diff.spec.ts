import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TOPO_PROTOCOL_VERSION,
  VIEW_KEY_NONE,
  type GroupRecord,
  type HlcTimestamp,
  type TopoDocument,
} from '@kaiyangjs/core';
import { decodeKeySegment, encodeKeySegment, stableEqual } from '../crdt-types';
import { diffDocumentsToAtomicOps } from '../doc-diff';
import { compareHlc, createHlcClock } from '../hlc';
import { DEFAULT_LEASE_TTL_MS, DEFAULT_PRESENCE_THROTTLE_MS, createPresenceChannel } from '../presence';

function makeGroup(overrides: Partial<GroupRecord> & { id: string }): GroupRecord {
  return {
    parentId: null,
    type: 'default-group',
    attrs: {},
    expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
    aggregateEdges: 'merge-by-type',
    emptyPolicy: 'keep',
    ...overrides,
  };
}

function makeDoc(overrides?: Partial<TopoDocument>): TopoDocument {
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'doc-diff-test',
    meta: {
      title: 'Diff Test',
      createdAt: '2026-12-08T00:00:00Z',
      updatedAt: '2026-12-08T00:00:00Z',
      revision: 1,
    },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n1', type: 'router', label: 'R1', attrs: { a: 1, b: 2 }, groupId: null },
        { id: 'n2', type: 'switch', label: 'S1', attrs: { zone: 'core' }, groupId: null },
      ],
      edges: [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: { bw: '10G' } }],
    },
    zoneDimensions: [],
    activeView: VIEW_KEY_NONE,
    groups: [makeGroup({ id: 'g1', label: 'Group 1' })],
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
    ...overrides,
  };
}

describe('hlc.ts', () => {
  it('compareHlc orders by wall -> logical -> clientId', () => {
    const base: HlcTimestamp = { wall: 1000, logical: 2, clientId: 'b' };

    expect(compareHlc(base, { ...base })).toBe(0);
    expect(compareHlc({ wall: 999, logical: 99, clientId: 'z' }, base)).toBeLessThan(0);
    expect(compareHlc({ wall: 1001, logical: 0, clientId: 'a' }, base)).toBeGreaterThan(0);

    expect(compareHlc({ wall: 1000, logical: 1, clientId: 'z' }, base)).toBeLessThan(0);
    expect(compareHlc({ wall: 1000, logical: 3, clientId: 'a' }, base)).toBeGreaterThan(0);

    expect(compareHlc({ wall: 1000, logical: 2, clientId: 'a' }, base)).toBeLessThan(0);
    expect(compareHlc({ wall: 1000, logical: 2, clientId: 'c' }, base)).toBeGreaterThan(0);
  });

  it('tickHlc stays strictly monotonic across equal wall, forward jump, and backward clock drift', () => {
    let now = 5000.9;
    const clock = createHlcClock('node-1', () => now);

    expect(clock.peek()).toEqual({ wall: 0, logical: 0, clientId: 'node-1' });

    const t1 = clock.tick();
    expect(t1).toEqual({ wall: 5000, logical: 0, clientId: 'node-1' });
    expect(clock.peek()).toEqual(t1);

    // Same wall ms increments logical
    const t2 = clock.tick();
    expect(t2).toEqual({ wall: 5000, logical: 1, clientId: 'node-1' });
    expect(compareHlc(t1, t2)).toBeLessThan(0);

    // Backward physical clock drift keeps lastWall and increments logical
    now = 4200;
    const t3 = clock.tick();
    expect(t3).toEqual({ wall: 5000, logical: 2, clientId: 'node-1' });
    expect(compareHlc(t2, t3)).toBeLessThan(0);

    // Forward physical clock resets logical to 0
    now = 6000;
    const t4 = clock.tick();
    expect(t4).toEqual({ wall: 6000, logical: 0, clientId: 'node-1' });
    expect(compareHlc(t3, t4)).toBeLessThan(0);
  });

  it('receiveHlc handles remote-ahead, local-ahead, equal-wall, and physical-ahead cases', () => {
    let now = 1000;
    const clock = createHlcClock('local', () => now);

    // Case 1: remote wall ahead of both physical and local
    const r1 = clock.receive({ wall: 2500, logical: 4, clientId: 'remote' });
    expect(r1).toEqual({ wall: 2500, logical: 5, clientId: 'local' });

    // Case 2: equal wall with remote logical higher
    const r2 = clock.receive({ wall: 2500, logical: 10, clientId: 'remote' });
    expect(r2).toEqual({ wall: 2500, logical: 11, clientId: 'local' });

    // Case 3: equal wall with local logical higher
    const r3 = clock.receive({ wall: 2500, logical: 3, clientId: 'remote' });
    expect(r3).toEqual({ wall: 2500, logical: 12, clientId: 'local' });

    // Case 4: remote wall behind local wall (clock drift on remote)
    const r4 = clock.receive({ wall: 1200, logical: 99, clientId: 'remote' });
    expect(r4).toEqual({ wall: 2500, logical: 13, clientId: 'local' });

    // Case 5: physical clock ahead of both local and remote
    now = 3000;
    const r5 = clock.receive({ wall: 2999, logical: 50, clientId: 'remote' });
    expect(r5).toEqual({ wall: 3000, logical: 0, clientId: 'local' });
  });
});

describe('presence.ts', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('throttles high-frequency updates and flushes trailing timer', () => {
    vi.useFakeTimers();
    const broadcasts: Array<{ cursor: { x: number; y: number } | null; preview?: boolean }> = [];
    const ch = createPresenceChannel({
      clientId: 'c1',
      user: { id: 'u1', name: 'Alice', color: '#38bdf8' },
      initialViewKey: VIEW_KEY_NONE,
      throttleMs: DEFAULT_PRESENCE_THROTTLE_MS,
      now: () => Date.now(),
      onBroadcastLocal: (st) => {
        broadcasts.push({
          cursor: st.cursor,
          preview: Boolean(st.draggingPreview),
        });
      },
    });

    ch.setLocal({ cursor: { x: 1, y: 1 } });
    expect(ch.broadcastCount).toBe(1);

    vi.advanceTimersByTime(10);
    ch.setLocal({ cursor: { x: 2, y: 2 } });
    ch.setLocal({ cursor: { x: 3, y: 3 } });
    ch.setLocal({ viewport: { x: 10, y: 20, width: 800, height: 600 } });
    expect(ch.broadcastCount).toBe(1);

    // Trailing timer fires at throttleMs boundary (40ms remaining)
    vi.advanceTimersByTime(39);
    expect(ch.broadcastCount).toBe(1);

    vi.advanceTimersByTime(1);
    expect(ch.broadcastCount).toBe(2);
    expect(broadcasts[1]?.cursor).toEqual({ x: 3, y: 3 });

    // Clearing draggingPreview removes the property
    ch.setLocal({ draggingPreview: { n1: [10, 20] } });
    expect(ch.getAll().get('c1')?.draggingPreview).toBeDefined();
    ch.setLocal({ draggingPreview: undefined });
    expect('draggingPreview' in (ch.getAll().get('c1') ?? {})).toBe(false);

    ch.dispose?.();
  });

  it('broadcasts non-high-frequency fields immediately and clears pending trailing timer', () => {
    vi.useFakeTimers();
    const sent: Array<{ selection: string[]; viewKey: string; cursor: { x: number; y: number } | null }> = [];
    const ch = createPresenceChannel({
      clientId: 'c1',
      user: { id: 'u1', name: 'Alice', color: '#38bdf8' },
      initialViewKey: VIEW_KEY_NONE,
      throttleMs: 100,
      now: () => Date.now(),
      onBroadcastLocal: (st) => {
        sent.push({ selection: st.selection, viewKey: st.viewKey, cursor: st.cursor });
      },
    });

    ch.setLocal({ cursor: { x: 5, y: 5 } });
    expect(ch.broadcastCount).toBe(1);

    vi.advanceTimersByTime(20);
    ch.setLocal({ cursor: { x: 9, y: 9 } }); // queued on trailing timer
    expect(ch.broadcastCount).toBe(1);

    // Non-high-freq updates bypass throttle immediately
    ch.setLocal({ selection: ['n1'] });
    expect(ch.broadcastCount).toBe(2);
    expect(sent[1]).toEqual({ selection: ['n1'], viewKey: VIEW_KEY_NONE, cursor: { x: 9, y: 9 } });

    ch.setLocal({ viewKey: 'zone:region' });
    expect(ch.broadcastCount).toBe(3);

    ch.setLocal({ leases: [{ id: 'n1', expiresAt: Date.now() + 5000 }] });
    expect(ch.broadcastCount).toBe(4);

    // Advancing timers should NOT emit a redundant trailing broadcast
    vi.advanceTimersByTime(200);
    expect(ch.broadcastCount).toBe(4);

    ch.dispose?.();
  });

  it('flushLocal flushes pending high-frequency update and is a no-op when clean', () => {
    vi.useFakeTimers();
    const ch = createPresenceChannel({
      clientId: 'c1',
      user: { id: 'u1', name: 'Alice', color: '#f00' },
      initialViewKey: VIEW_KEY_NONE,
      throttleMs: 80,
      now: () => Date.now(),
    });

    ch.flushLocal();
    expect(ch.broadcastCount).toBe(0);

    ch.setLocal({ cursor: { x: 1, y: 1 } });
    expect(ch.broadcastCount).toBe(1);

    vi.advanceTimersByTime(10);
    ch.setLocal({ cursor: { x: 2, y: 2 } });
    expect(ch.broadcastCount).toBe(1);

    ch.flushLocal();
    expect(ch.broadcastCount).toBe(2);

    ch.flushLocal();
    expect(ch.broadcastCount).toBe(2);

    vi.advanceTimersByTime(200);
    expect(ch.broadcastCount).toBe(2);

    ch.dispose?.();
  });

  it('prunes expired leases on acquireLease and tracks remote leases and soft locks', () => {
    let now = 10_000;
    const ch = createPresenceChannel({
      clientId: 'c1',
      user: { id: 'u1', name: 'Alice', color: '#0f0' },
      initialViewKey: VIEW_KEY_NONE,
      now: () => now,
    });

    expect(ch.acquireLease(['n1'], 1000)).toBe(true);
    expect(ch.acquireLease(['n2'])).toBe(true);
    const leasesAfterSecond = ch.getAll().get('c1')?.leases ?? [];
    expect(leasesAfterSecond.find((l) => l.id === 'n1')?.expiresAt).toBe(11_000);
    expect(leasesAfterSecond.find((l) => l.id === 'n2')?.expiresAt).toBe(10_000 + DEFAULT_LEASE_TTL_MS);

    // Advance past n1 expiry; re-acquiring n3 prunes expired n1
    now = 11_000;
    expect(ch.acquireLease(['n3'], 2000)).toBe(true);
    const pruned = ch.getAll().get('c1')?.leases ?? [];
    expect(pruned.map((l) => l.id).sort()).toEqual(['n2', 'n3']);

    // Remote active lease blocks local acquire until it expires
    ch.applyRemoteState({
      clientId: 'c2',
      user: { id: 'u2', name: 'Bob', color: '#00f' },
      viewKey: VIEW_KEY_NONE,
      cursor: null,
      selection: [],
      dragging: ['n9'],
      leases: [{ id: 'n9', expiresAt: now + 500 }],
    });
    expect(ch.getActiveLeaseOwner('n9')).toBe('c2');
    expect(ch.acquireLease(['n9'])).toBe(false);
    expect(ch.getSoftLockHolders('n9')).toEqual(['c2']);

    // Ignore self in applyRemoteState / removePeer
    const changed: string[][] = [];
    ch.onChange((ids) => changed.push(ids));
    ch.applyRemoteState({
      clientId: 'c1',
      user: { id: 'u1', name: 'Spoof', color: '#000' },
      viewKey: VIEW_KEY_NONE,
      cursor: null,
      selection: [],
      dragging: [],
    });
    ch.removePeer('c1');
    expect(changed).toHaveLength(0);

    // Once remote lease expires, local client can acquire it
    now += 500;
    expect(ch.getActiveLeaseOwner('n9')).toBeNull();
    expect(ch.acquireLease(['n9'])).toBe(true);

    // Release single lease vs all leases
    ch.releaseLease(['n9']);
    expect((ch.getAll().get('c1')?.leases ?? []).some((l) => l.id === 'n9')).toBe(false);
    ch.releaseLease();
    expect(ch.getAll().get('c1')?.leases).toEqual([]);

    ch.removePeer('c2');
    expect(ch.getSoftLockHolders('n9')).toEqual([]);

    ch.dispose?.();
  });

  it('dispose clears pending trailing timers and removes listeners', () => {
    vi.useFakeTimers();
    const listener = vi.fn();
    const ch = createPresenceChannel({
      clientId: 'c1',
      user: { id: 'u1', name: 'Alice', color: '#38bdf8' },
      initialViewKey: VIEW_KEY_NONE,
      throttleMs: 100,
      now: () => Date.now(),
    });
    ch.onChange(listener);

    ch.setLocal({ cursor: { x: 1, y: 1 } });
    expect(ch.broadcastCount).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(10);
    ch.setLocal({ cursor: { x: 2, y: 2 } });
    expect(ch.broadcastCount).toBe(1);

    ch.dispose?.();
    vi.advanceTimersByTime(500);
    expect(ch.broadcastCount).toBe(1);

    ch.applyRemoteState({
      clientId: 'c2',
      user: { id: 'u2', name: 'Bob', color: '#fff' },
      viewKey: VIEW_KEY_NONE,
      cursor: null,
      selection: [],
      dragging: [],
    });
    expect(listener).toHaveBeenCalledTimes(2); // only the 2 calls before dispose
  });
});

describe('doc-diff.ts', () => {
  it('produces 0 spurious ops when attrs differ only by key order', () => {
    const before = makeDoc();
    const after = makeDoc();
    after.graph.nodes[0]!.attrs = { b: 2, a: 1 };
    after.graph.nodes[0]!.attrs.nested = { z: true, a: [1, 2] };
    before.graph.nodes[0]!.attrs.nested = { a: [1, 2], z: true };

    expect(diffDocumentsToAtomicOps(before, after)).toEqual([]);
  });

  it('diffs node, edge, and group add/update/remove and marks deleted optional fields as undefined', () => {
    const before = makeDoc();
    before.graph.nodes[0]!.rotation = 45;
    before.graph.nodes[0]!.zIndex = 3;

    const after = makeDoc();
    after.groups.push(makeGroup({ id: 'g2', label: 'Group 2' }));
    after.groups[0] = makeGroup({ id: 'g1', label: 'Group 1 Renamed' });
    after.graph.nodes[0] = { id: 'n1', type: 'router', attrs: { a: 1, b: 9 }, groupId: 'g1' };
    after.graph.nodes.push({ id: 'n3', type: 'server', attrs: {}, groupId: 'g2' });
    after.graph.edges[0] = { ...after.graph.edges[0]!, label: 'uplink', attrs: { bw: '40G' } };
    after.graph.edges.push({ id: 'e2', type: 'link', source: 'n2', target: 'n3', directed: true, attrs: {} });

    const ops = diffDocumentsToAtomicOps(before, after);
    expect(ops.some((o) => o.op === 'group.add' && o.group.id === 'g2')).toBe(true);
    expect(ops.some((o) => o.op === 'group.update' && o.id === 'g1' && o.patch.label === 'Group 1 Renamed')).toBe(true);
    expect(ops.some((o) => o.op === 'node.add' && o.node.id === 'n3')).toBe(true);

    const n1Update = ops.find((o) => o.op === 'node.update' && o.id === 'n1');
    expect(n1Update).toBeDefined();
    if (n1Update?.op === 'node.update') {
      expect('label' in n1Update.patch && n1Update.patch.label === undefined).toBe(true);
      expect('rotation' in n1Update.patch && n1Update.patch.rotation === undefined).toBe(true);
      expect('zIndex' in n1Update.patch && n1Update.patch.zIndex === undefined).toBe(true);
    }

    expect(ops.some((o) => o.op === 'edge.update' && o.id === 'e1' && o.patch.label === 'uplink')).toBe(true);
    expect(ops.some((o) => o.op === 'edge.add' && o.edge.id === 'e2')).toBe(true);
  });

  it('preserves group-endpoint edges and removes dangling beforeEdges before node.remove', () => {
    const before = makeDoc();
    before.groups.push(makeGroup({ id: 'g2' }));
    before.graph.edges.push(
      { id: 'e-gn', type: 'link', source: 'g1', target: 'n1', directed: true, attrs: {} },
      { id: 'e-gg', type: 'link', source: 'g1', target: 'g2', directed: true, attrs: {} }
    );

    const after = makeDoc();
    after.groups.push(makeGroup({ id: 'g2' }));
    // Remove n2 so e1 becomes dangling in after.graph.edges (simulate unhealed CRDT state)
    after.graph.nodes = after.graph.nodes.filter((n) => n.id !== 'n2');
    after.graph.edges.push(
      { id: 'e-gn', type: 'link', source: 'g1', target: 'n1', directed: true, attrs: {} },
      { id: 'e-gg', type: 'link', source: 'g1', target: 'g2', directed: true, attrs: {} },
      { id: 'e-ghost', type: 'link', source: 'n1', target: 'missing', directed: true, attrs: {} }
    );

    const ops = diffDocumentsToAtomicOps(before, after);
    const removeEdgeIdx = ops.findIndex((o) => o.op === 'edge.remove' && o.id === 'e1');
    const removeNodeIdx = ops.findIndex((o) => o.op === 'node.remove' && o.id === 'n2');
    expect(removeEdgeIdx).toBeGreaterThanOrEqual(0);
    expect(removeNodeIdx).toBeGreaterThan(removeEdgeIdx);

    // Group-endpoint edges untouched; ghost edge (not in before) skipped
    expect(ops.some((o) => o.op === 'edge.remove' && (o.id === 'e-gn' || o.id === 'e-gg'))).toBe(false);
    expect(ops.some((o) => o.op === 'edge.add' && o.edge.id === 'e-ghost')).toBe(false);
  });

  it('diffs view positions, pinned, edgeRoutes, zoneFrames, groupFrames, groupUi, and metadata', () => {
    const before = makeDoc();
    const after = makeDoc();
    const afterView = after.views[VIEW_KEY_NONE]!;
    afterView.positions = { n1: [150, 200] }; // n1 moved, n2 removed
    afterView.pinned = { n1: { kind: 'hard', source: 'user', at: { wall: 1, logical: 0, clientId: 'c1' } } };
    afterView.edgeRoutes = {
      e1: { mode: 'manual-bends', bends: [{ t: 0, n: 0, absolute: { x: 200, y: 150 }, smooth: false }] },
    };
    afterView.zoneFrames = {
      core: { frame: { x: 0, y: 0, width: 400, height: 300 }, locked: true },
    };
    afterView.groupFrames = {
      g1: { offset: { x: 10, y: 10 }, manualSize: { width: 200, height: 150 } },
    };
    afterView.groupUi = { g1: { state: 'collapsed' } };
    after.views['zone:env'] = {
      ...afterView,
      viewKey: 'zone:env',
    };
    after.activeView = 'zone:env';
    after.theme = { ...after.theme, themeId: 'light' };
    after.extensions = { myPlugin: { enabled: true } };

    const ops = diffDocumentsToAtomicOps(before, after);
    expect(ops.some((o) => o.op === 'view.create' && o.value.viewKey === 'zone:env')).toBe(true);
    expect(ops.some((o) => o.op === 'position.set' && o.id === 'n1' && o.value?.[0] === 150)).toBe(true);
    expect(ops.some((o) => o.op === 'position.set' && o.id === 'n2' && o.value === null)).toBe(true);
    expect(ops.some((o) => o.op === 'pin.set' && o.id === 'n1' && o.value?.kind === 'hard')).toBe(true);
    expect(ops.some((o) => o.op === 'route.set' && o.id === 'e1')).toBe(true);
    expect(ops.some((o) => o.op === 'zoneFrame.set' && o.zoneKey === 'core')).toBe(true);
    expect(ops.some((o) => o.op === 'groupFrame.set' && o.id === 'g1')).toBe(true);
    expect(ops.some((o) => o.op === 'groupUi.set' && o.id === 'g1' && o.value?.state === 'collapsed')).toBe(true);
    expect(ops.some((o) => o.op === 'doc.activeView.set' && o.value === 'zone:env')).toBe(true);
    expect(ops.some((o) => o.op === 'theme.set' && o.value.themeId === 'light')).toBe(true);
    expect(ops.some((o) => o.op === 'extension.set' && o.plugin === 'myPlugin')).toBe(true);
  });
});

describe('crdt-types.ts', () => {
  it('round-trips encodeKeySegment and decodeKeySegment including special characters', () => {
    const samples = ['plain', 'a:b/c d%e#f', 'zone:prod/east?x=1&y=2', '100%', '节点:核心#1'];
    for (const s of samples) {
      const encoded = encodeKeySegment(s);
      expect(encoded.includes(':')).toBe(false);
      expect(decodeKeySegment(encoded)).toBe(s);
    }
  });

  it('decodeKeySegment returns malformed percent-encoding safely without throwing URIError', () => {
    expect(() => decodeKeySegment('%E0%A4%A')).not.toThrow();
    expect(decodeKeySegment('%E0%A4%A')).toBe('%E0%A4%A');
    expect(decodeKeySegment('%')).toBe('%');
  });

  it('stableEqual compares primitives, arrays, and nested objects independently of key order', () => {
    expect(stableEqual(1, 1)).toBe(true);
    expect(stableEqual(Number.NaN, Number.NaN)).toBe(true);
    expect(stableEqual(0, -0)).toBe(false);
    expect(stableEqual(null, null)).toBe(true);
    expect(stableEqual(null, {})).toBe(false);
    expect(stableEqual('a', 'b')).toBe(false);

    expect(stableEqual([1, { a: 2, b: 3 }], [1, { b: 3, a: 2 }])).toBe(true);
    expect(stableEqual([1, 2], [2, 1])).toBe(false);
    expect(stableEqual([1, 2], [1, 2, 3])).toBe(false);

    expect(stableEqual({ x: { c: 3, d: [true, null] }, y: 'ok' }, { y: 'ok', x: { d: [true, null], c: 3 } })).toBe(
      true
    );
    expect(stableEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false);
  });
});
