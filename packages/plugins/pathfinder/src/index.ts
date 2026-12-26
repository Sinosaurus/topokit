import {
  computeEffectiveHiddenSets,
  type Attrs,
  type EdgeRecord,
  type ElementId,
  type TopoDocument,
  type TopoEngineInstance,
  type TopoPluginDefinition,
} from '@kaiyangjs/core';

export interface NHopOptions {
  maxHops?: number;
  direction?: 'out' | 'in' | 'both';
  edgeFilter?: (edge: EdgeRecord) => boolean;
  /** 是否包含已隐藏（visible=false 或父分组隐藏）的节点与关联边（默认 false） */
  includeHidden?: boolean;
}

export interface NHopResult {
  seedIds: ElementId[];
  hopByNode: Map<ElementId, number>;
  nodeIds: Set<ElementId>;
  edgeIds: Set<ElementId>;
}

/**
 * 阶段 4 §1.6.1：N 跳邻域子图提取（支持方向控制与边谓词过滤）
 */
export function computeNHopNeighborhood(
  doc: TopoDocument,
  seedNodeIds: readonly ElementId[],
  opts?: NHopOptions
): NHopResult {
  const maxHops = Math.max(0, Math.min(16, opts?.maxHops ?? 2));
  const dir = opts?.direction ?? 'both';
  const hiddenNodes = opts?.includeHidden ? null : computeEffectiveHiddenSets(doc).hiddenNodes;
  const validNodes = new Set(doc.graph.nodes.filter((n) => !hiddenNodes?.has(n.id)).map((n) => n.id));

  const adj = new Map<ElementId, Array<{ neighbor: ElementId; edgeId: ElementId }>>();
  for (const nid of validNodes) adj.set(nid, []);

  for (const e of doc.graph.edges) {
    if (opts?.edgeFilter && !opts.edgeFilter(e)) continue;
    if (!validNodes.has(e.source) || !validNodes.has(e.target)) continue;
    if (dir === 'out' || dir === 'both' || !e.directed) {
      adj.get(e.source)!.push({ neighbor: e.target, edgeId: e.id });
    }
    if (dir === 'in' || dir === 'both' || !e.directed) {
      adj.get(e.target)!.push({ neighbor: e.source, edgeId: e.id });
    }
  }

  const hopByNode = new Map<ElementId, number>();
  const seeds: ElementId[] = [];
  const queue: ElementId[] = [];

  for (const sid of seedNodeIds) {
    if (validNodes.has(sid) && !hopByNode.has(sid)) {
      hopByNode.set(sid, 0);
      seeds.push(sid);
      queue.push(sid);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const u = queue[head++]!;
    const hu = hopByNode.get(u)!;
    if (hu >= maxHops) continue;
    for (const { neighbor } of adj.get(u) ?? []) {
      if (!hopByNode.has(neighbor)) {
        hopByNode.set(neighbor, hu + 1);
        queue.push(neighbor);
      }
    }
  }

  const nodeIds = new Set(hopByNode.keys());
  const edgeIds = new Set<ElementId>();
  for (const e of doc.graph.edges) {
    if (opts?.edgeFilter && !opts.edgeFilter(e)) continue;
    if (nodeIds.has(e.source) && nodeIds.has(e.target)) {
      const hs = hopByNode.get(e.source)!;
      const ht = hopByNode.get(e.target)!;
      if (Math.max(hs, ht) <= maxHops) edgeIds.add(e.id);
    }
  }

  return { seedIds: seeds, hopByNode, nodeIds, edgeIds };
}

export interface ShortestPathEntry {
  nodeIds: ElementId[];
  edgeIds: ElementId[];
  totalCost: number;
}

export interface KShortestOptions {
  k?: number;
  /** 是否严格按有向边方向寻路（默认 false，视链路为双向可达） */
  respectDirected?: boolean;
  /** 可选数值权重属性路径（如 'cost' 或 'latencyMs'），默认每跳代价 1 */
  weightAttr?: string;
  /** 是否允许路径穿过已隐藏（visible=false 或父分组隐藏）的节点（默认 false） */
  includeHidden?: boolean;
}

function readEdgeWeight(attrs: Attrs, weightAttr?: string): number {
  if (!weightAttr) return 1;
  const clean = weightAttr.startsWith('attrs.') ? weightAttr.slice(6) : weightAttr;
  const v = attrs[clean];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 1;
}

interface HeapItem {
  id: ElementId;
  dist: number;
}

function heapPush(heap: HeapItem[], item: HeapItem): void {
  heap.push(item);
  let i = heap.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heap[p]!.dist <= heap[i]!.dist) break;
    const tmp = heap[p]!;
    heap[p] = heap[i]!;
    heap[i] = tmp;
    i = p;
  }
}

