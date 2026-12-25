import type {
  AtomicOp,
  ElementId,
  EngineStateReadonly,
  GroupControl,
  GroupPhase,
  GroupRecord,
  Point,
  Rect,
  TopoDocument,
} from '../../../spec/topo-protocol';
import { computeZoneProjection, type ZoneProjectionOptions } from './zone';

export interface NormalizedGroupForest {
  groups: GroupRecord[];
  brokenCycles: ElementId[];
  clampedDepthIds: ElementId[];
}

export interface GroupZoomStepInput {
  group: GroupRecord;
  worldWidth: number;
  zoom: number;
  phase: GroupPhase;
  control: GroupControl;
  ancestorCollapsed: boolean;
}

export interface VisibleProjection {
  visibleNodes: Set<ElementId>;
  visibleEdges: Array<{ id: ElementId; source: ElementId; target: ElementId; aggregatedCount: number; type: string }>;
  groupFragments: Array<{ groupId: ElementId; zoneKey: string | null; frame: Rect; index: number; total: number }>;
  /** 因自身 visible=false 或祖先分组隐藏而被隐藏的节点 ID 集合 */
  hiddenNodes: Set<ElementId>;
  /** 因自身 visible=false 或祖先分组隐藏而被隐藏的分组 ID 集合 */
  hiddenGroups: Set<ElementId>;
}

/**
 * INV-GROUP-04 / PBT-GROUP：
 * 1. 外层不动点循环 + 按 id 升序扫描，对包括“8 字共享双环”在内的任意有向图保证 100% 彻底断环且排列无关；
 * 2. 深度超过 maxDepth（默认 8）的分组裁剪至第 maxDepth 层（getChainFromRoot 自带 seen 防御）。
 */
export function normalizeGroupForest(inputGroups: readonly GroupRecord[], maxDepth = 8): NormalizedGroupForest {
  const groups = inputGroups.map((g) => ({ ...g }));
  const byId = new Map<ElementId, GroupRecord>();
  for (const g of groups) byId.set(g.id, g);

  for (const g of groups) {
    if (g.parentId !== null && !byId.has(g.parentId)) {
      g.parentId = null;
    }
  }

  const brokenCycles: ElementId[] = [];
  const sortedIds = groups.map((g) => g.id).sort();

  // 不动点断环循环：每轮至少将一个环上节点的 parentId 置为 null，最多 |G| 轮必然无环
  let guard = 0;
  while (guard++ <= sortedIds.length + 1) {
    let brokeAny = false;
    for (const id of sortedIds) {
      const path: ElementId[] = [];
      const indexInPath = new Map<ElementId, number>();
      let cur: ElementId | null = id;
      while (cur !== null) {
        const hitIdx = indexInPath.get(cur);
        if (hitIdx !== undefined) {
          const cycle = path.slice(hitIdx);
          let maxId = cycle[0]!;
          for (const cid of cycle) {
            if (cid > maxId) maxId = cid;
          }
          byId.get(maxId)!.parentId = null;
          if (!brokenCycles.includes(maxId)) brokenCycles.push(maxId);
          brokeAny = true;
          break;
        }
        indexInPath.set(cur, path.length);
        path.push(cur);
        cur = byId.get(cur)?.parentId ?? null;
      }
      if (brokeAny) break; // 重新从字典序起点扫描，确保断环顺序完全确定
    }
    if (!brokeAny) break;
  }

  const clampedDepthIds: ElementId[] = [];
  const getChainFromRoot = (id: ElementId): ElementId[] => {
    const chain: ElementId[] = [];
    const seen = new Set<ElementId>();
    let cur: ElementId | null = id;
    while (cur !== null && !seen.has(cur)) {
      seen.add(cur);
      chain.push(cur);
      cur = byId.get(cur)?.parentId ?? null;
    }
    chain.reverse();
    return chain;
  };

  for (const id of sortedIds) {
    const chain = getChainFromRoot(id);
    if (chain.length > maxDepth) {
      const targetParent = chain[maxDepth - 2] ?? null;
      byId.get(id)!.parentId = targetParent;
      clampedDepthIds.push(id);
    }
  }

  return { groups, brokenCycles, clampedDepthIds };
}

