<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import {
  TOPO_PROTOCOL_VERSION,
  type DomainPackDefinition,
  type ElementId,
  type TopoDocument,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';

const { topoTheme, topoLocale } = useDemoTheme();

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
    {
      type: 'rpc-link',
      line: { width: 2, color: { token: 'color.edge.default' } },
      arrow: { target: 'triangle', size: 8 },
    },
    {
      type: 'async-mq',
      line: { width: 1.6, color: { token: 'color.edge.default' }, dash: '6,4' },
      arrow: { target: 'vee', size: 7 },
    },
  ],
};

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
      {
        id: 'gw',
        type: 'svc-card',
        label: 'Ingress 网关',
        groupId: null,
        attrs: { role: 'gateway', host: '10.1.0.10:443', metrics: { cpu: 42 }, alarmCount: 0 },
      },
      {
        id: 'auth',
        type: 'svc-card',
        label: '认证中心',
        groupId: null,
        attrs: { role: 'gateway', host: '10.1.2.15:8080', metrics: { cpu: 68 }, alarmCount: 1 },
      },
      {
        id: 'db',
        type: 'svc-card',
        label: '用户主库',
        groupId: null,
        attrs: { role: 'database', host: '10.1.9.20:3306', metrics: { cpu: 81 }, alarmCount: 2 },
      },
    ],
    edges: [
      { id: 'e-par-1', type: 'rpc-link', source: 'gw', target: 'auth', directed: true, label: 'gRPC-主', attrs: {} },
      { id: 'e-par-2', type: 'rpc-link', source: 'gw', target: 'auth', directed: true, label: 'gRPC-备', attrs: {} },
      {
        id: 'e-ortho',
        type: 'rpc-link',
        source: 'auth',
        target: 'db',
        directed: true,
        label: '90° 正交读写',
        attrs: {},
      },
      {
        id: 'e-bend',
        type: 'async-mq',
        source: 'gw',
        target: 'db',
        directed: true,
        label: '审计旁路(拐点)',
        attrs: {},
      },
    ],
  },
  groups: [],
  zoneDimensions: [],
  activeView: '__none__',
  views: {
    __none__: {
      viewKey: '__none__',
      positions: { gw: [180, 140], auth: [520, 140], db: [520, 320] },
      pinned: {},
      edgeRoutes: {
        'e-ortho': { mode: 'orthogonal', cornerRadius: 6 },
        'e-bend': { mode: 'manual-bends', bends: [{ t: 0.45, n: 80, smooth: true }] },
      },
      layoutSpec: {
        root: { algorithm: 'grid' },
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
        autoPinOnDrag: true,
        snapToGrid: true,
        gridSize: 10,
        maxParallelEdges: 8,
      },
    },
  },
  styles: { classes: [], encodings: [], classAssignments: {}, overrides: {} },
  theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
};

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selected = shallowRef<readonly ElementId[]>([]);
const anchorMode = ref<'edge' | 'center'>('edge');
const activeRouteMode = ref<'auto-curve' | 'straight' | 'orthogonal'>('auto-curve');

function switchAllEdgeMode(mode: 'auto-curve' | 'straight' | 'orthogonal') {
  const engine = engineRef.value;
  if (!engine) return;
  activeRouteMode.value = mode;
  const curDoc = engine.getDocument();
  engine.transaction(`route:${mode}`, (apply) => {
    for (const edge of curDoc.graph.edges) {
      apply({
        op: 'route.set',
        view: curDoc.activeView,
        id: edge.id,
        value: { mode, cornerRadius: mode === 'orthogonal' ? 6 : undefined },
      });
    }
  });
}
</script>

<template>
  <div class="demo-box">
    <div class="demo-bar">
      <button
        class="demo-btn"
        :class="{ active: activeRouteMode === 'auto-curve' }"
        @click="switchAllEdgeMode('auto-curve')"
      >
        自动曲线
      </button>
      <button
        class="demo-btn"
        :class="{ active: activeRouteMode === 'straight' }"
        @click="switchAllEdgeMode('straight')"
      >
        直线
      </button>
      <button
        class="demo-btn"
        :class="{ active: activeRouteMode === 'orthogonal' }"
        @click="switchAllEdgeMode('orthogonal')"
      >
        90° 正交折线
      </button>
      <button class="demo-btn" @click="anchorMode = anchorMode === 'edge' ? 'center' : 'edge'">
        锚点：{{ anchorMode === 'edge' ? '贴边裁剪' : '中心连接' }}
      </button>
    </div>
    <div class="demo-canvas">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [microServicePack] }"
        :edge-anchor-mode="anchorMode"
        v-model:selection="selected"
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
.demo-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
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
.demo-btn:hover {
  border-color: #38bdf8;
}
.demo-canvas {
  flex: 1;
  min-height: 0;
}
</style>
