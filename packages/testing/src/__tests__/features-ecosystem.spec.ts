import { describe, expect, it, vi } from 'vitest';
import {
  VIEW_KEY_NONE,
  createTopoEngine,
  validateDocumentSemantic,
  type AiLayoutPlan,
  type ChangeSet,
  type ElementId,
  type TopoDocument,
} from '@kaiyangjs/core';
import {
  computeNHopNeighborhood,
  findKShortestPaths,
  planAutoPeekExpand,
  searchTopologyElements,
} from '@kaiyangjs/plugin-pathfinder';
import {
  SafeRegexFilterExecutor,
  assertSafeRegex,
  buildDynamicLegend,
  compileNodeFilterClauses,
  evaluateTopologyFilter,
} from '@kaiyangjs/plugin-legend-filter';
import { computeMinimapProjection, minimapPointToCamera } from '@kaiyangjs/plugin-minimap';
import {
  createTopologyAnonymizer,
  executeAiLayoutPlan,
  validateAiLayoutPlan,
  validatePrivateLlmEndpoint,
} from '@kaiyangjs/plugin-ai-layout';
import {
  TACTICAL_PLOT_PLUGIN_NAME,
  createTacticalPlotPlugin,
  deserializeTacticalPlotsFromDoc,
  renderTacticalPlots,
  renderTacticalPlotsToSvg,
  serializeTacticalPlotsToAttrValue,
  type TacticalCanvas2DLike,
  type TacticalPlotItem,
  type TacticalPlotPluginApi,
} from '@kaiyangjs/plugin-tactical-plot';
import {
  drawRoundRectPath,
  drawTacticalFlag,
  drawTacticalLabelPill,
  drawTacticalMarker,
  drawTacticalText,
} from '../../../plugins/tactical-plot/src/render-symbols';
import {
  CrdtTopoDoc,
  InMemoryCollabHub,
  YjsCollabAdapter,
  compareHlc,
  createHlcClock,
  createPresenceChannel,
  type CrdtCell,
  type YDocLike,
  type YMapLike,
} from '@kaiyangjs/collab-yjs';
import { materializeTopoDocument } from '../../../collab-yjs/src/crdt-materialize';
import { exportDocumentToSvg } from '@kaiyangjs/export-svg';
import {
  dpiToPixelsPerMeter,
  encodeScanlinesToPng,
  exportTiledTopologyToPng,
  planFullGraphExportBounds,
} from '@kaiyangjs/export-png';
import { createX6GraphAdapter, fromX6JSON, toX6JSON } from '@kaiyangjs/adapter-x6';
import {
  createItNetDemoDocument,
  getItNetDeviceTypeLabel,
  getItNetEdgeTypeLabel,
  getItNetLegendLabels,
  getItNetStatusLabel,
  itNetPack,
} from '@kaiyangjs/preset-itnet';
import { FrameworkAdapterBridge, GpuContextManager, type ManagedGpuInstance } from '@kaiyangjs/adapter-kit';
import { FakeClock, createMinimalDocument } from '../index';

