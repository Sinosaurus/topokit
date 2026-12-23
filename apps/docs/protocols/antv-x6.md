# AntV X6 适配器（`@nova-cbb/topo-adapter-x6`）

`@nova-cbb/topo-adapter-x6` 是 TopoKit 官方提供的**独立 AntV X6 协议与 API 适配器包**，已与 `@nova-cbb/topo-core` 和 `@nova-cbb/topo-vue` 完全解耦。现有 [AntV X6](https://x6.antv.antgroup.com/zh/api/graph/graph/) 项目只需按需安装此包，即可用熟悉的 X6 数据协议、Graph API 与 Cell 代理驱动 TopoKit，同时享有 WebGL2/Canvas2D 万级节点渲染、多维分区、Yjs 实时协同与流式导出能力。

## 安装

```bash
pnpm add @nova-cbb/topo-adapter-x6
```

## 核心入口总览

| 导出函数 / 对象                                                 | 适用层     | 用途                                                                                                                      |
| :-------------------------------------------------------------- | :--------- | :------------------------------------------------------------------------------------------------------------------------ |
| `x6ProtocolAdapter`                                             | 数据层     | 实现 `TopoProtocolAdapter` 契约的标准 X6 适配器，可配合 `loadWithProtocolAdapter` / `exportWithProtocolAdapter` 使用      |
| `fromX6JSON` / `toX6JSON`                                       | 数据层     | 纯函数：将 X6 `cells` / `nodes` / `edges` 与原生 `TopoDocument` 双向无损转换                                              |
| `createX6GraphAdapter(engine)`                                  | 无头引擎层 | 包装 `TopoEngineInstance`，返回具备全部 X6 同名图操作方法的 `X6GraphAdapter`                                              |
| `createX6ViewAdapter(topoViewRef)`                              | 视图组件层 | 零 Vue 依赖，包装 `<TopoView ref="topoRef" />` 暴露实例，在 `X6GraphAdapter` 基础上补充视口缩放、平移、居中与坐标换算方法 |
| `createX6NodeProxy` / `createX6EdgeProxy` / `createX6CellProxy` | 元素代理层 | 按需为单个节点/边创建轻量 X6 实例代理（链式调用 `position()`、`resize()`、`attr()`、`setLabels()` 等）                    |

## 快速上手

### 1. 在 `<TopoView>` 中使用 `createX6ViewAdapter`

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { TopoView } from '@nova-cbb/topo-vue';
import { createX6ViewAdapter, type TopoX6ViewAdapter } from '@nova-cbb/topo-adapter-x6';

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
let graph: TopoX6ViewAdapter | null = null;

function onReady() {
  if (!topoRef.value) return;
  graph = createX6ViewAdapter(topoRef.value);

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

  // 2. 批量事务操作（一次 undo 即可整体回滚）
  graph.batchUpdate('add-branch', () => {
    graph!.addNode({ id: 'n3', shape: 'server', x: 720, y: 200, label: '应用服务器' });
    graph!.addEdge({ id: 'e2', source: 'n2', target: 'n3' });
  });

  // 3. 使用 Cell 实例代理进行链式属性修改
  const node = graph.wrapNode('n3');
  node?.position(740, 220).resize(160, 64).attr('body/stroke', '#f59e0b').setData({ role: 'app' });

  const edge = graph.wrapEdge('e2');
  edge
    ?.setLabels(['100GE'])
    .setVertices([{ x: 580, y: 170 }])
    .attr('line/strokeDasharray', '6 4');

  // 4. X6 同名视口控制
  graph.zoomToFit({ padding: 40 });
}
</script>

<template>
  <TopoView ref="topoRef" @ready="onReady" />
</template>
```

### 2. 无头模式（Node / Worker）使用 `createX6GraphAdapter`

```ts
import { createTopoEngine } from '@nova-cbb/topo-core';
import { createX6GraphAdapter } from '@nova-cbb/topo-adapter-x6';

const engine = createTopoEngine();
const graph = createX6GraphAdapter(engine);

graph.fromJSON({
  nodes: [
    { id: 'a', x: 0, y: 0, label: '入口网关' },
    { id: 'b', x: 240, y: 0, label: '核心服务' },
  ],
  edges: [{ id: 'e1', source: 'a', target: 'b' }],
});

const path = graph.getShortestPath('a', 'b'); // ['a', 'b']
const x6Json = graph.toJSON(); // { cells, nodes, edges }
```

## 节点与连线协议双向映射表

| X6 协议字段                                          | TopoKit 内部映射                               | 说明                                                                                        |
| :--------------------------------------------------- | :--------------------------------------------- | :------------------------------------------------------------------------------------------ |
| 节点 `shape` / `type`                                | `NodeRecord.type`                              | 两者互通，缺省回退 `'device-card'`                                                          |
| 节点 `x` / `y` 或 `position: { x, y }`               | `view.positions[id]`                           | 写入当前激活视图坐标                                                                        |
| 节点 `width` / `height` 或 `size: { width, height }` | `node.attrs.size`                              | 自动同步节点外框尺寸                                                                        |
| 节点 `data`                                          | `node.attrs`                                   | 与扩展属性合并，导出时同步回填                                                              |
| 节点 `parent` / `groupId`、`zIndex`                  | `node.groupId`、`node.zIndex`                  | 群组归属与层级顺序                                                                          |
| 节点 `ports`（数组或 `{ groups, items }`）           | `node.ports`                                   | 自动按 group 名称推导 `top`/`right`/`bottom`/`left`                                         |
| 节点 `attrs.body` / `attrs.label`                    | `styles.overrides[id]`                         | 映射 `fill`、`stroke`、`strokeWidth`、`rx`、`textColor`、`fontSize`                         |
| 边 `source` / `target`（字符串或 `{ cell, port }`）  | `edge.source/target` + `sourcePort/targetPort` | 自动解析端口绑定                                                                            |
| 边 `vertices`、`router`、`connector`                 | `view.edgeRoutes[id]`                          | `vertices` → `manual-bends`；`manhattan/orth/metro` → `orthogonal`；`smooth` → `auto-curve` |
| 边 `labels`                                          | `edge.attrs.labels` + `edge.label`             | 同时支持字符串、X6 `attrs.label/rect` 与 TopoKit `EdgeLabelSpec`                            |
| 边 `attrs.line`                                      | `styles.overrides[id]`                         | 映射 `edgeColor`、`edgeWidth`、`edgeDash`、`arrowSource`、`arrowTarget`                     |

## 适配器 API 清单

### 1. 图模型方法（`createX6GraphAdapter` / `createX6ViewAdapter` 通用）

| 分组               | 支持的方法                                                                                                                                                                                                                                   |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **增删改（CRUD）** | `addNode`、`addNodes`、`removeNode`、`addEdge`、`addEdges`、`removeEdge`、`addCell`、`addCells`、`removeCell`、`removeCells`、`clearCells`、`resetCells`                                                                                     |
| **查询与命中**     | `hasCell`、`getCellById`、`getCells`、`getCellCount`、`getNodes`、`getEdges`、`isNode`、`isEdge`、`getNodesInArea`、`getNodesFromPoint`                                                                                                      |
| **图遍历与路径**   | `getConnectedEdges`、`getIncomingEdges`、`getOutgoingEdges`、`getNeighbors`、`getPredecessors`、`getSuccessors`、`getRootNodes`、`getLeafNodes`、`isRootNode`、`isLeafNode`、`isNeighbor`、`isPredecessor`、`isSuccessor`、`getShortestPath` |
| **序列化与批处理** | `fromJSON`、`toJSON`、`batchUpdate`                                                                                                                                                                                                          |
| **选区管理**       | `select`、`unselect`、`resetSelection`、`cleanSelection`、`isSelected`、`getSelectedCells`、`getSelectedCellCount`                                                                                                                           |
| **历史与层级**     | `undo`、`redo`、`canUndo`、`canRedo`、`cleanHistory`、`toFront`、`toBack`                                                                                                                                                                    |
| **事件监听**       | `on`、`off`、`once`                                                                                                                                                                                                                          |
| **实例代理获取**   | `wrapCell(id)`、`wrapNode(id)`、`wrapEdge(id)`                                                                                                                                                                                               |

### 2. 视口变换与坐标系（`createX6ViewAdapter` 专有）

| 分组           | 支持的方法                                                                                                                        |
| :------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| **缩放与适配** | `zoom(factor?, opts?)`、`zoomTo(factor, opts?)`、`zoomToFit(opts?)`                                                               |
| **平移与居中** | `translate(tx?, ty?)`、`translateBy(dx, dy)`、`centerContent(opts?)`、`centerPoint(x?, y?, opts?)`、`centerCell(cellOrId, opts?)` |
| **坐标系换算** | `clientToLocal(x, y?)`、`localToClient(x, y?)`（支持 `(x, y)` 与 `({ x, y })` 两种入参）                                          |

### 3. Cell / Node / Edge 实例代理方法

通过 `graph.wrapNode(id)`、`graph.wrapEdge(id)` 或 `graph.wrapCell(id)` 按需获取，避免万级图提前实例化大量代理对象造成 GC 压力：

- **通用 Cell**：`id`、`shape`、`isNode()`、`isEdge()`、`getData()`、`setData(data, { overwrite? })`、`attr(path?, value?)`、`setAttrs(attrs)`、`prop(path?, value?)`、`getZIndex()`、`setZIndex(z)`、`toFront()`、`toBack()`、`getParentId()`、`remove()`、`toJSON()`
- **Node 专属**：`position(x?, y?)`、`getPosition()`、`setPosition(x, y?)`、`translate(tx, ty)`、`size(w?, h?)`、`getSize()`、`setSize(w, h?)`、`resize(w, h)`、`getBBox()`、`getLabel()`、`setLabel(label)`、`getPorts()`、`addPort(port)`、`removePort(portId)`
- **Edge 专属**：`getSource()`、`getTarget()`、`getSourceCellId()`、`getTargetCellId()`、`setSource(ep)`、`setTarget(ep)`、`getVertices()`、`setVertices(pts)`、`insertVertex(pt, index?)`、`removeVertexAt(index)`、`getLabels()`、`setLabels(labels)`、`appendLabel(label)`、`removeLabelAt(index)`、`getRouter()`、`setRouter(router)`、`getConnector()`、`setConnector(connector)`

## 性能与已知差异说明

- **批量写入**：大量增删请使用 `fromJSON`、`addNodes` / `addCells`，或将多次调用包在 `batchUpdate('init', () => { ... })` 中合并为单次事务。
- **高频实时监控**：告警闪烁、流量跳动等每秒多次刷新的指标，请使用 TopoKit 原生旁路通道 `engine.liveMetrics.patch(...)`，避免污染撤销栈。
- **自定义 HTML / Vue 节点**：X6 通过 `foreignObject` 嵌入 DOM 在万级图下易卡顿；TopoKit 采用声明式 JSON 模板（`NodeTemplateDefinition`）直出 Canvas2D / WebGL2，局部交互卡片请使用 `<TopoView>` 的 `#popover` / `#overlay` 插槽。
- **多视图与协同**：通过适配器写入的所有变更均走标准 `AtomicOp` 事务，自动享有撤销重做、Yjs 协同同步与多维业务分区能力。
