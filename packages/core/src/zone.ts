import type {
  AttrPath,
  AttrValue,
  ElementId,
  GroupRecord,
  NodeRecord,
  Point,
  TopoDocument,
  ZoneDimensionDefinition,
  ZoneInstance,
  ZoneProjection,
} from '../../../spec/topo-protocol';
import { evaluateFilterExpr, type FilterPredicateLookup } from './validation';

/**
 * O(|V| + |G|) 计算文档中因自身 visible=false 或祖先分组隐藏而有效隐藏的节点与分组集合。
 * 内置父链环路保护，供分区投影、寻路、搜索、动态图例等子系统统一复用。
 */
export function computeEffectiveHiddenSets(doc: TopoDocument): {
  hiddenNodes: Set<ElementId>;
  hiddenGroups: Set<ElementId>;
} {
  const groupMap = new Map<ElementId, GroupRecord>(doc.groups.map((g) => [g.id, g]));
  const hiddenGroups = new Set<ElementId>();
  const groupVisMemo = new Map<ElementId, boolean>();

  const isGroupHidden = (gid: ElementId): boolean => {
    const cached = groupVisMemo.get(gid);
    if (cached !== undefined) return cached;
    const seen = new Set<ElementId>();
    let cur: GroupRecord | undefined = groupMap.get(gid);
    let hidden = false;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (cur.visible === false) {
        hidden = true;
        break;
      }
      if (cur.parentId === null) break;
      const parentCached = groupVisMemo.get(cur.parentId);
      if (parentCached !== undefined) {
        hidden = parentCached;
        break;
      }
      cur = groupMap.get(cur.parentId);
    }
    groupVisMemo.set(gid, hidden);
    if (hidden) hiddenGroups.add(gid);
    return hidden;
  };

  for (const g of doc.groups) {
    isGroupHidden(g.id);
  }

  const hiddenNodes = new Set<ElementId>();
  for (const n of doc.graph.nodes) {
    if (n.visible === false || (n.groupId !== null && isGroupHidden(n.groupId))) {
      hiddenNodes.add(n.id);
    }
  }
  return { hiddenNodes, hiddenGroups };
}

export type PluginZoneResolverResult =
  | string
  | { readonly zoneKey: string; readonly label?: string }
  | null
  | undefined;

export type PluginZoneResolverFn = (
  node: NodeRecord,
  params: Readonly<Record<string, AttrValue>>,
  doc: TopoDocument
) => PluginZoneResolverResult;

export interface ZoneProjectionOptions {
  readonly zoneResolvers?:
    | ReadonlyMap<string, PluginZoneResolverFn>
    | ((name: string) => PluginZoneResolverFn | undefined);
  readonly filterFns?: FilterPredicateLookup;
  /** 是否将 visible=false 或父分组隐藏的节点仍纳入分区统计（默认 false，仅统计可见拓扑） */
  readonly includeHidden?: boolean;
}

export interface ZonePushResult {
  offsets: Map<string, Point>;
  lockedOverlaps: Array<[string, string]>;
}

export function readAttrPath(node: NodeRecord, path: AttrPath): AttrValue | undefined {
  if (path === 'id') return node.id;
  if (path === 'type') return node.type;
  if (path === 'label') return node.label ?? null;
  if (!path.startsWith('attrs.')) return undefined;
  const parts = path.slice(6).split('.');
  let cur: unknown = node.attrs;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur as AttrValue | undefined;
}

