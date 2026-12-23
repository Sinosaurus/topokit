import type { Point, Rect } from '@nova-cbb/topo-core';
import type { TacticalPlotHit, TacticalPlotItem } from './types';

export interface HitTestTacticalPlotsOptions {
  /** 是否对 ellipse / rect 采用实心内部命中（默认 false：仅命中外框环带与顶部标签胶囊，绝不遮挡区域内拓扑节点与边） */
  readonly allowSolidAreaHit?: boolean;
  /** 是否跳过 locked === true 的标绘（默认 false） */
  readonly skipLocked?: boolean;
}

/** 计算弯曲突击箭头的二次贝塞尔控制点（向右/上微弯，形成经典战术态势弧度） */
export function computeAttackArrowControlPoint(p0: Point, p1: Point): Point {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-3) return { x: p0.x, y: p0.y };
  const mx = (p0.x + p1.x) * 0.5;
  const my = (p0.y + p1.y) * 0.5;
  const nx = -dy / dist;
  const ny = dx / dist;
  const bend = Math.min(dist * 0.18, 96);
  return { x: mx + nx * bend, y: my + ny * bend };
}

export function evalQuadBezier(p0: Point, pc: Point, p1: Point, t: number): Point {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + 2 * mt * t * pc.x + t * t * p1.x,
    y: mt * mt * p0.y + 2 * mt * t * pc.y + t * t * p1.y,
  };
}

export function evalQuadBezierTangent(p0: Point, pc: Point, p1: Point, t: number): Point {
  const mt = 1 - t;
  return {
    x: 2 * mt * (pc.x - p0.x) + 2 * t * (p1.x - pc.x),
    y: 2 * mt * (pc.y - p0.y) + 2 * t * (p1.y - pc.y),
  };
}

export function distToSegment(pt: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(pt.x - a.x, pt.y - a.y);
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}

function estimateLabelPillRect(label: string | undefined, cx: number, cy: number, fontSize: number): Rect | null {
  const trimmed = label?.trim();
  if (!trimmed) return null;
  const w = Math.max(44, trimmed.length * fontSize * 0.96 + 22);
  const h = fontSize + 12;
  return { x: cx - w * 0.5, y: cy - h * 0.5, width: w, height: h };
}

/** 刻意保留 4 行本地实现以维持插件仅依赖 @nova-cbb/topo-core（不引入 @nova-cbb/topo-scene 运行时依赖） */
function pointInRect(pt: Point, r: Rect, pad = 0): boolean {
  return pt.x >= r.x - pad && pt.x <= r.x + r.width + pad && pt.y >= r.y - pad && pt.y <= r.y + r.height + pad;
}

