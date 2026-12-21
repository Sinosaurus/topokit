import type { ElementId, TopoDocument, TopoEngineInstance, ZoneInstance } from '@nova-cbb/topo-core';
import {
  projectWorldToScreen,
  resolveSemanticLodLevel,
  type LodThresholdConfig,
  type PickableNode,
  type SemanticLodLevel,
  type ViewProjectionState,
} from '@nova-cbb/topo-scene';
import { hitTestRenderedMacroOrb } from './macro-constellation-hits';
import type { PickSnapshotResult } from './scene-builder';
import type { MacroConstellationConfig } from './types';

export interface NormalizedMacroConstellationConfig {
  enabled: boolean;
  minNodeCount: number;
  bundleStrength: number;
  adaptiveEdgeAlpha: boolean;
  showClusterBubbles: boolean;
  enableVisualEscape: boolean;
  maxEscapeLabels: number;
  alertAttrKeys: readonly string[];
  hubMinDegree: number;
}

export interface MacroLodState {
  semLod: SemanticLodLevel;
  /** 0 = 普通明细视图，1 = 完整 L0 宏观星图聚簇态；在 L0->L1 区间平滑过渡避免闪烁 */
  clusterMix: number;
  /** 跨簇边二次贝塞尔捆绑系数 β（L0 最大，L1->L2 渐进衰减至 0） */
  bundleFactor: number;
  /** 簇内背景边透明度系数（L0 阶段弱化以突出跨簇主干，L1->L2 恢复至 1） */
  intraEdgeAlphaMul: number;
  /** 普通节点在 L0->L1 过渡带的显隐系数；0 表示完全吸收进聚簇气泡 */
  ordinaryNodeAlphaMul: number;
  /** 展开分组边框在 L0 阶段的淡化系数，避免与聚簇气泡重叠抢焦 */
  groupFrameAlphaMul: number;
  /** 是否在 L0/L1 绘制屏幕空间防重叠逃逸标签（L2/L3 由原生节点卡片接管） */
  showEscapeLabels: boolean;
}

export interface MacroClusterEntry {
  id: string;
  /** 若该聚簇来源于文档分组，则保存对应的分组 ElementId，便于交互命中与聚光灯高亮 */
  groupId?: ElementId;
  label: string;
  cx: number;
  cy: number;
  worldRadius: number;
  memberCount: number;
  alertCount: number;
  warnCount: number;
  accentColor: string;
}

export type MacroEscapeLevel = 'none' | 'hub' | 'warn' | 'critical';

export interface MacroEscapedNode {
  id: ElementId;
  clusterId?: string;
  label: string;
  cx: number;
  cy: number;
  level: Exclude<MacroEscapeLevel, 'none'>;
  score: number;
  degree: number;
}

export interface MacroClusterLink {
  id: string;
  sourceClusterId: string;
  targetClusterId: string;
  sourceGroupId?: ElementId;
  targetGroupId?: ElementId;
  edgeCount: number;
  alertEdgeCount: number;
  warnEdgeCount: number;
  trunkEdgeCount: number;
}

export interface MacroConstellationFrame {
  config: NormalizedMacroConstellationConfig;
  lodState: MacroLodState;
  clusters: MacroClusterEntry[];
  clusterById: Map<string, MacroClusterEntry>;
  clusterLinks: MacroClusterLink[];
  clusterAdjacency: Map<string, Set<string>>;
  nodeClusterMap: Map<ElementId, MacroClusterEntry>;
  escapedNodes: MacroEscapedNode[];
  escapedNodeSet: Set<ElementId>;
  graphCenter: { x: number; y: number };
  densityAlphaMul: number;
  totalAlertCount: number;
  totalWarnCount: number;
  hasCriticalAlerts: boolean;
}

export interface MacroClusterSummary {
  groupId: ElementId;
  label: string;
  memberCount: number;
  alertCount: number;
  warnCount: number;
  neighborClusterCount: number;
  crossClusterEdgeCount: number;
  accentColor: string;
}

export interface ScreenBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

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

const DEFAULT_ALERT_ATTR_KEYS: readonly string[] = ['severity', 'status', 'alertLevel'];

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

const CRITICAL_VALUES = new Set(['critical', 'error', 'down', 'fatal', 'alarm', 'alert', 'offline', 'p0', 'p1']);
const WARN_VALUES = new Set(['warning', 'warn', 'degraded', 'minor', 'major', 'slow', 'p2']);