export function computeZoneProjection(
  doc: TopoDocument,
  dimension: ZoneDimensionDefinition,
  options?: ZoneProjectionOptions
): ZoneProjection {
  const zones = new Map<string, ZoneInstance>();
  const nodeZone = new Map<ElementId, string | null>();
  const hiddenNodes = new Set<ElementId>();
  const orderRank = new Map<string, number>();
  if (dimension.zoneOrder) {
    dimension.zoneOrder.forEach((k, i) => orderRank.set(k, i));
  }

  const ensureZone = (key: string, label: string, isOther: boolean): ZoneInstance => {
    let z = zones.get(key);
    if (!z) {
      z = {
        id: `${dimension.id}:${key}`,
        key,
        dimensionId: dimension.id,
        label,
        nodeIds: new Set<ElementId>(),
        frame: { x: 0, y: 0, width: 0, height: 0 },
        contentBounds: { x: 0, y: 0, width: 0, height: 0 },
        locked: false,
        isOther,
      };
      zones.set(key, z);
    }
    return z;
  };

  if (dimension.emptyPolicy === 'keep-empty' && dimension.zoneOrder) {
    for (const k of dimension.zoneOrder) ensureZone(k, k, false);
  }

  const explicitHiddenNodes = options?.includeHidden ? null : computeEffectiveHiddenSets(doc).hiddenNodes;

  for (const node of doc.graph.nodes) {
    if (explicitHiddenNodes?.has(node.id)) {
      hiddenNodes.add(node.id);
      nodeZone.set(node.id, null);
      continue;
    }
    let matchedKey: string | null = null;
    let customLabel: string | undefined;

    if (dimension.resolver.resolver === 'attr-value') {
      const raw = readAttrPath(node, dimension.resolver.params.path);
      const norm = dimension.resolver.params.normalize ?? 'none';
      const normalizeStr = (v: string) =>
        norm === 'lowercase' ? v.trim().toLowerCase() : norm === 'trim' ? v.trim() : v;

      if (Array.isArray(raw)) {
        const candidates = raw.filter((v) => v !== null && v !== undefined).map((v) => normalizeStr(String(v)));
        if (candidates.length > 0) {
          if (dimension.multiValue === 'highest-priority' && orderRank.size > 0) {
            candidates.sort((a, b) => {
              const ra = orderRank.get(a) ?? Number.MAX_SAFE_INTEGER;
              const rb = orderRank.get(b) ?? Number.MAX_SAFE_INTEGER;
              return ra !== rb ? ra - rb : a.localeCompare(b);
            });
          }
          matchedKey = candidates[0]!;
        }
      } else if (raw !== undefined && raw !== null) {
        matchedKey = normalizeStr(String(raw));
      }
      if (matchedKey !== null) customLabel = dimension.resolver.params.labels?.[matchedKey];
    } else if (dimension.resolver.resolver === 'attr-range') {
      const raw = readAttrPath(node, dimension.resolver.params.path);
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        const breaks = dimension.resolver.params.breaks;
        let bucket = breaks.length;
        for (let i = 0; i < breaks.length; i++) {
          if (raw < breaks[i]!) {
            bucket = i;
            break;
          }
        }
        matchedKey = dimension.resolver.params.labels?.[bucket] ?? `range-${bucket}`;
      }
    } else if (dimension.resolver.resolver === 'expression') {
      for (const rule of dimension.resolver.params.rules) {
        if (evaluateFilterExpr(rule.when, node, { kind: 'node', filterFns: options?.filterFns })) {
          matchedKey = rule.zoneKey;
          customLabel = rule.label;
          break;
        }
      }
    } else {
      const lookup = options?.zoneResolvers;
      const customFn =
        typeof lookup === 'function' ? lookup(dimension.resolver.resolver) : lookup?.get(dimension.resolver.resolver);
      if (customFn) {
        const res = customFn(node, dimension.resolver.params, doc);
        if (typeof res === 'string' && res.length > 0) {
          matchedKey = res;
        } else if (res && typeof res === 'object' && res.zoneKey) {
          matchedKey = res.zoneKey;
          customLabel = res.label;
        }
      }
    }

    if (matchedKey === null) {
      if (dimension.unmatched === 'hidden') {
        hiddenNodes.add(node.id);
        nodeZone.set(node.id, null);
      } else if (dimension.unmatched === 'outside') {
        nodeZone.set(node.id, null);
      } else {
        const z = ensureZone('__other__', dimension.otherZoneLabel ?? 'Other', true);
        (z.nodeIds as Set<ElementId>).add(node.id);
        nodeZone.set(node.id, '__other__');
      }
    } else {
      const z = ensureZone(matchedKey, customLabel ?? matchedKey, false);
      (z.nodeIds as Set<ElementId>).add(node.id);
      nodeZone.set(node.id, matchedKey);
    }
  }

  // maxZones 尾部折叠：按节点数降序保留前 maxZones - 1 个非 __other__ 分区，其余合并入 __other__
  const maxZones = dimension.resolver.resolver === 'attr-value' ? dimension.resolver.params.maxZones : undefined;
  if (maxZones !== undefined && maxZones >= 2) {
    const nonOther = Array.from(zones.values()).filter((z) => !z.isOther);
    if (nonOther.length + (zones.has('__other__') ? 1 : 0) > maxZones) {
      nonOther.sort((a, b) =>
        b.nodeIds.size !== a.nodeIds.size ? b.nodeIds.size - a.nodeIds.size : a.key.localeCompare(b.key)
      );
      const keepCount = maxZones - 1;
      const toFold = nonOther.slice(keepCount);
      if (toFold.length > 0) {
        const otherZone = ensureZone('__other__', dimension.otherZoneLabel ?? 'Other', true);
        for (const z of toFold) {
          for (const nid of z.nodeIds) {
            (otherZone.nodeIds as Set<ElementId>).add(nid);
            nodeZone.set(nid, '__other__');
          }
          zones.delete(z.key);
        }
      }
    }
  }

  if (dimension.emptyPolicy === 'remove') {
    for (const [k, z] of zones) {
      if (z.nodeIds.size === 0) zones.delete(k);
    }
  }

  return {
    dimensionId: dimension.id,
    zones,
    nodeZone,
    hiddenNodes,
    revision: doc.meta.revision,
  };
}

