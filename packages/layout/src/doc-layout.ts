// FF-02: @kaiyangjs/layout 对 @kaiyangjs/core 只允许 import type
import type { Attrs, ElementId, LayoutRequest, NodeRecord, Point, TopoDocument, Vec2 } from '@kaiyangjs/core';
import { runIncrementalLayout } from './incremental-core';
import {
  runCircularLayout,
  runConcentricLayout,
  runForceLayout,
  runGridLayout,
  runLayeredLayout,
  runRadialLayout,
  type BatchLayoutOptions,
  type SimpleLayoutEdge,
  type SimpleLayoutNode,
} from './batch-algorithms';
import {
  collectVisibleLayoutNodes,
  lookupInjectedZone,
  packTreemapBlocks,
  readRawAttrByPath,
  resolveLocalNodeZoneKey,
  type ZoneBlockItem,
} from './zone-layout-helpers';

/**
 * 阶段 3 §4.1：分区与分组感知的底向上复合布局器
 * - 若当前处于 Zone 分区视图：先在每个分区内独立运行子图算法，再按 ZoneDimension.arrangement 排布各分区并消除重叠；
 * - 若处于自由视图：对全图运行选定算法（同分组节点自动聚拢）；
 * - 默认尊重 hard 锁定节点（respectHardPins = true 时硬锁定节点 0 位移）。
 */
