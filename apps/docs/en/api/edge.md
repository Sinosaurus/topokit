# Edges, Routing, Arrows & Animation API

Complete reference for Kaiyang's edge data model, styling, global width scaling, bidirectional arrows, routing modes, parallel edge fans, multi-labels, and flow animations.

## Edge Data Model (`EdgeRecord`)

Stored in `doc.graph.edges`; per-edge routing overrides live in `doc.views[viewKey].edgeRoutes[edgeId]`:

| Field                       | Type        | Required | Description                                                                        |
| :-------------------------- | :---------- | :------: | :--------------------------------------------------------------------------------- |
| `id`                        | `ElementId` |    ✓     | Unique edge ID                                                                     |
| `type`                      | `string`    |    ✓     | Edge template type (e.g., `'physical-link'`, `'logical-link'`)                     |
| `source` / `target`         | `ElementId` |    ✓     | Endpoint node IDs (cross-group edges aggregate automatically when groups collapse) |
| `sourcePort` / `targetPort` | `string`    |    -     | Bound port IDs matching `NodeRecord.ports[].id`                                    |
| `directed`                  | `boolean`   |    ✓     | Whether to draw a target arrow by default                                          |
| `label`                     | `string`    |    -     | Midpoint edge label (prioritized during hit-testing)                               |
| `attrs`                     | `Attrs`     |    ✓     | Business metadata (`bandwidth`, `latencyMs`, `protocol`, etc.)                     |
| `zIndex`                    | `number`    |    -     | Explicit stacking order                                                            |

## Edge Styling, Global Width & Focus Mode

Configure per-edge styles via `style.setOverride` or `styles.classes` (see [Edge Styling](/en/examples/edge-styling)):

| Key                           | Type         | Description                                            |
| :---------------------------- | :----------- | :----------------------------------------------------- |
| `edgeColor` / `stroke`        | `StyleValue` | Stroke and arrow color                                 |
| `edgeWidth` / `strokeWidth`   | `StyleValue` | Base line width (`wu`)                                 |
| `edgeDash` / `strokeDash`     | `StyleValue` | Dash pattern (`'6 4'`, `'8 4 2 4'`, or `''` for solid) |
| `opacity`                     | `StyleValue` | Opacity `[0, 1]`                                       |
| `arrowSource` / `arrowTarget` | `StyleValue` | `'none' \| 'triangle' \| 'vee' \| 'circle'`            |

Global `<TopoView>` props:

- `edgeWidthScale` (default `1`, recommended `0.4 ~ 3.0`): scales all edges and arrows without mutating the document.
- `focusMode` (default `false`): highlights 1-hop incident edges/neighbors on hover or selection and dims the rest.
- `edgeAnchorMode` (`'edge' | 'center'`, default `'edge'`): border-snapped vs. center-anchored endpoints.
- `parallelGap` (default `24`): fan spacing between parallel edges (`wu`).

## Routing Modes (`EdgeRouteOverride`)

Apply via `engine.execute('edge.setRoute', { edgeId, route })` (pass `null` to reset):

| Field                           | Type                                                                             | Default                 | Description                                                                                 |
| :------------------------------ | :------------------------------------------------------------------------------- | :---------------------- | :------------------------------------------------------------------------------------------ |
| `mode`                          | `'auto-curve' \| 'straight' \| 'orthogonal' \| 'manual-curve' \| 'manual-bends'` | `'auto-curve'`          | Parallel fan curve, straight, 90° rounded orthogonal, manual curvature, or manual waypoints |
| `anchorMode`                    | `'edge' \| 'center'`                                                             | Inherited               | Per-edge endpoint clipping override                                                         |
| `sourceAnchor` / `targetAnchor` | `{ x: number; y: number }`                                                       | `undefined`             | Normalized anchor in `[-0.5, 0.5]` relative to node center                                  |
| `curvature`                     | `number`                                                                         | `0`                     | Normal control-point offset ratio for `manual-curve`                                        |
| `orthoOffset`                   | `number`                                                                         | `0`                     | Middle trunk offset for `orthogonal` (updated by diamond slider drag)                       |
| `cornerRadius`                  | `number`                                                                         | `6`                     | Corner rounding radius for `orthogonal` (`0` for sharp 90°)                                 |
| `bends`                         | `BendPoint[]`                                                                    | `undefined`             | Relative `{ t, n, smooth }` waypoints that transform proportionally when endpoints move     |
| `labelPosition`                 | `{ t: number; offset: number }`                                                  | `{ t: 0.5, offset: 0 }` | Label position ratio `t` and normal offset                                                  |

## Dual & Multi-Label Configuration

Beyond midpoint `edge.label`, `edge.attrs` supports:

- `sourceLabel` (`startLabel`) and `targetLabel` (`endLabel`) near `t ≈ 0.18` and `t ≈ 0.82` (ideal for interface names like `GE0/0/1` ↔ `GE0/0/2`).
- `secondaryLabel` (`subLabel`) stacked below the midpoint label.
- `labels: EdgeLabelConfig[]` for arbitrary multi-label positioning (`0..1` or `'start' | 'center' | 'end'`), `offset`, `autoRotate`, and pill/border styling.

## Edge & Flow Animations

Three precedence layers (highest to lowest):

1. `<TopoView :edge-animations="{ e1: { effect: 'comet', direction: 'bidirectional', packetCount: 2 } }" />`
2. Document attribute `edge.attrs.animation`
3. `<TopoView :flow-animation="state" />` or `VisualLensEdgeRule.flowAnimation`

7 built-in effects: `'arrow-flow'`, `'grow'`, `'dash-dot'`, `'dash'`, `'dot'`, `'comet'`, `'pulse'`.
Directions: `'forward' | 'reverse' | 'bidirectional' | 'ping-pong' | 'round-trip'` (or `reflow: true` for automatic arrow reversal on return). Supports parallel multi-edge launch (`mode: 'parallel'` or `activeSteps`), order badges (`order` / `orderLabel` / `showEdgeOrder`), and batch removal (`removeAnimatedEdges` / `clearAnimatedEdges` / `removeEdgeAnimationsFromEngine`).

```ts
export interface EdgeAnimationConfig {
  enabled?: boolean;
  effect?: 'dash-dot' | 'dash' | 'dot' | 'comet' | 'pulse' | 'grow' | 'arrow-flow';
  direction?: 'forward' | 'reverse' | 'bidirectional' | 'ping-pong' | 'round-trip';
  reflow?: boolean;
  speed?: number; // 0.1 ~ 6, default 1
  packetCount?: number; // 1 ~ 6, default 1
  color?: string;
  order?: number | string;
  orderLabel?: number | string | EdgeAnimationOrderLabelConfig;
}
```

## Edge Commands Quick Reference

| Command               | Payload                                                         | Description                                              |
| :-------------------- | :-------------------------------------------------------------- | :------------------------------------------------------- |
| `'graph.applyPatch'`  | `{ upsertEdges?, removeEdges?, attrsMerge, cascade }`           | Batch CRUD edges                                         |
| `'edge.setRoute'`     | `{ view?, edgeId, route: EdgeRouteOverride \| null }`           | Set routing mode, waypoints, orthogonal offset, or reset |
| `'edge.reconnect'`    | `{ edgeId, end: 'source' \| 'target', nodeId, port? }`          | Reconnect source or target to another node/port          |
| `'element.setZOrder'` | `{ ids, action: 'front' \| 'back' \| 'forward' \| 'backward' }` | Adjust edge z-order                                      |
