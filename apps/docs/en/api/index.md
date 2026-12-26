# API Overview & Lifecycle

Kaiyang cleanly separates its **headless graph microkernel (`@kaiyangjs/core`)**, **Vue 3 view component (`@kaiyangjs/vue`)**, and **modular algorithm/plugin ecosystem**. Use this page as a global API map covering instantiation, document loading, runtime mutations, and teardown.

## External Protocols & AntV X6 Adapter

External graph formats are decoupled from the core via **`@kaiyangjs/adapter-x6`** (providing `x6ProtocolAdapter`, `createX6GraphAdapter`, `createX6ViewAdapter`, and lightweight Cell/Node/Edge proxies) and the generic `TopoProtocolAdapter` contract. See [External Protocols](/en/protocols/) and [AntV X6 Adapter](/en/protocols/antv-x6).

| Capability                      | Compatible Methods                                                                                                                                                                                                                                                                                              | Reference                                                 |
| :------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------- |
| **CRUD (Cell / Node / Edge)**   | `addNode` / `addNodes` / `removeNode` / `addEdge` / `addEdges` / `removeEdge` / `addCell` / `addCells` / `removeCell` / `removeCells` / `clearCells` / `resetCells`                                                                                                                                             | [Nodes, Ports & Badges](/en/api/node)                     |
| **Query & Spatial Hit**         | `hasCell` / `getCellById` / `getCells` / `getCellCount` / `getNodes` / `getEdges` / `isNode` / `isEdge` / `getNodesInArea` / `getNodesFromPoint`                                                                                                                                                                | [Headless Engine Core](/en/api/engine-core)               |
| **Traversal & Paths**           | `getConnectedEdges` / `getIncomingEdges` / `getOutgoingEdges` / `getNeighbors` / `getPredecessors` / `getSuccessors` / `getRootNodes` / `getLeafNodes` / `isRootNode` / `isLeafNode` / `isNeighbor` / `isPredecessor` / `isSuccessor` / `getShortestPath`                                                       | [Layouts & Plugins](/en/api/layout-and-plugins)           |
| **Serialization & Batch**       | `fromJSON` / `toJSON` / `batchUpdate` (`fromX6JSON` / `toX6JSON`)                                                                                                                                                                                                                                               | [Headless Engine Core](/en/api/engine-core)               |
| **Viewport & Coordinates**      | `zoom` / `zoomTo` / `zoomToFit` / `zoomToRect` / `scale` / `translate` / `translateBy` / `center` / `centerContent` / `centerPoint` / `centerCell` / `getGraphArea` / `getContentArea` / `getContentBBox` / `clientToLocal` / `localToClient` / `pageToLocal` / `localToPage` / `graphToLocal` / `localToGraph` | [Viewport & Coordinates](/en/api/viewport-and-coordinate) |
| **Selection, History & Events** | `select` / `unselect` / `resetSelection` / `cleanSelection` / `isSelected` / `getSelectedCells` / `getSelectedCellCount` / `undo` / `redo` / `canUndo` / `canRedo` / `cleanHistory` / `toFront` / `toBack` / `on` / `off` / `once`                                                                              | [Headless Engine Core](/en/api/engine-core)               |
| **Groups & Zones**              | `group.create` / `group.toggle` / `drillDownGroup` / `zone.switchDimension`                                                                                                                                                                                                                                     | [Groups & Zones](/en/api/group-and-zone)                  |
| **Styling, Lenses & Themes**    | `attrs.body` / `attrs.label` / `attrs.line` mapping + `style.setOverride` / `lenses`                                                                                                                                                                                                                            | [Styling & Themes](/en/api/style-and-theme)               |

## Engine & Component Lifecycle

Every topology instance—whether mounted via `<TopoView>` or created headlessly with `createTopoEngine()`—passes through **6 lifecycle stages**:

<LifecycleDiagram />

### Stage Breakdown

