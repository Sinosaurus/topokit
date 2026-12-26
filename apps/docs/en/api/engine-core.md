# `@kaiyangjs/core` Headless Engine, Commands & Events

`@kaiyangjs/core` is Kaiyang's zero-DOM graph microkernel. Obtain an instance via `<TopoView @ready="engine => ..." />` or instantiate it headlessly in Web Workers or Node.js with `createTopoEngine()`.

## Creating an Engine: `createTopoEngine(options?)`

| Option        | Type                              | Default                                   | Description                                                           |
| :------------ | :-------------------------------- | :---------------------------------------- | :-------------------------------------------------------------------- |
| `id`          | `string`                          | `'topo-engine-1'`                         | Unique engine ID                                                      |
| `theme`       | `string \| ThemeDefinition`       | `'dark'`                                  | Initial theme ID or custom definition                                 |
| `readonly`    | `boolean`                         | `false`                                   | Start in read-only mode                                               |
| `history`     | `Partial<HistoryOptions>`         | `{ maxEntries: 200, mergeWindowMs: 300 }` | Undo stack capacity and merge window                                  |
| `domainPacks` | `readonly DomainPackDefinition[]` | `[]`                                      | Domain packs (templates, zone dimensions, encodings, themes, plugins) |
| `plugins`     | `readonly PluginRegistration[]`   | `[]`                                      | Additional microkernel plugins                                        |
| `now`         | `() => number`                    | `Date.now`                                | Custom clock (useful for deterministic tests)                         |

## Lifecycle & Document Methods

- `engine.load(doc)`: deep-clones, merges domain-pack rules, runs acyclic & semantic validation (`validateDocumentSemantic`), and resets history, live metrics, and selection.
- `engine.serialize()`: returns a deep-cloned `TopoDocument` JSON snapshot ready for persistence.
- `engine.getDocument()`: zero-copy read-only view for render/query hot paths (never mutate directly).
- `engine.setReadonly(readonly)` / `engine.isReadonly()`: toggle or query read-only state.
- `engine.getVisibleProjection()`: computes visible nodes, edges, aggregated cross-group edges (`agg:*`), and group fragments.
- `engine.dispose()`: disposes plugins in reverse order, clears live metrics, history, and event listeners.

## Synchronous Built-in Commands (`engine.execute()`)

All commands execute as an atomic transaction, push to undo history by default, and emit `change` + `history:change`.

`ExecuteOptions`: `{ origin?: 'local' | 'remote' | 'history' | 'layout' | 'ai' | 'system' | 'external'; recordHistory?: boolean; preview?: boolean; allowMerge?: boolean }`.

### Command Catalog

| Category            | Command                                        | Key Payload                                                                                 |
| :------------------ | :--------------------------------------------- | :------------------------------------------------------------------------------------------ |
| **Graph Patch**     | `'graph.applyPatch'`                           | `{ upsertNodes?, removeNodes?, upsertEdges?, removeEdges?, attrsMerge, cascade }`           |
| **Node Geometry**   | `'node.move'`                                  | `{ view?, ids, delta: { x, y }, snap? }`                                                    |
|                     | `'node.setPosition'`                           | `{ view?, positions: Array<{ id, value: [x, y] }> }`                                        |
|                     | `'node.pin'`                                   | `{ view?, ids, pin: { kind: 'soft' \| 'hard', reason? } \| null }`                          |
|                     | `'node.align'`                                 | `{ view?, ids, alignment: 'left' \| 'center' \| 'right' \| 'top' \| 'middle' \| 'bottom' }` |
|                     | `'node.distribute'`                            | `{ view?, ids, axis: 'horizontal' \| 'vertical', gap? }`                                    |
|                     | `'node.rotate'`                                | `{ ids, rotation: number, relative?: boolean }`                                             |
|                     | `'node.setPorts'`                              | `{ nodeId, ports: readonly PortSpec[] }`                                                    |
| **Groups**          | `'group.create'`                               | `{ label?, type?, members, parentId? }` → returns `ElementId`                               |
|                     | `'group.addMembers'` / `'group.removeMembers'` | `{ groupId, members }`                                                                      |
|                     | `'group.reparent'`                             | `{ groupId, parentId: ElementId \| null }`                                                  |
|                     | `'group.dissolve'`                             | `{ groupId, keepChildren: boolean }`                                                        |
|                     | `'group.toggle'`                               | `{ groupId, state: 'expanded' \| 'collapsed' \| 'auto' }`                                   |
|                     | `'group.bindByBounds'`                         | `{ groupId, bounds: Rect, mode?: 'bind' \| 'unbind' \| 'sync', sizes? }`                    |
| **Edges**           | `'edge.setRoute'`                              | `{ view?, edgeId, route: EdgeRouteOverride \| null }`                                       |
|                     | `'edge.reconnect'`                             | `{ edgeId, end: 'source' \| 'target', nodeId, port? }`                                      |
| **Styling & Theme** | `'style.setOverride'`                          | `{ ids, props: StyleProps, merge: boolean }`                                                |
|                     | `'style.assignClass'`                          | `{ ids, classId, mode: 'add' \| 'remove' \| 'replace' }`                                    |
|                     | `'theme.set'`                                  | `Partial<ThemeReference>`                                                                   |
| **Z-Order**         | `'element.setZOrder'`                          | `{ ids, action: 'front' \| 'back' \| 'forward' \| 'backward' }`                             |
| **Zones & Filter**  | `'zone.switchDimension'`                       | `{ dimensionId: string \| null }`                                                           |
|                     | `'zone.setFrame'`                              | `{ zoneKey, frame: Rect, locked? }`                                                         |
|                     | `'filter.set'`                                 | `FilterState \| null`                                                                       |

