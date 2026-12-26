import type { ElementId, HitTarget, HitTargetKind, Point, Rect } from '@kaiyangjs/core';
import { rotatePointAround } from './port-layout';

export interface HitHandle {
  kind: Extract<
    HitTargetKind,
    'overlay-handle' | 'edge-bend' | 'edge-endpoint' | 'resize-handle' | 'connect-handle' | 'rotate-handle' | 'port'
  >;
  id: ElementId;
  /** port 命中时记录端口 ID，存入 HitTarget.primitiveId */
  primitiveId?: string;
  index?: number;
  pos: Point;
}

export interface PickableNode {
  id: ElementId;
  bounds: Rect;
  shape: 'rect' | 'round-rect' | 'circle' | 'diamond' | 'hexagon';
  cornerRadius?: number;
  /** 节点顺时针旋转角度（度） */
  rotation?: number;
  zIndex: number;
  pickable: boolean;
  isCollapsedGroup?: boolean;
  /** 折叠态分组卡片右上角展开图标命中热区 */
  toggleRect?: Rect;
  /** 下钻视图中保留的外部连线代理端点 */
  isExternalStub?: boolean;
  /** 外部代理端点对应的原始外部节点 ID */
  externalTargetId?: ElementId;
  /** 外部代理端点展示标签 */
  externalLabel?: string;
  subPrimitives?: Array<{ id: string; bounds: Rect }>;
}

export interface PickableGroup {
  id: ElementId;
  frame: Rect;
  headerRect: Rect;
  toggleRect: Rect;
  depth: number;
  zIndex?: number;
  pickable: boolean;
  badges?: Array<{ id: string; bounds: Rect }>;
}

export interface PickableZone {
  id: ElementId;
  frame: Rect;
  titleRect: Rect;
}

export interface PickableEdge {
  id: ElementId;
  curveKind: 0 | 1 | 2;
  /** [x0,y0, x1,y1, ...] */
  points: Float32Array;
  width: number;
  zIndex: number;
  pickable: boolean;
  labelBounds?: Rect;
}

export interface PickableSceneSnapshot {
  handles: HitHandle[];
  nodes: PickableNode[];
  edges: PickableEdge[];
  groups?: PickableGroup[];
  zones?: PickableZone[];
}

const HANDLE_PRIORITY: Record<HitHandle['kind'], number> = {
  'rotate-handle': 7,
  'resize-handle': 6,
  port: 5,
  'connect-handle': 4,
  'overlay-handle': 3,
  'edge-bend': 2,
  'edge-endpoint': 1,
};

export function pointInRect(pt: Point, r: Rect): boolean {
  return pt.x >= r.x && pt.x <= r.x + r.width && pt.y >= r.y && pt.y <= r.y + r.height;
}

function pointInShape(pt: Point, bounds: Rect, shape: PickableNode['shape'], cornerRadius = 0): boolean {
  const hx = bounds.width * 0.5;
  const hy = bounds.height * 0.5;
  if (hx <= 0 || hy <= 0) return false;
  const cx = bounds.x + hx;
  const cy = bounds.y + hy;
  const qx = Math.abs(pt.x - cx);
  const qy = Math.abs(pt.y - cy);

  switch (shape) {
    case 'rect':
      return qx <= hx && qy <= hy;
    case 'round-rect': {
      const r = Math.min(cornerRadius, hx, hy);
      const dx = Math.max(qx - hx + r, 0);
      const dy = Math.max(qy - hy + r, 0);
      return dx * dx + dy * dy <= r * r;
    }
    case 'circle': {
      const nx = qx / hx;
      const ny = qy / hy;
      return nx * nx + ny * ny <= 1;
    }
    case 'diamond':
      return qx / hx + qy / hy <= 1;
    case 'hexagon':
      return qy <= hy && qx / hx + 0.5 * (qy / hy) <= 1;
  }
}

