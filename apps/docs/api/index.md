# API 总览与生命周期

TopoKit 借鉴了 AntV X6 / G6 的分层 API 设计理念，将**无头图引擎（`@topo/core`）**、**Vue 3 渲染组件（`@topo/vue`）**与**算法/插件生态**清晰解耦。阅读本页即可快速建立全局 API 地图，了解从实例化、数据加载、交互变更到销毁的完整生命周期。

## 引擎与组件生命周期

无论是直接使用 `<TopoView>` 还是无头调用 `createTopoEngine()`，一个拓扑实例都会严格经历 **6 个生命周期阶段**：

```mermaid
flowchart LR
  A["1. 创建与注册<br/>createTopoEngine / DomainPack"] --> B["2. 文档加载与校验<br/>engine.load(doc)"]
  B --> C["3. 渲染器就绪<br/>WebGL2/Canvas2D + fitView<br/>触发 @ready(engine)"]
  C --> D["4. 交互与状态变更<br/>execute / transaction / liveMetrics"]
  D --> E["5. 扩展分析与协同<br/>Layout / Pathfinder / Collab / Export"]
  E --> D
  D --> F["6. 销毁与资源释放<br/>onBeforeUnmount / engine.dispose()"]
```

### 生命周期阶段详解

| 阶段 | 触发入口 | 内部关键动作 | 对应事件 / 钩子 |
| :--- | :--- | :--- | :--- |
| **1. 创建与插件激活** | `createTopoEngine(options)` 或 `<TopoView>` `onMounted` | 注册 `domainPacks` 的节点/边模板、分区维度、编码规则与主题；按 `enforce: 'pre' → normal → 'post'` 顺序调用所有插件的 `setup(ctx)` | `plugin.setup(ctx)` |
| **2. 文档加载与校验** | `engine.load(doc)` 或 `<TopoView :document="doc">` | 深拷贝文档并合并领域包规则；执行分组森林无环归一与语义校验（`validateDocumentSemantic`）；重置历史栈与选区 | `history:change` |
| **3. 画布挂载与就绪** | `<TopoView>` 挂载完成 | 按 `renderer` 策略初始化 WebGL2 / Canvas2D 渲染管线；启动 `ResizeObserver` / `IntersectionObserver`；执行首次 `fitView()` 并绘制首帧 | `@ready(engine)`、`@backend-change` |
| **4. 运行态变更与遥测** | `engine.execute(...)` / `engine.transaction(...)` / `engine.liveMetrics.patch(...)` | 事务变更经校验后写入快照并入撤销栈，触发增量重绘；`liveMetrics` 走旁路通道，不进撤销栈、不污染文档 `revision` | `change`、`history:change`、`selection:change`、`viewport:change`、`group:phase`、`zone:dimension-change`、`theme:change` |
| **5. 扩展、协同与导出** | 调用 `@topo/layout` / `@topo/plugin-*` / `@topo/collab-yjs` / `@topo/export-*` | 布局输出新坐标并交由 `node.setPosition` 提交；协同适配器将远端增量标记为 `origin: 'remote'`（不进本地撤销栈）；流式导出 SVG/PNG | `collab:status`、`presence:change`、`layout:progress`、`layout:done` |
| **6. 销毁与回收** | `<TopoView>` `onBeforeUnmount` 或手动调用 `engine.dispose()` | 解绑窗口键盘监听与 Observer；释放 WebGL2 上下文与离屏缓存；逆序调用插件 `dispose()`；清空 `events` 与 `history` | `plugin.dispose()` |

