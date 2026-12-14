import { describe, expect, it } from 'vitest';
import {
  createTopoEngine,
  HistoryStack,
  PluginHost,
  TOPO_PROTOCOL_VERSION,
  validateNodeTemplateBudget,
  VIEW_KEY_NONE,
  type ChangeSet,
  type NodeTemplateDefinition,
  type TopoDocument,
  type TopoPluginDefinition,
} from '@nova-cbb/topo-core';

function makeMinimalDoc(): TopoDocument {
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'doc-engine-spec',
    meta: {
      createdAt: '2026-12-08T00:00:00Z',
      updatedAt: '2026-12-08T00:00:00Z',
      revision: 1,
    },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n1', type: 'box', label: 'Node 1', groupId: null, attrs: { tier: 'alpha', score: 10 } },
        { id: 'n2', type: 'box', label: 'Node 2', groupId: null, attrs: { tier: 'beta', score: 20 } },
        { id: 'n3', type: 'box', label: 'Node 3', groupId: null, attrs: { tier: 'alpha', score: 30 } },
      ],
      edges: [
        { id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} },
      ],
    },
    zoneDimensions: [
      {
        id: 'tier',
        label: 'Tier Zone',
        resolver: { resolver: 'attr-value', params: { path: 'attrs.tier' } },
        unmatched: 'other-zone',
        multiValue: 'first',
        arrangement: { kind: 'row' },
        innerLayout: { algorithm: 'grid' },
        padding: 24,
        gap: 32,
        growAnchor: 'top-left',
        emptyPolicy: 'remove',
        compactOnShrink: false,
      },
    ],
    activeView: VIEW_KEY_NONE,
    groups: [],
    views: {
      [VIEW_KEY_NONE]: {
        viewKey: VIEW_KEY_NONE,
        positions: {
          n1: [100, 100],
          n2: [300, 100],
          n3: [500, 100],
        },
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
          autoPinOnDrag: true,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 8,
        },
      },
    },
    styles: { classes: [], classAssignments: {}, overrides: {}, encodings: [] },
    theme: { themeId: 'ops-dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

function fakeChangeSet(id: string, label: string, origin: ChangeSet['origin'] = 'local'): ChangeSet {
  return {
    txId: id,
    label,
    origin,
    clientId: 'c1',
    hlc: { wall: 1000, logical: 1, clientId: 'c1' },
    ops: [
      {
        op: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [120, 140] },
        inverse: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [100, 100] },
      },
    ],
    impact: {
      nodes: { added: [], removed: [], updated: [] },
      edges: { added: [], removed: [], updated: [] },
      groups: { added: [], removed: [], updated: [] },
      geometryChanged: true,
      structureChanged: false,
      styleChanged: false,
      viewChanged: false,
    },
  };
}

describe('HistoryStack (watermarks, merge window, INV-COLLAB-03)', () => {
  it('ignores remote changesets and coalesces consecutive user ops within mergeWindowMs', () => {
    let clock = 1000;
    const stack = new HistoryStack(
      { maxEntries: 3, mergeWindowMs: 500, maxMemoryBytes: 1024 * 1024 },
      () => clock
    );

    // INV-COLLAB-03: 远端协同变更不得进入本地撤销栈
    stack.push(fakeChangeSet('tx-remote', 'node.move', 'remote'), true);
    expect(stack.canUndo).toBe(false);
    expect(stack.undoCount).toBe(0);

    // 500ms 时间窗内连续拖拽合并为单个撤销项
    stack.push(fakeChangeSet('tx-1', 'node.move', 'local'), true);
    clock = 1300;
    stack.push(fakeChangeSet('tx-2', 'node.move', 'local'), true);
    expect(stack.undoCount).toBe(1);

    // 超过时间窗后拆分为新条目
    clock = 2000;
    stack.push(fakeChangeSet('tx-3', 'node.move', 'local'), true);
    expect(stack.undoCount).toBe(2);

    const popped = stack.popUndo();
    expect(popped?.changeSets).toHaveLength(1);
    expect(stack.canRedo).toBe(true);

    const firstMerged = stack.popUndo();
    expect(firstMerged?.changeSets).toHaveLength(2);
  });

  it('evicts oldest FIFO entries when maxEntries or maxMemoryBytes is exceeded', () => {
    const stack = new HistoryStack({ maxEntries: 2, mergeWindowMs: 0, maxMemoryBytes: 100_000 });
    stack.push(fakeChangeSet('tx-a', 'cmd-a'));
    stack.push(fakeChangeSet('tx-b', 'cmd-b'));
    stack.push(fakeChangeSet('tx-c', 'cmd-c'));

    expect(stack.undoCount).toBe(2);
    expect(stack.popUndo()?.label).toBe('cmd-c');
    expect(stack.popUndo()?.label).toBe('cmd-b');
    expect(stack.canUndo).toBe(false);
  });
});

