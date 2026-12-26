<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import type { ElementId } from '@kaiyangjs/core';
import {
  TopoView,
  type EdgeAnimationConfig,
  type EdgeAnimationOrderLabelConfig,
  type FlowAnimationState,
} from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';
import { useDemoTheme } from './_theme-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-animation-order-batch',
  title: '动画线序号 Label 与批量去除动画线',
  nodes: [
    {
      id: 'n1',
      type: 'device-card',
      label: '接入网关',
      groupId: null,
      attrs: { deviceType: 'router', ip: '10.10.0.1', status: 'up', cpu: 26 },
    },
    {
      id: 'n2',
      type: 'device-card',
      label: '安全防火墙',
      groupId: null,
      attrs: { deviceType: 'firewall', ip: '10.10.0.2', status: 'up', cpu: 38 },
    },
    {
      id: 'n3',
      type: 'device-card',
      label: '核心交换机',
      groupId: null,
      attrs: { deviceType: 'switch', ip: '10.10.1.1', status: 'up', cpu: 44 },
    },
    {
      id: 'n4',
      type: 'device-card',
      label: '主业务集群',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.10.2.11', status: 'up', cpu: 58 },
    },
    {
      id: 'n5',
      type: 'device-card',
      label: '灾备集群',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.10.2.12', status: 'up', cpu: 31 },
    },
    {
      id: 'n6',
      type: 'device-card',
      label: '分布式数据库',
      groupId: null,
      attrs: { deviceType: 'database', ip: '10.10.3.20', status: 'up', cpu: 64 },
    },
  ],
  edges: [
    { id: 'e1', type: 'physical-link', source: 'n1', target: 'n2', directed: true, label: '接入', attrs: {} },
    { id: 'e2', type: 'physical-link', source: 'n2', target: 'n3', directed: true, label: '检测', attrs: {} },
    { id: 'e3', type: 'physical-link', source: 'n3', target: 'n4', directed: true, label: '主路', attrs: {} },
    { id: 'e4', type: 'physical-link', source: 'n3', target: 'n5', directed: true, label: '备路', attrs: {} },
    { id: 'e5', type: 'physical-link', source: 'n4', target: 'n6', directed: true, label: '落库', attrs: {} },
  ],
  positions: {
    n1: [90, 185],
    n2: [280, 185],
    n3: [480, 185],
    n4: [690, 105],
    n5: [690, 275],
    n6: [900, 185],
  },
});

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const mode = ref<'edge' | 'flow'>('edge');
const shape = ref<'circle' | 'pill' | 'rounded'>('circle');
const position = ref<'start' | 'center' | 'end'>('center');
const activeCount = ref(5);
const log = ref('动画线已显示序号 Label，可切换序号样式/位置，或批量去除 / 清空动画线。');

function buildInitialEdgeAnimations(): Record<ElementId, EdgeAnimationConfig> {
  const s = shape.value;
  const pos = position.value;
  const makeLabel = (text: string, background: string): EdgeAnimationOrderLabelConfig => ({
    text,
    shape: s,
    position: pos,
    background,
    color: '#ffffff',
  });
  return {
    e1: { effect: 'comet', color: '#38bdf8', orderLabel: makeLabel(s === 'circle' ? '1' : '步骤 1', '#0284c7') },
    e2: { effect: 'comet', color: '#38bdf8', orderLabel: makeLabel(s === 'circle' ? '2' : '步骤 2', '#0284c7') },
    e3: { effect: 'dash-dot', color: '#10b981', orderLabel: makeLabel(s === 'circle' ? '3' : '主路 3', '#059669') },
    e4: { effect: 'dash-dot', color: '#f59e0b', orderLabel: makeLabel(s === 'circle' ? '4' : '备路 4', '#d97706') },
    e5: { effect: 'comet', color: '#a855f7', orderLabel: makeLabel(s === 'circle' ? '5' : '落库 5', '#7c3aed') },
  };
}

const edgeAnimations = shallowRef<Readonly<Record<ElementId, EdgeAnimationConfig>>>(buildInitialEdgeAnimations());

const flowAnimation = shallowRef<FlowAnimationState | null>(null);

const effectiveEdgeAnimations = computed(() => (mode.value === 'edge' ? edgeAnimations.value : null));
const effectiveFlowAnimation = computed(() => (mode.value === 'flow' ? flowAnimation.value : null));

function refreshCount() {
  activeCount.value = topoRef.value?.getAnimatedEdgeIds().length ?? 0;
}

function applyStyleChange() {
  if (mode.value === 'edge') {
    const currentKeys = new Set(Object.keys(edgeAnimations.value));
    const full = buildInitialEdgeAnimations();
    const next: Record<ElementId, EdgeAnimationConfig> = {};
    for (const [k, v] of Object.entries(full)) {
      if (currentKeys.has(k)) next[k] = v;
    }
    edgeAnimations.value = next;
  }
}

