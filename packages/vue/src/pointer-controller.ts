import type { Ref, ShallowRef } from 'vue';
import {
  clonePlain,
  planDropIntoGroup,
  type BendPoint,
  type ElementId,
  type HitTarget,
  type I18nProvider,
  type Point,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
  type ZoneInstance,
} from '@nova-cbb/topo-core';
import {
  projectWorldToNodeAnchor,
  resolveNodeTemplateSize,
  solveSnap,
  worldToBendRelative,
  type EdgeAnchorMode,
  type HybridSpatialIndex,
} from '@nova-cbb/topo-scene';
import {
  canDetachFromActiveZone,
  collectGroupDescendantGroups,
  collectGroupDescendantNodes,
  computeResizedRect,
  DETACH_MARGIN,
  EXTERNAL_STUB_PREFIX,
  getActiveAttrZonePath,
  isOnGroupBorder,
  MIN_GROUP_H,
  MIN_GROUP_W,
  MIN_NODE_H,
  MIN_NODE_W,
  pointInsideRect,
  setAttrByPath,
} from './geometry-helpers';
import type { PickSnapshotResult } from './scene-builder';
import type { BadgeClickPayload, InteractionMode, InteractionMutableState, NodeClickPayload } from './types';

export interface PointerControllerDeps {
  ix: InteractionMutableState;
  engineRef: ShallowRef<TopoEngineInstance | null>;
  containerRef: Ref<HTMLDivElement | null>;
  canvasRef: Ref<HTMLCanvasElement | null>;
  selectionMirror: ShallowRef<readonly ElementId[]>;
  hoverTarget: ShallowRef<HitTarget | null>;
  hoverScreen: Ref<Point>;
  spacePanning: Ref<boolean>;
  cam: { tx: number; ty: number; zoom: number };
  nodeSpatialIndex: HybridSpatialIndex;
  getNodeSize: (engine: TopoEngineInstance, nodeType: string, attrs?: Record<string, unknown> | null) => { width: number; height: number };
  getEdgeAnchorMode: () => EdgeAnchorMode;
  getInteractionMode: () => InteractionMode;
  getI18n: () => I18nProvider;
  getStaticScene: (engine: TopoEngineInstance) => {
    doc: TopoDocument;
    baseResolved: Record<string, [number, number]>;
    zones: ZoneInstance[];
    zoneOffsets: Record<string, [number, number]>;
    snap: PickSnapshotResult;
  };
  computeEffectivePositions: (
    doc: TopoDocument,
    includeDragDelta?: boolean
  ) => {
    baseResolved: Record<string, [number, number]>;
    positions: Record<string, [number, number]>;
    zones: ZoneInstance[];
    zoneOffsets: Record<string, [number, number]>;
  };
  buildPickSnapshot: (
    doc: TopoDocument,
    positions: Record<string, [number, number]>,
    previewDetachNodes?: boolean
  ) => PickSnapshotResult;
  runSpatialHitTest: (worldPt: Point, snap: PickSnapshotResult) => HitTarget;
  toWorld: (clientX: number, clientY: number) => Point;
  invalidateStaticCache: () => void;
  invalidateC2dCache: () => void;
  markCameraInteracting: () => void;
  requestRender: () => void;
  announceA11y: (msg: string) => void;
  emitSelection: (ids: readonly ElementId[]) => void;
  emitViewportChange: () => void;
  emitNodeClick?: (payload: NodeClickPayload) => void;
  emitBadgeClick?: (payload: BadgeClickPayload) => void;
}

