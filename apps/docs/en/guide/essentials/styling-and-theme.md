# Styling, Data Encodings & Themes

Kaiyang uses a **declarative 8-layer style cascade** that cleanly separates theme palettes, data-driven encodings, and per-element overrides. Instead of scattering imperative color conditionals across business code, declare attribute-to-token mappings once and let themes adapt automatically.

## Built-in Themes & Switching

Two themes ship out of the box:

- `'dark'` (default): Operations dark theme with deep navy surfaces and high-contrast alarm accents, ideal for NOC screens and monitoring dashboards.
- `'light'`: Crisp light theme suited for reports, documentation screenshots, and print exports.

Switch themes reactively or register custom themes at runtime:

```vue
<!-- Option 1: Reactive prop -->
<TopoView :document="doc" :theme="isDark ? 'dark' : 'light'" />
```

```ts
// Option 2: Register and apply a custom theme on the engine
engine.theme.register({
  id: 'brand-ocean',
  name: 'Brand Ocean',
  extends: 'dark',
  tokens: {
    'color.canvas.bg': '#07131f',
    'color.node.surface': '#0e2236',
    'color.node.border': '#0ea5e9',
    'color.accent': '#38bdf8',
  },
});
engine.theme.apply('brand-ocean');
```

::: warning Custom Theme Validation (Rule V-11)
Custom themes may only override visual tokens (`color.*`, `font.*`). **Metric/dimension tokens (`metric.*`) are forbidden** and will throw on registration, guaranteeing that switching themes never alters node sizes or triggers relayout.
:::

## Data-Driven Encodings (`EncodingRule`)

Map business fields like `attrs.status` or `attrs.cpu` directly to visual channels such as stroke, fill, or width:

```ts
import type { EncodingRule } from '@kaiyangjs/core';

const statusStrokeEncoding: EncodingRule = {
  id: 'node-status-stroke',
  appliesTo: 'node',
  priority: 10,
  channels: {
    stroke: {
      kind: 'categorical',
      path: 'attrs.status',
      mapping: {
        up: { token: 'color.level.normal' },
        degraded: { token: 'color.level.warning' },
        down: { token: 'color.level.critical' },
      },
      fallback: { token: 'color.level.unknown' },
    },
  },
};
```

In addition to `categorical` mappings, encodings support:

- **Guard predicate `when`**: apply only when a condition matches.
- **Continuous ramp `sequential`**: map numeric ranges (e.g., latency `0 ~ 200ms`, CPU `0 ~ 100%`) onto color scales.
- **Automatic Dynamic Legend Sync**: `@kaiyangjs/plugin-legend-filter` reads `doc.styles.encodings` directly to generate live-counted legend filters with zero duplication.

## Per-Element Overrides & Auto-Contrast Protection

Override styles for specific nodes, groups, or edges via atomic transactions:

```ts
engine.execute('style.setOverride', {
  ids: ['srv-db-01'],
  props: {
    fill: { literal: '#1e293b' },
    stroke: { literal: '#f59e0b' },
    strokeWidth: { literal: 2.5 },
  },
  merge: true,
});
```

When `theme.overridePolicy` is `'auto-contrast'` (default), if a user sets a dark literal color (e.g., `#111827`) in light mode and later switches to dark mode, the engine automatically lifts contrast to `>= 3:1` **without mutating the underlying `StyleSheetData`**, preserving the original color when switching back.

## Customizing Nodes, Groups & Edges

All per-element style changes execute through `style.setOverride` or `style.assignClass`, gaining full `Ctrl/Cmd + Z` undo/redo support.

### 1. Node & Badge Styling

