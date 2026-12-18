# 节点 SVG 图标与动态着色

演示节点图标原生支持 **SVG 格式**（内联 `<svg>` 源码、`data:image/svg+xml` Data URI 与 `.svg` 资源路径），并在运行时通过修改 `node.attrs.iconColor`（或 `iconTint` / 样式 `iconTint`）实时动态切换 SVG 图标颜色，适用于设备状态告警、链路健康度与主题自适应场景。

<demo
  vue="NodeSvgIconColorDemo.vue"
  title="节点 SVG 图标与动态着色"
  description="点击画布中任意节点后选择色板或自定义取色器，实时重着色内联 currentColor SVG、固定 fill SVG 以及 data:image/svg+xml 图标。"
/>

## 关键能力说明

- **多形态 SVG 图标直出**：支持内联 `<svg ...>`、UTF-8/Base64 `data:image/svg+xml` 以及 `.svg` 路径，无需预先在领域包中手动注册。
- **智能重着色**：内联 SVG 与 Data URI 在内存中直接替换非 `none` / `transparent` / `url(...)` 的 `fill`、`stroke` 与根 `color` 属性，缩放保持矢量清晰度；外部 `.svg` 资源通过离屏 Canvas `source-in` 合成着色并自动缓存。
- **响应式与可撤销**：通过 `engine.transaction` 更新 `node.attrs.iconColor` 即可立即生效并支持 `Ctrl/Cmd + Z` 撤销。
