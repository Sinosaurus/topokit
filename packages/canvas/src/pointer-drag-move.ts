import {
  planDropIntoGroup,
  type ElementId,
  type Point,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
} from '@nova-cbb/topo-core';
import { solveSnap, type HybridSpatialIndex } from '@nova-cbb/topo-scene';
import {
  canDetachFromActiveZone,
  collectGroupDescendantGroups,
  computeResizedRect,
  DETACH_MARGIN,
  getActiveAttrZonePath,
  MIN_GROUP_H,
  MIN_GROUP_W,
  MIN_NODE_H,
  MIN_NODE_W,
  pointInsideRect,
} from './geometry-helpers';
import type { PickSnapshotResult } from './scene-builder';
import type { InteractionMutableState } from './canvas-types';

export interface PointerDragMoveDeps {
  cam: { tx: number; ty: number; zoom: number };
  nodeSpatialIndex: HybridSpatialIndex;
  getNodeSize: (
    engine: TopoEngineInstance,
    nodeType: string,
    attrs?: Record<string, unknown> | null
  ) => { width: number; height: number };
  getStaticScene: (engine: TopoEngineInstance) => {
    doc: TopoDocument;
    baseResolved: Record<string, [number, number]>;
    snap: PickSnapshotResult;
  };
  requestRender: () => void;
}

/**
 * 处理已越过 4px 拖动阈值的各类拖拽预览（resize / group / node / connect / endpoint / ortho / bend / brush）。
 * 若当前处于激活拖拽态并已消费事件，返回 true；否则返回 false 交由常规 hover 命中检测处理。
 */