function heapPop(heap: HeapItem[]): HeapItem | undefined {
  if (heap.length === 0) return undefined;
  const top = heap[0]!;
  const last = heap.pop()!;
  if (heap.length > 0) {
    heap[0] = last;
    let i = 0;
    const len = heap.length;
    while (true) {
      const l = i * 2 + 1;
      const r = l + 1;
      let smallest = i;
      if (l < len && heap[l]!.dist < heap[smallest]!.dist) smallest = l;
      if (r < len && heap[r]!.dist < heap[smallest]!.dist) smallest = r;
      if (smallest === i) break;
      const tmp = heap[i]!;
      heap[i] = heap[smallest]!;
      heap[smallest] = tmp;
      i = smallest;
    }
  }
  return top;
}

function dijkstraPath(
  adj: ReadonlyMap<ElementId, ReadonlyArray<{ to: ElementId; edgeId: ElementId; cost: number }>>,
  source: ElementId,
  target: ElementId,
  bannedNodes: ReadonlySet<ElementId>,
  bannedEdges: ReadonlySet<ElementId>
): ShortestPathEntry | null {
  if (bannedNodes.has(source) || bannedNodes.has(target)) return null;
  if (source === target) return { nodeIds: [source], edgeIds: [], totalCost: 0 };

  const dist = new Map<ElementId, number>([[source, 0]]);
  const prev = new Map<ElementId, { from: ElementId; edgeId: ElementId }>();
  const visited = new Set<ElementId>();
  const heap: HeapItem[] = [{ id: source, dist: 0 }];

  while (heap.length > 0) {
    const cur = heapPop(heap)!;
    const u = cur.id;
    if (visited.has(u)) continue;
    const best = cur.dist;
    if (u === target) break;
    visited.add(u);

    for (const step of adj.get(u) ?? []) {
      if (bannedNodes.has(step.to) || bannedEdges.has(step.edgeId) || visited.has(step.to)) continue;
      const nd = best + step.cost;
      const prevDist = dist.get(step.to) ?? Infinity;
      if (nd < prevDist - 1e-9) {
        dist.set(step.to, nd);
        prev.set(step.to, { from: u, edgeId: step.edgeId });
        heapPush(heap, { id: step.to, dist: nd });
      }
    }
  }

  const finalCost = dist.get(target);
  if (finalCost === undefined || !Number.isFinite(finalCost)) return null;

  const nodeIds: ElementId[] = [target];
  const edgeIds: ElementId[] = [];
  let cur = target;
  while (cur !== source) {
    const p = prev.get(cur);
    if (!p) return null;
    edgeIds.push(p.edgeId);
    nodeIds.push(p.from);
    cur = p.from;
  }
  nodeIds.reverse();
  edgeIds.reverse();
  return { nodeIds, edgeIds, totalCost: Math.round(finalCost * 1000) / 1000 };
}

/**
 * 阶段 4 §1.6.2：Yen's K 条最短无环路径搜索算法
 */
