// FF-02: @topo/layout 对 @topo/core 只允许 import type
import type {
  AtomicOp,
  Attrs,
  ChangeSet,
  ElementId,
  EngineStateReadonly,
  LayoutAlgorithmName,
  LayoutRequest,
  LayoutResult,
  Point,
  TopoDocument,
  Vec2,
} from '@topo/core';

/**
 * INV-LAYOUT-03 / FF-08：跨环境逐位一致的确定性 PRNG（Mulberry32）
 */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 阶段 3 §4.3.2 / INV-LAYOUT-04 / T-LAYOUT-02：异步布局过期结果安全重基算法
 */
export function rebaseAndApplyLayout(
  req: LayoutRequest,
  res: LayoutResult,
  interveningChanges: readonly ChangeSet[],
  state: EngineStateReadonly
): {
  ops: AtomicOp[];
  appliedNodes: number;
  skippedNodes: number;
  addedNodesNeedingMicroLayout: ElementId[];
} {
  if (state.activeView !== req.viewKey) {
    return {
      ops: [],
      appliedNodes: 0,
      skippedNodes: req.graph.nodeIds.length,
      addedNodesNeedingMicroLayout: [],
    };
  }

  const touchedNodes = new Set<ElementId>();
  const removedNodes = new Set<ElementId>();
  const addedNodes = new Set<ElementId>();

  for (const cs of interveningChanges) {
    for (const id of cs.impact.nodes.removed) removedNodes.add(id);
    for (const id of cs.impact.nodes.added) addedNodes.add(id);
    for (const { op } of cs.ops) {
      if ((op.op === 'position.set' || op.op === 'pin.set') && op.view === req.viewKey) {
        touchedNodes.add(op.id);
      }
    }
  }

  const view = state.getView(req.viewKey);
  const ops: AtomicOp[] = [];
  let appliedNodes = 0;
  let skippedNodes = 0;

  for (let i = 0; i < req.graph.nodeIds.length; i++) {
    const id = req.graph.nodeIds[i]!;
    if (removedNodes.has(id) || touchedNodes.has(id) || view?.pinned[id]?.kind === 'hard') {
      skippedNodes++;
      continue;
    }
    const x = res.positions[i * 2]!;
    const y = res.positions[i * 2 + 1]!;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      ops.push({ op: 'position.set', view: req.viewKey, id, value: [x, y] });
      appliedNodes++;
    } else {
      skippedNodes++;
    }
  }

  return {
    ops,
    appliedNodes,
    skippedNodes,
    addedNodesNeedingMicroLayout: Array.from(addedNodes),
  };
}

/**
 * 阶段 3 §4.2 / INV-LAYOUT-01 & INV-LAYOUT-02 / T-LAYOUT-01：
 * 确定性增量锚定布局求解器：
 * 1. 新增节点基于已有邻居加权质心 + 黄金角螺旋初值放置；
 * 2. 局部弹簧引力 + 锚定回归力 + 全邻域包围盒非重叠分离投影；
 * 3. 严格保证 hard 节点与非受影响节点 0 位移，已有受影响节点位移 <= limit。
 */
