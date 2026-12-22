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
} from '@nova-cbb/topo-core';
import {
  resolveNodeBadgeHitBoxes,
  resolveNodeTemplateSize,
  type EdgeAnchorMode,
  type LodThresholdConfig,
  type PickableGroup,
  type PickableNode,
} from '@nova-cbb/topo-scene';
import {
  buildResizeHandles,
  collectGroupDescendantGroups,
  collectGroupDescendantNodes,
  EXTERNAL_STUB_PREFIX,
  resolveCollapsedGroupCenter,
} from './geometry-helpers';
import { buildScenePickEdges } from './scene-pick-edges';
import type {
  DragMode,
  DraggingBendState,
  DraggingEndpointState,
  DraggingOrthoState,
  InteractionMode,
  ResizingState,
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
  preDragGroupFrames: readonly { groupId: ElementId; zoneKey: string | null; frame: Rect }[];
  selection: readonly ElementId[];
  zoom: number;
  edgeAnchorMode: EdgeAnchorMode;
  lodThresholds?: Partial<LodThresholdConfig>;
  drillDownGroupId?: ElementId | null;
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
      const nodeById = new Map(doc.graph.nodes.map(n => [n.id, n]));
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
          const frozen = preDragGroupFrames.find(
            pf => pf.groupId === frag.groupId && (pf.zoneKey ?? null) === (frag.zoneKey ?? null)
          ) ?? preDragGroupFrames.find(pf => pf.groupId === frag.groupId);
          if (frozen) {
            frag.frame = { ...frozen.frame };
          }
        }
      }
      const view = effectiveDoc.views[effectiveDoc.activeView];
      const overrides = view?.edgeRoutes ?? {};

      const groupRecById = new Map(doc.groups.map(g => [g.id, g]));
      const activeDrillId =
        state.drillDownGroupId &&
        groupRecById.has(state.drillDownGroupId) &&
        !vis.hiddenGroups.has(state.drillDownGroupId)
          ? state.drillDownGroupId
          : null;
      const drillAllowedGroups = activeDrillId
        ? new Set(collectGroupDescendantGroups(engine, activeDrillId))
        : null;
      const drillAllowedNodes = activeDrillId
        ? new Set(collectGroupDescendantNodes(engine, activeDrillId))
        : null;

      if (drillAllowedGroups) {
        vis.groupFragments = vis.groupFragments.filter(f => drillAllowedGroups.has(f.groupId));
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
          effectivePositions[n.id] = [
            bounds.x + bounds.width * 0.5,
            bounds.y + bounds.height * 0.5,
          ];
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
          bindingMappers: name => engine.plugins.getBindingMapper(name),
          extraBadges: lensState.nodeBadges.get(n.id),
        });
        const pNode: PickableNode = {
          id: n.id,
          bounds,
          shape: tpl?.shape === 'circle' ? 'circle' : tpl?.shape === 'diamond' ? 'diamond' : 'round-rect',
          cornerRadius: 8,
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
        if (ancestors.some(aid => collapsed.has(aid))) continue;
        const descIds = collectGroupDescendantNodes(engine, gid);
        const isDraggingEmpty = descIds.length === 0 && Boolean(draggingEmptyGroupSet && (draggingEmptyGroupSet.has(gid) || ancestors.some(aid => draggingEmptyGroupSet.has(aid))));
        const center = resolveCollapsedGroupCenter({ descIds, positions, groupFrame: view?.groupFrames?.[gid], dragOffset: isDraggingEmpty ? dragDelta : null });
        const bounds: Rect = { x: center.x - 96, y: center.y - 38, width: 192, height: 76 };
        const cNode: PickableNode = {
          id: gid,
          bounds,
          shape: 'round-rect',
          cornerRadius: 10,
          zIndex: grpRec?.zIndex ?? 0,
          pickable: true,
          isCollapsedGroup: true,
          toggleRect: { x: bounds.x + bounds.width - 26, y: bounds.y + 6, width: 20, height: 20 },
        };
        nodes.push(cNode);
        nodeById.set(gid, cNode);
      }

      // 下钻视图：保留内部节点与外部节点之间的所有连线，并在外围生成轻量外部代理端点
      let activeVisibleEdges = vis.visibleEdges;
      if (drillAllowedNodes && activeDrillId) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const n of nodes) {
          minX = Math.min(minX, n.bounds.x);
          minY = Math.min(minY, n.bounds.y);
          maxX = Math.max(maxX, n.bounds.x + n.bounds.width);
          maxY = Math.max(maxY, n.bounds.y + n.bounds.height);
        }
        if (!Number.isFinite(minX)) {
          minX = 0;
          minY = 0;
          maxX = 320;
          maxY = 200;
        }
        const drillCx = (minX + maxX) * 0.5;
        const drillCy = (minY + maxY) * 0.5;
        const halfW = Math.max(160, (maxX - minX) * 0.5);
        const halfH = Math.max(110, (maxY - minY) * 0.5);

        const internalVisibleIds = new Set<ElementId>(nodeById.keys());
        const keptEdges: typeof vis.visibleEdges = [];
        const externalNodesNeeded = new Map<ElementId, { extId: ElementId; realPos: [number, number] }>();

        for (const ve of vis.visibleEdges) {
          const sIn = internalVisibleIds.has(ve.source);
          const tIn = internalVisibleIds.has(ve.target);
          if (sIn && tIn) {
            keptEdges.push(ve);
          } else if (sIn !== tIn) {
            const extRawId = sIn ? ve.target : ve.source;
            const stubId = `${EXTERNAL_STUB_PREFIX}${extRawId}`;
            if (!externalNodesNeeded.has(stubId)) {
              const rp = positions[extRawId] ?? [drillCx + halfW + 180, drillCy];
              externalNodesNeeded.set(stubId, { extId: extRawId, realPos: rp });
            }
            keptEdges.push({
              ...ve,
              source: sIn ? ve.source : stubId,
              target: tIn ? ve.target : stubId,
            });
          }
        }

        const stubsBySide: Record<
          'left' | 'right' | 'top' | 'bottom',
          Array<{ stubId: ElementId; extId: ElementId; realPos: [number, number] }>
        > = { left: [], right: [], top: [], bottom: [] };
        for (const [stubId, info] of externalNodesNeeded) {
          const dx = info.realPos[0] - drillCx;
          const dy = info.realPos[1] - drillCy;
          if (Math.abs(dx) / halfW >= Math.abs(dy) / halfH) {
            (dx >= 0 ? stubsBySide.right : stubsBySide.left).push({ stubId, ...info });
          } else {
            (dy >= 0 ? stubsBySide.bottom : stubsBySide.top).push({ stubId, ...info });
          }
        }

        const stubW = 148;
        const stubH = 44;
        const margin = 130;
        const placeSideStubs = (side: 'left' | 'right' | 'top' | 'bottom') => {
          const list = stubsBySide[side];
          if (list.length === 0) return;
          if (side === 'left' || side === 'right') {
            list.sort((a, b) => a.realPos[1] - b.realPos[1]);
            const spacing = 64;
            const startY = drillCy - (list.length - 1) * spacing * 0.5;
            const px = side === 'right' ? maxX + margin : minX - margin;
            list.forEach((item, idx) => {
              const py = startY + idx * spacing;
              effectivePositions[item.stubId] = [px, py];
              const rawRec = engine.state.getNode(item.extId) ?? engine.state.getGroup(item.extId);
              const stubNode: PickableNode = {
                id: item.stubId,
                bounds: { x: px - stubW * 0.5, y: py - stubH * 0.5, width: stubW, height: stubH },
                shape: 'round-rect',
                cornerRadius: 22,
                zIndex: 1,
                pickable: true,
                isExternalStub: true,
                externalTargetId: item.extId,
                externalLabel: rawRec?.label ?? item.extId,
              };
              nodes.push(stubNode);
              nodeById.set(item.stubId, stubNode);
            });
          } else {
            list.sort((a, b) => a.realPos[0] - b.realPos[0]);
            const spacing = 172;
            const startX = drillCx - (list.length - 1) * spacing * 0.5;
            const py = side === 'bottom' ? maxY + margin * 0.85 : minY - margin * 0.85;
            list.forEach((item, idx) => {
              const px = startX + idx * spacing;
              effectivePositions[item.stubId] = [px, py];
              const rawRec = engine.state.getNode(item.extId) ?? engine.state.getGroup(item.extId);
              const stubNode: PickableNode = {
                id: item.stubId,
                bounds: { x: px - stubW * 0.5, y: py - stubH * 0.5, width: stubW, height: stubH },
                shape: 'round-rect',
                cornerRadius: 22,
                zIndex: 1,
                pickable: true,
                isExternalStub: true,
                externalTargetId: item.extId,
                externalLabel: rawRec?.label ?? item.extId,
              };
              nodes.push(stubNode);
              nodeById.set(item.stubId, stubNode);
            });
          }
        };
        placeSideStubs('left');
        placeSideStubs('right');
        placeSideStubs('top');
        placeSideStubs('bottom');
        activeVisibleEdges = keptEdges;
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

      const {
        edges,
        edgeByIdPick,
        edgeMeta,
        edgeEndpoints,
        handles,
        routedMap,
        nodeDegreeMap,
      } = buildScenePickEdges({
        doc,
        engine,
        activeVisibleEdges,
        nodeById,
        effectivePositions,
        overrides,
        maxParallelEdges: view?.settings.maxParallelEdges ?? 8,
        selectedSet,
        edgeAnchorMode: props.edgeAnchorMode,
        zoom: cam.zoom,
        draggingBend,
        draggingOrtho,
        draggingEndpoint,
      });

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
          const hasManualFrame = Boolean(view?.groupFrames?.[frag.groupId]?.offset && view?.groupFrames?.[frag.groupId]?.manualSize);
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
      vis.groupFragments.sort((a, b) => {
        const da = engine.state.ancestorsOf(a.groupId).length;
        const db = engine.state.ancestorsOf(b.groupId).length;
        if (da !== db) return da - db;
        return (groupRecById.get(a.groupId)?.zIndex ?? 0) - (groupRecById.get(b.groupId)?.zIndex ?? 0);
      });

      const groups: PickableGroup[] = vis.groupFragments.map(frag => ({
        id: frag.groupId,
        frame: frag.frame,
        headerRect: { x: frag.frame.x, y: frag.frame.y, width: frag.frame.width, height: 28 },
        toggleRect: { x: frag.frame.x + frag.frame.width - 26, y: frag.frame.y + 4, width: 20, height: 20 },
        depth: engine.state.ancestorsOf(frag.groupId).length + 1,
        zIndex: groupRecById.get(frag.groupId)?.zIndex ?? 0,
        pickable: true,
      }));

      // 启用连线创建时，为悬停节点或单选节点发射四侧连接端口（connect-handle，0=上,1=右,2=下,3=左）
      const connectedHandleNodeIds = new Set<ElementId>();
      if (!engine.isReadonly() && (state.connectable || state.interactionMode === 'connect')) {
        const portNodeIds = new Set<ElementId>();
        if (state.hoverNodeId) portNodeIds.add(state.hoverNodeId);
        if (selectionMirror.value.length === 1) portNodeIds.add(selectionMirror.value[0]!);
        for (const pid of portNodeIds) {
          const pn = nodes.find(n => n.id === pid && !n.isCollapsedGroup && !n.isExternalStub);
          if (!pn) continue;
          if (pn.bounds.width * cam.zoom < 32 || pn.bounds.height * cam.zoom < 24) continue;
          const cx = pn.bounds.x + pn.bounds.width * 0.5;
          const cy = pn.bounds.y + pn.bounds.height * 0.5;
          connectedHandleNodeIds.add(pn.id);
          handles.push(
            { kind: 'connect-handle', id: pn.id, index: 0, pos: { x: cx, y: pn.bounds.y } },
            { kind: 'connect-handle', id: pn.id, index: 1, pos: { x: pn.bounds.x + pn.bounds.width, y: cy } },
            { kind: 'connect-handle', id: pn.id, index: 2, pos: { x: cx, y: pn.bounds.y + pn.bounds.height } },
            { kind: 'connect-handle', id: pn.id, index: 3, pos: { x: pn.bounds.x, y: cy } }
          );
        }
      }

      // 单选节点或单选已展开分组时发射缩放手柄（connect 模式下隐藏节点缩放手柄；与连接端口共存时仅发射四角手柄防重叠冲突）
      if (!engine.isReadonly() && selectionMirror.value.length === 1) {
        const selId = selectionMirror.value[0]!;
        const selNode = nodes.find(n => n.id === selId && !n.isCollapsedGroup && !n.isExternalStub);
        if (selNode) {
          if (
            state.interactionMode !== 'connect' &&
            selNode.bounds.width * cam.zoom >= 44 &&
            selNode.bounds.height * cam.zoom >= 28
          ) {
            handles.push(...buildResizeHandles(selId, selNode.bounds, !connectedHandleNodeIds.has(selId)));
          }
        } else if (!state.suppressGroupHandles) {
          const selFrag = vis.groupFragments.find(f => f.groupId === selId && f.total === 1);
          if (selFrag && selFrag.frame.width * cam.zoom >= 64 && selFrag.frame.height * cam.zoom >= 44) {
            handles.push(...buildResizeHandles(selId, selFrag.frame));
          }
        }
      }

      const edgeOrder = new Map<ElementId, number>();
      edges.forEach((e, i) => { edgeByIdPick.set(e.id, e); edgeOrder.set(e.id, i); });
      return {
        handles, nodes, edges, groups, vis, routedMap, edgeMeta, edgeEndpoints,
        nodeById, edgeByIdPick, nodeOrder, edgeOrder, nodeDegreeMap,
        activeDrillDownGroupId: activeDrillId,
      };
}

export type PickSnapshotResult = ReturnType<typeof buildPickSnapshotForDoc>;
