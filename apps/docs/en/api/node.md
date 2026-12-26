# Nodes, Ports & Badges API

Complete reference for Kaiyang's node data model, custom sizing & typography, multi-size & image badges, semantic status icons, ports, SVG icon tinting, node animations, and node commands.

## Node Data Model (`NodeRecord`)

Stored in `doc.graph.nodes`; geometry positions live in `doc.views[viewKey].positions[nodeId]`:

| Field      | Type                | Required | Description                                                                                                        |
| :--------- | :------------------ | :------: | :----------------------------------------------------------------------------------------------------------------- |
| `id`       | `ElementId`         |    ✓     | Unique ID (shared namespace with edges/groups, `^[A-Za-z0-9][A-Za-z0-9._:\-]{0,127}$`)                             |
| `type`     | `string`            |    ✓     | Node template type (e.g., `'device-card'`); falls back to built-in `fallback` if unregistered                      |
| `label`    | `string`            |    -     | Primary node title                                                                                                 |
| `attrs`    | `Attrs`             |    ✓     | JSON-serializable business & visual attributes (`status`, `size`, `style`, `badges`, etc.)                         |
| `groupId`  | `ElementId \| null` |    ✓     | Parent group ID, or `null` for root canvas                                                                         |
| `ports`    | `PortRecord[]`      |    -     | Node connection ports bound via edge `sourcePort` / `targetPort`                                                   |
| `rotation` | `number`            |    -     | Clockwise rotation in degrees (normalized to `[0, 360)`), applied to rendering, hit-testing, ports & edge clipping |
| `zIndex`   | `number`            |    -     | Explicit stacking order (maintained via `element.setZOrder`)                                                       |

## Custom Size, Radius & Typography

Override node dimensions and text styling without writing a new template (see [Custom Size, Radius & Typography](/en/examples/node-style-custom)):

| Location                                            | Type                                | Description                                                                                      |
| :-------------------------------------------------- | :---------------------------------- | :----------------------------------------------------------------------------------------------- |
| `node.attrs.size`                                   | `{ width: number; height: number }` | Card width & height in world units (`wu`); also updated when dragging 8-direction resize handles |
| `styles.overrides[id].fill`                         | `StyleValue`                        | Card background fill                                                                             |
| `styles.overrides[id].stroke`                       | `StyleValue`                        | Card border stroke                                                                               |
| `styles.overrides[id].strokeWidth`                  | `StyleValue`                        | Card border width                                                                                |
| `styles.overrides[id].textColor`                    | `StyleValue`                        | Primary text color                                                                               |
| `styles.overrides[id]['primitive.<id>.radius']`     | `StyleValue`                        | Corner radius for a rect primitive (e.g., `primitive.bg.radius`)                                 |
| `styles.overrides[id]['primitive.<id>.fontSize']`   | `StyleValue`                        | Font size (`px`) for a text primitive                                                            |
| `styles.overrides[id]['primitive.<id>.fontWeight']` | `StyleValue`                        | Font weight (`400` / `600` / `700`)                                                              |
| `styles.overrides[id]['primitive.<id>.textAlign']`  | `StyleValue`                        | Horizontal alignment (`'left' \| 'center' \| 'right'`)                                           |

## Badges & Aggregate Counters

Declare `kind: 'badge'` primitives in templates or pass `attrs.badges` (see [Node Badges](/en/examples/node-badges)):

| Field                | Type                                                           | Required | Description                                                                                              |
| :------------------- | :------------------------------------------------------------- | :------: | :------------------------------------------------------------------------------------------------------- |
| `id`                 | `string`                                                       |    ✓     | Unique badge ID passed as `badgeId` on click                                                             |
| `anchor`             | `'top-left' \| 'top-right' \| 'bottom-left' \| 'bottom-right'` |    ✓     | Corner anchor                                                                                            |
| `size`               | `Binding<'xs' \| 'sm' \| 'md' \| 'lg' \| 'xl' \| number>`      |    -     | Preset radii (`6 / 8 / 10 / 13 / 16 wu`) or numeric radius                                               |
| `text`               | `Binding<string>`                                              |    -     | Badge text (e.g., `'3'`, `'×6'`, `'NEW'`); renders alongside `image` in `pill`/`rounded`/`square` shapes |
| `image`              | `Binding<string>`                                              |    -     | PNG/JPG/WebP URL, Data URI, inline `<svg>`, or `.svg` path                                               |
| `imageFit`           | `Binding<'cover' \| 'contain'>`                                |    -     | `'cover'` (default) or `'contain'`                                                                       |
| `imageTint`          | `Binding<string>`                                              |    -     | Dynamic tint for inline SVG / SVG Data URI                                                               |
| `fill` / `textColor` | `Binding<string>`                                              |  ✓ / -   | Background and text colors                                                                               |
| `visible`            | `Binding<boolean>`                                             |    -     | Conditional visibility binding                                                                           |
| `offset`             | `{ x: number; y: number }`                                     |    -     | Fine offset relative to corner anchor                                                                    |

### Aggregate Badge Images & Semantic Status Icons

