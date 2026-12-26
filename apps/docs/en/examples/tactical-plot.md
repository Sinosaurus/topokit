# Tactical Plotting & Vector Markup

`@kaiyangjs/plugin-tactical-plot` is a standalone, zero-DOM vector plotting plugin built on the `PluginHost.canvasTools` SPI. It renders directly inside Kaiyang's Canvas2D, 2.5D isometric view, and headless SVG/PNG export pipelines without layering external DOM overlays on top of the graph.

## Live Demo

- Pick any tool from the toolbar (**Attack Arrow**, **Arrow**, **Ellipse Zone**, **Defense Box**, **Flag**, **Marker**, **Brush**, or **Text**) and drag or click on the canvas to plot.
- Ellipses and rectangles use **hollow border & label hit-testing**, so clicking inside a zone still interacts with underlying topology nodes and edges.
- Select any plot and click **Lock** to prevent accidental dragging/deletion and enable **click-through** to underlying topology elements; press `Delete`/`Backspace` to remove an unlocked plot, or `Esc` to return to select mode.

<demo
  vue="TacticalPlotDemo.vue"
  title="Tactical Plotting and Vector Markup"
  description="Pick any plotting tool and drag or click on the canvas. Supports 8 primitives, 4 factions, hollow hit-testing, lock click-through, and undo/redo."
/>

## Key Capabilities

1. **8 Vector Primitives & 4 Factions**: Curved attack arrow, straight arrow, elliptical zone, rectangular defense perimeter, tactical flag, 4 marker icons (`target` / `shield` / `breach` / `hq`), freehand brush, and text callout.
2. **Transient or Document-Persisted Mode**: Defaults to `persistToDoc: false` (transient canvas overlay with interleaved undo/redo); set `persistToDoc: true` to persist into `TopoDocument.extensions['tactical-plots']` for JSON export and Yjs collaboration.
3. **Headless SVG & PNG Export**: All tactical plots automatically render into vector SVG and tiled high-DPI PNG exports via `@kaiyangjs/export`.

> For full options, lifecycle hooks, and API methods, read the [Tactical Plotting Guide](/en/guide/advanced/tactical-plot) and the [`@kaiyangjs/plugin-tactical-plot` API Reference](/en/api/layout-and-plugins#kaiyangjs-plugin-tactical-plot).
