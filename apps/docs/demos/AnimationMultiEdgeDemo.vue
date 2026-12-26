<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import type { ElementId } from '@kaiyangjs/core';
import {
  TopoView,
  type EdgeAnimationConfig,
  type EdgeAnimationEffect,
  type FlowAnimationState,
  type FlowAnimationStep,
} from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';
import { useDemoTheme } from './_theme-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-animation-multi-edge',
  title: '多条连线同时出发、并行分流与箭头回流',
  nodes: [
    {
      id: 'gw',
      type: 'device-card',
      label: 'AWS API Gateway',
      groupId: null,
      attrs: { deviceType: 'router', ip: '10.80.0.1', status: 'up', cpu: 34 },
    },
    {
      id: 'risk',
      type: 'device-card',
      label: '实时风控引擎',
      groupId: null,
      attrs: { deviceType: 'firewall', ip: '10.80.1.11', status: 'up', cpu: 52 },
    },
    {
      id: 'billing',
      type: 'device-card',
      label: '计费结算中心',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.80.1.12', status: 'up', cpu: 41 },
    },
    {
      id: 'order',
      type: 'device-card',
      label: '订单交易服务',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.80.1.13', status: 'up', cpu: 63 },
    },
    {
      id: 'db-primary',
      type: 'device-card',
      label: 'AWS Aurora 主库',
      groupId: null,
      attrs: { deviceType: 'database', ip: '10.80.2.21', status: 'up', cpu: 58 },
    },
    {
      id: 'db-replica',
      type: 'device-card',
      label: 'AWS us-west-2 灾备',
      groupId: null,
      attrs: { deviceType: 'database', ip: '10.80.2.22', status: 'up', cpu: 29 },
    },
  ],
  edges: [
    {
      id: 'e-gw-risk-1',
      type: 'physical-link',
      source: 'gw',
      target: 'risk',
      directed: true,
      label: '风控主路',
      attrs: {},
    },
    {
      id: 'e-gw-risk-2',
      type: 'physical-link',
      source: 'gw',
      target: 'risk',
      directed: true,
      label: '风控备路',
      attrs: {},
    },
    {
      id: 'e-gw-billing',
      type: 'physical-link',
      source: 'gw',
      target: 'billing',
      directed: true,
      label: '计费分流',
      attrs: {},
    },
    {
      id: 'e-gw-order',
      type: 'physical-link',
      source: 'gw',
      target: 'order',
      directed: true,
      label: '交易分流',
      attrs: {},
    },
    {
      id: 'e-risk-db',
      type: 'physical-link',
      source: 'risk',
      target: 'db-primary',
      directed: true,
      label: '审计落库',
      attrs: {},
    },
    {
      id: 'e-billing-db',
      type: 'physical-link',
      source: 'billing',
      target: 'db-primary',
      directed: true,
      label: '账单写入',
      attrs: {},
    },
    {
      id: 'e-order-db',
      type: 'physical-link',
      source: 'order',
      target: 'db-primary',
      directed: true,
      label: '订单写入',
      attrs: {},
    },
    {
      id: 'e-order-rep',
      type: 'physical-link',
      source: 'order',
      target: 'db-replica',
      directed: true,
      label: '异步灾备',
      attrs: {},
    },
  ],
  positions: {
    gw: [100, 195],
    risk: [420, 75],
    billing: [420, 195],
    order: [420, 315],
    'db-primary': [770, 145],
    'db-replica': [770, 305],
  },
});

const STEPS: readonly FlowAnimationStep[] = [
  {
    nodeIds: ['gw', 'risk', 'billing', 'order'],
    edgeIds: ['e-gw-risk-1', 'e-gw-risk-2', 'e-gw-billing', 'e-gw-order'],
    label: '阶段 1：网关 4 路扇出同时出发',
  },
  {
    nodeIds: ['risk', 'billing', 'order', 'db-primary'],
    edgeIds: ['e-risk-db', 'e-billing-db', 'e-order-db'],
    label: '阶段 2：三业务并行汇流主库',
  },
  {
    nodeIds: ['order', 'db-replica'],
    edgeIds: ['e-order-rep'],
    label: '阶段 3：AWS 跨区灾备同步',
  },
];

type LaunchMode = 'fan-out' | 'parallel-all' | 'multi-steps' | 'multi-edge-custom';

const LAUNCH_MODES: Array<{ id: LaunchMode; label: string }> = [
  { id: 'fan-out', label: '单点多线同时出发 (4路扇出)' },
  { id: 'parallel-all', label: '全链路并行并发 (mode: parallel)' },
  { id: 'multi-steps', label: '指定多步同时激活 (activeSteps)' },
  { id: 'multi-edge-custom', label: '多边异色并发 + 箭头回流' },
];

const EDGE_EFFECTS: Array<{ id: EdgeAnimationEffect; label: string }> = [
  { id: 'grow', label: '逐步延伸' },
  { id: 'arrow-flow', label: '箭头流' },
  { id: 'comet', label: '彗星拖尾' },
  { id: 'dash-dot', label: '虚线+光点' },
];

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const launchMode = ref<LaunchMode>('fan-out');
const effect = ref<EdgeAnimationEffect>('grow');
const reflow = ref(true);
const playing = ref(true);
const speed = ref(1);