export function stepGroupZoomState(input: GroupZoomStepInput): { phase: GroupPhase; control: GroupControl } {
  const { group, worldWidth, zoom, phase, control, ancestorCollapsed } = input;

  if (ancestorCollapsed) {
    const nextControl = group.expandPolicy.manualStickiness === 'ancestor-collapse' ? 'auto' : control;
    return { phase: 'collapsed', control: nextControl };
  }

  if (control === 'manual-collapsed') return { phase: 'collapsed', control };
  if (control === 'manual-expanded') return { phase: 'expanded', control };
  if (group.expandPolicy.mode === 'manual') return { phase, control };

  const screenWidth = worldWidth * zoom;
  if (screenWidth >= group.expandPolicy.expandPx) {
    return { phase: phase === 'expanded' ? 'expanded' : 'expanding', control: 'auto' };
  }
  if (screenWidth < group.expandPolicy.collapsePx) {
    return { phase: phase === 'collapsed' ? 'collapsed' : 'collapsing', control: 'auto' };
  }
  return { phase, control: 'auto' };
}

export function planDropIntoGroup(
  selectedIds: readonly ElementId[],
  targetGroupId: ElementId,
  delta: Point,
  state: EngineStateReadonly
): AtomicOp[] | null {
  const targetAncestors = new Set<ElementId>([targetGroupId, ...state.ancestorsOf(targetGroupId)]);

  for (const id of selectedIds) {
    if (targetAncestors.has(id)) return null;
  }

  const selectedGroupSet = new Set(selectedIds.filter((id) => state.getGroup(id) !== undefined));
  const hasSelectedAncestor = (parentId: ElementId | null): boolean => {
    let cur = parentId;
    while (cur !== null) {
      if (selectedGroupSet.has(cur)) return true;
      cur = state.getGroup(cur)?.parentId ?? null;
    }
    return false;
  };

  const ops: AtomicOp[] = [];
  const view = state.activeView;
  const viewState = state.getView(view);

  for (const id of selectedIds) {
    const node = state.getNode(id);
    if (node) {
      const prev = viewState?.positions[id];
      if (prev && prev[0] !== undefined && prev[1] !== undefined) {
        ops.push({ op: 'position.set', view, id, value: [prev[0] + delta.x, prev[1] + delta.y] });
      }
      if (!hasSelectedAncestor(node.groupId) && node.groupId !== targetGroupId) {
        ops.push({ op: 'node.update', id, patch: { groupId: targetGroupId } });
      }
      continue;
    }
    const grp = state.getGroup(id);
    if (grp && !hasSelectedAncestor(grp.parentId) && grp.parentId !== targetGroupId) {
      ops.push({ op: 'group.update', id, patch: { parentId: targetGroupId } });
    }
  }

  return ops;
}

/**
 * 阶段 3 §2.3：LCA 可见代表元映射、双端折叠聚合边策略与跨分区 GroupFragment 生成
 */
