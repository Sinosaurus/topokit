import type { Ref, ShallowRef } from 'vue';
import type {
  ElementId,
  HitTarget,
  Point,
  Rect,
  TelemetryCollector,
  TopoDocument,
  TopoEngineInstance,
  ZoneInstance,
} from '@nova-cbb/topo-core';
import {
  hitTest,
  HybridSpatialIndex,
  resolveSemanticLodLevel,
  type EdgeAnchorMode,
  type LodThresholdConfig,
  type PickableEdge,
  type PickableNode,
  type SemanticLodLevel,
  type SpatialItem,
} from '@nova-cbb/topo-scene';
import { evaluateEasing } from './animation-helpers';
import { collectGroupDescendantNodes, pointInsideRect } from './geometry-helpers';
import { computeGroupWorldWidthsForEngine, type PickSnapshotResult } from './scene-builder';
import type {
  InteractionMutableState,
  ViewportFitOptions,
  ViewportTransitionOptions,
  ZoomRangeConfig,
} from './types';

export const DEFAULT_MIN_ZOOM = 0.08;
export const DEFAULT_MAX_ZOOM = 3.5;
export const DEFAULT_FIT_MAX_ZOOM = 1.5;

export interface ResolvedZoomBounds {
  min: number;
  max: number;
}

/** 解析并规整画布全局缩放边界（类似地图 minZoom / maxZoom） */
export function resolveZoomBounds(minZoom?: number, maxZoom?: number): ResolvedZoomBounds {
  const rawMin = typeof minZoom === 'number' && Number.isFinite(minZoom) && minZoom > 0 ? minZoom : DEFAULT_MIN_ZOOM;
  const rawMax = typeof maxZoom === 'number' && Number.isFinite(maxZoom) && maxZoom > 0 ? maxZoom : DEFAULT_MAX_ZOOM;
  const min = Math.max(0.01, rawMin);
  const max = Math.max(min, rawMax);
  return { min, max };
}

/** 解析默认进入/自适应视图时的缩放范围，自动收敛在全局 [minZoom, maxZoom] 之内 */
export function resolveInitialZoomBounds(
  minZoom?: number,
  maxZoom?: number,
  initialZoomRange?: ZoomRangeConfig | null
): ResolvedZoomBounds {
  const globalBounds = resolveZoomBounds(minZoom, maxZoom);
  let rawInitMin: number | undefined;
  let rawInitMax: number | undefined;
  if (Array.isArray(initialZoomRange)) {
    rawInitMin = initialZoomRange[0];
    rawInitMax = initialZoomRange[1];
  } else if (initialZoomRange && typeof initialZoomRange === 'object') {
    const obj = initialZoomRange as { min?: number; max?: number };
    rawInitMin = obj.min;
    rawInitMax = obj.max;
  }
  const defaultMax = Math.max(globalBounds.min, Math.min(globalBounds.max, DEFAULT_FIT_MAX_ZOOM));
  const minCandidate =
    typeof rawInitMin === 'number' && Number.isFinite(rawInitMin) && rawInitMin > 0
      ? rawInitMin
      : globalBounds.min;
  const maxCandidate =
    typeof rawInitMax === 'number' && Number.isFinite(rawInitMax) && rawInitMax > 0
      ? rawInitMax
      : defaultMax;
  const min = Math.max(globalBounds.min, Math.min(globalBounds.max, minCandidate));
  const max = Math.max(min, Math.min(globalBounds.max, maxCandidate));
  return { min, max };
}

export function clampZoom(zoom: number, bounds: ResolvedZoomBounds): number {
  if (!Number.isFinite(zoom)) return bounds.min;
  return Math.max(bounds.min, Math.min(bounds.max, zoom));
}

