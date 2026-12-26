import {
  planDropIntoGroup,
  type ElementId,
  type Point,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import { resolveNodeTemplateSize, rotatePointAround, solveSnap, type HybridSpatialIndex } from '@kaiyangjs/scene';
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
  deps: PointerDragMoveDeps,
  shiftKey = false
): boolean {
  const { cam, nodeSpatialIndex, getNodeSize, getStaticScene, requestRender } = deps;

  if (ix.dragMode === 'rotate' && ix.rotatingState) {
    const rs = ix.rotatingState;
    const curAngle = (Math.atan2(curWorld.y - rs.center.y, curWorld.x - rs.center.x) * 180) / Math.PI;
    let nextDeg = rs.startRotation + (curAngle - rs.startAngle);
    if (shiftKey) {
      nextDeg = Math.round(nextDeg / 15) * 15;
    }
    nextDeg = ((nextDeg % 360) + 360) % 360;
    ix.rotatingState = { ...rs, previewRotation: Math.round(nextDeg * 10) / 10 };
    requestRender();
    return true;
  }

  if (ix.dragMode === 'resize' && ix.resizingState) {
    const doc = engine.getDocument();
    const viewSettings = doc.views[doc.activeView]?.settings;
    const gridSnap = viewSettings?.snapToGrid ? (viewSettings.gridSize ?? 10) : undefined;
    const isNode = ix.resizingState.kind === 'node';
    const nodeRec = isNode ? engine.state.getNode(ix.resizingState.id) : undefined;
    const tpl = nodeRec ? engine.plugins.getNodeTemplate(nodeRec.type) : undefined;
    const baseSz = tpl ? resolveNodeTemplateSize(tpl) : null;
    const minW = isNode
      ? baseSz
        ? Math.min(MIN_NODE_W, Math.max(36, Math.round(baseSz.width * 0.6)))
        : MIN_NODE_W
      : MIN_GROUP_W;
    const minH = isNode
      ? baseSz
        ? Math.min(MIN_NODE_H, Math.max(36, Math.round(baseSz.height * 0.6)))
        : MIN_NODE_H
      : MIN_GROUP_H;
    const sr = ix.resizingState.startRect;
    const hi = ix.resizingState.handleIndex;
    let nextRect = computeResizedRect(
      sr,
      hi,
      curWorld.x - ix.downWorld.x,
      curWorld.y - ix.downWorld.y,
      minW,
      minH,
      gridSnap
    );
    if (isNode && tpl?.shape === 'circle') {
      const minSide = Math.max(minW, minH);
      const dw = Math.abs(nextRect.width - sr.width);
      const dh = Math.abs(nextRect.height - sr.height);
      const side = Math.max(minSide, dw >= dh ? nextRect.width : nextRect.height);
      const left =
        hi === 0 || hi === 6 || hi === 7
          ? sr.x + sr.width - side
          : hi === 1 || hi === 5
            ? sr.x + (sr.width - side) * 0.5
            : sr.x;
      const top =
        hi === 0 || hi === 1 || hi === 2
          ? sr.y + sr.height - side
          : hi === 3 || hi === 7
            ? sr.y + (sr.height - side) * 0.5
            : sr.y;
      nextRect = { x: Math.round(left), y: Math.round(top), width: side, height: side };
    }
    ix.resizingState = {
      ...ix.resizingState,
      previewRect: nextRect,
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
        .filter((gf) => {
          if (descGroups.has(gf.groupId)) return false;
          if (gf.groupId === leadGroup?.parentId) return false;
          if (!pointInsideRect(curWorld, gf.frame, 0)) return false;
          return planDropIntoGroup(ix.draggingGroupIds, gf.groupId, { x: 0, y: 0 }, engine.state) !== null;
        })
        .sort((a, b) => a.frame.width * a.frame.height - b.frame.width * b.frame.height);

      const matchedGrp = candidates[0] ?? null;
      ix.dropTargetGroupId = matchedGrp?.groupId ?? null;
      if (!ix.dropTargetGroupId && leadGroup?.parentId) {
        const parentFrames = ix.preDragGroupFrames.filter((gf) => gf.groupId === leadGroup.parentId);
        ix.detachFromGroup = altKey || parentFrames.every((gf) => !pointInsideRect(curWorld, gf.frame, DETACH_MARGIN));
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
        return ix.draggingIds.some((id) => nodeZoneMap.get(id) !== key) ? key : null;
      }
      const hitZone = ix.preDragZoneFrames
        .filter(
          (zf) =>
            zf.zoneKey !== '__other__' &&
            (pointInsideRect(curWorld, zf.frame, 0) || pointInsideRect(primaryLiveCenter, zf.frame, 0))
        )
        .sort((a, b) => a.frame.width * a.frame.height - b.frame.width * b.frame.height)[0];
      if (!hitZone) return null;
      return ix.draggingIds.some((id) => nodeZoneMap.get(id) !== hitZone.zoneKey) ? hitZone.zoneKey : null;
    };

    const computeDetachFromZone = (): boolean => {
      if (!allowZoneDetach || !nodeZoneMap || ix.dropTargetGroupId || ix.dropTargetZoneKey) return false;
      const zonedNodes = ix.draggingIds.filter((id) => {
        const zk = nodeZoneMap.get(id);
        return zk !== null && zk !== undefined;
      });
      if (zonedNodes.length === 0) return false;
      if (altKey) return true;
      return zonedNodes.every((id) => {
        const zk = nodeZoneMap.get(id);
        if (!zk) return false;
        const ownZone = ix.preDragZoneFrames.find((zf) => zf.zoneKey === zk);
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
        .filter((gf) => {
          if (!pointInsideRect(curWorld, gf.frame, 0) && !pointInsideRect(primaryLiveCenter, gf.frame, 0)) {
            return false;
          }
          const allAlreadyInThisGroup = ix.draggingIds.every((id) => engine.state.getNode(id)?.groupId === gf.groupId);
          if (allAlreadyInThisGroup) return false;
          return planDropIntoGroup(ix.draggingIds, gf.groupId, { x: 0, y: 0 }, engine.state) !== null;
        })
        .sort((a, b) => a.frame.width * a.frame.height - b.frame.width * b.frame.height);

      const matchedGrp = candidates[0] ?? null;
      ix.dropTargetGroupId = matchedGrp?.groupId ?? null;
      ix.dropTargetZoneKey = resolveTargetZone(matchedGrp?.zoneKey ?? null);

      if (!ix.dropTargetGroupId) {
        const groupedNodes = ix.draggingIds.filter((id) => {
          const gid = engine.state.getNode(id)?.groupId;
          return gid !== null && gid !== undefined;
        });
        if (groupedNodes.length > 0) {
          if (altKey) {
            ix.detachFromGroup = true;
          } else {
            ix.detachFromGroup = groupedNodes.every((id) => {
              const gid = engine.state.getNode(id)?.groupId;
              if (!gid) return false;
              const startPos = ix.preDragPositions[id] ?? [0, 0];
              const livePt = { x: startPos[0] + ix.dragDelta.x, y: startPos[1] + ix.dragDelta.y };
              const ownFrames = ix.preDragGroupFrames.filter((gf) => gf.groupId === gid);
              return ownFrames.every(
                (gf) =>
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
          .filter((gf) => {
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
          const parentFrames = ix.preDragGroupFrames.filter((gf) => gf.groupId === leadGroup.parentId);
          ix.detachFromGroup =
            altKey || parentFrames.every((gf) => !pointInsideRect(curWorld, gf.frame, DETACH_MARGIN));
        } else {
          ix.detachFromGroup = false;
        }
        ix.detachFromZone = computeDetachFromZone();
      }
    }

    requestRender();
    return true;
  }

  const isPointNearNode = (pt: Point, n: { bounds: Rect; rotation?: number }, pad: number): boolean => {
    const rot = n.rotation ?? 0;
    const localPt =
      rot && Math.abs(rot % 360) > 1e-6
        ? rotatePointAround(pt, { x: n.bounds.x + n.bounds.width * 0.5, y: n.bounds.y + n.bounds.height * 0.5 }, -rot)
        : pt;
    return pointInsideRect(localPt, n.bounds, pad);
  };

  if (ix.dragMode === 'connect' && ix.connectingState) {
    const { snap } = getStaticScene(engine);
    const pad = 14 / cam.zoom;
    let hoverNodeId: ElementId | null = null;
    let hoverPortId: string | null = null;
    // 优先吸附目标节点端口
    let bestPortDist = pad;
    for (const h of snap.handles) {
      if (h.kind !== 'port' || !h.id || h.id === ix.connectingState.sourceNodeId || !h.primitiveId) continue;
      const d = Math.hypot(curWorld.x - h.pos.x, curWorld.y - h.pos.y);
      if (d <= bestPortDist) {
        bestPortDist = d;
        hoverNodeId = h.id;
        hoverPortId = h.primitiveId;
      }
    }
    if (!hoverNodeId) {
      const cands = nodeSpatialIndex.search({
        x: curWorld.x - pad,
        y: curWorld.y - pad,
        width: pad * 2,
        height: pad * 2,
      });
      for (const it of cands) {
        const n = snap.nodeById.get(it.id);
        if (n && !n.isExternalStub && n.id !== ix.connectingState.sourceNodeId && isPointNearNode(curWorld, n, pad)) {
          hoverNodeId = n.id;
          break;
        }
      }
    }
    if (!hoverNodeId) {
      const hitGrp = snap.groups
        .filter((g) => g.id !== ix.connectingState!.sourceNodeId && pointInsideRect(curWorld, g.frame, pad))
        .sort((a, b) => a.frame.width * a.frame.height - b.frame.width * b.frame.height)[0];
      if (hitGrp) hoverNodeId = hitGrp.id;
    }
    ix.connectingState = {
      ...ix.connectingState,
      previewWorld: curWorld,
      hoverNodeId,
      hoverPortId,
    };
    requestRender();
    return true;
  }

  if (ix.dragMode === 'endpoint' && ix.draggingEndpoint) {
    const { snap } = getStaticScene(engine);
    const edgeRec = engine.state.getEdge(ix.draggingEndpoint.edgeId);
    const otherEndId = edgeRec ? (ix.draggingEndpoint.end === 'source' ? edgeRec.target : edgeRec.source) : null;
    const pad = 12 / cam.zoom;
    let hoverNodeId: ElementId | null = null;
    let hoverPortId: string | null = null;
    let bestPortDist = pad;
    for (const h of snap.handles) {
      if (h.kind !== 'port' || !h.id || h.id === otherEndId || !h.primitiveId) continue;
      const d = Math.hypot(curWorld.x - h.pos.x, curWorld.y - h.pos.y);
      if (d <= bestPortDist) {
        bestPortDist = d;
        hoverNodeId = h.id;
        hoverPortId = h.primitiveId;
      }
    }
    if (!hoverNodeId) {
      const cands = nodeSpatialIndex.search({
        x: curWorld.x - pad,
        y: curWorld.y - pad,
        width: pad * 2,
        height: pad * 2,
      });
      for (const it of cands) {
        const n = snap.nodeById.get(it.id);
        if (n && !n.isExternalStub && n.id !== otherEndId && isPointNearNode(curWorld, n, pad)) {
          hoverNodeId = n.id;
          break;
        }
      }
    }
    if (!hoverNodeId) {
      const hitGrp = snap.groups
        .filter((g) => g.id !== otherEndId && pointInsideRect(curWorld, g.frame, pad))
        .sort((a, b) => a.frame.width * a.frame.height - b.frame.width * b.frame.height)[0];
      if (hitGrp) hoverNodeId = hitGrp.id;
    }
    ix.draggingEndpoint = {
      ...ix.draggingEndpoint,
      previewWorld: curWorld,
      hoverNodeId,
      hoverPortId,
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
    const { baseResolved } = getStaticScene(engine);
    const candidates = nodeSpatialIndex.search(ix.brushRect);
    const hits: ElementId[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const it = candidates[i]!;
      if (!it.pickable) continue;
      const p = baseResolved[it.id];
      if (!p) continue;
      if (p[0] >= x && p[0] <= x + w && p[1] >= y && p[1] <= y + hRect) hits.push(it.id);
    }
    engine.selection.set(hits);
    requestRender();
    return true;
  }

  return false;
}
