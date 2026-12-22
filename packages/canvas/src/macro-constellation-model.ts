import type { ElementId, TopoDocument, TopoEngineInstance, ZoneInstance } from '@nova-cbb/topo-core';
import {
  projectWorldToScreen,
  type LodThresholdConfig,
  type PickableNode,
  type ViewProjectionState,
} from '@nova-cbb/topo-scene';
import { hitTestRenderedMacroOrb } from './macro-constellation-hits';
import {
  classifyNodeEscapePriority,
  computeAdaptiveEdgeAlpha,
  computeBundledControlPoint,
  computeClusterBubbleScreenRadius,
  computeMacroLodState,
  CRITICAL_VALUES,
  normalizeMacroConstellationConfig,
  ScreenSpaceCollisionGrid,
  type MacroClusterEntry,
  type MacroClusterLink,
  type MacroClusterSummary,
  type MacroConstellationFrame,
  type MacroEscapedNode,
  type MacroEscapeLevel,
  type MacroLodState,
  type NormalizedMacroConstellationConfig,
  type ScreenBox,
} from './macro-constellation-types';
import type { PickSnapshotResult } from './scene-builder';
import type { MacroConstellationConfig } from './canvas-types';

export {
  classifyNodeEscapePriority,
  computeAdaptiveEdgeAlpha,
  computeBundledControlPoint,
  computeClusterBubbleScreenRadius,
  computeMacroLodState,
  normalizeMacroConstellationConfig,
  ScreenSpaceCollisionGrid,
  type MacroClusterEntry,
  type MacroClusterLink,
  type MacroClusterSummary,
  type MacroConstellationFrame,
  type MacroEscapedNode,
  type MacroEscapeLevel,
  type MacroLodState,
  type NormalizedMacroConstellationConfig,
  type ScreenBox,
};

interface CachedClusterTopology {
  cacheKey: string;
  clusters: MacroClusterEntry[];
  clusterById: Map<string, MacroClusterEntry>;
  clusterLinks: MacroClusterLink[];
  clusterAdjacency: Map<string, Set<string>>;
  nodeClusterMap: Map<ElementId, MacroClusterEntry>;
  escapedNodes: MacroEscapedNode[];
  escapedNodeSet: Set<ElementId>;
  graphCenter: { x: number; y: number };
  totalAlertCount: number;
  totalWarnCount: number;
  hasCriticalAlerts: boolean;
}

interface CachedGroupBubble {
  groupId: ElementId;
  cx: number;
  cy: number;
  memberCount: number;
}

const CLUSTER_PALETTE_DARK = [
  '#38BDF8',
  '#818CF8',
  '#34D399',
  '#2DD4BF',
  '#A78BFA',
  '#60A5FA',
  '#F472B6',
  '#FBBF24',
];

const CLUSTER_PALETTE_LIGHT = [
  '#0284C7',
  '#4F46E5',
  '#059669',
  '#0D9488',
  '#7C3AED',
  '#2563EB',
  '#DB2777',
  '#D97706',
];

/** 按 PickSnapshotResult 弱引用缓存聚簇拓扑，平移/缩放帧自动 O(1) 复用，快照重建时自动回收 */
const topologyCache = new WeakMap<PickSnapshotResult, CachedClusterTopology>();
const groupBubbleCache = new WeakMap<PickSnapshotResult, CachedGroupBubble[]>();

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function buildTopologyCacheKey(
  config: NormalizedMacroConstellationConfig,
  isLightTheme: boolean,
  zoneList: readonly ZoneInstance[]
): string {
  const firstZone = zoneList.length > 0 ? zoneList[0]!.key : '';
  return `${isLightTheme ? 'L' : 'D'}|${config.enableVisualEscape ? 1 : 0}|${config.hubMinDegree}|${config.alertAttrKeys.join(',')}|${zoneList.length}:${firstZone}`;
}

