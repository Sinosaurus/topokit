import type { ElementId, Point, Rect, TopoDocument, TopoEngineInstance } from '@nova-cbb/topo-core';
import { pointInRect, type HitHandle, type RgbaFloat } from '@nova-cbb/topo-scene';

export const DETACH_MARGIN = 4;
export const C2D_AFFINE_CACHE_MIN_NODES = 150;
export const DRAG_STATIC_CACHE_MIN_NODES = 120;
export const TRANSPARENT_RGBA: RgbaFloat = [0, 0, 0, 0];
export const MIN_NODE_W = 96;
export const MIN_NODE_H = 44;
export const MIN_GROUP_W = 140;
export const MIN_GROUP_H = 80;

export const RESIZE_CURSORS: readonly string[] = [
  'nwse-resize',
  'ns-resize',
  'nesw-resize',
  'ew-resize',
  'nwse-resize',
  'ns-resize',
  'nesw-resize',
  'ew-resize',
];

export function buildResizeHandles(id: ElementId, r: Rect, includeMidpoints = true): HitHandle[] {
  const mx = r.x + r.width * 0.5;
  const my = r.y + r.height * 0.5;
  const x2 = r.x + r.width;
  const y2 = r.y + r.height;
  const pts: Array<{ index: number; pos: Point }> = [
    { index: 0, pos: { x: r.x, y: r.y } },
    { index: 1, pos: { x: mx, y: r.y } },
    { index: 2, pos: { x: x2, y: r.y } },
    { index: 3, pos: { x: x2, y: my } },
    { index: 4, pos: { x: x2, y: y2 } },
    { index: 5, pos: { x: mx, y: y2 } },
    { index: 6, pos: { x: r.x, y: y2 } },
    { index: 7, pos: { x: r.x, y: my } },
  ];
  const filtered = includeMidpoints ? pts : pts.filter(p => p.index % 2 === 0);
  return filtered.map(({ index, pos }) => ({ kind: 'resize-handle', id, index, pos }));
}

export function computeResizedRect(
  start: Rect,
  handleIndex: number,
  dx: number,
  dy: number,
  minW: number,
  minH: number,
  gridSnap?: number
): Rect {
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;

  const snap = (v: number) => (gridSnap && gridSnap > 1 ? Math.round(v / gridSnap) * gridSnap : Math.round(v));

  // 0:nw, 1:n, 2:ne, 3:e, 4:se, 5:s, 6:sw, 7:w
  if (handleIndex === 0 || handleIndex === 6 || handleIndex === 7) {
    left = Math.min(right - minW, snap(start.x + dx));
  }
  if (handleIndex === 2 || handleIndex === 3 || handleIndex === 4) {
    right = Math.max(left + minW, snap(start.x + start.width + dx));
  }
  if (handleIndex === 0 || handleIndex === 1 || handleIndex === 2) {
    top = Math.min(bottom - minH, snap(start.y + dy));
  }
  if (handleIndex === 4 || handleIndex === 5 || handleIndex === 6) {
    bottom = Math.max(top + minH, snap(start.y + start.height + dy));
  }

  return {
    x: left,
    y: top,
    width: Math.max(minW, right - left),
    height: Math.max(minH, bottom - top),
  };
}

export function withAlpha(c: RgbaFloat, mul: number): RgbaFloat {
  return [c[0], c[1], c[2], Math.max(0, Math.min(1, c[3] * mul))];
}

export const EXTERNAL_STUB_PREFIX = '__ext__:';

export function collectGroupDescendantNodes(engine: TopoEngineInstance, groupId: ElementId): ElementId[] {
  const out: ElementId[] = [];
  const queue: ElementId[] = [groupId];
  const seen = new Set<ElementId>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    const ch = engine.state.childrenOf(cur);
    for (const nid of ch.nodes) out.push(nid);
    for (const subG of ch.groups) queue.push(subG);
  }
  return out;
}

export function collectGroupDescendantGroups(engine: TopoEngineInstance, groupId: ElementId): ElementId[] {
  const out: ElementId[] = [];
  const queue: ElementId[] = [groupId];
  const seen = new Set<ElementId>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    out.push(cur);
    const ch = engine.state.childrenOf(cur);
    for (const subG of ch.groups) queue.push(subG);
  }
  return out;
}

