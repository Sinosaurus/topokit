<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import type { TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';
import {
  createTacticalPlotPlugin,
  getDefaultTacticalLabel,
  TACTICAL_PLOT_PLUGIN_NAME,
  type TacticalFaction,
  type TacticalPlotPluginApi,
  type TacticalPlotTool,
} from '@kaiyangjs/plugin-tactical-plot';
import { useDemoTheme } from './_theme-helper';

const { topoTheme, topoLocale, isEn, L, localizeDoc } = useDemoTheme();
const doc = shallowRef(localizeDoc(createItNetDemoDocument()));
const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const plotApiRef = shallowRef<TacticalPlotPluginApi | null>(null);

const activeTool = ref<TacticalPlotTool>('select');
const faction = ref<TacticalFaction>('red');
const plotCount = ref(0);
const selectedPlotId = ref<string | null>(null);
const selectedLocked = ref(false);
const canUndo = ref(false);
const canRedo = ref(false);

const TOOLS = computed<Array<{ id: TacticalPlotTool; label: string }>>(() => [
  { id: 'select', label: L('选择', 'Select') },
  { id: 'attack-arrow', label: L('突击箭头', 'Attack') },
  { id: 'arrow', label: L('直线箭头', 'Arrow') },
  { id: 'ellipse', label: L('防区椭圆', 'Ellipse') },
  { id: 'rect', label: L('防线矩形', 'Rect') },
  { id: 'flag', label: L('战旗', 'Flag') },
  { id: 'marker', label: L('点标', 'Marker') },
  { id: 'freehand', label: L('自由画笔', 'Brush') },
  { id: 'text', label: L('文字牌', 'Text') },
]);

let unsub: (() => void) | null = null;

function syncState(st: ReturnType<TacticalPlotPluginApi['getState']>) {
  activeTool.value = st.activeTool;
  faction.value = st.faction;
  plotCount.value = st.plots.length;
  selectedPlotId.value = st.selectedPlotId;
  const sel = st.plots.find((p) => p.id === st.selectedPlotId);
  selectedLocked.value = Boolean(sel?.locked);
  canUndo.value = st.canUndo;
  canRedo.value = st.canRedo;
}

const tacticalPlugin = createTacticalPlotPlugin({
  persistToDoc: false,
  defaultFaction: 'red',
  resolveDefaultLabel: (kind, fac, markerIcon) =>
    isEn.value
      ? `${fac === 'blue' ? 'Blue' : fac === 'amber' ? 'Alert' : 'Red'} ${kind}`
      : getDefaultTacticalLabel(kind, fac, markerIcon),
  initialPlots: [
    {
      id: 'demo-zone-red',
      kind: 'ellipse',
      faction: 'red',
      label: L('重点防护区', 'Priority Defense Zone'),
      points: [
        { x: 180, y: 120 },
        { x: 520, y: 310 },
      ],
      style: { dashed: true, fillOpacity: 0.12 },
    },
    {
      id: 'demo-arrow-1',
      kind: 'attack-arrow',
      faction: 'red',
      label: L('主攻链路', 'Primary Attack Path'),
      points: [
        { x: 90, y: 240 },
        { x: 260, y: 170 },
      ],
      style: { animated: true },
    },
    {
      id: 'demo-flag-1',
      kind: 'flag',
      faction: 'blue',
      label: L('指挥锚点', 'Command Anchor'),
      points: [{ x: 560, y: 150 }],
    },
  ],
});

function onReady(engine: TopoEngineInstance) {
  engineRef.value = engine;
  const api = engine.plugins.getApi<TacticalPlotPluginApi>(TACTICAL_PLOT_PLUGIN_NAME);
  if (!api) return;
  plotApiRef.value = api;
  syncState(api.getState());
  const d = api.onStateChange(syncState);
  unsub = () => d.dispose();
  window.setTimeout(() => topoRef.value?.fitView({ padding: 48 }), 32);
}

function setTool(tool: TacticalPlotTool) {
  plotApiRef.value?.setActiveTool(tool);
}

function setFaction(next: TacticalFaction) {
  plotApiRef.value?.setFaction(next);
}

function toggleLockSelected() {
  const api = plotApiRef.value;
  const id = selectedPlotId.value;
  if (!api || !id) return;
  api.updatePlot(id, (prev) => ({ ...prev, locked: !prev.locked }));
}

function deleteSelected() {
  const api = plotApiRef.value;
  const id = selectedPlotId.value;
  if (!api || !id) return;
  api.deletePlot(id);
}

function clearAll() {
  plotApiRef.value?.clearPlots();
}

onBeforeUnmount(() => {
  unsub?.();
  unsub = null;
});
</script>

<template>
  <div class="plot-demo">
    <div class="bar">
      <button
        v-for="item in TOOLS"
        :key="item.id ?? 'select'"
        class="demo-btn"
        :class="{ active: activeTool === item.id }"
        @click="setTool(item.id)"
      >
        {{ item.label }}
      </button>
      <span class="sep">|</span>
      <button
        v-for="f in ['red', 'blue', 'amber'] as const"
        :key="f"
        class="demo-btn"
        :class="{ active: faction === f }"
        @click="setFaction(f)"
      >
        {{ f === 'red' ? L('红方', 'Red') : f === 'blue' ? L('蓝方', 'Blue') : L('警戒', 'Alert') }}
      </button>
      <span class="sep">|</span>
      <button class="demo-btn" :disabled="!canUndo" @click="plotApiRef?.undo()">{{ L('撤销', 'Undo') }}</button>
      <button class="demo-btn" :disabled="!canRedo" @click="plotApiRef?.redo()">{{ L('重做', 'Redo') }}</button>
      <button v-if="selectedPlotId" class="demo-btn" @click="toggleLockSelected">
        {{ selectedLocked ? L('解锁', 'Unlock') : L('锁定', 'Lock') }}
      </button>
      <button v-if="selectedPlotId && !selectedLocked" class="demo-btn danger" @click="deleteSelected">
        {{ L('删除', 'Delete') }}
      </button>
      <button class="demo-btn" @click="clearAll">{{ L('清空', 'Clear') }}</button>
      <span class="meta">{{ L('标绘数:', 'Plots:') }} <strong>{{ plotCount }}</strong></span>
    </div>
    <div class="stage">
      <TopoView
        ref="topoRef"
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack], plugins: [tacticalPlugin] }"
        @ready="onReady"
      />
    </div>
  </div>
</template>

<style scoped>
.plot-demo {
  display: flex;
  flex-direction: column;
  height: 480px;
  border: 1px solid var(--tk-demo-border);
  border-radius: 8px;
  overflow: hidden;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
  padding: 8px 10px;
  background: var(--tk-demo-bar-bg);
}
.demo-btn {
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.demo-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.demo-btn.active {
  border-color: #0284c7;
  background: #0284c7;
  color: #fff;
}
.demo-btn.danger {
  border-color: #ef4444;
  color: #ef4444;
}
.sep {
  color: var(--tk-demo-muted);
  opacity: 0.4;
  margin: 0 2px;
}
.meta {
  margin-left: auto;
  font-size: 12px;
  color: var(--tk-demo-muted);
}
.meta strong {
  color: #0284c7;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
