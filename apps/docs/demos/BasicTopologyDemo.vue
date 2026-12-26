<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import { TOPO_PROTOCOL_VERSION, type ElementId, type TopoDocument, type TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';

const { topoTheme, topoLocale } = useDemoTheme();

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);

const doc: TopoDocument = {
  protocolVersion: TOPO_PROTOCOL_VERSION,
  id: 'doc-readonly-showcase',
  meta: {
    title: '支付核心链路（只读展示）',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    domainPacks: [],
    revision: 1,
  },
  graph: {
    attrsPolicy: 'collab',
    nodes: [
      {
        id: 'cdn',
        type: 'default-node',
        label: 'AWS CloudFront',
        groupId: null,
        attrs: { status: 'up', qps: '42k/s' },
      },
      { id: 'waf', type: 'default-node', label: 'AWS WAF', groupId: null, attrs: { status: 'up', qps: '38k/s' } },
      {
        id: 'pay-api',
        type: 'default-node',
        label: 'AWS API Gateway',
        groupId: null,
        attrs: { status: 'degraded', qps: '12k/s' },
      },
      {
        id: 'ledger-db',
        type: 'default-node',
        label: 'AWS Aurora 主库',
        groupId: null,
        attrs: { status: 'up', qps: '4.5k/s' },
      },
    ],
    edges: [
      {
        id: 'e1',
        type: 'default-edge',
        source: 'cdn',
        target: 'waf',
        directed: true,
        label: 'HTTPS',
        attrs: { rtt: '4ms' },
      },
      {
        id: 'e2',
        type: 'default-edge',
        source: 'waf',
        target: 'pay-api',
        directed: true,
        label: 'gRPC',
        attrs: { rtt: '9ms' },
      },
      {
        id: 'e3',
        type: 'default-edge',
        source: 'pay-api',
        target: 'ledger-db',
        directed: true,
        label: 'TLS-SQL',
        attrs: { rtt: '21ms' },
      },
    ],
  },
  groups: [],
  zoneDimensions: [],
  activeView: '__none__',
  views: {
    __none__: {
      viewKey: '__none__',
      positions: {
        cdn: [120, 180],
        waf: [340, 180],
        'pay-api': [560, 180],
        'ledger-db': [780, 180],
      },
      pinned: {},
      edgeRoutes: {},
      layoutSpec: {
        root: { algorithm: 'dagre' },
        incremental: {
          neighborhoodHops: 1,
          maxDisplacement: 120,
          stability: 0.85,
          fullRelayoutRatio: 0.3,
          compactOnRemove: false,
        },
      },
      layoutSeed: 42,
      settings: {
        crossZoneGroup: 'fragment',
        zoneDropPolicy: 'clamp',
        autoPinOnDrag: false,
        snapToGrid: false,
        gridSize: 10,
        maxParallelEdges: 6,
      },
    },
  },
  styles: {
    classes: [],
    encodings: [
      {
        id: 'status-border',
        appliesTo: 'node',
        priority: 10,
        channels: {
          stroke: {
            kind: 'categorical',
            path: 'attrs.status',
            mapping: {
              up: { token: 'color.level.normal' },
              degraded: { token: 'color.level.warning' },
              down: { token: 'color.level.critical' },
            },
            fallback: { token: 'color.node.border' },
          },
        },
      },
    ],
    classAssignments: {},
    overrides: {},
  },
  theme: {
    themeId: 'dark',
    densityId: 'comfortable',
    overridePolicy: 'auto-contrast',
  },
};

function getNodeInfo(id: string) {
  return engineRef.value?.state.getNode(id);
}
</script>

<template>
  <div class="viewer-shell">
    <header class="viewer-bar">
      <button class="demo-btn" @click="topoRef?.fitView()">全局居中</button>
      <button class="demo-btn" @click="topoRef?.focusNode('pay-api')">聚焦告警节点</button>
      <span class="demo-meta">当前选中：{{ selectedIds[0] ?? '无' }}</span>
    </header>

    <div class="viewer-canvas">
      <TopoView
        ref="topoRef"
        :document="doc"
        :readonly="true"
        :theme="topoTheme"
        :locale="topoLocale"
        v-model:selection="selectedIds"
        @ready="(engine) => (engineRef = engine)"
      >
        <template #tooltip="{ target }">
          <div v-if="target.kind === 'node' && target.id" class="tip-card">
            <strong>{{ getNodeInfo(target.id)?.label }}</strong>
            <div>状态：{{ getNodeInfo(target.id)?.attrs.status }}</div>
            <div>吞吐：{{ getNodeInfo(target.id)?.attrs.qps }}</div>
          </div>
        </template>
      </TopoView>
    </div>
  </div>
</template>

<style scoped>
.viewer-shell {
  display: flex;
  flex-direction: column;
  height: 420px;
  border: 1px solid var(--tk-demo-border);
  border-radius: 8px;
  overflow: hidden;
}
.viewer-bar {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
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
.demo-btn:hover {
  border-color: #38bdf8;
}
.demo-meta {
  margin-left: auto;
  color: var(--tk-demo-muted);
}
.viewer-canvas {
  flex: 1;
  min-height: 0;
}
.tip-card {
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--tk-demo-popover-bg);
  border: 1px solid var(--tk-demo-btn-border);
  color: var(--tk-demo-text);
  font-size: 12px;
  line-height: 1.5;
}
</style>
