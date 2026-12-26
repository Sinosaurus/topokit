# `@kaiyangjs/plugin-tactical-plot`

[English](./README.md) | 简体中文

面向 Kaiyang 微内核的零 DOM 交互式战术标绘与矢量态势标注插件包。通过 `PluginHost.canvasTools` 标准 SPI 零侵入挂载至画布渲染、指针交互、按时序交错撤销/重做及 SVG/PNG 导出管线。

## 核心能力

- **8 类矢量态势图元**：突击弯曲箭头（`attack-arrow`）、直线箭头（`arrow`）、椭圆防区（`ellipse`）、防线矩形（`rect`）、飘扬战旗（`flag`）、战术点标（`marker`：靶心/盾牌/突破/指挥）、自由画笔（`freehand`）与文字牌（`text`）。
- **空心区域防遮挡与锁定穿透**：`ellipse` / `rect` 采用外框带与标签胶囊命中，绝不屏蔽防区内部拓扑节点与连线的点击、拖拽与双击；`locked: true` 时自动放行底层拓扑交互并拦截 `Delete` 误删。
- **双模式历史与时序交错撤销**：支持纯瞬态画布图层（不污染 `TopoDocument`，通过全局操作序号与 `engine.history` 按真实时间序交错响应 `Cmd/Ctrl+Z`）或一键开启 `TopoDocument.extensions` 持久化。
- **零 DOM Canvas2D + 无头矢量 SVG 双端输出**：完整接入 `@kaiyangjs/export-svg` 与全图 PNG 条带光栅化导出。

## 快速接入

```ts
import { createTopoEngine } from '@kaiyangjs/core';
import { createTacticalPlotPlugin, TACTICAL_PLOT_PLUGIN_NAME } from '@kaiyangjs/plugin-tactical-plot';

const tacticalPlugin = createTacticalPlotPlugin({ persistToDoc: false });
const engine = createTopoEngine({ plugins: [tacticalPlugin] });
const api = engine.plugins.getApi(TACTICAL_PLOT_PLUGIN_NAME);
```

## 环境要求

- Node.js `>= 20.0.0`
- 现代浏览器（Chrome `>= 90`）

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
