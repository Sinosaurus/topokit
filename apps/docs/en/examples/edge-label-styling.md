# Multi-Label & Edge Label Styling

**Use Case**: Display multiple labels along a single link (e.g., ingress bandwidth, protocol name, RTT/alarm status) with independent positions, normal/2D offsets, `autoRotate`, and pill/border styling.

> See [Edge Labels & Live Metrics](/en/examples/edge-labels) for inline editing and label-first picking.

<demo
  vue="EdgeLabelStylingDemo.vue"
  title="Multi-Label Positioning, Offsets and Custom Styles"
  description="Explore 5 label styles including start/center/end multi-labels, auto-rotate, alert pills, and wireframes."
/>

## Configuration

- **Single Label Override**: Keep `edge.label` and customize `attrs.labelStyle` (`color`, `background`, `borderColor`, `borderRadius`, `fontSize`, `paddingX/Y`, `autoRotate`).
- **Multi-Label Array**: Pass `attrs.labels: EdgeLabelSpec[]` with `position` (`'start' | 'center' | 'end' | 0..1`), `offset` (normal number or `{ x, y }`), and per-label `style`.
