import {
  projectVisibleGraph,
  resolveElementStyle,
  resolveZoneOverlapsVpsc,
  type ElementId,
  type Point,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
  type ZoneInstance,
} from '@kaiyangjs/core';
import {
  computeGroupTitleLayout,
  computeNodePortsLayout,
  layoutNodeBadges,
  normalizeAttrBadges,
  normalizeLodThresholds,
  resolveNodeBadgeHitBoxes,
  resolveNodeTemplateSize,
  resolveSemanticLodLevel,
  rotatePointAround,
  synthesizeSemanticBadges,
  toBadgeLayoutInputs,
  type EdgeAnchorMode,
  type LodThresholdConfig,
  type PickableGroup,
  type PickableNode,
} from '@kaiyangjs/scene';
import {
  buildResizeHandles,
  collectGroupDescendantGroups,
  collectGroupDescendantNodes,
  resolveCollapsedGroupCenter,
} from './geometry-helpers';
import { buildDrillDownExternalStubs } from './drill-down-stubs';
import { buildScenePickEdges } from './scene-pick-edges';
import type {
  DragMode,
  DraggingBendState,
  DraggingEndpointState,
  DraggingOrthoState,
  DrillDownOptions,
  InteractionMode,
  ResizingState,
  RotatingState,
} from './canvas-types';

export interface SceneDragViewState {
  dragMode: DragMode;
  dragDelta: Point;
  draggingIds: readonly ElementId[];
  draggingGroupIds: readonly ElementId[];
  draggingBend: DraggingBendState | null;
  draggingOrtho: DraggingOrthoState | null;
  draggingEndpoint: DraggingEndpointState | null;
  resizingState: ResizingState | null;
  rotatingState?: RotatingState | null;
  preDragGroupFrames: readonly { groupId: ElementId; zoneKey: string | null; frame: Rect }[];
  selection: readonly ElementId[];
  zoom: number;
  edgeAnchorMode: EdgeAnchorMode;
  parallelGap?: number;
  resizable?: boolean;
  rotatable?: boolean;
  lodThresholds?: Partial<LodThresholdConfig>;
  drillDownGroupId?: ElementId | null;
  drillDownOptions?: DrillDownOptions | null;
  connectable?: boolean;
  interactionMode?: InteractionMode;
  hoverNodeId?: ElementId | null;
  suppressGroupHandles?: boolean;
}

export function getNodeBoxSize(
  engine: TopoEngineInstance,
  nodeType: string,
  attrs?: Record<string, unknown> | null
): { width: number; height: number } {
  const tpl = engine.plugins.getNodeTemplate(nodeType);
  return resolveNodeTemplateSize(tpl, undefined, attrs);
}

export function computeEffectivePositionsForDoc(
  engine: TopoEngineInstance,
  doc: TopoDocument,
  includeDragDelta: boolean,
  dragState: Pick<SceneDragViewState, 'dragMode' | 'dragDelta' | 'draggingIds'>
): {
  baseResolved: Record<string, [number, number]>;
  positions: Record<string, [number, number]>;
  zones: ZoneInstance[];
  zoneOffsets: Record<string, [number, number]>;
} {
  const { dragMode, dragDelta, draggingIds } = dragState;
  const getNodeSize = getNodeBoxSize;
  const view = doc.views[doc.activeView];
  const base = view?.positions ?? {};
  const baseResolved: Record<string, [number, number]> = {};
  for (const [k, v] of Object.entries(base)) {
    baseResolved[k] = [v[0], v[1]];
  }

  const zoneProj = engine.zones.getProjection();
  const zoneList: ZoneInstance[] = [];
  const zoneOffsets: Record<string, [number, number]> = {};
  if (zoneProj.dimensionId && zoneProj.zones.size > 0) {
    const collapsed = engine.groups.getCollapsedIds();
    const origOrigins = new Map<string, { x: number; y: number }>();
    for (const z of zoneProj.zones.values()) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const nid of z.nodeIds) {
        const nodeRec = engine.state.getNode(nid);
        if (!nodeRec || !engine.visibility.isNodeVisible(nid)) continue;
        if (nodeRec.groupId && collapsed.has(nodeRec.groupId)) continue;
        const p = baseResolved[nid];
        if (!p) continue;
        const sz = getNodeSize(engine, nodeRec.type, nodeRec.attrs as Record<string, unknown>);
        minX = Math.min(minX, p[0] - sz.width * 0.5);
        minY = Math.min(minY, p[1] - sz.height * 0.5);
        maxX = Math.max(maxX, p[0] + sz.width * 0.5);
        maxY = Math.max(maxY, p[1] + sz.height * 0.5);
      }
      if (!Number.isFinite(minX)) continue;
      const pad = 32;
      const fx = minX - pad;
      const fy = minY - pad - 18;
      origOrigins.set(z.key, { x: fx, y: fy });
      zoneList.push({
        ...z,
        frame: {
          x: fx,
          y: fy,
          width: maxX - minX + pad * 2,
          height: maxY - minY + pad * 2 + 18,
        },
      });
    }
    resolveZoneOverlapsVpsc(zoneList, 40);
    for (const z of zoneList) {
      const orig = origOrigins.get(z.key);
      if (!orig) continue;
      const dx = z.frame.x - orig.x;
      const dy = z.frame.y - orig.y;
      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
        zoneOffsets[z.key] = [dx, dy];
        for (const nid of z.nodeIds) {
          const cur = baseResolved[nid];
          if (cur) baseResolved[nid] = [cur[0] + dx, cur[1] + dy];
        }
      }
    }
  }

  const positions: Record<string, [number, number]> = {};
  const activeDrag = includeDragDelta && (dragMode === 'node' || dragMode === 'group');
  const draggingSet = new Set(activeDrag ? draggingIds : []);
  for (const [k, v] of Object.entries(baseResolved)) {
    if (draggingSet.has(k)) positions[k] = [v[0] + dragDelta.x, v[1] + dragDelta.y];
    else positions[k] = [v[0], v[1]];
  }

  return { baseResolved, positions, zones: zoneList, zoneOffsets };
}