const flowAnimation = computed<FlowAnimationState | null>(() => {
  if (launchMode.value === 'multi-edge-custom') return null;
  const dir = reflow.value ? 'ping-pong' : 'forward';
  if (launchMode.value === 'fan-out') {
    return {
      active: true,
      steps: STEPS,
      currentStep: 0,
      animated: playing.value,
      effect: effect.value,
      direction: dir,
      reflow: reflow.value,
      speed: speed.value,
      packetCount: 2,
      color: '#38bdf8',
      showEdgeOrder: true,
      nodeEffect: 'ripple',
    };
  }
  if (launchMode.value === 'parallel-all') {
    return {
      active: true,
      steps: STEPS,
      currentStep: -1,
      mode: 'parallel',
      animated: playing.value,
      effect: effect.value,
      direction: dir,
      reflow: reflow.value,
      speed: speed.value,
      packetCount: 2,
      color: '#10b981',
      showEdgeOrder: true,
      nodeEffect: 'pulse',
    };
  }
  // multi-steps: 同时激活阶段 1（扇出 4 路）与阶段 3（灾备同步）
  return {
    active: true,
    steps: STEPS,
    currentStep: 0,
    activeSteps: [0, 2],
    animated: playing.value,
    effect: effect.value,
    direction: dir,
    reflow: reflow.value,
    speed: speed.value,
    packetCount: 2,
    color: '#a855f7',
    showEdgeOrder: true,
    nodeEffect: 'ripple',
  };
});

const edgeAnimations = computed<Readonly<Record<ElementId, EdgeAnimationConfig>> | null>(() => {
  if (launchMode.value !== 'multi-edge-custom') return null;
  if (!playing.value) return null;
  const dir = reflow.value ? 'ping-pong' : 'forward';
  const eff = effect.value;
  const sp = speed.value;
  return {
    'e-gw-risk-1': {
      effect: eff,
      direction: dir,
      reflow: reflow.value,
      speed: sp,
      packetCount: 2,
      color: '#38bdf8',
      order: '1A',
    },
    'e-gw-risk-2': {
      effect: eff,
      direction: dir,
      reflow: reflow.value,
      speed: sp,
      packetCount: 2,
      color: '#0ea5e9',
      order: '1B',
    },
    'e-gw-billing': {
      effect: eff,
      direction: dir,
      reflow: reflow.value,
      speed: sp,
      packetCount: 2,
      color: '#10b981',
      order: '2',
    },
    'e-gw-order': {
      effect: eff,
      direction: dir,
      reflow: reflow.value,
      speed: sp,
      packetCount: 2,
      color: '#f59e0b',
      order: '3',
    },
    'e-order-rep': {
      effect: 'arrow-flow',
      direction: 'round-trip',
      reflow: true,
      speed: sp,
      packetCount: 2,
      color: '#f43f5e',
      order: '灾备',
    },
  };
});

const statusText = computed(() => {
  if (!playing.value) return '已暂停动画';
  if (launchMode.value === 'fan-out') return '阶段 1 同时出发 4 条出边（含 2 条平行边 + 2 条分流边）';
  if (launchMode.value === 'parallel-all') return 'mode: "parallel" — 全图 8 条连线同时并发出发';
  if (launchMode.value === 'multi-steps') return 'activeSteps: [0, 2] — 同时激活第 1 阶段（4 边）与第 3 阶段（1 边）';
  return 'edgeAnimations 独立配置 — 5 条连线不同配色同时出发并支持箭头回流';
});
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <button class="demo-btn primary" @click="playing = !playing">{{ playing ? '暂停' : '播放' }}</button>
      <span class="grp-label">并发触发模式</span>
      <button
        v-for="m in LAUNCH_MODES"
        :key="m.id"
        class="demo-btn"
        :class="{ active: launchMode === m.id }"
        @click="launchMode = m.id"
      >
        {{ m.label }}
      </button>
    </div>

    <div class="bar sub-bar">
      <span class="grp-label">连线特效</span>
      <button
        v-for="item in EDGE_EFFECTS"
        :key="item.id"
        class="demo-btn"
        :class="{ active: effect === item.id }"
        @click="effect = item.id"
      >
        {{ item.label }}
      </button>

      <button class="demo-btn" :class="{ active: reflow }" @click="reflow = !reflow">
        {{ reflow ? '箭头回流：开启' : '箭头回流：关闭' }}
      </button>

      <span class="grp-label">速度</span>
      <button
        v-for="sp in [0.6, 1, 1.8]"
        :key="sp"
        class="demo-btn"
        :class="{ active: speed === sp }"
        @click="speed = sp"
      >
        {{ sp }}x
      </button>

      <span class="status">{{ statusText }}</span>
    </div>

    <div class="stage">
      <TopoView
        ref="topoRef"
        v-model:selection="selectedIds"
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :parallel-gap="34"
        :flow-animation="flowAnimation"
        :edge-animations="edgeAnimations"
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
  gap: 6px;
  align-items: center;
  padding: 7px 10px;
  background: var(--tk-demo-bar-bg);
  border-bottom: 1px solid var(--tk-demo-border);
}
.sub-bar {
  padding: 6px 10px;
}
.grp-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--tk-demo-muted);
  margin-left: 4px;
}
.status {
  margin-left: auto;
  font-size: 12px;
  color: #38bdf8;
}
.demo-btn {
  padding: 3px 9px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.demo-btn.primary {
  background: #0284c7;
  border-color: #38bdf8;
  color: var(--tk-demo-accent-text);
}
.demo-btn.active {
  border-color: #38bdf8;
  color: #38bdf8;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
