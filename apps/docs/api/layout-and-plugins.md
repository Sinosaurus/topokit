# 布局、分析插件、协同与导出 API

本页汇总 TopoKit 扩展生态包的完整函数签名、配置参数表与标准调用示例。所有纯函数均零 DOM 依赖，可在浏览器主线程、Web Worker 或 Node.js 服务端运行。

## `@nova-cbb/topo-layout` 布局引擎

### `runDocumentLayout(doc, opts?)`

对整张文档执行确定性批量布局，返回全量节点坐标映射表 `Record<ElementId, Vec2>`。

```ts
function runDocumentLayout(doc: TopoDocument, opts?: BatchLayoutOptions): Record<ElementId, Vec2>;
```

| 参数字段          | 类型                                                                                      | 默认值    | 说明                                         |
| :---------------- | :---------------------------------------------------------------------------------------- | :-------- | :------------------------------------------- |
| `algorithm`       | `'dagre' \| 'elk-layered' \| 'grid' \| 'force' \| 'circular' \| 'concentric' \| 'radial'` | `'dagre'` | 内置布局算法名                               |
| `direction`       | `'TB' \| 'BT' \| 'LR' \| 'RL'`                                                            | `'TB'`    | 分层布局方向（`dagre` / `elk-layered` 生效） |
| `nodeGap`         | `number`                                                                                  | `48`      | 同层节点间距                                 |
| `rankGap`         | `number`                                                                                  | `96`      | 相邻层级间距                                 |
| `seed`            | `number`                                                                                  | `42`      | 确定性伪随机种子（确保相同输入输出逐位一致） |
| `respectHardPins` | `boolean`                                                                                 | `true`    | 是否保持 `hard` 钉住节点位置不动             |

```ts
import { runDocumentLayout } from '@nova-cbb/topo-layout';

const doc = engine.getDocument();
const positions = runDocumentLayout(doc, { algorithm: 'dagre', direction: 'LR', seed: 42 });
engine.execute('node.setPosition', {
  positions: Object.entries(positions).map(([id, value]) => ({ id, value })),
});
```

### `runSubgraphLayout(doc, nodeIds, opts?)`

仅对选中的局部子图节点重排，保持质心包围盒就地收敛且不打乱画布其余节点。

```ts
function runSubgraphLayout(
  doc: TopoDocument,
  nodeIds: readonly ElementId[],
  opts?: SubgraphLayoutOptions
): Record<ElementId, Vec2>;
```

| 参数字段       | 类型                     | 默认值       | 说明                         |
| :------------- | :----------------------- | :----------- | :--------------------------- |
| `algorithm`    | `BuiltinLayoutAlgorithm` | `'circular'` | 局部子图采用的布局算法       |
| `avoidOverlap` | `boolean`                | `true`       | 是否检测并避开子图外既有节点 |
| `padding`      | `number`                 | `32`         | 子图外围安全间距             |

### `runDocumentIncrementalLayout(doc, opts?)`

新增设备或局部变更时的增量锚定布局：新节点就近放置在关联邻居附近的无重叠空位，既有区域保持稳定。

```ts
function runDocumentIncrementalLayout(
  doc: TopoDocument,
  opts?: {
    targetIds?: readonly ElementId[];
    treatTargetsAsNew?: boolean;
    maxDisplacement?: number;
    stability?: number;
    seed?: number;
  }
): Record<ElementId, Vec2>;
```

```ts
import { runDocumentIncrementalLayout } from '@nova-cbb/topo-layout';

const nextPos = runDocumentIncrementalLayout(engine.getDocument(), {
  targetIds: ['srv-new-1'],
  treatTargetsAsNew: true,
  stability: 0.85,
  maxDisplacement: 120,
});
engine.execute('node.setPosition', {
  positions: Object.entries(nextPos).map(([id, value]) => ({ id, value })),
});
```

## `@nova-cbb/topo-plugin-pathfinder` 路径与邻域分析

