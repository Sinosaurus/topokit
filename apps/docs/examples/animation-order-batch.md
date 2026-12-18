# 动画线序号 Label 与批量去除动画线

演示在动画连线上挂载**序号 Label**（支持圆形 `circle`、胶囊 `pill`、圆角矩形 `rounded` 三种形态及起点/居中/终点位置配置），以及在多步骤流转动画中开启 `showEdgeOrder: true` 自动编号；同时演示通过 `removeAnimatedEdges`、`clearAnimatedEdges` 批量去除或清空动画线，并监听 `@animations-removed` 事件。

<demo
  vue="AnimationOrderAndBatchDemo.vue"
  title="动画线序号 Label 与批量去除动画线"
  description="切换单边序号模式 / 流转自动编号模式，调整序号形状与沿线位置，并体验批量去除指定动画线与一键清空全部动画线。"
/>

## 核心用法

- **单边序号配置**：在 `:edge-animations` 或 `edge.attrs.animation` 中传入 `order: 1`（简写）或 `orderLabel: { text: '步骤 1', shape: 'pill', position: 'center', background: '#0284c7' }`。
- **流转步骤自动编号**：在 `:flow-animation` 中设置 `showEdgeOrder: true`，引擎自动为每一步骤的连线生成 1-based 步骤序号；可通过 `step.orderLabel` 或 `step.edgeOrderLabels` 对单条边进行覆盖。
- **批量去除与清空**：调用 `topoRef.value?.removeAnimatedEdges(['e1', 'e2'])` 批量去除指定连线动画，或调用 `topoRef.value?.clearAnimatedEdges()` 清空全图动画线；无头引擎侧可直接调用 `removeEdgeAnimationsFromEngine(engine, edgeIds?)`（单事务提交，支持 `Ctrl/Cmd + Z` 撤销）。
