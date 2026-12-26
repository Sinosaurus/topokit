import { watch, type ExtractPropTypes, type ShallowRef } from 'vue';
import type { ElementId, I18nProvider, TopoDocument, TopoEngineInstance } from '@kaiyangjs/core';
import type { FrameworkAdapterBridge } from '@kaiyangjs/adapter-kit';
import { resolveSemanticLodLevel, type LodThresholdConfig } from '@kaiyangjs/scene';
import type { EdgeAnimationConfig, FlowAnimationState, RendererPreference } from './types';
import type { View3DConfig, ViewMode } from '@kaiyangjs/canvas';
import type { createPropLensSyncer, topoViewProps } from './topo-view-vnode';

type TopoViewProps = ExtractPropTypes<typeof topoViewProps>;

export interface TopoViewWatchersDeps {
  props: TopoViewProps;
  engineRef: ShallowRef<TopoEngineInstance | null>;
  drillDownGroupIdRef: ShallowRef<ElementId | null>;
  viewModeMirror: ShallowRef<ViewMode>;
  zoomMirror: ShallowRef<number>;
  cam: { tx: number; ty: number; zoom: number };
  getBridge: () => FrameworkAdapterBridge | null;
  getInternalI18n: () => I18nProvider;
  getEffectiveLodConfig: () => LodThresholdConfig;
  getResolvedView3D: () => View3DConfig;
  getZoomBounds: () => { min: number; max: number };
  setLastSemanticLod: (lod: ReturnType<typeof resolveSemanticLodLevel>) => void;
  syncAutoGroupCollapseIfNeeded: (zoom: number) => void;
  syncPropLenses: ReturnType<typeof createPropLensSyncer>;
  edgeAnimCtrl: { resetEdgeSuppression: () => void; resetFlowSuppression: () => void };
  clearView3dOverride: () => void;
  animateViewProjectionTo: (pitch: number, yaw: number, animate?: boolean) => void;
  setViewMode: (mode: ViewMode, opts?: { animate?: boolean; config?: Partial<View3DConfig> }) => void;
  setDrillDownGroup: (nextId: ElementId | null, emitEvents?: boolean) => void;
  initOrSwitchBackend: (pref: RendererPreference, reason: 'prop-change') => void;
  zoomToCenter: (zoom: number) => void;
  invalidateStaticCache: () => void;
  invalidateC2dCache: () => void;
  ensureFlowLoop: () => void;
  requestRender: () => void;
}

export function setupTopoViewWatchers(deps: TopoViewWatchersDeps): void {
  const { props } = deps;

  // 1) Shallow reference watcher for document / engine-synced props
  watch(
    () => [props.document, props.theme, props.zoneDimension, props.readonly, props.selection] as const,
    ([doc, th, zd, ro, sel]) => {
      deps.invalidateStaticCache();
      deps.invalidateC2dCache();
      deps.getBridge()?.syncProps({
        document: doc as TopoDocument | undefined,
        theme: th,
        zoneDimension: zd,
        readonly: ro,
        selection: sel,
      });
      deps.ensureFlowLoop();
      deps.requestRender();
    }
  );

  // 2) Static-cache watcher for interaction/geometry props (shallow)
  watch(
    () =>
      [
        props.edgeAnchorMode,
        props.parallelGap,
        props.connectable,
        props.interactionMode,
        props.resizable,
        props.rotatable,
        props.drillDownOptions,
      ] as const,
    () => {
      deps.invalidateStaticCache();
      deps.invalidateC2dCache();
      deps.ensureFlowLoop();
      deps.requestRender();
    }
  );

  watch(
    () => props.drillDownOptions,
    () => {
      deps.invalidateStaticCache();
      deps.invalidateC2dCache();
      deps.ensureFlowLoop();
      deps.requestRender();
    },
    { deep: true }
  );

  // 3) Visual/animation watcher (no invalidateStaticCache, no bridge.syncProps)
  watch(
    () =>
      [
        props.edgeWidthScale,
        props.focusMode,
        props.highlightedIds,
        props.dimmedIds,
        props.macroConstellation,
        props.nodeAnimations,
      ] as const,
    () => {
      deps.invalidateC2dCache();
      deps.ensureFlowLoop();
      deps.requestRender();
    }
  );

  watch(
    () => props.nodeAnimations,
    () => {
      deps.invalidateC2dCache();
      deps.ensureFlowLoop();
      deps.requestRender();
    },
    { deep: true }
  );

  watch(deps.zoomMirror, () => deps.ensureFlowLoop());
  watch(
    () => props.edgeAnimations as Readonly<Record<ElementId, EdgeAnimationConfig>> | undefined,
    () => {
      deps.edgeAnimCtrl.resetEdgeSuppression();
      deps.invalidateC2dCache();
      deps.ensureFlowLoop();
      deps.requestRender();
    },
    { deep: true }
  );
  watch(
    () => props.flowAnimation as FlowAnimationState | null | undefined,
    () => {
      deps.edgeAnimCtrl.resetFlowSuppression();
      deps.invalidateC2dCache();
      deps.ensureFlowLoop();
      deps.requestRender();
    },
    { deep: true }
  );

  watch(
    () => props.lenses,
    (nextLenses) => {
      const eng = deps.engineRef.value;
      if (!eng || nextLenses === undefined) return;
      deps.syncPropLenses(eng, nextLenses);
    }
  );

  watch(
    () => props.locale,
    (nextLocale) => {
      if (!props.i18n && nextLocale) {
        deps.invalidateC2dCache();
        deps.getInternalI18n().setLocale(nextLocale);
        deps.requestRender();
      }
    }
  );

  watch(
    () => props.renderer,
    (nextPref) => deps.initOrSwitchBackend(nextPref, 'prop-change')
  );

  watch(
    () => props.viewMode,
    (nextMode) => {
      const resolved: ViewMode = nextMode === '2.5d' ? '2.5d' : '2d';
      if (resolved !== deps.viewModeMirror.value) deps.setViewMode(resolved, { animate: true });
    }
  );

  watch(
    () => props.view3dConfig,
    () => {
      deps.clearView3dOverride();
      if (deps.viewModeMirror.value === '2.5d') {
        const cfg = deps.getResolvedView3D();
        deps.animateViewProjectionTo(cfg.pitch, cfg.yaw, false);
      }
    },
    { deep: true }
  );

  watch(
    () => props.drillDownGroupId,
    (nextId) => {
      if (nextId !== undefined && nextId !== deps.drillDownGroupIdRef.value) {
        deps.setDrillDownGroup(nextId ?? null, false);
      }
    }
  );

  watch(
    () => [props.minZoom, props.maxZoom] as const,
    () => {
      const bounds = deps.getZoomBounds();
      if (deps.cam.zoom < bounds.min || deps.cam.zoom > bounds.max) {
        deps.zoomToCenter(deps.cam.zoom);
      }
    }
  );

  watch(
    () => [props.lodConfig, props.autoGroupCollapseOnZoom] as const,
    () => {
      deps.invalidateStaticCache();
      deps.invalidateC2dCache();
      const nextLod = resolveSemanticLodLevel(deps.cam.zoom, deps.getEffectiveLodConfig());
      deps.setLastSemanticLod(nextLod);
      deps.engineRef.value?.viewport.setState({
        x: deps.cam.tx,
        y: deps.cam.ty,
        zoom: deps.cam.zoom,
        lodLevel: nextLod,
      });
      deps.syncAutoGroupCollapseIfNeeded(deps.cam.zoom);
      deps.requestRender();
    },
    { deep: true }
  );
}
