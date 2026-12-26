import { computed, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import {
  type BuiltinLocaleId,
  type ElementId,
  type TopoEngineInstance,
  type TopoPluginDefinition,
} from '@kaiyangjs/core';
import { computeMinimapProjection, minimapPointToCamera } from '@kaiyangjs/plugin-minimap';
import { getItNetEdgeTypeLabel, getItNetStatusLabel } from '@kaiyangjs/preset-itnet';
import type { CommandPaletteItem, TopoViewExposed } from '../types';

export const MINIMAP_W = 200;
export const MINIMAP_H = 132;

export interface WorkbenchPanelsOptions {
  engineInstance: ShallowRef<TopoEngineInstance | null>;
  topoViewRef: Ref<TopoViewExposed | null>;
  selectedIds: ShallowRef<readonly ElementId[]>;
  selectedNodeIds: ComputedRef<ElementId[]>;
  themeId: Ref<'dark' | 'light'>;
  locale: Ref<BuiltinLocaleId>;
  revisionTick: Ref<number>;
  viewportTick: Ref<number>;
  liveTelemetryActive: Ref<boolean>;
  liveTelemetryVersion: Ref<number>;
  diffBaseline: ShallowRef<unknown>;
  diffActive: Ref<boolean>;
  diffSummaryText: Ref<string>;
  analysisHighlight: ShallowRef<Set<ElementId>>;
  flashToast: (msg: string) => void;
  toggleLiveTelemetry: () => void;
  captureDiffBaseline: () => void;
  toggleDiffCompare: () => void;
  clearDiffOverlay: () => void;
  handleRunNHop: () => void;
  handleRunShortestPath: () => void;
}

export function useWorkbenchPanels(opts: WorkbenchPanelsOptions) {
  const {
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
  } = opts;

  const playgroundOpsPlugin: TopoPluginDefinition = {
    name: 'playground-ops',
    version: '1.0.0',
    setup(ctx) {
      ctx.contextMenu.register({
        id: 'ops.liveAlarmSpike',
        label: '模拟高负载瞬态告警 (遥测)',
        target: 'node',
        order: 10,
        run: (menuCtx) => {
          const eng = ctx.getEngine<TopoEngineInstance>();
          if (!eng || !menuCtx.targetId) return;
          eng.liveMetrics.setNode(menuCtx.targetId, { cpu: 96, status: 'critical', alarmCount: 3 });
          liveTelemetryVersion.value = eng.liveMetrics.getVersion();
          flashToast(`已向 ${menuCtx.targetId} 推送瞬态高负载指标（Undo 栈不受影响）`);
        },
      });
      ctx.contextMenu.register({
        id: 'ops.pluginNHop',
        label: '2 跳邻域高亮 (插件命令)',
        target: 'node',
        order: 20,
        run: (menuCtx) => {
          const eng = ctx.getEngine<TopoEngineInstance>();
          if (!eng || !menuCtx.targetId) return;
          const res = eng.plugins.executeCommand<
            { seedNodeIds: ElementId[]; maxHops: number },
            { nodeIds: Set<ElementId>; edgeIds: Set<ElementId> } | null
          >('pathfinder.nHop', { seedNodeIds: [menuCtx.targetId], maxHops: 2 });
          if (res) {
            analysisHighlight.value = new Set<ElementId>([...res.nodeIds, ...res.edgeIds]);
            flashToast(`插件命令高亮 2 跳邻域：${res.nodeIds.size} 节点 / ${res.edgeIds.size} 连线`);
          }
        },
      });
      ctx.contextMenu.register({
        id: 'ops.captureBaseline',
        label: '记录当前拓扑基线 (Diff)',
        target: 'canvas',
        order: 30,
        run: () => captureDiffBaseline(),
      });
    },
  };

  const selectedPrimaryDetail = computed(() => {
    void revisionTick.value;
    void liveTelemetryVersion.value;
    const eng = engineInstance.value;
    if (!eng || selectedIds.value.length !== 1) return null;
    const isEn = locale.value === 'en-US';
    const id = selectedIds.value[0]!;
    const node = eng.state.getNode(id);
    if (node) {
      const merged = eng.liveMetrics.hasData()
        ? eng.liveMetrics.resolveNodeAttrs(node)
        : (node.attrs as Record<string, unknown>);
      const rows: Array<[string, string]> = [
        ['ID', node.id],
        [isEn ? 'Type' : '类型', String(merged.deviceType ?? node.type)],
      ];
      if (merged.mgmtIp) rows.push([isEn ? 'Mgmt IP' : '管理 IP', String(merged.mgmtIp)]);
      if (merged.status)
        rows.push([isEn ? 'Status' : '状态', getItNetStatusLabel(String(merged.status), locale.value)]);
      if (merged.cpu !== undefined) rows.push([isEn ? 'Live CPU' : '实时 CPU', `${merged.cpu}%`]);
      else if (typeof (merged.metrics as Record<string, unknown> | undefined)?.cpu === 'number') {
        rows.push(['CPU', `${(merged.metrics as Record<string, unknown>).cpu}%`]);
      }
      if (merged.fixedLod || merged.fixedSize)
        rows.push([isEn ? 'LOD Mode' : 'LOD 模式', isEn ? 'Fixed Size' : '固定大小']);
      return { kind: isEn ? 'Node' : '节点', title: node.label || node.id, rows };
    }
    const edge = eng.state.getEdge(id);
    if (edge) {
      const rows: Array<[string, string]> = [
        ['ID', edge.id],
        [isEn ? 'Type' : '类型', getItNetEdgeTypeLabel(edge.type, locale.value)],
        [isEn ? 'Endpoints' : '端点', `${edge.source} → ${edge.target}`],
      ];
      if (edge.attrs?.bandwidth) rows.push([isEn ? 'Bandwidth' : '带宽', String(edge.attrs.bandwidth)]);
      return { kind: isEn ? 'Edge' : '连线', title: edge.label || edge.id, rows };
    }
    return null;
  });

  const commandPaletteItems = computed<CommandPaletteItem[]>(() => {
    const eng = engineInstance.value;
    const isEn = locale.value === 'en-US';
    const out: CommandPaletteItem[] = [
      {
        id: 'app.toggleLiveTelemetry',
        label: liveTelemetryActive.value
          ? isEn
            ? 'Stop 2Hz Live Telemetry Simulation'
            : '停止 2Hz 实时遥测模拟'
          : isEn
            ? 'Start 2Hz Live Telemetry Simulation (Zero-History)'
            : '开启 2Hz 实时遥测模拟 (零历史)',
        source: 'workbench',
        hint: liveTelemetryActive.value ? `v${liveTelemetryVersion.value}` : 'LiveMetrics',
      },
      {
        id: 'app.captureDiffBaseline',
        label: isEn ? 'Capture Current Topology Baseline (Diff)' : '记录当前拓扑基线快照 (Diff)',
        source: 'workbench',
        hint: diffBaseline.value ? (isEn ? 'Saved' : '已记录') : isEn ? 'None' : '未记录',
      },
      {
        id: 'app.toggleDiffCompare',
        label: diffActive.value
          ? isEn
            ? 'Clear Topology Diff Overlay'
            : '清除拓扑 Diff 差异叠层'
          : isEn
            ? 'Compare Topology Against Baseline (Diff)'
            : '对比当前拓扑与基线差异 (Diff)',
        source: 'workbench',
        hint: diffSummaryText.value || 'Diff',
      },
      { id: 'app.fitView', label: isEn ? 'Fit Graph to View' : '画布自适应居中 (Fit View)', source: 'workbench' },
      {
        id: 'app.toggleTheme',
        label:
          themeId.value === 'dark'
            ? isEn
              ? 'Switch to Light Theme'
              : '切换为浅色主题 (Light)'
            : isEn
              ? 'Switch to Dark Theme'
              : '切换为深色运维主题 (Dark)',
        source: 'workbench',
      },
    ];
    if (eng) {
      for (const cmd of eng.plugins.listCommands()) {
        out.push({ id: cmd.id, label: cmd.label ?? cmd.id, source: 'plugin', shortcut: cmd.shortcut });
      }
    }
    return out;
  });

  function executeCommandPaletteItem(id: string) {
    const eng = engineInstance.value;
    if (id === 'app.toggleLiveTelemetry') return toggleLiveTelemetry();
    if (id === 'app.captureDiffBaseline') return captureDiffBaseline();
    if (id === 'app.toggleDiffCompare') return toggleDiffCompare();
    if (id === 'app.fitView') return topoViewRef.value?.fitView?.();
    if (id === 'app.toggleTheme') {
      themeId.value = themeId.value === 'dark' ? 'light' : 'dark';
      return;
    }
    if (!eng) return;
    if (id === 'diff.compare') return toggleDiffCompare();
    if (id === 'diff.clear') return clearDiffOverlay();
    if (id === 'pathfinder.nHop') {
      if (selectedNodeIds.value.length === 0) return flashToast('请先选中至少 1 个节点再运行 N 跳邻域');
      return handleRunNHop();
    }
    if (id === 'pathfinder.shortestPath') {
      if (selectedNodeIds.value.length < 2) return flashToast('请先 Shift 多选 2 个节点再运行最短路');
      return handleRunShortestPath();
    }
    try {
      eng.plugins.executeCommand(id, undefined);
      flashToast(`已执行插件命令：${id}`);
    } catch (err) {
      flashToast(`插件命令执行失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  let minimapDragging = false;

  const minimapStaticData = computed(() => {
    void revisionTick.value;
    const metrics = topoViewRef.value?.getSceneMetrics?.();
    const eng = engineInstance.value;
    if (!metrics || !eng) return null;
    const allVisIds = Array.from(eng.getVisibleProjection().visibleNodes);
    const stride = allVisIds.length > 600 ? Math.ceil(allVisIds.length / 600) : 1;
    const nodes: Array<{ id: string; x: number; y: number }> = [];
    for (let i = 0; i < allVisIds.length; i += stride) {
      const id = allVisIds[i]!;
      const p = metrics.positions[id];
      if (p) nodes.push({ id, x: p[0], y: p[1] });
    }
    return {
      nodes,
      zones: metrics.zones.map((z) => ({ key: z.key, frame: z.frame })),
    };
  });

  const minimapStaticProj = computed(() => {
    const staticData = minimapStaticData.value;
    const metrics = topoViewRef.value?.getSceneMetrics?.();
    if (!staticData || !metrics) return null;
    const proj = computeMinimapProjection({
      minimapWidth: MINIMAP_W,
      minimapHeight: MINIMAP_H,
      canvasWidth: metrics.canvasWidth,
      canvasHeight: metrics.canvasHeight,
      camera: metrics.camera,
      nodes: staticData.nodes,
      zones: staticData.zones,
      includeViewportInBounds: false,
    });
    const pathParts = new Array<string>(proj.nodes.length);
    for (let i = 0; i < proj.nodes.length; i++) {
      const r = proj.nodes[i]!.rect;
      pathParts[i] =
        `M${r.x.toFixed(1)} ${r.y.toFixed(1)}h${r.width.toFixed(1)}v${r.height.toFixed(1)}h${(-r.width).toFixed(1)}Z`;
    }
    return {
      ...proj,
      nodesPath: pathParts.join(''),
    };
  });

  const minimapProj = computed(() => {
    void viewportTick.value;
    const base = minimapStaticProj.value;
    const metrics = topoViewRef.value?.getSceneMetrics?.();
    if (!base || !metrics) return null;
    const zoom = Math.max(0.05, metrics.camera.zoom);
    const vpX = -metrics.camera.tx / zoom;
    const vpY = -metrics.camera.ty / zoom;
    const vpW = metrics.canvasWidth / zoom;
    const vpH = metrics.canvasHeight / zoom;
    return {
      ...base,
      viewportRect: {
        x: vpX * base.scale + base.offsetX,
        y: vpY * base.scale + base.offsetY,
        width: Math.max(2, vpW * base.scale),
        height: Math.max(2, vpH * base.scale),
      },
    };
  });

  function panFromMinimapEvent(e: PointerEvent) {
    const proj = minimapProj.value;
    const metrics = topoViewRef.value?.getSceneMetrics?.();
    if (!proj || !metrics) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const nextCam = minimapPointToCamera(
      { x: e.clientX - rect.left, y: e.clientY - rect.top },
      proj,
      metrics.canvasWidth,
      metrics.canvasHeight,
      metrics.camera.zoom
    );
    topoViewRef.value?.setCamera?.(nextCam);
    viewportTick.value += 1;
  }

  function onMinimapDown(e: PointerEvent) {
    minimapDragging = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    panFromMinimapEvent(e);
  }
  function onMinimapMove(e: PointerEvent) {
    if (minimapDragging) panFromMinimapEvent(e);
  }
  function onMinimapUp() {
    minimapDragging = false;
  }

  return {
    playgroundOpsPlugin,
    selectedPrimaryDetail,
    commandPaletteItems,
    executeCommandPaletteItem,
    minimapProj,
    onMinimapDown,
    onMinimapMove,
    onMinimapUp,
  };
}
