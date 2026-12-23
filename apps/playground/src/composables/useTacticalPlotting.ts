import { computed, onBeforeUnmount, ref, watch, type Ref, type ShallowRef } from 'vue';
import type { Disposable, TopoEngineInstance } from '@nova-cbb/topo-core';
import {
  createTacticalPlotId,
  createTacticalPlotPlugin,
  TACTICAL_PLOT_PLUGIN_NAME,
  type TacticalFaction,
  type TacticalMarkerIcon,
  type TacticalPlotDblClickPayload,
  type TacticalPlotItem,
  type TacticalPlotPluginApi,
  type TacticalPlotStyle,
  type TacticalPlotTool,
} from '@nova-cbb/topo-plugin-tactical-plot';

export interface UseTacticalPlottingArgs {
  engineInstance: ShallowRef<TopoEngineInstance | null>;
  flashToast: (msg: string) => void;
}

export function useTacticalPlotting(args: UseTacticalPlottingArgs) {
  const { engineInstance, flashToast } = args;

  const showTacticalDock = ref(false);
  const tacticalPlots = ref<TacticalPlotItem[]>([]);
  const tacticalTool = ref<TacticalPlotTool>(null);
  const tacticalFaction = ref<TacticalFaction>('red');
  const selectedPlotId = ref<string | null>(null);
  const persistTacticalPlots = ref(false);
  const labelInputFocusTick = ref(0);

  const defaultDashed = ref(false);
  const defaultAnimated = ref(true);
  const defaultMarkerIcon = ref<TacticalMarkerIcon>('target');

  const tacticalDefaults = computed<Partial<TacticalPlotStyle>>(() => ({
    dashed: defaultDashed.value,
    animated: defaultAnimated.value,
    markerIcon: defaultMarkerIcon.value,
  }));

  const selectedPlot = computed<TacticalPlotItem | null>(() => {
    if (!selectedPlotId.value) return null;
    return tacticalPlots.value.find((p) => p.id === selectedPlotId.value) ?? null;
  });

  const onPlotDblClick = (payload: TacticalPlotDblClickPayload) => {
    showTacticalDock.value = true;
    selectedPlotId.value = payload.plot.id;
    labelInputFocusTick.value += 1;
  };

  const tacticalPlotPlugin = createTacticalPlotPlugin({
    defaultFaction: 'red',
    defaultStyle: {
      dashed: defaultDashed.value,
      animated: defaultAnimated.value,
      markerIcon: defaultMarkerIcon.value,
    },
    onPlotDblClick,
  });

  const getPluginApi = (): TacticalPlotPluginApi | undefined =>
    engineInstance.value?.plugins.getApi<TacticalPlotPluginApi>(TACTICAL_PLOT_PLUGIN_NAME);

  let pluginUnsub: Disposable | null = null;
  watch(
    engineInstance,
    (eng) => {
      pluginUnsub?.dispose();
      pluginUnsub = null;
      const api = eng?.plugins.getApi<TacticalPlotPluginApi>(TACTICAL_PLOT_PLUGIN_NAME);
      if (!api) return;
      const applyState = () => {
        const snap = api.getState();
        tacticalPlots.value = [...snap.plots];
        tacticalTool.value = snap.activeTool;
        tacticalFaction.value = snap.faction;
        selectedPlotId.value = snap.selectedPlotId;
        persistTacticalPlots.value = snap.persistToDoc;
      };
      applyState();
      pluginUnsub = api.onStateChange((snap) => {
        tacticalPlots.value = [...snap.plots];
        tacticalTool.value = snap.activeTool;
        tacticalFaction.value = snap.faction;
        selectedPlotId.value = snap.selectedPlotId;
        persistTacticalPlots.value = snap.persistToDoc;
      });
    },
    { immediate: true }
  );

  watch(tacticalDefaults, (nextDefaults) => {
    getPluginApi()?.setDefaults(nextDefaults);
  });

  onBeforeUnmount(() => {
    pluginUnsub?.dispose();
    pluginUnsub = null;
  });

  const toggleTacticalDock = () => {
    showTacticalDock.value = !showTacticalDock.value;
    if (!showTacticalDock.value) {
      tacticalTool.value = null;
      getPluginApi()?.setActiveTool(null);
    } else {
      flashToast('已开启红蓝对抗标绘工具栏：选择工具后在画布拖拽或点击即可标绘');
    }
  };

  const togglePersistTacticalPlots = () => {
    const next = !persistTacticalPlots.value;
    persistTacticalPlots.value = next;
    getPluginApi()?.setPersistEnabled(next);
    flashToast(
      next
        ? '已开启「写入文档」：标绘将持久化到 TopoDocument.extensions["tactical-plots"] 并融入引擎 Undo/Redo'
        : '已关闭「写入文档」：标绘改为仅画布瞬态图层，不再写入 TopoDocument（独立支持按序撤销/重做）'
    );
  };

  const selectPlotTool = (tool: TacticalPlotTool) => {
    const nextTool = tacticalTool.value === tool ? null : tool;
    tacticalTool.value = nextTool;
    if (nextTool === 'marker') {
      defaultMarkerIcon.value = tacticalFaction.value === 'blue' ? 'shield' : 'target';
    }
    getPluginApi()?.setActiveTool(nextTool);
  };

  const setFaction = (faction: TacticalFaction) => {
    tacticalFaction.value = faction;
    if (tacticalTool.value === 'marker') {
      defaultMarkerIcon.value = faction === 'blue' ? 'shield' : faction === 'amber' ? 'breach' : 'target';
    }
    getPluginApi()?.setFaction(faction);
  };

  const updateSelectedPlot = (updater: (prev: TacticalPlotItem) => TacticalPlotItem) => {
    const id = selectedPlotId.value;
    if (!id) return;
    getPluginApi()?.updatePlot(id, updater);
  };

  const deleteSelectedPlot = () => {
    const id = selectedPlotId.value;
    if (!id) return;
    const api = getPluginApi();
    if (api && !api.deletePlot(id)) {
      flashToast('当前标绘已锁定，请先解锁后再删除');
    }
  };

  const clearAllPlots = () => {
    if (tacticalPlots.value.length === 0) return;
    getPluginApi()?.clearPlots();
    flashToast('已清空画布上的全部战术标绘');
  };

  const undoPlot = () => {
    getPluginApi()?.undo();
  };

  const redoPlot = () => {
    getPluginApi()?.redo();
  };

  const loadRedBlueDemoPreset = () => {
    const eng = engineInstance.value;
    let minX = 80;
    let minY = 80;
    let maxX = 960;
    let maxY = 580;

    if (eng) {
      const doc = eng.getDocument();
      const view = doc.views[doc.activeView];
      const positions = view?.positions ?? {};
      const coords = Object.values(positions);
      if (coords.length >= 2) {
        minX = Infinity;
        minY = Infinity;
        maxX = -Infinity;
        maxY = -Infinity;
        for (const [x, y] of coords) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    const w = Math.max(360, maxX - minX);
    const h = Math.max(240, maxY - minY);
    const lx = minX;
    const ty = minY;

    const demoItems: TacticalPlotItem[] = [
      {
        id: createTacticalPlotId('preset'),
        kind: 'ellipse',
        faction: 'red',
        points: [
          { x: lx + w * 0.02, y: ty + h * 0.08 },
          { x: lx + w * 0.36, y: ty + h * 0.56 },
        ],
        label: '红方突破口 / 边界失陷区',
        style: { dashed: true, animated: true, fillOpacity: 0.14 },
      },
      {
        id: createTacticalPlotId('preset'),
        kind: 'rect',
        faction: 'blue',
        points: [
          { x: lx + w * 0.58, y: ty + h * 0.12 },
          { x: lx + w * 0.98, y: ty + h * 0.86 },
        ],
        label: '蓝方核心纵深防区',
        style: { dashed: true, animated: false, fillOpacity: 0.12 },
      },
      {
        id: createTacticalPlotId('preset'),
        kind: 'attack-arrow',
        faction: 'red',
        points: [
          { x: lx + w * 0.12, y: ty + h * 0.24 },
          { x: lx + w * 0.66, y: ty + h * 0.42 },
        ],
        label: '红方横向渗透主攻',
        style: { animated: true, fillOpacity: 0.56 },
      },
      {
        id: createTacticalPlotId('preset'),
        kind: 'arrow',
        faction: 'blue',
        points: [
          { x: lx + w * 0.84, y: ty + h * 0.72 },
          { x: lx + w * 0.52, y: ty + h * 0.46 },
        ],
        label: '蓝方溯源反制',
        style: { dashed: true, animated: true, strokeWidth: 3.2 },
      },
      {
        id: createTacticalPlotId('preset'),
        kind: 'flag',
        faction: 'red',
        points: [{ x: lx + w * 0.19, y: ty + h * 0.36 }],
        label: '红方夺旗点 #1',
        style: { animated: true, scale: 1.05 },
      },
      {
        id: createTacticalPlotId('preset'),
        kind: 'flag',
        faction: 'blue',
        points: [{ x: lx + w * 0.82, y: ty + h * 0.32 }],
        label: '蓝方核心阵地',
        style: { animated: true, scale: 1.05 },
      },
      {
        id: createTacticalPlotId('preset'),
        kind: 'marker',
        faction: 'amber',
        points: [{ x: lx + w * 0.48, y: ty + h * 0.35 }],
        label: '高危突破告警',
        style: { markerIcon: 'breach', animated: true },
      },
      {
        id: createTacticalPlotId('preset'),
        kind: 'marker',
        faction: 'blue',
        points: [{ x: lx + w * 0.63, y: ty + h * 0.58 }],
        label: 'WAF/EDR 拦截盾',
        style: { markerIcon: 'shield', animated: false },
      },
    ];

    const api = getPluginApi();
    api?.setPlots(demoItems, { label: 'tacticalPlot.loadPreset' });
    api?.setSelectedPlotId(null);
    api?.setActiveTool(null);
    showTacticalDock.value = true;
    flashToast('已加载红蓝对抗示例标绘（点击任意标绘可拖动、改端点、改文案，Delete 删除）');
  };

  return {
    tacticalPlotPlugin,
    showTacticalDock,
    tacticalPlots,
    tacticalTool,
    tacticalFaction,
    selectedPlotId,
    selectedPlot,
    persistTacticalPlots,
    tacticalDefaults,
    defaultDashed,
    defaultAnimated,
    defaultMarkerIcon,
    labelInputFocusTick: labelInputFocusTick as Ref<number>,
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
  };
}
