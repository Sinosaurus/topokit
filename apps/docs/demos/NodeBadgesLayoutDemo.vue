<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import type {
  BadgeDirection,
  BadgePlacement,
  BadgeShape,
  ElementId,
  NodeBadgeSpec,
  TopoEngineInstance,
} from '@kaiyangjs/core';
import { TopoView, type BadgeClickPayload, type NodeClickPayload } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const OUT_POOL: Array<{
  id: string;
  text: string;
  fill: string;
  textColor?: string;
  stroke: string;
  shape: BadgeShape;
}> = [
  { id: 'b-1', text: '主', fill: '#10B981', stroke: '#047857', shape: 'rounded' },
  { id: 'b-2', text: '备', fill: '#0284C7', stroke: '#0369A1', shape: 'rounded' },
  { id: 'b-3', text: 'HA', fill: '#7C3AED', stroke: '#5B21B6', shape: 'pill' },
  { id: 'b-4', text: 'SSL', fill: '#EA580C', stroke: '#C2410C', shape: 'pill' },
  { id: 'b-5', text: 'DMZ', fill: '#0891B2', stroke: '#0E7490', shape: 'square' },
  { id: 'b-6', text: 'WAF', fill: '#E11D48', stroke: '#BE123C', shape: 'rounded' },
];

function buildOutsideBadges(
  count: number,
  direction: BadgeDirection,
  margin: number,
  shapeOverride?: BadgeShape
): NodeBadgeSpec[] {
  return OUT_POOL.slice(0, count).map((item) => ({
    id: item.id,
    text: item.text,
    anchor: 'left-top',
    placement: 'outside',
    direction,
    margin,
    gap: 3,
    shape: shapeOverride ?? item.shape,
    fill: item.fill,
    textColor: item.textColor ?? '#FFFFFF',
    stroke: item.stroke,
    strokeWidth: 1.4,
    fontSize: 10,
    fontWeight: 700,
    paddingX: 5,
    paddingY: 2,
  }));
}