export function updateActiveDragOnPointerMove(
  engine: TopoEngineInstance,
  ix: InteractionMutableState,
  curWorld: Point,
  altKey: boolean,
  deps: PointerDragMoveDeps
): boolean {
  const { cam, nodeSpatialIndex, getNodeSize, getStaticScene, requestRender } = deps;

  if (ix.dragMode === 'resize' && ix.resizingState) {
    const doc = engine.getDocument();
    const viewSettings = doc.views[doc.activeView]?.settings;
    const gridSnap = viewSettings?.snapToGrid ? (viewSettings.gridSize ?? 10) : undefined;
    const minW = ix.resizingState.kind === 'node' ? MIN_NODE_W : MIN_GROUP_W;
    const minH = ix.resizingState.kind === 'node' ? MIN_NODE_H : MIN_GROUP_H;
    ix.resizingState = {
      ...ix.resizingState,
      previewRect: computeResizedRect(
        ix.resizingState.startRect,
        ix.resizingState.handleIndex,
        curWorld.x - ix.downWorld.x,
        curWorld.y - ix.downWorld.y,
        minW,
        minH,
        gridSnap
      ),
    };
    requestRender();
    return true;
  }

  if (ix.dragMode === 'group' && ix.draggingIds.length === 0 && ix.draggingGroupIds.length > 0) {
    ix.dragDelta = { x: curWorld.x - ix.downWorld.x, y: curWorld.y - ix.downWorld.y };
    const leadGroupId = ix.draggingGroupIds[0];
    if (leadGroupId) {
      const leadGroup = engine.state.getGroup(leadGroupId);
      const descGroups = new Set<ElementId>(ix.draggingGroupIds);
      for (const gid of ix.draggingGroupIds) {
        for (const sub of collectGroupDescendantGroups(engine, gid)) descGroups.add(sub);
      }
      const candidates = ix.preDragGroupFrames
        .filter(gf => {
          if (descGroups.has(gf.groupId)) return false;
          if (gf.groupId === leadGroup?.parentId) return false;
          if (!pointInsideRect(curWorld, gf.frame, 0)) return false;
          return planDropIntoGroup(ix.draggingGroupIds, gf.groupId, { x: 0, y: 0 }, engine.state) !== null;
        })
        .sort((a, b) => a.frame.width * a.frame.height - b.frame.width * b.frame.height);

      const matchedGrp = candidates[0] ?? null;
      ix.dropTargetGroupId = matchedGrp?.groupId ?? null;
      if (!ix.dropTargetGroupId && leadGroup?.parentId) {
        const parentFrames = ix.preDragGroupFrames.filter(gf => gf.groupId === leadGroup.parentId);
        ix.detachFromGroup =
          altKey || parentFrames.every(gf => !pointInsideRect(curWorld, gf.frame, DETACH_MARGIN));
      } else {
        ix.detachFromGroup = false;
      }
    }
    requestRender();
    return true;
  }

  if ((ix.dragMode === 'node' || ix.dragMode === 'group') && ix.draggingIds.length > 0) {
    const rawDelta = { x: curWorld.x - ix.downWorld.x, y: curWorld.y - ix.downWorld.y };
    const doc = engine.getDocument();
    const primaryId = ix.draggingIds[0]!;
    const p0 = ix.preDragPositions[primaryId] ?? [0, 0];
    const primaryRec = engine.state.getNode(primaryId);
    const primarySz = primaryRec
      ? getNodeSize(engine, primaryRec.type, primaryRec.attrs as Record<string, unknown>)
      : { width: 164, height: 64 };
    const movingRect: Rect = {
      x: p0[0] + rawDelta.x - primarySz.width * 0.5,
      y: p0[1] + rawDelta.y - primarySz.height * 0.5,
      width: primarySz.width,
      height: primarySz.height,
    };
    const draggingSet = new Set(ix.draggingIds);
    const staticRects: Rect[] = [];
    // P1：使用 HybridSpatialIndex 仅查询周边邻域节点做对齐线计算（O(log N)，上限 120 个）
    const snapSearchPad = 360;
    const nearbyItems = nodeSpatialIndex.search({
      x: movingRect.x - snapSearchPad,
      y: movingRect.y - snapSearchPad,
      width: movingRect.width + snapSearchPad * 2,
      height: movingRect.height + snapSearchPad * 2,
    });
    for (let i = 0; i < nearbyItems.length && staticRects.length < 120; i++) {
      const it = nearbyItems[i]!;
      if (draggingSet.has(it.id)) continue;
      staticRects.push({
        x: it.minX,
        y: it.minY,
        width: it.maxX - it.minX,
        height: it.maxY - it.minY,
      });
    }

    const snapped = solveSnap(movingRect, staticRects, {
      tolerance: 6 / cam.zoom,
      snapToGrid: doc.views[doc.activeView]?.settings.snapToGrid ?? false,
      gridSize: doc.views[doc.activeView]?.settings.gridSize ?? 10,
    });
    ix.dragDelta = { x: rawDelta.x + snapped.delta.x, y: rawDelta.y + snapped.delta.y };
    ix.activeSnapGuides = snapped.guides;

    const primaryLiveCenter: Point = { x: p0[0] + ix.dragDelta.x, y: p0[1] + ix.dragDelta.y };
    const activeZoneAttrPath = getActiveAttrZonePath(doc);
    const allowZoneDetach = canDetachFromActiveZone(doc);
    const nodeZoneMap = activeZoneAttrPath ? engine.zones.getProjection().nodeZone : null;

    const resolveTargetZone = (preferredKey: string | null): string | null => {
      if (!activeZoneAttrPath || !nodeZoneMap) return null;
      const key = preferredKey && preferredKey !== '__other__' ? preferredKey : null;
      if (key) {
        return ix.draggingIds.some(id => nodeZoneMap.get(id) !== key) ? key : null;
      }
      const hitZone = ix.preDragZoneFrames
        .filter(
          zf =>
            zf.zoneKey !== '__other__' &&
            (pointInsideRect(curWorld, zf.frame, 0) || pointInsideRect(primaryLiveCenter, zf.frame, 0))
        )
        .sort((a, b) => a.frame.width * a.frame.height - b.frame.width * b.frame.height)[0];
      if (!hitZone) return null;
      return ix.draggingIds.some(id => nodeZoneMap.get(id) !== hitZone.zoneKey) ? hitZone.zoneKey : null;
    };

    const computeDetachFromZone = (): boolean => {
      if (!allowZoneDetach || !nodeZoneMap || ix.dropTargetGroupId || ix.dropTargetZoneKey) return false;
      const zonedNodes = ix.draggingIds.filter(id => {
        const zk = nodeZoneMap.get(id);
        return zk !== null && zk !== undefined;
      });
      if (zonedNodes.length === 0) return false;
      if (altKey) return true;
      return zonedNodes.every(id => {
        const zk = nodeZoneMap.get(id);
        if (!zk) return false;
        const ownZone = ix.preDragZoneFrames.find(zf => zf.zoneKey === zk);
        if (!ownZone) return false;
        const startPos = ix.preDragPositions[id] ?? [0, 0];
        const livePt = { x: startPos[0] + ix.dragDelta.x, y: startPos[1] + ix.dragDelta.y };
        return (
          !pointInsideRect(livePt, ownZone.frame, DETACH_MARGIN) ||
          !pointInsideRect(curWorld, ownZone.frame, DETACH_MARGIN)
        );
      });
    };

    if (ix.dragMode === 'node') {
      const candidates = ix.preDragGroupFrames
        .filter(gf => {
          if (!pointInsideRect(curWorld, gf.frame, 0) && !pointInsideRect(primaryLiveCenter, gf.frame, 0)) {
            return false;
          }
          const allAlreadyInThisGroup = ix.draggingIds.every(
            id => engine.state.getNode(id)?.groupId === gf.groupId
          );
          if (allAlreadyInThisGroup) return false;
          return planDropIntoGroup(ix.draggingIds, gf.groupId, { x: 0, y: 0 }, engine.state) !== null;
        })
        .sort((a, b) => a.frame.width * a.frame.height - b.frame.width * b.frame.height);

      const matchedGrp = candidates[0] ?? null;
      ix.dropTargetGroupId = matchedGrp?.groupId ?? null;
      ix.dropTargetZoneKey = resolveTargetZone(matchedGrp?.zoneKey ?? null);

      if (!ix.dropTargetGroupId) {
        const groupedNodes = ix.draggingIds.filter(id => {
          const gid = engine.state.getNode(id)?.groupId;
          return gid !== null && gid !== undefined;
        });
        if (groupedNodes.length > 0) {
          if (altKey) {
            ix.detachFromGroup = true;
          } else {
            ix.detachFromGroup = groupedNodes.every(id => {
              const gid = engine.state.getNode(id)?.groupId;
              if (!gid) return false;
              const startPos = ix.preDragPositions[id] ?? [0, 0];
              const livePt = { x: startPos[0] + ix.dragDelta.x, y: startPos[1] + ix.dragDelta.y };
              const ownFrames = ix.preDragGroupFrames.filter(gf => gf.groupId === gid);
              return ownFrames.every(
                gf =>
                  !pointInsideRect(livePt, gf.frame, DETACH_MARGIN) ||
                  !pointInsideRect(curWorld, gf.frame, DETACH_MARGIN)
              );
            });
          }
        } else {
          ix.detachFromGroup = false;
        }
      } else {
        ix.detachFromGroup = false;
      }
      ix.detachFromZone = computeDetachFromZone();
    } else {
      const leadGroupId = ix.draggingGroupIds[0];
      if (leadGroupId) {
        const leadGroup = engine.state.getGroup(leadGroupId);
        const candidates = ix.preDragGroupFrames
          .filter(gf => {
            if (ix.draggingGroupIds.includes(gf.groupId)) return false;
            if (gf.groupId === leadGroup?.parentId) return false;
            if (!pointInsideRect(curWorld, gf.frame, 0)) return false;
            return planDropIntoGroup(ix.draggingGroupIds, gf.groupId, { x: 0, y: 0 }, engine.state) !== null;
          })
          .sort((a, b) => a.frame.width * a.frame.height - b.frame.width * b.frame.height);

        const matchedGrp = candidates[0] ?? null;
        ix.dropTargetGroupId = matchedGrp?.groupId ?? null;
        ix.dropTargetZoneKey = resolveTargetZone(matchedGrp?.zoneKey ?? null);

        if (!ix.dropTargetGroupId && leadGroup?.parentId) {
          const parentFrames = ix.preDragGroupFrames.filter(gf => gf.groupId === leadGroup.parentId);
          ix.detachFromGroup =
            altKey || parentFrames.every(gf => !pointInsideRect(curWorld, gf.frame, DETACH_MARGIN));
        } else {
          ix.detachFromGroup = false;
        }
        ix.detachFromZone = computeDetachFromZone();
      }
    }

    requestRender();
    return true;
  }

  if (ix.dragMode === 'connect' && ix.connectingState) {
    const { snap } = getStaticScene(engine);
    const pad = 14 / cam.zoom;
    const cands = nodeSpatialIndex.search({
      x: curWorld.x - pad,
      y: curWorld.y - pad,
      width: pad * 2,
      height: pad * 2,
    });
    let hoverNodeId: ElementId | null = null;
    for (const it of cands) {
      const n = snap.nodeById.get(it.id);
      if (
        n &&
        !n.isCollapsedGroup &&
        !n.isExternalStub &&
        n.id !== ix.connectingState.sourceNodeId &&
        pointInsideRect(curWorld, n.bounds, pad)
      ) {
        hoverNodeId = n.id;
        break;
      }
    }
    ix.connectingState = {
      ...ix.connectingState,
      previewWorld: curWorld,
      hoverNodeId,
    };
    requestRender();
    return true;
  }

  if (ix.dragMode === 'endpoint' && ix.draggingEndpoint) {
    const { snap } = getStaticScene(engine);
    const edgeRec = engine.state.getEdge(ix.draggingEndpoint.edgeId);
    const otherEndId = edgeRec
      ? ix.draggingEndpoint.end === 'source'
        ? edgeRec.target
        : edgeRec.source
      : null;
    const pad = 10 / cam.zoom;
    const cands = nodeSpatialIndex.search({
      x: curWorld.x - pad,
      y: curWorld.y - pad,
      width: pad * 2,
      height: pad * 2,
    });
    let hoverNodeId: ElementId | null = null;
    for (const it of cands) {
      const n = snap.nodeById.get(it.id);
      if (n && !n.isCollapsedGroup && n.id !== otherEndId && pointInsideRect(curWorld, n.bounds, pad)) {
        hoverNodeId = n.id;
        break;
      }
    }
    ix.draggingEndpoint = {
      ...ix.draggingEndpoint,
      previewWorld: curWorld,
      hoverNodeId,
    };
    requestRender();
    return true;
  }

  if (ix.dragMode === 'ortho' && ix.draggingOrtho) {
    ix.draggingOrtho = {
      ...ix.draggingOrtho,
      previewVia: { x: curWorld.x, y: curWorld.y },
    };
    requestRender();
    return true;
  }

  if (ix.dragMode === 'bend' && ix.draggingBend) {
    ix.draggingBend = { ...ix.draggingBend, previewWorld: curWorld };
    requestRender();
    return true;
  }

  if (ix.dragMode === 'brush') {
    const x = Math.min(ix.downWorld.x, curWorld.x);
    const y = Math.min(ix.downWorld.y, curWorld.y);
    const w = Math.abs(curWorld.x - ix.downWorld.x);
    const hRect = Math.abs(curWorld.y - ix.downWorld.y);
    ix.brushRect = { x, y, width: w, height: hRect };
    const { doc, baseResolved } = getStaticScene(engine);
    const hits: ElementId[] = [];
    for (const n of doc.graph.nodes) {
      const p = baseResolved[n.id];
      if (!p) continue;
      if (p[0] >= x && p[0] <= x + w && p[1] >= y && p[1] <= y + hRect) hits.push(n.id);
    }
    engine.selection.set(hits);
    requestRender();
    return true;
  }

  return false;
}
