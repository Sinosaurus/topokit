<script setup lang="ts">
import { defineAsyncComponent, ref, shallowRef } from 'vue';
import {
  createTopologyDiffPlugin,
  type BuiltinLocaleId,
  type ElementId,
  type TelemetrySnapshot,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import { createPathfinderPlugin } from '@kaiyangjs/plugin-pathfinder';
import { createLegendFilterPlugin } from '@kaiyangjs/plugin-legend-filter';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { DEMO_SCENARIOS, createDemoDocumentById, type DemoScenarioId } from './demo-scenarios';
import { iconLabelBelowPack } from './macro-constellation-scenario';
import {
  DEFAULT_LOD_THRESHOLDS,
  DEFAULT_VIEW_3D_CONFIG,
  TopoView,
  type ActiveRenderBackend,
  type DrillDownOptions,
  type EdgeAnimationConfig,
  type InteractionMode,
  type LodThresholdConfig,
  type RendererPreference,
  type View3DConfig,
  type ViewMode,
  type WheelMode,
} from '@kaiyangjs/vue';
import ContextMenu from './ContextMenu.vue';
import UiIcon from './UiIcon.vue';
import HelpAndBenchModals from './components/HelpAndBenchModals.vue';
import TacticalPlotDock from './components/TacticalPlotDock.vue';
import VisibilityPanel from './components/VisibilityPanel.vue';
import View3DControls from './components/View3DControls.vue';
import StageOverlays from './components/StageOverlays.vue';
import ToolbarEditAnalyzeMenus from './components/ToolbarEditAnalyzeMenus.vue';
import ToolbarExportSettings from './components/ToolbarExportSettings.vue';
import ToolbarLayoutMenu from './components/ToolbarLayoutMenu.vue';
import { type ToolbarMenuId, type TopoViewExposed } from './types';
import { useFlowAndAnalysis } from './composables/useFlowAndAnalysis';
import { useGraphOperations } from './composables/useGraphOperations';
import { useContextMenuActions } from './composables/useContextMenuActions';
import { useTacticalPlotting } from './composables/useTacticalPlotting';
import { MINIMAP_H, MINIMAP_W, useWorkbenchPanels } from './composables/useWorkbenchPanels';
import { useWorkbenchCoreHelpers, useWorkbenchRuntime } from './composables/useWorkbenchRuntime';
import { resolveInitialPlaygroundLocale } from './i18n';
import { useAppStageHelpers } from './composables/useAppStageHelpers';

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
const parallelGap = ref<number>(28);
const parallelReflowActive = ref<boolean>(false);
const parallelReflowAnims = shallowRef<Record<string, EdgeAnimationConfig>>({});
const focusMode = ref<boolean>(false);
const macroConstellation = ref<boolean>(false);
const drillDownGroupId = ref<ElementId | null>(null);
const drillDownOptions = ref<DrillDownOptions>({
  externalMode: 'aggregate',
  maxStubsPerSide: 4,
  denseEdgeThreshold: 80,
  denseEdgeMinAlpha: 0.22,
  intraEdgeBundleStrength: 0,
  fitExcludeExternalStubs: true,
});
const viewMode = ref<ViewMode>('2d');
const view3dConfig = ref<View3DConfig>({ ...DEFAULT_VIEW_3D_CONFIG, mode: '2.5d' });
const showView3dControls = ref(false);
const interactionMode = ref<InteractionMode>('select');
const wheelMode = ref<WheelMode>('auto');
const rendererPref = ref<RendererPreference>('auto');
const activeBackend = ref<ActiveRenderBackend>('canvas2d');
const locale = ref<BuiltinLocaleId>(resolveInitialPlaygroundLocale());
const exportScale = ref<number>(2);
const isReadonly = ref(false);
const resizable = ref(true);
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
} = useTacticalPlotting({ engineInstance, locale, flashToast });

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
  domainPacks: [itNetPack, iconLabelBelowPack],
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