| Style Key (`props`)       | Type                            | Description                                                                                                                                                                           |
| :------------------------ | :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fill`                    | `string`                        | Node card background fill                                                                                                                                                             |
| `stroke`                  | `string`                        | Node card border stroke                                                                                                                                                               |
| `strokeWidth`             | `number`                        | Node card border width                                                                                                                                                                |
| `textColor`               | `string`                        | Primary title (`title`) text color                                                                                                                                                    |
| `fontSize` / `fontWeight` | `number`                        | Title font size (`8 ~ 36`) and weight (`100 ~ 900`)                                                                                                                                   |
| `textAlign`               | `'left' \| 'center' \| 'right'` | Title horizontal alignment                                                                                                                                                            |
| `iconTint`                | `string`                        | Vector icon tint color                                                                                                                                                                |
| `primitive.<id>.<prop>`   | `any`                           | Fine-grained override on any template primitive (e.g., `primitive.bg.radius`, `primitive.subtitle.fontSize`, `primitive.alarm.size`, `primitive.alarm.fill`, `primitive.alarm.image`) |

```ts
engine.execute('style.setOverride', {
  ids: ['sw-core-01'],
  props: {
    fill: { literal: '#172554' },
    stroke: { literal: '#38bdf8' },
    strokeWidth: { literal: 2.4 },
    textColor: { literal: '#f8fafc' },
    iconTint: { literal: '#7dd3fc' },
    'primitive.bg.radius': { literal: 12 },
    'primitive.alarm.size': { literal: 'lg' },
  },
  merge: true,
});
```

#### Node Size & Aggregation Stack

- **Custom dimensions**: Set `node.attrs.size = { width: 200, height: 76 }` or drag the 8-direction resize handles on canvas.
- **Aggregate counters**: When `attrs.aggregatedCount > 1` (or `attrs.aggregatedNodeIds.length > 1`), Kaiyang renders a stacked-card effect with a top-right `×N` badge automatically.

#### Multi-Size & Image Badges

`kind: 'badge'` primitives support preset sizes, image rendering, and fine positioning:

- **Size presets (`BadgeSize`)**: `'xs' | 'sm' | 'md' | 'lg' | 'xl'` (radii `6 / 7.5 / 9 / 12 / 15` world units, default `'md'`) or custom numeric radius (`4 ~ 32`).
- **Image rendering (`image`)**: Supports static paths, URLs, SVG Data URIs, and bitmaps, circularly clipped with `cover` fit and a 256-entry LRU cache; falls back to `text` while loading or on error.
- **Built-in `device-card` shortcuts** (`@kaiyangjs/preset-itnet`):
  - Top-right alarm badge: `alarmCount`, `alarmBadgeSize`, `alarmBadgeImage`
  - Top-left tag badge: `badgeImage`, `badgeText`, `badgeSize`, `badgeFill`

### 2. Group Styling

Applies to both expanded dashed containers and collapsed summary cards:

| Style Key (`props`) | Type     | Description                                                                 |
| :------------------ | :------- | :-------------------------------------------------------------------------- |
| `fill`              | `string` | Group background fill (use translucent `rgba(...)` for expanded containers) |
| `stroke`            | `string` | Group border stroke                                                         |
| `strokeWidth`       | `number` | Group border width (default `1.4` expanded, `2.0` collapsed)                |

```ts
engine.execute('style.setOverride', {
  ids: ['grp-ha-fw'],
  props: {
    fill: { literal: 'rgba(168, 85, 247, 0.14)' },
    stroke: { literal: '#a855f7' },
    strokeWidth: { literal: 2.2 },
  },
  merge: true,
});
```

### 3. Edge Styling

| Style Key (`props`)           | Type                                        | Description                                     |
| :---------------------------- | :------------------------------------------ | :---------------------------------------------- |
| `edgeColor`                   | `string`                                    | Edge stroke and arrow color                     |
| `edgeWidth`                   | `number`                                    | Base line width (default `1.2`)                 |
| `edgeDash`                    | `string`                                    | Dash pattern (e.g., `'8,4'`, or `''` for solid) |
| `arrowSource` / `arrowTarget` | `'none' \| 'triangle' \| 'vee' \| 'circle'` | Source and target arrow styles                  |

- **Global width scale (`edgeWidthScale`)**: Pass `<TopoView :edge-width-scale="0.8" />` (`0.4 ~ 3.0`) to thin or thicken all edges and arrows without mutating the document.
- **Focus isolation (`focusMode`)**: Enable `<TopoView :focus-mode="true" />` to highlight 1-hop links on hover/selection and dim unrelated edges in high-fanout graphs.
- **Routing mode**: Call `engine.execute('edge.setRoute', { edgeId, route })` to switch between `auto-curve`, `straight`, `orthogonal`, and `manual-bends`.

### 4. Resetting Overrides

```ts
engine.transaction('style:clear', (apply) => {
  apply({ op: 'style.override.set', id: 'srv-db-01', value: null });
  apply({ op: 'style.assign', id: 'srv-db-01', classes: [] });
});
```

## 8-Layer Cascade Priority

Merged property-by-property from lowest to highest priority:

1. Node / edge template defaults (`templateDefaults`)
2. Active theme base tokens
3. Inherited ancestor group classes (`classAssignments`)
4. Element's own assigned classes
5. Data-driven `encodings` (ascending `priority`)
6. Per-element manual overrides (`styles.overrides[id]`)
7. Interactive state modifiers (`hover` / `selected` / `dimmed` / `highlighted`)
8. Automatic contrast protection (`auto-contrast`)