export function findKShortestPaths(
  doc: TopoDocument,
  sourceId: ElementId,
  targetId: ElementId,
  opts?: KShortestOptions
): ShortestPathEntry[] {
  const K = Math.max(1, Math.min(12, opts?.k ?? 3));
  const respectDirected = opts?.respectDirected ?? false;
  const hiddenNodes = opts?.includeHidden ? null : computeEffectiveHiddenSets(doc).hiddenNodes;
  const validNodes = new Set(doc.graph.nodes.filter((n) => !hiddenNodes?.has(n.id)).map((n) => n.id));
  if (!validNodes.has(sourceId) || !validNodes.has(targetId)) return [];

  const adj = new Map<ElementId, Array<{ to: ElementId; edgeId: ElementId; cost: number }>>();
  for (const nid of validNodes) adj.set(nid, []);

  const edgeCostMap = new Map<ElementId, number>();
  for (const e of doc.graph.edges) {
    if (!validNodes.has(e.source) || !validNodes.has(e.target) || e.source === e.target) continue;
    const cost = readEdgeWeight(e.attrs, opts?.weightAttr);
    edgeCostMap.set(e.id, cost);
    adj.get(e.source)!.push({ to: e.target, edgeId: e.id, cost });
    if (!respectDirected || !e.directed) {
      adj.get(e.target)!.push({ to: e.source, edgeId: e.id, cost });
    }
  }
  for (const list of adj.values()) {
    list.sort((a, b) => (a.cost !== b.cost ? a.cost - b.cost : a.edgeId < b.edgeId ? -1 : 1));
  }

  const first = dijkstraPath(adj, sourceId, targetId, new Set(), new Set());
  if (!first) return [];
  if (sourceId === targetId) return [first];

  const A: ShortestPathEntry[] = [first];
  const acceptedSigs = new Set<string>([first.edgeIds.join('->')]);
  const B = new Map<string, ShortestPathEntry>();

  for (let k = 1; k < K; k++) {
    const prevBest = A[k - 1]!;
    let rootCost = 0;
    for (let i = 0; i < prevBest.nodeIds.length - 1; i++) {
      if (i > 0) {
        rootCost += edgeCostMap.get(prevBest.edgeIds[i - 1]!) ?? 1;
      }
      const spurNode = prevBest.nodeIds[i]!;
      const rootNodes = prevBest.nodeIds.slice(0, i + 1);
      const rootEdges = prevBest.edgeIds.slice(0, i);

      const bannedEdges = new Set<ElementId>();
      for (const p of A) {
        if (p.nodeIds.length > i && p.nodeIds.slice(0, i + 1).every((nid, idx) => nid === rootNodes[idx])) {
          const nextEdge = p.edgeIds[i];
          if (nextEdge) bannedEdges.add(nextEdge);
        }
      }

      const bannedNodes = new Set<ElementId>(rootNodes.slice(0, -1));
      const spurPath = dijkstraPath(adj, spurNode, targetId, bannedNodes, bannedEdges);
      if (spurPath) {
        const fullNodes = [...rootNodes.slice(0, -1), ...spurPath.nodeIds];
        const fullEdges = [...rootEdges, ...spurPath.edgeIds];
        const sig = fullEdges.join('->');
        if (!B.has(sig) && !acceptedSigs.has(sig)) {
          B.set(sig, {
            nodeIds: fullNodes,
            edgeIds: fullEdges,
            totalCost: Math.round((rootCost + spurPath.totalCost) * 1000) / 1000,
          });
        }
      }
    }

    if (B.size === 0) break;
    const candidates = Array.from(B.entries()).sort(([, pa], [, pb]) => {
      if (Math.abs(pa.totalCost - pb.totalCost) > 1e-9) return pa.totalCost - pb.totalCost;
      return pa.nodeIds.length - pb.nodeIds.length;
    });
    const [bestSig, bestPath] = candidates[0]!;
    B.delete(bestSig);
    acceptedSigs.add(bestSig);
    A.push(bestPath);
  }

  return A;
}

export interface SearchHit {
  kind: 'node' | 'group' | 'edge';
  id: ElementId;
  label: string;
  matchedField: string;
}

/**
 * 阶段 4 §1.5：多字段拓扑搜索 + 50ms 耗时熔断 + 折叠祖先分组自动展开规划 (INV-SEARCH-01)
 */
