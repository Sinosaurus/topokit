import type { Ref, ShallowRef } from 'vue';
import type {
  ElementId,
  HitTarget,
  I18nProvider,
  TelemetryCollector,
  TopoDocument,
  TopoEngineInstance,
  ZoneInstance,
} from '@kaiyangjs/core';
import type { EdgeAnchorMode, LodThresholdConfig, RgbaFloat } from '@kaiyangjs/scene';
import type { TiledPngExportResult } from '@kaiyangjs/export-png';
import {
  buildPickSnapshotForDoc,
  captureViewportRgbaSnapshot,
  computeMacroLodState,
  exportTopologyFullGraphPng,
  normalizeMacroConstellationConfig,
  renderDragDynamicOverlay,
  renderSceneOnContext,
  type ViewProjectionState,
  type WebGL2EdgeInstance,
  type WebGL2ShapeInstance,
} from '@kaiyangjs/canvas';
import type {
  DrawSceneOptions,
  DrillDownOptions,
  ExportFullGraphPngOptions,
  InteractionMode,
  InteractionMutableState,
  MacroConstellationConfig,
  NodeAnimationConfig,
} from './types';
import type { createEdgeAnimationController } from '@kaiyangjs/canvas';
import type { createViewportController } from './viewport-controller';

export interface TopoViewSceneAdaptersDeps {
  engineRef: ShallowRef<TopoEngineInstance | null>;
  containerRef: Ref<HTMLDivElement | null>;
  selectionMirror: ShallowRef<readonly ElementId[]>;
  hoverTarget: ShallowRef<HitTarget | null>;
  drillDownGroupIdRef: ShallowRef<ElementId | null>;
  cam: { tx: number; ty: number; zoom: number };
  ix: InteractionMutableState;
  getEffectiveLodConfig: () => LodThresholdConfig;
  getI18n: () => I18nProvider;
  getTelemetry: () => TelemetryCollector;
  getViewProjection: () => ViewProjectionState;
  getHoverNodeId: () => ElementId | null;
  computeEffectivePositions: (
    doc: TopoDocument,
    includeDragDelta?: boolean
  ) => {
    baseResolved: Record<string, [number, number]>;
    positions: Record<string, [number, number]>;
    zones: ZoneInstance[];
    zoneOffsets: Record<string, [number, number]>;
  };
  getEdgeAnchorMode: () => EdgeAnchorMode;
  getParallelGap: () => number | undefined;
  getResizable: () => boolean;
  getRotatable: () => boolean;
  getConnectable: () => boolean;
  getInteractionMode: () => InteractionMode;
  getDrillDownOptions: () => DrillDownOptions | null | undefined;
  getMacroConstellation: () => boolean | MacroConstellationConfig | undefined;
  getHighlightedIds: () => ReadonlySet<ElementId> | undefined;
  getDimmedIds: () => ReadonlySet<ElementId> | undefined;
  getEdgeWidthScale: () => number;
  getFocusMode: () => boolean;
  getNodeAnimations: () => Readonly<Record<ElementId, NodeAnimationConfig>> | null;
  edgeAnimCtrl: ReturnType<typeof createEdgeAnimationController>;
  getViewportCtrl: () => ReturnType<typeof createViewportController>;
  getFlowPhase: () => number;
  onImageLoaded: () => void;
  onBeforeDragOverlay: () => void;
}

export function createTopoViewSceneAdapters(deps: TopoViewSceneAdaptersDeps) {
  const {
    engineRef,
    selectionMirror,
    hoverTarget,
    drillDownGroupIdRef,
    cam,
    ix,
    getEffectiveLodConfig,
    getI18n,
    getHoverNodeId,
    computeEffectivePositions,
    edgeAnimCtrl,
  } = deps;

  const buildPickSnapshot = (
    doc: TopoDocument,
    positions: Record<string, [number, number]>,
    previewDetachNodes = false
  ) => {
    const lodCfg = getEffectiveLodConfig();
    const macroCfg = normalizeMacroConstellationConfig(deps.getMacroConstellation());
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
      edgeAnchorMode: deps.getEdgeAnchorMode(),
      parallelGap: deps.getParallelGap(),
      resizable: deps.getResizable(),
      rotatable: deps.getRotatable(),
      lodThresholds: lodCfg,
      drillDownGroupId: drillDownGroupIdRef.value,
      drillDownOptions: deps.getDrillDownOptions(),
      connectable: deps.getConnectable(),
      interactionMode: deps.getInteractionMode(),
      hoverNodeId: getHoverNodeId(),
      suppressGroupHandles,
    });
  };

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
    const viewportCtrl = deps.getViewportCtrl();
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
        highlightedIds: deps.getHighlightedIds(),
        dimmedIds: deps.getDimmedIds(),
        edgeWidthScale: deps.getEdgeWidthScale(),
        focusMode: deps.getFocusMode(),
        macroConstellation: deps.getMacroConstellation(),
        drillDownOptions: deps.getDrillDownOptions(),
        flowAnimation: edgeAnimCtrl.getEffectiveFlowAnimation(),
        nodeAnimations: deps.getNodeAnimations(),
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
        flowPhase: deps.getFlowPhase(),
        setLastFixedHitBoxes: viewportCtrl.setLastFixedHitBoxes,
        onImageLoaded: deps.onImageLoaded,
      },
      glCollectors
    );
  };

  const drawDragDynamicOverlay = (ctx: CanvasRenderingContext2D, dpr: number): void => {
    if (!engineRef.value) return;
    deps.onBeforeDragOverlay();
    renderDragDynamicOverlay(ctx, dpr, {
      engine: engineRef.value,
      cam,
      edgeAnchorMode: deps.getEdgeAnchorMode(),
      getI18n,
      getEffectiveLodConfig,
      getStaticScene: deps.getViewportCtrl().getStaticScene,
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

  const getRasterExportDeps = () => ({
    getEngine: () => engineRef.value,
    getContainer: () => deps.containerRef.value,
    getCamera: () => cam,
    getI18n,
    getTelemetry: deps.getTelemetry,
    getViewProjection: deps.getViewProjection,
    computeEffectivePositions,
    buildPickSnapshot,
    drawSceneOnContext,
  });

  const captureRgbaSnapshot = () => captureViewportRgbaSnapshot(getRasterExportDeps());
  const exportFullGraphPng = (opts?: ExportFullGraphPngOptions): Promise<TiledPngExportResult | null> =>
    exportTopologyFullGraphPng(getRasterExportDeps(), opts);

  return {
    buildPickSnapshot,
    drawSceneOnContext,
    drawDragDynamicOverlay,
    captureRgbaSnapshot,
    exportFullGraphPng,
  };
}