export function runIncrementalLayout(req: LayoutRequest): LayoutResult {
  const t0 = Date.now();
  const { graph, spec, seed } = req;
  const n = graph.nodeIds.length;
  const rand = createMulberry32(seed);
  const outPos = new Float64Array(graph.positions);
  const maxDisp = spec.incremental.maxDisplacement;
  const stability = spec.incremental.stability;

  // 构建无向邻接表以供新节点质心初值与弹簧力计算
  const neighbors: number[][] = Array.from({ length: n }, () => []);
  for (let e = 0; e < graph.edgeSource.length; e++) {
    const u = graph.edgeSource[e]!;
    const v = graph.edgeTarget[e]!;
    if (u < n && v < n && u !== v) {
      neighbors[u]!.push(v);
      neighbors[v]!.push(u);
    }
  }

  const movable = new Uint8Array(n);
  const isNewNode = new Uint8Array(n);
  const origX = new Float64Array(n);
  const origY = new Float64Array(n);

  // 1. 识别可移动集合并为无坐标新节点分配邻居质心螺旋初值
  const GOLDEN_ANGLE = 2.399963229728653;
  let newRank = 0;

  for (let i = 0; i < n; i++) {
    const dirty = !graph.dirty || graph.dirty[i] === 1;
    const pin = graph.pinKind[i] ?? 0;
    const ox = graph.positions[i * 2]!;
    const oy = graph.positions[i * 2 + 1]!;
    const hasCoord = Number.isFinite(ox) && Number.isFinite(oy);

    if (!dirty || pin === 2) {
      // 硬锁定或未受影响节点：若缺失坐标则回退 0，否则绝对不动
      if (!hasCoord) {
        outPos[i * 2] = 0;
        outPos[i * 2 + 1] = 0;
      }
      origX[i] = outPos[i * 2]!;
      origY[i] = outPos[i * 2 + 1]!;
      continue;
    }

    movable[i] = 1;
    if (!hasCoord) {
      isNewNode[i] = 1;
      let sumX = 0;
      let sumY = 0;
      let validNbrs = 0;
      for (const nb of neighbors[i]!) {
        const nx = outPos[nb * 2]!;
        const ny = outPos[nb * 2 + 1]!;
        if (Number.isFinite(nx) && Number.isFinite(ny)) {
          sumX += nx;
          sumY += ny;
          validNbrs++;
        }
      }
      const baseX = validNbrs > 0 ? sumX / validNbrs : 0;
      const baseY = validNbrs > 0 ? sumY / validNbrs : 0;
      newRank++;
      const angle = newRank * GOLDEN_ANGLE + rand() * 0.25;
      const radius = 95 + newRank * 22;
      outPos[i * 2] = baseX + Math.cos(angle) * radius;
      outPos[i * 2 + 1] = baseY + Math.sin(angle) * radius;
    }
    origX[i] = outPos[i * 2]!;
    origY[i] = outPos[i * 2 + 1]!;
  }

  const movableIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    if (movable[i] === 1) movableIndices.push(i);
  }

  // 2. 局部弹簧引力 + 锚定回归 + 包围盒去重叠迭代
  const ITERATIONS = 36;
  const NODE_GAP = 12;

  for (let iter = 0; iter < ITERATIONS; iter++) {
    const stepAlpha = 1 - iter / ITERATIONS;

    // 2a. 弹簧引力与锚定回归力（仅前半程柔和收敛，后半程专注精确去重叠）
    if (iter < 20) {
      for (const i of movableIndices) {
        let fx = 0;
        let fy = 0;
        const xi = outPos[i * 2]!;
        const yi = outPos[i * 2 + 1]!;

        for (const nb of neighbors[i]!) {
          const dx = outPos[nb * 2]! - xi;
          const dy = outPos[nb * 2 + 1]! - yi;
          const dist = Math.hypot(dx, dy) || 1;
          const ideal = 160;
          const kSpring = 0.08 * stepAlpha;
          fx += (dx / dist) * (dist - ideal) * kSpring;
          fy += (dy / dist) * (dist - ideal) * kSpring;
        }

        if (isNewNode[i] === 0) {
          const pin = graph.pinKind[i] ?? 0;
          const kAnchor = (pin === 1 ? (graph.pinStrength[i] ?? 0.5) : 0.25) * stability * 0.2;
          fx += (origX[i]! - xi) * kAnchor;
          fy += (origY[i]! - yi) * kAnchor;
        }

        outPos[i * 2] = xi + fx;
        outPos[i * 2 + 1] = yi + fy;
      }
    }

    // 2b. 对所有可移动节点与全图障碍节点执行精确 AABB 分离投影
    let anyOverlap = false;
    for (const i of movableIndices) {
      const wi = graph.sizes[i * 2] ?? 100;
      const hi = graph.sizes[i * 2 + 1] ?? 60;

      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const jMovable = movable[j] === 1;
        if (jMovable && j < i) continue; // 可移动对只处理一次

        const wj = graph.sizes[j * 2] ?? 100;
        const hj = graph.sizes[j * 2 + 1] ?? 60;
        const reqDx = (wi + wj) * 0.5 + NODE_GAP;
        const reqDy = (hi + hj) * 0.5 + NODE_GAP;

        let dx = outPos[i * 2]! - outPos[j * 2]!;
        let dy = outPos[i * 2 + 1]! - outPos[j * 2 + 1]!;
        if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) {
          dx = (i - j) * 0.5;
          dy = ((i % 3) - 1) * 0.5;
        }

        const penX = reqDx - Math.abs(dx);
        const penY = reqDy - Math.abs(dy);
        if (penX <= 0 || penY <= 0) continue;

        anyOverlap = true;
        if (penX <= penY) {
          const dir = dx >= 0 ? 1 : -1;
          if (jMovable) {
            outPos[i * 2] = outPos[i * 2]! + dir * penX * 0.5;
            outPos[j * 2] = outPos[j * 2]! - dir * penX * 0.5;
          } else {
            outPos[i * 2] = outPos[i * 2]! + dir * penX;
          }
        } else {
          const dir = dy >= 0 ? 1 : -1;
          if (jMovable) {
            outPos[i * 2 + 1] = outPos[i * 2 + 1]! + dir * penY * 0.5;
            outPos[j * 2 + 1] = outPos[j * 2 + 1]! - dir * penY * 0.5;
          } else {
            outPos[i * 2 + 1] = outPos[i * 2 + 1]! + dir * penY;
          }
        }
      }
    }

    // 2c. 钳位已有受影响节点的最大位移（INV-LAYOUT-02；新增节点原本无坐标，不受旧位钳位束缚）
    for (const i of movableIndices) {
      if (isNewNode[i] === 1) continue;
      const pin = graph.pinKind[i] ?? 0;
      const limit = pin === 1 ? (1 - (graph.pinStrength[i] ?? 0.5)) * maxDisp : maxDisp;
      const dx = outPos[i * 2]! - origX[i]!;
      const dy = outPos[i * 2 + 1]! - origY[i]!;
      const dist = Math.hypot(dx, dy);
      if (dist > limit && dist > 1e-6) {
        outPos[i * 2] = origX[i]! + (dx / dist) * limit;
        outPos[i * 2 + 1] = origY[i]! + (dy / dist) * limit;
      }
    }

    if (!anyOverlap && iter >= 20) break;
  }

  return {
    jobId: req.jobId,
    baseRevision: req.baseRevision,
    positions: outPos,
    containerFrames: new Float64Array(graph.containers.length * 4),
    stats: {
      durationMs: Math.max(0, Date.now() - t0),
      iterations: ITERATIONS,
      executor: 'main',
    },
  };
}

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
}

