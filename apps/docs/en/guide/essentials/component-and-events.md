# Component, Events & Composables

`@kaiyangjs/vue` provides the out-of-the-box `<TopoView>` component and a matching suite of `useTopo*` composables following idiomatic Vue 3 unidirectional data flow and `v-model` conventions.

## Basic `<TopoView>` Usage

```vue
<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { ElementId, HitTarget, Point, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selected = shallowRef<readonly ElementId[]>([]);
const doc = createItNetDemoDocument();

function onReady(engine: TopoEngineInstance) {
  engineRef.value = engine;
}

function onContextMenu(payload: { target: HitTarget; world: Point; screen: Point; client: Point }) {
  console.log('Context menu hit:', payload.target.kind, payload.target.id);
}

function resetCamera() {
  topoRef.value?.fitView();
}
</script>

<template>
  <TopoView
    ref="topoRef"
    :document="doc"
    :engine-options="{ domainPacks: [itNetPack] }"
    theme="dark"
    edge-anchor-mode="edge"
    interaction-mode="select"
    renderer="auto"
    v-model:selection="selected"
    @ready="onReady"
    @contextmenu="onContextMenu"
  >
    <template #tooltip="{ target }">
      <div class="tip">{{ target.kind }}: {{ target.id }}</div>
    </template>

    <template #overlay="{ engine }">
      <!-- Mount custom floating toolbars or minimaps here; useTopo* composables work inside -->
      <div class="corner-badge">Nodes: {{ engine.getDocument().graph.nodes.length }}</div>
    </template>
  </TopoView>
</template>
```

## Common Props

| Prop                      | Type                               | Default     | Description                                                                                            |
| :------------------------ | :--------------------------------- | :---------- | :----------------------------------------------------------------------------------------------------- |
| `document`                | `TopoDocument`                     | —           | Topology document (synced via shallow-diff adapter bridge)                                             |
| `engineOptions`           | `CreateEngineOptions`              | —           | Engine initialization options (`domainPacks`, `plugins`, `history`, etc.)                              |
| `theme`                   | `string \| ThemeDefinition`        | `'dark'`    | Built-in `'dark'` / `'light'` or a custom theme definition                                             |
| `zoneDimension`           | `string \| null`                   | `undefined` | Active zone dimension ID (`null` for freeform view)                                                    |
| `readonly`                | `boolean`                          | `false`     | Read-only mode (disables edit gestures; left-drag pans directly)                                       |
| `selection`               | `readonly ElementId[]`             | `[]`        | Supports `v-model:selection` two-way binding                                                           |
| `highlightedIds`          | `ReadonlySet<ElementId>`           | `undefined` | Highlighted element IDs (e.g., pathfinding or search results)                                          |
| `dimmedIds`               | `ReadonlySet<ElementId>`           | `undefined` | Dimmed element IDs (e.g., legend filtering or neighborhood focus)                                      |
| `edgeAnchorMode`          | `'edge' \| 'center'`               | `'edge'`    | Edge endpoint clipping mode: border-snapped or center-anchored                                         |
| `edgeWidthScale`          | `number`                           | `1`         | Global edge and arrow thickness scale (`0.4 ~ 3.0` recommended)                                        |
| `focusMode`               | `boolean`                          | `false`     | Focus isolation: hovering/selecting a node or edge highlights its 1-hop neighborhood and dims the rest |
| `drillDownGroupId`        | `ElementId \| null`                | `undefined` | Controlled group drill-down ID (`v-model:drillDownGroupId`)                                            |
| `flowAnimation`           | `FlowAnimationState \| null`       | `null`      | Link flow animation state                                                                              |
| `interactionMode`         | `'select' \| 'pan'`                | `'select'`  | Default left-button interaction mode                                                                   |
| `wheelMode`               | `'auto' \| 'zoom' \| 'pan'`        | `'auto'`    | Wheel behavior (auto-distinguishes mouse wheel vs. trackpad)                                           |
| `renderer`                | `'auto' \| 'webgl2' \| 'canvas2d'` | `'auto'`    | Rendering backend preference                                                                           |
| `locale`                  | `'zh-CN' \| 'en-US' \| string`     | `'zh-CN'`   | Built-in canvas hints and accessibility announcement language                                          |
| `autoGroupCollapseOnZoom` | `boolean`                          | `false`     | Automatically collapse groups on zoom-out per `expandPolicy`                                           |

See [API Reference: @kaiyangjs/vue](/en/api/topo-view) for the complete prop and type definitions.

## Events (Emits)

