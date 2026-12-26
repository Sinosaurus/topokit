import { describe, expect, it } from 'vitest';
import {
  TOPO_PROTOCOL_VERSION,
  VIEW_KEY_NONE,
  type ChangeSet,
  type EngineStateReadonly,
  type LayoutRequest,
  type NodeRecord,
  type TopoDocument,
  type ZoneDimensionDefinition,
} from '@kaiyangjs/core';
import { runDocumentIncrementalLayout, runDocumentLayout, runSubgraphLayout } from '../doc-layout';
import { createMulberry32, rebaseAndApplyLayout, runIncrementalLayout } from '../incremental-core';
import {
  collectVisibleLayoutNodes,
  lookupInjectedZone,
  packTreemapBlocks,
  readRawAttrByPath,
  resolveLocalNodeZoneKey,
} from '../zone-layout-helpers';

function makeZoneDoc(dim: ZoneDimensionDefinition): TopoDocument {
  const vk = `zone:${dim.id}`;
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'doc-zone-layout',
    meta: { createdAt: '2026-12-08T00:00:00Z', updatedAt: '2026-12-08T00:00:00Z', revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n1', type: 'server', label: 'A1', attrs: { env: 'prod', cpu: 20, tags: ['z2', 'z1'] }, groupId: null },
        { id: 'n2', type: 'server', label: 'A2', attrs: { env: 'prod', cpu: 55 }, groupId: null },
        { id: 'n3', type: 'server', label: 'B1', attrs: { env: 'stage', cpu: 85 }, groupId: null },
        { id: 'n4', type: 'server', label: 'B2', attrs: { env: 'stage', cpu: 15 }, groupId: null },
        { id: 'n5', type: 'server', label: 'U1', attrs: {}, groupId: null },
      ],
      edges: [
        { id: 'e-prod', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} },
        { id: 'e-stage', type: 'link', source: 'n3', target: 'n4', directed: true, attrs: {} },
        { id: 'e-cross', type: 'link', source: 'n2', target: 'n3', directed: true, attrs: {} },
      ],
    },
    zoneDimensions: [dim],
    activeView: vk,
    groups: [],
    views: {
      [vk]: {
        viewKey: vk,
        positions: {
          n1: [5000, 5000],
          n2: [100, 100],
          n3: [400, 100],
          n4: [400, 260],
          n5: [700, 100],
        },
        pinned: {},
        layoutSpec: {
          root: { algorithm: 'dagre' },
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
      [VIEW_KEY_NONE]: {
        viewKey: VIEW_KEY_NONE,
        positions: { n1: [100, 100], n2: [300, 100], n3: [500, 100], n4: [700, 100], n5: [900, 100] },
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

function makeEnvDim(overrides?: Partial<ZoneDimensionDefinition>): ZoneDimensionDefinition {
  return {
    id: 'env',
    label: 'Environment',
    resolver: { resolver: 'attr-value', params: { path: 'attrs.env', normalize: 'lowercase' } },
    unmatched: 'other-zone',
    multiValue: 'first',
    zoneOrder: ['prod', 'stage'],
    arrangement: { kind: 'row' },
    innerLayout: { algorithm: 'dagre' },
    padding: 36,
    gap: 56,
    growAnchor: 'top-left',
    emptyPolicy: 'keep-empty',
    compactOnShrink: false,
    ...overrides,
  };
}

describe('zone-layout-helpers.ts', () => {
  it('readRawAttrByPath handles built-in fields, nested objects, array indices, missing keys, and null traversal', () => {
    const node: NodeRecord = {
      id: 'srv-1',
      type: 'server',
      label: 'Primary',
      groupId: null,
      attrs: {
        ips: ['10.0.0.1', '10.0.0.2'],
        nested: { deep: { value: 42 }, empty: null },
        flag: true,
      },
    };

    expect(readRawAttrByPath(node, 'id')).toBe('srv-1');
    expect(readRawAttrByPath(node, 'type')).toBe('server');
    expect(readRawAttrByPath(node, 'label')).toBe('Primary');
    expect(readRawAttrByPath(node, 'attrs.ips.0')).toBe('10.0.0.1');
    expect(readRawAttrByPath(node, 'ips.1')).toBe('10.0.0.2');
    expect(readRawAttrByPath(node, 'attrs.ips.9')).toBeUndefined();
    expect(readRawAttrByPath(node, 'attrs.nested.deep.value')).toBe(42);
    expect(readRawAttrByPath(node, 'attrs.nested.empty.child')).toBeUndefined();
    expect(readRawAttrByPath(node, 'attrs.flag.sub')).toBeUndefined();
    expect(readRawAttrByPath(node, 'attrs.missing.key')).toBeUndefined();
  });

  it('resolveLocalNodeZoneKey sorts deterministically for multiValue highest-priority and supports attr-range', () => {
    const node: NodeRecord = {
      id: 'n1',
      type: 'server',
      groupId: null,
      attrs: { tags: ['  Z3 ', 'z2', 'z1'], cpu: 72 },
    };

    const dimFirst = makeEnvDim({
      resolver: { resolver: 'attr-value', params: { path: 'attrs.tags', normalize: 'lowercase' } },
      multiValue: 'first',
      zoneOrder: ['z1', 'z2'],
    });
    expect(resolveLocalNodeZoneKey(node, dimFirst)).toBe('z3');

    const dimPriority = makeEnvDim({
      resolver: { resolver: 'attr-value', params: { path: 'attrs.tags', normalize: 'lowercase' } },
      multiValue: 'highest-priority',
      zoneOrder: ['z1', 'z2'],
    });
    expect(resolveLocalNodeZoneKey(node, dimPriority)).toBe('z1');

    const dimRange = makeEnvDim({
      resolver: {
        resolver: 'attr-range',
        params: { path: 'attrs.cpu', breaks: [30, 70], labels: ['low', 'mid', 'high'] },
      },
    });
    expect(resolveLocalNodeZoneKey(node, dimRange)).toBe('high');

    const dimRangeNoLabel = makeEnvDim({
      resolver: { resolver: 'attr-range', params: { path: 'attrs.cpu', breaks: [30, 70] } },
    });
    expect(resolveLocalNodeZoneKey(node, dimRangeNoLabel)).toBe('range-2');
  });

  it('collectVisibleLayoutNodes filters hidden nodes and descendants of hidden groups', () => {
    const doc = makeZoneDoc(makeEnvDim());
    doc.groups = [
      {
        id: 'g-parent',
        parentId: null,
        type: 'default-group',
        attrs: {},
        visible: false,
        expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
      {
        id: 'g-child',
        parentId: 'g-parent',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
    ];
    doc.graph.nodes[0]!.groupId = 'g-child';
    doc.graph.nodes[1]!.visible = false;

    const visible = collectVisibleLayoutNodes(doc).map((n) => n.id);
    expect(visible).toEqual(['n3', 'n4', 'n5']);
    expect(collectVisibleLayoutNodes(doc, true)).toHaveLength(5);
  });

  it('lookupInjectedZone handles Map, Record, missing entries, and undefined', () => {
    expect(lookupInjectedZone(undefined, 'n1')).toEqual({ found: false, zoneKey: null });
    expect(lookupInjectedZone(new Map([['n1', 'prod']]), 'n1')).toEqual({ found: true, zoneKey: 'prod' });
    expect(lookupInjectedZone(new Map(), 'n1')).toEqual({ found: true, zoneKey: null });
    expect(lookupInjectedZone({ n1: 'stage' }, 'n1')).toEqual({ found: true, zoneKey: 'stage' });
    expect(lookupInjectedZone({}, 'n1')).toEqual({ found: true, zoneKey: null });
  });

  it('packTreemapBlocks packs multiple blocks deterministically without overlapping', () => {
    const blocks = [
      { key: 'z-a', localPos: {}, width: 300, height: 200, weight: 5 },
      { key: 'z-b', localPos: {}, width: 220, height: 180, weight: 3 },
      { key: 'z-c', localPos: {}, width: 180, height: 160, weight: 2 },
    ];
    const p1 = packTreemapBlocks(blocks, { x: 100, y: 100 }, 40);
    const p2 = packTreemapBlocks(blocks, { x: 100, y: 100 }, 40);
    expect(p1).toEqual(p2);

    const rects = blocks.map((b) => ({ ...p1.get(b.key)!, w: b.width, h: b.height }));
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        const overlapX = a.x < b.x + b.w && b.x < a.x + a.w;
        const overlapY = a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });
});

describe('doc-layout.ts', () => {
  it('excludes hard-pinned outlier nodes from zone auto bbox expansion', () => {
    const doc = makeZoneDoc(makeEnvDim());
    const view = doc.views[doc.activeView]!;
    view.pinned.n1 = { kind: 'hard', source: 'user', at: { wall: 1, logical: 0, clientId: 'c1' } };
    view.positions.n1 = [5000, 5000];

    const pos = runDocumentLayout(doc, { respectHardPins: true, origin: { x: 120, y: 100 } });
    // Hard-pinned n1 stays exactly where pinned
    expect(pos.n1).toEqual([5000, 5000]);
    // Neighboring zones are NOT stretched to x=5000 because n1 was excluded from bbox calc
    expect(pos.n3![0]).toBeLessThan(1500);
    expect(pos.n2![0]).toBeLessThan(1000);
  });

  it('buckets multi-zone edges cleanly and produces deterministic layouts across arrangements', () => {
    const arrangements: ZoneDimensionDefinition['arrangement'][] = [
      { kind: 'row' },
      { kind: 'column' },
      { kind: 'grid', columns: 2 },
      { kind: 'treemap', weight: { path: 'attrs.cpu' } },
      { kind: 'manual' },
    ];
    for (const arrangement of arrangements) {
      const doc = makeZoneDoc(makeEnvDim({ arrangement }));
      if (arrangement.kind === 'manual') {
        doc.views[doc.activeView]!.zoneFrames = {
          prod: { frame: { x: 50, y: 50, width: 320, height: 220 }, locked: true },
        };
      }
      const a = runDocumentLayout(doc, { algorithm: 'dagre' });
      const b = runDocumentLayout(doc, { algorithm: 'dagre' });
      expect(a).toEqual(b);
      expect(Object.keys(a).sort()).toEqual(['n1', 'n2', 'n3', 'n4', 'n5']);
      for (const [x, y] of Object.values(a)) {
        expect(Number.isFinite(x)).toBe(true);
        expect(Number.isFinite(y)).toBe(true);
      }
    }
  });

  it('handles unmatched hidden/outside policies and maxZones tail folding', () => {
    const hiddenDoc = makeZoneDoc(makeEnvDim({ unmatched: 'hidden' }));
    expect(runDocumentLayout(hiddenDoc).n5).toBeUndefined();

    const outsideDoc = makeZoneDoc(makeEnvDim({ unmatched: 'outside' }));
    const outsidePos = runDocumentLayout(outsideDoc);
    expect(outsidePos.n5).toBeDefined();
    expect(outsidePos.n5![1]).toBeGreaterThan(outsidePos.n2![1]);

    const foldedDoc = makeZoneDoc(
      makeEnvDim({
        resolver: { resolver: 'attr-value', params: { path: 'attrs.env', maxZones: 2 } },
      })
    );
    const injectedPos = runDocumentLayout(foldedDoc, {
      nodeZones: { n1: 'z1', n2: 'z1', n3: 'z2', n4: 'z2', n5: null },
    });
    expect(Object.keys(injectedPos)).toHaveLength(5);
  });

  it('runSubgraphLayout keeps unselected nodes untouched and avoids obstacle overlap', () => {
    const doc = makeZoneDoc(makeEnvDim());
    doc.activeView = VIEW_KEY_NONE;
    const view = doc.views[VIEW_KEY_NONE]!;
    view.positions = { n1: [100, 100], n2: [120, 100], n3: [100, 100], n4: [600, 400], n5: [800, 400] };
    view.pinned = { n1: { kind: 'hard', source: 'user', at: { wall: 1, logical: 0, clientId: 'c1' } } };

    const res = runSubgraphLayout(doc, ['n1', 'n2'], { algorithm: 'grid', avoidOverlap: true, respectHardPins: true });
    expect(Object.keys(res).sort()).toEqual(['n1', 'n2']);
    expect(res.n1).toEqual([100, 100]);
    expect(Number.isFinite(res.n2![0])).toBe(true);
    expect(Number.isFinite(res.n2![1])).toBe(true);
  });

  it('runDocumentIncrementalLayout places overlapping and missing nodes while keeping anchors fixed', () => {
    const doc = makeZoneDoc(makeEnvDim());
    doc.activeView = VIEW_KEY_NONE;
    const view = doc.views[VIEW_KEY_NONE]!;
    view.positions = { n1: [100, 100], n2: [100, 100], n3: [600, 100], n4: [850, 100] }; // n5 missing, n2 overlaps n1

    const moved = runDocumentIncrementalLayout(doc, { maxDisplacement: 200, stability: 0.7 });
    expect(moved.n1).toBeUndefined();
    expect(moved.n2).toBeDefined();
    expect(moved.n5).toBeDefined();
    expect(Math.hypot(moved.n2![0] - 100, moved.n2![1] - 100)).toBeLessThanOrEqual(200.01);
  });
});

describe('incremental-core.ts', () => {
  function makeReq(overrides?: Partial<LayoutRequest>): LayoutRequest {
    return {
      jobId: 'job-1',
      baseRevision: 1,
      viewKey: VIEW_KEY_NONE,
      mode: 'incremental',
      seed: 42,
      constraints: [],
      timeoutMs: 5000,
      spec: {
        root: { algorithm: 'grid' },
        incremental: {
          neighborhoodHops: 1,
          maxDisplacement: 30,
          stability: 0.85,
          fullRelayoutRatio: 0.3,
          compactOnRemove: false,
        },
      },
      graph: {
        nodeIds: ['a', 'b', 'c'],
        positions: new Float64Array([0, 0, 10, 0, Number.NaN, Number.NaN]),
        sizes: new Float32Array([100, 60, 100, 60, 100, 60]),
        edgeSource: new Uint32Array([0]),
        edgeTarget: new Uint32Array([1]),
        pinKind: new Uint8Array([2, 0, 0]),
        pinStrength: new Float32Array([1, 0, 0]),
        dirty: new Uint8Array([1, 1, 1]),
        containerOf: new Int32Array([-1, -1, -1]),
        containers: [],
      },
      ...overrides,
    };
  }

  it('clamps displacement to maxDisplacement, keeps hard-pinned nodes fixed, and places disconnected additions', () => {
    const req = makeReq();
    const res1 = runIncrementalLayout(req);
    const res2 = runIncrementalLayout(req);
    expect(Array.from(res1.positions)).toEqual(Array.from(res2.positions));

    // Hard-pinned node 'a' never moves
    expect([res1.positions[0], res1.positions[1]]).toEqual([0, 0]);
    // Node 'b' overlaps 'a' heavily, yet displacement is clamped <= maxDisplacement (30)
    const dispB = Math.hypot(res1.positions[2]! - 10, res1.positions[3]!);
    expect(dispB).toBeLessThanOrEqual(30.01);
    // Disconnected new node 'c' gets finite coords
    expect(Number.isFinite(res1.positions[4])).toBe(true);
    expect(Number.isFinite(res1.positions[5])).toBe(true);
  });

  it('higher stability keeps movable nodes closer to their original coordinates', () => {
    const reqLow = makeReq();
    reqLow.graph.pinKind = new Uint8Array([0, 0, 0]);
    reqLow.graph.positions = new Float64Array([0, 0, 400, 0, 800, 0]);
    reqLow.spec.incremental.maxDisplacement = 300;
    reqLow.spec.incremental.stability = 0.05;

    const reqHigh = makeReq();
    reqHigh.graph.pinKind = new Uint8Array([0, 0, 0]);
    reqHigh.graph.positions = new Float64Array([0, 0, 400, 0, 800, 0]);
    reqHigh.spec.incremental.maxDisplacement = 300;
    reqHigh.spec.incremental.stability = 0.99;

    const low = runIncrementalLayout(reqLow);
    const high = runIncrementalLayout(reqHigh);
    const lowShift = Math.hypot(low.positions[2]! - 400, low.positions[3]!);
    const highShift = Math.hypot(high.positions[2]! - 400, high.positions[3]!);
    expect(highShift).toBeLessThan(lowShift);
  });

  it('createMulberry32 is deterministic and rebaseAndApplyLayout skips removed, touched, and hard-pinned nodes', () => {
    const r1 = createMulberry32(77);
    const r2 = createMulberry32(77);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);

    const req = makeReq();
    const res = runIncrementalLayout(req);
    const changes: ChangeSet[] = [
      {
        txId: 't1',
        label: 'edit',
        origin: 'local',
        clientId: 'c1',
        hlc: { wall: 1, logical: 0, clientId: 'c1' },
        ops: [
          {
            op: { op: 'position.set', view: VIEW_KEY_NONE, id: 'b', value: [55, 66] },
            inverse: { op: 'position.set', view: VIEW_KEY_NONE, id: 'b', value: [10, 0] },
          },
        ],
        impact: {
          nodes: { added: ['d'], removed: ['a'], updated: [] },
          edges: { added: [], removed: [], updated: [] },
          groups: { added: [], removed: [], updated: [] },
          geometryChanged: true,
          structureChanged: true,
          styleChanged: false,
          viewChanged: false,
        },
      },
    ];
    const mockState = {
      activeView: VIEW_KEY_NONE,
      getView: () => ({ pinned: {} }),
    } as unknown as EngineStateReadonly;

    const rebased = rebaseAndApplyLayout(req, res, changes, mockState);
    expect(rebased.appliedNodes).toBe(1);
    expect(rebased.skippedNodes).toBe(2);
    expect(rebased.ops.map((o) => (o.op === 'position.set' ? o.id : ''))).toEqual(['c']);
    expect(rebased.addedNodesNeedingMicroLayout).toEqual(['d']);
  });
});
