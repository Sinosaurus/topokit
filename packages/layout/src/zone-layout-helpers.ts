// FF-02: @kaiyangjs/layout 对 @kaiyangjs/core 只允许 import type
import type {
  ElementId,
  GroupRecord,
  NodeRecord,
  Point,
  Rect,
  TopoDocument,
  Vec2,
  ZoneDimensionDefinition,
} from '@kaiyangjs/core';
import type { BatchLayoutOptions } from './batch-algorithms';

export interface ZoneBlockItem {
  key: string;
  localPos: Record<ElementId, Vec2>;
  width: number;
  height: number;
  weight: number;
}

export function readRawAttrByPath(node: NodeRecord, rawPath: string): unknown {
  if (rawPath === 'id') return node.id;
  if (rawPath === 'type') return node.type;
  if (rawPath === 'label') return node.label ?? null;
  const clean = rawPath.startsWith('attrs.') ? rawPath.slice(6) : rawPath;
  const parts = clean.split('.');
  let cur: unknown = node.attrs;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function collectVisibleLayoutNodes(doc: TopoDocument, includeHidden?: boolean): NodeRecord[] {
  if (includeHidden) return doc.graph.nodes.slice();
  const groupMap = new Map<ElementId, GroupRecord>(doc.groups.map((g) => [g.id, g]));
  const hiddenGroupMemo = new Map<ElementId, boolean>();
  const isGroupHidden = (gid: ElementId): boolean => {
    const cached = hiddenGroupMemo.get(gid);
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
      cur = cur.parentId !== null ? groupMap.get(cur.parentId) : undefined;
    }
    hiddenGroupMemo.set(gid, hidden);
    return hidden;
  };
  return doc.graph.nodes.filter((n) => n.visible !== false && (n.groupId === null || !isGroupHidden(n.groupId)));
}

export function lookupInjectedZone(
  nodeZones: BatchLayoutOptions['nodeZones'],
  nodeId: ElementId
): { found: boolean; zoneKey: string | null } {
  if (!nodeZones) return { found: false, zoneKey: null };
  if (nodeZones instanceof Map || typeof (nodeZones as ReadonlyMap<ElementId, string | null>).get === 'function') {
    const m = nodeZones as ReadonlyMap<ElementId, string | null>;
    if (!m.has(nodeId)) return { found: true, zoneKey: null };
    return { found: true, zoneKey: m.get(nodeId) ?? null };
  }
  const rec = nodeZones as Readonly<Record<ElementId, string | null>>;
  if (!(nodeId in rec)) return { found: true, zoneKey: null };
  return { found: true, zoneKey: rec[nodeId] ?? null };
}

export function resolveLocalNodeZoneKey(node: NodeRecord, dim: ZoneDimensionDefinition): string | null {
  const orderRank = new Map<string, number>();
  dim.zoneOrder?.forEach((k, idx) => orderRank.set(k, idx));

  if (dim.resolver.resolver === 'attr-value') {
    const raw = readRawAttrByPath(node, dim.resolver.params.path);
    const norm = dim.resolver.params.normalize ?? 'none';
    const normalizeStr = (v: string) =>
      norm === 'lowercase' ? v.trim().toLowerCase() : norm === 'trim' ? v.trim() : v;

    if (Array.isArray(raw)) {
      const candidates = raw
        .filter((v) => v !== null && v !== undefined && String(v).length > 0)
        .map((v) => normalizeStr(String(v)));
      if (candidates.length === 0) return null;
      if (dim.multiValue === 'highest-priority' && orderRank.size > 0) {
        candidates.sort((a, b) => {
          const ra = orderRank.get(a) ?? Number.MAX_SAFE_INTEGER;
          const rb = orderRank.get(b) ?? Number.MAX_SAFE_INTEGER;
          if (ra !== rb) return ra - rb;
          return a < b ? -1 : a > b ? 1 : 0;
        });
      }
      return candidates[0] ?? null;
    }
    if (raw !== undefined && raw !== null && String(raw).length > 0) {
      return normalizeStr(String(raw));
    }
    return null;
  }

  if (dim.resolver.resolver === 'attr-range') {
    const raw = readRawAttrByPath(node, dim.resolver.params.path);
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      const breaks = dim.resolver.params.breaks;
      let bucket = breaks.length;
      for (let i = 0; i < breaks.length; i++) {
        if (raw < breaks[i]!) {
          bucket = i;
          break;
        }
      }
      return dim.resolver.params.labels?.[bucket] ?? `range-${bucket}`;
    }
  }
  return null;
}

