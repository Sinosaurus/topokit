import type {
  BendPoint,
  EdgeRecord,
  EdgeRouteOverride,
  ElementId,
  ParallelEdgeSlot,
  Point,
} from '@nova-cbb/topo-core';

export interface RoutedParallelEdge extends ParallelEdgeSlot {
  /** 二次贝塞尔控制点世界坐标（已做 2x 弓高校准） */
  controlPoint: Point;
  /** 曲线 t=0.5 处真实顶点世界坐标 */
  apexPoint: Point;
  /** 交错分配后的标签参数 t */
  labelT: number;
  /** 自环参数（当 source === target 时生成水滴三次贝塞尔控制点） */
  selfLoop?: { angle: number; radius: number; cp1: Point; cp2: Point };
}

const STAGGER_TS = [0.5, 0.34, 0.66] as const;

/**
 * 阶段 3 §3.1：
 * - 无序端点对对称曲率分配 + 2x 二次贝塞尔中点校准
 * - 超限折叠成束（maxParallelEdges）
 * - 标签三列交错 + 短弦长弓高自适应扩容（d' = max(d, labelHeight + 6)）
 * - 自环边（source === target）水滴三次贝塞尔参数生成
 */
export function routeParallelEdges(
  edges: readonly EdgeRecord[],
  positions: Readonly<Record<ElementId, [number, number]>>,
  overrides: Readonly<Record<ElementId, EdgeRouteOverride>>,
  opts: { parallelGap: number; maxParallelEdges: number; labelWidth?: number; labelHeight?: number }
): RoutedParallelEdge[] {
  const pairGroups = new Map<string, EdgeRecord[]>();
  const selfLoops = new Map<ElementId, EdgeRecord[]>();

  for (const e of edges) {
    const ov = overrides[e.id];
    if (ov && (ov.mode === 'manual-curve' || ov.mode === 'manual-bends')) continue;
    if (!positions[e.source] || !positions[e.target]) continue;

    if (e.source === e.target) {
      let loops = selfLoops.get(e.source);
      if (!loops) {
        loops = [];
        selfLoops.set(e.source, loops);
      }
      loops.push(e);
      continue;
    }

    const pairKey = e.source < e.target ? `${e.source}|${e.target}` : `${e.target}|${e.source}`;
    let list = pairGroups.get(pairKey);
    if (!list) {
      list = [];
      pairGroups.set(pairKey, list);
    }
    list.push(e);
  }

  const results: RoutedParallelEdge[] = [];

  // 1. 普通双端点平行边
  for (const [pairKey, list] of pairGroups) {
    list.sort((a, b) => a.id.localeCompare(b.id));
    const total = list.length;
    const exceedLimit = total > opts.maxParallelEdges;
    const expandedCount = exceedLimit ? Math.max(1, opts.maxParallelEdges - 1) : total;

    const first = list[0]!;
    const canonSId = first.source < first.target ? first.source : first.target;
    const canonTId = first.source < first.target ? first.target : first.source;
    const sPos = positions[canonSId]!;
    const tPos = positions[canonTId]!;

    const dx = tPos[0] - sPos[0];
    const dy = tPos[1] - sPos[1];
    const len = Math.hypot(dx, dy);
    const nx = len > 1e-6 ? -dy / len : 0;
    const ny = len > 1e-6 ? dx / len : 1;
    const midX = (sPos[0] + tPos[0]) * 0.5;
    const midY = (sPos[1] + tPos[1]) * 0.5;

    const slotTotal = exceedLimit ? expandedCount + 1 : expandedCount;
    const hasLabels = list.some(e => Boolean(e.label));
    const labelW = opts.labelWidth ?? 0;
    const labelH = opts.labelHeight ?? 0;
    // 短弦长不足以沿弦错开标签时，自适应放大法向间距
    const effectiveGap =
      slotTotal >= 2 && hasLabels && labelW > 0 && len < 2.2 * labelW
        ? Math.max(opts.parallelGap, labelH + 6)
        : opts.parallelGap;

    for (let i = 0; i < total; i++) {
      const e = list[i]!;
      const isBundled = exceedLimit && i >= expandedCount;
      const slotIdx = isBundled ? expandedCount : i;

      const apexOffset = (slotIdx - (slotTotal - 1) / 2) * effectiveGap;
      const apexPoint: Point = {
        x: midX + apexOffset * nx,
        y: midY + apexOffset * ny,
      };
      const controlPoint: Point = {
        x: midX + 2 * apexOffset * nx,
        y: midY + 2 * apexOffset * ny,
      };

      const sign = e.source <= e.target ? 1 : -1;
      const curvature = len > 1e-6 ? (sign * 2 * apexOffset) / len : 0;
      const manualLabelT = overrides[e.id]?.labelPosition?.t;
      const labelT =
        manualLabelT ?? (slotTotal >= 2 ? STAGGER_TS[slotIdx % STAGGER_TS.length]! : 0.5);

      results.push({
        pairKey,
        edgeId: e.id,
        index: slotIdx,
        count: total,
        curvature,
        bundled: isBundled,
        controlPoint,
        apexPoint,
        labelT,
      });
    }
  }

  // 2. 自环边（source === target）：水滴三次贝塞尔环
  for (const [nodeId, loops] of selfLoops) {
    loops.sort((a, b) => a.id.localeCompare(b.id));
    const center = positions[nodeId]!;
    const pairKey = `${nodeId}|${nodeId}`;

    for (let i = 0; i < loops.length; i++) {
      const e = loops[i]!;
      const ovLoop = overrides[e.id]?.loop;
      const angle = ovLoop?.angle ?? -Math.PI / 4 + i * (Math.PI / 5);
      const radius = ovLoop?.radius ?? 36 + i * 18;
      const spread = 0.42;

      const cp1: Point = {
        x: center[0] + Math.cos(angle - spread) * radius * 1.35,
        y: center[1] + Math.sin(angle - spread) * radius * 1.35,
      };
      const cp2: Point = {
        x: center[0] + Math.cos(angle + spread) * radius * 1.35,
        y: center[1] + Math.sin(angle + spread) * radius * 1.35,
      };
      const apexPoint: Point = {
        x: center[0] + Math.cos(angle) * radius,
        y: center[1] + Math.sin(angle) * radius,
      };

      results.push({
        pairKey,
        edgeId: e.id,
        index: i,
        count: loops.length,
        curvature: 1,
        bundled: i >= opts.maxParallelEdges,
        controlPoint: apexPoint,
        apexPoint,
        labelT: 0.5,
        selfLoop: { angle, radius, cp1, cp2 },
      });
    }
  }

  return results;
}

export function resolveBendWorldPoint(
  source: Point,
  target: Point,
  bend: BendPoint
): { pt: Point; degenerated: boolean } {
  if (bend.absolute) {
    return { pt: { x: bend.absolute.x, y: bend.absolute.y }, degenerated: false };
  }

  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const len = Math.hypot(dx, dy);

  if (len < 1e-3) {
    return {
      pt: { x: source.x, y: source.y - Math.abs(bend.n || 30) },
      degenerated: true,
    };
  }

  const nx = -dy / len;
  const ny = dx / len;
  return {
    pt: {
      x: source.x + bend.t * dx + bend.n * nx,
      y: source.y + bend.t * dy + bend.n * ny,
    },
    degenerated: false,
  };
}

export function worldToBendRelative(source: Point, target: Point, worldPt: Point): { t: number; n: number } {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return { t: 0.5, n: 0 };
  const len = Math.sqrt(lenSq);
  const px = worldPt.x - source.x;
  const py = worldPt.y - source.y;
  const t = Math.max(-0.5, Math.min(1.5, (px * dx + py * dy) / lenSq));
  const n = (px * -dy + py * dx) / len;
  return { t, n };
}
