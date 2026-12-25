import type { Ref, ShallowRef } from 'vue';
import type {
  ElementId,
  HitTarget,
  I18nProvider,
  PluginCanvasPointerEvent,
  PluginCanvasToolHost,
  Point,
  TopoDocument,
  TopoEngineInstance,
  ZoneInstance,
} from '@kaiyang/core';
import type { EdgeAnchorMode, HybridSpatialIndex, LodThresholdConfig } from '@kaiyang/scene';
import { collectGroupDescendantNodes, EXTERNAL_STUB_PREFIX, isOnGroupBorder } from '@kaiyang/canvas';
import {
  hitTestMacroClusterBubble,
  hitTestMacroClusterLink,
  hitTestMacroEscapeNode,
  isMacroConstellationL0Active,
} from '@kaiyang/canvas';
import { commitActiveDragOnPointerUp } from '@kaiyang/canvas';
import { updateActiveDragOnPointerMove } from '@kaiyang/canvas';
import type { PickSnapshotResult } from '@kaiyang/canvas';
import type {
  BadgeClickPayload,
  EdgeCreatePayload,
  InteractionMode,
  InteractionMutableState,
  MacroConstellationConfig,
  NodeClickPayload,
} from './types';
import { screenDeltaToCameraDelta, unprojectScreenToWorld, type ViewProjectionState } from '@kaiyang/canvas';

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
  getNodeSize: (
    engine: TopoEngineInstance,
    nodeType: string,
    attrs?: Record<string, unknown> | null
  ) => { width: number; height: number };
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
  getDefaultEdgeType?: () => string;
  getDefaultEdgeDirected?: () => boolean;
  emitEdgeCreate?: (payload: EdgeCreatePayload) => void;
  getMacroConstellation?: () => boolean | MacroConstellationConfig | undefined;
  getEffectiveLodConfig?: () => LodThresholdConfig;
  getViewProjection?: () => ViewProjectionState;
  getCanvasToolHost?: () => PluginCanvasToolHost;
  hasTooltipSlot?: () => boolean;
}

