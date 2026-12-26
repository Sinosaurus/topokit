<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import {
  TOPO_PROTOCOL_VERSION,
  type ElementId,
  type Point,
  type PortRecord,
  type TopoDocument,
  type TopoEngineInstance,
  type TopoPluginDefinition,
} from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';

const { topoTheme, topoLocale } = useDemoTheme();

const NODE_W = 164;
const NODE_H = 64;

/** 将 PortRecord 的 side + offset 转换为节点归一化锚点坐标 [-0.5, 0.5] */
function portToAnchor(port: PortRecord): Point {
  const off = (port.offset ?? 0.5) - 0.5;
  switch (port.side) {
    case 'left':
      return { x: -0.5, y: off };
    case 'right':
      return { x: 0.5, y: off };
    case 'top':
      return { x: off, y: -0.5 };
    case 'bottom':
      return { x: off, y: 0.5 };
    default:
      return { x: 0.5, y: 0 };
  }
}

/** 轻量渲染层插件：在节点边框精确绘制每个 PortRecord 的端口圆点与端口名 */
const portPinPlugin: TopoPluginDefinition = {
  name: 'demo:port-pins',
  version: '1.0.0',
  setup(ctx) {
    ctx.renderLayers.register({
      id: 'demo:port-pin-layer',
      stage: 'afterNodes',
      order: 20,
      render(rawCtx, frame) {
        const c = rawCtx as CanvasRenderingContext2D;
        const eng = ctx.getEngine<TopoEngineInstance>();
        if (!eng) return;
        const curDoc = eng.getDocument();
        const positions = frame.nodePositions ?? curDoc.views[curDoc.activeView]?.positions ?? {};

        for (const node of curDoc.graph.nodes) {
          if (!node.ports?.length) continue;
          if (frame.excludeNodeIds?.has(node.id)) continue;
          if (frame.onlyNodeIds && !frame.onlyNodeIds.has(node.id)) continue;
          const pos = positions[node.id];
          if (!pos) continue;
          const [cx, cy] = pos;
          for (const port of node.ports) {
            const anchor = portToAnchor(port);
            const px = cx + anchor.x * NODE_W;
            const py = cy + anchor.y * NODE_H;
            c.save();
            c.fillStyle = '#0f172a';
            c.strokeStyle = '#38bdf8';
            c.lineWidth = 1.6;
            c.beginPath();
            c.arc(px, py, 4.2, 0, Math.PI * 2);
            c.fill();
            c.stroke();

            if (port.label) {
              c.font = '600 9px ui-monospace, monospace';
              c.fillStyle = '#94a3b8';
              c.textAlign = port.side === 'right' ? 'left' : port.side === 'left' ? 'right' : 'center';
              const dx = port.side === 'right' ? 7 : port.side === 'left' ? -7 : 0;
              const dy = port.side === 'top' ? -8 : port.side === 'bottom' ? 14 : -7;
              c.fillText(port.label, px + dx, py + dy);
            }
            c.restore();
          }
        }
      },
    });
  },
};