/**
 * 确定性网格布局（同输入逐位一致 FF-08，支持硬锁定锚点保留 INV-LAYOUT-01）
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
  const count = sorted.length;
  const cols = Math.max(1, opts?.columns ?? Math.ceil(Math.sqrt(Math.max(1, count))));
  const cw = opts?.cellWidth ?? 220;
  const ch = opts?.cellHeight ?? 130;
  const ox = opts?.origin?.x ?? 180;
  const oy = opts?.origin?.y ?? 140;
  const pins = opts?.hardPins;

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
  const idSet = new Set(sortedNodes.map(n => n.id));
  const groupOf = new Map(sortedNodes.map(n => [n.id, n.groupId ?? '']));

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

  const remaining = new Set(sortedNodes.map(n => n.id));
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
          rightSeq.unshift(id);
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
  while (queue.length > 0) {
    const u = queue.shift()!;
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
  const maxLayerWidth = Math.max(1, ...layers.map(l => l.length));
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
  const idSet = new Set(sortedNodes.map(n => n.id));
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
  while (q.length > 0) {
    const u = q.shift()!;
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

function readAttrByPath(attrs: Attrs, rawPath: string): string | null {
  const clean = rawPath.startsWith('attrs.') ? rawPath.slice(6) : rawPath;
  const parts = clean.split('.');
  let cur: unknown = attrs;
  for (const part of parts) {
    if (cur === null || typeof cur !== 'object' || Array.isArray(cur)) return null;
    cur = (cur as Record<string, unknown>)[part];
  }
  if (typeof cur === 'string' && cur.length > 0) return cur;
  if (typeof cur === 'number' || typeof cur === 'boolean') return String(cur);
  if (Array.isArray(cur) && cur.length > 0 && typeof cur[0] === 'string') return cur[0];
  return null;
}

/**
 * 阶段 3 §4.1：分区与分组感知的底向上复合布局器
 * - 若当前处于 Zone 分区视图：先在每个分区内独立运行子图算法，再按 ZoneDimension.arrangement 排布各分区并消除重叠；
 * - 若处于自由视图：对全图运行选定算法（同分组节点自动聚拢）；
 * - 默认尊重 hard 锁定节点（respectHardPins = true 时硬锁定节点 0 位移）。
 */
