# What is Kaiyang

Kaiyang is an **enterprise-grade Vue 3 topology visualization engine** built for network operations, cloud infrastructure, microservice dependency maps, and security posture dashboards. Its strictly layered architecture decouples data transactions, spatial indexing, layout algorithms, domain templates, and Vue components—so you can embed a minimal read-only topology viewer or scale up to a collaborative, real-time telemetry workbench handling 10,000+ nodes.

## Why Kaiyang

Traditional graph libraries tend to fall into one of two traps: either they focus on freeform drawing without enterprise essentials like **atomic undo/redo transactions, overlap-free business zones, nested group aggregation, and data-driven styling**, or they bundle every layout and feature into a single monolith that bloats even simple read-only views.

Kaiyang is engineered around four core principles:

- **Domain-Agnostic Zero-DOM Microkernel**: `@kaiyangjs/core`, `@kaiyangjs/scene`, and `@kaiyangjs/layout` have zero browser DOM dependencies. They run identically in Web Workers or Node.js 20+ for offline layouts and server-side export.
- **Progressive Modular Packaging**: Split into **16 independent ESM packages**. Read-only views only import the core rendering pipeline; layouts, legend filtering, pathfinding, high-res export, and Yjs collaboration are strictly opt-in.
- **Document & View Separation**: A single graph structure (`graph.nodes` / `graph.edges`) can maintain multiple independent views (freeform view, security-zone view, subnet-zone view). Switching views never corrupts manually fine-tuned coordinates.
- **Deterministic & High Performance**: Ships with a hybrid BVH spatial index, 4-level semantic LOD, automatic WebGL2 / Canvas2D switching, and bit-for-bit deterministic layouts under a fixed `layoutSeed`.

## Layered Architecture

<ArchitectureDiagram />

## Positioning vs. AntV G6 / X6

| Dimension                    | Kaiyang                                                                                                                  | AntV G6                                        | AntV X6                                     |
| :--------------------------- | :----------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------- | :------------------------------------------ |
| **Core Focus**               | Enterprise topology engine for monitoring, ops, and infrastructure                                                       | General-purpose graph analysis & visualization | Flowcharts, ER diagrams, and canvas editors |
| **Native Vue 3 Integration** | Native `<TopoView>` + `useTopo*` + `shallowRef` zero-proxy optimization                                                  | Requires custom container lifecycle wrapper    | Extended via Vue node rendering             |
| **Zones vs. Nested Groups**  | Natively orthogonal: attribute-projected Zones (VPSC anti-overlap) + nested collapsible Groups with cross-zone fragments | Combo grouping                                 | Parent-child node nesting                   |
| **High-Frequency Telemetry** | Built-in `LiveMetricsChannel`, 2Hz+ updates completely bypass the undo stack                                             | Manual partial redraw control                  | High full-redraw cost on DOM/SVG nodes      |
| **Real-Time Collaboration**  | Official `@kaiyangjs/collab-yjs` (HLC conflict resolution + lease locks)                                                 | DIY integration                                | DIY integration                             |

## Browser & Runtime Requirements

- **Browser**: Chrome `>= 90` (or Chromium-based Edge / Electron) with WebGL2 support; automatically falls back to Canvas2D when GPU or WebGL context is unavailable.
- **Framework & Tooling**: Vue `>= 3.3`, TypeScript `>= 5.0`, Node.js `>= 20.0.0`.

## Next Steps

Ready to build? Head to [Quick Start](/en/guide/quick-start) to render your first interactive topology in 5 minutes.
