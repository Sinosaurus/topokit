# Custom Device Cards & Multi-Router Edges

**Use Case**: Custom card layouts (vector icon + title + IP subtitle + CPU bar + alarm badge) paired with live switching across **auto-curve**, **straight**, **90° orthogonal**, and **manual-bends** edge routers.

<demo
  vue="CustomNodeEdgeDemo.vue"
  title="Custom Device Cards and 4 Edge Routers"
  description="Switch routing modes and edge/center anchors; double-click any edge to add waypoints or drag orthogonal diamond sliders."
/>

## Key Highlights

- **Custom Domain Pack**: Composes `rect`, `icon`, `text`, `bar`, and `badge` primitives declaratively.
- **Vector Icons**: Registered via `ctx.icons.register()` with automatic theme tinting.
- **4 Routing Modes**: Switch via `engine.execute('edge.setRoute', ...)` with full `Ctrl/Cmd+Z` undo.