- Set `attrs.aggregatedCount > 1` with `attrs.aggregatedBadgeImage` or full `attrs.aggregatedBadge` (`{ image, imageFit, imageTint, text, shape, fill, size }`) to render stacked aggregate badges on nodes or collapsed groups.
- Semantic shortcuts on `attrs`: `childrenCount` (bottom-right blue counter, `99+` cap), `markCount` (top-left amber counter), `statusIcons` (`online`, `offline`, `warning`, `error`, `locked`, `maintenance`), and `statusColors`.
- Listen to `@badge-click` or check `payload.part === 'badge'` in `@node-click`.

## Ports (`PortRecord`)

| Field             | Type                                               | Required | Description                                                                 |
| :---------------- | :------------------------------------------------- | :------: | :-------------------------------------------------------------------------- |
| `id`              | `string`                                           |    ✓     | Port ID unique within the node (e.g., `'eth0'`, `'in-1'`)                   |
| `side`            | `'top' \| 'right' \| 'bottom' \| 'left' \| 'auto'` |    ✓     | Node border side                                                            |
| `offset`          | `number`                                           |    -     | Normalized position `[0, 1]` along the side (evenly distributed if omitted) |
| `label` / `attrs` | `string` / `Attrs`                                 |    -     | Display label and business metadata                                         |

## Node Templates (`NodeTemplateDefinition`)

| Field        | Type                                                                          | Required | Description                                                            |
| :----------- | :---------------------------------------------------------------------------- | :------: | :--------------------------------------------------------------------- |
| `type`       | `string`                                                                      |    ✓     | Template name matching `NodeRecord.type`                               |
| `size`       | `{ width: MetricRef \| number; height: MetricRef \| number }`                 |    ✓     | Default card dimensions                                                |
| `shape`      | `'rect' \| 'round-rect' \| 'circle' \| 'diamond' \| 'hexagon'`                |    ✓     | Outline used for hit-testing and border-snapped edge clipping          |
| `primitives` | `PrimitiveSpec[]`                                                             |    ✓     | Up to 12 primitives (`rect`, `icon`, `text`, `badge`, `bar`, `custom`) |
| `autoSize`   | `{ textPrimitive: string; minWidth: number; maxWidth: number }`               |    -     | Deterministic text-driven auto-width                                   |
| `states`     | `Record<'hover' \| 'selected' \| 'highlighted' \| 'dimmed', StateModifier[]>` |    -     | Interactive state modifiers                                            |

## SVG Icons & Dynamic Tinting

Icon primitives and badge images natively support inline `<svg>`, `data:image/svg+xml` Data URIs, and `.svg` URLs. Tint priority: `node.attrs.iconColor` / `iconTint` → `styles.overrides[id].iconTint` → `primitive.tint`.

`@kaiyangjs/vue` also exports `isSvgIconSource`, `recolorSvgMarkup`, and `buildTintedSvgDataUri`.

## Node Animations (`NodeAnimationConfig`)

Configure via `<TopoView :node-animations="..." />` or `node.attrs.animation` (see [Animation Basics](/en/examples/animation-basics)):

| `effect`        | Visual Behavior                                | Typical Use                      |
| :-------------- | :--------------------------------------------- | :------------------------------- |
| `'pulse'`       | Smooth outer halo pulse                        | Active flow / online highlight   |
| `'ripple'`      | Concentric expanding water ripples             | Alarm broadcast, hotspot devices |
| `'breathe'`     | Gentle breathing scale + glow                  | Load fluctuation, active standby |
| `'shake'`       | High-frequency horizontal shake + alert border | Faults, blocking errors          |
| `'rotate-ring'` | Orbiting luminous scanner ring                 | AI inference, sync/loading tasks |

## Node Commands Quick Reference

| Command               | Payload                                                                                            | Description                                        |
| :-------------------- | :------------------------------------------------------------------------------------------------- | :------------------------------------------------- |
| `'graph.applyPatch'`  | `{ upsertNodes?, removeNodes?, attrsMerge, cascade }`                                              | Batch CRUD nodes                                   |
| `'node.move'`         | `{ view?, ids, delta: { x, y }, snap? }`                                                           | Translate nodes by relative delta                  |
| `'node.setPosition'`  | `{ view?, positions: Array<{ id, value: [x, y] }> }`                                               | Set absolute world positions                       |
| `'node.pin'`          | `{ view?, ids, pin: { kind: 'hard' \| 'soft', strength?, source } \| null }`                       | Hard/soft pin or unpin                             |
| `'node.align'`        | `{ view?, ids, type: 'left' \| 'right' \| 'top' \| 'bottom' \| 'center-x' \| 'center-y', sizes? }` | Batch align nodes (undoable)                       |
| `'node.distribute'`   | `{ view?, ids, axis: 'horizontal' \| 'vertical', gap?, sizes? }`                                   | Even horizontal/vertical distribution              |
| `'node.rotate'`       | `{ ids, rotation: number, relative?: boolean }`                                                    | Absolute or relative rotation (`[0, 360)`)         |
| `'node.setPorts'`     | `{ nodeId, ports: readonly PortRecord[] }`                                                         | Replace node ports & clean dangling edge port refs |
| `'element.setZOrder'` | `{ ids, action: 'front' \| 'back' \| 'forward' \| 'backward' }`                                    | Adjust z-order stacking                            |
