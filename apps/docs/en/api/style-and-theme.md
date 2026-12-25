# Styling, Themes & Data Encodings API

Covers Kaiyang's layered styling cascade (Theme → Template → Data Encodings → Style Classes → Per-Element Overrides → Interactive States & Visual Lenses).

## Style Values (`StyleValue`) & Properties

Values reference either a semantic theme token or a literal (with optional light/dark adaptive variants):

```ts
export type StyleValue =
  | { token: TokenName }
  | {
      literal: string | number | boolean;
      adaptive?: { light?: string | number | boolean; dark?: string | number | boolean };
    };
```

### Standard `StyleProperty` Keys

| Key                                    | Applies To                 | Description                                                                                                       |
| :------------------------------------- | :------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| `fill`                                 | Node / Group / Zone        | Background fill color                                                                                             |
| `stroke`                               | Node / Edge / Group / Zone | Border or edge stroke color                                                                                       |
| `strokeWidth`                          | Node / Edge / Group        | Stroke width (`wu`)                                                                                               |
| `strokeDash`                           | Node / Edge / Group        | Dash pattern string (e.g., `'6 4'`)                                                                               |
| `opacity`                              | Node / Edge / Group        | Overall opacity `[0, 1]`                                                                                          |
| `textColor`                            | Node / Edge / Group        | Title and label text color                                                                                        |
| `iconTint`                             | Node                       | Vector icon tint color                                                                                            |
| `edgeColor` / `edgeWidth` / `edgeDash` | Edge                       | Edge-specific stroke color, width, and dash                                                                       |
| `arrowSource` / `arrowTarget`          | Edge                       | Endpoint arrow shapes (`'none' \| 'triangle' \| 'vee' \| 'circle'`)                                               |
| `primitive.<id>.<prop>`                | Node template primitive    | Fine-grained primitive override (e.g., `primitive.bg.radius`, `primitive.title.fontSize`, `primitive.alarm.fill`) |

## Style Commands (`style.*`)

```ts
// Per-element override
engine.execute('style.setOverride', {
  ids: ['srv-db-01', 'srv-db-02'],
  props: {
    fill: { literal: '#1e1b4b', adaptive: { light: '#eef2ff', dark: '#1e1b4b' } },
    stroke: { token: 'color.level.warning' },
    strokeWidth: { literal: 2 },
  },
  merge: true,
});

// Declarative style class assignment
engine.execute('style.assignClass', {
  ids: ['sw-core-01'],
  classId: 'critical-tier',
  mode: 'add', // 'add' | 'remove' | 'replace'
});
```

## Data-Driven Encodings (`EncodingRule`)

| Encoder `kind`  | Key Params                                                 | Typical Use                                              |
| :-------------- | :--------------------------------------------------------- | :------------------------------------------------------- |
| `'constant'`    | `{ value: StyleValue }`                                    | Constant style for elements matching `when`              |
| `'categorical'` | `{ path, mapping, fallback? }`                             | Discrete mapping (e.g., `attrs.status` → severity color) |
| `'threshold'`   | `{ path, thresholds: number[], values: StyleValue[] }`     | Stepped numeric ranges (e.g., CPU `0-70 / 70-90 / 90+`)  |
| `'sequential'`  | `{ path, domain: [min, max], tokens: TokenName[], clamp }` | Continuous color ramp interpolation                      |

## Theme System (`ThemeDefinition` & `engine.theme`)

Built-in `'dark'` and `'light'` themes can be extended via `engine.theme.register(...)`:

```ts
engine.theme.register({
  id: 'brand-ocean',
  name: 'Ocean Dark',
  extends: 'dark',
  colorScheme: 'dark',
  primitives: { oceanBg: '#071426', oceanAccent: '#38bdf8' },
  semantic: {
    'color.canvas.bg': { ref: 'oceanBg' },
    'color.accent': { ref: 'oceanAccent' },
    'color.node.surface': '#0f2544',
    'color.node.border': '#1e4b85',
  },
});

engine.theme.apply('brand-ocean');
```