export function projectVisibleGraph(
  doc: TopoDocument,
  collapsedGroups: ReadonlySet<ElementId>,
  zoneOpts?: ZoneProjectionOptions
): VisibleProjection {
  const norm = normalizeGroupForest(doc.groups);
  const groupMap = new Map<ElementId, GroupRecord>(norm.groups.map((g) => [g.id, g]));

  // 计算有效隐藏分组集合（自身 visible === false 或任一祖先分组隐藏）
  const hiddenGroups = new Set<ElementId>();
  for (const g of norm.groups) {
    let cur: GroupRecord | undefined = g;
    while (cur) {
      if (cur.visible === false) {
        hiddenGroups.add(g.id);
        break;
      }
      cur = cur.parentId !== null ? groupMap.get(cur.parentId) : undefined;
    }
  }

  const repOf = new Map<ElementId, ElementId>();
  const visibleNodes = new Set<ElementId>();
  const hiddenNodes = new Set<ElementId>();
  const ancestorsOfNode = new Map<ElementId, ElementId[]>();

  for (const n of doc.graph.nodes) {
    const chain: ElementId[] = [];
    let cur = n.groupId;
    while (cur !== null) {
      chain.push(cur);
      cur = groupMap.get(cur)?.parentId ?? null;
    }
    chain.reverse();
    ancestorsOfNode.set(n.id, chain);

    if (n.visible === false || chain.some((gid) => hiddenGroups.has(gid))) {
      hiddenNodes.add(n.id);
      continue;
    }

    let collapsedRoot: ElementId | null = null;
    for (const gid of chain) {
      if (collapsedGroups.has(gid)) {
        collapsedRoot = gid;
        break;
      }
    }
    if (collapsedRoot !== null) {
      repOf.set(n.id, collapsedRoot);
    } else {
      repOf.set(n.id, n.id);
      visibleNodes.add(n.id);
    }
  }

  // 分组本身也可作为连线端点（分组↔分组、分组↔节点）：折叠时映射到最外层折叠祖先，展开时映射到自身
  for (const g of norm.groups) {
    if (hiddenGroups.has(g.id)) continue;
    const chain: ElementId[] = [];
    let cur: ElementId | null = g.id;
    while (cur !== null) {
      chain.push(cur);
      cur = groupMap.get(cur)?.parentId ?? null;
    }
    chain.reverse();
    let collapsedRoot: ElementId | null = null;
    for (const gid of chain) {
      if (collapsedGroups.has(gid)) {
        collapsedRoot = gid;
        break;
      }
    }
    repOf.set(g.id, collapsedRoot ?? g.id);
  }

  const visibleEdges: VisibleProjection['visibleEdges'] = [];
  const aggMap = new Map<
    string,
    { id: ElementId; source: ElementId; target: ElementId; aggregatedCount: number; type: string }
  >();

  for (const e of doc.graph.edges) {
    const u = repOf.get(e.source);
    const v = repOf.get(e.target);
    if (!u || !v) continue;
    if (u === v && (u !== e.source || v !== e.target)) continue;

    if (u === e.source && v === e.target) {
      visibleEdges.push({ id: e.id, source: u, target: v, aggregatedCount: 1, type: e.type });
      continue;
    }

    // 两端可能同时为不同的折叠分组：任一端为 'none' 则隐藏；任一端为 'merge-all' 则全合并
    const uPolicy = collapsedGroups.has(u) ? groupMap.get(u)?.aggregateEdges : undefined;
    const vPolicy = collapsedGroups.has(v) ? groupMap.get(v)?.aggregateEdges : undefined;
    if (uPolicy === 'none' || vPolicy === 'none') continue;
    const policy = uPolicy === 'merge-all' || vPolicy === 'merge-all' ? 'merge-all' : 'merge-by-type';

    const aggKey = policy === 'merge-all' ? `${u}->${v}` : `${u}->${v}|${e.type}`;
    const existing = aggMap.get(aggKey);
    if (existing) {
      existing.aggregatedCount += 1;
    } else {
      const entry = {
        id: `agg:${aggKey}`,
        source: u,
        target: v,
        aggregatedCount: 1,
        type: policy === 'merge-all' ? 'aggregate' : e.type,
      };
      aggMap.set(aggKey, entry);
      visibleEdges.push(entry);
    }
  }

  // 生成已展开分组的跨分区片段（T-GROUP-01）
  const groupFragments: VisibleProjection['groupFragments'] = [];
  const view = doc.views[doc.activeView];
  const positions = view?.positions ?? {};
  const activeDim = doc.activeView.startsWith('zone:')
    ? doc.zoneDimensions.find((d) => `zone:${d.id}` === doc.activeView)
    : undefined;
  const zoneProj = activeDim ? computeZoneProjection(doc, activeDim, zoneOpts) : null;

  // 预计算每个分组的子分组嵌套高度，确保父分组自动留出更大的外边距与顶栏，不与子分组标题栏重叠
  const childGroupsByParent = new Map<ElementId, ElementId[]>();
  for (const g of norm.groups) {
    if (g.parentId !== null) {
      let arr = childGroupsByParent.get(g.parentId);
      if (!arr) {
        arr = [];
        childGroupsByParent.set(g.parentId, arr);
      }
      arr.push(g.id);
    }
  }
  const subtreeHeightMemo = new Map<ElementId, number>();
  const getSubtreeHeight = (gid: ElementId): number => {
    const cached = subtreeHeightMemo.get(gid);
    if (cached !== undefined) return cached;
    const kids = childGroupsByParent.get(gid) ?? [];
    let maxH = 0;
    for (const kid of kids) {
      if (collapsedGroups.has(kid) || hiddenGroups.has(kid)) continue;
      maxH = Math.max(maxH, 1 + getSubtreeHeight(kid));
    }
    subtreeHeightMemo.set(gid, maxH);
    return maxH;
  };

  const nodeById = new Map(doc.graph.nodes.map((n) => [n.id, n]));
  const membersByGroupZone = new Map<ElementId, Map<string | null, ElementId[]>>();
  for (const n of doc.graph.nodes) {
    if (!visibleNodes.has(n.id)) continue;
    const zk = zoneProj ? (zoneProj.nodeZone.get(n.id) ?? null) : null;
    const chain = ancestorsOfNode.get(n.id) ?? [];
    for (const gid of chain) {
      let byZone = membersByGroupZone.get(gid);
      if (!byZone) {
        byZone = new Map();
        membersByGroupZone.set(gid, byZone);
      }
      let bucket = byZone.get(zk);
      if (!bucket) {
        bucket = [];
        byZone.set(zk, bucket);
      }
      bucket.push(n.id);
    }
  }

  for (const g of norm.groups) {
    if (hiddenGroups.has(g.id) || collapsedGroups.has(g.id)) continue;
    // 若任一祖先折叠，该分组亦不可见
    let hiddenByAncestor = false;
    let p = g.parentId;
    while (p !== null) {
      if (collapsedGroups.has(p)) {
        hiddenByAncestor = true;
        break;
      }
      p = groupMap.get(p)?.parentId ?? null;
    }
    if (hiddenByAncestor) continue;

    const byZone = membersByGroupZone.get(g.id) ?? new Map<string | null, ElementId[]>();
    const sortedZoneKeys = Array.from(byZone.keys()).sort((a, b) => {
      const ak = a ?? '';
      const bk = b ?? '';
      return ak < bk ? -1 : ak > bk ? 1 : 0;
    });
    const gf = view?.groupFrames?.[g.id];
    const subH = getSubtreeHeight(g.id);
    const padX = 20 + subH * 16;
    const padTop = 32 + subH * 28;
    const padBottom = 20 + subH * 14;
    const total = sortedZoneKeys.length;
    if (total === 0) {
      if (g.emptyPolicy === 'keep') {
        const frame: Rect = {
          x: gf?.offset?.x ?? 120,
          y: gf?.offset?.y ?? 120,
          width: Math.max(140, gf?.manualSize?.width ?? 220),
          height: Math.max(80, gf?.manualSize?.height ?? 120),
        };
        groupFragments.push({
          groupId: g.id,
          zoneKey: null,
          frame,
          index: 1,
          total: 1,
        });
      }
      continue;
    }
    sortedZoneKeys.forEach((zk, idx) => {
      const members = byZone.get(zk)!;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const nid of members) {
        const pos = positions[nid] ?? [0, 0];
        const rawSz = nodeById.get(nid)?.attrs?.size as { width?: unknown; height?: unknown } | undefined;
        const hw =
          typeof rawSz?.width === 'number' && Number.isFinite(rawSz.width) && rawSz.width > 0
            ? Math.max(96, rawSz.width) * 0.5
            : 80;
        const hh =
          typeof rawSz?.height === 'number' && Number.isFinite(rawSz.height) && rawSz.height > 0
            ? Math.max(44, rawSz.height) * 0.5
            : 32;
        minX = Math.min(minX, pos[0] - hw);
        minY = Math.min(minY, pos[1] - hh);
        maxX = Math.max(maxX, pos[0] + hw);
        maxY = Math.max(maxY, pos[1] + hh);
      }
      const autoFrame: Rect = Number.isFinite(minX)
        ? {
            x: minX - padX,
            y: minY - padTop,
            width: maxX - minX + padX * 2,
            height: maxY - minY + padTop + padBottom,
          }
        : { x: 0, y: 0, width: 160, height: 80 };

      const frame: Rect =
        total === 1 && gf?.offset && gf?.manualSize
          ? {
              x: gf.offset.x,
              y: gf.offset.y,
              width: Math.max(140, gf.manualSize.width),
              height: Math.max(80, gf.manualSize.height),
            }
          : autoFrame;

      groupFragments.push({
        groupId: g.id,
        zoneKey: zk,
        frame,
        index: idx + 1,
        total,
      });
    });
  }

  return { visibleNodes, visibleEdges, groupFragments, hiddenNodes, hiddenGroups };
}
