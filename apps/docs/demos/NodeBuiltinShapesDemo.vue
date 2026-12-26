<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue';
import type { DomainPackDefinition, ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { createDemoDoc } from './_doc-helper';
import { useDemoTheme } from './_theme-helper';

const IMG_AVATAR =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><circle cx='20' cy='20' r='20' fill='%230ea5e9'/><circle cx='20' cy='15' r='6' fill='%23fff'/><path d='M9 33c2-6 7-9 11-9s9 3 11 9' fill='%23fff'/></svg>";

const shapesPack: DomainPackDefinition = {
  id: 'builtin-shapes-pack',
  version: '1.0.0',
  nodeTemplates: [
    {
      type: 'shape-rect',
      size: { width: 150, height: 56 },
      shape: 'rect',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 0,
          fill: '#1e293b',
          stroke: '#38bdf8',
          strokeWidth: 2,
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 8, y: 18, w: -8, h: 18 },
          text: { bind: 'label', fallback: 'Rect' },
          font: { token: 'font.node.title' },
          color: '#f8fafc',
          align: 'center',
        },
      ],
    },
    {
      type: 'shape-round-rect',
      size: { width: 150, height: 56 },
      shape: 'round-rect',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 12,
          fill: '#172554',
          stroke: '#60a5fa',
          strokeWidth: 2,
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 8, y: 18, w: -8, h: 18 },
          text: { bind: 'label', fallback: 'RoundRect' },
          font: { token: 'font.node.title' },
          color: '#e0f2fe',
          align: 'center',
        },
      ],
    },
    {
      type: 'shape-pill',
      size: { width: 160, height: 48 },
      shape: 'pill',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 24,
          fill: '#052e16',
          stroke: '#34d399',
          strokeWidth: 2,
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 10, y: 15, w: -10, h: 18 },
          text: { bind: 'label', fallback: 'Pill' },
          font: { token: 'font.node.title' },
          color: '#d1fae5',
          align: 'center',
        },
      ],
    },
    {
      type: 'shape-circle',
      size: { width: 88, height: 88 },
      shape: 'circle',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 44,
          fill: '#2e1065',
          stroke: '#c084fc',
          strokeWidth: 2,
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 6, y: 34, w: -6, h: 18 },
          text: { bind: 'label', fallback: 'Circle' },
          font: { token: 'font.node.title' },
          color: '#f3e8ff',
          align: 'center',
        },
      ],
    },
    {
      type: 'shape-text',
      size: { width: 150, height: 44 },
      shape: 'rect',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 4,
          fill: 'rgba(148,163,184,0.06)',
          stroke: 'rgba(148,163,184,0.3)',
          strokeWidth: 1,
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 8, y: 12, w: -8, h: 18 },
          text: { bind: 'label', fallback: '纯文本节点' },
          font: { token: 'font.node.title' },
          color: '#fde047',
          align: 'center',
        },
      ],
    },
    {
      type: 'shape-image-badge',
      size: { width: 168, height: 64 },
      shape: 'round-rect',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 10,
          fill: '#0f172a',
          stroke: '#0ea5e9',
          strokeWidth: 1.8,
        },
        {
          kind: 'badge',
          id: 'avatar',
          anchor: 'top-left',
          image: IMG_AVATAR,
          size: 'xl',
          offset: { x: 18, y: 24 },
          fill: '#0ea5e9',
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 48, y: 14, w: -10, h: 16 },
          text: { bind: 'label', fallback: 'Image' },
          font: { token: 'font.node.title' },
          color: '#f8fafc',
        },
        {
          kind: 'text',
          id: 'subtitle',
          box: { x: 48, y: 36, w: -10, h: 14 },
          text: { bind: 'attrs.desc', fallback: '图片节点卡片' },
          font: { token: 'font.node.caption' },
          color: '#94a3b8',
        },
      ],
    },
  ],
};

const doc = createDemoDoc({
  id: 'demo-builtin-shapes',
  title: '内置基础节点形态画廊',
  domainPacks: ['builtin-shapes-pack'],
  nodes: [
    { id: 'n-rect', type: 'shape-rect', label: 'Rectangle 矩形', groupId: null, attrs: {} },
    { id: 'n-round', type: 'shape-round-rect', label: 'RoundRect 圆角', groupId: null, attrs: {} },
    { id: 'n-pill', type: 'shape-pill', label: 'Pill 胶囊形态', groupId: null, attrs: {} },
    { id: 'n-circle', type: 'shape-circle', label: 'Circle', groupId: null, attrs: {} },
    { id: 'n-text', type: 'shape-text', label: 'Text 文本标注', groupId: null, attrs: {} },
    {
      id: 'n-img',
      type: 'shape-image-badge',
      label: 'Image 图片卡片',
      groupId: null,
      attrs: { desc: '支持 SVG / PNG 图片' },
    },
  ],
  edges: [
    { id: 'e-1', type: 'default-edge', source: 'n-rect', target: 'n-round', directed: true, attrs: {} },
    { id: 'e-2', type: 'default-edge', source: 'n-round', target: 'n-pill', directed: true, attrs: {} },
    { id: 'e-3', type: 'default-edge', source: 'n-rect', target: 'n-circle', directed: true, attrs: {} },
    { id: 'e-4', type: 'default-edge', source: 'n-circle', target: 'n-text', directed: true, attrs: {} },
    { id: 'e-5', type: 'default-edge', source: 'n-text', target: 'n-img', directed: true, attrs: {} },
  ],
  positions: {
    'n-rect': [160, 110],
    'n-round': [410, 110],
    'n-pill': [660, 110],
    'n-circle': [160, 260],
    'n-text': [410, 260],
    'n-img': [660, 260],
  },
});

const { topoTheme, topoLocale } = useDemoTheme();
const selectedIds = shallowRef<readonly ElementId[]>([]);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const theme = ref<'dark' | 'light'>(topoTheme.value);
watch(topoTheme, (next) => {
  theme.value = next;
});
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <span class="hint">通过声明式 NodeTemplateDefinition 组合矩形、圆角、胶囊、圆形、纯文本与图片节点形态</span>
      <button class="demo-btn" @click="theme = theme === 'dark' ? 'light' : 'dark'">
        切换主题：{{ theme === 'dark' ? '暗色' : '浅色' }}
      </button>
    </div>
    <div class="stage">
      <TopoView
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [shapesPack] }"
        :theme="theme"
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
  height: 420px;
  border: 1px solid var(--tk-demo-border);
  border-radius: 8px;
  overflow: hidden;
}
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
}
.hint {
  font-size: 12px;
  color: var(--tk-demo-muted);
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
.stage {
  flex: 1;
  min-height: 0;
}
</style>