interface AxisConstraint {
  pairKey: string;
  u: number;
  v: number;
  dist: number;
}

function solve1DWithFixed(
  x0: number[],
  weights: number[],
  fixed: boolean[],
  constraints: AxisConstraint[]
): { solved: number[]; violatedPairs: string[] } {
  const x = x0.slice();
  if (constraints.length === 0) return { solved: x, violatedPairs: [] };

  const maxIter = Math.max(96, constraints.length * 24);
  for (let iter = 0; iter < maxIter; iter++) {
    let maxViolation = 0;
    for (const c of constraints) {
      const gap = x[c.v]! - x[c.u]!;
      const violation = c.dist - gap;
      if (violation <= 1e-6) continue;
      if (violation > maxViolation) maxViolation = violation;

      const uFixed = fixed[c.u]!;
      const vFixed = fixed[c.v]!;
      if (uFixed && vFixed) continue;

      if (uFixed) {
        x[c.v] = x[c.u]! + c.dist;
      } else if (vFixed) {
        x[c.u] = x[c.v]! - c.dist;
      } else {
        const wu = weights[c.u]!;
        const wv = weights[c.v]!;
        const invSum = 1 / (wu + wv);
        x[c.u] = x[c.u]! - violation * (wv * invSum);
        x[c.v] = x[c.v]! + violation * (wu * invSum);
      }
    }
    if (maxViolation <= 1e-5) break;
  }

  // 检测因双锁定分区夹死而无法在该轴满足的残余违约对
  const violatedPairs: string[] = [];
  for (const c of constraints) {
    if (x[c.v]! - x[c.u]! < c.dist - 1e-2) {
      violatedPairs.push(c.pairKey);
    }
  }
  return { solved: x, violatedPairs };
}

/**
 * 阶段 3 §2.2.1：分区 VPSC 防重叠推开算法
 * - 锁定分区作为固定常量变量（fixed[i] === true，零位移）
 * - 自动检测双锁定夹死并换轴逃逸（X 夹死自动转 Y，Y 夹死自动转 X）
 */
