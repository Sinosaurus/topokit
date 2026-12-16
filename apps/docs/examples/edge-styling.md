# 边样式与全局线宽

对标 AntV X6 **边 · 样式**，展示默认实线、粗红告警连线、虚线与点划线等多种线型配置，并演示如何通过 `edgeWidthScale` 全局调节所有连线粗细，以及在密集连线场景下开启 `focusMode` 降低视觉干扰。

<demo
  vue="EdgeStylingDemo.vue"
  title="连线样式、全局线宽与焦点模式"
  description="拖动滑块实时调整全局线宽倍率（edgeWidthScale），或切换焦点模式（focusMode）点击节点查看关联连线高亮效果。"
/>

## 关键能力说明

- **丰富的线型样式**：每条边支持独立配置 `stroke`、`strokeWidth`、`strokeDasharray` 与 `opacity`，满足主干链路、备份链路与告警链路分层表达。
- **全局线宽缩放**：通过 `engineOptions.edgeWidthScale`（如 `0.5` ~ `2.0`）一键统一缩放全图连线粗细，无需逐条修改文档数据。
- **高密连线降噪**：配合 `focusMode` 焦点模式，在连线密集的拓扑图中仅高亮选中节点的相关边，显著提升可读性。
