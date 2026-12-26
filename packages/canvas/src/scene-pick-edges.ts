import type {
  EdgeRouteOverride,
  ElementId,
  Point,
  projectVisibleGraph,
  TopoDocument,
  TopoEngineInstance,
} from '@kaiyangjs/core';
import {
  projectWorldToNodeAnchor,
  resolveBendWorldPoint,
  resolveEdgeAnchorPoint,
  resolveNodePortPoint,
  rotatePointAround,
  routeOrthogonalEdge,
  routeParallelEdges,
  type EdgeAnchorMode,
  type HitHandle,
  type PickableEdge,
  type PickableNode,
} from '@kaiyangjs/scene';
import type { DraggingBendState, DraggingEndpointState, DraggingOrthoState, RenderedEdgeMeta } from './canvas-types';

export interface BuildScenePickEdgesParams {
  doc: TopoDocument;
  engine: TopoEngineInstance;
  activeVisibleEdges: ReturnType<typeof projectVisibleGraph>['visibleEdges'];
  nodeById: ReadonlyMap<ElementId, PickableNode>;
  effectivePositions: Record<ElementId, [number, number]>;
  overrides: Readonly<Record<ElementId, EdgeRouteOverride>>;
  maxParallelEdges: number;
  parallelGap?: number;
  selectedSet: ReadonlySet<ElementId>;
  edgeAnchorMode: EdgeAnchorMode;
  zoom: number;
  draggingBend: DraggingBendState | null;
  draggingOrtho: DraggingOrthoState | null;
  draggingEndpoint: DraggingEndpointState | null;
}

