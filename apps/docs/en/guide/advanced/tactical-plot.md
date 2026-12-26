# Tactical Plotting & Vector Markup

`@kaiyangjs/plugin-tactical-plot` is Kaiyang's official **zero-DOM, opt-in** vector tactical plotting plugin. Mounted through the microkernel `PluginHost.canvasTools` SPI, it renders directly inside the engine's Canvas2D, 2.5D isometric view, and headless SVG/PNG export pipelines—without stacking fragile HTML/SVG overlay layers on top of the topology.

> Try it live in the [Tactical Plotting Example](/en/examples/tactical-plot) or click **Tactical Plot** in the Playground toolbar.

## Installation & Registration

Install the package on demand; applications that do not register the plugin pay zero bundle cost:

```bash
pnpm add @kaiyangjs/plugin-tactical-plot
```

Pass `createTacticalPlotPlugin()` into `engineOptions.plugins` and retrieve its typed control API in `@ready`:

```ts
import {
  createTacticalPlotPlugin,
  TACTICAL_PLOT_PLUGIN_NAME,
  type TacticalPlotPluginApi,
} from '@kaiyangjs/plugin-tactical-plot';

const tacticalPlugin = createTacticalPlotPlugin({
  defaultFaction: 'red',
  persistToDoc: false,
  defaultStyle: {
    animated: true,
    dashed: false,
    markerIcon: 'target',
  },
  resolveDefaultLabel(kind, faction) {
    return `${faction.toUpperCase()} ${kind}`;
  },
  onPlotDblClick({ plot }) {
    console.log('Double-clicked plot:', plot.id, plot.label);
  },
});
```

```vue
<TopoView :document="doc" :engine-options="{ domainPacks: [itNetPack], plugins: [tacticalPlugin] }" @ready="onReady" />
```

```ts
function onReady(engine: TopoEngineInstance) {
  const api = engine.plugins.getApi<TacticalPlotPluginApi>(TACTICAL_PLOT_PLUGIN_NAME);
  if (!api) return;

  // Subscribe to reactive snapshots for your custom toolbar UI
  const sub = api.onStateChange((snapshot) => {
    console.log(snapshot.activeTool, snapshot.plots.length, snapshot.canUndo);
  });

  api.setFaction('red');
  api.setActiveTool('attack-arrow');
}
```

## 8 Plotting Primitives & 4 Factions

### Primitives (`TacticalPlotKind`)

| `kind`           | Name            | Gesture               | Common Use Cases                                                     |
| ---------------- | --------------- | --------------------- | -------------------------------------------------------------------- |
| `'attack-arrow'` | Attack Arrow    | Drag start → end      | Red-team primary attack axis, lateral movement, curved tapered arrow |
| `'arrow'`        | Straight Arrow  | Drag start → end      | Blue-team counter-trace, dispatch vector, directional callout        |
| `'ellipse'`      | Elliptical Zone | Drag bounding box     | Compromised blast radius, containment perimeter (hollow hit-testing) |
| `'rect'`         | Defense Box     | Drag diagonal corners | Core defense zone, isolation boundary (hollow hit-testing)           |
| `'flag'`         | Tactical Flag   | Single click          | Capture point, core stronghold anchor                                |
| `'marker'`       | Tactical Marker | Single click          | `target`, `shield`, `breach`, or `hq` icon markers                   |
| `'freehand'`     | Freehand Brush  | Drag to sketch        | Ad-hoc situation sketching and route annotation                      |
| `'text'`         | Text Callout    | Single click          | Standalone tactical label badge                                      |

### Factions (`TacticalFaction`)

Four built-in high-contrast palettes (`TACTICAL_FACTION_PALETTE`), overridable per item via `style.color`:

- `'red'`: Red team (attack / breach / alert — rose red)
- `'blue'`: Blue team (defense / isolation / counter — sky blue)
- `'amber'`: Alert / warning (high-risk anomaly — amber gold)
- `'neutral'`: Neutral (general drill / informational — emerald green)

## Interaction & Non-Intrusive Hit-Testing

- **Auto-return to Select mode**: After finishing a stroke or click placement, `activeTool` automatically resets to `null` (select mode) to prevent accidental extra shapes. Hold `Shift` to place multiple items continuously.
- **Hollow zone hit-testing**: `ellipse` and `rect` only capture clicks along their perimeter border and label badge—clicking inside the hollow interior still selects and drags underlying topology nodes/edges normally.
- **Locked click-through (`locked: true`)**: Locked plots cannot be dragged, resized, or deleted via `Delete`/`Backspace`. When a click lands on a locked plot directly above a topology node or edge, the event automatically passes through to the underlying topology.
- **Handles & scaling**: Selected two-point primitives expose endpoint/corner handles; single-point primitives (`flag`, `marker`, `text`) support dragging and scaling via `style.scale` or corner handles.
- **Keyboard shortcuts**:
  - `Esc`: Cancels active gesture → exits active tool → clears selected plot.
  - `Delete` / `Backspace`: Deletes the currently selected unlocked plot.

