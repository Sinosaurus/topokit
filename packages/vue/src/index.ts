import {
  createI18nProvider,
  createTopoEngine,
  TelemetryCollector,
  type Disposable,
  type ElementId,
  type HitTarget,
  type I18nProvider,
  type PluginCanvasToolHost,
  type Point,
  type TelemetrySnapshot,
  type TopoDocument,
  type TopoEngineInstance,
} from '@kaiyang/core';
import type { TiledPngExportResult } from '@kaiyang/export-png';
import {
  normalizeLodThresholds,
  resolveNodeTemplateSize,
  type LodThresholdConfig,
  type RgbaFloat,
} from '@kaiyang/scene';
import { FrameworkAdapterBridge } from '@kaiyang/adapter-kit';
import { defineComponent, markRaw, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue';
import type { WebGL2EdgeInstance, WebGL2ShapeInstance } from '@kaiyang/canvas';
import { isEditableEventTarget } from '@kaiyang/canvas';
import {
  createInteractionState,
  TOPO_CTX_KEY,
  type ActiveRenderBackend,
  type DrawSceneOptions,
  type ExportFullGraphPngOptions,
  type RendererPreference,
  type TopoCameraSnapshot,
} from './types';
import { buildPickSnapshotForDoc, computeEffectivePositionsForDoc } from '@kaiyang/canvas';
import { captureViewportRgbaSnapshot, exportTopologyFullGraphPng } from '@kaiyang/canvas';
import { renderDragDynamicOverlay } from '@kaiyang/canvas';
import { renderSceneOnContext } from '@kaiyang/canvas';
import { createPointerController } from './pointer-controller';
import { createInputHandlers } from './input-handlers';
import { createViewportController } from './viewport-controller';
import { createRenderPipeline } from './render-pipeline';
import { createEdgeAnimationController } from '@kaiyang/canvas';
import { createDeleteConfirmController } from './delete-confirm-modal';
import {
  computeMacroLodState,
  hasMacroConstellationCriticalPulse,
  normalizeMacroConstellationConfig,
} from '@kaiyang/canvas';
import {
  createPropLensSyncer,
  dispatchContextMenuAtClientPoint,
  renderTopoViewRoot,
  topoViewEmits,
  topoViewProps,
} from './topo-view-vnode';
import { createTopoViewProjectionController } from './topo-view-projection';
import { applyDrillDownGroupChange, releaseTopoViewCaches, retainTopoViewCaches } from './topo-view-lifecycle';
import { setupTopoViewWatchers } from './topo-view-watchers';
import { createTopoViewActions } from './topo-view-actions';
import { projectWorldToScreen, type ViewMode } from '@kaiyang/canvas';

export type {
  ActiveRenderBackend,
  AggregatedBadgeConfig,
  BadgeClickPayload,
  ConfirmDeleteHandler,
  ConfirmDeleteProp,
  DeleteConfirmConfig,
  DeleteConfirmPayload,
  DrillDownExternalMode,
  DrillDownOptions,
  EdgeAnimationConfig,
  EdgeAnimationDirection,
  EdgeAnimationEffect,
  EdgeAnimationOrderLabelConfig,
  EdgeCreatePayload,
  ExportFullGraphPngOptions,
  FlowAnimationState,
  FlowAnimationStep,
  InteractionMode,
  MacroConstellationConfig,
  NodeAnimationConfig,
  NodeAnimationEffect,
  NodeClickPayload,
  RendererPreference,
  TopoCameraSnapshot,
  TopoProvidedContext,
  ViewportEasing,
  ViewportFitOptions,
  ViewportTransitionOptions,
  WheelMode,
  ZoomRangeConfig,
} from './types';

export const TopoView = /* @__PURE__ */ defineComponent({
  name: 'TopoView',
  props: topoViewProps,
  emits: topoViewEmits,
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
    const viewModeMirror = shallowRef<ViewMode>(props.viewMode === '2.5d' ? '2.5d' : '2d');

    const hoverTarget = shallowRef<HitTarget | null>(null);
    const hoverScreen = ref<Point>({ x: 0, y: 0 });
    const ariaAnnouncement = ref('');
    const spacePanning = ref(false);

    const internalI18n = createI18nProvider(props.locale);
    const internalTelemetry = new TelemetryCollector({
      onWarning: (w) => {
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
    const viewProjCtrl = createTopoViewProjectionController({
      cam,
      containerRef,
      viewModeMirror,
      getPropView3dConfig: () => props.view3dConfig,
      invalidateC2dCache: () => renderPipeline.invalidateC2dCache(),
      requestRender: () => renderPipeline.requestRender(),
      onViewModeChanged: (nextMode) => {
        emit('update:viewMode', nextMode);
        emit('view-mode-change', nextMode);
      },
    });
    const {
      animViewAngles,
      getResolvedView3D,
      getViewProjection,
      animateViewProjectionTo,
      setViewMode,
      worldToScreen,
      screenToWorld,
    } = viewProjCtrl;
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

    const getHoverNodeId = (): ElementId | null =>
      hoverTarget.value?.kind === 'node' ||
      hoverTarget.value?.kind === 'connect-handle' ||
      hoverTarget.value?.kind === 'group' ||
      hoverTarget.value?.kind === 'group-header'
        ? (hoverTarget.value.id ?? null)
        : null;

    const buildPickSnapshot = (
      doc: TopoDocument,
      positions: Record<string, [number, number]>,
      previewDetachNodes = false
    ) => {
      const lodCfg = getEffectiveLodConfig();
      const macroCfg = normalizeMacroConstellationConfig(props.macroConstellation);
      const suppressGroupHandles = Boolean(
        macroCfg &&
        macroCfg.showClusterBubbles &&
        !drillDownGroupIdRef.value &&
        doc.groups.length > 1 &&
        doc.graph.nodes.length >= macroCfg.minNodeCount &&
        computeMacroLodState(cam.zoom, lodCfg, macroCfg).clusterMix > 0.12
      );
      return buildPickSnapshotForDoc(engineRef.value!, doc, positions, previewDetachNodes, {
        dragMode: ix.dragMode,
        dragDelta: ix.dragDelta,
        draggingIds: ix.draggingIds,
        draggingGroupIds: ix.draggingGroupIds,
        draggingBend: ix.draggingBend,
        draggingOrtho: ix.draggingOrtho,
        draggingEndpoint: ix.draggingEndpoint,
        resizingState: ix.resizingState,
        rotatingState: ix.rotatingState,
        preDragGroupFrames: ix.preDragGroupFrames,
        selection: selectionMirror.value,
        zoom: cam.zoom,
        edgeAnchorMode: props.edgeAnchorMode,
        parallelGap: props.parallelGap,
        resizable: props.resizable,
        rotatable: props.rotatable,
        lodThresholds: lodCfg,
        drillDownGroupId: drillDownGroupIdRef.value,
        drillDownOptions: props.drillDownOptions,
        connectable: props.connectable,
        interactionMode: props.interactionMode,
        hoverNodeId: getHoverNodeId(),
        suppressGroupHandles,
      });
    };

    // eslint-disable-next-line prefer-const
    let viewportCtrl: ReturnType<typeof createViewportController>;

    const edgeAnimCtrl = createEdgeAnimationController({
      getEngine: () => engineRef.value,
      getPropEdgeAnimations: () => props.edgeAnimations,
      getPropFlowAnimation: () => props.flowAnimation,
      invalidateFlowCache: () => renderPipeline.invalidateFlowCache(),
      invalidateC2dCache: () => renderPipeline.invalidateC2dCache(),
      ensureFlowLoop: () => renderPipeline.ensureFlowLoop(),
      requestRender: () => renderPipeline.requestRender(),
      emitUpdateEdgeAnimations: (next) => emit('update:edgeAnimations', next),
      emitUpdateFlowAnimation: (next) => emit('update:flowAnimation', next),
      emitAnimationsRemoved: (payload) => emit('animations-removed', payload),
    });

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
          macroConstellation: props.macroConstellation,
          drillDownOptions: props.drillDownOptions,
          flowAnimation: edgeAnimCtrl.getEffectiveFlowAnimation(),
          nodeAnimations: props.nodeAnimations,
          edgeAnimations: edgeAnimCtrl.getEffectiveEdgeAnimations(),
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
          rotatingState: ix.rotatingState,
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

    const syncPropLenses = createPropLensSyncer();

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
      getFlowAnimation: () => edgeAnimCtrl.getEffectiveFlowAnimation(),
      getNodeAnimations: () => props.nodeAnimations,
      getEdgeAnimations: () => edgeAnimCtrl.getEffectiveEdgeAnimations(),
      hasMacroPulse: () => {
        const eng = engineRef.value;
        if (!eng || !props.macroConstellation || drillDownGroupIdRef.value) return false;
        const sc = viewportCtrl?.getStaticScene(eng);
        return hasMacroConstellationCriticalPulse({
          rawConfig: props.macroConstellation,
          zoom: cam.zoom,
          lodCfg: getEffectiveLodConfig(),
          doc: eng.getDocument(),
          engine: eng,
          snapshot: sc?.snap,
        });
      },
      getViewProjection,
      getTelemetry,
      drawSceneOnContext,
      drawDragDynamicOverlay,
      emitBackendChange: (payload) => emit('backend-change', payload),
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
      getDrillDownOptions: () => props.drillDownOptions,
      getConnectable: () => props.connectable,
      getResizable: () => props.resizable,
      getInteractionMode: () => props.interactionMode,
      getHoverNodeId,
      getMinZoom: () => props.minZoom,
      getMaxZoom: () => props.maxZoom,
      getInitialZoomRange: () => props.initialZoomRange,
      getDefaultZoom: () => props.defaultZoom,
      getViewProjection,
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
      getZoomBounds,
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
      getViewProjection,
      computeEffectivePositions,
      buildPickSnapshot,
      drawSceneOnContext,
    });
    const captureRgbaSnapshot = () => captureViewportRgbaSnapshot(getRasterExportDeps());
    const exportFullGraphPng = (opts?: ExportFullGraphPngOptions): Promise<TiledPngExportResult | null> =>
      exportTopologyFullGraphPng(getRasterExportDeps(), opts);

    const getTelemetrySnapshot = (): TelemetrySnapshot => getTelemetry().snapshot();
    const setRenderer = (pref: RendererPreference) => initOrSwitchBackend(pref, 'user-switch');

    const openContextMenuAt = (clientX: number, clientY: number) =>
      dispatchContextMenuAtClientPoint({
        clientX,
        clientY,
        engine: engineRef.value,
        canvas: canvasRef.value,
        selection: selectionMirror.value,
        toWorld,
        hitTestAtWorld: (eng, world) => runSpatialHitTest(world, getStaticScene(eng).snap),
        emitContextmenu: (payload) => emit('contextmenu', payload),
      });

    const setDrillDownGroup = (nextId: ElementId | null, emitEvents = true) =>
      applyDrillDownGroupChange({
        nextId,
        emitEvents,
        engine: engineRef.value,
        drillDownGroupIdRef,
        hoverTarget,
        invalidateStaticCache,
        invalidateC2dCache,
        fitView,
        requestRender,
        onChanged: (resolvedId) => {
          emit('update:drillDownGroupId', resolvedId);
          emit('drill-down-change', resolvedId);
        },
      });

    const emitSelection = (ids: readonly ElementId[]) => emit('update:selection', ids);
    const deleteConfirmCtrl = createDeleteConfirmController({
      getEngine: () => engineRef.value,
      getSelection: () => selectionMirror.value,
      getConfirmDelete: () => props.confirmDelete,
      getLocale: () => props.locale,
      emitSelection,
      emitBeforeDelete: (payload) => emit('before-delete', payload),
      emitDeleteCancel: (payload) => emit('delete-cancel', payload),
    });

    const canvasToolHost: PluginCanvasToolHost = {
      requestRender,
      invalidateCache: invalidateC2dCache,
      ensureAnimationLoop: ensureFlowLoop,
      isReadonly: () => Boolean(engineRef.value?.isReadonly()),
      clearTopologySelection: () => {
        engineRef.value?.selection.clear();
      },
      getZoom: () => cam.zoom,
      toWorld,
      projectWorldToScreen: (wx: number, wy: number, wz = 0) => {
        const proj = getViewProjection();
        return proj.active
          ? projectWorldToScreen(proj, wx, wy, wz)
          : { x: wx * cam.zoom + cam.tx, y: wy * cam.zoom + cam.ty };
      },
    };
    const getCanvasToolHost = (): PluginCanvasToolHost => canvasToolHost;

    const actions = createTopoViewActions({
      getEngine: () => engineRef.value,
      getSelection: () => selectionMirror.value,
      getNodeSize,
      getStaticScene,
    });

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
      get drillDownGroupId() {
        return drillDownGroupIdRef.value;
      },
      get viewMode() {
        return viewModeMirror.value;
      },
      setViewMode,
      getViewProjection,
      drillDownGroup: (groupId: ElementId | null) => setDrillDownGroup(groupId),
      exitDrillDown: () => setDrillDownGroup(null),
      setElementsVisible: (ids: readonly ElementId[], visible: boolean) =>
        engineRef.value?.visibility.setVisible(ids, visible),
      hideElements: (ids: readonly ElementId[]) => engineRef.value?.visibility.hide(ids),
      showElements: (ids: readonly ElementId[]) => engineRef.value?.visibility.show(ids),
      showAllElements: () => engineRef.value?.visibility.showAll(),
      getHiddenElementIds: () => engineRef.value?.visibility.getHiddenIds() ?? { nodes: [], groups: [] },
      removeAnimatedEdges: edgeAnimCtrl.removeAnimatedEdges,
      clearAnimatedEdges: edgeAnimCtrl.clearAnimatedEdges,
      setAnimatedEdges: edgeAnimCtrl.setAnimatedEdges,
      getAnimatedEdgeIds: edgeAnimCtrl.getAnimatedEdgeIds,
      requestDelete: deleteConfirmCtrl.requestDelete,
      copy: actions.copy,
      cut: actions.cut,
      paste: actions.paste,
      selectAll: actions.selectAll,
      groupSelection: actions.groupSelection,
      ungroupSelection: actions.ungroupSelection,
      alignNodes: actions.alignNodes,
      distributeNodes: actions.distributeNodes,
      rotateNodes: actions.rotateNodes,
      setNodePorts: actions.setNodePorts,
      bindGroupByBounds: actions.bindGroupByBounds,
      unbindAllGroupMembers: actions.unbindAllGroupMembers,
      bringToFront: (ids?: readonly ElementId[]) => actions.setZOrder('front', ids),
      sendToBack: (ids?: readonly ElementId[]) => actions.setZOrder('back', ids),
      bringForward: (ids?: readonly ElementId[]) => actions.setZOrder('forward', ids),
      sendBackward: (ids?: readonly ElementId[]) => actions.setZOrder('backward', ids),
      worldToScreen,
      screenToWorld,
      fitView,
      focusNode,
      setCamera,
      zoomToCenter,
      getZoomBounds,
      setRenderer,
      openContextMenuAt,
      getSceneMetrics,
      getTelemetrySnapshot,
      captureRgbaSnapshot,
      exportFullGraphPng,
    });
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
      getEffectiveLodConfig,
      getEdgeAnchorMode: () => props.edgeAnchorMode,
      getInteractionMode: () => props.interactionMode,
      getMacroConstellation: () => props.macroConstellation,
      getViewProjection,
      hasTooltipSlot: () => Boolean(slots.tooltip),
      emitNodeClick: (payload) => emit('node-click', payload),
      emitBadgeClick: (payload) => emit('badge-click', payload),
      getDefaultEdgeType: () => props.defaultEdgeType,
      getDefaultEdgeDirected: () => props.defaultEdgeDirected,
      emitEdgeCreate: (payload) => emit('edge-create', payload),
      getCanvasToolHost,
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
      onDrillDownGroup: (nextId) => setDrillDownGroup(nextId),
      getMacroConstellation: () => props.macroConstellation,
      getEffectiveLodConfig,
      getStaticScene,
      runSpatialHitTest,
      toWorld,
      cancelActiveDrag,
      getZoomBounds,
      getViewProjection,
      commitViewportZoom,
      zoomToCenter,
      focusNode,
      fitView,
      openContextMenuAt,
      markCameraInteracting,
      requestRender,
      announceA11y,
      emitSelection,
      emitViewportChange,
      requestDelete: deleteConfirmCtrl.requestDelete,
      getCanvasToolHost,
      getKeyboardBindKey: () => props.keyboardBindKey,
      getExcludes: () => props.excludes,
      onCopy: () => actions.copy(),
      onCut: () => actions.cut(),
      onPaste: () => actions.paste(),
      onSelectAll: actions.selectAll,
      onGroupSelection: () => {
        actions.groupSelection();
      },
      onUngroupSelection: () => actions.ungroupSelection(),
      onZOrder: (zAction) => actions.setZOrder(zAction),
    });

    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') {
        const root = containerRef.value;
        if (!root || !(e.target instanceof Node) || !root.contains(e.target)) return;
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
      retainTopoViewCaches();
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

      engine.events.on('change', (cs) => {
        invalidateStaticCache();
        invalidateC2dCache();
        if (drillDownGroupIdRef.value && !engine.visibility.isGroupVisible(drillDownGroupIdRef.value)) {
          setDrillDownGroup(null);
        }
        if (slots.popover || slots.overlay) slotAnchorTick.value += 1;
        ensureFlowLoop();
        emit('change', cs);
        requestRender();
      });
      engine.events.on('history:change', (hState) => {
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
              (id) =>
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
      engine.events.on('viewport:change', (vp) => {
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
        onSelectionEmit: (ids) => emit('update:selection', ids),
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
          resizeObs = new ResizeObserver((entries) => {
            invalidateC2dCache();
            const rect = entries[0]?.contentRect;
            if (!initialSized && rect && rect.width > 0 && rect.height > 0) {
              initialSized = true;
              applyInitialViewport();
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
          intersectionObs = new IntersectionObserver((entries) => {
            setElementVisible(entries.some((entry) => entry.isIntersecting));
          });
          intersectionObs.observe(containerRef.value);
        }
      }

      if (containerRef.value && containerRef.value.clientWidth > 0) initialSized = true;
      applyInitialViewport();
      ensureFlowLoop();
      renderScene();
      emit('ready', engine);
    });

    setupTopoViewWatchers({
      props,
      engineRef,
      drillDownGroupIdRef,
      viewModeMirror,
      zoomMirror,
      cam,
      getBridge: () => bridge,
      getInternalI18n: () => internalI18n,
      getEffectiveLodConfig,
      getResolvedView3D,
      getZoomBounds,
      setLastSemanticLod: (nextLod) => viewportCtrl.setLastSemanticLod(nextLod),
      syncAutoGroupCollapseIfNeeded: (zoom) => viewportCtrl.syncAutoGroupCollapseIfNeeded(zoom),
      syncPropLenses,
      edgeAnimCtrl,
      clearView3dOverride: () => viewProjCtrl.clearOverride(),
      animateViewProjectionTo,
      setViewMode,
      setDrillDownGroup,
      initOrSwitchBackend,
      zoomToCenter,
      invalidateStaticCache,
      invalidateC2dCache,
      ensureFlowLoop,
      requestRender,
    });

    watch(
      () => props.i18n,
      () => {
        i18nUnsub?.dispose();
        i18nUnsub = getI18n().onChange(() => {
          invalidateC2dCache();
          requestRender();
        });
        invalidateC2dCache();
        requestRender();
      }
    );

    onBeforeUnmount(() => {
      viewProjCtrl.dispose();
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
      releaseTopoViewCaches();
    });

    return () => {
      const shouldTrackCameraForGroupToolbar =
        props.showGroupBindToolbar &&
        selectionMirror.value.length === 1 &&
        Boolean(engineRef.value?.state.getGroup(selectionMirror.value[0]!));
      if (slots.popover || slots.overlay || shouldTrackCameraForGroupToolbar) {
        void cameraMirror.value;
        void slotAnchorTick.value;
      }
      return renderTopoViewRoot({
        containerRef,
        glCanvasRef,
        canvasRef,
        slots,
        engine: engineRef.value,
        i18n: getI18n(),
        activeBackend: activeBackendMirror.value,
        is25DActive:
          viewModeMirror.value === '2.5d' || animViewAngles.pitchDeg > 0.25 || Math.abs(animViewAngles.yawDeg) > 0.25,
        cursor: computeCursor(),
        ariaAnnouncement: ariaAnnouncement.value,
        selection: selectionMirror.value,
        hoverTarget: hoverTarget.value,
        hoverScreen: hoverScreen.value,
        drillDownGroupId: drillDownGroupIdRef.value,
        setDrillDownGroup,
        resolveTargetWorld,
        worldToScreen,
        screenToWorld,
        pendingDeleteDialog: deleteConfirmCtrl.pendingDialog.value,
        onConfirmDelete: deleteConfirmCtrl.confirmPendingDelete,
        onCancelDelete: deleteConfirmCtrl.cancelPendingDelete,
        showGroupBindToolbar: props.showGroupBindToolbar,
        readonly: props.readonly,
        getGroupFrame: actions.getGroupFrame,
        onBindGroupByBounds: (gid, mode) => {
          actions.bindGroupByBounds(gid, mode);
        },
        onUnbindAllGroupMembers: actions.unbindAllGroupMembers,
        onKeyDown,
        onPointerDown,
        onPointerMove,
        onPointerUp,
        onPointerCancel: cancelActiveDrag,
        onLostPointerCapture: () => {
          if (ix.dragMode !== 'none' || ix.readonlyPanCandidate) cancelActiveDrag();
        },
        onDblClick,
        onContextmenu,
        onWheel,
      });
    };
  },
});

export * from './exports';
