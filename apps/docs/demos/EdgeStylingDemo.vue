<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-edge-styling',
  title: '连线样式、全局线宽与高扇出焦点隔离',
  nodes: [
    {
      id: 'hub',
      type: 'device-card',
      label: '核心汇聚交换机',
      groupId: null,
      attrs: { deviceType: 'switch', ip: '10.9.0.1', status: 'up', cpu: 52 },
    },
    {
      id: 'a',
      type: 'device-card',
      label: '默认实线链路',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.9.0.11', status: 'up', cpu: 22 },
    },
    {
      id: 'b',
      type: 'device-card',
      label: '告警加粗红线',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.9.0.12', status: 'down', cpu: 91, alarmCount: 3 },
    },
    {
      id: 'c',
      type: 'device-card',
      label: '虚线备份隧道',
      groupId: null,
      attrs: { deviceType: 'firewall', ip: '10.9.0.13', status: 'degraded', cpu: 64 },
    },
    {
      id: 'd',
      type: 'device-card',
      label: '点划线异步复制',
      groupId: null,
      attrs: { deviceType: 'database', ip: '10.9.0.14', status: 'up', cpu: 41 },
    },
  ],
  edges: [
    {
      id: 'e-default',
      type: 'physical-link',
      source: 'hub',
      target: 'a',
      directed: true,
      label: '默认 1.2px',
      attrs: {},
    },
    {
      id: 'e-crit',
      type: 'physical-link',
      source: 'hub',
      target: 'b',
      directed: true,
      label: '告警粗线 3.2px',
      attrs: {},
    },
    { id: 'e-dash', type: 'physical-link', source: 'hub', target: 'c', directed: true, label: '虚线 8,4', attrs: {} },
    {
      id: 'e-dot',
      type: 'physical-link',
      source: 'hub',
      target: 'd',
      directed: true,
      label: '点划线 10,4,2,4',
      attrs: {},
    },
  ],
  positions: {
    hub: [180, 195],
    a: [560, 65],
    b: [560, 150],
    c: [560, 235],
    d: [560, 320],
  },
  styles: {
    overrides: {
      'e-crit': { edgeColor: { literal: '#f43f5e' }, edgeWidth: { literal: 3.2 } },
      'e-dash': { edgeColor: { literal: '#38bdf8' }, edgeWidth: { literal: 2.0 }, edgeDash: { literal: '8,4' } },
      'e-dot': { edgeColor: { literal: '#a78bfa' }, edgeWidth: { literal: 1.8 }, edgeDash: { literal: '10,4,2,4' } },
    },
  },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const edgeWidthScale = ref(1.0);
const focusMode = ref(false);
const tip = ref('拖动「全局线宽」滑块可实时按比例调节全图连线粗细，开启「焦点隔离」后悬停节点可仅聚焦关联连线');

function styleSelectedEdge(color: string, width: number, dash: string) {
  const engine = engineRef.value;
  if (!engine) return;
  const edgeId = selectedIds.value.find((id) => engine.state.getEdge(id)) ?? 'e-default';
  engine.execute('style.setOverride', {
    ids: [edgeId],
    props: {
      edgeColor: { literal: color },
      edgeWidth: { literal: width },
      edgeDash: { literal: dash },
    },
    merge: true,
  });
  tip.value = `已更新连线 ${edgeId} 样式（颜色 ${color} / 线宽 ${width}px）`;
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <span class="grp-label">全局线宽</span>
      <input v-model.number="edgeWidthScale" type="range" min="0.4" max="2.5" step="0.1" class="slider" />
      <span class="val">{{ edgeWidthScale.toFixed(1) }}x</span>
      <button class="demo-btn" :class="{ active: focusMode }" @click="focusMode = !focusMode">
        {{ focusMode ? '焦点隔离：开' : '焦点隔离：关' }}
      </button>
      <span class="grp-label">选中边改色</span>
      <button class="demo-btn" @click="styleSelectedEdge('#22c55e', 2.4, '')">绿色实线</button>
      <button class="demo-btn" @click="styleSelectedEdge('#f59e0b', 2.2, '6,4')">琥珀虚线</button>
    </div>
    <div class="tip-bar">{{ tip }}</div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :edge-width-scale="edgeWidthScale"
        :focus-mode="focusMode"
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
  align-items: center;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
}
.grp-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--tk-demo-muted);
  margin-left: 4px;
}
.val {
  font-size: 12px;
  color: var(--tk-demo-text);
  min-width: 34px;
}
.slider {
  width: 88px;
  accent-color: #38bdf8;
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
.demo-btn.active {
  background: #0284c7;
  border-color: #38bdf8;
  color: var(--tk-demo-accent-text);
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
