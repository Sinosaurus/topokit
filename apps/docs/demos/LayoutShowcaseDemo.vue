<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance, Vec2 } from '@kaiyangjs/core';
import { runDocumentIncrementalLayout, runDocumentLayout, runSubgraphLayout } from '@kaiyangjs/layout';
import { TopoView } from '@kaiyangjs/vue';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';

const { topoTheme, topoLocale, localizeDoc } = useDemoTheme();

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const activeAlgorithm = ref<string>('grid');
const doc = localizeDoc(createItNetDemoDocument());
let seq = 1;

const algorithms = [
  { id: 'dagre', label: '分层 Dagre' },
  { id: 'elk-layered', label: 'ELK 分层' },
  { id: 'grid', label: '网格' },
  { id: 'force', label: '力导向' },
  { id: 'circular', label: '环形' },
  { id: 'concentric', label: '同心圆' },
  { id: 'radial', label: '辐射' },
] as const;

function toPositionList(positions: Record<ElementId, Vec2>) {
  return Object.entries(positions).map(([id, value]) => ({ id, value }));
}

function applyFullLayout(algorithm: (typeof algorithms)[number]['id']) {
  const engine = engineRef.value;
  if (!engine) return;
  activeAlgorithm.value = algorithm;
  const cur = engine.getDocument();
  const nextPositions = runDocumentLayout(cur, {
    algorithm,
    seed: cur.views[cur.activeView]?.layoutSeed ?? 42,
  });
  engine.execute('node.setPosition', {
    positions: toPositionList(nextPositions),
  });
  topoRef.value?.fitView();
}

function relayoutSelectionCircular() {
  const engine = engineRef.value;
  if (!engine || selectedIds.value.length < 2) return;
  const cur = engine.getDocument();
  const patch = runSubgraphLayout(cur, selectedIds.value, {
    algorithm: 'circular',
    avoidOverlap: true,
  });
  engine.execute('node.setPosition', {
    positions: toPositionList(patch),
  });
}

function addNodeIncrementally() {
  const engine = engineRef.value;
  if (!engine) return;
  const idx = seq++;
  const id = `srv-new-${idx}`;
  engine.transaction(`add-incremental:${id}`, (apply) => {
    apply({
      op: 'node.add',
      node: {
        id,
        type: 'device-card',
        label: `扩容节点-${idx}`,
        groupId: null,
        attrs: {
          deviceType: 'server',
          mgmtIp: `10.20.9.${10 + idx}`,
          subnet: '10.20.9.0/24',
          secZone: 'app',
          status: 'up',
          alarmCount: 0,
          metrics: { cpu: 25 },
        },
      },
    });
    apply({
      op: 'edge.add',
      edge: {
        id: `e-sw-core-01-${id}`,
        type: 'physical-link',
        source: 'sw-core-01',
        target: id,
        directed: true,
        label: '25G-New',
        attrs: {},
      },
    });
  });

  const updated = engine.getDocument();
  const incPositions = runDocumentIncrementalLayout(updated, {
    targetIds: [id],
    treatTargetsAsNew: true,
    stability: 0.85,
    maxDisplacement: 120,
  });
  engine.execute('node.setPosition', {
    positions: toPositionList(incPositions),
  });
  engine.selection.set([id]);
}
</script>

<template>
  <div class="layout-demo">
    <div class="bar">
      <button
        v-for="alg in algorithms"
        :key="alg.id"
        class="demo-btn"
        :class="{ active: activeAlgorithm === alg.id }"
        @click="applyFullLayout(alg.id)"
      >
        {{ alg.label }}
      </button>
      <button class="demo-btn" :disabled="selectedIds.length < 2" @click="relayoutSelectionCircular">
        框选子图重排 ({{ selectedIds.length }})
      </button>
      <button class="demo-btn accent" @click="addNodeIncrementally">+ 增量扩容节点</button>
    </div>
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
.layout-demo {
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
  border-color: #38bdf8;
  background: #0284c7;
  color: var(--tk-demo-accent-text);
}
.demo-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.demo-btn.accent {
  border-color: #0284c7;
  background: #0369a1;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
