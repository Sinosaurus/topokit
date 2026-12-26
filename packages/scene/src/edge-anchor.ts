import type { Point, Size } from '@kaiyangjs/core';
import { rotatePointAround } from './port-layout';

export type AnchorShape = 'rect' | 'round-rect' | 'circle' | 'diamond' | 'hexagon';
export type EdgeAnchorMode = 'edge' | 'center';

/**
 * 计算从节点中心 center 朝向目标点 towards 的射线与节点外轮廓的交点（可选外扩 margin，支持节点旋转）。
 * 保证连线起止点与箭头清晰落在节点边界上，不被节点卡片遮挡。
 */
export function clipPointToNodeBoundary(
  center: Point,
  size: Size,
  shape: AnchorShape,
  towards: Point,
  margin = 1,
  rotation = 0
): Point {
  if (rotation && Math.abs(rotation % 360) > 1e-6) {
    const localTowards = rotatePointAround(towards, center, -rotation);
    const localHit = clipPointToNodeBoundary(center, size, shape, localTowards, margin, 0);
    return rotatePointAround(localHit, center, rotation);
  }
  const dx = towards.x - center.x;
  const dy = towards.y - center.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return { x: center.x, y: center.y };

  const hx = Math.max(1, size.width * 0.5 + margin);
  const hy = Math.max(1, size.height * 0.5 + margin);

  if (shape === 'circle') {
    const ux = dx / len;
    const uy = dy / len;
    const denom = Math.hypot(ux / hx, uy / hy);
    const t = denom > 1e-6 ? 1 / denom : 0;
    return { x: center.x + ux * t, y: center.y + uy * t };
  }

  if (shape === 'diamond') {
    const denom = Math.abs(dx) / hx + Math.abs(dy) / hy;
    const t = denom > 1e-6 ? 1 / denom : 0;
    return { x: center.x + dx * t, y: center.y + dy * t };
  }

  if (shape === 'hexagon') {
    const ty = Math.abs(dy) > 1e-6 ? hy / Math.abs(dy) : Infinity;
    const slantDenom = Math.abs(dx) / hx + 0.5 * (Math.abs(dy) / hy);
    const ts = slantDenom > 1e-6 ? 1 / slantDenom : Infinity;
    const t = Math.min(ty, ts);
    if (!Number.isFinite(t)) return { x: center.x, y: center.y };
    return { x: center.x + dx * t, y: center.y + dy * t };
  }

  // rect / round-rect 均以矩形外框精确裁切
  const tx = Math.abs(dx) > 1e-6 ? hx / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 1e-6 ? hy / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty);
  if (!Number.isFinite(t)) return { x: center.x, y: center.y };
  return {
    x: center.x + dx * t,
    y: center.y + dy * t,
  };
}

/**
 * 解析连线某一端的最终世界坐标：
 * - 若存在自定义归一化锚点 customAnchor（[-0.5, 0.5]），直接按节点宽高还原；
 * - 否则若 anchorMode === 'center'，返回节点中心；
 * - 否则（默认 'edge'）按朝向点 towards 裁切至节点外轮廓。
 */
export function resolveEdgeAnchorPoint(
  center: Point,
  size: Size | undefined,
  shape: AnchorShape,
  customAnchor: Point | undefined,
  towards: Point,
  anchorMode: EdgeAnchorMode = 'edge',
  margin = 1,
  rotation = 0
): Point {
  if (!size) return { x: center.x, y: center.y };

  if (customAnchor) {
    const rawPt = {
      x: center.x + customAnchor.x * size.width,
      y: center.y + customAnchor.y * size.height,
    };
    const rotated = rotation ? rotatePointAround(rawPt, center, rotation) : rawPt;
    if (anchorMode === 'edge') {
      // 保持自定义锚点精确吸附在轮廓外沿（带微弱 margin 使箭头不压线）
      const dx = rotated.x - center.x;
      const dy = rotated.y - center.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-4) {
        return {
          x: rotated.x + (dx / len) * margin,
          y: rotated.y + (dy / len) * margin,
        };
      }
    }
    return rotated;
  }

  if (anchorMode === 'center') {
    return { x: center.x, y: center.y };
  }

  return clipPointToNodeBoundary(center, size, shape, towards, margin, rotation);
}

/**
 * 将用户拖拽端点时的世界坐标投影为节点上的归一化锚点（[-0.5, 0.5]）：
 * - clampToBoundary = true 时自动吸附到节点四条边或圆形轮廓上；
 * - clampToBoundary = false 时允许在节点内部任意位置（含中心点）。
 */
export function projectWorldToNodeAnchor(
  center: Point,
  size: Size,
  shape: AnchorShape,
  worldPt: Point,
  clampToBoundary = true
): Point {
  const w = Math.max(1, size.width);
  const h = Math.max(1, size.height);
  const dx = worldPt.x - center.x;
  const dy = worldPt.y - center.y;

  if (!clampToBoundary) {
    return {
      x: Math.max(-0.5, Math.min(0.5, dx / w)),
      y: Math.max(-0.5, Math.min(0.5, dy / h)),
    };
  }

  if (Math.hypot(dx, dy) < 1e-3) {
    return { x: 0.5, y: 0 };
  }

  const clipped = clipPointToNodeBoundary(center, size, shape, worldPt, 0);
  return {
    x: Number(((clipped.x - center.x) / w).toFixed(4)),
    y: Number(((clipped.y - center.y) / h).toFixed(4)),
  };
}

/**
 * 沿任意连线几何（二次贝塞尔 curveKind === 1 或折线 curveKind === 0）按弧长比例 t ∈ [0, 1] 采样点位。
 * 用于流转动画光点脉冲沿路径精准移动。
 */
export function sampleEdgePointAtT(curveKind: 0 | 1 | 2, points: Float32Array, tRaw: number): Point | null {
  const t = Math.max(0, Math.min(1, tRaw));
  if (curveKind === 1 && points.length >= 6) {
    const mt = 1 - t;
    const x0 = points[0]!;
    const y0 = points[1]!;
    const x1 = points[2]!;
    const y1 = points[3]!;
    const x2 = points[4]!;
    const y2 = points[5]!;
    return {
      x: mt * mt * x0 + 2 * mt * t * x1 + t * t * x2,
      y: mt * mt * y0 + 2 * mt * t * y1 + t * t * y2,
    };
  }

  const nPts = Math.floor(points.length / 2);
  if (nPts < 2) return null;

  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < nPts - 1; i++) {
    const seg = Math.hypot(points[(i + 1) * 2]! - points[i * 2]!, points[(i + 1) * 2 + 1]! - points[i * 2 + 1]!);
    segLens.push(seg);
    totalLen += seg;
  }
  if (totalLen < 1e-4) {
    return { x: points[0]!, y: points[1]! };
  }

  const targetDist = totalLen * t;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const seg = segLens[i]!;
    if (acc + seg >= targetDist || i === segLens.length - 1) {
      const localT = seg > 1e-6 ? Math.max(0, Math.min(1, (targetDist - acc) / seg)) : 0;
      const x0 = points[i * 2]!;
      const y0 = points[i * 2 + 1]!;
      const x1 = points[(i + 1) * 2]!;
      const y1 = points[(i + 1) * 2 + 1]!;
      return {
        x: x0 + (x1 - x0) * localT,
        y: y0 + (y1 - y0) * localT,
      };
    }
    acc += seg;
  }
  return { x: points[(nPts - 1) * 2]!, y: points[(nPts - 1) * 2 + 1]! };
}
