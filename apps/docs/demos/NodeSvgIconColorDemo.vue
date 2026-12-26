<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import { clonePlain, type ElementId, type TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';
import { useDemoTheme } from './_theme-helper';

const { topoTheme, topoLocale } = useDemoTheme();

// 1. 内联 SVG（使用 currentColor）
const SVG_ROUTER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="14" width="20" height="6" rx="2"/><path d="M6 17h.01M10 17h.01M16 17h2"/><path d="M12 14V4"/><path d="M8 8a5.6 5.6 0 0 1 8 0"/><path d="M5.5 5.5a9.2 9.2 0 0 1 13 0"/></svg>`;

// 2. 内联 SVG（带固定 fill="#000"，着色时自动替换为目标色）
const SVG_SHIELD = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#000000" d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm-1 14l-3.5-3.5 1.41-1.41L11 13.17l4.59-4.59L17 10l-6 6z"/></svg>`;

// 3. data:image/svg+xml Data URI
const SVG_CLOUD_DATA_URI =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#1e293b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>`
  );

// 4. 内联 SVG（服务器机架图标）
const SVG_SERVER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><circle cx="7" cy="6.5" r="1" fill="currentColor"/><circle cx="7" cy="17.5" r="1" fill="currentColor"/></svg>`;

const doc = createDemoDoc({
  id: 'demo-node-svg-icon-color',
  title: '节点 SVG 图标与动态着色',
  nodes: [
    {
      id: 'n-router',
      type: 'device-card',
      label: '内联 SVG（currentColor）',
      groupId: null,
      attrs: { deviceType: 'router', ip: '10.30.0.1', status: 'up', cpu: 28, icon: SVG_ROUTER, iconColor: '#38bdf8' },
    },
    {
      id: 'n-shield',
      type: 'device-card',
      label: '内联 SVG（fill 覆写）',
      groupId: null,
      attrs: { deviceType: 'firewall', ip: '10.30.0.2', status: 'up', cpu: 36, icon: SVG_SHIELD, iconColor: '#10b981' },
    },
    {
      id: 'n-cloud',
      type: 'device-card',
      label: 'SVG Data URI',
      groupId: null,
      attrs: {
        deviceType: 'cloud',
        ip: '10.30.1.1',
        status: 'up',
        cpu: 44,
        icon: SVG_CLOUD_DATA_URI,
        iconColor: '#a855f7',
      },
    },
    {
      id: 'n-server',
      type: 'device-card',
      label: '复合描边 + 填充 SVG',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.30.2.10', status: 'up', cpu: 61, icon: SVG_SERVER, iconColor: '#f59e0b' },
    },
  ],
  edges: [
    { id: 'e1', type: 'physical-link', source: 'n-router', target: 'n-shield', directed: true, attrs: {} },
    { id: 'e2', type: 'physical-link', source: 'n-shield', target: 'n-cloud', directed: true, attrs: {} },
    { id: 'e3', type: 'physical-link', source: 'n-cloud', target: 'n-server', directed: true, attrs: {} },
  ],
  positions: {
    'n-router': [120, 180],
    'n-shield': [370, 180],
    'n-cloud': [620, 180],
    'n-server': [870, 180],
  },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>(['n-router']);
const pickedColor = ref('#38bdf8');
const log = ref('已选中节点 n-router，点击色板或取色器实时修改 SVG 图标颜色（node.attrs.iconColor）。');

const PRESET_COLORS = [
  { name: '科技蓝', hex: '#38bdf8' },
  { name: '正常绿', hex: '#10b981' },
  { name: '告警橙', hex: '#f59e0b' },
  { name: '故障红', hex: '#ef4444' },
  { name: '流光紫', hex: '#a855f7' },
  { name: '高亮白', hex: '#f8fafc' },
];

function applyColorToNodes(targetIds: readonly ElementId[], color: string) {
  const engine = engineRef.value;
  if (!engine || targetIds.length === 0) return;
  pickedColor.value = color;
  engine.transaction('node:tint-svg', (apply) => {
    for (const id of targetIds) {
      const node = engine.state.getNode(id);
      if (!node) continue;
      const nextAttrs = clonePlain((node.attrs ?? {}) as Record<string, unknown>);
      nextAttrs.iconColor = color;
      apply({ op: 'node.update', id, patch: { attrs: nextAttrs as never } });
    }
  });
  log.value = `已将 ${targetIds.join(', ')} 的 SVG 图标颜色更新为 ${color}`;
}

function applyToSelected(color: string) {
  const targets = selectedIds.value.filter((id) => engineRef.value?.state.getNode(id));
  if (targets.length === 0) {
    log.value = '请先在画布中点击选中一个或多个节点，或点击「一键应用到全部节点」';
    return;
  }
  applyColorToNodes(targets, color);
}

function applyToAll(color: string) {
  const engine = engineRef.value;
  if (!engine) return;
  const allIds = engine.getDocument().graph.nodes.map((n) => n.id);
  applyColorToNodes(allIds, color);
}

function onPickerInput(e: Event) {
  const val = (e.target as HTMLInputElement).value;
  applyToSelected(val);
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <span class="label">选中节点着色：</span>
      <button
        v-for="c in PRESET_COLORS"
        :key="c.hex"
        class="swatch-btn"
        :title="c.name"
        @click="applyToSelected(c.hex)"
      >
        <span class="dot" :style="{ background: c.hex }" />
        {{ c.name }}
      </button>
      <label class="picker-wrap">
        自定义
        <input type="color" :value="pickedColor" @input="onPickerInput" />
      </label>
      <span class="sep" />
      <button class="demo-btn danger" @click="applyToAll('#ef4444')">全图告警红</button>
      <button class="demo-btn ok" @click="applyToAll('#10b981')">全图正常绿</button>
    </div>

    <div class="tip-bar">{{ log }}</div>

    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        v-model:selection="selectedIds"
        @ready="(e) => (engineRef = e)"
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
.label {
  font-size: 12px;
  color: var(--tk-demo-muted);
}
.sep {
  width: 1px;
  height: 16px;
  background: var(--tk-demo-border);
  margin: 0 2px;
}
.swatch-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.swatch-btn:hover {
  border-color: #38bdf8;
}
.dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.35);
}
.picker-wrap {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--tk-demo-text);
  padding: 2px 8px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  cursor: pointer;
}
.picker-wrap input {
  width: 20px;
  height: 20px;
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 0;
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
.demo-btn.danger {
  border-color: #ef4444;
  color: #ef4444;
}
.demo-btn.ok {
  border-color: #10b981;
  color: #10b981;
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
