<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import type { ElementId } from '@kaiyangjs/core';
import {
  TopoView,
  type EdgeAnimationDirection,
  type EdgeAnimationEffect,
  type FlowAnimationState,
  type NodeAnimationConfig,
  type NodeAnimationEffect,
} from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-animation-basics',
  title: '边流动动画、节点动效与平滑视口漫游',
  nodes: [
    {
      id: 'n1',
      type: 'device-card',
      label: '接入网关',
      groupId: null,
      attrs: { deviceType: 'cloud', ip: '10.0.0.1', status: 'up', cpu: 25 },
    },
    {
      id: 'n2',
      type: 'device-card',
      label: '负载均衡器',
      groupId: null,
      attrs: { deviceType: 'router', ip: '10.0.1.10', status: 'up', cpu: 46 },
    },
    {
      id: 'n3',
      type: 'device-card',
      label: '业务微服务集群',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.0.2.21', status: 'up', cpu: 64 },
    },
    {
      id: 'n4',
      type: 'device-card',
      label: '分布式缓存与库',
      groupId: null,
      attrs: { deviceType: 'database', ip: '10.0.3.30', status: 'up', cpu: 52 },
    },
  ],
  edges: [
    { id: 'e1', type: 'physical-link', source: 'n1', target: 'n2', directed: true, label: '入站流量', attrs: {} },
    { id: 'e2', type: 'physical-link', source: 'n2', target: 'n3', directed: true, label: '路由转发', attrs: {} },
    { id: 'e3', type: 'physical-link', source: 'n3', target: 'n4', directed: true, label: '读写持久化', attrs: {} },
  ],
  positions: { n1: [110, 175], n2: [350, 175], n3: [590, 175], n4: [830, 175] },
});

const STEPS = [
  { nodeIds: ['n1', 'n2'], edgeIds: ['e1'], label: '阶段 1：接入网关 -> 负载均衡' },
  { nodeIds: ['n2', 'n3'], edgeIds: ['e2'], label: '阶段 2：负载均衡 -> 微服务集群' },
  { nodeIds: ['n3', 'n4'], edgeIds: ['e3'], label: '阶段 3：微服务集群 -> 数据层' },
];

const EDGE_EFFECTS: Array<{ id: EdgeAnimationEffect; label: string }> = [
  { id: 'grow', label: '逐步流向节点' },
  { id: 'arrow-flow', label: '箭头流' },
  { id: 'dash-dot', label: '虚线+光点' },
  { id: 'dash', label: '蚂蚁虚线' },
  { id: 'dot', label: '多粒子' },
  { id: 'comet', label: '彗星拖尾' },
  { id: 'pulse', label: '链路脉冲' },
];

const DIRECTIONS: Array<{ id: EdgeAnimationDirection; label: string }> = [
  { id: 'forward', label: '正向' },
  { id: 'reverse', label: '反向' },
  { id: 'bidirectional', label: '双向对流' },
  { id: 'ping-pong', label: '往返回流' },
];

const NODE_EFFECTS: Array<{ id: NodeAnimationEffect; label: string }> = [
  { id: 'pulse', label: '脉冲光晕' },
  { id: 'ripple', label: '水波纹扩散' },
  { id: 'breathe', label: '呼吸缩放' },
  { id: 'shake', label: '告警抖动' },
  { id: 'rotate-ring', label: '旋转扫描环' },
];

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const currentStep = ref(-1); // -1 表示全链路同时流转
const playing = ref(true);
const stepAutoPlay = ref(false);
const color = ref('#38bdf8');
const edgeEffect = ref<EdgeAnimationEffect>('grow');
const direction = ref<EdgeAnimationDirection>('forward');
const speed = ref(1);
const packetCount = ref(2);
const nodeEffect = ref<NodeAnimationEffect>('ripple');
const alertDemoOn = ref(false);

const flowAnim = computed<FlowAnimationState>(() => ({
  active: true,
  steps: STEPS,
  currentStep: currentStep.value,
  color: color.value,
  animated: playing.value,
  effect: edgeEffect.value,
  direction: direction.value,
  speed: speed.value,
  packetCount: packetCount.value,
  nodeEffect: nodeEffect.value,
}));

const nodeAnimations = computed<Record<ElementId, NodeAnimationConfig> | null>(() => {
  if (!alertDemoOn.value) return null;
  return {
    n3: { effect: 'shake', color: '#f43f5e', speed: 1.2, intensity: 1.1 },
    n4: { effect: 'ripple', color: '#f59e0b', speed: 1.1, intensity: 1.2 },
  };
});

const statusLabel = computed(() =>
  currentStep.value < 0 ? '全链路并发流转' : (STEPS[currentStep.value]?.label ?? '')
);

