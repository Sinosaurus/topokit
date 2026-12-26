<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-edge-connectors',
  title: '平滑曲线、圆角正交与多条平行光滑曲线展开',
  nodes: [
    {
      id: 'sw-a',
      type: 'device-card',
      label: '核心交换机 A',
      groupId: null,
      attrs: { deviceType: 'switch', ip: '10.4.0.1', status: 'up', cpu: 44 },
    },
    {
      id: 'sw-b',
      type: 'device-card',
      label: '核心交换机 B',
      groupId: null,
      attrs: { deviceType: 'switch', ip: '10.4.0.2', status: 'up', cpu: 48 },
    },
    {
      id: 'fw',
      type: 'device-card',
      label: '防火墙节点',
      groupId: null,
      attrs: { deviceType: 'firewall', ip: '10.4.0.10', status: 'up', cpu: 36 },
    },
    {
      id: 'db',
      type: 'device-card',
      label: '灾备数据库',
      groupId: null,
      attrs: { deviceType: 'database', ip: '10.4.0.20', status: 'up', cpu: 52 },
    },
  ],
  edges: [
    // 5 条平行边自动扇形展开为互不重叠的光滑二次贝塞尔曲线
    { id: 'e-p1', type: 'physical-link', source: 'sw-a', target: 'sw-b', directed: true, label: 'VLAN-10', attrs: {} },
    { id: 'e-p2', type: 'physical-link', source: 'sw-a', target: 'sw-b', directed: true, label: 'VLAN-20', attrs: {} },
    { id: 'e-p3', type: 'physical-link', source: 'sw-a', target: 'sw-b', directed: true, label: 'VLAN-30', attrs: {} },
    { id: 'e-p4', type: 'physical-link', source: 'sw-b', target: 'sw-a', directed: true, label: '心跳同步', attrs: {} },
    { id: 'e-p5', type: 'physical-link', source: 'sw-b', target: 'sw-a', directed: true, label: '热备通道', attrs: {} },
    // 圆角正交连线与直连对比
    {
      id: 'e-ortho',
      type: 'physical-link',
      source: 'sw-a',
      target: 'fw',
      directed: true,
      label: '90° 圆角正交',
      attrs: {},
    },
    {
      id: 'e-straight',
      type: 'physical-link',
      source: 'sw-b',
      target: 'db',
      directed: true,
      label: '直线连接',
      attrs: {},
    },
  ],
  positions: {
    'sw-a': [200, 120],
    'sw-b': [620, 120],
    fw: [320, 290],
    db: [680, 290],
  },
  edgeRoutes: {
    'e-ortho': { mode: 'orthogonal', cornerRadius: 10 },
    'e-straight': { mode: 'straight' },
  },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const anchorMode = ref<'edge' | 'center'>('edge');
const tip = ref(
  '上方两台交换机之间包含 5 条平行连线，默认自动按法向展开为互不重叠的平滑曲线；下方展示圆角正交与直线对比'
);

function switchAllConnector(mode: 'auto-curve' | 'straight' | 'orthogonal') {
  const engine = engineRef.value;
  if (!engine) return;
  const edges = engine.getDocument().graph.edges;
  engine.transaction(`edge:connector:${mode}`, (apply) => {
    for (const e of edges) {
      apply({
        op: 'route.set',
        view: engine.state.activeView,
        id: e.id,
        value: mode === 'orthogonal' ? { mode: 'orthogonal', cornerRadius: 10 } : { mode },
      });
    }
  });
  tip.value = `已将全图连线切换为 ${mode} 模式`;
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <button class="demo-btn" @click="switchAllConnector('auto-curve')">平行光滑曲线</button>
      <button class="demo-btn" @click="switchAllConnector('orthogonal')">圆角 90° 正交</button>
      <button class="demo-btn" @click="switchAllConnector('straight')">直线连接</button>
      <button class="demo-btn active" @click="anchorMode = anchorMode === 'edge' ? 'center' : 'edge'">
        端点锚点：{{ anchorMode === 'edge' ? '贴边裁剪 (edge)' : '中心连线 (center)' }}
      </button>
    </div>
    <div class="tip-bar">{{ tip }}</div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :edge-anchor-mode="anchorMode"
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