export function runDocumentLayout(doc: TopoDocument, opts?: BatchLayoutOptions): Record<ElementId, Vec2> {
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
    if (algo === 'dagre') {
      return runLayeredLayout(subNodes, subEdges, {
        direction: opts?.direction ?? 'TB',
        nodeGap: opts?.nodeGap ?? 215,
        rankGap: opts?.rankGap ?? 145,
        origin,
        hardPins,
      });
    }
    if (algo === 'elk-layered') {
      return runLayeredLayout(subNodes, subEdges, {
        direction: opts?.direction ?? 'LR',
        nodeGap: opts?.nodeGap ?? 215,
        rankGap: opts?.rankGap ?? 165,
        origin,
        hardPins,
      });
    }
    if (algo === 'force') {
      return runForceLayout(subNodes, subEdges, {
        center: { x: origin.x + 280, y: origin.y + 220 },
        seed: view?.layoutSeed ?? 42,
        hardPins,
      });
    }
    if (algo === 'concentric') {
      return runConcentricLayout(subNodes, subEdges, {
        ringGap: opts?.rankGap ?? 200,
        center: { x: origin.x + 260, y: origin.y + 220 },
        hardPins,
      });
    }
    if (algo === 'circular') {
      return runCircularLayout(subNodes, {
        center: { x: origin.x + 260, y: origin.y + 220 },
        hardPins,
      });
    }
    if (algo === 'radial') {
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

  const activeNodes = collectVisibleLayoutNodes(doc, opts?.includeHidden);
  const activeNodeIdSet = new Set(activeNodes.map((n) => n.id));
  const activeEdges = doc.graph.edges.filter((e) => activeNodeIdSet.has(e.source) && activeNodeIdSet.has(e.target));

  const activeDim = doc.activeView.startsWith('zone:')
    ? doc.zoneDimensions.find((d) => `zone:${d.id}` === doc.activeView)
    : undefined;

  if (!activeDim) {
    return runSubLayout(activeNodes, activeEdges, opts?.origin ?? { x: 180, y: 130 });
  }

  // 分区复合布局：优先消费外部预求值 nodeZones（支持 expression / 自定义插件解析器），否则按内置规则本地分桶
  const buckets = new Map<string, NodeRecord[]>();
  const outsideNodes: NodeRecord[] = [];
  const addToBucket = (zk: string, node: NodeRecord) => {
    let list = buckets.get(zk);
    if (!list) {
      list = [];
      buckets.set(zk, list);
    }
    list.push(node);
  };

  for (const n of activeNodes) {
    const injected = lookupInjectedZone(opts?.nodeZones, n.id);
    const matchedKey = injected.found ? injected.zoneKey : resolveLocalNodeZoneKey(n, activeDim);
    if (matchedKey !== null && matchedKey.length > 0) {
      addToBucket(matchedKey, n);
    } else if (activeDim.unmatched === 'hidden') {
      continue;
    } else if (activeDim.unmatched === 'outside') {
      outsideNodes.push(n);
    } else {
      addToBucket('__other__', n);
    }
  }

  // 若未通过 nodeZones 注入且配置了 maxZones，执行尾部折叠以与 Core computeZoneProjection 对齐
  if (
    !opts?.nodeZones &&
    activeDim.resolver.resolver === 'attr-value' &&
    activeDim.resolver.params.maxZones !== undefined &&
    activeDim.resolver.params.maxZones >= 2
  ) {
    const maxZones = activeDim.resolver.params.maxZones;
    const nonOtherKeys = Array.from(buckets.keys()).filter((k) => k !== '__other__');
    if (nonOtherKeys.length + (buckets.has('__other__') ? 1 : 0) > maxZones) {
      nonOtherKeys.sort((a, b) => {
        const diff = (buckets.get(b)?.length ?? 0) - (buckets.get(a)?.length ?? 0);
        return diff !== 0 ? diff : a < b ? -1 : a > b ? 1 : 0;
      });
      for (const foldKey of nonOtherKeys.slice(maxZones - 1)) {
        const folded = buckets.get(foldKey) ?? [];
        for (const nd of folded) addToBucket('__other__', nd);
        buckets.delete(foldKey);
      }
    }
  }

  const orderedKeys = Array.from(buckets.keys()).sort((a, b) => {
    if (a === '__other__' && b !== '__other__') return 1;
    if (b === '__other__' && a !== '__other__') return -1;
    const ia = activeDim.zoneOrder ? activeDim.zoneOrder.indexOf(a) : -1;
    const ib = activeDim.zoneOrder ? activeDim.zoneOrder.indexOf(b) : -1;
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    const countDiff = (buckets.get(b)?.length ?? 0) - (buckets.get(a)?.length ?? 0);
    return countDiff !== 0 ? countDiff : a < b ? -1 : 1;
  });

  const arr = activeDim.arrangement;
  const zoneBlocks: ZoneBlockItem[] = [];
  const pad = activeDim.padding ?? 36;
  const gap = activeDim.gap ?? 56;

  // 预先按分区对边分桶，避免在分区循环内反复扫描全量边
  const nodeToBucketKey = new Map<ElementId, string>();
  for (const [zk, subNodes] of buckets) {
    for (const nd of subNodes) nodeToBucketKey.set(nd.id, zk);
  }
  const edgesByZone = new Map<string, SimpleLayoutEdge[]>();
  for (const e of activeEdges) {
    const zs = nodeToBucketKey.get(e.source);
    if (zs !== undefined && zs === nodeToBucketKey.get(e.target)) {
      let list = edgesByZone.get(zs);
      if (!list) {
        list = [];
        edgesByZone.set(zs, list);
      }
      list.push(e);
    }
  }

  for (const zk of orderedKeys) {
    const subNodes = buckets.get(zk)!;
    const subEdges = edgesByZone.get(zk) ?? [];
    const rawPos = runSubLayout(subNodes, subEdges, { x: 0, y: 0 });

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [nid, p] of Object.entries(rawPos)) {
      if (hardPins.has(nid)) continue;
      minX = Math.min(minX, p[0] - 90);
      minY = Math.min(minY, p[1] - 40);
      maxX = Math.max(maxX, p[0] + 90);
      maxY = Math.max(maxY, p[1] + 40);
    }
    if (!Number.isFinite(minX)) {
      minX = 0;
      minY = 0;
      maxX = 180;
      maxY = 80;
    }
    const normalized: Record<ElementId, Vec2> = {};
    for (const [nid, p] of Object.entries(rawPos)) {
      if (hardPins.has(nid)) {
        normalized[nid] = [p[0], p[1]];
      } else {
        normalized[nid] = [p[0] - minX + pad, p[1] - minY + pad + 22];
      }
    }

    let weight = Math.max(1, subNodes.length);
    if (arr.kind === 'treemap' && typeof arr.weight === 'object' && arr.weight.path) {
      let sum = 0;
      for (const nd of subNodes) {
        const v = readRawAttrByPath(nd, arr.weight.path);
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) sum += v;
      }
      if (sum > 0) weight = sum;
    }

    zoneBlocks.push({
      key: zk,
      localPos: normalized,
      width: Math.max(activeDim.minZoneSize?.width ?? 180, maxX - minX + pad * 2),
      height: Math.max(activeDim.minZoneSize?.height ?? 120, maxY - minY + pad * 2 + 22),
      weight,
    });
  }

  const out: Record<ElementId, Vec2> = {};
  const baseOx = opts?.origin?.x ?? 120;
  const baseOy = opts?.origin?.y ?? 100;
  let maxZoneBottom = baseOy;

  if (arr.kind === 'treemap') {
    const placements = packTreemapBlocks(zoneBlocks, { x: baseOx, y: baseOy }, gap);
    for (const blk of zoneBlocks) {
      const originPt = placements.get(blk.key) ?? { x: baseOx, y: baseOy };
      maxZoneBottom = Math.max(maxZoneBottom, originPt.y + blk.height);
      for (const [nid, lp] of Object.entries(blk.localPos)) {
        if (hardPins.has(nid)) {
          out[nid] = lp;
        } else {
          out[nid] = [Math.round((originPt.x + lp[0]) * 100) / 100, Math.round((originPt.y + lp[1]) * 100) / 100];
        }
      }
    }
  } else {
    const cols =
      arr.kind === 'row'
        ? Math.max(1, zoneBlocks.length)
        : arr.kind === 'column'
          ? 1
          : arr.kind === 'grid' && typeof arr.columns === 'number'
            ? Math.max(1, arr.columns)
            : Math.max(1, Math.ceil(Math.sqrt(Math.max(1, zoneBlocks.length))));

    let curY = baseOy;
    for (let rowStart = 0; rowStart < zoneBlocks.length; rowStart += cols) {
      const rowSlice = zoneBlocks.slice(rowStart, rowStart + cols);
      let curX = baseOx;
      let rowMaxH = 0;
      for (const blk of rowSlice) {
        const manualFrame = arr.kind === 'manual' ? view?.zoneFrames?.[blk.key]?.frame : undefined;
        const bx = manualFrame ? manualFrame.x : curX;
        const by = manualFrame ? manualFrame.y : curY;
        for (const [nid, lp] of Object.entries(blk.localPos)) {
          if (hardPins.has(nid)) {
            out[nid] = lp;
          } else {
            out[nid] = [Math.round((bx + lp[0]) * 100) / 100, Math.round((by + lp[1]) * 100) / 100];
          }
        }
        if (!manualFrame) {
          curX += blk.width + gap;
          if (blk.height > rowMaxH) rowMaxH = blk.height;
        } else {
          maxZoneBottom = Math.max(maxZoneBottom, by + blk.height);
        }
      }
      if (rowMaxH > 0) {
        curY += rowMaxH + gap;
        maxZoneBottom = Math.max(maxZoneBottom, curY);
      }
    }
  }

  if (outsideNodes.length > 0) {
    const outIds = new Set(outsideNodes.map((n) => n.id));
    const outEdges = activeEdges.filter((e) => outIds.has(e.source) && outIds.has(e.target));
    const outsidePos = runSubLayout(outsideNodes, outEdges, {
      x: baseOx,
      y: maxZoneBottom + gap * 0.5,
    });
    for (const [nid, pos] of Object.entries(outsidePos)) {
      out[nid] = [Math.round(pos[0] * 100) / 100, Math.round(pos[1] * 100) / 100];
    }
  }

  return out;
}