function computeClusterTopology(params: {
  config: NormalizedMacroConstellationConfig;
  doc: TopoDocument;
  engine: TopoEngineInstance;
  zoneList: readonly ZoneInstance[];
  snapshot: PickSnapshotResult;
  groupById: ReadonlyMap<ElementId, TopoDocument['groups'][number]>;
  isLightTheme: boolean;
  hasLiveMetrics: boolean;
  cacheKey: string;
}): CachedClusterTopology {
  const { config, doc, engine, zoneList, snapshot, groupById, isLightTheme, hasLiveMetrics, cacheKey } = params;
  const palette = isLightTheme ? CLUSTER_PALETTE_LIGHT : CLUSTER_PALETTE_DARK;

  const nodeZoneMap = new Map<ElementId, ZoneInstance>();
  for (let i = 0; i < zoneList.length; i++) {
    const z = zoneList[i]!;
    for (const nid of z.nodeIds) {
      nodeZoneMap.set(nid, z);
    }
  }

  const accMap = new Map<
    string,
    {
      id: string;
      groupId?: ElementId;
      label: string;
      sumX: number;
      sumY: number;
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
      memberCount: number;
      alertCount: number;
      warnCount: number;
      accentColor: string;
      nodes: PickableNode[];
    }
  >();

  let totalX = 0;
  let totalY = 0;
  let totalNodes = 0;
  const escapedNodes: MacroEscapedNode[] = [];
  const escapedNodeSet = new Set<ElementId>();

  for (let i = 0; i < snapshot.nodes.length; i++) {
    const pn = snapshot.nodes[i]!;
    if (pn.isCollapsedGroup || pn.isExternalStub) continue;
    const nodeRec = engine.state.getNode(pn.id);
    if (!nodeRec) continue;

    const cx = pn.bounds.x + pn.bounds.width * 0.5;
    const cy = pn.bounds.y + pn.bounds.height * 0.5;
    totalX += cx;
    totalY += cy;
    totalNodes += 1;

    let clusterId: string;
    let clusterGroupId: ElementId | undefined;
    let clusterLabel: string;
    let customColor: string | null = null;

    if (nodeRec.groupId && groupById.has(nodeRec.groupId)) {
      const grp = groupById.get(nodeRec.groupId)!;
      clusterId = `grp:${grp.id}`;
      clusterGroupId = grp.id;
      clusterLabel = grp.label || grp.id;
      const ov = doc.styles.overrides[grp.id];
      if (ov?.stroke && 'literal' in ov.stroke && typeof ov.stroke.literal === 'string') {
        customColor = ov.stroke.literal;
      }
    } else if (nodeZoneMap.has(pn.id)) {
      const z = nodeZoneMap.get(pn.id)!;
      clusterId = `zone:${z.key}`;
      clusterLabel = z.label || z.key;
    } else {
      const cellX = Math.floor(cx / 560);
      const cellY = Math.floor(cy / 560);
      clusterId = `cell:${cellX}:${cellY}`;
      clusterLabel = `Cluster ${cellX},${cellY}`;
    }

    const effectiveAttrs = hasLiveMetrics
      ? engine.liveMetrics.resolveNodeAttrs(nodeRec)
      : (nodeRec.attrs as Record<string, unknown>);
    const deg = snapshot.nodeDegreeMap.get(pn.id) ?? 0;
    const esc = classifyNodeEscapePriority(effectiveAttrs, deg, config);

    if (config.enableVisualEscape && esc.level !== 'none') {
      escapedNodeSet.add(pn.id);
      escapedNodes.push({
        id: pn.id,
        clusterId,
        label: nodeRec.label || pn.id,
        cx,
        cy,
        level: esc.level,
        score: esc.score,
        degree: deg,
      });
    }

    let acc = accMap.get(clusterId);
    if (!acc) {
      acc = {
        id: clusterId,
        groupId: clusterGroupId,
        label: clusterLabel,
        sumX: 0,
        sumY: 0,
        minX: cx,
        minY: cy,
        maxX: cx,
        maxY: cy,
        memberCount: 0,
        alertCount: 0,
        warnCount: 0,
        accentColor: customColor ?? palette[hashString(clusterId) % palette.length]!,
        nodes: [],
      };
      accMap.set(clusterId, acc);
    }

    acc.sumX += cx;
    acc.sumY += cy;
    if (cx < acc.minX) acc.minX = cx;
    if (cy < acc.minY) acc.minY = cy;
    if (cx > acc.maxX) acc.maxX = cx;
    if (cy > acc.maxY) acc.maxY = cy;
    acc.memberCount += 1;
    if (esc.level === 'critical') acc.alertCount += 1;
    else if (esc.level === 'warn') acc.warnCount += 1;
    acc.nodes.push(pn);
  }

  escapedNodes.sort((a, b) => b.score - a.score);

  const clusters: MacroClusterEntry[] = [];
  const clusterById = new Map<string, MacroClusterEntry>();
  const nodeClusterMap = new Map<ElementId, MacroClusterEntry>();
  const bubbles: CachedGroupBubble[] = [];
  let totalAlertCount = 0;
  let totalWarnCount = 0;
  for (const acc of accMap.values()) {
    if (acc.memberCount === 0) continue;
    const cx = acc.sumX / acc.memberCount;
    const cy = acc.sumY / acc.memberCount;
    const span = Math.hypot(acc.maxX - acc.minX, acc.maxY - acc.minY) * 0.45;
    const worldRadius = Math.max(90, Math.min(480, Math.max(span, Math.sqrt(acc.memberCount) * 34)));
    const entry: MacroClusterEntry = {
      id: acc.id,
      groupId: acc.groupId,
      label: acc.label,
      cx,
      cy,
      worldRadius,
      memberCount: acc.memberCount,
      alertCount: acc.alertCount,
      warnCount: acc.warnCount,
      accentColor: acc.accentColor,
    };
    clusters.push(entry);
    clusterById.set(entry.id, entry);
    totalAlertCount += entry.alertCount;
    totalWarnCount += entry.warnCount;
    if (acc.groupId) {
      bubbles.push({
        groupId: acc.groupId,
        cx,
        cy,
        memberCount: acc.memberCount,
      });
    }
    for (let i = 0; i < acc.nodes.length; i++) {
      nodeClusterMap.set(acc.nodes[i]!.id, entry);
    }
  }

  // 聚合跨簇主干链路（O(E) 仅在快照变更时计算一次，平移/缩放帧 O(1) 复用）
  const nodeEscLevel = new Map<ElementId, Exclude<MacroEscapeLevel, 'none'>>();
  for (let i = 0; i < escapedNodes.length; i++) {
    const en = escapedNodes[i]!;
    nodeEscLevel.set(en.id, en.level);
  }
  const linkAcc = new Map<string, MacroClusterLink>();
  const clusterAdjacency = new Map<string, Set<string>>();
  const ensureAdj = (id: string): Set<string> => {
    let s = clusterAdjacency.get(id);
    if (!s) {
      s = new Set<string>();
      clusterAdjacency.set(id, s);
    }
    return s;
  };
  for (let i = 0; i < snapshot.edges.length; i++) {
    const e = snapshot.edges[i]!;
    const ep = snapshot.edgeEndpoints?.get(e.id);
    if (!ep) continue;
    const sc = nodeClusterMap.get(ep.source);
    const tc = nodeClusterMap.get(ep.target);
    if (!sc || !tc || sc.id === tc.id) continue;
    const [a, b] = sc.id < tc.id ? [sc, tc] : [tc, sc];
    const key = `${a.id}|${b.id}`;
    let item = linkAcc.get(key);
    if (!item) {
      item = {
        id: `agg:mc:${key}`,
        sourceClusterId: a.id,
        targetClusterId: b.id,
        sourceGroupId: a.groupId,
        targetGroupId: b.groupId,
        edgeCount: 0,
        alertEdgeCount: 0,
        warnEdgeCount: 0,
        trunkEdgeCount: 0,
      };
      linkAcc.set(key, item);
      ensureAdj(a.id).add(b.id);
      ensureAdj(b.id).add(a.id);
    }
    item.edgeCount += 1;
    const sLv = nodeEscLevel.get(ep.source);
    const tLv = nodeEscLevel.get(ep.target);
    if (sLv === 'critical' || tLv === 'critical') item.alertEdgeCount += 1;
    else if (sLv === 'warn' || tLv === 'warn') item.warnEdgeCount += 1;
    if (sLv === 'hub' && tLv === 'hub') item.trunkEdgeCount += 1;
  }
  const clusterLinks = Array.from(linkAcc.values()).sort((a, b) => b.edgeCount - a.edgeCount);

  groupBubbleCache.set(snapshot, bubbles);

  return {
    cacheKey,
    clusters,
    clusterById,
    clusterLinks,
    clusterAdjacency,
    nodeClusterMap,
    escapedNodes,
    escapedNodeSet,
    graphCenter: totalNodes > 0 ? { x: totalX / totalNodes, y: totalY / totalNodes } : { x: 0, y: 0 },
    totalAlertCount,
    totalWarnCount,
    hasCriticalAlerts: totalAlertCount > 0,
  };
}

