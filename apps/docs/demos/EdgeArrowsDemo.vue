<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

type ArrowKind = 'none' | 'triangle' | 'vee' | 'circle';

const doc = createDemoDoc({
  id: 'demo-edge-arrows',
  title: '连线起止箭头样式组合',
  nodes: [
    {
      id: 'l1',
      type: 'device-card',
      label: '源端 A',
      groupId: null,
      attrs: { deviceType: 'router', ip: 'Triangle', status: 'up', cpu: 20 },
    },
    {
      id: 'r1',
      type: 'device-card',
      label: '宿端 A',
      groupId: null,
      attrs: { deviceType: 'server', ip: '单向实心三角', status: 'up', cpu: 24 },
    },
    {
      id: 'l2',
      type: 'device-card',
      label: '源端 B',
      groupId: null,
      attrs: { deviceType: 'router', ip: 'Vee', status: 'up', cpu: 30 },
    },
    {
      id: 'r2',
      type: 'device-card',
      label: '宿端 B',
      groupId: null,
      attrs: { deviceType: 'server', ip: '单向尖角箭头', status: 'up', cpu: 34 },
    },
    {
      id: 'l3',
      type: 'device-card',
      label: '源端 C',
      groupId: null,
      attrs: { deviceType: 'switch', ip: 'Circle -> Triangle', status: 'up', cpu: 40 },
    },
    {
      id: 'r3',
      type: 'device-card',
      label: '宿端 C',
      groupId: null,
      attrs: { deviceType: 'database', ip: '起点圆点 + 终点三角', status: 'up', cpu: 44 },
    },
    {
      id: 'l4',
      type: 'device-card',
      label: '源端 D',
      groupId: null,
      attrs: { deviceType: 'firewall', ip: 'Bidirectional', status: 'degraded', cpu: 65 },
    },
    {
      id: 'r4',
      type: 'device-card',
      label: '宿端 D',
      groupId: null,
      attrs: { deviceType: 'cloud', ip: '双向箭头', status: 'up', cpu: 50 },
    },
  ],
  edges: [
    {
      id: 'e-tri',
      type: 'physical-link',
      source: 'l1',
      target: 'r1',
      directed: true,
      label: 'none -> triangle',
      attrs: {},
    },
    { id: 'e-vee', type: 'physical-link', source: 'l2', target: 'r2', directed: true, label: 'none -> vee', attrs: {} },
    {
      id: 'e-cir',
      type: 'physical-link',
      source: 'l3',
      target: 'r3',
      directed: true,
      label: 'circle -> triangle',
      attrs: {},
    },
    { id: 'e-bi', type: 'physical-link', source: 'l4', target: 'r4', directed: true, label: 'vee <-> vee', attrs: {} },
  ],
  positions: {
    l1: [160, 70],
    r1: [560, 70],
    l2: [160, 155],
    r2: [560, 155],
    l3: [160, 240],
    r3: [560, 240],
    l4: [160, 325],
    r4: [560, 325],
  },
  styles: {
    overrides: {
      'e-tri': {
        arrowSource: { literal: 'none' },
        arrowTarget: { literal: 'triangle' },
        edgeColor: { literal: '#38bdf8' },
        edgeWidth: { literal: 2 },
      },
      'e-vee': {
        arrowSource: { literal: 'none' },
        arrowTarget: { literal: 'vee' },
        edgeColor: { literal: '#34d399' },
        edgeWidth: { literal: 2 },
      },
      'e-cir': {
        arrowSource: { literal: 'circle' },
        arrowTarget: { literal: 'triangle' },
        edgeColor: { literal: '#a78bfa' },
        edgeWidth: { literal: 2 },
      },
      'e-bi': {
        arrowSource: { literal: 'vee' },
        arrowTarget: { literal: 'vee' },
        edgeColor: { literal: '#f59e0b' },
        edgeWidth: { literal: 2.2 },
      },
    },
  },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const tip = ref('选中任意连线后，可通过上方按钮实时切换起点（arrowSource）与终点（arrowTarget）箭头样式');

function setArrows(source: ArrowKind, target: ArrowKind) {
  const engine = engineRef.value;
  if (!engine) return;
  const edgeId = selectedIds.value.find((id) => engine.state.getEdge(id)) ?? 'e-tri';
  engine.execute('style.setOverride', {
    ids: [edgeId],
    props: {
      arrowSource: { literal: source },
      arrowTarget: { literal: target },
    },
    merge: true,
  });
  tip.value = `连线 ${edgeId} 箭头已更新为：${source} -> ${target}`;
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <span class="grp-label">选中边切换箭头</span>
      <button class="demo-btn" @click="setArrows('none', 'triangle')">单向三角</button>
      <button class="demo-btn" @click="setArrows('none', 'vee')">单向尖角 (Vee)</button>
      <button class="demo-btn" @click="setArrows('circle', 'triangle')">圆点 → 三角</button>
      <button class="demo-btn" @click="setArrows('triangle', 'triangle')">双向三角</button>
      <button class="demo-btn" @click="setArrows('circle', 'circle')">双端圆点</button>
      <button class="demo-btn" @click="setArrows('none', 'none')">无箭头</button>
    </div>
    <div class="tip-bar">{{ tip }}</div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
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
  height: 450px;
  border: 1px solid var(--tk-demo-border);
  border-radius: 8px;
  overflow: hidden;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
}
.grp-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--tk-demo-muted);
}
.demo-btn {
  padding: 4px 9px;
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
