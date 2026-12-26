import type { Ref, ShallowRef } from 'vue';
import type {
  ChangeSet,
  ElementId,
  I18nProvider,
  TopoEngineInstance,
  ViewportState,
  VisualLensSpec,
} from '@kaiyangjs/core';
import { FrameworkAdapterBridge } from '@kaiyangjs/adapter-kit';
import { isEditableEventTarget } from '@kaiyangjs/canvas';
import type { ActiveRenderBackend, InteractionMutableState, RendererPreference } from './types';

export interface BindTopoViewEngineEventsDeps {
  engine: TopoEngineInstance;
  drillDownGroupIdRef: ShallowRef<ElementId | null>;
  selectionMirror: ShallowRef<readonly ElementId[]>;
  canUndoMirror: Ref<boolean>;
  canRedoMirror: Ref<boolean>;
  themeIdMirror: Ref<string>;
  cameraMirror: ShallowRef<{ x: number; y: number; zoom: number }>;
  activeLensIdsMirror: ShallowRef<readonly string[]>;
  slotAnchorTick: Ref<number>;
  hasPopoverOrOverlaySlot: () => boolean;
  getI18n: () => I18nProvider;
  announceA11y: (msg: string) => void;
  invalidateStaticCache: () => void;
  invalidateC2dCache: () => void;
  setDrillDownGroup: (nextId: ElementId | null) => void;
  ensureFlowLoop: () => void;
  fitView: () => void;
  requestRender: () => void;
  onChange: (cs: ChangeSet) => void;
  onHistoryChange: (state: { canUndo: boolean; canRedo: boolean }) => void;
  onViewportChange: (vp: ViewportState) => void;
}

export function bindTopoViewEngineEvents(deps: BindTopoViewEngineEventsDeps): void {
  const {
    engine,
    drillDownGroupIdRef,
    selectionMirror,
    canUndoMirror,
    canRedoMirror,
    themeIdMirror,
    cameraMirror,
    activeLensIdsMirror,
    slotAnchorTick,
    hasPopoverOrOverlaySlot,
    getI18n,
    announceA11y,
    invalidateStaticCache,
    invalidateC2dCache,
    setDrillDownGroup,
    ensureFlowLoop,
    fitView,
    requestRender,
    onChange,
    onHistoryChange,
    onViewportChange,
  } = deps;

  engine.events.on('change', (cs) => {
    invalidateStaticCache();
    invalidateC2dCache();
    if (drillDownGroupIdRef.value && !engine.visibility.isGroupVisible(drillDownGroupIdRef.value)) {
      setDrillDownGroup(null);
    }
    if (hasPopoverOrOverlaySlot()) slotAnchorTick.value += 1;
    ensureFlowLoop();
    onChange(cs);
    requestRender();
  });
  engine.events.on('history:change', (hState) => {
    canUndoMirror.value = hState.canUndo;
    canRedoMirror.value = hState.canRedo;
    onHistoryChange(hState);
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
            engine.state.getNode(id)?.label ?? engine.state.getGroup(id)?.label ?? engine.state.getEdge(id)?.label ?? id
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
    onViewportChange(vp);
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
}

export interface SetupTopoViewContainerObserversDeps {
  container: HTMLDivElement;
  getInitialSized: () => boolean;
  setInitialSized: (next: boolean) => void;
  applyInitialViewport: () => void;
  invalidateC2dCache: () => void;
  requestRender: () => void;
  setElementVisible: (visible: boolean) => void;
}

export function setupTopoViewContainerObservers(deps: SetupTopoViewContainerObserversDeps): {
  resizeObs: ResizeObserver | null;
  intersectionObs: IntersectionObserver | null;
  windowResizeFallback: (() => void) | null;
} {
  let resizeObs: ResizeObserver | null = null;
  let intersectionObs: IntersectionObserver | null = null;
  let windowResizeFallback: (() => void) | null = null;

  if (typeof ResizeObserver !== 'undefined') {
    resizeObs = new ResizeObserver((entries) => {
      deps.invalidateC2dCache();
      const rect = entries[0]?.contentRect;
      if (!deps.getInitialSized() && rect && rect.width > 0 && rect.height > 0) {
        deps.setInitialSized(true);
        deps.applyInitialViewport();
      }
      deps.requestRender();
    });
    resizeObs.observe(deps.container);
  } else {
    windowResizeFallback = () => {
      deps.invalidateC2dCache();
      deps.requestRender();
    };
    window.addEventListener('resize', windowResizeFallback, { passive: true });
  }

  if (typeof IntersectionObserver !== 'undefined') {
    intersectionObs = new IntersectionObserver((entries) => {
      deps.setElementVisible(entries.some((entry) => entry.isIntersecting));
    });
    intersectionObs.observe(deps.container);
  }

  return { resizeObs, intersectionObs, windowResizeFallback };
}

export function createTopoViewBridge(params: {
  engine: TopoEngineInstance;
  props: {
    document?: Parameters<FrameworkAdapterBridge['syncProps']>[0]['document'];
    theme?: string | Parameters<FrameworkAdapterBridge['syncProps']>[0]['theme'];
    zoneDimension?: string | null;
    readonly?: boolean;
    selection?: readonly ElementId[];
    lenses?: readonly VisualLensSpec[];
    renderer: RendererPreference;
  };
  syncPropLenses: (eng: TopoEngineInstance, specs: readonly VisualLensSpec[] | undefined) => void;
  initOrSwitchBackend: (pref: RendererPreference, reason?: string) => void;
  onSelectionEmit: (ids: readonly ElementId[]) => void;
}): FrameworkAdapterBridge {
  const bridge = new FrameworkAdapterBridge(params.engine, {
    onSelectionEmit: params.onSelectionEmit,
  });
  bridge.syncProps({
    document: params.props.document,
    theme: params.props.theme,
    zoneDimension: params.props.zoneDimension,
    readonly: params.props.readonly,
    selection: params.props.selection,
  });
  if (params.props.lenses !== undefined) {
    params.syncPropLenses(params.engine, params.props.lenses);
  }
  params.initOrSwitchBackend(params.props.renderer, 'init');
  return bridge;
}

export function createTopoViewWindowListeners(deps: {
  containerRef: Ref<HTMLDivElement | null>;
  spacePanning: Ref<boolean>;
  ix: InteractionMutableState;
  cancelActiveDrag: () => void;
}) {
  const onWindowKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Space' || e.key === ' ') {
      const root = deps.containerRef.value;
      if (!root || !(e.target instanceof Node) || !root.contains(e.target)) return;
      if (isEditableEventTarget(e.target)) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'BUTTON' || el.tagName === 'A')) return;
      if (!e.repeat) deps.spacePanning.value = true;
      e.preventDefault();
    }
  };
  const onWindowKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Space' || e.key === ' ') deps.spacePanning.value = false;
  };
  const onWindowBlur = () => {
    deps.spacePanning.value = false;
    if (deps.ix.dragMode !== 'none' || deps.ix.readonlyPanCandidate) deps.cancelActiveDrag();
  };
  return {
    attach() {
      window.addEventListener('keydown', onWindowKeyDown);
      window.addEventListener('keyup', onWindowKeyUp);
      window.addEventListener('blur', onWindowBlur);
    },
    detach() {
      window.removeEventListener('keydown', onWindowKeyDown);
      window.removeEventListener('keyup', onWindowKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    },
  };
}

export type { ActiveRenderBackend };
