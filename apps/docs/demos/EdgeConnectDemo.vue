<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import type { EdgeRecord, ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView, type EdgeCreatePayload } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-edge-connect',
  title: '手动创建连线（拖拽端口与连线模式）',
  nodes: [
    {
      id: 'gw',
      type: 'device-card',
      label: '互联网出口网关',
      groupId: null,
      attrs: { deviceType: 'router', ip: '10.9.0.1', status: 'up', cpu: 28 },
    },
    {
      id: 'fw',
      type: 'device-card',
      label: '边界防火墙',
      groupId: null,
      attrs: { deviceType: 'firewall', ip: '10.9.0.2', status: 'up', cpu: 41 },
    },
    {
      id: 'app-a',
      type: 'device-card',
      label: '业务集群 A',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.9.1.11', status: 'up', cpu: 55 },
    },
    {
      id: 'app-b',
      type: 'device-card',
      label: '业务集群 B',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.9.1.12', status: 'up', cpu: 39 },
    },
    {
      id: 'db',
      type: 'device-card',
      label: '核心数据库',
      groupId: null,
      attrs: { deviceType: 'database', ip: '10.9.2.20', status: 'up', cpu: 62 },
    },
  ],
  edges: [
    { id: 'e-init-1', type: 'physical-link', source: 'gw', target: 'fw', directed: true, label: '初始链路', attrs: {} },
  ],
  positions: {
    gw: [140, 190],
    fw: [380, 190],
    'app-a': [620, 105],
    'app-b': [620, 275],
    db: [850, 190],
  },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const connectMode = ref(false);
const directed = ref(true);
const createdIds = ref<ElementId[]>([]);
const log = ref(
  '方式 1：悬停或选中节点，从四侧连接端口拖拽到目标节点松开；方式 2：点击「进入连线模式」直接从任意节点拖向另一节点'
);

function onEdgeCreate(payload: EdgeCreatePayload) {
  createdIds.value = [...createdIds.value, payload.edge.id];
  const srcLabel = engineRef.value?.state.getNode(payload.sourceNodeId)?.label ?? payload.sourceNodeId;
  const tgtLabel = engineRef.value?.state.getNode(payload.targetNodeId)?.label ?? payload.targetNodeId;
  log.value = `[@edge-create] 已创建连线 ${payload.edge.id}：${srcLabel} → ${tgtLabel}（共新建 ${createdIds.value.length} 条）`;
}

function addEdgeByCode() {
  const engine = engineRef.value;
  if (!engine) return;
  const pairs: Array<[string, string, string]> = [
    ['fw', 'app-a', 'HTTPS 10G'],
    ['fw', 'app-b', 'HTTPS 10G'],
    ['app-a', 'db', 'SQL 主写'],
    ['app-b', 'db', 'SQL 只读'],
  ];
  const existing = new Set(engine.getDocument().graph.edges.map((e) => `${e.source}->${e.target}`));
  const next = pairs.find(([s, t]) => !existing.has(`${s}->${t}`));
  if (!next) {
    log.value = '预设示例连线已全部添加，可在画布中手动拖拽继续创建或点击「清空新建连线」';
    return;
  }
  const [source, target, label] = next;
  const id = `e-api-${Date.now().toString(36)}`;
  const edge: EdgeRecord = { id, type: 'physical-link', source, target, directed: directed.value, label, attrs: {} };
  engine.transaction('edge:add-by-code', (apply) => {
    apply({ op: 'edge.add', edge });
  });
  createdIds.value = [...createdIds.value, id];
  log.value = `[edge.add] 代码创建连线 ${id}：${source} → ${target}（${label}）`;
}

function clearCreatedEdges() {
  const engine = engineRef.value;
  if (!engine || createdIds.value.length === 0) return;
  const ids = [...createdIds.value];
  engine.transaction('edge:clear-created', (apply) => {
    for (const id of ids) {
      if (engine.state.getEdge(id)) apply({ op: 'edge.remove', id });
    }
  });
  createdIds.value = [];
  log.value = `已清空 ${ids.length} 条新建连线（可按 Ctrl/Cmd+Z 撤销恢复）`;
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <button class="demo-btn" :class="{ active: !connectMode }" @click="connectMode = false">
        端口拖拽模式（select + connectable）
      </button>
      <button class="demo-btn" :class="{ active: connectMode }" @click="connectMode = true">
        整节点连线模式（interaction-mode="connect"）
      </button>
      <button class="demo-btn" @click="directed = !directed">
        新建连线箭头：{{ directed ? '有向（带箭头）' : '无向（无箭头）' }}
      </button>
      <button class="demo-btn" @click="addEdgeByCode">代码新增一条连线 (edge.add)</button>
      <button class="demo-btn ghost" :disabled="createdIds.length === 0" @click="clearCreatedEdges">
        清空新建连线 ({{ createdIds.length }})
      </button>
    </div>

    <div class="tip-bar">{{ log }}</div>

    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :connectable="true"
        :interaction-mode="connectMode ? 'connect' : 'select'"
        :default-edge-type="'physical-link'"
        :default-edge-directed="directed"
        v-model:selection="selectedIds"
        @ready="(e) => (engineRef = e)"
        @edge-create="onEdgeCreate"
      />
    </div>
  </div>
</template>

<style scoped>
.demo-box {
  display: flex;
  flex-direction: column;
  height: 460px;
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
.demo-btn {
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.demo-btn:hover:not(:disabled) {
  border-color: #38bdf8;
}
.demo-btn.active {
  background: #0284c7;
  border-color: #38bdf8;
  color: var(--tk-demo-accent-text);
}
.demo-btn.ghost {
  border-style: dashed;
  color: var(--tk-demo-muted);
}
.demo-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.tip-bar {
  padding: 6px 12px;
  background: var(--tk-demo-bar-bg);
  border-top: 1px solid var(--tk-demo-border);
  font-size: 12px;
  color: #38bdf8;
  font-family: ui-monospace, SFMono-Regular, monospace;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
