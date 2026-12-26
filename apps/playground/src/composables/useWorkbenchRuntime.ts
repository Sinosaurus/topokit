import { computed, onBeforeUnmount, onMounted, watch, type Ref, type ShallowRef } from 'vue';
import type {
  BuiltinLocaleId,
  ElementId,
  TelemetrySnapshot,
  TopoDocument,
  TopoEngineInstance,
  ViewportState,
} from '@kaiyangjs/core';
import {
  DEFAULT_LOD_THRESHOLDS,
  normalizeLodThresholds,
  resolveSemanticLodLevel,
  type ActiveRenderBackend,
  type BadgeClickPayload,
  type EdgeCreatePayload,
  type InteractionMode,
  type LodThresholdConfig,
  type NodeClickPayload,
  type RendererPreference,
} from '@kaiyangjs/vue';
import { DEMO_SCENARIOS, createDemoDocumentById, type DemoScenarioId } from '../demo-scenarios';
import { installE2EBridge } from '../e2e-bridge';
import { createPlaygroundI18n } from '../i18n';
import type { ToolbarMenuId, TopoViewExposed } from '../types';

export function useWorkbenchCoreHelpers(params: {
  engineInstance: ShallowRef<TopoEngineInstance | null>;
  selectedIds: ShallowRef<readonly ElementId[]>;
  isReadonly: Ref<boolean>;
  revisionTick: Ref<number>;
  locale: Ref<BuiltinLocaleId>;
  toastMessage: Ref<string>;
}) {
  const { engineInstance, selectedIds, isReadonly, revisionTick, locale, toastMessage } = params;
  const playgroundI18n = createPlaygroundI18n(locale.value);
  watch(locale, (next) => playgroundI18n.setLocale(next));
  const t = (key: string, args?: Record<string, string | number>): string => {
    void locale.value;
    return playgroundI18n.t(key, args);
  };
  let toastTimer = 0;
  const flashToast = (msg: string) => {
    toastMessage.value = msg;
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastTimer = 0;
      if (toastMessage.value === msg) toastMessage.value = '';
    }, 3600);
  };
  onBeforeUnmount(() => {
    if (toastTimer) {
      window.clearTimeout(toastTimer);
      toastTimer = 0;
    }
  });
  const selectedEdgeIds = computed(() => {
    void revisionTick.value;
    const eng = engineInstance.value;
    return eng ? selectedIds.value.filter((id) => eng.state.getEdge(id) !== undefined) : ([] as ElementId[]);
  });
  const selectedNodeIds = computed(() => {
    void revisionTick.value;
    const eng = engineInstance.value;
    return eng ? selectedIds.value.filter((id) => eng.state.getNode(id) !== undefined) : ([] as ElementId[]);
  });
  const canDetachSelection = computed(() => {
    void revisionTick.value;
    const eng = engineInstance.value;
    if (!eng || isReadonly.value) return false;
    return selectedIds.value.some((id) => Boolean(eng.state.getNode(id)?.groupId || eng.state.getGroup(id)?.parentId));
  });
  const handleUndo = () => engineInstance.value?.history.undo();
  const handleRedo = () => engineInstance.value?.history.redo();
  return { t, flashToast, selectedEdgeIds, selectedNodeIds, canDetachSelection, handleUndo, handleRedo };
}

export interface UseWorkbenchRuntimeParams {
  engineInstance: ShallowRef<TopoEngineInstance | null>;
  topoViewRef: Ref<TopoViewExposed | null>;
  modalsRef: Ref<{ runE2E: () => Promise<void> } | null>;
  selectedIds: ShallowRef<readonly ElementId[]>;
  themeId: Ref<'dark' | 'light'>;
  locale: Ref<BuiltinLocaleId>;
  zoneDim: Ref<string | null>;
  rendererPref: Ref<RendererPreference>;
  activeBackend: Ref<ActiveRenderBackend>;
  interactionMode: Ref<InteractionMode>;
  canUndo: Ref<boolean>;
  canRedo: Ref<boolean>;
  revisionTick: Ref<number>;
  viewportTick: Ref<number>;
  currentZoom: Ref<number>;
  lodConfig: Ref<LodThresholdConfig>;
  focusMode: Ref<boolean>;
  macroConstellation: Ref<boolean>;
  activeScenario: Ref<DemoScenarioId>;
  currentDoc: ShallowRef<TopoDocument>;
  openMenu: Ref<ToolbarMenuId | null>;
  showCommandPalette: Ref<boolean>;
  showBenchModal: Ref<boolean>;
  showCollabMode: Ref<boolean>;
  telemetrySnap: ShallowRef<TelemetrySnapshot | null>;
  flashToast: (msg: string) => void;
  stopFlowAnimation: () => void;
  disposeFlowAndTelemetry: () => void;
}