## Transient Overlay vs. Document Persistence

Toggle `persistToDoc` at creation time or dynamically via `api.setPersistEnabled(boolean)`:

| Mode                    | `persistToDoc` | Storage                                                              | Undo / Redo                                                                       | Best For                                                               |
| ----------------------- | -------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Transient (Default)** | `false`        | Plugin memory                                                        | Interleaved chronologically with engine commands without mutating `TopoDocument`  | Live briefings, tabletop drills, read-only topology overlays           |
| **Persistent**          | `true`         | `TopoDocument.extensions[extensionKey]` (default `'tactical-plots'`) | Integrated into engine `history` stack, JSON serialization, and Yjs collaboration | Saving exercise playbooks, collaborative annotation, replayable drills |

You can also call `api.saveToDocument()` or `api.loadFromDocument()` explicitly on demand.

## Headless SVG & High-Res PNG Export

Because the plugin registers a `renderSvg` hook on `canvasTools`, calling `exportSvg(engine)` or `exportPngTiled(engine)` from `@kaiyangjs/export` automatically embeds every tactical plot as crisp vector geometry alongside the topology graph.

## Options & API Reference

### `TacticalPlotPluginOptions`

| Option                                           | Type                                     | Default            | Description                                                                                           |
| ------------------------------------------------ | ---------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------- |
| `initialPlots`                                   | `readonly TacticalPlotItem[]`            | `[]`               | Initial tactical plots loaded on mount                                                                |
| `persistToDoc`                                   | `boolean`                                | `false`            | Persist plots to `TopoDocument.extensions`                                                            |
| `extensionKey`                                   | `string`                                 | `'tactical-plots'` | Key under `TopoDocument.extensions`                                                                   |
| `defaultFaction`                                 | `TacticalFaction`                        | `'red'`            | Default faction for newly created plots                                                               |
| `defaultStyle`                                   | `Partial<TacticalPlotStyle>`             | `{}`               | Default style (`dashed`, `animated`, `markerIcon`, `strokeWidth`, `fillOpacity`, `fontSize`, `scale`) |
| `resolveDefaultLabel`                            | `(kind, faction, markerIcon?) => string` | Built-in default   | Custom default label generator (recommended for localized apps)                                       |
| `onPlotsChange`                                  | `(plots) => void`                        | —                  | Fired whenever the plot list changes                                                                  |
| `onSelectionChange`                              | `(selectedId) => void`                   | —                  | Fired when selected plot ID changes                                                                   |
| `onToolChange`                                   | `(tool) => void`                         | —                  | Fired when active drawing tool changes                                                                |
| `onPlotCreate` / `onPlotUpdate` / `onPlotDelete` | `(plot) => void`                         | —                  | Per-item lifecycle hooks                                                                              |
| `onPlotDblClick`                                 | `({ plot, clientX, clientY }) => void`   | —                  | Fired on double-clicking a plot (e.g. to open a label editor)                                         |

### `TacticalPlotPluginApi`

| Method                                                                    | Description                                                                                                                                         |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getState()` / `onStateChange(cb)`                                        | Read or subscribe to the full state snapshot (`plots`, `activeTool`, `faction`, `defaults`, `selectedPlotId`, `persistToDoc`, `canUndo`, `canRedo`) |
| `getPlots()` / `setPlots(next, opts?)`                                    | Read or replace all plots in batch (ideal for loading drill presets)                                                                                |
| `setActiveTool(tool)` / `setFaction(faction)` / `setDefaults(style)`      | Switch active tool, faction, or default style                                                                                                       |
| `updatePlot(id, updater)` / `deletePlot(id, { force? })` / `clearPlots()` | Mutate, delete, or clear tactical plots                                                                                                             |
| `undo()` / `redo()` / `canUndo()` / `canRedo()`                           | Step through tactical plot undo/redo history                                                                                                        |
| `setPersistEnabled(enabled)` / `saveToDocument()` / `loadFromDocument()`  | Toggle persistence or sync with `TopoDocument` on demand                                                                                            |

See also the [Extensions API Reference — `@kaiyangjs/plugin-tactical-plot`](/en/api/layout-and-plugins#kaiyangjs-plugin-tactical-plot).