describe('PluginHost & validateNodeTemplateBudget (V-10)', () => {
  it('orders plugins via Kahn DAG + enforce tiers and cleans up failed setup registrations', () => {
    const bootLog: string[] = [];

    const postPlugin: TopoPluginDefinition = {
      name: 'plugin-post',
      version: '1.0.0',
      enforce: 'post',
      dependsOn: ['plugin-core'],
      setup() {
        bootLog.push('post');
      },
    };

    const corePlugin: TopoPluginDefinition<{ prefix: string }, { tag: string }> = {
      name: 'plugin-core',
      version: '1.0.0',
      dependsOn: ['plugin-pre'],
      setup(_ctx, opts) {
        bootLog.push(`core:${opts.prefix}`);
        return { tag: opts.prefix };
      },
    };

    const prePlugin: TopoPluginDefinition = {
      name: 'plugin-pre',
      version: '1.0.0',
      enforce: 'pre',
      setup() {
        bootLog.push('pre');
      },
    };

    const host = new PluginHost();
    host.loadAll([postPlugin, [corePlugin, { prefix: 'v1' }], prePlugin]);
    expect(bootLog).toEqual(['pre', 'core:v1', 'post']);
    expect(host.getApi<{ tag: string }>('plugin-core')?.tag).toBe('v1');

    // setup 中途抛错应自动回滚该插件已注册模板
    const brokenPlugin: TopoPluginDefinition = {
      name: 'plugin-broken',
      version: '1.0.0',
      setup(ctx) {
        ctx.templates.registerNode({
          type: 'ghost-card',
          size: { width: 100, height: 40 },
          shape: 'rect',
          primitives: [{ kind: 'rect', id: 'bg', box: { x: 0, y: 0, w: '100%', h: '100%' } }],
        });
        throw new Error('boom during setup');
      },
    };

    expect(() => host.loadAll([brokenPlugin])).toThrow(/boom during setup/);
    expect(host.getNodeTemplate('ghost-card')).toBeUndefined();
  });

  it('rejects cyclic dependencies, missing dependencies, and >12 primitive templates (E_TEMPLATE_BUDGET)', () => {
    const a: TopoPluginDefinition = { name: 'p-a', version: '1.0.0', dependsOn: ['p-b'], setup() {} };
    const b: TopoPluginDefinition = { name: 'p-b', version: '1.0.0', dependsOn: ['p-a'], setup() {} };
    const host = new PluginHost();
    expect(() => host.loadAll([a, b])).toThrow(/E_PLUGIN: Cyclic/);

    const missing: TopoPluginDefinition = { name: 'p-c', version: '1.0.0', dependsOn: ['nope'], setup() {} };
    expect(() => host.loadAll([missing])).toThrow(/E_PLUGIN:.*missing dependency/);

    const overBudgetTemplate: NodeTemplateDefinition = {
      type: 'over-budget',
      size: { width: 120, height: 60 },
      shape: 'rect',
      primitives: Array.from({ length: 13 }, (_, idx) => ({
        kind: 'rect' as const,
        id: `r-${idx}`,
        box: { x: 0, y: 0, w: 10, h: 10 },
      })),
    };
    expect(() => validateNodeTemplateBudget(overBudgetTemplate)).toThrow(/E_TEMPLATE_BUDGET/);
  });
});

