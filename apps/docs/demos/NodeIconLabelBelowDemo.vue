<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import type { DomainPackDefinition, ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const iconLabelBelowPack: DomainPackDefinition = {
  name: 'demo:icon-label-below-pack',
  version: '1.0.0',
  plugins: [
    {
      name: 'demo:icon-label-below-icons',
      version: '1.0.0',
      enforce: 'pre',
      setup(ctx) {
        ctx.icons.register({
          name: 'dot-core',
          viewBox: 24,
          svgPath: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16Z',
        });
        ctx.icons.register({
          name: 'net-router',
          viewBox: 24,
          svgPath: 'M4 13h16v5H4ZM7 15.5h2M11 15.5h2M15 15.5h2M8 9l4-4 4 4M12 5v8',
        });
        ctx.icons.register({
          name: 'net-shield',
          viewBox: 24,
          svgPath: 'M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6l7-3Z',
        });
        ctx.icons.register({
          name: 'net-db',
          viewBox: 24,
          svgPath: 'M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3v12c0 1.7-3.1 3-7 3s-7-1.3-7-3ZM5 12c0 1.7 3.1 3 7 3s7-1.3 7-3',
        });
        ctx.icons.register({
          name: 'net-cloud',
          viewBox: 24,
          svgPath: 'M7 18h10a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.2 8.8 4.2 4.2 0 0 0 7 18Z',
        });
      },
    },
  ],
  nodeTemplates: [
    {
      type: 'icon-label-below',
      // 节点真实边界仅包裹主体图形（68×68），文案通过 y: '100%+8' 外置在下方，
      // 这样选中框、连线端点、角标与置底大外框都会紧贴图形本身，不会与文案混在一起。
      size: { width: 68, height: 68 },
      shape: 'circle',
      primitives: [
        // 1. 节点主体形状（100% 填满节点边界：圆形 / 圆角方 / 直角方）
        {
          kind: 'rect',
          id: 'shape',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: { bind: 'attrs.shapeRadius', fallback: 34 },
          fill: { bind: 'attrs.shapeFill', fallback: '#00A82D' },
          stroke: { bind: 'attrs.shapeStroke', fallback: '#047857' },
          strokeWidth: 2,
        },
        // 2. 图形正中央图标
        {
          kind: 'icon',
          id: 'icon',
          box: { x: '50%-16', y: '50%-16', w: 32, h: 32 },
          icon: { bind: 'attrs.iconName', fallback: 'dot-core' },
          tint: { bind: 'attrs.iconTint', fallback: '#FF1E1E' },
        },
        // 3. 可选底部文字背景条（默认 transparent 无背景）
        {
          kind: 'rect',
          id: 'labelBg',
          box: { x: '50%-62', y: '100%+6', w: 124, h: 22 },
          radius: { bind: 'attrs.labelRadius', fallback: 4 },
          fill: { bind: 'attrs.labelBg', fallback: 'transparent' },
          stroke: { bind: 'attrs.labelStroke', fallback: 'transparent' },
          strokeWidth: 1,
        },
        // 4. 图形下方外置居中文字（不占节点主体边界）
        {
          kind: 'text',
          id: 'labelText',
          box: { x: '50%-62', y: '100%+9', w: 124, h: 16 },
          text: { bind: 'label', fallback: '文字描述' },
          font: { token: 'font.node.title' },
          color: { bind: 'attrs.labelColor', fallback: { token: 'color.text.primary' } },
          align: 'center',
          maxLines: 1,
          overflow: 'ellipsis',
        },
      ],
    },
  ],
  edgeTemplates: [
    {
      type: 'custom-link',
      line: { width: 1.8, color: { token: 'color.edge.default' } },
      arrow: { target: 'triangle', size: 8 },
    },
  ],
};

const doc = createDemoDoc({
  id: 'demo-node-icon-label-below',
  title: '图形主体与外置文字分离自定义节点',
  domainPacks: ['demo:icon-label-below-pack'],
  nodes: [
    {
      id: 'n-ref',
      type: 'icon-label-below',
      label: '文字描述',
      groupId: null,
      attrs: {
        iconName: 'dot-core',
        shapeFill: '#00A82D',
        shapeStroke: '#059669',
        shapeRadius: 34,
        iconTint: '#FF1E1E',
        labelBg: 'transparent',
      },
    },
    {
      id: 'n-router',
      type: 'icon-label-below',
      label: '核心路由器',
      groupId: null,
      attrs: {
        iconName: 'net-router',
        shapeFill: '#10B981',
        shapeStroke: '#047857',
        shapeRadius: 34,
        iconTint: '#FFFFFF',
        labelBg: 'transparent',
        badges: [
          {
            id: 'b-main',
            text: '主',
            anchor: 'top-right',
            placement: 'border',
            shape: 'circle',
            size: 'md',
            fill: '#EF4444',
            stroke: '#FFFFFF',
            strokeWidth: 1.5,
          },
        ],
      },
    },
    {
      id: 'n-fw',
      type: 'icon-label-below',
      label: 'AWS Network Firewall',
      groupId: null,
      attrs: {
        iconName: 'net-shield',
        shapeFill: '#0EA5E9',
        shapeStroke: '#0369A1',
        shapeRadius: 16,
        iconTint: '#FEF08A',
        labelBg: 'transparent',
        badges: [
          {
            id: 'b-ha',
            text: 'HA',
            anchor: 'left-top',
            placement: 'outside',
            margin: 2,
            shape: 'pill',
            fill: '#10B981',
            stroke: '#047857',
            strokeWidth: 1.2,
            fontSize: 10,
            paddingX: 5,
          },
        ],
      },
    },
    {
      id: 'n-cloud',
      type: 'icon-label-below',
      label: 'AWS Direct Connect',
      groupId: null,
      attrs: {
        iconName: 'net-cloud',
        shapeFill: '#059669',
        shapeStroke: '#34D399',
        shapeRadius: 34,
        iconTint: '#FFFFFF',
        labelBg: 'transparent',
        badges: [
          {
            id: 'b-hot',
            text: '主',
            anchor: 'top-right',
            placement: 'border',
            shape: 'circle',
            size: 'md',
            fill: '#EF4444',
            stroke: '#FFFFFF',
            strokeWidth: 1.5,
          },
          {
            id: 'b-vip',
            text: 'VIP',
            anchor: 'right',
            placement: 'outside',
            margin: 2,
            shape: 'pill',
            fill: '#22C55E',
            textColor: '#052E16',
            stroke: '#15803D',
            strokeWidth: 1.2,
            fontSize: 10,
            fontWeight: 700,
          },
        ],
      },
    },
    {
      id: 'n-db',
      type: 'icon-label-below',
      label: 'AWS Aurora 数据库',
      groupId: null,
      attrs: {
        iconName: 'net-db',
        shapeFill: '#7C3AED',
        shapeStroke: '#5B21B6',
        shapeRadius: 34,
        iconTint: '#F5F3FF',
        labelBg: 'transparent',
      },
    },
  ],
  edges: [
    { id: 'e-1', type: 'custom-link', source: 'n-ref', target: 'n-router', directed: true, attrs: {} },
    { id: 'e-2', type: 'custom-link', source: 'n-router', target: 'n-fw', directed: true, attrs: {} },
    { id: 'e-3', type: 'custom-link', source: 'n-router', target: 'n-cloud', directed: true, attrs: {} },
    { id: 'e-4', type: 'custom-link', source: 'n-fw', target: 'n-db', directed: true, attrs: {} },
    { id: 'e-5', type: 'custom-link', source: 'n-cloud', target: 'n-db', directed: true, attrs: {} },
  ],
  positions: {
    'n-ref': [140, 185],
    'n-router': [340, 185],
    'n-fw': [545, 110],
    'n-cloud': [545, 265],
    'n-db': [755, 185],
  },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const tip = ref(
  '节点真实边界仅包裹上方圆形/方形主体，文字无背景外置在下方；选中节点可见选中框、连线端点与角标均紧贴图形边缘'
);

function getTargetId(): ElementId {
  const engine = engineRef.value;
  if (!engine) return 'n-cloud';
  return selectedIds.value.find((id) => engine.state.getNode(id)) ?? 'n-cloud';
}

function patchNodeAttrs(patch: Record<string, unknown>, desc: string) {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetId();
  const node = engine.state.getNode(id);
  if (!node) return;
  engine.transaction('node:icon-label-style', (apply) => {
    apply({ op: 'node.update', id, patch: { attrs: { ...node.attrs, ...patch } } });
  });
  tip.value = `已更新节点 ${id}：${desc}`;
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <span class="grp">主体形状</span>
      <button class="demo-btn" @click="patchNodeAttrs({ shapeRadius: 34 }, '圆形主体')">圆形</button>
      <button class="demo-btn" @click="patchNodeAttrs({ shapeRadius: 16 }, '圆角方形主体')">圆角方</button>
      <button class="demo-btn" @click="patchNodeAttrs({ shapeRadius: 2 }, '直角方形主体')">直角方</button>
      <button class="demo-btn" @click="patchNodeAttrs({ shapeFill: '#00A82D', shapeStroke: '#059669' }, '绿色主体')">
        绿色
      </button>
      <button class="demo-btn" @click="patchNodeAttrs({ shapeFill: '#0EA5E9', shapeStroke: '#0369A1' }, '蓝色主体')">
        蓝色
      </button>
      <button class="demo-btn" @click="patchNodeAttrs({ shapeFill: '#7C3AED', shapeStroke: '#5B21B6' }, '紫色主体')">
        紫色
      </button>

      <span class="grp">居中图标</span>
      <button class="demo-btn" @click="patchNodeAttrs({ iconTint: '#FF1E1E' }, '红色图标')">红</button>
      <button class="demo-btn" @click="patchNodeAttrs({ iconTint: '#FFFFFF' }, '白色图标')">白</button>
      <button class="demo-btn" @click="patchNodeAttrs({ iconTint: '#FACC15' }, '亮黄图标')">黄</button>

      <span class="grp">底部文字</span>
      <button
        class="demo-btn"
        @click="patchNodeAttrs({ labelBg: 'transparent', labelColor: '' }, '无背景纯文字（默认）')"
      >
        无背景（默认）
      </button>
      <button
        class="demo-btn"
        @click="patchNodeAttrs({ labelBg: '#0284C7', labelColor: '#FFFFFF', labelRadius: 11 }, '蓝色胶囊底框')"
      >
        可选蓝底胶囊
      </button>
    </div>

    <div class="tip-bar">{{ tip }}</div>

    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [iconLabelBelowPack] }"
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
  gap: 5px;
  align-items: center;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
}
.grp {
  font-size: 11px;
  font-weight: 600;
  color: var(--tk-demo-muted);
  margin-left: 6px;
}
.demo-btn {
  padding: 3px 8px;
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