export function prepareMacroConstellationFrame(params: {
  rawConfig: boolean | MacroConstellationConfig | null | undefined;
  zoom: number;
  lodCfg: LodThresholdConfig;
  doc: TopoDocument;
  engine: TopoEngineInstance;
  zoneList: readonly ZoneInstance[];
  snapshot: PickSnapshotResult;
  groupById: ReadonlyMap<ElementId, TopoDocument['groups'][number]>;
  isLightTheme: boolean;
  hasLiveMetrics: boolean;
}): MacroConstellationFrame | null {
  const config = normalizeMacroConstellationConfig(params.rawConfig);
  if (!config) return null;

  const { doc, engine, zoneList, snapshot, groupById, isLightTheme, hasLiveMetrics } = params;
  if (doc.graph.nodes.length < config.minNodeCount) return null;

  const lodState = computeMacroLodState(params.zoom, params.lodCfg, config);
  const cacheKey = buildTopologyCacheKey(config, isLightTheme, zoneList);

  let cached = !hasLiveMetrics ? topologyCache.get(snapshot) : undefined;
  if (!cached || cached.cacheKey !== cacheKey) {
    cached = computeClusterTopology({
      config,
      doc,
      engine,
      zoneList,
      snapshot,
      groupById,
      isLightTheme,
      hasLiveMetrics,
      cacheKey,
    });
    if (!hasLiveMetrics) {
      topologyCache.set(snapshot, cached);
    }
  }

  const densityAlphaMul = computeAdaptiveEdgeAlpha(
    snapshot.edges.length,
    lodState.semLod,
    config.adaptiveEdgeAlpha
  );

  // 下钻至单一分组或全图仅剩 1 个聚簇时，直接展开展示簇内个体节点，不再被 L0 气泡重新聚合遮挡
  const effectiveLodState: MacroLodState =
    cached.clusters.length <= 1
      ? {
          ...lodState,
          clusterMix: 0,
          bundleFactor: 0,
          intraEdgeAlphaMul: 1,
          ordinaryNodeAlphaMul: 1,
          groupFrameAlphaMul: 1,
        }
      : lodState;

  return {
    config,
    lodState: effectiveLodState,
    clusters: cached.clusters,
    clusterById: cached.clusterById,
    clusterLinks: cached.clusterLinks,
    clusterAdjacency: cached.clusterAdjacency,
    nodeClusterMap: cached.nodeClusterMap,
    escapedNodes: cached.escapedNodes,
    escapedNodeSet: cached.escapedNodeSet,
    graphCenter: cached.graphCenter,
    densityAlphaMul,
    totalAlertCount: cached.totalAlertCount,
    totalWarnCount: cached.totalWarnCount,
    hasCriticalAlerts: cached.hasCriticalAlerts,
  };
}

