import type { ElementId } from '@kaiyangjs/core';
import type { PickSnapshotResult } from './scene-builder';

export interface RenderedMacroOrbHit {
  clusterId: string;
  groupId?: ElementId;
  sx: number;
  sy: number;
  radius: number;
  /** 外置星团名称胶囊屏幕包围盒，纳入星团点击/悬停/双击热区 */
  labelBox?: { x: number; y: number; w: number; h: number };
}

export interface RenderedMacroEscapeHit {
  nodeId: ElementId;
  clusterId?: string;
  /** 屏幕空间信标圆心坐标 */
  sx: number;
  sy: number;
  beaconRadius: number;
  /** 若放置了防重叠胶囊标签，记录其屏幕包围盒便于直接点击/悬停文字标签 */
  pillBox?: { x: number; y: number; w: number; h: number };
}

export interface RenderedMacroLinkHit {
  linkId: string;
  sourceClusterId: string;
  targetClusterId: string;
  sourceGroupId?: ElementId;
  targetGroupId?: ElementId;
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
  edgeCount: number;
}

export interface MacroRenderedHitRegistry {
  orbs: RenderedMacroOrbHit[];
  escapes: RenderedMacroEscapeHit[];
  links: RenderedMacroLinkHit[];
  active: boolean;
}

/** 按 PickSnapshotResult 弱引用保存最新一帧实际绘制的星图交互热区，确保命中与视觉像素严格一致 */
const renderedHitCache = new WeakMap<PickSnapshotResult, MacroRenderedHitRegistry>();

export function recordMacroRenderedHits(snapshot: PickSnapshotResult, registry: MacroRenderedHitRegistry): void {
  renderedHitCache.set(snapshot, registry);
}

export function clearMacroRenderedHits(snapshot: PickSnapshotResult): void {
  renderedHitCache.delete(snapshot);
}

export function getMacroRenderedHits(snapshot: PickSnapshotResult): MacroRenderedHitRegistry | undefined {
  return renderedHitCache.get(snapshot);
}

/**
 * 像素级命中测试 L0/L1 已渲染的视觉逃逸信标与防重叠胶囊标签。
 * 优先级高于聚簇气泡与画布拖拽，确保用户在宏观星图中可直接悬停/单击/双击任一故障信标。
 */
export function hitTestMacroEscapeNode(
  snapshot: PickSnapshotResult,
  screenX: number,
  screenY: number,
  padPx = 4
): ElementId | null {
  const reg = renderedHitCache.get(snapshot);
  if (!reg || !reg.active || reg.escapes.length === 0) return null;

  // 倒序检测（后绘制或高优先级的标签/信标在视觉更上层）
  for (let i = reg.escapes.length - 1; i >= 0; i--) {
    const item = reg.escapes[i]!;
    if (item.pillBox) {
      const b = item.pillBox;
      if (
        screenX >= b.x - padPx &&
        screenX <= b.x + b.w + padPx &&
        screenY >= b.y - padPx &&
        screenY <= b.y + b.h + padPx
      ) {
        return item.nodeId;
      }
    }
  }

  let bestId: ElementId | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < reg.escapes.length; i++) {
    const item = reg.escapes[i]!;
    const hitR = item.beaconRadius + padPx + 3;
    const d = Math.hypot(screenX - item.sx, screenY - item.sy);
    if (d <= hitR && d < bestDist) {
      bestDist = d;
      bestId = item.nodeId;
    }
  }
  return bestId;
}

/**
 * 计算点到二次贝塞尔曲线的近似最小平方距离（12 段均匀采样，零堆分配）。
 */
export function distanceToQuadraticBezier(
  px: number,
  py: number,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
  steps = 12
): number {
  let minD2 = Infinity;
  let prevX = x0;
  let prevY = y0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const inv = 1 - t;
    const nx = inv * inv * x0 + 2 * inv * t * cx + t * t * x2;
    const ny = inv * inv * y0 + 2 * inv * t * cy + t * t * y2;
    const vx = nx - prevX;
    const vy = ny - prevY;
    const len2 = vx * vx + vy * vy;
    let u = len2 > 1e-6 ? ((px - prevX) * vx + (py - prevY) * vy) / len2 : 0;
    if (u < 0) u = 0;
    else if (u > 1) u = 1;
    const dx = px - (prevX + u * vx);
    const dy = py - (prevY + u * vy);
    const d2 = dx * dx + dy * dy;
    if (d2 < minD2) minD2 = d2;
    prevX = nx;
    prevY = ny;
  }
  return Math.sqrt(minD2);
}

/**
 * 命中测试当前绘制的跨簇主干聚合弧线（用于悬停显示跨簇链路统计）。
 */
export function hitTestMacroClusterLink(
  snapshot: PickSnapshotResult,
  screenX: number,
  screenY: number,
  thresholdPx = 8
): RenderedMacroLinkHit | null {
  const reg = renderedHitCache.get(snapshot);
  if (!reg || !reg.active || reg.links.length === 0) return null;

  let best: RenderedMacroLinkHit | null = null;
  let bestDist = thresholdPx;
  for (let i = 0; i < reg.links.length; i++) {
    const link = reg.links[i]!;
    const d = distanceToQuadraticBezier(screenX, screenY, link.x0, link.y0, link.cx, link.cy, link.x2, link.y2);
    if (d <= bestDist) {
      bestDist = d;
      best = link;
    }
  }
  return best;
}

/**
 * 当已渲染了像素精确的星图气泡热区时，直接复用最新半径与坐标（含动态缩放系数）。
 */
export function hitTestRenderedMacroOrb(
  snapshot: PickSnapshotResult,
  screenX: number,
  screenY: number,
  padPx = 6
): RenderedMacroOrbHit | null {
  const reg = renderedHitCache.get(snapshot);
  if (!reg || !reg.active || reg.orbs.length === 0) return null;

  let best: RenderedMacroOrbHit | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < reg.orbs.length; i++) {
    const orb = reg.orbs[i]!;
    if (!orb.groupId) continue;
    const d = Math.hypot(screenX - orb.sx, screenY - orb.sy);
    if (d <= orb.radius + padPx && d < bestDist) {
      bestDist = d;
      best = orb;
    }
  }
  if (best) return best;

  // 同时支持点击/悬停星团外置名称胶囊，便于在密集或小簇场景下稳定选中与下钻
  const lblPad = Math.min(padPx, 4);
  for (let i = reg.orbs.length - 1; i >= 0; i--) {
    const orb = reg.orbs[i]!;
    if (!orb.groupId || !orb.labelBox) continue;
    const b = orb.labelBox;
    if (
      screenX >= b.x - lblPad &&
      screenX <= b.x + b.w + lblPad &&
      screenY >= b.y - lblPad &&
      screenY <= b.y + b.h + lblPad
    ) {
      return orb;
    }
  }
  return null;
}
