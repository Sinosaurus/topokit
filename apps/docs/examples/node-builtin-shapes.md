# 内置节点形态画廊

对标 AntV X6 **节点 · 内置节点**，集中展示 TopoKit 开箱即用的多种内置几何与卡片形态：标准矩形（Rectangle）、圆角矩形（RoundRect）、胶囊标签（Pill）、圆形端点（Circle）、纯文本注释（Text）以及图文卡片（Image Card）。

<demo
  vue="NodeBuiltinShapesDemo.vue"
  title="内置节点与几何卡片画廊"
  description="点击画布中的不同形态节点查看对应的类型与样式参数，支持一键切换亮色/暗色主题对比渲染效果。"
/>

## 关键能力说明

- **多形态开箱即用**：基于 `nodeTemplates` 与原语组合（`rect`、`circle`、`text`、`image`），无需编写自定义 Canvas 绘制代码即可覆盖常见流程图与拓扑图元素。
- **统一交互体验**：所有内置形态均天然支持拖拽、框选、缩放、连接桩挂载与样式覆盖。
- **主题自适应**：切换画布 `theme`（`light` / `dark`）时，内置形态自动适配背景与文字对比度。
