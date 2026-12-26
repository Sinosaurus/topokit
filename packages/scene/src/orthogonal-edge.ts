import type { Point, Size } from '@kaiyangjs/core';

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
  /** 可选：强制指定中段主干轴向（'x' 水平出线可左右拖，'y' 垂直出线可上下拖） */
  preferredAxis?: 'auto' | 'x' | 'y';
  /** 可选：用户自由拖拽的 2D 中继点（支持上下+左右双向自由微调且保持严格 90°） */
  viaPoint?: Point;
}

export interface OrthogonalRouteResult {
  /** 严格正交折线顶点序列 [x0,y0, x1,y1, ...] */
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
 * - 支持 `viaPoint` 2D 自由中继点：无论两节点是水平还是垂直分布，用户都可同时上下与左右拖拽调整走线且严格保持 90°；
 * - 支持多条平行边自动分槽（端口错位 + 中段通道错位，互不重叠）。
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
  const preferred = opts?.preferredAxis ?? 'auto';

  const dx = targetCenter.x - sourceCenter.x;
  const dy = targetCenter.y - sourceCenter.y;

  // 0. 用户自由拖拽了 2D 中继点（viaPoint）：同时支持上下与左右自由移动，严格 90° 折线
  if (opts?.viaPoint) {
    const vx = opts.viaPoint.x;
    const vy = opts.viaPoint.y;

    // 决定源端与目标端朝向中继点的最优端口（按水平/垂直距离较大者选择出口边）
    const sdx = vx - sourceCenter.x;
    const sdy = vy - sourceCenter.y;
    const sHorizontal = Math.abs(sdx) >= Math.abs(sdy);
    const sx = sHorizontal ? sourceCenter.x + (sdx >= 0 ? sw : -sw) : sourceCenter.x + clamp(k * 12, -sw + 10, sw - 10);
    const sy = sHorizontal ? sourceCenter.y + clamp(k * 10, -sh + 8, sh - 8) : sourceCenter.y + (sdy >= 0 ? sh : -sh);

    const tdx = vx - targetCenter.x;
    const tdy = vy - targetCenter.y;
    const tHorizontal = Math.abs(tdx) >= Math.abs(tdy);
    const tx = tHorizontal ? targetCenter.x + (tdx >= 0 ? tw : -tw) : targetCenter.x + clamp(k * 12, -tw + 10, tw - 10);
    const ty = tHorizontal ? targetCenter.y + clamp(k * 10, -th + 8, th - 8) : targetCenter.y + (tdy >= 0 ? th : -th);

    // 生成从 (sx, sy) 经 (vx, vy) 到 (tx, ty) 的严格正交点列（避免原路折返毛刺）
    const isSameHorizontalSpan =
      sHorizontal && tHorizontal && Math.sign(vx - sourceCenter.x) !== Math.sign(vx - targetCenter.x);
    const isSameVerticalSpan =
      !sHorizontal && !tHorizontal && Math.sign(vy - sourceCenter.y) !== Math.sign(vy - targetCenter.y);
    const rawPts: Point[] = [];
    if (isSameHorizontalSpan && (Math.abs(vy - sourceCenter.y) > 0.5 || Math.abs(vy - targetCenter.y) > 0.5)) {
      const sExitY = sourceCenter.y + (vy >= sourceCenter.y ? sh : -sh);
      const tEntryY = targetCenter.y + (vy >= targetCenter.y ? th : -th);
      const sExitX = sourceCenter.x + clamp(k * 12, -sw + 10, sw - 10);
      const tEntryX = targetCenter.x + clamp(k * 12, -tw + 10, tw - 10);
      rawPts.push(
        { x: sExitX, y: sExitY },
        { x: sExitX, y: vy },
        { x: vx, y: vy },
        { x: tEntryX, y: vy },
        { x: tEntryX, y: tEntryY }
      );
    } else if (isSameVerticalSpan && (Math.abs(vx - sourceCenter.x) > 0.5 || Math.abs(vx - targetCenter.x) > 0.5)) {
      const sExitX = sourceCenter.x + (vx >= sourceCenter.x ? sw : -sw);
      const tEntryX = targetCenter.x + (vx >= targetCenter.x ? tw : -tw);
      const sExitY = sourceCenter.y + clamp(k * 10, -sh + 8, sh - 8);
      const tEntryY = targetCenter.y + clamp(k * 10, -th + 8, th - 8);
      rawPts.push(
        { x: sExitX, y: sExitY },
        { x: vx, y: sExitY },
        { x: vx, y: vy },
        { x: vx, y: tEntryY },
        { x: tEntryX, y: tEntryY }
      );
    } else {
      rawPts.push({ x: sx, y: sy });
      if (sHorizontal) {
        rawPts.push({ x: vx, y: sy }, { x: vx, y: vy });
      } else {
        rawPts.push({ x: sx, y: vy }, { x: vx, y: vy });
      }
      if (tHorizontal) {
        rawPts.push({ x: vx, y: ty }, { x: tx, y: ty });
      } else {
        rawPts.push({ x: tx, y: vy }, { x: tx, y: ty });
      }
    }

    // 清理重合与单调共线点，确保严格正交且保留用户指定的 viaPoint
    const dedup: Point[] = [];
    for (const pt of rawPts) {
      const prev = dedup[dedup.length - 1];
      if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.5) {
        dedup.push(pt);
      }
    }
    const clean: Point[] = [];
    for (const pt of dedup) {
      while (clean.length >= 2) {
        const p1 = clean[clean.length - 2]!;
        const p2 = clean[clean.length - 1]!;
        const isVia = Math.abs(p2.x - vx) < 0.5 && Math.abs(p2.y - vy) < 0.5;
        if (isVia) break;
        const sameX = Math.abs(p1.x - p2.x) < 0.5 && Math.abs(p2.x - pt.x) < 0.5;
        const sameY = Math.abs(p1.y - p2.y) < 0.5 && Math.abs(p2.y - pt.y) < 0.5;
        if (sameX || sameY) clean.pop();
        else break;
      }
      clean.push(pt);
    }

