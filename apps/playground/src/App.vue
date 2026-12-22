<script setup lang="ts">
import { computed, defineAsyncComponent, ref, shallowRef } from 'vue';
import {
  createTopologyDiffPlugin,
  type BuiltinLocaleId,
  type ElementId,
  type TelemetrySnapshot,
  type TopoEngineInstance,
} from '@nova-cbb/topo-core';
import { createPathfinderPlugin } from '@nova-cbb/topo-plugin-pathfinder';
import { createLegendFilterPlugin } from '@nova-cbb/topo-plugin-legend-filter';
import { itNetPack } from '@nova-cbb/topo-preset-itnet';
import {
  DEMO_SCENARIOS,
  createDemoDocumentById,
  type DemoScenarioId,
} from './demo-scenarios';
import {
  DEFAULT_LOD_THRESHOLDS,
  DEFAULT_VIEW_3D_CONFIG,
  TopoView,
  type ActiveRenderBackend,
  type InteractionMode,
  type LodThresholdConfig,
  type RendererPreference,
  type View3DConfig,
  type ViewMode,
  type WheelMode,
} from '@nova-cbb/topo-vue';
import ContextMenu from './ContextMenu.vue';
import UiIcon from './UiIcon.vue';
import HelpAndBenchModals from './components/HelpAndBenchModals.vue';
import TacticalPlotDock from './components/TacticalPlotDock.vue';
import VisibilityPanel from './components/VisibilityPanel.vue';
import View3DControls from './components/View3DControls.vue';
import { LAYOUT_OPTIONS, type ToolbarMenuId, type TopoViewExposed } from './types';
import { useFlowAndAnalysis } from './composables/useFlowAndAnalysis';
import { useGraphOperations } from './composables/useGraphOperations';
import { useContextMenuActions } from './composables/useContextMenuActions';
import { useTacticalPlotting } from './composables/useTacticalPlotting';
import { MINIMAP_H, MINIMAP_W, useWorkbenchPanels } from './composables/useWorkbenchPanels';
import { useWorkbenchCoreHelpers, useWorkbenchRuntime } from './composables/useWorkbenchRuntime';

const CollabSplitDemo = defineAsyncComponent(() => import('./CollabSplitDemo.vue'));
const CommandPalette = defineAsyncComponent(() => import('./CommandPalette.vue'));

const engineInstance = shallowRef<TopoEngineInstance | null>(null);
const topoViewRef = ref<TopoViewExposed | null>(null);
const modalsRef = ref<InstanceType<typeof HelpAndBenchModals> | null>(null);

const selectedIds = shallowRef<readonly ElementId[]>([]);
const themeId = ref<'dark' | 'light'>('light');
const zoneDim = ref<string | null>(null);
const edgeAnchorMode = ref<'edge' | 'center'>('edge');
const edgeWidthScale = ref<number>(1);
const focusMode = ref<boolean>(false);
const macroConstellation = ref<boolean>(false);
const viewMode = ref<ViewMode>('2d');
const view3dConfig = ref<View3DConfig>({ ...DEFAULT_VIEW_3D_CONFIG, mode: '2.5d' });
const showView3dControls = ref(false);
const interactionMode = ref<InteractionMode>('select');
const wheelMode = ref<WheelMode>('auto');
const rendererPref = ref<RendererPreference>('auto');
const activeBackend = ref<ActiveRenderBackend>('canvas2d');
const locale = ref<BuiltinLocaleId>('zh-CN');
const exportScale = ref<number>(2);
const isReadonly = ref(false);
const canUndo = ref(false);
const canRedo = ref(false);
const revisionTick = ref(0);
const viewportTick = ref(0);
const currentZoom = ref(1);
const lodConfig = ref<LodThresholdConfig>({ ...DEFAULT_LOD_THRESHOLDS });
const autoGroupCollapseOnZoom = ref(false);

const showHelpModal = ref(false);
const showBenchModal = ref(false);
const showCollabMode = ref(false);
const showCommandPalette = ref(false);
const showInspector = ref(false);
const showVisibilityPanel = ref(false);
const showMinimap = ref(true);
const showLodJumpers = ref(false);
const toastMessage = ref('');
const telemetrySnap = shallowRef<TelemetrySnapshot | null>(null);
const openMenu = ref<ToolbarMenuId | null>(null);

let dynamicCounter = 1;
const nextDynamicIndex = () => dynamicCounter++;

const { t, flashToast, selectedEdgeIds, selectedNodeIds, canDetachSelection, handleUndo, handleRedo } =
  useWorkbenchCoreHelpers({ engineInstance, selectedIds, isReadonly, revisionTick, locale, toastMessage });

const {
  tacticalPlotPlugin,
  showTacticalDock,
  tacticalPlots,
  tacticalTool,
  tacticalFaction,
  selectedPlot,
  persistTacticalPlots,
  defaultDashed,
  defaultAnimated,
  defaultMarkerIcon,
  labelInputFocusTick,
  toggleTacticalDock,
  togglePersistTacticalPlots,
  selectPlotTool,
  setFaction,
  updateSelectedPlot,
  deleteSelectedPlot,
  clearAllPlots,
  undoPlot,
  redoPlot,
  loadRedBlueDemoPreset,
} = useTacticalPlotting({ engineInstance, flashToast });

const {
  searchQuery,
  disabledLegendKeys,
  analysisHighlight,
  analysisSummary,
  flowAnim,
  flowPlaying,
  liveTelemetryActive,
  liveTelemetryVersion,
  diffBaseline,
  diffActive,
  diffSummaryText,
  getLegendSwatchColor,
  legendItems,
  toggleLegendKey,
  activeLenses,
  searchResults,
  handleSelectSearchHit,
  handleRunNHop,
  handleRunShortestPath,
  clearAnalysisHighlight,
  startFlowAnimation,
  stepFlow,
  toggleFlowPlay,
  stopFlowAnimation,
  toggleLiveTelemetry,
  captureDiffBaseline,
  toggleDiffCompare,
  clearDiffOverlay,
  inspectHover,
  disposeFlowAndTelemetry,
} = useFlowAndAnalysis({
  engineInstance,
  topoViewRef,
  selectedIds,
  selectedNodeIds,
  revisionTick,
  locale,
  t,
  flashToast,
});