export function searchTopologyElements(
  doc: TopoDocument,
  rawQuery: string,
  opts?: { maxResults?: number; budgetMs?: number; includeHidden?: boolean }
): SearchHit[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  const maxResults = opts?.maxResults ?? 30;
  const budgetMs = opts?.budgetMs ?? 45;
  const hidden = opts?.includeHidden ? null : computeEffectiveHiddenSets(doc);
  const t0 = Date.now();
  const hits: SearchHit[] = [];

  for (const n of doc.graph.nodes) {
    if (hidden?.hiddenNodes.has(n.id)) continue;
    if (hits.length >= maxResults || Date.now() - t0 > budgetMs) break;
    if (n.id.toLowerCase().includes(q)) {
      hits.push({ kind: 'node', id: n.id, label: n.label ?? n.id, matchedField: 'id' });
      continue;
    }
    if ((n.label ?? '').toLowerCase().includes(q)) {
      hits.push({ kind: 'node', id: n.id, label: n.label ?? n.id, matchedField: 'label' });
      continue;
    }
    for (const [ak, av] of Object.entries(n.attrs)) {
      if ((typeof av === 'string' || typeof av === 'number') && String(av).toLowerCase().includes(q)) {
        hits.push({ kind: 'node', id: n.id, label: n.label ?? n.id, matchedField: `attrs.${ak}` });
        break;
      }
    }
  }

  for (const g of doc.groups) {
    if (hidden?.hiddenGroups.has(g.id)) continue;
    if (hits.length >= maxResults || Date.now() - t0 > budgetMs) break;
    const gLabel = g.label ?? g.id;
    if (g.id.toLowerCase().includes(q) || gLabel.toLowerCase().includes(q)) {
      hits.push({ kind: 'group', id: g.id, label: gLabel, matchedField: 'label' });
    }
  }

  for (const e of doc.graph.edges) {
    if (hidden && (hidden.hiddenNodes.has(e.source) || hidden.hiddenNodes.has(e.target))) continue;
    if (hits.length >= maxResults || Date.now() - t0 > budgetMs) break;
    if (e.id.toLowerCase().includes(q) || (e.label ?? '').toLowerCase().includes(q)) {
      hits.push({ kind: 'edge', id: e.id, label: e.label ?? e.id, matchedField: 'label' });
    }
  }

  return hits;
}

/**
 * 给定目标节点 ID 与当前已折叠分组集合，返回为使该节点可见所需自顶向下依次展开的祖先分组 ID 列表
 */
export function planAutoPeekExpand(
  doc: TopoDocument,
  targetId: ElementId,
  collapsedGroupIds: ReadonlySet<ElementId>
): ElementId[] {
  const groupMap = new Map(doc.groups.map((g) => [g.id, g]));
  const node = doc.graph.nodes.find((n) => n.id === targetId);
  let curGroupId: ElementId | null = node ? node.groupId : (groupMap.get(targetId)?.parentId ?? null);

  const toExpand: ElementId[] = [];
  const seen = new Set<ElementId>();
  while (curGroupId && !seen.has(curGroupId)) {
    seen.add(curGroupId);
    if (collapsedGroupIds.has(curGroupId)) {
      toExpand.push(curGroupId);
    }
    curGroupId = groupMap.get(curGroupId)?.parentId ?? null;
  }
  toExpand.reverse();
  return toExpand;
}

export interface PathfinderPluginApi {
  computeNHopNeighborhood: typeof computeNHopNeighborhood;
  findKShortestPaths: typeof findKShortestPaths;
  planAutoPeekExpand: typeof planAutoPeekExpand;
}

/** 标准微内核插件封装：向 PluginHost 注册路径检索命令与对外 API */
export function createPathfinderPlugin(): TopoPluginDefinition<void, PathfinderPluginApi> {
  return {
    name: '@kaiyangjs/plugin-pathfinder',
    version: '1.0.0-beta.1',
    setup(ctx) {
      ctx.commands.register<{ seedNodeIds: ElementId[]; opts?: NHopOptions }, NHopResult | null>({
        id: 'pathfinder.nHop',
        label: 'N-Hop Neighborhood',
        handler: (payload) => {
          const engine = ctx.getEngine<TopoEngineInstance>();
          if (!engine || !payload?.seedNodeIds?.length) return null;
          return computeNHopNeighborhood(engine.getDocument(), payload.seedNodeIds, payload.opts);
        },
      });
      ctx.commands.register<
        { sourceId: ElementId; targetId: ElementId; k?: number },
        ReturnType<typeof findKShortestPaths> | null
      >({
        id: 'pathfinder.shortestPath',
        label: 'Shortest Path',
        handler: (payload) => {
          const engine = ctx.getEngine<TopoEngineInstance>();
          if (!engine || !payload?.sourceId || !payload?.targetId) return null;
          return findKShortestPaths(engine.getDocument(), payload.sourceId, payload.targetId, { k: payload.k });
        },
      });
      return { computeNHopNeighborhood, findKShortestPaths, planAutoPeekExpand };
    },
  };
}