export function pointInsideRect(pt: Point, r: Rect, margin = 0): boolean {
  if (margin === 0) return pointInRect(pt, r);
  return (
    pt.x >= r.x - margin &&
    pt.x <= r.x + r.width + margin &&
    pt.y >= r.y - margin &&
    pt.y <= r.y + r.height + margin
  );
}

export function isOnGroupBorder(pt: Point, r: Rect, band: number): boolean {
  if (!pointInsideRect(pt, r, band)) return false;
  return (
    Math.abs(pt.x - r.x) <= band ||
    Math.abs(pt.x - (r.x + r.width)) <= band ||
    Math.abs(pt.y - r.y) <= band ||
    Math.abs(pt.y - (r.y + r.height)) <= band
  );
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

/** 若当前视图启用了基于属性值的分区维度，返回其属性路径（如 attrs.xxx），否则返回 null */
export function getActiveAttrZonePath(doc: TopoDocument): string | null {
  if (!doc.activeView.startsWith('zone:')) return null;
  const dimId = doc.activeView.slice(5);
  const dim = doc.zoneDimensions.find(d => d.id === dimId);
  if (!dim || dim.resolver.resolver !== 'attr-value') return null;
  const path = dim.resolver.params?.path;
  return typeof path === 'string' && path.trim().length > 0 ? path.trim() : null;
}

/** 当前激活的属性分区维度是否允许节点拖出分区独立存在于画布（unmatched === 'outside'） */
export function canDetachFromActiveZone(doc: TopoDocument): boolean {
  if (!doc.activeView.startsWith('zone:')) return false;
  const dimId = doc.activeView.slice(5);
  const dim = doc.zoneDimensions.find(d => d.id === dimId);
  return Boolean(dim && dim.resolver.resolver === 'attr-value' && dim.unmatched === 'outside');
}

import { clonePlain } from '@nova-cbb/topo-core';

/** 属性路径写入（优先使用 structuredClone，自动兼容老版本与 Vue Proxy） */
export function setAttrByPath(
  attrs: Record<string, unknown>,
  path: string,
  value: unknown
): Record<string, unknown> {
  const clone = clonePlain(attrs ?? {});
  const clean = path.startsWith('attrs.') ? path.slice(6) : path;
  const parts = clean.split('.').filter(Boolean);
  if (parts.length === 0) return clone;
  let cur: Record<string, unknown> = clone;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!;
    const next = cur[key];
    if (!next || typeof next !== 'object' || Array.isArray(next)) {
      cur[key] = {};
    }
    cur = cur[key] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]!] = value;
  return clone;
}

/** 计算折叠分组卡片中心点（空分组时回退至 groupFrames 或默认空分组坐标，确保空分组折叠后仍可见可展开） */
export function resolveCollapsedGroupCenter(params: {
  descIds: readonly ElementId[];
  positions: Record<string, [number, number]>;
  groupFrame?: { offset?: Point; manualSize?: { width: number; height: number } };
  dragOffset?: Point | null;
}): Point {
  const { descIds, positions, groupFrame, dragOffset } = params;
  let cx: number;
  let cy: number;
  if (descIds.length > 0) {
    let sx = 0;
    let sy = 0;
    for (const mid of descIds) {
      const mp = positions[mid] ?? [0, 0];
      sx += mp[0];
      sy += mp[1];
    }
    cx = sx / descIds.length;
    cy = sy / descIds.length;
  } else {
    const fx = groupFrame?.offset?.x ?? 120;
    const fy = groupFrame?.offset?.y ?? 120;
    const fw = Math.max(MIN_GROUP_W, groupFrame?.manualSize?.width ?? 220);
    const fh = Math.max(MIN_GROUP_H, groupFrame?.manualSize?.height ?? 120);
    cx = fx + fw * 0.5;
    cy = fy + fh * 0.5;
  }
  if (dragOffset) {
    cx += dragOffset.x;
    cy += dragOffset.y;
  }
  return { x: cx, y: cy };
}