const timer = window.setInterval(() => {
  if (!playing.value || !stepAutoPlay.value) return;
  currentStep.value = currentStep.value < 0 ? 0 : (currentStep.value + 1) % STEPS.length;
}, 1600);

function toggleStepMode() {
  stepAutoPlay.value = !stepAutoPlay.value;
  if (stepAutoPlay.value && currentStep.value < 0) currentStep.value = 0;
  if (!stepAutoPlay.value) currentStep.value = -1;
}

function stepBy(delta: number) {
  stepAutoPlay.value = false;
  if (currentStep.value < 0) {
    currentStep.value = 0;
  } else {
    currentStep.value = (currentStep.value + delta + STEPS.length) % STEPS.length;
  }
}

function smoothFocus(nodeId: ElementId) {
  topoRef.value?.focusNode(nodeId, 1.22, { animate: true, durationMs: 420, easing: 'ease-in-out' });
}

function smoothFitView() {
  topoRef.value?.fitView({ animate: true, durationMs: 420, easing: 'ease-out' });
}

function previewLowLod() {
  topoRef.value?.zoomToCenter(0.32, { animate: true, durationMs: 380, easing: 'ease-out' });
}

onBeforeUnmount(() => window.clearInterval(timer));
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <button class="demo-btn primary" @click="playing = !playing">{{ playing ? '暂停动画' : '播放动画' }}</button>
      <button class="demo-btn" :class="{ active: stepAutoPlay }" @click="toggleStepMode">
        {{ stepAutoPlay ? '切回全链路' : '逐跳步进' }}
      </button>
      <button class="demo-btn" @click="stepBy(-1)">上一步</button>
      <button class="demo-btn" @click="stepBy(1)">下一步</button>

      <span class="grp-label">边特效</span>
      <button
        v-for="item in EDGE_EFFECTS"
        :key="item.id"
        class="demo-btn"
        :class="{ active: edgeEffect === item.id }"
        @click="edgeEffect = item.id"
      >
        {{ item.label }}
      </button>

      <span class="grp-label">方向</span>
      <button
        v-for="d in DIRECTIONS"
        :key="d.id"
        class="demo-btn"
        :class="{ active: direction === d.id }"
        @click="direction = d.id"
      >
        {{ d.label }}
      </button>
    </div>

    <div class="bar sub-bar">
      <span class="grp-label">节点动效</span>
      <button
        v-for="ne in NODE_EFFECTS"
        :key="ne.id"
        class="demo-btn"
        :class="{ active: nodeEffect === ne.id }"
        @click="nodeEffect = ne.id"
      >
        {{ ne.label }}
      </button>

      <span class="grp-label">速度</span>
      <button
        v-for="sp in [0.5, 1, 2]"
        :key="sp"
        class="demo-btn"
        :class="{ active: speed === sp }"
        @click="speed = sp"
      >
        {{ sp }}x
      </button>

      <span class="grp-label">粒子</span>
      <button
        v-for="pc in [1, 2, 3]"
        :key="pc"
        class="demo-btn"
        :class="{ active: packetCount === pc }"
        @click="packetCount = pc"
      >
        {{ pc }}
      </button>

      <button class="demo-btn" :class="{ danger: alertDemoOn }" @click="alertDemoOn = !alertDemoOn">
        {{ alertDemoOn ? '关闭独立节点告警' : '独立节点告警' }}
      </button>
    </div>

    <div class="bar sub-bar">
      <span class="grp-label">配色</span>
      <button class="demo-btn" :class="{ active: color === '#38bdf8' }" @click="color = '#38bdf8'">赛博青</button>
      <button class="demo-btn" :class="{ active: color === '#22c55e' }" @click="color = '#22c55e'">翡翠绿</button>
      <button class="demo-btn" :class="{ active: color === '#f43f5e' }" @click="color = '#f43f5e'">告警红</button>

      <span class="grp-label">平滑镜头漫游</span>
      <button class="demo-btn" @click="smoothFocus('n1')">聚焦网关</button>
      <button class="demo-btn" @click="smoothFocus('n3')">聚焦微服务</button>
      <button class="demo-btn" @click="smoothFocus('n4')">聚焦数据层</button>
      <button class="demo-btn" @click="previewLowLod">低 LOD 预览 (0.32x)</button>
      <button class="demo-btn" @click="smoothFitView">平滑全览</button>
      <span class="status">{{ statusLabel }}</span>
    </div>

    <div class="stage">
      <TopoView
        ref="topoRef"
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :flow-animation="flowAnim"
        :node-animations="nodeAnimations"
        v-model:selection="selectedIds"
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
.demo-btn.danger {
  background: rgba(244, 63, 94, 0.16);
  border-color: #f43f5e;
  color: #f43f5e;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
