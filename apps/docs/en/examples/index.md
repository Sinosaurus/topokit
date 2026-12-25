# Topology Examples Gallery

Benchmarking against AntV X6's **5 categories and 16 subcategories** plus Kaiyang's enterprise extensions, this gallery offers **40 live, interactive Vue 3 examples**. Every example runs on Kaiyang's real public APIs with inspectable, editable SFC source code.

## Showcase

| Category                | Kaiyang Example                                             | Capabilities Covered                                                                                                                 |
| :---------------------- | :---------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| DAG / Workflow          | [AI Agent DAG Workflow](/en/examples/showcase-dag-workflow) | Multi-branch DAG orchestration, Dagre `LR/TB`, `flowAnimation`, `focusMode`                                                          |
| Minimal Topology        | [Minimal & Read-Only Mode](/en/examples/basic-topology)     | Minimal `TopoDocument`, `readonly` mode, hover Tooltip, zero-layout lightweight bundle                                               |
| Large-Scale Performance | [Large-Scale WebGL2 & LOD](/en/examples/large-scale-webgl)  | 500–5,000 nodes, `webgl2 / canvas2d` hot-switching, 4-level semantic LOD                                                             |
| Macro Star Map          | [Macro Constellation](/en/examples/macro-constellation)     | L0 frosted cluster bubbles & health rings, cross-cluster light arcs, fault escape beacons, click spotlight & double-click drill-down |
| 2.5D Isometric View     | [2D / 2.5D Isometric View](/en/examples/view-2d-3d)         | Smooth `v-model:viewMode` toggle, extruded platforms, floating shadows, 3D flying arcs & crisp billboard text                        |
| Inspector Form          | [External Inspector & Form](/en/examples/inspector-form)    | `v-model:selection` form sync, `allowMerge` undo coalescing, live `serialize()` snapshot                                             |

## Node

| Category               | Kaiyang Example                                                    | Capabilities Covered                                                                             |
| :--------------------- | :----------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
| Built-in Shapes        | [Built-in Node Shapes](/en/examples/node-builtin-shapes)           | Rectangle, RoundRect, Pill, Circle, Text, Image Card with light/dark theme toggle                |
| Custom Cards & Routing | [Custom Device Cards & Routing](/en/examples/custom-node-edge)     | Custom `DomainPack`, SVG icons, 4 edge routing modes                                             |
| Icon + Label Below     | [Icon Shape + Label Below](/en/examples/node-icon-label-below)     | Top circle/square icon container + bottom pill/plain label layout                                |
| SVG Icon Coloring      | [SVG Icons & Dynamic Coloring](/en/examples/node-svg-icon-color)   | Inline `<svg>` / Data URI / `.svg` with real-time `attrs.iconColor` tinting                      |
| Size & Typography      | [Custom Size, Radius & Typography](/en/examples/node-style-custom) | `attrs.size`, 8-direction resize, font size/weight/align/color & corner radius                   |
| Badges & Counters      | [Node Badges & Aggregate Counters](/en/examples/node-badges)       | `xs~xl` & numeric radii, SVG/image badges, `×N` aggregate stack, `@node-click` vs `@badge-click` |
| Advanced Badge Layout  | [Advanced Badge Layout & Styling](/en/examples/node-badges-layout) | Arbitrary outer-edge `attrs.badges` (`margin`/`direction`), 4 shapes, stroke/font/icon styling   |
| Custom Styling         | [Custom Styling & Themes](/en/examples/custom-styling)             | `style.setOverride`, `styles.classes` + `style.assignClass`, custom themes & auto-contrast       |
| Ports                  | [Ports & Dynamic Edge Reconnect](/en/examples/ports-and-reconnect) | `NodeRecord.ports`, `sourceAnchor/targetAnchor`, `edge.reconnect` failover                       |
| Node Tools             | [Node Tools & Resize Handles](/en/examples/node-tools)             | Floating toolbar, inline rename, clone, `element.setZOrder`, delete & 8-way resize               |

## Group

| Category              | Kaiyang Example                                               | Capabilities Covered                                                                           |
| :-------------------- | :------------------------------------------------------------ | :--------------------------------------------------------------------------------------------- |
| Nested Groups & Zones | [Nested Groups & Zone Swimlanes](/en/examples/group-and-zone) | `group.toggle`, zoom auto-collapse, `zoneDimension` swimlanes & cross-zone fragments           |
| Group Badges          | [Group Badges & Status Icons](/en/examples/group-badges)      | Node-aligned `attrs.badges`, `childrenCount`/`markCount`/`statusIcons`                         |
| Title, Bounds & Edges | [Group Title, Bounds & Edges](/en/examples/group-advanced)    | 4-side titles & `vertical-lr` wrapping, group-to-group/node edges, bounds binding & drill-down |

## Edge