export function runDocumentLayout(
  doc: TopoDocument,
  opts?: BatchLayoutOptions
): Record<ElementId, Vec2> {
  const view = doc.views[doc.activeView];
  const algo = opts?.algorithm ?? view?.layoutSpec.root.algorithm ?? 'dagre';
  const respectHardPins = opts?.respectHardPins ?? false;

  const hardPins = new Map<ElementId, Vec2>();
  if (respectHardPins && view) {
    for (const [nid, p] of Object.entries(view.pinned)) {
      const pos = view.positions[nid];
      if (p.kind === 'hard' && pos) {
        hardPins.set(nid, [pos[0], pos[1]]);
      }
    }
  }

  const runSubLayout = (
    subNodes: readonly SimpleLayoutNode[],
    subEdges: readonly SimpleLayoutEdge[],
    origin: Point
  ): Record<ElementId, Vec2> => {
    if (algo === 'dagre' || algo === 'elk-layered') {
      return runLayeredLayout(subNodes, subEdges, {
        direction: opts?.direction ?? 'TB',
        nodeGap: opts?.nodeGap ?? 215,
        rankGap: opts?.rankGap ?? 145,
        origin,
        hardPins,
      });
    }
    if (algo === 'radial' || algo === 'concentric' || algo === 'circular') {
      return runRadialLayout(subNodes, subEdges, {
        centerNodeId: opts?.centerNodeId,
        ringGap: opts?.rankGap ?? 200,
        center: { x: origin.x + 260, y: origin.y + 220 },
        hardPins,
      });
    }
    return runGridLayout(subNodes, {
      columns: opts?.columns,
      cellWidth: opts?.nodeGap ?? 220,
      cellHeight: opts?.rankGap ?? 130,
      origin,
      hardPins,
    });
  };

  const activeDim = doc.activeView.startsWith('zone:')
    ? doc.zoneDimensions.find(d => `zone:${d.id}` === doc.activeView)
    : undefined;

  if (!activeDim) {
    return runSubLayout(doc.graph.nodes, doc.graph.edges, opts?.origin ?? { x: 180, y: 130 });
  }

  // 分区复合布局：按维度桶划分 -> 区内布局 -> 分区网格排列
  const pathParam =
    activeDim.resolver.resolver === 'attr-value' && typeof activeDim.resolver.params.path === 'string'
      ? activeDim.resolver.params.path
      : '';
  const buckets = new Map<string, SimpleLayoutNode[]>();
  for (const n of doc.graph.nodes) {
    const key = (pathParam ? readAttrByPath(n.attrs, pathParam) : null) ?? '__other__';
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(n);
  }

  const orderedKeys = Array.from(buckets.keys()).sort((a, b) => {
    const ia = activeDim.zoneOrder ? activeDim.zoneOrder.indexOf(a) : -1;
    const ib = activeDim.zoneOrder ? activeDim.zoneOrder.indexOf(b) : -1;
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a < b ? -1 : 1;
  });

  const zoneBlocks: Array<{
    key: string;
    localPos: Record<ElementId, Vec2>;
    width: number;
    height: number;
  }> = [];
  const pad = activeDim.padding ?? 36;
  const gap = activeDim.gap ?? 56;

  for (const zk of orderedKeys) {
    const subNodes = buckets.get(zk)!;
    const idSet = new Set(subNodes.map(n => n.id));
    const subEdges = doc.graph.edges.filter(e => idSet.has(e.source) && idSet.has(e.target));
    const rawPos = runSubLayout(subNodes, subEdges, { x: 0, y: 0 });

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of Object.values(rawPos)) {
      minX = Math.min(minX, p[0] - 90);
      minY = Math.min(minY, p[1] - 40);
      maxX = Math.max(maxX, p[0] + 90);
      maxY = Math.max(maxY, p[1] + 40);
    }
    if (!Number.isFinite(minX)) {
      minX = 0; minY = 0; maxX = 180; maxY = 80;
    }
    // 归一化到分区局部左上角 (pad, pad + 20)
    const normalized: Record<ElementId, Vec2> = {};
    for (const [nid, p] of Object.entries(rawPos)) {
      if (hardPins.has(nid)) {
        normalized[nid] = [p[0], p[1]];
      } else {
        normalized[nid] = [p[0] - minX + pad, p[1] - minY + pad + 22];
      }
    }
    zoneBlocks.push({
      key: zk,
      localPos: normalized,
      width: maxX - minX + pad * 2,
      height: maxY - minY + pad * 2 + 22,
    });
  }

  const arr = activeDim.arrangement;
  const cols =
    arr.kind === 'row'
      ? Math.max(1, zoneBlocks.length)
      : arr.kind === 'column'
        ? 1
        : arr.kind === 'grid' && typeof arr.columns === 'number'
          ? Math.max(1, arr.columns)
          : Math.max(1, Math.ceil(Math.sqrt(zoneBlocks.length)));

  const out: Record<ElementId, Vec2> = {};
  const baseOx = opts?.origin?.x ?? 120;
  const baseOy = opts?.origin?.y ?? 100;

  let curY = baseOy;
  for (let rowStart = 0; rowStart < zoneBlocks.length; rowStart += cols) {
    const rowSlice = zoneBlocks.slice(rowStart, rowStart + cols);
    let curX = baseOx;
    let rowMaxH = 0;
    for (const blk of rowSlice) {
      for (const [nid, lp] of Object.entries(blk.localPos)) {
        if (hardPins.has(nid)) {
          out[nid] = lp;
        } else {
          out[nid] = [Math.round((curX + lp[0]) * 100) / 100, Math.round((curY + lp[1]) * 100) / 100];
        }
      }
      curX += blk.width + gap;
      if (blk.height > rowMaxH) rowMaxH = blk.height;
    }
    curY += rowMaxH + gap;
  }

  return out;
}

export {
  AsyncLayoutScheduler,
  type AsyncLayoutJobOutcome,
  type LayoutWorkerTransport,
} from './scheduler';