export function computeGroupWorldWidthsForEngine(engine: TopoEngineInstance): Map<ElementId, number> {
  const getNodeSize = getNodeBoxSize;
  const widths = new Map<ElementId, number>();
  const doc = engine.getDocument();
  if (doc.groups.length === 0) return widths;
  const rawPos = doc.views[doc.activeView]?.positions ?? {};
  const nodeById = new Map(doc.graph.nodes.map((n) => [n.id, n]));
  const groupPad = 24;
  for (const g of doc.groups) {
    const descIds = collectGroupDescendantNodes(engine, g.id);
    let minX = Infinity;
    let maxX = -Infinity;
    for (const nid of descIds) {
      const p = rawPos[nid];
      if (!p) continue;
      const nr = nodeById.get(nid);
      const sz = nr ? getNodeSize(engine, nr.type, nr.attrs as Record<string, unknown>) : { width: 168, height: 60 };
      minX = Math.min(minX, p[0] - sz.width * 0.5);
      maxX = Math.max(maxX, p[0] + sz.width * 0.5);
    }
    if (Number.isFinite(minX)) {
      widths.set(g.id, Math.max(120, maxX - minX + groupPad * 2));
    } else {
      widths.set(g.id, 220);
    }
  }
  return widths;
}

export function buildPickSnapshotForDoc(
  engine: TopoEngineInstance,
  doc: TopoDocument,
  positions: Record<string, [number, number]>,
  previewDetachNodes: boolean,
  state: SceneDragViewState
) {
  const {
    dragMode,
    dragDelta,
    draggingIds,
    draggingGroupIds,
    draggingBend,
    draggingOrtho,
    draggingEndpoint,
    resizingState,
    preDragGroupFrames,
  } = state;
  const selectionMirror = { value: state.selection };
  const cam = { zoom: state.zoom };
  const props = { edgeAnchorMode: state.edgeAnchorMode };
  const collapsed = engine.groups.getCollapsedIds();

  const effectiveDoc: TopoDocument = {
    ...doc,
    views: {
      ...doc.views,
      [doc.activeView]: {
        ...doc.views[doc.activeView]!,
        positions,
      },
    },
  };
  const vis = projectVisibleGraph(effectiveDoc, collapsed);

  // 拖拽节点期间冻结所有已展开分组的外框，避免分组跟随节点拉扯或跳动到空分组默认坐标
  if (previewDetachNodes && preDragGroupFrames.length > 0) {
    for (const frag of vis.groupFragments) {
      const frozen =
        preDragGroupFrames.find(
          (pf) => pf.groupId === frag.groupId && (pf.zoneKey ?? null) === (frag.zoneKey ?? null)
        ) ?? preDragGroupFrames.find((pf) => pf.groupId === frag.groupId);
      if (frozen) {
        frag.frame = { ...frozen.frame };
      }
    }
  }
  const view = effectiveDoc.views[effectiveDoc.activeView];
  const overrides = view?.edgeRoutes ?? {};

  const groupRecById = new Map(doc.groups.map((g) => [g.id, g]));
  const activeDrillId =
    state.drillDownGroupId && groupRecById.has(state.drillDownGroupId) && !vis.hiddenGroups.has(state.drillDownGroupId)
      ? state.drillDownGroupId
      : null;
  const drillAllowedGroups = activeDrillId ? new Set(collectGroupDescendantGroups(engine, activeDrillId)) : null;
  const drillAllowedNodes = activeDrillId ? new Set(collectGroupDescendantNodes(engine, activeDrillId)) : null;

  if (drillAllowedGroups) {
    vis.groupFragments = vis.groupFragments.filter((f) => drillAllowedGroups.has(f.groupId));
  }

  const effectivePositions: Record<string, [number, number]> = { ...positions };
  const selectedSet = new Set(selectionMirror.value);
  const theme = engine.theme.getCurrent();
  const hasLiveMetrics = engine.liveMetrics.hasData();
  const lensState = engine.lenses.compose();
  const nodes: PickableNode[] = [];
  const nodeById = new Map<ElementId, PickableNode>();
  for (const n of doc.graph.nodes) {
    if (!vis.visibleNodes.has(n.id)) continue;
    if (drillAllowedNodes && !drillAllowedNodes.has(n.id)) continue;
    const tpl = engine.plugins.getNodeTemplate(n.type);
    let bounds: Rect;
    if (dragMode === 'resize' && resizingState?.kind === 'node' && resizingState.id === n.id) {
      bounds = { ...resizingState.previewRect };
      effectivePositions[n.id] = [bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.5];
    } else {
      const p = positions[n.id] ?? [0, 0];
      const sz = resolveNodeTemplateSize(tpl, undefined, n.attrs as Record<string, unknown>);
      bounds = { x: p[0] - sz.width * 0.5, y: p[1] - sz.height * 0.5, width: sz.width, height: sz.height };
    }
    const effectiveAttrs = hasLiveMetrics
      ? engine.liveMetrics.resolveNodeAttrs(n)
      : (n.attrs as Record<string, unknown>);
    const hasStyleOverride = Boolean(
      doc.styles.overrides[n.id] || doc.styles.classAssignments[n.id]?.length || doc.styles.encodings.length > 0
    );
    const nodeStyle = hasStyleOverride
      ? resolveElementStyle({
          elementId: n.id,
          kind: 'node',
          templateDefaults: {},
          styleSheet: doc.styles,
          attrs: effectiveAttrs,
          ancestorGroupClasses: [],
          stateBits: 0,
          theme,
          overridePolicy: doc.theme.overridePolicy,
        })
      : undefined;
    const badgeBoxes = resolveNodeBadgeHitBoxes({
      node: {
        id: n.id,
        type: n.type,
        label: n.label,
        attrs: effectiveAttrs as typeof n.attrs,
      },
      bounds,
      template: tpl,
      style: nodeStyle,
      theme,
      zoom: cam.zoom,
      lodThresholds: state.lodThresholds,
      bindingMappers: (name) => engine.plugins.getBindingMapper(name),
      extraBadges: lensState.nodeBadges.get(n.id),
    });
    const liveRotation =
      dragMode === 'rotate' && state.rotatingState?.nodeId === n.id
        ? state.rotatingState.previewRotation
        : (n.rotation ?? 0);
    const pNode: PickableNode = {
      id: n.id,
      bounds,
      shape: tpl?.shape === 'circle' ? 'circle' : tpl?.shape === 'diamond' ? 'diamond' : 'round-rect',
      cornerRadius: 8,
      rotation: liveRotation,
      zIndex: n.zIndex ?? 0,
      pickable: true,
      subPrimitives: badgeBoxes.length > 0 ? badgeBoxes : undefined,
    };
    nodes.push(pNode);
    nodeById.set(n.id, pNode);
  }

  const draggingEmptyGroupSet = dragMode === 'group' && draggingGroupIds.length > 0 ? new Set(draggingGroupIds) : null;
  for (const gid of collapsed) {
    if (vis.hiddenGroups.has(gid)) continue;
    if (drillAllowedGroups && !drillAllowedGroups.has(gid)) continue;
    const grpRec = groupRecById.get(gid);
    if (!grpRec) continue;
    const ancestors = engine.state.ancestorsOf(gid);
    if (ancestors.some((aid) => collapsed.has(aid))) continue;
    const descIds = collectGroupDescendantNodes(engine, gid);
    const isDraggingEmpty =
      descIds.length === 0 &&
      Boolean(
        draggingEmptyGroupSet &&
        (draggingEmptyGroupSet.has(gid) || ancestors.some((aid) => draggingEmptyGroupSet.has(aid)))
      );
    const center = resolveCollapsedGroupCenter({
      descIds,
      positions,
      groupFrame: view?.groupFrames?.[gid],
      dragOffset: isDraggingEmpty ? dragDelta : null,
    });
    const bounds: Rect = { x: center.x - 96, y: center.y - 38, width: 192, height: 76 };
    const grpAttrs = grpRec.attrs as Record<string, unknown> | undefined;
    const grpBadges = synthesizeSemanticBadges(grpAttrs, normalizeAttrBadges(grpAttrs?.badges));
    const grpBadgeBoxes =
      grpBadges.length > 0
        ? layoutNodeBadges(bounds, toBadgeLayoutInputs(grpBadges)).map((b) => ({
            id: b.id,
            bounds: { x: b.cx - b.width * 0.5, y: b.cy - b.height * 0.5, width: b.width, height: b.height },
          }))
        : undefined;
    const cNode: PickableNode = {
      id: gid,
      bounds,
      shape: 'round-rect',
      cornerRadius: 10,
      zIndex: grpRec?.zIndex ?? 0,
      pickable: true,
      isCollapsedGroup: true,
      toggleRect: { x: bounds.x + bounds.width - 26, y: bounds.y + 6, width: 20, height: 20 },
      subPrimitives: grpBadgeBoxes,
    };
    nodes.push(cNode);
    nodeById.set(gid, cNode);
  }

  // 下钻视图：少量外部连接保持 1:1 外部存根；高密/万级拓扑自动按外部分组聚合、每侧上限 4 张并默认收口为分组边框汇总主干边
  let activeVisibleEdges = vis.visibleEdges;
  if (drillAllowedNodes && activeDrillId) {
    activeVisibleEdges = buildDrillDownExternalStubs({
      engine,
      activeDrillId,
      visibleEdges: vis.visibleEdges,
      nodes,
      nodeById,
      positions,
      effectivePositions,
      selectedSet,
      options: state.drillDownOptions,
    });
  }

  // 按 zIndex 升序排列节点（拖拽中的节点临时置顶），并记录绘制顺序供命中测试一致排序
  const activeDragSet = dragMode === 'node' && draggingIds.length > 0 ? new Set(draggingIds) : null;
  nodes.sort((a, b) => {
    if (activeDragSet) {
      const da = activeDragSet.has(a.id) ? 1 : 0;
      const db = activeDragSet.has(b.id) ? 1 : 0;
      if (da !== db) return da - db;
    }
    return a.zIndex - b.zIndex;
  });
  const nodeOrder = new Map<ElementId, number>(nodes.map((n, i) => [n.id, i]));

  // 拖拽空分组或手动定尺寸分组时实时预览其外框偏移（包含嵌套子分组）
  if (dragMode === 'group' && draggingGroupIds.length > 0) {
    const draggedGroupSet = new Set<ElementId>();
    for (const gid of draggingGroupIds) {
      for (const sub of collectGroupDescendantGroups(engine, gid)) {
        draggedGroupSet.add(sub);
      }
    }
    for (const frag of vis.groupFragments) {
      if (!draggedGroupSet.has(frag.groupId)) continue;
      const hasManualFrame = Boolean(
        view?.groupFrames?.[frag.groupId]?.offset && view?.groupFrames?.[frag.groupId]?.manualSize
      );
      const groupNodes = collectGroupDescendantNodes(engine, frag.groupId);
      if (groupNodes.length === 0 || hasManualFrame) {
        frag.frame = {
          x: frag.frame.x + dragDelta.x,
          y: frag.frame.y + dragDelta.y,
          width: frag.frame.width,
          height: frag.frame.height,
        };
      }
    }
  }

  // 正在缩放分组时实时预览其外框
  if (dragMode === 'resize' && resizingState?.kind === 'group') {
    for (const frag of vis.groupFragments) {
      if (frag.groupId === resizingState.id) {
        frag.frame = { ...resizingState.previewRect };
      }
    }
  }

  // 按嵌套深度升序、同层按 zIndex 升序排列分组片段，使内层与置顶分组绘制在上层
  const groupDepthMap = new Map<ElementId, number>();
  for (const frag of vis.groupFragments) {
    if (!groupDepthMap.has(frag.groupId)) {
      groupDepthMap.set(frag.groupId, engine.state.ancestorsOf(frag.groupId).length);
    }
  }
  vis.groupFragments.sort((a, b) => {
    const da = groupDepthMap.get(a.groupId) ?? 0;
    const db = groupDepthMap.get(b.groupId) ?? 0;
    if (da !== db) return da - db;
    return (groupRecById.get(a.groupId)?.zIndex ?? 0) - (groupRecById.get(b.groupId)?.zIndex ?? 0);
  });

  const groups: PickableGroup[] = vis.groupFragments.map((frag) => {
    const grpRec = groupRecById.get(frag.groupId);
    const grpAttrs = grpRec?.attrs as Record<string, unknown> | undefined;
    const rawTitle = grpRec?.label ?? frag.groupId;
    const suffix = frag.total > 1 ? ` (${frag.index}/${frag.total})` : '';
    const titleLayout = computeGroupTitleLayout(frag.frame, `⠿ ${rawTitle}${suffix}`, grpAttrs);
    const grpBadges = synthesizeSemanticBadges(grpAttrs, normalizeAttrBadges(grpAttrs?.badges));
    const badgeBoxes =
      grpBadges.length > 0
        ? layoutNodeBadges(frag.frame, toBadgeLayoutInputs(grpBadges)).map((b) => ({
            id: b.id,
            bounds: { x: b.cx - b.width * 0.5, y: b.cy - b.height * 0.5, width: b.width, height: b.height },
          }))
        : undefined;
    return {
      id: frag.groupId,
      frame: frag.frame,
      headerRect: titleLayout.headerRect,
      toggleRect: titleLayout.toggleRect,
      badges: badgeBoxes,
      depth: (groupDepthMap.get(frag.groupId) ?? 0) + 1,
      zIndex: groupRecById.get(frag.groupId)?.zIndex ?? 0,
      pickable: true,
    };
  });

  // 合并节点与已展开分组为连线端点几何映射（支持分组↔分组、分组↔节点、节点↔分组内节点连线与贴边裁剪）
  const edgeEndpointMap = new Map<ElementId, PickableNode>(nodeById);
  for (const g of groups) {
    if (!edgeEndpointMap.has(g.id)) {
      edgeEndpointMap.set(g.id, {
        id: g.id,
        bounds: g.frame,
        shape: 'round-rect',
        cornerRadius: 6,
        zIndex: g.zIndex ?? 0,
        pickable: false,
      });
      effectivePositions[g.id] = [g.frame.x + g.frame.width * 0.5, g.frame.y + g.frame.height * 0.5];
    }
  }

  const { edges, edgeByIdPick, edgeMeta, edgeEndpoints, handles, routedMap, nodeDegreeMap } = buildScenePickEdges({
    doc,
    engine,
    activeVisibleEdges,
    nodeById: edgeEndpointMap,
    effectivePositions,
    overrides,
    maxParallelEdges: view?.settings.maxParallelEdges ?? 8,
    parallelGap: state.parallelGap,
    selectedSet,
    edgeAnchorMode: props.edgeAnchorMode,
    zoom: cam.zoom,
    draggingBend,
    draggingOrtho,
    draggingEndpoint,
  });

  // 为带有 ports 的可见节点发射端口命中手柄（L0 圆点 LOD 下与绘制一致，不发射不可见端口手柄）
  if (resolveSemanticLodLevel(cam.zoom, normalizeLodThresholds(state.lodThresholds)) > 0) {
    for (const pn of nodes) {
      if (pn.isCollapsedGroup || pn.isExternalStub) continue;
      const rawNode = engine.state.getNode(pn.id);
      if (!rawNode?.ports || rawNode.ports.length === 0) continue;
      const portPts = computeNodePortsLayout(
        {
          x: pn.bounds.x + pn.bounds.width * 0.5,
          y: pn.bounds.y + pn.bounds.height * 0.5,
          width: pn.bounds.width,
          height: pn.bounds.height,
          rotation: pn.rotation ?? 0,
        },
        rawNode.ports
      );
      for (let i = 0; i < portPts.length; i++) {
        const pt = portPts[i]!;
        handles.push({
          kind: 'port',
          id: pn.id,
          index: i,
          pos: { x: pt.x, y: pt.y },
          primitiveId: pt.id,
        });
      }
    }
  }

  // 启用连线创建时，为悬停或单选的节点/分组（含展开分组与折叠分组）发射四侧连接端口（connect-handle，0=上,1=右,2=下,3=左）
  const connectedHandleNodeIds = new Set<ElementId>();
  if (!engine.isReadonly() && (state.connectable || state.interactionMode === 'connect')) {
    const portTargetIds = new Set<ElementId>();
    if (state.hoverNodeId) portTargetIds.add(state.hoverNodeId);
    if (selectionMirror.value.length === 1) portTargetIds.add(selectionMirror.value[0]!);
    for (const pid of portTargetIds) {
      const cand = nodeById.get(pid);
      const pn = cand && !cand.isExternalStub ? cand : undefined;
      const grp = !pn ? groups.find((g) => g.id === pid) : undefined;
      const box = pn ? pn.bounds : grp?.frame;
      if (!box) continue;
      if (box.width * cam.zoom < 32 || box.height * cam.zoom < 24) continue;
      const cx = box.x + box.width * 0.5;
      const cy = box.y + box.height * 0.5;
      const rot = pn?.rotation ?? 0;
      const center = { x: cx, y: cy };
      connectedHandleNodeIds.add(pid);
      handles.push(
        { kind: 'connect-handle', id: pid, index: 0, pos: rotatePointAround({ x: cx, y: box.y }, center, rot) },
        {
          kind: 'connect-handle',
          id: pid,
          index: 1,
          pos: rotatePointAround({ x: box.x + box.width, y: cy }, center, rot),
        },
        {
          kind: 'connect-handle',
          id: pid,
          index: 2,
          pos: rotatePointAround({ x: cx, y: box.y + box.height }, center, rot),
        },
        { kind: 'connect-handle', id: pid, index: 3, pos: rotatePointAround({ x: box.x, y: cy }, center, rot) }
      );
    }
  }

  // 单选节点或单选已展开分组时发射缩放/旋转手柄（connect 模式下隐藏节点缩放手柄；与连接端口共存时仅发射四角手柄防重叠冲突）
  if (!engine.isReadonly() && selectionMirror.value.length === 1) {
    const selId = selectionMirror.value[0]!;
    const selCand = nodeById.get(selId);
    const selNode = selCand && !selCand.isCollapsedGroup && !selCand.isExternalStub ? selCand : undefined;
    if (selNode) {
      if (
        state.interactionMode !== 'connect' &&
        selNode.bounds.width * cam.zoom >= 32 &&
        selNode.bounds.height * cam.zoom >= 24
      ) {
        const cx = selNode.bounds.x + selNode.bounds.width * 0.5;
        const cy = selNode.bounds.y + selNode.bounds.height * 0.5;
        const center = { x: cx, y: cy };
        const rot = selNode.rotation ?? 0;
        if (state.resizable !== false) {
          const rHandles = buildResizeHandles(selId, selNode.bounds, !connectedHandleNodeIds.has(selId));
          handles.push(
            ...(rot && Math.abs(rot % 360) > 1e-6
              ? rHandles.map((h) => ({ ...h, pos: rotatePointAround(h.pos, center, rot) }))
              : rHandles)
          );
        }
        if (state.rotatable !== false) {
          const stemWorld = 24 / Math.min(Math.max(cam.zoom, 0.15), 2);
          const rawRotHandle = { x: cx, y: selNode.bounds.y - stemWorld };
          const rotPos = rotatePointAround(rawRotHandle, center, rot);
          handles.push({ kind: 'rotate-handle', id: selId, index: 0, pos: rotPos });
        }
      }
    } else if (!state.suppressGroupHandles && state.resizable !== false) {
      const selFrag = vis.groupFragments.find((f) => f.groupId === selId && f.total === 1);
      if (selFrag && selFrag.frame.width * cam.zoom >= 64 && selFrag.frame.height * cam.zoom >= 44) {
        handles.push(...buildResizeHandles(selId, selFrag.frame, !connectedHandleNodeIds.has(selId)));
      }
    }
  }

  const edgeOrder = new Map<ElementId, number>();
  edges.forEach((e, i) => {
    edgeByIdPick.set(e.id, e);
    edgeOrder.set(e.id, i);
  });
  return {
    handles,
    nodes,
    edges,
    groups,
    vis,
    routedMap,
    edgeMeta,
    edgeEndpoints,
    nodeById,
    edgeByIdPick,
    nodeOrder,
    edgeOrder,
    nodeDegreeMap,
    activeDrillDownGroupId: activeDrillId,
  };
}

export type PickSnapshotResult = ReturnType<typeof buildPickSnapshotForDoc>;
