# 02. 自定义设备卡片、图标与多线型路由

**适用场景**：业务需要展示定制的卡片布局（矢量图标 + 标题 + 副标题 IP + CPU 进度条 + 告警角标），同时在同一张画布上演示并切换 **自动平行曲线**、**直线**、**90° 正交曼哈顿折线** 与 **手工拐点折线**。

## 在线交互演示

<demo vue="CustomNodeEdgeDemo.vue" title="自定义设备卡片与 4 种连线路由" description="点击按钮一键切换全图连线模式或贴边/中心锚点；双击任意连线可插入拐点，选中 90° 正交边可拖动菱形滑块平移走线通道。" />

## 核心知识点

- **自定义 Domain Pack**：通过 `nodeTemplates` 与 `edgeTemplates` 声明式组合 `rect` / `icon` / `text` / `bar` / `badge` 图元。
- **动态矢量图标**：通过微内核插件 `ctx.icons.register()` 注入 24×24 SVG Path，自动跟随主题着色。
- **4 种连线路由模式**：通过 `route.set`（或 `engine.execute('edge.setRoute', ...)`）在 `auto-curve`、`straight`、`orthogonal`、`manual-bends` 之间切换，完整支持 `Ctrl+Z` 撤销。
