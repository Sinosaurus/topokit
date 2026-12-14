<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { ElementId, ThemeDefinition, TopoEngineInstance } from '@nova-cbb/topo-core';
import { TopoView } from '@nova-cbb/topo-vue';
import { createItNetDemoDocument, itNetPack } from '@nova-cbb/topo-preset-itnet';

const doc = createItNetDemoDocument();
// 预置两个声明式样式类，展示 L4 样式类分配能力
doc.styles.classes.push(
  {
    id: 'tier-gold',
    name: '核心金标节点',
    appliesTo: ['node'],
    props: {
      fill: { literal: '#2e1f0d' },
      stroke: { literal: '#f59e0b' },
      strokeWidth: { literal: 2.8 },
    },
  },
  {
    id: 'link-highlight',
    name: '高优先级主干链路',
    appliesTo: ['edge'],
    props: {
      edgeColor: { literal: '#22d3ee' },
      edgeWidth: { literal: 3.2 },
    },
  }
);

const cyberOceanTheme: ThemeDefinition = {
  id: 'cyber-ocean',
  name: '深海赛博（自定义）',
  extends: 'ops-dark',
  colorScheme: 'dark',
  primitives: {
    oceanBg: '#04121f',
    oceanSurface: '#0b2239',
    oceanBorder: '#06b6d4',
    oceanGroup: 'rgba(6, 182, 212, 0.10)',
  },
  semantic: {
    'color.canvas.bg': { ref: 'oceanBg' },
    'color.node.surface': { ref: 'oceanSurface' },
    'color.node.border': { ref: 'oceanBorder' },
    'color.zone.bg': { ref: 'oceanGroup' },
    'color.zone.border': '#0891b2',
    'color.edge.default': '#38bdf8',
    'color.accent': '#22d3ee',
  },
};

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const currentTheme = ref<'ops-dark' | 'light' | 'cyber-ocean'>('ops-dark');
const tip = ref('点击按钮体验节点、分组、连线的自定义样式与主题切换（支持 Ctrl+Z 撤销）');

function onReady(engine: TopoEngineInstance) {
  engineRef.value = engine;
  engine.theme.register(cyberOceanTheme);
}

function styleSelectedNode(fill: string, stroke: string, label: string) {
  const engine = engineRef.value;
  if (!engine) return;
  const targetId = selectedIds.value.find(id => engine.state.getNode(id)) ?? 'rt-wan-01';
  engine.execute('style.setOverride', {
    ids: [targetId],
    props: {
      fill: { literal: fill },
      stroke: { literal: stroke },
      strokeWidth: { literal: 2.8 },
    },
    merge: true,
  });
  tip.value = `已为节点 ${targetId} 应用「${label}」单元素覆写样式`;
}

function toggleGoldClassOnNode() {
  const engine = engineRef.value;
  if (!engine) return;
  const targetId = selectedIds.value.find(id => engine.state.getNode(id)) ?? 'sw-core-01';
  const assigned = engine.getDocument().styles.classAssignments[targetId] ?? [];
  const hasClass = assigned.includes('tier-gold');
  engine.execute('style.assignClass', {
    ids: [targetId],
    classId: 'tier-gold',
    mode: hasClass ? 'remove' : 'add',
  });
  tip.value = hasClass
    ? `已移除节点 ${targetId} 的样式类 tier-gold`
    : `已为节点 ${targetId} 挂载声明式样式类 tier-gold`;
}

function styleGroupContainer(fill: string, stroke: string) {
  const engine = engineRef.value;
  if (!engine) return;
  const targetGroupId =
    selectedIds.value.find(id => engine.state.getGroup(id)) ?? 'grp-ha-fw';
  engine.execute('style.setOverride', {
    ids: [targetGroupId],
    props: {
      fill: { literal: fill },
      stroke: { literal: stroke },
      strokeWidth: { literal: 2.4 },
    },
    merge: true,
  });
  tip.value = `已自定义分组 ${targetGroupId} 的填充与边框色（展开/折叠均生效）`;
}