export function packTreemapBlocks(blocks: readonly ZoneBlockItem[], origin: Point, gap: number): Map<string, Point> {
  const placements = new Map<string, Point>();
  if (blocks.length === 0) return placements;
  if (blocks.length === 1) {
    placements.set(blocks[0]!.key, { x: origin.x, y: origin.y });
    return placements;
  }

  const totalNaturalArea = blocks.reduce((acc, b) => acc + (b.width + gap) * (b.height + gap), 0);
  const targetW = Math.max(480, Math.sqrt(totalNaturalArea * 1.38));
  const targetH = Math.max(360, totalNaturalArea / targetW);

  const sorted = [...blocks].sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });

  const subdivide = (items: ZoneBlockItem[], rect: Rect): void => {
    if (items.length === 0) return;
    if (items.length === 1) {
      placements.set(items[0]!.key, { x: rect.x, y: rect.y });
      return;
    }
    const totalW = items.reduce((s, it) => s + it.weight, 0) || 1;
    let acc = 0;
    let splitIdx = 1;
    let bestDiff = Infinity;
    for (let i = 1; i < items.length; i++) {
      acc += items[i - 1]!.weight;
      const diff = Math.abs(acc / totalW - 0.5);
      if (diff < bestDiff) {
        bestDiff = diff;
        splitIdx = i;
      }
    }
    const leftWeight = items.slice(0, splitIdx).reduce((s, it) => s + it.weight, 0);
    const ratio = Math.max(0.2, Math.min(0.8, leftWeight / totalW));
    const leftItems = items.slice(0, splitIdx);
    const rightItems = items.slice(splitIdx);

    if (rect.width >= rect.height) {
      const w1 = Math.max(120, rect.width * ratio - gap * 0.5);
      subdivide(leftItems, { x: rect.x, y: rect.y, width: w1, height: rect.height });
      subdivide(rightItems, {
        x: rect.x + w1 + gap,
        y: rect.y,
        width: Math.max(120, rect.width - w1 - gap),
        height: rect.height,
      });
    } else {
      const h1 = Math.max(100, rect.height * ratio - gap * 0.5);
      subdivide(leftItems, { x: rect.x, y: rect.y, width: rect.width, height: h1 });
      subdivide(rightItems, {
        x: rect.x,
        y: rect.y + h1 + gap,
        width: rect.width,
        height: Math.max(100, rect.height - h1 - gap),
      });
    }
  };

  subdivide(sorted, { x: origin.x, y: origin.y, width: targetW, height: targetH });

  const boxes = sorted.map((b) => {
    const pt = placements.get(b.key) ?? origin;
    return { key: b.key, x: pt.x, y: pt.y, w: b.width, h: b.height };
  });
  for (let pass = 0; pass < 20; pass++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const acx = a.x + a.w * 0.5;
        const acy = a.y + a.h * 0.5;
        const bcx = b.x + b.w * 0.5;
        const bcy = b.y + b.h * 0.5;
        const reqDx = (a.w + b.w) * 0.5 + gap;
        const reqDy = (a.h + b.h) * 0.5 + gap;
        const dx = bcx - acx;
        const dy = bcy - acy;
        const penX = reqDx - Math.abs(dx);
        const penY = reqDy - Math.abs(dy);
        if (penX <= 0.5 || penY <= 0.5) continue;
        moved = true;
        if (penX <= penY) {
          if (dx >= 0) b.x += penX;
          else a.x += penX;
        } else {
          if (dy >= 0) b.y += penY;
          else a.y += penY;
        }
      }
    }
    if (!moved) break;
  }
  for (const bx of boxes) {
    placements.set(bx.key, { x: bx.x, y: bx.y });
  }
  return placements;
}