export interface IncrementalDocumentLayoutOptions {
  /** 指定需要增量重排的节点 ID 列表；留空时自动检测缺失坐标或与其他节点重叠的节点 */
  targetIds?: readonly ElementId[];
  /** true 时忽略目标节点旧坐标，按已锚定邻居质心+黄金角螺旋重新寻位（适合批量新增节点或重新归位） */
  treatTargetsAsNew?: boolean;
  /** 已有可移动节点允许的最大位移（默认 180） */
  maxDisplacement?: number;
  /** 锚定回归稳定性系数 0~1（默认 0.75） */
  stability?: number;
  /** 节点默认包围盒尺寸，用于防重叠分离（默认 170×74） */
  nodeSize?: { width: number; height: number };
  /** 确定性 PRNG 种子 */
  seed?: number;
  /** 是否将隐藏节点纳入增量布局与碰撞检测（默认 false） */
  includeHidden?: boolean;
}

export interface SubgraphLayoutOptions extends BatchLayoutOptions {
  /** 局部重排后是否对未选中节点执行防重叠推离（默认 true） */
  avoidOverlap?: boolean;
  /** 节点默认包围盒尺寸（默认 170×74） */
  nodeSize?: { width: number; height: number };
  /** 局部防重叠最小间距（默认 16） */
  padding?: number;
}

