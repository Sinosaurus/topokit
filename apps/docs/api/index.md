# API 总览与生命周期

TopoKit 借鉴了 AntV X6 / G6 的分层 API 设计理念，将**无头图引擎（`@nova-cbb/topo-core`）**、**Vue 3 渲染组件（`@nova-cbb/topo-vue`）**与**算法/插件生态**清晰解耦。阅读本页即可快速建立全局 API 地图，了解从实例化、数据加载、交互变更到销毁的完整生命周期。

## 外部协议接入与 AntV X6 独立适配器

TopoKit 将外部图协议与内核解耦，提供独立可发布适配器包 **`@nova-cbb/topo-adapter-x6`**（内置 `x6ProtocolAdapter`、`createX6GraphAdapter`、`createX6ViewAdapter` 与轻量 Cell/Node/Edge 代理）以及通用协议契约 `TopoProtocolAdapter`，支持零侵入接入 AntV X6、G6、Cytoscape 或业务私有 JSON 协议。完整说明请参阅独立章节：[外部协议接入总览](/protocols/) 与 [AntV X6 适配器文档](/protocols/antv-x6)。

| X6 API 分组 / 能力                   | TopoKit 同名兼容方法                                                                                                                                                                                                                                                                                            | 详细参考页                                                 |
| :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------- |
| **元素增删改（Cell / Node / Edge）** | `addNode` / `addNodes` / `removeNode` / `addEdge` / `addEdges` / `removeEdge` / `addCell` / `addCells` / `removeCell` / `removeCells` / `clearCells` / `resetCells`                                                                                                                                             | [节点、连接桩与角标 API](/api/node)                        |
| **元素查询与空间命中**               | `hasCell` / `getCellById` / `getCells` / `getCellCount` / `getNodes` / `getEdges` / `isNode` / `isEdge` / `getNodesInArea` / `getNodesFromPoint`                                                                                                                                                                | [无头引擎内核 API](/api/engine-core)                       |
| **图遍历与拓扑关系**                 | `getConnectedEdges` / `getIncomingEdges` / `getOutgoingEdges` / `getNeighbors` / `getPredecessors` / `getSuccessors` / `getRootNodes` / `getLeafNodes` / `isRootNode` / `isLeafNode` / `isNeighbor` / `isPredecessor` / `isSuccessor` / `getShortestPath`                                                       | [布局、分析插件、协同与导出](/api/layout-and-plugins)      |
| **序列化与批量事务**                 | `fromJSON` / `toJSON` / `batchUpdate`（以及纯函数 `fromX6JSON` / `toX6JSON`）                                                                                                                                                                                                                                   | [无头引擎内核 API](/api/engine-core)                       |
| **视口缩放、平移、居中与坐标系**     | `zoom` / `zoomTo` / `zoomToFit` / `zoomToRect` / `scale` / `translate` / `translateBy` / `center` / `centerContent` / `centerPoint` / `centerCell` / `getGraphArea` / `getContentArea` / `getContentBBox` / `clientToLocal` / `localToClient` / `pageToLocal` / `localToPage` / `graphToLocal` / `localToGraph` | [视口变换、平移缩放与坐标系](/api/viewport-and-coordinate) |
| **选区、撤销栈、层级与事件**         | `select` / `unselect` / `resetSelection` / `cleanSelection` / `isSelected` / `getSelectedCells` / `getSelectedCellCount` / `undo` / `redo` / `canUndo` / `canRedo` / `cleanHistory` / `toFront` / `toBack` / `on` / `off` / `once`                                                                              | [无头引擎、事务命令与事件](/api/engine-core)               |
| **群组（`Group`）与多维泳道**        | `group.create` / `group.toggle` / `drillDownGroup` / `zone.switchDimension`                                                                                                                                                                                                                                     | [分组、下钻与业务分区 API](/api/group-and-zone)            |
| **样式属性（`Attr`）、高亮与主题**   | `attrs.body` / `attrs.label` / `attrs.line` 自动映射 + `style.setOverride` / `lenses`                                                                                                                                                                                                                           | [样式、主题与数据编码 API](/api/style-and-theme)           |

## 引擎与组件生命周期

无论是直接使用 `<TopoView>` 还是无头调用 `createTopoEngine()`，一个拓扑实例都会严格经历 **6 个生命周期阶段**（参考 Vue 官方生命周期图示，主轴自上而下流转，右侧虚线框为对外触发的事件或钩子）：

<LifecycleDiagram />

### 生命周期阶段详解