Enable automatic contrast protection with `engine.execute('theme.set', { themeId: 'light', overridePolicy: 'auto-contrast' })`.

### Common Semantic Paint Tokens

| Category               | Tokens                                                                                                                                                                                                                           |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Canvas & Grid**      | `color.canvas.bg`, `color.grid.minor`, `color.grid.major`, `color.snapline`                                                                                                                                                      |
| **Nodes & Bars**       | `color.node.surface`, `color.node.border`, `color.node.icon`, `color.node.track`, `color.bar.track`, `color.bar.normal`, `color.bar.warning`, `color.bar.critical`                                                               |
| **Edges**              | `color.edge.default`, `color.edge.muted`, `color.edge.arrow`, `color.edge.label.bg`                                                                                                                                              |
| **Groups & Zones**     | `color.group.bg`, `color.group.border`, `color.group.header`, `color.group.dropTarget.stroke`, `color.group.dropTarget.fill`, `color.zone.bg`, `color.zone.border`, `color.zone.dropTarget.stroke`, `color.zone.dropTarget.fill` |
| **Alert Levels**       | `color.level.critical`, `color.level.major`, `color.level.warning`, `color.level.normal`, `color.level.unknown`                                                                                                                  |
| **Interaction States** | `color.state.hover`, `color.state.selected`, `color.state.highlight`, `opacity.state.dimmed`, `color.accent`                                                                                                                     |

## Visual Lenses

Visual Lenses are **pure-JSON runtime overlay layers** stacked by `priority` on top of themes and stylesheets (e.g., _"High-CPU Alert Lens"_, _"Critical Path Highlight"_, _"Change Blast Radius"_), optionally persisted to `ViewSettings.savedLenses`:

```ts
const handle = engine.lenses.set({
  id: 'high-cpu-lens',
  name: 'High CPU Alert Lens',
  priority: 10,
  unmatchedPolicy: 'dim',
  nodeRules: [
    {
      when: { op: 'gte', path: 'attrs.cpu', value: 85 },
      state: 'highlight',
      style: { stroke: { token: 'color.level.critical' }, strokeWidth: { literal: 2.5 } },
      badges: [{ id: 'hot', anchor: 'top-right', text: 'HOT', fill: { token: 'color.level.critical' } }],
    },
  ],
  edgeRules: [
    {
      when: { op: 'eq', path: 'attrs.status', value: 'congested' },
      state: 'highlight',
      flowAnimation: { enabled: true, speed: 1.5, color: { token: 'color.level.warning' } },
    },
  ],
});

engine.lenses.saveToView();
engine.lenses.restoreFromView();
```

You can also pass `<TopoView :lenses="lensList" />` reactively or use `useTopoLenses()`.

## Declarative Binding Transforms (`BindingTransform`) & Bar Thresholds

Transform bound values in pure JSON (safe for serialization and server-side SVG export):

| Operator `op`     | Params                                                                            | Example                                         |
| :---------------- | :-------------------------------------------------------------------------------- | :---------------------------------------------- |
| `'dict-map'`      | `{ mapping: Record<string, AttrPrimitive>; default? }`                            | Map `'up' / 'down'` to display labels or colors |
| `'range-map'`     | `{ breaks: number[]; values: AttrPrimitive[] }`                                   | Map numeric ranges to tiers or labels           |
| `'number-format'` | `{ unit?: 'percent' \| 'bps' \| 'bytes' \| 'ms' \| 'count'; decimals?; suffix? }` | Format `1250000000` as `'1.25 Gbps'`            |
| `'template'`      | `{ template: string }`                                                            | String interpolation such as `'CPU {{value}}%'` |

Progress-bar (`bar`) primitives also support `thresholds?: BarThresholdSpec` (`{ warning, critical, warningFill?, criticalFill? }`) for automatic severity coloring.