export function createPointerController(deps: PointerControllerDeps) {
  const {
    ix,
    engineRef,
    containerRef,
    canvasRef,
    selectionMirror,
    hoverTarget,
    hoverScreen,
    spacePanning,
    cam,
    nodeSpatialIndex,
    getNodeSize,
    getStaticScene,
    computeEffectivePositions,
    runSpatialHitTest,
    toWorld,
    markCameraInteracting,
    requestRender,
  } = deps;
  const DRAG_THRESHOLD_PX = 4;
  const props = {
    get interactionMode() {
      return deps.getInteractionMode();
    },
    get edgeAnchorMode() {
      return deps.getEdgeAnchorMode();
    },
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
      ...snap.vis.groupFragments.map((f) => ({
        groupId: f.groupId,
        zoneKey: f.zoneKey ?? null,
        frame: { ...f.frame },
      })),
      ...snap.nodes
        .filter((n) => n.isCollapsedGroup)
        .map((n) => {
          const desc = collectGroupDescendantNodes(engine, n.id);
          const firstZone = desc.length > 0 ? (nodeZoneMap.get(desc[0]!) ?? null) : null;
          return { groupId: n.id, zoneKey: firstZone, frame: { ...n.bounds } };
        }),
    ];
    ix.preDragZoneFrames = zones.map((z) => ({
      zoneKey: z.key,
      label: z.label,
      frame: { ...z.frame },
    }));
    ix.preDragZoneOffsets = { ...zoneOffsets };
  };

  const cancelActiveDrag = () => {
    if (ix.activeCanvasToolId) {
      const activeTool = engineRef.value?.plugins.getCanvasTool(ix.activeCanvasToolId);
      const toolHost = deps.getCanvasToolHost?.();
      if (toolHost) activeTool?.onPointerCancel?.(toolHost);
      ix.activeCanvasToolId = null;
    }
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
    ix.connectingState = null;
    ix.resizingState = null;
    ix.rotatingState = null;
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

    // 通用画布工具插件拦截（如独立战术标绘插件：支持激活工具绘制与锁定图形智能点击穿透）
    const canvasTools = engine.plugins?.getCanvasTools?.() ?? [];
    const downToolHost = deps.getCanvasToolHost?.();
    if (canvasTools.length > 0 && downToolHost) {
      const preHit = runSpatialHitTest(ix.downWorld, snap);
      const toolEv: PluginCanvasPointerEvent = {
        world: ix.downWorld,
        screen: ix.downScreen,
        client: { x: e.clientX, y: e.clientY },
        button: e.button,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        underlyingTopologyHit: preHit.kind !== 'canvas',
      };
      for (let i = 0; i < canvasTools.length; i++) {
        const tool = canvasTools[i]!;
        if (tool.onPointerDown?.(toolEv, downToolHost)) {
          ix.dragMode = 'canvas-tool';
          ix.activeCanvasToolId = tool.id;
          ix.dragThresholdPassed = true;
          return;
        }
      }
    }

    const macroCfg = deps.getMacroConstellation?.();
    if (macroCfg && deps.getEffectiveLodConfig) {
      const lodCfg = deps.getEffectiveLodConfig();
      const macroL0Active = isMacroConstellationL0Active({
        zoom: cam.zoom,
        rawConfig: macroCfg,
        lodCfg,
        doc,
        engine,
        snapshot: snap,
      });
      if (macroL0Active) {
        const escNodeId = hitTestMacroEscapeNode(snap, ix.downScreen.x, ix.downScreen.y, 5);
        if (escNodeId) {
          ix.downHit = { kind: 'node', id: escNodeId, world: ix.downWorld };
          const curSel = selectionMirror.value;
          if (e.shiftKey) {
            engine.selection.set(
              curSel.includes(escNodeId) ? curSel.filter((id) => id !== escNodeId) : [...curSel, escNodeId]
            );
          } else {
            engine.selection.set([escNodeId]);
          }
          ix.readonlyPanCandidate = true;
          return;
        }
        const bubbleGroupId = hitTestMacroClusterBubble({
          screenX: ix.downScreen.x,
          screenY: ix.downScreen.y,
          zoom: cam.zoom,
          tx: cam.tx,
          ty: cam.ty,
          viewProjection: deps.getViewProjection?.(),
          rawConfig: macroCfg,
          lodCfg,
          doc,
          engine,
          snapshot: snap,
        });
        if (bubbleGroupId) {
          ix.downHit = { kind: 'group-header', id: bubbleGroupId, world: ix.downWorld, index: -1 };
          const curSel = selectionMirror.value;
          if (e.shiftKey) {
            engine.selection.set(
              curSel.includes(bubbleGroupId) ? curSel.filter((id) => id !== bubbleGroupId) : [...curSel, bubbleGroupId]
            );
          } else if (curSel.length === 1 && curSel[0] === bubbleGroupId) {
            // 再次单击已聚光星团可快捷解除聚光灯
            engine.selection.clear();
          } else {
            engine.selection.set([bubbleGroupId]);
          }
          // 在 L0 聚簇气泡上按住拖动 ≥4px 转为平移画布，避免误拖 100+ 成员节点
          ix.readonlyPanCandidate = true;
          return;
        }
        // 宏观星图 L0 下气泡外区域（被吸收的不可见节点/淡化分组边框/背景边）直接平移画布或 Shift 框选，避免误拖触发吸附跳变与分组重影
        if (e.shiftKey) {
          ix.dragMode = 'brush';
          ix.brushRect = { x: ix.downWorld.x, y: ix.downWorld.y, width: 0, height: 0 };
        } else {
          if (selectionMirror.value.length > 0) engine.selection.clear();
          ix.dragMode = 'pan';
          ix.dragThresholdPassed = true;
        }
        return;
      }
    }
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

    if (hit.kind === 'rotate-handle' && hit.id && !engine.isReadonly()) {
      const targetNode = snap.nodes.find((n) => n.id === hit.id && !n.isCollapsedGroup);
      if (targetNode) {
        const cx = targetNode.bounds.x + targetNode.bounds.width * 0.5;
        const cy = targetNode.bounds.y + targetNode.bounds.height * 0.5;
        const startAngle = (Math.atan2(ix.downWorld.y - cy, ix.downWorld.x - cx) * 180) / Math.PI;
        const startRotation = targetNode.rotation ?? 0;
        ix.dragMode = 'rotate';
        ix.rotatingState = {
          nodeId: hit.id,
          center: { x: cx, y: cy },
          startAngle,
          startRotation,
          previewRotation: startRotation,
        };
        return;
      }
    }

    if (hit.kind === 'port' && hit.id && hit.primitiveId && !engine.isReadonly()) {
      const portHandle = snap.handles.find(
        (h) => h.kind === 'port' && h.id === hit.id && h.primitiveId === hit.primitiveId
      );
      ix.dragMode = 'connect';
      ix.connectingState = {
        sourceNodeId: hit.id,
        sourceHandleIndex: null,
        sourcePortId: hit.primitiveId,
        sourceWorld: portHandle ? { x: portHandle.pos.x, y: portHandle.pos.y } : ix.downWorld,
        previewWorld: ix.downWorld,
        hoverNodeId: null,
        hoverPortId: null,
      };
      return;
    }

    if (hit.kind === 'resize-handle' && hit.id && !engine.isReadonly()) {
      const handleIdx = hit.index ?? 4;
      const targetNode = snap.nodes.find((n) => n.id === hit.id && !n.isCollapsedGroup);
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
      const targetFrag = snap.vis.groupFragments.find((f) => f.groupId === hit.id && f.total === 1);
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
      const smooth = idx === -1 ? ov?.mode !== 'straight' : (ov?.bends?.[idx]?.smooth ?? true);
      ix.dragMode = 'bend';
      ix.draggingBend = { edgeId: hit.id, index: idx, previewWorld: ix.downWorld, smooth };
      return;
    }

    if (hit.kind === 'connect-handle' && hit.id && !engine.isReadonly()) {
      const connHandle = snap.handles.find(
        (h) => h.kind === 'connect-handle' && h.id === hit.id && h.index === (hit.index ?? 1)
      );
      const hPos = connHandle ? { x: connHandle.pos.x, y: connHandle.pos.y } : ix.downWorld;
      ix.dragMode = 'connect';
      ix.connectingState = {
        sourceNodeId: hit.id,
        sourceHandleIndex: hit.index ?? null,
        sourceWorld: hPos,
        previewWorld: ix.downWorld,
        hoverNodeId: null,
      };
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
      if (props.interactionMode === 'connect' && !engine.isReadonly()) {
        const srcNode = snap.nodeById.get(hit.id);
        if (srcNode) {
          const cx = srcNode.bounds.x + srcNode.bounds.width * 0.5;
          const cy = srcNode.bounds.y + srcNode.bounds.height * 0.5;
          ix.dragMode = 'connect';
          ix.connectingState = {
            sourceNodeId: hit.id,
            sourceHandleIndex: null,
            sourceWorld: { x: cx, y: cy },
            previewWorld: ix.downWorld,
            hoverNodeId: null,
          };
          return;
        }
      }
      const curSel = selectionMirror.value;
      if (e.shiftKey && curSel.includes(hit.id)) {
        engine.selection.set(curSel.filter((id) => id !== hit.id));
        return;
      }
      const nextSel = e.shiftKey ? [...curSel, hit.id] : curSel.includes(hit.id) ? curSel : [hit.id];
      engine.selection.set(nextSel);
      if (engine.isReadonly()) {
        ix.readonlyPanCandidate = true;
        return;
      }
      capturePreDragSnapshot(baseResolved, snap, zones, zoneOffsets);
      const selectedGroups = nextSel.filter((id) => engine.state.getGroup(id) !== undefined);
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
      if (hit.kind === 'group' && hit.primitiveId) {
        engine.selection.set([hit.id]);
        return;
      }
      if (hit.kind === 'group' && !isCollapsed) {
        const grp = snap.groups.find((g) => g.id === hit.id);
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
      if (props.interactionMode === 'connect' && !engine.isReadonly()) {
        ix.dragMode = 'connect';
        ix.connectingState = {
          sourceNodeId: hit.id,
          sourceHandleIndex: null,
          sourceWorld: ix.downWorld,
          previewWorld: ix.downWorld,
          hoverNodeId: null,
        };
        return;
      }
      const curSel = selectionMirror.value;
      if (e.shiftKey && curSel.includes(hit.id)) {
        engine.selection.set(curSel.filter((id) => id !== hit.id));
        return;
      }
      const nextSel = e.shiftKey ? [...curSel, hit.id] : [hit.id];
      engine.selection.set(nextSel);
      if (engine.isReadonly()) {
        ix.readonlyPanCandidate = true;
        return;
      }
      capturePreDragSnapshot(baseResolved, snap, zones, zoneOffsets);
      const groupIds = nextSel.filter((id) => engine.state.getGroup(id) !== undefined);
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
        engine.selection.set(curSel.includes(hit.id) ? curSel.filter((id) => id !== hit.id) : [...curSel, hit.id]);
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
    const moveProj = deps.getViewProjection?.();
    const curWorld = moveProj?.active
      ? unprojectScreenToWorld(moveProj, curScreen.x, curScreen.y)
      : { x: (curScreen.x - cam.tx) / cam.zoom, y: (curScreen.y - cam.ty) / cam.zoom };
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
      const dx = curScreen.x - ix.downScreen.x;
      const dy = curScreen.y - ix.downScreen.y;
      const proj = deps.getViewProjection?.();
      if (proj?.active) {
        const delta = screenDeltaToCameraDelta(proj, dx, dy);
        cam.tx += delta.x;
        cam.ty += delta.y;
      } else {
        cam.tx += dx;
        cam.ty += dy;
      }
      ix.downScreen = curScreen;
      engine.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom });
      requestRender();
      return;
    }

    if (ix.dragMode === 'canvas-tool' && ix.activeCanvasToolId) {
      const activeTool = engine.plugins.getCanvasTool(ix.activeCanvasToolId);
      const toolHost = deps.getCanvasToolHost?.();
      if (toolHost) {
        activeTool?.onPointerMove?.(
          {
            world: curWorld,
            screen: curScreen,
            client: { x: e.clientX, y: e.clientY },
            button: e.button,
            shiftKey: e.shiftKey,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            altKey: e.altKey,
          },
          toolHost
        );
      }
      return;
    }

    // 4px 拖动死区阈值：避免点击选点时因手抖意外触发节点位移或手柄编辑
    if (ix.dragMode !== 'none' && !ix.dragThresholdPassed) {
      if (Math.hypot(curScreen.x - ix.downClientScreen.x, curScreen.y - ix.downClientScreen.y) < DRAG_THRESHOLD_PX) {
        return;
      }
      ix.dragThresholdPassed = true;
    }

    if (
      updateActiveDragOnPointerMove(
        engine,
        ix,
        curWorld,
        e.altKey,
        {
          cam,
          nodeSpatialIndex,
          getNodeSize,
          getStaticScene,
          requestRender,
        },
        e.shiftKey
      )
    ) {
      return;
    }

    const { doc, snap } = getStaticScene(engine);
    const macroCfg = deps.getMacroConstellation?.();
    let macroL0Active = false;
    let escHoverId: ElementId | null = null;
    let bubbleHoverId: ElementId | null = null;
    let linkHoverId: string | null = null;
    if (macroCfg && deps.getEffectiveLodConfig) {
      const lodCfg = deps.getEffectiveLodConfig();
      macroL0Active = isMacroConstellationL0Active({
        zoom: cam.zoom,
        rawConfig: macroCfg,
        lodCfg,
        doc,
        engine,
        snapshot: snap,
      });
      if (macroL0Active) {
        escHoverId = hitTestMacroEscapeNode(snap, curScreen.x, curScreen.y, 4);
        if (!escHoverId) {
          bubbleHoverId = hitTestMacroClusterBubble({
            screenX: curScreen.x,
            screenY: curScreen.y,
            zoom: cam.zoom,
            tx: cam.tx,
            ty: cam.ty,
            viewProjection: deps.getViewProjection?.(),
            rawConfig: macroCfg,
            lodCfg,
            doc,
            engine,
            snapshot: snap,
          });
        }
        if (!escHoverId && !bubbleHoverId) {
          linkHoverId = hitTestMacroClusterLink(snap, curScreen.x, curScreen.y, 8)?.linkId ?? null;
        }
      }
    }
    const hit: HitTarget = escHoverId
      ? { kind: 'node', id: escHoverId, world: curWorld }
      : bubbleHoverId
        ? { kind: 'group-header', id: bubbleHoverId, world: curWorld, index: -1 }
        : linkHoverId
          ? { kind: 'edge', id: linkHoverId, world: curWorld }
          : macroL0Active
            ? { kind: 'canvas', id: null, world: curWorld, index: -1 }
            : runSpatialHitTest(curWorld, snap);

    const canvasTools = engine.plugins?.getCanvasTools?.() ?? [];
    const hoverToolHost = deps.getCanvasToolHost?.();
    if (canvasTools.length > 0 && hoverToolHost) {
      const hoverToolEv: PluginCanvasPointerEvent = {
        world: curWorld,
        screen: curScreen,
        client: { x: e.clientX, y: e.clientY },
        button: e.button,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        underlyingTopologyHit: hit.kind !== 'canvas',
      };
      for (let i = 0; i < canvasTools.length; i++) {
        canvasTools[i]!.onPointerMove?.(hoverToolEv, hoverToolHost);
      }
    }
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
    } else if (nextHover && (deps.hasTooltipSlot?.() ?? false)) {
      hoverScreen.value = curScreen;
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    const engine = engineRef.value;
    if (!engine) return;

    if (ix.dragMode === 'canvas-tool' && ix.activeCanvasToolId) {
      const activeTool = engine.plugins.getCanvasTool(ix.activeCanvasToolId);
      const canvas = canvasRef.value;
      const rect = canvas?.getBoundingClientRect();
      const toolHost = deps.getCanvasToolHost?.();
      if (toolHost) {
        activeTool?.onPointerUp?.(
          {
            world: ix.curDragWorld,
            screen: rect ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : { x: 0, y: 0 },
            client: { x: e.clientX, y: e.clientY },
            button: e.button,
            shiftKey: e.shiftKey,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            altKey: e.altKey,
          },
          toolHost
        );
      }
      ix.activeCanvasToolId = null;
      ix.dragMode = 'none';
      ix.dragThresholdPassed = false;
      requestRender();
      return;
    }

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
        } else if (clickHit.kind === 'group' && clickHit.id && clickHit.primitiveId) {
          deps.emitBadgeClick?.({
            nodeId: clickHit.id,
            badgeId: clickHit.primitiveId,
            target: clickHit,
            world: clickHit.world,
            screen,
            modifiers,
            nativeEvent: e,
          });
        }
      }
      return;
    }

    commitActiveDragOnPointerUp(engine, ix, {
      getEdgeAnchorMode: deps.getEdgeAnchorMode,
      getDefaultEdgeType: deps.getDefaultEdgeType,
      getDefaultEdgeDirected: deps.getDefaultEdgeDirected,
      emitEdgeCreate: deps.emitEdgeCreate,
      getStaticScene,
      computeEffectivePositions,
    });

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
