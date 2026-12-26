import type { ElementId, TopoDocument, TopoEngineInstance } from '@kaiyangjs/core';
import type { EvaluatedNodeVisual, SemanticLodLevel } from '@kaiyangjs/scene';
import type { PickSnapshotResult } from './scene-builder';

export const EMPTY_ID_SET: ReadonlySet<ElementId> = new Set<ElementId>();
export const EMPTY_GROUP_MAP = new Map<ElementId, TopoDocument['groups'][number]>();

export interface SnapshotNodeRenderCache {
  theme: ReturnType<TopoEngineInstance['theme']['getCurrent']>;
  semLod: SemanticLodLevel;
  liveVer: number;
  hasAnyUnderlay: boolean;
  hasOverlappingNodes: boolean;
  evals: Map<ElementId, EvaluatedNodeVisual>;
}

const SNAPSHOT_NODE_CACHE = new WeakMap<PickSnapshotResult, SnapshotNodeRenderCache>();

export function detectAnyNodeOverlap(nodes: PickSnapshotResult['nodes']): boolean {
  if (nodes.length < 2) return false;
  // 按 minX 排序做扫描线检测，O(N log N) 且仅在 PickSnapshot 重建时执行一次
  const sorted = [...nodes].sort((a, b) => a.bounds.x - b.bounds.x);
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!.bounds;
    const aRight = a.x + a.width;
    const aBottom = a.y + a.height;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]!.bounds;
      if (b.x >= aRight) break;
      if (b.y < aBottom && b.y + b.height > a.y) return true;
    }
  }
  return false;
}

function detectAnyUnderlay(snapshot: PickSnapshotResult, engine: TopoEngineInstance, liveVer: number): boolean {
  const checkLive = liveVer > 0 || engine.liveMetrics.hasData();
  for (let i = 0; i < snapshot.nodes.length; i++) {
    const pn = snapshot.nodes[i]!;
    if (pn.isExternalStub || pn.isCollapsedGroup) continue;
    const rec = engine.state.getNode(pn.id);
    if (!rec) continue;
    const attrs = checkLive ? engine.liveMetrics.resolveNodeAttrs(rec) : rec.attrs;
    if (attrs?.underlay) return true;
  }
  return false;
}

export function getOrCreateSnapshotNodeCache(
  snapshot: PickSnapshotResult,
  engine: TopoEngineInstance,
  theme: ReturnType<TopoEngineInstance['theme']['getCurrent']>,
  semLod: SemanticLodLevel,
  liveVer: number
): SnapshotNodeRenderCache {
  let nodeCache = SNAPSHOT_NODE_CACHE.get(snapshot);
  if (!nodeCache) {
    nodeCache = {
      theme,
      semLod,
      liveVer,
      hasAnyUnderlay: detectAnyUnderlay(snapshot, engine, liveVer),
      hasOverlappingNodes: detectAnyNodeOverlap(snapshot.nodes),
      evals: new Map(),
    };
    SNAPSHOT_NODE_CACHE.set(snapshot, nodeCache);
  } else if (nodeCache.theme !== theme || nodeCache.semLod !== semLod || nodeCache.liveVer !== liveVer) {
    if (nodeCache.liveVer !== liveVer) {
      nodeCache.hasAnyUnderlay = detectAnyUnderlay(snapshot, engine, liveVer);
    }
    nodeCache.theme = theme;
    nodeCache.semLod = semLod;
    nodeCache.liveVer = liveVer;
    nodeCache.evals.clear();
  }
  return nodeCache;
}
