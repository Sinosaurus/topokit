import type { ElementId } from '@nova-cbb/topo-core';
import {
  resolveSemanticLodLevel,
  type LodThresholdConfig,
  type SemanticLodLevel,
} from '@nova-cbb/topo-scene';
import type { MacroConstellationConfig } from './canvas-types';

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

export const DEFAULT_ALERT_ATTR_KEYS: readonly string[] = ['severity', 'status', 'alertLevel'];

export const CRITICAL_VALUES = new Set(['critical', 'error', 'down', 'fatal', 'alarm', 'alert', 'offline', 'p0', 'p1']);
export const WARN_VALUES = new Set(['warning', 'warn', 'degraded', 'minor', 'major', 'slow', 'p2']);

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
