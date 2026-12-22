import type { ElementId, TopoEngineInstance } from '@nova-cbb/topo-core';
import type { EvaluatedEdgeVisual } from '@nova-cbb/topo-scene';
import type { PickSnapshotResult } from './scene-builder';

export interface CachedEdgeVisual {
  edgeEval: EvaluatedEdgeVisual;
  isPersistentFlow: boolean;
  effectiveEdgeAttrs: Record<string, unknown> | undefined;
}

export interface SnapshotEdgeCache {
  /** 4 floats per edge: [minX, minY, maxX, maxY] */
  bounds: Float32Array;
  theme: ReturnType<TopoEngineInstance['theme']['getCurrent']>;
  liveVer: number;
  evals: Map<ElementId, CachedEdgeVisual>;
}

const SNAPSHOT_EDGE_CACHE = new WeakMap<PickSnapshotResult, SnapshotEdgeCache>();

export function getOrCreateSnapshotEdgeCache(
  snapshot: PickSnapshotResult,
  theme: ReturnType<TopoEngineInstance['theme']['getCurrent']>,
  liveVer: number
): SnapshotEdgeCache {
  let cache = SNAPSHOT_EDGE_CACHE.get(snapshot);
  if (!cache) {
    const n = snapshot.edges.length;
    const bounds = new Float32Array(n * 4);
    for (let idx = 0; idx < n; idx++) {
      const pts = snapshot.edges[idx]!.points;
      let eMinX = Infinity;
      let eMinY = Infinity;
      let eMaxX = -Infinity;
      let eMaxY = -Infinity;
      for (let j = 0; j + 1 < pts.length; j += 2) {
        const px = pts[j]!;
        const py = pts[j + 1]!;
        if (px < eMinX) eMinX = px;
        if (py < eMinY) eMinY = py;
        if (px > eMaxX) eMaxX = px;
        if (py > eMaxY) eMaxY = py;
      }
      const off = idx * 4;
      bounds[off] = eMinX;
      bounds[off + 1] = eMinY;
      bounds[off + 2] = eMaxX;
      bounds[off + 3] = eMaxY;
    }
    cache = { bounds, theme, liveVer, evals: new Map() };
    SNAPSHOT_EDGE_CACHE.set(snapshot, cache);
  } else if (cache.theme !== theme || cache.liveVer !== liveVer) {
    cache.theme = theme;
    cache.liveVer = liveVer;
    cache.evals.clear();
  }
  return cache;
}

export interface BatchedC2dEdge {
  pts: Float32Array;
  curveKind: 0 | 1 | 2;
}

export function appendTriangleArrow(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  size: number
): void {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - ux * size + px * (size * 0.52), toY - uy * size + py * (size * 0.52));
  ctx.lineTo(toX - ux * size - px * (size * 0.52), toY - uy * size - py * (size * 0.52));
  ctx.closePath();
}