const {
  selectedLayout,
  toggleEdgeAnchorMode,
  handleRunLayout,
  handleRunSelectionLayout,
  handleRunIncrementalLayout,
  handleDemoIncrementalAdd,
  handleSimulatePrivateAiLayout,
  handleCreateGroup,
  handleDetachFromGroup,
  handleApplyEdgeStyle,
  handleToggleAllGroups,
  handleInjectAlarmDevice,
  handleExportSvg,
  handleExportPng,
} = useGraphOperations({
  engineInstance,
  topoViewRef,
  selectedIds,
  selectedNodeIds,
  selectedEdgeIds,
  isReadonly,
  zoneDim,
  edgeAnchorMode,
  exportScale,
  revisionTick,
  telemetrySnap,
  nextDynamicIndex,
  flashToast,
});

const { ctxMenu, onCanvasContextMenu, handleContextMenuAction, handleContextMenuReopen } = useContextMenuActions({
  engineInstance,
  topoViewRef,
  selectedIds,
  selectedNodeIds,
  edgeAnchorMode,
  canUndo,
  canRedo,
  isReadonly,
  revisionTick,
  nextDynamicIndex,
  t,
  flashToast,
  handleUndo,
  handleRedo,
  handleRunNHop,
  startFlowAnimation,
  handleRunSelectionLayout,
  handleRunIncrementalLayout,
  handleDetachFromGroup,
  handleCreateGroup,
  handleApplyEdgeStyle,
});

const {
  playgroundOpsPlugin,
  selectedPrimaryDetail,
  commandPaletteItems,
  executeCommandPaletteItem,
  minimapProj,
  onMinimapDown,
  onMinimapMove,
  onMinimapUp,
} = useWorkbenchPanels({
  engineInstance,
  topoViewRef,
  selectedIds,
  selectedNodeIds,
  themeId,
  locale,
  revisionTick,
  viewportTick,
  liveTelemetryActive,
  liveTelemetryVersion,
  diffBaseline,
  diffActive,
  diffSummaryText,
  analysisHighlight,
  flashToast,
  toggleLiveTelemetry,
  captureDiffBaseline,
  toggleDiffCompare,
  clearDiffOverlay,
  handleRunNHop,
  handleRunShortestPath,
});

const engineOptions = {
  domainPacks: [itNetPack],
  plugins: [
    createPathfinderPlugin(),
    createLegendFilterPlugin(),
    createTopologyDiffPlugin(),
    tacticalPlotPlugin,
    playgroundOpsPlugin,
  ],
};
const activeScenario = ref<DemoScenarioId>('itnet-default');
const currentDoc = shallowRef(createDemoDocumentById(activeScenario.value));

const {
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
} = useWorkbenchRuntime({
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
});

const hiddenElementsCount = computed(() => {
  void revisionTick.value;
  const eng = engineInstance.value;
  if (!eng) return 0;
  const h = eng.visibility.getHiddenIds();
  return h.nodes.length + h.groups.length;
});

function handleShowAllHidden() {
  const eng = engineInstance.value;
  if (!eng || isReadonly.value) return;
  eng.visibility.showAll();
  revisionTick.value += 1;
  flashToast('已显示全部隐藏元素');
}

const macroAlertIds = computed<ElementId[]>(() => {
  void revisionTick.value;
  if (!macroConstellation.value) return [];
  const eng = engineInstance.value;
  if (!eng) return [];
  const ids: ElementId[] = [];
  for (const n of eng.getDocument().graph.nodes) {
    const st = String(n.attrs?.status ?? '').toLowerCase();
    const sev = String(n.attrs?.severity ?? '').toLowerCase();
    if (st === 'down' || st === 'error' || sev === 'critical' || n.attrs?.alarm === true) {
      ids.push(n.id);
    }
  }
  return ids;
});

const macroAlertCursor = ref(0);
function focusNextMacroAlert() {
  const ids = macroAlertIds.value;
  if (ids.length === 0) {
    flashToast('当前拓扑无故障节点');
    return;
  }
  const idx = macroAlertCursor.value % ids.length;
  const targetId = ids[idx]!;
  macroAlertCursor.value = (idx + 1) % ids.length;
  topoViewRef.value?.exitDrillDown?.();
  selectedIds.value = [targetId];
  topoViewRef.value?.focusNode?.(targetId, 1.12, { animate: true, durationMs: 380 });
  const label = engineInstance.value?.state.getNode(targetId)?.label ?? targetId;
  flashToast(`已定位故障 (${idx + 1}/${ids.length})：${label}`);
}

function toggleViewMode25D() {
  if (viewMode.value === '2.5d') {
    viewMode.value = '2d';
    showView3dControls.value = false;
    flashToast('已切换回 2D 平面视角');
  } else {
    viewMode.value = '2.5d';
    showView3dControls.value = true;
    flashToast('已切换至 2.5D 立体视角：支持等轴测地台、立牌节点与 3D 飞线');
  }
}
</script>

