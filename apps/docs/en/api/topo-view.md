# `@kaiyangjs/vue` Component & Composables

Complete API reference for `<TopoView>` props, events, 8 workbench slots, exposed instance methods, and 8 Vue 3 `useTopo*` composables.

## `<TopoView>` Props

| Prop                                      | Type                                                       | Default                    | Description                                                                                                 |
| :---------------------------------------- | :--------------------------------------------------------- | :------------------------- | :---------------------------------------------------------------------------------------------------------- |
| `document`                                | `TopoDocument`                                             | `undefined`                | Topology document (triggers `engine.load(doc)` when replaced)                                               |
| `engineOptions`                           | `CreateEngineOptions`                                      | `undefined`                | Forwarded to `createTopoEngine()` (`domainPacks`, `plugins`, `history`, etc.)                               |
| `theme`                                   | `string \| ThemeDefinition`                                | `'dark'`                   | Built-in `'dark'` / `'light'` or custom theme                                                               |
| `zoneDimension`                           | `string \| null`                                           | `undefined`                | Active zone dimension ID (`null` returns to freeform `__none__`)                                            |
| `readonly`                                | `boolean`                                                  | `false`                    | Disables mutating gestures & write transactions; preserves pan/zoom/selection                               |
| `selection`                               | `readonly ElementId[]`                                     | `[]`                       | Selected element IDs (`v-model:selection`)                                                                  |
| `lenses`                                  | `readonly VisualLensSpec[]`                                | `undefined`                | Controlled pure-JSON visual lenses synced to `engine.lenses`                                                |
| `highlightedIds` / `dimmedIds`            | `ReadonlySet<ElementId>`                                   | `undefined`                | Highlighted and dimmed element sets                                                                         |
| `edgeAnchorMode`                          | `'edge' \| 'center'`                                       | `'edge'`                   | Border-snapped vs. center-anchored edge endpoints                                                           |
| `edgeWidthScale`                          | `number`                                                   | `1`                        | Global edge & arrow thickness multiplier (`0.4 ~ 3.0`)                                                      |
| `focusMode`                               | `boolean`                                                  | `false`                    | Highlights 1-hop neighborhood on hover/selection and dims unrelated elements                                |
| `macroConstellation`                      | `boolean \| MacroConstellationConfig`                      | `false`                    | Enables L0/L1 density nebula, cluster bubbles, cross-cluster bundling, escape beacons & drill-down          |
| `drillDownGroupId`                        | `ElementId \| null`                                        | `undefined`                | Controlled group drill-down ID (`v-model:drillDownGroupId`)                                                 |
| `flowAnimation`                           | `FlowAnimationState \| null`                               | `null`                     | Multi-stage link flow animation state                                                                       |
| `nodeAnimations`                          | `Readonly<Record<ElementId, NodeAnimationConfig>> \| null` | `null`                     | Per-node animations (`pulse`, `ripple`, `breathe`, `shake`, `rotate-ring`)                                  |
| `edgeAnimations`                          | `Readonly<Record<ElementId, EdgeAnimationConfig>> \| null` | `null`                     | Per-edge animations (`dash-dot`, `dash`, `dot`, `comet`, `pulse`, `grow`, `arrow-flow`)                     |
| `interactionMode`                         | `'select' \| 'pan' \| 'connect'`                           | `'select'`                 | Default left-drag behavior                                                                                  |
| `connectable`                             | `boolean`                                                  | `false`                    | Shows 4-side port handles on hover for drag-to-connect edge creation                                        |
| `defaultEdgeType` / `defaultEdgeDirected` | `string` / `boolean`                                       | `'physical-link'` / `true` | Defaults for manually created edges                                                                         |
| `confirmDelete`                           | `boolean \| DeleteConfirmConfig \| ConfirmDeleteHandler`   | `false`                    | Built-in or custom async confirmation before deleting nodes/edges                                           |
| `wheelMode`                               | `'auto' \| 'zoom' \| 'pan'`                                | `'auto'`                   | Auto-distinguishes trackpad pan vs. wheel/pinch zoom                                                        |
| `renderer`                                | `'auto' \| 'webgl2' \| 'canvas2d'`                         | `'auto'`                   | Renderer backend preference with automatic Canvas2D fallback                                                |
| `locale` / `i18n`                         | `string` / `I18nProvider`                                  | `'zh-CN'`                  | Built-in locale or custom `I18nProvider`                                                                    |
| `telemetry`                               | `TelemetryCollector`                                       | `undefined`                | External performance telemetry collector                                                                    |
| `lodConfig`                               | `Partial<LodThresholdConfig>`                              | `undefined`                | Custom 4-level semantic LOD zoom thresholds                                                                 |
| `autoGroupCollapseOnZoom`                 | `boolean`                                                  | `false`                    | Automatic zoom-based group collapse/expand                                                                  |
| `minZoom` / `maxZoom`                     | `number`                                                   | `0.08` / `3.5`             | Global zoom bounds                                                                                          |
| `initialZoomRange` / `defaultZoom`        | `[number, number]` / `number`                              | `undefined`                | Initial fit-view clamp range or fixed mount zoom                                                            |
| `viewMode`                                | `'2d' \| '2.5d'`                                           | `'2d'`                     | 2D flat vs. 2.5D isometric view (`v-model:viewMode`)                                                        |
| `view3dConfig`                            | `Partial<View3DConfig> \| null`                            | `undefined`                | 2.5D projection parameters (`pitch`, `yaw`, `nodeElevation`, `groupExtrusion`, `arcLift`, `billboardNodes`) |
| `keyboardBindKey` / `excludes`            | `Record` / `KeyboardActionName[]`                          | `undefined`                | Custom shortcut remapping and disabled built-in actions                                                     |
| `parallelGap`                             | `number`                                                   | `24`                       | Parallel edge fan spacing (`wu`)                                                                            |
| `showGroupBindToolbar`                    | `boolean`                                                  | `true`                     | Floating bind/unbind group toolbar when dragging nodes across group bounds                                  |

