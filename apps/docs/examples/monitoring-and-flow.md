# 05. 实时告警遥测、链路流转与 Diff 对比

**适用场景**：运维大屏需要以 2Hz 频率实时刷新设备 CPU / 告警状态而不污染撤销栈；同时支持播放请求/攻击链路的逐跳流转动画，以及对比“发布前基线 vs 当前拓扑”的结构差异并高亮变更节点。

## 核心知识点

- `engine.liveMetrics.batchUpdate(...)` / `clearAll()`：零历史旁路遥测通道。
- `flowAnimation` Prop：驱动多阶段流转动画与节点步骤序号徽章。
- `diffDocuments(baseline, current)`：结构化拓扑 Diff，直接生成 `highlightedIds` 高亮集合。

## 完整代码

```vue
<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import {
  clonePlain,
  diffDocuments,
  type ElementId,
  type TopoDocument,
  type TopoEngineInstance,
} from '@topo/core';
import { TopoView, type FlowAnimationState } from '@topo/vue';
import { createItNetDemoDocument, itNetPack } from '@topo/preset-itnet';

const doc = createItNetDemoDocument();
const baselineSnapshot: TopoDocument = clonePlain(doc);

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const highlightedIds = shallowRef<ReadonlySet<ElementId> | undefined>(undefined);
const flowAnimation = ref<FlowAnimationState | null>(null);
const liveRunning = ref(false);
const diffSummary = ref('');

let telemetryTimer: number | null = null;

// 1. 开启/停止 2Hz 实时遥测（完全绕过历史撤销栈）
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
  telemetryTimer = window.setInterval(() => {
    const patches = engine.getDocument().graph.nodes.map(n => {
      const cpu = Math.round(18 + Math.random() * 78);
      const status = cpu > 88 ? 'down' : cpu > 70 ? 'degraded' : 'up';
      return {
        elementId: n.id,
        patch: {
          status,
          alarmCount: status === 'down' ? 3 : status === 'degraded' ? 1 : 0,
          metrics: { cpu },
        },
      };
    });
    engine.liveMetrics.batchUpdate(patches);
  }, 500);
}

// 2. 启动/切换多阶段链路流转动画
function toggleFlowAnimation() {
  if (flowAnimation.value) {
    flowAnimation.value = null;
    return;
  }
  flowAnimation.value = {
    active: true,
    currentStepIndex: 1,
    speed: 1.25,
    color: '#38bdf8',
    steps: [
      { id: 's1', label: '边界接入', nodeIds: ['rt-wan-01', 'fw-dmz-01'], edgeIds: ['e-wan-fw1'] },
      { id: 's2', label: '核心交换', nodeIds: ['fw-dmz-01', 'sw-core-01'], edgeIds: ['e-fw1-sw1'] },
      { id: 's3', label: '业务落库', nodeIds: ['sw-core-01', 'srv-k8s-01', 'srv-db-01'], edgeIds: ['e-sw1-srv1', 'e-srv1-db'] },
    ],
  };
}

function nextFlowStep() {
  if (!flowAnimation.value) return;
  const total = flowAnimation.value.steps.length;
  flowAnimation.value = {
    ...flowAnimation.value,
    currentStepIndex: (flowAnimation.value.currentStepIndex + 1) % total,
  };
}

// 3. 对比当前拓扑与初始基线，高亮新增/变更元素
function runDiffAgainstBaseline() {
  const engine = engineRef.value;
  if (!engine) return;
  const diff = diffDocuments(baselineSnapshot, engine.getDocument(), {
    compareAttrs: true,
    comparePositions: false,
  });
  const changed = new Set<ElementId>(
    diff.entries.filter(e => e.status !== 'unchanged').map(e => e.id)
  );
  highlightedIds.value = changed.size > 0 ? changed : undefined;
  diffSummary.value = `新增节点 ${diff.summary.addedNodes} / 变更节点 ${diff.summary.modifiedNodes} / 删除节点 ${diff.summary.removedNodes}`;
}

onBeforeUnmount(() => {
  if (telemetryTimer !== null) window.clearInterval(telemetryTimer);
});
</script>

<template>
  <div class="ops-demo">
    <div class="bar">
      <button @click="toggleLiveTelemetry">
        {{ liveRunning ? '停止 2Hz 实时遥测' : '启动 2Hz 实时遥测' }}
      </button>
      <button @click="toggleFlowAnimation">
        {{ flowAnimation ? '关闭流转动画' : '播放链路流转' }}
      </button>
      <button v-if="flowAnimation" @click="nextFlowStep">下一阶段</button>
      <button @click="runDiffAgainstBaseline">与初始基线 Diff</button>
      <span v-if="diffSummary" class="summary">{{ diffSummary }}</span>
    </div>

    <div class="stage">
      <TopoView
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :highlighted-ids="highlightedIds"
        :flow-animation="flowAnimation"
        @ready="e => (engineRef = e)"
      />
    </div>
  </div>
</template>

<style scoped>
.ops-demo { display: flex; flex-direction: column; height: 580px; }
.bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 8px; }
.summary { font-size: 12px; color: #38bdf8; }
.stage { flex: 1; min-height: 0; }
</style>
```
