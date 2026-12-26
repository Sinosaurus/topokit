<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { runDocumentLayout } from '@kaiyangjs/layout';
import { TopoView, type FlowAnimationState } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-dag-workflow',
  title: 'AI 智能体 DAG 流程编排',
  nodes: [
    {
      id: 'trigger',
      type: 'device-card',
      label: '用户输入触发器',
      groupId: null,
      attrs: { deviceType: 'cloud', ip: 'Webhook · Trigger', status: 'up', cpu: 15 },
    },
    {
      id: 'intent',
      type: 'device-card',
      label: '意图识别 LLM',
      groupId: null,
      attrs: { deviceType: 'router', ip: 'GPT / Gemini Router', status: 'up', cpu: 48 },
    },
    {
      id: 'rag',
      type: 'device-card',
      label: '知识库向量检索',
      groupId: null,
      attrs: { deviceType: 'database', ip: 'Top-K = 8 · RAG', status: 'up', cpu: 62 },
    },
    {
      id: 'tool',
      type: 'device-card',
      label: '运维 API 工具调用',
      groupId: null,
      attrs: { deviceType: 'server', ip: 'Tool Call · CMDB', status: 'degraded', cpu: 74, alarmCount: 1 },
    },
    {
      id: 'guard',
      type: 'device-card',
      label: '安全合规审查',
      groupId: null,
      attrs: { deviceType: 'firewall', ip: 'Policy Guardrail', status: 'up', cpu: 28 },
    },
    {
      id: 'synth',
      type: 'device-card',
      label: '结果汇总与输出',
      groupId: null,
      attrs: { deviceType: 'switch', ip: 'Stream Response', status: 'up', cpu: 36 },
    },
  ],
  edges: [
    {
      id: 'e-1',
      type: 'physical-link',
      source: 'trigger',
      target: 'intent',
      directed: true,
      label: 'Prompt',
      attrs: {},
    },
    { id: 'e-2', type: 'physical-link', source: 'intent', target: 'rag', directed: true, label: '知识查询', attrs: {} },
    {
      id: 'e-3',
      type: 'physical-link',
      source: 'intent',
      target: 'tool',
      directed: true,
      label: '工具调用',
      attrs: {},
    },
    { id: 'e-4', type: 'physical-link', source: 'rag', target: 'guard', directed: true, label: '上下文', attrs: {} },
    { id: 'e-5', type: 'physical-link', source: 'tool', target: 'guard', directed: true, label: '执行结果', attrs: {} },
    {
      id: 'e-6',
      type: 'physical-link',
      source: 'guard',
      target: 'synth',
      directed: true,
      label: '通过审核',
      attrs: {},
    },
  ],
  positions: {
    trigger: [110, 175],
    intent: [330, 175],
    rag: [560, 95],
    tool: [560, 255],
    guard: [790, 175],
    synth: [1010, 175],
  },
  edgeRoutes: {
    'e-2': { mode: 'orthogonal', cornerRadius: 8 },
    'e-3': { mode: 'orthogonal', cornerRadius: 8 },
    'e-4': { mode: 'orthogonal', cornerRadius: 8 },
    'e-5': { mode: 'orthogonal', cornerRadius: 8 },
  },
});

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const flowAnim = shallowRef<FlowAnimationState | null>(null);
const tip = ref('点击「模拟运行 DAG」观察多分支智能体工作流逐跳执行，支持自动排版与新增下游节点');
let timer = 0;

const STEPS = [
  { nodeIds: ['trigger', 'intent'], edgeIds: ['e-1'], label: '接收输入与意图路由' },
  { nodeIds: ['rag', 'tool'], edgeIds: ['e-2', 'e-3'], label: '并行执行 RAG 检索与工具调用' },
  { nodeIds: ['guard'], edgeIds: ['e-4', 'e-5'], label: '汇聚结果并进行安全审查' },
  { nodeIds: ['synth'], edgeIds: ['e-6'], label: '生成最终响应' },
];

function startWorkflowRun() {
  window.clearInterval(timer);
  let step = 0;
  flowAnim.value = { active: true, steps: STEPS, currentStep: 0, color: '#38bdf8', animated: true };
  tip.value = `运行中 [1/${STEPS.length}]：${STEPS[0]!.label}`;
  timer = window.setInterval(() => {
    step = (step + 1) % STEPS.length;
    flowAnim.value = { active: true, steps: STEPS, currentStep: step, color: '#38bdf8', animated: true };
    tip.value = `运行中 [${step + 1}/${STEPS.length}]：${STEPS[step]!.label}`;
  }, 1400);
}

function stopWorkflowRun() {
  window.clearInterval(timer);
  flowAnim.value = null;
  tip.value = '已停止 DAG 模拟运行';
}

function relayoutDagre() {
  const engine = engineRef.value;
  if (!engine) return;
  const res = runDocumentLayout(engine.getDocument(), { algorithm: 'dagre', direction: 'LR' });
  engine.execute('node.setPosition', {
    positions: Object.entries(res.positions).map(([id, value]) => ({ id, value })),
  });
  topoRef.value?.fitView();
  tip.value = '已执行 Dagre 左到右分层自动排版';
}

onBeforeUnmount(() => window.clearInterval(timer));
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <button class="demo-btn primary" @click="startWorkflowRun">模拟运行 DAG</button>
      <button class="demo-btn" :disabled="!flowAnim" @click="stopWorkflowRun">停止运行</button>
      <button class="demo-btn" @click="relayoutDagre">Dagre 自动排版</button>
      <button class="demo-btn" @click="topoRef?.fitView()">适应画布</button>
    </div>
    <div class="tip-bar">{{ tip }}</div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        ref="topoRef"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :flow-animation="flowAnim"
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
  gap: 6px;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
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
.demo-btn.primary {
  background: #0284c7;
  border-color: #38bdf8;
  color: var(--tk-demo-accent-text);
}
.demo-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.tip-bar {
  padding: 5px 12px;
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