| Stage                               | Entry Point                                                                         | Key Internal Actions                                                                                                                      | Events / Hooks                                                                                                            |
| :---------------------------------- | :---------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| **1. Creation & Plugin Activation** | `createTopoEngine(options)` or `<TopoView>` `onMounted`                             | Register domain-pack templates, zone dimensions, encodings & themes; run `plugin.setup(ctx)` in `pre → normal → post` order               | `plugin.setup(ctx)`                                                                                                       |
| **2. Document Load & Validation**   | `engine.load(doc)` or `<TopoView :document="doc">`                                  | Deep-clone document, merge domain-pack rules, validate acyclic groups & semantics (`validateDocumentSemantic`), reset history & selection | `history:change`                                                                                                          |
| **3. Canvas Mount & Ready**         | `<TopoView>` mounted                                                                | Initialize WebGL2 / Canvas2D pipeline, start `ResizeObserver` / `IntersectionObserver`, run initial `fitView()`                           | `@ready(engine)`, `@backend-change`                                                                                       |
| **4. Runtime Updates & Telemetry**  | `engine.execute(...)` / `engine.transaction(...)` / `engine.liveMetrics.patch(...)` | Commit validated transactions to snapshot & undo stack with incremental redraw; `liveMetrics` bypasses history & revision                 | `change`, `history:change`, `selection:change`, `viewport:change`, `group:phase`, `zone:dimension-change`, `theme:change` |
| **5. Extensions, Collab & Export**  | `@kaiyangjs/layout`, `plugin-*`, `collab-yjs`, `export-*`                           | Commit layout positions via `node.setPosition`; merge remote CRDT deltas as `origin: 'remote'`; stream SVG/PNG export                     | `collab:status`, `presence:change`, `layout:progress`, `layout:done`                                                      |
| **6. Disposal & Cleanup**           | `<TopoView>` `onBeforeUnmount` or `engine.dispose()`                                | Unbind listeners & observers; release WebGL2 context & caches; dispose plugins in reverse order; clear `events` & `history`               | `plugin.dispose()`                                                                                                        |

::: tip When is it safe to call Engine APIs?
In Vue components, wait for `<TopoView @ready="onReady" />` before calling `engine.execute(...)`, `engine.events.on(...)`, or attaching collaboration adapters. Inside `<TopoView>` slots, use [`useTopoEngine()`](/en/api/topo-view).
:::

## Task Quick Reference

| Goal                                               | Recommended API                                                                        | Reference                                                 |
| :------------------------------------------------- | :------------------------------------------------------------------------------------- | :-------------------------------------------------------- |
| Fit view, focus node, zoom & coordinate conversion | `topoRef.fitView()` / `focusNode(id)` / `zoomToCenter(zoom)` / `setCamera`             | [Viewport & Coordinates](/en/api/viewport-and-coordinate) |
| CRUD nodes, custom sizing, badges & ports          | `engine.execute('graph.applyPatch', ...)` / `@node-click` / `@badge-click`             | [Nodes, Ports & Badges](/en/api/node)                     |
| Move or pin node positions                         | `node.move` / `node.setPosition` / `node.pin`                                          | [Nodes API](/en/api/node)                                 |
| Edge routing, arrows, width scale & flow animation | `edge.setRoute` / `style.setOverride` / `:edge-width-scale` / `:flow-animation`        | [Edges API](/en/api/edge)                                 |
| Create, collapse, drill down groups & switch zones | `group.create` / `group.toggle` / `drillDownGroup` / `zone.switchDimension`            | [Groups & Zones](/en/api/group-and-zone)                  |
| Style overrides, classes, lenses & custom themes   | `style.setOverride` / `style.assignClass` / `engine.theme.register`                    | [Styling & Themes](/en/api/style-and-theme)               |
| Undo/redo & zero-history live telemetry            | `engine.history.undo()` / `engine.liveMetrics.patch({ nodes, edges })`                 | [Headless Engine Core](/en/api/engine-core)               |
| Layouts, pathfinding, collaboration & export       | `runDocumentLayout` / `findKShortestPaths` / `YjsCollabAdapter` / `exportFullGraphPng` | [Layouts & Plugins](/en/api/layout-and-plugins)           |

