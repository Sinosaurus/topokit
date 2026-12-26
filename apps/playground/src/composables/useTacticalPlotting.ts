import { computed, onBeforeUnmount, ref, watch, type Ref, type ShallowRef } from 'vue';
import type { BuiltinLocaleId, Disposable, TopoEngineInstance } from '@kaiyangjs/core';
import {
  createTacticalPlotId,
  createTacticalPlotPlugin,
  getDefaultTacticalLabel,
  TACTICAL_PLOT_PLUGIN_NAME,
  type TacticalFaction,
  type TacticalMarkerIcon,
  type TacticalPlotDblClickPayload,
  type TacticalPlotItem,
  type TacticalPlotKind,
  type TacticalPlotPluginApi,
  type TacticalPlotStyle,
  type TacticalPlotTool,
} from '@kaiyangjs/plugin-tactical-plot';

export interface UseTacticalPlottingArgs {
  engineInstance: ShallowRef<TopoEngineInstance | null>;
  locale: Ref<BuiltinLocaleId>;
  flashToast: (msg: string) => void;
}

function getEnglishTacticalLabel(
  kind: TacticalPlotKind,
  faction: TacticalFaction,
  markerIcon?: TacticalMarkerIcon
): string {
  const side = faction === 'blue' ? 'Blue' : faction === 'amber' ? 'Alert' : faction === 'neutral' ? 'Neutral' : 'Red';
  switch (kind) {
    case 'attack-arrow':
      return faction === 'blue' ? 'Blue Counter-Route' : `${side} Attack Path`;
    case 'arrow':
      return faction === 'blue' ? 'Blue Dispatch' : `${side} Vector`;
    case 'ellipse':
      return faction === 'blue' ? 'Blue Defense Zone' : `${side} Breach Zone`;
    case 'rect':
      return faction === 'blue' ? 'Blue Isolation Perimeter' : `${side} Control Area`;
    case 'flag':
      return faction === 'blue' ? 'Blue Core Position' : `${side} Capture Point`;
    case 'marker':
      if (markerIcon === 'shield') return `${side} Defense Node`;
      if (markerIcon === 'breach') return `${side} Breach Point`;
      if (markerIcon === 'hq') return `${side} Command HQ`;
      return `${side} Target`;
    case 'text':
      return `${side} Annotation`;
    case 'freehand':
      return '';
  }
}

export function useTacticalPlotting(args: UseTacticalPlottingArgs) {
  const { engineInstance, locale, flashToast } = args;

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
    resolveDefaultLabel: (kind, faction, markerIcon) =>
      locale.value === 'en-US'
        ? getEnglishTacticalLabel(kind, faction, markerIcon)
        : getDefaultTacticalLabel(kind, faction, markerIcon),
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
      flashToast(
        locale.value === 'en-US'
          ? 'Tactical Plotting toolbar opened: pick a tool and drag or click on the canvas'
          : '已开启红蓝对抗标绘工具栏：选择工具后在画布拖拽或点击即可标绘'
      );
    }
  };

  const togglePersistTacticalPlots = () => {
    const next = !persistTacticalPlots.value;
    persistTacticalPlots.value = next;
    getPluginApi()?.setPersistEnabled(next);
    flashToast(
      locale.value === 'en-US'
        ? next
          ? 'Save to Doc enabled: plots persist to TopoDocument.extensions["tactical-plots"] and share engine Undo/Redo'
          : 'Save to Doc disabled: plots stay as transient canvas overlays with independent Undo/Redo'
        : next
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
      flashToast(
        locale.value === 'en-US' ? 'Plot is locked. Unlock it before deleting.' : '当前标绘已锁定，请先解锁后再删除'
      );
    }
  };

  const clearAllPlots = () => {
    if (tacticalPlots.value.length === 0) return;
    getPluginApi()?.clearPlots();
    flashToast(locale.value === 'en-US' ? 'Cleared all tactical plots' : '已清空画布上的全部战术标绘');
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

    const isEn = locale.value === 'en-US';
    const demoItems: TacticalPlotItem[] = [
      {
        id: createTacticalPlotId('preset'),
        kind: 'ellipse',
        faction: 'red',
        points: [
          { x: lx + w * 0.02, y: ty + h * 0.08 },
          { x: lx + w * 0.36, y: ty + h * 0.56 },
        ],
        label: isEn ? 'Red Breach / Compromised Zone' : '红方突破口 / 边界失陷区',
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
        label: isEn ? 'Blue Core Defense Perimeter' : '蓝方核心纵深防区',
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
        label: isEn ? 'Red Lateral Attack Axis' : '红方横向渗透主攻',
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
        label: isEn ? 'Blue Counter-Trace' : '蓝方溯源反制',
        style: { dashed: true, animated: true, strokeWidth: 3.2 },
      },
      {
        id: createTacticalPlotId('preset'),
        kind: 'flag',
        faction: 'red',
        points: [{ x: lx + w * 0.19, y: ty + h * 0.36 }],
        label: isEn ? 'Red Capture Point #1' : '红方夺旗点 #1',
        style: { animated: true, scale: 1.05 },
      },
      {
        id: createTacticalPlotId('preset'),
        kind: 'flag',
        faction: 'blue',
        points: [{ x: lx + w * 0.82, y: ty + h * 0.32 }],
        label: isEn ? 'Blue Core Position' : '蓝方核心阵地',
        style: { animated: true, scale: 1.05 },
      },
      {
        id: createTacticalPlotId('preset'),
        kind: 'marker',
        faction: 'amber',
        points: [{ x: lx + w * 0.48, y: ty + h * 0.35 }],
        label: isEn ? 'Critical Breach Alert' : '高危突破告警',
        style: { markerIcon: 'breach', animated: true },
      },
      {
        id: createTacticalPlotId('preset'),
        kind: 'marker',
        faction: 'blue',
        points: [{ x: lx + w * 0.63, y: ty + h * 0.58 }],
        label: isEn ? 'WAF / EDR Shield' : 'WAF/EDR 拦截盾',
        style: { markerIcon: 'shield', animated: false },
      },
    ];

    const api = getPluginApi();
    api?.setPlots(demoItems, { label: 'tacticalPlot.loadPreset' });
    api?.setSelectedPlotId(null);
    api?.setActiveTool(null);
    showTacticalDock.value = true;
    flashToast(
      isEn
        ? 'Loaded Red/Blue tactical drill preset (click any plot to drag, resize, edit label, or press Delete)'
        : '已加载红蓝对抗示例标绘（点击任意标绘可拖动、改端点、改文案，Delete 删除）'
    );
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