export function getTacticalPlotBounds(plot: TacticalPlotItem): Rect {
  const pts = plot.points;
  if (pts.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const scale = plot.style?.scale ?? 1;

  if (plot.kind === 'flag') {
    const p = pts[0]!;
    return {
      x: p.x - 16 * scale,
      y: p.y - 54 * scale,
      width: 58 * scale,
      height: 64 * scale,
    };
  }

  if (plot.kind === 'marker') {
    const p = pts[0]!;
    const r = 24 * scale;
    return { x: p.x - r, y: p.y - r, width: r * 2, height: r * 2 };
  }

  if (plot.kind === 'text') {
    const p = pts[0]!;
    const fontSize = (plot.style?.fontSize ?? 13) * scale;
    const textLen = Math.max(4, (plot.label ?? '态势标注').length);
    const w = Math.max(84 * scale, textLen * fontSize * 0.92 + 28 * scale);
    const h = fontSize + 16 * scale;
    return { x: p.x - w * 0.5, y: p.y - h * 0.5, width: w, height: h };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  if (plot.kind === 'attack-arrow' && pts.length >= 2) {
    const pc = computeAttackArrowControlPoint(pts[0]!, pts[1]!);
    const mid = evalQuadBezier(pts[0]!, pc, pts[1]!, 0.5);
    minX = Math.min(minX, mid.x) - 24;
    minY = Math.min(minY, mid.y) - 24;
    maxX = Math.max(maxX, mid.x) + 24;
    maxY = Math.max(maxY, mid.y) + 24;
  }

  if ((plot.kind === 'ellipse' || plot.kind === 'rect') && plot.label) {
    minY -= 28;
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export function getTacticalPlotsWorldBounds(plots: readonly TacticalPlotItem[]): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const plot of plots) {
    if (plot.visible === false || plot.points.length === 0) continue;
    const b = getTacticalPlotBounds(plot);
    if (b.width <= 0 && b.height <= 0) continue;
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

const MIN_POINT_PLOT_SCALE = 0.4;
const MAX_POINT_PLOT_SCALE = 4;

function isPointScalableKind(kind: TacticalPlotItem['kind']): boolean {
  return kind === 'flag' || kind === 'marker' || kind === 'text';
}

export function getTacticalPlotHandles(plot: TacticalPlotItem): Point[] {
  if (plot.locked) return [];
  const pts = plot.points;
  if ((plot.kind === 'attack-arrow' || plot.kind === 'arrow') && pts.length >= 2) {
    return [{ ...pts[0]! }, { ...pts[1]! }];
  }
  if ((plot.kind === 'ellipse' || plot.kind === 'rect') && pts.length >= 2) {
    const x0 = Math.min(pts[0]!.x, pts[1]!.x);
    const y0 = Math.min(pts[0]!.y, pts[1]!.y);
    const x1 = Math.max(pts[0]!.x, pts[1]!.x);
    const y1 = Math.max(pts[0]!.y, pts[1]!.y);
    return [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
  }
  if (isPointScalableKind(plot.kind) && pts.length >= 1) {
    const b = getTacticalPlotBounds(plot);
    return [
      { x: b.x, y: b.y },
      { x: b.x + b.width, y: b.y },
      { x: b.x + b.width, y: b.y + b.height },
      { x: b.x, y: b.y + b.height },
    ];
  }
  return [];
}

export function translateTacticalPlot(plot: TacticalPlotItem, dx: number, dy: number): TacticalPlotItem {
  return {
    ...plot,
    points: plot.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
  };
}

export function updateTacticalPlotHandle(
  plot: TacticalPlotItem,
  handleIndex: number,
  worldPt: Point
): TacticalPlotItem {
  const pts = plot.points;
  if ((plot.kind === 'attack-arrow' || plot.kind === 'arrow') && pts.length >= 2) {
    if (handleIndex === 0) return { ...plot, points: [{ ...worldPt }, { ...pts[1]! }] };
    if (handleIndex === 1) return { ...plot, points: [{ ...pts[0]! }, { ...worldPt }] };
    return plot;
  }
  if ((plot.kind === 'ellipse' || plot.kind === 'rect') && pts.length >= 2) {
    const x0 = Math.min(pts[0]!.x, pts[1]!.x);
    const y0 = Math.min(pts[0]!.y, pts[1]!.y);
    const x1 = Math.max(pts[0]!.x, pts[1]!.x);
    const y1 = Math.max(pts[0]!.y, pts[1]!.y);
    if (handleIndex === 0) return { ...plot, points: [{ ...worldPt }, { x: x1, y: y1 }] };
    if (handleIndex === 1)
      return {
        ...plot,
        points: [
          { x: x0, y: worldPt.y },
          { x: worldPt.x, y: y1 },
        ],
      };
    if (handleIndex === 2) return { ...plot, points: [{ x: x0, y: y0 }, { ...worldPt }] };
    if (handleIndex === 3)
      return {
        ...plot,
        points: [
          { x: worldPt.x, y: y0 },
          { x: x1, y: worldPt.y },
        ],
      };
  }
  if (isPointScalableKind(plot.kind) && pts.length >= 1 && handleIndex >= 0 && handleIndex < 4) {
    const anchor = pts[0]!;
    const baseBounds = getTacticalPlotBounds({
      ...plot,
      style: { ...plot.style, scale: 1 },
    });
    const baseCorners: readonly Point[] = [
      { x: baseBounds.x, y: baseBounds.y },
      { x: baseBounds.x + baseBounds.width, y: baseBounds.y },
      { x: baseBounds.x + baseBounds.width, y: baseBounds.y + baseBounds.height },
      { x: baseBounds.x, y: baseBounds.y + baseBounds.height },
    ];
    const baseCorner = baseCorners[handleIndex]!;
    const baseDist = Math.hypot(baseCorner.x - anchor.x, baseCorner.y - anchor.y);
    const curDist = Math.hypot(worldPt.x - anchor.x, worldPt.y - anchor.y);
    const rawScale = baseDist > 1e-3 ? curDist / baseDist : 1;
    const clamped = Math.max(MIN_POINT_PLOT_SCALE, Math.min(MAX_POINT_PLOT_SCALE, rawScale));
    const nextScale = Math.round(clamped * 100) / 100;
    return {
      ...plot,
      style: {
        ...plot.style,
        scale: nextScale,
      },
    };
  }
  return plot;
}

function hitTestSinglePlotBody(plot: TacticalPlotItem, world: Point, tol: number, allowSolidAreaHit: boolean): boolean {
  if (plot.visible === false || plot.points.length === 0) return false;
  const pts = plot.points;

  if (plot.kind === 'flag') {
    const b = getTacticalPlotBounds(plot);
    if (pointInRect(world, b, tol * 0.5)) return true;
    const p = pts[0]!;
    const s = plot.style?.scale ?? 1;
    const pill = estimateLabelPillRect(plot.label, p.x + 6 * s, p.y + 18 * s, plot.style?.fontSize ?? 12);
    return Boolean(pill && pointInRect(world, pill, tol * 0.4));
  }

  if (plot.kind === 'text') {
    const b = getTacticalPlotBounds(plot);
    return pointInRect(world, b, tol * 0.5);
  }

  if (plot.kind === 'marker') {
    const p = pts[0]!;
    const s = plot.style?.scale ?? 1;
    const r = 22 * s + tol * 0.5;
    if (Math.hypot(world.x - p.x, world.y - p.y) <= r) return true;
    const pill = estimateLabelPillRect(plot.label, p.x, p.y + 18 * s + 15 * s, plot.style?.fontSize ?? 12);
    return Boolean(pill && pointInRect(world, pill, tol * 0.4));
  }

  if (plot.kind === 'ellipse' && pts.length >= 2) {
    const cx = (pts[0]!.x + pts[1]!.x) * 0.5;
    const cy = (pts[0]!.y + pts[1]!.y) * 0.5;
    const rx = Math.max(8, Math.abs(pts[1]!.x - pts[0]!.x) * 0.5);
    const ry = Math.max(8, Math.abs(pts[1]!.y - pts[0]!.y) * 0.5);
    const pill = estimateLabelPillRect(plot.label, cx, cy - ry - 14, plot.style?.fontSize ?? 12.5);
    if (pill && pointInRect(world, pill, tol * 0.4)) return true;

    if (allowSolidAreaHit) {
      const nx = (world.x - cx) / (rx + tol * 0.5);
      const ny = (world.y - cy) / (ry + tol * 0.5);
      return nx * nx + ny * ny <= 1.04;
    }
    // 空心环带命中：仅当指针靠近椭圆虚线边界（±band）时命中，内部留给底层拓扑节点与连线
    const band = tol + (plot.style?.strokeWidth ?? 2.2) * 0.5;
    const nxOuter = (world.x - cx) / (rx + band);
    const nyOuter = (world.y - cy) / (ry + band);
    if (nxOuter * nxOuter + nyOuter * nyOuter > 1) return false;
    const innerRx = rx - band;
    const innerRy = ry - band;
    if (innerRx <= 4 || innerRy <= 4) return true;
    const nxInner = (world.x - cx) / innerRx;
    const nyInner = (world.y - cy) / innerRy;
    return nxInner * nxInner + nyInner * nyInner >= 1;
  }

  if (plot.kind === 'rect' && pts.length >= 2) {
    const x0 = Math.min(pts[0]!.x, pts[1]!.x);
    const y0 = Math.min(pts[0]!.y, pts[1]!.y);
    const x1 = Math.max(pts[0]!.x, pts[1]!.x);
    const y1 = Math.max(pts[0]!.y, pts[1]!.y);
    const w = Math.max(16, x1 - x0);
    const h = Math.max(16, y1 - y0);
    const rx1 = x0 + w;
    const ry1 = y0 + h;
    const pill = estimateLabelPillRect(plot.label, x0 + w * 0.5, y0 - 14, plot.style?.fontSize ?? 12.5);
    if (pill && pointInRect(world, pill, tol * 0.4)) return true;

    const band = tol + (plot.style?.strokeWidth ?? 2) * 0.5;
    if (allowSolidAreaHit) {
      return (
        world.x >= x0 - band * 0.4 &&
        world.x <= rx1 + band * 0.4 &&
        world.y >= y0 - band * 0.4 &&
        world.y <= ry1 + band * 0.4
      );
    }
    // 空心四边命中：仅命中矩形外框线带，不拦截防区内部节点
    const inOuter = world.x >= x0 - band && world.x <= rx1 + band && world.y >= y0 - band && world.y <= ry1 + band;
    if (!inOuter) return false;
    const inInner = world.x > x0 + band && world.x < rx1 - band && world.y > y0 + band && world.y < ry1 - band;
    return !inInner;
  }

  if (plot.kind === 'arrow' && pts.length >= 2) {
    return distToSegment(world, pts[0]!, pts[1]!) <= tol + (plot.style?.strokeWidth ?? 3);
  }

  if (plot.kind === 'attack-arrow' && pts.length >= 2) {
    const p0 = pts[0]!;
    const p1 = pts[1]!;
    const pc = computeAttackArrowControlPoint(p0, p1);
    const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const bodyTol = Math.max(tol + 6, Math.min(dist * 0.08, 24));
    let prev = p0;
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const cur = evalQuadBezier(p0, pc, p1, i / steps);
      if (distToSegment(world, prev, cur) <= bodyTol) return true;
      prev = cur;
    }
    return false;
  }

  if (plot.kind === 'freehand' && pts.length >= 2) {
    const strokeTol = tol + (plot.style?.strokeWidth ?? 3);
    for (let i = 0; i + 1 < pts.length; i++) {
      if (distToSegment(world, pts[i]!, pts[i + 1]!) <= strokeTol) return true;
    }
    return false;
  }

  return false;
}

export function hitTestTacticalPlots(
  world: Point,
  zoom: number,
  plots: readonly TacticalPlotItem[],
  selectedPlotId: string | null,
  options?: HitTestTacticalPlotsOptions
): TacticalPlotHit | null {
  if (plots.length === 0) return null;
  const invZ = 1 / Math.max(zoom, 0.08);
  const handleRadius = 11 * invZ;
  const bodyTol = 10 * invZ;
  const allowSolidAreaHit = options?.allowSolidAreaHit ?? false;
  const skipLocked = options?.skipLocked ?? false;

  // 1. 优先命中当前选中标绘的控制手柄
  if (selectedPlotId) {
    const sel = plots.find((p) => p.id === selectedPlotId && p.visible !== false);
    if (sel && !(skipLocked && sel.locked)) {
      const handles = getTacticalPlotHandles(sel);
      for (let i = 0; i < handles.length; i++) {
        const h = handles[i]!;
        if (Math.hypot(world.x - h.x, world.y - h.y) <= handleRadius) {
          return { plotId: sel.id, kind: 'handle', handleIndex: i };
        }
      }
    }
  }

  // 2. 自顶向下（后绘制优先）命中标绘主体
  for (let i = plots.length - 1; i >= 0; i--) {
    const plot = plots[i]!;
    if (skipLocked && plot.locked) continue;
    if (hitTestSinglePlotBody(plot, world, bodyTol, allowSolidAreaHit)) {
      return { plotId: plot.id, kind: 'body', handleIndex: -1 };
    }
  }

  return null;
}
