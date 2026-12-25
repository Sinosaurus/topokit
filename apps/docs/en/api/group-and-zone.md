# Groups & Business Zones API

Covers Kaiyang's nested UI Groups, double-click drill-down, bounds-based binding, and orthogonal multi-dimensional Business Zones.

::: info Groups vs. Zones
- **Group**: Explicit user/business hierarchical container forest (nestable, collapsible, drillable) shared across views.
- **Zone**: Dynamic attribute-projected swimlanes (e.g., security domain, subnet, region) switched via `zoneDimension`—completely orthogonal to Groups.
:::

## Group Data Model (`GroupRecord`)

Stored in `doc.groups`; member nodes reference their parent via `node.groupId` (see [Nested Groups & Zone Swimlanes](/en/examples/group-and-zone)):

| Field               | Type                                       | Required | Description                                                           |
| :------------------ | :----------------------------------------- | :------: | :-------------------------------------------------------------------- |
| `id`                | `ElementId`                                |    ✓     | Unique group ID                                                       |
| `parentId`          | `ElementId \| null`                        |    ✓     | Parent group ID, or `null` for top-level (cycle-checked, max depth 8) |
| `label`             | `string`                                   |    -     | Group header title                                                    |
| `type`              | `string`                                   |    ✓     | Group template type                                                   |
| `attrs`             | `Attrs`                                    |    ✓     | Business attributes                                                   |
| `expandPolicy`      | `ExpandPolicy`                             |    ✓     | Expand/collapse hysteresis policy                                     |
| `collapsedTemplate` | `string`                                   |    -     | Template name used when collapsed                                     |
| `aggregateEdges`    | `'merge-by-type' \| 'merge-all' \| 'none'` |    ✓     | Cross-group edge aggregation strategy when collapsed                  |
| `emptyPolicy`       | `'keep' \| 'auto-remove'`                  |    ✓     | Whether to keep or remove an emptied group                            |
| `zIndex`            | `number`                                   |    -     | Explicit stacking order among siblings                                |

### Collapse Hysteresis (`ExpandPolicy`)

| Field              | Type                                               | Default               | Description                                                           |
| :----------------- | :------------------------------------------------- | :-------------------- | :-------------------------------------------------------------------- |
| `mode`             | `'auto' \| 'manual'`                               | `'manual'`            | `'auto'` toggles on zoom; `'manual'` responds only to clicks/commands |
| `expandPx`         | `number`                                           | `480`                 | Auto-expand when screen width ≥ `expandPx`                            |
| `collapsePx`       | `number`                                           | `320`                 | Auto-collapse when screen width < `collapsePx` (must be `< expandPx`) |
| `manualStickiness` | `'ancestor-collapse' \| 'session' \| 'persistent'` | `'ancestor-collapse'` | Scope for retaining manual expand/collapse overrides                  |

## Group Title Layout, Vertical Writing & Wrapping

Configure via `group.attrs.titleStyle` (or flat keys `titlePosition` / `titleWritingMode` / `titleWrap`):

| Field                                           | Values / Type                            | Default                              | Description                                      |
| :---------------------------------------------- | :--------------------------------------- | :----------------------------------- | :----------------------------------------------- |
| `position` / `titlePosition`                    | `'top' \| 'bottom' \| 'left' \| 'right'` | `'top'`                              | Dock position on the group frame                 |
| `writingMode` / `titleWritingMode`              | `'horizontal-tb' \| 'vertical-lr'`       | Auto (`'vertical-lr'` on left/right) | Horizontal or vertical text flow                 |
| `wrap` / `titleWrap`                            | `boolean`                                | `true`                               | Auto-wrap when exceeding available width/height  |
| `maxWidth`                                      | `number`                                 | Fits group edge                      | Max wrap width (horizontal) or height (vertical) |
| `fontSize` / `lineHeight` / `padding` / `color` | `number` / `string`                      | `12` / `fontSize*1.35` / `8` / theme | Typography and spacing                           |

## Group Badges & Status Icons

Groups support the same `attrs.badges` array as nodes, plus `childrenCount`, `markCount`, `statusIcons`, and `statusColors`. Badges render and remain clickable in both expanded and collapsed states.