function distToSegment(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(px - x0, py - y0);
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / lenSq));
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}

function distToQuadBezier(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  let bestT = 0;
  let bestDSq = Infinity;
  for (let k = 0; k <= 8; k++) {
    const t = k * 0.125;
    const mt = 1 - t;
    const bx = mt * mt * x0 + 2 * mt * t * x1 + t * t * x2;
    const by = mt * mt * y0 + 2 * mt * t * y1 + t * t * y2;
    const dSq = (bx - px) * (bx - px) + (by - py) * (by - py);
    if (dSq < bestDSq) {
      bestDSq = dSq;
      bestT = t;
    }
  }
  let t = bestT;
  const ax = x0 - 2 * x1 + x2;
  const ay = y0 - 2 * y1 + y2;
  const bx = 2 * (x1 - x0);
  const by = 2 * (y1 - y0);
  for (let i = 0; i < 2; i++) {
    const mt = 1 - t;
    const qx = mt * mt * x0 + 2 * mt * t * x1 + t * t * x2 - px;
    const qy = mt * mt * y0 + 2 * mt * t * y1 + t * t * y2 - py;
    const dx = 2 * ax * t + bx;
    const dy = 2 * ay * t + by;
    const num = qx * dx + qy * dy;
    const den = dx * dx + dy * dy + 2 * (qx * ax + qy * ay);
    if (Math.abs(den) > 1e-6) t = Math.max(0, Math.min(1, t - num / den));
    const mt2 = 1 - t;
    const fx = mt2 * mt2 * x0 + 2 * mt2 * t * x1 + t * t * x2 - px;
    const fy = mt2 * mt2 * y0 + 2 * mt2 * t * y1 + t * t * y2 - py;
    const dSq = fx * fx + fy * fy;
    if (dSq < bestDSq) bestDSq = dSq;
  }
  return Math.sqrt(bestDSq);
}

function distanceToEdge(pt: Point, edge: PickableEdge): number {
  const pts = edge.points;
  if (edge.curveKind === 0 && pts.length >= 4) {
    let best = Infinity;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const d = distToSegment(pt.x, pt.y, pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!);
      if (d < best) best = d;
    }
    return best;
  }
  if (edge.curveKind === 1 && pts.length >= 6) {
    return distToQuadBezier(pt.x, pt.y, pts[0]!, pts[1]!, pts[2]!, pts[3]!, pts[4]!, pts[5]!);
  }
  let minD = Infinity;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const d = distToSegment(pt.x, pt.y, pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!);
    if (d < minD) minD = d;
  }
  return minD;
}

/**
 * 阶段 2 INV-HIT-01 / 阶段 3 §1.4 完整 12 级精确拾取引擎：
 * overlay-handle > edge-bend > edge-endpoint > node > edge-label > edge > group-toggle > group-header > group > zone-title > zone > canvas
 */
