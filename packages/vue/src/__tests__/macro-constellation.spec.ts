import { describe, expect, it } from 'vitest';
import { DEFAULT_LOD_THRESHOLDS } from '@nova-cbb/topo-scene';
import {
  classifyNodeEscapePriority,
  computeAdaptiveEdgeAlpha,
  computeBundledControlPoint,
  computeMacroLodState,
  hitTestMacroClusterBubble,
  normalizeMacroConstellationConfig,
  prepareMacroConstellationFrame,
  ScreenSpaceCollisionGrid,
} from '../macro-constellation';

describe('macro-constellation LOD & bundling helpers', () => {
  it('normalizes boolean and partial configs cleanly', () => {
    expect(normalizeMacroConstellationConfig(false)).toBeNull();
    expect(normalizeMacroConstellationConfig(undefined)).toBeNull();
    expect(normalizeMacroConstellationConfig({ enabled: false })).toBeNull();

    const defaults = normalizeMacroConstellationConfig(true)!;
    expect(defaults.enabled).toBe(true);
    expect(defaults.bundleStrength).toBeCloseTo(0.62, 2);
    expect(defaults.showClusterBubbles).toBe(true);
    expect(defaults.enableVisualEscape).toBe(true);

    const clamped = normalizeMacroConstellationConfig({
      bundleStrength: 2.5,
      maxEscapeLabels: 999,
      hubMinDegree: 1,
    })!;
    expect(clamped.bundleStrength).toBe(0.9);
    expect(clamped.maxEscapeLabels).toBe(80);
    expect(clamped.hubMinDegree).toBe(2);
  });

  it('transitions smoothly across L0 -> L1 -> L2 -> L3 without popping', () => {
    const cfg = normalizeMacroConstellationConfig(true)!;
    const l0Deep = computeMacroLodState(0.14, DEFAULT_LOD_THRESHOLDS, cfg);
    const l0Edge = computeMacroLodState(0.26, DEFAULT_LOD_THRESHOLDS, cfg);
    const l1Mid = computeMacroLodState(0.42, DEFAULT_LOD_THRESHOLDS, cfg);
    const l2Mid = computeMacroLodState(0.75, DEFAULT_LOD_THRESHOLDS, cfg);
    const l3Full = computeMacroLodState(1.2, DEFAULT_LOD_THRESHOLDS, cfg);

    expect(l0Deep.semLod).toBe(0);
    expect(l0Deep.clusterMix).toBe(1);
    expect(l0Deep.ordinaryNodeAlphaMul).toBe(0);
    expect(l0Deep.showEscapeLabels).toBe(true);
    expect(l0Deep.bundleFactor).toBeCloseTo(cfg.bundleStrength, 2);

    // L0 -> L1 连续过渡，单调递减 clusterMix，单调递增 intraEdgeAlphaMul
    expect(l0Edge.clusterMix).toBeLessThan(l0Deep.clusterMix);
    expect(l0Edge.clusterMix).toBeGreaterThan(l1Mid.clusterMix);
    expect(l1Mid.semLod).toBe(1);
    expect(l1Mid.showEscapeLabels).toBe(true);
    expect(l1Mid.ordinaryNodeAlphaMul).toBeGreaterThan(0);

    // L2 / L3：聚簇气泡彻底消失，普通节点 100% 可见，由原生节点卡片接管标签
    expect(l2Mid.semLod).toBe(2);
    expect(l2Mid.clusterMix).toBe(0);
    expect(l2Mid.ordinaryNodeAlphaMul).toBe(1);
    expect(l2Mid.showEscapeLabels).toBe(false);

    expect(l3Full.semLod).toBe(3);
    expect(l3Full.bundleFactor).toBe(0);
    expect(l3Full.intraEdgeAlphaMul).toBe(1);
    expect(l3Full.groupFrameAlphaMul).toBe(1);
  });

  it('attenuates edge alpha adaptively by edge density and LOD', () => {
    expect(computeAdaptiveEdgeAlpha(100, 0, true)).toBe(1);
    const a500 = computeAdaptiveEdgeAlpha(500, 0, true);
    const a4000 = computeAdaptiveEdgeAlpha(4000, 0, true);
    expect(a500).toBeLessThan(1);
    expect(a4000).toBeLessThan(a500);
    expect(a4000).toBeGreaterThanOrEqual(0.16);

    // L3 详情态不做背景压暗
    expect(computeAdaptiveEdgeAlpha(4000, 3, true)).toBe(1);
    expect(computeAdaptiveEdgeAlpha(4000, 0, false)).toBe(1);
  });

  it('bundles cross-cluster control points toward cluster corridor and relaxes to midpoint at beta=0', () => {
    const [mx, my] = computeBundledControlPoint(0, 0, 100, 0, 0, 0, 100, 0, 50, 200, 0);
    expect(mx).toBe(50);
    expect(my).toBe(0);

    const [bx, by] = computeBundledControlPoint(0, 0, 100, 0, 0, 0, 100, 0, 50, 200, 0.6);
    expect(bx).toBeCloseTo(50, 4);
    expect(by).toBeGreaterThan(20);
  });

  it('prioritizes critical > warn > hub for visual escape', () => {
    const cfg = normalizeMacroConstellationConfig(true)!;
    const crit = classifyNodeEscapePriority({ status: 'down', alarmCount: 2 }, 3, cfg);
    const warn = classifyNodeEscapePriority({ severity: 'warning' }, 5, cfg);
    const hub = classifyNodeEscapePriority({ status: 'up' }, 14, cfg);
    const normal = classifyNodeEscapePriority({ status: 'up' }, 2, cfg);

    expect(crit.level).toBe('critical');
    expect(warn.level).toBe('warn');
    expect(hub.level).toBe('hub');
    expect(normal.level).toBe('none');
    expect(crit.score).toBeGreaterThan(warn.score);
    expect(warn.score).toBeGreaterThan(hub.score);
  });

  it('prevents floating labels from overlapping reserved cluster bubbles', () => {
    const grid = new ScreenSpaceCollisionGrid();
    // 预留聚簇气泡区域 (100..180, 100..180)
    grid.reserve(100, 100, 80, 80);
    expect(grid.tryPlace(120, 120, 60, 20, 4)).toBe(false);
    expect(grid.tryPlace(200, 120, 60, 20, 4)).toBe(true);
    // 紧邻第二个已放置标签的重叠检测
    expect(grid.tryPlace(210, 122, 60, 20, 4)).toBe(false);
    expect(grid.count).toBe(2);
  });

  it('hits L0 macro cluster bubbles on double-click and ignores when zoomed into L2+', () => {
    const mockNodes = [
      { id: 'n1', bounds: { x: 80, y: 80, width: 40, height: 40 }, isCollapsedGroup: false, isExternalStub: false },
      { id: 'n2', bounds: { x: 1080, y: 80, width: 40, height: 40 }, isCollapsedGroup: false, isExternalStub: false },
    ];
    const mockDoc = {
      groups: [{ id: 'g1' }, { id: 'g2' }],
      graph: { nodes: [{ id: 'n1' }, { id: 'n2' }] },
    } as never;
    const mockEngine = {
      state: {
        getNode: (id: string) => ({ id, groupId: id === 'n1' ? 'g1' : 'g2' }),
      },
    } as never;
    const mockSnap = { nodes: mockNodes } as never;

    // L0 (zoom = 0.2): n1 中心 (100,100) -> 屏幕 (20,20)
    const hitL0 = hitTestMacroClusterBubble({
      screenX: 22,
      screenY: 22,
      zoom: 0.2,
      tx: 0,
      ty: 0,
      rawConfig: true,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc: mockDoc,
      engine: mockEngine,
      snapshot: mockSnap,
    });
    expect(hitL0).toBe('g1');

    // L2 (zoom = 0.8): 气泡已消散，不应再拦截命中
    const hitL2 = hitTestMacroClusterBubble({
      screenX: 80,
      screenY: 80,
      zoom: 0.8,
      tx: 0,
      ty: 0,
      rawConfig: true,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc: mockDoc,
      engine: mockEngine,
      snapshot: mockSnap,
    });
    expect(hitL2).toBeNull();
  });

  it('caches cluster topology per snapshot across zoom frames and invalidates on theme/config change', () => {
    const mockNodes = [
      { id: 'n1', bounds: { x: 0, y: 0, width: 100, height: 60 }, isCollapsedGroup: false, isExternalStub: false },
      { id: 'n2', bounds: { x: 800, y: 0, width: 100, height: 60 }, isCollapsedGroup: false, isExternalStub: false },
    ];
    const groupById = new Map<string, { id: string; label: string }>([
      ['g1', { id: 'g1', label: 'Cluster A' }],
      ['g2', { id: 'g2', label: 'Cluster B' }],
    ]);
    const mockDoc = {
      groups: [
        { id: 'g1', label: 'Cluster A' },
        { id: 'g2', label: 'Cluster B' },
      ],
      graph: { nodes: [{ id: 'n1' }, { id: 'n2' }] },
      styles: { overrides: {} },
    } as never;
    const mockEngine = {
      state: {
        getNode: (id: string) => ({
          id,
          label: id,
          groupId: id === 'n1' ? 'g1' : 'g2',
          attrs: id === 'n1' ? { severity: 'critical' } : {},
        }),
      },
      liveMetrics: {
        resolveNodeAttrs: (rec: { attrs: Record<string, unknown> }) => rec.attrs,
      },
    } as never;
    const mockSnap = {
      nodes: mockNodes,
      edges: [],
      nodeDegreeMap: new Map([
        ['n1', 10],
        ['n2', 2],
      ]),
    } as never;

    const frameZoom1 = prepareMacroConstellationFrame({
      rawConfig: true,
      zoom: 0.16,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc: mockDoc,
      engine: mockEngine,
      zoneList: [],
      snapshot: mockSnap,
      groupById: groupById as never,
      isLightTheme: false,
      hasLiveMetrics: false,
    })!;
    const frameZoom2 = prepareMacroConstellationFrame({
      rawConfig: true,
      zoom: 0.24,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc: mockDoc,
      engine: mockEngine,
      zoneList: [],
      snapshot: mockSnap,
      groupById: groupById as never,
      isLightTheme: false,
      hasLiveMetrics: false,
    })!;

    // 同一 snapshot 仅缩放变化时，O(1) 命中 WeakMap 缓存，直接复用 clusters 与 nodeClusterMap 引用
    expect(frameZoom2.clusters).toBe(frameZoom1.clusters);
    expect(frameZoom2.nodeClusterMap).toBe(frameZoom1.nodeClusterMap);
    expect(frameZoom1.clusters[0]?.groupId).toBe('g1');

    // 切换主题时缓存失效并重新计算调色板
    const frameLight = prepareMacroConstellationFrame({
      rawConfig: true,
      zoom: 0.24,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc: mockDoc,
      engine: mockEngine,
      zoneList: [],
      snapshot: mockSnap,
      groupById: groupById as never,
      isLightTheme: true,
      hasLiveMetrics: false,
    })!;
    expect(frameLight.clusters).not.toBe(frameZoom1.clusters);

    // 实时指标激活时跳过缓存，确保动态告警实时生效
    const frameLive = prepareMacroConstellationFrame({
      rawConfig: true,
      zoom: 0.24,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc: mockDoc,
      engine: mockEngine,
      zoneList: [],
      snapshot: mockSnap,
      groupById: groupById as never,
      isLightTheme: true,
      hasLiveMetrics: true,
    })!;
    expect(frameLive.clusters).not.toBe(frameLight.clusters);
  });

  it('disables L0 bubble aggregation automatically when drilled down to a single cluster', () => {
    const mockNodes = [
      { id: 'n1', bounds: { x: 0, y: 0, width: 100, height: 60 }, isCollapsedGroup: false, isExternalStub: false },
      { id: 'n2', bounds: { x: 240, y: 0, width: 100, height: 60 }, isCollapsedGroup: false, isExternalStub: false },
    ];
    const groupById = new Map<string, { id: string; label: string }>([['g1', { id: 'g1', label: 'Only Cluster' }]]);
    const mockDoc = {
      groups: [{ id: 'g1', label: 'Only Cluster' }],
      graph: { nodes: [{ id: 'n1' }, { id: 'n2' }] },
      styles: { overrides: {} },
    } as never;
    const mockEngine = {
      state: {
        getNode: (id: string) => ({ id, label: id, groupId: 'g1', attrs: {} }),
      },
    } as never;
    const mockSnap = {
      nodes: mockNodes,
      edges: [],
      nodeDegreeMap: new Map<string, number>(),
    } as never;

    const frame = prepareMacroConstellationFrame({
      rawConfig: true,
      zoom: 0.14,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc: mockDoc,
      engine: mockEngine,
      zoneList: [],
      snapshot: mockSnap,
      groupById: groupById as never,
      isLightTheme: false,
      hasLiveMetrics: false,
    })!;
    expect(frame.clusters.length).toBe(1);
    expect(frame.lodState.clusterMix).toBe(0);
    expect(frame.lodState.ordinaryNodeAlphaMul).toBe(1);
    expect(frame.lodState.bundleFactor).toBe(0);
  });
});
