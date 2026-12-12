import type { Point, Size } from '@topo/core';

export interface OrthogonalRouteOptions {
  sourceSize?: Size;
  targetSize?: Size;
  /** 平行边槽位序号 (0..slotCount-1) */
  slotIndex?: number;
  /** 平行边总数 */
  slotCount?: number;
  /** 平行正交通道间距（默认 18 wu） */
  slotGap?: number;
  /** 用户拖拽中段通道的偏移量（世界单位） */
  orthoOffset?: number;
}

export interface OrthogonalRouteResult {
  /** 严格正交折线顶点序列 [x0,y0, x1,y1, x2,y2, x3,y3] */
  points: Float32Array;
  /** 中段主干的可拖拽轴：'x' 表示竖直主干左右平移，'y' 表示水平主干上下平移 */
  trunkAxis: 'x' | 'y';
  /** 默认基准主干坐标（不含 orthoOffset），用于反向计算新 orthoOffset = dragCoord - baseTrunkCoord */
  baseTrunkCoord: number;
  /** 中段主干拖拽手柄中心 */
  handlePos: Point;
  /** 边标签建议锚点 */
  labelPos: Point;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * 90° 正交曼哈顿连线路由器（零 DOM 依赖）
 * - 自动按端点主方向选择 Z 型（横-竖-横）或 N 型（竖-横-竖）端口出线；
 * - 支持多条平行边自动分槽（端口错位 + 中段通道错位，互不重叠）；
 * - 支持用户拖拽中段主干（orthoOffset）平滑平移且严格保持所有转角 90°。
 */
export function routeOrthogonalEdge(
  sourceCenter: Point,
  targetCenter: Point,
  opts?: OrthogonalRouteOptions
): OrthogonalRouteResult {
  const sw = (opts?.sourceSize?.width ?? 164) * 0.5;
  const sh = (opts?.sourceSize?.height ?? 64) * 0.5;
  const tw = (opts?.targetSize?.width ?? 164) * 0.5;
  const th = (opts?.targetSize?.height ?? 64) * 0.5;

  const count = Math.max(1, opts?.slotCount ?? 1);
  const idx = clamp(opts?.slotIndex ?? 0, 0, count - 1);
  const k = idx - (count - 1) * 0.5;
  const gap = opts?.slotGap ?? 18;
  const userOffset = opts?.orthoOffset ?? 0;
  const slotShift = k * gap;

  const dx = targetCenter.x - sourceCenter.x;
  const dy = targetCenter.y - sourceCenter.y;

  // 1. 水平主导且两节点水平间距足以容纳端口出线：横 - 竖 - 横 (Z 型)
  if (Math.abs(dx) >= Math.abs(dy) && Math.abs(dx) > sw + tw + 16) {
    const dir = dx >= 0 ? 1 : -1;
    const sx = sourceCenter.x + dir * sw;
    const tx = targetCenter.x - dir * tw;
    const sy = sourceCenter.y + clamp(k * 10, -sh + 8, sh - 8);
    const ty = targetCenter.y + clamp(k * 10, -th + 8, th - 8);
    const baseMidX = (sx + tx) * 0.5 + slotShift;
    const midX = baseMidX + userOffset;

    return {
      points: new Float32Array([sx, sy, midX, sy, midX, ty, tx, ty]),
      trunkAxis: 'x',
      baseTrunkCoord: baseMidX,
      handlePos: { x: midX, y: (sy + ty) * 0.5 },
      labelPos: { x: midX, y: (sy + ty) * 0.5 },
    };
  }

  // 2. 垂直主导且两节点垂直间距足以容纳端口出线：竖 - 横 - 竖 (N 型)
  if (Math.abs(dy) > sh + th + 16) {
    const dir = dy >= 0 ? 1 : -1;
    const sy = sourceCenter.y + dir * sh;
    const ty = targetCenter.y - dir * th;
    const sx = sourceCenter.x + clamp(k * 14, -sw + 10, sw - 10);
    const tx = targetCenter.x + clamp(k * 14, -tw + 10, tw - 10);
    const baseMidY = (sy + ty) * 0.5 + slotShift;
    const midY = baseMidY + userOffset;

    return {
      points: new Float32Array([sx, sy, sx, midY, tx, midY, tx, ty]),
      trunkAxis: 'y',
      baseTrunkCoord: baseMidY,
      handlePos: { x: (sx + tx) * 0.5, y: midY },
      labelPos: { x: (sx + tx) * 0.5, y: midY },
    };
  }

  // 3. 近距离重叠退化：从同侧绕行 U 型正交折线
  const sx = sourceCenter.x + sw;
  const tx = targetCenter.x + tw;
  const sy = sourceCenter.y + clamp(k * 10, -sh + 8, sh - 8);
  const ty = targetCenter.y + clamp(k * 10, -th + 8, th - 8);
  const baseMidX = Math.max(sx, tx) + 28 + slotShift;
  const midX = baseMidX + userOffset;

  return {
    points: new Float32Array([sx, sy, midX, sy, midX, ty, tx, ty]),
    trunkAxis: 'x',
    baseTrunkCoord: baseMidX,
    handlePos: { x: midX, y: (sy + ty) * 0.5 },
    labelPos: { x: midX, y: (sy + ty) * 0.5 },
  };
}

/**
 * 将正交折线顶点转为 SVG <path d="...">（支持可选转角小圆角 cornerRadius，0 表示严格直角）
 */
export function buildOrthogonalSvgPath(points: Float32Array, cornerRadius = 6): string {
  if (points.length < 4) return '';
  const nPts = Math.floor(points.length / 2);
  if (cornerRadius <= 0 || nPts <= 2) {
    const segs: string[] = [`M ${points[0]!.toFixed(1)} ${points[1]!.toFixed(1)}`];
    for (let i = 1; i < nPts; i++) {
      segs.push(`L ${points[i * 2]!.toFixed(1)} ${points[i * 2 + 1]!.toFixed(1)}`);
    }
    return segs.join(' ');
  }

  const cmds: string[] = [`M ${points[0]!.toFixed(1)} ${points[1]!.toFixed(1)}`];
  for (let i = 1; i < nPts - 1; i++) {
    const px = points[(i - 1) * 2]!;
    const py = points[(i - 1) * 2 + 1]!;
    const cx = points[i * 2]!;
    const cy = points[i * 2 + 1]!;
    const nx = points[(i + 1) * 2]!;
    const ny = points[(i + 1) * 2 + 1]!;

    const len1 = Math.hypot(cx - px, cy - py);
    const len2 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(cornerRadius, len1 * 0.45, len2 * 0.45);
    if (r < 0.5) {
      cmds.push(`L ${cx.toFixed(1)} ${cy.toFixed(1)}`);
      continue;
    }
    const inX = cx - ((cx - px) / len1) * r;
    const inY = cy - ((cy - py) / len1) * r;
    const outX = cx + ((nx - cx) / len2) * r;
    const outY = cy + ((ny - cy) / len2) * r;
    cmds.push(`L ${inX.toFixed(1)} ${inY.toFixed(1)}`);
    cmds.push(`Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${outX.toFixed(1)} ${outY.toFixed(1)}`);
  }
  cmds.push(`L ${points[(nPts - 1) * 2]!.toFixed(1)} ${points[(nPts - 1) * 2 + 1]!.toFixed(1)}`);
  return cmds.join(' ');
}