function handleCopySelection() {
  const res = topoViewRef.value?.copy?.();
  flashToast(res ? '已复制选中节点到跨会话剪贴板' : '请先选中节点');
}
function handleCutSelection() {
  const res = topoViewRef.value?.cut?.();
  flashToast(res ? '已剪切选中节点到跨会话剪贴板' : '请先选中节点');
}
function handlePasteClipboard() {
  const res = topoViewRef.value?.paste?.();
  flashToast(res ? '已从剪贴板粘贴节点' : '剪贴板为空');
}
function handleAlignNodes(type: 'left' | 'right' | 'top' | 'bottom' | 'center-x' | 'center-y') {
  topoViewRef.value?.alignNodes?.(type);
  flashToast(`已执行对齐：${type}`);
}
function handleDistributeNodes(axis: 'horizontal' | 'vertical') {
  topoViewRef.value?.distributeNodes?.(axis);
  flashToast(axis === 'horizontal' ? '已执行水平等距分布' : '已执行垂直等距分布');
}
function handleRotateNodes(deg: number, relative: boolean) {
  topoViewRef.value?.rotateNodes?.(deg, undefined, relative);
  flashToast(relative ? `已旋转 ${deg > 0 ? '+' : ''}${deg}°` : `已重置角度为 ${deg}°`);
}
function handleToggleNodePorts() {
  const eng = engineInstance.value;
  const nid = selectedNodeIds.value[0];
  if (!eng || !nid) return;
  const curPorts = eng.state.getNode(nid)?.ports ?? [];
  const nextPorts =
    curPorts.length >= 4
      ? [
          { id: 'p-left', side: 'left' as const, offset: 0.5, label: 'IN' },
          { id: 'p-right', side: 'right' as const, offset: 0.5, label: 'OUT' },
        ]
      : [
          { id: 'p-top', side: 'top' as const, offset: 0.5, label: 'T' },
          { id: 'p-right', side: 'right' as const, offset: 0.5, label: 'R' },
          { id: 'p-bot', side: 'bottom' as const, offset: 0.5, label: 'B' },
          { id: 'p-left', side: 'left' as const, offset: 0.5, label: 'L' },
        ];
  topoViewRef.value?.setNodePorts?.(nid, nextPorts);
  flashToast(`已将节点端口切换为 ${nextPorts.length} 端口`);
}
function handleToggleParallelReflow() {
  if (parallelReflowActive.value) {
    parallelReflowActive.value = false;
    parallelReflowAnims.value = {};
    flashToast('已停止多线并行箭头回流动画');
    return;
  }
  const eng = engineInstance.value;
  if (!eng) return;
  const edges = eng.getDocument().graph.edges.slice(0, 6);
  const next: Record<string, EdgeAnimationConfig> = {};
  edges.forEach((e, idx) => {
    next[e.id] = {
      enabled: true,
      effect: 'arrow-flow',
      direction: 'ping-pong',
      reflow: true,
      speed: 1.2,
      packetCount: 2,
      color: idx % 2 === 0 ? '#0ea5e9' : '#f59e0b',
      order: idx + 1,
    };
  });
  parallelReflowAnims.value = next;
  parallelReflowActive.value = true;
  flashToast(`已开启 ${edges.length} 条连线并行箭头回流动画 (ping-pong)`);
}

function handleQuickDrillMacro(kind: 'tiny' | 'mega') {
  const gid = kind === 'tiny' ? 'mc-grp-0-3' : 'mc-grp-1-2';
  if (!engineInstance.value?.state.getGroup(gid)) {
    flashToast('请先切换到「宏观星图」演示场景');
    return;
  }
  topoViewRef.value?.drillDownGroup?.(gid);
}
function handleUpdateDrillOptions(patch: Partial<DrillDownOptions>) {
  drillDownOptions.value = { ...drillDownOptions.value, ...patch };
}

