# `@kaiyangjs/plugin-tactical-plot`

English | [简体中文](./README.zh-CN.md)

Zero-DOM interactive tactical plotting and vector annotation plugin for the Kaiyang microkernel. Attaches non-intrusively via the standard `PluginHost.canvasTools` SPI to the rendering, pointer interaction, time-interleaved undo/redo, and SVG/PNG export pipelines.

## Key Capabilities

- **8 Vector Markup Shapes**: Curved attack arrow (`attack-arrow`), straight arrow (`arrow`), ellipse zone (`ellipse`), defense rectangle (`rect`), waving flag (`flag`), tactical marker (`marker`: target/shield/breach/command), freehand stroke (`freehand`), and text callout (`text`).
- **Hollow Hit-Testing & Lock Pass-Through**: `ellipse` and `rect` hit-test only on their border bands and label pills so underlying nodes and edges remain clickable, draggable, and double-clickable. Setting `locked: true` passes pointer events through to the topology and blocks accidental `Delete`.
- **Dual History Modes & Interleaved Undo/Redo**: Run as a transient canvas layer (zero `TopoDocument` pollution, interleaved with `engine.history` by chronological sequence on `Cmd/Ctrl+Z`) or opt into `TopoDocument.extensions` persistence.
- **Dual Zero-DOM Canvas2D & Headless SVG Output**: Fully integrated with `@kaiyangjs/export-svg` and full-graph tiled PNG raster export.

## Quick Start

```ts
import { createTopoEngine } from '@kaiyangjs/core';
import { createTacticalPlotPlugin, TACTICAL_PLOT_PLUGIN_NAME } from '@kaiyangjs/plugin-tactical-plot';

const tacticalPlugin = createTacticalPlotPlugin({ persistToDoc: false });
const engine = createTopoEngine({ plugins: [tacticalPlugin] });
const api = engine.plugins.getApi(TACTICAL_PLOT_PLUGIN_NAME);
```

## Requirements

- Node.js `>= 20.0.0`
- Modern browsers (Chrome `>= 90`)

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
