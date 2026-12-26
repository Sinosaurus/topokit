import { describe, expect, it } from 'vitest';
import {
  TOPO_PROTOCOL_VERSION,
  VIEW_KEY_NONE,
  createTopoEngine,
  serializeDocumentCanonical,
  type IntegrityIssue,
  type TopoDocument,
} from '@kaiyangjs/core';
import {
  CrdtTopoDoc,
  InMemoryCollabHub,
  YjsCollabAdapter,
  attachCollabToEngine,
  compareHlc,
  createHlcClock,
  type YDocLike,
  type YMapLike,
} from '../index';

function makeBaseDoc(attrsPolicy: 'collab' | 'external' = 'collab'): TopoDocument {
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'doc-collab-test',
    meta: {
      title: 'Collab Test',
      createdAt: '2026-12-08T00:00:00Z',
      updatedAt: '2026-12-08T00:00:00Z',
      revision: 1,
    },
    graph: {
      attrsPolicy,
      nodes: [
        { id: 'n1', type: 'service', label: 'Alpha', attrs: { tier: 1 }, groupId: null },
        { id: 'n2', type: 'service', label: 'Beta', attrs: { tier: 2 }, groupId: null },
      ],
      edges: [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: { weight: 1 } }],
    },
    zoneDimensions: [],
    activeView: VIEW_KEY_NONE,
    groups: [
      {
        id: 'g1',
        parentId: null,
        label: 'Group 1',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
      {
        id: 'g2',
        parentId: null,
        label: 'Group 2',
        type: 'default-group',
        attrs: {},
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

describe('@kaiyangjs/collab-yjs', () => {
  it('HLC 时钟保持严格全序与单调推进', () => {
    let t = 1000;
    const clockA = createHlcClock('client-a', () => t);
    const clockB = createHlcClock('client-b', () => t);

    const a1 = clockA.tick();
    const a2 = clockA.tick();
    expect(compareHlc(a1, a2)).toBeLessThan(0);

    const b1 = clockB.tick();
    // 同一毫秒逻辑 0 时按 clientId 字典序排序
    expect(compareHlc(a1, b1)).toBeLessThan(0);

    // 接收未来时间戳后，本地时钟单调跃升
    const merged = clockA.receive({ wall: 2000, logical: 5, clientId: 'client-b' });
    expect(merged.wall).toBe(2000);
    expect(merged.logical).toBe(6);
    expect(compareHlc(merged, { wall: 2000, logical: 5, clientId: 'client-b' })).toBeGreaterThan(0);
  });

  it('INV-COLLAB-01: 多端并发、乱序投递与离线重连后收敛至逐位一致文档（含原子 [x,y] 防撕裂）', async () => {
    let now = 10_000;
    const hub = new InMemoryCollabHub();
    const engineA = createTopoEngine({ id: 'eng-a', now: () => now });
    const engineB = createTopoEngine({ id: 'eng-b', now: () => now });

    const adapterA = new YjsCollabAdapter({
      clientId: 'client-a',
      user: { id: 'u1', name: 'Alice', color: '#38BDF8' },
      transport: hub.createTransport('client-a'),
      now: () => now,
    });
    const adapterB = new YjsCollabAdapter({
      clientId: 'client-b',
      user: { id: 'u2', name: 'Bob', color: '#34D399' },
      transport: hub.createTransport('client-b'),
      now: () => now,
    });

    const docA = await adapterA.connect(makeBaseDoc());
    const docB = await adapterB.connect(null);
    engineA.load(docA);
    engineB.load(docB);

    const bindA = attachCollabToEngine(engineA, adapterA);
    const bindB = attachCollabToEngine(engineB, adapterB);

    // 1. 开启缓冲模式模拟网络乱序投递，两端同时修改同一节点的不同字段与坐标
    hub.setBufferedMode(true);
    now = 11_000;
    engineA.transaction('a-edit', (apply) => {
      apply({ op: 'node.update', id: 'n1', patch: { label: 'Alpha-From-A' } });
      apply({ op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [111, 222] });
    });

    now = 11_005;
    engineB.transaction('b-edit', (apply) => {
      apply({ op: 'node.update', id: 'n1', patch: { attrs: { status: 'active' } } });
      apply({ op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [888, 999] });
    });

    // 逆序冲刷数据包
    hub.flushOutOfOrder();
    hub.setBufferedMode(false);

    // 验证字段无损合并（label 来自 A，attrs.status 来自 B）且坐标原子 LWW 无 X/Y 撕裂
    const snapA1 = adapterA.getDocumentSnapshot();
    const snapB1 = adapterB.getDocumentSnapshot();
    expect(serializeDocumentCanonical(snapA1)).toBe(serializeDocumentCanonical(snapB1));
    const n1 = snapA1.graph.nodes.find((n) => n.id === 'n1')!;
    expect(n1.label).toBe('Alpha-From-A');
    expect(n1.attrs.status).toBe('active');
    expect(snapA1.views[VIEW_KEY_NONE]?.positions['n1']).toEqual([888, 999]);

    // 2. 模拟 client-b 离线，双端独立编辑后重连补齐同步
    hub.setOffline('client-b', true);
    expect(adapterB.status).toBe('reconnecting');

    now = 12_000;
    engineA.execute('node.setPosition', { positions: [{ id: 'n2', value: [450, 260] }] });

    now = 12_500;
    engineB.execute('graph.applyPatch', {
      upsertNodes: [{ id: 'n3', type: 'service', label: 'Gamma', attrs: { tier: 3 }, groupId: null }],
      attrsMerge: 'replace',
      cascade: 'remove-edges',
    });

    hub.setOffline('client-b', false);
    expect(adapterB.status).toBe('live');

    // 验证两端 CRDT 文档与两套引擎状态完全逐位一致
    const finalA = adapterA.getDocumentSnapshot();
    const finalB = adapterB.getDocumentSnapshot();
    expect(serializeDocumentCanonical(finalA)).toBe(serializeDocumentCanonical(finalB));
    expect(finalA.graph.nodes.map((n) => n.id)).toEqual(['n1', 'n2', 'n3']);
    expect(finalA.views[VIEW_KEY_NONE]?.positions['n2']).toEqual([450, 260]);
    expect(engineA.state.getNode('n3')?.label).toBe('Gamma');
    expect(engineB.state.getView(VIEW_KEY_NONE)?.positions['n2']).toEqual([450, 260]);

    bindA.dispose();
    bindB.dispose();
    adapterA.dispose();
    adapterB.dispose();
  });

  it('INV-COLLAB-02: draggingPreview 经由 50ms 节流 Presence 广播，零文档污染、零撤销栈污染', async () => {
    let now = 20_000;
    const hub = new InMemoryCollabHub();
    const adapterA = new YjsCollabAdapter({
      clientId: 'client-a',
      user: { id: 'u1', name: 'Alice', color: '#38BDF8' },
      transport: hub.createTransport('client-a'),
      presenceThrottleMs: 50,
      now: () => now,
    });
    const adapterB = new YjsCollabAdapter({
      clientId: 'client-b',
      user: { id: 'u2', name: 'Bob', color: '#34D399' },
      transport: hub.createTransport('client-b'),
      presenceThrottleMs: 50,
      now: () => now,
    });

    await adapterA.connect(makeBaseDoc());
    await adapterB.connect(null);

    const beforeCanonical = serializeDocumentCanonical(adapterB.getDocumentSnapshot());
    const presenceEventsOnB: string[][] = [];
    adapterB.presence.onChange((ids) => presenceEventsOnB.push(ids));

    // 在 40ms 窗口内高频推送 5 次 draggingPreview，应仅立即广播首帧
    adapterA.presence.setLocal({ dragging: ['n1'] });
    const baseBroadcasts = adapterA.presence.broadcastCount;

    now += 10;
    adapterA.presence.setLocal({ draggingPreview: { n1: [110, 100] } });
    now += 10;
    adapterA.presence.setLocal({ draggingPreview: { n1: [120, 100] } });
    now += 10;
    adapterA.presence.setLocal({ draggingPreview: { n1: [130, 100] } });
    expect(adapterA.presence.broadcastCount).toBe(baseBroadcasts);

    // 超过 50ms 后再次推送，触发第二次广播
    now += 30;
    adapterA.presence.setLocal({ draggingPreview: { n1: [150, 100] } });
    expect(adapterA.presence.broadcastCount).toBe(baseBroadcasts + 1);

    // B 收到了在线态预览，但文档坐标与撤销栈完全未被污染
    const seenAOnB = adapterB.presence.getAll().get('client-a');
    expect(seenAOnB?.draggingPreview?.['n1']).toEqual([150, 100]);
    expect(serializeDocumentCanonical(adapterB.getDocumentSnapshot())).toBe(beforeCanonical);
    expect(adapterA.undoManager.canUndo()).toBe(false);
    expect(adapterB.undoManager.canUndo()).toBe(false);
    expect(presenceEventsOnB.length).toBeGreaterThan(0);

    adapterA.dispose();
    adapterB.dispose();
  });

  it('INV-COLLAB-03: 客户端 A 执行 Undo/Redo 仅回滚 A 的操作，绝不覆盖客户端 B 的提交', async () => {
    let now = 30_000;
    const hub = new InMemoryCollabHub();
    const engineA = createTopoEngine({ id: 'eng-a', now: () => now });
    const engineB = createTopoEngine({ id: 'eng-b', now: () => now });

    const adapterA = new YjsCollabAdapter({
      clientId: 'client-a',
      user: { id: 'u1', name: 'Alice', color: '#38BDF8' },
      transport: hub.createTransport('client-a'),
      now: () => now,
    });
    const adapterB = new YjsCollabAdapter({
      clientId: 'client-b',
      user: { id: 'u2', name: 'Bob', color: '#34D399' },
      transport: hub.createTransport('client-b'),
      now: () => now,
    });

    engineA.load(await adapterA.connect(makeBaseDoc()));
    engineB.load(await adapterB.connect(null));
    const bindA = attachCollabToEngine(engineA, adapterA);
    const bindB = attachCollabToEngine(engineB, adapterB);

    // A 移动 n1
    now += 1000;
    engineA.execute('node.setPosition', { positions: [{ id: 'n1', value: [500, 500] }] });
    adapterA.undoManager.stopCapturing();

    // B 移动 n2
    now += 1000;
    engineB.execute('node.setPosition', { positions: [{ id: 'n2', value: [700, 700] }] });

    expect(adapterA.undoManager.canUndo()).toBe(true);
    expect(adapterB.undoManager.canUndo()).toBe(true);

    // A 撤销自己的操作
    now += 1000;
    expect(adapterA.undoManager.undo()).toBe(true);

    // n1 回到 [100, 100]，但 B 修改的 n2 必须保持 [700, 700]
    expect(engineA.state.getView(VIEW_KEY_NONE)?.positions['n1']).toEqual([100, 100]);
    expect(engineA.state.getView(VIEW_KEY_NONE)?.positions['n2']).toEqual([700, 700]);
    expect(engineB.state.getView(VIEW_KEY_NONE)?.positions['n1']).toEqual([100, 100]);
    expect(engineB.state.getView(VIEW_KEY_NONE)?.positions['n2']).toEqual([700, 700]);

    // A 重做自己的操作
    now += 1000;
    expect(adapterA.undoManager.redo()).toBe(true);
    expect(engineB.state.getView(VIEW_KEY_NONE)?.positions['n1']).toEqual([500, 500]);
    expect(engineB.state.getView(VIEW_KEY_NONE)?.positions['n2']).toEqual([700, 700]);

    bindA.dispose();
    bindB.dispose();
    adapterA.dispose();
    adapterB.dispose();
  });

  it('T-COLLAB-01 & 分组成环自愈: 并发删点加边与分组成环由最小在线 clientId 确定性修复', async () => {
    let now = 40_000;
    const hub = new InMemoryCollabHub();
    const issuesA: IntegrityIssue[] = [];
    const issuesB: IntegrityIssue[] = [];

    const adapterA = new YjsCollabAdapter({
      clientId: 'client-a',
      user: { id: 'u1', name: 'Alice', color: '#38BDF8' },
      transport: hub.createTransport('client-a'),
      now: () => now,
      onIntegrityIssue: (issue) => issuesA.push(issue),
    });
    const adapterB = new YjsCollabAdapter({
      clientId: 'client-b',
      user: { id: 'u2', name: 'Bob', color: '#34D399' },
      transport: hub.createTransport('client-b'),
      now: () => now,
      onIntegrityIssue: (issue) => issuesB.push(issue),
    });

    const engineA = createTopoEngine({ id: 'eng-a', now: () => now });
    const engineB = createTopoEngine({ id: 'eng-b', now: () => now });
    engineA.load(await adapterA.connect(makeBaseDoc()));
    engineB.load(await adapterB.connect(null));
    const bindA = attachCollabToEngine(engineA, adapterA);
    const bindB = attachCollabToEngine(engineB, adapterB);

    // 离线制造两类并发结构异常：
    // 1) A 删除 n2，B 新增连向 n2 的悬空边 e-dangling
    // 2) A 设置 g1.parentId = g2，B 设置 g2.parentId = g1（形成环）
    hub.setOffline('client-b', true);

    now += 100;
    engineA.execute('graph.applyPatch', {
      removeNodes: ['n2'],
      attrsMerge: 'replace',
      cascade: 'remove-edges',
    });
    engineA.execute('group.reparent', { groupId: 'g1', parentId: 'g2' });

    now += 100;
    engineB.execute('graph.applyPatch', {
      upsertEdges: [{ id: 'e-dangling', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }],
      attrsMerge: 'replace',
      cascade: 'remove-edges',
    });
    engineB.execute('group.reparent', { groupId: 'g2', parentId: 'g1' });

    // B 重连：字典序最小的在线客户端 client-a 应自动清理悬空边并破除分组成环
    now += 100;
    hub.setOffline('client-b', false);

    const docA = adapterA.getDocumentSnapshot();
    const docB = adapterB.getDocumentSnapshot();
    expect(serializeDocumentCanonical(docA)).toBe(serializeDocumentCanonical(docB));
    // 悬空边已被清除
    expect(docA.graph.edges.find((e) => e.id === 'e-dangling')).toBeUndefined();
    // 分组成环已按最大 ID 规则断开：g2.parentId === null, g1.parentId === 'g2'
    expect(docA.groups.find((g) => g.id === 'g2')?.parentId).toBeNull();
    expect(docA.groups.find((g) => g.id === 'g1')?.parentId).toBe('g2');
    // 仅由最小在线客户端 client-a 触发自愈上报，client-b 不产生重复修复风暴
    expect(issuesA.some((i) => i.kind === 'dangling-edge')).toBe(true);
    expect(issuesA.some((i) => i.kind === 'group-cycle')).toBe(true);
    expect(issuesB.length).toBe(0);

    bindA.dispose();
    bindB.dispose();
    adapterA.dispose();
    adapterB.dispose();
  });

  it('soft-lock / hard-lock 5s 租约冲突策略与到期自动释放', async () => {
    let now = 50_000;
    const hub = new InMemoryCollabHub();
    const adapterA = new YjsCollabAdapter({
      clientId: 'client-a',
      user: { id: 'u1', name: 'Alice', color: '#38BDF8' },
      transport: hub.createTransport('client-a'),
      conflictPolicy: 'hard-lock',
      now: () => now,
    });
    const adapterB = new YjsCollabAdapter({
      clientId: 'client-b',
      user: { id: 'u2', name: 'Bob', color: '#34D399' },
      transport: hub.createTransport('client-b'),
      conflictPolicy: 'hard-lock',
      now: () => now,
    });

    const engineB = createTopoEngine({ id: 'eng-b', now: () => now });
    await adapterA.connect(makeBaseDoc());
    engineB.load(await adapterB.connect(null));

    // A 申请 n1 的 5s 硬锁租约与拖拽软锁提示
    expect(adapterA.presence.acquireLease(['n1'], 5000)).toBe(true);
    adapterA.presence.setLocal({ dragging: ['n1'] });
    expect(adapterB.presence.getSoftLockHolders('n1')).toEqual(['client-a']);

    // 在 5s 租约期内，B 在 hard-lock 下写入 n1 被拒绝
    now += 2000;
    const bindB = attachCollabToEngine(engineB, adapterB);
    expect(() => {
      engineB.execute('node.setPosition', { positions: [{ id: 'n1', value: [200, 200] }] });
    }).toThrow(/E_COLLAB_DENIED/);

    // 切换为 soft-lock 时允许写入
    adapterB.conflictPolicy = 'soft-lock';
    expect(() => {
      engineB.execute('node.setPosition', { positions: [{ id: 'n1', value: [210, 210] }] });
    }).not.toThrow();

    // 切回 hard-lock 并推进时间超过 5000ms，租约自动过期后允许写入
    adapterB.conflictPolicy = 'hard-lock';
    now += 3500;
    expect(() => {
      engineB.execute('node.setPosition', { positions: [{ id: 'n1', value: [220, 220] }] });
    }).not.toThrow();

    bindB.dispose();
    adapterA.dispose();
    adapterB.dispose();
  });

  it('RBAC viewer 拒写与 attrsPolicy=external 写保护（§6.2）', async () => {
    const hub = new InMemoryCollabHub();
    const viewerAdapter = new YjsCollabAdapter({
      clientId: 'viewer-1',
      user: { id: 'u-view', name: 'Viewer', color: '#94A3B8' },
      transport: hub.createTransport('viewer-1'),
      role: 'viewer',
    });
    const editorAdapter = new YjsCollabAdapter({
      clientId: 'editor-1',
      user: { id: 'u-edit', name: 'Editor', color: '#38BDF8' },
      transport: hub.createTransport('editor-1'),
      role: 'editor',
    });

    const viewerEngine = createTopoEngine({ id: 'eng-viewer' });
    const editorEngine = createTopoEngine({ id: 'eng-editor' });
    editorEngine.load(await editorAdapter.connect(makeBaseDoc('external')));
    viewerEngine.load(await viewerAdapter.connect(null));

    const bindViewer = attachCollabToEngine(viewerEngine, viewerAdapter);
    const bindEditor = attachCollabToEngine(editorEngine, editorAdapter);

    // viewer 尝试移动节点 -> E_COLLAB_DENIED
    expect(() => {
      viewerEngine.execute('node.setPosition', { positions: [{ id: 'n1', value: [999, 999] }] });
    }).toThrow(/E_COLLAB_DENIED/);

    // editor 在 attrsPolicy=external 下本地修改 attrs -> E_COLLAB_DENIED
    expect(() => {
      editorEngine.transaction('edit-attrs', (apply) => {
        apply({ op: 'node.update', id: 'n1', patch: { attrs: { tier: 99 } } });
      });
    }).toThrow(/E_COLLAB_DENIED/);

    // 但 origin='external' 业务系统同步 attrs 允许通过
    expect(() => {
      editorEngine.transaction(
        'sync-external-attrs',
        (apply) => {
          apply({ op: 'node.update', id: 'n1', patch: { attrs: { tier: 99 } } });
        },
        { origin: 'external' }
      );
    }).not.toThrow();

    expect(viewerAdapter.getDocumentSnapshot().graph.nodes.find((n) => n.id === 'n1')?.attrs.tier).toBe(99);

    bindViewer.dispose();
    bindEditor.dispose();
    viewerAdapter.dispose();
    editorAdapter.dispose();
  });

  it('YDocLike 结构适配器可双向绑定同步', () => {
    const backing = new Map<string, unknown>();
    const fakeYMap: YMapLike = {
      get: (k) => backing.get(k),
      set: (k, v) => {
        backing.set(k, v);
      },
      delete: (k) => {
        backing.delete(k);
      },
      forEach: (fn) => {
        backing.forEach((v, k) => fn(v, k));
      },
    };
    const fakeYDoc: YDocLike = {
      getMap: () => fakeYMap as YMapLike<never>,
      transact: (fn) => fn(),
    };

    const clock = createHlcClock('ydoc-client', () => 60_000);
    const crdtA = new CrdtTopoDoc();
    crdtA.bindToYDoc(fakeYDoc);
    crdtA.importDocument(makeBaseDoc(), () => clock.tick());

    const crdtB = new CrdtTopoDoc();
    crdtB.bindToYDoc(fakeYDoc);
    expect(serializeDocumentCanonical(crdtB.toTopoDocument())).toBe(serializeDocumentCanonical(crdtA.toTopoDocument()));
  });

  it('CRDT 完整同步 visible 显隐（含 false -> undefined 取消隐藏）、zIndex 与 attrs 键删除墓碑', async () => {
    let now = 70_000;
    const hub = new InMemoryCollabHub();
    const engineA = createTopoEngine({ id: 'eng-vis-a', now: () => now });
    const engineB = createTopoEngine({ id: 'eng-vis-b', now: () => now });

    const adapterA = new YjsCollabAdapter({
      clientId: 'vis-a',
      user: { id: 'u1', name: 'Alice', color: '#38BDF8' },
      transport: hub.createTransport('vis-a'),
      now: () => now,
    });
    const adapterB = new YjsCollabAdapter({
      clientId: 'vis-b',
      user: { id: 'u2', name: 'Bob', color: '#34D399' },
      transport: hub.createTransport('vis-b'),
      now: () => now,
    });

    engineA.load(await adapterA.connect(makeBaseDoc()));
    engineB.load(await adapterB.connect(null));
    const bindA = attachCollabToEngine(engineA, adapterA);
    const bindB = attachCollabToEngine(engineB, adapterB);

    // 1. A 隐藏 n1 与 g1，并修改 zIndex
    now += 100;
    engineA.visibility.hide(['n1', 'g1']);
    now += 100;
    engineA.transaction('z-order', (apply) => {
      apply({ op: 'node.update', id: 'n2', patch: { zIndex: 9 } });
      apply({ op: 'group.update', id: 'g2', patch: { zIndex: 4 } });
    });

    expect(engineB.visibility.isNodeVisible('n1')).toBe(false);
    expect(engineB.visibility.isGroupVisible('g1')).toBe(false);
    expect(engineB.state.getNode('n2')?.zIndex).toBe(9);
    expect(engineB.state.getGroup('g2')?.zIndex).toBe(4);

    // 2. A 恢复显示 n1（visible: false -> undefined）并删除 n1.attrs.tier
    now += 100;
    engineA.visibility.show(['n1']);
    now += 100;
    engineA.transaction('clear-tier', (apply) => {
      apply({ op: 'node.update', id: 'n1', patch: { attrs: {} } });
    });

    expect(engineB.visibility.isNodeVisible('n1')).toBe(true);
    expect(engineB.state.getNode('n1')?.visible).toBeUndefined();
    expect('tier' in (engineB.state.getNode('n1')?.attrs ?? {})).toBe(false);
    expect(serializeDocumentCanonical(adapterA.getDocumentSnapshot())).toBe(
      serializeDocumentCanonical(adapterB.getDocumentSnapshot())
    );

    bindA.dispose();
    bindB.dispose();
    adapterA.dispose();
    adapterB.dispose();
  });

  it('CRDT 保留分组端点连线、完整往返 node.rotation，且删除后重加不复活旧可选字段与属性', async () => {
    let now = 80_000;
    const hub = new InMemoryCollabHub();
    const engineA = createTopoEngine({ id: 'eng-reg-a', now: () => now });
    const engineB = createTopoEngine({ id: 'eng-reg-b', now: () => now });

    const adapterA = new YjsCollabAdapter({
      clientId: 'reg-a',
      user: { id: 'u1', name: 'Alice', color: '#38BDF8' },
      transport: hub.createTransport('reg-a'),
      now: () => now,
    });
    const adapterB = new YjsCollabAdapter({
      clientId: 'reg-b',
      user: { id: 'u2', name: 'Bob', color: '#34D399' },
      transport: hub.createTransport('reg-b'),
      now: () => now,
    });

    const base = makeBaseDoc();
    base.graph.nodes[0]!.rotation = 45;
    base.graph.edges.push({
      id: 'eg1',
      type: 'link',
      source: 'g1',
      target: 'g2',
      directed: true,
      attrs: {},
    });
    base.graph.edges.push({
      id: 'eg2',
      type: 'link',
      source: 'g1',
      target: 'n2',
      directed: false,
      attrs: {},
    });

    engineA.load(await adapterA.connect(base));
    engineB.load(await adapterB.connect(null));
    const bindA = attachCollabToEngine(engineA, adapterA);
    const bindB = attachCollabToEngine(engineB, adapterB);

    // 1. 分组端点连线未被自愈删除，node.rotation 完整往返
    expect(engineA.state.getEdge('eg1')).toBeDefined();
    expect(engineA.state.getEdge('eg2')).toBeDefined();
    expect(engineB.state.getEdge('eg1')).toBeDefined();
    expect(engineB.state.getEdge('eg2')).toBeDefined();
    expect(engineB.state.getNode('n1')?.rotation).toBe(45);

    // 更新 rotation
    now += 100;
    engineA.transaction('rotate-n1', (apply) => {
      apply({ op: 'node.update', id: 'n1', patch: { rotation: 180 } });
    });
    expect(engineB.state.getNode('n1')?.rotation).toBe(180);

    // 2. 删除后以更简字段重新添加同一节点 ID，旧可选字段与 attrs 不得复活
    const crdt = new CrdtTopoDoc();
    const clock = createHlcClock('readd', () => 90_000);
    crdt.applyAtomicOp(
      {
        op: 'node.add',
        node: {
          id: 'nx',
          type: 'router',
          label: 'old-label',
          rotation: 90,
          zIndex: 7,
          visible: false,
          groupId: null,
          attrs: { stale: 'yes' },
        },
      },
      () => clock.tick()
    );
    crdt.applyAtomicOp({ op: 'node.remove', id: 'nx' }, () => clock.tick());
    crdt.applyAtomicOp(
      {
        op: 'node.add',
        node: {
          id: 'nx',
          type: 'switch',
          groupId: null,
          attrs: { fresh: 1 },
        },
      },
      () => clock.tick()
    );
    const readded = crdt.toTopoDocument().graph.nodes.find((n) => n.id === 'nx');
    expect(readded).toBeDefined();
    expect(readded?.type).toBe('switch');
    expect(readded?.label).toBeUndefined();
    expect(readded?.rotation).toBeUndefined();
    expect(readded?.zIndex).toBeUndefined();
    expect(readded?.visible).toBeUndefined();
    expect(readded?.attrs).toEqual({ fresh: 1 });

    bindA.dispose();
    bindB.dispose();
    adapterA.dispose();
    adapterB.dispose();
  });

  it('bindToYDoc 通过 observe 接收后续远端 Yjs 写入', () => {
    const backing = new Map<string, unknown>();
    const observers = new Set<(...args: unknown[]) => void>();
    const fakeYMap: YMapLike = {
      get: (k) => backing.get(k),
      set: (k, v) => {
        backing.set(k, v);
      },
      delete: (k) => {
        backing.delete(k);
      },
      forEach: (fn) => {
        backing.forEach((v, k) => fn(v, k));
      },
      observe: (fn) => {
        observers.add(fn as (...args: unknown[]) => void);
      },
      unobserve: (fn) => {
        observers.delete(fn as (...args: unknown[]) => void);
      },
    };
    const fakeYDoc: YDocLike = {
      getMap: () => fakeYMap as YMapLike<never>,
      transact: (fn) => fn(),
    };

    const crdt = new CrdtTopoDoc();
    crdt.bindToYDoc(fakeYDoc);
    const remoteClock = createHlcClock('remote-peer', () => 95_000);
    const cell = { key: 'node:nr:alive', value: true, deleted: false, hlc: remoteClock.tick() };
    const typeCell = { key: 'node:nr:type', value: 'switch', deleted: false, hlc: remoteClock.tick() };
    const grpCell = { key: 'node:nr:groupId', value: null, deleted: false, hlc: remoteClock.tick() };
    backing.set(cell.key, cell);
    backing.set(typeCell.key, typeCell);
    backing.set(grpCell.key, grpCell);
    for (const fn of observers) fn({}, { origin: 'remote-sync' });

    const remoteNode = crdt.toTopoDocument().graph.nodes.find((n) => n.id === 'nr');
    expect(remoteNode?.type).toBe('switch');
  });
});
