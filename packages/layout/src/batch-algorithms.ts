// FF-02: @kaiyangjs/layout 对 @kaiyangjs/core 只允许 import type
import type { ElementId, LayoutAlgorithmName, Point, Vec2 } from '@kaiyangjs/core';
import { createMulberry32 } from './incremental-core';

export interface SimpleLayoutEdge {
  readonly id: ElementId;
  readonly source: ElementId;
  readonly target: ElementId;
}

export interface SimpleLayoutNode {
  readonly id: ElementId;
  readonly groupId?: ElementId | null;
}

export interface BatchLayoutOptions {
  algorithm?: LayoutAlgorithmName;
  direction?: 'TB' | 'LR';
  nodeGap?: number;
  rankGap?: number;
  origin?: Point;
  columns?: number;
  centerNodeId?: ElementId;
  respectHardPins?: boolean;
  /** 是否将 visible=false 或祖先分组隐藏的节点纳入布局计算（默认 false） */
  includeHidden?: boolean;
  /**
   * 预求值的节点分区归属映射（如 engine.zones.getProjection().nodeZone）：
   * 注入后可零耦合支持 expression 规则与自定义插件 zoneResolvers，同时严格遵守 FF-02。
   */
  nodeZones?: ReadonlyMap<ElementId, string | null> | Readonly<Record<ElementId, string | null>>;
}

/**
 * 根据节点数量与单元格横/纵步距自动计算网格列数，使整体宽高尽可能接近 1:1（正方形）。
 */
export function computeBalancedGridColumns(count: number, cellWidth: number, cellHeight: number): number {
  if (count <= 1) return 1;
  const cw = Math.max(1, cellWidth);
  const ch = Math.max(1, cellHeight);
  const ideal = Math.sqrt(count * (ch / cw));
  const lo = Math.max(1, Math.min(count, Math.floor(ideal)));
  const hi = Math.max(1, Math.min(count, Math.ceil(ideal)));
  if (lo === hi) return lo;

  const score = (c: number): number => {
    const r = Math.ceil(count / c);
    const w = c * cw;
    const h = r * ch;
    return Math.max(w / h, h / w);
  };
  const loRatio = score(lo);
  const hiRatio = score(hi);
  // 宽高比接近时略微偏向更宽的排布（贴合宽屏视口）
  return hiRatio <= loRatio + 1e-6 ? hi : lo;
}

/**
 * 确定性网格布局（同输入逐位一致 FF-08，支持硬锁定锚点保留 INV-LAYOUT-01）
 * - 未显式指定 `columns` 时，自动结合节点数与 `cellWidth / cellHeight` 计算使整体宽高近似的列数。
 */
