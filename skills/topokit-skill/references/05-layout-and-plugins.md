# 05. 布局引擎、领域包与生态插件 API（Kaiyang 1.0.0-beta.0）

以下所有布局与插件计算逻辑均零 DOM 依赖，可运行于浏览器主线程、Web Worker 或 Node.js 服务端。

## 1. 确定性布局引擎（`@kaiyangjs/layout`）

### 全图批量布局：`runDocumentLayout(doc, opts?)` -> `Record<ElementId, [number, number]>`

| 参数                  | 类型                                                                                      | 默认值      | 说明                                     |
| :-------------------- | :---------------------------------------------------------------------------------------- | :---------- | :--------------------------------------- |
| `algorithm`           | `'dagre' \| 'elk-layered' \| 'grid' \| 'force' \| 'circular' \| 'concentric' \| 'radial'` | `'dagre'`   | 布局算法                                 |
| `direction`           | `'TB' \| 'BT' \| 'LR' \| 'RL'`                                                            | `'TB'`      | 分层方向（`dagre` / `elk-layered` 生效） |
| `nodeGap` / `rankGap` | `number`                                                                                  | `48` / `96` | 同层间距与层间距                         |
| `seed`                | `number`                                                                                  | `42`        | 确定性伪随机种子（同输入结果逐位一致）   |
| `respectHardPins`     | `boolean`                                                                                 | `true`      | 是否保持 `hard` 钉住节点不动             |

```ts
import { runDocumentLayout } from '@kaiyangjs/layout';

const posMap = runDocumentLayout(engine.getDocument(), { algorithm: 'dagre', direction: 'LR', seed: 42 });
engine.execute('node.setPosition', {
  positions: Object.entries(posMap).map(([id, value]) => ({ id, value })),
});
```

### 局部子图重排：`runSubgraphLayout(doc, nodeIds, opts?)`

仅重排选中的 `nodeIds`，保持质心包围盒就地收敛（`opts`：`{ algorithm?, avoidOverlap?: true, padding?: 32 }`）。

### 增量锚定布局：`runDocumentIncrementalLayout(doc, opts?)`

新增节点时将其就近放入关联邻居附近的无重叠空位，不打乱既有布局（`opts`：`{ targetIds?, treatTargetsAsNew?, maxDisplacement?, stability?, seed? }`）。

## 2. IT 网络运维领域包（`@kaiyangjs/preset-itnet`）

- `itNetPack: DomainPackDefinition` - 包含 `device-card` 节点模板、`physical-link`/`logical-link` 链路模板、状态颜色编码、`subnet`/`deviceType`/`securityDomain` 3 个分区维度及 4 个矢量图标。
- `createItNetDemoDocument(): TopoDocument` - 开箱即用的 8 节点、11 条链路、3 个分组的数据中心演示文档。
- `getItNetLegendLabels(locale?)`、`getItNetStatusLabel(k, locale?)`、`getItNetEdgeTypeLabel(k, locale?)`、`getItNetDeviceTypeLabel(k, locale?)`。

## 3. 路径与邻域分析（`@kaiyangjs/plugin-pathfinder`）

- `computeNHopNeighborhood(doc, seedNodeIds, { maxHops?: 2, direction?: 'out' | 'in' | 'both', edgeFilter? })` -> `{ seedIds, hopByNode, nodeIds, edgeIds }`。
- `findKShortestPaths(doc, sourceId, targetId, { k?: 3, respectDirected?: false, weightAttr? })` -> `Array<{ nodeIds, edgeIds, totalCost }>`（Yen 算法）。
- `searchTopologyElements(doc, rawQuery, { maxResults?, budgetMs? })` -> `Array<{ kind, id, label, matchedField }>`（内置 45ms 熔断）。
- `planAutoPeekExpand(doc, targetId, collapsedGroupIds)` -> `ElementId[]`（返回让目标节点可见所需展开的祖先分组序列）。

## 4. 动态图例与过滤（`@kaiyangjs/plugin-legend-filter`）

- `buildDynamicLegend(doc, { labels?, resolveLabel? })` -> `DynamicLegendItem[]`。
- `evaluateTopologyFilter(doc, { disabledLegendKeys?, keyword?, clauses?, keepNeighbors?: 0..3, edgePolicy?, unmatchedBehavior?: 'dim' | 'hide' })` -> `{ matchedNodes, dimmedNodes, hiddenNodes, matchedEdges, dimmedEdges, hiddenEdges }`。

## 5. 独立战术标绘插件（`@kaiyangjs/plugin-tactical-plot`）

通过 `engineOptions.plugins` 按需挂载到画布工具 SPI：

```ts
import {
  createTacticalPlotPlugin,
  TACTICAL_PLOT_PLUGIN_NAME,
  renderTacticalPlotsToSvg,
} from '@kaiyangjs/plugin-tactical-plot';

const engineOptions = {
  plugins: [
    createTacticalPlotPlugin({
      initialPlots: [],
      persistToDoc: false, // false 表示瞬态图层，与引擎历史栈按真实时间序交错撤销
      defaultFaction: 'red', // 'red' | 'blue' | 'amber' | 'neutral'
      onPlotsChange: (plots) => console.log(plots.length),
    }),
  ],
};

// 在 @ready 回调中获取插件 API
const plotApi = engine.plugins.getApi(TACTICAL_PLOT_PLUGIN_NAME);
plotApi.setActiveTool('attack-arrow'); // 'select' | 'attack-arrow' | 'arrow' | 'ellipse' | 'rect' | 'flag' | 'marker' | 'freehand' | 'text'
plotApi.setFaction('blue');
plotApi.undo();
```

`TacticalPlotPluginApi` 完整方法：`getState`、`setActiveTool`、`getActiveTool`、`setFaction`、`getFaction`、`setPlots`、`getPlots`、`updatePlot`、`deletePlot`、`clearPlots`、`undo`、`redo`、`canUndo`、`canRedo`、`saveToDocument`、`loadFromDocument`、`onStateChange`。

## 6. 鹰眼缩略图与内网 AI 布局

- **`@kaiyangjs/plugin-minimap`**：视口矩形映射与点击/拖拽漫游，推荐放置于 `<TopoView #minimap>` 插槽中。
- **`@kaiyangjs/plugin-ai-layout`**：内网私有 AI 布局插件，内置双向脱敏、外网硬熔断与确定性 `AiLayoutPlan` 转译。
