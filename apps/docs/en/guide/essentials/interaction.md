# Interaction, Shortcuts & Read-Only Mode

Kaiyang includes a deterministic `GestureArbiter` so node dragging, marquee selection, canvas panning, waypoint editing, and endpoint snapping never conflict with one another.

## Mouse & Trackpad Gestures

### Viewport & Selection

| Action                    | Gesture                                          | Details                                                         |
| :------------------------ | :----------------------------------------------- | :-------------------------------------------------------------- |
| **Pan canvas**            | Left-drag empty space / Hold `Space` + left-drag | Pans the camera; minimap viewport frame stays in sync           |
| **Zoom to cursor**        | Mouse wheel / Trackpad pinch                     | Zoom range `0.15x ~ 3.5x` with automatic semantic LOD switching |
| **Single / Multi-select** | Left-click / `Shift + Left-click`                | Selects nodes, groups, or edges and reveals editing handles     |
| **Marquee box select**    | `Shift + Left-drag` on empty space               | Selects all visible nodes inside the selection rectangle        |
| **Clear selection**       | Left-click empty canvas                          | Clears the active selection set                                 |

### Nodes & Groups

| Action                      | Gesture                                                                  | Details                                                                                                 |
| :-------------------------- | :----------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| **Drag & snap alignment**   | Drag one or more selected nodes                                          | Triggers 6-line alignment and equal-spacing red guides automatically                                    |
| **8-direction resize**      | Select a node/group and drag corner or edge handles                      | Shows live `W × H` dimension readout                                                                    |
| **Drag into group**         | Drag a node or child group inside a target group                         | Target group highlights with a cyan double border and drop-zone pill                                    |
| **Drag out of group**       | Drag a child `> 28 px` outside its parent (or hold `Alt`)                | Shows amber detach pill; collapsed parents lock children against accidental detach                      |
| **Collapse / Expand group** | Click top-right **`[−]` / `[+]`** icon button                            | Collapses into an `×N` summary card with aggregated cross-group edges                                   |
| **Double-click drill-down** | **Double-click** group header, frame, or collapsed card                  | Opens a focused view of the group's internals with dashed stubs for external links and a breadcrumb bar |
| **Badge click**             | Left-click any node badge (including overflowing large badges)           | Fires `@badge-click` and distinguishes `part: 'badge'` in `@node-click`                                 |
| **Z-order layering**        | Right-click element → Bring to Front / Send to Back / Forward / Backward | Executes undoable `element.setZOrder` command                                                           |
| **Create on empty space**   | Right-click blank canvas                                                 | Create new nodes or groups at cursor position                                                           |

### Edge Editing Gestures

- **Add curved waypoint**: **Double-click** an edge to insert a relative `(t, n)` round waypoint handle.
- **Add sharp corner**: **`Shift + Double-click`** an edge for a hard polyline corner.
- **Slide 90° orthogonal trunk**: Select an orthogonal edge and drag its middle **white diamond slider**.
- **Reconnect endpoints**: Select an edge and drag its **blue/green endpoint handles** onto another node border.
- **Remove waypoint**: Double-click an existing round waypoint handle.

## Keyboard Shortcuts & Custom Keybindings

When focus is inside `<TopoView>` (automatically skipped inside `<input>` / `<textarea>`):

| Action (`KeyboardActionName`)   | Default Shortcut              | Function                                                                  |
| :------------------------------ | :---------------------------- | :------------------------------------------------------------------------ |
| `undo`                          | `mod+z`                       | Undo last transaction                                                     |
| `redo`                          | `mod+shift+z` / `ctrl+y`      | Redo                                                                      |
| `delete`                        | `Delete` / `Backspace`        | Delete selected elements (respects `confirmDelete`; disabled in readonly) |
| `copy` / `cut` / `paste`        | `mod+c` / `mod+x` / `mod+v`   | Copy, cut, and cross-session paste (`localStorage`-backed clipboard)      |
| `selectAll`                     | `mod+a`                       | Select all visible nodes                                                  |
| `group` / `ungroup`             | `mod+g` / `mod+shift+g`       | Group selected nodes / ungroup or detach                                  |
| `bringToFront` / `sendToBack`   | `mod+shift+]` / `mod+shift+[` | Bring to front / send to back                                             |
| `bringForward` / `sendBackward` | `mod+]` / `mod+[`             | Bring forward / send backward one step                                    |
| `zoomIn` / `zoomOut`            | `mod+=` / `mod+-`             | Zoom in / out at viewport center                                          |
| `zoomReset` / `fitView`         | `mod+0` / `mod+1`             | Reset zoom to 100% / fit entire graph                                     |
| `escape`                        | `Escape`                      | Cancel active drag or clear selection                                     |
| `pan`                           | `Space` (hold)                | Temporarily switch to hand-pan mode                                       |

### Custom Keybindings (`keyboardBindKey`) & Exclusions (`excludes`)

Remap keys or disable specific built-in shortcuts via props:

```vue
<TopoView
  :document="doc"
  :keyboard-bind-key="{
    selectAll: 'mod+shift+a',
    fitView: ['mod+1', 'f'],
    group: 'alt+g',
  }"
  :excludes="['delete', 'cut']"
/>
```

## Cross-Session Clipboard, Alignment, Rotation & Bounds Binding

- **Cross-Session Clipboard**: `TopoClipboard` persists copied/cut subgraphs to `localStorage` (falling back to memory in SSR/Node), automatically generating non-colliding IDs and cascading offsets across tabs or reloads.
- **Alignment & Distribution**: Call `topoRef.value?.alignNodes('left' | 'right' | 'top' | 'bottom' | 'center-x' | 'center-y')` and `distributeNodes('horizontal' | 'vertical', ids?, gap?)`.
- **Node Rotation**: Select a node and drag its top circular `rotate-handle` (hold `Shift` for 15° increments); edge clipping, ports, and hit-testing update in real time.
- **Group Bounds Binding Toolbar**: Selecting an expanded group surfaces a floating toolbar to bind/sync/unbind nodes by bounding box (disable via `:show-group-bind-toolbar="false"`).

## Read-Only Mode

Pass `:readonly="true"` to `<TopoView>` or call `engine.setReadonly(true)` at runtime:

- All mutating gestures (node drag, resize, group reparenting, waypoint editing, delete key) are filtered out by `GestureArbiter`;
- Left-dragging on empty space or nodes smoothly pans the canvas;
- Selection, hover tooltips, context menus, search focus, zoom-collapse, and live telemetry updates continue to work normally.

## Context Menu Integration

`<TopoView>` emits `@contextmenu` with complete hit-test metadata so your app can render its own menu UI:

```ts
function handleContextMenu(payload: { target: HitTarget; world: Point; screen: Point; client: Point }) {
  // target.kind can be 'canvas' | 'node' | 'edge' | 'group' | 'group-header', etc.
  openMenu(payload.client.x, payload.client.y, payload.target);
}
```