export function runGridLayout(
  nodes: readonly SimpleLayoutNode[],
  opts?: {
    columns?: number;
    cellWidth?: number;
    cellHeight?: number;
    origin?: Point;
    hardPins?: ReadonlyMap<ElementId, Vec2>;
  }
): Record<ElementId, Vec2> {
  const sorted = [...nodes].sort((a, b) => {
    const ga = a.groupId ?? '';
    const gb = b.groupId ?? '';
    if (ga !== gb) return ga < gb ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const cw = opts?.cellWidth ?? 220;
  const ch = opts?.cellHeight ?? 130;
  const ox = opts?.origin?.x ?? 180;
  const oy = opts?.origin?.y ?? 140;
  const pins = opts?.hardPins;
  const unpinnedCount = pins ? sorted.reduce((acc, n) => acc + (pins.has(n.id) ? 0 : 1), 0) : sorted.length;
  const cols =
    opts?.columns !== undefined
      ? Math.max(1, Math.floor(opts.columns))
      : computeBalancedGridColumns(unpinnedCount, cw, ch);

  const out: Record<ElementId, Vec2> = {};
  let slot = 0;
  for (const n of sorted) {
    const pinned = pins?.get(n.id);
    if (pinned) {
      out[n.id] = [pinned[0], pinned[1]];
      continue;
    }
    const c = slot % cols;
    const r = Math.floor(slot / cols);
    out[n.id] = [ox + c * cw, oy + r * ch];
    slot += 1;
  }
  return out;
}

/**
 * Sugiyama 分层有向图布局（贪心去环 -> 最长路径分层 -> 4 轮重心法交叉最小化 -> 居中坐标分配）
 */
export function runLayeredLayout(
  nodes: readonly SimpleLayoutNode[],
  edges: readonly SimpleLayoutEdge[],
  opts?: {
    direction?: 'TB' | 'LR';
    nodeGap?: number;
    rankGap?: number;
    origin?: Point;
    hardPins?: ReadonlyMap<ElementId, Vec2>;
  }
): Record<ElementId, Vec2> {
  const out: Record<ElementId, Vec2> = {};
  if (nodes.length === 0) return out;

  const dir = opts?.direction ?? 'TB';
  const nodeGap = opts?.nodeGap ?? 220;
  const rankGap = opts?.rankGap ?? 150;
  const ox = opts?.origin?.x ?? 180;
  const oy = opts?.origin?.y ?? 130;
  const pins = opts?.hardPins;

  const sortedNodes = [...nodes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const idSet = new Set(sortedNodes.map((n) => n.id));
  const groupOf = new Map(sortedNodes.map((n) => [n.id, n.groupId ?? '']));

  // 1. Eades-Lin-Smyth 贪心源汇剥离去环（优先剥离源点与汇点，保持主干拓扑层级关系）
  const outAdj = new Map<ElementId, Set<ElementId>>();
  const inAdj = new Map<ElementId, Set<ElementId>>();
  const remOut = new Map<ElementId, Set<ElementId>>();
  const remIn = new Map<ElementId, Set<ElementId>>();
  for (const n of sortedNodes) {
    outAdj.set(n.id, new Set());
    inAdj.set(n.id, new Set());
    remOut.set(n.id, new Set());
    remIn.set(n.id, new Set());
  }
  for (const e of edges) {
    if (!idSet.has(e.source) || !idSet.has(e.target) || e.source === e.target) continue;
    remOut.get(e.source)!.add(e.target);
    remIn.get(e.target)!.add(e.source);
  }

  const remaining = new Set(sortedNodes.map((n) => n.id));
  const leftSeq: ElementId[] = [];
  const rightSeq: ElementId[] = [];
  const peelNode = (u: ElementId) => {
    remaining.delete(u);
    for (const v of remOut.get(u) ?? []) remIn.get(v)?.delete(u);
    for (const p of remIn.get(u) ?? []) remOut.get(p)?.delete(u);
  };

  while (remaining.size > 0) {
    let peeled = true;
    while (peeled) {
      peeled = false;
      for (const id of Array.from(remaining)) {
        if ((remOut.get(id)?.size ?? 0) === 0) {
          rightSeq.push(id);
          peelNode(id);
          peeled = true;
        }
      }
      for (const id of Array.from(remaining)) {
        if ((remIn.get(id)?.size ?? 0) === 0) {
          leftSeq.push(id);
          peelNode(id);
          peeled = true;
        }
      }
    }
    if (remaining.size > 0) {
      let bestId: ElementId | null = null;
      let bestDelta = -Infinity;
      for (const id of remaining) {
        const delta = (remOut.get(id)?.size ?? 0) - (remIn.get(id)?.size ?? 0);
        if (delta > bestDelta || (delta === bestDelta && bestId !== null && id < bestId)) {
          bestDelta = delta;
          bestId = id;
        }
      }
      if (bestId !== null) {
        leftSeq.push(bestId);
        peelNode(bestId);
      }
    }
  }

  rightSeq.reverse();
  const orderRank = new Map<ElementId, number>();
  [...leftSeq, ...rightSeq].forEach((id, idx) => orderRank.set(id, idx));

  for (const e of edges) {
    if (!idSet.has(e.source) || !idSet.has(e.target) || e.source === e.target) continue;
    const rs = orderRank.get(e.source) ?? 0;
    const rt = orderRank.get(e.target) ?? 0;
    const u = rs <= rt ? e.source : e.target;
    const v = rs <= rt ? e.target : e.source;
    outAdj.get(u)!.add(v);
    inAdj.get(v)!.add(u);
  }

  // 2. Kahn 拓扑分层（最长路径 rank）
  const inDeg = new Map<ElementId, number>();
  const rank = new Map<ElementId, number>();
  const queue: ElementId[] = [];
  for (const n of sortedNodes) {
    const d = inAdj.get(n.id)!.size;
    inDeg.set(n.id, d);
    rank.set(n.id, 0);
    if (d === 0) queue.push(n.id);
  }
  let qHead = 0;
  while (qHead < queue.length) {
    const u = queue[qHead++]!;
    const ru = rank.get(u) ?? 0;
    for (const v of outAdj.get(u)!) {
      if (ru + 1 > (rank.get(v) ?? 0)) rank.set(v, ru + 1);
      const nextDeg = (inDeg.get(v) ?? 1) - 1;
      inDeg.set(v, nextDeg);
      if (nextDeg === 0) queue.push(v);
    }
  }

  let maxRank = 0;
  for (const r of rank.values()) if (r > maxRank) maxRank = r;
  const layers: ElementId[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const n of sortedNodes) {
    layers[rank.get(n.id) ?? 0]!.push(n.id);
  }

  // 3. 4 轮重心法交叉最小化（同分组节点优先聚拢）
  const posInLayer = new Map<ElementId, number>();
  const refreshPos = () => {
    for (const layer of layers) {
      layer.forEach((id, idx) => posInLayer.set(id, idx));
    }
  };
  refreshPos();

  for (let sweep = 0; sweep < 4; sweep++) {
    if (sweep % 2 === 0) {
      for (let r = 1; r <= maxRank; r++) {
        const layer = layers[r]!;
        const bary = new Map<ElementId, number>();
        for (const id of layer) {
          const parents = Array.from(inAdj.get(id) ?? []);
          if (parents.length === 0) {
            bary.set(id, posInLayer.get(id) ?? 0);
          } else {
            const sum = parents.reduce((acc, p) => acc + (posInLayer.get(p) ?? 0), 0);
            bary.set(id, sum / parents.length);
          }
        }
        layer.sort((a, b) => {
          const ba = bary.get(a) ?? 0;
          const bb = bary.get(b) ?? 0;
          if (Math.abs(ba - bb) > 1e-4) return ba - bb;
          const ga = groupOf.get(a) ?? '';
          const gb = groupOf.get(b) ?? '';
          if (ga !== gb) return ga < gb ? -1 : 1;
          return a < b ? -1 : 1;
        });
        refreshPos();
      }
    } else {
      for (let r = maxRank - 1; r >= 0; r--) {
        const layer = layers[r]!;
        const bary = new Map<ElementId, number>();
        for (const id of layer) {
          const children = Array.from(outAdj.get(id) ?? []);
          if (children.length === 0) {
            bary.set(id, posInLayer.get(id) ?? 0);
          } else {
            const sum = children.reduce((acc, c) => acc + (posInLayer.get(c) ?? 0), 0);
            bary.set(id, sum / children.length);
          }
        }
        layer.sort((a, b) => {
          const ba = bary.get(a) ?? 0;
          const bb = bary.get(b) ?? 0;
          if (Math.abs(ba - bb) > 1e-4) return ba - bb;
          const ga = groupOf.get(a) ?? '';
          const gb = groupOf.get(b) ?? '';
          if (ga !== gb) return ga < gb ? -1 : 1;
          return a < b ? -1 : 1;
        });
        refreshPos();
      }
    }
  }

  // 4. 居中坐标分配
  const maxLayerWidth = Math.max(1, ...layers.map((l) => l.length));
  const totalBreadth = (maxLayerWidth - 1) * nodeGap;

  for (let r = 0; r <= maxRank; r++) {
    const layer = layers[r]!;
    const layerBreadth = (layer.length - 1) * nodeGap;
    const startOffset = (totalBreadth - layerBreadth) * 0.5;
    layer.forEach((id, idx) => {
      const pinned = pins?.get(id);
      if (pinned) {
        out[id] = [pinned[0], pinned[1]];
        return;
      }
      if (dir === 'TB') {
        out[id] = [ox + startOffset + idx * nodeGap, oy + r * rankGap];
      } else {
        out[id] = [ox + r * (rankGap + 50), oy + startOffset + idx * (nodeGap * 0.65)];
      }
    });
  }
  return out;
}

/**
 * 同心圆 / 辐射度中心性布局（自动选最高度中心节点并按 BFS 跳数分层排布）
 */
export function runRadialLayout(
  nodes: readonly SimpleLayoutNode[],
  edges: readonly SimpleLayoutEdge[],
  opts?: {
    centerNodeId?: ElementId;
    ringGap?: number;
    center?: Point;
    hardPins?: ReadonlyMap<ElementId, Vec2>;
  }
): Record<ElementId, Vec2> {
  const out: Record<ElementId, Vec2> = {};
  if (nodes.length === 0) return out;

  const sortedNodes = [...nodes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const idSet = new Set(sortedNodes.map((n) => n.id));
  const adj = new Map<ElementId, ElementId[]>();
  for (const n of sortedNodes) adj.set(n.id, []);
  for (const e of edges) {
    if (!idSet.has(e.source) || !idSet.has(e.target) || e.source === e.target) continue;
    adj.get(e.source)!.push(e.target);
    adj.get(e.target)!.push(e.source);
  }

  let rootId = opts?.centerNodeId && idSet.has(opts.centerNodeId) ? opts.centerNodeId : sortedNodes[0]!.id;
  if (!opts?.centerNodeId) {
    let bestDeg = -1;
    for (const n of sortedNodes) {
      const deg = adj.get(n.id)!.length;
      if (deg > bestDeg) {
        bestDeg = deg;
        rootId = n.id;
      }
    }
  }

  const dist = new Map<ElementId, number>();
  dist.set(rootId, 0);
  const q: ElementId[] = [rootId];
  let maxDist = 0;
  let head = 0;
  while (head < q.length) {
    const u = q[head++]!;
    const du = dist.get(u)!;
    const nbrs = [...(adj.get(u) ?? [])].sort();
    for (const v of nbrs) {
      if (!dist.has(v)) {
        dist.set(v, du + 1);
        if (du + 1 > maxDist) maxDist = du + 1;
        q.push(v);
      }
    }
  }

  // 非连通分量放入外圈
  const disconnectedRing = maxDist + 1;
  const shells = new Map<number, ElementId[]>();
  for (const n of sortedNodes) {
    const s = dist.get(n.id) ?? disconnectedRing;
    let list = shells.get(s);
    if (!list) {
      list = [];
      shells.set(s, list);
    }
    list.push(n.id);
  }

  const cx = opts?.center?.x ?? 520;
  const cy = opts?.center?.y ?? 360;
  const ringGap = opts?.ringGap ?? 210;
  const pins = opts?.hardPins;

  for (const [shellIdx, list] of Array.from(shells.entries()).sort((a, b) => a[0] - b[0])) {
    if (shellIdx === 0) {
      const id = list[0]!;
      const pinned = pins?.get(id);
      out[id] = pinned ? [pinned[0], pinned[1]] : [cx, cy];
      continue;
    }
    // 动态放大圆周防止多节点挤叠
    const minRadiusForArc = (list.length * 190) / (2 * Math.PI);
    const radius = Math.max(shellIdx * ringGap, minRadiusForArc);
    list.forEach((id, idx) => {
      const pinned = pins?.get(id);
      if (pinned) {
        out[id] = [pinned[0], pinned[1]];
        return;
      }
      const angle = -Math.PI * 0.5 + (2 * Math.PI * idx) / list.length;
      out[id] = [
        Math.round((cx + Math.cos(angle) * radius) * 100) / 100,
        Math.round((cy + Math.sin(angle) * radius) * 100) / 100,
      ];
    });
  }
  return out;
}

/**
 * 纯环形布局（环网/全互联拓扑经典视图，按分组聚拢后沿单圆均匀排布）
 */
export function runCircularLayout(
  nodes: readonly SimpleLayoutNode[],
  opts?: {
    center?: Point;
    radius?: number;
    hardPins?: ReadonlyMap<ElementId, Vec2>;
  }
): Record<ElementId, Vec2> {
  const out: Record<ElementId, Vec2> = {};
  if (nodes.length === 0) return out;
  const sorted = [...nodes].sort((a, b) => {
    const ga = a.groupId ?? '';
    const gb = b.groupId ?? '';
    if (ga !== gb) return ga < gb ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const cx = opts?.center?.x ?? 520;
  const cy = opts?.center?.y ?? 360;
  const minR = (sorted.length * 195) / (2 * Math.PI);
  const r = Math.max(opts?.radius ?? 240, minR);
  const pins = opts?.hardPins;

  sorted.forEach((n, idx) => {
    const pinned = pins?.get(n.id);
    if (pinned) {
      out[n.id] = [pinned[0], pinned[1]];
      return;
    }
    const angle = -Math.PI * 0.5 + (2 * Math.PI * idx) / sorted.length;
    out[n.id] = [
      Math.round((cx + Math.cos(angle) * r) * 100) / 100,
      Math.round((cy + Math.sin(angle) * r) * 100) / 100,
    ];
  });
  return out;
}

/**
 * 同心圆度数分层布局（高度数核心设备居中心，中/低度数接入设备逐层外扩）
 */
export function runConcentricLayout(
  nodes: readonly SimpleLayoutNode[],
  edges: readonly SimpleLayoutEdge[],
  opts?: {
    center?: Point;
    ringGap?: number;
    hardPins?: ReadonlyMap<ElementId, Vec2>;
  }
): Record<ElementId, Vec2> {
  const out: Record<ElementId, Vec2> = {};
  if (nodes.length === 0) return out;

  const deg = new Map<ElementId, number>();
  for (const n of nodes) deg.set(n.id, 0);
  for (const e of edges) {
    if (deg.has(e.source) && deg.has(e.target)) {
      deg.set(e.source, (deg.get(e.source) ?? 0) + 1);
      deg.set(e.target, (deg.get(e.target) ?? 0) + 1);
    }
  }

  const sorted = [...nodes].sort((a, b) => {
    const da = deg.get(a.id) ?? 0;
    const db = deg.get(b.id) ?? 0;
    if (da !== db) return db - da;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const rings: ElementId[][] = [];
  let idx = 0;
  let ringIdx = 0;
  while (idx < sorted.length) {
    const cap = ringIdx === 0 ? 1 : ringIdx * 6;
    rings.push(sorted.slice(idx, idx + cap).map((n) => n.id));
    idx += cap;
    ringIdx += 1;
  }

  const cx = opts?.center?.x ?? 520;
  const cy = opts?.center?.y ?? 360;
  const ringGap = opts?.ringGap ?? 200;
  const pins = opts?.hardPins;

  rings.forEach((ring, rIdx) => {
    if (rIdx === 0 && ring.length === 1) {
      const id = ring[0]!;
      const pinned = pins?.get(id);
      out[id] = pinned ? [pinned[0], pinned[1]] : [cx, cy];
      return;
    }
    const radius = Math.max(rIdx * ringGap, (ring.length * 190) / (2 * Math.PI));
    ring.forEach((id, posIdx) => {
      const pinned = pins?.get(id);
      if (pinned) {
        out[id] = [pinned[0], pinned[1]];
        return;
      }
      const angle = -Math.PI * 0.5 + (2 * Math.PI * posIdx) / ring.length;
      out[id] = [
        Math.round((cx + Math.cos(angle) * radius) * 100) / 100,
        Math.round((cy + Math.sin(angle) * radius) * 100) / 100,
      ];
    });
  });
  return out;
}

/**
 * 确定性 Fruchterman-Reingold 力导向布局（固定 PRNG 种子满足 FF-08，含斥力 + 弹簧引力 + 防重叠）
 */
export function runForceLayout(
  nodes: readonly SimpleLayoutNode[],
  edges: readonly SimpleLayoutEdge[],
  opts?: {
    center?: Point;
    seed?: number;
    iterations?: number;
    hardPins?: ReadonlyMap<ElementId, Vec2>;
  }
): Record<ElementId, Vec2> {
  const out: Record<ElementId, Vec2> = {};
  if (nodes.length === 0) return out;

  const sorted = [...nodes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const n = sorted.length;
  const idToIdx = new Map<ElementId, number>();
  sorted.forEach((node, i) => idToIdx.set(node.id, i));

  const cx = opts?.center?.x ?? 520;
  const cy = opts?.center?.y ?? 360;
  const rand = createMulberry32(opts?.seed ?? 42);
  const pins = opts?.hardPins;

  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const pinnedMask = new Uint8Array(n);

  const initR = Math.max(180, Math.sqrt(n) * 120);
  for (let i = 0; i < n; i++) {
    const id = sorted[i]!.id;
    const pinned = pins?.get(id);
    if (pinned) {
      px[i] = pinned[0];
      py[i] = pinned[1];
      pinnedMask[i] = 1;
    } else {
      const a = (2 * Math.PI * i) / n + (rand() - 0.5) * 0.25;
      const r = initR * (0.45 + rand() * 0.55);
      px[i] = cx + Math.cos(a) * r;
      py[i] = cy + Math.sin(a) * r;
    }
  }

  const edgePairs: Array<[number, number]> = [];
  for (const e of edges) {
    const u = idToIdx.get(e.source);
    const v = idToIdx.get(e.target);
    if (u !== undefined && v !== undefined && u !== v) edgePairs.push([u, v]);
  }

  const k = 220;
  const iters = opts?.iterations ?? 80;
  const dispX = new Float64Array(n);
  const dispY = new Float64Array(n);

  for (let iter = 0; iter < iters; iter++) {
    dispX.fill(0);
    dispY.fill(0);
    const temp = (1 - iter / iters) * 90 + 4;

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = px[i]! - px[j]!;
        let dy = py[i]! - py[j]!;
        let dist = Math.hypot(dx, dy);
        if (dist < 1) {
          dx = 0.5;
          dy = 0.5;
          dist = 1;
        }
        const rep = (k * k) / dist;
        const fx = (dx / dist) * rep;
        const fy = (dy / dist) * rep;
        dispX[i] = dispX[i]! + fx;
        dispY[i] = dispY[i]! + fy;
        dispX[j] = dispX[j]! - fx;
        dispY[j] = dispY[j]! - fy;
      }
    }

    for (const [u, v] of edgePairs) {
      const dx = px[u]! - px[v]!;
      const dy = py[u]! - py[v]!;
      const dist = Math.hypot(dx, dy) || 1;
      const att = (dist * dist) / k;
      const fx = (dx / dist) * att * 0.65;
      const fy = (dy / dist) * att * 0.65;
      dispX[u] = dispX[u]! - fx;
      dispY[u] = dispY[u]! - fy;
      dispX[v] = dispX[v]! + fx;
      dispY[v] = dispY[v]! + fy;
    }

    for (let i = 0; i < n; i++) {
      if (pinnedMask[i] === 1) continue;
      dispX[i] = dispX[i]! + (cx - px[i]!) * 0.08;
      dispY[i] = dispY[i]! + (cy - py[i]!) * 0.08;
      const d = Math.hypot(dispX[i]!, dispY[i]!) || 1;
      const step = Math.min(d, temp);
      px[i] = px[i]! + (dispX[i]! / d) * step;
      py[i] = py[i]! + (dispY[i]! / d) * step;
    }
  }

  const reqDx = 192;
  const reqDy = 92;
  for (let pass = 0; pass < 16; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = px[i]! - px[j]!;
        const dy = py[i]! - py[j]!;
        const penX = reqDx - Math.abs(dx);
        const penY = reqDy - Math.abs(dy);
        if (penX <= 0 || penY <= 0) continue;
        moved = true;
        if (penX < penY) {
          const dir = dx >= 0 ? 1 : -1;
          if (pinnedMask[i] === 0) px[i] = px[i]! + dir * penX * 0.5;
          if (pinnedMask[j] === 0) px[j] = px[j]! - dir * penX * 0.5;
        } else {
          const dir = dy >= 0 ? 1 : -1;
          if (pinnedMask[i] === 0) py[i] = py[i]! + dir * penY * 0.5;
          if (pinnedMask[j] === 0) py[j] = py[j]! - dir * penY * 0.5;
        }
      }
    }
    if (!moved) break;
  }

  for (let i = 0; i < n; i++) {
    out[sorted[i]!.id] = [Math.round(px[i]! * 100) / 100, Math.round(py[i]! * 100) / 100];
  }
  return out;
}
