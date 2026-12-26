<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import type { EdgeLabelSpec, EdgeLabelStyle, ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-edge-label-styling',
  title: '边标签多文案、位置与样式自定义',
  nodes: [
    {
      id: 'gw',
      type: 'device-card',
      label: '接入网关',
      groupId: null,
      attrs: { deviceType: 'router', ip: '10.8.0.1', status: 'up', cpu: 34 },
    },
    {
      id: 'svc-a',
      type: 'device-card',
      label: '支付核心服务',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.8.0.11', status: 'up', cpu: 52 },
    },
    {
      id: 'svc-b',
      type: 'device-card',
      label: '风控规则引擎',
      groupId: null,
      attrs: { deviceType: 'firewall', ip: '10.8.0.12', status: 'degraded', cpu: 81 },
    },
    {
      id: 'cache',
      type: 'device-card',
      label: 'Redis 集群',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.8.0.21', status: 'up', cpu: 41 },
    },
    {
      id: 'db',
      type: 'device-card',
      label: '主账务数据库',
      groupId: null,
      attrs: { deviceType: 'database', ip: '10.8.0.31', status: 'up', cpu: 64 },
    },
  ],
  edges: [
    {
      id: 'e-pill',
      type: 'physical-link',
      source: 'gw',
      target: 'svc-a',
      directed: true,
      label: 'HTTPS · 随线旋转',
      attrs: {
        labelStyle: {
          color: '#F8FAFC',
          background: '#0284C7',
          borderColor: '#38BDF8',
          borderWidth: 1.2,
          borderRadius: 10,
          fontSize: 11,
          fontWeight: 700,
          paddingX: 10,
          paddingY: 4,
          autoRotate: true,
        },
      },
    },
    {
      id: 'e-multi',
      type: 'physical-link',
      source: 'svc-a',
      target: 'db',
      directed: true,
      attrs: {
        labelStyle: { fontSize: 10, borderRadius: 6, paddingX: 6, paddingY: 3, autoRotate: true },
        labels: [
          {
            id: 'l-start',
            text: 'TX 4.2Gbps',
            position: 'start',
            offset: -13,
            style: { color: '#10B981', background: 'rgba(16, 185, 129, 0.14)', borderColor: '#10B981', borderWidth: 1 },
          },
          {
            id: 'l-center',
            text: 'TLS-SQL 主链路',
            position: 'center',
            style: {
              color: '#FFFFFF',
              background: '#4F46E5',
              borderRadius: 9,
              fontSize: 11,
              fontWeight: 700,
              paddingX: 9,
            },
          },
          {
            id: 'l-end',
            text: 'RTT 1.8ms',
            position: 'end',
            offset: 13,
            style: { color: '#F59E0B', background: 'rgba(245, 158, 11, 0.15)', borderColor: '#F59E0B', borderWidth: 1 },
          },
        ],
      },
    },
    {
      id: 'e-alert',
      type: 'physical-link',
      source: 'gw',
      target: 'svc-b',
      directed: true,
      label: '高延迟告警 · 142ms',
      attrs: {
        labelStyle: {
          color: '#FEF2F2',
          background: '#DC2626',
          borderColor: '#FCA5A5',
          borderWidth: 1.5,
          borderRadius: 6,
          fontSize: 12,
          fontWeight: 700,
          paddingX: 9,
          paddingY: 4,
          autoRotate: true,
        },
      },
    },
    {
      id: 'e-percent',
      type: 'physical-link',
      source: 'svc-b',
      target: 'cache',
      directed: true,
      attrs: {
        labels: [
          {
            id: 'p-25',
            text: '命中率 99.2%',
            position: 0.28,
            offset: { x: 0, y: -14 },
            style: {
              color: '#0F766E',
              background: '#CCFBF1',
              borderColor: '#14B8A6',
              borderWidth: 1,
              borderRadius: 4,
              fontSize: 10,
              fontWeight: 600,
            },
          },
          {
            id: 'p-75',
            text: 'QPS 18.5k',
            position: 0.74,
            offset: { x: 0, y: 14 },
            style: {
              color: '#1E293B',
              background: '#E2E8F0',
              borderColor: '#94A3B8',
              borderWidth: 1,
              borderRadius: 4,
              fontSize: 10,
              fontWeight: 600,
            },
          },
        ],
      },
    },
    {
      id: 'e-ghost',
      type: 'physical-link',
      source: 'cache',
      target: 'db',
      directed: true,
      label: '异步回源 · 透明直角',
      attrs: {
        labelStyle: {
          color: '#38BDF8',
          background: 'rgba(15, 23, 42, 0.55)',
          borderColor: '#38BDF8',
          borderWidth: 1,
          borderRadius: 0,
          fontSize: 10,
          opacity: 0.85,
          paddingX: 7,
          paddingY: 3,
          autoRotate: true,
        },
      },
    },
  ],
  positions: {
    gw: [125, 200],
    'svc-a': [405, 100],
    'svc-b': [405, 300],
    cache: [685, 300],
    db: [765, 130],
  },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const activeFontSize = ref(11);
const activeRadius = ref(8);
const activeOffset = ref(0);
const activeOpacity = ref(1);
const autoRotateOn = ref(true);
const tip = ref(
  '画布斜线标签已开启 autoRotate（拖动任意节点可观察标签随线角度实时旋转）；选中连线可切换预设或微调样式'
);

function getTargetEdgeId(): ElementId {
  const engine = engineRef.value;
  if (!engine) return 'e-pill';
  return selectedIds.value.find((id) => engine.state.getEdge(id)) ?? 'e-pill';
}

function applyPreset(name: 'brand-pill' | 'outline' | 'alert' | 'ghost-rect' | 'tri-label') {
  const engine = engineRef.value;
  if (!engine) return;
  const edgeId = getTargetEdgeId();
  const edge = engine.state.getEdge(edgeId);
  if (!edge) return;

  const nextAttrs: Record<string, unknown> = { ...edge.attrs };
  if (name === 'tri-label') {
    const labels: EdgeLabelSpec[] = [
      {
        id: 'tri-s',
        text: '入口 10G',
        position: 'start',
        offset: -12,
        style: {
          color: '#10B981',
          background: 'rgba(16, 185, 129, 0.14)',
          borderColor: '#10B981',
          borderWidth: 1,
          borderRadius: 6,
          fontSize: 10,
        },
      },
      {
        id: 'tri-c',
        text: '核心通道',
        position: 'center',
        style: { color: '#FFFFFF', background: '#0284C7', borderRadius: 9, fontSize: 11, fontWeight: 700, paddingX: 8 },
      },
      {
        id: 'tri-e',
        text: '延迟 2.4ms',
        position: 'end',
        offset: 12,
        style: {
          color: '#F59E0B',
          background: 'rgba(245, 158, 11, 0.14)',
          borderColor: '#F59E0B',
          borderWidth: 1,
          borderRadius: 6,
          fontSize: 10,
        },
      },
    ];
    nextAttrs.labels = labels;
    tip.value = `已将连线 ${edgeId} 切换为「起/中/终三段多文案」样式`;
  } else {
    delete nextAttrs.labels;
    const styleMap: Record<Exclude<typeof name, 'tri-label'>, EdgeLabelStyle> = {
      'brand-pill': {
        color: '#FFFFFF',
        background: '#0284C7',
        borderColor: '#38BDF8',
        borderWidth: 1.2,
        borderRadius: 10,
        fontSize: 11,
        fontWeight: 700,
        paddingX: 10,
        paddingY: 4,
        opacity: 1,
      },
      outline: {
        color: '#0369A1',
        background: '#F0F9FF',
        borderColor: '#0284C7',
        borderWidth: 1.4,
        borderRadius: 6,
        fontSize: 11,
        fontWeight: 600,
        paddingX: 8,
        paddingY: 3,
        opacity: 1,
      },
      alert: {
        color: '#FEF2F2',
        background: '#DC2626',
        borderColor: '#FCA5A5',
        borderWidth: 1.5,
        borderRadius: 6,
        fontSize: 12,
        fontWeight: 700,
        paddingX: 9,
        paddingY: 4,
        opacity: 1,
      },
      'ghost-rect': {
        color: '#38BDF8',
        background: 'rgba(15, 23, 42, 0.55)',
        borderColor: '#38BDF8',
        borderWidth: 1,
        borderRadius: 0,
        fontSize: 10,
        fontWeight: 500,
        paddingX: 7,
        paddingY: 3,
        opacity: 0.8,
      },
    };
    nextAttrs.labelStyle = styleMap[name];
    tip.value = `已将连线 ${edgeId} 切换为「${name}」标签样式`;
  }

  engine.transaction('edge:label-preset', (apply) => {
    apply({
      op: 'edge.update',
      id: edgeId,
      patch: {
        label: edge.label || '业务链路 · 10G',
        attrs: nextAttrs,
      },
    });
  });
}

function patchLabelStyle(patch: Partial<EdgeLabelStyle>, offset?: number) {
  const engine = engineRef.value;
  if (!engine) return;
  const edgeId = getTargetEdgeId();
  const edge = engine.state.getEdge(edgeId);
  if (!edge) return;

  const curStyle = (
    edge.attrs.labelStyle && typeof edge.attrs.labelStyle === 'object' ? edge.attrs.labelStyle : {}
  ) as EdgeLabelStyle;
  const nextStyle: EdgeLabelStyle = { ...curStyle, ...patch };
  const nextAttrs: Record<string, unknown> = { ...edge.attrs, labelStyle: nextStyle };

  if (Array.isArray(edge.attrs.labels)) {
    nextAttrs.labels = (edge.attrs.labels as EdgeLabelSpec[]).map((item) => ({
      ...item,
      ...(offset !== undefined ? { offset } : {}),
      style: { ...item.style, ...patch },
    }));
  } else if (offset !== undefined) {
    nextAttrs.labels = [
      {
        id: 'single-offset',
        text: edge.label || '业务链路',
        position: 'center',
        offset,
        style: nextStyle,
      },
    ];
  }

  engine.transaction('edge:label-style-tune', (apply) => {
    apply({ op: 'edge.update', id: edgeId, patch: { attrs: nextAttrs } });
  });
  tip.value = `已微调连线 ${edgeId} 的标签样式（fontSize=${activeFontSize.value}, radius=${activeRadius.value}, offset=${activeOffset.value}, opacity=${activeOpacity.value}）`;
}

function setFontSize(v: number) {
  activeFontSize.value = v;
  patchLabelStyle({ fontSize: v });
}

function setRadius(v: number) {
  activeRadius.value = v;
  patchLabelStyle({ borderRadius: v });
}

function setOffset(v: number) {
  activeOffset.value = v;
  patchLabelStyle({}, v);
}

function setOpacity(v: number) {
  activeOpacity.value = v;
  patchLabelStyle({ opacity: v });
}

function toggleAutoRotate() {
  autoRotateOn.value = !autoRotateOn.value;
  patchLabelStyle({ autoRotate: autoRotateOn.value });
  tip.value = autoRotateOn.value
    ? '已开启 autoRotate：标签沿连线切线角度动态旋转，拖动节点实时跟随'
    : '已关闭 autoRotate：标签恢复水平显示';
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <span class="grp">风格预设</span>
      <button class="demo-btn" @click="applyPreset('brand-pill')">品牌胶囊</button>
      <button class="demo-btn" @click="applyPreset('outline')">浅底描边</button>
      <button class="demo-btn" @click="applyPreset('alert')">告警红底</button>
      <button class="demo-btn" @click="applyPreset('ghost-rect')">透明直角</button>
      <button class="demo-btn primary" @click="applyPreset('tri-label')">起/中/终三段</button>

      <span class="grp">字号</span>
      <button class="demo-btn" :class="{ active: activeFontSize === 10 }" @click="setFontSize(10)">10px</button>
      <button class="demo-btn" :class="{ active: activeFontSize === 12 }" @click="setFontSize(12)">12px</button>
      <button class="demo-btn" :class="{ active: activeFontSize === 14 }" @click="setFontSize(14)">14px</button>

      <span class="grp">圆角</span>
      <button class="demo-btn" :class="{ active: activeRadius === 0 }" @click="setRadius(0)">0</button>
      <button class="demo-btn" :class="{ active: activeRadius === 6 }" @click="setRadius(6)">6</button>
      <button class="demo-btn" :class="{ active: activeRadius === 12 }" @click="setRadius(12)">12</button>

      <span class="grp">法向偏移</span>
      <button class="demo-btn" :class="{ active: activeOffset === -14 }" @click="setOffset(-14)">-14</button>
      <button class="demo-btn" :class="{ active: activeOffset === 0 }" @click="setOffset(0)">0</button>
      <button class="demo-btn" :class="{ active: activeOffset === 14 }" @click="setOffset(14)">+14</button>

      <span class="grp">透明度</span>
      <button class="demo-btn" :class="{ active: activeOpacity === 1 }" @click="setOpacity(1)">1.0</button>
      <button class="demo-btn" :class="{ active: activeOpacity === 0.7 }" @click="setOpacity(0.7)">0.7</button>

      <span class="grp">角度</span>
      <button class="demo-btn" :class="{ active: autoRotateOn }" @click="toggleAutoRotate">
        {{ autoRotateOn ? '跟随线角度：开' : '跟随线角度：关' }}
      </button>
    </div>

    <div class="tip-bar">{{ tip }}</div>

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
  height: 480px;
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
.demo-btn.primary,
.demo-btn.active {
  background: #0284c7;
  border-color: #38bdf8;
  color: var(--tk-demo-accent-text);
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
