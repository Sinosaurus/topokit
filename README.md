# Kaiyang (开阳) · `@kaiyangjs/*` v1.0.0-beta.0

English | [简体中文](./README.zh-CN.md)

An open-source, **framework-agnostic WebGL2 / Canvas2D topology engine** built for 10,000+ nodes (with an official Vue 3 adapter): zero-DOM headless kernel, dual rendering backends, 4-level semantic LOD & Macro Constellation clustering, orthogonal nested groups & business zones, 2.5D isometric view, high-frequency live telemetry bypass, and Yjs CRDT collaboration.

## Key Features

- **16 Modular ESM Packages**: Pull only what you need. A minimal read-only topology requires just `@kaiyangjs/core`, `@kaiyangjs/scene`, `@kaiyangjs/adapter-kit`, and `@kaiyangjs/vue`. Layouts, pathfinding, dynamic legends, tactical plotting, Yjs collaboration, and vector/raster export are opt-in.
- **Dual WebGL2 + Canvas2D Backends**: Hybrid BVH spatial indexing, 4-level semantic LOD, Macro Constellation clustering for thousands of nodes, and graceful fallback/recovery on `webglcontextlost`.
- **Zero-DOM Headless Core**: `@kaiyangjs/core`, `@kaiyangjs/scene`, and `@kaiyangjs/layout` run cleanly in Web Workers or Node.js 20+ for offline deterministic layouts and server-side SVG export.
- **Document & View Separation**: Keep one canonical topology graph while projecting multiple views (freeform, security zone swimlanes, subnet zones, 2.5D isometric) without corrupting manual coordinates.
- **Live Telemetry & Rich Animations**: Stream 2Hz+ CPU/latency metrics via `LiveMetricsChannel` without polluting undo history, plus multi-edge flow animations, arrow reflow, and hop-by-hop playback.
- **AntV X6 Migration Adapter**: Drop-in protocol & API compatibility layer via `@kaiyangjs/adapter-x6` (`fromX6JSON` / `toX6JSON`, `createX6GraphAdapter`).

## Quick Start

### Install

```bash
# Minimal read-only & interactive canvas
pnpm add @kaiyangjs/core @kaiyangjs/scene @kaiyangjs/adapter-kit @kaiyangjs/vue

# Optional ecosystem packages (install on demand)
pnpm add @kaiyangjs/preset-itnet @kaiyangjs/layout \
  @kaiyangjs/plugin-pathfinder @kaiyangjs/plugin-legend-filter \
  @kaiyangjs/plugin-minimap @kaiyangjs/plugin-tactical-plot \
  @kaiyangjs/collab-yjs @kaiyangjs/export-svg @kaiyangjs/export-png \
  @kaiyangjs/adapter-x6
```

### Minimal Vue 3 Example

```vue
<script setup lang="ts">
import { shallowRef } from 'vue';
import { VIEW_KEY_NONE, createTopoEngine, type TopoDocument } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';

const base = createTopoEngine().getDocument();
const doc = shallowRef<TopoDocument>({
  ...base,
  id: 'demo-minimal',
  graph: {
    ...base.graph,
    nodes: [
      { id: 'gw', type: 'default-node', label: 'Core Gateway', groupId: null, attrs: {} },
      { id: 'sw', type: 'default-node', label: 'Dist Switch', groupId: null, attrs: {} },
    ],
    edges: [{ id: 'e1', type: 'default-edge', source: 'gw', target: 'sw', label: '10Gbps', directed: true, attrs: {} }],
  },
  views: {
    [VIEW_KEY_NONE]: {
      ...base.views[VIEW_KEY_NONE]!,
      positions: { gw: [160, 180], sw: [440, 180] },
    },
  },
});
</script>

<template>
  <TopoView :document="doc" style="width: 100%; height: 480px" />
</template>
```

## Packages (16 Publishable ESM Packages)

| Package                           | Role                                                                                                                                 |
| :-------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| `@kaiyangjs/core`                 | Zero-DOM engine kernel: document schema, transactions, undo/redo, styling, groups/zones, diff, live metrics, i18n                    |
| `@kaiyangjs/scene`                | Geometry, routing (curved/orthogonal/waypoints), hybrid BVH spatial index, semantic LOD primitives                                   |
| `@kaiyangjs/canvas`               | Standalone Canvas2D / WebGL2 renderer primitives and draw pipelines                                                                  |
| `@kaiyangjs/adapter-kit`          | Framework-agnostic prop/selection/event synchronization bridge                                                                       |
| `@kaiyangjs/adapter-x6`           | AntV X6 bidirectional protocol converter (`fromX6JSON`/`toX6JSON`) & Graph/View compatibility adapter                                |
| `@kaiyangjs/vue`                  | Vue 3 `<TopoView>` component, gestures, 2.5D view, Macro Constellation, and `useTopo*` composables                                   |
| `@kaiyangjs/layout`               | 7 deterministic layouts (`dagre`, `elk-layered`, `grid`, `force`, `circular`, `concentric`, `radial`), subgraph & incremental layout |
| `@kaiyangjs/preset-itnet`         | IT/network operations domain pack with device cards, vector icons, security/subnet zones, and bilingual dictionaries                 |
| `@kaiyangjs/plugin-pathfinder`    | N-hop neighborhood, Yen K-shortest paths, multi-field search, and collapsed-ancestor auto-expand                                     |
| `@kaiyangjs/plugin-legend-filter` | Dynamic data-driven legends, precompiled filter predicates, and ReDoS-safe regex matching                                            |
| `@kaiyangjs/plugin-minimap`       | Lightweight viewport minimap plugin with click/drag navigation                                                                       |
| `@kaiyangjs/plugin-ai-layout`     | Intranet-safe AI layout plugin with bidirectional anonymization and external network circuit breaker                                 |
| `@kaiyangjs/plugin-tactical-plot` | Vector tactical plotting plugin (8 markup shapes, lock/click-through, undo/redo, headless export)                                    |
| `@kaiyangjs/collab-yjs`           | Real-time CRDT collaboration (`YjsCollabAdapter`), presence cursors, and soft locks                                                  |
| `@kaiyangjs/export-svg`           | Zero-DOM semantic vector SVG export with `<defs>` symbol reuse and XSS-safe XML escaping                                             |
| `@kaiyangjs/export-png`           | Streamed tiled PNG exporter with `pHYs` DPI metadata to prevent OOM on massive graphs                                                |

## Development Scripts

```bash
pnpm run build:packages   # Build all 16 publishable packages via Vite 8 (Rolldown + Oxc)
pnpm run check:publish    # Verify build artifacts, .d.ts declarations, README, and LICENSE
pnpm run test             # Run unit tests and 10k-node SLA benchmarks
pnpm run docs:dev         # Start VitePress 2 bilingual docs (/ and /en/)
pnpm run playground       # Start the interactive topology workbench
```

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