describe('createTopoEngine end-to-end synchronous commands', () => {
  it('supports applyPatch, zone dimension switch (INV-ZONE-04), group lifecycle, undo/redo, and readonly veto', () => {
    let clock = 1000;
    const engine = createTopoEngine({ now: () => (clock += 1000) });
    engine.load(makeMinimalDoc());

    // 1. node.move + undo / redo
    engine.execute('node.move', { ids: ['n1'], delta: { x: 40, y: 25 } });
    expect(engine.state.getView(engine.state.activeView)?.positions['n1']).toEqual([140, 125]);
    expect(engine.history.canUndo).toBe(true);

    engine.history.undo();
    expect(engine.state.getView(engine.state.activeView)?.positions['n1']).toEqual([100, 100]);
    engine.history.redo();
    expect(engine.state.getView(engine.state.activeView)?.positions['n1']).toEqual([140, 125]);

    // 2. zone.switchDimension 保留原视图状态并激活投影 (INV-ZONE-04)
    engine.execute('zone.switchDimension', { dimensionId: 'tier' });
    expect(engine.zones.getActiveDimensionId()).toBe('tier');
    const zoneProj = engine.zones.getProjection();
    expect(Array.from(zoneProj.zones.keys()).sort()).toEqual(['alpha', 'beta']);

    // 在 tier 视图移动 n2，切回无分区视图后原视图坐标不被篡改
    engine.execute('node.move', { ids: ['n2'], delta: { x: 50, y: 0 } });
    expect(engine.state.getView('zone:tier')?.positions['n2']).toEqual([350, 100]);
    engine.execute('zone.switchDimension', { dimensionId: null });
    expect(engine.state.getView(VIEW_KEY_NONE)?.positions['n2']).toEqual([300, 100]);

    // 3. 分组生命周期：创建 -> 折叠（产生聚合代表边）-> 展开 -> 解散
    const gid = engine.execute('group.create', {
      label: 'Cluster A',
      members: ['n1', 'n3'],
    });
    expect(engine.state.getNode('n1')?.groupId).toBe(gid);

    engine.execute('group.toggle', { groupId: gid, state: 'collapsed' });
    expect(engine.groups.getCollapsedIds().has(gid)).toBe(true);
    const collapsedVis = engine.getVisibleProjection();
    expect(collapsedVis.visibleNodes.has('n1')).toBe(false);
    expect(collapsedVis.visibleEdges.some(e => e.source === gid && e.target === 'n2')).toBe(true);

    engine.execute('group.dissolve', { groupId: gid, keepChildren: true });
    expect(engine.state.getNode('n1')?.groupId).toBeNull();

    // 4. graph.applyPatch (deep-merge + cascade: 'reject' vs 'remove-edges')
    expect(() =>
      engine.execute('graph.applyPatch', {
        removeNodes: ['n1'],
        attrsMerge: 'deep-merge',
        cascade: 'reject',
      })
    ).toThrow(/E_DANGLING_EDGE/);

    engine.execute('graph.applyPatch', {
      upsertNodes: [{ id: 'n2', type: 'box', label: 'Node 2', groupId: null, attrs: { extra: 'ok' } }],
      attrsMerge: 'deep-merge',
      removeNodes: ['n1'],
      cascade: 'remove-edges',
    });
    expect(engine.state.getNode('n1')).toBeUndefined();
    expect(engine.state.getEdge('e1')).toBeUndefined();
    expect(engine.state.getNode('n2')?.attrs).toMatchObject({ tier: 'beta', score: 20, extra: 'ok' });

    // 5. readonly 拦截写命令
    engine.setReadonly(true);
    expect(() =>
      engine.execute('node.move', { ids: ['n2'], delta: { x: 10, y: 10 } })
    ).toThrow(/E_COMMAND_VETOED/);

    // 6. serialize -> 新引擎 load 往返一致性
    const snapshot = engine.serialize();
    const engine2 = createTopoEngine();
    engine2.load(snapshot);
    expect(engine2.serialize().graph).toEqual(snapshot.graph);
  });
});
