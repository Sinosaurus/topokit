# 06. AntV X6 独立适配器与自定义外部协议接入（Kaiyang 1.0.0-beta.0）

所有外部图协议仅在加载与导出边界完成一次性转换；运行期的 60fps WebGL2/Canvas2D 渲染、空间拾取、语义 LOD、撤销栈与多人协同均直接运行在原生 `TopoDocument` 热路径上，零渲染期转换开销。

## `@kaiyangjs/adapter-x6` 核心导出

- `fromX6JSON(x6Data, options?)` -> `TopoDocument`
- `toX6JSON(doc)` -> `{ cells, nodes, edges }`
- `x6ProtocolAdapter: TopoProtocolAdapter`（配合 `loadWithProtocolAdapter` / `exportWithProtocolAdapter` 使用）
- `createX6GraphAdapter(engine: TopoEngineInstance)` -> `X6GraphAdapter`（无头模式）
- `createX6ViewAdapter(topoViewRef)` -> `TopoX6ViewAdapter`（注意：**只接收 1 个参数** `<TopoView>` 实例引用，额外提供视口缩放、居中与坐标换算方法）
- `createX6NodeProxy` / `createX6EdgeProxy` / `createX6CellProxy`

## Vue 3 快速接入示例（`createX6ViewAdapter`）

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { TopoView } from '@kaiyangjs/vue';
import { createX6ViewAdapter, type TopoX6ViewAdapter } from '@kaiyangjs/adapter-x6';

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
let graph: TopoX6ViewAdapter | null = null;

function onReady() {
  if (!topoRef.value) return;
  graph = createX6ViewAdapter(topoRef.value);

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
        ports: { items: [{ id: 'p-right', group: 'right' }] },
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

  // 批量事务（一次 undo 整体回滚）
  graph.batchUpdate('add-branch', () => {
    graph!.addNode({ id: 'n3', shape: 'server', x: 720, y: 200, label: '应用服务器' });
    graph!.addEdge({ id: 'e2', source: 'n2', target: 'n3' });
  });

  // 按需获取轻量代理，支持链式调用
  graph.wrapNode('n3')?.position(740, 220).resize(160, 64).attr('body/stroke', '#f59e0b').setData({ role: 'app' });
  graph
    .wrapEdge('e2')
    ?.setLabels(['100GE'])
    .setVertices([{ x: 580, y: 170 }])
    .attr('line/strokeDasharray', '6 4');
  graph.zoomToFit({ padding: 40 });
}
</script>

<template>
  <div style="width: 100%; height: 600px">
    <TopoView ref="topoRef" @ready="onReady" />
  </div>
</template>
```

## X6 字段双向映射表

| X6 协议字段                                          | Kaiyang 内部映射                                                                                                        |
| :--------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| 节点 `shape` / `type`                                | `NodeRecord.type`（默认 `'device-card'`）                                                                               |
| 节点 `x`/`y` 或 `position`                           | `view.positions[id]`                                                                                                    |
| 节点 `width`/`height` 或 `size`                      | `node.attrs.size`                                                                                                       |
| 节点 `data`                                          | `node.attrs`                                                                                                            |
| 节点 `parent` / `zIndex`                             | `node.groupId` / `node.zIndex`                                                                                          |
| 节点 `ports`（数组或 `{ groups, items }`）           | `node.ports`                                                                                                            |
| 节点 `attrs.body` / `attrs.label`                    | `styles.overrides[id]`（`fill`、`stroke`、`strokeWidth`、`rx`、`textColor`、`fontSize`）                                |
| 边 `source` / `target`（`string \| { cell, port }`） | `edge.source/target` + `sourcePort/targetPort`                                                                          |
| 边 `vertices` / `router` / `connector`               | `view.edgeRoutes[id]`（`vertices` -> `manual-bends`，`manhattan/orth/metro` -> `orthogonal`，`smooth` -> `auto-curve`） |
| 边 `attrs.line`                                      | `styles.overrides[id]`（`edgeColor`、`edgeWidth`、`edgeDash`、`arrowSource`、`arrowTarget`）                            |

## 适配器方法分组清单

- **增删改（CRUD）**：`addNode`、`addNodes`、`removeNode`、`addEdge`、`addEdges`、`removeEdge`、`addCell`、`addCells`、`removeCell`、`removeCells`、`clearCells`、`resetCells`
- **查询与命中**：`hasCell`、`getCellById`、`getCells`、`getCellCount`、`getNodes`、`getEdges`、`isNode`、`isEdge`、`getNodesInArea`、`getNodesFromPoint`
- **图遍历与路径**：`getConnectedEdges`、`getIncomingEdges`、`getOutgoingEdges`、`getNeighbors`、`getPredecessors`、`getSuccessors`、`getRootNodes`、`getLeafNodes`、`isRootNode`、`isLeafNode`、`isNeighbor`、`isPredecessor`、`isSuccessor`、`getShortestPath`
- **序列化与事务**：`fromJSON`、`toJSON`、`batchUpdate`
- **选区/历史/层级/事件**：`select`、`unselect`、`resetSelection`、`cleanSelection`、`isSelected`、`getSelectedCells`、`getSelectedCellCount`、`undo`、`redo`、`canUndo`、`canRedo`、`cleanHistory`、`toFront`、`toBack`、`on`、`off`、`once`
- **元素代理**：`wrapCell(id)`、`wrapNode(id)`、`wrapEdge(id)`
- **View 适配器专有视口方法**：`zoom`、`zoomTo`、`zoomToFit`、`translate`、`translateBy`、`centerContent`、`centerPoint`、`centerCell`、`clientToLocal`、`localToClient`

## 自定义外部协议适配器（`TopoProtocolAdapter`）

接入 AntV G6、Cytoscape、GoJS 或后端私有 CMDB JSON 时，只需实现 `TopoProtocolAdapter<TInput, TOutput, TOptions>`：

```ts
import type { TopoDocument } from '@kaiyangjs/core';
import { loadWithProtocolAdapter, exportWithProtocolAdapter, type TopoProtocolAdapter } from '@kaiyangjs/adapter-x6';

export interface TopoProtocolAdapterContract<TInput, TOutput = TInput, TOptions = Record<string, unknown>> {
  readonly id: string;
  readonly name: string;
  fromProtocol(data: TInput, options?: TOptions): TopoDocument;
  toProtocol(doc: TopoDocument): TOutput;
  canHandle?(data: unknown): data is TInput;
}
```