const doc = createDemoDoc({
  id: 'demo-node-badges-layout',
  title: '节点角标高级排布与自定义样式',
  nodes: [
    {
      id: 'n-outside-row',
      type: 'device-card',
      label: '贴边外排（水平顺排）',
      groupId: null,
      attrs: {
        deviceType: 'firewall',
        ip: '10.2.0.1',
        status: 'up',
        cpu: 36,
        badges: [
          ...buildOutsideBadges(3, 'row', 0),
          {
            id: 'lb-l3',
            text: 'L3',
            anchor: 'left-bottom',
            placement: 'outside',
            margin: 0,
            shape: 'square',
            fill: '#16A34A',
            stroke: '#DCFCE7',
            strokeWidth: 1.2,
            fontSize: 10,
          },
          {
            id: 'rt-vip',
            text: 'VIP',
            anchor: 'right',
            placement: 'outside',
            margin: 2,
            shape: 'pill',
            fill: '#22C55E',
            textColor: '#052E16',
            stroke: '#15803D',
            strokeWidth: 1.4,
            fontWeight: 800,
            paddingX: 7,
          },
        ],
      },
    },
    {
      id: 'n-outside-col',
      type: 'device-card',
      label: '贴边外排（垂直顺排）',
      groupId: null,
      attrs: {
        deviceType: 'router',
        ip: '10.2.0.2',
        status: 'up',
        cpu: 48,
        badges: [
          {
            id: 'col-1',
            text: 'BGP',
            anchor: 'right-top',
            placement: 'outside',
            direction: 'column',
            margin: 2,
            gap: 3,
            shape: 'rounded',
            fill: '#0EA5E9',
            stroke: '#0369A1',
            strokeWidth: 1.2,
            fontSize: 10,
            paddingX: 5,
          },
          {
            id: 'col-2',
            text: 'OSPF',
            anchor: 'right-top',
            placement: 'outside',
            direction: 'column',
            margin: 2,
            gap: 3,
            shape: 'rounded',
            fill: '#6366F1',
            stroke: '#4338CA',
            strokeWidth: 1.2,
            fontSize: 10,
            paddingX: 5,
          },
          {
            id: 'col-3',
            text: 'ECMP',
            anchor: 'right-top',
            placement: 'outside',
            direction: 'column',
            margin: 2,
            gap: 3,
            shape: 'pill',
            fill: '#14B8A6',
            textColor: '#042F2E',
            stroke: '#0F766E',
            strokeWidth: 1.2,
            fontSize: 10,
            fontWeight: 700,
            paddingX: 6,
          },
        ],
      },
    },
    {
      id: 'n-shapes',
      type: 'device-card',
      label: '4 种形态 + 描边/透明',
      groupId: null,
      attrs: {
        deviceType: 'server',
        ip: '10.2.0.11',
        status: 'degraded',
        cpu: 72,
        badges: [
          {
            id: 'sh-circle',
            text: '9',
            anchor: 'top-left',
            placement: 'border',
            shape: 'circle',
            size: 'md',
            fill: '#EF4444',
            stroke: '#FEE2E2',
            strokeWidth: 1.6,
          },
          {
            id: 'sh-rounded',
            text: 'K8s',
            anchor: 'top-center',
            placement: 'outside',
            margin: 2,
            shape: 'rounded',
            borderRadius: 5,
            fill: '#1E293B',
            textColor: '#38BDF8',
            stroke: '#38BDF8',
            strokeWidth: 1.4,
            fontSize: 10,
            fontWeight: 700,
            paddingX: 6,
          },
          {
            id: 'sh-pill',
            text: '主节点',
            anchor: 'bottom-center',
            placement: 'outside',
            margin: 2,
            shape: 'pill',
            fill: '#ECFDF5',
            textColor: '#047857',
            stroke: '#10B981',
            strokeWidth: 1.4,
            fontSize: 10,
            fontWeight: 700,
            paddingX: 8,
          },
          {
            id: 'sh-square',
            text: 'v2',
            anchor: 'top-right',
            placement: 'border',
            shape: 'square',
            fill: '#F59E0B',
            textColor: '#451A03',
            stroke: '#FEF3C7',
            strokeWidth: 1.4,
            opacity: 0.9,
            fontWeight: 800,
          },
        ],
      },
    },
    {
      id: 'n-icon-underlay',
      type: 'device-card',
      label: '图标角标 + 置底大外框',
      groupId: null,
      attrs: {
        deviceType: 'database',
        ip: '10.2.0.21',
        status: 'up',
        cpu: 54,
        underlay: {
          shape: 'hexagon',
          fill: 'rgba(16, 185, 129, 0.10)',
          stroke: '#10B981',
          strokeWidth: 2,
          padding: 16,
        },
        badges: [
          {
            id: 'ic-shield',
            icon: 'shield',
            anchor: 'top-left',
            placement: 'border',
            shape: 'circle',
            size: 'lg',
            fill: '#0284C7',
            textColor: '#FFFFFF',
            stroke: '#E0F2FE',
            strokeWidth: 1.5,
          },
          {
            id: 'ic-text',
            text: '主库',
            anchor: 'bottom-center',
            placement: 'outside',
            margin: 2,
            shape: 'pill',
            fill: '#047857',
            textColor: '#ECFDF5',
            stroke: '#34D399',
            strokeWidth: 1.2,
            fontSize: 10,
            paddingX: 7,
          },
          {
            id: 'ic-num',
            text: '15',
            anchor: 'top-right',
            placement: 'border',
            shape: 'circle',
            size: 'md',
            fill: '#DC2626',
            stroke: '#FFFFFF',
            strokeWidth: 1.5,
          },
        ],
      },
    },
  ],
  edges: [
    { id: 'e-1', type: 'physical-link', source: 'n-outside-row', target: 'n-outside-col', directed: true, attrs: {} },
    { id: 'e-2', type: 'physical-link', source: 'n-outside-row', target: 'n-shapes', directed: true, attrs: {} },
    { id: 'e-3', type: 'physical-link', source: 'n-shapes', target: 'n-icon-underlay', directed: true, attrs: {} },
    { id: 'e-4', type: 'physical-link', source: 'n-outside-col', target: 'n-icon-underlay', directed: true, attrs: {} },
  ],
  positions: {
    'n-outside-row': [210, 125],
    'n-outside-col': [580, 125],
    'n-shapes': [210, 295],
    'n-icon-underlay': [580, 295],
  },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const badgeCount = ref(3);
const direction = ref<BadgeDirection>('row');
const marginVal = ref(0);
const placement = ref<BadgePlacement>('outside');
const shapeMode = ref<BadgeShape | 'mixed'>('mixed');
const log = ref('选中任意节点后，可通过上方工具栏实时增减外排角标数量、切换方向、贴边间距、形状与内外放置模式');

function getTargetId(): ElementId {
  const engine = engineRef.value;
  if (!engine) return 'n-outside-row';
  return selectedIds.value.find((id) => engine.state.getNode(id)) ?? 'n-outside-row';
}

function syncTargetBadges() {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetId();
  const node = engine.state.getNode(id);
  if (!node) return;
  const badges = buildOutsideBadges(
    badgeCount.value,
    direction.value,
    marginVal.value,
    shapeMode.value === 'mixed' ? undefined : shapeMode.value
  ).map((b) => ({ ...b, placement: placement.value }));

  engine.transaction('badge:customize', (apply) => {
    apply({ op: 'node.update', id, patch: { attrs: { ...node.attrs, badges } } });
  });
  log.value = `已更新节点 ${id}：${badgeCount.value} 个角标 · placement=${placement.value} · direction=${direction.value} · margin=${marginVal.value} · shape=${shapeMode.value}`;
}

function setCount(next: number) {
  badgeCount.value = Math.max(1, Math.min(6, next));
  syncTargetBadges();
}

function setDirection(next: BadgeDirection) {
  direction.value = next;
  syncTargetBadges();
}

function setMargin(next: number) {
  marginVal.value = next;
  syncTargetBadges();
}

function setPlacement(next: BadgePlacement) {
  placement.value = next;
  syncTargetBadges();
}

function setShape(next: BadgeShape | 'mixed') {
  shapeMode.value = next;
  syncTargetBadges();
}

function onNodeClick(ev: NodeClickPayload) {
  if (ev.part === 'badge') return;
  log.value = `[@node-click] 选中节点 ${ev.nodeId}，可点击上方按钮实时调整该节点的角标排布与样式`;
}

function onBadgeClick(ev: BadgeClickPayload) {
  log.value = `[@badge-click] 命中自定义角标 badgeId="${ev.badgeId}"（所属节点：${ev.nodeId}）`;
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <span class="grp">数量 ({{ badgeCount }})</span>
      <button class="demo-btn" @click="setCount(badgeCount - 1)">-1</button>
      <button class="demo-btn" @click="setCount(badgeCount + 1)">+1</button>

      <span class="grp">方向</span>
      <button class="demo-btn" :class="{ active: direction === 'row' }" @click="setDirection('row')">水平 row</button>
      <button class="demo-btn" :class="{ active: direction === 'column' }" @click="setDirection('column')">
        垂直 column
      </button>

      <span class="grp">贴边间距</span>
      <button class="demo-btn" :class="{ active: marginVal === 0 }" @click="setMargin(0)">0 (紧贴)</button>
      <button class="demo-btn" :class="{ active: marginVal === 2 }" @click="setMargin(2)">2 (默认)</button>
      <button class="demo-btn" :class="{ active: marginVal === 6 }" @click="setMargin(6)">6 (宽松)</button>

      <span class="grp">放置模式</span>
      <button class="demo-btn" :class="{ active: placement === 'outside' }" @click="setPlacement('outside')">
        外排 outside
      </button>
      <button class="demo-btn" :class="{ active: placement === 'border' }" @click="setPlacement('border')">
        骑边 border
      </button>
      <button class="demo-btn" :class="{ active: placement === 'inside' }" @click="setPlacement('inside')">
        内侧 inside
      </button>

      <span class="grp">形状</span>
      <button class="demo-btn" :class="{ active: shapeMode === 'mixed' }" @click="setShape('mixed')">混合</button>
      <button class="demo-btn" :class="{ active: shapeMode === 'circle' }" @click="setShape('circle')">圆形</button>
      <button class="demo-btn" :class="{ active: shapeMode === 'rounded' }" @click="setShape('rounded')">圆角</button>
      <button class="demo-btn" :class="{ active: shapeMode === 'pill' }" @click="setShape('pill')">胶囊</button>
      <button class="demo-btn" :class="{ active: shapeMode === 'square' }" @click="setShape('square')">方形</button>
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
        @node-click="onNodeClick"
        @badge-click="onBadgeClick"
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
