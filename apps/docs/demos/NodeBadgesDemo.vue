<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import {
  TOPO_PROTOCOL_VERSION,
  type BadgeSize,
  type ElementId,
  type TopoDocument,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import { TopoView, type BadgeClickPayload, type NodeClickPayload } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';

const { topoTheme, topoLocale } = useDemoTheme();

const IMG_SHIELD =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='16' fill='%230284c7'/><path d='M16 6l8 3.5v6.2c0 5-3.4 9.3-8 10.8-4.6-1.5-8-5.8-8-10.8V9.5L16 6z' fill='%23fff'/></svg>";
const IMG_CLOUD =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='16' fill='%23059669'/><path d='M11 22h11a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 12 12.5a4.5 4.5 0 0 0-1 9.5z' fill='%23fff'/></svg>";
const IMG_WARN =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='16' fill='%23d97706'/><path d='M16 8l9 15H7L16 8zm-1 5v5h2v-5h-2zm0 7v2h2v-2h-2z' fill='%23fff'/></svg>";
const IMG_STAR =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='16' fill='%237c3aed'/><path d='M16 6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L16 20.8 10.1 24l1.2-6.5-4.8-4.6 6.6-.9L16 6z' fill='%23fff'/></svg>";

function createBadgeShowcaseDoc(): TopoDocument {
  const now = new Date().toISOString();
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'demo-node-badges',
    meta: { title: '节点角标与聚合徽章展示', createdAt: now, updatedAt: now, domainPacks: ['itnet'], revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        {
          id: 'n-xs',
          type: 'device-card',
          label: 'XS 极小角标 (r=6)',
          groupId: null,
          attrs: { deviceType: 'server', ip: '10.1.0.11', status: 'up', cpu: 24, alarmCount: 1, alarmBadgeSize: 'xs' },
        },
        {
          id: 'n-sm',
          type: 'device-card',
          label: 'SM 小号角标 (r=7.5)',
          groupId: null,
          attrs: { deviceType: 'server', ip: '10.1.0.12', status: 'up', cpu: 38, alarmCount: 3, alarmBadgeSize: 'sm' },
        },
        {
          id: 'n-md',
          type: 'device-card',
          label: 'MD 默认角标 (r=9)',
          groupId: null,
          attrs: {
            deviceType: 'switch',
            ip: '10.1.0.13',
            status: 'degraded',
            cpu: 66,
            alarmCount: 8,
            alarmBadgeSize: 'md',
          },
        },
        {
          id: 'n-lg',
          type: 'device-card',
          label: 'LG 大号角标 (r=12)',
          groupId: null,
          attrs: {
            deviceType: 'firewall',
            ip: '10.1.0.14',
            status: 'degraded',
            cpu: 78,
            alarmCount: 15,
            alarmBadgeSize: 'lg',
            badgeImage: IMG_SHIELD,
            badgeSize: 'lg',
          },
        },
        {
          id: 'n-xl',
          type: 'device-card',
          label: 'XL 特大图片角标 (r=15)',
          groupId: null,
          attrs: {
            deviceType: 'router',
            ip: '10.1.0.15',
            status: 'down',
            cpu: 92,
            alarmCount: 99,
            alarmBadgeSize: 'xl',
            badgeImage: IMG_STAR,
            badgeSize: 'xl',
          },
        },
        {
          id: 'n-custom',
          type: 'device-card',
          label: '自定义数值半径 (r=18)',
          groupId: null,
          attrs: {
            deviceType: 'cloud',
            ip: '10.1.0.16',
            status: 'up',
            cpu: 45,
            badgeImage: IMG_CLOUD,
            badgeSize: 18,
            alarmCount: 2,
            alarmBadgeSize: 'md',
          },
        },
        {
          id: 'n-text-tag',
          type: 'device-card',
          label: '双角标：图片 + 文本',
          groupId: null,
          attrs: {
            deviceType: 'database',
            ip: '10.1.0.21',
            status: 'degraded',
            cpu: 72,
            badgeText: 'VIP',
            badgeSize: 'lg',
            badgeFill: '#7c3aed',
            alarmBadgeImage: IMG_WARN,
            alarmBadgeSize: 'lg',
          },
        },
        {
          id: 'n-agg',
          type: 'device-card',
          label: '聚合计算集群节点',
          groupId: null,
          attrs: {
            deviceType: 'server',
            ip: '10.1.2.0/24',
            status: 'up',
            cpu: 52,
            aggregatedCount: 6,
            badgeImage: IMG_CLOUD,
            badgeSize: 'md',
          },
        },
      ],
      edges: [
        { id: 'e-1', type: 'physical-link', source: 'n-xs', target: 'n-sm', directed: true, attrs: {} },
        { id: 'e-2', type: 'physical-link', source: 'n-sm', target: 'n-md', directed: true, attrs: {} },
        { id: 'e-3', type: 'physical-link', source: 'n-md', target: 'n-lg', directed: true, attrs: {} },
        { id: 'e-4', type: 'physical-link', source: 'n-lg', target: 'n-xl', directed: true, attrs: {} },
        { id: 'e-5', type: 'physical-link', source: 'n-md', target: 'n-custom', directed: true, attrs: {} },
        { id: 'e-6', type: 'physical-link', source: 'n-lg', target: 'n-text-tag', directed: true, attrs: {} },
        { id: 'e-7', type: 'physical-link', source: 'n-xl', target: 'n-agg', directed: true, attrs: {} },
      ],
    },
    groups: [],
    zoneDimensions: [],
    activeView: '__none__',
    views: {
      __none__: {
        viewKey: '__none__',
        positions: {
          'n-xs': [130, 100],
          'n-sm': [340, 100],
          'n-md': [550, 100],
          'n-lg': [760, 100],
          'n-xl': [180, 240],
          'n-custom': [400, 240],
          'n-text-tag': [620, 240],
          'n-agg': [840, 240],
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
    styles: { classes: [], classAssignments: {}, encodings: [], overrides: {} },
  };
}

const doc = createBadgeShowcaseDoc();
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const clickLog = ref('点击任意节点本体或角标，体验 @node-click 与 @badge-click 的精准事件区分');

function onReady(engine: TopoEngineInstance) {
  engineRef.value = engine;
}

function onNodeClick(ev: NodeClickPayload) {
  if (ev.part === 'badge') return;
  const label = engineRef.value?.state.getNode(ev.nodeId)?.label ?? ev.nodeId;
  clickLog.value = `[@node-click] 命中「节点本体」：${label} (${ev.nodeId}) · part = "node", badgeId = null`;
}

function onBadgeClick(ev: BadgeClickPayload) {
  const label = engineRef.value?.state.getNode(ev.nodeId)?.label ?? ev.nodeId;
  clickLog.value = `[@badge-click] 命中「节点角标」：badgeId = "${ev.badgeId}" · 所属节点：${label} (${ev.nodeId})`;
}

function getTargetNodeId(): ElementId {
  const engine = engineRef.value;
  if (!engine) return 'n-lg';
  return selectedIds.value.find((id) => engine.state.getNode(id)) ?? 'n-lg';
}

function applyBadgeSize(size: BadgeSize) {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetNodeId();
  engine.execute('style.setOverride', {
    ids: [id],
    props: {
      'primitive.alarm.size': { literal: size },
      'primitive.tag.size': { literal: size },
    },
    merge: true,
  });
  clickLog.value = `已将节点 ${id} 的角标尺寸调整为 ${String(size)}`;
}

function setBadgeImage(img: string, name: string) {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetNodeId();
  engine.execute('style.setOverride', {
    ids: [id],
    props: { 'primitive.tag.image': { literal: img } },
    merge: true,
  });
  clickLog.value = `已将节点 ${id} 左上角标切换为「${name}」图片`;
}

function bumpAlarm(delta: number) {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetNodeId();
  const node = engine.state.getNode(id);
  if (!node) return;
  const cur = Number(node.attrs.alarmCount ?? 0);
  const next = Math.max(0, cur + delta);
  engine.transaction('badge:alarm', (apply) => {
    apply({ op: 'node.update', id, patch: { attrs: { ...node.attrs, alarmCount: next } } });
  });
  clickLog.value = `节点 ${id} 告警角标数值更新为 ${next}${next === 0 ? '（自动隐藏）' : ''}`;
}

const customOutsideCount = ref(3);

function applyOutsideMultiBadges(count = customOutsideCount.value) {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetNodeId();
  const node = engine.state.getNode(id);
  if (!node) return;
  const clamped = Math.max(1, Math.min(6, count));
  customOutsideCount.value = clamped;
  const leftTopPool = [
    { id: 'ext-lt-1', text: '主', fill: '#10B981', stroke: '#047857', shape: 'rounded' as const },
    { id: 'ext-lt-2', text: '备', fill: '#0284C7', stroke: '#0369A1', shape: 'rounded' as const },
    { id: 'ext-lt-3', text: 'HA', fill: '#7C3AED', stroke: '#5B21B6', shape: 'pill' as const },
    { id: 'ext-lt-4', text: 'SSL', fill: '#EA580C', stroke: '#C2410C', shape: 'pill' as const },
    { id: 'ext-lt-5', text: 'DMZ', fill: '#0891B2', stroke: '#0E7490', shape: 'square' as const },
    { id: 'ext-lt-6', text: 'WAF', fill: '#E11D48', stroke: '#BE123C', shape: 'rounded' as const },
  ];
  const badges = [
    ...leftTopPool.slice(0, clamped).map((item) => ({
      ...item,
      anchor: 'left-top' as const,
      placement: 'outside' as const,
      direction: 'row' as const,
      margin: 2,
      gap: 3,
      strokeWidth: 1.4,
      fontSize: 10,
      paddingX: 5,
    })),
    {
      id: 'ext-lb-1',
      text: 'L3',
      anchor: 'left-bottom' as const,
      placement: 'outside' as const,
      margin: 2,
      shape: 'rounded' as const,
      fill: '#16A34A',
      stroke: '#DCFCE7',
      strokeWidth: 1.2,
    },
    {
      id: 'ext-rt-1',
      text: 'VIP',
      anchor: 'right' as const,
      placement: 'outside' as const,
      margin: 2,
      shape: 'pill' as const,
      fill: '#22C55E',
      textColor: '#052E16',
      stroke: '#15803D',
      strokeWidth: 1.4,
      fontWeight: 800,
    },
  ];
  engine.transaction('badge:outside-multi', (apply) => {
    apply({
      op: 'node.update',
      id,
      patch: {
        attrs: {
          ...node.attrs,
          badges,
        },
      },
    });
  });
  clickLog.value = `已为节点 ${id} 紧贴边缘外排 ${clamped} 个左上角标 + 左下/右侧自定义样式角标`;
}

function cycleOverlayIcon() {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetNodeId();
  const node = engine.state.getNode(id);
  if (!node) return;
  const order = ['cross', 'check', 'warning', undefined] as const;
  const cur = typeof node.attrs.overlayIcon === 'string' ? node.attrs.overlayIcon : undefined;
  const next = order[(order.indexOf(cur as (typeof order)[number]) + 1) % order.length];
  const nextAttrs = { ...node.attrs };
  if (next) nextAttrs.overlayIcon = next;
  else delete nextAttrs.overlayIcon;
  engine.transaction('node:overlay-icon', (apply) => {
    apply({ op: 'node.update', id, patch: { attrs: nextAttrs } });
  });
  clickLog.value = next ? `节点 ${id} 覆盖状态图标切换为「${next}」` : `已清除节点 ${id} 的覆盖状态图标`;
}

const UNDERLAY_PRESETS = [
  { label: '六边形', spec: { shape: 'hexagon', stroke: '#10B981', strokeWidth: 2, padding: 14 } },
  { label: '五边形', spec: { shape: 'pentagon', stroke: '#0EA5E9', strokeWidth: 2, padding: 14 } },
  { label: '八边形', spec: { shape: 'octagon', stroke: '#8B5CF6', strokeWidth: 2, padding: 14 } },
  {
    label: '护盾图标',
    spec: { shape: 'shield', stroke: '#0284C7', fill: 'rgba(2, 132, 199, 0.10)', strokeWidth: 2, padding: 16 },
  },
  {
    label: '云朵图标',
    spec: { shape: 'cloud', stroke: '#059669', fill: 'rgba(5, 150, 105, 0.10)', strokeWidth: 2, padding: 18 },
  },
  {
    label: '星形底托',
    spec: { shape: 'star', stroke: '#F59E0B', fill: 'rgba(245, 158, 11, 0.10)', strokeWidth: 2, padding: 18 },
  },
  {
    label: '自定义 SVG 菱冠',
    spec: {
      svgPath: 'M12 1L22 8L18 22H6L2 8L12 1Z',
      viewBox: 24,
      stroke: '#EC4899',
      fill: 'rgba(236, 72, 153, 0.10)',
      strokeWidth: 2,
      padding: 18,
    },
  },
] as const;
const underlayIdx = ref(-1);

function cycleUnderlayShape() {
  const engine = engineRef.value;
  if (!engine) return;
  const id = getTargetNodeId();
  const node = engine.state.getNode(id);
  if (!node) return;
  underlayIdx.value = (underlayIdx.value + 1) % (UNDERLAY_PRESETS.length + 1);
  const nextAttrs = { ...node.attrs };
  if (underlayIdx.value < UNDERLAY_PRESETS.length) {
    const preset = UNDERLAY_PRESETS[underlayIdx.value]!;
    nextAttrs.underlay = preset.spec;
    clickLog.value = `节点 ${id} 置底大外框切换为「${preset.label}」`;
  } else {
    delete nextAttrs.underlay;
    clickLog.value = `已清除节点 ${id} 的置底大外框`;
  }
  engine.transaction('node:underlay', (apply) => {
    apply({ op: 'node.update', id, patch: { attrs: nextAttrs } });
  });
}
</script>

<template>
  <div class="badge-demo">
    <div class="bar">
      <span class="grp-label">角标尺寸</span>
      <button class="demo-btn" @click="applyBadgeSize('xs')">XS</button>
      <button class="demo-btn" @click="applyBadgeSize('sm')">SM</button>
      <button class="demo-btn" @click="applyBadgeSize('md')">MD</button>
      <button class="demo-btn" @click="applyBadgeSize('lg')">LG</button>
      <button class="demo-btn" @click="applyBadgeSize('xl')">XL</button>
      <button class="demo-btn" @click="applyBadgeSize(18)">数值 18</button>

      <span class="grp-label">图片角标</span>
      <button class="demo-btn" @click="setBadgeImage(IMG_SHIELD, '安全护盾')">护盾</button>
      <button class="demo-btn" @click="setBadgeImage(IMG_CLOUD, '云端')">云端</button>
      <button class="demo-btn" @click="setBadgeImage(IMG_WARN, '警告')">警告</button>
      <button class="demo-btn" @click="setBadgeImage(IMG_STAR, '星标')">星标</button>

      <span class="grp-label">告警数</span>
      <button class="demo-btn" @click="bumpAlarm(1)">+1</button>
      <button class="demo-btn ghost" @click="bumpAlarm(-999)">清零</button>

      <span class="grp-label">扩展能力</span>
      <button class="demo-btn" @click="applyOutsideMultiBadges(customOutsideCount)">
        贴边外排 ({{ customOutsideCount }}个)
      </button>
      <button class="demo-btn" @click="applyOutsideMultiBadges(customOutsideCount + 1)">+角标</button>
      <button class="demo-btn" @click="applyOutsideMultiBadges(customOutsideCount - 1)">-角标</button>
      <button class="demo-btn" @click="cycleOverlayIcon">覆盖图标 (❌/✓/⚠)</button>
      <button class="demo-btn" @click="cycleUnderlayShape">置底大外框 (多边形/自定义图标)</button>
    </div>

    <div class="event-bar">{{ clickLog }}</div>

    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        v-model:selection="selectedIds"
        @ready="onReady"
        @node-click="onNodeClick"
        @badge-click="onBadgeClick"
      />
    </div>
  </div>
</template>

<style scoped>
.badge-demo {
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
  margin-left: 6px;
}
.demo-btn {
  padding: 4px 9px;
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
.event-bar {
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
