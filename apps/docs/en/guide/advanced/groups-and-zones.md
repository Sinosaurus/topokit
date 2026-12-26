# Nested Groups & Business Zones

One of Kaiyang's defining architectural choices is keeping **UI Groups** and **Business Zones** completely orthogonal. Understanding their separation makes complex data-center and security-domain topologies effortless to model.

## Groups vs. Zones

| Aspect              | UI Group (`Group`)                                               | Business Zone (`Zone`)                                                            |
| :------------------ | :--------------------------------------------------------------- | :-------------------------------------------------------------------------------- |
| **Membership**      | Explicit static ownership (`node.groupId`, `group.parentId`)     | Dynamic read-only projection by attribute (`attrs.secZone`, `attrs.subnet`, etc.) |
| **Nesting**         | Arbitrary acyclic nesting (built-in cycle detection)             | Flat swimlanes / grids switched by dimension                                      |
| **Interaction**     | Create, dissolve, drag whole group, drag in/out, collapse/expand | Switching dimensions switches `ViewState` without touching original coordinates   |
| **Overlap Removal** | Auto-fits children or 8-direction manual resize                  | Built-in VPSC solver expands and pushes adjacent zones apart                      |

## Nested Groups & Collapse

### Programmatic Group Creation & Toggle

```ts
// Group multiple nodes into a new container
const groupId = engine.execute('group.create', {
  label: 'Core HA Cluster',
  members: ['sw-core-01', 'sw-core-02'],
});

// Collapse group (cross-group edges aggregate into representative agg:* edges)
engine.execute('group.toggle', { groupId, state: 'collapsed' });

// Expand group (or pass 'auto' to hand control back to zoom policy)
engine.execute('group.toggle', { groupId, state: 'expanded' });
```

### Double-Click Drill-Down & Collapse Controls

- **Expand / Collapse**: Controlled consistently via the top-right **`[−]` / `[+]`** icon button so it never conflicts with double-click drill-down; collapsed cards display an `×N` descendant count badge.
- **Double-Click Drill-Down**: Double-clicking a group header, frame, or collapsed card opens a focused view of the group's internals while preserving cross-boundary edges (external endpoints appear as dashed stub cards). Navigate back via the breadcrumb bar or control programmatically with `v-model:drillDownGroupId` and `drillDownGroup(id)` / `exitDrillDown()`.
- **Nested Drag & Collapse Protection**: Expanded nested groups can be dragged or detached freely with cyan drop-zone highlights; collapsed parent groups lock their hidden children against accidental detachment.

### Semantic Auto-Collapse on Zoom

Enable `auto-group-collapse-on-zoom` so groups collapse automatically when zoomed out and expand as you zoom in:

```vue
<TopoView :document="doc" :auto-group-collapse-on-zoom="true" />
```

Hysteresis thresholds prevent flicker at the boundary:

```ts
expandPolicy: {
  mode: 'auto',
  collapsePx: 240, // Auto-collapse when screen width drops below 240px
  expandPx: 420,   // Auto-expand above 420px (must be strictly greater than collapsePx)
  manualStickiness: 'ancestor-collapse',
}
```

## Business Zones & Multi-Perspective Views

Define dimensions in `zoneDimensions` (or via `@kaiyangjs/preset-itnet`) and switch perspectives reactively with `<TopoView :zone-dimension="...">`:

```ts
import type { ZoneDimensionDefinition } from '@kaiyangjs/core';

const securityDomainDimension: ZoneDimensionDefinition = {
  id: 'securityDomain',
  label: 'Security Zones',
  resolver: {
    resolver: 'attr-value',
    params: {
      path: 'attrs.secZone',
      labels: {
        border: 'Internet Edge',
        dmz: 'DMZ',
        core: 'Core Switching',
        app: 'Production Apps',
      },
    },
  },
  unmatched: 'outside',
  multiValue: 'first',
  zoneOrder: ['border', 'dmz', 'core', 'app'],
  arrangement: { kind: 'grid', columns: 2 },
  innerLayout: { algorithm: 'dagre' },
  padding: 32,
  gap: 48,
  growAnchor: 'top-left',
  emptyPolicy: 'remove',
  compactOnShrink: false,
};
```

### Cross-Zone Group Fragments

If a UI group (e.g., _"Order Core HA Group"_) spans nodes in both `DMZ` and `Core`, switching to the security-zone view projects it cleanly as numbered dashed fragments instead of stretching a broken box across the screen:

- `Order Core HA Group (1/2)` (inside DMZ)
- `Order Core HA Group (2/2)` (inside Core)

Switching back to the freeform view (`zoneDimension = null`) restores the unified group container automatically.

See [Nested Groups & Zone Swimlanes](/en/examples/group-and-zone) for a live interactive example.
