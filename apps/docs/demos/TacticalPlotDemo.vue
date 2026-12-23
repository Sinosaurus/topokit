<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import type { TopoEngineInstance } from '@nova-cbb/topo-core';
import { TopoView } from '@nova-cbb/topo-vue';
import { createItNetDemoDocument, itNetPack } from '@nova-cbb/topo-preset-itnet';
import {
  createTacticalPlotPlugin,
  TACTICAL_PLOT_PLUGIN_NAME,
  type TacticalFaction,
  type TacticalPlotPluginApi,
  type TacticalPlotTool,
} from '@nova-cbb/topo-plugin-tactical-plot';

const { topoTheme } = useDemoTheme();
const doc = shallowRef(createItNetDemoDocument());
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

const TOOLS: Array<{ id: TacticalPlotTool; label: string }> = [
  { id: 'select', label: '选择' },
  { id: 'attack-arrow', label: '突击箭头' },
  { id: 'arrow', label: '直线箭头' },
  { id: 'ellipse', label: '防区椭圆' },
  { id: 'rect', label: '防线矩形' },
  { id: 'flag', label: '战旗' },
  { id: 'marker', label: '点标' },
  { id: 'freehand', label: '自由画笔' },
  { id: 'text', label: '文字牌' },
];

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
  initialPlots: [
    {
      id: 'demo-zone-red',
      kind: 'ellipse',
      faction: 'red',
      label: '重点防护区',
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
      label: '主攻链路',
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
      label: '指挥锚点',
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
        :key="item.id"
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
        {{ f === 'red' ? '红方' : f === 'blue' ? '蓝方' : '中立' }}
      </button>
      <span class="sep">|</span>
      <button class="demo-btn" :disabled="!canUndo" @click="plotApiRef?.undo()">撤销</button>
      <button class="demo-btn" :disabled="!canRedo" @click="plotApiRef?.redo()">重做</button>
      <button v-if="selectedPlotId" class="demo-btn" @click="toggleLockSelected">
        {{ selectedLocked ? '解锁' : '锁定' }}
      </button>
      <button v-if="selectedPlotId && !selectedLocked" class="demo-btn danger" @click="deleteSelected">删除</button>
      <button class="demo-btn" @click="clearAll">清空</button>
      <span class="meta">标绘数: <strong>{{ plotCount }}</strong></span>
    </div>
    <div class="stage">
      <TopoView
        ref="topoRef"
        :theme="topoTheme"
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
