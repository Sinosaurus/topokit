# Minimal Topology & Read-Only Mode

**Use Case**: Monitoring dashboards, ticket pages, or CMDB asset cards that only need read-only rendering, hover tooltips, and zoom/focus with the smallest possible bundle.

<demo
  vue="BasicTopologyDemo.vue"
  title="Minimal Topology and Read-Only Mode"
  description="Read-only mode enabled: left-drag pans directly, hover nodes for tooltips, and use the toolbar to fit or focus alert nodes."
/>

## Key Highlights

- **Minimal Bundle**: Only imports `@kaiyangjs/core`, `@kaiyangjs/scene`, `@kaiyangjs/adapter-kit`, and `@kaiyangjs/vue`.
- **Read-Only Mode**: `:readonly="true"` disables editing gestures and turns left-drag into direct canvas panning.
- **Data-Driven Styling**: Maps `attrs.status` to theme tokens via `styles.encodings`.
- **Zero-Proxy References**: Stores `engineRef` and `selectedIds` in `shallowRef`.
