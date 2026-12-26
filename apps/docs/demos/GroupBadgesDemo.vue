<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type {
  BadgeDirection,
  BadgePlacement,
  BadgeShape,
  ElementId,
  NodeBadgeSpec,
  TopoEngineInstance,
} from '@kaiyangjs/core';
import { TopoView, type BadgeClickPayload } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';
import { useDemoTheme } from './_theme-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const OUT_POOL: Array<{
  id: string;
  text: string;
  fill: string;
  textColor?: string;
  stroke: string;
  shape: BadgeShape;
}> = [
  { id: 'gb-1', text: '主', fill: '#10B981', stroke: '#047857', shape: 'rounded' },
  { id: 'gb-2', text: '备', fill: '#0284C7', stroke: '#0369A1', shape: 'rounded' },
  { id: 'gb-3', text: 'HA', fill: '#7C3AED', stroke: '#5B21B6', shape: 'pill' },
  { id: 'gb-4', text: 'SLA', fill: '#EA580C', stroke: '#C2410C', shape: 'pill' },
  { id: 'gb-5', text: 'DMZ', fill: '#0891B2', stroke: '#0E7490', shape: 'square' },
  { id: 'gb-6', text: 'WAF', fill: '#E11D48', stroke: '#BE123C', shape: 'rounded' },
];

