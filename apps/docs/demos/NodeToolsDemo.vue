<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { computed, ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-node-tools',
  title: '节点工具（删除/克隆/文本编辑/置顶）',
  nodes: [
    {
      id: 'n-1',
      type: 'device-card',
      label: '选中我显示节点工具',
      groupId: null,
      attrs: { deviceType: 'router', ip: '10.8.0.1', status: 'up', cpu: 32 },
    },
    {
      id: 'n-2',
      type: 'device-card',
      label: '业务计算节点 A',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.8.0.2', status: 'up', cpu: 55 },
    },
    {
      id: 'n-3',
      type: 'device-card',
      label: '核心存储节点 B',
      groupId: null,
      attrs: { deviceType: 'database', ip: '10.8.0.3', status: 'degraded', cpu: 78, alarmCount: 2 },
    },
  ],
  edges: [
    { id: 'e-1', type: 'physical-link', source: 'n-1', target: 'n-2', directed: true, attrs: {} },
    { id: 'e-2', type: 'physical-link', source: 'n-1', target: 'n-3', directed: true, attrs: {} },
  ],
  positions: { 'n-1': [220, 170], 'n-2': [520, 100], 'n-3': [520, 240] },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>(['n-1']);
const editText = ref('');
const editing = ref(false);
const tip = ref(
  '单击选中任意节点，可在画布右上角悬浮工具条中执行删除、克隆、行内改名或置顶操作，节点本身带 8 方向缩放包围框'
);

const activeNode = computed(() => {
  const id = selectedIds.value.find((x) => engineRef.value?.state.getNode(x));
  return id ? (engineRef.value?.state.getNode(id) ?? null) : null;
});

function startRename() {
  if (!activeNode.value) return;
  editText.value = activeNode.value.label ?? '';
  editing.value = true;
}

function commitRename() {
  const engine = engineRef.value;
  if (!engine || !activeNode.value) return;
  const id = activeNode.value.id;
  engine.transaction('node:rename', (apply) => {
    apply({ op: 'node.update', id, patch: { label: editText.value.trim() || id } });
  });
  editing.value = false;
  tip.value = `已将节点 ${id} 重命名为「${editText.value.trim() || id}」`;
}

function cloneActiveNode() {
  const engine = engineRef.value;
  if (!engine || !activeNode.value) return;
  const src = activeNode.value;
  const pos = engine.state.getView(engine.state.activeView)?.positions[src.id] ?? [300, 180];
  const newId = `${src.id}-copy-${Date.now().toString(36).slice(-3)}`;
  engine.transaction('node:clone', (apply) => {
    apply({
      op: 'node.add',
      node: { ...src, id: newId, label: `${src.label ?? src.id} (副本)`, attrs: { ...src.attrs } },
    });
    apply({ op: 'position.set', view: engine.state.activeView, id: newId, value: [pos[0] + 40, pos[1] + 50] });
  });
  selectedIds.value = [newId];
  tip.value = `已克隆生成新节点 ${newId}`;
}

function deleteActiveNode() {
  const engine = engineRef.value;
  if (!engine || !activeNode.value) return;
  const id = activeNode.value.id;
  engine.execute('graph.applyPatch', { removeNodes: [id], attrsMerge: 'shallow-merge', cascade: 'remove-edges' });
  selectedIds.value = [];
  editing.value = false;
  tip.value = `已删除节点 ${id}（可按 Ctrl+Z 撤销恢复）`;
}

function bringToFront() {
  const engine = engineRef.value;
  if (!engine || !activeNode.value) return;
  engine.execute('element.setZOrder', { ids: [activeNode.value.id], action: 'front' });
  tip.value = `已将节点 ${activeNode.value.id} 置顶`;
}
</script>

<template>
  <div class="demo-box">
    <div class="tip-bar">{{ tip }}</div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        v-model:selection="selectedIds"
        @ready="(e) => (engineRef = e)"
      >
        <template #overlay>
          <div v-if="activeNode" class="node-tool-bar">
            <span class="tool-title">{{ activeNode.label }}</span>
            <template v-if="editing">
              <input v-model="editText" class="tool-input" @keyup.enter="commitRename" />
              <button class="t-btn ok" @click="commitRename">保存</button>
              <button class="t-btn" @click="editing = false">取消</button>
            </template>
            <template v-else>
              <button class="t-btn" @click="startRename">编辑文本</button>
              <button class="t-btn" @click="cloneActiveNode">克隆</button>
              <button class="t-btn" @click="bringToFront">置顶</button>
              <button class="t-btn danger" @click="deleteActiveNode">删除</button>
            </template>
          </div>
        </template>
      </TopoView>
    </div>
  </div>
</template>

<style scoped>
.demo-box {
  display: flex;
  flex-direction: column;
  height: 420px;
  border: 1px solid var(--tk-demo-border);
  border-radius: 8px;
  overflow: hidden;
}
.tip-bar {
  padding: 6px 12px;
  background: var(--tk-demo-bar-bg);
  border-bottom: 1px solid var(--tk-demo-border);
  font-size: 12px;
  color: #38bdf8;
}
.stage {
  flex: 1;
  min-height: 0;
}
.node-tool-bar {
  position: absolute;
  top: 12px;
  right: 12px;
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--tk-demo-popover-bg);
  border: 1px solid rgba(56, 189, 248, 0.45);
  box-shadow: 0 6px 20px rgba(2, 6, 23, 0.45);
}
.tool-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--tk-demo-text);
  margin-right: 4px;
}
.tool-input {
  width: 140px;
  padding: 3px 6px;
  border-radius: 4px;
  border: 1px solid #38bdf8;
  background: var(--tk-demo-bar-bg);
  color: var(--tk-demo-text);
  font-size: 12px;
}
.t-btn {
  padding: 3px 8px;
  border-radius: 5px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.t-btn.ok {
  background: #0284c7;
  border-color: #38bdf8;
}
.t-btn.danger {
  background: #7f1d1d;
  border-color: #ef4444;
  color: #fecaca;
}
</style>
