<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { computed, ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';

const { topoTheme, topoLocale, localizeDoc } = useDemoTheme();

const doc = localizeDoc(createItNetDemoDocument());
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>(['fw-dmz-01']);
const docTick = ref(0);
const canUndo = ref(false);
const canRedo = ref(false);
const showJson = ref(false);

const activeId = computed(() => selectedIds.value[0] ?? null);

const inspected = computed(() => {
  void docTick.value;
  const engine = engineRef.value;
  const id = activeId.value;
  if (!engine || !id) return null;
  const curDoc = engine.getDocument();
  const node = engine.state.getNode(id);
  if (node) {
    const metrics = (node.attrs.metrics as Record<string, unknown> | undefined) ?? {};
    const pinned = Boolean(curDoc.views[curDoc.activeView]?.pinned[id]);
    return {
      kind: 'node' as const,
      id,
      label: node.label ?? '',
      mgmtIp: String(node.attrs.mgmtIp ?? ''),
      status: String(node.attrs.status ?? 'up'),
      cpu: Number(metrics.cpu ?? 0),
      alarmCount: Number(node.attrs.alarmCount ?? 0),
      pinned,
    };
  }
  const edge = engine.state.getEdge(id);
  if (edge) {
    const routeMode = curDoc.views[curDoc.activeView]?.edgeRoutes?.[id]?.mode ?? 'auto-curve';
    const override = curDoc.styles.overrides[id];
    const edgeColor =
      override?.edgeColor && 'literal' in override.edgeColor ? String(override.edgeColor.literal) : '#64748b';
    return {
      kind: 'edge' as const,
      id,
      label: edge.label ?? '',
      source: edge.source,
      target: edge.target,
      routeMode,
      edgeColor,
    };
  }
  const group = engine.state.getGroup(id);
  if (group) {
    const phase = engine.groups.getPhase(id).phase;
    return {
      kind: 'group' as const,
      id,
      label: group.label ?? '',
      collapsed: phase === 'collapsed',
    };
  }
  return null;
});

function updateNodeField(patch: {
  label?: string;
  mgmtIp?: string;
  status?: string;
  cpu?: number;
  alarmCount?: number;
}) {
  const engine = engineRef.value;
  const id = activeId.value;
  if (!engine || !id) return;
  const node = engine.state.getNode(id);
  if (!node) return;
  const curMetrics = (node.attrs.metrics as Record<string, unknown> | undefined) ?? {};
  engine.transaction(
    `inspector:node:${id}`,
    (apply) => {
      apply({
        op: 'node.update',
        id,
        patch: {
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          attrs: {
            ...node.attrs,
            ...(patch.mgmtIp !== undefined ? { mgmtIp: patch.mgmtIp } : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.alarmCount !== undefined ? { alarmCount: patch.alarmCount } : {}),
            ...(patch.cpu !== undefined ? { metrics: { ...curMetrics, cpu: patch.cpu } } : {}),
          },
        },
      });
    },
    { allowMerge: true }
  );
}

function toggleNodePin(pinned: boolean) {
  const engine = engineRef.value;
  const id = activeId.value;
  if (!engine || !id) return;
  engine.execute('node.pin', {
    ids: [id],
    pin: pinned ? { kind: 'hard', source: 'user' } : null,
  });
}

function updateEdgeLabel(label: string) {
  const engine = engineRef.value;
  const id = activeId.value;
  if (!engine || !id) return;
  engine.transaction(
    `inspector:edge:${id}`,
    (apply) => {
      apply({ op: 'edge.update', id, patch: { label } });
    },
    { allowMerge: true }
  );
}

function updateEdgeRoute(mode: 'auto-curve' | 'straight' | 'orthogonal') {
  const engine = engineRef.value;
  const id = activeId.value;
  if (!engine || !id) return;
  engine.execute('edge.setRoute', {
    edgeId: id,
    route: { mode, cornerRadius: mode === 'orthogonal' ? 6 : undefined },
  });
}

function updateEdgeColor(color: string) {
  const engine = engineRef.value;
  const id = activeId.value;
  if (!engine || !id) return;
  engine.execute('style.setOverride', {
    ids: [id],
    props: { edgeColor: { literal: color }, edgeWidth: { literal: 2.6 } },
    merge: true,
  });
}

function updateGroupLabel(label: string) {
  const engine = engineRef.value;
  const id = activeId.value;
  if (!engine || !id) return;
  engine.transaction(
    `inspector:group:${id}`,
    (apply) => {
      apply({ op: 'group.update', id, patch: { label } });
    },
    { allowMerge: true }
  );
}

function toggleGroupCollapsed(collapsed: boolean) {
  const engine = engineRef.value;
  const id = activeId.value;
  if (!engine || !id) return;
  engine.execute('group.toggle', {
    groupId: id,
    state: collapsed ? 'collapsed' : 'expanded',
  });
}

const serializedPreview = computed(() => {
  void docTick.value;
  if (!showJson.value || !engineRef.value) return '';
  const snap = engineRef.value.serialize();
  return JSON.stringify(
    {
      revision: snap.meta.revision,
      activeView: snap.activeView,
      nodes: snap.graph.nodes.length,
      edges: snap.graph.edges.length,
      selectedNode: activeId.value ? (engineRef.value.state.getNode(activeId.value) ?? null) : null,
    },
    null,
    2
  );
});
</script>

<template>
  <div class="inspector-demo">
    <div class="bar">
      <button class="demo-btn" :disabled="!canUndo" @click="engineRef?.history.undo()">撤销 (Ctrl+Z)</button>
      <button class="demo-btn" :disabled="!canRedo" @click="engineRef?.history.redo()">重做</button>
      <button class="demo-btn" @click="showJson = !showJson">
        {{ showJson ? '关闭 JSON 快照' : '查看序列化快照' }}
      </button>
      <span class="hint">点击画布中任意节点、连线或分组，在右侧表单实时编辑</span>
    </div>
    <div class="body">
      <div class="stage">
        <TopoView
          :theme="topoTheme"
          :locale="topoLocale"
          :document="doc"
          :engine-options="{ domainPacks: [itNetPack] }"
          v-model:selection="selectedIds"
          @ready="
            (e) => {
              engineRef = e;
              docTick++;
            }
          "
          @change="() => docTick++"
          @history-change="
            (h) => {
              canUndo = h.canUndo;
              canRedo = h.canRedo;
            }
          "
        />
        <pre v-if="showJson" class="json-drawer">{{ serializedPreview }}</pre>
      </div>

      <aside class="panel">
        <div class="panel-title">属性检查器 (Inspector)</div>
        <div v-if="!inspected" class="empty">请在左侧画布点击选中任意节点、连线或分组</div>

        <!-- 节点表单 -->
        <template v-else-if="inspected.kind === 'node'">
          <div class="badge">节点 · {{ inspected.id }}</div>
          <label class="field">
            <span>名称 (label)</span>
            <input
              :value="inspected.label"
              @input="(e) => updateNodeField({ label: (e.target as HTMLInputElement).value })"
            />
          </label>
          <label class="field">
            <span>管理 IP (attrs.mgmtIp)</span>
            <input
              :value="inspected.mgmtIp"
              @input="(e) => updateNodeField({ mgmtIp: (e.target as HTMLInputElement).value })"
            />
          </label>
          <label class="field">
            <span>运行状态 (触发编码边框色)</span>
            <select
              :value="inspected.status"
              @change="(e) => updateNodeField({ status: (e.target as HTMLSelectElement).value })"
            >
              <option value="up">正常 (up)</option>
              <option value="degraded">降级告警 (degraded)</option>
              <option value="down">离线故障 (down)</option>
            </select>
          </label>
          <label class="field">
            <span>CPU 利用率：{{ inspected.cpu }}%</span>
            <input
              type="range"
              min="0"
              max="100"
              :value="inspected.cpu"
              @input="(e) => updateNodeField({ cpu: Number((e.target as HTMLInputElement).value) })"
            />
          </label>
          <label class="field">
            <span>告警角标数 (attrs.alarmCount)</span>
            <input
              type="number"
              min="0"
              max="99"
              :value="inspected.alarmCount"
              @input="(e) => updateNodeField({ alarmCount: Number((e.target as HTMLInputElement).value) })"
            />
          </label>
          <label class="check-field">
            <input
              type="checkbox"
              :checked="inspected.pinned"
              @change="(e) => toggleNodePin((e.target as HTMLInputElement).checked)"
            />
            <span>硬钉坐标 (Hard Pin)</span>
          </label>
        </template>

        <!-- 连线表单 -->
        <template v-else-if="inspected.kind === 'edge'">
          <div class="badge">连线 · {{ inspected.id }}</div>
          <div class="meta">{{ inspected.source }} → {{ inspected.target }}</div>
          <label class="field">
            <span>链路标签 (label)</span>
            <input :value="inspected.label" @input="(e) => updateEdgeLabel((e.target as HTMLInputElement).value)" />
          </label>
          <label class="field">
            <span>路由线型</span>
            <select
              :value="inspected.routeMode"
              @change="
                (e) =>
                  updateEdgeRoute((e.target as HTMLSelectElement).value as 'auto-curve' | 'straight' | 'orthogonal')
              "
            >
              <option value="auto-curve">自动曲线 (auto-curve)</option>
              <option value="straight">直线 (straight)</option>
              <option value="orthogonal">90° 正交折线 (orthogonal)</option>
            </select>
          </label>
          <label class="field">
            <span>自定义连线颜色</span>
            <input
              type="color"
              :value="inspected.edgeColor"
              @input="(e) => updateEdgeColor((e.target as HTMLInputElement).value)"
            />
          </label>
        </template>

        <!-- 分组表单 -->
        <template v-else-if="inspected.kind === 'group'">
          <div class="badge">分组 · {{ inspected.id }}</div>
          <label class="field">
            <span>分组名称 (label)</span>
            <input :value="inspected.label" @input="(e) => updateGroupLabel((e.target as HTMLInputElement).value)" />
          </label>
          <label class="check-field">
            <input
              type="checkbox"
              :checked="inspected.collapsed"
              @change="(e) => toggleGroupCollapsed((e.target as HTMLInputElement).checked)"
            />
            <span>折叠分组</span>
          </label>
        </template>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.inspector-demo {
  display: flex;
  flex-direction: column;
  height: 500px;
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
.demo-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.hint {
  margin-left: auto;
  font-size: 11px;
  color: var(--tk-demo-muted);
}
.body {
  display: flex;
  flex: 1;
  min-height: 0;
}
.stage {
  position: relative;
  flex: 1;
  min-width: 0;
}
.json-drawer {
  position: absolute;
  left: 10px;
  bottom: 10px;
  max-width: 340px;
  max-height: 200px;
  overflow: auto;
  margin: 0;
  padding: 10px;
  border-radius: 6px;
  background: var(--tk-demo-popover-bg);
  border: 1px solid var(--tk-demo-btn-border);
  color: var(--tk-demo-text);
  font-size: 11px;
  z-index: 20;
}
.panel {
  width: 236px;
  padding: 12px;
  background: var(--tk-demo-bar-bg);
  border-left: 1px solid var(--tk-demo-border);
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-y: auto;
  color: var(--tk-demo-text);
  font-size: 12px;
}
.panel-title {
  font-weight: 600;
  color: var(--tk-demo-text);
  border-bottom: 1px solid var(--tk-demo-border);
  padding-bottom: 6px;
}
.badge {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--tk-demo-btn-bg);
  color: #38bdf8;
  font-size: 11px;
}
.meta {
  font-size: 11px;
  color: var(--tk-demo-muted);
}
.empty {
  color: var(--tk-demo-muted);
  line-height: 1.5;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11px;
  color: var(--tk-demo-muted);
}
.field input[type='text'],
.field input[type='number'],
.field input:not([type]),
.field select {
  padding: 5px 7px;
  border-radius: 5px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-input-bg);
  color: var(--tk-demo-text);
  font-size: 12px;
}
.check-field {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--tk-demo-text);
  cursor: pointer;
}
</style>