const { hiddenElementsCount, handleShowAllHidden, macroAlertIds, focusNextMacroAlert, toggleViewMode25D } =
  useAppStageHelpers({
    engineInstance,
    topoViewRef,
    selectedIds,
    revisionTick,
    isReadonly,
    macroConstellation,
    viewMode,
    showView3dControls,
    flashToast,
  });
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
        <strong>Kaiyang</strong>
        <select
          class="menu-select"
          style="max-width: 185px; height: 26px; font-size: 12px"
          :value="activeScenario"
          :title="t('scenario.switchTitle')"
          @change="switchDemoScenario(($event.target as HTMLSelectElement).value as DemoScenarioId)"
        >
          <option v-for="sc in DEMO_SCENARIOS" :key="sc.id" :value="sc.id" :title="t(`scenario.${sc.id}.desc`)">
            {{ t(`scenario.${sc.id}.label`) }}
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
          <button
            type="button"
            :class="{ accent: interactionMode === 'select' }"
            :title="t('mode.selectTitle')"
            @click="interactionMode = 'select'"
          >
            <UiIcon name="cursor" :size="13" /><span>{{ t('mode.select') }}</span>
          </button>
          <button
            type="button"
            :class="{ accent: interactionMode === 'pan' }"
            :title="t('mode.panTitle')"
            @click="interactionMode = 'pan'"
          >
            <UiIcon name="hand" :size="13" /><span>{{ t('mode.pan') }}</span>
          </button>
          <button
            type="button"
            :disabled="isReadonly"
            :class="{ accent: interactionMode === 'connect' }"
            :title="t('mode.connectTitle')"
            @click="interactionMode = 'connect'"
          >
            <UiIcon name="route" :size="13" /><span>{{ t('mode.connect') }}</span>
          </button>
        </div>

        <div class="btn-group" role="group">
          <button type="button" :disabled="!canUndo || isReadonly" title="⌘Z" @click="handleUndo">
            <UiIcon name="undo" :size="13" /><span>{{ t('history.undo') }}</span>
          </button>
          <button type="button" :disabled="!canRedo || isReadonly" title="⇧⌘Z" @click="handleRedo">
            <UiIcon name="redo" :size="13" /><span>{{ t('history.redo') }}</span>
          </button>
          <button type="button" :title="t('history.fitTitle')" @click="topoViewRef?.fitView?.()">
            <UiIcon name="fit" :size="13" /><span>{{ t('history.fit') }}</span>
          </button>
          <button
            type="button"
            :class="{ accent: focusMode }"
            :title="t('toolbar.focusModeTitle')"
            @click="
              focusMode = !focusMode;
              flashToast(
                locale === 'en-US'
                  ? focusMode
                    ? 'Focus Isolation enabled: hover or select to spotlight 1-hop neighborhood'
                    : 'Focus Isolation disabled'
                  : focusMode
                    ? '已开启焦点隔离模式：悬停/选中元素可仅聚焦 1 跳链路'
                    : '已关闭焦点隔离模式'
              );
            "
          >
            <UiIcon name="target" :size="13" /><span>{{ t('toolbar.focusMode') }}</span>
          </button>
          <button
            type="button"
            :class="{ accent: macroConstellation }"
            :title="t('toolbar.macroTitle')"
            @click="
              macroConstellation = !macroConstellation;
              flashToast(
                locale === 'en-US'
                  ? macroConstellation
                    ? 'Macro Constellation enabled: L0 cluster bubbles + cross-cluster bundling + visual escape'
                    : 'Switched back to standard full rendering mode'
                  : macroConstellation
                    ? '已开启宏观星图模式：L0 聚簇星云 + 跨簇边捆绑 + 视觉逃逸'
                    : '已切换为标准全量渲染模式'
              );
            "
          >
            <UiIcon name="sparkle" :size="13" /><span>{{ t('toolbar.macro') }}</span>
          </button>
          <button
            type="button"
            :class="{ accent: showTacticalDock || tacticalPlots.length > 0 }"
            :title="t('toolbar.tacticalTitle')"
            @click="toggleTacticalDock"
          >
            <UiIcon name="pin" :size="13" /><span
              >{{ t('toolbar.tactical') }}{{ tacticalPlots.length ? ` (${tacticalPlots.length})` : '' }}</span
            >
          </button>
          <button
            type="button"
            :class="{ accent: viewMode === '2.5d' }"
            :title="t('toolbar.view25dTitle')"
            @click="toggleViewMode25D"
          >
            <UiIcon name="layout" :size="13" /><span>{{
              viewMode === '2.5d' ? t('toolbar.view25dActive') : t('toolbar.view25d')
            }}</span>
          </button>
        </div>

        <div v-if="flowAnim" class="btn-group" role="group">
          <span class="grp-label">{{
            t('flow.label', { cur: flowAnim.currentStep + 1, total: flowAnim.steps.length })
          }}</span>
          <button type="button" :title="t('flow.prev')" @click="stepFlow(-1)">◀</button>
          <button
            type="button"
            class="accent"
            :title="flowPlaying ? t('flow.pause') : t('flow.play')"
            @click="toggleFlowPlay"
          >
            <UiIcon :name="flowPlaying ? 'pause' : 'play'" :size="12" />
          </button>
          <button type="button" :title="t('flow.next')" @click="stepFlow(1)">▶</button>
          <button type="button" class="warn" :title="t('flow.stop')" @click="stopFlowAnimation">
            <UiIcon name="stop" :size="12" />
          </button>
        </div>

        <span class="toolbar-divider"></span>

        <ToolbarLayoutMenu
          :open-menu="openMenu"
          :is-readonly="isReadonly"
          :selected-layout="selectedLayout"
          :selected-node-ids="selectedNodeIds"
          :zone-dim="zoneDim"
          :t="t"
          @toggle-menu="toggleMenu"
          @close-menus="closeMenus"
          @update:selected-layout="selectedLayout = $event"
          @run-layout="handleRunLayout"
          @run-selection-layout="handleRunSelectionLayout"
          @run-incremental-layout="handleRunIncrementalLayout"
          @demo-incremental-add="handleDemoIncrementalAdd"
          @simulate-ai-layout="handleSimulatePrivateAiLayout"
          @update:zone-dim="zoneDim = $event"
        />

        <ToolbarEditAnalyzeMenus
          :open-menu="openMenu"
          :is-readonly="isReadonly"
          :selected-ids="selectedIds"
          :selected-node-ids="selectedNodeIds"
          :selected-edge-ids="selectedEdgeIds"
          :can-detach-selection="canDetachSelection"
          :hidden-elements-count="hiddenElementsCount"
          :edge-anchor-mode="edgeAnchorMode"
          :edge-width-scale="edgeWidthScale"
          :parallel-gap="parallelGap"
          :parallel-reflow-active="parallelReflowActive"
          :has-flow-anim="Boolean(flowAnim)"
          :analysis-highlight-size="analysisHighlight.size"
          :live-telemetry-active="liveTelemetryActive"
          :live-telemetry-version="liveTelemetryVersion"
          :has-diff-baseline="Boolean(diffBaseline)"
          :diff-active="diffActive"
          :diff-summary-text="diffSummaryText"
          :t="t"
          @toggle-menu="toggleMenu"
          @close-menus="closeMenus"
          @inject-alarm="handleInjectAlarmDevice"
          @create-group="handleCreateGroup"
          @detach-group="handleDetachFromGroup"
          @toggle-all-groups="handleToggleAllGroups"
          @toggle-visibility="showVisibilityPanel = !showVisibilityPanel"
          @apply-edge-style="handleApplyEdgeStyle"
          @toggle-edge-anchor="toggleEdgeAnchorMode"
          @update:edge-width-scale="edgeWidthScale = $event"
          @update:parallel-gap="parallelGap = $event"
          @copy-selection="handleCopySelection"
          @cut-selection="handleCutSelection"
          @paste-clipboard="handlePasteClipboard"
          @align-nodes="handleAlignNodes"
          @distribute-nodes="handleDistributeNodes"
          @rotate-nodes="handleRotateNodes"
          @toggle-node-ports="handleToggleNodePorts"
          @toggle-parallel-reflow="handleToggleParallelReflow"
          @start-flow="startFlowAnimation"
          @stop-flow="stopFlowAnimation"
          @run-nhop="handleRunNHop"
          @run-shortest-path="handleRunShortestPath"
          @clear-highlight="clearAnalysisHighlight"
          @open-command-palette="showCommandPalette = true"
          @toggle-live-telemetry="toggleLiveTelemetry"
          @capture-diff-baseline="captureDiffBaseline"
          @toggle-diff-compare="toggleDiffCompare"
          @open-collab="showCollabMode = true"
          @open-bench="showBenchModal = true"
        />

        <ToolbarExportSettings
          :open-menu="openMenu"
          :export-scale="exportScale"
          :wheel-mode="wheelMode"
          :renderer-pref="rendererPref"
          :active-backend="activeBackend"
          :theme-id="themeId"
          :locale="locale"
          :is-readonly="isReadonly"
          :resizable="resizable"
          :auto-group-collapse-on-zoom="autoGroupCollapseOnZoom"
          :lod-config="lodConfig"
          :t="t"
          @toggle-menu="toggleMenu"
          @close-menus="closeMenus"
          @export-svg="handleExportSvg"
          @export-png="handleExportPng"
          @update:export-scale="exportScale = $event"
          @update:wheel-mode="wheelMode = $event"
          @update:renderer-pref="rendererPref = $event"
          @toggle-theme="themeId = themeId === 'dark' ? 'light' : 'dark'"
          @toggle-locale="locale = locale === 'zh-CN' ? 'en-US' : 'zh-CN'"
          @update:is-readonly="isReadonly = $event"
          @update:resizable="resizable = $event"
          @update:auto-group-collapse-on-zoom="autoGroupCollapseOnZoom = $event"
          @reset-lod="resetLodThresholds"
          @restore-demo="restoreDemoTopology"
          @open-help="showHelpModal = true"
        />

        <button
          type="button"
          class="cmd-trigger-btn"
          :title="t('toolbar.cmdPaletteTitle')"
          @click="
            showCommandPalette = true;
            closeMenus();
          "
        >
          ⌘K
        </button>
        <button
          type="button"
          class="cmd-trigger-btn"
          :class="{ active: showInspector }"
          :title="showInspector ? t('toolbar.inspectorCloseTitle') : t('toolbar.inspectorOpenTitle')"
          @click="showInspector = !showInspector"
        >
          <UiIcon name="info" :size="13" /><span>{{
            selectedPrimaryDetail ? t('toolbar.properties') : t('toolbar.inspector')
          }}</span>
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
        :parallel-gap="parallelGap"
        :edge-animations="parallelReflowAnims"
        :focus-mode="focusMode"
        :macro-constellation="macroConstellation"
        v-model:drill-down-group-id="drillDownGroupId"
        :drill-down-options="drillDownOptions"
        :view-mode="viewMode"
        :view3d-config="view3dConfig"
        :flow-animation="flowAnim"
        :interaction-mode="interactionMode"
        :connectable="true"
        :resizable="resizable"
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
        :t="t"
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
        :t="t"
        @changed="revisionTick++"
        @close="showVisibilityPanel = false"
      />

      <View3DControls
        v-if="viewMode === '2.5d' && showView3dControls"
        :config="view3dConfig"
        :light="themeId === 'light'"
        :offset-left="showVisibilityPanel ? 292 : 12"
        :t="t"
        @update:config="view3dConfig = $event"
        @exit-25d="toggleViewMode25D"
        @close="showView3dControls = false"
      />

      <div v-if="toastMessage || analysisSummary" class="toast-banner">
        <span>{{ toastMessage || analysisSummary }}</span>
      </div>

      <StageOverlays
        :light="themeId === 'light'"
        :t="t"
        :macro-constellation="macroConstellation"
        :drill-down-group-id="drillDownGroupId"
        :drill-down-options="drillDownOptions"
        :active-lod-tier="activeLodTier"
        :group-count="statsSummary.groups"
        :macro-alert-count="macroAlertIds.length"
        :live-telemetry-active="liveTelemetryActive"
        :live-telemetry-version="liveTelemetryVersion"
        :diff-active="diffActive"
        :diff-summary-text="diffSummaryText"
        :hidden-elements-count="hiddenElementsCount"
        :is-readonly="isReadonly"
        :legend-title="t('legend.title')"
        :legend-items="legendItems"
        :disabled-legend-keys="disabledLegendKeys"
        :get-legend-swatch-color="getLegendSwatchColor"
        :current-zoom="currentZoom"
        :show-lod-jumpers="showLodJumpers"
        :show-minimap="showMinimap"
        :minimap-proj="minimapProj"
        :minimap-w="MINIMAP_W"
        :minimap-h="MINIMAP_H"
        :selected-ids="selectedIds"
        :show-inspector="showInspector"
        :selected-primary-detail="selectedPrimaryDetail"
        :active-backend="activeBackend"
        :stats-summary="statsSummary"
        :telemetry-snap="telemetrySnap"
        :hud-aria="t('lod.hudAria')"
        :zoom-out-title="t('lod.zoomOut')"
        :reset-zoom-title="t('lod.resetZoom')"
        :zoom-in-title="t('lod.zoomIn')"
        :inspector-runtime-label="t('inspector.runtime')"
        :inspector-backend-label="t('inspector.backend')"
        :inspector-counts-label="t('inspector.counts')"
        :inspector-frame-ms-label="t('inspector.frameMs')"
        :inspector-hit-ms-label="t('inspector.hitMs')"
        :inspector-help-link-label="t('inspector.helpLink')"
        @focus-macro-alert="focusNextMacroAlert"
        @reset-macro="
          topoViewRef?.exitDrillDown?.();
          topoViewRef?.fitView?.({ animate: true, durationMs: 320 });
        "
        @exit-macro="macroConstellation = false"
        @drill-quick="handleQuickDrillMacro"
        @update-drill-options="handleUpdateDrillOptions"
        @stop-live-telemetry="toggleLiveTelemetry"
        @clear-diff="clearDiffOverlay"
        @open-visibility="showVisibilityPanel = true"
        @show-all-hidden="handleShowAllHidden"
        @toggle-legend="toggleLegendKey"
        @step-zoom="stepZoom"
        @reset-zoom="topoViewRef?.zoomToCenter?.(1)"
        @toggle-lod-jumpers="showLodJumpers = !showLodJumpers"
        @jump-lod-tier="
          (tier) => {
            jumpToLodTier(tier);
            showLodJumpers = false;
          }
        "
        @toggle-minimap="showMinimap = !showMinimap"
        @close-inspector="showInspector = false"
        @open-help="showHelpModal = true"
        @minimap-down="onMinimapDown"
        @minimap-move="onMinimapMove"
        @minimap-up="onMinimapUp"
      />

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
        :placeholder="t('cmd.placeholder')"
        :empty-text="t('cmd.empty')"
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
