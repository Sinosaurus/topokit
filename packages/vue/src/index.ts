import {
  createI18nProvider,
  createTopoEngine,
  TelemetryCollector,
  type BuiltinLocaleId,
  type ChangeSet,
  type CreateEngineOptions,
  type Disposable,
  type ElementId,
  type HitTarget,
  type I18nProvider,
  type Point,
  type TelemetrySnapshot,
  type ThemeDefinition,
  type TopoDocument,
  type TopoEngineInstance,
  type ViewportState,
  type VisualLensSpec,
} from '@nova-cbb/topo-core';
import type { TiledPngExportResult } from '@nova-cbb/topo-export-png';
import {
  normalizeLodThresholds,
  resolveNodeTemplateSize,
  resolveSemanticLodLevel,
  type EdgeAnchorMode,
  type LodThresholdConfig,
  type RgbaFloat,
} from '@nova-cbb/topo-scene';
import { FrameworkAdapterBridge } from '@nova-cbb/topo-adapter-kit';
import {
  defineComponent,
  h,
  markRaw,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  watch,
  type PropType,
} from 'vue';
import type { WebGL2EdgeInstance, WebGL2ShapeInstance } from './webgl2-renderer';
import { isEditableEventTarget } from './geometry-helpers';
import {
  createInteractionState,
  TOPO_CTX_KEY,
  type ActiveRenderBackend,
  type BadgeClickPayload,
  type DrawSceneOptions,
  type EdgeAnimationConfig,
  type EdgeCreatePayload,
  type ExportFullGraphPngOptions,
  type FlowAnimationState,
  type InteractionMode,
  type NodeAnimationConfig,
  type NodeClickPayload,
  type RendererPreference,
  type TopoCameraSnapshot,
  type WheelMode,
} from './types';
import { renderWorkbenchSlots } from './workbench-slots';
import { buildPickSnapshotForDoc, computeEffectivePositionsForDoc } from './scene-builder';
import { captureViewportRgbaSnapshot, exportTopologyFullGraphPng } from './export-raster';
import { renderDragDynamicOverlay } from './drag-overlay';
import { renderSceneOnContext } from './scene-renderer';
import { createPointerController } from './pointer-controller';
import { createInputHandlers } from './input-handlers';
import { createViewportController } from './viewport-controller';
import { createRenderPipeline } from './render-pipeline';
import { createX6ViewMethods } from './x6-view-methods';

export type {
  ActiveRenderBackend,
  BadgeClickPayload,
  EdgeAnimationConfig,
  EdgeAnimationDirection,
  EdgeAnimationEffect,
  ExportFullGraphPngOptions,
  FlowAnimationState,
  FlowAnimationStep,
  InteractionMode,
  NodeAnimationConfig,
  NodeAnimationEffect,
  NodeClickPayload,
  RendererPreference,
  TopoCameraSnapshot,
  TopoProvidedContext,
  ViewportEasing,
  ViewportTransitionOptions,
  WheelMode,
} from './types';

