<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import { TOPO_PROTOCOL_VERSION, type ElementId, type TopoDocument, type TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';

const { topoTheme, topoLocale } = useDemoTheme();

function createNodeStyleDoc(): TopoDocument {
  const now = new Date().toISOString();
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'demo-node-style-custom',
    meta: {
      title: '节点大小、圆角与文字排版自定义',
      createdAt: now,
      updatedAt: now,
      domainPacks: ['itnet'],
      revision: 1,
    },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        {
          id: 'n-compact',
          type: 'device-card',
          label: '紧凑小卡片',
          groupId: null,
          attrs: { deviceType: 'server', ip: '10.2.0.1', status: 'up', cpu: 28, size: { width: 136, height: 52 } },
        },
        {
          id: 'n-standard',
          type: 'device-card',
          label: '标准核心交换机',
          groupId: null,
          attrs: { deviceType: 'switch', ip: '10.2.0.10', status: 'up', cpu: 54 },
        },
        {
          id: 'n-wide',
          type: 'device-card',
          label: '宽幅大字标题节点 · 居中排版',
          groupId: null,
          attrs: {
            deviceType: 'router',
            ip: '核心网关 · 10.2.0.254',
            status: 'degraded',
            cpu: 76,
            size: { width: 248, height: 76 },
          },
        },
        {
          id: 'n-hero',
          type: 'device-card',
          label: '高对比胶囊风格大节点',
          groupId: null,
          attrs: {
            deviceType: 'database',
            ip: '主库集群 · 10.2.1.8',
            status: 'up',
            cpu: 62,
            size: { width: 240, height: 92 },
          },
        },
      ],
      edges: [
        { id: 'e-1', type: 'physical-link', source: 'n-compact', target: 'n-standard', directed: true, attrs: {} },
        { id: 'e-2', type: 'physical-link', source: 'n-standard', target: 'n-wide', directed: true, attrs: {} },
        { id: 'e-3', type: 'physical-link', source: 'n-wide', target: 'n-hero', directed: true, attrs: {} },
      ],
    },
    groups: [],
    zoneDimensions: [],
    activeView: '__none__',
    views: {
      __none__: {
        viewKey: '__none__',
        positions: {
          'n-compact': [130, 170],
          'n-standard': [335, 170],
          'n-wide': [595, 170],
          'n-hero': [900, 170],
        },
        pinned: {},
        edgeRoutes: {},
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
          autoPinOnDrag: false,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 6,
        },
      },
    },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
    styles: {
      classes: [],
      classAssignments: {},
      encodings: [],
      overrides: {
        'n-wide': {
          fill: { literal: '#172554' },
          stroke: { literal: '#38bdf8' },
          strokeWidth: { literal: 2.2 },
          textColor: { literal: '#e0f2fe' },
          fontSize: { literal: 14 },
          textAlign: { literal: 'center' },
          'primitive.subtitle.align': { literal: 'center' },
          'primitive.subtitle.color': { literal: '#7dd3fc' },
        },
        'n-hero': {
          fill: { literal: '#1e1b4b' },
          stroke: { literal: '#a78bfa' },
          strokeWidth: { literal: 2.6 },
          textColor: { literal: '#f5f3ff' },
          fontSize: { literal: 16 },
          fontWeight: { literal: 700 },
          iconTint: { literal: '#c4b5fd' },
          'primitive.bg.radius': { literal: 20 },
          'primitive.subtitle.fontSize': { literal: 12 },
          'primitive.subtitle.color': { literal: '#c4b5fd' },
        },
      },
    },
  };
}

const doc = createNodeStyleDoc();
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const widthInput = ref(200);
const heightInput = ref(72);
const fontSizeInput = ref(14);
const tip = ref('选中任意节点后调整尺寸、圆角、字号、对齐或颜色；也可直接拖拽节点 8 方向手柄缩放');

function onReady(engine: TopoEngineInstance) {
  engineRef.value = engine;
}

function getTargetNodeId(): ElementId {
  const engine = engineRef.value;
  if (!engine) return 'n-standard';
  return selectedIds.value.find((id) => engine.state.getNode(id)) ?? 'n-standard';
}

function applySize(width: number, height: number) {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetNodeId();
  const node = engine.state.getNode(id);
  if (!node) return;
  widthInput.value = width;
  heightInput.value = height;
  engine.transaction('node:resize', (apply) => {
    apply({
      op: 'node.update',
      id,
      patch: { attrs: { ...node.attrs, size: { width, height } } },
    });
  });
  tip.value = `已将节点 ${id} 尺寸更新为 ${width} × ${height}`;
}