## `<TopoView>` Events

| Event                                                                   | Signature                                     | Description                                                         |
| :---------------------------------------------------------------------- | :-------------------------------------------- | :------------------------------------------------------------------ |
| `ready`                                                                 | `(engine: TopoEngineInstance) => void`        | Fired once after engine init, load, and initial `fitView()`         |
| `update:selection`                                                      | `(ids: readonly ElementId[]) => void`         | Two-way binding for `v-model:selection`                             |
| `update:drillDownGroupId` / `drill-down-change`                         | `(groupId: ElementId \| null) => void`        | Group drill-down state changes                                      |
| `node-click`                                                            | `(payload: NodeClickPayload) => void`         | Left-click on node body (`part: 'node'`) or badge (`part: 'badge'`) |
| `badge-click`                                                           | `(payload: BadgeClickPayload) => void`        | Dedicated event when clicking a node badge                          |
| `change`                                                                | `(changeSet: ChangeSet) => void`              | After any committed document transaction                            |
| `viewport-change`                                                       | `(vp: ViewportState) => void`                 | Pan, zoom, or LOD level change                                      |
| `history-change`                                                        | `({ canUndo, canRedo, label? }) => void`      | Undo/redo stack update                                              |
| `backend-change`                                                        | `({ kind, reason }) => void`                  | Renderer init, switch, or fallback                                  |
| `contextmenu`                                                           | `({ target, world, screen, client }) => void` | Right-click on canvas or element                                    |
| `edge-create`                                                           | `(payload: EdgeCreatePayload) => void`        | Manual drag-to-connect edge created                                 |
| `update:edgeAnimations` / `update:flowAnimation` / `animations-removed` | —                                             | Synced after `removeAnimatedEdges` / `clearAnimatedEdges`           |
| `before-delete` / `delete-cancel`                                       | `(payload: DeleteConfirmPayload) => void`     | Fired before deletion or when user cancels confirmation             |
| `update:viewMode` / `view-mode-change`                                  | `(mode: ViewMode) => void`                    | 2D / 2.5D projection mode switch                                    |

