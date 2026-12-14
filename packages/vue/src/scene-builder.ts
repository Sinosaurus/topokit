import {
  projectVisibleGraph,
  resolveZoneOverlapsVpsc,
  type ElementId,
  type Point,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
  type ZoneInstance,
} from '@nova-cbb/topo-core';
import {
  projectWorldToNodeAnchor,
  resolveBendWorldPoint,
  resolveEdgeAnchorPoint,
  resolveNodeTemplateSize,
  routeOrthogonalEdge,
  routeParallelEdges,
  type EdgeAnchorMode,
  type HitHandle,
  type PickableEdge,
  type PickableGroup,
  type PickableNode,
} from '@nova-cbb/topo-scene';
import {
  buildResizeHandles,
  collectGroupDescendantNodes,
} from './geometry-helpers';
import type {
  DragMode,
  DraggingBendState,
  DraggingEndpointState,
  DraggingOrthoState,
  RenderedEdgeMeta,
  ResizingState,
} from './types';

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
            if (!nodeRec) continue;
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

      const effectivePositions: Record<string, [number, number]> = { ...positions };
      const selectedSet = new Set(selectionMirror.value);
      const nodes: PickableNode[] = [];
      const nodeById = new Map<ElementId, PickableNode>();
      for (const n of doc.graph.nodes) {
        if (!vis.visibleNodes.has(n.id)) continue;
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
        const pNode: PickableNode = {
          id: n.id,
          bounds,
          shape: tpl?.shape === 'circle' ? 'circle' : tpl?.shape === 'diamond' ? 'diamond' : 'round-rect',
          cornerRadius: 8,
          zIndex: selectedSet.has(n.id) ? 20 : 10,
          pickable: true,
        };
        nodes.push(pNode);
        nodeById.set(n.id, pNode);
      }

      for (const gid of collapsed) {
        const descIds = collectGroupDescendantNodes(engine, gid);
        if (descIds.length === 0) continue;
        let sx = 0;
        let sy = 0;
        for (const mid of descIds) {
          const mp = positions[mid] ?? [0, 0];
          sx += mp[0];
          sy += mp[1];
        }
        const cx = sx / descIds.length;
        const cy = sy / descIds.length;
        const cNode: PickableNode = {
          id: gid,
          bounds: { x: cx - 92, y: cy - 36, width: 184, height: 72 },
          shape: 'round-rect',
          cornerRadius: 10,
          zIndex: 15,
          pickable: true,
          isCollapsedGroup: true,
        };
        nodes.push(cNode);
        nodeById.set(gid, cNode);
      }

      const parallelRouted = routeParallelEdges(doc.graph.edges, effectivePositions, overrides, {
        parallelGap: 24,
        maxParallelEdges: view?.settings.maxParallelEdges ?? 8,
      });
      const routedMap = new Map(parallelRouted.map(r => [r.edgeId, r]));

      const edges: PickableEdge[] = [];
      const edgeByIdPick = new Map<ElementId, PickableEdge>();
      const edgeMeta = new Map<ElementId, RenderedEdgeMeta>();
      const handles: HitHandle[] = [];
      let orthoSiblingsMap: Map<string, ElementId[]> | null = null;

      const resolveEndPt = (
        edgeId: ElementId,
        end: 'source' | 'target',
        center: [number, number],
        nodePick: PickableNode | undefined,
        customAnchor: Point | undefined,
        towards: Point,
        anchorMode: EdgeAnchorMode
      ): Point => {
        if (draggingEndpoint && draggingEndpoint.edgeId === edgeId && draggingEndpoint.end === end) {
          if (draggingEndpoint.hoverNodeId) {
            const hoverNode = nodeById.get(draggingEndpoint.hoverNodeId);
            if (hoverNode) {
              const hc = {
                x: hoverNode.bounds.x + hoverNode.bounds.width * 0.5,
                y: hoverNode.bounds.y + hoverNode.bounds.height * 0.5,
              };
              const hsz = { width: hoverNode.bounds.width, height: hoverNode.bounds.height };
              const proj = projectWorldToNodeAnchor(
                hc,
                hsz,
                hoverNode.shape,
                draggingEndpoint.previewWorld,
                anchorMode === 'edge'
              );
              return resolveEdgeAnchorPoint(hc, hsz, hoverNode.shape, proj, towards, anchorMode, 1.5);
            }
          }
          return { ...draggingEndpoint.previewWorld };
        }
        const sz = nodePick ? { width: nodePick.bounds.width, height: nodePick.bounds.height } : undefined;
        return resolveEdgeAnchorPoint(
          { x: center[0], y: center[1] },
          sz,
          nodePick?.shape ?? 'round-rect',
          customAnchor,
          towards,
          anchorMode,
          1.5
        );
      };

      for (const ve of vis.visibleEdges) {
        const sNode = nodeById.get(ve.source);
        const tNode = nodeById.get(ve.target);
        const sp: [number, number] | undefined =
          effectivePositions[ve.source] ??
          (sNode ? [sNode.bounds.x + sNode.bounds.width * 0.5, sNode.bounds.y + sNode.bounds.height * 0.5] : undefined);
        const tp: [number, number] | undefined =
          effectivePositions[ve.target] ??
          (tNode ? [tNode.bounds.x + tNode.bounds.width * 0.5, tNode.bounds.y + tNode.bounds.height * 0.5] : undefined);
        if (!sp || !tp) continue;

        const ov = overrides[ve.id];
        const mode = ov?.mode ?? 'auto-curve';
        const anchorMode: EdgeAnchorMode = ov?.anchorMode ?? props.edgeAnchorMode ?? 'edge';
        let finalStart: Point = { x: sp[0], y: sp[1] };
        let finalEnd: Point = { x: tp[0], y: tp[1] };

        if (mode === 'straight') {
          if (draggingBend && draggingBend.edgeId === ve.id && draggingBend.index === -1) {
            const c = draggingBend.previewWorld;
            finalStart = resolveEndPt(ve.id, 'source', sp, sNode, ov?.sourceAnchor, c, anchorMode);
            finalEnd = resolveEndPt(ve.id, 'target', tp, tNode, ov?.targetAnchor, c, anchorMode);
            const flat = new Float32Array([finalStart.x, finalStart.y, c.x, c.y, finalEnd.x, finalEnd.y]);
            edges.push({ id: ve.id, curveKind: 0, points: flat, width: 2, zIndex: 5, pickable: true });
            edgeMeta.set(ve.id, {
              mode: 'manual-bends',
              smooth: false,
              labelPos: c,
              arrowFrom: c,
              arrowTo: finalEnd,
              sourceArrowFrom: c,
              sourceArrowTo: finalStart,
            });
            handles.push({ kind: 'edge-bend', id: ve.id, index: -1, pos: c });
          } else {
            const preEnd = resolveEndPt(ve.id, 'target', tp, tNode, ov?.targetAnchor, { x: sp[0], y: sp[1] }, anchorMode);
            finalStart = resolveEndPt(ve.id, 'source', sp, sNode, ov?.sourceAnchor, preEnd, anchorMode);
            finalEnd = resolveEndPt(ve.id, 'target', tp, tNode, ov?.targetAnchor, finalStart, anchorMode);
            const pts = new Float32Array([finalStart.x, finalStart.y, finalEnd.x, finalEnd.y]);
            const mid = { x: (finalStart.x + finalEnd.x) * 0.5, y: (finalStart.y + finalEnd.y) * 0.5 };
            edges.push({ id: ve.id, curveKind: 0, points: pts, width: 2, zIndex: 5, pickable: true });
            edgeMeta.set(ve.id, {
              mode: 'straight',
              smooth: false,
              labelPos: mid,
              arrowFrom: finalStart,
              arrowTo: finalEnd,
              sourceArrowFrom: finalEnd,
              sourceArrowTo: finalStart,
            });
            if (selectedSet.has(ve.id) && !ve.id.startsWith('agg:')) {
              const minMidSep = 16 / Math.max(cam.zoom, 1e-4);
              if (
                Math.hypot(mid.x - finalStart.x, mid.y - finalStart.y) >= minMidSep &&
                Math.hypot(mid.x - finalEnd.x, mid.y - finalEnd.y) >= minMidSep
              ) {
                handles.push({ kind: 'edge-bend', id: ve.id, index: -1, pos: mid });
              }
            }
          }
        } else if (mode === 'orthogonal') {
          if (!orthoSiblingsMap) {
            orthoSiblingsMap = new Map<string, ElementId[]>();
            for (const ed of vis.visibleEdges) {
              const key = ed.source < ed.target ? `${ed.source}|${ed.target}` : `${ed.target}|${ed.source}`;
              let arr = orthoSiblingsMap.get(key);
              if (!arr) {
                arr = [];
                orthoSiblingsMap.set(key, arr);
              }
              arr.push(ed.id);
            }
          }
          const pairKey = ve.source < ve.target ? `${ve.source}|${ve.target}` : `${ve.target}|${ve.source}`;
          const siblings = orthoSiblingsMap.get(pairKey) ?? [ve.id];
          const slotIndex = Math.max(0, siblings.indexOf(ve.id));
          const savedVia = ov?.bends?.[0]?.absolute;
          const liveVia =
            draggingOrtho && draggingOrtho.edgeId === ve.id
              ? draggingOrtho.previewVia
              : savedVia;
          const hasCustomSource = Boolean(
            ov?.sourceAnchor || (draggingEndpoint?.edgeId === ve.id && draggingEndpoint.end === 'source')
          );
          const hasCustomTarget = Boolean(
            ov?.targetAnchor || (draggingEndpoint?.edgeId === ve.id && draggingEndpoint.end === 'target')
          );
          const rawS = hasCustomSource
            ? resolveEndPt(ve.id, 'source', sp, sNode, ov?.sourceAnchor, { x: tp[0], y: tp[1] }, anchorMode)
            : { x: sp[0], y: sp[1] };
          const rawT = hasCustomTarget
            ? resolveEndPt(ve.id, 'target', tp, tNode, ov?.targetAnchor, { x: sp[0], y: sp[1] }, anchorMode)
            : { x: tp[0], y: tp[1] };
          const ortho = routeOrthogonalEdge(
            rawS,
            rawT,
            {
              sourceSize: hasCustomSource
                ? { width: 0, height: 0 }
                : sNode
                  ? { width: sNode.bounds.width, height: sNode.bounds.height }
                  : undefined,
              targetSize: hasCustomTarget
                ? { width: 0, height: 0 }
                : tNode
                  ? { width: tNode.bounds.width, height: tNode.bounds.height }
                  : undefined,
              slotIndex,
              slotCount: siblings.length,
              orthoOffset: ov?.orthoOffset ?? 0,
              viaPoint: liveVia,
            }
          );
          const pts = new Float32Array(ortho.points);
          const nPts = pts.length / 2;
          if (nPts >= 2 && anchorMode === 'edge') {
            if (!ov?.sourceAnchor && !(draggingEndpoint?.edgeId === ve.id && draggingEndpoint.end === 'source')) {
              const clippedS = resolveEndPt(
                ve.id,
                'source',
                sp,
                sNode,
                undefined,
                { x: pts[2]!, y: pts[3]! },
                anchorMode
              );
              pts[0] = clippedS.x;
              pts[1] = clippedS.y;
            }
            if (!ov?.targetAnchor && !(draggingEndpoint?.edgeId === ve.id && draggingEndpoint.end === 'target')) {
              const clippedT = resolveEndPt(
                ve.id,
                'target',
                tp,
                tNode,
                undefined,
                { x: pts[(nPts - 2) * 2]!, y: pts[(nPts - 2) * 2 + 1]! },
                anchorMode
              );
              pts[(nPts - 1) * 2] = clippedT.x;
              pts[(nPts - 1) * 2 + 1] = clippedT.y;
            }
          }
          finalStart = { x: pts[0]!, y: pts[1]! };
          finalEnd = { x: pts[(nPts - 1) * 2]!, y: pts[(nPts - 1) * 2 + 1]! };
          edges.push({ id: ve.id, curveKind: 0, points: pts, width: 2, zIndex: 5, pickable: true });
          edgeMeta.set(ve.id, {
            mode: 'orthogonal',
            smooth: false,
            ortho,
            labelPos: ortho.labelPos,
            arrowFrom: { x: pts[(nPts - 2) * 2]!, y: pts[(nPts - 2) * 2 + 1]! },
            arrowTo: finalEnd,
            sourceArrowFrom: { x: pts[2]!, y: pts[3]! },
            sourceArrowTo: finalStart,
          });
          if (selectedSet.has(ve.id) && !ve.id.startsWith('agg:')) {
            handles.push({ kind: 'overlay-handle', id: ve.id, index: 0, pos: ortho.handlePos });
          }
        } else if (mode === 'manual-bends' && ov?.bends && ov.bends.length > 0) {
          const resolvedPts = ov.bends.map((b, idx) => {
            if (draggingBend && draggingBend.edgeId === ve.id && draggingBend.index === idx) {
              return draggingBend.previewWorld;
            }
            return resolveBendWorldPoint({ x: sp[0], y: sp[1] }, { x: tp[0], y: tp[1] }, b).pt;
          });
          const isSmooth = ov.bends[0]?.smooth ?? true;
          const firstBend = resolvedPts[0]!;
          const lastBend = resolvedPts[resolvedPts.length - 1]!;
          finalStart = resolveEndPt(ve.id, 'source', sp, sNode, ov?.sourceAnchor, firstBend, anchorMode);
          finalEnd = resolveEndPt(ve.id, 'target', tp, tNode, ov?.targetAnchor, lastBend, anchorMode);

          if (resolvedPts.length === 1 && isSmooth) {
            const c = resolvedPts[0]!;
            edges.push({
              id: ve.id,
              curveKind: 1,
              points: new Float32Array([finalStart.x, finalStart.y, c.x, c.y, finalEnd.x, finalEnd.y]),
              width: 2,
              zIndex: 5,
              pickable: true,
            });
            edgeMeta.set(ve.id, {
              mode: 'manual-bends',
              smooth: true,
              labelPos: {
                x: 0.25 * finalStart.x + 0.5 * c.x + 0.25 * finalEnd.x,
                y: 0.25 * finalStart.y + 0.5 * c.y + 0.25 * finalEnd.y,
              },
              arrowFrom: c,
              arrowTo: finalEnd,
              sourceArrowFrom: c,
              sourceArrowTo: finalStart,
            });
          } else {
            const flat = new Float32Array((resolvedPts.length + 2) * 2);
            flat[0] = finalStart.x;
            flat[1] = finalStart.y;
            resolvedPts.forEach((p, idx) => {
              flat[(idx + 1) * 2] = p.x;
              flat[(idx + 1) * 2 + 1] = p.y;
            });
            flat[(resolvedPts.length + 1) * 2] = finalEnd.x;
            flat[(resolvedPts.length + 1) * 2 + 1] = finalEnd.y;
            edges.push({ id: ve.id, curveKind: 0, points: flat, width: 2, zIndex: 5, pickable: true });
            const midPt = resolvedPts[Math.floor(resolvedPts.length * 0.5)]!;
            edgeMeta.set(ve.id, {
              mode: 'manual-bends',
              smooth: isSmooth,
              labelPos: midPt,
              arrowFrom: lastBend,
              arrowTo: finalEnd,
              sourceArrowFrom: firstBend,
              sourceArrowTo: finalStart,
            });
          }

          if (selectedSet.has(ve.id) && !ve.id.startsWith('agg:')) {
            resolvedPts.forEach((pt, idx) => {
              handles.push({ kind: 'edge-bend', id: ve.id, index: idx, pos: pt });
            });
          }
        } else {
          const r = routedMap.get(ve.id);
          const liveBendCp =
            draggingBend && draggingBend.edgeId === ve.id && draggingBend.index === -1
              ? draggingBend.previewWorld
              : null;
          const cp = liveBendCp ?? r?.controlPoint ?? { x: (sp[0] + tp[0]) * 0.5, y: (sp[1] + tp[1]) * 0.5 };
          const towardsFromS = Math.hypot(cp.x - sp[0], cp.y - sp[1]) > 1 ? cp : { x: tp[0], y: tp[1] };
          const towardsFromT = Math.hypot(cp.x - tp[0], cp.y - tp[1]) > 1 ? cp : { x: sp[0], y: sp[1] };
          finalStart = resolveEndPt(ve.id, 'source', sp, sNode, ov?.sourceAnchor, towardsFromS, anchorMode);
          finalEnd = resolveEndPt(ve.id, 'target', tp, tNode, ov?.targetAnchor, towardsFromT, anchorMode);
          const lt = r?.labelT ?? 0.5;
          const mt = 1 - lt;
          const labelPos = {
            x: mt * mt * finalStart.x + 2 * mt * lt * cp.x + lt * lt * finalEnd.x,
            y: mt * mt * finalStart.y + 2 * mt * lt * cp.y + lt * lt * finalEnd.y,
          };
          edges.push({
            id: ve.id,
            curveKind: 1,
            points: new Float32Array([finalStart.x, finalStart.y, cp.x, cp.y, finalEnd.x, finalEnd.y]),
            width: 2,
            zIndex: 5,
            pickable: true,
          });
          edgeMeta.set(ve.id, {
            mode: 'auto-curve',
            smooth: true,
            labelPos,
            arrowFrom: cp,
            arrowTo: finalEnd,
            sourceArrowFrom: cp,
            sourceArrowTo: finalStart,
          });
          if (selectedSet.has(ve.id) && !ve.id.startsWith('agg:')) {
            const midPos = liveBendCp ?? labelPos;
            const minMidSep = 16 / Math.max(cam.zoom, 1e-4);
            if (
              liveBendCp !== null ||
              (Math.hypot(midPos.x - finalStart.x, midPos.y - finalStart.y) >= minMidSep &&
                Math.hypot(midPos.x - finalEnd.x, midPos.y - finalEnd.y) >= minMidSep)
            ) {
              handles.push({ kind: 'edge-bend', id: ve.id, index: -1, pos: midPos });
            }
          }
        }

        if (selectedSet.has(ve.id) && !ve.id.startsWith('agg:')) {
          handles.push({ kind: 'edge-endpoint', id: ve.id, index: 0, pos: finalStart });
          handles.push({ kind: 'edge-endpoint', id: ve.id, index: 1, pos: finalEnd });
        }
      }

      // 拖拽空分组或手动定尺寸分组时实时预览其外框偏移
      if (dragMode === 'group' && draggingGroupIds.length > 0) {
        for (const frag of vis.groupFragments) {
          if (!draggingGroupIds.includes(frag.groupId)) continue;
          const hasManualFrame = Boolean(view?.groupFrames?.[frag.groupId]?.offset && view?.groupFrames?.[frag.groupId]?.manualSize);
          if (draggingIds.length === 0 || hasManualFrame) {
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

      const groups: PickableGroup[] = vis.groupFragments.map(frag => ({
        id: frag.groupId,
        frame: frag.frame,
        headerRect: { x: frag.frame.x, y: frag.frame.y, width: frag.frame.width, height: 28 },
        toggleRect: { x: frag.frame.x + frag.frame.width - 26, y: frag.frame.y + 4, width: 20, height: 20 },
        depth: engine.state.ancestorsOf(frag.groupId).length + 1,
        pickable: true,
      }));

      // 单选节点或单选已展开分组时发射 8 方向缩放手柄（低缩放比元素过小时自动隐藏防遮挡）
      if (!engine.isReadonly() && selectionMirror.value.length === 1) {
        const selId = selectionMirror.value[0]!;
        const selNode = nodes.find(n => n.id === selId && !n.isCollapsedGroup);
        if (selNode) {
          if (selNode.bounds.width * cam.zoom >= 44 && selNode.bounds.height * cam.zoom >= 28) {
            handles.push(...buildResizeHandles(selId, selNode.bounds));
          }
        } else {
          const selFrag = vis.groupFragments.find(f => f.groupId === selId && f.total === 1);
          if (selFrag && selFrag.frame.width * cam.zoom >= 64 && selFrag.frame.height * cam.zoom >= 44) {
            handles.push(...buildResizeHandles(selId, selFrag.frame));
          }
        }
      }

      for (const e of edges) edgeByIdPick.set(e.id, e);
      return { handles, nodes, edges, groups, vis, routedMap, edgeMeta, nodeById, edgeByIdPick };
}

export type PickSnapshotResult = ReturnType<typeof buildPickSnapshotForDoc>;