function switchMode(nextMode: 'edge' | 'flow') {
  mode.value = nextMode;
  if (nextMode === 'edge') {
    flowAnimation.value = null;
    edgeAnimations.value = buildInitialEdgeAnimations();
    activeCount.value = Object.keys(edgeAnimations.value).length;
    log.value = '已切换至单边动画模式（edgeAnimations + orderLabel）';
  } else {
    flowAnimation.value = {
      active: true,
      currentStep: -1,
      showEdgeOrder: true,
      effect: 'comet',
      color: '#38bdf8',
      steps: [
        { nodeIds: ['n1', 'n2'], edgeIds: ['e1'] },
        { nodeIds: ['n2', 'n3'], edgeIds: ['e2'], orderLabel: '②' },
        {
          nodeIds: ['n3', 'n4', 'n5'],
          edgeIds: ['e3', 'e4'],
          edgeOrderLabels: {
            e3: { text: '主路', shape: 'pill', background: '#10b981' },
            e4: { text: '备路', shape: 'pill', background: '#f59e0b' },
          },
        },
        { nodeIds: ['n4', 'n6'], edgeIds: ['e5'] },
      ],
    };
    activeCount.value = 5;
    log.value = '已切换至流转动画模式（flowAnimation.showEdgeOrder = true，自动编号 + 自定义覆盖）';
  }
}

function setShape(next: 'circle' | 'pill' | 'rounded') {
  shape.value = next;
  applyStyleChange();
  log.value = `序号标签形状已切换为：${next}`;
}

function setPosition(next: 'start' | 'center' | 'end') {
  position.value = next;
  applyStyleChange();
  log.value = `序号标签位置已切换为：${next}`;
}

function removeBatchSubset() {
  const removed = topoRef.value?.removeAnimatedEdges(['e1', 'e2', 'e4']) ?? [];
  refreshCount();
  log.value =
    removed.length > 0
      ? `[removeAnimatedEdges] 已批量去除 ${removed.length} 条动画线：${removed.join(', ')}`
      : '目标连线（e1, e2, e4）当前已无动画';
}

function clearAll() {
  const removed = topoRef.value?.clearAnimatedEdges() ?? [];
  refreshCount();
  log.value =
    removed.length > 0
      ? `[clearAnimatedEdges] 已清空全部 ${removed.length} 条动画线：${removed.join(', ')}`
      : '画布当前没有动画连线';
}

function restoreAll() {
  switchMode(mode.value);
  log.value = '已恢复全部 5 条带序号标签的动画连线';
}

function onAnimationsRemoved(payload: { edgeIds: readonly ElementId[] }) {
  refreshCount();
  log.value = `[@animations-removed] 触发事件，移除边：${payload.edgeIds.join(', ')}（剩余 ${activeCount.value} 条动画线）`;
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <button class="demo-btn" :class="{ active: mode === 'edge' }" @click="switchMode('edge')">单边序号模式</button>
      <button class="demo-btn" :class="{ active: mode === 'flow' }" @click="switchMode('flow')">
        流转自动编号 (showEdgeOrder)
      </button>
      <span class="sep" />
      <template v-if="mode === 'edge'">
        <button class="demo-btn" :class="{ active: shape === 'circle' }" @click="setShape('circle')">圆形</button>
        <button class="demo-btn" :class="{ active: shape === 'pill' }" @click="setShape('pill')">胶囊</button>
        <button class="demo-btn" :class="{ active: shape === 'rounded' }" @click="setShape('rounded')">圆角矩形</button>
        <span class="sep" />
        <button class="demo-btn" :class="{ active: position === 'start' }" @click="setPosition('start')">起点</button>
        <button class="demo-btn" :class="{ active: position === 'center' }" @click="setPosition('center')">居中</button>
        <button class="demo-btn" :class="{ active: position === 'end' }" @click="setPosition('end')">终点</button>
        <span class="sep" />
      </template>
      <button class="demo-btn warn" @click="removeBatchSubset">批量去除 e1/e2/e4</button>
      <button class="demo-btn danger" @click="clearAll">一键清空全部动画 ({{ activeCount }})</button>
      <button class="demo-btn ghost" @click="restoreAll">恢复全部动画</button>
    </div>

    <div class="tip-bar">{{ log }}</div>

    <div class="stage">
      <TopoView
        ref="topoRef"
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :edge-animations="effectiveEdgeAnimations"
        :flow-animation="effectiveFlowAnimation"
        @ready="refreshCount"
        @update:edge-animations="
          (next) => {
            edgeAnimations = next;
            refreshCount();
          }
        "
        @update:flow-animation="
          (next) => {
            flowAnimation = next;
            refreshCount();
          }
        "
        @animations-removed="onAnimationsRemoved"
      />
    </div>
  </div>
</template>

<style scoped>
.demo-box {
  display: flex;
  flex-direction: column;
  height: 470px;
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
.sep {
  width: 1px;
  height: 16px;
  background: var(--tk-demo-border);
  margin: 0 2px;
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
.demo-btn:hover {
  border-color: #38bdf8;
}
.demo-btn.active {
  background: #0284c7;
  border-color: #38bdf8;
  color: var(--tk-demo-accent-text);
}
.demo-btn.warn {
  border-color: #f59e0b;
  color: #f59e0b;
}
.demo-btn.danger {
  border-color: #ef4444;
  color: #ef4444;
}
.demo-btn.ghost {
  border-style: dashed;
  color: var(--tk-demo-muted);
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