function getOrBuildGroupBubbles(
  snapshot: PickSnapshotResult,
  doc: TopoDocument,
  engine: TopoEngineInstance
): CachedGroupBubble[] {
  const existing = groupBubbleCache.get(snapshot);
  if (existing) return existing;

  const groupIds = new Set(doc.groups.map(g => g.id));
  const sums = new Map<ElementId, { sumX: number; sumY: number; count: number }>();
  for (let i = 0; i < snapshot.nodes.length; i++) {
    const pn = snapshot.nodes[i]!;
    if (pn.isCollapsedGroup || pn.isExternalStub) continue;
    const rec = engine.state.getNode(pn.id);
    const gid = rec?.groupId;
    if (!gid || !groupIds.has(gid)) continue;
    const cx = pn.bounds.x + pn.bounds.width * 0.5;
    const cy = pn.bounds.y + pn.bounds.height * 0.5;
    const prev = sums.get(gid);
    if (prev) {
      prev.sumX += cx;
      prev.sumY += cy;
      prev.count += 1;
    } else {
      sums.set(gid, { sumX: cx, sumY: cy, count: 1 });
    }
  }

  const bubbles: CachedGroupBubble[] = [];
  for (const [gid, acc] of sums) {
    bubbles.push({
      groupId: gid,
      cx: acc.sumX / acc.count,
      cy: acc.sumY / acc.count,
      memberCount: acc.count,
    });
  }
  groupBubbleCache.set(snapshot, bubbles);
  return bubbles;
}

/**
 * 判断当前是否处于 L0 宏观星图聚簇交互态（普通节点被吸收、分组框淡化、存在多个可交互聚簇气泡）。
 * 用于避免在 L0 宏观视图下误命中不可见节点或淡化分组边框导致误拖/跳变。
 */
export function isMacroConstellationL0Active(params: {
  zoom: number;
  rawConfig: boolean | MacroConstellationConfig | null | undefined;
  lodCfg: LodThresholdConfig;
  doc: TopoDocument;
  engine: TopoEngineInstance;
  snapshot: PickSnapshotResult;
}): boolean {
  const config = normalizeMacroConstellationConfig(params.rawConfig);
  if (!config || !config.showClusterBubbles) return false;
  if (params.doc.graph.nodes.length < config.minNodeCount) return false;

  const lodState = computeMacroLodState(params.zoom, params.lodCfg, config);
  if (lodState.clusterMix <= 0.12) return false;

  const bubbles = getOrBuildGroupBubbles(params.snapshot, params.doc, params.engine);
  return bubbles.length > 1;
}

