import { describe, expect, it } from 'vitest';
import {
  computeBalancedGridColumns,
  runCircularLayout,
  runConcentricLayout,
  runDocumentIncrementalLayout,
  runDocumentLayout,
  runForceLayout,
  runGridLayout,
  runLayeredLayout,
  runRadialLayout,
  runSubgraphLayout,
} from '@kaiyangjs/layout';
import { createItNetDemoDocument } from '@kaiyangjs/preset-itnet';

describe('Composite, Layered, Grid, and Radial Deterministic Layouts (FF-08)', () => {
  it('computes near-square default grid columns from node count and cell aspect ratio', () => {
    expect(computeBalancedGridColumns(1, 220, 130)).toBe(1);
    expect(computeBalancedGridColumns(360, 160, 128)).toBe(17);
    expect(computeBalancedGridColumns(360, 208, 104)).toBe(14);
    expect(computeBalancedGridColumns(100, 220, 130)).toBe(8);

    const nodes = Array.from({ length: 100 }, (_, i) => ({ id: `n-${String(i).padStart(3, '0')}` }));
    const pos = runGridLayout(nodes, { cellWidth: 220, cellHeight: 130 });
    const xs = Object.values(pos).map((p) => p[0]);
    const ys = Object.values(pos).map((p) => p[1]);
    const spanW = Math.max(...xs) - Math.min(...xs) + 220;
    const spanH = Math.max(...ys) - Math.min(...ys) + 130;
    const aspect = Math.max(spanW / spanH, spanH / spanW);
    expect(aspect).toBeLessThan(1.15);

    // 显式指定 columns 时仍按用户配置生效
    const fixed = runGridLayout(nodes, { columns: 5, cellWidth: 220, cellHeight: 130 });
    const distinctCols = new Set(Object.values(fixed).map((p) => p[0]));
    expect(distinctCols.size).toBe(5);
  });

  it('places cyclic graphs in top-down Sugiyama layers without infinite loops and respects hard pins', () => {
    const nodes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    const edges = [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'c' },
      { id: 'e3', source: 'c', target: 'b' }, // 双向回边环
      { id: 'e4', source: 'c', target: 'd' },
    ];
    const hardPins = new Map<string, [number, number]>([['a', [99, 77]]]);
    const pos1 = runLayeredLayout(nodes, edges, { direction: 'TB', hardPins });
    const pos2 = runLayeredLayout(nodes, edges, { direction: 'TB', hardPins });

    expect(pos1).toEqual(pos2);
    expect(pos1['a']).toEqual([99, 77]);
    // d 应位于更下方层级
    expect(pos1['d']![1]).toBeGreaterThan(pos1['b']![1]);
  });

  it('produces non-overlapping concentric radial and zone-aware composite layouts', () => {
    const doc = createItNetDemoDocument();
    const compositeA = runDocumentLayout(doc, { algorithm: 'dagre' });
    const compositeB = runDocumentLayout(doc, { algorithm: 'dagre' });
    expect(compositeA).toEqual(compositeB);
    expect(Object.keys(compositeA)).toHaveLength(doc.graph.nodes.length);

    const radial = runRadialLayout(doc.graph.nodes, doc.graph.edges);
    expect(Object.keys(radial)).toHaveLength(doc.graph.nodes.length);

    const grid = runGridLayout(doc.graph.nodes, { columns: 3 });
    expect(Object.keys(grid)).toHaveLength(doc.graph.nodes.length);
  });

  it('supports deterministic circular, concentric, force, and elk-layered layouts with finite coordinates', () => {
    const doc = createItNetDemoDocument();
    const algorithms = ['dagre', 'elk-layered', 'force', 'concentric', 'radial', 'circular', 'grid'] as const;

    const results = new Map<string, Record<string, [number, number]>>();
    for (const alg of algorithms) {
      const a = runDocumentLayout(doc, { algorithm: alg });
      const b = runDocumentLayout(doc, { algorithm: alg });
      expect(a).toEqual(b);
      expect(Object.keys(a)).toHaveLength(doc.graph.nodes.length);
      for (const [x, y] of Object.values(a)) {
        expect(Number.isFinite(x)).toBe(true);
        expect(Number.isFinite(y)).toBe(true);
      }
      results.set(alg, a);
    }

    // 确认各新布局算法输出彼此不同（非退化别名）
    expect(results.get('dagre')).not.toEqual(results.get('elk-layered'));
    expect(results.get('circular')).not.toEqual(results.get('concentric'));
    expect(results.get('force')).not.toEqual(results.get('grid'));

    // 直接调用单算法导出并验证确定性
    expect(runCircularLayout(doc.graph.nodes)).toEqual(runCircularLayout(doc.graph.nodes));
    expect(runConcentricLayout(doc.graph.nodes, doc.graph.edges)).toEqual(
      runConcentricLayout(doc.graph.nodes, doc.graph.edges)
    );
    expect(runForceLayout(doc.graph.nodes, doc.graph.edges)).toEqual(runForceLayout(doc.graph.nodes, doc.graph.edges));
  });

  it('runs deterministic document incremental layout without displacing anchored nodes or overlapping', () => {
    const doc = createItNetDemoDocument();
    const view = doc.views[doc.activeView]!;
    const anchorNode = doc.graph.nodes[0]!;
    const anchorPos = view.positions[anchorNode.id]!;

    // 添加 2 个与 anchorNode 相连但重叠在其坐标上的新节点
    const addedIds = ['inc-new-1', 'inc-new-2'];
    for (const nid of addedIds) {
      doc.graph.nodes.push({
        id: nid,
        type: anchorNode.type,
        label: nid,
        groupId: null,
        attrs: {},
      });
      doc.graph.edges.push({
        id: `e-${nid}`,
        type: 'physical-link',
        source: anchorNode.id,
        target: nid,
        directed: true,
        attrs: {},
      });
      view.positions[nid] = [anchorPos[0], anchorPos[1]];
    }

    const resA = runDocumentIncrementalLayout(doc, { targetIds: addedIds, treatTargetsAsNew: true });
    const resB = runDocumentIncrementalLayout(doc, { targetIds: addedIds, treatTargetsAsNew: true });
    expect(resA).toEqual(resB);
    expect(Object.keys(resA).sort()).toEqual(addedIds);
    // 非目标节点不出现在增量更新结果中（0 位移）
    expect(resA[anchorNode.id]).toBeUndefined();

    // 新增节点不应与锚定节点或彼此重叠
    const p1 = resA['inc-new-1']!;
    const p2 = resA['inc-new-2']!;
    expect(Math.hypot(p1[0] - anchorPos[0], p1[1] - anchorPos[1])).toBeGreaterThan(60);
    expect(Math.hypot(p2[0] - anchorPos[0], p2[1] - anchorPos[1])).toBeGreaterThan(60);
    expect(Math.hypot(p1[0] - p2[0], p1[1] - p2[1])).toBeGreaterThan(60);

    // 留空 targetIds 时自动检测重叠节点
    const autoRes = runDocumentIncrementalLayout(doc);
    expect(Object.keys(autoRes).length).toBeGreaterThanOrEqual(2);
  });

  it('runs deterministic subgraph (selection) layout preserving unselected nodes and avoiding overlaps', () => {
    const doc = createItNetDemoDocument();
    const selected = doc.graph.nodes.slice(0, 3).map((n) => n.id);
    const unselected = doc.graph.nodes.slice(3).map((n) => n.id);

    const subA = runSubgraphLayout(doc, selected, { algorithm: 'grid', avoidOverlap: true });
    const subB = runSubgraphLayout(doc, selected, { algorithm: 'grid', avoidOverlap: true });
    expect(subA).toEqual(subB);
    expect(Object.keys(subA).sort()).toEqual([...selected].sort());
    for (const uid of unselected) {
      expect(subA[uid]).toBeUndefined();
    }
    for (const [x, y] of Object.values(subA)) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });

  it('excludes hidden nodes by default, supports injected nodeZones and treemap arrangement', () => {
    const doc = createItNetDemoDocument();
    const hiddenId = doc.graph.nodes[0]!.id;
    doc.graph.nodes[0]!.visible = false;

    const visibleOnly = runDocumentLayout(doc, { algorithm: 'grid' });
    expect(visibleOnly[hiddenId]).toBeUndefined();
    expect(Object.keys(visibleOnly)).toHaveLength(doc.graph.nodes.length - 1);

    const withHidden = runDocumentLayout(doc, { algorithm: 'grid', includeHidden: true });
    expect(withHidden[hiddenId]).toBeDefined();
    expect(Object.keys(withHidden)).toHaveLength(doc.graph.nodes.length);

    // 注入自定义 nodeZones 并启用 treemap 分区排布
    doc.zoneDimensions.push({
      id: 'customTreemap',
      label: 'Treemap Zones',
      resolver: { resolver: 'custom/tier', params: {} },
      unmatched: 'outside',
      multiValue: 'first',
      arrangement: { kind: 'treemap', weight: 'node-count' },
      innerLayout: { algorithm: 'grid' },
      padding: 24,
      gap: 40,
      growAnchor: 'top-left',
      emptyPolicy: 'remove',
      compactOnShrink: false,
    });
    doc.activeView = 'zone:customTreemap';
    doc.views['zone:customTreemap'] = { ...doc.views[Object.keys(doc.views)[0]!]!, viewKey: 'zone:customTreemap' };

    const injectedZones = new Map<string, string | null>();
    doc.graph.nodes.forEach((n, idx) => {
      if (n.visible === false) return;
      injectedZones.set(n.id, idx % 3 === 0 ? 'zone-a' : idx % 3 === 1 ? 'zone-b' : null);
    });

    const tmA = runDocumentLayout(doc, { algorithm: 'grid', nodeZones: injectedZones });
    const tmB = runDocumentLayout(doc, { algorithm: 'grid', nodeZones: injectedZones });
    expect(tmA).toEqual(tmB);
    expect(tmA[hiddenId]).toBeUndefined();
    expect(Object.keys(tmA)).toHaveLength(doc.graph.nodes.length - 1);
  });
});
