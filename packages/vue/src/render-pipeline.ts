import type { Ref, ShallowRef } from 'vue';
import type { ElementId, TelemetryCollector, TopoEngineInstance } from '@nova-cbb/topo-core';
import { rgbaTupleToCss, type RgbaFloat } from '@nova-cbb/topo-scene';
import { GpuContextManager, type ManagedGpuInstance } from '@nova-cbb/topo-adapter-kit';
import type {
  TopoWebGL2Renderer,
  WebGL2EdgeInstance,
  WebGL2ShapeInstance,
} from '@nova-cbb/topo-canvas';
import { C2D_AFFINE_CACHE_MIN_NODES, DRAG_STATIC_CACHE_MIN_NODES } from '@nova-cbb/topo-canvas';
import { normalizeEdgeAnimationConfig, normalizeNodeAnimationConfig } from '@nova-cbb/topo-canvas';
import type {
  ActiveRenderBackend,
  DrawSceneOptions,
  EdgeAnimationConfig,
  FlowAnimationState,
  InteractionMutableState,
  NodeAnimationConfig,
  RendererPreference,
} from './types';
import type { ViewProjectionState } from '@nova-cbb/topo-canvas';

// R-08：跨实例共享的 WebGL2 上下文管理器（上限 12 < Chrome 16 硬上限），懒初始化以保证零顶层副作用
let sharedGpuContextManager: GpuContextManager | null = null;
function getSharedGpuContextManager(): GpuContextManager {
  if (!sharedGpuContextManager) {
    sharedGpuContextManager = new GpuContextManager(12);
  }
  return sharedGpuContextManager;
}
let nextTopoViewInstanceSeq = 0;

export interface RenderPipelineDeps {
  ix: InteractionMutableState;
  engineRef: ShallowRef<TopoEngineInstance | null>;
  containerRef: Ref<HTMLDivElement | null>;
  glCanvasRef: Ref<HTMLCanvasElement | null>;
  canvasRef: Ref<HTMLCanvasElement | null>;
  activeBackendMirror: ShallowRef<ActiveRenderBackend>;
  cam: { tx: number; ty: number; zoom: number };
  initialRendererPref: RendererPreference;
  getFlowAnimation: () => FlowAnimationState | null;
  getNodeAnimations?: () => Readonly<Record<ElementId, NodeAnimationConfig>> | null | undefined;
  getEdgeAnimations?: () => Readonly<Record<ElementId, EdgeAnimationConfig>> | null | undefined;
  hasMacroPulse?: () => boolean;
  getViewProjection?: () => ViewProjectionState;
  getTelemetry: () => TelemetryCollector;
  drawSceneOnContext: (
    ctx: CanvasRenderingContext2D,
    opts: DrawSceneOptions,
    glCollectors?: {
      bgShapes: WebGL2ShapeInstance[];
      edges: WebGL2EdgeInstance[];
      fgShapes: WebGL2ShapeInstance[];
      clearColor: RgbaFloat;
    }
  ) => void;
  drawDragDynamicOverlay: (ctx: CanvasRenderingContext2D, dpr: number) => void;
  emitBackendChange: (payload: { kind: ActiveRenderBackend; reason: string }) => void;
}