const doc: TopoDocument = {
  protocolVersion: TOPO_PROTOCOL_VERSION,
  id: 'doc-ports-reconnect',
  meta: {
    title: '自定义端口锚点与连线重连演示',
    createdAt: '2026-12-14T00:00:00Z',
    updatedAt: '2026-12-14T00:00:00Z',
    domainPacks: [{ name: itNetPack.name, version: itNetPack.version }],
    revision: 1,
  },
  graph: {
    attrsPolicy: 'collab',
    nodes: [
      {
        id: 'core-sw',
        type: 'device-card',
        label: '核心交换机-01',
        groupId: null,
        attrs: { deviceType: 'switch', mgmtIp: '10.0.0.1', status: 'up', metrics: { cpu: 36 } },
        ports: [
          { id: 'eth0-1', side: 'right', offset: 0.28, label: 'Eth0/1' },
          { id: 'eth0-2', side: 'right', offset: 0.72, label: 'Eth0/2' },
        ],
      },
      {
        id: 'agg-sw',
        type: 'device-card',
        label: '汇聚交换机-A',
        groupId: null,
        attrs: { deviceType: 'router', mgmtIp: '10.1.0.2', status: 'up', metrics: { cpu: 52 } },
        ports: [
          { id: 'up-1', side: 'left', offset: 0.3, label: 'Up0' },
          { id: 'up-2', side: 'left', offset: 0.7, label: 'Up1' },
          { id: 'down-1', side: 'right', offset: 0.5, label: 'GE1/0' },
        ],
      },
      {
        id: 'db-primary',
        type: 'device-card',
        label: '交易主库 (Primary)',
        groupId: null,
        attrs: { deviceType: 'server', mgmtIp: '10.2.0.10', status: 'up', metrics: { cpu: 64 } },
        ports: [{ id: 'eth-in', side: 'left', offset: 0.5, label: 'NIC0' }],
      },
      {
        id: 'db-standby',
        type: 'device-card',
        label: '热备从库 (Standby)',
        groupId: null,
        attrs: { deviceType: 'server', mgmtIp: '10.2.0.11', status: 'up', metrics: { cpu: 22 } },
        ports: [{ id: 'eth-in', side: 'left', offset: 0.5, label: 'NIC0' }],
      },
    ],
    edges: [
      {
        id: 'e-core-agg',
        type: 'physical-link',
        source: 'core-sw',
        sourcePort: 'eth0-1',
        target: 'agg-sw',
        targetPort: 'up-1',
        directed: true,
        label: 'Eth0/1 → Up0',
        attrs: {},
      },
      {
        id: 'e-agg-db',
        type: 'physical-link',
        source: 'agg-sw',
        sourcePort: 'down-1',
        target: 'db-primary',
        targetPort: 'eth-in',
        directed: true,
        label: '业务读写主链路',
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
      positions: {
        'core-sw': [140, 200],
        'agg-sw': [480, 200],
        'db-primary': [820, 120],
        'db-standby': [820, 280],
      },
      pinned: {},
      edgeRoutes: {
        'e-core-agg': {
          mode: 'orthogonal',
          cornerRadius: 6,
          sourceAnchor: { x: 0.5, y: -0.22 },
          targetAnchor: { x: -0.5, y: -0.2 },
        },
        'e-agg-db': {
          mode: 'orthogonal',
          cornerRadius: 6,
          sourceAnchor: { x: 0.5, y: 0 },
          targetAnchor: { x: -0.5, y: 0 },
        },
      },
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
        autoPinOnDrag: true,
        snapToGrid: true,
        gridSize: 10,
        maxParallelEdges: 6,
      },
    },
  },
  styles: {
    classes: [],
    encodings: itNetPack.encodings ? [...itNetPack.encodings] : [],
    classAssignments: {},
    overrides: {},
  },
  theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
};

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const activeSourcePort = ref<'eth0-1' | 'eth0-2'>('eth0-1');
const activeDbTarget = ref<'db-primary' | 'db-standby'>('db-primary');
const hasBackupLink = ref(false);
const connectMode = ref(false);
const statusText = ref('提示：悬停节点可从四侧绿点端口拖出创建连线，或点击“连线模式”直接从任意节点拖拽连线');

function toggleSourcePort() {
  const engine = engineRef.value;
  if (!engine) return;
  const nextPort = activeSourcePort.value === 'eth0-1' ? 'eth0-2' : 'eth0-1';
  const nextTargetPort = nextPort === 'eth0-1' ? 'up-1' : 'up-2';
  const coreNode = engine.state.getNode('core-sw');
  const aggNode = engine.state.getNode('agg-sw');
  const sPortObj = coreNode?.ports?.find((p) => p.id === nextPort);
  const tPortObj = aggNode?.ports?.find((p) => p.id === nextTargetPort);
  if (!sPortObj || !tPortObj) return;

  activeSourcePort.value = nextPort;
  engine.transaction(`port-switch:${nextPort}`, (apply) => {
    apply({
      op: 'edge.update',
      id: 'e-core-agg',
      patch: {
        sourcePort: nextPort,
        targetPort: nextTargetPort,
        label: `${sPortObj.label} → ${tPortObj.label}`,
      },
    });
    apply({
      op: 'route.set',
      view: engine.state.activeView,
      id: 'e-core-agg',
      value: {
        mode: 'orthogonal',
        cornerRadius: 6,
        sourceAnchor: portToAnchor(sPortObj),
        targetAnchor: portToAnchor(tPortObj),
      },
    });
  });
  statusText.value = `已将核心链路切换至端口 ${sPortObj.label} → ${tPortObj.label}`;
}

