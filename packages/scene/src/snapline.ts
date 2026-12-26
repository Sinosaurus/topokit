import type { Point, Rect } from '@kaiyangjs/core';

export interface SnapGuide {
  kind: 'align-x' | 'align-y' | 'spacing-x' | 'spacing-y';
  pos: number;
  from: number;
  to: number;
}

export interface SnapSolveOptions {
  /** 容差（世界单位，通常 = 5 / zoom） */
  tolerance: number;
  snapToGrid?: boolean;
  gridSize?: number;
  /** 可选的所属分区硬边界钳位（最高优先级） */
  clampBounds?: Rect;
}

export interface SnapSolveResult {
  rect: Rect;
  delta: Point;
  guides: SnapGuide[];
}

/**
 * 阶段 4 §1.3.1：6 线特征对齐 + 等距三元分布吸附 + 网格吸附 + Zone 边界钳位求解器
 * 优先级：Zone 边界钳位 (clampBounds) > 6 线特征对齐 > 等距间距吸附 > 网格整数倍吸附
 */
export function solveSnap(movingRect: Rect, staticRects: readonly Rect[], opts: SnapSolveOptions): SnapSolveResult {
  const tol = opts.tolerance;
  let nextX = movingRect.x;
  let nextY = movingRect.y;
  const guides: SnapGuide[] = [];

  // 1. X 轴 3 线对齐（左、中、右）
  let bestDx = Infinity;
  let bestGuideX: SnapGuide | null = null;
  const mXs = [movingRect.x, movingRect.x + movingRect.width * 0.5, movingRect.x + movingRect.width];

  for (const s of staticRects) {
    const sXs = [s.x, s.x + s.width * 0.5, s.x + s.width];
    for (const mx of mXs) {
      for (const sx of sXs) {
        const diff = sx - mx;
        if (Math.abs(diff) <= tol && Math.abs(diff) < Math.abs(bestDx)) {
          bestDx = diff;
          bestGuideX = {
            kind: 'align-x',
            pos: sx,
            from: Math.min(movingRect.y, s.y),
            to: Math.max(movingRect.y + movingRect.height, s.y + s.height),
          };
        }
      }
    }
  }

  if (bestGuideX) {
    nextX += bestDx;
    guides.push(bestGuideX);
  } else {
    // 2. X 轴等距三元吸附（A — gap — B — gap — Moving）
    const sortedX = [...staticRects].sort((a, b) => a.x - b.x);
    for (let i = 0; i + 1 < sortedX.length; i++) {
      const a = sortedX[i]!;
      const b = sortedX[i + 1]!;
      const gapAB = b.x - (a.x + a.width);
      if (gapAB < 4) continue;
      const idealRightX = b.x + b.width + gapAB;
      const diff = idealRightX - movingRect.x;
      if (Math.abs(diff) <= tol) {
        nextX += diff;
        guides.push({
          kind: 'spacing-x',
          pos: movingRect.y + movingRect.height * 0.5,
          from: b.x + b.width,
          to: idealRightX,
        });
        break;
      }
    }
    if (guides.length === 0 && opts.snapToGrid && (opts.gridSize ?? 0) > 0) {
      const g = opts.gridSize!;
      nextX = Math.round(nextX / g) * g;
    }
  }

  // 3. Y 轴 3 线对齐（上、中、下）
  let bestDy = Infinity;
  let bestGuideY: SnapGuide | null = null;
  const mYs = [movingRect.y, movingRect.y + movingRect.height * 0.5, movingRect.y + movingRect.height];

  for (const s of staticRects) {
    const sYs = [s.y, s.y + s.height * 0.5, s.y + s.height];
    for (const my of mYs) {
      for (const sy of sYs) {
        const diff = sy - my;
        if (Math.abs(diff) <= tol && Math.abs(diff) < Math.abs(bestDy)) {
          bestDy = diff;
          bestGuideY = {
            kind: 'align-y',
            pos: sy,
            from: Math.min(nextX, s.x),
            to: Math.max(nextX + movingRect.width, s.x + s.width),
          };
        }
      }
    }
  }

  if (bestGuideY) {
    nextY += bestDy;
    guides.push(bestGuideY);
  } else {
    // 4. Y 轴等距三元吸附（A — gap — B — gap — Moving）
    let snappedSpacingY = false;
    const sortedY = [...staticRects].sort((a, b) => a.y - b.y);
    for (let i = 0; i + 1 < sortedY.length; i++) {
      const a = sortedY[i]!;
      const b = sortedY[i + 1]!;
      const gapAB = b.y - (a.y + a.height);
      if (gapAB < 4) continue;
      const idealBottomY = b.y + b.height + gapAB;
      const diff = idealBottomY - movingRect.y;
      if (Math.abs(diff) <= tol) {
        nextY += diff;
        guides.push({
          kind: 'spacing-y',
          pos: nextX + movingRect.width * 0.5,
          from: b.y + b.height,
          to: idealBottomY,
        });
        snappedSpacingY = true;
        break;
      }
    }
    if (!snappedSpacingY && opts.snapToGrid && (opts.gridSize ?? 0) > 0) {
      const g = opts.gridSize!;
      nextY = Math.round(nextY / g) * g;
    }
  }

  // 5. 最高优先级：Zone 边界硬钳位（确保吸附不会越出锁定分区边界）
  if (opts.clampBounds) {
    const cb = opts.clampBounds;
    const maxX = Math.max(cb.x, cb.x + cb.width - movingRect.width);
    const maxY = Math.max(cb.y, cb.y + cb.height - movingRect.height);
    nextX = Math.max(cb.x, Math.min(maxX, nextX));
    nextY = Math.max(cb.y, Math.min(maxY, nextY));
  }

  return {
    rect: { x: nextX, y: nextY, width: movingRect.width, height: movingRect.height },
    delta: { x: nextX - movingRect.x, y: nextY - movingRect.y },
    guides,
  };
}