| Event                     | Payload                               | When Fired                                                                                                       |
| :------------------------ | :------------------------------------ | :--------------------------------------------------------------------------------------------------------------- |
| `ready`                   | `(engine: TopoEngineInstance)`        | After engine initialization and first render                                                                     |
| `update:selection`        | `(ids: readonly ElementId[])`         | When the selection set changes                                                                                   |
| `update:drillDownGroupId` | `(groupId: ElementId \| null)`        | When entering, switching, or exiting group drill-down (`v-model:drillDownGroupId`)                               |
| `drill-down-change`       | `(groupId: ElementId \| null)`        | When group drill-down state changes                                                                              |
| `node-click`              | `(payload: NodeClickPayload)`         | On clicking a node body or badge; distinguish via `payload.part` (`'node' \| 'badge'`) and `payload.badgeId`     |
| `badge-click`             | `(payload: BadgeClickPayload)`        | Dedicated event when clicking a node badge: `{ nodeId, badgeId, target, world, screen, modifiers, nativeEvent }` |
| `change`                  | `(changeSet: ChangeSet)`              | After any document transaction commit or undo/redo                                                               |
| `viewport-change`         | `(vp: ViewportState)`                 | On pan, zoom, or semantic LOD level change                                                                       |
| `history-change`          | `({ canUndo, canRedo, label? })`      | When undo/redo stack state changes                                                                               |
| `backend-change`          | `({ kind, reason })`                  | On renderer initialization, fallback, or switch                                                                  |
| `contextmenu`             | `({ target, world, screen, client })` | On right-clicking the canvas or any element                                                                      |

### Distinguishing Node Body vs. Badge Clicks

```ts
import type { BadgeClickPayload, NodeClickPayload } from '@kaiyangjs/vue';

// Option 1: inspect payload.part inside @node-click
function onNodeClick(ev: NodeClickPayload) {
  if (ev.part === 'badge') {
    console.log('Clicked badge:', ev.badgeId, 'on node:', ev.nodeId);
    return;
  }
  console.log('Clicked node body:', ev.nodeId);
}

// Option 2: listen to @badge-click directly for badge-specific interactions (e.g., alarm popover)
function onBadgeClick(ev: BadgeClickPayload) {
  console.log('Badge clicked:', ev.nodeId, ev.badgeId);
}
```

## Slots

`<TopoView>` exposes two lightweight overlay slots positioned above the canvas:

- **`#tooltip="{ target, anchor }"`**: Follows the pointer automatically when hovering nodes, edges, or groups (`pointer-events: none`).
- **`#overlay="{ engine }"`**: Full-canvas overlay layer for floating toolbars, zoom controls, legends, or minimaps. Set `pointer-events: auto` on interactive children.

## Using `useTopo*` Composables

Inside `#overlay` child components, call built-in composables directly without prop drilling:

```vue
<!-- ZoomControls.vue -->
<script setup lang="ts">
import { useTopoViewport, useTopoHistory, useTopoTheme } from '@kaiyangjs/vue';

const { zoom, fitView } = useTopoViewport();
const { canUndo, canRedo, undo, redo } = useTopoHistory();
const theme = useTopoTheme();
</script>

<template>
  <div class="floating-controls" style="pointer-events: auto">
    <button :disabled="!canUndo" @click="undo()">Undo</button>
    <button :disabled="!canRedo" @click="redo()">Redo</button>
    <button @click="fitView()">Fit View ({{ Math.round(zoom * 100) }}%)</button>
    <button @click="theme.apply(theme.current.value === 'dark' ? 'light' : 'dark')">Toggle Theme</button>
  </div>
</template>
```

Available composables:

- `useTopoEngine()`: returns `ShallowRef<TopoEngineInstance | null>`
- `useTopoSelection()`: returns `{ selectedIds, clear }`
- `useTopoHistory()`: returns `{ canUndo, canRedo, undo, redo }`
- `useTopoViewport()`: returns `{ zoom, fitView }`
- `useTopoTheme()`: returns `{ current, apply }`
- `useTopoBackend()`: returns active backend `ShallowRef<'webgl2' | 'canvas2d'>`
- `useTopoContext()`: returns the full injected context

## Exposed Methods

When holding a template `ref` to `<TopoView>`, you can invoke:

- `fitView()`: zoom and center to fit all visible elements
- `focusNode(id)`: smoothly pan and focus a specific node
- `drillDownGroup(groupId)` / `exitDrillDown()`: programmatically enter or exit group drill-down
- `setCamera(x, y, zoom)` / `zoomToCenter(factor)`: fine-grained camera control
- `setRenderer(pref)`: switch `'auto' | 'webgl2' | 'canvas2d'` at runtime
- `exportFullGraphPng(opts?)`: tiled streaming high-res PNG export
- `getSceneMetrics()` / `getTelemetrySnapshot()`: read primitive stats and frame-time percentiles