| 阶段                    | 触发入口                                                                                                           | 内部关键动作                                                                                                                         | 对应事件 / 钩子                                                                                                           |
| :---------------------- | :----------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| **1. 创建与插件激活**   | `createTopoEngine(options)` 或 `<TopoView>` `onMounted`                                                            | 注册 `domainPacks` 的节点/边模板、分区维度、编码规则与主题；按 `enforce: 'pre' → normal → 'post'` 顺序调用所有插件的 `setup(ctx)`    | `plugin.setup(ctx)`                                                                                                       |
| **2. 文档加载与校验**   | `engine.load(doc)` 或 `<TopoView :document="doc">`                                                                 | 深拷贝文档并合并领域包规则；执行分组森林无环归一与语义校验（`validateDocumentSemantic`）；重置历史栈与选区                           | `history:change`                                                                                                          |
| **3. 画布挂载与就绪**   | `<TopoView>` 挂载完成                                                                                              | 按 `renderer` 策略初始化 WebGL2 / Canvas2D 渲染管线；启动 `ResizeObserver` / `IntersectionObserver`；执行首次 `fitView()` 并绘制首帧 | `@ready(engine)`、`@backend-change`                                                                                       |
| **4. 运行态变更与遥测** | `engine.execute(...)` / `engine.transaction(...)` / `engine.liveMetrics.patch(...)`                                | 事务变更经校验后写入快照并入撤销栈，触发增量重绘；`liveMetrics` 走旁路通道，不进撤销栈、不污染文档 `revision`                        | `change`、`history:change`、`selection:change`、`viewport:change`、`group:phase`、`zone:dimension-change`、`theme:change` |
| **5. 扩展、协同与导出** | 调用 `@nova-cbb/topo-layout` / `@nova-cbb/topo-plugin-*` / `@nova-cbb/topo-collab-yjs` / `@nova-cbb/topo-export-*` | 布局输出新坐标并交由 `node.setPosition` 提交；协同适配器将远端增量标记为 `origin: 'remote'`（不进本地撤销栈）；流式导出 SVG/PNG      | `collab:status`、`presence:change`、`layout:progress`、`layout:done`                                                      |
| **6. 销毁与回收**       | `<TopoView>` `onBeforeUnmount` 或手动调用 `engine.dispose()`                                                       | 解绑窗口键盘监听与 Observer；释放 WebGL2 上下文与离屏缓存；逆序调用插件 `dispose()`；清空 `events` 与 `history`                      | `plugin.dispose()`                                                                                                        |