export function resolveZoneOverlapsVpsc(zones: ZoneInstance[], gap: number): ZonePushResult {
  const n = zones.length;
  const origX = zones.map((z) => z.frame.x + z.frame.width * 0.5);
  const origY = zones.map((z) => z.frame.y + z.frame.height * 0.5);
  const cx = origX.slice();
  const cy = origY.slice();
  const fixed = zones.map((z) => z.locked);
  const weights = zones.map((z) => Math.max(1, z.nodeIds.size));

  const xConstraintMap = new Map<string, AxisConstraint>();
  const yConstraintMap = new Map<string, AxisConstraint>();
  const blockedOnX = new Set<string>();
  const blockedOnY = new Set<string>();

  const makeYConstraint = (i: number, j: number, pairKey: string): AxisConstraint => {
    const reqDy = (zones[i]!.frame.height + zones[j]!.frame.height) * 0.5 + gap;
    const useOrigOrder = !fixed[i] && !fixed[j];
    const dy = useOrigOrder ? origY[j]! - origY[i]! : cy[j]! - cy[i]!;
    const top = dy > 0 || (dy === 0 && i < j) ? i : j;
    const bottom = top === i ? j : i;
    return { pairKey, u: top, v: bottom, dist: reqDy };
  };

  const makeXConstraint = (i: number, j: number, pairKey: string): AxisConstraint => {
    const reqDx = (zones[i]!.frame.width + zones[j]!.frame.width) * 0.5 + gap;
    const useOrigOrder = !fixed[i] && !fixed[j];
    const dx = useOrigOrder ? origX[j]! - origX[i]! : cx[j]! - cx[i]!;
    const left = dx > 0 || (dx === 0 && i < j) ? i : j;
    const right = left === i ? j : i;
    return { pairKey, u: left, v: right, dist: reqDx };
  };

  const maxRounds = Math.max(14, n * 4);
  for (let round = 0; round < maxRounds; round++) {
    let overlapCount = 0;
    let addedConstraint = false;

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (fixed[i] && fixed[j]) continue;
        const reqDx = (zones[i]!.frame.width + zones[j]!.frame.width) * 0.5 + gap;
        const reqDy = (zones[i]!.frame.height + zones[j]!.frame.height) * 0.5 + gap;
        const dx = cx[j]! - cx[i]!;
        const dy = cy[j]! - cy[i]!;
        const penX = reqDx - Math.abs(dx);
        const penY = reqDy - Math.abs(dy);
        if (penX <= 1e-4 || penY <= 1e-4) continue;

        overlapCount++;
        const pairKey = `${i}|${j}`;
        if (xConstraintMap.has(pairKey) || yConstraintMap.has(pairKey)) continue;

        const preferX = (penX <= penY && !blockedOnX.has(pairKey)) || blockedOnY.has(pairKey);
        if (preferX && !blockedOnX.has(pairKey)) {
          xConstraintMap.set(pairKey, makeXConstraint(i, j, pairKey));
          addedConstraint = true;
        } else if (!blockedOnY.has(pairKey)) {
          yConstraintMap.set(pairKey, makeYConstraint(i, j, pairKey));
          addedConstraint = true;
        }
      }
    }

    if (overlapCount === 0) break;

    // 始终基于初始理想位置 origX/origY 在当前累积约束集上求解最小扰动，避免错误轴的历史漂移污染
    const resX = solve1DWithFixed(origX, weights, fixed, Array.from(xConstraintMap.values()));
    const resY = solve1DWithFixed(origY, weights, fixed, Array.from(yConstraintMap.values()));

    for (let i = 0; i < n; i++) {
      if (!fixed[i]) {
        cx[i] = resX.solved[i]!;
        cy[i] = resY.solved[i]!;
      }
    }

    // 双锁定夹死自动换轴：若某约束在 X 轴无法满足且 Y 轴未封死，将其迁移至 Y 轴下一轮重解
    let migrated = false;
    for (const pk of resX.violatedPairs) {
      xConstraintMap.delete(pk);
      blockedOnX.add(pk);
      if (!blockedOnY.has(pk)) {
        const [iStr, jStr] = pk.split('|');
        yConstraintMap.set(pk, makeYConstraint(Number(iStr), Number(jStr), pk));
        migrated = true;
      }
    }
    for (const pk of resY.violatedPairs) {
      yConstraintMap.delete(pk);
      blockedOnY.add(pk);
      if (!blockedOnX.has(pk)) {
        const [iStr, jStr] = pk.split('|');
        xConstraintMap.set(pk, makeXConstraint(Number(iStr), Number(jStr), pk));
        migrated = true;
      }
    }
    if (migrated) continue;
    if (!addedConstraint) break;
  }

  const offsets = new Map<string, Point>();
  for (let i = 0; i < n; i++) {
    const dx = cx[i]! - origX[i]!;
    const dy = cy[i]! - origY[i]!;
    if (!fixed[i] && (Math.abs(dx) > 1e-5 || Math.abs(dy) > 1e-5)) {
      zones[i]!.frame.x += dx;
      zones[i]!.frame.y += dy;
      offsets.set(zones[i]!.id, { x: dx, y: dy });
    }
  }

  const lockedOverlaps: Array<[string, string]> = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = zones[i]!.frame;
      const b = zones[j]!.frame;
      const sepX = a.x + a.width + gap <= b.x + 1e-3 || b.x + b.width + gap <= a.x + 1e-3;
      const sepY = a.y + a.height + gap <= b.y + 1e-3 || b.y + b.height + gap <= a.y + 1e-3;
      if (!sepX && !sepY) lockedOverlaps.push([zones[i]!.id, zones[j]!.id]);
    }
  }

  return { offsets, lockedOverlaps };
}
