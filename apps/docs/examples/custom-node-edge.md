# 02. 自定义设备卡片、图标与多线型路由

**适用场景**：业务需要展示定制的卡片布局（矢量图标 + 标题 + 副标题 IP + CPU 进度条 + 告警角标），同时在同一张画布上演示并切换 **自动平行曲线**、**直线**、**90° 正交曼哈顿折线** 与 **手工拐点折线**。

## 核心知识点

- 通过 `DomainPackDefinition` 注册自定义 `nodeTemplates` 与 `edgeTemplates`。
- 通过微内核插件 `ctx.icons.register()` 注入自定义 24×24 矢量 SVG 图标，自动跟随主题着色。
- 通过 `view.setEdgeRoute` 事务命令切换 4 种连线路由模式，并支持 `edgeAnchorMode`（贴边裁剪 vs 中心连接）。

## 完整代码

```vue
<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import {
  TOPO_PROTOCOL_VERSION,
  type DomainPackDefinition,
  type ElementId,
  type TopoDocument,
  type TopoEngineInstance,
} from '@topo/core';
import { TopoView } from '@topo/vue';

// 1. 定义自定义领域包：含矢量图标、服务卡片模板与双线型边模板
const microServicePack: DomainPackDefinition = {
  name: 'demo:microservice-pack',
  version: '1.0.0',
  plugins: [
    {
      name: 'demo:microservice-icons',
      version: '1.0.0',
      enforce: 'pre',
      setup(ctx) {
        ctx.icons.register({
          name: 'gateway',
          viewBox: 24,
          svgPath: 'M4 6h16v12H4ZM8 10h8M8 14h5',
        });
        ctx.icons.register({
          name: 'database',
          viewBox: 24,
          svgPath: 'M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3v12c0 1.7-3.1 3-7 3s-7-1.3-7-3ZM5 12c0 1.7 3.1 3 7 3s7-1.3 7-3',
        });
      },
    },
  ],
  nodeTemplates: [
    {
      type: 'svc-card',
      size: { width: 184, height: 66 },
      shape: 'round-rect',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 8,
          fill: { token: 'color.node.surface' },
          stroke: { token: 'color.node.border' },
          strokeWidth: 1.5,
        },
        {
          kind: 'icon',
          id: 'icon',
          box: { x: 10, y: 12, w: 24, h: 24 },
          icon: { bind: 'attrs.role', fallback: 'gateway' },
          tint: { token: 'color.node.icon' },
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 42, y: 9, w: -10, h: 16 },
          text: { bind: 'label', fallback: 'Service' },
          font: { token: 'font.node.title' },
          color: { token: 'color.text.primary' },
          maxLines: 1,
          overflow: 'ellipsis',
        },
        {
          kind: 'text',
          id: 'ip',
          box: { x: 42, y: 28, w: -10, h: 14 },
          text: { bind: 'attrs.host', fallback: '' },
          font: { token: 'font.node.caption' },
          color: { token: 'color.text.secondary' },
          maxLines: 1,
          overflow: 'ellipsis',
        },
        {
          kind: 'bar',
          id: 'cpu',
          box: { x: 10, y: 52, w: -10, h: 5 },
          value: { bind: 'attrs.metrics.cpu', fallback: 0 },
          max: 100,
          fill: { token: 'color.level.normal' },
          track: { token: 'color.node.track' },
        },
        {
          kind: 'badge',
          id: 'alarm',
          anchor: 'top-right',
          text: { bind: 'attrs.alarmCount', fallback: '' },
          fill: { token: 'color.level.critical' },
        },
      ],
    },
  ],
  edgeTemplates: [
    { type: 'rpc-link', line: { width: 2, color: { token: 'color.edge.default' } }, arrow: { target: 'triangle', size: 8 } },
    { type: 'async-mq', line: { width: 1.6, color: { token: 'color.edge.default' }, dash: '6,4' }, arrow: { target: 'vee', size: 7 } },
  ],
};

// 2. 文档中包含平行双边、正交折线与手工拐点示例
const doc: TopoDocument = {
  protocolVersion: TOPO_PROTOCOL_VERSION,
  id: 'doc-custom-routing',
  meta: {
    title: '自定义模板与多线型路由示例',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    domainPacks: [{ name: microServicePack.name, version: microServicePack.version }],
    revision: 1,
  },
  graph: {
    attrsPolicy: 'collab',
    nodes: [
      { id: 'gw', type: 'svc-card', label: 'Ingress 网关', groupId: null, attrs: { role: 'gateway', host: '10.1.0.10:443', metrics: { cpu: 42 }, alarmCount: 0 } },
      { id: 'auth', type: 'svc-card', label: '认证中心', groupId: null, attrs: { role: 'gateway', host: '10.1.2.15:8080', metrics: { cpu: 68 }, alarmCount: 1 } },
      { id: 'db', type: 'svc-card', label: '用户主库', groupId: null, attrs: { role: 'database', host: '10.1.9.20:3306', metrics: { cpu: 81 }, alarmCount: 2 } },
    ],
    edges: [
      { id: 'e-par-1', type: 'rpc-link', source: 'gw', target: 'auth', directed: true, label: 'gRPC-主', attrs: {} },
      { id: 'e-par-2', type: 'rpc-link', source: 'gw', target: 'auth', directed: true, label: 'gRPC-备', attrs: {} },
      { id: 'e-ortho', type: 'rpc-link', source: 'auth', target: 'db', directed: true, label: '90° 正交读写', attrs: {} },
      { id: 'e-bend', type: 'async-mq', source: 'gw', target: 'db', directed: true, label: '审计旁路(拐点)', attrs: {} },
    ],
  },
  groups: [],
  zoneDimensions: [],
  activeView: '__none__',
  views: {
    __none__: {
      viewKey: '__none__',
      positions: { gw: [180, 160], auth: [520, 160], db: [520, 360] },
      pinned: {},
      edgeRoutes: {
        // 自动平行曲线无需显式配置，两条 gw->auth 边会自动对称散开
        'e-ortho': { mode: 'orthogonal', cornerRadius: 6 },
        'e-bend': { mode: 'manual-bends', bends: [{ t: 0.45, n: 80, smooth: true }] },
      },
      layoutSpec: {
        root: { algorithm: 'grid' },
        incremental: { neighborhoodHops: 1, maxDisplacement: 120, stability: 0.85, fullRelayoutRatio: 0.3, compactOnRemove: false },
      },
      layoutSeed: 42,
      settings: { crossZoneGroup: 'fragment', zoneDropPolicy: 'clamp', autoPinOnDrag: true, snapToGrid: true, gridSize: 10, maxParallelEdges: 8 },
    },
  },
  styles: { classes: [], encodings: [], classAssignments: {}, overrides: {} },
  theme: { themeId: 'ops-dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
};

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selected = shallowRef<readonly ElementId[]>([]);
const anchorMode = ref<'edge' | 'center'>('edge');

function switchAllEdgeMode(mode: 'auto-curve' | 'straight' | 'orthogonal') {
  const engine = engineRef.value;
  if (!engine) return;
  const curDoc = engine.getDocument();
  engine.transaction(`route:${mode}`, apply => {
    for (const edge of curDoc.graph.edges) {
      apply({
        kind: 'view.setEdgeRoute',
        viewKey: curDoc.activeView,
        edgeId: edge.id,
        route: { mode, cornerRadius: mode === 'orthogonal' ? 6 : undefined },
      });
    }
  });
}
</script>

<template>
  <div class="demo-box">
    <div class="demo-bar">
      <button @click="switchAllEdgeMode('auto-curve')">全部切换：自动曲线</button>
      <button @click="switchAllEdgeMode('straight')">全部切换：直线</button>
      <button @click="switchAllEdgeMode('orthogonal')">全部切换：90° 正交折线</button>
      <button @click="anchorMode = anchorMode === 'edge' ? 'center' : 'edge'">
        锚点模式：{{ anchorMode === 'edge' ? '贴边裁剪' : '中心连接' }}
      </button>
    </div>
    <div class="demo-canvas">
      <TopoView
        :document="doc"
        :engine-options="{ domainPacks: [microServicePack] }"
        :edge-anchor-mode="anchorMode"
        v-model:selection="selected"
        @ready="e => (engineRef = e)"
      />
    </div>
  </div>
</template>

<style scoped>
.demo-box { display: flex; flex-direction: column; height: 540px; }
.demo-bar { display: flex; gap: 8px; padding: 8px; }
.demo-canvas { flex: 1; min-height: 0; }
</style>
```

## 交互提示

- **双击任意连线**：立刻在双击位置插入一个相对坐标 `(t, n)` 曲线拐点；`Shift + 双击` 插入硬折角拐点。
- **选中 90° 正交边**：拖动中段的白色菱形滑块，可自由滑动走线通道且严格保持 90° 转角。