export function useWorkbenchRuntime(params: UseWorkbenchRuntimeParams) {
  const {
    engineInstance,
    topoViewRef,
    modalsRef,
    selectedIds,
    themeId,
    locale,
    zoneDim,
    rendererPref,
    activeBackend,
    interactionMode,
    canUndo,
    canRedo,
    revisionTick,
    viewportTick,
    currentZoom,
    lodConfig,
    focusMode,
    macroConstellation,
    activeScenario,
    currentDoc,
    openMenu,
    showCommandPalette,
    showBenchModal,
    showCollabMode,
    telemetrySnap,
    flashToast,
    stopFlowAnimation,
    disposeFlowAndTelemetry,
  } = params;

  let telemetryTimer = 0;
  let fitViewTimer = 0;
  let e2eTimer = 0;
  let uninstallE2EBridge: (() => void) | null = null;

  const normalizedLod = computed(() => normalizeLodThresholds(lodConfig.value));
  const activeLodTier = computed<'L0' | 'L1' | 'L2' | 'L3' | 'L3+'>(() => {
    const cfg = normalizedLod.value;
    if (currentZoom.value >= cfg.detailMinZoom) return 'L3+';
    const lv = resolveSemanticLodLevel(currentZoom.value, cfg);
    return `L${lv}` as 'L0' | 'L1' | 'L2' | 'L3';
  });

  function onViewportChange(vp: ViewportState) {
    viewportTick.value++;
    if (typeof vp.zoom === 'number' && Number.isFinite(vp.zoom)) currentZoom.value = vp.zoom;
  }

  function stepZoom(factor: number) {
    topoViewRef.value?.zoomToCenter?.(currentZoom.value * factor);
  }

  function jumpToLodTier(tier: 'L0' | 'L1' | 'L2' | 'L3' | 'L3+') {
    const cfg = normalizedLod.value;
    const target =
      tier === 'L0'
        ? Math.max(0.12, cfg.l0MaxZoom * 0.72)
        : tier === 'L1'
          ? (cfg.l0MaxZoom + cfg.l1MaxZoom) * 0.5
          : tier === 'L2'
            ? (cfg.l1MaxZoom + cfg.l2MaxZoom) * 0.5
            : tier === 'L3+'
              ? Math.min(3.0, cfg.detailMinZoom + 0.15)
              : Math.min(cfg.detailMinZoom - 0.1, Math.max(cfg.l2MaxZoom + 0.15, 1.05));
    topoViewRef.value?.zoomToCenter?.(Number(target.toFixed(2)));
  }

  function resetLodThresholds() {
    lodConfig.value = { ...DEFAULT_LOD_THRESHOLDS };
  }

  function switchDemoScenario(id: DemoScenarioId) {
    activeScenario.value = id;
    stopFlowAnimation();
    topoViewRef.value?.exitDrillDown?.();
    zoneDim.value = null;
    const isMacro = id === 'macro-constellation' || id === 'macro-constellation-icon';
    if (isMacro) {
      macroConstellation.value = true;
      focusMode.value = true;
    }
    currentDoc.value = createDemoDocumentById(id);
    revisionTick.value += 1;
    if (fitViewTimer) window.clearTimeout(fitViewTimer);
    fitViewTimer = window.setTimeout(() => {
      fitViewTimer = 0;
      topoViewRef.value?.fitView?.();
    }, 32);
    const meta = DEMO_SCENARIOS.find((s) => s.id === id);
    flashToast(
      id === 'macro-constellation-icon'
        ? '已切换至「宏观星图 · 圆形图标」：圆形图标+底部外置文案，支持 L0 星云下钻与边捆绑控制'
        : id === 'macro-constellation'
          ? '已切换至「宏观星图 (2,000+ 节点)」：滚轮缩放或点击右下角 LOD 档位可体验 L0→L3 平滑演进'
          : id === 'advanced-features'
            ? '已切换至「高级交互与聚合演示」：含 18 连线高扇出交换机、双击下钻、嵌套拖动与聚合徽章'
            : `已切换至「${meta?.label ?? id}」`
    );
  }

  function restoreDemoTopology() {
    switchDemoScenario(activeScenario.value);
  }

  function toggleMenu(id: ToolbarMenuId) {
    openMenu.value = openMenu.value === id ? null : id;
  }

  function closeMenus() {
    openMenu.value = null;
  }

  function onDocumentPointerDown(e: PointerEvent) {
    if (!openMenu.value) return;
    const target = e.target as HTMLElement | null;
    if (!target?.closest('.menu-wrap')) openMenu.value = null;
  }

  function onGlobalToolShortcut(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openMenu.value = null;
      showCommandPalette.value = !showCommandPalette.value;
      return;
    }
    if (e.key === 'Escape' && openMenu.value) {
      openMenu.value = null;
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    const key = e.key.toLowerCase();
    if (key === 'v') interactionMode.value = 'select';
    else if (key === 'h') interactionMode.value = 'pan';
    else if (key === 'c') interactionMode.value = 'connect';
  }

  function onReady(engine: TopoEngineInstance) {
    engineInstance.value = engine;
    revisionTick.value += 1;
    viewportTick.value += 1;
  }

  function onHistoryChange(state: { canUndo: boolean; canRedo: boolean }) {
    canUndo.value = state.canUndo;
    canRedo.value = state.canRedo;
    revisionTick.value += 1;
  }

  function onBackendChange(ev: { kind: ActiveRenderBackend; reason: string }) {
    activeBackend.value = ev.kind;
    if (ev.reason !== 'init') flashToast(`渲染后端切换为 ${ev.kind.toUpperCase()} (${ev.reason})`);
  }

  function onNodeClick(ev: NodeClickPayload) {
    if (ev.part === 'badge') return;
    const label = engineInstance.value?.state.getNode(ev.nodeId)?.label || ev.nodeId;
    flashToast(`点击了节点本体：${label} (${ev.nodeId})`);
  }

  function onBadgeClick(ev: BadgeClickPayload) {
    const label = engineInstance.value?.state.getNode(ev.nodeId)?.label || ev.nodeId;
    flashToast(`点击了节点角标 [${ev.badgeId}] · 所属节点：${label} (${ev.nodeId})`);
  }

  function onEdgeCreate(ev: EdgeCreatePayload) {
    revisionTick.value += 1;
    const eng = engineInstance.value;
    const srcLabel = eng?.state.getNode(ev.sourceNodeId)?.label || ev.sourceNodeId;
    const tgtLabel = eng?.state.getNode(ev.targetNodeId)?.label || ev.targetNodeId;
    flashToast(`已创建连线：${srcLabel} → ${tgtLabel}`);
  }

  const statsSummary = computed(() => {
    void revisionTick.value;
    const eng = engineInstance.value;
    if (!eng) return { nodes: 0, edges: 0, groups: 0, activeView: '__none__' };
    const doc = eng.getDocument();
    return {
      nodes: doc.graph.nodes.length,
      edges: doc.graph.edges.length,
      groups: doc.groups.length,
      activeView: doc.activeView,
    };
  });

  onMounted(() => {
    window.addEventListener('keydown', onGlobalToolShortcut);
    window.addEventListener('pointerdown', onDocumentPointerDown);
    telemetryTimer = window.setInterval(() => {
      telemetrySnap.value = topoViewRef.value?.getTelemetrySnapshot?.() ?? null;
    }, 1000);

    uninstallE2EBridge = installE2EBridge({
      getEngine: () => engineInstance.value,
      getActiveBackend: () => activeBackend.value,
      getLocale: () => locale.value,
      getThemeId: () => themeId.value,
      getZoneDim: () => zoneDim.value,
      getSelection: () => selectedIds.value,
      getInteractionMode: () => interactionMode.value,
      setInteractionMode: (mode) => {
        interactionMode.value = mode;
      },
      getSceneMetrics: () => topoViewRef.value?.getSceneMetrics?.() ?? null,
      worldToScreen: (pt) => topoViewRef.value?.worldToScreen?.(pt) ?? pt,
      getTelemetrySnapshot: () => topoViewRef.value?.getTelemetrySnapshot?.() ?? null,
      setRenderer: (pref) => {
        rendererPref.value = pref;
        topoViewRef.value?.setRenderer?.(pref);
      },
      setLocale: (loc) => {
        locale.value = loc;
      },
      setTheme: (theme) => {
        themeId.value = theme;
      },
      setCamera: (next) => {
        topoViewRef.value?.setCamera?.(next);
        viewportTick.value += 1;
      },
      fitView: () => {
        topoViewRef.value?.fitView?.();
        viewportTick.value += 1;
      },
      exportFullGraphPng: (opts) => topoViewRef.value?.exportFullGraphPng?.(opts) ?? Promise.resolve(null),
      notifyDataChanged: () => {
        revisionTick.value += 1;
        viewportTick.value += 1;
      },
    });

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('e2e') === '1') {
      showBenchModal.value = true;
      if (e2eTimer) window.clearTimeout(e2eTimer);
      e2eTimer = window.setTimeout(() => {
        e2eTimer = 0;
        void modalsRef.value?.runE2E();
      }, 300);
    } else if (urlParams.get('collab') === '1') {
      showCollabMode.value = true;
    }
  });

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onGlobalToolShortcut);
    window.removeEventListener('pointerdown', onDocumentPointerDown);
    window.clearInterval(telemetryTimer);
    if (fitViewTimer) {
      window.clearTimeout(fitViewTimer);
      fitViewTimer = 0;
    }
    if (e2eTimer) {
      window.clearTimeout(e2eTimer);
      e2eTimer = 0;
    }
    disposeFlowAndTelemetry();
    uninstallE2EBridge?.();
    uninstallE2EBridge = null;
  });

  return {
    normalizedLod,
    activeLodTier,
    statsSummary,
    onViewportChange,
    stepZoom,
    jumpToLodTier,
    resetLodThresholds,
    switchDemoScenario,
    restoreDemoTopology,
    toggleMenu,
    closeMenus,
    onReady,
    onHistoryChange,
    onBackendChange,
    onNodeClick,
    onBadgeClick,
    onEdgeCreate,
  };
}