### `computeNHopNeighborhood(doc, seedNodeIds, opts?)`

从一组种子节点出发，提取 N 跳可达邻域子图（支持方向控制与自定义边过滤）。

```ts
function computeNHopNeighborhood(
  doc: TopoDocument,
  seedNodeIds: readonly ElementId[],
  opts?: {
    maxHops?: number; // 默认 2，范围 0..16
    direction?: 'out' | 'in' | 'both'; // 默认 'both'
    edgeFilter?: (edge: EdgeRecord) => boolean;
  }
): {
  seedIds: ElementId[];
  hopByNode: Map<ElementId, number>;
  nodeIds: Set<ElementId>;
  edgeIds: Set<ElementId>;
};
```

### `findKShortestPaths(doc, sourceId, targetId, opts?)`

基于 Yen 算法求两点间前 K 条最短无环路径（支持按边属性加权）。

```ts
function findKShortestPaths(
  doc: TopoDocument,
  sourceId: ElementId,
  targetId: ElementId,
  opts?: {
    k?: number; // 默认 3，范围 1..12
    respectDirected?: boolean; // 默认 false
    weightAttr?: string; // 如 'latencyMs'，默认每跳代价 1
  }
): Array<{ nodeIds: ElementId[]; edgeIds: ElementId[]; totalCost: number }>;
```

### `searchTopologyElements(doc, rawQuery, opts?)`

跨节点/分组/连线的多字段关键字检索，内置 45ms 耗时熔断保护。

```ts
function searchTopologyElements(
  doc: TopoDocument,
  rawQuery: string,
  opts?: { maxResults?: number; budgetMs?: number }
): Array<{ kind: 'node' | 'group' | 'edge'; id: ElementId; label: string; matchedField: string }>;
```

### `planAutoPeekExpand(doc, targetId, collapsedGroupIds)`

给定目标节点 ID 与当前已折叠分组集合，返回为使该节点可见所需自顶向下展开的祖先分组 ID 序列。

```ts
function planAutoPeekExpand(
  doc: TopoDocument,
  targetId: ElementId,
  collapsedGroupIds: ReadonlySet<ElementId>
): ElementId[];
```

## `@nova-cbb/topo-plugin-legend-filter` 动态图例与过滤

### `buildDynamicLegend(doc, options?)`

从文档的 `styles.encodings` 与连线类型自动推导动态图例项及实时数量统计。

```ts
function buildDynamicLegend(
  doc: TopoDocument,
  options?: {
    labels?: Readonly<Record<string, string>>;
    resolveLabel?: (item: Pick<DynamicLegendItem, 'key' | 'group' | 'attrPath' | 'value'>) => string | undefined;
  }
): DynamicLegendItem[];
```

### `evaluateTopologyFilter(doc, criteria)`

$O(|V| + |E|)$ 联合求值器，同时支持图例开关、关键字、结构化条件子句与 N 跳邻域保留。

```ts
function evaluateTopologyFilter(
  doc: TopoDocument,
  criteria: {
    disabledLegendKeys?: ReadonlySet<string>;
    keyword?: string;
    clauses?: readonly FilterClause[];
    keepNeighbors?: number; // 0..3
    edgePolicy?: 'hide-if-any-end-hidden' | 'hide-if-both-ends-hidden';
    unmatchedBehavior?: 'dim' | 'hide';
  }
): {
  matchedNodes: Set<ElementId>;
  dimmedNodes: Set<ElementId>;
  hiddenNodes: Set<ElementId>;
  matchedEdges: Set<ElementId>;
  dimmedEdges: Set<ElementId>;
  hiddenEdges: Set<ElementId>;
};
```

## `@nova-cbb/topo-plugin-tactical-plot` 战术标绘插件

独立零 DOM 交互式标绘插件包，通过 `PluginHost.canvasTools` 标准 SPI 挂载至画布渲染、指针交互、按真实时间序交错撤销/重做与 SVG/PNG 导出管线。