| Category            | Kaiyang Example                                                     | Capabilities Covered                                                                          |
| :------------------ | :------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------- |
| Styling             | [Edge Styling & Global Width](/en/examples/edge-styling)            | Solid/critical/dashed/dash-dot, `edgeWidthScale` slider, `focusMode` decluttering             |
| Arrows              | [Edge Arrows & Bidirectional Markers](/en/examples/edge-arrows)     | `none` / `triangle` / `vee` / `circle` bidirectional combinations                             |
| Labels              | [Edge Labels & Live Metrics](/en/examples/edge-labels)              | Inline label editing, label-first hit-testing, batch throughput/latency updates               |
| Multi-Label Styling | [Multi-Label & Label Styling](/en/examples/edge-label-styling)      | `attrs.labelStyle` & `attrs.labels`, start/center/end positioning, `autoRotate` & pill styles |
| Manual Connect      | [Manual Edge Creation](/en/examples/edge-connect)                   | `:connectable="true"` 4-side port drag, `interaction-mode="connect"`, `@edge-create`          |
| Connectors & Fans   | [Connectors, Parallel Fans & Anchors](/en/examples/edge-connectors) | 5 parallel Bézier fans, rounded orthogonal/straight, `edge` vs `center` anchors               |
| Edge Tools          | [Edge Tools (Waypoints & Sliders)](/en/examples/edge-tools)         | Manual waypoint handles, orthogonal diamond sliders, endpoint reconnect, floating bar         |

## Animation

| Category            | Kaiyang Example                                                    | Capabilities Covered                                                                               |
| :------------------ | :----------------------------------------------------------------- | :------------------------------------------------------------------------------------------------- |
| Animation Basics    | [Animation Basics (Flow & Pulse)](/en/examples/animation-basics)   | 7 edge effects (incl. `arrow-flow`), `ping-pong` reflow, 5 node effects, smooth camera transitions |
| Multi-Edge & Reflow | [Multi-Edge Parallel & Reflow](/en/examples/animation-multi-edge)  | 4-way fan-out launch, `mode: 'parallel'`, `activeSteps`, multi-color arrow reflow                  |
| Order & Batch       | [Order Badges & Batch Removal](/en/examples/animation-order-batch) | Circle/pill/rounded order badges, `showEdgeOrder`, `removeAnimatedEdges` / `clearAnimatedEdges`    |
| Live Monitoring     | [Live Telemetry, Flow & Diff](/en/examples/monitoring-and-flow)    | 2Hz zero-history `engine.liveMetrics.patch`, hop-by-hop `flowAnimation`, `diffDocuments`           |

## Layout

| Category        | Kaiyang Example                                                   | Capabilities Covered                                                 |
| :-------------- | :---------------------------------------------------------------- | :------------------------------------------------------------------- |
| General Layouts | [General Layouts & Incremental Add](/en/examples/layout-showcase) | 7 batch layouts, `runSubgraphLayout`, `runDocumentIncrementalLayout` |
| Tree Layouts    | [Tree Layouts (Org / Mind / Radial)](/en/examples/layout-tree)    | Org chart (TB), mind map (LR), radial tree one-click switching       |

## Enterprise Capabilities

| Module                  | Kaiyang Example                                                           | Capabilities Covered                                                                                            |
| :---------------------- | :------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------- |
| Graph Analysis & Filter | [N-Hop, K-Shortest & Legend Filter](/en/examples/pathfinder-and-legend)   | `computeNHopNeighborhood`, `findKShortestPaths`, `buildDynamicLegend` + `evaluateTopologyFilter`                |
| Visibility Control      | [Node & Group Visibility Control](/en/examples/node-visibility)           | Full-pipeline `engine.visibility` (render/hit/zone/analysis/layout), cascading group hide                       |
| Tactical Plotting       | [Tactical Plotting & Vector Markup](/en/examples/tactical-plot)           | `@kaiyang/plugin-tactical-plot` 8 vector primitives, hollow hit, lock pass-through & export                     |
| Plugin Microkernel      | [Microkernel Plugin Development](/en/examples/plugin-development)         | `TopoPluginDefinition` extension points (icons, templates, render layers, commands, validators, menus)          |
| Context Menu & HUD      | [Context Menu, HUD & Minimap](/en/examples/context-menu-and-overlay)      | Context-sensitive `@contextmenu`, `#overlay` HUD toolbar, `@kaiyang/plugin-minimap`                             |
| Delete Confirmation     | [Delete Confirmation Dialog](/en/examples/delete-confirm)                 | Built-in/custom/async `confirmDelete`, `requestDelete()`, `@before-delete`, `@delete-cancel`                    |
| v3 Editing & Reflow     | [v3 Editing, Ports & Arrow Reflow](/en/examples/v3-editing-and-animation) | Cross-session clipboard, align/distribute, rotation, ports, vertical group titles, `parallelGap` & arrow reflow |
| Export & Collaboration  | [High-Res PNG/SVG Export & Collab](/en/examples/export-and-collab)        | `exportDocumentToSvg`, `exportFullGraphPng`, `YjsCollabAdapter` dual-screen live sync                           |