## All 16 Modular Packages

| Package                               | Role                       | Typical Use                                                                                         | Notes                              |
| :------------------------------------ | :------------------------- | :-------------------------------------------------------------------------------------------------- | :--------------------------------- |
| **`@kaiyangjs/core`**                 | Engine Microkernel         | Document protocol, transactions, undo stack, styling, groups/zones, Diff, LiveMetrics, i18n         | Zero-DOM (Browser / Worker / Node) |
| **`@kaiyangjs/scene`**                | Geometry & Scene Graph     | Parallel/orthogonal/bend routing, BVH spatial index, semantic LOD, primitives                       | Framework-agnostic pure TS         |
| **`@kaiyangjs/canvas`**               | Dual-Backend Renderer      | WebGL2 instanced & Canvas2D renderers, hit-testing, overlays, animations                            | DOM / Canvas rendering layer       |
| **`@kaiyangjs/adapter-kit`**          | Framework Bridge           | Shallow-diff props sync, controlled selection, GL quota management                                  | Shared by Vue/React adapters       |
| **`@kaiyangjs/adapter-x6`**           | AntV X6 Adapter            | Bidirectional X6 JSON conversion, Graph/View adapters & `TopoProtocolAdapter`                       | Zero-Vue, opt-in                   |
| **`@kaiyangjs/vue`**                  | Vue 3 Component            | `<TopoView>`, full gestures, keyboard shortcuts, `useTopo*` composables                             | Peer dep: `vue >= 3.3`             |
| **`@kaiyangjs/layout`**               | Deterministic Layouts      | `dagre`, `elk-layered`, `grid`, `force`, `circular`, `concentric`, `radial`, subgraph & incremental | Zero-DOM, Web Worker ready         |
| **`@kaiyangjs/preset-itnet`**         | IT Ops Domain Pack         | Device cards, SVG icons, security/subnet/type zones & i18n dictionary                               | Out-of-the-box IT preset           |
| **`@kaiyangjs/plugin-pathfinder`**    | Pathfinding & Search       | N-hop neighborhood, Yen's K-shortest paths, multi-field search, auto-expand plan                    | Pure functions + plugin            |
| **`@kaiyangjs/plugin-legend-filter`** | Dynamic Legend & Filter    | Auto-counted legends from encodings, ReDoS-safe regex filter                                        | $O(                                | V   | +   | E   | )$ live filtering |
| **`@kaiyangjs/plugin-minimap`**       | Minimap Plugin             | World bounds projection & click/drag camera sync                                                    | Lightweight overlay                |
| **`@kaiyangjs/plugin-ai-layout`**     | Private Intranet AI Layout | Bidirectional pseudonymization, public-net circuit breaker, `AiLayoutPlan`                          | Zero public data leakage           |
| **`@kaiyangjs/plugin-tactical-plot`** | Tactical Plotting Plugin   | 8 vector markup primitives, hollow hit-testing, lock pass-through, SVG/PNG export                   | Zero-DOM via `canvasTools`         |
| **`@kaiyangjs/collab-yjs`**           | CRDT Collaboration         | `InMemoryCollabHub`, `YjsCollabAdapter`, live presence & soft locks                                 | Remote edits bypass local undo     |
| **`@kaiyangjs/export-svg`**           | Vector SVG Export          | 4 semantic `<g>` layers, shared `<defs>`, `escapeXml` XSS protection                                | Zero-DOM (Node server ready)       |
| **`@kaiyangjs/export-png`**           | Streaming PNG Export       | Horizontal strip + tile single zlib stream, `pHYs` DPI, dimension clamping                          | Prevents OOM on giant graphs       |