function makeCanvasRecorder() {
  const ops: string[] = [];
  const texts: string[] = [];
  let depth = 0;
  let saveCount = 0;
  let restoreCount = 0;

  const ctx: TacticalCanvas2DLike = {
    globalAlpha: 1,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    shadowColor: 'transparent',
    shadowBlur: 0,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() {
      depth += 1;
      saveCount += 1;
      ops.push('save');
    },
    restore() {
      if (depth <= 0) {
        throw new Error('Canvas2D restore() called without matching save()');
      }
      depth -= 1;
      restoreCount += 1;
      ops.push('restore');
    },
    beginPath() {
      ops.push('beginPath');
    },
    closePath() {
      ops.push('closePath');
    },
    moveTo() {
      ops.push('moveTo');
    },
    lineTo() {
      ops.push('lineTo');
    },
    quadraticCurveTo() {
      ops.push('quadraticCurveTo');
    },
    arcTo() {
      ops.push('arcTo');
    },
    arc() {
      ops.push('arc');
    },
    ellipse() {
      ops.push('ellipse');
    },
    roundRect() {
      ops.push('roundRect');
    },
    rect() {
      ops.push('rect');
    },
    fill() {
      ops.push('fill');
    },
    stroke() {
      ops.push('stroke');
    },
    setLineDash() {
      ops.push('setLineDash');
    },
    fillText(text: string) {
      texts.push(text);
      ops.push(`fillText:${text}`);
    },
    measureText(text: string) {
      return { width: text.length * 7 };
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
  };

  return {
    ctx,
    ops,
    texts,
    getStats: () => ({ depth, saveCount, restoreCount }),
  };
}

function makeFakeYDoc(): { ydoc: YDocLike; store: Map<string, CrdtCell>; notifyRemote: () => void } {
  const store = new Map<string, CrdtCell>();
  const observers = new Set<(event: unknown, tx: unknown) => void>();
  let currentOrigin: unknown;

  const ymap: YMapLike<CrdtCell> = {
    get: (key) => store.get(key),
    set: (key, val) => {
      store.set(key, val);
      for (const obs of observers) obs({}, { origin: currentOrigin });
    },
    delete: (key) => {
      store.delete(key);
      for (const obs of observers) obs({}, { origin: currentOrigin });
    },
    forEach: (cb) => {
      for (const [k, v] of store) cb(v, k);
    },
    observe: (cb) => {
      observers.add(cb);
    },
    unobserve: (cb) => {
      observers.delete(cb);
    },
  };

  const ydoc: YDocLike = {
    getMap: <T>() => ymap as unknown as YMapLike<T>,
    transact: (fn, origin) => {
      const prev = currentOrigin;
      currentOrigin = origin;
      try {
        fn();
      } finally {
        currentOrigin = prev;
      }
    },
  };

  return {
    ydoc,
    store,
    notifyRemote: () => {
      for (const obs of observers) obs({}, { origin: 'remote-yjs' });
    },
  };
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return ((buf[offset]! << 24) | (buf[offset + 1]! << 16) | (buf[offset + 2]! << 8) | buf[offset + 3]!) >>> 0;
}

function parsePngChunks(png: Uint8Array): Array<{ type: string; data: Uint8Array }> {
  const chunks: Array<{ type: string; data: Uint8Array }> = [];
  let offset = 8;
  while (offset + 8 <= png.length) {
    const len = readUint32BE(png, offset);
    const type = String.fromCharCode(png[offset + 4]!, png[offset + 5]!, png[offset + 6]!, png[offset + 7]!);
    const data = png.subarray(offset + 8, offset + 8 + len);
    chunks.push({ type, data });
    offset += 12 + len;
  }
  return chunks;
}

function makePathfinderDoc(): TopoDocument {
  return createMinimalDocument({
    groups: [
      {
        id: 'g-root',
        parentId: null,
        label: 'Root Backbone',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
      {
        id: 'g-mid',
        parentId: 'g-root',
        label: 'Mid Cluster',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
      {
        id: 'g-leaf',
        parentId: 'g-mid',
        label: 'Leaf Rack',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
    ],
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'S', type: 'card', label: 'Start Gateway', groupId: null, attrs: { ip: '10.1.0.1' } },
        { id: 'A', type: 'card', label: 'Alpha Node', groupId: null, attrs: { ip: '10.1.0.2' } },
        { id: 'B', type: 'card', label: 'Beta Node', groupId: null, attrs: { ip: '10.1.0.3' } },
        { id: 'C', type: 'card', label: 'Gamma Node', groupId: 'g-leaf', attrs: { ip: '10.1.0.4' } },
        { id: 'T', type: 'card', label: 'Target Host', groupId: null, attrs: { ip: '10.1.0.5' } },
        { id: 'H', type: 'card', label: 'Hidden Alpha', groupId: null, visible: false, attrs: { ip: '10.1.0.99' } },
        { id: 'Z', type: 'card', label: 'Isolated', groupId: null, attrs: {} },
      ],
      edges: [
        { id: 'eSA', type: 'link', source: 'S', target: 'A', directed: true, label: 'uplink-a', attrs: { cost: 2 } },
        { id: 'eSB', type: 'link', source: 'S', target: 'B', directed: true, label: 'uplink-b', attrs: { cost: 1 } },
        { id: 'eSC', type: 'link', source: 'S', target: 'C', directed: true, label: 'shortcut', attrs: { cost: 3 } },
        { id: 'eAB', type: 'link', source: 'A', target: 'B', directed: true, label: 'peer-ab', attrs: { cost: 1 } },
        { id: 'eAT', type: 'link', source: 'A', target: 'T', directed: true, label: 'downlink-a', attrs: { cost: 2 } },
        { id: 'eBT', type: 'link', source: 'B', target: 'T', directed: true, label: 'downlink-b', attrs: { cost: 5 } },
        { id: 'eCT', type: 'link', source: 'C', target: 'T', directed: true, label: 'downlink-c', attrs: { cost: 3 } },
        { id: 'eAH', type: 'link', source: 'A', target: 'H', directed: true, label: 'hidden-link', attrs: { cost: 1 } },
      ],
    },
  });
}

describe('ecosystem feature regression suite [FEAT-45..62]', () => {
  it('[FEAT-45] plugin-pathfinder computes exact N-hop neighborhood sets respecting direction, edge filter, and hidden nodes', () => {
    const doc = makePathfinderDoc();

    const out1 = computeNHopNeighborhood(doc, ['S'], { maxHops: 1, direction: 'out' });
    expect([...out1.nodeIds].sort()).toEqual(['A', 'B', 'C', 'S']);
    expect([...out1.edgeIds].sort()).toEqual(['eAB', 'eSA', 'eSB', 'eSC']);
    expect(out1.hopByNode.get('S')).toBe(0);
    expect(out1.hopByNode.get('A')).toBe(1);
    expect(out1.hopByNode.get('T')).toBeUndefined();
    expect(out1.hopByNode.get('H')).toBeUndefined();
    expect(out1.hopByNode.get('Z')).toBeUndefined();

    const in1 = computeNHopNeighborhood(doc, ['T'], { maxHops: 1, direction: 'in' });
    expect([...in1.nodeIds].sort()).toEqual(['A', 'B', 'C', 'T']);
    expect([...in1.edgeIds].sort()).toEqual(['eAB', 'eAT', 'eBT', 'eCT']);

    const filtered = computeNHopNeighborhood(doc, ['A'], {
      maxHops: 1,
      direction: 'out',
      includeHidden: true,
      edgeFilter: (e) => e.id !== 'eAB',
    });
    expect([...filtered.nodeIds].sort()).toEqual(['A', 'H', 'T']);
    expect([...filtered.edgeIds].sort()).toEqual(['eAH', 'eAT']);
  });

  it('[FEAT-46] plugin-pathfinder returns Yen K-shortest loop-free paths sorted by cost and plans top-down collapsed-ancestor expansion', () => {
    const doc = makePathfinderDoc();

    const paths = findKShortestPaths(doc, 'S', 'T', { k: 3, weightAttr: 'cost', respectDirected: true });
    expect(paths).toHaveLength(3);
    expect(paths[0]).toEqual({ nodeIds: ['S', 'A', 'T'], edgeIds: ['eSA', 'eAT'], totalCost: 4 });
    expect(paths.map((p) => p.totalCost)).toEqual([4, 6, 6]);
    const altSigs = paths
      .slice(1)
      .map((p) => p.nodeIds.join('>'))
      .sort();
    expect(altSigs).toEqual(['S>B>T', 'S>C>T']);

    const expandPlan = planAutoPeekExpand(doc, 'C', new Set(['g-leaf', 'g-root']));
    expect(expandPlan).toEqual(['g-root', 'g-leaf']);
  });

  it('[FEAT-47] plugin-pathfinder searches across id, label, attrs, groups, and edges while hiding invisible elements by default', () => {
    const doc = makePathfinderDoc();

    expect(searchTopologyElements(doc, '   ')).toEqual([]);

    const byId = searchTopologyElements(doc, 'g-root');
    expect(byId).toEqual([{ kind: 'group', id: 'g-root', label: 'Root Backbone', matchedField: 'label' }]);

    const byLabel = searchTopologyElements(doc, 'alpha');
    expect(byLabel).toEqual([{ kind: 'node', id: 'A', label: 'Alpha Node', matchedField: 'label' }]);

    const byLabelWithHidden = searchTopologyElements(doc, 'alpha', { includeHidden: true });
    expect(byLabelWithHidden.map((h) => h.id)).toEqual(['A', 'H']);

    const byAttr = searchTopologyElements(doc, '10.1.0.4');
    expect(byAttr).toEqual([{ kind: 'node', id: 'C', label: 'Gamma Node', matchedField: 'attrs.ip' }]);

    const byEdge = searchTopologyElements(doc, 'shortcut');
    expect(byEdge).toEqual([{ kind: 'edge', id: 'eSC', label: 'shortcut', matchedField: 'label' }]);
  });

  it('[FEAT-48] plugin-legend-filter keeps dynamic legend counts in sync with graph mutations and visibility', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    engine.load(createItNetDemoDocument());

    const countMap = (includeHidden = false) =>
      new Map(buildDynamicLegend(engine.getDocument(), { includeHidden }).map((item) => [item.key, item.count]));

    const initial = countMap();
    expect(initial.get('node:attrs.status:up')).toBe(6);
    expect(initial.get('node:attrs.status:degraded')).toBe(1);
    expect(initial.get('node:attrs.status:down')).toBe(1);
    expect(initial.get('edge:type:physical-link')).toBe(8);
    expect(initial.get('edge:type:logical-link')).toBe(3);

    engine.transaction('legend-sync-mutation', (apply) => {
      apply({
        op: 'node.add',
        node: {
          id: 'srv-new',
          type: 'device-card',
          label: 'New Node',
          groupId: null,
          attrs: { status: 'down', deviceType: 'server' },
        },
      });
      apply({ op: 'node.update', id: 'fw-dmz-02', patch: { attrs: { status: 'up', deviceType: 'firewall' } } });
      apply({ op: 'node.update', id: 'srv-db-01', patch: { visible: false } });
    });

    const after = countMap(false);
    expect(after.get('node:attrs.status:up')).toBe(6); // +1 fw-dmz-02, -1 hidden srv-db-01
    expect(after.get('node:attrs.status:degraded')).toBe(0);
    expect(after.get('node:attrs.status:down')).toBe(2); // +1 srv-new
    expect(after.get('edge:type:logical-link')).toBe(2); // e-srv1-db hidden because target hidden

    const afterInclHidden = countMap(true);
    expect(afterInclHidden.get('node:attrs.status:up')).toBe(7);
    expect(afterInclHidden.get('edge:type:logical-link')).toBe(3);
    engine.dispose();
  });

  it('[FEAT-49] plugin-legend-filter evaluates compiled filter clauses, neighbor retention, and blocks/times out ReDoS regexes', async () => {
    const doc = createItNetDemoDocument();

    const { syncPredicate, regexClauses } = compileNodeFilterClauses([
      { path: 'attrs.status', op: 'in', value: ['up', 'degraded'] },
      { path: 'attrs.metrics.cpu', op: 'gt', value: 40 },
      { path: 'label', op: 'contains', value: '防' },
    ]);
    expect(regexClauses).toHaveLength(0);
    const matchedByPredicate = doc.graph.nodes.filter(syncPredicate).map((n) => n.id);
    expect(matchedByPredicate).toEqual(['fw-dmz-01', 'fw-dmz-02']);

    const evalRes = evaluateTopologyFilter(doc, {
      disabledLegendKeys: new Set(['edge:type:logical-link']),
      clauses: [{ path: 'id', op: 'eq', value: 'srv-db-01' }],
      keepNeighbors: 1,
      unmatchedBehavior: 'hide',
    });
    expect([...evalRes.matchedNodes].sort()).toEqual(['srv-db-01', 'srv-k8s-01']);
    expect(evalRes.hiddenEdges.has('e-srv1-db')).toBe(true);
    expect(evalRes.dimmedEdges.has('e-srv1-db')).toBe(false);

    const evalDim = evaluateTopologyFilter(doc, {
      disabledLegendKeys: new Set(['edge:type:logical-link']),
      clauses: [{ path: 'id', op: 'eq', value: 'srv-db-01' }],
      keepNeighbors: 1,
      unmatchedBehavior: 'dim',
    });
    expect(evalDim.hiddenEdges.has('e-srv1-db')).toBe(false);
    expect(evalDim.dimmedEdges.has('e-srv1-db')).toBe(true);

    // ReDoS static guards
    expect(assertSafeRegex('^core-\\d+$').test('core-42')).toBe(true);
    expect(() => assertSafeRegex('(a+)+')).toThrow(/E_SEMANTIC/);
    expect(() => assertSafeRegex('(a|a)*')).toThrow(/E_SEMANTIC/);
    expect(() => assertSafeRegex('a'.repeat(257))).toThrow(/E_SEMANTIC/);

    // Worker hard timeout & auto-recreate
    let callIdx = 0;
    const executor = new SafeRegexFilterExecutor(() => {
      callIdx += 1;
      const myCall = callIdx;
      return {
        execute: () =>
          myCall === 1 ? new Promise<readonly ElementId[]>(() => {}) : Promise.resolve(['rt-wan-01'] as ElementId[]),
        terminate: () => {},
      };
    }, 15);

    const timedOut = await executor.evaluateClause(doc, { path: 'label', op: 'regex', value: '^核心' });
    expect(timedOut.timedOut).toBe(true);
    expect(timedOut.errorCode).toBe('E_SEMANTIC');
    expect(timedOut.matchedIds.size).toBe(0);
    expect(executor.terminatedWorkers).toBe(1);

    const recovered = await executor.evaluateClause(doc, { path: 'label', op: 'regex', value: '^核心' });
    expect(recovered.timedOut).toBe(false);
    expect([...recovered.matchedIds]).toEqual(['rt-wan-01']);
    executor.dispose();
  });

  it('[FEAT-50] plugin-minimap computes exact projection bounds, clamps extreme zoom, and inverts click-to-pan coordinates', () => {
    const nodes = [
      { id: 'n1', x: 0, y: 0, width: 100, height: 50 },
      { id: 'n2', x: 500, y: 300, width: 100, height: 50 },
    ];
    const proj = computeMinimapProjection({
      minimapWidth: 220,
      minimapHeight: 140,
      padding: 10,
      canvasWidth: 800,
      canvasHeight: 600,
      camera: { tx: 0, ty: 0, zoom: 1 },
      nodes,
      includeViewportInBounds: false,
    });

    expect(proj.worldBounds).toEqual({ x: -50, y: -25, width: 600, height: 350 });
    expect(proj.scale).toBeCloseTo(200 / 600, 6);

    const extreme = computeMinimapProjection({
      minimapWidth: 220,
      minimapHeight: 140,
      canvasWidth: 800,
      canvasHeight: 600,
      camera: { tx: 0, ty: 0, zoom: 0.0001 },
      nodes,
    });
    expect(Number.isFinite(extreme.scale)).toBe(true);
    // vpWorld spans [0, 800/0.05 = 16000] and node n1 extends to x = -50 -> total width 16050
    expect(extreme.worldBounds.width).toBeCloseTo(16050, 4);

    // Click center of projected node n2 -> camera places (500, 300) at canvas center (400, 300)
    const n2Rect = proj.nodes[1]!.rect;
    const targetCam = minimapPointToCamera(
      { x: n2Rect.x + n2Rect.width * 0.5, y: n2Rect.y + n2Rect.height * 0.5 },
      proj,
      800,
      600,
      1.5
    );
    expect(targetCam.tx).toBeCloseTo(400 - 500 * 1.5, 5);
    expect(targetCam.ty).toBeCloseTo(300 - 300 * 1.5, 5);
  });

  it('[FEAT-51] plugin-ai-layout anonymizes raw IDs, credentials, and IPs (with allowlist) and restores exact plan IDs on deanonymize', () => {
    const doc = createItNetDemoDocument();
    doc.graph.nodes[0]!.attrs.snmpCommunity = 'snmp-secret-ro';
    doc.graph.nodes[0]!.attrs.apiToken = 'tok_prod_987';
    doc.graph.nodes[0]!.attrs.nested = { password: 'nested-pw', tier: 'gold' };

    // Default anonymization scrubs credentials even without allowedAttrKeys
    const defaultSanitized = JSON.stringify(
      createTopologyAnonymizer(doc, { anonymizeIds: true }).buildSanitizedContext()
    );
    expect(defaultSanitized).not.toContain('snmp-secret-ro');
    expect(defaultSanitized).not.toContain('tok_prod_987');
    expect(defaultSanitized).not.toContain('nested-pw');
    expect(defaultSanitized).not.toContain('rt-wan-01');
    expect(defaultSanitized).not.toContain('grp-ha-fw');

    // Allowlist mode excludes mgmtIp so zero raw IPv4 addresses leak
    const anon = createTopologyAnonymizer(doc, {
      anonymizeIds: true,
      allowedAttrKeys: ['deviceType', 'secZone', 'status'],
    });
    const ctx = anon.buildSanitizedContext();
    const promptJson = JSON.stringify(ctx);
    expect(promptJson).not.toMatch(/\b\d{1,3}(?:\.\d{1,3}){3}\b/);
    expect(ctx.nodes[0]!.id).toBe('N_0001');
    expect(ctx.groups[0]!.id).toBe('G_001');
    expect(ctx.edges[0]!.id).toBe('E_0001');

    const pseudoPlan: AiLayoutPlan = {
      dslVersion: '1.0',
      intent: { utterance: 'align group' },
      scope: { kind: 'groups', groupIds: ['G_001'] },
      actions: [
        { op: 'setLayout', target: { kind: 'group', groupId: 'G_001' }, layout: { algorithm: 'grid' } },
        { op: 'align', selector: { kind: 'ids', ids: ['N_0002', 'N_0003'] }, axis: 'x' },
      ],
      anchors: {
        grid: { cols: 2, rows: 2 },
        placements: [{ selector: { kind: 'group', groupId: 'G_001', deep: true }, cell: [0, 0] }],
      },
    };
    const restored = anon.deanonymizePlan(pseudoPlan);
    expect(restored.scope).toEqual({ kind: 'groups', groupIds: ['grp-ha-fw'] });
    expect(restored.actions[0]).toMatchObject({ target: { kind: 'group', groupId: 'grp-ha-fw' } });
    expect(restored.actions[1]).toMatchObject({ selector: { kind: 'ids', ids: ['fw-dmz-01', 'fw-dmz-02'] } });
    expect(restored.anchors?.placements[0]?.selector).toEqual({ kind: 'group', groupId: 'grp-ha-fw', deep: true });
  });

  it('[FEAT-52] plugin-ai-layout enforces private LLM endpoint guard and rejects malformed/unauthorized layout plans', () => {
    expect(() => validatePrivateLlmEndpoint('https://api.openai.com/v1/chat')).toThrow(
      /E_SECURITY_EXTERNAL_LLM_BLOCKED/
    );
    expect(() => validatePrivateLlmEndpoint('https://fcdn.evil.com/v1')).toThrow(/E_SECURITY_EXTERNAL_LLM_BLOCKED/);
    expect(() => validatePrivateLlmEndpoint('http://[::ffff:8.8.8.8]:8080/v1')).toThrow(
      /E_SECURITY_EXTERNAL_LLM_BLOCKED/
    );
    expect(() => validatePrivateLlmEndpoint('ftp://10.0.0.1/chat')).toThrow(/E_SECURITY_INVALID_ENDPOINT/);
    expect(() => validatePrivateLlmEndpoint('http://10.0.0.1/v1', { allowInsecureHttpOnIntranet: false })).toThrow(
      /E_SECURITY_INSECURE_TRANSPORT/
    );
    expect(validatePrivateLlmEndpoint('https://llm.noc.corp.internal/v1').ok).toBe(true);
    expect(validatePrivateLlmEndpoint('http://[fd00::1]:8080/v1').ok).toBe(true);

    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    engine.load(createItNetDemoDocument());
    engine.execute('node.pin', { ids: ['rt-wan-01'], pin: { kind: 'hard', source: 'user' } });
    const beforePos = { ...engine.getDocument().views[VIEW_KEY_NONE]!.positions };

    const badPlan: AiLayoutPlan = {
      dslVersion: '9.9' as '1.0',
      intent: { utterance: 'bad plan' },
      scope: { kind: 'all' },
      actions: [
        { op: 'switchDimension', dimensionId: 'ghost-dim' },
        { op: 'align', selector: { kind: 'ids', ids: ['rt-wan-01', 'fw-dmz-01'] }, axis: 'x' },
        { op: 'align', selector: { kind: 'ids', ids: ['missing-node'] }, axis: 'y' },
        { op: 'optimize', goals: ['min-crossings'], budgetMs: 25_000 },
      ],
      anchors: { grid: { cols: 999, rows: 999 }, placements: [] },
    };

    const res = executeAiLayoutPlan(engine, badPlan);
    expect(res.validation.ok).toBe(false);
    expect(res.audit).toBeNull();
    const codes = new Set(res.validation.errors.map((e) => e.code));
    expect(codes.has('V-AI-SCHEMA')).toBe(true);
    expect(codes.has('V-AI-REF')).toBe(true);
    expect(codes.has('V-AI-PINNED')).toBe(true);
    expect(codes.has('V-AI-EMPTY')).toBe(true);
    expect(codes.has('V-AI-LIMIT')).toBe(true);
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions).toEqual(beforePos);
    expect(validateAiLayoutPlan(engine.serialize(), badPlan).ok).toBe(false);
    engine.dispose();
  });

  it('[FEAT-53] plugin-tactical-plot supports all 8 markup shapes, lock/delete guards, and undo/redo history', () => {
    const allShapes: TacticalPlotItem[] = [
      {
        id: 'p-1',
        kind: 'attack-arrow',
        faction: 'red',
        points: [
          { x: 0, y: 0 },
          { x: 180, y: 80 },
        ],
        label: 'ATK',
      },
      {
        id: 'p-2',
        kind: 'arrow',
        faction: 'blue',
        points: [
          { x: 10, y: 90 },
          { x: 150, y: 120 },
        ],
        label: 'ARR',
      },
      {
        id: 'p-3',
        kind: 'ellipse',
        faction: 'amber',
        points: [
          { x: 40, y: 40 },
          { x: 160, y: 120 },
        ],
        label: 'ELL',
      },
      {
        id: 'p-4',
        kind: 'rect',
        faction: 'neutral',
        points: [
          { x: 20, y: 20 },
          { x: 140, y: 100 },
        ],
        label: 'RCT',
      },
      { id: 'p-5', kind: 'flag', faction: 'red', points: [{ x: 200, y: 100 }], label: 'FLG', locked: true },
      {
        id: 'p-6',
        kind: 'marker',
        faction: 'blue',
        points: [{ x: 240, y: 100 }],
        label: 'MRK',
        style: { markerIcon: 'hq' },
      },
      { id: 'p-7', kind: 'text', faction: 'amber', points: [{ x: 280, y: 100 }], label: 'TXT' },
      {
        id: 'p-8',
        kind: 'freehand',
        faction: 'neutral',
        points: [
          { x: 0, y: 200 },
          { x: 40, y: 220 },
          { x: 80, y: 205 },
        ],
      },
    ];

    const doc = createMinimalDocument({
      extensions: { 'tactical-plots': serializeTacticalPlotsToAttrValue(allShapes) },
    });
    const roundTripped = deserializeTacticalPlotsFromDoc(doc);
    expect(roundTripped.map((p) => p.kind)).toEqual([
      'attack-arrow',
      'arrow',
      'ellipse',
      'rect',
      'flag',
      'marker',
      'text',
      'freehand',
    ]);
    expect(roundTripped[4]!.locked).toBe(true);
    expect(roundTripped[5]!.style?.markerIcon).toBe('hq');

    const rec = makeCanvasRecorder();
    renderTacticalPlots({
      ctx: rec.ctx,
      plots: roundTripped,
      draft: null,
      selectedPlotId: 'p-4',
      hoverPlotId: null,
      zoom: 1,
      flowPhase: 0.4,
      includeOverlays: true,
      isLightTheme: false,
    });
    expect(rec.getStats().depth).toBe(0);
    expect(rec.getStats().saveCount).toBe(rec.getStats().restoreCount);

    const svg = renderTacticalPlotsToSvg(roundTripped, { isLightTheme: false });
    for (const lbl of ['ATK', 'ARR', 'ELL', 'RCT', 'FLG', 'MRK', 'TXT']) {
      expect(svg).toContain(lbl);
    }

    const engine = createTopoEngine({
      plugins: [createTacticalPlotPlugin({ initialPlots: allShapes })],
    });
    const api = engine.plugins.getApi<TacticalPlotPluginApi>(TACTICAL_PLOT_PLUGIN_NAME)!;
    expect(api.deletePlot('p-5')).toBe(false); // locked guard
    expect(api.getPlots().some((p) => p.id === 'p-5')).toBe(true);

    expect(api.deletePlot('p-5', { force: true })).toBe(true);
    expect(api.getPlots()).toHaveLength(7);

    expect(api.undo()).toBe(true);
    expect(api.getPlots()).toHaveLength(8);
    expect(api.getPlots().some((p) => p.id === 'p-5')).toBe(true);

    expect(api.redo()).toBe(true);
    expect(api.getPlots()).toHaveLength(7);
    engine.dispose();
  });

  it('[FEAT-54] plugin-tactical-plot render-symbols primitives draw cleanly with balanced Canvas2D save/restore', () => {
    const theme = {
      primary: '#EF4444',
      secondary: '#FCA5A5',
      glow: 'rgba(239,68,68,0.4)',
      badgeBg: '#7F1D1D',
      badgeText: '#FEF2F2',
      label: 'Red',
    };
    const rec = makeCanvasRecorder();
    const noRoundRectCtx: TacticalCanvas2DLike = { ...rec.ctx, roundRect: undefined };

    drawRoundRectPath(noRoundRectCtx, { x: 10, y: 20, width: 100, height: 40 }, 8);
    drawTacticalLabelPill(rec.ctx, 'Sector Alpha', 100, 100, theme, 12, false);
    drawTacticalFlag(
      rec.ctx,
      { x: 120, y: 120 },
      theme,
      { label: 'HQ', style: { animated: true, scale: 1 } },
      0.3,
      false
    );
    for (const icon of ['target', 'shield', 'breach', 'hq'] as const) {
      drawTacticalMarker(
        rec.ctx,
        { x: 160, y: 120 },
        theme,
        { label: icon, style: { markerIcon: icon, animated: true } },
        0.5,
        icon === 'shield'
      );
    }
    drawTacticalText(rec.ctx, { x: 200, y: 120 }, theme, { label: 'Alert!' }, true);

    const stats = rec.getStats();
    expect(stats.depth).toBe(0);
    expect(stats.saveCount).toBe(stats.restoreCount);
    expect(stats.saveCount).toBeGreaterThanOrEqual(7);
    expect(rec.ops).toContain('arcTo');
    expect(rec.texts).toEqual(['Sector Alpha', 'HQ', 'target', 'shield', 'breach', 'hq', 'Alert!']);
  });

  it('[FEAT-55] collab-yjs CRDT converges across update permutations including view.create/remove, materializeTopoDocument, and bindToYDoc', () => {
    const base = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [{ id: 'n1', type: 'card', label: 'N1', groupId: null, attrs: { tier: 1 } }],
        edges: [],
      },
    });
    const clockA = createHlcClock('client-a', () => 1000);
    const clockB = createHlcClock('client-b', () => 1000);

    const docInit = new CrdtTopoDoc();
    const uInit = docInit.importDocument(base, () => clockA.tick());

    const peerA = new CrdtTopoDoc();
    peerA.mergeUpdate(uInit);
    const peerB = new CrdtTopoDoc();
    peerB.mergeUpdate(uInit);

    const uA = [
      ...peerA.applyAtomicOp({ op: 'node.update', id: 'n1', patch: { label: 'From A' } }, () => clockA.tick()),
      ...peerA.applyAtomicOp(
        {
          op: 'view.create',
          value: { ...base.views[VIEW_KEY_NONE]!, viewKey: 'zone:tmp', positions: { n1: [10, 20] } },
        },
        () => clockA.tick()
      ),
    ];
    const uB = [
      ...peerB.applyAtomicOp({ op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [300, 400] }, () =>
        clockB.tick()
      ),
      ...peerB.applyAtomicOp(
        {
          op: 'node.add',
          node: { id: 'n2', type: 'card', label: 'N2', groupId: null, attrs: {} },
        },
        () => clockB.tick()
      ),
    ];
    const clockLate = createHlcClock('client-c', () => 2000);
    const peerC = new CrdtTopoDoc();
    peerC.mergeUpdate(uInit);
    peerC.mergeUpdate({ cells: uA });
    const uRemoveView = peerC.applyAtomicOp({ op: 'view.remove', view: 'zone:tmp' }, () => clockLate.tick());

    const packets = [uInit.cells, uA, uB, uRemoveView];
    const orders = [
      [0, 1, 2, 3],
      [3, 2, 1, 0],
      [2, 3, 0, 1],
    ];
    const results = orders.map((order) => {
      const target = new CrdtTopoDoc();
      for (const idx of order) {
        target.mergeUpdate({ cells: packets[idx]! });
      }
      return target.toTopoDocument();
    });

    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
    expect(Object.keys(results[0]!.views)).toEqual([VIEW_KEY_NONE]);
    expect(results[0]!.graph.nodes.map((n) => n.id)).toEqual(['n1', 'n2']);
    expect(results[0]!.graph.nodes[0]!.label).toBe('From A');
    expect(results[0]!.views[VIEW_KEY_NONE]!.positions['n1']).toEqual([300, 400]);

    // Direct crdt-materialize projection check
    const rawMap = new Map<string, CrdtCell>(peerC.encodeStateUpdate().cells.map((c) => [c.key, c]));
    const materialized = materializeTopoDocument(rawMap);
    expect(materialized.graph.nodes[0]!.id).toBe('n1');
    expect(materialized.views['zone:tmp']).toBeUndefined();

    // bindToYDoc round-trip sync check
    const { ydoc, store, notifyRemote } = makeFakeYDoc();
    const bound = new CrdtTopoDoc();
    bound.mergeUpdate({ cells: packets[0]! });
    bound.bindToYDoc(ydoc, 'cells');
    expect(store.size).toBeGreaterThan(0);
    const remoteCell = uB.find((c) => c.key === 'node:n2:alive')!;
    for (const c of uB) store.set(c.key, c);
    notifyRemote();
    expect(bound.toTopoDocument().graph.nodes.some((n) => n.id === remoteCell.key.split(':')[1])).toBe(true);
  });

  it('[FEAT-56] collab-yjs HLC enforces strict total order and Presence throttles high-frequency updates with lease expiry', () => {
    expect(compareHlc({ wall: 10, logical: 0, clientId: 'a' }, { wall: 20, logical: 0, clientId: 'a' })).toBe(-1);
    expect(compareHlc({ wall: 10, logical: 1, clientId: 'a' }, { wall: 10, logical: 2, clientId: 'a' })).toBe(-1);
    expect(compareHlc({ wall: 10, logical: 1, clientId: 'a' }, { wall: 10, logical: 1, clientId: 'b' })).toBe(-1);
    expect(compareHlc({ wall: 10, logical: 1, clientId: 'a' }, { wall: 10, logical: 1, clientId: 'a' })).toBe(0);

    let now = 1000;
    const clock = createHlcClock('peer-a', () => now);
    const t1 = clock.tick();
    now = 500; // clock skew backward
    const t2 = clock.tick();
    expect(compareHlc(t1, t2)).toBe(-1);
    const t3 = clock.receive({ wall: 5000, logical: 7, clientId: 'peer-z' });
    expect(t3).toEqual({ wall: 5000, logical: 8, clientId: 'peer-a' });

    const fake = new FakeClock(10_000);
    const presence = createPresenceChannel({
      clientId: 'c-a',
      user: { id: 'u1', name: 'Alice', color: '#f00' },
      initialViewKey: VIEW_KEY_NONE,
      throttleMs: 50,
      now: () => fake.now(),
    });
    presence.setLocal({ cursor: { x: 1, y: 1 } });
    presence.setLocal({ cursor: { x: 2, y: 2 } });
    presence.setLocal({ cursor: { x: 3, y: 3 } });
    expect(presence.broadcastCount).toBe(1);
    presence.flushLocal();
    expect(presence.broadcastCount).toBe(2);

    // Remote soft lock + hard lease expiry
    presence.applyRemoteState({
      clientId: 'c-b',
      user: { id: 'u2', name: 'Bob', color: '#00f' },
      viewKey: VIEW_KEY_NONE,
      cursor: null,
      selection: [],
      dragging: ['n1'],
      leases: [{ id: 'n1', expiresAt: fake.now() + 1000 }],
    });
    expect(presence.getSoftLockHolders('n1')).toEqual(['c-b']);
    expect(presence.getActiveLeaseOwner('n1')).toBe('c-b');
    expect(presence.acquireLease(['n1'], 500)).toBe(false);

    fake.advance(1001);
    expect(presence.getActiveLeaseOwner('n1')).toBeNull();
    expect(presence.acquireLease(['n1'], 500)).toBe(true);
    presence.dispose?.();
  });

  it('[FEAT-57] collab-yjs YjsCollabAdapter enforces attrsPolicy=external, viewer RBAC, hard-lock, remote ChangeSet, and local undo/redo', async () => {
    const hub = new InMemoryCollabHub();
    const fake = new FakeClock(20_000);
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'external',
        nodes: [{ id: 'n1', type: 'card', label: 'N1', groupId: null, attrs: { cpu: 10 } }],
        edges: [],
      },
    });
    doc.views[VIEW_KEY_NONE]!.positions = { n1: [100, 100] };

    const adapterA = new YjsCollabAdapter({
      clientId: 'a',
      user: { id: 'ua', name: 'A', color: '#f00' },
      transport: hub.createTransport('a'),
      conflictPolicy: 'hard-lock',
      now: () => fake.now(),
    });
    const adapterB = new YjsCollabAdapter({
      clientId: 'b',
      user: { id: 'ub', name: 'B', color: '#0f0' },
      transport: hub.createTransport('b'),
      now: () => fake.now(),
    });
    const viewer = new YjsCollabAdapter({
      clientId: 'v',
      user: { id: 'uv', name: 'V', color: '#00f' },
      transport: hub.createTransport('v'),
      role: 'viewer',
      now: () => fake.now(),
    });

    await adapterA.connect(doc);
    await adapterB.connect(null);
    await viewer.connect(null);

    const remoteEvents: ChangeSet[] = [];
    adapterB.onRemote((cs) => remoteEvents.push(cs));

    const mkCs = (origin: ChangeSet['origin'], ops: ChangeSet['ops']): ChangeSet => ({
      txId: `tx-${fake.advance(1000)}`,
      label: 'test-op',
      origin,
      clientId: 'a',
      hlc: { wall: fake.now(), logical: 0, clientId: 'a' },
      ops,
      impact: {
        nodes: { added: [], removed: [], updated: [] },
        edges: { added: [], removed: [], updated: [] },
        groups: { added: [], removed: [], updated: [] },
        geometryChanged: true,
        structureChanged: false,
        styleChanged: false,
        viewChanged: false,
      },
    });

    // Viewer RBAC
    expect(() =>
      viewer.pushLocal(
        mkCs('local', [
          {
            op: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [50, 50] },
            inverse: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [100, 100] },
          },
        ])
      )
    ).toThrow(/E_COLLAB_DENIED/);

    // attrsPolicy='external' rejects local origin, allows external origin
    expect(() =>
      adapterA.pushLocal(
        mkCs('local', [
          {
            op: { op: 'node.update', id: 'n1', patch: { attrs: { cpu: 99 } } },
            inverse: { op: 'node.update', id: 'n1', patch: { attrs: { cpu: 10 } } },
          },
        ])
      )
    ).toThrow(/E_COLLAB_DENIED/);

    adapterA.pushLocal(
      mkCs('external', [
        {
          op: { op: 'node.update', id: 'n1', patch: { attrs: { cpu: 88 } } },
          inverse: { op: 'node.update', id: 'n1', patch: { attrs: { cpu: 10 } } },
        },
      ])
    );
    expect(remoteEvents).toHaveLength(1);
    expect(remoteEvents[0]!.origin).toBe('remote');
    expect(adapterB.getDocumentSnapshot().graph.nodes[0]!.attrs.cpu).toBe(88);

    // Local move + undo/redo
    adapterA.pushLocal(
      mkCs('local', [
        {
          op: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [250, 260] },
          inverse: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [100, 100] },
        },
      ])
    );
    expect(adapterB.getDocumentSnapshot().views[VIEW_KEY_NONE]!.positions['n1']).toEqual([250, 260]);
    expect(adapterA.undoManager.undo()).toBe(true);
    expect(adapterB.getDocumentSnapshot().views[VIEW_KEY_NONE]!.positions['n1']).toEqual([100, 100]);
    expect(adapterA.undoManager.redo()).toBe(true);
    expect(adapterB.getDocumentSnapshot().views[VIEW_KEY_NONE]!.positions['n1']).toEqual([250, 260]);

    // Hard-lock blocks peer A when peer B holds active lease
    expect(adapterB.presence.acquireLease(['n1'], 5000)).toBe(true);
    expect(() =>
      adapterA.pushLocal(
        mkCs('local', [
          {
            op: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [1, 1] },
            inverse: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [250, 260] },
          },
        ])
      )
    ).toThrow(/E_COLLAB_DENIED/);

    adapterA.dispose();
    adapterB.dispose();
    viewer.dispose();
  });

  it('[FEAT-58] export-svg produces zero-DOM vector SVG with <defs> reuse, XSS-safe escaping, watermark, and collapsed group card', () => {
    const doc = createMinimalDocument({
      groups: [
        {
          id: 'g-collapsed',
          parentId: null,
          label: 'Cluster <script>alert(1)</script>',
          type: 'default-group',
          attrs: {},
          expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
          aggregateEdges: 'merge-by-type',
          emptyPolicy: 'keep',
        },
      ],
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          {
            id: 'n1',
            type: 'card',
            label: 'GW "A" & <B>\x01',
            groupId: 'g-collapsed',
            attrs: {},
          },
          {
            id: 'n2',
            type: 'card',
            label: "Ext 'Node'",
            groupId: null,
            attrs: { underlay: { image: 'javascript:alert(1)' } },
          },
          { id: 'n3', type: 'card', label: 'Leaf', groupId: null, attrs: {} },
        ],
        edges: [
          {
            id: 'e1',
            type: 'link',
            source: 'n1',
            target: 'n2',
            directed: true,
            label: 'agg-link',
            attrs: {},
          },
          {
            id: 'e2',
            type: 'link',
            source: 'n2',
            target: 'n3',
            directed: true,
            label: '<img src=x onerror=1>',
            attrs: {},
          },
        ],
      },
    });
    doc.views[VIEW_KEY_NONE]!.positions = { n1: [100, 100], n2: [380, 100], n3: [640, 100] };

    const svgEngine = createTopoEngine();
    svgEngine.load(doc);
    const svg = exportDocumentToSvg(svgEngine.getDocument(), svgEngine.theme.getCurrent(), {
      collapsedGroups: new Set(['g-collapsed']),
      watermark: 'CONFIDENTIAL <wm>',
    });
    svgEngine.dispose();

    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('<marker id="topo-arrow"');
    expect(svg).toContain('marker-end="url(#topo-arrow)"');
    expect(svg).toContain('<symbol id="topo-node-badge"');
    expect(svg).toContain('data-collapsed-group="true"');
    expect(svg).toContain('data-aggregated-count="1"');
    expect(svg).toContain('&lt;img src=x onerror=1&gt;');
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('<img src=x');
    expect(svg).not.toContain('javascript:');
    expect(svg).toContain('CONFIDENTIAL &lt;wm&gt;');
    expect(svg).toContain('Ext &apos;Node&apos;');
  });

  it('[FEAT-59] export-png plans tiled export, clamps extreme scales to prevent OOM, writes pHYs DPI metadata, and outputs valid PNG signature', () => {
    const clampedPlan = planFullGraphExportBounds({ x: 0, y: 0, width: 20_000, height: 20_000 }, 4, {
      maxTotalPixels: 16 * 1024 * 1024,
    });
    expect(clampedPlan.clamped).toBe(true);
    expect(clampedPlan.width).toBeLessThanOrEqual(4096);
    expect(clampedPlan.width * clampedPlan.height).toBeLessThanOrEqual(16 * 1024 * 1024);

    expect(() =>
      planFullGraphExportBounds({ x: 0, y: 0, width: 20_000, height: 20_000 }, 4, {
        clampOnOversize: false,
      })
    ).toThrow(/E_EXPORT_OVERSIZE/);

    expect(() =>
      encodeScanlinesToPng({
        width: 40_000,
        height: 10,
        getScanlineRgba: () => new Uint8Array(40_000 * 4),
      })
    ).toThrow(/E_EXPORT_OVERSIZE/);

    const result = exportTiledTopologyToPng({
      worldBounds: { x: 0, y: 0, width: 300, height: 120 },
      scale: 2,
      bandHeight: 64,
      maxTileWidth: 256,
      baseDpi: 96,
      rasterizeTile: ({ pixelWidth, pixelHeight }) => {
        const buf = new Uint8Array(pixelWidth * pixelHeight * 4);
        buf.fill(255);
        return buf;
      },
    });

    expect(result.plan.width).toBe(600);
    expect(result.plan.height).toBe(240);
    expect(result.plan.dpi).toBe(192);
    expect(result.bandCount).toBe(4); // ceil(240 / 64)
    expect(result.tileCount).toBe(12); // 3 cols (600/256) * 4 bands

    expect(Array.from(result.png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const chunks = parsePngChunks(result.png);
    const ihdrIdx = chunks.findIndex((c) => c.type === 'IHDR');
    const physIdx = chunks.findIndex((c) => c.type === 'pHYs');
    const idatIdx = chunks.findIndex((c) => c.type === 'IDAT');
    expect(ihdrIdx).toBe(0);
    expect(physIdx).toBeGreaterThan(ihdrIdx);
    expect(physIdx).toBeLessThan(idatIdx);
    expect(chunks[chunks.length - 1]!.type).toBe('IEND');

    const ihdr = chunks[ihdrIdx]!.data;
    expect(readUint32BE(ihdr, 0)).toBe(600);
    expect(readUint32BE(ihdr, 4)).toBe(240);
    expect(ihdr[8]).toBe(8);
    expect(ihdr[9]).toBe(6);

    const phys = chunks[physIdx]!.data;
    const expectedPpm = dpiToPixelsPerMeter(192);
    expect(readUint32BE(phys, 0)).toBe(expectedPpm);
    expect(readUint32BE(phys, 4)).toBe(expectedPpm);
    expect(phys[8]).toBe(1);
  });

  it('[FEAT-60] adapter-x6 round-trips X6 JSON bidirectionally and exposes compatible graph adapter API', () => {
    const x6Input = {
      nodes: [
        { id: 'r1', shape: 'device-card', x: 100, y: 120, label: 'Router-1', data: { role: 'edge' } },
        { id: 's1', shape: 'device-card', x: 320, y: 120, label: 'Switch-1', data: { role: 'core' } },
      ],
      edges: [{ id: 'l1', source: 'r1', target: 's1', labels: [{ attrs: { text: { text: '10G' } } }] }],
    };

    const doc = fromX6JSON(x6Input, { title: 'X6 Import' });
    expect(doc.meta.title).toBe('X6 Import');
    expect(doc.graph.nodes.map((n) => n.id)).toEqual(['r1', 's1']);
    expect(doc.views[VIEW_KEY_NONE]!.positions['r1']).toEqual([100, 120]);
    expect(doc.graph.edges[0]!.label).toBe('10G');

    const exported = toX6JSON(doc);
    expect(exported.nodes).toHaveLength(2);
    expect(exported.edges).toHaveLength(1);
    expect(exported.cells).toHaveLength(3);
    expect(exported.nodes[0]!.x).toBe(100);
    expect(exported.nodes[0]!.y).toBe(120);
    expect(exported.nodes[0]!.label).toBe('Router-1');
    expect(exported.nodes[0]!.data).toMatchObject({ role: 'edge' });

    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const adapter = createX6GraphAdapter(engine);
    adapter.batchUpdate('seed-x6', () => {
      adapter.addNode({ id: 'a', shape: 'device-card', x: 0, y: 0, label: 'A' });
      adapter.addNode({ id: 'b', shape: 'device-card', x: 200, y: 0, label: 'B' });
      adapter.addNode({ id: 'c', shape: 'device-card', x: 400, y: 0, label: 'C' });
      adapter.addEdge({ id: 'e1', source: 'a', target: 'b' });
      adapter.addEdge({ id: 'e2', source: 'b', target: 'c' });
    });

    expect(adapter.getNeighbors('a', { outgoing: true }).map((n) => n.id)).toEqual(['b']);
    expect(adapter.getSuccessors('a').map((n) => n.id)).toEqual(['b', 'c']);
    expect(adapter.getPredecessors('c').map((n) => n.id)).toEqual(['b', 'a']);
    expect(adapter.getShortestPath('a', 'c')).toEqual(['a', 'b', 'c']);

    adapter.select(['b']);
    expect(adapter.isSelected('b')).toBe(true);
    adapter.cleanSelection();
    expect(adapter.getSelectedCellCount()).toBe(0);

    expect(adapter.canUndo()).toBe(true);
    adapter.undo();
    expect(adapter.getCellCount()).toBe(0);
    adapter.redo();
    expect(adapter.getCellCount()).toBe(5);
    engine.dispose();
  });

  it('[FEAT-61] preset-itnet registers full domain pack and produces a semantically valid demo document with i18n labels', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const doc = createItNetDemoDocument();

    const validation = validateDocumentSemantic(doc);
    expect(validation.ok).toBe(true);
    expect(validation.errors).toHaveLength(0);

    engine.load(doc);
    for (const icon of ['router', 'firewall', 'switch', 'server']) {
      expect(engine.plugins.getIcon(icon)).toBeDefined();
    }
    expect(engine.plugins.getNodeTemplate('device-card')).toBeDefined();
    expect(engine.plugins.getEdgeTemplate('physical-link')).toBeDefined();
    expect(engine.plugins.getEdgeTemplate('logical-link')).toBeDefined();
    expect(doc.zoneDimensions.map((z) => z.id)).toEqual(['subnet', 'deviceType', 'securityDomain']);

    engine.execute('zone.switchDimension', { dimensionId: 'securityDomain' });
    expect(engine.zones.getProjection().zones.size).toBe(4);

    expect(getItNetLegendLabels('en-US')['edge:type:physical-link']).toBe('Physical Link');
    expect(getItNetStatusLabel('up', 'zh-CN')).toBe('正常');
    expect(getItNetEdgeTypeLabel('logical-link', 'en-US')).toBe('Logical Link');
    expect(getItNetDeviceTypeLabel('firewall', 'en-US')).toBe('Firewall');
    engine.dispose();
  });

  it('[FEAT-62] adapter-kit FrameworkAdapterBridge skips identical refs without selection echo and GpuContextManager evicts LRU hidden contexts', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const doc = createItNetDemoDocument();
    const emittedSelections: Array<readonly ElementId[]> = [];
    const bridge = new FrameworkAdapterBridge(engine, {
      onSelectionEmit: (ids) => emittedSelections.push(ids),
    });

    const loadSpy = vi.spyOn(engine, 'load');
    bridge.syncProps({ document: doc, theme: 'dark', selection: ['rt-wan-01'] });
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(emittedSelections).toHaveLength(0); // selection from props does not echo back

    // Same document ref skipped
    bridge.syncProps({ document: doc, theme: 'dark', selection: ['rt-wan-01'] });
    expect(loadSpy).toHaveBeenCalledTimes(1);

    // Engine selection mutation emits outward
    engine.selection.set(['fw-dmz-01'], 'local');
    expect(emittedSelections).toEqual([['fw-dmz-01']]);

    bridge.dispose();
    engine.dispose();

    // GpuContextManager LRU eviction & restore
    const manager = new GpuContextManager(2);
    const mkInst = (id: string, visible: boolean, lastActive: number) => {
      const inst: ManagedGpuInstance & { frozenCalls: number; restoreCalls: number } = {
        id,
        frozenCalls: 0,
        restoreCalls: 0,
        isVisible: () => visible,
        lastActiveAt: () => lastActive,
        freezeToSnapshot() {
          this.frozenCalls += 1;
        },
        restoreContext() {
          this.restoreCalls += 1;
        },
      };
      return inst;
    };

    const gVis = mkInst('vis', true, 1);
    const gOld = mkInst('hidden-old', false, 10);
    const gNew = mkInst('hidden-new', false, 20);

    manager.acquire(gVis);
    manager.acquire(gOld);
    manager.acquire(gNew); // evicts gOld (hidden + oldest), keeps gVis (visible)

    expect(manager.activeCount).toBe(2);
    expect(manager.isFrozen('hidden-old')).toBe(true);
    expect(gOld.frozenCalls).toBe(1);
    expect(manager.isFrozen('vis')).toBe(false);

    // Re-acquire gOld restores it and evicts gNew
    manager.acquire(gOld);
    expect(manager.isFrozen('hidden-old')).toBe(false);
    expect(gOld.restoreCalls).toBe(1);
    expect(manager.isFrozen('hidden-new')).toBe(true);
    expect(gNew.frozenCalls).toBe(1);
  });
});
