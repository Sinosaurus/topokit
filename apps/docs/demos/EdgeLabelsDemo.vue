<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-edge-labels',
  title: '连线标签与动态遥测指标展示',
  nodes: [
    {
      id: 'gw',
      type: 'device-card',
      label: 'API 网关',
      groupId: null,
      attrs: { deviceType: 'router', ip: '10.3.0.1', status: 'up', cpu: 42 },
    },
    {
      id: 'auth',
      type: 'device-card',
      label: '鉴权服务',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.3.0.11', status: 'up', cpu: 30 },
    },
    {
      id: 'order',
      type: 'device-card',
      label: '订单服务',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.3.0.12', status: 'degraded', cpu: 76 },
    },
    {
      id: 'db',
      type: 'device-card',
      label: '核心账务库',
      groupId: null,
      attrs: { deviceType: 'database', ip: '10.3.0.21', status: 'up', cpu: 58 },
    },
  ],
  edges: [
    {
      id: 'e-1',
      type: 'physical-link',
      source: 'gw',
      target: 'auth',
      directed: true,
      label: 'gRPC · 3.2ms',
      attrs: { bandwidth: '10G' },
    },
    {
      id: 'e-2',
      type: 'physical-link',
      source: 'gw',
      target: 'order',
      directed: true,
      label: 'HTTPS · 18.4ms',
      attrs: { bandwidth: '40G' },
    },
    {
      id: 'e-3',
      type: 'physical-link',
      source: 'order',
      target: 'db',
      directed: true,
      label: 'TLS-SQL · 4.1Gbps',
      attrs: { bandwidth: '25G' },
    },
    {
      id: 'e-4',
      type: 'physical-link',
      source: 'auth',
      target: 'db',
      directed: true,
      label: '只读副本 · 1.5ms',
      attrs: { bandwidth: '10G' },
    },
  ],
  positions: {
    gw: [140, 180],
    auth: [450, 95],
    order: [450, 265],
    db: [760, 180],
  },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const labelInput = ref('HTTPS · 2.4Gbps');
const tip = ref('单击任意连线或其标签即可选中（标签拾取优先级高于交叉连线），可动态修改标签文字或一键刷新模拟实时延迟');

function applyLabelText() {
  const engine = engineRef.value;
  if (!engine) return;
  const edgeId = selectedIds.value.find((id) => engine.state.getEdge(id)) ?? 'e-2';
  engine.transaction('edge:update-label', (apply) => {
    apply({ op: 'edge.update', id: edgeId, patch: { label: labelInput.value.trim() } });
  });
  tip.value = `已更新连线 ${edgeId} 的标签为「${labelInput.value.trim()}」`;
}

function randomizeMetrics() {
  const engine = engineRef.value;
  if (!engine) return;
  const edgeIds = ['e-1', 'e-2', 'e-3', 'e-4'];
  engine.transaction('edge:random-labels', (apply) => {
    for (const id of edgeIds) {
      const rtt = (1 + Math.random() * 24).toFixed(1);
      const gbps = (0.5 + Math.random() * 9.5).toFixed(1);
      apply({ op: 'edge.update', id, patch: { label: `${gbps}Gbps · ${rtt}ms` } });
    }
  });
  tip.value = '已刷新全图连线的吞吐与延迟标签';
}

function applyMultiLabelsDemo() {
  const engine = engineRef.value;
  if (!engine) return;
  const edgeId = selectedIds.value.find((id) => engine.state.getEdge(id)) ?? 'e-2';
  const curEdge = engine.state.getEdge(edgeId);
  if (!curEdge) return;
  engine.transaction('edge:multi-labels', (apply) => {
    apply({
      op: 'edge.update',
      id: edgeId,
      patch: {
        attrs: {
          ...curEdge.attrs,
          labels: [
            {
              text: '入口 40G',
              position: 'start',
              offset: -12,
              style: {
                color: '#10B981',
                background: 'rgba(16, 185, 129, 0.14)',
                borderColor: '#10B981',
                borderWidth: 1,
                borderRadius: 6,
                fontSize: 10,
              },
            },
            {
              text: '主干通道',
              position: 'center',
              style: {
                color: '#F8FAFC',
                background: '#0284C7',
                borderRadius: 8,
                fontWeight: 700,
                fontSize: 11,
                paddingX: 8,
              },
            },
            {
              text: 'RTT 2.1ms',
              position: 'end',
              offset: 12,
              style: {
                color: '#F59E0B',
                background: 'rgba(245, 158, 11, 0.14)',
                borderColor: '#F59E0B',
                borderWidth: 1,
                borderRadius: 6,
                fontSize: 10,
              },
            },
          ],
        },
      },
    });
  });
  tip.value = `已为连线 ${edgeId} 配置起/中/终多文案及独立样式`;
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <input v-model="labelInput" class="txt-input" placeholder="输入自定义边标签..." @keyup.enter="applyLabelText" />
      <button class="demo-btn primary" @click="applyLabelText">应用到选中连线</button>
      <button class="demo-btn" @click="randomizeMetrics">刷新吞吐/延迟标签</button>
      <button class="demo-btn" @click="applyMultiLabelsDemo">多文案与样式示例</button>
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
  height: 440px;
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
.txt-input {
  width: 190px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-bar-bg);
  color: var(--tk-demo-text);
  font-size: 12px;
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
.demo-btn.primary {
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
