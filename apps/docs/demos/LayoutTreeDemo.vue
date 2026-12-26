<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { runDocumentLayout } from '@kaiyangjs/layout';
import { TopoView } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-layout-tree',
  title: '树布局：组织架构树与脑图辐射树',
  nodes: [
    {
      id: 'ceo',
      type: 'device-card',
      label: '技术研发中心',
      groupId: null,
      attrs: { deviceType: 'cloud', ip: 'Root · 120 人', status: 'up', cpu: 30 },
    },
    {
      id: 'fe',
      type: 'device-card',
      label: '前端架构部',
      groupId: null,
      attrs: { deviceType: 'router', ip: '可视化与组件库', status: 'up', cpu: 45 },
    },
    {
      id: 'be',
      type: 'device-card',
      label: '云原生后端部',
      groupId: null,
      attrs: { deviceType: 'switch', ip: '微服务与引擎', status: 'up', cpu: 52 },
    },
    {
      id: 'fe-1',
      type: 'device-card',
      label: '拓扑引擎组',
      groupId: null,
      attrs: { deviceType: 'server', ip: 'Kaiyang Core', status: 'up', cpu: 38 },
    },
    {
      id: 'fe-2',
      type: 'device-card',
      label: '设计系统组',
      groupId: null,
      attrs: { deviceType: 'server', ip: 'UI Tokens', status: 'up', cpu: 28 },
    },
    {
      id: 'be-1',
      type: 'device-card',
      label: '图计算与存储组',
      groupId: null,
      attrs: { deviceType: 'database', ip: 'Graph Engine', status: 'up', cpu: 62 },
    },
    {
      id: 'be-2',
      type: 'device-card',
      label: '实时协同网关组',
      groupId: null,
      attrs: { deviceType: 'firewall', ip: 'CRDT Sync', status: 'up', cpu: 41 },
    },
  ],
  edges: [
    { id: 'e-1', type: 'physical-link', source: 'ceo', target: 'fe', directed: true, attrs: {} },
    { id: 'e-2', type: 'physical-link', source: 'ceo', target: 'be', directed: true, attrs: {} },
    { id: 'e-3', type: 'physical-link', source: 'fe', target: 'fe-1', directed: true, attrs: {} },
    { id: 'e-4', type: 'physical-link', source: 'fe', target: 'fe-2', directed: true, attrs: {} },
    { id: 'e-5', type: 'physical-link', source: 'be', target: 'be-1', directed: true, attrs: {} },
    { id: 'e-6', type: 'physical-link', source: 'be', target: 'be-2', directed: true, attrs: {} },
  ],
  positions: {
    ceo: [440, 70],
    fe: [250, 190],
    be: [630, 190],
    'fe-1': [140, 310],
    'fe-2': [340, 310],
    'be-1': [540, 310],
    'be-2': [740, 310],
  },
  edgeRoutes: {
    'e-1': { mode: 'orthogonal', cornerRadius: 8 },
    'e-2': { mode: 'orthogonal', cornerRadius: 8 },
    'e-3': { mode: 'orthogonal', cornerRadius: 8 },
    'e-4': { mode: 'orthogonal', cornerRadius: 8 },
    'e-5': { mode: 'orthogonal', cornerRadius: 8 },
    'e-6': { mode: 'orthogonal', cornerRadius: 8 },
  },
});

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const tip = ref('支持在自上而下组织树（TB）、从左到右脑图树（LR）与中心辐射树（Radial）之间一键切换');

function applyTreeLayout(mode: 'TB' | 'LR' | 'radial') {
  const engine = engineRef.value;
  if (!engine) return;
  const res =
    mode === 'radial'
      ? runDocumentLayout(engine.getDocument(), { algorithm: 'radial' })
      : runDocumentLayout(engine.getDocument(), { algorithm: 'dagre', direction: mode });
  engine.execute('node.setPosition', {
    positions: Object.entries(res.positions).map(([id, value]) => ({ id, value })),
  });
  topoRef.value?.fitView();
  tip.value =
    mode === 'TB'
      ? '已切换为「自上而下组织架构树 (TB)」'
      : mode === 'LR'
        ? '已切换为「从左到右脑图树 (LR)」'
        : '已切换为「中心辐射树 (Radial)」';
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <button class="demo-btn" @click="applyTreeLayout('TB')">组织架构树 (自上而下)</button>
      <button class="demo-btn" @click="applyTreeLayout('LR')">脑图树 (从左到右)</button>
      <button class="demo-btn" @click="applyTreeLayout('radial')">中心辐射树</button>
      <button class="demo-btn" @click="topoRef?.fitView()">适应画布</button>
    </div>
    <div class="tip-bar">{{ tip }}</div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        ref="topoRef"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        v-model:selection="selectedIds"
        @ready="(e) => (engineRef = e)"
      />
    </div>
  </div>
</template>

<style scoped>
.demo-box {
  display: flex;
  flex-direction: column;
  height: 460px;
  border: 1px solid var(--tk-demo-border);
  border-radius: 8px;
  overflow: hidden;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
}
.demo-btn {
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.demo-btn:hover {
  border-color: #38bdf8;
}
.tip-bar {
  padding: 5px 12px;
  background: var(--tk-demo-bar-bg);
  border-top: 1px solid var(--tk-demo-border);
  font-size: 12px;
  color: #38bdf8;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
