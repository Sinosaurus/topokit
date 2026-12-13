# 03. 七大布局、框选子图重排与增量加点

**适用场景**：需要为用户提供一键切换多种拓扑排布风格（分层、网格、力导向、环形、同心圆、辐射），同时支持“只对框选中的局部节点重新排版”以及“新发现设备增量入图时不打乱老节点位置”。

## 核心知识点

- `runDocumentLayout(doc, algorithm, opts)`：全图确定性布局，支持 `Ctrl+Z` 一键撤销。
- `runSubgraphLayout(doc, selectedIds, algorithm, { preserveCentroid: true })`：框选局部子图就地重排。
- `runDocumentIncrementalLayout(doc, newNodeIds, opts)`：将新增节点无重叠地摆放到其邻居附近，保持其余区域稳定。

## 完整代码

```vue
<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@topo/core';
import {
  runDocumentIncrementalLayout,
  runDocumentLayout,
  runSubgraphLayout,
} from '@topo/layout';
import { TopoView } from '@topo/vue';
import { createItNetDemoDocument, itNetPack } from '@topo/preset-itnet';

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const doc = createItNetDemoDocument();
let seq = 1;

const algorithms = [
  { id: 'layered', label: '分层有向图' },
  { id: 'grid', label: '矩阵网格' },
  { id: 'force', label: '力导向' },
  { id: 'circular', label: '环形' },
  { id: 'concentric', label: '同心圆' },
  { id: 'radial', label: '辐射树' },
] as const;

// 1. 全图布局
function applyFullLayout(algorithm: (typeof algorithms)[number]['id']) {
  const engine = engineRef.value;
  if (!engine) return;
  const cur = engine.getDocument();
  const nextPositions = runDocumentLayout(cur, algorithm, {
    seed: cur.views[cur.activeView]?.layoutSeed ?? 42,
  });

  engine.transaction(`layout:${algorithm}`, apply => {
    apply({
      kind: 'view.setPositions',
      viewKey: cur.activeView,
      positions: nextPositions,
    });
  });
  topoRef.value?.fitView();
}

// 2. 仅重排框选中的局部子图（其余节点位置纹丝不动）
function relayoutSelectionCircular() {
  const engine = engineRef.value;
  if (!engine || selectedIds.value.length < 2) return;
  const cur = engine.getDocument();
  const patch = runSubgraphLayout(cur, selectedIds.value, 'circular', {
    preserveCentroid: true,
  });

  engine.transaction('layout:subgraph', apply => {
    apply({
      kind: 'view.setPositions',
      viewKey: cur.activeView,
      positions: patch,
    });
  });
}

// 3. 增量新增一台服务器并锚定在其直连交换机附近（零重叠、不扰动无关节点）
function addNodeIncrementally() {
  const engine = engineRef.value;
  if (!engine) return;
  const id = `srv-new-${seq++}`;
  const targetSwitch = 'sw-core-01';

  engine.transaction(`add-incremental:${id}`, apply => {
    apply({
      kind: 'node.add',
      node: {
        id,
        type: 'device-card',
        label: `扩容节点-${seq - 1}`,
        groupId: null,
        attrs: {
          deviceType: 'server',
          mgmtIp: `10.20.9.${10 + seq}`,
          subnet: '10.20.9.0/24',
          secZone: 'app',
          status: 'up',
          alarmCount: 0,
          metrics: { cpu: 25 },
        },
      },
    });
    apply({
      kind: 'edge.add',
      edge: {
        id: `e-${targetSwitch}-${id}`,
        type: 'physical-link',
        source: targetSwitch,
        target: id,
        directed: true,
        label: '25G-New',
        attrs: {},
      },
    });
  });

  // 基于当前文档执行增量定位
  const updated = engine.getDocument();
  const incPositions = runDocumentIncrementalLayout(updated, [id], {
    stability: 0.85,
    maxDisplacement: 120,
  });
  engine.transaction(`place:${id}`, apply => {
    apply({
      kind: 'view.setPositions',
      viewKey: updated.activeView,
      positions: incPositions,
    });
  });
  engine.selection.set([id]);
}
</script>

<template>
  <div class="layout-demo">
    <div class="bar">
      <button v-for="alg in algorithms" :key="alg.id" @click="applyFullLayout(alg.id)">
        {{ alg.label }}
      </button>
      <button :disabled="selectedIds.length < 2" @click="relayoutSelectionCircular">
        框选子图环形重排 ({{ selectedIds.length }})
      </button>
      <button @click="addNodeIncrementally">+ 增量扩容节点</button>
    </div>

    <div class="stage">
      <TopoView
        ref="topoRef"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        v-model:selection="selectedIds"
        @ready="e => (engineRef = e)"
      />
    </div>
  </div>
</template>

<style scoped>
.layout-demo { display: flex; flex-direction: column; height: 580px; }
.bar { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px; }
.stage { flex: 1; min-height: 0; }
</style>
```