export const TopoView = defineComponent({
  name: 'TopoView',
  props: {
    document: { type: Object as PropType<TopoDocument>, required: false },
    engineOptions: { type: Object as PropType<CreateEngineOptions>, required: false },
    theme: { type: [String, Object] as PropType<string | ThemeDefinition>, default: 'dark' },
    zoneDimension: { type: null as unknown as PropType<string | null>, default: undefined },
    readonly: { type: Boolean, default: false },
    selection: { type: Array as PropType<readonly ElementId[]>, default: () => [] },
    /** 呈现镜头栈（推荐：支持多专题按 priority 正交叠加，仅管理通过本 prop 传入的镜头，不清除插件命令式注册的镜头） */
    lenses: { type: Array as PropType<readonly VisualLensSpec[]>, default: undefined },
    /** @deprecated 向后兼容快捷高亮集合，新需求推荐使用 lenses */
    highlightedIds: { type: Object as PropType<ReadonlySet<ElementId>>, default: undefined },
    /** @deprecated 向后兼容快捷置灰集合，新需求推荐使用 lenses */
    dimmedIds: { type: Object as PropType<ReadonlySet<ElementId>>, default: undefined },
    edgeAnchorMode: { type: String as PropType<EdgeAnchorMode>, default: 'edge' },
    edgeWidthScale: { type: Number, default: 1 },
    focusMode: { type: Boolean, default: false },
    flowAnimation: { type: Object as PropType<FlowAnimationState | null>, default: null },
    /** 节点独立动画映射表（支持 pulse / ripple / breathe / shake / rotate-ring） */
    nodeAnimations: {
      type: Object as PropType<Readonly<Record<ElementId, NodeAnimationConfig>> | null>,
      default: null,
    },
    /** 连线独立动画映射表（支持 dash-dot / dash / dot / comet / pulse 与正向/反向/双向对流） */
    edgeAnimations: {
      type: Object as PropType<Readonly<Record<ElementId, EdgeAnimationConfig>> | null>,
      default: null,
    },
    interactionMode: { type: String as PropType<InteractionMode>, default: 'select' },
    /** 是否启用手动创建连线（悬停/选中节点时显示四侧连接端口） */
    connectable: { type: Boolean, default: false },
    /** 手动创建连线时使用的默认边类型 */
    defaultEdgeType: { type: String, default: 'physical-link' },
    /** 手动创建连线时默认是否为有向边 */
    defaultEdgeDirected: { type: Boolean, default: true },
    wheelMode: { type: String as PropType<WheelMode>, default: 'auto' },
    renderer: { type: String as PropType<RendererPreference>, default: 'auto' },
    locale: { type: String as PropType<BuiltinLocaleId | string>, default: 'zh-CN' },
    i18n: { type: Object as PropType<I18nProvider>, default: undefined },
    telemetry: { type: Object as PropType<TelemetryCollector>, default: undefined },
    lodConfig: { type: Object as PropType<Partial<LodThresholdConfig>>, default: undefined },
    autoGroupCollapseOnZoom: { type: Boolean, default: false },
    drillDownGroupId: { type: null as unknown as PropType<ElementId | null>, default: undefined },
  },
  emits: {
    ready: (_engine: TopoEngineInstance) => true,
    'update:selection': (_ids: readonly ElementId[]) => true,
    'update:drillDownGroupId': (_groupId: ElementId | null) => true,
    'drill-down-change': (_groupId: ElementId | null) => true,
    change: (_cs: ChangeSet) => true,
    'viewport-change': (_vp: ViewportState) => true,
    'history-change': (_h: { canUndo: boolean; canRedo: boolean; label?: string }) => true,
    'backend-change': (_b: { kind: ActiveRenderBackend; reason: string }) => true,
    contextmenu: (_payload: { target: HitTarget; world: Point; screen: Point; client: Point }) => true,
    'node-click': (_payload: NodeClickPayload) => true,
    'badge-click': (_payload: BadgeClickPayload) => true,
    'edge-create': (_payload: EdgeCreatePayload) => true,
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
    const cameraMirror = shallowRef<TopoCameraSnapshot>({ x: 40, y: 40, zoom: 1 });
    const activeLensIdsMirror = shallowRef<readonly string[]>([]);
    const slotAnchorTick = shallowRef(0);
    const themeIdMirror = shallowRef('dark');
    const activeBackendMirror = shallowRef<ActiveRenderBackend>('canvas2d');
    const drillDownGroupIdRef = shallowRef<ElementId | null>(props.drillDownGroupId ?? null);

    const hoverTarget = shallowRef<HitTarget | null>(null);
    const hoverScreen = ref<Point>({ x: 0, y: 0 });
    const ariaAnnouncement = ref('');
    const spacePanning = ref(false);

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
    const getEffectiveLodConfig = (): LodThresholdConfig => normalizeLodThresholds(props.lodConfig);

    const cam = { tx: 40, ty: 40, zoom: 1 };
    const ix = createInteractionState();
    let bridge: FrameworkAdapterBridge | null = null;
    let i18nUnsub: Disposable | null = null;
    let liveMetricsUnsub: (() => void) | null = null;
    let resizeObs: ResizeObserver | null = null;
    let intersectionObs: IntersectionObserver | null = null;
    let windowResizeFallback: (() => void) | null = null;
    let initialSized = false;

    const announceA11y = (msg: string) => {
      ariaAnnouncement.value = '';
      queueMicrotask(() => {
        ariaAnnouncement.value = msg;
      });
    };

    const getNodeSize = (
      engine: TopoEngineInstance,
      nodeType: string,
      attrs?: Record<string, unknown> | null
    ): { width: number; height: number } => {
      const tpl = engine.plugins.getNodeTemplate(nodeType);
      return resolveNodeTemplateSize(tpl, undefined, attrs);
    };

    const computeEffectivePositions = (doc: TopoDocument, includeDragDelta = true) =>
      computeEffectivePositionsForDoc(engineRef.value!, doc, includeDragDelta, {
        dragMode: ix.dragMode,
        dragDelta: ix.dragDelta,
        draggingIds: ix.draggingIds,
      });

    const buildPickSnapshot = (
      doc: TopoDocument,
      positions: Record<string, [number, number]>,
      previewDetachNodes = false
    ) =>
      buildPickSnapshotForDoc(engineRef.value!, doc, positions, previewDetachNodes, {
        dragMode: ix.dragMode,
        dragDelta: ix.dragDelta,
        draggingIds: ix.draggingIds,
        draggingGroupIds: ix.draggingGroupIds,
        draggingBend: ix.draggingBend,
        draggingOrtho: ix.draggingOrtho,
        draggingEndpoint: ix.draggingEndpoint,
        resizingState: ix.resizingState,
        preDragGroupFrames: ix.preDragGroupFrames,
        selection: selectionMirror.value,
        zoom: cam.zoom,
        edgeAnchorMode: props.edgeAnchorMode,
        lodThresholds: getEffectiveLodConfig(),
        drillDownGroupId: drillDownGroupIdRef.value,
        connectable: props.connectable,
        interactionMode: props.interactionMode,
        hoverNodeId: hoverTarget.value?.kind === 'node' || hoverTarget.value?.kind === 'connect-handle' ? (hoverTarget.value.id ?? null) : null,
      });

    // eslint-disable-next-line prefer-const
    let viewportCtrl: ReturnType<typeof createViewportController>;

    const drawSceneOnContext = (
      ctx: CanvasRenderingContext2D,
      opts: DrawSceneOptions,
      glCollectors?: {
        bgShapes: WebGL2ShapeInstance[];
        edges: WebGL2EdgeInstance[];
        fgShapes: WebGL2ShapeInstance[];
        clearColor: RgbaFloat;
      }
    ): void =>
      renderSceneOnContext(
        ctx,
        opts,
        {
          engine: engineRef.value,
          getEffectiveLodConfig,
          getI18n,
          getStaticScene: viewportCtrl.getStaticScene,
          computeEffectivePositions,
          buildPickSnapshot,
          selection: selectionMirror.value,
          hoverTarget: hoverTarget.value,
          highlightedIds: props.highlightedIds,
          dimmedIds: props.dimmedIds,
          edgeWidthScale: props.edgeWidthScale,
          focusMode: props.focusMode,
          flowAnimation: props.flowAnimation,
          nodeAnimations: props.nodeAnimations,
          edgeAnimations: props.edgeAnimations,
          dragMode: ix.dragMode,
          curDragWorld: ix.curDragWorld,
          draggingIds: ix.draggingIds,
          dropTargetGroupId: ix.dropTargetGroupId,
          dropTargetZoneKey: ix.dropTargetZoneKey,
          detachFromGroup: ix.detachFromGroup,
          detachFromZone: ix.detachFromZone,
          draggingEndpoint: ix.draggingEndpoint,
          connectingState: ix.connectingState,
          resizingState: ix.resizingState,
          preDragZoneFrames: ix.preDragZoneFrames,
          brushRect: ix.brushRect,
          activeSnapGuides: ix.activeSnapGuides,
          flowPhase: renderPipeline.getFlowPhase(),
          setLastFixedHitBoxes: viewportCtrl.setLastFixedHitBoxes,
          onImageLoaded: () => {
            invalidateC2dCache();
            requestRender();
          },
        },
        glCollectors
      );

    const syncedPropLensIds = new Set<string>();
    const syncPropLenses = (eng: TopoEngineInstance, nextSpecs: readonly VisualLensSpec[] | undefined): void => {
      if (nextSpecs === undefined) return;
      const incomingIds = new Set(nextSpecs.map(s => s.id));
      const toRemove: string[] = [];
      for (const prevId of syncedPropLensIds) {
        if (!incomingIds.has(prevId)) toRemove.push(prevId);
      }
      syncedPropLensIds.clear();
      for (const id of incomingIds) syncedPropLensIds.add(id);
      eng.lenses.syncBatch(nextSpecs, toRemove);
    };

    const resolveTargetWorld = (id: ElementId): Point | null => {
      const eng = engineRef.value;
      if (!eng) return null;
      const { positions } = computeEffectivePositions(eng.getDocument(), true);
      const pos = positions[id];
      return pos ? { x: pos[0], y: pos[1] } : null;
    };

    const drawDragDynamicOverlay = (ctx: CanvasRenderingContext2D, dpr: number): void => {
      if (!engineRef.value) return;
      if (slots.popover || slots.overlay) {
        slotAnchorTick.value += 1;
      }
      renderDragDynamicOverlay(ctx, dpr, {
        engine: engineRef.value,
        cam,
        edgeAnchorMode: props.edgeAnchorMode,
        getI18n,
        getEffectiveLodConfig,
        getStaticScene: viewportCtrl.getStaticScene,
        dragDelta: ix.dragDelta,
        curDragWorld: ix.curDragWorld,
        draggingIds: ix.draggingIds,
        dragDynamicNodeSet: ix.dragDynamicNodeSet,
        dragIncidentEdgeIds: ix.dragIncidentEdgeIds,
        preDragPositions: ix.preDragPositions,
        preDragGroupFrames: ix.preDragGroupFrames,
        preDragZoneFrames: ix.preDragZoneFrames,
        dropTargetGroupId: ix.dropTargetGroupId,
        dropTargetZoneKey: ix.dropTargetZoneKey,
        detachFromGroup: ix.detachFromGroup,
        detachFromZone: ix.detachFromZone,
        activeSnapGuides: ix.activeSnapGuides,
      });
    };

    const renderPipeline = createRenderPipeline({
      ix,
      engineRef,
      containerRef,
      glCanvasRef,
      canvasRef,
      activeBackendMirror,
      cam,
      initialRendererPref: props.renderer,
      getFlowAnimation: () => props.flowAnimation,
      getNodeAnimations: () => props.nodeAnimations,
      getEdgeAnimations: () => props.edgeAnimations,
      getTelemetry,
      drawSceneOnContext,
      drawDragDynamicOverlay,
      emitBackendChange: payload => emit('backend-change', payload),
    });

    viewportCtrl = createViewportController({
      ix,
      engineRef,
      containerRef,
      canvasRef,
      selectionMirror,
      zoomMirror,
      cam,
      getEffectiveLodConfig,
      getEdgeAnchorMode: () => props.edgeAnchorMode,
      getAutoGroupCollapseOnZoom: () => props.autoGroupCollapseOnZoom,
      getDrillDownGroupId: () => drillDownGroupIdRef.value,
      getTelemetry,
      computeEffectivePositions,
      buildPickSnapshot,
      invalidateC2dCache: renderPipeline.invalidateC2dCache,
      invalidateFlowCache: renderPipeline.invalidateFlowCache,
      requestRender: renderPipeline.requestRender,
    });

    const {
      nodeSpatialIndex,
      invalidateStaticCache,
      commitViewportZoom,
      zoomToCenter,
      fitView,
      focusNode,
      setCamera,
      getStaticScene,
      getSceneMetrics,
      runSpatialHitTest,
      toWorld,
    } = viewportCtrl;
    const {
      invalidateC2dCache,
      requestRender,
      markCameraInteracting: markPipelineCameraInteracting,
      initOrSwitchBackend,
      setElementVisible,
      ensureFlowLoop,
      renderScene,
    } = renderPipeline;
    const markCameraInteracting = () => {
      viewportCtrl.cancelCameraTransition();
      markPipelineCameraInteracting();
    };

    const worldToScreen = (pt: Point): Point => ({
      x: pt.x * cam.zoom + cam.tx,
      y: pt.y * cam.zoom + cam.ty,
    });
    const screenToWorld = (pt: Point): Point => {
      const z = Math.max(cam.zoom, 1e-4);
      return { x: (pt.x - cam.tx) / z, y: (pt.y - cam.ty) / z };
    };

    provide(TOPO_CTX_KEY, {
      engine: engineRef,
      selection: selectionMirror,
      canUndo: canUndoMirror,
      canRedo: canRedoMirror,
      zoom: zoomMirror,
      camera: cameraMirror,
      hoverTarget,
      activeLensIds: activeLensIdsMirror,
      drillDownGroupId: drillDownGroupIdRef,
      themeId: themeIdMirror,
      backend: activeBackendMirror,
      worldToScreen,
      screenToWorld,
      fitView,
    });

    const getRasterExportDeps = () => ({
      getEngine: () => engineRef.value,
      getContainer: () => containerRef.value,
      getCamera: () => cam,
      getI18n,
      getTelemetry,
      computeEffectivePositions,
      buildPickSnapshot,
      drawSceneOnContext,
    });
    const captureRgbaSnapshot = () => captureViewportRgbaSnapshot(getRasterExportDeps());
    const exportFullGraphPng = (opts?: ExportFullGraphPngOptions): Promise<TiledPngExportResult | null> =>
      exportTopologyFullGraphPng(getRasterExportDeps(), opts);

    const getTelemetrySnapshot = (): TelemetrySnapshot => getTelemetry().snapshot();
    const setRenderer = (pref: RendererPreference) => initOrSwitchBackend(pref, 'user-switch');

    const openContextMenuAt = (clientX: number, clientY: number) => {
      const engine = engineRef.value;
      const canvas = canvasRef.value;
      if (!engine || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      const screen = { x: clientX - rect.left, y: clientY - rect.top };
      const world = toWorld(clientX, clientY);
      const { snap } = getStaticScene(engine);
      const hit = runSpatialHitTest(world, snap);

      if (
        hit.id &&
        !hit.id.startsWith('agg:') &&
        (hit.kind === 'node' ||
          hit.kind === 'edge' ||
          hit.kind === 'edge-label' ||
          hit.kind === 'group' ||
          hit.kind === 'group-header')
      ) {
        if (!selectionMirror.value.includes(hit.id)) {
          engine.selection.set([hit.id]);
        }
      }

      emit('contextmenu', {
        target: hit,
        world,
        screen,
        client: { x: clientX, y: clientY },
      });
    };

    const setDrillDownGroup = (nextId: ElementId | null, emitEvents = true) => {
      const engine = engineRef.value;
      const resolvedId = nextId && engine?.state.getGroup(nextId) ? nextId : null;
      if (resolvedId && engine && engine.groups.getPhase(resolvedId).phase === 'collapsed') {
        engine.execute('group.toggle', { groupId: resolvedId, state: 'expanded' });
      }
      if (drillDownGroupIdRef.value === resolvedId) return;
      drillDownGroupIdRef.value = resolvedId;
      hoverTarget.value = null;
      invalidateStaticCache();
      invalidateC2dCache();
      fitView();
      requestRender();
      if (emitEvents) {
        emit('update:drillDownGroupId', resolvedId);
        emit('drill-down-change', resolvedId);
      }
    };

    const x6ViewMethods = createX6ViewMethods({
      engineRef,
      containerRef,
      canvasRef,
      cam,
      setCamera,
      zoomToCenter,
      fitView,
      focusNode,
      worldToScreen,
      screenToWorld,
      getStaticScene,
      nodeSpatialIndex,
    });

    expose({
      ...x6ViewMethods,
      get engine() {
        return engineRef.value;
      },
      get telemetry() {
        return getTelemetry();
      },
      get activeBackend() {
        return activeBackendMirror.value;
      },
      get drillDownGroupId() {
        return drillDownGroupIdRef.value;
      },
      drillDownGroup: (groupId: ElementId | null) => setDrillDownGroup(groupId),
      exitDrillDown: () => setDrillDownGroup(null),
      fitView,
      focusNode,
      setCamera,
      zoomToCenter,
      setRenderer,
      openContextMenuAt,
      getSceneMetrics,
      getTelemetrySnapshot,
      captureRgbaSnapshot,
      exportFullGraphPng,
    });

    const emitSelection = (ids: readonly ElementId[]) => emit('update:selection', ids);
    const emitViewportChange = () => {
      cameraMirror.value = { x: cam.tx, y: cam.ty, zoom: cam.zoom };
      emit('viewport-change', { x: cam.tx, y: cam.ty, zoom: cam.zoom, lodLevel: viewportCtrl.getLastSemanticLod() });
    };

    const { cancelActiveDrag, onPointerDown, onPointerMove, onPointerUp } = createPointerController({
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
      getEdgeAnchorMode: () => props.edgeAnchorMode,
      getInteractionMode: () => props.interactionMode,
      getI18n,
      getStaticScene,
      computeEffectivePositions,
      buildPickSnapshot,
      runSpatialHitTest,
      toWorld,
      invalidateStaticCache,
      invalidateC2dCache,
      markCameraInteracting,
      requestRender,
      announceA11y,
      emitSelection,
      emitViewportChange,
      emitNodeClick: payload => emit('node-click', payload),
      emitBadgeClick: payload => emit('badge-click', payload),
      getDefaultEdgeType: () => props.defaultEdgeType,
      getDefaultEdgeDirected: () => props.defaultEdgeDirected,
      emitEdgeCreate: payload => emit('edge-create', payload),
    });

    const { onKeyDown, onDblClick, onWheel, onContextmenu, computeCursor } = createInputHandlers({
      ix,
      engineRef,
      canvasRef,
      selectionMirror,
      hoverTarget,
      spacePanning,
      cam,
      getInteractionMode: () => props.interactionMode,
      getWheelMode: () => props.wheelMode,
      getI18n,
      getDrillDownGroupId: () => drillDownGroupIdRef.value,
      onDrillDownGroup: nextId => setDrillDownGroup(nextId),
      getStaticScene,
      runSpatialHitTest,
      toWorld,
      cancelActiveDrag,
      commitViewportZoom,
      zoomToCenter,
      fitView,
      openContextMenuAt,
      markCameraInteracting,
      requestRender,
      announceA11y,
      emitSelection,
      emitViewportChange,
    });

    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') {
        if (isEditableEventTarget(e.target)) return;
        const el = e.target as HTMLElement | null;
        if (el && (el.tagName === 'BUTTON' || el.tagName === 'A')) return;
        if (!e.repeat) spacePanning.value = true;
        e.preventDefault();
      }
    };

    const onWindowKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') spacePanning.value = false;
    };

    const onWindowBlur = () => {
      spacePanning.value = false;
      if (ix.dragMode !== 'none' || ix.readonlyPanCandidate) cancelActiveDrag();
    };

    onMounted(() => {
      window.addEventListener('keydown', onWindowKeyDown);
      window.addEventListener('keyup', onWindowKeyUp);
      window.addEventListener('blur', onWindowBlur);
      const engine = markRaw(
        createTopoEngine({
          ...props.engineOptions,
          theme: props.theme,
          readonly: props.readonly,
        })
      );
      engineRef.value = engine;

      engine.events.on('change', cs => {
        invalidateStaticCache();
        invalidateC2dCache();
        if (slots.popover || slots.overlay) slotAnchorTick.value += 1;
        ensureFlowLoop();
        emit('change', cs);
        requestRender();
      });
      engine.events.on('history:change', hState => {
        canUndoMirror.value = hState.canUndo;
        canRedoMirror.value = hState.canRedo;
        emit('history-change', hState);
      });
      engine.events.on('selection:change', ({ ids }) => {
        invalidateStaticCache();
        invalidateC2dCache();
        selectionMirror.value = ids;
        const i18n = getI18n();
        if (ids.length === 0) {
          announceA11y(i18n.t('a11y.selectionEmpty'));
        } else {
          const labels = ids
            .slice(0, 3)
            .map(
              id =>
                engine.state.getNode(id)?.label ??
                engine.state.getGroup(id)?.label ??
                engine.state.getEdge(id)?.label ??
                id
            )
            .join(', ');
          announceA11y(i18n.t('a11y.selectionSummary', { count: ids.length, labels }));
        }
        requestRender();
      });
      engine.events.on('theme:change', ({ themeId }) => {
        invalidateStaticCache();
        invalidateC2dCache();
        themeIdMirror.value = themeId;
        requestRender();
      });
      engine.events.on('group:phase', ({ groupId, phase }) => {
        invalidateStaticCache();
        invalidateC2dCache();
        const label = engine.state.getGroup(groupId)?.label ?? groupId;
        if (phase === 'expanded') announceA11y(getI18n().t('a11y.groupExpanded', { label }));
        else if (phase === 'collapsed') announceA11y(getI18n().t('a11y.groupCollapsed', { label }));
        requestRender();
      });
      engine.events.on('viewport:change', vp => {
        cameraMirror.value = { x: vp.x, y: vp.y, zoom: vp.zoom };
        emit('viewport-change', vp);
      });
      engine.events.on('lens:change', ({ activeIds }) => {
        activeLensIdsMirror.value = activeIds;
        invalidateStaticCache();
        invalidateC2dCache();
        ensureFlowLoop();
        requestRender();
      });
      engine.events.on('zone:dimension-change', () => {
        invalidateStaticCache();
        invalidateC2dCache();
        fitView();
        requestRender();
      });

      i18nUnsub = getI18n().onChange(() => {
        invalidateC2dCache();
        requestRender();
      });
      liveMetricsUnsub = engine.liveMetrics.subscribe(() => {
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
      if (props.lenses !== undefined) {
        syncPropLenses(engine, props.lenses);
      }

      initOrSwitchBackend(props.renderer, 'init');

      if (containerRef.value) {
        if (typeof ResizeObserver !== 'undefined') {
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
        } else {
          windowResizeFallback = () => {
            invalidateC2dCache();
            requestRender();
          };
          window.addEventListener('resize', windowResizeFallback, { passive: true });
        }

        if (typeof IntersectionObserver !== 'undefined') {
          intersectionObs = new IntersectionObserver(entries => {
            setElementVisible(entries.some(entry => entry.isIntersecting));
          });
          intersectionObs.observe(containerRef.value);
        }
      }

      if (containerRef.value && containerRef.value.clientWidth > 0) initialSized = true;
      fitView();
      ensureFlowLoop();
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
          props.edgeAnchorMode,
          props.edgeWidthScale,
          props.focusMode,
          props.flowAnimation,
          props.nodeAnimations,
          props.edgeAnimations,
        ] as const,
      ([doc, th, zd, ro, sel]) => {
        invalidateStaticCache();
        invalidateC2dCache();
        bridge?.syncProps({ document: doc, theme: th, zoneDimension: zd, readonly: ro, selection: sel });
        ensureFlowLoop();
        requestRender();
      },
      { deep: true }
    );

    watch(
      () => props.lenses,
      nextLenses => {
        const eng = engineRef.value;
        if (!eng || nextLenses === undefined) return;
        syncPropLenses(eng, nextLenses);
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
      nextPref => initOrSwitchBackend(nextPref, 'prop-change')
    );

    watch(
      () => props.drillDownGroupId,
      nextId => {
        if (nextId !== undefined && nextId !== drillDownGroupIdRef.value) {
          setDrillDownGroup(nextId ?? null, false);
        }
      }
    );

    watch(
      () => [props.lodConfig, props.autoGroupCollapseOnZoom] as const,
      () => {
        invalidateStaticCache();
        invalidateC2dCache();
        const nextLod = resolveSemanticLodLevel(cam.zoom, getEffectiveLodConfig());
        viewportCtrl.setLastSemanticLod(nextLod);
        engineRef.value?.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom, lodLevel: nextLod });
        viewportCtrl.syncAutoGroupCollapseIfNeeded(cam.zoom);
        requestRender();
      },
      { deep: true }
    );

    onBeforeUnmount(() => {
      window.removeEventListener('keydown', onWindowKeyDown);
      window.removeEventListener('keyup', onWindowKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      resizeObs?.disconnect();
      if (windowResizeFallback) {
        window.removeEventListener('resize', windowResizeFallback);
        windowResizeFallback = null;
      }
      intersectionObs?.disconnect();
      viewportCtrl.dispose();
      renderPipeline.dispose();
      i18nUnsub?.dispose();
      liveMetricsUnsub?.();
      liveMetricsUnsub = null;
      bridge?.dispose();
      engineRef.value?.dispose();
    });

    return () => {
      if (slots.popover || slots.overlay) {
        void cameraMirror.value;
        void slotAnchorTick.value;
      }
      return h(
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
              cursor: computeCursor(),
            },
            onPointerdown: onPointerDown,
            onPointermove: onPointerMove,
            onPointerup: onPointerUp,
            onPointercancel: cancelActiveDrag,
            onLostpointercapture: () => {
              if (ix.dragMode !== 'none' || ix.readonlyPanCandidate) cancelActiveDrag();
            },
            onDblclick: onDblClick,
            onContextmenu: onContextmenu,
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
                clipPath: 'inset(50%)',
                whiteSpace: 'nowrap',
                border: '0',
              },
            },
            ariaAnnouncement.value
          ),
          ...renderWorkbenchSlots({
            slots,
            engine: engineRef.value,
            i18n: getI18n(),
            selection: selectionMirror.value,
            hoverTarget: hoverTarget.value,
            hoverScreen: hoverScreen.value,
            drillDownGroupId: drillDownGroupIdRef.value,
            setDrillDownGroup,
            resolveTargetWorld,
            worldToScreen,
            screenToWorld,
          }),
        ]
      );
    };
  },
});

export type { TopoX6ViewMethods, X6ZoomOptions, X6ZoomToFitOptions } from './x6-view-methods';
export {
  useTopoBackend,
  useTopoContext,
  useTopoEngine,
  useTopoHistory,
  useTopoLenses,
  useTopoSelection,
  useTopoTheme,
  useTopoViewport,
} from './composables';

export {
  DEFAULT_LOD_THRESHOLDS,
  normalizeLodThresholds,
  resolveSemanticLodLevel,
  type LodThresholdConfig,
  type SemanticLodLevel,
} from '@nova-cbb/topo-scene';
