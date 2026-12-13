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
  { id: 'layered', label: '分层' },
  { id: 'grid', label: '网格' },
  { id: 'force', label: '力导向' },
  { id: 'circular', label: '环形' },
  { id: 'concentric', label: '同心圆' },
  { id: 'radial', label: '辐射' },
] as const;

function applyFullLayout(algorithm: (typeof algorithms)[number]['id']) {
  const engine = engineRef.value;
  if (!engine) return;
  const cur = engine.getDocument();
  const nextPositions = runDocumentLayout(cur, algorithm, {
    seed: cur.views[cur.activeView]?.layoutSeed ?? 42,
  });
  engine.transaction(`layout:${algorithm}`, apply => {
    apply({ kind: 'view.setPositions', viewKey: cur.activeView, positions: nextPositions });
  });
  topoRef.value?.fitView();
}

function relayoutSelectionCircular() {
  const engine = engineRef.value;
  if (!engine || selectedIds.value.length < 2) return;
  const cur = engine.getDocument();
  const patch = runSubgraphLayout(cur, selectedIds.value, 'circular', { preserveCentroid: true });
  engine.transaction('layout:subgraph', apply => {
    apply({ kind: 'view.setPositions', viewKey: cur.activeView, positions: patch });
  });
}

function addNodeIncrementally() {
  const engine = engineRef.value;
  if (!engine) return;
  const id = `srv-new-${seq++}`;
  engine.transaction(`add-incremental:${id}`, apply => {
    apply({
      kind: 'node.add',
      node: {
        id,
        type: 'device-card',
        label: `扩容节点-${seq - 1}`,
        groupId: null,
        attrs: { deviceType: 'server', mgmtIp: `10.20.9.${10 + seq}`, subnet: '10.20.9.0/24', secZone: 'app', status: 'up', alarmCount: 0, metrics: { cpu: 25 } },
      },
    });
    apply({
      kind: 'edge.add',
      edge: { id: `e-sw-core-01-${id}`, type: 'physical-link', source: 'sw-core-01', target: id, directed: true, label: '25G-New', attrs: {} },
    });
  });

  const updated = engine.getDocument();
  const incPositions = runDocumentIncrementalLayout(updated, [id], { stability: 0.85, maxDisplacement: 120 });
  engine.transaction(`place:${id}`, apply => {
    apply({ kind: 'view.setPositions', viewKey: updated.activeView, positions: incPositions });
  });
  engine.selection.set([id]);
}
</script>

<template>
  <div class="layout-demo">
    <div class="bar">
      <button v-for="alg in algorithms" :key="alg.id" class="demo-btn" @click="applyFullLayout(alg.id)">
        {{ alg.label }}
      </button>
      <button class="demo-btn" :disabled="selectedIds.length < 2" @click="relayoutSelectionCircular">
        框选子图重排 ({{ selectedIds.length }})
      </button>
      <button class="demo-btn accent" @click="addNodeIncrementally">+ 增量扩容节点</button>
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
.layout-demo { display: flex; flex-direction: column; height: 480px; border: 1px solid #1e293b; border-radius: 8px; overflow: hidden; }
.bar { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 12px; background: #0f172a; }
.demo-btn { padding: 4px 10px; border-radius: 6px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; cursor: pointer; font-size: 12px; }
.demo-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.demo-btn.accent { border-color: #0284c7; background: #0369a1; }
.stage { flex: 1; min-height: 0; }
</style>