export function buildScenePickEdges(params: BuildScenePickEdgesParams) {
  const {
    doc,
    engine,
    activeVisibleEdges,
    nodeById,
    effectivePositions,
    overrides,
    maxParallelEdges,
    parallelGap: propParallelGap,
    selectedSet,
    edgeAnchorMode: defaultAnchorMode,
    zoom,
    draggingBend,
    draggingOrtho,
    draggingEndpoint,
  } = params;
  const resolvedParallelGap =
    typeof propParallelGap === 'number' && Number.isFinite(propParallelGap) && propParallelGap > 0
      ? propParallelGap
      : (doc.views[doc.activeView]?.settings.parallelGap ?? 24);

  // 统计每个可见节点的连接度，并对同一侧连接多条边的节点自动计算均匀扇出锚点，防止高扇出节点连线堆叠
  const nodeDegreeMap = new Map<ElementId, number>();
  const rawEdgeMap = new Map<ElementId, ReturnType<typeof engine.state.getEdge>>();
  const visibleRawEdges: NonNullable<ReturnType<typeof engine.state.getEdge>>[] = [];
  type FanSide = 'top' | 'right' | 'bottom' | 'left';
  const sideBuckets = new Map<string, Array<{ edgeId: ElementId; end: 'source' | 'target'; sortVal: number }>>();
  for (const ve of activeVisibleEdges) {
    const sNode = nodeById.get(ve.source);
    const tNode = nodeById.get(ve.target);
    if (!sNode || !tNode) continue;
    nodeDegreeMap.set(ve.source, (nodeDegreeMap.get(ve.source) ?? 0) + 1);
    nodeDegreeMap.set(ve.target, (nodeDegreeMap.get(ve.target) ?? 0) + 1);
    const ov = overrides[ve.id];
    const scx = sNode.bounds.x + sNode.bounds.width * 0.5;
    const scy = sNode.bounds.y + sNode.bounds.height * 0.5;
    const tcx = tNode.bounds.x + tNode.bounds.width * 0.5;
    const tcy = tNode.bounds.y + tNode.bounds.height * 0.5;
    const dx = tcx - scx;
    const dy = tcy - scy;
    const addEnd = (
      nid: ElementId,
      nodePick: PickableNode,
      end: 'source' | 'target',
      vx: number,
      vy: number,
      hasCustom: boolean
    ) => {
      if (hasCustom) return;
      const rot = nodePick.rotation ?? 0;
      let lvx = vx;
      let lvy = vy;
      if (rot && Math.abs(rot % 360) > 1e-6) {
        const rad = (-rot * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        lvx = vx * cos - vy * sin;
        lvy = vx * sin + vy * cos;
      }
      const hw = Math.max(1, nodePick.bounds.width * 0.5);
      const hh = Math.max(1, nodePick.bounds.height * 0.5);
      let side: FanSide;
      let sortVal: number;
      if (Math.abs(lvx) / hw >= Math.abs(lvy) / hh) {
        side = lvx >= 0 ? 'right' : 'left';
        sortVal = lvy;
      } else {
        side = lvy >= 0 ? 'bottom' : 'top';
        sortVal = lvx;
      }
      const key = `${nid}|${side}`;
      let bucket = sideBuckets.get(key);
      if (!bucket) {
        bucket = [];
        sideBuckets.set(key, bucket);
      }
      bucket.push({ edgeId: ve.id, end, sortVal });
    };
    const rawEdge = engine.state.getEdge(ve.id);
    if (rawEdge && !rawEdgeMap.has(ve.id)) {
      rawEdgeMap.set(ve.id, rawEdge);
      visibleRawEdges.push(rawEdge);
    }
    addEnd(ve.source, sNode, 'source', dx, dy, Boolean(ov?.sourceAnchor || rawEdge?.sourcePort));
    addEnd(ve.target, tNode, 'target', -dx, -dy, Boolean(ov?.targetAnchor || rawEdge?.targetPort));
  }

  const autoFanAnchors = new Map<string, Point>();
  for (const [key, list] of sideBuckets) {
    if (list.length < 2) continue;
    const side = key.slice(key.lastIndexOf('|') + 1) as FanSide;
    list.sort((a, b) => a.sortVal - b.sortVal);
    const count = list.length;
    const span = Math.min(0.82, 0.24 + (count - 2) * 0.1);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : -span * 0.5 + (i / (count - 1)) * span;
      const anchor: Point =
        side === 'right'
          ? { x: 0.5, y: t }
          : side === 'left'
            ? { x: -0.5, y: t }
            : side === 'bottom'
              ? { x: t, y: 0.5 }
              : { x: t, y: -0.5 };
      autoFanAnchors.set(`${list[i]!.edgeId}|${list[i]!.end}`, anchor);
    }
  }

  const parallelRouted = routeParallelEdges(
    visibleRawEdges as unknown as typeof doc.graph.edges,
    effectivePositions,
    overrides,
    {
      parallelGap: resolvedParallelGap,
      maxParallelEdges,
    }
  );
  const routedMap = new Map(parallelRouted.map((r) => [r.edgeId, r]));

  const edges: PickableEdge[] = [];
  const edgeByIdPick = new Map<ElementId, PickableEdge>();
  const edgeMeta = new Map<ElementId, RenderedEdgeMeta>();
  const edgeEndpoints = new Map<ElementId, { source: ElementId; target: ElementId }>();
  const handles: HitHandle[] = [];
  let orthoSiblingsMap: Map<string, ElementId[]> | null = null;

  const resolveEndPt = (
    edgeId: ElementId,
    end: 'source' | 'target',
    center: [number, number],
    nodePick: PickableNode | undefined,
    customAnchor: Point | undefined,
    towards: Point,
    anchorMode: EdgeAnchorMode,
    portId?: string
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
          if (draggingEndpoint.hoverPortId) {
            const hoverRec = engine.state.getNode(hoverNode.id);
            const portPt = resolveNodePortPoint(
              {
                x: hc.x,
                y: hc.y,
                width: hsz.width,
                height: hsz.height,
                rotation: hoverNode.rotation ?? 0,
              },
              hoverRec?.ports,
              draggingEndpoint.hoverPortId
            );
            if (portPt) return portPt;
          }
          const hoverRot = hoverNode.rotation ?? 0;
          const localPreview = hoverRot
            ? rotatePointAround(draggingEndpoint.previewWorld, hc, -hoverRot)
            : draggingEndpoint.previewWorld;
          const proj = projectWorldToNodeAnchor(hc, hsz, hoverNode.shape, localPreview, anchorMode === 'edge');
          return resolveEdgeAnchorPoint(hc, hsz, hoverNode.shape, proj, towards, anchorMode, 1.5, hoverRot);
        }
      }
      return { ...draggingEndpoint.previewWorld };
    }
    if (portId && nodePick) {
      const rawNode = engine.state.getNode(nodePick.id);
      const portPt = resolveNodePortPoint(
        {
          x: center[0],
          y: center[1],
          width: nodePick.bounds.width,
          height: nodePick.bounds.height,
          rotation: nodePick.rotation ?? 0,
        },
        rawNode?.ports,
        portId
      );
      if (portPt) return portPt;
    }
    const effectiveAnchor =
      customAnchor ?? (anchorMode === 'edge' ? autoFanAnchors.get(`${edgeId}|${end}`) : undefined);
    const sz = nodePick ? { width: nodePick.bounds.width, height: nodePick.bounds.height } : undefined;
    return resolveEdgeAnchorPoint(
      { x: center[0], y: center[1] },
      sz,
      nodePick?.shape ?? 'round-rect',
      effectiveAnchor,
      towards,
      anchorMode,
      1.5,
      nodePick?.rotation ?? 0
    );
  };

  for (const ve of activeVisibleEdges) {
    const sNode = nodeById.get(ve.source);
    const tNode = nodeById.get(ve.target);
    const sp: [number, number] | undefined =
      effectivePositions[ve.source] ??
      (sNode ? [sNode.bounds.x + sNode.bounds.width * 0.5, sNode.bounds.y + sNode.bounds.height * 0.5] : undefined);
    const tp: [number, number] | undefined =
      effectivePositions[ve.target] ??
      (tNode ? [tNode.bounds.x + tNode.bounds.width * 0.5, tNode.bounds.y + tNode.bounds.height * 0.5] : undefined);
    if (!sp || !tp) continue;

    const rawEdgeRec = rawEdgeMap.has(ve.id) ? rawEdgeMap.get(ve.id) : engine.state.getEdge(ve.id);
    const edgeZ = rawEdgeRec?.zIndex ?? 0;
    const ov = overrides[ve.id];
    const mode = ov?.mode ?? 'auto-curve';
    const anchorMode: EdgeAnchorMode = ov?.anchorMode ?? defaultAnchorMode ?? 'edge';
    let finalStart: Point = { x: sp[0], y: sp[1] };
    let finalEnd: Point = { x: tp[0], y: tp[1] };
    edgeEndpoints.set(ve.id, { source: ve.source, target: ve.target });

    const srcPortId = rawEdgeRec?.sourcePort;
    const tgtPortId = rawEdgeRec?.targetPort;
    if (mode === 'straight') {
      if (draggingBend && draggingBend.edgeId === ve.id && draggingBend.index === -1) {
        const c = draggingBend.previewWorld;
        finalStart = resolveEndPt(ve.id, 'source', sp, sNode, ov?.sourceAnchor, c, anchorMode, srcPortId);
        finalEnd = resolveEndPt(ve.id, 'target', tp, tNode, ov?.targetAnchor, c, anchorMode, tgtPortId);
        const flat = new Float32Array([finalStart.x, finalStart.y, c.x, c.y, finalEnd.x, finalEnd.y]);
        edges.push({ id: ve.id, curveKind: 0, points: flat, width: 2, zIndex: edgeZ, pickable: true });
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
        const preEnd = resolveEndPt(
          ve.id,
          'target',
          tp,
          tNode,
          ov?.targetAnchor,
          { x: sp[0], y: sp[1] },
          anchorMode,
          tgtPortId
        );
        finalStart = resolveEndPt(ve.id, 'source', sp, sNode, ov?.sourceAnchor, preEnd, anchorMode, srcPortId);
        finalEnd = resolveEndPt(ve.id, 'target', tp, tNode, ov?.targetAnchor, finalStart, anchorMode, tgtPortId);
        const pts = new Float32Array([finalStart.x, finalStart.y, finalEnd.x, finalEnd.y]);
        const mid = { x: (finalStart.x + finalEnd.x) * 0.5, y: (finalStart.y + finalEnd.y) * 0.5 };
        edges.push({ id: ve.id, curveKind: 0, points: pts, width: 2, zIndex: edgeZ, pickable: true });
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
          const minMidSep = 16 / Math.max(zoom, 1e-4);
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
        for (const ed of activeVisibleEdges) {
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
      const liveVia = draggingOrtho && draggingOrtho.edgeId === ve.id ? draggingOrtho.previewVia : savedVia;
      const hasCustomSource = Boolean(
        ov?.sourceAnchor || srcPortId || (draggingEndpoint?.edgeId === ve.id && draggingEndpoint.end === 'source')
      );
      const hasCustomTarget = Boolean(
        ov?.targetAnchor || tgtPortId || (draggingEndpoint?.edgeId === ve.id && draggingEndpoint.end === 'target')
      );
      const rawS = hasCustomSource
        ? resolveEndPt(ve.id, 'source', sp, sNode, ov?.sourceAnchor, { x: tp[0], y: tp[1] }, anchorMode, srcPortId)
        : { x: sp[0], y: sp[1] };
      const rawT = hasCustomTarget
        ? resolveEndPt(ve.id, 'target', tp, tNode, ov?.targetAnchor, { x: sp[0], y: sp[1] }, anchorMode, tgtPortId)
        : { x: tp[0], y: tp[1] };
      const ortho = routeOrthogonalEdge(rawS, rawT, {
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
      });
      const pts = new Float32Array(ortho.points);
      const nPts = pts.length / 2;
      if (nPts >= 2 && anchorMode === 'edge') {
        if (!hasCustomSource) {
          const clippedS = resolveEndPt(ve.id, 'source', sp, sNode, undefined, { x: pts[2]!, y: pts[3]! }, anchorMode);
          pts[0] = clippedS.x;
          pts[1] = clippedS.y;
        }
        if (!hasCustomTarget) {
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
      edges.push({ id: ve.id, curveKind: 0, points: pts, width: 2, zIndex: edgeZ, pickable: true });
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
      finalStart = resolveEndPt(ve.id, 'source', sp, sNode, ov?.sourceAnchor, firstBend, anchorMode, srcPortId);
      finalEnd = resolveEndPt(ve.id, 'target', tp, tNode, ov?.targetAnchor, lastBend, anchorMode, tgtPortId);

      if (resolvedPts.length === 1 && isSmooth) {
        const c = resolvedPts[0]!;
        edges.push({
          id: ve.id,
          curveKind: 1,
          points: new Float32Array([finalStart.x, finalStart.y, c.x, c.y, finalEnd.x, finalEnd.y]),
          width: 2,
          zIndex: edgeZ,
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
        edges.push({ id: ve.id, curveKind: 0, points: flat, width: 2, zIndex: edgeZ, pickable: true });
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
        draggingBend && draggingBend.edgeId === ve.id && draggingBend.index === -1 ? draggingBend.previewWorld : null;
      const cp = liveBendCp ?? r?.controlPoint ?? { x: (sp[0] + tp[0]) * 0.5, y: (sp[1] + tp[1]) * 0.5 };
      const towardsFromS = Math.hypot(cp.x - sp[0], cp.y - sp[1]) > 1 ? cp : { x: tp[0], y: tp[1] };
      const towardsFromT = Math.hypot(cp.x - tp[0], cp.y - tp[1]) > 1 ? cp : { x: sp[0], y: sp[1] };
      finalStart = resolveEndPt(ve.id, 'source', sp, sNode, ov?.sourceAnchor, towardsFromS, anchorMode, srcPortId);
      finalEnd = resolveEndPt(ve.id, 'target', tp, tNode, ov?.targetAnchor, towardsFromT, anchorMode, tgtPortId);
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
        zIndex: edgeZ,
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
        const minMidSep = 16 / Math.max(zoom, 1e-4);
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

  // 按 zIndex 升序排列连线，高 zIndex 渲染在顶层
  edges.sort((a, b) => a.zIndex - b.zIndex);

  return {
    edges,
    edgeByIdPick,
    edgeMeta,
    edgeEndpoints,
    handles,
    routedMap,
    nodeDegreeMap,
  };
}
