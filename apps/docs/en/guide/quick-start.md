# Quick Start

Pick the minimal package combination for your use case and get your first interactive Vue 3 topology running in 5 minutes.

## Install by Scenario

Kaiyang follows a strict modular packaging strategy. Choose packages based on whether you are building a **read-only dashboard** or a **full editing & analysis workbench**:

### Scenario A: Read-Only Viewer / Monitoring Dashboard (Lightest)

If you only need to render a topology with pan/zoom, click selection, live status highlights, and hover tooltips, install just the 4 core packages (no layout engine, collaboration, or heavy editor UI):

```bash
pnpm add @kaiyangjs/core @kaiyangjs/scene @kaiyangjs/adapter-kit @kaiyangjs/vue
```

To use the official IT network device cards and security-zone preset, add the domain pack:

```bash
pnpm add @kaiyangjs/preset-itnet
```

::: tip Bundle Size Reference (Measured ESM + Gzip)
- Core rendering pipeline (`@kaiyangjs/core` + `@kaiyangjs/scene` + `@kaiyangjs/adapter-kit` + `@kaiyangjs/vue`): ~**87.5 kB gzip**
- `@kaiyangjs/preset-itnet`: ~**3.8 kB gzip**
- `@kaiyangjs/layout`: ~**9.0 kB gzip** (only needed for client-side automatic layout)
- `@kaiyangjs/export-svg` / `@kaiyangjs/export-png`: ~**2.8 kB** / **3.3 kB gzip** (recommended to lazy-load via dynamic `import()` on export click)
:::

### Scenario B: Full Topology Editing & Analysis Workbench

Add layouts, legend filtering, pathfinding, minimap, export, or collaboration as needed:

```bash
pnpm add @kaiyangjs/core @kaiyangjs/scene @kaiyangjs/adapter-kit @kaiyangjs/vue @kaiyangjs/preset-itnet \
  @kaiyangjs/layout @kaiyangjs/plugin-pathfinder @kaiyangjs/plugin-legend-filter \
  @kaiyangjs/export-svg @kaiyangjs/export-png
```

## Your First Topology

Below is a live, interactive Vue 3 SFC example that loads the built-in IT network demo document, enables the dark ops theme and security-zone view, and listens to selection and ready events (expand the code block below to inspect or copy the full SFC):

<demo vue="QuickStartDemo.vue" title="Your First Interactive Topology" description="Use the toolbar buttons to toggle light/dark themes and security-zone views; supports wheel zoom, node dragging, and hover tooltips." />

::: warning Important: Never wrap engine instances in deep `ref` / `reactive`
`TopoEngineInstance` maintains high-frequency spatial indexes and render caches internally. Always store engine references or selection arrays using `shallowRef` (never `ref` or `reactive`) to avoid Vue's deep Proxy tracking overhead.
:::

## 3 Tips for Read-Only Dashboards

When embedding a read-only topology (e.g., NOC dashboards or CMDB detail cards):

1. Pass `:readonly="true"` to disable dragging, deletion, and edge editing automatically—left-drag pans the canvas directly.
2. If your backend already supplies node coordinates in `views.__none__.positions`, you don't need `@kaiyangjs/layout` at all.
3. Lazy-load `@kaiyangjs/export-svg` or `@kaiyangjs/export-png` inside button click handlers via `await import(...)` to keep your initial bundle lean.

See [Minimal Topology & Read-Only Mode](/en/examples/basic-topology) for the full code.

## Next Steps

- Learn the topology JSON schema: [Document & Data Model](/en/guide/essentials/data-model)
- Explore `<TopoView>` props, events, and composables: [Component, Events & Composables](/en/guide/essentials/component-and-events)
