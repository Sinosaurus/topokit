# Order Badges & Batch Animation Removal

Demonstrates attaching `circle`, `pill`, and `rounded` order badges to animated edges, enabling automatic 1-based numbering via `showEdgeOrder: true`, and batch-removing animations with `removeAnimatedEdges()` / `clearAnimatedEdges()`.

<demo
  vue="AnimationOrderAndBatchDemo.vue"
  title="Edge Order Labels and Batch Animation Removal"
  description="Toggle per-edge order labels vs. flow auto-numbering, adjust badge shape/position, and test batch removal."
/>

## Key Highlights

- **Per-Edge Order**: Pass `order: 1` or `orderLabel: { text: 'Step 1', shape: 'pill', position: 'center', background: '#0284c7' }`.
- **Flow Auto-Numbering**: Enable `showEdgeOrder: true` on `:flow-animation` and override specific edges via `step.orderLabel` or `step.edgeOrderLabels`.
- **Undoable Batch Removal**: Call `topoRef.value?.removeAnimatedEdges(ids)` or `clearAnimatedEdges()`, or headless `removeEdgeAnimationsFromEngine(engine, ids?)`.