### `createTacticalPlotPlugin(options?)`

| 配置项                                                 | 类型                                      | 默认值                                | 说明                                                                               |
| :----------------------------------------------------- | :---------------------------------------- | :------------------------------------ | :--------------------------------------------------------------------------------- |
| `initialPlots`                                         | `readonly TacticalPlotItem[]`             | `[]`                                  | 初始标绘图元列表                                                                   |
| `persistToDoc`                                         | `boolean`                                 | `false`                               | 是否持久化到 `TopoDocument.extensions`；`false` 时走瞬态图层并与图引擎按序交错撤销 |
| `extensionKey`                                         | `string`                                  | `DEFAULT_TACTICAL_PLOT_EXTENSION_KEY` | 持久化写入的扩展字段键名                                                           |
| `defaultFaction`                                       | `'red' \| 'blue' \| 'amber' \| 'neutral'` | `'red'`                               | 默认阵营配色                                                                       |
| `defaultStyle`                                         | `Partial<TacticalPlotStyle>`              | `undefined`                           | 默认虚线、流动动画、填充透明度、点标图标等样式                                     |
| `onPlotsChange` / `onSelectionChange` / `onToolChange` | 回调函数                                  | `undefined`                           | 图形集合、选中 ID 或激活工具变更回调                                               |

### `TacticalPlotPluginApi`（通过 `engine.plugins.getApi(TACTICAL_PLOT_PLUGIN_NAME)` 获取）

| 方法名                                     | 签名                                    | 说明                                                                                                                         |
| :----------------------------------------- | :-------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| `getState`                                 | `() => TacticalPlotPluginStateSnapshot` | 获取标绘列表、工具、阵营、选中态与撤销/重做状态快照                                                                          |
| `setActiveTool` / `getActiveTool`          | `(tool: TacticalPlotTool) => void`      | 切换标绘工具（`'select' \| 'attack-arrow' \| 'arrow' \| 'ellipse' \| 'rect' \| 'flag' \| 'marker' \| 'freehand' \| 'text'`） |
| `setFaction` / `getFaction`                | `(faction: TacticalFaction) => void`    | 切换默认阵营配色                                                                                                             |
| `setPlots` / `getPlots`                    | `(next, opts?) => void`                 | 批量设置或读取全部标绘图元                                                                                                   |
| `updatePlot` / `deletePlot` / `clearPlots` | 方法                                    | 更新单个图元（含 `locked`）、删除（受锁定保护）或清空全部                                                                    |
| `undo` / `redo` / `canUndo` / `canRedo`    | 方法                                    | 撤销/重做标绘操作（支持与 `engine.history` 全局按序交错）                                                                    |
| `saveToDocument` / `loadFromDocument`      | 方法                                    | 手动与 `TopoDocument.extensions` 同步保存或回读                                                                              |
| `onStateChange`                            | `(cb) => Disposable`                    | 订阅插件状态变更                                                                                                             |

### 无头矢量导出

- `renderTacticalPlotsToSvg(plots, opts?)`：在无头 Node / Worker 环境下将标绘图元直接渲染为 SVG 片段（`exportDocumentToSvg` 传入 `engine` 时会自动叠加导出）。

## `@nova-cbb/topo-collab-yjs` 多人实时协同

### `InMemoryCollabHub` / `YjsCollabAdapter` / `attachCollabToEngine`

```ts
import { InMemoryCollabHub, YjsCollabAdapter, attachCollabToEngine } from '@nova-cbb/topo-collab-yjs';

const hub = new InMemoryCollabHub();
const adapter = new YjsCollabAdapter({
  clientId: 'peer-alice',
  user: { id: 'alice', name: 'Alice', color: '#38bdf8' },
  transport: hub.createTransport('peer-alice'),
  role: 'editor', // 'owner' | 'editor' | 'viewer'
  conflictPolicy: 'soft-lock', // 'lww' | 'soft-lock'
});

const detach = attachCollabToEngine(engine, adapter);
await adapter.connect(engine.serialize());

// 监听远端成员在线状态
const unsub = adapter.presence.onChange((peers) => {
  console.log('在线成员:', peers);
});

// 销毁
unsub.dispose();
detach();
adapter.dispose();
```