export function hitTest(worldPt: Point, zoom: number, scene: PickableSceneSnapshot): HitTarget {
  const safeZoom = Math.max(zoom, 1e-4);
  const tolHandle = 6 / safeZoom;
  const tolEdge = 4 / safeZoom;

  // 1. 手柄 / 端口 / 拐点 / 端点
  if (scene.handles.length > 0) {
    const sortedHandles = [...scene.handles].sort((a, b) => HANDLE_PRIORITY[b.kind] - HANDLE_PRIORITY[a.kind]);
    const tolHandleSq = tolHandle * tolHandle;
    for (const h of sortedHandles) {
      const dx = worldPt.x - h.pos.x;
      const dy = worldPt.y - h.pos.y;
      if (dx * dx + dy * dy <= tolHandleSq) {
        return {
          kind: h.kind,
          id: h.id,
          ...(h.primitiveId ? { primitiveId: h.primitiveId } : {}),
          index: h.index,
          world: worldPt,
        };
      }
    }
  }

  // 2. 节点（含子图元 primitiveId、旋转反变换）与折叠态分组卡片（同 zIndex 时后绘制者位于顶层，优先命中）
  const sortedNodes = [...scene.nodes].reverse().sort((a, b) => b.zIndex - a.zIndex);
  for (const n of sortedNodes) {
    if (!n.pickable) continue;
    const localPt =
      n.rotation && Math.abs(n.rotation % 360) > 1e-6
        ? rotatePointAround(
            worldPt,
            { x: n.bounds.x + n.bounds.width * 0.5, y: n.bounds.y + n.bounds.height * 0.5 },
            -n.rotation
          )
        : worldPt;
    if (n.isCollapsedGroup && n.toggleRect && pointInRect(localPt, n.toggleRect)) {
      return { kind: 'group-toggle', id: n.id, world: worldPt };
    }
    if (n.subPrimitives && n.subPrimitives.length > 0) {
      for (let i = n.subPrimitives.length - 1; i >= 0; i--) {
        const sp = n.subPrimitives[i]!;
        if (pointInRect(localPt, sp.bounds)) {
          return {
            kind: n.isCollapsedGroup ? 'group' : 'node',
            id: n.id,
            primitiveId: sp.id,
            world: worldPt,
          };
        }
      }
    }
    if (pointInShape(localPt, n.bounds, n.shape, n.cornerRadius)) {
      return {
        kind: n.isCollapsedGroup ? 'group' : 'node',
        id: n.id,
        world: worldPt,
      };
    }
  }

  // 3. 边标签（INV-HIT-01: edge-label > edge；同 zIndex 后绘制者优先）
  const sortedEdges = [...scene.edges].reverse().sort((a, b) => b.zIndex - a.zIndex);
  for (const e of sortedEdges) {
    if (!e.pickable || !e.labelBounds) continue;
    if (pointInRect(worldPt, e.labelBounds)) {
      return { kind: 'edge-label', id: e.id, world: worldPt };
    }
  }

  // 4. 边几何精确距离拾取
  for (const e of sortedEdges) {
    if (!e.pickable) continue;
    const hitTol = Math.max(e.width * 0.5, tolEdge);
    if (distanceToEdge(worldPt, e) <= hitTol) {
      return { kind: 'edge', id: e.id, world: worldPt };
    }
  }

  // 5. 已展开分组（按嵌套深度 depth 降序、同层按 zIndex 降序，同层同 zIndex 后绘制者优先）
  if (scene.groups && scene.groups.length > 0) {
    const sortedGroups = [...scene.groups]
      .reverse()
      .sort((a, b) => b.depth - a.depth || (b.zIndex ?? 0) - (a.zIndex ?? 0));
    for (const g of sortedGroups) {
      if (!g.pickable) continue;
      if (g.badges && g.badges.length > 0) {
        for (let i = g.badges.length - 1; i >= 0; i--) {
          const b = g.badges[i]!;
          if (pointInRect(worldPt, b.bounds)) {
            return { kind: 'group', id: g.id, primitiveId: b.id, world: worldPt };
          }
        }
      }
      if (pointInRect(worldPt, g.toggleRect)) return { kind: 'group-toggle', id: g.id, world: worldPt };
      if (pointInRect(worldPt, g.headerRect)) return { kind: 'group-header', id: g.id, world: worldPt };
      if (pointInRect(worldPt, g.frame)) return { kind: 'group', id: g.id, world: worldPt };
    }
  }

  // 6. 分区（title > frame）
  if (scene.zones && scene.zones.length > 0) {
    for (const z of scene.zones) {
      if (pointInRect(worldPt, z.titleRect)) return { kind: 'zone-title', id: z.id, world: worldPt };
      if (pointInRect(worldPt, z.frame)) return { kind: 'zone', id: z.id, world: worldPt };
    }
  }

  return { kind: 'canvas', id: null, world: worldPt };
}
