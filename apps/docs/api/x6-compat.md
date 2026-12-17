# AntV X6 兼容层与迁移指南

TopoKit 提供了一套**零侵入、内核之上的 AntV X6 兼容层**（Facade + 协议双向转换 + 轻量 Cell 实例代理），帮助现有 [AntV X6](https://x6.antv.antgroup.com/zh/api/graph/graph/) 项目以极低成本迁移到 TopoKit，同时完整保留 TopoKit 的万级节点 WebGL2/Canvas2D 双后端渲染、多维分区视图、Yjs 实时协同与零 DOM 导出能力。

## 设计原理与性能说明

兼容层**不会重写** TopoKit 的底层 `TopoDocument` 数据模型，而是在现有引擎之上提供三层按需能力：

1. **同名 Graph API 门面（零额外包装开销）**：`addNode`、`getNeighbors`、`batchUpdate`、`select`、`undo`、`zoomToFit`、`clientToLocal` 等方法直接挂在 `TopoEngineInstance` 和 `<TopoView ref="graphRef" />` 上，内部直接转发至事务引擎、选区、历史栈和视口控制器。
2. **节点/边协议双向转换（仅在边界发生）**：调用 `fromJSON` / `addNode` / `addEdge` 时将 X6 格式实时归一化为原生 `TopoDocument`；一旦进入引擎，所有 60fps 渲染、拖拽、缩放、LOD 与空间拾取均走原生热路径，**渲染期零转换开销**。
3. **轻量 Cell / Node / Edge 实例代理（按需创建）**：默认 `getNodes()` / `getCellById()` 返回纯 JSON 数据记录（避免万级图创建大量类实例造成 GC 压力）；需要调用 X6 风格实例方法（如 `node.position()`、`node.attr('body/fill', ...)`、`edge.setLabels(...)`）时，通过 `graph.wrapNode(id)` / `graph.wrapEdge(id)` / `graph.wrapCell(id)` 按需获取轻量代理。

::: tip 万级大图性能最佳实践
- **批量写入**：大量增删请使用 `fromJSON`、`addNodes` / `addCells`，或将多次调用包在 `batchUpdate('init', () => { ... })` 中（合并为单次事务与单步撤销记录），避免在循环内逐条调用 `addNode`。
- **空间查询加速**：在 `<TopoView>` 实例上调用 `getNodesInArea` / `getNodesFromPoint` 会自动复用渲染管线的 `HybridSpatialIndex` 空间索引（$O(\log N)$），无需担心高频框选或命中查询。
- **高频实时监控**：告警闪烁、链路流量跳动等每秒多次刷新的数据，请使用 TopoKit 原生旁路通道 `engine.liveMetrics.patch(...)`，避免走 `fromJSON` / `setAttrs` 污染撤销栈。
:::

## 快速迁移示例

```ts
import { ref } from 'vue';
import type { TopoX6ViewMethods } from '@nova-cbb/topo-vue';

const graphRef = ref<TopoX6ViewMethods | null>(null);

function initTopology() {
  const graph = graphRef.value!;

  // 1. 直接加载 X6 格式数据（支持 nodes / edges 或混合 cells 数组）
  graph.fromJSON({
    nodes: [
      {
        id: 'n1',
        shape: 'router',
        x: 120,
        y: 200,
        width: 140,
        height: 60,
        label: '核心路由',
        data: { ip: '10.0.0.1' },
        ports: {
          items: [{ id: 'p-right', group: 'right' }],
        },
        attrs: {
          body: { fill: '#1e293b', stroke: '#38bdf8', strokeWidth: 2, rx: 10 },
          label: { fill: '#f8fafc', fontSize: 13 },
        },
      },
      { id: 'n2', shape: 'switch', x: 420, y: 200, width: 140, height: 60, label: '汇聚交换' },
    ],
    edges: [
      {
        id: 'e1',
        source: { cell: 'n1', port: 'p-right' },
        target: 'n2',
        router: 'manhattan',
        connector: 'rounded',
        labels: [{ attrs: { label: { text: '10GE' } }, position: 0.5 }],
        attrs: { line: { stroke: '#22c55e', strokeWidth: 2 } },
      },
    ],
  });

  // 2. 批量事务操作（一次 undo 可整体回滚）
  graph.batchUpdate('add-branch', () => {
    graph.addNode({ id: 'n3', shape: 'server', x: 720, y: 200, label: '应用服务器' });
    graph.addEdge({ id: 'e2', source: 'n2', target: 'n3' });
  });

  // 3. 使用 Cell 实例代理进行链式属性修改
  const node = graph.wrapNode('n3');
  node?.position(740, 220).resize(160, 64).attr('body/stroke', '#f59e0b').setData({ role: 'app' });

  const edge = graph.wrapEdge('e2');
  edge?.setLabels(['100GE']).setVertices([{ x: 580, y: 170 }]).attr('line/strokeDasharray', '6 4');

  // 4. X6 同名视口控制
  graph.zoomToFit({ padding: 40 });
}
```

## 节点与连线协议双向映射表

通过 `graph.fromJSON()` / `graph.toJSON()` 或纯函数 `fromX6JSON()` / `toX6JSON()`（由 `@nova-cbb/topo-core` 导出）完成双向转换：

| X6 协议字段 | TopoKit 内部映射 | 说明 |
| :--- | :--- | :--- |
| 节点 `shape` / `type` | `NodeRecord.type` | 两者互通，缺省回退 `'device-card'` |
| 节点 `x` / `y` 或 `position: { x, y }` | `view.positions[id]` | 写入当前激活视图坐标 |
| 节点 `width` / `height` 或 `size: { width, height }` | `node.attrs.size` | 自动同步节点外框尺寸 |
| 节点 `data` | `node.attrs` | 与扩展属性合并，导出时同步回填 |
| 节点 `parent` / `groupId`、`zIndex` | `node.groupId`、`node.zIndex` | 群组归属与层级顺序 |
| 节点 `ports`（数组或 `{ groups, items }`） | `node.ports` | 自动按 group 名称推导 `top`/`right`/`bottom`/`left` |
| 节点 `attrs.body` / `attrs.label` | `styles.overrides[id]` | 映射 `fill`、`stroke`、`strokeWidth`、`rx`、`textColor`、`fontSize` |
| 边 `source` / `target`（字符串或 `{ cell, port }`） | `edge.source/target` + `sourcePort/targetPort` | 自动解析端口绑定 |
| 边 `vertices`、`router`、`connector` | `view.edgeRoutes[id]` | `vertices` → `manual-bends`；`manhattan/orth/metro` → `orthogonal`；`smooth` → `auto-curve` |
| 边 `labels` | `edge.attrs.labels` + `edge.label` | 同时支持字符串、X6 `attrs.label/rect` 与 TopoKit `EdgeLabelSpec` |
| 边 `attrs.line` | `styles.overrides[id]` | 映射 `edgeColor`、`edgeWidth`、`edgeDash`、`arrowSource`、`arrowTarget` |

## Graph 同名 API 清单

### 1. 元素增删改与查询（内核与 `<TopoView>` 通用）

| 分组 | 支持的方法 |
| :--- | :--- |
| **增删改（CRUD）** | `addNode`、`addNodes`、`removeNode`、`addEdge`、`addEdges`、`removeEdge`、`addCell`、`addCells`、`removeCell`、`removeCells`、`clearCells`、`resetCells` |
| **查询与命中** | `hasCell`、`getCellById`、`getCells`、`getCellCount`、`getNodes`、`getEdges`、`isNode`、`isEdge`、`getNodesInArea`、`getNodesFromPoint` |
| **图遍历与路径** | `getConnectedEdges`、`getIncomingEdges`、`getOutgoingEdges`、`getNeighbors`、`getPredecessors`、`getSuccessors`、`getRootNodes`、`getLeafNodes`、`isRootNode`、`isLeafNode`、`isNeighbor`、`isPredecessor`、`isSuccessor`、`getShortestPath` |
| **序列化与批处理** | `fromJSON`、`toJSON`、`batchUpdate` |
| **选区管理** | `select`、`unselect`、`resetSelection`、`cleanSelection`、`isSelected`、`getSelectedCells`、`getSelectedCellCount` |
| **历史与层级** | `undo`、`redo`、`canUndo`、`canRedo`、`cleanHistory`、`toFront`、`toBack` |
| **事件监听** | `on`、`off`、`once` |
| **实例代理获取** | `wrapCell(id)`、`wrapNode(id)`、`wrapEdge(id)` |

### 2. 视口变换与坐标系（`<TopoView>` 实例可用）

| 分组 | 支持的方法 |
| :--- | :--- |
| **缩放与比例** | `zoom(factor?, opts?)`、`zoomTo(factor, opts?)`、`zoomToFit(opts?)`、`zoomToRect(rect, opts?)`、`scale(sx?, sy?, ox?, oy?)` |
| **平移与居中** | `translate(tx?, ty?)`、`translateBy(dx, dy)`、`center(opts?)`、`centerContent(opts?)`、`centerPoint(x?, y?, opts?)`、`centerCell(cellOrId, opts?)` |
| **画布与内容包围盒** | `getGraphArea()`、`getContentArea()`、`getContentBBox()` |
| **坐标系换算** | `clientToLocal`、`localToClient`、`pageToLocal`、`localToPage`、`graphToLocal`、`localToGraph`（均支持 `(x, y)` 与 `({ x, y })` 两种入参） |

## Cell / Node / Edge 实例代理 API

通过 `graph.wrapNode(id)`、`graph.wrapEdge(id)` 或 `graph.wrapCell(id)` 获取（也可直接从 `@nova-cbb/topo-core` 导入 `createX6NodeProxy` / `createX6EdgeProxy` / `createX6CellProxy`）：

- **通用 Cell 方法**：`id`、`shape`、`isNode()`、`isEdge()`、`getData()`、`setData(data, { overwrite? })`、`attr(path?, value?)`、`setAttrs(attrs)`、`prop(path?, value?)`、`getZIndex()`、`setZIndex(z)`、`toFront()`、`toBack()`、`getParentId()`、`remove()`、`toJSON()`
- **Node 专属方法**：`position(x?, y?)`、`getPosition()`、`setPosition(x, y?)`、`translate(tx, ty)`、`size(w?, h?)`、`getSize()`、`setSize(w, h?)`、`resize(w, h)`、`getBBox()`、`getLabel()`、`setLabel(label)`、`getPorts()`、`addPort(port)`、`removePort(portId)`
- **Edge 专属方法**：`getSource()`、`getTarget()`、`getSourceCellId()`、`getTargetCellId()`、`setSource(ep)`、`setTarget(ep)`、`getVertices()`、`setVertices(pts)`、`insertVertex(pt, index?)`、`removeVertexAt(index)`、`getLabels()`、`setLabels(labels)`、`appendLabel(label)`、`removeLabelAt(index)`、`getRouter()`、`setRouter(router)`、`getConnector()`、`setConnector(connector)`

## 与原生 X6 的已知差异

1. **自定义 HTML / Vue 节点渲染**：X6 通过 `foreignObject` 嵌入 DOM 节点，在万级图下容易卡顿；TopoKit 采用声明式 JSON 模板（`NodeTemplateDefinition`）直接走 Canvas2D / WebGL2 合批绘制，仅在悬浮卡片/右键菜单等局部交互中使用 `<TopoView>` 的 `#popover` / `#overlay` 插槽。
2. **事件名对齐**：`graph.on/off/once` 复用 TopoKit 的强类型事件总线（`change`、`selection:change`、`viewport:change`、`history:change`、`element:click` 等），Vue 侧交互事件推荐使用 `<TopoView @node-click @badge-click @edge-create @contextmenu>`。
3. **多视图与协同能力**：通过兼容层写入的所有变更均走标准 `AtomicOp` 事务，自动享有撤销重做、Yjs 协同同步与多维业务分区（`zone:*`）能力。
