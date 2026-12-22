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
  InteractionMode,
  InteractionMutableState,
  ViewportFitOptions,
  ViewportTransitionOptions,
  ZoomRangeConfig,
} from './types';
import {
  computeProjectedFitCamera,
  computeZoomCameraTarget,
  projectWorldToScreen,
  unprojectScreenToWorld,
  type ViewProjectionState,
} from './view-projection';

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

export interface StaticSceneCacheKeyInput {
  revision: number;
  activeView: string;
  collapsedKey: string;
  selKey: string;
  zoomBucket: number;
  edgeAnchorMode: EdgeAnchorMode;
  readonly: boolean;
  drillKey: string;
  connectable: boolean;
  interactionMode: InteractionMode;
  hoverPortNodeId: ElementId | '';
}

export function buildStaticSceneCacheKey(input: StaticSceneCacheKeyInput): string {
  return [
    input.revision,
    input.activeView,
    input.collapsedKey,
    input.selKey,
    input.zoomBucket,
    input.edgeAnchorMode,
    input.readonly ? 1 : 0,
    input.drillKey,
    input.connectable ? 1 : 0,
    input.interactionMode,
    input.hoverPortNodeId,
  ].join('|');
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
  getConnectable?: () => boolean;
  getInteractionMode?: () => InteractionMode;
  getHoverNodeId?: () => ElementId | null;
  getMinZoom?: () => number | undefined;
  getMaxZoom?: () => number | undefined;
  getInitialZoomRange?: () => ZoomRangeConfig | null | undefined;
  getDefaultZoom?: () => number | undefined;
  getViewProjection?: () => ViewProjectionState;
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
    const proj = deps.getViewProjection?.();
    if (proj?.active) {
      const nextCam = computeZoomCameraTarget(proj, cx, cy, clamped);
      applyCameraTarget({ tx: nextCam.tx, ty: nextCam.ty, zoom: clamped }, opts);
      return;
    }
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
    for (const tool of engine.plugins.getCanvasTools()) {
      const tb = tool.getWorldBounds?.();
      if (!tb) continue;
      minX = Math.min(minX, tb.x - 24);
      minY = Math.min(minY, tb.y - 24);
      maxX = Math.max(maxX, tb.x + tb.width + 24);
      maxY = Math.max(maxY, tb.y + tb.height + 24);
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
    const fitBounds = getInitialZoomBounds({ minZoom: opts?.minZoom, maxZoom: opts?.maxZoom });
    const proj = deps.getViewProjection?.();
    if (proj?.active) {
      const target = computeProjectedFitCamera(
        { x: bounds.minX, y: bounds.minY, width: w, height: hRect },
        cw,
        ch,
        pad,
        { pitchDeg: proj.pitchDeg, yawDeg: proj.yawDeg, nodeElevation: proj.nodeElevation },
        fitBounds
      );
      applyCameraTarget(target, opts);
      return;
    }
    const rawFit = Math.min(Math.max(40, cw - pad * 2) / w, Math.max(40, ch - pad * 2) / hRect);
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
    const nextZoom = clampZoom(targetZoom ?? Math.max(0.9, Math.min(1.35, cam.zoom)), getZoomBounds());
    const proj = deps.getViewProjection?.();
    if (proj?.active) {
      const target = computeProjectedFitCamera(
        { x: pt[0] - 1, y: pt[1] - 1, width: 2, height: 2 },
        cw,
        ch,
        40,
        { pitchDeg: proj.pitchDeg, yawDeg: proj.yawDeg, nodeElevation: proj.nodeElevation },
        { min: nextZoom, max: nextZoom }
      );
      applyCameraTarget(target, opts);
      return;
    }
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
    const connectable = Boolean(deps.getConnectable?.());
    const interactionMode: InteractionMode = deps.getInteractionMode?.() ?? 'select';
    const portModeActive = connectable || interactionMode === 'connect';
    const hoverPortNodeId = portModeActive ? (deps.getHoverNodeId?.() ?? '') : '';
    const zoomBucket =
      selectionMirror.value.length === 1 || hoverPortNodeId ? Math.round(cam.zoom * 20) : 0;
    const drillKey = deps.getDrillDownGroupId?.() ?? '';
    const key = buildStaticSceneCacheKey({
      revision: engine.state.revision,
      activeView: doc.activeView,
      collapsedKey,
      selKey,
      zoomBucket,
      edgeAnchorMode: getEdgeAnchorMode(),
      readonly: engine.isReadonly(),
      drillKey,
      connectable,
      interactionMode,
      hoverPortNodeId,
    });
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
    const proj = deps.getViewProjection?.();
    if (proj?.active && proj.billboardNodes && snap.nodes.length > 0) {
      const curScreen = projectWorldToScreen(proj, worldPt.x, worldPt.y, 0);

      // 1) 2.5D 立牌模式下优先命中高优先级交互手柄（连接桩、缩放手柄、折点、端点），避免被节点主体遮挡
      const handleRadiusPx = 9;
      for (let i = snap.handles.length - 1; i >= 0; i--) {
        const h = snap.handles[i]!;
        let hx: number;
        let hy: number;
        const attachedNode =
          (h.kind === 'connect-handle' || h.kind === 'resize-handle') && h.id
            ? snap.nodeById.get(h.id)
            : undefined;
        if (attachedNode) {
          const ncx = attachedNode.bounds.x + attachedNode.bounds.width * 0.5;
          const ncy = attachedNode.bounds.y + attachedNode.bounds.height * 0.5;
          const elev = attachedNode.isCollapsedGroup ? proj.nodeElevation * 1.1 : proj.nodeElevation;
          const sp = projectWorldToScreen(proj, ncx, ncy, elev);
          hx = sp.x + (h.pos.x - ncx) * proj.zoom;
          hy = sp.y + (h.pos.y - ncy) * proj.zoom;
        } else {
          const hp = projectWorldToScreen(proj, h.pos.x, h.pos.y, 0);
          hx = hp.x;
          hy = hp.y;
        }
        if (Math.hypot(curScreen.x - hx, curScreen.y - hy) <= handleRadiusPx) {
          getTelemetry().record('hitTestMs', performance.now() - t0);
          return {
            kind: h.kind,
            id: h.id,
            index: h.index,
            world: worldPt,
          };
        }
      }

      // 2) 通过空间索引 O(log N + k) 检索可能投影到当前屏幕点的立牌节点候选集，消除 O(N) 线性扫描
      const maxElev = proj.nodeElevation * 1.15;
      const shiftedX = worldPt.x - proj.upWorldX * maxElev;
      const shiftedY = worldPt.y - proj.upWorldY * maxElev;
      const marginWorld = 180 + 28 / Math.max(proj.zoom * proj.cosP, 0.05);
      const qMinX = Math.min(worldPt.x, shiftedX) - marginWorld;
      const qMinY = Math.min(worldPt.y, shiftedY) - marginWorld;
      const qMaxX = Math.max(worldPt.x, shiftedX) + marginWorld;
      const qMaxY = Math.max(worldPt.y, shiftedY) + marginWorld;
      const cands25D = nodeSpatialIndex.search({
        x: qMinX,
        y: qMinY,
        width: qMaxX - qMinX,
        height: qMaxY - qMinY,
      });

      let bestNode: PickableNode | null = null;
      let bestSubId: string | undefined;
      let bestIsToggle = false;
      let bestDepth = -Infinity;
      const padPx = 3;
      for (let i = 0; i < cands25D.length; i++) {
        const n = snap.nodeById.get(cands25D[i]!.id);
        if (!n || !n.pickable) continue;
        const cx = n.bounds.x + n.bounds.width * 0.5;
        const cy = n.bounds.y + n.bounds.height * 0.5;
        const elev = n.isCollapsedGroup ? proj.nodeElevation * 1.1 : proj.nodeElevation;
        const sp = projectWorldToScreen(proj, cx, cy, elev);
        const halfW = n.bounds.width * proj.zoom * 0.5;
        const halfH = n.bounds.height * proj.zoom * 0.5;

        let matchedToggle = false;
        if (n.isCollapsedGroup && n.toggleRect) {
          const tr = n.toggleRect;
          const tx0 = sp.x + (tr.x - cx) * proj.zoom;
          const ty0 = sp.y + (tr.y - cy) * proj.zoom;
          const tw = tr.width * proj.zoom;
          const th = tr.height * proj.zoom;
          if (
            curScreen.x >= tx0 - padPx &&
            curScreen.x <= tx0 + tw + padPx &&
            curScreen.y >= ty0 - padPx &&
            curScreen.y <= ty0 + th + padPx
          ) {
            matchedToggle = true;
          }
        }

        const inCard =
          curScreen.x >= sp.x - halfW - padPx &&
          curScreen.x <= sp.x + halfW + padPx &&
          curScreen.y >= sp.y - halfH - padPx &&
          curScreen.y <= sp.y + halfH + padPx;
        let matchedSub: string | undefined;
        if (!matchedToggle && n.subPrimitives) {
          for (let j = n.subPrimitives.length - 1; j >= 0; j--) {
            const sub = n.subPrimitives[j]!;
            const sx0 = sp.x + (sub.bounds.x - cx) * proj.zoom;
            const sy0 = sp.y + (sub.bounds.y - cy) * proj.zoom;
            const sw = sub.bounds.width * proj.zoom;
            const sh = sub.bounds.height * proj.zoom;
            if (
              curScreen.x >= sx0 - padPx &&
              curScreen.x <= sx0 + sw + padPx &&
              curScreen.y >= sy0 - padPx &&
              curScreen.y <= sy0 + sh + padPx
            ) {
              matchedSub = sub.id;
              break;
            }
          }
        }
        if ((matchedToggle || inCard || matchedSub) && sp.y >= bestDepth) {
          bestDepth = sp.y;
          bestNode = n;
          bestSubId = matchedSub;
          bestIsToggle = matchedToggle;
        }
      }
      if (bestNode) {
        getTelemetry().record('hitTestMs', performance.now() - t0);
        if (bestIsToggle) {
          return {
            kind: 'group-toggle',
            id: bestNode.id,
            world: worldPt,
          };
        }
        return {
          kind: 'node',
          id: bestNode.id,
          primitiveId: bestSubId,
          world: worldPt,
        };
      }
    }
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
    const proj = deps.getViewProjection?.();
    if (proj?.active) {
      return unprojectScreenToWorld(proj, sx, sy);
    }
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
