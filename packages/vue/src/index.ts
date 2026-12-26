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
  type TopoDocument,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import { normalizeLodThresholds, resolveNodeTemplateSize, type LodThresholdConfig } from '@kaiyangjs/scene';
import type { FrameworkAdapterBridge } from '@kaiyangjs/adapter-kit';
import {
  bindTopoViewEngineEvents,
  createTopoViewBridge,
  createTopoViewWindowListeners,
  setupTopoViewContainerObservers,
} from './topo-view-mount';
import { createTopoViewCanvasToolHost, createTopoViewExposed } from './topo-view-exposed';
import { createTopoViewSceneAdapters } from './topo-view-scene';
import { defineComponent, markRaw, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue';
import { createInteractionState, TOPO_CTX_KEY, type ActiveRenderBackend, type TopoCameraSnapshot } from './types';
import { computeEffectivePositionsForDoc } from '@kaiyangjs/canvas';
import { createPointerController } from './pointer-controller';
import { createInputHandlers } from './input-handlers';
import { createViewportController } from './viewport-controller';
import { createRenderPipeline } from './render-pipeline';
import { createEdgeAnimationController } from '@kaiyangjs/canvas';
import { createDeleteConfirmController } from './delete-confirm-modal';
import { hasMacroConstellationCriticalPulse } from '@kaiyangjs/canvas';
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
import { type ViewMode } from '@kaiyangjs/canvas';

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

    const { buildPickSnapshot, drawSceneOnContext, drawDragDynamicOverlay, captureRgbaSnapshot, exportFullGraphPng } =
      createTopoViewSceneAdapters({
        engineRef,
        containerRef,
        selectionMirror,
        hoverTarget,
        drillDownGroupIdRef,
        cam,
        ix,
        getEffectiveLodConfig,
        getI18n,
        getTelemetry,
        getViewProjection,
        getHoverNodeId,
        computeEffectivePositions,
        getEdgeAnchorMode: () => props.edgeAnchorMode,
        getParallelGap: () => props.parallelGap,
        getResizable: () => props.resizable,
        getRotatable: () => props.rotatable,
        getConnectable: () => props.connectable,
        getInteractionMode: () => props.interactionMode,
        getDrillDownOptions: () => props.drillDownOptions,
        getMacroConstellation: () => props.macroConstellation,
        getHighlightedIds: () => props.highlightedIds,
        getDimmedIds: () => props.dimmedIds,
        getEdgeWidthScale: () => props.edgeWidthScale,
        getFocusMode: () => props.focusMode,
        getNodeAnimations: () => props.nodeAnimations,
        edgeAnimCtrl,
        getViewportCtrl: () => viewportCtrl,
        getFlowPhase: () => renderPipeline.getFlowPhase(),
        onImageLoaded: () => {
          invalidateC2dCache();
          requestRender();
        },
        onBeforeDragOverlay: () => {
          if (slots.popover || slots.overlay) {
            slotAnchorTick.value += 1;
          }
        },
      });

    const syncPropLenses = createPropLensSyncer();

    const resolveTargetWorld = (id: ElementId): Point | null => {
      const eng = engineRef.value;
      if (!eng) return null;
      const { positions } = computeEffectivePositions(eng.getDocument(), true);
      const pos = positions[id];
      return pos ? { x: pos[0], y: pos[1] } : null;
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

    const canvasToolHost = createTopoViewCanvasToolHost({
      engineRef,
      cam,
      requestRender,
      invalidateC2dCache,
      ensureFlowLoop,
      toWorld,
      getViewProjection,
    });
    const getCanvasToolHost = (): PluginCanvasToolHost => canvasToolHost;

    const actions = createTopoViewActions({
      getEngine: () => engineRef.value,
      getSelection: () => selectionMirror.value,
      getNodeSize,
      getStaticScene,
    });

    expose(
      createTopoViewExposed({
        engineRef,
        getTelemetry,
        activeBackendMirror,
        drillDownGroupIdRef,
        viewModeMirror,
        setViewMode,
        getViewProjection,
        setDrillDownGroup,
        edgeAnimCtrl,
        deleteConfirmCtrl,
        actions,
        worldToScreen,
        screenToWorld,
        fitView,
        focusNode,
        setCamera,
        zoomToCenter,
        getZoomBounds,
        initOrSwitchBackend,
        openContextMenuAt,
        getSceneMetrics,
        captureRgbaSnapshot,
        exportFullGraphPng,
      })
    );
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

    const windowListeners = createTopoViewWindowListeners({
      containerRef,
      spacePanning,
      ix,
      cancelActiveDrag,
    });

    onMounted(() => {
      retainTopoViewCaches();
      windowListeners.attach();
      const engine = markRaw(
        createTopoEngine({
          ...props.engineOptions,
          theme: props.theme,
          readonly: props.readonly,
        })
      );
      engineRef.value = engine;

      bindTopoViewEngineEvents({
        engine,
        drillDownGroupIdRef,
        selectionMirror,
        canUndoMirror,
        canRedoMirror,
        themeIdMirror,
        cameraMirror,
        activeLensIdsMirror,
        slotAnchorTick,
        hasPopoverOrOverlaySlot: () => Boolean(slots.popover || slots.overlay),
        getI18n,
        announceA11y,
        invalidateStaticCache,
        invalidateC2dCache,
        setDrillDownGroup,
        ensureFlowLoop,
        fitView,
        requestRender,
        onChange: (cs) => emit('change', cs),
        onHistoryChange: (hState) => emit('history-change', hState),
        onViewportChange: (vp) => emit('viewport-change', vp),
      });

      i18nUnsub = getI18n().onChange(() => {
        invalidateC2dCache();
        requestRender();
      });
      liveMetricsUnsub = engine.liveMetrics.subscribe(() => {
        invalidateC2dCache();
        requestRender();
      });

      bridge = createTopoViewBridge({
        engine,
        props,
        syncPropLenses,
        initOrSwitchBackend,
        onSelectionEmit: (ids) => emit('update:selection', ids),
      });

      if (containerRef.value) {
        const observers = setupTopoViewContainerObservers({
          container: containerRef.value,
          getInitialSized: () => initialSized,
          setInitialSized: (next) => {
            initialSized = next;
          },
          applyInitialViewport,
          invalidateC2dCache,
          requestRender,
          setElementVisible,
        });
        resizeObs = observers.resizeObs;
        intersectionObs = observers.intersectionObs;
        windowResizeFallback = observers.windowResizeFallback;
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
      windowListeners.detach();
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