    const flat = new Float32Array(clean.length * 2);
    clean.forEach((p, i) => {
      flat[i * 2] = p.x;
      flat[i * 2 + 1] = p.y;
    });

    return {
      points: flat,
      trunkAxis: sHorizontal ? 'x' : 'y',
      baseTrunkCoord: sHorizontal ? (sx + tx) * 0.5 : (sy + ty) * 0.5,
      handlePos: { x: vx, y: vy },
      labelPos: { x: vx, y: vy },
    };
  }

  // 1. 水平主导（或强制 preferredAxis='x'）且水平间距足够：横 - 竖 - 横 (Z 型，可左右平移)
  if (
    (preferred === 'x' && Math.abs(dx) > 4) ||
    (preferred === 'auto' && Math.abs(dx) >= Math.abs(dy) && Math.abs(dx) > sw + tw + 16)
  ) {
    const dir = dx >= 0 ? 1 : -1;
    const sx = sourceCenter.x + dir * sw;
    const tx = targetCenter.x - dir * tw;
    const sy = sourceCenter.y + (sh > 8 ? clamp(k * 10, -sh + 8, sh - 8) : 0);
    const ty = targetCenter.y + (th > 8 ? clamp(k * 10, -th + 8, th - 8) : 0);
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

  // 2. 垂直主导（或强制 preferredAxis='y'）且垂直间距足够：竖 - 横 - 竖 (N 型，可上下平移)
  if ((preferred === 'y' && Math.abs(dy) > 4) || (preferred === 'auto' && Math.abs(dy) > sh + th + 16)) {
    const dir = dy >= 0 ? 1 : -1;
    const sy = sourceCenter.y + dir * sh;
    const ty = targetCenter.y - dir * th;
    const sx = sourceCenter.x + (sw > 10 ? clamp(k * 14, -sw + 10, sw - 10) : 0);
    const tx = targetCenter.x + (tw > 10 ? clamp(k * 14, -tw + 10, tw - 10) : 0);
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
  const sy = sourceCenter.y + (sh > 8 ? clamp(k * 10, -sh + 8, sh - 8) : 0);
  const ty = targetCenter.y + (th > 8 ? clamp(k * 10, -th + 8, th - 8) : 0);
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