export interface ViewportControllerDeps {
  ix: InteractionMutableState;
  engineRef: ShallowRef<TopoEngineInstance | null>;
  containerRef: Ref<HTMLDivElement | null>;
  canvasRef: Ref<HTMLCanvasElement | null>;
  selectionMirror: ShallowRef<readonly ElementId[]>;
  zoomMirror: ShallowRef<number>;
  cam: { tx: number; ty: number; zoom: number };
  getEffectiveLodConfig: () => LodThresholdConfig;
  getEdgeAnchorMode: () => EdgeAnchorMode;
  getAutoGroupCollapseOnZoom: () => boolean;
  getDrillDownGroupId?: () => ElementId | null;
  getMinZoom?: () => number | undefined;
  getMaxZoom?: () => number | undefined;
  getInitialZoomRange?: () => ZoomRangeConfig | null | undefined;
  getDefaultZoom?: () => number | undefined;
  getTelemetry: () => TelemetryCollector;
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
  invalidateC2dCache: () => void;
  invalidateFlowCache: () => void;
  requestRender: () => void;
}

export function createViewportController(deps: ViewportControllerDeps) {
  const {
    ix,
    engineRef,
    containerRef,
    canvasRef,
    selectionMirror,
    zoomMirror,
    cam,
    getEffectiveLodConfig,
    getEdgeAnchorMode,
    getAutoGroupCollapseOnZoom,
    getTelemetry,
    computeEffectivePositions,
    buildPickSnapshot,
    invalidateC2dCache,
    invalidateFlowCache,
    requestRender,
  } = deps;

  let lastSemanticLod: SemanticLodLevel = resolveSemanticLodLevel(cam.zoom, getEffectiveLodConfig());
  let staticCacheKey = '';
  let cachedBaseResolved: Record<string, [number, number]> = {};
  let cachedZones: ZoneInstance[] = [];
  let cachedZoneOffsets: Record<string, [number, number]> = {};
  let cachedStaticSnap: PickSnapshotResult | null = null;
  let lastFixedHitBoxes: Array<{ id: ElementId; rect: Rect }> = [];
  let cameraTweenRafId = 0;
  const nodeSpatialIndex = new HybridSpatialIndex();
  const edgeSpatialIndex = new HybridSpatialIndex();

  const cancelCameraTransition = () => {
    if (cameraTweenRafId) {
      cancelAnimationFrame(cameraTweenRafId);
      cameraTweenRafId = 0;
    }
  };

  const invalidateStaticCache = () => {
    staticCacheKey = '';
    invalidateFlowCache();
    ix.dragStaticValid = false;
  };

  const setLastFixedHitBoxes = (boxes: Array<{ id: ElementId; rect: Rect }>) => {
    lastFixedHitBoxes = boxes;
  };

  const getLastSemanticLod = (): SemanticLodLevel => lastSemanticLod;

  const setLastSemanticLod = (next: SemanticLodLevel) => {
    lastSemanticLod = next;
  };

  const syncAutoGroupCollapseIfNeeded = (zoom: number): void => {
    if (!getAutoGroupCollapseOnZoom()) return;
    const engine = engineRef.value;
    if (!engine) return;
    if (engine.getDocument().groups.length === 0) return;
    const changed = engine.groups.syncZoomCollapse(zoom, computeGroupWorldWidthsForEngine(engine));
    if (changed) {
      invalidateStaticCache();
      invalidateC2dCache();
    }
  };

  const getZoomBounds = (): ResolvedZoomBounds =>
    resolveZoomBounds(deps.getMinZoom?.(), deps.getMaxZoom?.());

  const getInitialZoomBounds = (override?: { minZoom?: number; maxZoom?: number }): ResolvedZoomBounds => {
    const globalBounds = getZoomBounds();
    const baseInit = resolveInitialZoomBounds(
      globalBounds.min,
      globalBounds.max,
      deps.getInitialZoomRange?.()
    );
    const min = override?.minZoom !== undefined && Number.isFinite(override.minZoom) && override.minZoom > 0
      ? Math.max(globalBounds.min, Math.min(globalBounds.max, override.minZoom))
      : baseInit.min;
    const max = override?.maxZoom !== undefined && Number.isFinite(override.maxZoom) && override.maxZoom > 0
      ? Math.max(min, Math.min(globalBounds.max, override.maxZoom))
      : Math.max(min, baseInit.max);
    return { min, max };
  };

  const commitViewportZoom = (nextZoom: number): number => {
    const clamped = clampZoom(nextZoom, getZoomBounds());
    cam.zoom = clamped;
    if (Math.abs(clamped - zoomMirror.value) >= 0.004) zoomMirror.value = clamped;
    const nextLod = resolveSemanticLodLevel(clamped, getEffectiveLodConfig());
    if (nextLod !== lastSemanticLod) {
      lastSemanticLod = nextLod;
      invalidateC2dCache();
    }
    engineRef.value?.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom, lodLevel: nextLod });
    syncAutoGroupCollapseIfNeeded(clamped);
    return clamped;
  };

  const applyCameraTarget = (
    target: { tx: number; ty: number; zoom: number },
    opts?: ViewportTransitionOptions
  ) => {
    cancelCameraTransition();
    const targetZoom = clampZoom(target.zoom, getZoomBounds());
    const shouldAnimate = Boolean(
      (opts?.animate || (typeof opts?.durationMs === 'number' && opts.durationMs > 0)) &&
        typeof requestAnimationFrame === 'function'
    );
    const durationMs = Math.max(16, Math.min(2000, opts?.durationMs ?? 320));
    const easing = opts?.easing ?? 'ease-out';

    if (
      !shouldAnimate ||
      (Math.abs(target.tx - cam.tx) < 0.25 &&
        Math.abs(target.ty - cam.ty) < 0.25 &&
        Math.abs(targetZoom - cam.zoom) < 0.001)
    ) {
      cam.tx = target.tx;
      cam.ty = target.ty;
      commitViewportZoom(targetZoom);
      requestRender();
      return;
    }

    const startTx = cam.tx;
    const startTy = cam.ty;
    const startZoom = cam.zoom;
    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const step = (now: number) => {
      const elapsed = Math.max(0, now - startTime);
      const rawT = Math.min(1, elapsed / durationMs);
      const eased = evaluateEasing(rawT, easing);
      cam.tx = startTx + (target.tx - startTx) * eased;
      cam.ty = startTy + (target.ty - startTy) * eased;
      commitViewportZoom(startZoom + (targetZoom - startZoom) * eased);
      requestRender();
      if (rawT < 1) {
        cameraTweenRafId = requestAnimationFrame(step);
      } else {
        cameraTweenRafId = 0;
      }
    };
    cameraTweenRafId = requestAnimationFrame(step);
  };

  const zoomToCenter = (targetZoom: number, opts?: ViewportTransitionOptions) => {
    const el = containerRef.value;
    if (!el) return;
    const cw = el.clientWidth || 800;
    const ch = el.clientHeight || 600;
    const cx = cw * 0.5;
    const cy = ch * 0.5;
    const clamped = clampZoom(targetZoom, getZoomBounds());
    const ratio = clamped / Math.max(cam.zoom, 1e-4);
    const nextTx = cx - (cx - cam.tx) * ratio;
    const nextTy = cy - (cy - cam.ty) * ratio;
    applyCameraTarget({ tx: nextTx, ty: nextTy, zoom: clamped }, opts);
  };

  const computeContentBounds = (engine: TopoEngineInstance) => {
    const { snap } = getStaticScene(engine);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const n of snap.nodes) {
      minX = Math.min(minX, n.bounds.x - 40);
      minY = Math.min(minY, n.bounds.y - 40);
      maxX = Math.max(maxX, n.bounds.x + n.bounds.width + 40);
      maxY = Math.max(maxY, n.bounds.y + n.bounds.height + 40);
    }
    for (const g of snap.groups) {
      minX = Math.min(minX, g.frame.x - 24);
      minY = Math.min(minY, g.frame.y - 24);
      maxX = Math.max(maxX, g.frame.x + g.frame.width + 24);
      maxY = Math.max(maxY, g.frame.y + g.frame.height + 24);
    }
    if (!Number.isFinite(minX)) return null;
    return { minX, minY, maxX, maxY };
  };

  const fitView = (opts?: ViewportFitOptions) => {
    const engine = engineRef.value;
    const el = containerRef.value;
    if (!engine || !el) return;
    const bounds = computeContentBounds(engine);
    if (!bounds) return;

    const w = Math.max(200, bounds.maxX - bounds.minX);
    const hRect = Math.max(150, bounds.maxY - bounds.minY);
    const cw = el.clientWidth || 800;
    const ch = el.clientHeight || 600;
    const pad = typeof opts?.padding === 'number' && Number.isFinite(opts.padding) ? Math.max(0, opts.padding) : 40;
    const rawFit = Math.min(Math.max(40, cw - pad * 2) / w, Math.max(40, ch - pad * 2) / hRect);
    const fitBounds = getInitialZoomBounds({ minZoom: opts?.minZoom, maxZoom: opts?.maxZoom });
    const nextZoom = clampZoom(rawFit, fitBounds);
    const nextTx = (cw - w * nextZoom) * 0.5 - bounds.minX * nextZoom;
    const nextTy = (ch - hRect * nextZoom) * 0.5 - bounds.minY * nextZoom;
    applyCameraTarget({ tx: nextTx, ty: nextTy, zoom: nextZoom }, opts);
  };

  const applyInitialViewport = (opts?: ViewportTransitionOptions) => {
    const engine = engineRef.value;
    const el = containerRef.value;
    if (!engine || !el) return;
    const rawDefaultZoom = deps.getDefaultZoom?.();
    if (typeof rawDefaultZoom === 'number' && Number.isFinite(rawDefaultZoom) && rawDefaultZoom > 0) {
      const bounds = computeContentBounds(engine);
      const cw = el.clientWidth || 800;
      const ch = el.clientHeight || 600;
      const nextZoom = clampZoom(rawDefaultZoom, getZoomBounds());
      if (!bounds) {
        applyCameraTarget({ tx: cam.tx, ty: cam.ty, zoom: nextZoom }, opts);
        return;
      }
      const cxWorld = (bounds.minX + bounds.maxX) * 0.5;
      const cyWorld = (bounds.minY + bounds.maxY) * 0.5;
      const nextTx = cw * 0.5 - cxWorld * nextZoom;
      const nextTy = ch * 0.5 - cyWorld * nextZoom;
      applyCameraTarget({ tx: nextTx, ty: nextTy, zoom: nextZoom }, opts);
      return;
    }
    fitView(opts);
  };

  const focusNode = (targetId: ElementId, targetZoom?: number, opts?: ViewportTransitionOptions) => {
    const engine = engineRef.value;
    const el = containerRef.value;
    if (!engine || !el) return;
    const doc = engine.getDocument();
    const { positions } = computeEffectivePositions(doc, false);
    let pt = positions[targetId];
    if (!pt) {
      const desc = collectGroupDescendantNodes(engine, targetId);
      if (desc.length > 0) pt = positions[desc[0]!];
    }
    if (!pt) return;
    const cw = el.clientWidth || 800;
    const ch = el.clientHeight || 600;
    const nextZoom = targetZoom ?? Math.max(0.9, Math.min(1.35, cam.zoom));
    const nextTx = cw * 0.5 - pt[0] * nextZoom;
    const nextTy = ch * 0.5 - pt[1] * nextZoom;
    applyCameraTarget({ tx: nextTx, ty: nextTy, zoom: nextZoom }, opts);
  };

  const setCamera = (
    next: { tx?: number; ty?: number; zoom?: number },
    opts?: ViewportTransitionOptions
  ) => {
    const targetTx = next.tx ?? cam.tx;
    const targetTy = next.ty ?? cam.ty;
    const targetZoom = next.zoom ?? cam.zoom;
    if (opts?.animate || (typeof opts?.durationMs === 'number' && opts.durationMs > 0)) {
      applyCameraTarget({ tx: targetTx, ty: targetTy, zoom: targetZoom }, opts);
      return;
    }
    cancelCameraTransition();
    cam.tx = targetTx;
    cam.ty = targetTy;
    if (next.zoom !== undefined) {
      commitViewportZoom(next.zoom);
    } else {
      engineRef.value?.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom });
    }
    requestRender();
  };

  const getStaticScene = (engine: TopoEngineInstance) => {
    const doc = engine.getDocument();
    const collapsedKey = Array.from(engine.groups.getCollapsedIds()).sort().join(',');
    const selKey = selectionMirror.value.join(',');
    const zoomBucket = selectionMirror.value.length === 1 ? Math.round(cam.zoom * 20) : 0;
    const drillKey = deps.getDrillDownGroupId?.() ?? '';
    const key = `${engine.state.revision}|${doc.activeView}|${collapsedKey}|${selKey}|${zoomBucket}|${getEdgeAnchorMode()}|${engine.isReadonly() ? 1 : 0}|${drillKey}`;
    if (key === staticCacheKey && cachedStaticSnap) {
      return {
        doc,
        baseResolved: cachedBaseResolved,
        zones: cachedZones,
        zoneOffsets: cachedZoneOffsets,
        snap: cachedStaticSnap,
      };
    }
    const { baseResolved, zones, zoneOffsets } = computeEffectivePositions(doc, false);
    const snap = buildPickSnapshot(doc, baseResolved, false);
    const nodeItems: SpatialItem[] = new Array(snap.nodes.length);
    for (let i = 0; i < snap.nodes.length; i++) {
      const n = snap.nodes[i]!;
      let minX = n.bounds.x;
      let minY = n.bounds.y;
      let maxX = n.bounds.x + n.bounds.width;
      let maxY = n.bounds.y + n.bounds.height;
      if (n.subPrimitives) {
        for (let j = 0; j < n.subPrimitives.length; j++) {
          const sb = n.subPrimitives[j]!.bounds;
          if (sb.x < minX) minX = sb.x;
          if (sb.y < minY) minY = sb.y;
          if (sb.x + sb.width > maxX) maxX = sb.x + sb.width;
          if (sb.y + sb.height > maxY) maxY = sb.y + sb.height;
        }
      }
      nodeItems[i] = {
        id: n.id,
        minX,
        minY,
        maxX,
        maxY,
        zIndex: n.zIndex,
        pickable: n.pickable,
      };
    }
    nodeSpatialIndex.rebuild(nodeItems);
    const edgeItems: SpatialItem[] = new Array(snap.edges.length);
    for (let i = 0; i < snap.edges.length; i++) {
      const e = snap.edges[i]!;
      const pts = e.points;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let j = 0; j + 1 < pts.length; j += 2) {
        const px = pts[j]!;
        const py = pts[j + 1]!;
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
      }
      edgeItems[i] = {
        id: e.id,
        minX,
        minY,
        maxX,
        maxY,
        zIndex: e.zIndex,
        pickable: e.pickable,
      };
    }
    edgeSpatialIndex.rebuild(edgeItems);
    staticCacheKey = key;
    cachedBaseResolved = baseResolved;
    cachedZones = zones;
    cachedZoneOffsets = zoneOffsets;
    cachedStaticSnap = snap;
    return { doc, baseResolved, zones, zoneOffsets, snap };
  };

  const getSceneMetrics = () => {
    const engine = engineRef.value;
    const el = containerRef.value;
    if (!engine || !el) return null;
    const canReuse = ix.dragMode === 'none' || ix.dragMode === 'pan' || ix.dragMode === 'brush';
    const { positions, zones } = canReuse
      ? (() => {
          const sc = getStaticScene(engine);
          return { positions: sc.baseResolved, zones: sc.zones };
        })()
      : computeEffectivePositions(engine.getDocument(), true);
    return {
      canvasWidth: el.clientWidth || 800,
      canvasHeight: el.clientHeight || 600,
      camera: { ...cam },
      positions,
      zones,
    };
  };

  const runSpatialHitTest = (worldPt: Point, snap: PickSnapshotResult): HitTarget => {
    const t0 = performance.now();
    const padNode = 4 / Math.max(cam.zoom, 1e-4);
    const padEdge = 10 / Math.max(cam.zoom, 1e-4);
    const nodeCandsRaw = nodeSpatialIndex.search({
      x: worldPt.x - padNode,
      y: worldPt.y - padNode,
      width: padNode * 2,
      height: padNode * 2,
    });
    const edgeCandsRaw = edgeSpatialIndex.search({
      x: worldPt.x - padEdge,
      y: worldPt.y - padEdge,
      width: padEdge * 2,
      height: padEdge * 2,
    });
    const candNodes: PickableNode[] = [];
    for (let i = 0; i < nodeCandsRaw.length; i++) {
      const n = snap.nodeById.get(nodeCandsRaw[i]!.id);
      if (n) candNodes.push(n);
    }
    if (candNodes.length > 1) {
      candNodes.sort((a, b) => (snap.nodeOrder.get(a.id) ?? 0) - (snap.nodeOrder.get(b.id) ?? 0));
    }
    const candEdges: PickableEdge[] = [];
    for (let i = 0; i < edgeCandsRaw.length; i++) {
      const e = snap.edgeByIdPick.get(edgeCandsRaw[i]!.id);
      if (e) candEdges.push(e);
    }
    if (candEdges.length > 1) {
      candEdges.sort((a, b) => (snap.edgeOrder.get(a.id) ?? 0) - (snap.edgeOrder.get(b.id) ?? 0));
    }
    let fixedHitId: ElementId | null = null;
    if (cam.zoom < 0.999 && lastFixedHitBoxes.length > 0) {
      for (let i = lastFixedHitBoxes.length - 1; i >= 0; i--) {
        const fb = lastFixedHitBoxes[i]!;
        if (pointInsideRect(worldPt, fb.rect, 2 / Math.max(cam.zoom, 1e-4))) {
          fixedHitId = fb.id;
          break;
        }
      }
    }
    let hit = fixedHitId
      ? ({ kind: 'node', id: fixedHitId, world: worldPt } as HitTarget)
      : hitTest(worldPt, cam.zoom, {
          handles: snap.handles,
          nodes: candNodes,
          edges: candEdges,
          groups: snap.groups,
        });
    if (hit.kind === 'resize-handle' && hit.index === 2 && hit.id) {
      const grp = snap.groups.find(g => g.id === hit.id);
      if (grp && pointInsideRect(worldPt, grp.toggleRect, 2 / Math.max(cam.zoom, 1e-4))) {
        hit = { kind: 'group-toggle', id: hit.id, world: worldPt };
      }
    }
    getTelemetry().record('hitTestMs', performance.now() - t0);
    return hit;
  };

  const toWorld = (clientX: number, clientY: number): Point => {
    const rect = canvasRef.value!.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return { x: (sx - cam.tx) / cam.zoom, y: (sy - cam.ty) / cam.zoom };
  };

  return {
    nodeSpatialIndex,
    invalidateStaticCache,
    setLastFixedHitBoxes,
    getLastSemanticLod,
    setLastSemanticLod,
    syncAutoGroupCollapseIfNeeded,
    getZoomBounds,
    cancelCameraTransition,
    commitViewportZoom,
    zoomToCenter,
    fitView,
    applyInitialViewport,
    focusNode,
    setCamera,
    getStaticScene,
    getSceneMetrics,
    runSpatialHitTest,
    toWorld,
    dispose: cancelCameraTransition,
  };
}