## `<TopoView>` Slots (8 Workbench Slots)

All slots live strictly in the outer overlay layer (canvas interior remains 100% zero-DOM):

| Slot         | Region                                   | Slot Props                                                          |
| :----------- | :--------------------------------------- | :------------------------------------------------------------------ |
| `tooltip`    | Follows pointer                          | `{ target, anchor }`                                                |
| `breadcrumb` | Top-left                                 | `{ chain, drillDownGroupId, select, exit }`                         |
| `toolbar`    | Top-right                                | `{ engine, selection }`                                             |
| `legend`     | Bottom-left                              | `{ engine }`                                                        |
| `minimap`    | Bottom-right                             | `{ engine }`                                                        |
| `inspector`  | Right side                               | `{ engine, selection }`                                             |
| `popover`    | Anchored to selected/hovered element     | `{ engine, targetId, world, anchor, worldToScreen, screenToWorld }` |
| `overlay`    | Full-canvas HUD (`pointer-events: none`) | `{ engine, worldToScreen, screenToWorld }`                          |

## Exposed Instance Methods (`topoRef.value`)

- **Read-only properties**: `engine`, `telemetry`, `activeBackend`, `drillDownGroupId`
- **Camera & View**: `fitView(opts?)`, `getZoomBounds()`, `focusNode(nodeId, targetZoom?, opts?)`, `setCamera(next, opts?)`, `zoomToCenter(targetZoom, opts?)`, `setRenderer(pref)`, `setViewMode(mode, opts?)`, `getViewProjection()`, `worldToScreen(pt)`, `screenToWorld(pt)`
- **Groups & Visibility**: `drillDownGroup(groupId)`, `exitDrillDown()`, `bindGroupByBounds(groupId, mode?, bounds?)`, `setElementsVisible(ids, visible)`, `hideElements(ids)`, `showElements(ids)`, `showAllElements()`, `getHiddenElementIds()`
- **Editing & Animations**: `requestDelete(ids?)`, `copy(ids?)`, `cut(ids?)`, `paste(offset?)`, `alignNodes(type, ids?)`, `distributeNodes(axis, ids?, gap?)`, `rotateNodes(rotation, ids?, relative?)`, `setNodePorts(nodeId, ports)`, `setAnimatedEdges(configs)`, `removeAnimatedEdges(edgeIds)`, `clearAnimatedEdges()`, `getAnimatedEdgeIds()`
- **Export & Telemetry**: `exportFullGraphPng(opts?)`, `captureRgbaSnapshot()`, `getSceneMetrics()`, `getTelemetrySnapshot()`, `openContextMenuAt(clientX, clientY)`

## Vue 3 Composables (8 Total)

Call inside `<TopoView>` slots or descendant components:

- `useTopoContext()`: full injected context (`engine`, `selection`, `canUndo`, `canRedo`, `zoom`, `camera`, `hoverTarget`, `activeLensIds`, `drillDownGroupId`, `themeId`, `backend`, `worldToScreen`, `screenToWorld`, `fitView`)
- `useTopoEngine()`: `ShallowRef<TopoEngineInstance | null>`
- `useTopoSelection()`: `{ selectedIds, clear }`
- `useTopoHistory()`: `{ canUndo, canRedo, undo, redo }`
- `useTopoViewport()`: `{ zoom, camera, worldToScreen, screenToWorld, fitView }`
- `useTopoLenses()`: `{ activeLensIds, set, remove, setEnabled, clear, saveToView, restoreFromView }`
- `useTopoTheme()`: `{ current, apply }`
- `useTopoBackend()`: `ShallowRef<'webgl2' | 'canvas2d'>`