::: tip 什么时候开始调用引擎 API？
在 Vue 组件中，请务必在 `<TopoView @ready="onReady" />` 回调拿到 `engine` 实例后再调用 `engine.execute(...)`、`engine.events.on(...)` 或挂载协同适配器。如果需要在 `<TopoView>` 内部插槽组件中访问引擎，可使用 [`useTopoEngine()`](/api/topo-view#usetopoengine)。
:::

## 常用任务 API 速查表

| 你想做什么                                 | 推荐调用的 API                                                                              | 参考文档                                          |
| :----------------------------------------- | :------------------------------------------------------------------------------------------ | :------------------------------------------------ |
| 控制画布居中、聚焦节点、缩放与坐标换算     | `topoRef.fitView()` / `topoRef.focusNode(id)` / `topoRef.zoomToCenter(zoom)` / `setCamera`  | [视口变换与坐标系](/api/viewport-and-coordinate)  |
| 增删改节点、尺寸排版、角标与连接桩         | `engine.execute('graph.applyPatch', ...)` / `@node-click` / `@badge-click`                  | [节点、连接桩与角标](/api/node)                   |
| 批量移动或钉住节点坐标                     | `engine.execute('node.move', ...)` / `engine.execute('node.setPosition', ...)` / `node.pin` | [节点相关命令](/api/node#节点相关命令速查)        |
| 修改连线路由、双向箭头、全局线宽与流转动画 | `edge.setRoute` / `style.setOverride` / `:edge-width-scale` / `:flow-animation`             | [边、路由与箭头 API](/api/edge)                   |
| 创建、折叠、下钻分组与切换业务分区         | `group.create` / `group.toggle` / `drillDownGroup` / `zone.switchDimension`                 | [分组与业务分区 API](/api/group-and-zone)         |
| 自定义样式覆盖、样式类与动态主题           | `style.setOverride` / `style.assignClass` / `engine.theme.register`                         | [样式与主题 API](/api/style-and-theme)            |
| 撤销 / 重做与高频实时遥测（不进撤销栈）    | `engine.history.undo()` / `engine.liveMetrics.patch({ nodes, edges })`                      | [无头引擎内核 API](/api/engine-core)              |
| 全图布局、子图重排、路径分析、协同与导出   | `runDocumentLayout` / `findKShortestPaths` / `YjsCollabAdapter` / `exportFullGraphPng`      | [布局、插件、协同与导出](/api/layout-and-plugins) |

## 全量 15 包按需安装矩阵

TopoKit 采用 Monorepo 分包发布，核心与渲染零冗余，所有能力按需引入：

| 包名                                      | 定位                 | 典型场景                                                                                          | 体积/依赖特点                                       |
| :---------------------------------------- | :------------------- | :------------------------------------------------------------------------------------------------ | :-------------------------------------------------- |
| **`@nova-cbb/topo-core`**                 | 引擎微内核           | 文档协议、事务、撤销栈、样式引擎、分组/分区、Diff、LiveMetrics、i18n                              | 零 DOM 依赖，可运行于浏览器/Worker/Node             |
| **`@nova-cbb/topo-scene`**                | 几何与场景图         | 平行边/正交折线/拐点路由、空间索引、语义 LOD、图元绘制原语                                        | 零框架依赖，纯 TS 数学与 2D/WebGL2 辅助             |
| **`@nova-cbb/topo-adapter-kit`**          | 框架桥接层           | 统一 Props 同步、受控选区与外部事件防循环桥接                                                     | 供 Vue/React 适配层复用                             |
| **`@nova-cbb/topo-adapter-x6`**           | X6 协议与 API 适配器 | 独立 AntV X6 双向协议转换、Graph/View 适配与通用 `TopoProtocolAdapter` 契约                       | 零 Vue 依赖，仅依赖 `@nova-cbb/topo-core`，按需引入 |
| **`@nova-cbb/topo-vue`**                  | Vue 3 渲染组件       | `<TopoView>`、双后端渲染管线、全套交互手势、8 个 `useTopo*` Composables                           | 仅 peer 依赖 `vue >= 3.4`                           |
| **`@nova-cbb/topo-layout`**               | 确定性布局引擎       | `dagre` / `elk-layered` / `grid` / `force` / `circular` / `concentric` / `radial`、子图与增量布局 | 零 DOM，可放 Web Worker                             |
| **`@nova-cbb/topo-preset-itnet`**         | IT 运维领域包        | 设备卡片模板、矢量图标集、安全域/网段/设备类型三维度与双语词典                                    | 开箱即用演示与生产模板                              |
| **`@nova-cbb/topo-plugin-pathfinder`**    | 路径与搜索插件       | N 跳邻域提取、Yen K 最短路、多字段搜索、折叠祖先自动展开规划                                      | 纯函数 + 标准微内核插件                             |
| **`@nova-cbb/topo-plugin-legend-filter`** | 动态图例与过滤       | 数据编码自动生成图例计数、预编译过滤谓词、ReDoS 安全正则执行器                                    | O(\|V\|+\|E\|) 实时过滤                             |
| **`@nova-cbb/topo-plugin-minimap`**       | 鹰眼缩略图插件       | 视口矩形映射、点击/拖拽快速漫游                                                                   | 轻量无侵入                                          |
| **`@nova-cbb/topo-plugin-ai-layout`**     | 内网私有 AI 布局     | 双向脱敏、外网硬熔断、`AiLayoutPlan` 确定性转译                                                   | 严禁公网数据外泄                                    |
| **`@nova-cbb/topo-plugin-tactical-plot`** | 独立战术标绘插件     | 8 类矢量态势图元、空心命中与锁定穿透、交错撤销及无头 SVG/PNG 导出                                 | 零 DOM，经 `PluginHost.canvasTools` 按需挂载        |
| **`@nova-cbb/topo-collab-yjs`**           | CRDT 实时协同        | `InMemoryCollabHub`、`YjsCollabAdapter`、在线 Presence 与软锁                                     | 远端变更不污染本地撤销栈                            |
| **`@nova-cbb/topo-export-svg`**           | 矢量 SVG 导出        | 四层语义 `<g>`、`<defs>` 符号复用、`escapeXml` 防 XSS                                             | 零 DOM，支持 Node 服务端导出                        |
| **`@nova-cbb/topo-export-png`**           | 流式 PNG 导出        | 水平条带 + 列切片单 zlib 流编码、pHYs DPI 元数据、超限自动钳位                                    | 防万级大图 OOM                                      |