function buildGroupOutsideBadges(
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
  id: 'demo-group-badges',
  title: '分组角标排布、自定义样式与状态图标集',
  groups: [
    {
      id: 'grp-outside-row',
      parentId: null,
      label: '贴边外排分组（水平顺排）',
      type: 'default-group',
      attrs: {
        badges: [
          ...buildGroupOutsideBadges(3, 'row', 0),
          {
            id: 'gb-l3',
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
            id: 'gb-vip',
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
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
    {
      id: 'grp-semantic-icons',
      parentId: null,
      label: '4 种形态 + 图标与语义状态角标集',
      type: 'default-group',
      attrs: {
        childrenCount: 2,
        markCount: 18,
        statusIcons: ['online', 'warning', 'lock'],
        statusColors: ['#22C55E', '#F59E0B', '#6366F1'],
        badges: [
          {
            id: 'g-sh-shield',
            icon: 'shield',
            anchor: 'top-left',
            placement: 'border',
            shape: 'circle',
            size: 'md',
            fill: '#0284C7',
            textColor: '#FFFFFF',
            stroke: '#E0F2FE',
            strokeWidth: 1.4,
          },
          {
            id: 'g-sh-k8s',
            text: 'K8s 集群',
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
            paddingX: 7,
          },
          {
            id: 'g-sh-ver',
            text: 'v1',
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
        ],
      },
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
  ],
  nodes: [
    {
      id: 'n-g1-a',
      type: 'device-card',
      label: '核心防火墙-主',
      groupId: 'grp-outside-row',
      attrs: { deviceType: 'firewall', ip: '10.10.0.1', status: 'up', cpu: 34 },
    },
    {
      id: 'n-g1-b',
      type: 'device-card',
      label: '核心防火墙-备',
      groupId: 'grp-outside-row',
      attrs: { deviceType: 'firewall', ip: '10.10.0.2', status: 'up', cpu: 28 },
    },
    {
      id: 'n-g2-a',
      type: 'device-card',
      label: '控制面节点-1',
      groupId: 'grp-semantic-icons',
      attrs: { deviceType: 'server', ip: '10.20.0.11', status: 'up', cpu: 52 },
    },
    {
      id: 'n-g2-b',
      type: 'device-card',
      label: '工作节点-2',
      groupId: 'grp-semantic-icons',
      attrs: { deviceType: 'server', ip: '10.20.0.12', status: 'degraded', cpu: 76 },
    },
  ],
  edges: [
    { id: 'e-gb-1', type: 'physical-link', source: 'n-g1-a', target: 'n-g1-b', directed: false, attrs: {} },
    { id: 'e-gb-2', type: 'physical-link', source: 'n-g2-a', target: 'n-g2-b', directed: true, attrs: {} },
    {
      id: 'e-gb-grp',
      type: 'logical-link',
      source: 'grp-outside-row',
      target: 'grp-semantic-icons',
      label: '集群互联',
      directed: true,
      attrs: {},
    },
  ],
  positions: {
    'n-g1-a': [210, 145],
    'n-g1-b': [210, 265],
    'n-g2-a': [610, 145],
    'n-g2-b': [610, 265],
  },
});

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const badgeCount = ref(3);
const direction = ref<BadgeDirection>('row');
const marginVal = ref(0);
const placement = ref<BadgePlacement>('outside');
const shapeMode = ref<BadgeShape | 'mixed'>('mixed');
const collapsed = ref(false);
const log = ref(
  '点击任意分组角标可触发 @badge-click；上方工具栏可实时调整左侧分组的外排角标数量、方向、间距、形态或折叠状态'
);

function syncGroupBadges() {
  const engine = engineRef.value;
  if (!engine) return;
  const grp = engine.state.getGroup('grp-outside-row');
  if (!grp) return;
  const badges = buildGroupOutsideBadges(
    badgeCount.value,
    direction.value,
    marginVal.value,
    shapeMode.value === 'mixed' ? undefined : shapeMode.value
  ).map((b) => ({ ...b, placement: placement.value }));

  engine.transaction('group:badge-customize', (apply) => {
    apply({ op: 'group.update', id: 'grp-outside-row', patch: { attrs: { ...grp.attrs, badges } } });
  });
  log.value = `已更新分组角标：${badgeCount.value} 个 · placement=${placement.value} · direction=${direction.value} · margin=${marginVal.value} · shape=${shapeMode.value}`;
}

function setCount(next: number) {
  badgeCount.value = Math.max(1, Math.min(6, next));
  syncGroupBadges();
}

function setDirection(next: BadgeDirection) {
  direction.value = next;
  syncGroupBadges();
}

function setMargin(next: number) {
  marginVal.value = next;
  syncGroupBadges();
}

function setPlacement(next: BadgePlacement) {
  placement.value = next;
  syncGroupBadges();
}

function setShape(next: BadgeShape | 'mixed') {
  shapeMode.value = next;
  syncGroupBadges();
}

function toggleCollapse() {
  const engine = engineRef.value;
  if (!engine) return;
  collapsed.value = !collapsed.value;
  const state = collapsed.value ? 'collapsed' : 'expanded';
  engine.execute('group.toggle', { groupId: 'grp-outside-row', state });
  engine.execute('group.toggle', { groupId: 'grp-semantic-icons', state });
  log.value = collapsed.value
    ? '已折叠分组：外排角标与语义角标自动贴合折叠卡片边界'
    : '已展开分组：角标恢复贴合展开分组外框';
}

function onBadgeClick(ev: BadgeClickPayload) {
  log.value = `[@badge-click] 命中分组角标 badgeId="${ev.badgeId}"（所属分组：${ev.nodeId}）`;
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

      <span class="grp">间距</span>
      <button class="demo-btn" :class="{ active: marginVal === 0 }" @click="setMargin(0)">0</button>
      <button class="demo-btn" :class="{ active: marginVal === 2 }" @click="setMargin(2)">2</button>
      <button class="demo-btn" :class="{ active: marginVal === 6 }" @click="setMargin(6)">6</button>

      <span class="grp">放置</span>
      <button class="demo-btn" :class="{ active: placement === 'outside' }" @click="setPlacement('outside')">
        外排
      </button>
      <button class="demo-btn" :class="{ active: placement === 'border' }" @click="setPlacement('border')">骑边</button>
      <button class="demo-btn" :class="{ active: placement === 'inside' }" @click="setPlacement('inside')">内侧</button>

      <span class="grp">形状</span>
      <button class="demo-btn" :class="{ active: shapeMode === 'mixed' }" @click="setShape('mixed')">混合</button>
      <button class="demo-btn" :class="{ active: shapeMode === 'circle' }" @click="setShape('circle')">圆形</button>
      <button class="demo-btn" :class="{ active: shapeMode === 'rounded' }" @click="setShape('rounded')">圆角</button>
      <button class="demo-btn" :class="{ active: shapeMode === 'pill' }" @click="setShape('pill')">胶囊</button>
      <button class="demo-btn" :class="{ active: shapeMode === 'square' }" @click="setShape('square')">方形</button>

      <button class="demo-btn" :class="{ active: collapsed }" @click="toggleCollapse">
        {{ collapsed ? '展开全部分组' : '折叠查看卡片角标' }}
      </button>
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
        @badge-click="onBadgeClick"
      />
    </div>
  </div>
</template>

<style scoped>
.demo-box {
  display: flex;
  flex-direction: column;
  height: 490px;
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