/** 按 PickSnapshotResult 弱引用缓存聚簇拓扑，平移/缩放帧自动 O(1) 复用，快照重建时自动回收 */
const topologyCache = new WeakMap<PickSnapshotResult, CachedClusterTopology>();
const groupBubbleCache = new WeakMap<PickSnapshotResult, CachedGroupBubble[]>();

function clamp01(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function computeClusterBubbleScreenRadius(memberCount: number, zoom?: number): number {
  const base = Math.max(24, Math.min(44, 18 + Math.sqrt(memberCount) * 1.85));
  if (typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom >= 0.14) {
    return base;
  }
  const scale = Math.max(0.7, Math.min(1, 0.7 + ((zoom - 0.04) / 0.1) * 0.3));
  return Math.max(17, base * scale);
}

export function normalizeMacroConstellationConfig(
  input: boolean | MacroConstellationConfig | null | undefined
): NormalizedMacroConstellationConfig | null {
  if (!input) return null;
  if (input === true) {
    return {
      enabled: true,
      minNodeCount: 0,
      bundleStrength: 0.62,
      adaptiveEdgeAlpha: true,
      showClusterBubbles: true,
      enableVisualEscape: true,
      maxEscapeLabels: 18,
      alertAttrKeys: DEFAULT_ALERT_ATTR_KEYS,
      hubMinDegree: 8,
    };
  }
  if (input.enabled === false) return null;
  const rawBundle = typeof input.bundleStrength === 'number' && Number.isFinite(input.bundleStrength)
    ? input.bundleStrength
    : 0.62;
  const rawMinNodes = typeof input.minNodeCount === 'number' && Number.isFinite(input.minNodeCount)
    ? Math.max(0, Math.floor(input.minNodeCount))
    : 0;
  const rawMaxLabels = typeof input.maxEscapeLabels === 'number' && Number.isFinite(input.maxEscapeLabels)
    ? Math.max(0, Math.min(80, Math.floor(input.maxEscapeLabels)))
    : 18;
  const rawHubDeg = typeof input.hubMinDegree === 'number' && Number.isFinite(input.hubMinDegree)
    ? Math.max(2, Math.floor(input.hubMinDegree))
    : 8;
  return {
    enabled: true,
    minNodeCount: rawMinNodes,
    bundleStrength: Math.max(0, Math.min(0.9, rawBundle)),
    adaptiveEdgeAlpha: input.adaptiveEdgeAlpha ?? true,
    showClusterBubbles: input.showClusterBubbles ?? true,
    enableVisualEscape: input.enableVisualEscape ?? true,
    maxEscapeLabels: rawMaxLabels,
    alertAttrKeys: input.alertAttrKeys && input.alertAttrKeys.length > 0 ? input.alertAttrKeys : DEFAULT_ALERT_ATTR_KEYS,
    hubMinDegree: rawHubDeg,
  };
}

/**
 * 基于当前缩放值与 LOD 阈值计算平滑连续的宏观星图状态参数，确保 L0 -> L1 -> L2 -> L3 无跳变闪烁。
 */
export function computeMacroLodState(
  zoom: number,
  lodCfg: LodThresholdConfig,
  config: NormalizedMacroConstellationConfig
): MacroLodState {
  const semLod = resolveSemanticLodLevel(zoom, lodCfg);
  const l0Start = lodCfg.l0MaxZoom * 0.78;
  const l1DissolveEnd = Math.max(lodCfg.l0MaxZoom + 0.05, lodCfg.l1MaxZoom * 0.86);
  const clusterMix = 1 - smoothstep(l0Start, l1DissolveEnd, zoom);

  const bundleDecay = 1 - smoothstep(lodCfg.l0MaxZoom * 0.9, lodCfg.l2MaxZoom, zoom);
  const bundleFactor = config.bundleStrength * bundleDecay;

  const intraRamp = smoothstep(lodCfg.l0MaxZoom * 0.82, lodCfg.l2MaxZoom * 0.95, zoom);
  const intraEdgeAlphaMul = 0.08 + 0.92 * intraRamp;

  const ordinaryNodeAlphaMul = !config.showClusterBubbles
    ? 1
    : clusterMix >= 0.88
      ? 0
      : clamp01(1 - clusterMix * 0.88);

  const frameFade = smoothstep(lodCfg.l0MaxZoom * 0.85, lodCfg.l1MaxZoom * 0.92, zoom);
  const groupFrameAlphaMul = config.showClusterBubbles ? frameFade : 1;
  const showEscapeLabels = config.enableVisualEscape && semLod <= 1;

  return {
    semLod,
    clusterMix,
    bundleFactor,
    intraEdgeAlphaMul,
    ordinaryNodeAlphaMul,
    groupFrameAlphaMul,
    showEscapeLabels,
  };
}

/**
 * 按当前可见边规模与 LOD 档位计算自适应透明度衰减系数，防止大规模连线形成毛线团。
 */
export function computeAdaptiveEdgeAlpha(
  visibleEdgeCount: number,
  semLod: SemanticLodLevel,
  enabled: boolean
): number {
  if (!enabled || visibleEdgeCount <= 0) return 1;
  if (semLod >= 3) return 1;
  if (semLod === 2) {
    if (visibleEdgeCount <= 420) return 1;
    return Math.max(0.45, Math.min(1, 1 / Math.pow(visibleEdgeCount / 420, 0.22)));
  }
  if (visibleEdgeCount <= 160) return 1;
  return Math.max(0.16, Math.min(1, 1 / Math.pow(visibleEdgeCount / 160, 0.36)));
}

/**
 * 计算跨簇边的二次贝塞尔捆绑控制点，向两簇质心中点及全图中心引力走廊收束。
 */
export function computeBundledControlPoint(
  x0: number,
  y0: number,
  x2: number,
  y2: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  graphCenterX: number,
  graphCenterY: number,
  bundleFactor: number
): [number, number] {
  const beta = Math.max(0, Math.min(0.9, bundleFactor));
  const mx = (x0 + x2) * 0.5;
  const my = (y0 + y2) * 0.5;
  if (beta <= 0.001) return [mx, my];
  const clusterMidX = (c1x + c2x) * 0.5;
  const clusterMidY = (c1y + c2y) * 0.5;
  const corridorX = clusterMidX * 0.72 + graphCenterX * 0.28;
  const corridorY = clusterMidY * 0.72 + graphCenterY * 0.28;
  return [
    mx * (1 - beta) + corridorX * beta,
    my * (1 - beta) + corridorY * beta,
  ];
}

/**
 * 领域无关的视觉逃逸优先级评估（基于通用状态/告警属性与连接度）。
 */
export function classifyNodeEscapePriority(
  attrs: Record<string, unknown> | undefined | null,
  degree: number,
  config: NormalizedMacroConstellationConfig
): { level: MacroEscapeLevel; score: number } {
  if (attrs) {
    if (attrs.alarm === true || (typeof attrs.alarmCount === 'number' && attrs.alarmCount > 0)) {
      const bonus = typeof attrs.alarmCount === 'number' ? Math.min(40, attrs.alarmCount * 4) : 12;
      return { level: 'critical', score: 1000 + bonus + degree * 2 };
    }
    for (const key of config.alertAttrKeys) {
      const raw = attrs[key];
      if (typeof raw !== 'string') continue;
      const norm = raw.trim().toLowerCase();
      if (CRITICAL_VALUES.has(norm)) {
        return { level: 'critical', score: 960 + degree * 2 };
      }
      if (WARN_VALUES.has(norm)) {
        return { level: 'warn', score: 620 + degree * 2 };
      }
    }
    if (attrs.isHub === true) {
      return { level: 'hub', score: 420 + degree * 4 };
    }
  }
  if (degree >= config.hubMinDegree) {
    return { level: 'hub', score: 300 + degree * 4 };
  }
  return { level: 'none', score: 0 };
}

/**
 * 轻量级屏幕空间 AABB 碰撞管理器，保证聚簇气泡中心与逃逸标签互不重叠。
 */
export class ScreenSpaceCollisionGrid {
  private readonly boxes: ScreenBox[] = [];

  reserve(x: number, y: number, w: number, h: number): void {
    this.boxes.push({ x, y, w, h });
  }

  collides(x: number, y: number, w: number, h: number, pad = 4): boolean {
    const x0 = x - pad;
    const y0 = y - pad;
    const x1 = x + w + pad;
    const y1 = y + h + pad;
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i]!;
      if (x0 < b.x + b.w && x1 > b.x && y0 < b.y + b.h && y1 > b.y) {
        return true;
      }
    }
    return false;
  }

  tryPlace(x: number, y: number, w: number, h: number, pad = 4): boolean {
    if (this.collides(x, y, w, h, pad)) return false;
    this.reserve(x, y, w, h);
    return true;
  }

  get count(): number {
    return this.boxes.length;
  }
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
