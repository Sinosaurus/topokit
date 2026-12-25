import type { AlignType, ElementId, Size, Vec2 } from '../../../spec/topo-protocol';

export interface AlignableItem {
  id: ElementId;
  x: number;
  y: number;
  width: number;
  height: number;
}

export const DEFAULT_ALIGN_NODE_SIZE: Size = { width: 140, height: 56 };

/**
 * 计算多节点对齐后的新中心坐标（左/右/顶/底/水平居中/垂直居中）。
 * 少于 2 个节点时返回空数组。
 */
export function computeAlignedPositions(
  items: readonly AlignableItem[],
  type: AlignType
): Array<{ id: ElementId; value: Vec2 }> {
  if (items.length < 2) return [];

  let minLeft = Infinity;
  let maxRight = -Infinity;
  let minTop = Infinity;
  let maxBottom = -Infinity;

  for (const item of items) {
    const hw = item.width / 2;
    const hh = item.height / 2;
    if (item.x - hw < minLeft) minLeft = item.x - hw;
    if (item.x + hw > maxRight) maxRight = item.x + hw;
    if (item.y - hh < minTop) minTop = item.y - hh;
    if (item.y + hh > maxBottom) maxBottom = item.y + hh;
  }

  const centerX = (minLeft + maxRight) / 2;
  const centerY = (minTop + maxBottom) / 2;
  const result: Array<{ id: ElementId; value: Vec2 }> = [];

  for (const item of items) {
    let nx = item.x;
    let ny = item.y;
    switch (type) {
      case 'left':
        nx = minLeft + item.width / 2;
        break;
      case 'right':
        nx = maxRight - item.width / 2;
        break;
      case 'center-x':
        nx = centerX;
        break;
      case 'top':
        ny = minTop + item.height / 2;
        break;
      case 'bottom':
        ny = maxBottom - item.height / 2;
        break;
      case 'center-y':
        ny = centerY;
        break;
    }
    if (Math.abs(nx - item.x) > 1e-6 || Math.abs(ny - item.y) > 1e-6) {
      result.push({ id: item.id, value: [nx, ny] });
    }
  }
  return result;
}

/**
 * 计算多节点等距分布后的新中心坐标（水平/垂直，支持固定间距或首尾间自动均分）。
 * - 未指定 gap 时需要 >= 3 个节点，保持首尾不动并均分净间距。
 * - 指定 gap 时 >= 2 个节点即可生效，保持首节点不动并依次按 gap 排列。
 */
export function computeDistributedPositions(
  items: readonly AlignableItem[],
  axis: 'horizontal' | 'vertical',
  gap?: number
): Array<{ id: ElementId; value: Vec2 }> {
  const hasExplicitGap = typeof gap === 'number' && Number.isFinite(gap);
  if (items.length < (hasExplicitGap ? 2 : 3)) return [];

  const sorted = [...items].sort((a, b) => {
    const primary = axis === 'horizontal' ? a.x - b.x : a.y - b.y;
    if (Math.abs(primary) > 1e-6) return primary;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const result: Array<{ id: ElementId; value: Vec2 }> = [];

  if (axis === 'horizontal') {
    let spacing: number;
    if (hasExplicitGap) {
      spacing = gap;
    } else {
      const span = last.x + last.width / 2 - (first.x - first.width / 2);
      const totalWidth = sorted.reduce((acc, it) => acc + it.width, 0);
      spacing = (span - totalWidth) / (sorted.length - 1);
    }

    let cursor = first.x + first.width / 2;
    for (let i = 1; i < sorted.length; i++) {
      const item = sorted[i]!;
      const nx = hasExplicitGap || i < sorted.length - 1 ? cursor + spacing + item.width / 2 : item.x;
      cursor = nx + item.width / 2;
      if (Math.abs(nx - item.x) > 1e-6) {
        result.push({ id: item.id, value: [nx, item.y] });
      }
    }
    return result;
  }

  let spacing: number;
  if (hasExplicitGap) {
    spacing = gap;
  } else {
    const span = last.y + last.height / 2 - (first.y - first.height / 2);
    const totalHeight = sorted.reduce((acc, it) => acc + it.height, 0);
    spacing = (span - totalHeight) / (sorted.length - 1);
  }

  let cursor = first.y + first.height / 2;
  for (let i = 1; i < sorted.length; i++) {
    const item = sorted[i]!;
    const ny = hasExplicitGap || i < sorted.length - 1 ? cursor + spacing + item.height / 2 : item.y;
    cursor = ny + item.height / 2;
    if (Math.abs(ny - item.y) > 1e-6) {
      result.push({ id: item.id, value: [item.x, ny] });
    }
  }
  return result;
}