export function createPointerController(deps: PointerControllerDeps) {
  const {
    ix, engineRef, containerRef, canvasRef, selectionMirror, hoverTarget, hoverScreen,
    spacePanning, cam, nodeSpatialIndex, getNodeSize, getStaticScene, computeEffectivePositions,
    runSpatialHitTest, toWorld, markCameraInteracting, requestRender,
  } = deps;
  const DRAG_THRESHOLD_PX = 4;
  const props = {
    get interactionMode() { return deps.getInteractionMode(); },
    get edgeAnchorMode() { return deps.getEdgeAnchorMode(); },
  };

    const capturePreDragSnapshot = (
      basePositions: Record<string, [number, number]>,
      snap: PickSnapshotResult,
      zones: ZoneInstance[],
      zoneOffsets: Record<string, [number, number]>
    ) => {
      const engine = engineRef.value!;
      const nodeZoneMap = engine.zones.getProjection().nodeZone;
      ix.preDragPositions = {};
      for (const [k, v] of Object.entries(basePositions)) {
        ix.preDragPositions[k] = [v[0], v[1]];
      }
      ix.preDragGroupFrames = [
        ...snap.vis.groupFragments.map(f => ({
          groupId: f.groupId,
          zoneKey: f.zoneKey ?? null,
          frame: { ...f.frame },
        })),
        ...snap.nodes
          .filter(n => n.isCollapsedGroup)
          .map(n => {
            const desc = collectGroupDescendantNodes(engine, n.id);
            const firstZone = desc.length > 0 ? (nodeZoneMap.get(desc[0]!) ?? null) : null;
            return { groupId: n.id, zoneKey: firstZone, frame: { ...n.bounds } };
          }),
      ];
      ix.preDragZoneFrames = zones.map(z => ({
        zoneKey: z.key,
        label: z.label,
        frame: { ...z.frame },
      }));
      ix.preDragZoneOffsets = { ...zoneOffsets };
    };

    const cancelActiveDrag = () => {
      ix.dragMode = 'none';
      ix.dragThresholdPassed = false;
      ix.readonlyPanCandidate = false;
      ix.downHit = null;
      ix.draggingIds = [];
      ix.draggingGroupIds = [];
      ix.preDragPositions = {};
      ix.preDragGroupFrames = [];
      ix.preDragZoneFrames = [];
      ix.preDragZoneOffsets = {};
      ix.draggingBend = null;
      ix.draggingOrtho = null;
      ix.draggingEndpoint = null;
      ix.resizingState = null;
      ix.dragStaticValid = false;
      ix.dragDynamicNodeSet = null;
      ix.dragIncidentEdgeIds = null;
      ix.brushRect = null;
      ix.dropTargetGroupId = null;
      ix.dropTargetZoneKey = null;
      ix.detachFromGroup = false;
      ix.detachFromZone = false;
      ix.activeSnapGuides = [];
      requestRender();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.button !== 1) return;
      const engine = engineRef.value;
      const canvas = canvasRef.value;
      if (!engine || !canvas) return;
      containerRef.value?.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);

      const rect = canvas.getBoundingClientRect();
      ix.downScreen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      ix.downClientScreen = { ...ix.downScreen };
      ix.downWorld = toWorld(e.clientX, e.clientY);
      ix.curDragWorld = ix.downWorld;
      ix.dragDelta = { x: 0, y: 0 };
      ix.dragThresholdPassed = false;
      ix.readonlyPanCandidate = false;
      ix.downHit = null;
      ix.downModifiers = { shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey };
      ix.dropTargetGroupId = null;
      ix.dropTargetZoneKey = null;
      ix.detachFromGroup = false;
      ix.detachFromZone = false;

      // 鼠标中键 / 抓手模式 / 按住 Space：任意位置直接平移画布，不触发节点拖动或改选
      if (e.button === 1 || props.interactionMode === 'pan' || spacePanning.value) {
        if (e.button === 1) e.preventDefault();
        ix.dragMode = 'pan';
        ix.dragThresholdPassed = true;
        return;
      }

      const { doc, baseResolved, zones, zoneOffsets, snap } = getStaticScene(engine);
      const hit = runSpatialHitTest(ix.downWorld, snap);
      ix.downHit = hit;

      if (hit.kind === 'group-toggle' && hit.id) {
        const curPhase = engine.groups.getPhase(hit.id).phase;
        engine.execute('group.toggle', {
          groupId: hit.id,
          state: curPhase === 'collapsed' ? 'expanded' : 'collapsed',
        });
        return;
      }

      if (hit.kind === 'resize-handle' && hit.id && !engine.isReadonly()) {
        const handleIdx = hit.index ?? 4;
        const targetNode = snap.nodes.find(n => n.id === hit.id && !n.isCollapsedGroup);
        if (targetNode) {
          const nodeZone = engine.zones.getProjection().nodeZone.get(hit.id);
          const zOff: [number, number] = nodeZone ? (zoneOffsets[nodeZone] ?? [0, 0]) : [0, 0];
          ix.dragMode = 'resize';
          ix.resizingState = {
            kind: 'node',
            id: hit.id,
            handleIndex: handleIdx,
            startRect: { ...targetNode.bounds },
            previewRect: { ...targetNode.bounds },
            zoneOffset: zOff,
          };
          return;
        }
        const targetFrag = snap.vis.groupFragments.find(f => f.groupId === hit.id && f.total === 1);
        if (targetFrag) {
          ix.dragMode = 'resize';
          ix.resizingState = {
            kind: 'group',
            id: hit.id,
            handleIndex: handleIdx,
            startRect: { ...targetFrag.frame },
            previewRect: { ...targetFrag.frame },
            zoneOffset: [0, 0],
          };
          return;
        }
      }

      if (hit.kind === 'overlay-handle' && hit.id && !engine.isReadonly()) {
        const meta = snap.edgeMeta.get(hit.id);
        if (meta?.ortho) {
          ix.dragMode = 'ortho';
          ix.draggingOrtho = {
            edgeId: hit.id,
            previewVia: { ...meta.ortho.handlePos },
          };
          return;
        }
      }

      if (hit.kind === 'edge-bend' && hit.id && !engine.isReadonly()) {
        const ov = doc.views[doc.activeView]?.edgeRoutes?.[hit.id];
        const idx = hit.index ?? 0;
        const smooth = idx === -1 ? (ov?.mode !== 'straight') : (ov?.bends?.[idx]?.smooth ?? true);
        ix.dragMode = 'bend';
        ix.draggingBend = { edgeId: hit.id, index: idx, previewWorld: ix.downWorld, smooth };
        return;
      }

      if (hit.kind === 'edge-endpoint' && hit.id && !engine.isReadonly()) {
        ix.dragMode = 'endpoint';
        ix.draggingEndpoint = {
          edgeId: hit.id,
          end: hit.index === 0 ? 'source' : 'target',
          previewWorld: ix.downWorld,
          hoverNodeId: null,
        };
        return;
      }

      if (hit.kind === 'node' && hit.id) {
        if (hit.id.startsWith(EXTERNAL_STUB_PREFIX)) {
          engine.selection.set([hit.id]);
          ix.readonlyPanCandidate = true;
          return;
        }
        const curSel = selectionMirror.value;
        if (e.shiftKey && curSel.includes(hit.id)) {
          engine.selection.set(curSel.filter(id => id !== hit.id));
          return;
        }
        const nextSel = e.shiftKey
          ? [...curSel, hit.id]
          : curSel.includes(hit.id)
            ? curSel
            : [hit.id];
        engine.selection.set(nextSel);
        if (engine.isReadonly()) {
          ix.readonlyPanCandidate = true;
          return;
        }
        capturePreDragSnapshot(baseResolved, snap, zones, zoneOffsets);
        const selectedGroups = nextSel.filter(id => engine.state.getGroup(id) !== undefined);
        const nodeSet = new Set<ElementId>();
        for (const id of nextSel) {
          if (engine.state.getNode(id)) nodeSet.add(id);
          else if (engine.state.getGroup(id)) {
            for (const subId of collectGroupDescendantNodes(engine, id)) nodeSet.add(subId);
          }
        }
        if (selectedGroups.length > 0) {
          ix.dragMode = 'group';
          ix.draggingGroupIds = selectedGroups;
          ix.draggingIds = Array.from(nodeSet);
        } else {
          ix.dragMode = 'node';
          ix.draggingIds = Array.from(nodeSet);
        }
        return;
      }

      if ((hit.kind === 'group' || hit.kind === 'group-header') && hit.id) {
        const isCollapsed = engine.groups.getCollapsedIds().has(hit.id);
        if (hit.kind === 'group' && !isCollapsed) {
          const grp = snap.groups.find(g => g.id === hit.id);
          const borderBand = 10 / Math.max(cam.zoom, 1e-4);
          if (grp && !isOnGroupBorder(ix.downWorld, grp.frame, borderBand)) {
            // 已展开分组内部空白区域：允许直接拖动画布或 Shift+框选，不再整组被拖走
            if (e.shiftKey) {
              ix.dragMode = 'brush';
              ix.brushRect = { x: ix.downWorld.x, y: ix.downWorld.y, width: 0, height: 0 };
            } else {
              engine.selection.clear();
              ix.dragMode = 'pan';
              ix.dragThresholdPassed = true;
            }
            return;
          }
        }
        const curSel = selectionMirror.value;
        if (e.shiftKey && curSel.includes(hit.id)) {
          engine.selection.set(curSel.filter(id => id !== hit.id));
          return;
        }
        const nextSel = e.shiftKey ? [...curSel, hit.id] : [hit.id];
        engine.selection.set(nextSel);
        if (engine.isReadonly()) {
          ix.readonlyPanCandidate = true;
          return;
        }
        capturePreDragSnapshot(baseResolved, snap, zones, zoneOffsets);
        const groupIds = nextSel.filter(id => engine.state.getGroup(id) !== undefined);
        const memberSet = new Set<ElementId>();
        for (const gid of groupIds) {
          for (const nid of collectGroupDescendantNodes(engine, gid)) memberSet.add(nid);
        }
        for (const id of nextSel) {
          if (engine.state.getNode(id)) memberSet.add(id);
        }
        ix.dragMode = 'group';
        ix.draggingGroupIds = groupIds;
        ix.draggingIds = Array.from(memberSet);
        return;
      }

      if ((hit.kind === 'edge' || hit.kind === 'edge-label') && hit.id && !hit.id.startsWith('agg:')) {
        const curSel = selectionMirror.value;
        if (e.shiftKey) {
          engine.selection.set(
            curSel.includes(hit.id) ? curSel.filter(id => id !== hit.id) : [...curSel, hit.id]
          );
        } else {
          engine.selection.set([hit.id]);
        }
        if (engine.isReadonly()) {
          ix.readonlyPanCandidate = true;
        }
        return;
      }

      if (e.shiftKey) {
        ix.dragMode = 'brush';
        ix.brushRect = { x: ix.downWorld.x, y: ix.downWorld.y, width: 0, height: 0 };
      } else {
        engine.selection.clear();
        ix.dragMode = 'pan';
        ix.dragThresholdPassed = true;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const engine = engineRef.value;
      const canvas = canvasRef.value;
      if (!engine || !canvas) return;

      const rect = canvas.getBoundingClientRect();
      const curScreen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const curWorld = toWorld(e.clientX, e.clientY);
      ix.curDragWorld = curWorld;

      // 只读模式下按住元素拖动 ≥4px 自动转为平移画布，点击保持选中
      if (ix.readonlyPanCandidate) {
        if (Math.hypot(curScreen.x - ix.downClientScreen.x, curScreen.y - ix.downClientScreen.y) < DRAG_THRESHOLD_PX) {
          return;
        }
        ix.readonlyPanCandidate = false;
        ix.dragMode = 'pan';
        ix.dragThresholdPassed = true;
        ix.downScreen = curScreen;
      }

      if (ix.dragMode === 'pan') {
        markCameraInteracting();
        cam.tx += curScreen.x - ix.downScreen.x;
        cam.ty += curScreen.y - ix.downScreen.y;
        ix.downScreen = curScreen;
        engine.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom });
        requestRender();
        return;
      }

      // 4px 拖动死区阈值：避免点击选点时因手抖意外触发节点位移或手柄编辑
      if (ix.dragMode !== 'none' && !ix.dragThresholdPassed) {
        if (Math.hypot(curScreen.x - ix.downClientScreen.x, curScreen.y - ix.downClientScreen.y) < DRAG_THRESHOLD_PX) {
          return;
        }
        ix.dragThresholdPassed = true;
      }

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
        return;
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
              e.altKey || parentFrames.every(gf => !pointInsideRect(curWorld, gf.frame, DETACH_MARGIN));
          } else {
            ix.detachFromGroup = false;
          }
        }
        requestRender();
        return;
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
          if (e.altKey) return true;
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
              if (e.altKey) {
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
                e.altKey || parentFrames.every(gf => !pointInsideRect(curWorld, gf.frame, DETACH_MARGIN));
            } else {
              ix.detachFromGroup = false;
            }
            ix.detachFromZone = computeDetachFromZone();
          }
        }

        requestRender();
        return;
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
        return;
      }

      if (ix.dragMode === 'ortho' && ix.draggingOrtho) {
        ix.draggingOrtho = {
          ...ix.draggingOrtho,
          previewVia: { x: curWorld.x, y: curWorld.y },
        };
        requestRender();
        return;
      }

      if (ix.dragMode === 'bend' && ix.draggingBend) {
        ix.draggingBend = { ...ix.draggingBend, previewWorld: curWorld };
        requestRender();
        return;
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
        return;
      }

      const { snap } = getStaticScene(engine);
      const hit = runSpatialHitTest(curWorld, snap);
      const nextHover = hit.kind === 'canvas' ? null : hit;
      const prevHover = hoverTarget.value;
      const hoverChanged =
        prevHover?.kind !== nextHover?.kind ||
        prevHover?.id !== nextHover?.id ||
        prevHover?.primitiveId !== nextHover?.primitiveId ||
        prevHover?.index !== nextHover?.index;
      if (hoverChanged) {
        hoverTarget.value = nextHover;
        hoverScreen.value = curScreen;
        requestRender();
      } else if (nextHover) {
        hoverScreen.value = curScreen;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const engine = engineRef.value;
      if (!engine) return;

      if (!ix.dragThresholdPassed) {
        const clickHit = ix.downHit;
        const modifiers = { ...ix.downModifiers };
        const screen = { ...ix.downClientScreen };
        cancelActiveDrag();
        if (clickHit && clickHit.kind !== 'canvas') {
          engine.events.emit('element:click', {
            target: clickHit,
            screen,
            modifiers,
            originalEvent: e,
          });
          if (clickHit.kind === 'node' && clickHit.id && !clickHit.id.startsWith(EXTERNAL_STUB_PREFIX)) {
            const badgeId = clickHit.primitiveId ?? null;
            deps.emitNodeClick?.({
              nodeId: clickHit.id,
              part: badgeId ? 'badge' : 'node',
              badgeId,
              target: clickHit,
              world: clickHit.world,
              screen,
              modifiers,
              nativeEvent: e,
            });
            if (badgeId) {
              deps.emitBadgeClick?.({
                nodeId: clickHit.id,
                badgeId,
                target: clickHit,
                world: clickHit.world,
                screen,
                modifiers,
                nativeEvent: e,
              });
            }
          }
        }
        return;
      }

      if (ix.dragMode === 'resize' && ix.resizingState) {
        const rs = ix.resizingState;
        const sr = rs.startRect;
        const pr = rs.previewRect;
        const changed =
          Math.abs(pr.x - sr.x) > 0.5 ||
          Math.abs(pr.y - sr.y) > 0.5 ||
          Math.abs(pr.width - sr.width) > 0.5 ||
          Math.abs(pr.height - sr.height) > 0.5;
        if (changed) {
          const viewKey = engine.state.activeView;
          if (rs.kind === 'node') {
            const nodeRec = engine.state.getNode(rs.id);
            if (nodeRec) {
              const nextAttrs = clonePlain(nodeRec.attrs ?? {}) as Record<string, unknown>;
              nextAttrs.size = {
                width: Math.round(pr.width),
                height: Math.round(pr.height),
              };
              const newCx = pr.x + pr.width * 0.5 - rs.zoneOffset[0];
              const newCy = pr.y + pr.height * 0.5 - rs.zoneOffset[1];
              engine.transaction('node.resize', apply => {
                apply({ op: 'position.set', view: viewKey, id: rs.id, value: [Math.round(newCx), Math.round(newCy)] });
                apply({ op: 'node.update', id: rs.id, patch: { attrs: nextAttrs as never } });
              });
            }
          } else {
            engine.transaction('group.resize', apply => {
              apply({
                op: 'groupFrame.set',
                view: viewKey,
                id: rs.id,
                value: {
                  offset: { x: Math.round(pr.x), y: Math.round(pr.y) },
                  manualSize: { width: Math.round(pr.width), height: Math.round(pr.height) },
                },
              });
            });
          }
        }
      } else if (ix.dragMode === 'group' && ix.draggingIds.length === 0 && ix.draggingGroupIds.length > 0) {
        const moved = Math.hypot(ix.dragDelta.x, ix.dragDelta.y) > 0.5;
        const targetGrp = ix.dropTargetGroupId;
        const shouldDetach = ix.detachFromGroup;
        if (moved || targetGrp || shouldDetach) {
          const grpIds = [...ix.draggingGroupIds];
          const delta = { ...ix.dragDelta };
          const allMovedGroups = new Set<ElementId>();
          for (const gid of grpIds) {
            allMovedGroups.add(gid);
            for (const subGid of collectGroupDescendantGroups(engine, gid)) {
              allMovedGroups.add(subGid);
            }
          }
          engine.transaction(
            targetGrp ? 'drop-into-group' : shouldDetach ? 'detach-from-group' : 'group.moveEmpty',
            apply => {
              const viewKey = engine.state.activeView;
              for (const gid of allMovedGroups) {
                const pf = ix.preDragGroupFrames.find(f => f.groupId === gid);
                if (!pf) continue;
                apply({
                  op: 'groupFrame.set',
                  view: viewKey,
                  id: gid,
                  value: {
                    offset: { x: Math.round(pf.frame.x + delta.x), y: Math.round(pf.frame.y + delta.y) },
                    manualSize: { width: pf.frame.width, height: pf.frame.height },
                  },
                });
              }
              if (targetGrp) {
                for (const gid of grpIds) {
                  apply({ op: 'group.update', id: gid, patch: { parentId: targetGrp } });
                }
              } else if (shouldDetach) {
                for (const gid of grpIds) {
                  const curParent = engine.state.getGroup(gid)?.parentId;
                  if (curParent) {
                    const grandParent = engine.state.getGroup(curParent)?.parentId ?? null;
                    apply({ op: 'group.update', id: gid, patch: { parentId: grandParent } });
                  }
                }
              }
            }
          );
        }
      } else if ((ix.dragMode === 'node' || ix.dragMode === 'group') && ix.draggingIds.length > 0) {
        const moved = Math.hypot(ix.dragDelta.x, ix.dragDelta.y) > 0.5;
        const ids = [...ix.draggingIds];
        const grpIds = [...ix.draggingGroupIds];
        const delta = { ...ix.dragDelta };
        const targetGrp = ix.dropTargetGroupId;
        const targetZoneKey = ix.dropTargetZoneKey;
        const shouldDetach = ix.detachFromGroup;
        const shouldDetachZone = ix.detachFromZone;
        const mode = ix.dragMode;
        const doc = engine.getDocument();
        const activeZoneAttrPath = targetZoneKey || shouldDetachZone ? getActiveAttrZonePath(doc) : null;
        const curNodeZoneMap = engine.zones.getProjection().nodeZone;

        if (moved || targetGrp || targetZoneKey || shouldDetach || shouldDetachZone) {
          engine.transaction(
            targetGrp
              ? 'drop-into-group'
              : shouldDetach
                ? 'detach-from-group'
                : targetZoneKey
                  ? 'drop-into-zone'
                  : shouldDetachZone
                    ? 'detach-from-zone'
                    : `${mode}.move`,
            apply => {
              const viewKey = engine.state.activeView;
              for (const id of ids) {
                const start = ix.preDragPositions[id] ?? engine.state.getView(viewKey)?.positions[id];
                const finalZone = targetZoneKey ?? (shouldDetachZone ? null : (curNodeZoneMap.get(id) ?? null));
                const zOff: [number, number] = finalZone ? (ix.preDragZoneOffsets[finalZone] ?? [0, 0]) : [0, 0];
                apply({
                  op: 'position.set',
                  view: viewKey,
                  id,
                  value: [(start?.[0] ?? 0) + delta.x - zOff[0], (start?.[1] ?? 0) + delta.y - zOff[1]],
                });
              }

              if (mode === 'node') {
                const vacatedGroups = new Set<ElementId>();
                for (const id of ids) {
                  const nodeRec = engine.state.getNode(id);
                  if (!nodeRec) continue;
                  const prevGid = nodeRec.groupId;
                  const patch: { groupId?: ElementId | null; attrs?: Record<string, unknown> } = {};
                  if (targetGrp) {
                    patch.groupId = targetGrp;
                    if (prevGid && prevGid !== targetGrp) vacatedGroups.add(prevGid);
                  } else if (shouldDetach && prevGid) {
                    const start = ix.preDragPositions[id] ?? [0, 0];
                    const livePt = { x: start[0] + delta.x, y: start[1] + delta.y };
                    let nextParent: ElementId | null = engine.state.getGroup(prevGid)?.parentId ?? null;
                    while (nextParent) {
                      const pFrames = ix.preDragGroupFrames.filter(gf => gf.groupId === nextParent);
                      if (pFrames.some(gf => pointInsideRect(livePt, gf.frame, 0))) break;
                      nextParent = engine.state.getGroup(nextParent)?.parentId ?? null;
                    }
                    patch.groupId = nextParent;
                    if (prevGid !== nextParent) vacatedGroups.add(prevGid);
                  }
                  if (activeZoneAttrPath && (targetZoneKey || shouldDetachZone)) {
                    patch.attrs = setAttrByPath(
                      nodeRec.attrs as Record<string, unknown>,
                      activeZoneAttrPath,
                      targetZoneKey ?? null
                    );
                  }
                  if (Object.keys(patch).length > 0) {
                    apply({ op: 'node.update', id, patch: patch as never });
                  }
                }
                // 若原分组因最后成员移出而变空，保存其原外框以便保留在画布上由用户决定是否删除
                for (const oldGid of vacatedGroups) {
                  const ch = engine.state.childrenOf(oldGid);
                  if (ch.nodes.length === 0 && ch.groups.length === 0) {
                    const pf = ix.preDragGroupFrames.find(f => f.groupId === oldGid);
                    if (pf) {
                      apply({
                        op: 'groupFrame.set',
                        view: viewKey,
                        id: oldGid,
                        value: {
                          offset: { x: pf.frame.x, y: pf.frame.y },
                          manualSize: { width: pf.frame.width, height: pf.frame.height },
                        },
                      });
                    }
                  }
                }
              } else if (mode === 'group') {
                const movedGroups = new Set<ElementId>();
                for (const gid of grpIds) {
                  movedGroups.add(gid);
                  for (const subGid of collectGroupDescendantGroups(engine, gid)) {
                    movedGroups.add(subGid);
                  }
                }
                for (const gid of movedGroups) {
                  const existingFrame = doc.views[viewKey]?.groupFrames?.[gid];
                  if (existingFrame?.offset && existingFrame.manualSize) {
                    apply({
                      op: 'groupFrame.set',
                      view: viewKey,
                      id: gid,
                      value: {
                        offset: {
                          x: Math.round(existingFrame.offset.x + delta.x),
                          y: Math.round(existingFrame.offset.y + delta.y),
                        },
                        manualSize: {
                          width: existingFrame.manualSize.width,
                          height: existingFrame.manualSize.height,
                        },
                      },
                    });
                  }
                }
                if (targetGrp) {
                  for (const gid of grpIds) {
                    apply({ op: 'group.update', id: gid, patch: { parentId: targetGrp } });
                  }
                } else if (shouldDetach) {
                  for (const gid of grpIds) {
                    const curParent = engine.state.getGroup(gid)?.parentId;
                    if (curParent) {
                      const grandParent = engine.state.getGroup(curParent)?.parentId ?? null;
                      apply({ op: 'group.update', id: gid, patch: { parentId: grandParent } });
                    }
                  }
                }
                if (activeZoneAttrPath && (targetZoneKey || shouldDetachZone)) {
                  for (const id of ids) {
                    const nodeRec = engine.state.getNode(id);
                    if (!nodeRec) continue;
                    const nextAttrs = setAttrByPath(
                      nodeRec.attrs as Record<string, unknown>,
                      activeZoneAttrPath,
                      targetZoneKey ?? null
                    );
                    apply({ op: 'node.update', id, patch: { attrs: nextAttrs as never } });
                  }
                }
              }
            }
          );
        }
      } else if (ix.dragMode === 'endpoint' && ix.draggingEndpoint) {
        const ep = ix.draggingEndpoint;
        const edgeRec = engine.state.getEdge(ep.edgeId);
        if (edgeRec) {
          const doc = engine.getDocument();
          const { positions } = computeEffectivePositions(doc, false);
          const viewKey = engine.state.activeView;
          const curOv = doc.views[viewKey]?.edgeRoutes?.[ep.edgeId];
          const anchorMode: EdgeAnchorMode = curOv?.anchorMode ?? props.edgeAnchorMode ?? 'edge';
          const currentEndId = ep.end === 'source' ? edgeRec.source : edgeRec.target;
          const nextEndId = ep.hoverNodeId ?? currentEndId;
          const targetNodeRec = engine.state.getNode(nextEndId);
          const targetPos = positions[nextEndId];
          if (targetNodeRec && targetPos) {
            const tpl = engine.plugins.getNodeTemplate(targetNodeRec.type);
            const sz = resolveNodeTemplateSize(tpl, undefined, targetNodeRec.attrs as Record<string, unknown>);
            const shape = tpl?.shape === 'circle' ? 'circle' : tpl?.shape === 'diamond' ? 'diamond' : 'round-rect';
            const nextAnchor = projectWorldToNodeAnchor(
              { x: targetPos[0], y: targetPos[1] },
              sz,
              shape,
              ep.previewWorld,
              anchorMode === 'edge'
            );
            engine.transaction('edge.moveEndpoint', apply => {
              if (nextEndId !== currentEndId) {
                apply({
                  op: 'edge.update',
                  id: ep.edgeId,
                  patch: ep.end === 'source' ? { source: nextEndId } : { target: nextEndId },
                });
              }
              const nextRoute = {
                ...(curOv ?? { mode: 'auto-curve' as const }),
                [ep.end === 'source' ? 'sourceAnchor' : 'targetAnchor']: nextAnchor,
              };
              apply({ op: 'route.set', view: viewKey, id: ep.edgeId, value: nextRoute });
            });
          }
        }
      } else if (ix.dragMode === 'ortho' && ix.draggingOrtho) {
        const curOv = engine.state.getView(engine.state.activeView)?.edgeRoutes?.[ix.draggingOrtho.edgeId];
        const pt = ix.draggingOrtho.previewVia;
        engine.execute('edge.setRoute', {
          edgeId: ix.draggingOrtho.edgeId,
          route: {
            mode: 'orthogonal',
            cornerRadius: curOv?.cornerRadius ?? 6,
            bends: [
              {
                t: 0,
                n: 0,
                absolute: { x: Math.round(pt.x), y: Math.round(pt.y) },
                smooth: false,
              },
            ],
          },
        });
      } else if (ix.dragMode === 'bend' && ix.draggingBend) {
        const doc = engine.getDocument();
        const edge = doc.graph.edges.find(ed => ed.id === ix.draggingBend!.edgeId);
        const { positions } = computeEffectivePositions(doc, false);
        if (edge && positions[edge.source] && positions[edge.target]) {
          const sp = positions[edge.source]!;
          const tp = positions[edge.target]!;
          const rel = worldToBendRelative(
            { x: sp[0], y: sp[1] },
            { x: tp[0], y: tp[1] },
            ix.draggingBend.previewWorld
          );
          const existingBends = doc.views[doc.activeView]?.edgeRoutes?.[edge.id]?.bends ?? [];
          const nextBends: BendPoint[] =
            ix.draggingBend.index >= 0 && existingBends.length > 0
              ? existingBends.map((b, i) =>
                  i === ix.draggingBend!.index ? { t: rel.t, n: rel.n, smooth: b.smooth } : { ...b }
                )
              : [{ t: rel.t, n: rel.n, smooth: ix.draggingBend.smooth }];
          engine.execute('edge.setRoute', {
            edgeId: edge.id,
            route: { mode: 'manual-bends', bends: nextBends },
          });
        }
      }

      cancelActiveDrag();
    };


  return {
    capturePreDragSnapshot,
    cancelActiveDrag,
    onPointerDown,
    onPointerMove,
    onPointerUp,
  };
}
