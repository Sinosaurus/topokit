# Viewport, Pan/Zoom & Coordinates

Covers Kaiyang's camera model, pan/zoom gestures, programmatic transitions, coordinate spaces, and grid/LOD settings.

## Camera & Viewport State (`ViewportState`)

```ts
export interface ViewportState {
  /** Horizontal pan offset (screen CSS px) */
  x: number;
  /** Vertical pan offset (screen CSS px) */
  y: number;
  /** Zoom scale factor, clamped to [0.08, 3.5] by default */
  zoom: number;
  /** Active semantic LOD level: 0=dots, 1=outline, 2=outline+icon, 3=full detail */
  lodLevel: 0 | 1 | 2 | 3;
}
```

```ts
const vp = engine.viewport.getState();

const sub = engine.events.on('viewport:change', (next) => {
  console.log('zoom:', next.zoom, 'lod:', next.lodLevel);
});
```

Inside `<TopoView>` slots, use [`useTopoViewport()`](/en/api/topo-view) to read reactive `zoom` and call `fitView`.

## Pan & Wheel Configuration Props

| Prop                      | Type                                                 | Default     | Description                                                                                                                         |
| :------------------------ | :--------------------------------------------------- | :---------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| `interactionMode`         | `'select' \| 'pan'`                                  | `'select'`  | `'select'` for marquee/node drag; `'pan'` for direct left-drag panning (hold `Space` or middle-drag to pan temporarily in any mode) |
| `wheelMode`               | `'auto' \| 'zoom' \| 'pan'`                          | `'auto'`    | `'auto'` distinguishes trackpad two-finger pan vs. wheel/pinch zoom                                                                 |
| `minZoom`                 | `number`                                             | `0.08`      | Global minimum zoom limit (applies to wheel, pinch, and camera APIs)                                                                |
| `maxZoom`                 | `number`                                             | `3.5`       | Global maximum zoom limit (clamps immediately when changed dynamically)                                                             |
| `initialZoomRange`        | `[number, number] \| { min?: number; max?: number }` | `undefined` | Clamp range for initial `fitView()` (e.g., `[0.5, 1.2]`)                                                                            |
| `defaultZoom`             | `number`                                             | `undefined` | Fixed initial zoom level on first mount (centers content at this zoom)                                                              |
| `readonly`                | `boolean`                                            | `false`     | Disables editing while preserving pan and zoom                                                                                      |
| `autoGroupCollapseOnZoom` | `boolean`                                            | `false`     | Enables automatic zoom-based group collapse/expand hysteresis                                                                       |

## Smooth Camera Transitions (`<TopoView>` Expose)

All camera methods accept optional `ViewportTransitionOptions` (interrupted automatically if the user grabs or scrolls the canvas):

```ts
export interface ViewportTransitionOptions {
  animate?: boolean; // default false
  durationMs?: number; // default 320, range 16 ~ 2000
  easing?: 'linear' | 'ease-out' | 'ease-in-out'; // default 'ease-out'
}
```

| Method            | Signature                                                                                       | Description                                                                                               |
| :---------------- | :---------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| `fitView`         | `(opts?: ViewportFitOptions) => void`                                                           | Centers and scales all visible nodes & groups to fit the canvas; supports `{ minZoom, maxZoom, padding }` |
| `focusNode`       | `(nodeId: ElementId, targetZoom?: number, opts?: ViewportTransitionOptions) => void`            | Centers the target node (or first visible child of a group); defaults zoom into `[0.9, 1.35]`             |
| `zoomToCenter`    | `(targetZoom: number, opts?: ViewportTransitionOptions) => void`                                | Zooms around viewport center to absolute `targetZoom` (clamped to `[minZoom, maxZoom]`)                   |
| `getZoomBounds`   | `() => { min: number; max: number }`                                                            | Returns active global zoom bounds                                                                         |
| `setCamera`       | `(next: { tx?: number; ty?: number; zoom?: number }, opts?: ViewportTransitionOptions) => void` | Sets pan offset and zoom, triggering redraw and `viewport:change`                                         |
| `getSceneMetrics` | `() => { canvasWidth; canvasHeight; camera; positions; zones } \| null`                         | Returns canvas dimensions, camera `{ tx, ty, zoom }`, effective positions, and zone frames                |

```ts
topoRef.value?.focusNode('srv-db-01', 1.15, { animate: true, durationMs: 420, easing: 'ease-in-out' });
topoRef.value?.fitView({ animate: true, durationMs: 360 });
```

## Coordinate Systems & Conversion

| Space      | Origin & Units                                                | Typical Use                                                              |
| :--------- | :------------------------------------------------------------ | :----------------------------------------------------------------------- |
| **World**  | Logical topology space (`1 wu = 1 CSS px` at `zoom = 1`)      | `ViewState.positions`, node sizes, waypoints, zone frames, layout output |
| **Screen** | `<TopoView>` top-left `(0, 0)` in CSS `px`                    | `#overlay` toolbars, `#tooltip` anchors                                  |
| **Client** | Browser viewport top-left `(0, 0)` (`PointerEvent.clientX/Y`) | `position: fixed` context menus, `openContextMenuAt(clientX, clientY)`   |

Inside `<TopoView>` slots, use the injected helpers from `useTopoViewport()`:

```ts
import { useTopoViewport } from '@kaiyangjs/vue';
const { zoom, camera, worldToScreen, screenToWorld, fitView } = useTopoViewport();

const screenPt = worldToScreen({ x: 320, y: 180 });
const worldPt = screenToWorld({ x: 120, y: 80 });
```

Outside the component, convert using `camera = { tx, ty, zoom }`:

```ts
const worldToScreen = (w: { x: number; y: number }, cam: { tx: number; ty: number; zoom: number }) => ({
  x: w.x * cam.zoom + cam.tx,
  y: w.y * cam.zoom + cam.ty,
});
const screenToWorld = (s: { x: number; y: number }, cam: { tx: number; ty: number; zoom: number }) => ({
  x: (s.x - cam.tx) / cam.zoom,
  y: (s.y - cam.ty) / cam.zoom,
});
```

## Grid, Snap & Semantic LOD

Stored in `doc.views[viewKey].settings`:

| Field           | Type      | Default | Description                                    |
| :-------------- | :-------- | :------ | :--------------------------------------------- |
| `snapToGrid`    | `boolean` | `false` | Snap nodes to grid on drag end                 |
| `gridSize`      | `number`  | `20`    | Grid spacing in world units (`wu`)             |
| `autoPinOnDrag` | `boolean` | `false` | Auto-apply `'hard'` pin after manual node drag |

Grid and guide colors are controlled by semantic theme tokens: `color.canvas.bg`, `color.grid.minor`, `color.grid.major`, and `color.snapline`. Customize LOD thresholds via `<TopoView :lod-config="..." />` (`DEFAULT_LOD_THRESHOLDS` in `@kaiyangjs/scene`).
