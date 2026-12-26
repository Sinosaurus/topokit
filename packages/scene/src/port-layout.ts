import type { DeepReadonly, Point, PortRecord } from '@kaiyangjs/core';

export interface ResolvedPortPoint {
  id: string;
  side: 'top' | 'right' | 'bottom' | 'left';
  /** 沿所在边的归一化位置 [0, 1] */
  offset: number;
  /** 世界坐标 */
  x: number;
  y: number;
  /** 外法向量（已随节点旋转） */
  normalX: number;
  normalY: number;
  label?: string;
  attrs?: DeepReadonly<PortRecord['attrs']>;
}

const CARDINAL_SIDES = ['top', 'right', 'bottom', 'left'] as const;
type CardinalSide = (typeof CARDINAL_SIDES)[number];

/**
 * 绕中心点顺时针旋转二维点（角度制）。
 */
export function rotatePointAround(p: Point, center: Point, degrees: number): Point {
  if (!degrees || Math.abs(degrees % 360) < 1e-6) return { x: p.x, y: p.y };
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

/**
 * 计算节点所有端口在世界坐标系下的位置与外法向量（支持 rotation 旋转与 auto 方位均匀分配）。
 */
export function computeNodePortsLayout(
  node: { x: number; y: number; width: number; height: number; rotation?: number },
  ports: readonly DeepReadonly<PortRecord>[] | undefined
): ResolvedPortPoint[] {
  if (!ports || ports.length === 0) return [];

  const buckets: Record<CardinalSide, Array<{ port: DeepReadonly<PortRecord>; index: number }>> = {
    top: [],
    right: [],
    bottom: [],
    left: [],
  };

  let autoIdx = 0;
  for (let i = 0; i < ports.length; i++) {
    const port = ports[i]!;
    const side: CardinalSide = port.side === 'auto' ? CARDINAL_SIDES[autoIdx++ % CARDINAL_SIDES.length]! : port.side;
    buckets[side].push({ port, index: i });
  }

  const hw = node.width / 2;
  const hh = node.height / 2;
  const rotation = node.rotation ?? 0;
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const ordered = new Array<ResolvedPortPoint>(ports.length);

  for (const side of CARDINAL_SIDES) {
    const list = buckets[side];
    const count = list.length;
    for (let k = 0; k < count; k++) {
      const { port, index } = list[k]!;
      const offset =
        typeof port.offset === 'number' && Number.isFinite(port.offset)
          ? Math.max(0, Math.min(1, port.offset))
          : (k + 1) / (count + 1);

      let lx = 0;
      let ly = 0;
      let nx = 0;
      let ny = 0;

      if (side === 'top') {
        lx = -hw + offset * node.width;
        ly = -hh;
        nx = 0;
        ny = -1;
      } else if (side === 'bottom') {
        lx = -hw + offset * node.width;
        ly = hh;
        nx = 0;
        ny = 1;
      } else if (side === 'left') {
        lx = -hw;
        ly = -hh + offset * node.height;
        nx = -1;
        ny = 0;
      } else {
        lx = hw;
        ly = -hh + offset * node.height;
        nx = 1;
        ny = 0;
      }

      const wx = node.x + lx * cos - ly * sin;
      const wy = node.y + lx * sin + ly * cos;
      const wnx = nx * cos - ny * sin;
      const wny = nx * sin + ny * cos;

      ordered[index] = {
        id: port.id,
        side,
        offset,
        x: wx,
        y: wy,
        normalX: wnx,
        normalY: wny,
        label: port.label,
        attrs: port.attrs,
      };
    }
  }

  return ordered;
}

/**
 * 查找节点上指定 portId 的世界坐标；未找到返回 null。
 */
export function resolveNodePortPoint(
  node: { x: number; y: number; width: number; height: number; rotation?: number },
  ports: readonly DeepReadonly<PortRecord>[] | undefined,
  portId: string | undefined
): ResolvedPortPoint | null {
  if (!portId || !ports || ports.length === 0) return null;
  const resolved = computeNodePortsLayout(node, ports);
  return resolved.find((p) => p.id === portId) ?? null;
}
