<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { computed, ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-edge-tools',
  title: '边辅助工具（拐点编辑/正交滑块/端点重连/删除）',
  nodes: [
    {
      id: 'n-src',
      type: 'device-card',
      label: '起点节点',
      groupId: null,
      attrs: { deviceType: 'router', ip: '10.5.0.1', status: 'up', cpu: 28 },
    },
    {
      id: 'n-dst-a',
      type: 'device-card',
      label: '主目标节点 A',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.5.0.2', status: 'up', cpu: 40 },
    },
    {
      id: 'n-dst-b',
      type: 'device-card',
      label: '备选重连节点 B',
      groupId: null,
      attrs: { deviceType: 'database', ip: '10.5.0.3', status: 'up', cpu: 35 },
    },
  ],
  edges: [
    {
      id: 'e-bend',
      type: 'physical-link',
      source: 'n-src',
      target: 'n-dst-a',
      directed: true,
      label: '双击加拐点 / 拖端点重连',
      attrs: {},
    },
    {
      id: 'e-ortho',
      type: 'physical-link',
      source: 'n-src',
      target: 'n-dst-b',
      directed: true,
      label: '选中拖动中间菱形滑块',
      attrs: {},
    },
  ],
  positions: {
    'n-src': [160, 175],
    'n-dst-a': [580, 95],
    'n-dst-b': [580, 265],
  },
  edgeRoutes: {
    'e-bend': { mode: 'manual-bends', bends: [{ t: 0.5, n: -36 }], bendStyle: 'curve' },
    'e-ortho': { mode: 'orthogonal', cornerRadius: 8 },
  },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>(['e-bend']);
const tip = ref('选中连线后可拖动白色圆形拐点、菱形正交滑块或蓝/绿端点圆点重连；双击连线新增拐点，双击拐点删除');

const activeEdge = computed(() => {
  const id = selectedIds.value.find((x) => engineRef.value?.state.getEdge(x));
  return id ? (engineRef.value?.state.getEdge(id) ?? null) : null;
});

function reverseActiveEdge() {
  const engine = engineRef.value;
  if (!engine || !activeEdge.value) return;
  const e = activeEdge.value;
  engine.transaction('edge:reverse', (apply) => {
    apply({ op: 'edge.update', id: e.id, patch: { source: e.target, target: e.source } });
  });
  tip.value = `已反转连线 ${e.id} 的起止方向`;
}

function resetActiveRoute() {
  const engine = engineRef.value;
  if (!engine || !activeEdge.value) return;
  engine.execute('edge.setRoute', { edgeId: activeEdge.value.id, route: null });
  tip.value = `已清空连线 ${activeEdge.value.id} 的手工拐点并恢复默认路由`;
}

function deleteActiveEdge() {
  const engine = engineRef.value;
  if (!engine || !activeEdge.value) return;
  const id = activeEdge.value.id;
  engine.execute('graph.applyPatch', { removeEdges: [id], attrsMerge: 'shallow-merge', cascade: 'remove-edges' });
  selectedIds.value = [];
  tip.value = `已删除连线 ${id}（可按 Ctrl+Z 撤销恢复）`;
}
</script>

<template>
  <div class="demo-box">
    <div class="tip-bar">{{ tip }}</div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        v-model:selection="selectedIds"
        @ready="(e) => (engineRef = e)"
      >
        <template #overlay>
          <div v-if="activeEdge" class="edge-tool-bar">
            <span class="tool-title">边工具：{{ activeEdge.id }}</span>
            <button class="t-btn" @click="reverseActiveEdge">反转方向</button>
            <button class="t-btn" @click="resetActiveRoute">重置拐点</button>
            <button class="t-btn danger" @click="deleteActiveEdge">删除连线</button>
          </div>
        </template>
      </TopoView>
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
.tip-bar {
  padding: 6px 12px;
  background: var(--tk-demo-bar-bg);
  border-bottom: 1px solid var(--tk-demo-border);
  font-size: 12px;
  color: #38bdf8;
}
.stage {
  flex: 1;
  min-height: 0;
}
.edge-tool-bar {
  position: absolute;
  top: 12px;
  right: 12px;
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--tk-demo-popover-bg);
  border: 1px solid rgba(56, 189, 248, 0.45);
}
.tool-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--tk-demo-text);
  margin-right: 4px;
}
.t-btn {
  padding: 3px 8px;
  border-radius: 5px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.t-btn.danger {
  background: #7f1d1d;
  border-color: #ef4444;
  color: #fecaca;
}
</style>
