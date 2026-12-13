export interface FixedNodeBoxInput {
  id: string;
  cx: number;
  cy: number;
  width: number;
  height: number;
  order?: number;
}

export interface FixedNodeDispersion {
  offsetX: number;
  offsetY: number;
  screenShift: number;
}

export interface ScreenSpaceSeparationOptions {
  fixedScale: number;
  gapScreen?: number;
  maxIterations?: number;
}

/**
 * 屏幕空间固定尺寸节点防重叠松弛求解器（纯数学、无 DOM、确定性）。
 * 沿原始拓扑相对方向将缩小后发生重叠的固定大小卡片推开，并保持每组连通簇质心不变。
 */
export function resolveScreenSpaceSeparation(
  items: readonly FixedNodeBoxInput[],
  options: ScreenSpaceSeparationOptions
): Map<string, FixedNodeDispersion> {
  const result = new Map<string, FixedNodeDispersion>();
  const n = items.length;
  const fixedScale = options.fixedScale;
  if (n <= 1 || fixedScale <= 1.001) return result;

  const gap = options.gapScreen ?? 28;
  const maxIter = options.maxIterations ?? 36;
  const inv = 1 / fixedScale;
  const st = items.map((it, i) => ({
    id: it.id,
    ax: it.cx * inv,
    ay: it.cy * inv,
    x: it.cx * inv,
    y: it.cy * inv,
    hw: (it.width + gap) * 0.5,
    hh: (it.height + gap) * 0.5,
    ord: it.order ?? i,
  }));

  for (let iter = 0; iter < maxIter; iter++) {
    let maxOv = 0;
    for (let i = 0; i < n; i++) {
      const a = st[i]!;
      for (let j = i + 1; j < n; j++) {
        const b = st[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minW = a.hw + b.hw;
        const minH = a.hh + b.hh;
        const ox = minW - Math.abs(dx);
        const oy = minH - Math.abs(dy);
        if (ox <= 0.25 || oy <= 0.25) continue;
        const ov = Math.min(ox, oy);
        if (ov > maxOv) maxOv = ov;

        const adx = b.ax - a.ax;
        const ady = b.ay - a.ay;
        const horiz =
          (Math.abs(adx) < 0.01 && Math.abs(ady) < 0.01) ||
          Math.abs(adx) >= Math.abs(ady) * 1.15 ||
          (Math.abs(ady) < Math.abs(adx) * 1.15 && ox / minW <= oy / minH);

        if (horiz) {
          const dir = (adx !== 0 ? Math.sign(adx) : b.ord >= a.ord ? 1 : -1) || 1;
          const need = minW - dir * dx;
          if (need > 0.25) {
            const step = need * 0.52;
            a.x -= dir * step;
            b.x += dir * step;
          }
        } else {
          const dir = (ady !== 0 ? Math.sign(ady) : b.ord >= a.ord ? 1 : -1) || 1;
          const need = minH - dir * dy;
          if (need > 0.25) {
            const step = need * 0.52;
            a.y -= dir * step;
            b.y += dir * step;
          }
        }
      }
    }
    if (maxOv < 0.5) break;
  }

  for (const s of st) {
    const sx = s.x - s.ax;
    const sy = s.y - s.ay;
    const shift = Math.hypot(sx, sy);
    if (shift > 0.25) {
      result.set(s.id, { offsetX: sx * fixedScale, offsetY: sy * fixedScale, screenShift: shift });
    }
  }
  return result;
}
