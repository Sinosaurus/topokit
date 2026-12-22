# 战术标绘与矢量态势标注

**适用场景**：在攻防演练、网络应急指挥或运维复盘场景下，直接在拓扑画布之上叠加 **8 类矢量态势图元**（突击箭头、直线箭头、椭圆防区、防线矩形、飘扬战旗、点标、自由画笔、文字牌），且完全不污染底层业务拓扑节点。

## 在线交互演示

<demo vue="TacticalPlotDemo.vue" title="独立战术标绘插件（@nova-cbb/topo-plugin-tactical-plot）" description="选择上方标绘工具与阵营配色后在画布拖拽绘制；防区椭圆/矩形支持空心内部点击穿透，锁定后可保护图形不被误删。" />

## 核心知识点

- **独立零 DOM 插件包**：标绘能力已拆分为 `@nova-cbb/topo-plugin-tactical-plot`，通过 `engineOptions.plugins: [createTacticalPlotPlugin(...)]` 挂载至内核 `PluginHost.canvasTools` 标准 SPI。
- **空心命中与锁定穿透**：`ellipse` / `rect` 采用外框带与标签胶囊命中，内部节点与连线交互不受遮挡；设置 `locked: true` 时自动放行底层拓扑操作并拦截误删。
- **按真实时间序交错撤销**：瞬态标绘图层与引擎事务共享单调操作序号，按 `Cmd/Ctrl + Z` 可准确穿插撤销图变更与标绘变更；也可开启 `persistToDoc: true` 持久化到 `TopoDocument.extensions`。
- **双端矢量导出**：标绘层自动同步接入 `@nova-cbb/topo-export-svg` 与全图 PNG 条带导出。

## 最小接入代码

```ts
import { createTopoEngine } from '@nova-cbb/topo-core';
import { createTacticalPlotPlugin, TACTICAL_PLOT_PLUGIN_NAME } from '@nova-cbb/topo-plugin-tactical-plot';

const tacticalPlugin = createTacticalPlotPlugin({
  persistToDoc: false,
  defaultFaction: 'red',
});
const engine = createTopoEngine({ plugins: [tacticalPlugin] });
const plotApi = engine.plugins.getApi(TACTICAL_PLOT_PLUGIN_NAME);
plotApi?.setActiveTool('attack-arrow');
```

完整签名详见 [API 参考：战术标绘插件](/api/layout-and-plugins#nova-cbb-topo-plugin-tactical-plot-战术标绘插件)。
