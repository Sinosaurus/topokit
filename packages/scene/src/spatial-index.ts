import type { ElementId, Rect } from '@nova-cbb/topo-core';

export interface SpatialItem {
  id: ElementId;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  zIndex: number;
  pickable: boolean;
}

interface BvhNode {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** 叶子节点区间 [start, end)；内部节点为 -1 */
  start: number;
  end: number;
  left: BvhNode | null;
  right: BvhNode | null;
}

const LEAF_CAPACITY = 16;

function buildStaticBvh(
  indices: Int32Array,
  items: readonly SpatialItem[],
  start: number,
  end: number,
  depth: number
): BvhNode {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = start; i < end; i++) {
    const it = items[indices[i]!]!;
    if (it.minX < minX) minX = it.minX;
    if (it.minY < minY) minY = it.minY;
    if (it.maxX > maxX) maxX = it.maxX;
    if (it.maxY > maxY) maxY = it.maxY;
  }

  const count = end - start;
  if (count <= LEAF_CAPACITY) {
    return { minX, minY, maxX, maxY, start, end, left: null, right: null };
  }

  // 按跨度较大的轴执行中位数快速划分 O(N log N)
  const splitByX = maxX - minX >= maxY - minY;
  const sub = Array.from(indices.subarray(start, end));
  sub.sort((a, b) => {
    const ia = items[a]!;
    const ib = items[b]!;
    return splitByX ? ia.minX + ia.maxX - (ib.minX + ib.maxX) : ia.minY + ia.maxY - (ib.minY + ib.maxY);
  });
  for (let i = 0; i < sub.length; i++) indices[start + i] = sub[i]!;

  const mid = start + (count >> 1);
  return {
    minX,
    minY,
    maxX,
    maxY,
    start: -1,
    end: -1,
    left: buildStaticBvh(indices, items, start, mid, depth + 1),
    right: buildStaticBvh(indices, items, mid, end, depth + 1),
  };
}

/**
 * 阶段 3 §1.3：双层空间索引（静态紧凑 BVH/R-Tree + Uint8Array 墓碑位图 + 动态增量表）
 */
export class HybridSpatialIndex {
  private staticItems: SpatialItem[] = [];
  private staticIndices = new Int32Array(0);
  private staticRoot: BvhNode | null = null;
  private idToStaticIdx = new Map<ElementId, number>();
  private tombstones = new Uint8Array(0);
  private tombstoneCount = 0;
  private dynamicMap = new Map<ElementId, SpatialItem>();

  rebuild(items: readonly SpatialItem[]): void {
    this.dynamicMap.clear();
    this.staticItems = items.slice();
    this.idToStaticIdx.clear();
    const n = this.staticItems.length;
    this.tombstones = new Uint8Array(n);
    this.tombstoneCount = 0;

    if (n === 0) {
      this.staticIndices = new Int32Array(0);
      this.staticRoot = null;
      return;
    }

    this.staticIndices = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      this.staticIndices[i] = i;
      this.idToStaticIdx.set(this.staticItems[i]!.id, i);
    }
    this.staticRoot = buildStaticBvh(this.staticIndices, this.staticItems, 0, n, 0);
  }

  upsert(item: SpatialItem): void {
    const sIdx = this.idToStaticIdx.get(item.id);
    if (sIdx !== undefined && this.tombstones[sIdx] === 0) {
      this.tombstones[sIdx] = 1;
      this.tombstoneCount++;
    }
    this.dynamicMap.set(item.id, item);
  }

  remove(id: ElementId): void {
    const sIdx = this.idToStaticIdx.get(id);
    if (sIdx !== undefined && this.tombstones[sIdx] === 0) {
      this.tombstones[sIdx] = 1;
      this.tombstoneCount++;
    }
    this.dynamicMap.delete(id);
  }

  search(rect: Rect): SpatialItem[] {
    const qMinX = rect.x;
    const qMinY = rect.y;
    const qMaxX = rect.x + rect.width;
    const qMaxY = rect.y + rect.height;
    const out: SpatialItem[] = [];

    if (this.staticRoot) {
      const stack: BvhNode[] = [this.staticRoot];
      while (stack.length > 0) {
        const node = stack.pop()!;
        if (node.maxX < qMinX || node.minX > qMaxX || node.maxY < qMinY || node.minY > qMaxY) {
          continue;
        }
        if (node.start >= 0) {
          for (let i = node.start; i < node.end; i++) {
            const rawIdx = this.staticIndices[i]!;
            if (this.tombstones[rawIdx] !== 0) continue;
            const it = this.staticItems[rawIdx]!;
            if (it.maxX >= qMinX && it.minX <= qMaxX && it.maxY >= qMinY && it.minY <= qMaxY) {
              out.push(it);
            }
          }
        } else {
          if (node.left) stack.push(node.left);
          if (node.right) stack.push(node.right);
        }
      }
    }

    for (const it of this.dynamicMap.values()) {
      if (it.maxX >= qMinX && it.minX <= qMaxX && it.maxY >= qMinY && it.minY <= qMaxY) {
        out.push(it);
      }
    }

    return out;
  }

  needsCompaction(): boolean {
    return this.staticItems.length > 0 && this.tombstoneCount / this.staticItems.length > 0.15;
  }
}
