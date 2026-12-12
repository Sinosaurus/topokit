import {
  createI18nProvider,
  createTopoEngine,
  planDropIntoGroup,
  projectVisibleGraph,
  resolveElementStyle,
  resolveZoneOverlapsVpsc,
  StateBit,
  TelemetryCollector,
  type BendPoint,
  type BuiltinLocaleId,
  type ChangeSet,
  type CreateEngineOptions,
  type Disposable,
  type ElementId,
  type HitTarget,
  type I18nProvider,
  type Point,
  type Rect,
  type TelemetrySnapshot,
  type ThemeDefinition,
  type TopoDocument,
  type TopoEngineInstance,
  type ViewportState,
  type ZoneInstance,
} from '@topo/core';
import { exportTiledTopologyToPng, type TiledPngExportResult } from '@topo/export-png';
import {
  evaluateEdgeTemplate,
  evaluateNodeTemplate,
  hitTest,
  parseCssColorToRgbaFloat,
  resolveBendWorldPoint,
  resolveNodeTemplateSize,
  rgbaTupleToCss,
  routeOrthogonalEdge,
  routeParallelEdges,
  solveSnap,
  worldToBendRelative,
  type EvaluatedEdgeVisual,
  type EvaluatedNodeVisual,
  type HitHandle,
  type OrthogonalRouteResult,
  type PickableEdge,
  type PickableGroup,
  type PickableNode,
  type RgbaFloat,
  type SnapGuide,
} from '@topo/scene';
import { FrameworkAdapterBridge, GpuContextManager, type ManagedGpuInstance } from '@topo/adapter-kit';
import {
  defineComponent,
  h,
  inject,
  markRaw,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  watch,
  type InjectionKey,
  type PropType,
  type ShallowRef,
} from 'vue';
import {
  TopoWebGL2Renderer,
  type WebGL2EdgeInstance,
  type WebGL2ShapeInstance,
} from './webgl2-renderer';

export type RendererPreference = 'auto' | 'webgl2' | 'canvas2d';
export type ActiveRenderBackend = 'webgl2' | 'canvas2d';

export interface TopoProvidedContext {
  engine: ShallowRef<TopoEngineInstance | null>;
  selection: ShallowRef<readonly ElementId[]>;
  canUndo: ShallowRef<boolean>;
  canRedo: ShallowRef<boolean>;
  zoom: ShallowRef<number>;
  themeId: ShallowRef<string>;
  backend: ShallowRef<ActiveRenderBackend>;
  fitView: () => void;
}

const TOPO_CTX_KEY: InjectionKey<TopoProvidedContext> = Symbol('TopoContext');

// R-08：跨实例共享的 WebGL2 上下文管理器（上限 12 < Chrome 16 硬上限）
const sharedGpuContextManager = new GpuContextManager(12);
let nextTopoViewInstanceSeq = 0;

const DETACH_MARGIN = 28;
const C2D_AFFINE_CACHE_MIN_NODES = 150;
const TRANSPARENT_RGBA: RgbaFloat = [0, 0, 0, 0];

function withAlpha(c: RgbaFloat, mul: number): RgbaFloat {
  return [c[0], c[1], c[2], Math.max(0, Math.min(1, c[3] * mul))];
}

function collectGroupDescendantNodes(engine: TopoEngineInstance, groupId: ElementId): ElementId[] {
  const out: ElementId[] = [];
  const queue: ElementId[] = [groupId];
  const seen = new Set<ElementId>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    const ch = engine.state.childrenOf(cur);
    for (const nid of ch.nodes) out.push(nid);
    for (const subG of ch.groups) queue.push(subG);
  }
  return out;
}

function pointInsideRect(pt: Point, r: Rect, margin = 0): boolean {
  return (
    pt.x >= r.x - margin &&
    pt.x <= r.x + r.width + margin &&
    pt.y >= r.y - margin &&
    pt.y <= r.y + r.height + margin
  );
}

function drawRoundRectPath(ctx: CanvasRenderingContext2D, r: Rect, radius: number): void {
  const rad = Math.max(0, Math.min(radius, r.width * 0.5, r.height * 0.5));
  ctx.beginPath();
  if (rad <= 0.5) {
    ctx.rect(r.x, r.y, r.width, r.height);
    return;
  }
  ctx.moveTo(r.x + rad, r.y);
  ctx.lineTo(r.x + r.width - rad, r.y);
  ctx.quadraticCurveTo(r.x + r.width, r.y, r.x + r.width, r.y + rad);
  ctx.lineTo(r.x + r.width, r.y + r.height - rad);
  ctx.quadraticCurveTo(r.x + r.width, r.y + r.height, r.x + r.width - rad, r.y + r.height);
  ctx.lineTo(r.x + rad, r.y + r.height);
  ctx.quadraticCurveTo(r.x, r.y + r.height, r.x, r.y + r.height - rad);
  ctx.lineTo(r.x, r.y + rad);
  ctx.quadraticCurveTo(r.x, r.y, r.x + rad, r.y);
  ctx.closePath();
}

function drawRoundedPolyline(ctx: CanvasRenderingContext2D, pts: Float32Array, cornerRadius = 6): void {
  const nPts = Math.floor(pts.length / 2);
  if (nPts < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0]!, pts[1]!);
  if (cornerRadius <= 0 || nPts === 2) {
    for (let i = 1; i < nPts; i++) {
      ctx.lineTo(pts[i * 2]!, pts[i * 2 + 1]!);
    }
    return;
  }
  for (let i = 1; i < nPts - 1; i++) {
    const px = pts[(i - 1) * 2]!;
    const py = pts[(i - 1) * 2 + 1]!;
    const cx = pts[i * 2]!;
    const cy = pts[i * 2 + 1]!;
    const nx = pts[(i + 1) * 2]!;
    const ny = pts[(i + 1) * 2 + 1]!;
    const len1 = Math.hypot(cx - px, cy - py);
    const len2 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(cornerRadius, len1 * 0.45, len2 * 0.45);
    if (r < 0.5) {
      ctx.lineTo(cx, cy);
    } else {
      ctx.arcTo(cx, cy, nx, ny, r);
    }
  }
  ctx.lineTo(pts[(nPts - 1) * 2]!, pts[(nPts - 1) * 2 + 1]!);
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  color: string,
  size = 7,
  kind: 'triangle' | 'vee' | 'circle' = 'triangle'
): void {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  ctx.save();
  if (kind === 'circle') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(toX - ux * (size * 0.5), toY - uy * (size * 0.5), size * 0.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'vee') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(toX - ux * size + px * (size * 0.55), toY - uy * size + py * (size * 0.55));
    ctx.lineTo(toX, toY);
    ctx.lineTo(toX - ux * size - px * (size * 0.55), toY - uy * size - py * (size * 0.55));
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - ux * size + px * (size * 0.52), toY - uy * size + py * (size * 0.52));
    ctx.lineTo(toX - ux * size - px * (size * 0.52), toY - uy * size - py * (size * 0.52));
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, overflow: 'ellipsis' | 'clip'): string {
  if (maxWidth <= 8 || ctx.measureText(text).width <= maxWidth) return text;
  const suffix = overflow === 'ellipsis' ? '…' : '';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + suffix).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + suffix : suffix;
}

/**
 * 声明式模板图标渲染器（矢量绘制，不依赖外部图片资源，支持任意主题着色）
 */
function drawTemplateIcon(ctx: CanvasRenderingContext2D, rect: Rect, iconName: string, tint: string): void {
  const cx = rect.x + rect.width * 0.5;
  const cy = rect.y + rect.height * 0.5;
  const r = Math.min(rect.width, rect.height) * 0.42;

  ctx.save();
  ctx.strokeStyle = tint;
  ctx.fillStyle = tint;
  ctx.lineWidth = 1.5;

  const key = iconName.toLowerCase();
  if (key.includes('router')) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.55, cy);
    ctx.lineTo(cx + r * 0.55, cy);
    ctx.moveTo(cx, cy - r * 0.55);
    ctx.lineTo(cx, cy + r * 0.55);
    ctx.stroke();
  } else if (key.includes('firewall')) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.85, cy - r * 0.45);
    ctx.lineTo(cx + r * 0.72, cy + r * 0.48);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r * 0.72, cy + r * 0.48);
    ctx.lineTo(cx - r * 0.85, cy - r * 0.45);
    ctx.closePath();
    ctx.stroke();
  } else if (key.includes('switch')) {
    drawRoundRectPath(ctx, { x: cx - r, y: cy - r * 0.65, width: r * 2, height: r * 1.3 }, 3);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.55, cy - r * 0.2);
    ctx.lineTo(cx + r * 0.55, cy - r * 0.2);
    ctx.moveTo(cx - r * 0.55, cy + r * 0.2);
    ctx.lineTo(cx + r * 0.55, cy + r * 0.2);
    ctx.stroke();
  } else if (key.includes('server')) {
    drawRoundRectPath(ctx, { x: cx - r * 0.8, y: cy - r * 0.9, width: r * 1.6, height: r * 0.75 }, 2);
    ctx.stroke();
    drawRoundRectPath(ctx, { x: cx - r * 0.8, y: cy + r * 0.12, width: r * 1.6, height: r * 0.75 }, 2);
    ctx.stroke();
  } else {
    drawRoundRectPath(ctx, { x: cx - r * 0.75, y: cy - r * 0.75, width: r * 1.5, height: r * 1.5 }, 3);
    ctx.stroke();
  }
  ctx.restore();
}

interface RenderedEdgeMeta {
  mode: 'auto-curve' | 'straight' | 'orthogonal' | 'manual-curve' | 'manual-bends';
  smooth: boolean;
  ortho?: OrthogonalRouteResult;
  labelPos: Point;
  arrowFrom: Point;
  arrowTo: Point;
}

interface DrawSceneOptions {
  pixelWidth: number;
  pixelHeight: number;
  dpr: number;
  tx: number;
  ty: number;
  zoom: number;
  includeOverlays: boolean;
  /** true 时底层分区/分组/连线/节点几何由 WebGL2 绘制，Canvas2D 仅叠加清晰文本、图标、箭头与交互层 */
  webglOverlayOnly?: boolean;
  watermark?: {
    text: string;
    worldRight: number;
    worldBottom: number;
  };
}