function readNodeBoxSize(attrs: Attrs | undefined, fallback: { width: number; height: number }): [number, number] {
  const sz = attrs && typeof attrs === 'object' ? (attrs as Record<string, unknown>).size : undefined;
  if (sz && typeof sz === 'object' && !Array.isArray(sz)) {
    const w = (sz as Record<string, unknown>).width;
    const h = (sz as Record<string, unknown>).height;
    if (typeof w === 'number' && Number.isFinite(w) && typeof h === 'number' && Number.isFinite(h)) {
      return [Math.max(40, w), Math.max(24, h)];
    }
  }
  return [fallback.width, fallback.height];
}

/**
 * 文档级增量布局：
 * - 锚定所有非目标节点（严格 0 位移），仅对目标节点（或自动检测出的新/重叠节点）执行局部邻居牵引与 AABB 去重叠；
 * - 返回仅包含目标节点新坐标的映射表，可直接传入 node.setPosition 单步撤销。
 */
export function runDocumentIncrementalLayout(
  doc: TopoDocument,
  opts?: IncrementalDocumentLayoutOptions
): Record<ElementId, Vec2> {
  const view = doc.views[doc.activeView];
  const nodes = collectVisibleLayoutNodes(doc, opts?.includeHidden);
  const n = nodes.length;
  if (n === 0) return {};

  const fallbackSize = opts?.nodeSize ?? { width: 170, height: 74 };
  const idToIdx = new Map<ElementId, number>();
  const sizes = new Float32Array(n * 2);
  const positions = new Float64Array(n * 2);
  const pinKind = new Uint8Array(n);
  const pinStrength = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const node = nodes[i]!;
    idToIdx.set(node.id, i);
    const [w, h] = readNodeBoxSize(node.attrs, fallbackSize);
    sizes[i * 2] = w;
    sizes[i * 2 + 1] = h;

    const p = view?.positions[node.id];
    if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      positions[i * 2] = p[0];
      positions[i * 2 + 1] = p[1];
    } else {
      positions[i * 2] = Number.NaN;
      positions[i * 2 + 1] = Number.NaN;
    }

    const pin = view?.pinned[node.id];
    if (pin?.kind === 'hard') {
      pinKind[i] = 2;
      pinStrength[i] = 1;
    } else if (pin?.kind === 'soft') {
      pinKind[i] = 1;
      pinStrength[i] = pin.strength ?? 0.6;
    }
  }

  let targetSet: Set<ElementId>;
  if (opts?.targetIds && opts.targetIds.length > 0) {
    targetSet = new Set(opts.targetIds.filter((id) => idToIdx.has(id)));
  } else {
    // 自动检测缺失坐标或与其他节点发生 AABB 重叠的节点
    targetSet = new Set<ElementId>();
    const gap = 10;
    for (let i = 0; i < n; i++) {
      const xi = positions[i * 2]!;
      const yi = positions[i * 2 + 1]!;
      if (!Number.isFinite(xi) || !Number.isFinite(yi)) {
        targetSet.add(nodes[i]!.id);
        continue;
      }
      const wi = sizes[i * 2]!;
      const hi = sizes[i * 2 + 1]!;
      for (let j = i + 1; j < n; j++) {
        const xj = positions[j * 2]!;
        const yj = positions[j * 2 + 1]!;
        if (!Number.isFinite(xj) || !Number.isFinite(yj)) continue;
        const reqDx = (wi + sizes[j * 2]!) * 0.5 + gap;
        const reqDy = (hi + sizes[j * 2 + 1]!) * 0.5 + gap;
        if (Math.abs(xi - xj) < reqDx && Math.abs(yi - yj) < reqDy) {
          // 优先移动后出现的节点（新插入节点通常位于数组末尾）
          if (pinKind[j] !== 2) targetSet.add(nodes[j]!.id);
          else if (pinKind[i] !== 2) targetSet.add(nodes[i]!.id);
        }
      }
    }
  }

  if (targetSet.size === 0) return {};

  const dirty = new Uint8Array(n);
  const treatAsNew = opts?.treatTargetsAsNew ?? false;
  for (const tid of targetSet) {
    const idx = idToIdx.get(tid);
    if (idx === undefined) continue;
    if (pinKind[idx] === 2) continue;
    dirty[idx] = 1;
    if (treatAsNew) {
      positions[idx * 2] = Number.NaN;
      positions[idx * 2 + 1] = Number.NaN;
    }
  }

  const edgeSrc: number[] = [];
  const edgeDst: number[] = [];
  for (const e of doc.graph.edges) {
    const u = idToIdx.get(e.source);
    const v = idToIdx.get(e.target);
    if (u !== undefined && v !== undefined && u !== v) {
      edgeSrc.push(u);
      edgeDst.push(v);
    }
  }

  const req: LayoutRequest = {
    jobId: `inc-${doc.activeView}`,
    baseRevision: 0,
    viewKey: doc.activeView,
    mode: 'incremental',
    spec: {
      root: { algorithm: view?.layoutSpec.root.algorithm ?? 'dagre' },
      incremental: {
        neighborhoodHops: 1,
        stability: opts?.stability ?? 0.75,
        maxDisplacement: opts?.maxDisplacement ?? 180,
        fullRelayoutRatio: 0.3,
        compactOnRemove: false,
      },
    },
    constraints: [],
    timeoutMs: 5000,
    seed: opts?.seed ?? view?.layoutSeed ?? 42,
    graph: {
      nodeIds: nodes.map((nd) => nd.id),
      positions,
      sizes,
      edgeSource: new Uint32Array(edgeSrc),
      edgeTarget: new Uint32Array(edgeDst),
      pinKind,
      pinStrength,
      dirty,
      containerOf: new Int32Array(n).fill(-1),
      containers: [],
    },
  };

  const res = runIncrementalLayout(req);
  const out: Record<ElementId, Vec2> = {};
  for (const tid of targetSet) {
    const idx = idToIdx.get(tid);
    if (idx === undefined || dirty[idx] !== 1) continue;
    const x = res.positions[idx * 2]!;
    const y = res.positions[idx * 2 + 1]!;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      out[tid] = [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
    }
  }
  return out;
}