## Bounds Binding Toolbar & Drill-Down

- When `<TopoView :show-group-bind-toolbar="true" />` (default) is active in editable mode, selecting an expanded group shows a quick floating toolbar to bind/sync/unbind nodes within its bounds, or invoke `topoRef.value?.bindGroupByBounds(groupId, 'sync')`.
- Double-click a group or call `topoRef.value?.drillDownGroup('grp-compute')` / `exitDrillDown()` (or bind `v-model:drill-down-group-id`) to focus its internals with external edge stubs.

## Group Commands

| Command                 | Payload                                                                  | Return                                         | Description                                               |
| :---------------------- | :----------------------------------------------------------------------- | :--------------------------------------------- | :-------------------------------------------------------- |
| `'group.create'`        | `{ label?, type?, members: ElementId[], parentId?: ElementId \| null }`  | `ElementId`                                    | Create a group containing `members`                       |
| `'group.addMembers'`    | `{ groupId, members: ElementId[] }`                                      | `void`                                         | Add members to an existing group                          |
| `'group.removeMembers'` | `{ groupId, members: ElementId[] }`                                      | `void`                                         | Detach members to parent group or root                    |
| `'group.reparent'`      | `{ groupId, parentId: ElementId \| null }`                               | `void`                                         | Reparent group (with cycle detection)                     |
| `'group.toggle'`        | `{ groupId, state: 'expanded' \| 'collapsed' \| 'auto' }`                | `void`                                         | Expand, collapse, or restore auto policy                  |
| `'group.dissolve'`      | `{ groupId, keepChildren: boolean }`                                     | `void`                                         | Dissolve group (`keepChildren: true` promotes children)   |
| `'group.bindByBounds'`  | `{ groupId, bounds: Rect, mode?: 'bind' \| 'unbind' \| 'sync', sizes? }` | `{ added: ElementId[]; removed: ElementId[] }` | Bind, sync, or unbind visible nodes intersecting `bounds` |

## Zone Dimensions (`ZoneDimensionDefinition`)

| Field             | Type                                    | Required | Description                                                                     |
| :---------------- | :-------------------------------------- | :------: | :------------------------------------------------------------------------------ |
| `id` / `label`    | `string`                                |    ✓     | Unique dimension ID and display title                                           |
| `resolver`        | `ZoneResolverRef`                       |    ✓     | `'attr-value'`, `'attr-range'`, `'expression'`, or custom plugin `'scope/name'` |
| `unmatched`       | `'other-zone' \| 'hidden' \| 'outside'` |    ✓     | Handling for nodes without a matching zone                                      |
| `arrangement`     | `ZoneArrangement`                       |    ✓     | `grid`, `row`, `column`, `treemap`, or `manual`                                 |
| `innerLayout`     | `LayoutSpec`                            |    ✓     | Default layout inside each zone                                                 |
| `padding` / `gap` | `number`                                |    ✓     | Inner padding and minimum gap between adjacent zones (`wu`)                     |
| `growAnchor`      | `'top-left' \| 'center'`                |    ✓     | Anchor direction for VPSC overlap removal when zones grow                       |
| `emptyPolicy`     | `'keep-empty' \| 'remove'`              |    ✓     | Handling when a zone becomes empty                                              |

## Zone Commands & Queries

| API                                   | Signature                                                                 | Description                                                     |
| :------------------------------------ | :------------------------------------------------------------------------ | :-------------------------------------------------------------- |
| `'zone.switchDimension'`              | `engine.execute('zone.switchDimension', { dimensionId: string \| null })` | Switch active dimension (`null` returns to freeform `__none__`) |
| `'zone.setFrame'`                     | `engine.execute('zone.setFrame', { zoneKey, frame: Rect, locked? })`      | Manually set zone bounds and lock state                         |
| `engine.zones.getActiveDimensionId()` | `() => string \| null`                                                    | Active dimension ID                                             |
| `engine.zones.getProjection()`        | `() => ZoneProjection`                                                    | All active zone frames, membership map, and hidden nodes        |