function applyTextStyle(opts: {
  fontSize?: number;
  fontWeight?: number;
  align?: 'left' | 'center' | 'right';
  titleColor?: string;
  subtitleColor?: string;
}) {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetNodeId();
  const props: Record<string, { literal: unknown }> = {};
  if (opts.fontSize !== undefined) {
    fontSizeInput.value = opts.fontSize;
    props.fontSize = { literal: opts.fontSize };
  }
  if (opts.fontWeight !== undefined) props.fontWeight = { literal: opts.fontWeight };
  if (opts.align !== undefined) {
    props.textAlign = { literal: opts.align };
    props['primitive.subtitle.align'] = { literal: opts.align };
  }
  if (opts.titleColor !== undefined) props.textColor = { literal: opts.titleColor };
  if (opts.subtitleColor !== undefined) props['primitive.subtitle.color'] = { literal: opts.subtitleColor };
  engine.execute('style.setOverride', { ids: [id], props: props as never, merge: true });
  tip.value = `已更新节点 ${id} 的文字排版样式`;
}

function applyCardRadius(radius: number) {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetNodeId();
  engine.execute('style.setOverride', {
    ids: [id],
    props: { 'primitive.bg.radius': { literal: radius } },
    merge: true,
  });
  tip.value = `已将节点 ${id} 圆角设为 ${radius}px`;
}

function resetSelectedNode() {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetNodeId();
  const node = engine.state.getNode(id);
  if (!node) return;
  const { size: _removed, ...restAttrs } = node.attrs as Record<string, unknown>;
  engine.transaction('node:reset-style', (apply) => {
    apply({ op: 'node.update', id, patch: { attrs: restAttrs } });
    apply({ op: 'style.override.set', id, value: null });
  });
  tip.value = `已将节点 ${id} 恢复为默认尺寸与文字样式`;
}
</script>

<template>
  <div class="node-style-demo">
    <div class="bar">
      <span class="grp-label">尺寸预设</span>
      <button class="demo-btn" @click="applySize(136, 52)">紧凑 136×52</button>
      <button class="demo-btn" @click="applySize(164, 64)">标准 164×64</button>
      <button class="demo-btn" @click="applySize(230, 74)">宽幅 230×74</button>
      <button class="demo-btn" @click="applySize(240, 96)">大卡 240×96</button>

      <span class="grp-label">宽/高</span>
      <input
        v-model.number="widthInput"
        type="range"
        min="110"
        max="280"
        step="8"
        class="slider"
        @input="applySize(widthInput, heightInput)"
      />
      <input
        v-model.number="heightInput"
        type="range"
        min="48"
        max="120"
        step="4"
        class="slider"
        @input="applySize(widthInput, heightInput)"
      />

      <span class="grp-label">字号</span>
      <button class="demo-btn" @click="applyTextStyle({ fontSize: 11, fontWeight: 500 })">11px</button>
      <button class="demo-btn" @click="applyTextStyle({ fontSize: 14, fontWeight: 600 })">14px</button>
      <button class="demo-btn" @click="applyTextStyle({ fontSize: 17, fontWeight: 700 })">17px 加粗</button>

      <span class="grp-label">对齐</span>
      <button class="demo-btn" @click="applyTextStyle({ align: 'left' })">左</button>
      <button class="demo-btn" @click="applyTextStyle({ align: 'center' })">中</button>
      <button class="demo-btn" @click="applyTextStyle({ align: 'right' })">右</button>

      <span class="grp-label">文字色</span>
      <button class="demo-btn" @click="applyTextStyle({ titleColor: '#fde047', subtitleColor: '#fef08a' })">
        金黄
      </button>
      <button class="demo-btn" @click="applyTextStyle({ titleColor: '#67e8f9', subtitleColor: '#a5f3fc' })">
        青蓝
      </button>

      <span class="grp-label">圆角</span>
      <button class="demo-btn" @click="applyCardRadius(0)">直角</button>
      <button class="demo-btn" @click="applyCardRadius(8)">8px</button>
      <button class="demo-btn" @click="applyCardRadius(22)">胶囊</button>

      <button class="demo-btn ghost" @click="resetSelectedNode">重置当前节点</button>
    </div>

    <div class="tip-bar">{{ tip }}</div>

    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        v-model:selection="selectedIds"
        @ready="onReady"
      />
    </div>
  </div>
</template>

<style scoped>
.node-style-demo {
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
.grp-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--tk-demo-muted);
  margin-left: 4px;
}
.demo-btn {
  padding: 4px 8px;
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
.demo-btn.ghost {
  border-style: dashed;
  color: var(--tk-demo-muted);
}
.slider {
  width: 64px;
  accent-color: #38bdf8;
  cursor: pointer;
}
.tip-bar {
  padding: 6px 12px;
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