/**
 * 框选 / 局部子图布局：
 * - 仅对选中的 nodeIds 子图运行指定布局算法，所有未选中节点保持 0 位移；
 * - 将重排后的子图质心锚回原选中区域质心，可选开启对未选中障碍节点的 AABB 防重叠推离。
 */
export function runSubgraphLayout(
  doc: TopoDocument,
  nodeIds: readonly ElementId[],
  opts?: SubgraphLayoutOptions
): Record<ElementId, Vec2> {
  const uniqueIds = Array.from(new Set(nodeIds));
  if (uniqueIds.length === 0) return {};

  const view = doc.views[doc.activeView];
  const nodeMap = new Map(doc.graph.nodes.map((n) => [n.id, n]));
  const subNodes = uniqueIds.map((id) => nodeMap.get(id)).filter((n): n is NonNullable<typeof n> => Boolean(n));
  if (subNodes.length === 0) return {};
  if (subNodes.length === 1) {
    const id = subNodes[0]!.id;
    const cur = view?.positions[id];
    return cur ? { [id]: [cur[0], cur[1]] } : {};
  }

  const selectedSet = new Set(subNodes.map((n) => n.id));
  const subEdges = doc.graph.edges.filter((e) => selectedSet.has(e.source) && selectedSet.has(e.target));

  const respectHardPins = opts?.respectHardPins ?? true;
  const hardPins = new Map<ElementId, Vec2>();
  if (respectHardPins && view) {
    for (const n of subNodes) {
      const p = view.pinned[n.id];
      const pos = view.positions[n.id];
      if (p?.kind === 'hard' && pos) {
        hardPins.set(n.id, [pos[0], pos[1]]);
      }
    }
  }

  // 计算原选中子图质心
  let origCx = 0;
  let origCy = 0;
  let validOrig = 0;
  for (const n of subNodes) {
    const p = view?.positions[n.id];
    if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      origCx += p[0];
      origCy += p[1];
      validOrig += 1;
    }
  }
  if (validOrig > 0) {
    origCx /= validOrig;
    origCy /= validOrig;
  }

  const algo = opts?.algorithm ?? view?.layoutSpec.root.algorithm ?? 'dagre';
  let rawPos: Record<ElementId, Vec2>;
  if (algo === 'dagre') {
    rawPos = runLayeredLayout(subNodes, subEdges, {
      direction: opts?.direction ?? 'TB',
      nodeGap: opts?.nodeGap ?? 215,
      rankGap: opts?.rankGap ?? 145,
      origin: { x: 0, y: 0 },
      hardPins,
    });
  } else if (algo === 'elk-layered') {
    rawPos = runLayeredLayout(subNodes, subEdges, {
      direction: opts?.direction ?? 'LR',
      nodeGap: opts?.nodeGap ?? 215,
      rankGap: opts?.rankGap ?? 165,
      origin: { x: 0, y: 0 },
      hardPins,
    });
  } else if (algo === 'force') {
    rawPos = runForceLayout(subNodes, subEdges, {
      center: { x: origCx, y: origCy },
      seed: view?.layoutSeed ?? 42,
      hardPins,
    });
  } else if (algo === 'concentric') {
    rawPos = runConcentricLayout(subNodes, subEdges, {
      ringGap: opts?.rankGap ?? 195,
      center: { x: origCx, y: origCy },
      hardPins,
    });
  } else if (algo === 'circular') {
    rawPos = runCircularLayout(subNodes, {
      center: { x: origCx, y: origCy },
      hardPins,
    });
  } else if (algo === 'radial') {
    rawPos = runRadialLayout(subNodes, subEdges, {
      centerNodeId: opts?.centerNodeId,
      ringGap: opts?.rankGap ?? 195,
      center: { x: origCx, y: origCy },
      hardPins,
    });
  } else {
    rawPos = runGridLayout(subNodes, {
      columns: opts?.columns,
      cellWidth: opts?.nodeGap ?? 215,
      cellHeight: opts?.rankGap ?? 125,
      origin: { x: 0, y: 0 },
      hardPins,
    });
  }

  // 将重排后的非锁定节点质心平移回原选中区域质心
  let newCx = 0;
  let newCy = 0;
  let validNew = 0;
  for (const n of subNodes) {
    if (hardPins.has(n.id)) continue;
    const p = rawPos[n.id];
    if (p) {
      newCx += p[0];
      newCy += p[1];
      validNew += 1;
    }
  }
  const shiftX = validOrig > 0 && validNew > 0 ? origCx - newCx / validNew : 0;
  const shiftY = validOrig > 0 && validNew > 0 ? origCy - newCy / validNew : 0;

  const out: Record<ElementId, Vec2> = {};
  for (const n of subNodes) {
    const pinned = hardPins.get(n.id);
    if (pinned) {
      out[n.id] = [pinned[0], pinned[1]];
      continue;
    }
    const p = rawPos[n.id] ?? [origCx, origCy];
    out[n.id] = [p[0] + shiftX, p[1] + shiftY];
  }

  // 可选：针对未选中障碍节点执行局部 AABB 防重叠推离（只移动选中的非锁定节点，忽略已隐藏节点）
  if (opts?.avoidOverlap !== false && view) {
    const visibleObstaclePool = collectVisibleLayoutNodes(doc, opts?.includeHidden);
    const fallbackSize = opts?.nodeSize ?? { width: 170, height: 74 };
    const pad = opts?.padding ?? 16;
    const obstacles: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (const n of visibleObstaclePool) {
      if (selectedSet.has(n.id)) continue;
      const p = view.positions[n.id];
      if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      const [w, h] = readNodeBoxSize(n.attrs, fallbackSize);
      obstacles.push({ x: p[0], y: p[1], w, h });
    }

    if (obstacles.length > 0) {
      const movableSub = subNodes.filter((n) => !hardPins.has(n.id));
      const boxById = new Map<ElementId, [number, number]>();
      for (const n of movableSub) {
        boxById.set(n.id, readNodeBoxSize(n.attrs, fallbackSize));
      }

      for (let pass = 0; pass < 14; pass++) {
        let anyOverlap = false;
        for (const n of movableSub) {
          const cur = out[n.id]!;
          const [wi, hi] = boxById.get(n.id)!;
          for (const obs of obstacles) {
            const reqDx = (wi + obs.w) * 0.5 + pad;
            const reqDy = (hi + obs.h) * 0.5 + pad;
            let dx = cur[0] - obs.x;
            let dy = cur[1] - obs.y;
            if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) {
              dx = 1;
              dy = 0;
            }
            const penX = reqDx - Math.abs(dx);
            const penY = reqDy - Math.abs(dy);
            if (penX <= 0 || penY <= 0) continue;
            anyOverlap = true;
            if (penX <= penY) {
              cur[0] += (dx >= 0 ? 1 : -1) * penX;
            } else {
              cur[1] += (dy >= 0 ? 1 : -1) * penY;
            }
          }
        }
        // 子图内部互相去重叠，防止推离障碍后互相挤压
        for (let i = 0; i < movableSub.length; i++) {
          const ni = movableSub[i]!;
          const pi = out[ni.id]!;
          const [wi, hi] = boxById.get(ni.id)!;
          for (let j = i + 1; j < movableSub.length; j++) {
            const nj = movableSub[j]!;
            const pj = out[nj.id]!;
            const [wj, hj] = boxById.get(nj.id)!;
            const reqDx = (wi + wj) * 0.5 + pad;
            const reqDy = (hi + hj) * 0.5 + pad;
            let dx = pi[0] - pj[0];
            let dy = pi[1] - pj[1];
            if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) {
              dx = 1;
              dy = 0;
            }
            const penX = reqDx - Math.abs(dx);
            const penY = reqDy - Math.abs(dy);
            if (penX <= 0 || penY <= 0) continue;
            anyOverlap = true;
            if (penX <= penY) {
              const shift = (dx >= 0 ? 1 : -1) * penX * 0.5;
              pi[0] += shift;
              pj[0] -= shift;
            } else {
              const shift = (dy >= 0 ? 1 : -1) * penY * 0.5;
              pi[1] += shift;
              pj[1] -= shift;
            }
          }
        }
        if (!anyOverlap) break;
      }
    }
  }

  for (const id of Object.keys(out)) {
    const p = out[id]!;
    out[id] = [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
  }
  return out;
}
