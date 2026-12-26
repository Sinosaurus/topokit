<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import { clonePlain, diffDocuments, type ElementId, type TopoDocument, type TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView, type FlowAnimationState } from '@kaiyangjs/vue';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';

const { topoTheme, topoLocale, localizeDoc } = useDemoTheme();

const doc = localizeDoc(createItNetDemoDocument());
const baselineSnapshot: TopoDocument = clonePlain(doc);

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const highlightedIds = shallowRef<ReadonlySet<ElementId> | undefined>(undefined);
const flowAnimation = ref<FlowAnimationState | null>(null);
const liveRunning = ref(false);
const diffSummary = ref('');

let telemetryTimer: number | null = null;

function pushTelemetryTick(engine: TopoEngineInstance) {
  const nodes: Record<ElementId, Record<string, unknown>> = {};
  for (const n of engine.getDocument().graph.nodes) {
    const cpu = Math.round(18 + Math.random() * 78);
    const status = cpu > 88 ? 'down' : cpu > 70 ? 'degraded' : 'up';
    nodes[n.id] = {
      status,
      alarmCount: status === 'down' ? 3 : status === 'degraded' ? 1 : 0,
      metrics: { cpu },
    };
  }
  engine.liveMetrics.patch({ nodes });
}

function toggleLiveTelemetry() {
  const engine = engineRef.value;
  if (!engine) return;

  if (liveRunning.value) {
    if (telemetryTimer !== null) window.clearInterval(telemetryTimer);
    telemetryTimer = null;
    engine.liveMetrics.clearAll();
    liveRunning.value = false;
    return;
  }

  liveRunning.value = true;
  pushTelemetryTick(engine);
  telemetryTimer = window.setInterval(() => pushTelemetryTick(engine), 500);
}

function toggleFlowAnimation() {
  if (flowAnimation.value) {
    flowAnimation.value = null;
    return;
  }
  flowAnimation.value = {
    active: true,
    currentStep: 0,
    animated: true,
    color: '#38bdf8',
    steps: [
      { label: '边界接入', nodeIds: ['rt-wan-01', 'fw-dmz-01'], edgeIds: ['e-wan-fw1'] },
      { label: '核心交换', nodeIds: ['fw-dmz-01', 'sw-core-01'], edgeIds: ['e-fw1-sw1'] },
      { label: '业务落库', nodeIds: ['sw-core-01', 'srv-k8s-01', 'srv-db-01'], edgeIds: ['e-sw1-srv1', 'e-srv1-db'] },
    ],
  };
}

function nextFlowStep() {
  if (!flowAnimation.value) return;
  const total = flowAnimation.value.steps.length;
  flowAnimation.value = {
    ...flowAnimation.value,
    currentStep: (flowAnimation.value.currentStep + 1) % total,
  };
}

function simulateAttrChange() {
  const engine = engineRef.value;
  if (!engine) return;
  engine.transaction('simulate-alert', (apply) => {
    apply({
      op: 'node.update',
      id: 'sw-core-01',
      patch: {
        attrs: {
          ...engine.state.getNode('sw-core-01')?.attrs,
          status: 'degraded',
          alarmCount: 2,
        },
      },
    });
  });
  runDiffAgainstBaseline();
}

function runDiffAgainstBaseline() {
  const engine = engineRef.value;
  if (!engine) return;
  const diff = diffDocuments(baselineSnapshot, engine.getDocument(), {
    includeGeometry: false,
  });
  const changed = new Set<ElementId>();
  for (const e of diff.nodes) {
    if (e.status !== 'unchanged') changed.add(e.id);
  }
  for (const e of diff.edges) {
    if (e.status !== 'unchanged') changed.add(e.id);
  }
  for (const e of diff.groups) {
    if (e.status !== 'unchanged') changed.add(e.id);
  }
  highlightedIds.value = changed.size > 0 ? changed : undefined;
  if (changed.size === 0) {
    diffSummary.value = '与基线无差异（可点击“模拟节点变更”再对比）';
  } else {
    diffSummary.value = `新增 ${diff.summary.addedNodes} / 变更 ${diff.summary.modifiedNodes} / 删除 ${diff.summary.removedNodes}`;
  }
}

onBeforeUnmount(() => {
  if (telemetryTimer !== null) window.clearInterval(telemetryTimer);
});
</script>

<template>
  <div class="ops-demo">
    <div class="bar">
      <button class="demo-btn" :class="{ active: liveRunning }" @click="toggleLiveTelemetry">
        {{ liveRunning ? '停止 2Hz 实时遥测' : '启动 2Hz 实时遥测' }}
      </button>
      <button class="demo-btn" :class="{ active: Boolean(flowAnimation) }" @click="toggleFlowAnimation">
        {{ flowAnimation ? '关闭流转动画' : '播放链路流转' }}
      </button>
      <button v-if="flowAnimation" class="demo-btn" @click="nextFlowStep">
        下一阶段 ({{ flowAnimation.steps[flowAnimation.currentStep]?.label }})
      </button>
      <button class="demo-btn" @click="simulateAttrChange">模拟节点变更</button>
      <button class="demo-btn" @click="runDiffAgainstBaseline">与初始基线 Diff</button>
      <span v-if="diffSummary" class="summary">{{ diffSummary }}</span>
    </div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :highlighted-ids="highlightedIds"
        :flow-animation="flowAnimation"
        @ready="(e) => (engineRef = e)"
      />
    </div>
  </div>
</template>

<style scoped>
.ops-demo {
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
  gap: 6px;
  align-items: center;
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
.demo-btn.active {
  border-color: #38bdf8;
  background: #0284c7;
  color: var(--tk-demo-accent-text);
}
.summary {
  font-size: 12px;
  color: #38bdf8;
  margin-left: auto;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