function stylePrimaryEdges(color: string, width: number, dash?: string) {
  const engine = engineRef.value;
  if (!engine) return;
  const edgeIds = ['e-wan-fw1', 'e-fw1-sw1', 'e-sw1-srv1'];
  engine.execute('style.setOverride', {
    ids: edgeIds,
    props: {
      edgeColor: { literal: color },
      edgeWidth: { literal: width },
      ...(dash ? { edgeDash: { literal: dash } } : {}),
    },
    merge: true,
  });
  tip.value = `已批量自定义主干连线样式（颜色 ${color} / 线宽 ${width}px）`;
}

function switchTheme(id: 'ops-dark' | 'light' | 'cyber-ocean') {
  const engine = engineRef.value;
  if (!engine) return;
  currentTheme.value = id;
  engine.theme.apply(id);
  tip.value = `已切换至主题「${id}」（overridePolicy=auto-contrast 自动保护对比度）`;
}

function resetAllStyleOverrides() {
  const engine = engineRef.value;
  if (!engine) return;
  const cur = engine.getDocument();
  engine.transaction('style:reset-all', apply => {
    for (const id of Object.keys(cur.styles.overrides)) {
      apply({ op: 'style.override.set', id, value: null });
    }
    for (const id of Object.keys(cur.styles.classAssignments)) {
      apply({ op: 'style.assign', id, classes: [] });
    }
  });
  tip.value = '已重置全部自定义样式覆盖与样式类分配';
}
</script>

<template>
  <div class="style-demo">
    <div class="bar">
      <span class="group-label">节点</span>
      <button class="demo-btn" @click="styleSelectedNode('#2e1065', '#c084fc', '霓虹紫')">霓虹紫卡片</button>
      <button class="demo-btn" @click="styleSelectedNode('#052e16', '#4ade80', '翡翠绿')">翡翠绿卡片</button>
      <button class="demo-btn" @click="toggleGoldClassOnNode">切换金标样式类</button>

      <span class="group-label">分组</span>
      <button class="demo-btn" @click="styleGroupContainer('rgba(168, 85, 247, 0.16)', '#a855f7')">紫色分组框</button>
      <button class="demo-btn" @click="styleGroupContainer('rgba(245, 158, 11, 0.15)', '#f59e0b')">琥珀分组框</button>

      <span class="group-label">连线</span>
      <button class="demo-btn" @click="stylePrimaryEdges('#f43f5e', 3.4)">主干告警红粗线</button>
      <button class="demo-btn" @click="stylePrimaryEdges('#38bdf8', 2.4, '8,4')">青色虚线链路</button>

      <span class="group-label">主题</span>
      <button class="demo-btn" :class="{ active: currentTheme === 'ops-dark' }" @click="switchTheme('ops-dark')">暗色</button>
      <button class="demo-btn" :class="{ active: currentTheme === 'light' }" @click="switchTheme('light')">浅色</button>
      <button class="demo-btn" :class="{ active: currentTheme === 'cyber-ocean' }" @click="switchTheme('cyber-ocean')">深海赛博</button>
      <button class="demo-btn ghost" @click="resetAllStyleOverrides">重置样式</button>
    </div>
    <div class="tip-bar">{{ tip }}</div>
    <div class="stage">
      <TopoView
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        v-model:selection="selectedIds"
        @ready="onReady"
      />
    </div>
  </div>
</template>

<style scoped>
.style-demo { display: flex; flex-direction: column; height: 500px; border: 1px solid #1e293b; border-radius: 8px; overflow: hidden; }
.bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px 12px; background: #0f172a; }
.group-label { font-size: 11px; font-weight: 600; color: #94a3b8; margin-left: 4px; }
.demo-btn { padding: 4px 9px; border-radius: 6px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; cursor: pointer; font-size: 12px; }
.demo-btn:hover { border-color: #38bdf8; }
.demo-btn.active { border-color: #38bdf8; background: #0284c7; }
.demo-btn.ghost { border-style: dashed; color: #cbd5e1; }
.tip-bar { padding: 5px 12px; background: #0b1220; border-top: 1px solid #1e293b; font-size: 12px; color: #38bdf8; }
.stage { flex: 1; min-height: 0; }
</style>