::: tip 什么时候开始调用引擎 API？
在 Vue 组件中，请务必在 `<TopoView @ready="onReady" />` 回调拿到 `engine` 实例后再调用 `engine.execute(...)`、`engine.events.on(...)` 或挂载协同适配器。如果需要在 `<TopoView>` 内部插槽组件中访问引擎，可使用 [`useTopoEngine()`](/api/topo-view#usetopoengine)。
:::

## 常用任务 API 速查表

| 你想做什么 | 推荐调用的 API | 参考文档 |
| :--- | :--- | :--- |
| 控制画布居中、聚焦节点、缩放 | `topoRef.fitView()` / `topoRef.focusNode(id)` / `topoRef.zoomToCenter(factor)` | [`<TopoView>` 实例方法](/api/topo-view#组件实例方法-expose) |
| 增删改节点、连线或属性 | `engine.execute('graph.applyPatch', ...)` 或 `engine.transaction(label, apply => ...)` | [`engine.execute`](/api/engine-core#engine-execute-同步内置命令) |
| 批量移动或更新节点坐标 | `engine.execute('node.move', ...)` / `engine.execute('node.setPosition', ...)` | [`node.*` 命令](/api/engine-core#节点定位与钉住) |
| 创建、折叠、展开、解散分组 | `engine.execute('group.create' \| 'group.toggle' \| 'group.dissolve', ...)` | [`group.*` 命令](/api/engine-core#分组管理) |
| 修改连线线型（曲线/直线/正交） | `engine.execute('edge.setRoute', ...)` 或 `apply({ op: 'route.set', ... })` | [`edge.*` 命令](/api/engine-core#连线路由与重连) |
| 切换业务分区维度（安全域/网段） | `<TopoView :zone-dimension="dimId" />` 或 `engine.execute('zone.switchDimension', ...)` | [`zone.*` 命令](/api/engine-core#业务分区与过滤) |
| 撤销 / 重做 | `engine.history.undo()` / `engine.history.redo()` / `useTopoHistory()` | [`engine.history`](/api/engine-core#engine-history) |
| 高频刷新 CPU / 告警（不进撤销栈） | `engine.liveMetrics.patch({ nodes, edges })` | [`engine.liveMetrics`](/api/engine-core#engine-livemetrics) |
| 监听文档变更、选区、视口、事件 | `engine.events.on('change' \| 'selection:change' \| ..., handler)` | [事件系统 `TopoEventMap`](/api/engine-core#事件系统-topoeventmap) |
| 全图布局 / 子图重排 / 增量加点 | `runDocumentLayout` / `runSubgraphLayout` / `runDocumentIncrementalLayout` | [`@topo/layout`](/api/layout-and-plugins#topo-layout-布局引擎) |
| N 跳邻域、K 最短路、动态图例过滤 | `computeNHopNeighborhood` / `findKShortestPaths` / `buildDynamicLegend` / `evaluateTopologyFilter` | [分析与过滤插件](/api/layout-and-plugins#topo-plugin-pathfinder-路径与邻域分析) |
| 多人实时协同与高清 SVG/PNG 导出 | `YjsCollabAdapter` / `attachCollabToEngine` / `exportDocumentToSvg` / `topoRef.exportFullGraphPng()` | [协同与导出 API](/api/layout-and-plugins#topo-collab-yjs-多人实时协同) |

## 全量 13 包按需安装矩阵

TopoKit 采用 Monorepo 分包发布，核心与渲染零冗余，所有能力按需引入：

| 包名 | 定位 | 典型场景 | 体积/依赖特点 |
| :--- | :--- | :--- | :--- |
| **`@topo/core`** | 引擎微内核 | 文档协议、事务、撤销栈、样式引擎、分组/分区、Diff、LiveMetrics、i18n | 零 DOM 依赖，可运行于浏览器/Worker/Node |
| **`@topo/scene`** | 几何与场景图 | 平行边/正交折线/拐点路由、空间索引、语义 LOD、图元绘制原语 | 零框架依赖，纯 TS 数学与 2D/WebGL2 辅助 |
| **`@topo/adapter-kit`** | 框架桥接层 | 统一 Props 同步、受控选区与外部事件防循环桥接 | 供 Vue/React 适配层复用 |
| **`@topo/vue`** | Vue 3 渲染组件 | `<TopoView>`、双后端渲染管线、全套交互手势、7 个 `useTopo*` Composables | 仅 peer 依赖 `vue >= 3.4` |
| **`@topo/layout`** | 确定性布局引擎 | `dagre` / `elk-layered` / `grid` / `force` / `circular` / `concentric` / `radial`、子图与增量布局 | 零 DOM，可放 Web Worker |
| **`@topo/preset-itnet`** | IT 运维领域包 | 设备卡片模板、矢量图标集、安全域/网段/设备类型三维度与双语词典 | 开箱即用演示与生产模板 |
| **`@topo/plugin-pathfinder`** | 路径与搜索插件 | N 跳邻域提取、Yen K 最短路、多字段搜索、折叠祖先自动展开规划 | 纯函数 + 标准微内核插件 |
| **`@topo/plugin-legend-filter`** | 动态图例与过滤 | 数据编码自动生成图例计数、预编译过滤谓词、ReDoS 安全正则执行器 | O(\|V\|+\|E\|) 实时过滤 |
| **`@topo/plugin-minimap`** | 鹰眼缩略图插件 | 视口矩形映射、点击/拖拽快速漫游 | 轻量无侵入 |
| **`@topo/plugin-ai-layout`** | 内网私有 AI 布局 | 双向脱敏、外网硬熔断、`AiLayoutPlan` 确定性转译 | 严禁公网数据外泄 |
| **`@topo/collab-yjs`** | CRDT 实时协同 | `InMemoryCollabHub`、`YjsCollabAdapter`、在线 Presence 与软锁 | 远端变更不污染本地撤销栈 |
| **`@topo/export-svg`** | 矢量 SVG 导出 | 四层语义 `<g>`、`<defs>` 符号复用、`escapeXml` 防 XSS | 零 DOM，支持 Node 服务端导出 |
| **`@topo/export-png`** | 流式 PNG 导出 | 水平条带 + 列切片单 zlib 流编码、pHYs DPI 元数据、超限自动钳位 | 防万级大图 OOM |