<template>
  <CollabSplitDemo
    v-if="showCollabMode"
    :theme="themeId"
    :renderer="rendererPref"
    :locale="locale"
    @exit="showCollabMode = false"
  />
  <div v-else class="workbench" :class="themeId === 'light' ? 'is-light' : 'is-dark'">
    <header class="toolbar">
      <div class="brand">
        <span class="dot"></span>
        <strong>TopoKit</strong>
        <select
          class="menu-select"
          style="max-width: 170px; height: 26px; font-size: 12px;"
          :value="activeScenario"
          title="切换演示拓扑场景"
          @change="switchDemoScenario(($event.target as HTMLSelectElement).value as DemoScenarioId)"
        >
          <option v-for="sc in DEMO_SCENARIOS" :key="sc.id" :value="sc.id" :title="sc.description">
            {{ sc.label }}
          </option>
        </select>
        <div class="search-box">
          <input v-model="searchQuery" type="text" :placeholder="t('search.placeholder')" />
          <ul v-if="searchResults.length > 0" class="search-dropdown">
            <li v-for="hit in searchResults" :key="`${hit.kind}:${hit.id}`" @click="handleSelectSearchHit(hit)">
              <span class="hit-kind">{{ t(`search.kind.${hit.kind}`) }}</span>
              <strong>{{ hit.label }}</strong>
              <code>{{ hit.id }}</code>
            </li>
          </ul>
        </div>
      </div>

      <div class="controls">
        <div class="btn-group" role="group" :aria-label="t('mode.select')">
          <button type="button" :class="{ accent: interactionMode === 'select' }" :title="t('mode.selectTitle')" @click="interactionMode = 'select'">
            <UiIcon name="cursor" :size="13" /><span>{{ t('mode.select') }}</span>
          </button>
          <button type="button" :class="{ accent: interactionMode === 'pan' }" :title="t('mode.panTitle')" @click="interactionMode = 'pan'">
            <UiIcon name="hand" :size="13" /><span>{{ t('mode.pan') }}</span>
          </button>
          <button type="button" :disabled="isReadonly" :class="{ accent: interactionMode === 'connect' }" :title="t('mode.connectTitle')" @click="interactionMode = 'connect'">
            <UiIcon name="route" :size="13" /><span>{{ t('mode.connect') }}</span>
          </button>
        </div>

        <div class="btn-group" role="group">
          <button type="button" :disabled="!canUndo || isReadonly" title="⌘Z" @click="handleUndo"><UiIcon name="undo" :size="13" /><span>{{ t('history.undo') }}</span></button>
          <button type="button" :disabled="!canRedo || isReadonly" title="⇧⌘Z" @click="handleRedo"><UiIcon name="redo" :size="13" /><span>{{ t('history.redo') }}</span></button>
          <button type="button" :title="t('history.fitTitle')" @click="topoViewRef?.fitView?.()"><UiIcon name="fit" :size="13" /><span>{{ t('history.fit') }}</span></button>
          <button
            type="button"
            :class="{ accent: focusMode }"
            title="焦点隔离模式：悬停或选中节点/连线时自动压暗无关元素"
            @click="focusMode = !focusMode; flashToast(focusMode ? '已开启焦点隔离模式：悬停/选中元素可仅聚焦 1 跳链路' : '已关闭焦点隔离模式')"
          >
            <UiIcon name="target" :size="13" /><span>焦点隔离</span>
          </button>
          <button
            type="button"
            :class="{ accent: macroConstellation }"
            title="宏观星图模式：L0 聚簇星云气泡 + 跨簇边捆绑 + 密度自适应衰减 + 视觉逃逸（滚轮缩放可平滑过渡至 L1~L3）"
            @click="macroConstellation = !macroConstellation; flashToast(macroConstellation ? '已开启宏观星图模式：L0 聚簇星云 + 跨簇边捆绑 + 视觉逃逸' : '已切换为标准全量渲染模式')"
          >
            <UiIcon name="sparkle" :size="13" /><span>宏观星图</span>
          </button>
          <button
            type="button"
            :class="{ accent: showTacticalDock || tacticalPlots.length > 0 }"
            title="红蓝对抗战术标绘：在拓扑图上绘制突击箭头、椭圆区域、防线框、插旗与战术点标"
            @click="toggleTacticalDock"
          >
            <UiIcon name="pin" :size="13" /><span>红蓝标绘{{ tacticalPlots.length ? ` (${tacticalPlots.length})` : '' }}</span>
          </button>
          <button
            type="button"
            :class="{ accent: viewMode === '2.5d' }"
            title="切换 2D / 2.5D 立体视角（等轴测地台、浮空立牌节点与 3D 飞线）"
            @click="toggleViewMode25D"
          >
            <UiIcon name="layout" :size="13" /><span>{{ viewMode === '2.5d' ? '2.5D 立体' : '2.5D 视角' }}</span>
          </button>
        </div>

        <div v-if="flowAnim" class="btn-group" role="group">
          <span class="grp-label">{{ t('flow.label', { cur: flowAnim.currentStep + 1, total: flowAnim.steps.length }) }}</span>
          <button type="button" :title="t('flow.prev')" @click="stepFlow(-1)">◀</button>
          <button type="button" class="accent" :title="flowPlaying ? t('flow.pause') : t('flow.play')" @click="toggleFlowPlay">
            <UiIcon :name="flowPlaying ? 'pause' : 'play'" :size="12" />
          </button>
          <button type="button" :title="t('flow.next')" @click="stepFlow(1)">▶</button>
          <button type="button" class="warn" :title="t('flow.stop')" @click="stopFlowAnimation"><UiIcon name="stop" :size="12" /></button>
        </div>

        <span class="toolbar-divider"></span>

        <div class="menu-wrap">
          <button type="button" class="menu-trigger" :class="{ active: openMenu === 'layout' }" @click="toggleMenu('layout')">
            <UiIcon name="layout" :size="13" /><span>{{ t('menu.layout') }}</span>
            <span v-if="selectedNodeIds.length >= 2" class="menu-badge">{{ t('menu.selectedBadge', { n: selectedNodeIds.length }) }}</span>▾
          </button>
          <div v-if="openMenu === 'layout'" class="menu-panel menu-panel-wide">
            <div class="menu-section">{{ t('menu.layoutAlgo') }}</div>
            <div class="menu-row">
              <select v-model="selectedLayout" :disabled="isReadonly" class="menu-select">
                <option v-for="opt in LAYOUT_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
              <button type="button" class="accent" :disabled="isReadonly" @click="handleRunLayout(selectedLayout); closeMenus()">{{ t('menu.layoutRunAll') }}</button>
            </div>
            <div class="menu-section">{{ t('menu.layoutLocal') }}</div>
            <button type="button" class="menu-item" :disabled="isReadonly || selectedNodeIds.length < 2" @click="handleRunSelectionLayout(selectedLayout); closeMenus()">
              <span class="ic-label"><UiIcon name="square" /><span>{{ t('menu.layoutSubgraph') }}</span></span>
              <span class="menu-hint">{{ selectedNodeIds.length >= 2 ? t('menu.layoutSubgraphHint', { n: selectedNodeIds.length }) : t('menu.layoutSubgraphNeed') }}</span>
            </button>
            <button type="button" class="menu-item" :disabled="isReadonly" @click="handleRunIncrementalLayout(); closeMenus()">
              <span class="ic-label"><UiIcon name="sparkle" /><span>{{ t('menu.layoutIncremental') }}</span></span>
              <span class="menu-hint">{{ selectedNodeIds.length ? t('menu.layoutIncrementalSel', { n: selectedNodeIds.length }) : t('menu.layoutIncrementalAuto') }}</span>
            </button>
            <button type="button" class="menu-item accent-item" :disabled="isReadonly" @click="handleDemoIncrementalAdd(); closeMenus()">
              <span class="ic-label"><UiIcon name="plus" /><span>{{ t('menu.layoutDemoAdd') }}</span></span>
              <span class="menu-hint">{{ t('menu.layoutDemoAddHint') }}</span>
            </button>
            <div class="menu-divider"></div>
            <div class="menu-section">{{ t('menu.layoutAiSection') }}</div>
            <button type="button" class="menu-item" :disabled="isReadonly" @click="handleSimulatePrivateAiLayout(); closeMenus()">
              <span class="ic-label"><UiIcon name="cpu" /><span>{{ t('menu.layoutAiDemo') }}</span></span>
              <span class="menu-hint">{{ t('menu.layoutAiHint') }}</span>
            </button>
            <div class="menu-row">
              <span class="menu-label">{{ t('menu.zoneDim') }}</span>
              <select class="menu-select" :value="zoneDim ?? ''" @change="zoneDim = ($event.target as HTMLSelectElement).value || null; closeMenus()">
                <option value="">{{ t('zone.none') }}</option>
                <option value="securityDomain">{{ t('zone.securityDomain') }}</option>
                <option value="subnet">{{ t('zone.subnet') }}</option>
                <option value="deviceType">{{ t('zone.deviceType') }}</option>
              </select>
            </div>
          </div>
        </div>

        <div class="menu-wrap">
          <button type="button" class="menu-trigger" :class="{ active: openMenu === 'edit' }" @click="toggleMenu('edit')">
            <UiIcon name="edit" :size="13" /><span>{{ t('menu.edit') }}</span>
          </button>
          <div v-if="openMenu === 'edit'" class="menu-panel menu-panel-wide">
            <div class="menu-section">{{ t('menu.editNodes') }}</div>
            <button type="button" class="menu-item accent-item" :disabled="isReadonly" @click="handleInjectAlarmDevice(); closeMenus()">
              <span class="ic-label"><UiIcon name="zap" /><span>{{ t('menu.injectAlarm') }}</span></span>
              <span class="menu-hint">{{ t('menu.injectAlarmHint') }}</span>
            </button>
            <div class="menu-pills">
              <button type="button" :disabled="selectedIds.length === 0 || isReadonly" @click="handleCreateGroup(); closeMenus()">{{ t('menu.createGroup', { n: selectedIds.length }) }}</button>
              <button type="button" :disabled="!canDetachSelection" @click="handleDetachFromGroup(); closeMenus()">{{ t('menu.detachGroup') }}</button>
              <button type="button" @click="handleToggleAllGroups(true); closeMenus()">{{ t('menu.collapseAll') }}</button>
              <button type="button" @click="handleToggleAllGroups(false); closeMenus()">{{ t('menu.expandAll') }}</button>
            </div>
            <button type="button" class="menu-item" @click="showVisibilityPanel = !showVisibilityPanel; closeMenus()">
              <span class="ic-label"><UiIcon :name="hiddenElementsCount > 0 ? 'eye-off' : 'eye'" /><span>节点 / 分组显隐管理</span></span>
              <span class="menu-hint">{{ hiddenElementsCount > 0 ? `${hiddenElementsCount} 隐藏` : '面板' }}</span>
            </button>
            <div class="menu-divider"></div>
            <div class="menu-section">{{ selectedEdgeIds.length ? t('menu.edgeStyleSel', { n: selectedEdgeIds.length }) : t('menu.edgeStyleAll') }}</div>
            <div class="menu-pills">
              <button type="button" :disabled="isReadonly" @click="handleApplyEdgeStyle('auto-curve'); closeMenus()">{{ t('edge.curve') }}</button>
              <button type="button" :disabled="isReadonly" @click="handleApplyEdgeStyle('straight'); closeMenus()">{{ t('edge.straight') }}</button>
              <button type="button" :disabled="isReadonly" @click="handleApplyEdgeStyle('orthogonal'); closeMenus()">{{ t('edge.orthogonal') }}</button>
              <button type="button" :disabled="isReadonly" @click="handleApplyEdgeStyle('sharp-polyline'); closeMenus()">{{ t('edge.sharp') }}</button>
            </div>
            <button type="button" class="menu-item" @click="toggleEdgeAnchorMode()">
              <span class="ic-label"><UiIcon name="target" /><span>{{ t('menu.edgeAnchor') }}</span></span>
              <span class="menu-hint">{{ edgeAnchorMode === 'edge' ? t('edge.anchorEdge') : t('edge.anchorCenter') }}</span>
            </button>
            <div class="menu-row" style="gap: 8px; padding-top: 4px;">
              <span class="menu-label" style="white-space: nowrap;">全局线宽</span>
              <input
                v-model.number="edgeWidthScale"
                type="range"
                min="0.4"
                max="3.0"
                step="0.1"
                style="flex: 1; accent-color: #38bdf8; cursor: pointer;"
                title="按比例调节全图连线与箭头粗细"
              />
              <button
                type="button"
                style="min-width: 40px; padding: 2px 6px; font-size: 11px;"
                title="点击恢复默认 1.0x"
                @click="edgeWidthScale = 1"
              >
                {{ edgeWidthScale.toFixed(1) }}x
              </button>
            </div>
          </div>
        </div>

        <div class="menu-wrap">
          <button type="button" class="menu-trigger" :class="{ active: openMenu === 'analyze', accent: Boolean(flowAnim) || analysisHighlight.size > 0 }" @click="toggleMenu('analyze')">
            <UiIcon name="activity" :size="13" /><span>{{ t('menu.analyze') }}</span>
          </button>
          <div v-if="openMenu === 'analyze'" class="menu-panel">
            <div class="menu-section">{{ t('menu.analyzeFlow') }}</div>
            <button v-if="!flowAnim" type="button" class="menu-item accent-item" @click="startFlowAnimation(); closeMenus()">
              <span class="ic-label"><UiIcon name="play" /><span>{{ t('menu.startFlow') }}</span></span>
              <span class="menu-hint">{{ t('menu.startFlowHint') }}</span>
            </button>
            <button v-else type="button" class="menu-item warn-item" @click="stopFlowAnimation(); closeMenus()">
              <span class="ic-label"><UiIcon name="stop" /><span>{{ t('menu.stopFlow') }}</span></span>
            </button>
            <button type="button" class="menu-item" :disabled="selectedNodeIds.length === 0" @click="handleRunNHop(); closeMenus()">
              <span class="ic-label"><UiIcon name="search" /><span>{{ t('menu.nhop') }}</span></span>
              <span class="menu-hint">{{ t('menu.nhopHint') }}</span>
            </button>
            <button type="button" class="menu-item" :disabled="selectedNodeIds.length < 2" @click="handleRunShortestPath(); closeMenus()">
              <span class="ic-label"><UiIcon name="route" /><span>{{ t('menu.shortestPath') }}</span></span>
              <span class="menu-hint">{{ t('menu.shortestPathHint') }}</span>
            </button>
            <button v-if="analysisHighlight.size > 0" type="button" class="menu-item warn-item" @click="clearAnalysisHighlight(); closeMenus()">
              <span class="ic-label"><UiIcon name="x" /><span>{{ t('menu.clearHighlight') }}</span></span>
            </button>
            <div class="menu-divider"></div>
            <div class="menu-section">企业级微内核与实时监控</div>
            <button type="button" class="menu-item" @click="showCommandPalette = true; closeMenus()">
              <span class="ic-label"><UiIcon name="sliders" /><span>命令面板 (插件总线)</span></span>
              <span class="menu-hint">⌘K</span>
            </button>
            <button type="button" class="menu-item" :class="{ 'accent-item': liveTelemetryActive }" @click="toggleLiveTelemetry(); closeMenus()">
              <span class="ic-label"><UiIcon :name="liveTelemetryActive ? 'stop' : 'zap'" /><span>{{ liveTelemetryActive ? '停止实时遥测 (2Hz)' : '模拟高频实时遥测 (2Hz)' }}</span></span>
              <span class="menu-hint">{{ liveTelemetryActive ? `v${liveTelemetryVersion}` : '零历史' }}</span>
            </button>
            <button type="button" class="menu-item" @click="captureDiffBaseline(); closeMenus()">
              <span class="ic-label"><UiIcon name="pin" /><span>记录拓扑基线快照</span></span>
              <span class="menu-hint">{{ diffBaseline ? '已记录' : 'Diff' }}</span>
            </button>
            <button type="button" class="menu-item" :class="{ 'warn-item': diffActive }" :disabled="!diffBaseline" @click="toggleDiffCompare(); closeMenus()">
              <span class="ic-label"><UiIcon :name="diffActive ? 'x' : 'diff'" /><span>{{ diffActive ? '清除拓扑 Diff 叠层' : '对比拓扑 Diff 差异' }}</span></span>
              <span class="menu-hint">{{ diffSummaryText || '+/~/-' }}</span>
            </button>
            <div class="menu-divider"></div>
            <div class="menu-section">{{ t('menu.advancedDemo') }}</div>
            <button type="button" class="menu-item" @click="showCollabMode = true; closeMenus()">
              <span class="ic-label"><UiIcon name="users" /><span>{{ t('menu.collab') }}</span></span>
              <span class="menu-hint">CRDT</span>
            </button>
            <button type="button" class="menu-item" @click="showBenchModal = true; closeMenus()">
              <span class="ic-label"><UiIcon name="activity" /><span>{{ t('menu.bench') }}</span></span>
              <span class="menu-hint">{{ t('menu.benchHint') }}</span>
            </button>
          </div>
        </div>

        <div class="menu-wrap">
          <button type="button" class="menu-trigger" :class="{ active: openMenu === 'export' }" @click="toggleMenu('export')">
            <UiIcon name="download" :size="13" /><span>{{ t('menu.export') }}</span>
          </button>
          <div v-if="openMenu === 'export'" class="menu-panel">
            <div class="menu-section">{{ t('menu.exportSection') }}</div>
            <button type="button" class="menu-item" @click="handleExportSvg(); closeMenus()">
              <span class="ic-label"><UiIcon name="fit" /><span>{{ t('menu.exportSvg') }}</span></span>
              <span class="menu-hint">{{ t('menu.exportSvgHint') }}</span>
            </button>
            <div class="menu-row">
              <span class="menu-label">{{ t('menu.pngScale') }}</span>
              <select v-model.number="exportScale" class="menu-select">
                <option :value="1">{{ t('menu.png1x') }}</option>
                <option :value="2">{{ t('menu.png2x') }}</option>
                <option :value="4">{{ t('menu.png4x') }}</option>
              </select>
            </div>
            <button type="button" class="menu-item accent-item" @click="handleExportPng(); closeMenus()">
              <span class="ic-label"><UiIcon name="image" /><span>{{ t('menu.exportPng') }}</span></span>
              <span class="menu-hint">{{ exportScale }}x</span>
            </button>
          </div>
        </div>

        <div class="menu-wrap">
          <button type="button" class="menu-trigger" :class="{ active: openMenu === 'settings' }" @click="toggleMenu('settings')">
            <UiIcon name="settings" :size="13" /><span>{{ t('menu.settings') }}</span>
          </button>
          <div v-if="openMenu === 'settings'" class="menu-panel menu-panel-right menu-panel-wide">
            <div class="menu-section">{{ t('menu.gestureRender') }}</div>
            <div class="menu-row">
              <span class="menu-label">{{ t('menu.wheelMode') }}</span>
              <select v-model="wheelMode" class="menu-select">
                <option value="auto">{{ t('wheel.auto') }}</option>
                <option value="zoom">{{ t('wheel.zoom') }}</option>
                <option value="pan">{{ t('wheel.pan') }}</option>
              </select>
            </div>
            <div class="menu-row">
              <span class="menu-label">{{ t('menu.renderer') }}</span>
              <select v-model="rendererPref" class="menu-select">
                <option value="auto">Auto ({{ activeBackend.toUpperCase() }})</option>
                <option value="webgl2">WebGL2</option>
                <option value="canvas2d">Canvas2D</option>
              </select>
            </div>
            <div class="menu-divider"></div>
            <div class="menu-section">{{ t('menu.uiMode') }}</div>
            <div class="menu-pills">
              <button type="button" @click="themeId = themeId === 'dark' ? 'light' : 'dark'">
                {{ themeId === 'dark' ? t('menu.themeDark') : t('menu.themeLight') }}
              </button>
              <button type="button" @click="locale = locale === 'zh-CN' ? 'en-US' : 'zh-CN'">{{ t('menu.langLabel') }}</button>
            </div>
            <label class="menu-check-row"><input v-model="isReadonly" type="checkbox" /><span>{{ t('menu.readonly') }}</span></label>
            <div class="menu-divider"></div>
            <div class="menu-section">{{ t('menu.lodSection') }}</div>
            <label class="menu-check-row"><input v-model="autoGroupCollapseOnZoom" type="checkbox" /><span>{{ t('menu.autoGroupCollapse') }}</span></label>
            <div class="lod-grid">
              <label class="lod-field"><span>{{ t('lod.l0Max') }}</span><input v-model.number="lodConfig.l0MaxZoom" type="number" step="0.05" min="0.1" max="2.0" /></label>
              <label class="lod-field"><span>{{ t('lod.l1Max') }}</span><input v-model.number="lodConfig.l1MaxZoom" type="number" step="0.05" min="0.15" max="2.5" /></label>
              <label class="lod-field"><span>{{ t('lod.l2Max') }}</span><input v-model.number="lodConfig.l2MaxZoom" type="number" step="0.05" min="0.2" max="3.0" /></label>
              <label class="lod-field"><span>{{ t('lod.detailMin') }}</span><input v-model.number="lodConfig.detailMinZoom" type="number" step="0.05" min="0.5" max="3.5" /></label>
            </div>
            <button type="button" class="menu-item" @click="resetLodThresholds">
              <span class="ic-label"><UiIcon name="reset" /><span>{{ t('lod.reset') }}</span></span>
            </button>
            <div class="menu-divider"></div>
            <button type="button" class="menu-item" @click="restoreDemoTopology(); closeMenus()">
              <span class="ic-label"><UiIcon name="reset" /><span>{{ t('menu.restoreDemo') }}</span></span>
            </button>
            <button type="button" class="menu-item accent-item" @click="showHelpModal = true; closeMenus()">
              <span class="ic-label"><UiIcon name="help" /><span>{{ t('menu.help') }}</span></span>
            </button>
          </div>
        </div>

        <button type="button" class="cmd-trigger-btn" title="命令面板 (⌘K / Ctrl+K)" @click="showCommandPalette = true; closeMenus()">⌘K</button>
        <button type="button" class="cmd-trigger-btn" :class="{ active: showInspector }" :title="showInspector ? '收起详情面板' : '展开详情与运行状态'" @click="showInspector = !showInspector">
          <UiIcon name="info" :size="13" /><span>{{ selectedPrimaryDetail ? '属性' : '详情' }}</span>
        </button>
      </div>
    </header>

    <main class="stage">
      <TopoView
        ref="topoViewRef"
        :document="currentDoc"
        :engine-options="engineOptions"
        :theme="themeId"
        :zone-dimension="zoneDim"
        :edge-anchor-mode="edgeAnchorMode"
        :edge-width-scale="edgeWidthScale"
        :focus-mode="focusMode"
        :macro-constellation="macroConstellation"
        :view-mode="viewMode"
        :view3d-config="view3dConfig"
        :flow-animation="flowAnim"
        :interaction-mode="interactionMode"
        :connectable="true"
        :wheel-mode="wheelMode"
        :renderer="rendererPref"
        :locale="locale"
        :readonly="isReadonly"
        :lod-config="lodConfig"
        :min-zoom="0.05"
        :auto-group-collapse-on-zoom="autoGroupCollapseOnZoom"
        :lenses="activeLenses"
        v-model:selection="selectedIds"
        @ready="onReady"
        @history-change="onHistoryChange"
        @viewport-change="onViewportChange"
        @change="revisionTick++"
        @backend-change="onBackendChange"
        @node-click="onNodeClick"
        @badge-click="onBadgeClick"
        @edge-create="onEdgeCreate"
        @contextmenu="onCanvasContextMenu"
      >
        <template #tooltip="{ target }">
          <div v-if="inspectHover(target)" class="tooltip-card">
            <div class="tt-head">
              <span class="tt-badge">{{ inspectHover(target)!.badge }}</span>
              <strong>{{ inspectHover(target)!.title }}</strong>
            </div>
            <div v-for="[k, v] in inspectHover(target)!.rows" :key="k" class="tt-row">
              <span>{{ k }}</span><code>{{ v }}</code>
            </div>
          </div>
        </template>
      </TopoView>

      <TacticalPlotDock
        v-if="showTacticalDock"
        :light="themeId === 'light'"
        :active-tool="tacticalTool"
        :faction="tacticalFaction"
        :dashed="defaultDashed"
        :animated="defaultAnimated"
        :marker-icon="defaultMarkerIcon"
        :persist-to-doc="persistTacticalPlots"
        :selected-plot="selectedPlot"
        :plot-count="tacticalPlots.length"
        :focus-label-tick="labelInputFocusTick"
        @select-tool="selectPlotTool"
        @set-faction="setFaction"
        @update:dashed="defaultDashed = $event"
        @update:animated="defaultAnimated = $event"
        @update:marker-icon="defaultMarkerIcon = $event"
        @toggle-persist="togglePersistTacticalPlots"
        @undo-plot="undoPlot"
        @redo-plot="redoPlot"
        @update-selected="updateSelectedPlot"
        @delete-selected="deleteSelectedPlot"
        @load-preset="loadRedBlueDemoPreset"
        @clear-all="clearAllPlots"
        @close="toggleTacticalDock"
      />

      <VisibilityPanel
        v-if="showVisibilityPanel"
        :engine="engineInstance"
        :revision-tick="revisionTick"
        :light="themeId === 'light'"
        :readonly="isReadonly"
        @changed="revisionTick++"
        @close="showVisibilityPanel = false"
      />

      <View3DControls
        v-if="viewMode === '2.5d' && showView3dControls"
        :config="view3dConfig"
        :light="themeId === 'light'"
        :offset-left="showVisibilityPanel ? 292 : 12"
        @update:config="view3dConfig = $event"
        @exit-25d="toggleViewMode25D"
        @close="showView3dControls = false"
      />

      <div v-if="macroConstellation || liveTelemetryActive || diffActive || hiddenElementsCount > 0" class="mode-pills-bar">
        <span v-if="macroConstellation" class="mode-pill">
          <UiIcon name="sparkle" :size="12" /> 宏观星图 · {{ activeLodTier }} · {{ statsSummary.groups }} 簇{{ macroAlertIds.length > 0 ? ` · ${macroAlertIds.length} 故障` : '' }}
          <button v-if="macroAlertIds.length > 0" type="button" class="mode-pill-x" @click="focusNextMacroAlert">定位故障</button>
          <button type="button" class="mode-pill-x" @click="topoViewRef?.exitDrillDown?.(); topoViewRef?.fitView?.({ animate: true, durationMs: 320 })">全景</button>
          <button type="button" class="mode-pill-x" @click="macroConstellation = false">退出</button>
        </span>
        <span v-if="liveTelemetryActive" class="mode-pill live">
          <UiIcon name="zap" :size="12" /> 实时遥测 2Hz · v{{ liveTelemetryVersion }}
          <button type="button" class="mode-pill-x" @click="toggleLiveTelemetry">停止</button>
        </span>
        <span v-if="diffActive" class="mode-pill diff">
          <UiIcon name="diff" :size="12" /> Diff 对比 {{ diffSummaryText }}
          <button type="button" class="mode-pill-x" @click="clearDiffOverlay">退出</button>
        </span>
        <span v-if="hiddenElementsCount > 0" class="mode-pill">
          <UiIcon name="eye-off" :size="12" /> 已隐藏 {{ hiddenElementsCount }} 项
          <button type="button" class="mode-pill-x" @click="showVisibilityPanel = true">管理</button>
          <button v-if="!isReadonly" type="button" class="mode-pill-x" @click="handleShowAllHidden">全部显示</button>
        </span>
      </div>

      <div v-if="toastMessage || analysisSummary" class="toast-banner">
        <span>{{ toastMessage || analysisSummary }}</span>
      </div>

      <div class="legend-bar">
        <span class="legend-title">{{ t('legend.title') }}</span>
        <button
          v-for="item in legendItems"
          :key="item.key"
          type="button"
          class="legend-chip"
          :class="{ 'is-off': disabledLegendKeys.has(item.key) }"
          @click="toggleLegendKey(item.key)"
        >
          <span class="legend-swatch" :style="{ background: getLegendSwatchColor(item.tokenOrColor) }"></span>
          <span>{{ item.label }}</span><strong>{{ item.count }}</strong>
        </button>
      </div>

      <div class="lod-hud" :class="{ 'above-minimap': showMinimap && minimapProj }" role="region" :aria-label="t('lod.hudAria')">
        <button type="button" class="lod-btn" :title="t('lod.zoomOut')" @click="stepZoom(1 / 1.25)">−</button>
        <button type="button" class="lod-zoom-readout" :title="t('lod.resetZoom')" @click="topoViewRef?.zoomToCenter?.(1)">
          {{ Math.round(currentZoom * 100) }}%
        </button>
        <button type="button" class="lod-btn" :title="t('lod.zoomIn')" @click="stepZoom(1.25)">+</button>
        <div class="lod-sep"></div>
        <button type="button" class="lod-pill" :data-tier="activeLodTier" title="点击展开/收起 LOD 快捷档位" @click="showLodJumpers = !showLodJumpers">
          {{ activeLodTier }} ▾
        </button>
        <template v-if="showLodJumpers">
          <button
            v-for="tier in (['L0', 'L1', 'L2', 'L3', 'L3+'] as const)"
            :key="tier"
            type="button"
            class="lod-tier-btn"
            :class="{ active: activeLodTier === tier }"
            @click="jumpToLodTier(tier); showLodJumpers = false"
          >
            {{ tier }}
          </button>
        </template>
        <div class="lod-sep"></div>
        <button type="button" class="lod-btn" :title="showMinimap ? '收起缩略图' : '展开缩略图'" @click="showMinimap = !showMinimap">
          <UiIcon name="map" :size="13" />
        </button>
      </div>

      <aside v-if="showInspector" class="inspector">
        <div v-if="selectedPrimaryDetail" class="panel-section">
          <h4>
            <span>{{ selectedPrimaryDetail.kind }}：{{ selectedPrimaryDetail.title }}</span>
            <button type="button" class="inspector-close" @click="showInspector = false">✕</button>
          </h4>
          <div v-for="[k, v] in selectedPrimaryDetail.rows" :key="k" class="kv-row"><span>{{ k }}</span><code>{{ v }}</code></div>
        </div>
        <div class="panel-section">
          <h4>
            <span>{{ t('inspector.runtime') }}</span>
            <button v-if="!selectedPrimaryDetail" type="button" class="inspector-close" @click="showInspector = false">✕</button>
          </h4>
          <div class="kv-row"><span>{{ t('inspector.backend') }}</span><code>{{ activeBackend.toUpperCase() }}</code></div>
          <div class="kv-row"><span>{{ t('inspector.counts') }}</span><code>{{ statsSummary.nodes }} / {{ statsSummary.edges }} / {{ statsSummary.groups }}</code></div>
          <div v-if="telemetrySnap" class="kv-row">
            <span>{{ t('inspector.frameMs') }}</span>
            <code>{{ telemetrySnap.metrics.frameMs.p50.toFixed(1) }} / {{ telemetrySnap.metrics.frameMs.p95.toFixed(1) }} ms</code>
          </div>
          <div v-if="telemetrySnap" class="kv-row">
            <span>{{ t('inspector.hitMs') }}</span>
            <code>{{ telemetrySnap.metrics.hitTestMs.p95.toFixed(2) }} ms</code>
          </div>
          <div class="kv-row"><span>快捷键</span><a href="#" @click.prevent="showHelpModal = true">{{ t('inspector.helpLink') }}</a></div>
        </div>
      </aside>

      <div
        v-if="showMinimap && minimapProj"
        class="minimap-card"
        :style="{ width: `${MINIMAP_W}px`, height: `${MINIMAP_H}px` }"
        @pointerdown="onMinimapDown"
        @pointermove="onMinimapMove"
        @pointerup="onMinimapUp"
      >
        <svg :width="MINIMAP_W" :height="MINIMAP_H">
          <rect
            v-for="z in minimapProj.zones"
            :key="z.key"
            :x="z.rect.x"
            :y="z.rect.y"
            :width="z.rect.width"
            :height="z.rect.height"
            fill="rgba(56, 189, 248, 0.08)"
            stroke="rgba(148, 163, 184, 0.35)"
            stroke-width="1"
          />
          <path v-if="minimapProj.nodesPath" :d="minimapProj.nodesPath" fill="#94A3B8" />
          <template v-if="selectedIds.length > 0">
            <rect
              v-for="n in minimapProj.nodes.filter(item => selectedIds.includes(item.id))"
              :key="n.id"
              :x="n.rect.x"
              :y="n.rect.y"
              :width="n.rect.width"
              :height="n.rect.height"
              rx="1.5"
              fill="#38BDF8"
            />
          </template>
          <rect
            :x="minimapProj.viewportRect.x"
            :y="minimapProj.viewportRect.y"
            :width="minimapProj.viewportRect.width"
            :height="minimapProj.viewportRect.height"
            fill="rgba(244, 63, 94, 0.12)"
            stroke="#F43F5E"
            stroke-width="1.4"
          />
        </svg>
        <span class="minimap-tag">缩略导航</span>
      </div>

      <ContextMenu
        :state="ctxMenu"
        :light="themeId === 'light'"
        :locale="locale"
        @action="handleContextMenuAction"
        @close="ctxMenu.visible = false"
        @reopen="handleContextMenuReopen"
      />

      <CommandPalette
        v-if="showCommandPalette"
        :visible="showCommandPalette"
        :light="themeId === 'light'"
        :items="commandPaletteItems"
        @execute="executeCommandPaletteItem"
        @close="showCommandPalette = false"
      />

      <HelpAndBenchModals
        ref="modalsRef"
        :show-help="showHelpModal"
        :show-bench="showBenchModal"
        :light="themeId === 'light'"
        :renderer-pref="rendererPref"
        :theme-id="themeId"
        :locale="locale"
        :get-telemetry-snapshot="() => topoViewRef?.getTelemetrySnapshot?.() ?? null"
        @close-help="showHelpModal = false"
        @close-bench="showBenchModal = false"
        @restore-demo="restoreDemoTopology"
        @toast="flashToast"
      />
    </main>
  </div>
</template>

<style scoped src="./styles/app.css"></style>
