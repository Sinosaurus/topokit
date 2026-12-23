import type { Ref, ShallowRef } from 'vue';
import type { Point } from '@nova-cbb/topo-core';
import {
  normalizeView3DConfig,
  projectWorldToScreen,
  resolveViewProjection,
  unprojectScreenToWorld,
  type View3DConfig,
  type View3DConfigInput,
  type ViewMode,
  type ViewProjectionState,
} from '@nova-cbb/topo-canvas';

export interface TopoViewProjectionControllerDeps {
  cam: { tx: number; ty: number; zoom: number };
  containerRef: Ref<HTMLDivElement | null>;
  viewModeMirror: ShallowRef<ViewMode>;
  getPropView3dConfig: () => View3DConfigInput | null | undefined;
  invalidateC2dCache: () => void;
  requestRender: () => void;
  onViewModeChanged: (nextMode: ViewMode) => void;
}

export function createTopoViewProjectionController(deps: TopoViewProjectionControllerDeps) {
  let view3dOverride: Partial<View3DConfig> | null = null;
  let viewModeTweenRaf = 0;

  const getResolvedView3D = (): View3DConfig => {
    const rawProp = deps.getPropView3dConfig();
    return normalizeView3DConfig({
      ...(rawProp && typeof rawProp === 'object' ? rawProp : undefined),
      ...(view3dOverride ?? undefined),
      mode: deps.viewModeMirror.value,
    });
  };

  const initView3d = getResolvedView3D();
  const animViewAngles = {
    pitchDeg: initView3d.mode === '2.5d' ? initView3d.pitch : 0,
    yawDeg: initView3d.mode === '2.5d' ? initView3d.yaw : 0,
  };

  const getViewProjection = (): ViewProjectionState => {
    const cfg = getResolvedView3D();
    const cssW = deps.containerRef.value?.clientWidth || 800;
    const cssH = deps.containerRef.value?.clientHeight || 600;
    return resolveViewProjection(deps.cam, cssW, cssH, {
      pitchDeg: animViewAngles.pitchDeg,
      yawDeg: animViewAngles.yawDeg,
      nodeElevation: cfg.nodeElevation,
      groupExtrusion: cfg.groupExtrusion,
      arcLift: cfg.arcLift,
      billboardNodes: cfg.billboardNodes,
    });
  };

  const animateViewProjectionTo = (targetPitch: number, targetYaw: number, animate = true) => {
    if (viewModeTweenRaf) {
      cancelAnimationFrame(viewModeTweenRaf);
      viewModeTweenRaf = 0;
    }
    if (!animate || typeof requestAnimationFrame !== 'function') {
      animViewAngles.pitchDeg = targetPitch;
      animViewAngles.yawDeg = targetYaw;
      deps.invalidateC2dCache();
      deps.requestRender();
      return;
    }
    const startPitch = animViewAngles.pitchDeg;
    const startYaw = animViewAngles.yawDeg;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const durationMs = 360;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - t0) / durationMs));
      const eased = 1 - Math.pow(1 - t, 3);
      animViewAngles.pitchDeg = startPitch + (targetPitch - startPitch) * eased;
      animViewAngles.yawDeg = startYaw + (targetYaw - startYaw) * eased;
      deps.invalidateC2dCache();
      deps.requestRender();
      if (t < 1) viewModeTweenRaf = requestAnimationFrame(step);
      else viewModeTweenRaf = 0;
    };
    viewModeTweenRaf = requestAnimationFrame(step);
  };

  const setViewMode = (mode: ViewMode, opts?: { animate?: boolean; config?: Partial<View3DConfig> }) => {
    const nextMode: ViewMode = mode === '2.5d' ? '2.5d' : '2d';
    if (opts?.config) view3dOverride = { ...view3dOverride, ...opts.config };
    const changed = deps.viewModeMirror.value !== nextMode;
    deps.viewModeMirror.value = nextMode;
    const cfg = getResolvedView3D();
    animateViewProjectionTo(
      nextMode === '2.5d' ? cfg.pitch : 0,
      nextMode === '2.5d' ? cfg.yaw : 0,
      opts?.animate ?? true
    );
    if (changed) deps.onViewModeChanged(nextMode);
  };

  const worldToScreen = (pt: Point): Point => {
    const proj = getViewProjection();
    return proj.active
      ? projectWorldToScreen(proj, pt.x, pt.y, 0)
      : { x: pt.x * deps.cam.zoom + deps.cam.tx, y: pt.y * deps.cam.zoom + deps.cam.ty };
  };

  const screenToWorld = (pt: Point): Point => {
    const proj = getViewProjection();
    if (proj.active) return unprojectScreenToWorld(proj, pt.x, pt.y);
    const z = Math.max(deps.cam.zoom, 1e-4);
    return { x: (pt.x - deps.cam.tx) / z, y: (pt.y - deps.cam.ty) / z };
  };

  return {
    animViewAngles,
    getResolvedView3D,
    getViewProjection,
    animateViewProjectionTo,
    setViewMode,
    worldToScreen,
    screenToWorld,
    clearOverride: () => {
      view3dOverride = null;
    },
    dispose: () => {
      if (viewModeTweenRaf) {
        cancelAnimationFrame(viewModeTweenRaf);
        viewModeTweenRaf = 0;
      }
    },
  };
}
