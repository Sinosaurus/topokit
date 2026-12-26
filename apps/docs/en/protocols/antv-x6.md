# AntV X6 Adapter (`@kaiyangjs/adapter-x6`)

`@kaiyangjs/adapter-x6` is Kaiyang's official **standalone AntV X6 protocol and API adapter**, completely decoupled from `@kaiyangjs/core` and `@kaiyangjs/vue`. Existing AntV X6 projects can install this package on demand to drive Kaiyang using familiar X6 JSON schemas, Graph APIs, and Cell proxies—while gaining WebGL2/Canvas2D 10k-node rendering, multi-dimensional zones, Yjs collaboration, and streaming export.

## Installation

```bash
pnpm add @kaiyangjs/adapter-x6
```

## Core Exports

| Export                                                          | Layer           | Purpose                                                                                                            |
| :-------------------------------------------------------------- | :-------------- | :----------------------------------------------------------------------------------------------------------------- |
| `x6ProtocolAdapter`                                             | Data            | Standard `TopoProtocolAdapter` implementation for use with `loadWithProtocolAdapter` / `exportWithProtocolAdapter` |
| `fromX6JSON` / `toX6JSON`                                       | Data            | Pure bidirectional lossless conversion between X6 `cells`/`nodes`/`edges` and native `TopoDocument`                |
| `createX6GraphAdapter(engine)`                                  | Headless Engine | Wraps `TopoEngineInstance` with X6-compatible graph methods (`X6GraphAdapter`)                                     |
| `createX6ViewAdapter(topoViewRef)`                              | View Component  | Zero-Vue-dependency wrapper around `<TopoView ref="topoRef" />`, adding zoom, pan, center, and coordinate methods  |
| `createX6NodeProxy` / `createX6EdgeProxy` / `createX6CellProxy` | Element Proxy   | On-demand lightweight chainable proxies (`position()`, `resize()`, `attr()`, `setLabels()`, etc.)                  |

## Quick Start

