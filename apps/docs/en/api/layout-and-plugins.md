# Layouts, Plugins, Collaboration & Export API

Consolidated API signatures for Kaiyang's modular ecosystem packages. All pure functions are zero-DOM and run identically in browsers, Web Workers, and Node.js.

## `@kaiyangjs/layout`

### `runDocumentLayout(doc, opts?)`

Deterministic full-graph layout returning `Record<ElementId, Vec2>`:

| Option                | Type                                                                                      | Default     | Description                       |
| :-------------------- | :---------------------------------------------------------------------------------------- | :---------- | :-------------------------------- |
| `algorithm`           | `'dagre' \| 'elk-layered' \| 'grid' \| 'force' \| 'circular' \| 'concentric' \| 'radial'` | `'dagre'`   | Layout algorithm                  |
| `direction`           | `'TB' \| 'BT' \| 'LR' \| 'RL'`                                                            | `'TB'`      | Layered layout direction          |
| `nodeGap` / `rankGap` | `number`                                                                                  | `48` / `96` | Intra-rank and inter-rank spacing |
| `seed`                | `number`                                                                                  | `42`        | Deterministic PRNG seed           |
| `respectHardPins`     | `boolean`                                                                                 | `true`      | Keep `hard`-pinned nodes fixed    |

### `runSubgraphLayout(doc, nodeIds, opts?)`

Relayouts only `nodeIds` in place within their existing bounding centroid (`algorithm`, `avoidOverlap`, `padding`).

### `runDocumentIncrementalLayout(doc, opts?)`

Places new or targeted nodes (`targetIds`, `treatTargetsAsNew`, `maxDisplacement`, `stability`, `seed`) into collision-free space near neighbors while preserving existing regions.

## `@kaiyangjs/plugin-pathfinder`

- `computeNHopNeighborhood(doc, seedNodeIds, { maxHops?, direction?, edgeFilter? })`: extracts N-hop reachable nodes & edges (`direction`: `'out' | 'in' | 'both'`).
- `findKShortestPaths(doc, sourceId, targetId, { k?, respectDirected?, weightAttr? })`: Yen's K-shortest loopless paths (supports edge weight attributes such as `'latencyMs'`).
- `searchTopologyElements(doc, rawQuery, { maxResults?, budgetMs? })`: multi-field search across nodes, groups, and edges with a 45ms budget guard.
- `planAutoPeekExpand(doc, targetId, collapsedGroupIds)`: returns top-down ancestor group IDs to expand so `targetId` becomes visible.

## `@kaiyangjs/plugin-legend-filter`

- `buildDynamicLegend(doc, { labels?, resolveLabel? })`: derives live-counted legend entries from `styles.encodings` and edge types.
- `evaluateTopologyFilter(doc, criteria)`: $O(|V| + |E|)$ filter supporting `disabledLegendKeys`, `keyword`, structured `clauses`, `keepNeighbors` (`0..3`), `edgePolicy`, and `unmatchedBehavior` (`'dim' | 'hide'`).

## `@kaiyangjs/plugin-tactical-plot`

Standalone zero-DOM tactical markup plugin mounted via `PluginHost.canvasTools` (`createTacticalPlotPlugin(options?)`):

- **Options**: `initialPlots`, `persistToDoc`, `extensionKey`, `defaultFaction` (`'red' | 'blue' | 'amber' | 'neutral'`), `defaultStyle`, `onPlotsChange`, `onSelectionChange`, `onToolChange`.
- **API (`engine.plugins.getApi(TACTICAL_PLOT_PLUGIN_NAME)`)**: `getState`, `setActiveTool` (`'select' | 'attack-arrow' | 'arrow' | 'ellipse' | 'rect' | 'flag' | 'marker' | 'freehand' | 'text'`), `setFaction`, `setPlots` / `getPlots`, `updatePlot`, `deletePlot`, `clearPlots`, `undo` / `redo` / `canUndo` / `canRedo`, `saveToDocument` / `loadFromDocument`, `onStateChange`.
- **Headless SVG**: `renderTacticalPlotsToSvg(plots, opts?)` (automatically composited by `exportDocumentToSvg` when `engine` is passed).

## `@kaiyangjs/collab-yjs`

```ts
import { InMemoryCollabHub, YjsCollabAdapter, attachCollabToEngine } from '@kaiyangjs/collab-yjs';

const hub = new InMemoryCollabHub();
const adapter = new YjsCollabAdapter({
  clientId: 'peer-alice',
  user: { id: 'alice', name: 'Alice', color: '#38bdf8' },
  transport: hub.createTransport('peer-alice'),
  role: 'editor', // 'owner' | 'editor' | 'viewer'
  conflictPolicy: 'soft-lock', // 'lww' | 'soft-lock'
});

const detach = attachCollabToEngine(engine, adapter);
await adapter.connect(engine.serialize());
const unsub = adapter.presence.onChange((peers) => console.log('Peers:', peers));
```

## `@kaiyangjs/export-svg` & `@kaiyangjs/export-png`

- `exportDocumentToSvg(doc, theme, { padding?, collapsedGroups?, watermark? })`: zero-DOM semantic 4-layer SVG export with XSS escaping.
- `planFullGraphExportBounds(worldBounds, requestedScale?, opts?)`, `exportTiledTopologyToPng(opts)`, `encodeRgbaToPng(width, height, rgba, opts?)`: tiled streaming PNG encoder with `pHYs` DPI metadata and OOM clamping.

## `@kaiyangjs/preset-itnet`

- `itNetPack`: IT ops domain pack (`device-card`, 2 link templates, status encodings, `subnet`/`deviceType`/`securityDomain` zones, 4 vector icons).
- `createItNetDemoDocument()`: ready-to-run 8-node, 11-edge, 3-group data-center demo document.
- `getItNetLegendLabels(locale?)`, `getItNetStatusLabel`, `getItNetEdgeTypeLabel`, `getItNetDeviceTypeLabel`: bilingual `'zh-CN'` / `'en-US'` label helpers.