export const TopoView = defineComponent({
  name: 'TopoView',
  props: {
    document: { type: Object as PropType<TopoDocument>, required: false },
    engineOptions: { type: Object as PropType<CreateEngineOptions>, required: false },
    theme: { type: [String, Object] as PropType<string | ThemeDefinition>, default: 'ops-dark' },
    zoneDimension: { type: null as unknown as PropType<string | null>, default: undefined },
    readonly: { type: Boolean, default: false },
    selection: { type: Array as PropType<readonly ElementId[]>, default: () => [] },
    highlightedIds: { type: Object as PropType<ReadonlySet<ElementId>>, default: undefined },
    dimmedIds: { type: Object as PropType<ReadonlySet<ElementId>>, default: undefined },
    renderer: { type: String as PropType<RendererPreference>, default: 'auto' },
    locale: { type: String as PropType<BuiltinLocaleId | string>, default: 'zh-CN' },
    i18n: { type: Object as PropType<I18nProvider>, default: undefined },
    telemetry: { type: Object as PropType<TelemetryCollector>, default: undefined },
  },
  emits: {
    ready: (_engine: TopoEngineInstance) => true,
    'update:selection': (_ids: readonly ElementId[]) => true,
    change: (_cs: ChangeSet) => true,
    'viewport-change': (_vp: ViewportState) => true,
    'history-change': (_h: { canUndo: boolean; canRedo: boolean; label?: string }) => true,
    'backend-change': (_b: { kind: ActiveRenderBackend; reason: string }) => true,
  },
  setup(props, { emit, slots, expose }) {
    const containerRef = ref<HTMLDivElement | null>(null);
    const glCanvasRef = ref<HTMLCanvasElement | null>(null);
    const canvasRef = ref<HTMLCanvasElement | null>(null);

    // 严禁让 Vue 深度代理引擎实例（阶段 1 §5.4）
    const engineRef = shallowRef<TopoEngineInstance | null>(null);
    const selectionMirror = shallowRef<readonly ElementId[]>([]);
    const canUndoMirror = shallowRef(false);
    const canRedoMirror = shallowRef(false);
    const zoomMirror = shallowRef(1);
    const themeIdMirror = shallowRef('ops-dark');
    const activeBackendMirror = shallowRef<ActiveRenderBackend>('canvas2d');

    const hoverTarget = shallowRef<HitTarget | null>(null);
    const hoverScreen = ref<Point>({ x: 0, y: 0 });
    const ariaAnnouncement = ref('');

    const internalI18n = createI18nProvider(props.locale);
    const internalTelemetry = new TelemetryCollector({
      onWarning: w => {
        engineRef.value?.events.emit('perf:warning', {
          kind: w.kind === 'memory-watermark' ? 'memory' : 'frame-budget',
          detail: w.message,
        });
      },
    });
    const getI18n = (): I18nProvider => props.i18n ?? internalI18n;
    const getTelemetry = (): TelemetryCollector => props.telemetry ?? internalTelemetry;

    const instanceId = `topo-view-${++nextTopoViewInstanceSeq}`;
    let cam = { tx: 40, ty: 40, zoom: 1 };
    let bridge: FrameworkAdapterBridge | null = null;
    let glRenderer: TopoWebGL2Renderer | null = null;
    let i18nUnsub: Disposable | null = null;
    let resizeObs: ResizeObserver | null = null;
    let intersectionObs: IntersectionObserver | null = null;
    let rafId = 0;
    let dirty = false;
    let initialSized = false;
    let rendererPref: RendererPreference = props.renderer;

    // R-08：多实例 GPU 上下文淘汰与静态快照冻结状态
    let isElementVisible = true;
    let lastActiveTs = Date.now();
    let isGpuFrozen = false;
    let frozenSnapshotCanvas: HTMLCanvasElement | null = null;

    // R-02：Canvas2D 交互期位图仿射缓存（在大图平移/缩放期间以亚毫秒仿射变换维持 60 FPS）
    let c2dCacheCanvas: HTMLCanvasElement | null = null;
    let c2dCacheCam: { tx: number; ty: number; zoom: number } | null = null;
    let c2dCacheValid = false;
    let c2dInteractTimer = 0;
    let isCameraInteracting = false;

    const invalidateC2dCache = () => {
      c2dCacheValid = false;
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

    // 交互期临时动态态（Previewing 隔离，不提前污染 History）
    let dragMode: 'none' | 'pan' | 'node' | 'group' | 'bend' | 'ortho' | 'brush' = 'none';
    let downWorld: Point = { x: 0, y: 0 };
    let downScreen: Point = { x: 0, y: 0 };
    let curDragWorld: Point = { x: 0, y: 0 };
    let dragDelta: Point = { x: 0, y: 0 };
    let draggingIds: ElementId[] = [];
    let draggingGroupIds: ElementId[] = [];
    let preDragPositions: Record<string, [number, number]> = {};
    let preDragGroupFrames: Array<{ groupId: ElementId; frame: Rect }> = [];
    let dropTargetGroupId: ElementId | null = null;
    let detachFromGroup = false;
    let draggingBend: { edgeId: ElementId; index: number; previewWorld: Point; smooth: boolean } | null = null;
    let draggingOrtho: { edgeId: ElementId; axis: 'x' | 'y'; baseCoord: number; previewOffset: number } | null = null;
    let brushRect: Rect | null = null;
    let activeSnapGuides: SnapGuide[] = [];

    const announceA11y = (msg: string) => {
      ariaAnnouncement.value = '';
      queueMicrotask(() => {
        ariaAnnouncement.value = msg;
      });
    };

    const requestRender = () => {
      if (dirty) return;
      dirty = true;
      rafId = requestAnimationFrame(() => {
        dirty = false;
        renderScene();
      });
    };

    const getNodeSize = (engine: TopoEngineInstance, nodeType: string): { width: number; height: number } => {
      const tpl = engine.plugins.getNodeTemplate(nodeType);
      return resolveNodeTemplateSize(tpl);
    };

    const setActiveBackend = (next: ActiveRenderBackend, reason: string) => {
      if (activeBackendMirror.value === next && reason !== 'init') return;
      activeBackendMirror.value = next;
      engineRef.value?.events.emit('backend:change', { kind: next, reason });
      emit('backend-change', { kind: next, reason });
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
        sharedGpuContextManager.release(instanceId);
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
        sharedGpuContextManager.acquire(managedGpuInstance);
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

      try {
        glRenderer?.dispose();
        glRenderer = new TopoWebGL2Renderer(glCanvas, {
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
        sharedGpuContextManager.acquire(managedGpuInstance);
        setActiveBackend('webgl2', reason);
      } catch {
        glRenderer = null;
        getTelemetry().recordBackendFallback();
        setActiveBackend('canvas2d', 'webgl2-unavailable');
      }
      requestRender();
    };

    /**
     * 计算有效世界坐标：
     * 1. 先基于已提交的静态坐标执行 Zone VPSC 防重叠推开；
     * 2. 再在推开后的基准上叠加当前手势的 dragDelta。
     */
    const computeEffectivePositions = (
      doc: TopoDocument,
      includeDragDelta = true
    ): {
      baseResolved: Record<string, [number, number]>;
      positions: Record<string, [number, number]>;
      zones: ZoneInstance[];
    } => {
      const engine = engineRef.value!;
      const view = doc.views[doc.activeView];
      const base = view?.positions ?? {};
      const baseResolved: Record<string, [number, number]> = {};
      for (const [k, v] of Object.entries(base)) {
        baseResolved[k] = [v[0], v[1]];
      }

      const zoneProj = engine.zones.getProjection();
      const zoneList: ZoneInstance[] = [];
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
            const sz = getNodeSize(engine, nodeRec.type);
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

      return { baseResolved, positions, zones: zoneList };
    };

    const fitView = () => {
      const engine = engineRef.value;
      const el = containerRef.value;
      if (!engine || !el) return;
      const doc = engine.serialize();
      const { positions } = computeEffectivePositions(doc, false);
      const vis = engine.getVisibleProjection();
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const id of vis.visibleNodes) {
        const p = positions[id];
        if (!p) continue;
        minX = Math.min(minX, p[0] - 130);
        minY = Math.min(minY, p[1] - 90);
        maxX = Math.max(maxX, p[0] + 130);
        maxY = Math.max(maxY, p[1] + 90);
      }
      if (!Number.isFinite(minX)) return;

      const w = Math.max(200, maxX - minX);
      const hRect = Math.max(150, maxY - minY);
      const cw = el.clientWidth || 800;
      const ch = el.clientHeight || 600;
      const nextZoom = Math.max(0.2, Math.min(1.5, Math.min((cw - 80) / w, (ch - 80) / hRect)));
      cam = {
        zoom: nextZoom,
        tx: (cw - w * nextZoom) * 0.5 - minX * nextZoom,
        ty: (ch - hRect * nextZoom) * 0.5 - minY * nextZoom,
      };
      zoomMirror.value = nextZoom;
      engine.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom });
      requestRender();
    };

    provide(TOPO_CTX_KEY, {
      engine: engineRef,
      selection: selectionMirror,
      canUndo: canUndoMirror,
      canRedo: canRedoMirror,
      zoom: zoomMirror,
      themeId: themeIdMirror,
      backend: activeBackendMirror,
      fitView,
    });

    const focusNode = (targetId: ElementId, targetZoom?: number) => {
      const engine = engineRef.value;
      const el = containerRef.value;
      if (!engine || !el) return;
      const doc = engine.serialize();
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
      cam = {
        zoom: nextZoom,
        tx: cw * 0.5 - pt[0] * nextZoom,
        ty: ch * 0.5 - pt[1] * nextZoom,
      };
      zoomMirror.value = nextZoom;
      engine.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom });
      requestRender();
    };

    const setCamera = (next: { tx?: number; ty?: number; zoom?: number }) => {
      const engine = engineRef.value;
      if (next.tx !== undefined) cam.tx = next.tx;
      if (next.ty !== undefined) cam.ty = next.ty;
      if (next.zoom !== undefined) {
        cam.zoom = next.zoom;
        zoomMirror.value = next.zoom;
      }
      engine?.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom });
      requestRender();
    };

    const getSceneMetrics = () => {
      const engine = engineRef.value;
      const el = containerRef.value;
      if (!engine || !el) return null;
      const doc = engine.serialize();
      const { positions, zones } = computeEffectivePositions(doc, true);
      return {
        canvasWidth: el.clientWidth || 800,
        canvasHeight: el.clientHeight || 600,
        camera: { ...cam },
        positions,
        zones,
      };
    };

    const buildPickSnapshot = (
      doc: TopoDocument,
      positions: Record<string, [number, number]>,
      previewDetachNodes = false
    ) => {
      const engine = engineRef.value!;
      const collapsed = engine.groups.getCollapsedIds();

      const draggingSet = new Set(previewDetachNodes ? draggingIds : []);
      const effectiveNodes = previewDetachNodes
        ? doc.graph.nodes.map(n => (draggingSet.has(n.id) ? { ...n, groupId: null } : n))
        : doc.graph.nodes;

      const effectiveDoc: TopoDocument = {
        ...doc,
        graph: {
          ...doc.graph,
          nodes: effectiveNodes,
        },
        views: {
          ...doc.views,
          [doc.activeView]: {
            ...doc.views[doc.activeView]!,
            positions,
          },
        },
      };
      const vis = projectVisibleGraph(effectiveDoc, collapsed);
      const view = effectiveDoc.views[effectiveDoc.activeView];
      const overrides = view?.edgeRoutes ?? {};

      const nodes: PickableNode[] = [];
      for (const n of doc.graph.nodes) {
        if (!vis.visibleNodes.has(n.id)) continue;
        const p = positions[n.id] ?? [0, 0];
        const tpl = engine.plugins.getNodeTemplate(n.type);
        const sz = resolveNodeTemplateSize(tpl);
        nodes.push({
          id: n.id,
          bounds: { x: p[0] - sz.width * 0.5, y: p[1] - sz.height * 0.5, width: sz.width, height: sz.height },
          shape: tpl?.shape === 'circle' ? 'circle' : tpl?.shape === 'diamond' ? 'diamond' : 'round-rect',
          cornerRadius: 8,
          zIndex: selectionMirror.value.includes(n.id) ? 20 : 10,
          pickable: true,
        });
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
        nodes.push({
          id: gid,
          bounds: { x: cx - 92, y: cy - 36, width: 184, height: 72 },
          shape: 'round-rect',
          cornerRadius: 10,
          zIndex: 15,
          pickable: true,
          isCollapsedGroup: true,
        });
      }

      const parallelRouted = routeParallelEdges(doc.graph.edges, positions, overrides, {
        parallelGap: 24,
        maxParallelEdges: view?.settings.maxParallelEdges ?? 8,
      });
      const routedMap = new Map(parallelRouted.map(r => [r.edgeId, r]));

      const edges: PickableEdge[] = [];
      const edgeMeta = new Map<ElementId, RenderedEdgeMeta>();
      const handles: HitHandle[] = [];
      const selectedSet = new Set(selectionMirror.value);

      for (const ve of vis.visibleEdges) {
        const sNode = nodes.find(n => n.id === ve.source);
        const tNode = nodes.find(n => n.id === ve.target);
        const sp: [number, number] | undefined =
          positions[ve.source] ??
          (sNode ? [sNode.bounds.x + sNode.bounds.width * 0.5, sNode.bounds.y + sNode.bounds.height * 0.5] : undefined);
        const tp: [number, number] | undefined =
          positions[ve.target] ??
          (tNode ? [tNode.bounds.x + tNode.bounds.width * 0.5, tNode.bounds.y + tNode.bounds.height * 0.5] : undefined);
        if (!sp || !tp) continue;

        const ov = overrides[ve.id];
        const mode = ov?.mode ?? 'auto-curve';

        if (mode === 'straight') {
          const pts = new Float32Array([sp[0], sp[1], tp[0], tp[1]]);
          edges.push({ id: ve.id, curveKind: 0, points: pts, width: 2, zIndex: 5, pickable: true });
          edgeMeta.set(ve.id, {
            mode: 'straight',
            smooth: false,
            labelPos: { x: (sp[0] + tp[0]) * 0.5, y: (sp[1] + tp[1]) * 0.5 },
            arrowFrom: { x: sp[0], y: sp[1] },
            arrowTo: { x: tp[0], y: tp[1] },
          });
        } else if (mode === 'orthogonal') {
          const siblings = vis.visibleEdges.filter(
            ed =>
              (ed.source === ve.source && ed.target === ve.target) ||
              (ed.source === ve.target && ed.target === ve.source)
          );
          const slotIndex = Math.max(0, siblings.findIndex(ed => ed.id === ve.id));
          const liveOffset =
            draggingOrtho && draggingOrtho.edgeId === ve.id
              ? draggingOrtho.previewOffset
              : (ov?.orthoOffset ?? 0);
          const ortho = routeOrthogonalEdge(
            { x: sp[0], y: sp[1] },
            { x: tp[0], y: tp[1] },
            {
              sourceSize: sNode ? { width: sNode.bounds.width, height: sNode.bounds.height } : undefined,
              targetSize: tNode ? { width: tNode.bounds.width, height: tNode.bounds.height } : undefined,
              slotIndex,
              slotCount: siblings.length,
              orthoOffset: liveOffset,
            }
          );
          edges.push({ id: ve.id, curveKind: 0, points: ortho.points, width: 2, zIndex: 5, pickable: true });
          const nPts = ortho.points.length / 2;
          edgeMeta.set(ve.id, {
            mode: 'orthogonal',
            smooth: false,
            ortho,
            labelPos: ortho.labelPos,
            arrowFrom: { x: ortho.points[(nPts - 2) * 2]!, y: ortho.points[(nPts - 2) * 2 + 1]! },
            arrowTo: { x: ortho.points[(nPts - 1) * 2]!, y: ortho.points[(nPts - 1) * 2 + 1]! },
          });
          if (selectedSet.has(ve.id)) {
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

          if (resolvedPts.length === 1 && isSmooth) {
            const c = resolvedPts[0]!;
            edges.push({
              id: ve.id,
              curveKind: 1,
              points: new Float32Array([sp[0], sp[1], c.x, c.y, tp[0], tp[1]]),
              width: 2,
              zIndex: 5,
              pickable: true,
            });
            edgeMeta.set(ve.id, {
              mode: 'manual-bends',
              smooth: true,
              labelPos: {
                x: 0.25 * sp[0] + 0.5 * c.x + 0.25 * tp[0],
                y: 0.25 * sp[1] + 0.5 * c.y + 0.25 * tp[1],
              },
              arrowFrom: c,
              arrowTo: { x: tp[0], y: tp[1] },
            });
          } else {
            const flat = new Float32Array((resolvedPts.length + 2) * 2);
            flat[0] = sp[0];
            flat[1] = sp[1];
            resolvedPts.forEach((p, idx) => {
              flat[(idx + 1) * 2] = p.x;
              flat[(idx + 1) * 2 + 1] = p.y;
            });
            flat[(resolvedPts.length + 1) * 2] = tp[0];
            flat[(resolvedPts.length + 1) * 2 + 1] = tp[1];
            edges.push({ id: ve.id, curveKind: 0, points: flat, width: 2, zIndex: 5, pickable: true });
            const midPt = resolvedPts[Math.floor(resolvedPts.length * 0.5)]!;
            const lastBend = resolvedPts[resolvedPts.length - 1]!;
            edgeMeta.set(ve.id, {
              mode: 'manual-bends',
              smooth: isSmooth,
              labelPos: midPt,
              arrowFrom: lastBend,
              arrowTo: { x: tp[0], y: tp[1] },
            });
          }

          if (selectedSet.has(ve.id)) {
            resolvedPts.forEach((pt, idx) => {
              handles.push({ kind: 'edge-bend', id: ve.id, index: idx, pos: pt });
            });
          }
        } else {
          const r = routedMap.get(ve.id);
          const cp = r?.controlPoint ?? { x: (sp[0] + tp[0]) * 0.5, y: (sp[1] + tp[1]) * 0.5 };
          const lt = r?.labelT ?? 0.5;
          const mt = 1 - lt;
          edges.push({
            id: ve.id,
            curveKind: 1,
            points: new Float32Array([sp[0], sp[1], cp.x, cp.y, tp[0], tp[1]]),
            width: 2,
            zIndex: 5,
            pickable: true,
          });
          edgeMeta.set(ve.id, {
            mode: 'auto-curve',
            smooth: true,
            labelPos: {
              x: mt * mt * sp[0] + 2 * mt * lt * cp.x + lt * lt * tp[0],
              y: mt * mt * sp[1] + 2 * mt * lt * cp.y + lt * lt * tp[1],
            },
            arrowFrom: cp,
            arrowTo: { x: tp[0], y: tp[1] },
          });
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

      return { handles, nodes, edges, groups, vis, routedMap, edgeMeta };
    };

    /**
     * 统一场景构建与绘制核心：
     * - 声明式节点/连线模板求值（evaluateNodeTemplate / evaluateEdgeTemplate）
     * - 支持全 Canvas2D、WebGL2 + Canvas2D 混合叠加、以及全图分块高清 PNG 离屏条带光栅化
     */
    const drawSceneOnContext = (
      ctx: CanvasRenderingContext2D,
      opts: DrawSceneOptions,
      glCollectors?: {
        bgShapes: WebGL2ShapeInstance[];
        edges: WebGL2EdgeInstance[];
        fgShapes: WebGL2ShapeInstance[];
        clearColor: RgbaFloat;
      }
    ): void => {
      const engine = engineRef.value;
      if (!engine) return;

      const i18n = getI18n();
      const doc = engine.serialize();
      const theme = engine.theme.getCurrent();
      const { positions, zones: zoneList } = computeEffectivePositions(doc, opts.includeOverlays);
      const previewDetach = opts.includeOverlays && dragMode === 'node' && (detachFromGroup || dropTargetGroupId !== null);
      const snapshot = buildPickSnapshot(doc, positions, previewDetach);
      const selectedSet = new Set(opts.includeOverlays ? selectionMirror.value : []);
      const hiSet = props.highlightedIds;
      const dimSet = props.dimmedIds;

      const bgCss = rgbaTupleToCss(theme.colors.get('color.canvas.bg'), '#0B101B');
      const zoneBg = rgbaTupleToCss(theme.colors.get('color.zone.bg'), 'rgba(20,30,48,0.65)');
      const zoneBorder = rgbaTupleToCss(theme.colors.get('color.zone.border'), '#334155');
      const surfaceCss = rgbaTupleToCss(theme.colors.get('color.node.surface'), '#172134');
      const borderDefault = rgbaTupleToCss(theme.colors.get('color.node.border'), '#38BDF8');
      const textPrim = rgbaTupleToCss(theme.colors.get('color.text.primary'), '#F1F5F9');
      const textSec = rgbaTupleToCss(theme.colors.get('color.text.secondary'), '#94A3B8');
      const accentCss = rgbaTupleToCss(theme.colors.get('color.state.selected'), '#38BDF8');

      const bgRgba = parseCssColorToRgbaFloat(bgCss);
      const zoneBgRgba = parseCssColorToRgbaFloat(zoneBg);
      const zoneBorderRgba = parseCssColorToRgbaFloat(zoneBorder);
      const surfaceRgba = parseCssColorToRgbaFloat(surfaceCss);
      const borderDefaultRgba = parseCssColorToRgbaFloat(borderDefault);
      const accentRgba = parseCssColorToRgbaFloat(accentCss);

      if (glCollectors) {
        glCollectors.clearColor = bgRgba;
      }

      const cssW = opts.pixelWidth / opts.dpr;
      const cssH = opts.pixelHeight / opts.dpr;
      ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
      if (opts.webglOverlayOnly) {
        ctx.clearRect(0, 0, cssW, cssH);
      } else {
        ctx.fillStyle = bgCss;
        ctx.fillRect(0, 0, cssW, cssH);
      }

      ctx.save();
      ctx.translate(opts.tx, opts.ty);
      ctx.scale(opts.zoom, opts.zoom);

      // 1. 业务分区投影框
      for (const z of zoneList) {
        if (glCollectors) {
          glCollectors.bgShapes.push({
            cx: z.frame.x + z.frame.width * 0.5,
            cy: z.frame.y + z.frame.height * 0.5,
            w: z.frame.width,
            h: z.frame.height,
            radius: 6,
            strokeWidth: 1.5,
            shapeKind: 0,
            dashed: 0,
            fill: zoneBgRgba,
            stroke: zoneBorderRgba,
          });
        } else {
          ctx.fillStyle = zoneBg;
          ctx.strokeStyle = zoneBorder;
          ctx.lineWidth = 1.5;
          drawRoundRectPath(ctx, z.frame, 6);
          ctx.fill();
          ctx.stroke();
        }

        ctx.fillStyle = textSec;
        ctx.font = '600 12px "PingFang SC", system-ui, sans-serif';
        ctx.fillText(
          i18n.t('canvas.zoneTitle', { label: z.label, count: z.nodeIds.size }),
          z.frame.x + 12,
          z.frame.y + 18
        );
      }

      // 2. 已展开的嵌套 UI 分组框
      const groupById = new Map(doc.groups.map(g => [g.id, g]));
      const renderedGroupIds = new Set<ElementId>();
      for (const frag of snapshot.vis.groupFragments) {
        renderedGroupIds.add(frag.groupId);
        const isDropHover = opts.includeOverlays && dropTargetGroupId === frag.groupId;
        const isGrpSelected = selectedSet.has(frag.groupId);
        const grpFillCss = isDropHover
          ? 'rgba(56, 189, 248, 0.16)'
          : isGrpSelected
            ? 'rgba(56, 189, 248, 0.09)'
            : 'rgba(148, 163, 184, 0.07)';
        const grpStrokeCss = isDropHover || isGrpSelected ? accentCss : zoneBorder;
        const grpLineW = isDropHover ? 2.6 : isGrpSelected ? 2.2 : 1.4;

        if (glCollectors) {
          glCollectors.bgShapes.push({
            cx: frag.frame.x + frag.frame.width * 0.5,
            cy: frag.frame.y + frag.frame.height * 0.5,
            w: frag.frame.width,
            h: frag.frame.height,
            radius: 6,
            strokeWidth: grpLineW,
            shapeKind: 0,
            dashed: isGrpSelected ? 0 : 1,
            fill: parseCssColorToRgbaFloat(grpFillCss),
            stroke: parseCssColorToRgbaFloat(grpStrokeCss),
          });
        } else {
          ctx.save();
          ctx.fillStyle = grpFillCss;
          ctx.strokeStyle = grpStrokeCss;
          ctx.lineWidth = grpLineW;
          ctx.setLineDash(isGrpSelected ? [] : [6, 4]);
          ctx.strokeRect(frag.frame.x, frag.frame.y, frag.frame.width, frag.frame.height);
          ctx.fillRect(frag.frame.x, frag.frame.y, frag.frame.width, frag.frame.height);
          ctx.restore();
        }

        const title = groupById.get(frag.groupId)?.label ?? frag.groupId;
        const suffix = frag.total > 1 ? ` (${frag.index}/${frag.total})` : '';
        ctx.fillStyle = textPrim;
        ctx.font = '600 11.5px "PingFang SC", system-ui, sans-serif';
        ctx.fillText(`⠿ ${title}${suffix}`, frag.frame.x + 10, frag.frame.y + 17);

        const tx = frag.frame.x + frag.frame.width - 24;
        const ty = frag.frame.y + 5;
        ctx.strokeStyle = textSec;
        ctx.lineWidth = 1;
        ctx.strokeRect(tx, ty, 16, 16);
        ctx.fillText('−', tx + 4, ty + 12);
      }

      if (previewDetach) {
        for (const pf of preDragGroupFrames) {
          if (renderedGroupIds.has(pf.groupId)) continue;
          ctx.save();
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 5]);
          ctx.strokeRect(pf.frame.x, pf.frame.y, pf.frame.width, pf.frame.height);
          ctx.fillStyle = '#F59E0B';
          ctx.font = '600 11px "PingFang SC", system-ui, sans-serif';
          const title = groupById.get(pf.groupId)?.label ?? pf.groupId;
          ctx.fillText(i18n.t('canvas.willDetachSuffix', { label: title }), pf.frame.x + 10, pf.frame.y + 17);
          ctx.restore();
        }
      }

      // 3. 连线层（通过声明式 EdgeTemplate 求值 + WebGL2/Canvas2D 渲染）
      const edgeById = new Map(doc.graph.edges.map(ed => [ed.id, ed]));
      for (const e of snapshot.edges) {
        const isSel = selectedSet.has(e.id);
        const isHi = hiSet?.has(e.id) ?? false;
        const isDim = !isSel && !isHi && (dimSet?.has(e.id) ?? false);
        const rawEdge = edgeById.get(e.id);
        const meta = snapshot.edgeMeta.get(e.id);
        const pts = e.points;

        const edgeStyle = rawEdge
          ? resolveElementStyle({
              elementId: rawEdge.id,
              kind: 'edge',
              templateDefaults: {},
              styleSheet: doc.styles,
              attrs: rawEdge.attrs as Record<string, unknown>,
              ancestorGroupClasses: [],
              stateBits: isSel ? StateBit.Selected : 0,
              theme,
              overridePolicy: doc.theme.overridePolicy,
            })
          : undefined;

        const edgeEval: EvaluatedEdgeVisual = evaluateEdgeTemplate({
          edge: rawEdge,
          template: rawEdge ? engine.plugins.getEdgeTemplate(rawEdge.type) : undefined,
          style: edgeStyle,
          theme,
        });

        const strokeColor = isHi ? '#F59E0B' : isSel ? accentCss : edgeEval.color;
        const strokeRgba = withAlpha(parseCssColorToRgbaFloat(strokeColor), isDim ? 0.16 : 1);
        const lineWidth = isHi ? Math.max(3.2, edgeEval.width + 1.2) : isSel ? Math.max(2.6, edgeEval.width + 0.8) : edgeEval.width;
        const dashPeriod = edgeEval.dash.length >= 2 ? edgeEval.dash[0]! + edgeEval.dash[1]! : 0;

        if (glCollectors) {
          if (e.curveKind === 1 && pts.length >= 6) {
            glCollectors.edges.push({
              p0x: pts[0]!,
              p0y: pts[1]!,
              p1x: pts[2]!,
              p1y: pts[3]!,
              p2x: pts[4]!,
              p2y: pts[5]!,
              width: lineWidth,
              dashPeriod,
              color: strokeRgba,
            });
          } else {
            const nPts = Math.floor(pts.length / 2);
            for (let i = 0; i < nPts - 1; i++) {
              const x0 = pts[i * 2]!;
              const y0 = pts[i * 2 + 1]!;
              const x2 = pts[(i + 1) * 2]!;
              const y2 = pts[(i + 1) * 2 + 1]!;
              glCollectors.edges.push({
                p0x: x0,
                p0y: y0,
                p1x: (x0 + x2) * 0.5,
                p1y: (y0 + y2) * 0.5,
                p2x: x2,
                p2y: y2,
                width: lineWidth,
                dashPeriod,
                color: strokeRgba,
              });
            }
          }
        } else {
          ctx.save();
          if (isDim) ctx.globalAlpha = 0.16;
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = lineWidth;
          if (edgeEval.dash.length > 0) ctx.setLineDash(edgeEval.dash);

          if (e.curveKind === 1 && pts.length >= 6) {
            ctx.beginPath();
            ctx.moveTo(pts[0]!, pts[1]!);
            ctx.quadraticCurveTo(pts[2]!, pts[3]!, pts[4]!, pts[5]!);
            ctx.stroke();
          } else if (meta?.mode === 'orthogonal') {
            const cr = doc.views[doc.activeView]?.edgeRoutes?.[e.id]?.cornerRadius ?? 6;
            drawRoundedPolyline(ctx, pts, cr);
            ctx.stroke();
          } else {
            drawRoundedPolyline(ctx, pts, meta?.smooth ? 10 : 0);
            ctx.stroke();
          }
          ctx.restore();
        }

        if (meta && edgeEval.arrowTarget !== 'none' && !isDim) {
          drawArrowHead(
            ctx,
            meta.arrowFrom.x,
            meta.arrowFrom.y,
            meta.arrowTo.x,
            meta.arrowTo.y,
            strokeColor,
            isSel ? edgeEval.arrowSize + 1 : edgeEval.arrowSize,
            edgeEval.arrowTarget
          );
        }

        const labelText = edgeEval.labelText || (e.id.startsWith('agg:') ? i18n.t('canvas.aggregateEdge') : '');
        if (labelText && meta && opts.zoom >= 0.55 && !isDim) {
          const lx = meta.labelPos.x;
          const ly = meta.labelPos.y;
          ctx.save();
          ctx.font = '10px system-ui, sans-serif';
          const tw = Math.min(110, ctx.measureText(labelText).width + 10);
          ctx.fillStyle = bgCss;
          ctx.fillRect(lx - tw * 0.5, ly - 8, tw, 15);
          ctx.fillStyle = isHi ? '#F59E0B' : isSel ? accentCss : textSec;
          ctx.textAlign = 'center';
          ctx.fillText(labelText, lx, ly + 3);
          ctx.restore();
        }
      }

      // 4. 节点卡片（声明式 NodeTemplate 求值）与折叠分组聚合卡片
      for (const pn of snapshot.nodes) {
        const isSel = selectedSet.has(pn.id);
        const isHi = hiSet?.has(pn.id) ?? false;
        const isDim = !isSel && !isHi && (dimSet?.has(pn.id) ?? false);
        const isHover = opts.includeOverlays && hoverTarget.value?.id === pn.id;
        const isCollapsedDropHover = opts.includeOverlays && pn.isCollapsedGroup && dropTargetGroupId === pn.id;
        const alphaMul = isDim ? 0.2 : 1;
        const b = pn.bounds;

        if (pn.isCollapsedGroup) {
          const grp = groupById.get(pn.id);
          const fillCss = isCollapsedDropHover ? 'rgba(56, 189, 248, 0.22)' : surfaceCss;
          const strokeCss = isCollapsedDropHover || isSel ? accentCss : borderDefault;
          const strokeW = isCollapsedDropHover || isSel ? 2.8 : 2;

          if (glCollectors) {
            glCollectors.fgShapes.push({
              cx: b.x + b.width * 0.5,
              cy: b.y + b.height * 0.5,
              w: b.width,
              h: b.height,
              radius: 10,
              strokeWidth: strokeW,
              shapeKind: 0,
              fill: withAlpha(parseCssColorToRgbaFloat(fillCss), alphaMul),
              stroke: withAlpha(parseCssColorToRgbaFloat(strokeCss), alphaMul),
            });
          } else {
            ctx.save();
            if (isDim) ctx.globalAlpha = alphaMul;
            ctx.fillStyle = fillCss;
            ctx.strokeStyle = strokeCss;
            ctx.lineWidth = strokeW;
            drawRoundRectPath(ctx, b, 10);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }

          ctx.save();
          if (isDim) ctx.globalAlpha = alphaMul;
          ctx.fillStyle = textPrim;
          ctx.font = '600 12.5px "PingFang SC", system-ui, sans-serif';
          ctx.fillText(`📁 ${grp?.label ?? pn.id}`, b.x + 12, b.y + 30);
          ctx.fillStyle = textSec;
          ctx.font = '11px system-ui, sans-serif';
          ctx.fillText(i18n.t('canvas.collapsedGroupHint'), b.x + 12, b.y + 50);
          ctx.restore();
          continue;
        }

        const nodeRec = engine.state.getNode(pn.id);
        if (!nodeRec) continue;

        let bits = 0;
        if (isSel) bits |= StateBit.Selected;
        if (isHover) bits |= StateBit.Hover;

        const style = resolveElementStyle({
          elementId: nodeRec.id,
          kind: 'node',
          templateDefaults: {
            fill: { literal: surfaceCss },
            stroke: { literal: borderDefault },
            strokeWidth: { literal: 1.6 },
          },
          styleSheet: doc.styles,
          attrs: nodeRec.attrs as Record<string, unknown>,
          ancestorGroupClasses: [],
          stateBits: bits,
          theme,
          overridePolicy: doc.theme.overridePolicy,
        });

        const evaluated: EvaluatedNodeVisual = evaluateNodeTemplate({
          node: {
            id: nodeRec.id,
            type: nodeRec.type,
            label: nodeRec.label,
            attrs: nodeRec.attrs as Record<string, unknown> as typeof doc.graph.nodes[number]['attrs'],
          },
          center: [b.x + b.width * 0.5, b.y + b.height * 0.5],
          template: engine.plugins.getNodeTemplate(nodeRec.type),
          style,
          theme,
          zoom: opts.zoom,
        });

        // 选中/悬停/路径高亮外光晕
        if (isSel || isHover || isHi) {
          const haloCss = isHi ? '#F59E0B' : accentCss;
          const haloAlpha = isHi ? 0.65 : isSel ? 0.45 : 0.25;
          const haloW = isHi ? 4.5 : 4;
          if (glCollectors) {
            glCollectors.fgShapes.push({
              cx: b.x + b.width * 0.5,
              cy: b.y + b.height * 0.5,
              w: evaluated.width + 6,
              h: evaluated.height + 6,
              radius: 10,
              strokeWidth: haloW,
              shapeKind: evaluated.lodMode === 'dot' ? 1 : 0,
              fill: TRANSPARENT_RGBA,
              stroke: withAlpha(parseCssColorToRgbaFloat(haloCss), haloAlpha),
            });
          } else {
            ctx.save();
            ctx.strokeStyle = haloCss;
            ctx.lineWidth = haloW;
            ctx.globalAlpha = haloAlpha;
            drawRoundRectPath(ctx, { x: b.x - 3, y: b.y - 3, width: evaluated.width + 6, height: evaluated.height + 6 }, 10);
            ctx.stroke();
            ctx.restore();
          }
        }

        // 遍历声明式模板求值后的图元流
        ctx.save();
        if (isDim) ctx.globalAlpha = alphaMul;

        for (const prim of evaluated.primitives) {
          if (prim.kind === 'dot') {
            if (glCollectors) {
              glCollectors.fgShapes.push({
                cx: prim.cx,
                cy: prim.cy,
                w: prim.radius * 2,
                h: prim.radius * 2,
                radius: prim.radius,
                strokeWidth: 0,
                shapeKind: 1,
                fill: withAlpha(prim.fillRgba, alphaMul),
                stroke: TRANSPARENT_RGBA,
              });
            } else {
              ctx.fillStyle = prim.fill;
              ctx.beginPath();
              ctx.arc(prim.cx, prim.cy, prim.radius, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (prim.kind === 'rect') {
            if (glCollectors) {
              glCollectors.fgShapes.push({
                cx: prim.rect.x + prim.rect.width * 0.5,
                cy: prim.rect.y + prim.rect.height * 0.5,
                w: prim.rect.width,
                h: prim.rect.height,
                radius: prim.radius,
                strokeWidth: prim.strokeWidth,
                shapeKind: 0,
                fill: prim.fillRgba ? withAlpha(prim.fillRgba, alphaMul) : withAlpha(surfaceRgba, alphaMul),
                stroke: prim.strokeRgba ? withAlpha(prim.strokeRgba, alphaMul) : withAlpha(borderDefaultRgba, alphaMul),
              });
            } else {
              drawRoundRectPath(ctx, prim.rect, prim.radius);
              if (prim.fill) {
                ctx.fillStyle = prim.fill;
                ctx.fill();
              }
              if (prim.stroke && prim.strokeWidth > 0) {
                ctx.strokeStyle = prim.stroke;
                ctx.lineWidth = prim.strokeWidth;
                ctx.stroke();
              }
            }
          } else if (prim.kind === 'bar') {
            const fillW = Math.max(prim.ratio > 0 ? 3 : 0, prim.rect.width * prim.ratio);
            if (glCollectors) {
              glCollectors.fgShapes.push({
                cx: prim.rect.x + prim.rect.width * 0.5,
                cy: prim.rect.y + prim.rect.height * 0.5,
                w: prim.rect.width,
                h: prim.rect.height,
                radius: prim.rect.height * 0.5,
                strokeWidth: 0,
                shapeKind: 0,
                fill: withAlpha(prim.trackRgba, alphaMul),
                stroke: TRANSPARENT_RGBA,
              });
              if (fillW > 0) {
                glCollectors.fgShapes.push({
                  cx: prim.rect.x + fillW * 0.5,
                  cy: prim.rect.y + prim.rect.height * 0.5,
                  w: fillW,
                  h: prim.rect.height,
                  radius: prim.rect.height * 0.5,
                  strokeWidth: 0,
                  shapeKind: 0,
                  fill: withAlpha(prim.fillRgba, alphaMul),
                  stroke: TRANSPARENT_RGBA,
                });
              }
            } else {
              ctx.fillStyle = prim.track;
              drawRoundRectPath(ctx, prim.rect, prim.rect.height * 0.5);
              ctx.fill();
              if (fillW > 0) {
                ctx.fillStyle = prim.fill;
                drawRoundRectPath(ctx, { ...prim.rect, width: fillW }, prim.rect.height * 0.5);
                ctx.fill();
              }
            }
          } else if (prim.kind === 'badge') {
            if (glCollectors) {
              glCollectors.fgShapes.push({
                cx: prim.cx,
                cy: prim.cy,
                w: prim.radius * 2,
                h: prim.radius * 2,
                radius: prim.radius,
                strokeWidth: 0,
                shapeKind: 1,
                fill: withAlpha(prim.fillRgba, alphaMul),
                stroke: TRANSPARENT_RGBA,
              });
            } else {
              ctx.fillStyle = prim.fill;
              ctx.beginPath();
              ctx.arc(prim.cx, prim.cy, prim.radius, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.fillStyle = prim.textColor;
            ctx.font = '700 10px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(prim.text, prim.cx, prim.cy + 3.5);
            ctx.textAlign = 'left';
          } else if (prim.kind === 'icon') {
            drawTemplateIcon(ctx, prim.rect, prim.icon, prim.tint);
          } else if (prim.kind === 'text') {
            ctx.fillStyle = prim.color;
            ctx.font = `${prim.font.weight} ${prim.font.size}px ${prim.font.family}`;
            ctx.textAlign = prim.align;
            const drawText = truncateText(ctx, prim.text, prim.rect.width, prim.overflow);
            const txPos =
              prim.align === 'center'
                ? prim.rect.x + prim.rect.width * 0.5
                : prim.align === 'right'
                  ? prim.rect.x + prim.rect.width
                  : prim.rect.x;
            ctx.fillText(drawText, txPos, prim.rect.y + prim.font.size);
            ctx.textAlign = 'left';
          }
        }
        ctx.restore();
      }

      // 5. Overlay 层（交互态手柄、对齐参考线、拖入/拖出分组胶囊、框选矩形）
      if (opts.includeOverlays) {
        for (const hPt of snapshot.handles) {
          const r = 6 / opts.zoom;
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = accentCss;
          ctx.lineWidth = 2 / opts.zoom;
          ctx.beginPath();
          if (hPt.kind === 'overlay-handle') {
            ctx.moveTo(hPt.pos.x, hPt.pos.y - r * 1.15);
            ctx.lineTo(hPt.pos.x + r * 1.15, hPt.pos.y);
            ctx.lineTo(hPt.pos.x, hPt.pos.y + r * 1.15);
            ctx.lineTo(hPt.pos.x - r * 1.15, hPt.pos.y);
            ctx.closePath();
          } else {
            ctx.arc(hPt.pos.x, hPt.pos.y, r, 0, Math.PI * 2);
          }
          ctx.fill();
          ctx.stroke();
        }

        if (activeSnapGuides.length > 0) {
          ctx.save();
          ctx.strokeStyle = '#F43F5E';
          ctx.lineWidth = 1.2 / opts.zoom;
          ctx.setLineDash([4 / opts.zoom, 4 / opts.zoom]);
          for (const g of activeSnapGuides) {
            ctx.beginPath();
            if (g.kind === 'align-x') {
              ctx.moveTo(g.pos, g.from);
              ctx.lineTo(g.pos, g.to);
            } else if (g.kind === 'align-y') {
              ctx.moveTo(g.from, g.pos);
              ctx.lineTo(g.to, g.pos);
            }
            ctx.stroke();
          }
          ctx.restore();
        }

        if ((dragMode === 'node' || dragMode === 'group') && (dropTargetGroupId || detachFromGroup)) {
          const targetLabel = dropTargetGroupId
            ? (groupById.get(dropTargetGroupId)?.label ?? dropTargetGroupId)
            : '';
          const badgeText = dropTargetGroupId
            ? i18n.t('canvas.dropIntoGroup', { label: targetLabel })
            : dragMode === 'group'
              ? i18n.t('canvas.detachSubgroup')
              : i18n.t('canvas.detachFromGroup');
          const pillBg = dropTargetGroupId ? '#0284C7' : '#D97706';
          ctx.save();
          const fontPx = 12 / opts.zoom;
          ctx.font = `600 ${fontPx}px "PingFang SC", system-ui, sans-serif`;
          const tw = ctx.measureText(badgeText).width + 18 / opts.zoom;
          const th = 22 / opts.zoom;
          const bx = curDragWorld.x + 14 / opts.zoom;
          const by = curDragWorld.y - 28 / opts.zoom;
          ctx.fillStyle = pillBg;
          ctx.fillRect(bx, by, tw, th);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(badgeText, bx + 9 / opts.zoom, by + 15 / opts.zoom);
          ctx.restore();
        }

        if (brushRect) {
          ctx.save();
          ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
          ctx.strokeStyle = accentCss;
          ctx.lineWidth = 1.2 / opts.zoom;
          ctx.fillRect(brushRect.x, brushRect.y, brushRect.width, brushRect.height);
          ctx.strokeRect(brushRect.x, brushRect.y, brushRect.width, brushRect.height);
          ctx.restore();
        }
      }

      // 6. 导出水印（仅全图 PNG 导出时绘制）
      if (opts.watermark && opts.watermark.text) {
        ctx.save();
        ctx.fillStyle = textSec;
        ctx.globalAlpha = 0.72;
        ctx.font = '500 11px "PingFang SC", system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(opts.watermark.text, opts.watermark.worldRight, opts.watermark.worldBottom);
        ctx.restore();
      }

      ctx.restore();

      // 若使用 WebGL2 后端，避免未用变量警告
      void accentRgba;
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
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (isGpuFrozen && frozenSnapshotCanvas && frozenSnapshotCanvas.width > 1) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, pw, ph);
        ctx.drawImage(frozenSnapshotCanvas, 0, 0, pw, ph);
        getTelemetry().record('frameMs', performance.now() - t0);
        return;
      }

      const useWebGL2 = activeBackendMirror.value === 'webgl2' && glRenderer !== null && !glRenderer.isLost();
      if (useWebGL2) {
        const collectors = {
          bgShapes: [] as WebGL2ShapeInstance[],
          edges: [] as WebGL2EdgeInstance[],
          fgShapes: [] as WebGL2ShapeInstance[],
          clearColor: [0.04, 0.06, 0.1, 1] as RgbaFloat,
        };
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
          });
        }
      } else {
        const canUseAffineCache =
          isCameraInteracting &&
          c2dCacheValid &&
          c2dCacheCanvas !== null &&
          c2dCacheCam !== null &&
          c2dCacheCanvas.width === pw &&
          c2dCacheCanvas.height === ph &&
          engine.serialize().graph.nodes.length >= C2D_AFFINE_CACHE_MIN_NODES;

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
          });
          if (!isCameraInteracting) {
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
              c2dCacheCam = { ...cam };
              c2dCacheValid = true;
            }
          }
        }
      }

      getTelemetry().record('frameMs', performance.now() - t0);
    };

    const captureRgbaSnapshot = (): { width: number; height: number; rgba: Uint8Array } | null => {
      const container = containerRef.value;
      if (!container || !engineRef.value) return null;
      const cssW = container.clientWidth || 800;
      const cssH = container.clientHeight || 600;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.max(1, Math.floor(cssW * dpr));
      const ph = Math.max(1, Math.floor(cssH * dpr));
      const offscreen = document.createElement('canvas');
      offscreen.width = pw;
      offscreen.height = ph;
      const ctx = offscreen.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      drawSceneOnContext(ctx, {
        pixelWidth: pw,
        pixelHeight: ph,
        dpr,
        tx: cam.tx,
        ty: cam.ty,
        zoom: cam.zoom,
        includeOverlays: false,
        webglOverlayOnly: false,
      });
      const img = ctx.getImageData(0, 0, pw, ph);
      return {
        width: img.width,
        height: img.height,
        rgba: new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength),
      };
    };

    /**
     * 全图水平条带 + 超宽分列离屏光栅化导出（阶段 4 §2.2.1）：
     * - 独立于当前相机视口平移/缩放，自动计算全图世界包围盒；
     * - 始终只复用同一张 <= 4096 × 512 的离屏条带画布，按扫描行流式汇入单 zlib 流 + pHYs 打印 DPI 块。
     */
    const exportFullGraphPng = (opts?: {
      scale?: number;
      padding?: number;
      bandHeight?: number;
      maxTileWidth?: number;
      watermark?: string;
    }): TiledPngExportResult | null => {
      const engine = engineRef.value;
      if (!engine) return null;
      const t0 = performance.now();
      const doc = engine.serialize();
      const { positions, zones } = computeEffectivePositions(doc, false);
      const snap = buildPickSnapshot(doc, positions, false);
      const pad = opts?.padding ?? 48;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const pn of snap.nodes) {
        minX = Math.min(minX, pn.bounds.x);
        minY = Math.min(minY, pn.bounds.y);
        maxX = Math.max(maxX, pn.bounds.x + pn.bounds.width);
        maxY = Math.max(maxY, pn.bounds.y + pn.bounds.height);
      }
      for (const z of zones) {
        minX = Math.min(minX, z.frame.x);
        minY = Math.min(minY, z.frame.y);
        maxX = Math.max(maxX, z.frame.x + z.frame.width);
        maxY = Math.max(maxY, z.frame.y + z.frame.height);
      }
      for (const gf of snap.vis.groupFragments) {
        minX = Math.min(minX, gf.frame.x);
        minY = Math.min(minY, gf.frame.y);
        maxX = Math.max(maxX, gf.frame.x + gf.frame.width);
        maxY = Math.max(maxY, gf.frame.y + gf.frame.height);
      }
      for (const e of snap.edges) {
        for (let i = 0; i + 1 < e.points.length; i += 2) {
          minX = Math.min(minX, e.points[i]!);
          minY = Math.min(minY, e.points[i + 1]!);
          maxX = Math.max(maxX, e.points[i]!);
          maxY = Math.max(maxY, e.points[i + 1]!);
        }
      }
      if (!Number.isFinite(minX)) {
        minX = 0; minY = 0; maxX = 800; maxY = 600;
      }

      const worldBounds: Rect = {
        x: Math.floor(minX - pad),
        y: Math.floor(minY - pad),
        width: Math.max(200, Math.ceil(maxX - minX + pad * 2)),
        height: Math.max(150, Math.ceil(maxY - minY + pad * 2)),
      };

      const stripCanvas = document.createElement('canvas');
      const stripCtx = stripCanvas.getContext('2d', { willReadFrequently: true });
      if (!stripCtx) return null;

      const wmText = opts?.watermark ?? getI18n().t('export.defaultWatermark');

      const result = exportTiledTopologyToPng({
        worldBounds,
        scale: opts?.scale ?? 2,
        bandHeight: opts?.bandHeight ?? 512,
        maxTileWidth: opts?.maxTileWidth ?? 4096,
        baseDpi: 72,
        rasterizeTile: tileReq => {
          if (stripCanvas.width !== tileReq.pixelWidth || stripCanvas.height !== tileReq.pixelHeight) {
            stripCanvas.width = tileReq.pixelWidth;
            stripCanvas.height = tileReq.pixelHeight;
          }
          drawSceneOnContext(stripCtx, {
            pixelWidth: tileReq.pixelWidth,
            pixelHeight: tileReq.pixelHeight,
            dpr: 1,
            tx: -tileReq.worldRect.x * tileReq.scale,
            ty: -tileReq.worldRect.y * tileReq.scale,
            zoom: tileReq.scale,
            includeOverlays: false,
            webglOverlayOnly: false,
            watermark: {
              text: wmText,
              worldRight: worldBounds.x + worldBounds.width - 14,
              worldBottom: worldBounds.y + worldBounds.height - 12,
            },
          });
          const img = stripCtx.getImageData(0, 0, tileReq.pixelWidth, tileReq.pixelHeight);
          return new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
        },
      });

      stripCanvas.width = 1;
      stripCanvas.height = 1;
      getTelemetry().record('exportMs', performance.now() - t0);
      return result;
    };

    const getTelemetrySnapshot = (): TelemetrySnapshot => getTelemetry().snapshot();

    const setRenderer = (pref: RendererPreference) => {
      initOrSwitchBackend(pref, 'user-switch');
    };

    expose({
      get engine() {
        return engineRef.value;
      },
      get telemetry() {
        return getTelemetry();
      },
      get activeBackend() {
        return activeBackendMirror.value;
      },
      fitView,
      focusNode,
      setCamera,
      setRenderer,
      getSceneMetrics,
      getTelemetrySnapshot,
      captureRgbaSnapshot,
      exportFullGraphPng,
    });

    const runTimedHitTest = (worldPt: Point, snap: ReturnType<typeof buildPickSnapshot>): HitTarget => {
      const t0 = performance.now();
      const hit = hitTest(worldPt, cam.zoom, snap);
      getTelemetry().record('hitTestMs', performance.now() - t0);
      return hit;
    };

    const toWorld = (clientX: number, clientY: number): Point => {
      const rect = canvasRef.value!.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return { x: (sx - cam.tx) / cam.zoom, y: (sy - cam.ty) / cam.zoom };
    };

    onMounted(() => {
      const engine = markRaw(
        createTopoEngine({
          ...props.engineOptions,
          theme: props.theme,
          readonly: props.readonly,
        })
      );
      engineRef.value = engine;

      engine.events.on('change', cs => {
        invalidateC2dCache();
        emit('change', cs);
        requestRender();
      });
      engine.events.on('history:change', hState => {
        canUndoMirror.value = hState.canUndo;
        canRedoMirror.value = hState.canRedo;
        emit('history-change', hState);
      });
      engine.events.on('selection:change', ({ ids }) => {
        invalidateC2dCache();
        selectionMirror.value = ids;
        const i18n = getI18n();
        if (ids.length === 0) {
          announceA11y(i18n.t('a11y.selectionEmpty'));
        } else {
          const labels = ids
            .slice(0, 3)
            .map(id => engine.state.getNode(id)?.label ?? engine.state.getGroup(id)?.label ?? engine.state.getEdge(id)?.label ?? id)
            .join(', ');
          announceA11y(i18n.t('a11y.selectionSummary', { count: ids.length, labels }));
        }
        requestRender();
      });
      engine.events.on('theme:change', ({ themeId }) => {
        invalidateC2dCache();
        themeIdMirror.value = themeId;
        requestRender();
      });
      engine.events.on('group:phase', ({ groupId, phase }) => {
        invalidateC2dCache();
        const label = engine.state.getGroup(groupId)?.label ?? groupId;
        if (phase === 'expanded') announceA11y(getI18n().t('a11y.groupExpanded', { label }));
        else if (phase === 'collapsed') announceA11y(getI18n().t('a11y.groupCollapsed', { label }));
        requestRender();
      });
      engine.events.on('viewport:change', vp => emit('viewport-change', vp));
      engine.events.on('zone:dimension-change', () => {
        invalidateC2dCache();
        fitView();
        requestRender();
      });

      i18nUnsub = getI18n().onChange(() => {
        invalidateC2dCache();
        requestRender();
      });

      bridge = new FrameworkAdapterBridge(engine, {
        onSelectionEmit: ids => emit('update:selection', ids),
      });
      bridge.syncProps({
        document: props.document,
        theme: props.theme,
        zoneDimension: props.zoneDimension,
        readonly: props.readonly,
        selection: props.selection,
      });

      initOrSwitchBackend(props.renderer, 'init');

      if (containerRef.value) {
        resizeObs = new ResizeObserver(entries => {
          invalidateC2dCache();
          const rect = entries[0]?.contentRect;
          if (!initialSized && rect && rect.width > 0 && rect.height > 0) {
            initialSized = true;
            fitView();
          }
          requestRender();
        });
        resizeObs.observe(containerRef.value);

        if (typeof IntersectionObserver !== 'undefined') {
          intersectionObs = new IntersectionObserver(entries => {
            const visible = entries.some(entry => entry.isIntersecting);
            isElementVisible = visible;
            if (visible) {
              lastActiveTs = Date.now();
              if (rendererPref !== 'canvas2d' && sharedGpuContextManager.isFrozen(instanceId)) {
                sharedGpuContextManager.acquire(managedGpuInstance);
              }
            }
          });
          intersectionObs.observe(containerRef.value);
        }
      }

      if (containerRef.value && containerRef.value.clientWidth > 0) {
        initialSized = true;
      }
      fitView();
      renderScene();
      emit('ready', engine);
    });

    watch(
      () =>
        [
          props.document,
          props.theme,
          props.zoneDimension,
          props.readonly,
          props.selection,
          props.highlightedIds,
          props.dimmedIds,
        ] as const,
      ([doc, th, zd, ro, sel]) => {
        invalidateC2dCache();
        bridge?.syncProps({
          document: doc,
          theme: th,
          zoneDimension: zd,
          readonly: ro,
          selection: sel,
        });
        requestRender();
      }
    );

    watch(
      () => props.locale,
      nextLocale => {
        if (!props.i18n && nextLocale) {
          invalidateC2dCache();
          internalI18n.setLocale(nextLocale);
          requestRender();
        }
      }
    );

    watch(
      () => props.renderer,
      nextPref => {
        initOrSwitchBackend(nextPref, 'prop-change');
      }
    );

    onBeforeUnmount(() => {
      cancelAnimationFrame(rafId);
      if (c2dInteractTimer) window.clearTimeout(c2dInteractTimer);
      resizeObs?.disconnect();
      intersectionObs?.disconnect();
      sharedGpuContextManager.release(instanceId);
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
      i18nUnsub?.dispose();
      glRenderer?.dispose();
      glRenderer = null;
      bridge?.dispose();
      engineRef.value?.dispose();
    });

    const capturePreDragSnapshot = (
      basePositions: Record<string, [number, number]>,
      snap: ReturnType<typeof buildPickSnapshot>
    ) => {
      preDragPositions = {};
      for (const [k, v] of Object.entries(basePositions)) {
        preDragPositions[k] = [v[0], v[1]];
      }
      preDragGroupFrames = [
        ...snap.vis.groupFragments.map(f => ({ groupId: f.groupId, frame: { ...f.frame } })),
        ...snap.nodes
          .filter(n => n.isCollapsedGroup)
          .map(n => ({ groupId: n.id, frame: { ...n.bounds } })),
      ];
    };

    const cancelActiveDrag = () => {
      dragMode = 'none';
      draggingIds = [];
      draggingGroupIds = [];
      preDragPositions = {};
      preDragGroupFrames = [];
      draggingBend = null;
      draggingOrtho = null;
      brushRect = null;
      dropTargetGroupId = null;
      detachFromGroup = false;
      activeSnapGuides = [];
      requestRender();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.value;
      if (!engine) return;

      // Undo / Redo 快捷键
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (engine.isReadonly()) return;
        e.preventDefault();
        if (e.shiftKey) engine.history.redo();
        else engine.history.undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (engine.isReadonly()) return;
        e.preventDefault();
        engine.history.redo();
        return;
      }

      // Esc 取消拖拽或清空选中
      if (e.key === 'Escape') {
        e.preventDefault();
        if (dragMode !== 'none') {
          cancelActiveDrag();
          announceA11y(getI18n().t('a11y.dragCancelled'));
        } else {
          engine.selection.clear();
        }
        return;
      }

      // Tab / Shift+Tab 键盘遍历可见节点与分组（a11y）
      if (e.key === 'Tab') {
        const doc = engine.serialize();
        const vis = engine.getVisibleProjection();
        const focusable: ElementId[] = [
          ...doc.graph.nodes.filter(n => vis.visibleNodes.has(n.id)).map(n => n.id),
          ...doc.groups.map(g => g.id),
        ];
        if (focusable.length === 0) return;
        e.preventDefault();
        const curId = selectionMirror.value[0];
        const idx = curId ? focusable.indexOf(curId) : -1;
        const nextIdx = e.shiftKey
          ? (idx <= 0 ? focusable.length - 1 : idx - 1)
          : (idx + 1) % focusable.length;
        const nextId = focusable[nextIdx]!;
        engine.selection.set([nextId]);
        return;
      }

      // Enter / Space 折叠或展开选中的分组
      if (e.key === 'Enter' || e.key === ' ') {
        const firstSel = selectionMirror.value[0];
        if (firstSel && engine.state.getGroup(firstSel)) {
          e.preventDefault();
          const cur = engine.groups.getPhase(firstSel);
          engine.execute('group.toggle', {
            groupId: firstSel,
            state: cur.phase === 'collapsed' ? 'expanded' : 'collapsed',
          });
        }
        return;
      }

      // 方向键微调选中节点（Shift 4 倍步进）
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (engine.isReadonly()) return;
        const nodeIds = selectionMirror.value.filter(id => engine.state.getNode(id) !== undefined);
        if (nodeIds.length === 0) return;
        e.preventDefault();
        const step = e.shiftKey ? 40 : 10;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        engine.execute('node.move', { ids: nodeIds, delta: { x: dx, y: dy }, snap: false }, { allowMerge: true });
        announceA11y(getI18n().t('a11y.nodesMoved', { count: nodeIds.length, dx, dy }));
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      const engine = engineRef.value;
      const canvas = canvasRef.value;
      if (!engine || !canvas) return;
      containerRef.value?.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);

      const rect = canvas.getBoundingClientRect();
      downScreen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      downWorld = toWorld(e.clientX, e.clientY);
      curDragWorld = downWorld;
      dragDelta = { x: 0, y: 0 };
      dropTargetGroupId = null;
      detachFromGroup = false;

      const doc = engine.serialize();
      const { baseResolved, positions } = computeEffectivePositions(doc, false);
      const snap = buildPickSnapshot(doc, positions, false);
      const hit = runTimedHitTest(downWorld, snap);

      if (hit.kind === 'group-toggle' && hit.id) {
        engine.execute('group.toggle', { groupId: hit.id, state: 'collapsed' });
        return;
      }

      if (hit.kind === 'overlay-handle' && hit.id && !engine.isReadonly()) {
        const meta = snap.edgeMeta.get(hit.id);
        if (meta?.ortho) {
          const curOffset = doc.views[doc.activeView]?.edgeRoutes?.[hit.id]?.orthoOffset ?? 0;
          dragMode = 'ortho';
          draggingOrtho = {
            edgeId: hit.id,
            axis: meta.ortho.trunkAxis,
            baseCoord: meta.ortho.baseTrunkCoord,
            previewOffset: curOffset,
          };
          return;
        }
      }

      if (hit.kind === 'edge-bend' && hit.id && !engine.isReadonly()) {
        const ov = doc.views[doc.activeView]?.edgeRoutes?.[hit.id];
        const idx = hit.index ?? 0;
        const smooth = ov?.bends?.[idx]?.smooth ?? true;
        dragMode = 'bend';
        draggingBend = { edgeId: hit.id, index: idx, previewWorld: downWorld, smooth };
        return;
      }

      if (hit.kind === 'node' && hit.id) {
        const curSel = selectionMirror.value;
        const nextSel = e.shiftKey
          ? curSel.includes(hit.id)
            ? curSel
            : [...curSel, hit.id]
          : curSel.includes(hit.id)
            ? curSel
            : [hit.id];
        engine.selection.set(nextSel);
        if (!engine.isReadonly()) {
          capturePreDragSnapshot(baseResolved, snap);
          const nodeSet = new Set<ElementId>();
          for (const id of nextSel) {
            if (engine.state.getNode(id)) nodeSet.add(id);
            else if (engine.state.getGroup(id)) {
              for (const subId of collectGroupDescendantNodes(engine, id)) nodeSet.add(subId);
            }
          }
          dragMode = 'node';
          draggingIds = Array.from(nodeSet);
        }
        return;
      }

      if ((hit.kind === 'group' || hit.kind === 'group-header') && hit.id) {
        const curSel = selectionMirror.value;
        const nextSel = e.shiftKey
          ? curSel.includes(hit.id)
            ? curSel
            : [...curSel, hit.id]
          : [hit.id];
        engine.selection.set(nextSel);
        if (!engine.isReadonly()) {
          capturePreDragSnapshot(baseResolved, snap);
          const groupIds = nextSel.filter(id => engine.state.getGroup(id) !== undefined);
          const memberSet = new Set<ElementId>();
          for (const gid of groupIds) {
            for (const nid of collectGroupDescendantNodes(engine, gid)) memberSet.add(nid);
          }
          for (const id of nextSel) {
            if (engine.state.getNode(id)) memberSet.add(id);
          }
          dragMode = 'group';
          draggingGroupIds = groupIds;
          draggingIds = Array.from(memberSet);
        }
        return;
      }

      if ((hit.kind === 'edge' || hit.kind === 'edge-label') && hit.id && !hit.id.startsWith('agg:')) {
        engine.selection.set([hit.id]);
        return;
      }

      if (e.shiftKey) {
        dragMode = 'brush';
        brushRect = { x: downWorld.x, y: downWorld.y, width: 0, height: 0 };
      } else {
        engine.selection.clear();
        dragMode = 'pan';
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const engine = engineRef.value;
      const canvas = canvasRef.value;
      if (!engine || !canvas) return;

      const rect = canvas.getBoundingClientRect();
      const curScreen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const curWorld = toWorld(e.clientX, e.clientY);
      curDragWorld = curWorld;

      if (dragMode === 'pan') {
        markCameraInteracting();
        cam.tx += curScreen.x - downScreen.x;
        cam.ty += curScreen.y - downScreen.y;
        downScreen = curScreen;
        engine.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom });
        requestRender();
        return;
      }

      if ((dragMode === 'node' || dragMode === 'group') && draggingIds.length > 0) {
        const rawDelta = { x: curWorld.x - downWorld.x, y: curWorld.y - downWorld.y };
        const doc = engine.serialize();
        const primaryId = draggingIds[0]!;
        const p0 = preDragPositions[primaryId] ?? [0, 0];
        const primaryRec = engine.state.getNode(primaryId);
        const primarySz = primaryRec ? getNodeSize(engine, primaryRec.type) : { width: 164, height: 64 };
        const movingRect: Rect = {
          x: p0[0] + rawDelta.x - primarySz.width * 0.5,
          y: p0[1] + rawDelta.y - primarySz.height * 0.5,
          width: primarySz.width,
          height: primarySz.height,
        };
        const draggingSet = new Set(draggingIds);
        const staticRects: Rect[] = [];
        for (const n of doc.graph.nodes) {
          if (draggingSet.has(n.id)) continue;
          const sp = preDragPositions[n.id];
          if (sp) {
            const sz = getNodeSize(engine, n.type);
            staticRects.push({
              x: sp[0] - sz.width * 0.5,
              y: sp[1] - sz.height * 0.5,
              width: sz.width,
              height: sz.height,
            });
          }
        }

        const snapped = solveSnap(movingRect, staticRects, {
          tolerance: 6 / cam.zoom,
          snapToGrid: doc.views[doc.activeView]?.settings.snapToGrid ?? false,
          gridSize: doc.views[doc.activeView]?.settings.gridSize ?? 10,
        });
        dragDelta = { x: rawDelta.x + snapped.delta.x, y: rawDelta.y + snapped.delta.y };
        activeSnapGuides = snapped.guides;

        const primaryLiveCenter: Point = { x: p0[0] + dragDelta.x, y: p0[1] + dragDelta.y };

        if (dragMode === 'node') {
          const candidates = preDragGroupFrames
            .filter(gf => {
              if (!pointInsideRect(curWorld, gf.frame, 0) && !pointInsideRect(primaryLiveCenter, gf.frame, 0)) {
                return false;
              }
              const allAlreadyInThisGroup = draggingIds.every(
                id => engine.state.getNode(id)?.groupId === gf.groupId
              );
              if (allAlreadyInThisGroup) return false;
              return planDropIntoGroup(draggingIds, gf.groupId, { x: 0, y: 0 }, engine.state) !== null;
            })
            .sort((a, b) => a.frame.width * a.frame.height - b.frame.width * b.frame.height);

          dropTargetGroupId = candidates[0]?.groupId ?? null;

          if (!dropTargetGroupId) {
            const groupedNodes = draggingIds.filter(id => {
              const gid = engine.state.getNode(id)?.groupId;
              return gid !== null && gid !== undefined;
            });
            if (groupedNodes.length > 0) {
              if (e.altKey) {
                detachFromGroup = true;
              } else {
                detachFromGroup = groupedNodes.every(id => {
                  const gid = engine.state.getNode(id)?.groupId;
                  if (!gid) return false;
                  const startPos = preDragPositions[id] ?? [0, 0];
                  const livePt = { x: startPos[0] + dragDelta.x, y: startPos[1] + dragDelta.y };
                  const ownFrames = preDragGroupFrames.filter(gf => gf.groupId === gid);
                  return ownFrames.every(gf => !pointInsideRect(livePt, gf.frame, DETACH_MARGIN));
                });
              }
            } else {
              detachFromGroup = false;
            }
          } else {
            detachFromGroup = false;
          }
        } else {
          const leadGroupId = draggingGroupIds[0];
          if (leadGroupId) {
            const leadGroup = engine.state.getGroup(leadGroupId);
            const candidates = preDragGroupFrames
              .filter(gf => {
                if (draggingGroupIds.includes(gf.groupId)) return false;
                if (gf.groupId === leadGroup?.parentId) return false;
                if (!pointInsideRect(curWorld, gf.frame, 0)) return false;
                return planDropIntoGroup(draggingGroupIds, gf.groupId, { x: 0, y: 0 }, engine.state) !== null;
              })
              .sort((a, b) => a.frame.width * a.frame.height - b.frame.width * b.frame.height);

            dropTargetGroupId = candidates[0]?.groupId ?? null;

            if (!dropTargetGroupId && leadGroup?.parentId) {
              const parentFrames = preDragGroupFrames.filter(gf => gf.groupId === leadGroup.parentId);
              detachFromGroup =
                e.altKey || parentFrames.every(gf => !pointInsideRect(curWorld, gf.frame, DETACH_MARGIN));
            } else {
              detachFromGroup = false;
            }
          }
        }

        requestRender();
        return;
      }

      if (dragMode === 'ortho' && draggingOrtho) {
        const nextCoord = draggingOrtho.axis === 'x' ? curWorld.x : curWorld.y;
        draggingOrtho = {
          ...draggingOrtho,
          previewOffset: nextCoord - draggingOrtho.baseCoord,
        };
        requestRender();
        return;
      }

      if (dragMode === 'bend' && draggingBend) {
        draggingBend = { ...draggingBend, previewWorld: curWorld };
        requestRender();
        return;
      }

      if (dragMode === 'brush') {
        const x = Math.min(downWorld.x, curWorld.x);
        const y = Math.min(downWorld.y, curWorld.y);
        const w = Math.abs(curWorld.x - downWorld.x);
        const hRect = Math.abs(curWorld.y - downWorld.y);
        brushRect = { x, y, width: w, height: hRect };
        const doc = engine.serialize();
        const { positions } = computeEffectivePositions(doc, false);
        const hits: ElementId[] = [];
        for (const n of doc.graph.nodes) {
          const p = positions[n.id];
          if (!p) continue;
          if (p[0] >= x && p[0] <= x + w && p[1] >= y && p[1] <= y + hRect) hits.push(n.id);
        }
        engine.selection.set(hits);
        requestRender();
        return;
      }

      const doc = engine.serialize();
      const { positions } = computeEffectivePositions(doc, false);
      const hit = runTimedHitTest(curWorld, buildPickSnapshot(doc, positions, false));
      hoverTarget.value = hit.kind === 'canvas' ? null : hit;
      hoverScreen.value = curScreen;
      requestRender();
    };

    const onPointerUp = () => {
      const engine = engineRef.value;
      if (!engine) return;

      if ((dragMode === 'node' || dragMode === 'group') && draggingIds.length > 0) {
        const moved = Math.hypot(dragDelta.x, dragDelta.y) > 0.5;
        const ids = [...draggingIds];
        const grpIds = [...draggingGroupIds];
        const delta = { ...dragDelta };
        const targetGrp = dropTargetGroupId;
        const shouldDetach = detachFromGroup;
        const mode = dragMode;

        if (moved || targetGrp || shouldDetach) {
          engine.transaction(
            targetGrp ? 'drop-into-group' : shouldDetach ? 'detach-from-group' : `${mode}.move`,
            apply => {
              const viewKey = engine.state.activeView;
              for (const id of ids) {
                const start = preDragPositions[id] ?? engine.state.getView(viewKey)?.positions[id];
                apply({
                  op: 'position.set',
                  view: viewKey,
                  id,
                  value: [(start?.[0] ?? 0) + delta.x, (start?.[1] ?? 0) + delta.y],
                });
              }

              if (mode === 'node') {
                if (targetGrp) {
                  for (const id of ids) {
                    apply({ op: 'node.update', id, patch: { groupId: targetGrp } });
                  }
                } else if (shouldDetach) {
                  for (const id of ids) {
                    const curGid = engine.state.getNode(id)?.groupId;
                    if (curGid) {
                      const fallbackParent = engine.state.getGroup(curGid)?.parentId ?? null;
                      apply({ op: 'node.update', id, patch: { groupId: fallbackParent } });
                    }
                  }
                }
              } else if (mode === 'group') {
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
            }
          );
        }
      } else if (dragMode === 'ortho' && draggingOrtho) {
        const curOv = engine.state.getView(engine.state.activeView)?.edgeRoutes?.[draggingOrtho.edgeId];
        engine.execute('edge.setRoute', {
          edgeId: draggingOrtho.edgeId,
          route: {
            mode: 'orthogonal',
            orthoOffset: Math.round(draggingOrtho.previewOffset * 10) / 10,
            cornerRadius: curOv?.cornerRadius ?? 6,
          },
        });
      } else if (dragMode === 'bend' && draggingBend) {
        const doc = engine.serialize();
        const edge = doc.graph.edges.find(ed => ed.id === draggingBend!.edgeId);
        const { positions } = computeEffectivePositions(doc, false);
        if (edge && positions[edge.source] && positions[edge.target]) {
          const sp = positions[edge.source]!;
          const tp = positions[edge.target]!;
          const rel = worldToBendRelative(
            { x: sp[0], y: sp[1] },
            { x: tp[0], y: tp[1] },
            draggingBend.previewWorld
          );
          const existingBends = doc.views[doc.activeView]?.edgeRoutes?.[edge.id]?.bends ?? [];
          const nextBends: BendPoint[] =
            existingBends.length > 0
              ? existingBends.map((b, i) =>
                  i === draggingBend!.index ? { t: rel.t, n: rel.n, smooth: b.smooth } : { ...b }
                )
              : [{ t: rel.t, n: rel.n, smooth: draggingBend.smooth }];
          engine.execute('edge.setRoute', {
            edgeId: edge.id,
            route: { mode: 'manual-bends', bends: nextBends },
          });
        }
      }

      cancelActiveDrag();
    };

    const onDblClick = (e: MouseEvent) => {
      const engine = engineRef.value;
      if (!engine) return;
      const wPt = toWorld(e.clientX, e.clientY);
      const doc = engine.serialize();
      const { positions } = computeEffectivePositions(doc, false);
      const snap = buildPickSnapshot(doc, positions, false);
      const hit = runTimedHitTest(wPt, snap);

      if ((hit.kind === 'group' || hit.kind === 'group-header') && hit.id) {
        const cur = engine.groups.getPhase(hit.id);
        engine.execute('group.toggle', {
          groupId: hit.id,
          state: cur.phase === 'collapsed' ? 'expanded' : 'collapsed',
        });
        return;
      }

      if (engine.isReadonly()) return;

      if (hit.kind === 'edge-bend' && hit.id) {
        const ov = doc.views[doc.activeView]?.edgeRoutes?.[hit.id];
        if (ov?.bends) {
          const idx = hit.index ?? 0;
          const remaining = ov.bends.filter((_, i) => i !== idx);
          engine.execute('edge.setRoute', {
            edgeId: hit.id,
            route: remaining.length > 0 ? { mode: 'manual-bends', bends: remaining } : null,
          });
        }
        return;
      }

      if ((hit.kind === 'edge' || hit.kind === 'edge-label') && hit.id && !hit.id.startsWith('agg:')) {
        const edge = doc.graph.edges.find(ed => ed.id === hit.id);
        if (edge && positions[edge.source] && positions[edge.target]) {
          const sp = positions[edge.source]!;
          const tp = positions[edge.target]!;
          const rel = worldToBendRelative({ x: sp[0], y: sp[1] }, { x: tp[0], y: tp[1] }, wPt);
          const ov = doc.views[doc.activeView]?.edgeRoutes?.[edge.id];
          const prevBends = ov?.mode === 'manual-bends' && ov.bends ? [...ov.bends] : [];
          const smooth = e.shiftKey ? false : (prevBends[0]?.smooth ?? true);
          const nextBends = [...prevBends, { t: rel.t, n: rel.n, smooth }].sort((a, b) => a.t - b.t);
          engine.selection.set([edge.id]);
          engine.execute('edge.setRoute', {
            edgeId: edge.id,
            route: { mode: 'manual-bends', bends: nextBends },
          });
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const engine = engineRef.value;
      const canvas = canvasRef.value;
      if (!engine || !canvas) return;
      markCameraInteracting();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      const nextZoom = Math.max(0.15, Math.min(3.5, cam.zoom * factor));
      const ratio = nextZoom / cam.zoom;
      cam.tx = sx - (sx - cam.tx) * ratio;
      cam.ty = sy - (sy - cam.ty) * ratio;
      cam.zoom = nextZoom;
      zoomMirror.value = nextZoom;
      engine.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom });
      requestRender();
    };

    return () =>
      h(
        'div',
        {
          ref: containerRef,
          class: 'topo-view-root',
          role: 'region',
          tabindex: 0,
          'aria-label': getI18n().t('canvas.ariaRegionLabel'),
          'data-render-backend': activeBackendMirror.value,
          style: {
            position: 'relative',
            width: '100%',
            height: '100%',
            overflow: 'hidden',
            userSelect: 'none',
            outline: 'none',
          },
          onKeydown: onKeyDown,
        },
        [
          h('canvas', {
            ref: glCanvasRef,
            'aria-hidden': 'true',
            style: {
              position: 'absolute',
              inset: '0',
              display: activeBackendMirror.value === 'webgl2' ? 'block' : 'none',
              width: '100%',
              height: '100%',
              pointerEvents: 'none',
            },
          }),
          h('canvas', {
            ref: canvasRef,
            'aria-hidden': 'true',
            style: {
              position: 'relative',
              display: 'block',
              width: '100%',
              height: '100%',
              cursor: dragMode === 'pan' ? 'grabbing' : 'default',
            },
            onPointerdown: onPointerDown,
            onPointermove: onPointerMove,
            onPointerup: onPointerUp,
            onDblclick: onDblClick,
            onWheel,
          }),
          h(
            'div',
            {
              role: 'status',
              'aria-live': 'polite',
              'aria-atomic': 'true',
              style: {
                position: 'absolute',
                width: '1px',
                height: '1px',
                padding: '0',
                margin: '-1px',
                overflow: 'hidden',
                clip: 'rect(0, 0, 0, 0)',
                whiteSpace: 'nowrap',
                border: '0',
              },
            },
            ariaAnnouncement.value
          ),
          hoverTarget.value && slots.tooltip
            ? h(
                'div',
                {
                  style: {
                    position: 'absolute',
                    left: `${hoverScreen.value.x + 14}px`,
                    top: `${hoverScreen.value.y + 14}px`,
                    pointerEvents: 'none',
                    zIndex: 20,
                  },
                },
                slots.tooltip({ target: hoverTarget.value, anchor: hoverScreen.value })
              )
            : null,
          engineRef.value && slots.overlay
            ? h(
                'div',
                { style: { position: 'absolute', inset: '0', pointerEvents: 'none' } },
                slots.overlay({ engine: engineRef.value })
              )
            : null,
        ]
      );
  },
});

export function useTopoContext(): TopoProvidedContext {
  const ctx = inject(TOPO_CTX_KEY, null);
  if (!ctx) throw new Error('useTopo* composables must be called inside <TopoView>');
  return ctx;
}

export function useTopoEngine(): ShallowRef<TopoEngineInstance | null> {
  return useTopoContext().engine;
}

export function useTopoSelection() {
  const ctx = useTopoContext();
  return {
    ids: ctx.selection,
    set: (ids: readonly ElementId[]) => ctx.engine.value?.selection.set(ids),
  };
}

export function useTopoHistory() {
  const ctx = useTopoContext();
  return {
    canUndo: ctx.canUndo,
    canRedo: ctx.canRedo,
    undo: () => ctx.engine.value?.history.undo(),
    redo: () => ctx.engine.value?.history.redo(),
  };
}

export function useTopoViewport() {
  const ctx = useTopoContext();
  return {
    zoom: ctx.zoom,
    fitView: ctx.fitView,
  };
}

export function useTopoTheme() {
  const ctx = useTopoContext();
  return {
    current: ctx.themeId,
    apply: (t: string | ThemeDefinition) => ctx.engine.value?.theme.apply(t),
  };
}

export function useTopoBackend() {
  return useTopoContext().backend;
}