function failoverReconnectDb() {
  const engine = engineRef.value;
  if (!engine) return;
  const nextTarget = activeDbTarget.value === 'db-primary' ? 'db-standby' : 'db-primary';
  activeDbTarget.value = nextTarget;
  engine.execute('edge.reconnect', {
    edgeId: 'e-agg-db',
    end: 'target',
    nodeId: nextTarget,
    port: 'eth-in',
  });
  statusText.value =
    nextTarget === 'db-standby'
      ? '已通过 edge.reconnect 将业务读写主链路切至热备从库 (db-standby)'
      : '已将业务读写主链路回切至交易主库 (db-primary)';
}

function toggleBackupLink() {
  const engine = engineRef.value;
  if (!engine) return;
  if (hasBackupLink.value) {
    engine.transaction('remove-backup-link', (apply) => {
      apply({ op: 'edge.remove', id: 'e-backup-port' });
    });
    hasBackupLink.value = false;
    statusText.value = '已移除冗余备份端口链路';
    return;
  }
  const sPortObj = engine.state.getNode('core-sw')?.ports?.find((p) => p.id === 'eth0-2');
  const tPortObj = engine.state.getNode('agg-sw')?.ports?.find((p) => p.id === 'up-2');
  engine.transaction('add-backup-link', (apply) => {
    apply({
      op: 'edge.add',
      edge: {
        id: 'e-backup-port',
        type: 'logical-link',
        source: 'core-sw',
        sourcePort: 'eth0-2',
        target: 'agg-sw',
        targetPort: 'up-2',
        directed: true,
        label: 'Eth0/2 冗余链路',
        attrs: {},
      },
    });
    if (sPortObj && tPortObj) {
      apply({
        op: 'route.set',
        view: engine.state.activeView,
        id: 'e-backup-port',
        value: {
          mode: 'orthogonal',
          cornerRadius: 6,
          sourceAnchor: portToAnchor(sPortObj),
          targetAnchor: portToAnchor(tPortObj),
        },
      });
    }
  });
  hasBackupLink.value = true;
  statusText.value = '已新增绑定 Eth0/2 → Up1 端口的冗余虚线链路';
}

function onEdgeCreate(payload: { sourceNodeId: ElementId; targetNodeId: ElementId; edge: { id: ElementId } }) {
  statusText.value = `已手动创建连线 ${payload.edge.id}（${payload.sourceNodeId} → ${payload.targetNodeId}）`;
}
</script>

<template>
  <div class="ports-demo">
    <div class="bar">
      <button class="demo-btn" :class="{ accent: connectMode }" @click="connectMode = !connectMode">
        {{ connectMode ? '退出连线模式 (connect)' : '进入连线模式 (connect)' }}
      </button>
      <button class="demo-btn" @click="toggleSourcePort">切换出口端口 (当前: {{ activeSourcePort }})</button>
      <button class="demo-btn accent" @click="failoverReconnectDb">
        {{ activeDbTarget === 'db-primary' ? '主备倒换：重连至从库' : '回切主库 (Primary)' }}
      </button>
      <button class="demo-btn" @click="toggleBackupLink">
        {{ hasBackupLink ? '移除冗余端口链路' : '+ 新增 Eth0/2 冗余链路' }}
      </button>
    </div>
    <div class="tip-bar">{{ statusText }}</div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :connectable="true"
        :interaction-mode="connectMode ? 'connect' : 'select'"
        :engine-options="{ domainPacks: [itNetPack], plugins: [portPinPlugin] }"
        v-model:selection="selectedIds"
        @ready="(e) => (engineRef = e)"
        @edge-create="onEdgeCreate"
      />
    </div>
  </div>
</template>

<style scoped>
.ports-demo {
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
.demo-btn.accent {
  border-color: #38bdf8;
  background: #0284c7;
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
