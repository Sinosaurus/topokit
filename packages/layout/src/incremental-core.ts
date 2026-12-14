// FF-02: @nova-cbb/topo-layout 对 @nova-cbb/topo-core 只允许 import type
import type {
  AtomicOp,
  ChangeSet,
  ElementId,
  EngineStateReadonly,
  LayoutRequest,
  LayoutResult,
} from '@nova-cbb/topo-core';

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
