# 实时遥测、流转动画与拓扑 Diff

在网络运维和微服务可观测场景中，拓扑图不仅要展示静态结构，还要高频刷新 CPU / 丢包率 / 告警状态、演示请求链路流转，并对比变更前后的拓扑差异。

## 零历史高频遥测（`LiveMetricsChannel`）

如果你每秒通过 `engine.execute('node.updateAttrs', ...)` 更新几十台设备的 CPU 与告警数，会导致两个严重后果：撤销栈被监控数据塞满，且文档版本 `revision` 暴涨。

TopoKit 专门提供了旁路遥测通道 **`engine.liveMetrics`**，与文档事务与撤销栈完全隔离：

```ts
// 定时（如 2Hz）推送实时监控指标，不进入历史栈、不污染 TopoDocument
const timer = window.setInterval(() => {
  engine.liveMetrics.patch({
    nodes: {
      'srv-k8s-01': {
        status: Math.random() > 0.85 ? 'degraded' : 'up',
        alarmCount: Math.random() > 0.85 ? 2 : 0,
        metrics: { cpu: Math.round(30 + Math.random() * 65) },
      },
      'srv-k8s-02': {
        status: 'down',
        alarmCount: 4,
        metrics: { cpu: 96 },
      },
    },
  });
}, 500);

// 停止监控时清空临时遥测覆盖，立刻恢复文档原始属性
engine.liveMetrics.clearAll();
```

渲染层在绘制节点卡片、进度条、告警角标与数据编码边框色时，会自动合并 `liveMetrics` 的最新快照并触发按需重绘。

## 链路流转动画（`flowAnimation`）

`<TopoView>` 原生支持通过 `:flow-animation` 属性驱动多阶段流转动画（例如告警根因传播、数据包经过防火墙 → 核心交换 → 应用服务器的逐跳追踪）：

```ts
import { ref } from 'vue';
import type { FlowAnimationState } from '@nova-cbb/topo-vue';

const flowState = ref<FlowAnimationState | null>({
  active: true,
  currentStep: 1,
  animated: true,
  color: '#38bdf8',
  steps: [
    {
      label: '外网入口接入',
      nodeIds: ['rt-wan-01', 'fw-dmz-01'],
      edgeIds: ['e-wan-fw1'],
    },
    {
      label: '核心矩阵转发',
      nodeIds: ['fw-dmz-01', 'sw-core-01'],
      edgeIds: ['e-fw1-sw1'],
    },
    {
      label: '容器节点访问数据库',
      nodeIds: ['sw-core-01', 'srv-k8s-01', 'srv-db-01'],
      edgeIds: ['e-sw1-srv1', 'e-srv1-db'],
    },
  ],
});
```

开启后画布会自动绘制：

- 沿路径方向移动的流动虚线光点；
- 每个参与节点左上角的步骤序号徽章（区分进行中、已完成、待执行）；
- 可配合 `highlightedIds` / `dimmedIds` 将无关背景节点柔和压暗。

## 拓扑版本 Diff（`diffDocuments`）

发布变更前后、或定时巡检发现网络拓扑漂移时，可以直接使用 `@nova-cbb/topo-core` 内置的结构化 Diff 能力：

```ts
import { diffDocuments, createTopologyDiffPlugin } from '@nova-cbb/topo-core';

const result = diffDocuments(baselineDoc, currentDoc, {
  includeGeometry: false,
});

console.log('变更摘要:', result.summary);
// { addedNodes, removedNodes, modifiedNodes, addedEdges, removedEdges, ... }

// 将新增与修改的节点/连线/分组高亮显示在当前画布上
const changedIds = new Set([
  ...result.nodes.filter((item) => item.status !== 'unchanged').map((item) => item.id),
  ...result.edges.filter((item) => item.status !== 'unchanged').map((item) => item.id),
  ...result.groups.filter((item) => item.status !== 'unchanged').map((item) => item.id),
]);
```

也可以将 `createTopologyDiffPlugin()` 注册到 `engineOptions.plugins`，通过插件命令 `diff.compare` 在工具栏或右键菜单中按需触发。

完整实战见 [示例：实时告警遥测、链路流转与 Diff 对比](/examples/monitoring-and-flow)。