/**
 * O(K) 命中测试 L0 宏观星图聚簇气泡（用于悬停反馈、单击聚光灯与双击下钻）。
 * 优先使用最新帧像素精确的热区半径，若尚未渲染则按相同缩放公式回退计算。
 */
export function hitTestMacroClusterBubble(params: {
  screenX: number;
  screenY: number;
  zoom: number;
  tx: number;
  ty: number;
  viewProjection?: ViewProjectionState;
  rawConfig: boolean | MacroConstellationConfig | null | undefined;
  lodCfg: LodThresholdConfig;
  doc: TopoDocument;
  engine: TopoEngineInstance;
  snapshot: PickSnapshotResult;
}): ElementId | null {
  if (!isMacroConstellationL0Active(params)) return null;

  const renderedOrb = hitTestRenderedMacroOrb(params.snapshot, params.screenX, params.screenY, 7);
  if (renderedOrb?.groupId) return renderedOrb.groupId;

  const bubbles = getOrBuildGroupBubbles(params.snapshot, params.doc, params.engine);
  if (bubbles.length <= 1) return null;

  const proj = params.viewProjection;
  let bestId: ElementId | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < bubbles.length; i++) {
    const b = bubbles[i]!;
    const pt = proj?.active
      ? projectWorldToScreen(proj, b.cx, b.cy, 0)
      : { x: b.cx * params.zoom + params.tx, y: b.cy * params.zoom + params.ty };
    const r = computeClusterBubbleScreenRadius(b.memberCount, params.zoom) + 8;
    const d = Math.hypot(params.screenX - pt.x, params.screenY - pt.y);
    if (d <= r && d < bestDist) {
      bestDist = d;
      bestId = b.groupId;
    }
  }
  return bestId;
}

/**
 * 判断宏观星图当前是否需要维持平滑告警脉冲动画（仅在 L0 聚簇可见且存在故障节点时激活，L2/L3 零额外开销）。
 */
export function hasMacroConstellationCriticalPulse(params: {
  rawConfig: boolean | MacroConstellationConfig | null | undefined;
  zoom: number;
  lodCfg: LodThresholdConfig;
  doc: TopoDocument;
  engine: TopoEngineInstance;
  snapshot?: PickSnapshotResult | null;
}): boolean {
  const config = normalizeMacroConstellationConfig(params.rawConfig);
  if (!config || !config.enableVisualEscape) return false;
  if (params.doc.graph.nodes.length < config.minNodeCount) return false;
  const lodState = computeMacroLodState(params.zoom, params.lodCfg, config);
  if (lodState.clusterMix <= 0.12) return false;
  if (params.snapshot) {
    const cached = topologyCache.get(params.snapshot);
    if (cached) return cached.hasCriticalAlerts && cached.clusters.length > 1;
  }
  const nodes = params.doc.graph.nodes;
  for (let i = 0; i < nodes.length; i++) {
    const attrs = nodes[i]!.attrs as Record<string, unknown> | undefined;
    if (!attrs) continue;
    if (attrs.alarm === true || (typeof attrs.alarmCount === 'number' && attrs.alarmCount > 0)) return true;
    for (let k = 0; k < config.alertAttrKeys.length; k++) {
      const v = attrs[config.alertAttrKeys[k]!];
      if (typeof v === 'string' && CRITICAL_VALUES.has(v.trim().toLowerCase())) return true;
    }
  }
  return false;
}

/**
 * 从快照缓存读取指定分组的星团聚合统计，供工作台 Tooltip / 属性面板直接展示。
 */
export function getMacroClusterSummary(
  snapshot: PickSnapshotResult,
  groupId: ElementId
): MacroClusterSummary | null {
  const cached = topologyCache.get(snapshot);
  if (!cached) return null;
  const cluster = cached.clusterById.get(`grp:${groupId}`);
  if (!cluster) return null;
  let crossClusterEdgeCount = 0;
  for (let i = 0; i < cached.clusterLinks.length; i++) {
    const l = cached.clusterLinks[i]!;
    if (l.sourceClusterId === cluster.id || l.targetClusterId === cluster.id) {
      crossClusterEdgeCount += l.edgeCount;
    }
  }
  return {
    groupId,
    label: cluster.label,
    memberCount: cluster.memberCount,
    alertCount: cluster.alertCount,
    warnCount: cluster.warnCount,
    neighborClusterCount: cached.clusterAdjacency.get(cluster.id)?.size ?? 0,
    crossClusterEdgeCount,
    accentColor: cluster.accentColor,
  };
}
