# Context Menu, Floating HUD & Minimap

**Use Case**: Full topology workbenches combining a custom `#overlay` toolbar (undo/redo/zoom), a live minimap in the bottom-right corner, and a hit-aware `@contextmenu` menu.

<demo
  vue="ContextMenuOverlayDemo.vue"
  title="Context-Sensitive Menu + #overlay Toolbar + Minimap"
  description="Right-click nodes, edges, groups, or empty canvas for tailored menus; click the bottom-right minimap to jump the viewport."
/>

## Key Highlights

- **Context-Aware Menu**: Inspect `target.kind` (`node` / `edge` / `group` / `canvas`) in `@contextmenu` to show only valid actions.
- **`#overlay` Slot**: Defaults to `pointer-events: none`; enable `pointer-events: auto` on HUD widgets.
- **Zero-DOM Minimap**: Uses `@kaiyangjs/plugin-minimap` (`computeMinimapProjection` & `minimapPointToCamera`).
