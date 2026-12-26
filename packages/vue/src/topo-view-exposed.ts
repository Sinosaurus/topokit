import type { ShallowRef } from 'vue';
import type { ElementId, PluginCanvasToolHost, Point, TelemetryCollector, TopoEngineInstance } from '@kaiyangjs/core';
import type { TiledPngExportResult } from '@kaiyangjs/export-png';
import {
  projectWorldToScreen,
  type captureViewportRgbaSnapshot,
  type ViewMode,
  type ViewProjectionState,
} from '@kaiyangjs/canvas';
import type { ActiveRenderBackend, ExportFullGraphPngOptions, RendererPreference } from './types';
import type { createTopoViewActions } from './topo-view-actions';
import type { createEdgeAnimationController } from '@kaiyangjs/canvas';
import type { createDeleteConfirmController } from './delete-confirm-modal';
import type { createViewportController } from './viewport-controller';
import type { createTopoViewProjectionController } from './topo-view-projection';

export function createTopoViewCanvasToolHost(deps: {
  engineRef: ShallowRef<TopoEngineInstance | null>;
  cam: { tx: number; ty: number; zoom: number };
  requestRender: () => void;
  invalidateC2dCache: () => void;
  ensureFlowLoop: () => void;
  toWorld: (clientX: number, clientY: number) => Point;
  getViewProjection: () => ViewProjectionState;
}): PluginCanvasToolHost {
  return {
    requestRender: deps.requestRender,
    invalidateCache: deps.invalidateC2dCache,
    ensureAnimationLoop: deps.ensureFlowLoop,
    isReadonly: () => Boolean(deps.engineRef.value?.isReadonly()),
    clearTopologySelection: () => {
      deps.engineRef.value?.selection.clear();
    },
    getZoom: () => deps.cam.zoom,
    toWorld: deps.toWorld,
    projectWorldToScreen: (wx: number, wy: number, wz = 0) => {
      const proj = deps.getViewProjection();
      return proj.active
        ? projectWorldToScreen(proj, wx, wy, wz)
        : { x: wx * deps.cam.zoom + deps.cam.tx, y: wy * deps.cam.zoom + deps.cam.ty };
    },
  };
}

export interface TopoViewExposedDeps {
  engineRef: ShallowRef<TopoEngineInstance | null>;
  getTelemetry: () => TelemetryCollector;
  activeBackendMirror: ShallowRef<ActiveRenderBackend>;
  drillDownGroupIdRef: ShallowRef<ElementId | null>;
  viewModeMirror: ShallowRef<ViewMode>;
  setViewMode: ReturnType<typeof createTopoViewProjectionController>['setViewMode'];
  getViewProjection: () => ViewProjectionState;
  setDrillDownGroup: (nextId: ElementId | null, emitEvents?: boolean) => void;
  edgeAnimCtrl: ReturnType<typeof createEdgeAnimationController>;
  deleteConfirmCtrl: ReturnType<typeof createDeleteConfirmController>;
  actions: ReturnType<typeof createTopoViewActions>;
  worldToScreen: (pt: { x: number; y: number }) => { x: number; y: number };
  screenToWorld: (pt: { x: number; y: number }) => { x: number; y: number };
  fitView: ReturnType<typeof createViewportController>['fitView'];
  focusNode: ReturnType<typeof createViewportController>['focusNode'];
  setCamera: ReturnType<typeof createViewportController>['setCamera'];
  zoomToCenter: ReturnType<typeof createViewportController>['zoomToCenter'];
  getZoomBounds: ReturnType<typeof createViewportController>['getZoomBounds'];
  initOrSwitchBackend: (pref: RendererPreference, reason?: string) => void;
  openContextMenuAt: (clientX: number, clientY: number) => void;
  getSceneMetrics: ReturnType<typeof createViewportController>['getSceneMetrics'];
  captureRgbaSnapshot: () => ReturnType<typeof captureViewportRgbaSnapshot>;
  exportFullGraphPng: (opts?: ExportFullGraphPngOptions) => Promise<TiledPngExportResult | null>;
}

export function createTopoViewExposed(deps: TopoViewExposedDeps) {
  const {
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
  } = deps;

  return {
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
    setRenderer: (pref: RendererPreference) => initOrSwitchBackend(pref, 'user-switch'),
    openContextMenuAt,
    getSceneMetrics,
    getTelemetrySnapshot: () => getTelemetry().snapshot(),
    captureRgbaSnapshot,
    exportFullGraphPng,
  };
}