| 方法 / 属性                             | 签名                                                                 | 说明                                                         |
| :-------------------------------------- | :------------------------------------------------------------------- | :----------------------------------------------------------- |
| `hub.createTransport(clientId)`         | `(clientId: string) => CollabTransport`                              | 创建本地内存传输通道（生产环境可替换为 WebSocket Transport） |
| `attachCollabToEngine(engine, adapter)` | `(engine: TopoEngineInstance, adapter: CollabAdapter) => () => void` | 建立引擎与协同适配器的双向绑定，返回解绑函数                 |
| `adapter.connect(initialDoc)`           | `(doc: TopoDocument) => Promise<void>`                               | 建立连接并完成初始快照握手，状态切换为 `'live'`              |
| `adapter.presence.onChange(cb)`         | `(cb: (peers: readonly PresenceState[]) => void) => Disposable`      | 订阅在线成员与光标/选区变更                                  |
| `adapter.dispose()`                     | `() => void`                                                         | 断开连接并释放内部资源                                       |

## `@nova-cbb/topo-export-svg` 与 `@nova-cbb/topo-export-png`

### `exportDocumentToSvg(doc, theme, opts?)`

零 DOM 依赖矢量 SVG 导出器，自动转义所有动态文本防止 XSS。

```ts
function exportDocumentToSvg(
  doc: TopoDocument,
  theme: ResolvedTheme,
  opts?: {
    padding?: number;
    collapsedGroups?: ReadonlySet<string>;
    watermark?: string;
  }
): string;
```

### `exportTiledTopologyToPng(opts)` / `planFullGraphExportBounds(bounds, scale, opts?)`

在 Vue 中推荐直接调用 [`topoRef.value.exportFullGraphPng(opts)`](/api/topo-view#exportfullgraphpng-opts)；若在 Node.js 或自定义渲染器中调用底层编码器，可使用 `@nova-cbb/topo-export-png` 导出的：

- `planFullGraphExportBounds(worldBounds, requestedScale?, opts?)`：计算安全导出尺寸与自动钳位倍率。
- `exportTiledTopologyToPng(opts)`：按水平条带 + 列切片流式编码单 zlib 流 PNG 并写入 `pHYs` DPI 块。
- `encodeRgbaToPng(width, height, rgba, opts?)`：将完整 RGBA 缓冲编码为标准 PNG `Uint8Array`。

## `@nova-cbb/topo-preset-itnet` IT 网络运维领域包

| 导出成员                                                                    | 类型                                                    | 说明                                                                                                                                    |
| :-------------------------------------------------------------------------- | :------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------- |
| `itNetPack`                                                                 | `DomainPackDefinition`                                  | 完整领域包（含 `device-card` 节点模板、2 种链路模板、状态颜色编码、`subnet`/`deviceType`/`securityDomain` 3 个分区维度及 4 个矢量图标） |
| `createItNetDemoDocument()`                                                 | `() => TopoDocument`                                    | 生成开箱即用的 8 节点、11 条链路、3 个分组的数据中心网络拓扑演示文档                                                                    |
| `getItNetLegendLabels(locale?)`                                             | `(locale?: string) => Readonly<Record<string, string>>` | 获取 `'zh-CN'` 或 `'en-US'` 动态图例词典                                                                                                |
| `getItNetStatusLabel` / `getItNetEdgeTypeLabel` / `getItNetDeviceTypeLabel` | `(key: string, locale?: string) => string`              | 单项中英文业务词典翻译辅助函数                                                                                                          |
