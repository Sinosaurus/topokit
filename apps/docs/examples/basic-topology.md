# 01. 最小拓扑与纯展示轻量模式

**适用场景**：监控大屏、工单详情页或 CMDB 资产卡片中只需要“只读展示一张拓扑图 + 鼠标悬浮查看详情 + 缩放聚焦”，不需要拖拽编辑、不需要前端重排布局，要求首屏包体尽可能小。

## 核心知识点

- 仅引入 `@topo/core`、`@topo/scene`、`@topo/adapter-kit`、`@topo/vue`（不引入 `@topo/layout` 与重型插件）。
- 通过 `:readonly="true"` 自动屏蔽编辑手势，左键任意处拖动即可平滑平移画布。
- 通过 `#tooltip` 插槽渲染节点/连线悬浮卡片，通过 `topoRef.fitView()` / `focusNode()` 控制视角。

## 完整代码

```vue
<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import {
  TOPO_PROTOCOL_VERSION,
  type ElementId,
  type TopoDocument,
  type TopoEngineInstance,
} from '@topo/core';
import { TopoView } from '@topo/vue';

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);

// 后端直接下发坐标时，前端无需引入 @topo/layout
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
      { id: 'cdn', type: 'default-node', label: '边缘 CDN', groupId: null, attrs: { status: 'up', qps: '42k/s' } },
      { id: 'waf', type: 'default-node', label: '云 WAF', groupId: null, attrs: { status: 'up', qps: '38k/s' } },
      { id: 'pay-api', type: 'default-node', label: '支付网关', groupId: null, attrs: { status: 'degraded', qps: '12k/s' } },
      { id: 'ledger-db', type: 'default-node', label: '账务主库', groupId: null, attrs: { status: 'up', qps: '4.5k/s' } },
    ],
    edges: [
      { id: 'e1', type: 'default-edge', source: 'cdn', target: 'waf', directed: true, label: 'HTTPS', attrs: { rtt: '4ms' } },
      { id: 'e2', type: 'default-edge', source: 'waf', target: 'pay-api', directed: true, label: 'gRPC', attrs: { rtt: '9ms' } },
      { id: 'e3', type: 'default-edge', source: 'pay-api', target: 'ledger-db', directed: true, label: 'TLS-SQL', attrs: { rtt: '21ms' } },
    ],
  },
  groups: [],
  zoneDimensions: [],
  activeView: '__none__',
  views: {
    __none__: {
      viewKey: '__none__',
      positions: {
        cdn: [120, 200],
        waf: [360, 200],
        'pay-api': [600, 200],
        'ledger-db': [840, 200],
      },
      pinned: {},
      edgeRoutes: {},
      layoutSpec: {
        root: { algorithm: 'layered' },
        incremental: { neighborhoodHops: 1, maxDisplacement: 120, stability: 0.85, fullRelayoutRatio: 0.3, compactOnRemove: false },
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
    themeId: 'ops-dark',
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
      <button @click="topoRef?.fitView()">全局居中</button>
      <button @click="topoRef?.focusNode('pay-api')">聚焦告警节点（支付网关）</button>
      <span>当前选中：{{ selectedIds[0] ?? '无' }}</span>
    </header>

    <div class="viewer-canvas">
      <TopoView
        ref="topoRef"
        :document="doc"
        :readonly="true"
        theme="ops-dark"
        v-model:selection="selectedIds"
        @ready="engine => (engineRef = engine)"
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
.viewer-shell { display: flex; flex-direction: column; height: 520px; border: 1px solid #1e293b; border-radius: 8px; overflow: hidden; }
.viewer-bar { display: flex; gap: 10px; align-items: center; padding: 8px 12px; background: #0f172a; color: #e2e8f0; font-size: 13px; }
.viewer-canvas { flex: 1; min-height: 0; }
.tip-card { padding: 8px 10px; border-radius: 6px; background: rgba(15, 23, 42, 0.94); border: 1px solid #334155; color: #f8fafc; font-size: 12px; line-height: 1.5; }
</style>
```

## 关键点说明

- **为什么包体最小**：本示例完全没有引入 `@topo/layout`、`@topo/collab-yjs`、`@topo/plugin-*` 或 `@topo/export-*`，Vite 打包后仅包含核心渲染与交互链路。
- **数据编码即时生效**：`styles.encodings` 会根据 `attrs.status` 自动把 `pay-api` 的边框渲染为告警色，无需任何手写状态样式代码。
