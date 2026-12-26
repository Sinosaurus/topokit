# WebGL2 Rendering & 10k-Node Tuning

Kaiyang layers spatial indexing, instanced GPU rendering, semantic LOD, and offscreen caching to keep pan, zoom, and drag interactions smooth across 1,000 to 10,000+ nodes and edges.

## Dual-Backend Pipeline (WebGL2 + Canvas2D)

`<TopoView>` defaults to `renderer="auto"`, managing a dual-canvas pipeline automatically:

- **Instanced WebGL2 Backend**: Batches zone backgrounds, node card shapes, and edges into GPU Instanced Buffers for single-pass drawing, dramatically cutting CPU draw-call overhead at 10k+ primitives while keeping crisp text and vector icons on an overlay pass.
- **Canvas2D Fallback**: If WebGL2 is unavailable or `webglcontextlost` exceeds retry quotas, Kaiyang seamlessly falls back to Canvas2D and emits `@backend-change` with zero visual interruption.
- **Multi-Instance GPU Quota Protection**: `@kaiyangjs/adapter-kit` coordinates WebGL context quotas across multiple `<TopoView>` instances on the same page to prevent browser context eviction.

```vue
<!-- Auto strategy (recommended) -->
<TopoView :document="doc" renderer="auto" @backend-change="onBackendChange" />

<!-- Force Canvas2D (e.g., small embedded cards or constrained environments) -->
<TopoView :document="doc" renderer="canvas2d" />
```

## 4-Level Semantic LOD

As `zoom` changes, Kaiyang culls unreadable details automatically:

| LOD Level          | Visual Detail                                       | Default Zoom Range               |
| :----------------- | :-------------------------------------------------- | :------------------------------- |
| `LOD 0` (Macro)    | Dots/color blocks and large zone/group headers      | Far zoom-out overview            |
| `LOD 1` (Summary)  | Node outline + core icon + critical alarm badge     | Mid-low zoom structural browsing |
| `LOD 2` (Standard) | Full cards, titles, status borders & edge labels    | Everyday editing & inspection    |
| `LOD 3` (Detail)   | Subtitles (IPs), metric bars & fine-grained handles | Zoomed-in troubleshooting        |

Customize thresholds via `lod-config`:

```vue
<TopoView :document="doc" :lod-config="{ l0Max: 0.25, l1Max: 0.55, l2Max: 0.95 }" />
```

## Partial Drag Redraw & Static Scene Caching

During dragging or panning, Kaiyang avoids recomputing unchanged scene geometry:

1. **Static Snapshot Cache**: Node bounds, hybrid BVH spatial indexes, and parallel edge routes are reused whenever the document is unchanged.
2. **Dynamic Overlay Isolation**: Dragged nodes and their incident edges render on a dynamic layer while thousands of static nodes reuse the cached offscreen frame.
3. **Visibility Hibernation**: Built-in `IntersectionObserver` pauses flow animation loops when `<TopoView>` scrolls off-screen or the browser tab is hidden.

## Macro Constellation Mode

At 1,000–10,000+ nodes, plain dot-shrinking causes node overlap, edge "hairballs," and buried alarms. Enabling `macro-constellation` delivers a smooth multi-scale transition across `L0 → L1 → L2 → L3`:

| Stage                     | Visual & Interactive Behavior                                                                                                                                                                                                                                                                                        |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **L0 Macro Nebula**       | Renders density halos and frosted cluster bubbles (with member counts & warning/critical badges); ordinary nodes absorb into clusters; cross-cluster edges bundle into quadratic Bézier corridors; critical alarms and high-degree hubs visually escape with pulsing beacons and AABB collision-free capsule labels. |
| **L0 Bubble Interaction** | Hovering highlights the bubble ring with a drill-down hint; **single-click** spotlights the cluster and its cross-cluster trunks (with `Shift` multi-select); dragging `>= 4px` pans the canvas safely; **double-click** drills in and expands the cluster's individual nodes.                                       |
| **L0 → L1 Transition**    | `clusterMix` decays smoothly while ordinary nodes fade in via `ordinaryNodeAlphaMul` with zero popping or flicker.                                                                                                                                                                                                   |
| **L2 / L3 Detail**        | Cluster bubbles and escape labels retire; cross-cluster edges unbundle to exact routes and full node cards take over.                                                                                                                                                                                                |

### Enabling Macro Constellation

```vue
<TopoView
  :document="largeDoc"
  :min-zoom="0.05"
  :macro-constellation="{
    bundleStrength: 0.62,
    adaptiveEdgeAlpha: true,
    showClusterBubbles: true,
    enableVisualEscape: true,
    maxEscapeLabels: 18,
    hubMinDegree: 8,
  }"
/>
```

### Under-the-Hood Performance Guarantees

- **Snapshot `WeakMap` Cluster Caching**: Pan/zoom frames reuse cluster centroids, membership maps, and escape rankings in $O(1)$; bubble hit-testing drops to $O(K)$ ($K$ = cluster count).
- **Zero-GC Edge Bundling**: Reuses a module-level `Float32Array(6)` buffer for quadratic Bézier control points across both WebGL2 and Canvas2D.
- **Viewport-Adaptive Edge Alpha**: Scales edge opacity dynamically based on visible edge count after frustum culling, restoring full clarity as you zoom in.

## 10k-Node Performance Checklist

1. **Always hold documents and engine instances in `shallowRef`** to avoid Vue wrapping 10,000 `attrs` objects in recursive Proxies.
2. **Stream high-frequency metrics via `engine.liveMetrics.batchUpdate()`** rather than mutating the `document` prop.
3. **Enable `macro-constellation`** (or nested groups + `autoGroupCollapseOnZoom`) for 1k+ node graphs.
4. **Monitor frame times via `TelemetryCollector`**: inspect `p50 / p95 / p99` frame budgets using `topoRef.value?.getTelemetrySnapshot()`.
