import { describe, expect, it, vi } from 'vitest';
import { ref, shallowRef } from 'vue';
import { DEFAULT_LOD_THRESHOLDS, HybridSpatialIndex } from '@kaiyangjs/scene';
import {
  classifyNodeEscapePriority,
  clearMacroRenderedHits,
  computeAdaptiveEdgeAlpha,
  computeBundledControlPoint,
  computeClusterBubbleScreenRadius,
  computeMacroLodState,
  getMacroClusterSummary,
  getMacroRenderedHits,
  hasMacroConstellationCriticalPulse,
  hitTestMacroClusterBubble,
  hitTestMacroClusterLink,
  hitTestMacroEscapeNode,
  isMacroConstellationL0Active,
  normalizeMacroConstellationConfig,
  prepareMacroConstellationFrame,
  recordMacroRenderedHits,
  renderMacroConstellationOverlay,
  ScreenSpaceCollisionGrid,
} from '@kaiyangjs/canvas';
import { createInputHandlers } from '../input-handlers';
import { createPointerController } from '../pointer-controller';
import { createInteractionState } from '../types';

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
    expect(l0Deep.groupFrameAlphaMul).toBe(0);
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
        getVersion: () => 1,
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

    // 实时指标激活时按 liveMetrics.getVersion() 缓存，版本不变复用缓存，版本变化自动重算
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
    const frameLiveCached = prepareMacroConstellationFrame({
      rawConfig: true,
      zoom: 0.2,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      doc: mockDoc,
      engine: mockEngine,
      zoneList: [],
      snapshot: mockSnap,
      groupById: groupById as never,
      isLightTheme: true,
      hasLiveMetrics: true,
    })!;
    expect(frameLiveCached.clusters).toBe(frameLive.clusters);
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

  it('detects L0 macro constellation active state and routes off-bubble drag directly to canvas pan', () => {
    const mockNodes = [
      { id: 'n1', bounds: { x: 80, y: 80, width: 164, height: 64 }, isCollapsedGroup: false, isExternalStub: false },
      { id: 'n2', bounds: { x: 2080, y: 80, width: 164, height: 64 }, isCollapsedGroup: false, isExternalStub: false },
    ];
    const mockDoc = {
      activeView: '__none__',
      groups: [{ id: 'g1' }, { id: 'g2' }],
      graph: { nodes: [{ id: 'n1' }, { id: 'n2' }], edges: [] },
      views: { __none__: { positions: { n1: [162, 112], n2: [2162, 112] } } },
    } as never;
    const setViewportState = vi.fn();
    const clearSelection = vi.fn();
    const mockEngine = {
      isReadonly: () => false,
      state: {
        getNode: (id: string) => ({ id, groupId: id === 'n1' ? 'g1' : 'g2' }),
        getGroup: (id: string) => (id === 'g1' || id === 'g2' ? { id } : undefined),
      },
      selection: { clear: clearSelection, set: vi.fn() },
      viewport: { setState: setViewportState },
    } as never;
    const mockSnap = { nodes: mockNodes, groups: [], edges: [], handles: [], vis: { groupFragments: [] } } as never;

    expect(
      isMacroConstellationL0Active({
        zoom: 0.14,
        rawConfig: true,
        lodCfg: DEFAULT_LOD_THRESHOLDS,
        doc: mockDoc,
        engine: mockEngine,
        snapshot: mockSnap,
      })
    ).toBe(true);
    expect(
      isMacroConstellationL0Active({
        zoom: 0.85,
        rawConfig: true,
        lodCfg: DEFAULT_LOD_THRESHOLDS,
        doc: mockDoc,
        engine: mockEngine,
        snapshot: mockSnap,
      })
    ).toBe(false);

    const ix = createInteractionState();
    const cam = { tx: 0, ty: 0, zoom: 0.14 };
    const runSpatialHitTest = vi.fn(() => ({ kind: 'node' as const, id: 'n1', world: { x: 162, y: 112 } }));
    const requestRender = vi.fn();
    const markCameraInteracting = vi.fn();
    const mockCanvas = {
      setPointerCapture: vi.fn(),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 700 }),
    } as unknown as HTMLCanvasElement;

    const ctrl = createPointerController({
      ix,
      engineRef: shallowRef(mockEngine),
      containerRef: ref(null),
      canvasRef: ref(mockCanvas),
      selectionMirror: shallowRef([]),
      hoverTarget: shallowRef(null),
      hoverScreen: ref({ x: 0, y: 0 }),
      spacePanning: ref(false),
      cam,
      nodeSpatialIndex: new HybridSpatialIndex(),
      getNodeSize: () => ({ width: 164, height: 64 }),
      getEdgeAnchorMode: () => 'edge',
      getInteractionMode: () => 'select',
      getI18n: () => ({ t: (k: string) => k }) as never,
      getStaticScene: () => ({
        doc: mockDoc,
        baseResolved: { n1: [162, 112], n2: [2162, 112] },
        zones: [],
        zoneOffsets: {},
        snap: mockSnap,
      }),
      computeEffectivePositions: () => ({
        baseResolved: { n1: [162, 112], n2: [2162, 112] },
        positions: { n1: [162, 112], n2: [2162, 112] },
        zones: [],
        zoneOffsets: {},
      }),
      buildPickSnapshot: () => mockSnap,
      runSpatialHitTest,
      toWorld: (cx, cy) => ({ x: (cx - cam.tx) / cam.zoom, y: (cy - cam.ty) / cam.zoom }),
      invalidateStaticCache: vi.fn(),
      invalidateC2dCache: vi.fn(),
      markCameraInteracting,
      requestRender,
      announceA11y: vi.fn(),
      emitSelection: vi.fn(),
      emitViewportChange: vi.fn(),
      getMacroConstellation: () => true,
      getEffectiveLodConfig: () => DEFAULT_LOD_THRESHOLDS,
    });

    // 在 L0 聚簇气泡外（但在淡化分组或不可见节点区域内）按下并拖动，应直接平移画布而不触发空间命中/节点拖动
    ctrl.onPointerDown({
      button: 0,
      pointerId: 1,
      clientX: 140,
      clientY: 140,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
    } as PointerEvent);
    expect(ix.dragMode).toBe('pan');
    expect(runSpatialHitTest).not.toHaveBeenCalled();

    ctrl.onPointerMove({
      clientX: 200,
      clientY: 175,
      altKey: false,
    } as PointerEvent);
    expect(cam.tx).toBe(60);
    expect(cam.ty).toBe(35);
    expect(markCameraInteracting).toHaveBeenCalled();
    expect(setViewportState).toHaveBeenCalledWith({ x: 60, y: 35, zoom: 0.14 });
  });

  it('aggregates inter-cluster trunk links, neighbor adjacency, alert summaries, and zoom-aware orb radii', () => {
    const rNormal = computeClusterBubbleScreenRadius(140, 0.2);
    const rUltraFar = computeClusterBubbleScreenRadius(140, 0.05);
    expect(rUltraFar).toBeLessThan(rNormal);
    expect(rUltraFar).toBeGreaterThanOrEqual(17);

    const mockNodes = [
      { id: 'n1', bounds: { x: 0, y: 0, width: 100, height: 60 }, isCollapsedGroup: false, isExternalStub: false },
      { id: 'n2', bounds: { x: 100, y: 0, width: 100, height: 60 }, isCollapsedGroup: false, isExternalStub: false },
      { id: 'n3', bounds: { x: 1000, y: 0, width: 100, height: 60 }, isCollapsedGroup: false, isExternalStub: false },
    ];
    const mockEdges = [{ id: 'e1' }, { id: 'e2' }, { id: 'e3' }];
    const groupById = new Map<string, { id: string; label: string }>([
      ['g1', { id: 'g1', label: 'Cluster 1' }],
      ['g2', { id: 'g2', label: 'Cluster 2' }],
    ]);
    const mockDoc = {
      groups: [
        { id: 'g1', label: 'Cluster 1' },
        { id: 'g2', label: 'Cluster 2' },
      ],
      graph: {
        nodes: [
          { id: 'n1', attrs: { status: 'down' } },
          { id: 'n2', attrs: { status: 'up' } },
          { id: 'n3', attrs: { severity: 'warning' } },
        ],
        edges: mockEdges,
      },
      styles: { overrides: {} },
    } as never;
    const mockEngine = {
      state: {
        getNode: (id: string) => ({
          id,
          label: id,
          groupId: id === 'n3' ? 'g2' : 'g1',
          attrs: id === 'n1' ? { status: 'down' } : id === 'n3' ? { severity: 'warning' } : {},
        }),
      },
      liveMetrics: {
        getVersion: () => 1,
        resolveNodeAttrs: (rec: { attrs: Record<string, unknown> }) => rec.attrs,
      },
    } as never;
    const mockSnap = {
      nodes: mockNodes,
      edges: mockEdges,
      edgeEndpoints: new Map([
        ['e1', { source: 'n1', target: 'n2' }], // intra-cluster
        ['e2', { source: 'n1', target: 'n3' }], // cross-cluster (critical)
        ['e3', { source: 'n2', target: 'n3' }], // cross-cluster (warn)
      ]),
      nodeDegreeMap: new Map([
        ['n1', 2],
        ['n2', 2],
        ['n3', 2],
      ]),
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

    expect(frame.clusterLinks.length).toBe(1);
    expect(frame.clusterLinks[0]!.edgeCount).toBe(2);
    expect(frame.clusterLinks[0]!.alertEdgeCount).toBe(1);
    expect(frame.clusterLinks[0]!.warnEdgeCount).toBe(1);
    expect(frame.clusterAdjacency.get('grp:g1')?.has('grp:g2')).toBe(true);
    expect(frame.totalAlertCount).toBe(1);
    expect(frame.totalWarnCount).toBe(1);
    expect(frame.hasCriticalAlerts).toBe(true);

    const summary = getMacroClusterSummary(mockSnap, 'g1')!;
    expect(summary.memberCount).toBe(2);
    expect(summary.alertCount).toBe(1);
    expect(summary.neighborClusterCount).toBe(1);
    expect(summary.crossClusterEdgeCount).toBe(2);

    expect(
      hasMacroConstellationCriticalPulse({
        rawConfig: true,
        zoom: 0.14,
        lodCfg: DEFAULT_LOD_THRESHOLDS,
        doc: mockDoc,
        engine: mockEngine,
        snapshot: mockSnap,
      })
    ).toBe(true);
    expect(
      hasMacroConstellationCriticalPulse({
        rawConfig: true,
        zoom: 1.0,
        lodCfg: DEFAULT_LOD_THRESHOLDS,
        doc: mockDoc,
        engine: mockEngine,
        snapshot: mockSnap,
      })
    ).toBe(false);
  });

  it('supports clicking and double-clicking escaped beacons/pills and hitting aggregated trunk arcs', () => {
    const mockSnap = {
      nodes: [
        { id: 'n1', bounds: { x: 0, y: 0, width: 100, height: 60 }, isCollapsedGroup: false, isExternalStub: false },
        { id: 'n2', bounds: { x: 1000, y: 0, width: 100, height: 60 }, isCollapsedGroup: false, isExternalStub: false },
      ],
      edges: [],
      groups: [],
      handles: [],
      vis: { groupFragments: [] },
    } as never;

    recordMacroRenderedHits(mockSnap, {
      active: true,
      orbs: [
        { clusterId: 'grp:g1', groupId: 'g1', sx: 100, sy: 100, radius: 30 },
        { clusterId: 'grp:g2', groupId: 'g2', sx: 400, sy: 100, radius: 30 },
      ],
      escapes: [
        {
          nodeId: 'n1',
          clusterId: 'grp:g1',
          sx: 108,
          sy: 92,
          beaconRadius: 6,
          pillBox: { x: 120, y: 60, w: 96, h: 20 },
        },
      ],
      links: [
        {
          linkId: 'agg:mc:grp:g1|grp:g2',
          sourceClusterId: 'grp:g1',
          targetClusterId: 'grp:g2',
          sourceGroupId: 'g1',
          targetGroupId: 'g2',
          x0: 100,
          y0: 100,
          cx: 250,
          cy: 60,
          x2: 400,
          y2: 100,
          edgeCount: 16,
        },
      ],
    });

    // Hit floating pill label
    expect(hitTestMacroEscapeNode(mockSnap, 150, 70)).toBe('n1');
    // Hit beacon core
    expect(hitTestMacroEscapeNode(mockSnap, 109, 93)).toBe('n1');
    // Hit curved trunk arc midpoint (t=0.5 -> (250, 80))
    expect(hitTestMacroClusterLink(mockSnap, 250, 80)?.linkId).toBe('agg:mc:grp:g1|grp:g2');

    const mockDoc = {
      activeView: '__none__',
      groups: [{ id: 'g1' }, { id: 'g2' }],
      graph: { nodes: [{ id: 'n1' }, { id: 'n2' }], edges: [] },
      views: { __none__: { positions: { n1: [50, 30], n2: [1050, 30] } } },
    } as never;
    const setSel = vi.fn();
    const clearSel = vi.fn();
    const focusNode = vi.fn();
    const mockEngine = {
      isReadonly: () => false,
      state: {
        getNode: (id: string) => ({ id, groupId: id === 'n1' ? 'g1' : 'g2' }),
        getGroup: (id: string) => (id === 'g1' || id === 'g2' ? { id } : undefined),
      },
      selection: { set: setSel, clear: clearSel },
      viewport: { setState: vi.fn() },
    } as never;
    const mockCanvas = {
      setPointerCapture: vi.fn(),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 700 }),
    } as unknown as HTMLCanvasElement;

    const ix = createInteractionState();
    const cam = { tx: 0, ty: 0, zoom: 0.14 };
    const selMirror = shallowRef<readonly string[]>([]);
    const pCtrl = createPointerController({
      ix,
      engineRef: shallowRef(mockEngine),
      containerRef: ref(null),
      canvasRef: ref(mockCanvas),
      selectionMirror: selMirror,
      hoverTarget: shallowRef(null),
      hoverScreen: ref({ x: 0, y: 0 }),
      spacePanning: ref(false),
      cam,
      nodeSpatialIndex: new HybridSpatialIndex(),
      getNodeSize: () => ({ width: 164, height: 64 }),
      getEdgeAnchorMode: () => 'edge',
      getInteractionMode: () => 'select',
      getI18n: () => ({ t: (k: string) => k }) as never,
      getStaticScene: () => ({
        doc: mockDoc,
        baseResolved: { n1: [50, 30], n2: [1050, 30] },
        zones: [],
        zoneOffsets: {},
        snap: mockSnap,
      }),
      computeEffectivePositions: () => ({
        baseResolved: { n1: [50, 30], n2: [1050, 30] },
        positions: { n1: [50, 30], n2: [1050, 30] },
        zones: [],
        zoneOffsets: {},
      }),
      buildPickSnapshot: () => mockSnap,
      runSpatialHitTest: () => ({ kind: 'canvas', id: null, world: { x: 0, y: 0 } }),
      toWorld: (cx, cy) => ({ x: (cx - cam.tx) / cam.zoom, y: (cy - cam.ty) / cam.zoom }),
      invalidateStaticCache: vi.fn(),
      invalidateC2dCache: vi.fn(),
      markCameraInteracting: vi.fn(),
      requestRender: vi.fn(),
      announceA11y: vi.fn(),
      emitSelection: vi.fn(),
      emitViewportChange: vi.fn(),
      getMacroConstellation: () => true,
      getEffectiveLodConfig: () => DEFAULT_LOD_THRESHOLDS,
    });

    // Click floating escape pill selects the node immediately
    pCtrl.onPointerDown({
      button: 0,
      pointerId: 1,
      clientX: 150,
      clientY: 70,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
    } as PointerEvent);
    expect(setSel).toHaveBeenCalledWith(['n1']);

    // Double-click floating escape pill smoothly focuses right onto the node
    const iHandlers = createInputHandlers({
      ix: createInteractionState(),
      engineRef: shallowRef(mockEngine),
      canvasRef: ref(mockCanvas),
      selectionMirror: selMirror,
      hoverTarget: shallowRef(null),
      spacePanning: ref(false),
      cam,
      getInteractionMode: () => 'select',
      getWheelMode: () => 'auto',
      getI18n: () => ({ t: (k: string) => k }) as never,
      getMacroConstellation: () => true,
      getEffectiveLodConfig: () => DEFAULT_LOD_THRESHOLDS,
      getStaticScene: () => ({
        doc: mockDoc,
        baseResolved: { n1: [50, 30], n2: [1050, 30] },
        snap: mockSnap,
      }),
      runSpatialHitTest: () => ({ kind: 'canvas', id: null, world: { x: 0, y: 0 } }),
      toWorld: (cx, cy) => ({ x: (cx - cam.tx) / cam.zoom, y: (cy - cam.ty) / cam.zoom }),
      cancelActiveDrag: vi.fn(),
      commitViewportZoom: (z) => z,
      zoomToCenter: vi.fn(),
      focusNode,
      fitView: vi.fn(),
      openContextMenuAt: vi.fn(),
      markCameraInteracting: vi.fn(),
      requestRender: vi.fn(),
      announceA11y: vi.fn(),
      emitSelection: vi.fn(),
      emitViewportChange: vi.fn(),
    });
    iHandlers.onDblClick({ clientX: 150, clientY: 70, button: 0, shiftKey: false } as MouseEvent);
    expect(focusNode).toHaveBeenCalledWith('n1', 1.12, { animate: true, durationMs: 380 });

    // Clicking an already-selected cluster orb clears spotlight
    selMirror.value = ['g2'];
    pCtrl.onPointerDown({
      button: 0,
      pointerId: 2,
      clientX: 400,
      clientY: 100,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
    } as PointerEvent);
    expect(clearSel).toHaveBeenCalled();

    clearMacroRenderedHits(mockSnap);
    expect(hitTestMacroEscapeNode(mockSnap, 150, 70)).toBeNull();
  });

  it('always draws cluster names, hides noisy hub dots in deep L0, and compacts redundant escape prefixes', () => {
    const drawnTexts: string[] = [];
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
      measureText: (t: string) => ({ width: t.length * 7 }),
      fillText: (t: string) => {
        drawnTexts.push(t);
      },
      globalAlpha: 1,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetY: 0,
    } as unknown as CanvasRenderingContext2D;

    const c1 = {
      id: 'grp:g1',
      groupId: 'g1',
      label: '华东 BGP 出口',
      cx: 1500,
      cy: 1500,
      worldRadius: 200,
      memberCount: 140,
      alertCount: 1,
      warnCount: 0,
      accentColor: '#818CF8',
    };
    const c2 = {
      id: 'grp:g2',
      groupId: 'g2',
      label: '支付核心区',
      cx: 3500,
      cy: 1500,
      worldRadius: 200,
      memberCount: 165,
      alertCount: 0,
      warnCount: 0,
      accentColor: '#34D399',
    };
    const mockSnap = { nodes: [], edges: [] } as never;
    const cfg = normalizeMacroConstellationConfig(true)!;

    renderMacroConstellationOverlay({
      ctx: mockCtx,
      opts: {
        pixelWidth: 1200,
        pixelHeight: 800,
        dpr: 1,
        tx: 0,
        ty: 0,
        zoom: 0.2,
        includeOverlays: true,
        webglOverlayOnly: false,
      },
      frame: {
        config: cfg,
        lodState: computeMacroLodState(0.2, DEFAULT_LOD_THRESHOLDS, cfg),
        clusters: [c1, c2],
        clusterById: new Map([
          ['grp:g1', c1],
          ['grp:g2', c2],
        ]),
        clusterLinks: [],
        clusterAdjacency: new Map(),
        nodeClusterMap: new Map(),
        escapedNodes: [
          {
            id: 'n-crit',
            clusterId: 'grp:g1',
            label: '华东 BGP 出口·故障节点-4',
            cx: 1500,
            cy: 1120,
            level: 'critical',
            score: 1000,
            degree: 4,
          },
          {
            id: 'n-hub',
            clusterId: 'grp:g2',
            label: '支付核心区·汇聚交换机',
            cx: 3500,
            cy: 1120,
            level: 'hub',
            score: 360,
            degree: 12,
          },
        ],
        escapedNodeSet: new Set(['n-crit', 'n-hub']),
        graphCenter: { x: 1100, y: 300 },
        densityAlphaMul: 1,
        totalAlertCount: 1,
        totalWarnCount: 0,
        hasCriticalAlerts: true,
      },
      snapshot: mockSnap,
      isLightTheme: true,
      flowPhase: 0,
      selectedSet: new Set(),
      dimSet: new Set(),
    });

    // 非 hover 状态下，两个星团名称胶囊必须全部可见
    expect(drawnTexts).toContain('华东 BGP 出口');
    expect(drawnTexts).toContain('支付核心区');
    // 气泡内不再重复“1 告警”，统一显示“节点”
    expect(drawnTexts).toContain('节点');
    expect(drawnTexts).not.toContain('1 告警');
    // 逃逸标签自动剥离重复的星团前缀，保留完整编号；普通 hub 节点在深 L0 隐藏
    expect(drawnTexts).toContain('● 故障节点-4');
    expect(drawnTexts.some((t) => t.includes('汇聚交换机'))).toBe(false);
  });

  it('pushes escape beacons outside small cluster orbs and makes cluster name pills clickable', () => {
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
      measureText: (t: string) => ({ width: t.length * 7 }),
      fillText: vi.fn(),
      globalAlpha: 1,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetY: 0,
    } as unknown as CanvasRenderingContext2D;

    const smallCluster = {
      id: 'grp:g-small',
      groupId: 'g-small',
      label: '华北专线网关',
      cx: 1500,
      cy: 1500,
      worldRadius: 90,
      memberCount: 14,
      alertCount: 0,
      warnCount: 1,
      accentColor: '#38BDF8',
    };
    const otherCluster = {
      id: 'grp:g-other',
      groupId: 'g-other',
      label: '华东核心区',
      cx: 3500,
      cy: 1500,
      worldRadius: 200,
      memberCount: 160,
      alertCount: 0,
      warnCount: 0,
      accentColor: '#34D399',
    };
    const mockSnap = {
      nodes: [
        {
          id: 'n-warn',
          bounds: { x: 1480, y: 1480, width: 40, height: 40 },
          isCollapsedGroup: false,
          isExternalStub: false,
        },
        {
          id: 'n-other',
          bounds: { x: 3480, y: 1480, width: 40, height: 40 },
          isCollapsedGroup: false,
          isExternalStub: false,
        },
      ],
      edges: [],
    } as never;
    const mockDoc = {
      groups: [{ id: 'g-small' }, { id: 'g-other' }],
      graph: { nodes: [{ id: 'n-warn' }, { id: 'n-other' }] },
    } as never;
    const mockEngine = {
      state: { getNode: (id: string) => ({ id, groupId: id === 'n-warn' ? 'g-small' : 'g-other' }) },
    } as never;
    const cfg = normalizeMacroConstellationConfig(true)!;

    renderMacroConstellationOverlay({
      ctx: mockCtx,
      opts: {
        pixelWidth: 1200,
        pixelHeight: 800,
        dpr: 1,
        tx: 0,
        ty: 0,
        zoom: 0.2,
        includeOverlays: true,
        webglOverlayOnly: false,
      },
      frame: {
        config: cfg,
        lodState: computeMacroLodState(0.2, DEFAULT_LOD_THRESHOLDS, cfg),
        clusters: [smallCluster, otherCluster],
        clusterById: new Map([
          ['grp:g-small', smallCluster],
          ['grp:g-other', otherCluster],
        ]),
        clusterLinks: [],
        clusterAdjacency: new Map(),
        nodeClusterMap: new Map(),
        escapedNodes: [
          {
            id: 'n-warn',
            clusterId: 'grp:g-small',
            label: '华北专线网关·高负载-6',
            cx: 1500,
            cy: 1500,
            level: 'warn',
            score: 620,
            degree: 4,
          },
        ],
        escapedNodeSet: new Set(['n-warn']),
        graphCenter: { x: 2500, y: 1500 },
        densityAlphaMul: 1,
        totalAlertCount: 0,
        totalWarnCount: 1,
        hasCriticalAlerts: false,
      },
      snapshot: mockSnap,
      isLightTheme: true,
      flowPhase: 0,
      selectedSet: new Set(),
      dimSet: new Set(),
    });

    const hits = getMacroRenderedHits(mockSnap)!;
    const orb = hits.orbs.find((o) => o.groupId === 'g-small')!;
    const esc = hits.escapes.find((e) => e.nodeId === 'n-warn')!;
    // 逃逸信标已被推到小簇气泡外围轨道，不再压在圆心数字上
    expect(Math.hypot(esc.sx - orb.sx, esc.sy - orb.sy)).toBeGreaterThanOrEqual(orb.radius + esc.beaconRadius + 8);
    // 点击气泡圆心时，不会误命中逃逸节点，能稳稳命中该星团
    expect(hitTestMacroEscapeNode(mockSnap, orb.sx, orb.sy, 5)).toBeNull();
    expect(
      hitTestMacroClusterBubble({
        screenX: orb.sx,
        screenY: orb.sy,
        zoom: 0.2,
        tx: 0,
        ty: 0,
        rawConfig: true,
        lodCfg: DEFAULT_LOD_THRESHOLDS,
        doc: mockDoc,
        engine: mockEngine,
        snapshot: mockSnap,
      })
    ).toBe('g-small');
    // 点击外置星团名称胶囊同样命中该星团
    expect(orb.labelBox).toBeDefined();
    const lbl = orb.labelBox!;
    expect(
      hitTestMacroClusterBubble({
        screenX: lbl.x + lbl.w * 0.5,
        screenY: lbl.y + lbl.h * 0.5,
        zoom: 0.2,
        tx: 0,
        ty: 0,
        rawConfig: true,
        lodCfg: DEFAULT_LOD_THRESHOLDS,
        doc: mockDoc,
        engine: mockEngine,
        snapshot: mockSnap,
      })
    ).toBe('g-small');
  });
});