### 1. Using `createX6ViewAdapter` with `<TopoView>`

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

  // 1. Load X6 JSON directly (supports nodes/edges or mixed cells arrays)
  graph.fromJSON({
    nodes: [
      {
        id: 'n1',
        shape: 'router',
        x: 120,
        y: 200,
        width: 140,
        height: 60,
        label: 'Core Router',
        data: { ip: '10.0.0.1' },
        ports: {
          items: [{ id: 'p-right', group: 'right' }],
        },
        attrs: {
          body: { fill: '#1e293b', stroke: '#38bdf8', strokeWidth: 2, rx: 10 },
          label: { fill: '#f8fafc', fontSize: 13 },
        },
      },
      { id: 'n2', shape: 'switch', x: 420, y: 200, width: 140, height: 60, label: 'Agg Switch' },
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

  // 2. Atomic batch update (single undo step)
  graph.batchUpdate('add-branch', () => {
    graph!.addNode({ id: 'n3', shape: 'server', x: 720, y: 200, label: 'App Server' });
    graph!.addEdge({ id: 'e2', source: 'n2', target: 'n3' });
  });

  // 3. Chainable Cell proxies
  const node = graph.wrapNode('n3');
  node?.position(740, 220).resize(160, 64).attr('body/stroke', '#f59e0b').setData({ role: 'app' });

  const edge = graph.wrapEdge('e2');
  edge
    ?.setLabels(['100GE'])
    .setVertices([{ x: 580, y: 170 }])
    .attr('line/strokeDasharray', '6 4');

  // 4. X6 viewport control
  graph.zoomToFit({ padding: 40 });
}
</script>

<template>
  <TopoView ref="topoRef" @ready="onReady" />
</template>
```

### 2. Headless Mode (Node / Worker) with `createX6GraphAdapter`

```ts
import { createTopoEngine } from '@kaiyangjs/core';
import { createX6GraphAdapter } from '@kaiyangjs/adapter-x6';

const engine = createTopoEngine();
const graph = createX6GraphAdapter(engine);

graph.fromJSON({
  nodes: [
    { id: 'a', x: 0, y: 0, label: 'Ingress Gateway' },
    { id: 'b', x: 240, y: 0, label: 'Core Service' },
  ],
  edges: [{ id: 'e1', source: 'a', target: 'b' }],
});

const path = graph.getShortestPath('a', 'b'); // ['a', 'b']
const x6Json = graph.toJSON(); // { cells, nodes, edges }
```

## Bidirectional Field Mapping

| X6 Protocol Field                                     | Kaiyang Mapping                                | Notes                                                                                       |
| :---------------------------------------------------- | :--------------------------------------------- | :------------------------------------------------------------------------------------------ |
| Node `shape` / `type`                                 | `NodeRecord.type`                              | Defaults to `'device-card'`                                                                 |
| Node `x`/`y` or `position: { x, y }`                  | `view.positions[id]`                           | Written to active view coordinates                                                          |
| Node `width`/`height` or `size`                       | `node.attrs.size`                              | Syncs node frame dimensions                                                                 |
| Node `data`                                           | `node.attrs`                                   | Merged with extended attributes and round-tripped                                           |
| Node `parent` / `groupId`, `zIndex`                   | `node.groupId`, `node.zIndex`                  | Group membership and z-order                                                                |
| Node `ports` (array or `{ groups, items }`)           | `node.ports`                                   | Infers `top`/`right`/`bottom`/`left` from group names                                       |
| Node `attrs.body` / `attrs.label`                     | `styles.overrides[id]`                         | Maps `fill`, `stroke`, `strokeWidth`, `rx`, `textColor`, `fontSize`                         |
| Edge `source` / `target` (string or `{ cell, port }`) | `edge.source/target` + `sourcePort/targetPort` | Resolves port bindings automatically                                                        |
| Edge `vertices`, `router`, `connector`                | `view.edgeRoutes[id]`                          | `vertices` → `manual-bends`; `manhattan/orth/metro` → `orthogonal`; `smooth` → `auto-curve` |
| Edge `labels`                                         | `edge.attrs.labels` + `edge.label`             | Supports strings, X6 `attrs.label/rect`, and `EdgeLabelSpec`                                |
| Edge `attrs.line`                                     | `styles.overrides[id]`                         | Maps `edgeColor`, `edgeWidth`, `edgeDash`, `arrowSource`, `arrowTarget`                     |

## Adapter API Reference

### 1. Graph Methods (`createX6GraphAdapter` & `createX6ViewAdapter`)

| Group                     | Methods                                                                                                                                                                                                                                      |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CRUD**                  | `addNode`, `addNodes`, `removeNode`, `addEdge`, `addEdges`, `removeEdge`, `addCell`, `addCells`, `removeCell`, `removeCells`, `clearCells`, `resetCells`                                                                                     |
| **Query & Hit**           | `hasCell`, `getCellById`, `getCells`, `getCellCount`, `getNodes`, `getEdges`, `isNode`, `isEdge`, `getNodesInArea`, `getNodesFromPoint`                                                                                                      |
| **Traversal & Paths**     | `getConnectedEdges`, `getIncomingEdges`, `getOutgoingEdges`, `getNeighbors`, `getPredecessors`, `getSuccessors`, `getRootNodes`, `getLeafNodes`, `isRootNode`, `isLeafNode`, `isNeighbor`, `isPredecessor`, `isSuccessor`, `getShortestPath` |
| **Serialization & Batch** | `fromJSON`, `toJSON`, `batchUpdate`                                                                                                                                                                                                          |
| **Selection**             | `select`, `unselect`, `resetSelection`, `cleanSelection`, `isSelected`, `getSelectedCells`, `getSelectedCellCount`                                                                                                                           |
| **History & Z-Order**     | `undo`, `redo`, `canUndo`, `canRedo`, `cleanHistory`, `toFront`, `toBack`                                                                                                                                                                    |
| **Events**                | `on`, `off`, `once`                                                                                                                                                                                                                          |
| **Proxies**               | `wrapCell(id)`, `wrapNode(id)`, `wrapEdge(id)`                                                                                                                                                                                               |

### 2. Viewport & Coordinates (`createX6ViewAdapter`)

| Group            | Methods                                                                                                                           |
| :--------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| **Zoom & Fit**   | `zoom(factor?, opts?)`, `zoomTo(factor, opts?)`, `zoomToFit(opts?)`                                                               |
| **Pan & Center** | `translate(tx?, ty?)`, `translateBy(dx, dy)`, `centerContent(opts?)`, `centerPoint(x?, y?, opts?)`, `centerCell(cellOrId, opts?)` |
| **Coordinates**  | `clientToLocal(x, y?)`, `localToClient(x, y?)` (accepts `(x, y)` or `({ x, y })`)                                                 |

### 3. Cell / Node / Edge Proxies

Created lazily via `graph.wrapNode(id)`, `graph.wrapEdge(id)`, or `graph.wrapCell(id)` to avoid GC pressure on 10k-node graphs:

- **Common Cell**: `id`, `shape`, `isNode()`, `isEdge()`, `getData()`, `setData(data, { overwrite? })`, `attr(path?, value?)`, `setAttrs(attrs)`, `prop(path?, value?)`, `getZIndex()`, `setZIndex(z)`, `toFront()`, `toBack()`, `getParentId()`, `remove()`, `toJSON()`
- **Node**: `position(x?, y?)`, `getPosition()`, `setPosition(x, y?)`, `translate(tx, ty)`, `size(w?, h?)`, `getSize()`, `setSize(w, h?)`, `resize(w, h)`, `getBBox()`, `getLabel()`, `setLabel(label)`, `getPorts()`, `addPort(port)`, `removePort(portId)`
- **Edge**: `getSource()`, `getTarget()`, `getSourceCellId()`, `getTargetCellId()`, `setSource(ep)`, `setTarget(ep)`, `getVertices()`, `setVertices(pts)`, `insertVertex(pt, index?)`, `removeVertexAt(index)`, `getLabels()`, `setLabels(labels)`, `appendLabel(label)`, `removeLabelAt(index)`, `getRouter()`, `setRouter(router)`, `getConnector()`, `setConnector(connector)`

## Performance Notes & Known Differences

- **Bulk mutations**: Prefer `fromJSON`, `addNodes`/`addCells`, or wrap multiple calls in `batchUpdate('init', () => { ... })`.
- **High-frequency telemetry**: Use `engine.liveMetrics.patch(...)` for sub-second alarms/metrics to avoid bloating the undo stack.
- **Custom HTML/Vue nodes**: Instead of `foreignObject` DOM nodes (which stall at 10k scale), use declarative `NodeTemplateDefinition` rendered natively in Canvas2D/WebGL2, and mount interactive overlays in `<TopoView>`'s `#popover` / `#overlay` slots.
- **Multi-view & collaboration**: All adapter mutations go through standard `AtomicOp` transactions, automatically supporting undo/redo, Yjs sync, and business zones.