export function createRenderPipeline(deps: RenderPipelineDeps) {
  const {
    ix,
    engineRef,
    containerRef,
    glCanvasRef,
    canvasRef,
    activeBackendMirror,
    cam,
    getFlowAnimation,
    getNodeAnimations,
    getEdgeAnimations,
    getTelemetry,
    drawSceneOnContext,
    drawDragDynamicOverlay,
    emitBackendChange,
  } = deps;

  const instanceId = `topo-view-${++nextTopoViewInstanceSeq}`;
  let glRenderer: TopoWebGL2Renderer | null = null;
  const reusableGlCollectors = {
    bgShapes: [] as WebGL2ShapeInstance[],
    edges: [] as WebGL2EdgeInstance[],
    fgShapes: [] as WebGL2ShapeInstance[],
    clearColor: [0.04, 0.06, 0.1, 1] as RgbaFloat,
  };
  let glLoadToken = 0;
  let rafId = 0;
  let dirty = false;
  let rendererPref: RendererPreference = deps.initialRendererPref;

  let isElementVisible = true;
  let lastActiveTs = Date.now();
  let isGpuFrozen = false;
  let frozenSnapshotCanvas: HTMLCanvasElement | null = null;

  let c2dCacheCanvas: HTMLCanvasElement | null = null;
  let c2dCacheCam: { tx: number; ty: number; zoom: number } | null = null;
  let c2dCacheValid = false;
  let c2dInteractTimer = 0;
  let c2dSnapshotTimer = 0;
  let isCameraInteracting = false;

  let dragStaticCanvas: HTMLCanvasElement | null = null;
  let cachedHasPersistentFlow: boolean | null = null;
  let cachedHasFixedLodAttr: boolean | null = null;
  let flowPhase = 0;
  let flowRafId = 0;

  const invalidateFlowCache = () => {
    cachedHasPersistentFlow = null;
    cachedHasFixedLodAttr = null;
  };

  const invalidateC2dCache = () => {
    c2dCacheValid = false;
    if (c2dSnapshotTimer) {
      window.clearTimeout(c2dSnapshotTimer);
      c2dSnapshotTimer = 0;
    }
  };

  const getFlowPhase = () => flowPhase;

  const requestRender = () => {
    if (dirty) return;
    dirty = true;
    rafId = requestAnimationFrame(() => {
      dirty = false;
      renderScene();
    });
  };

  const markCameraInteracting = () => {
    lastActiveTs = Date.now();
    isCameraInteracting = true;
    if (c2dInteractTimer) window.clearTimeout(c2dInteractTimer);
    c2dInteractTimer = window.setTimeout(() => {
      c2dInteractTimer = 0;
      isCameraInteracting = false;
      requestRender();
    }, 120);
  };

  const setActiveBackend = (next: ActiveRenderBackend, reason: string) => {
    if (activeBackendMirror.value === next && reason !== 'init') return;
    activeBackendMirror.value = next;
    engineRef.value?.events.emit('backend:change', { kind: next, reason });
    emitBackendChange({ kind: next, reason });
  };

  const managedGpuInstance: ManagedGpuInstance = {
    id: instanceId,
    isVisible: () => isElementVisible,
    lastActiveAt: () => lastActiveTs,
    freezeToSnapshot: () => {
      const container = containerRef.value;
      if (container && engineRef.value) {
        const cssW = container.clientWidth || 800;
        const cssH = container.clientHeight || 600;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const pw = Math.max(1, Math.floor(cssW * dpr));
        const ph = Math.max(1, Math.floor(cssH * dpr));
        if (!frozenSnapshotCanvas) frozenSnapshotCanvas = document.createElement('canvas');
        frozenSnapshotCanvas.width = pw;
        frozenSnapshotCanvas.height = ph;
        const fCtx = frozenSnapshotCanvas.getContext('2d');
        if (fCtx) {
          drawSceneOnContext(fCtx, {
            pixelWidth: pw,
            pixelHeight: ph,
            dpr,
            tx: cam.tx,
            ty: cam.ty,
            zoom: cam.zoom,
            includeOverlays: false,
            webglOverlayOnly: false,
            viewProjection: deps.getViewProjection?.(),
          });
        }
      }
      glRenderer?.dispose();
      glRenderer = null;
      isGpuFrozen = true;
      setActiveBackend('canvas2d', 'gpu-context-evicted');
      requestRender();
    },
    restoreContext: () => {
      isGpuFrozen = false;
      if (frozenSnapshotCanvas) {
        frozenSnapshotCanvas.width = 1;
        frozenSnapshotCanvas.height = 1;
        frozenSnapshotCanvas = null;
      }
      if (rendererPref !== 'canvas2d') {
        initOrSwitchBackend(rendererPref, 'gpu-context-restored');
      }
    },
  };

  const initOrSwitchBackend = (pref: RendererPreference, reason = 'init') => {
    rendererPref = pref;
    invalidateC2dCache();
    if (pref === 'canvas2d') {
      getSharedGpuContextManager().release(instanceId);
      isGpuFrozen = false;
      glRenderer?.dispose();
      glRenderer = null;
      setActiveBackend('canvas2d', reason);
      requestRender();
      return;
    }

    if (glRenderer && !glRenderer.isLost()) {
      lastActiveTs = Date.now();
      isGpuFrozen = false;
      getSharedGpuContextManager().acquire(managedGpuInstance);
      setActiveBackend('webgl2', reason);
      requestRender();
      return;
    }

    const glCanvas = glCanvasRef.value;
    if (!glCanvas) {
      getTelemetry().recordBackendFallback();
      setActiveBackend('canvas2d', 'gl-canvas-missing');
      return;
    }

    const token = ++glLoadToken;
    void import('@nova-cbb/topo-canvas')
      .then(({ TopoWebGL2Renderer: WebGL2Ctor }) => {
        if (token !== glLoadToken || rendererPref === 'canvas2d' || !glCanvasRef.value) return;
        try {
          glRenderer?.dispose();
          glRenderer = new WebGL2Ctor(glCanvas, {
            onContextLost: () => {
              getTelemetry().recordContextLost();
              getTelemetry().recordBackendFallback();
              setActiveBackend('canvas2d', 'webglcontextlost');
              requestRender();
            },
            onContextRestored: () => {
              if (rendererPref !== 'canvas2d') {
                setActiveBackend('webgl2', 'webglcontextrestored');
                requestRender();
              }
            },
          });
          lastActiveTs = Date.now();
          isGpuFrozen = false;
          getSharedGpuContextManager().acquire(managedGpuInstance);
          setActiveBackend('webgl2', reason);
        } catch {
          glRenderer = null;
          getTelemetry().recordBackendFallback();
          setActiveBackend('canvas2d', 'webgl2-unavailable');
        }
        requestRender();
      })
      .catch(() => {
        if (token !== glLoadToken) return;
        glRenderer = null;
        getTelemetry().recordBackendFallback();
        setActiveBackend('canvas2d', 'webgl2-unavailable');
        requestRender();
      });
  };

  const setElementVisible = (visible: boolean) => {
    isElementVisible = visible;
    if (visible) {
      lastActiveTs = Date.now();
      if (rendererPref !== 'canvas2d' && getSharedGpuContextManager().isFrozen(instanceId)) {
        getSharedGpuContextManager().acquire(managedGpuInstance);
      }
    }
  };

  const hasActiveFlowAnimation = (): boolean => {
    const fa = getFlowAnimation();
    if (fa?.active && (fa.animated ?? true)) return true;
    const nodeAnims = getNodeAnimations?.();
    if (nodeAnims) {
      for (const key in nodeAnims) {
        if (normalizeNodeAnimationConfig(nodeAnims[key])?.enabled) return true;
      }
    }
    const edgeAnims = getEdgeAnimations?.();
    if (edgeAnims) {
      for (const key in edgeAnims) {
        if (normalizeEdgeAnimationConfig(edgeAnims[key])?.enabled) return true;
      }
    }
    const eng = engineRef.value;
    if (!eng) return false;
    if (deps.hasMacroPulse?.()) return true;
    if (eng.plugins.getCanvasTools().some(t => t.hasActiveAnimation?.())) return true;
    if (eng.lenses.hasFlowAnimation()) return true;
    if (cachedHasPersistentFlow === null) {
      const doc = eng.getDocument();
      cachedHasPersistentFlow =
        doc.graph.nodes.some(
          n => n.attrs?.flowHighlight === true || Boolean(normalizeNodeAnimationConfig(n.attrs?.animation)?.enabled)
        ) ||
        doc.graph.edges.some(
          e => e.attrs?.flowHighlight === true || Boolean(normalizeEdgeAnimationConfig(e.attrs?.animation)?.enabled)
        );
    }
    return cachedHasPersistentFlow;
  };

  const ensureFlowLoop = () => {
    if (flowRafId || !hasActiveFlowAnimation()) return;
    const tick = () => {
      if (!hasActiveFlowAnimation()) {
        flowRafId = 0;
        return;
      }
      flowPhase = (performance.now() * 0.001) % 1000;
      invalidateC2dCache();
      requestRender();
      flowRafId = requestAnimationFrame(tick);
    };
    flowRafId = requestAnimationFrame(tick);
  };

  const renderScene = () => {
    const engine = engineRef.value;
    const canvas = canvasRef.value;
    const container = containerRef.value;
    if (!engine || !canvas || !container) return;

    const t0 = performance.now();
    const cssW = container.clientWidth || 800;
    const cssH = container.clientHeight || 600;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.floor(cssW * dpr));
    const ph = Math.max(1, Math.floor(cssH * dpr));

    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
      ix.dragStaticValid = false;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const viewProj = deps.getViewProjection?.();
    const is25DActive = Boolean(viewProj?.active);

    if (
      !is25DActive &&
      ix.dragMode === 'node' &&
      ix.draggingIds.length > 0 &&
      engine.getDocument().graph.nodes.length >= DRAG_STATIC_CACHE_MIN_NODES &&
      !hasActiveFlowAnimation()
    ) {
      if (!ix.dragStaticValid || !dragStaticCanvas || dragStaticCanvas.width !== pw || dragStaticCanvas.height !== ph) {
        if (!dragStaticCanvas) dragStaticCanvas = document.createElement('canvas');
        dragStaticCanvas.width = pw;
        dragStaticCanvas.height = ph;
        ix.dragDynamicNodeSet = new Set(ix.draggingIds);
        ix.dragIncidentEdgeIds = new Set<ElementId>();
        for (const nid of ix.draggingIds) {
          for (const eid of engine.state.edgesOf(nid, 'both')) {
            ix.dragIncidentEdgeIds.add(eid);
          }
        }
        const sCtx = dragStaticCanvas.getContext('2d');
        if (sCtx) {
          drawSceneOnContext(sCtx, {
            pixelWidth: pw,
            pixelHeight: ph,
            dpr,
            tx: cam.tx,
            ty: cam.ty,
            zoom: cam.zoom,
            includeOverlays: false,
            webglOverlayOnly: false,
            excludeNodeIds: ix.dragDynamicNodeSet,
            excludeEdgeIds: ix.dragIncidentEdgeIds,
            viewProjection: viewProj,
          });
          ix.dragStaticValid = true;
        }
      }
      if (ix.dragStaticValid && dragStaticCanvas) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(dragStaticCanvas, 0, 0);
        drawDragDynamicOverlay(ctx, dpr);
        getTelemetry().record('frameMs', performance.now() - t0);
        return;
      }
    }

    if (isGpuFrozen && frozenSnapshotCanvas && frozenSnapshotCanvas.width > 1) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      ctx.drawImage(frozenSnapshotCanvas, 0, 0, pw, ph);
      getTelemetry().record('frameMs', performance.now() - t0);
      return;
    }

    const useWebGL2 =
      !is25DActive && activeBackendMirror.value === 'webgl2' && glRenderer !== null && !glRenderer.isLost();
    if (useWebGL2) {
      reusableGlCollectors.bgShapes.length = 0;
      reusableGlCollectors.edges.length = 0;
      reusableGlCollectors.fgShapes.length = 0;
      reusableGlCollectors.clearColor = [0.04, 0.06, 0.1, 1];
      const collectors = reusableGlCollectors;
      drawSceneOnContext(
        ctx,
        {
          pixelWidth: pw,
          pixelHeight: ph,
          dpr,
          tx: cam.tx,
          ty: cam.ty,
          zoom: cam.zoom,
          includeOverlays: true,
          webglOverlayOnly: true,
          viewProjection: viewProj,
        },
        collectors
      );
      const ok = glRenderer!.render({
        cssWidth: cssW,
        cssHeight: cssH,
        dpr,
        camera: cam,
        clearColor: collectors.clearColor,
        bgShapes: collectors.bgShapes,
        edges: collectors.edges,
        fgShapes: collectors.fgShapes,
      });
      if (!ok) {
        getTelemetry().recordBackendFallback();
        setActiveBackend('canvas2d', 'webgl2-render-failed');
        drawSceneOnContext(ctx, {
          pixelWidth: pw,
          pixelHeight: ph,
          dpr,
          tx: cam.tx,
          ty: cam.ty,
          zoom: cam.zoom,
          includeOverlays: true,
          webglOverlayOnly: false,
          viewProjection: viewProj,
        });
      }
    } else {
      const nodeCount = engine.getDocument().graph.nodes.length;
      if (cachedHasFixedLodAttr === null) {
        cachedHasFixedLodAttr = engine
          .getDocument()
          .graph.nodes.some(
            n => n.attrs?.fixedLod === true || n.attrs?.fixedSize === true || n.attrs?.flowHighlight === true
          );
      }
      const fa = getFlowAnimation();
      const hasFixedLodActiveNow =
        cam.zoom < 0.999 &&
        ((fa?.active && (fa.keepNodesFixedSize ?? true)) || cachedHasFixedLodAttr);
      const canUseAffineCache =
        !is25DActive &&
        isCameraInteracting &&
        !hasFixedLodActiveNow &&
        c2dCacheValid &&
        c2dCacheCanvas !== null &&
        c2dCacheCam !== null &&
        c2dCacheCanvas.width === pw &&
        c2dCacheCanvas.height === ph &&
        nodeCount >= C2D_AFFINE_CACHE_MIN_NODES;

      if (canUseAffineCache && c2dCacheCanvas && c2dCacheCam) {
        const bgCss = rgbaTupleToCss(engine.theme.getCurrent().colors.get('color.canvas.bg'), '#0B101B');
        const scaleRatio = cam.zoom / c2dCacheCam.zoom;
        const dx = (cam.tx - c2dCacheCam.tx * scaleRatio) * dpr;
        const dy = (cam.ty - c2dCacheCam.ty * scaleRatio) * dpr;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = bgCss;
        ctx.fillRect(0, 0, pw, ph);
        ctx.setTransform(scaleRatio, 0, 0, scaleRatio, dx, dy);
        ctx.drawImage(c2dCacheCanvas, 0, 0);
      } else {
        drawSceneOnContext(ctx, {
          pixelWidth: pw,
          pixelHeight: ph,
          dpr,
          tx: cam.tx,
          ty: cam.ty,
          zoom: cam.zoom,
          includeOverlays: true,
          webglOverlayOnly: false,
          viewProjection: viewProj,
        });
        if (c2dSnapshotTimer) {
          window.clearTimeout(c2dSnapshotTimer);
          c2dSnapshotTimer = 0;
        }
        if (
          !is25DActive &&
          !isCameraInteracting &&
          nodeCount >= C2D_AFFINE_CACHE_MIN_NODES &&
          !hasActiveFlowAnimation()
        ) {
          const snapCam = { ...cam };
          // 仅在真正静止超过 260ms 后快照一次，避免连续平移/缩放帧触发 cacheCtx.drawImage(canvas) 同步 flush 反馈环
          c2dSnapshotTimer = window.setTimeout(() => {
            c2dSnapshotTimer = 0;
            if (!canvasRef.value || isCameraInteracting) return;
            if (!c2dCacheCanvas) c2dCacheCanvas = document.createElement('canvas');
            if (c2dCacheCanvas.width !== pw || c2dCacheCanvas.height !== ph) {
              c2dCacheCanvas.width = pw;
              c2dCacheCanvas.height = ph;
            }
            const cacheCtx = c2dCacheCanvas.getContext('2d');
            if (cacheCtx) {
              cacheCtx.setTransform(1, 0, 0, 1, 0, 0);
              cacheCtx.clearRect(0, 0, pw, ph);
              cacheCtx.drawImage(canvas, 0, 0);
              c2dCacheCam = snapCam;
              c2dCacheValid = true;
            }
          }, 260);
        }
      }
    }

    getTelemetry().record('frameMs', performance.now() - t0);
  };

  const dispose = () => {
    cancelAnimationFrame(rafId);
    if (flowRafId) cancelAnimationFrame(flowRafId);
    if (c2dInteractTimer) window.clearTimeout(c2dInteractTimer);
    if (c2dSnapshotTimer) window.clearTimeout(c2dSnapshotTimer);
    getSharedGpuContextManager().release(instanceId);
    if (frozenSnapshotCanvas) {
      frozenSnapshotCanvas.width = 1;
      frozenSnapshotCanvas.height = 1;
      frozenSnapshotCanvas = null;
    }
    if (c2dCacheCanvas) {
      c2dCacheCanvas.width = 1;
      c2dCacheCanvas.height = 1;
      c2dCacheCanvas = null;
    }
    if (dragStaticCanvas) {
      dragStaticCanvas.width = 1;
      dragStaticCanvas.height = 1;
      dragStaticCanvas = null;
    }
    glRenderer?.dispose();
    glRenderer = null;
  };

  return {
    invalidateFlowCache,
    invalidateC2dCache,
    getFlowPhase,
    requestRender,
    markCameraInteracting,
    initOrSwitchBackend,
    setElementVisible,
    ensureFlowLoop,
    renderScene,
    dispose,
  };
}