## Cross-Session Clipboard (`TopoClipboard`)

```ts
import { TopoClipboard } from '@kaiyangjs/core';

const clipboard = new TopoClipboard({ storageKey: 'my-topo-clipboard' });
clipboard.copy(engine, ['sw-core-01', 'srv-01']);
const pastedIds = clipboard.paste(engine, { offset: { x: 40, y: 40 } });
```

## Atomic Transactions (`engine.transaction()`) & 31 `AtomicOp`s

Group multiple mutations into a single undoable step (each operation is discriminated by **`op`**):

```ts
engine.transaction('add-service-and-link', (apply) => {
  apply({
    op: 'node.add',
    node: { id: 'svc-pay', type: 'device-card', label: 'Payment Service', groupId: null, attrs: { status: 'up' } },
  });
  apply({ op: 'position.set', view: engine.state.activeView, id: 'svc-pay', value: [460, 260] });
  apply({
    op: 'edge.add',
    edge: {
      id: 'e-core-pay',
      type: 'physical-link',
      source: 'sw-core-01',
      target: 'svc-pay',
      directed: true,
      attrs: {},
    },
  });
});
```

| Group                           | `op` Identifiers                                                                                                                                                                 |
| :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Nodes / Edges / Groups**      | `node.add`, `node.remove`, `node.update`, `edge.add`, `edge.remove`, `edge.update`, `group.add`, `group.remove`, `group.update`                                                  |
| **View Geometry & Containers**  | `position.set`, `pin.set`, `route.set`, `zoneFrame.set`, `groupFrame.set`, `groupUi.set`                                                                                         |
| **View & Dimensions**           | `view.create`, `doc.activeView.set`, `view.layoutSpec.set`, `view.settings.set`, `dimension.upsert`, `dimension.remove`                                                          |
| **Styles, Filter & Extensions** | `style.override.set`, `style.class.upsert`, `style.class.remove`, `style.assign`, `encoding.upsert`, `encoding.remove`, `filter.set`, `legend.set`, `theme.set`, `extension.set` |

## Events (`TopoEventMap`)

Subscribe via `engine.events.on(event, handler)` (returns `Disposable`), `once()`, or `off()`:

`'change'`, `'selection:change'`, `'viewport:change'`, `'element:click'`, `'element:dblclick'`, `'element:contextmenu'`, `'hover:change'`, `'history:change'`, `'zone:dimension-change'`, `'group:phase'`, `'layout:progress'`, `'layout:done'`, `'layout:failed'`, `'backend:change'`, `'theme:change'`, `'lens:change'`, `'collab:status'`, `'presence:change'`, `'integrity'`, `'perf:warning'`, `'error'`.

## Engine Subsystems

- **`engine.state`**: zero-copy read queries (`revision`, `activeView`, `getNode`, `getEdge`, `getGroup`, `getView`, `edgesOf`, `childrenOf`, `ancestorsOf`, `projection`).
- **`engine.selection`**: `getIds()`, `set(ids, origin?)`, `clear(origin?)`.
- **`engine.history`**: `canUndo`, `canRedo`, `label`, `undo()`, `redo()`, `clear()`.
- **`engine.theme`**: `getCurrent()`, `register(def)`, `apply(themeIdOrDef)`.
- **`engine.viewport`**: `getState()`, `setState(next)`.
- **`engine.groups`**: `getPhase(id)`, `getCollapsedIds()`, `syncZoomCollapse(zoom, widths)`.
- **`engine.zones`**: `getActiveDimensionId()`, `getProjection()`.
- **`engine.liveMetrics`**: zero-history telemetry bypass (`setNode`, `setEdge`, `patch`, `clearNodes`, `clearEdges`, `clearAll`, `getNode`, `getEdge`, `hasData`, `getVersion`, `subscribe`).
- **`engine.lenses`**: runtime visual lens stack (`set`, `remove`, `setEnabled`, `get`, `list`, `getActive`, `clear`, `compose`, `saveToView`, `restoreFromView`).
- **`engine.plugins`**: microkernel plugin host with 11 extension points (`templates`, `icons`, `commands`, `layouts`, `renderLayers`, `contextMenu`, `validators`, `zoneResolvers`, `filterFns`, `bindingMappers`, `txHooks`).

## Structural Diff: `diffDocuments()`

```ts
const diff = diffDocuments(baseDoc, targetDoc, {
  includeGeometry: false,
  geometryEpsilon: 0.5,
  ignoreAttrKeys: [],
});
// diff.summary: { addedNodes, removedNodes, modifiedNodes, addedEdges, removedEdges, modifiedEdges, ... }
```
