# 战术标绘与矢量态势标注

`@kaiyangjs/plugin-tactical-plot` 是基于内核 `PluginHost.canvasTools` 打造的独立、零 DOM 矢量标绘插件。它无需在拓扑画布外层叠放额外的 HTML/SVG 覆盖层，直接融入引擎的 Canvas2D、2.5D 视图与无头 SVG/PNG 导出管线。

## 在线演示

- 选择工具栏中的「突击箭头 / 直线箭头 / 防区椭圆 / 防线矩形 / 战旗 / 点标 / 自由画笔 / 文字牌」，在画布上拖拽或点击即可标绘。
- 椭圆与矩形采用**空心边框与标签命中**，不会阻塞内部底层拓扑节点的点击与拖拽。
- 选中任意标绘后点击**锁定**，即可防止误拖与误删，并支持底层拓扑的**点击穿透**；按 `Delete`/`Backspace` 可删除未锁定标绘，按 `Esc` 返回选择态。

<demo
  vue="TacticalPlotDemo.vue"
  title="红蓝战术标绘与矢量态势标注"
  description="选择任意工具拖拽或点击标绘，支持 8 类图元、4 种阵营、空心区域命中、锁定穿透与按序撤销。"
/>

## 核心特性

1. **8 类战术图元 + 4 阵营配色**：突击箭头（渐变曲柄）、直线箭头、防区椭圆、防线矩形、战旗、4 种点标（`target` / `shield` / `breach` / `hq`）、自由画笔与文字标注牌。
2. **瞬态与持久化双模式**：默认 `persistToDoc: false` 仅作画布瞬态图层并支持与引擎交错撤销；开启 `persistToDoc: true` 后自动同步到 `TopoDocument.extensions['tactical-plots']`。
3. **无头矢量导出**：调用 `@kaiyangjs/export` 的 `exportSvg` / `exportPngTiled` 时，标绘会自动随拓扑图一起导出。

> 完整配置项与交互说明请阅读 [深入指南：红蓝战术标绘与态势标注](/guide/advanced/tactical-plot) 与 [扩展生态 API — `@kaiyangjs/plugin-tactical-plot`](/api/layout-and-plugins#kaiyangjs-plugin-tactical-plot-战术标绘插件)。
