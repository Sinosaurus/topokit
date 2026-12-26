# Document & Data Model

Kaiyang describes an entire topology with a versioned, serializable declarative JSON structure — `TopoDocument`. Whether rendering in the browser, persisting to a database, or synchronizing over Yjs multiplayer collaboration, every operation works on this canonical document.

## Core Principle: Graph Structure vs. Views

A common pitfall in graph tooling is mixing node coordinates with business attributes. Kaiyang deliberately separates them:

- **`graph` (Logical Graph)**: Defines which nodes and edges exist and their business attributes (`attrs`).
- **`groups` (UI Groups)**: Defines collapsible visual containers and their membership.
- **`views` (Multi-View Positions & Routes)**: Defines where each node sits in a given perspective, which nodes are `pinned`, and each edge's routing configuration (`edgeRoutes`).

The payoff is immediate: **switching from the Freeform View (`__none__`) to a Security Zone View (`zone:securityDomain`) and back leaves your manually fine-tuned positions and edge waypoints completely intact.**

## Minimal Valid Document

Pass a hand-crafted or backend-generated `TopoDocument` directly to `<TopoView :document="doc">`:

```ts
import { TOPO_PROTOCOL_VERSION, type TopoDocument } from '@kaiyangjs/core';

export const minimalDoc: TopoDocument = {
  protocolVersion: TOPO_PROTOCOL_VERSION,
  id: 'doc-minimal-01',
  meta: {
    title: 'Microservice Call Topology',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    domainPacks: [],
    revision: 1,
  },
  graph: {
    attrsPolicy: 'collab',
    nodes: [
      {
        id: 'api-gw',
        type: 'default-node',
        label: 'API Gateway',
        groupId: null,
        attrs: { status: 'up', qps: 1280 },
      },
      {
        id: 'order-svc',
        type: 'default-node',
        label: 'Order Service',
        groupId: null,
        attrs: { status: 'up', qps: 640 },
      },
      {
        id: 'mysql-main',
        type: 'default-node',
        label: 'Primary MySQL',
        groupId: null,
        attrs: { status: 'degraded', qps: 420 },
      },
    ],
    edges: [
      {
        id: 'e-gw-order',
        type: 'default-edge',
        source: 'api-gw',
        target: 'order-svc',
        directed: true,
        label: 'HTTP/2',
        attrs: { latencyMs: 12 },
      },
      {
        id: 'e-order-db',
        type: 'default-edge',
        source: 'order-svc',
        target: 'mysql-main',
        directed: true,
        label: 'JDBC',
        attrs: { latencyMs: 38 },
      },
    ],
  },
  groups: [],
  zoneDimensions: [],
  activeView: '__none__',
  views: {
    __none__: {
      viewKey: '__none__',
      positions: {
        'api-gw': [160, 200],
        'order-svc': [420, 200],
        'mysql-main': [680, 200],
      },
      pinned: {},
      edgeRoutes: {},
      layoutSpec: {
        root: { algorithm: 'layered' },
        incremental: {
          neighborhoodHops: 1,
          maxDisplacement: 120,
          stability: 0.85,
          fullRelayoutRatio: 0.3,
          compactOnRemove: false,
        },
      },
      layoutSeed: 42,
      settings: {
        crossZoneGroup: 'fragment',
        zoneDropPolicy: 'clamp',
        autoPinOnDrag: true,
        snapToGrid: true,
        gridSize: 10,
        maxParallelEdges: 8,
      },
    },
  },
  styles: {
    classes: [],
    encodings: [],
    classAssignments: {},
    overrides: {},
  },
  theme: {
    themeId: 'dark',
    densityId: 'comfortable',
    overridePolicy: 'auto-contrast',
  },
};
```

## Key Fields Reference

### 1. Node (`NodeRecord`)

| Field     | Type                      | Description                                                                                                                     |
| :-------- | :------------------------ | :------------------------------------------------------------------------------------------------------------------------------ |
| `id`      | `string`                  | Globally unique ID (shared namespace with edges and groups; must not collide)                                                   |
| `type`    | `string`                  | Node template name (e.g., `device-card` or built-in `default-node`)                                                             |
| `label`   | `string?`                 | Primary display title                                                                                                           |
| `groupId` | `string \| null`          | Parent UI group ID, or `null` for top-level nodes                                                                               |
| `attrs`   | `Record<string, unknown>` | Arbitrary business attributes (IP, status, CPU, security domain, etc.) used by templates, style encodings, and zone projections |

::: warning Attribute Payload Limit (Rule V-12)
Keep serialized `attrs` per node under **8 KB**; payloads exceeding **64 KB** are rejected during validation. Do not write high-frequency telemetry directly into `attrs`—use the [Live Telemetry Channel](/en/guide/advanced/live-telemetry-and-flow) instead.
:::

### 2. Edge (`EdgeRecord`)

| Field               | Type                      | Description                                                                     |
| :------------------ | :------------------------ | :------------------------------------------------------------------------------ |
| `id`                | `string`                  | Globally unique ID                                                              |
| `type`              | `string`                  | Edge template name (e.g., `physical-link`, `logical-link`)                      |
| `source` / `target` | `string`                  | Endpoint node IDs (validated on load to prevent dangling references, Rule V-03) |
| `directed`          | `boolean`                 | Whether the edge is directed (controls arrow rendering)                         |
| `label`             | `string?`                 | Edge label text                                                                 |
| `attrs`             | `Record<string, unknown>` | Business attributes (bandwidth, latency, weight, etc.)                          |

### 3. View (`ViewState`)

`views[activeView]` stores all geometry for the active perspective:

- `positions`: `Record<ElementId, [number, number]>` — world-space center coordinates per node.
- `pinned`: `Record<ElementId, 'soft' | 'hard'>` — pin state; `hard`-pinned nodes never move during automatic layout.
- `edgeRoutes`: per-edge routing overrides supporting `auto-curve`, `straight`, `orthogonal`, and `manual-bends`, plus custom `sourceAnchor` / `targetAnchor` ports.

## Semantic Validation & Canonical Serialization

Before loading external JSON, validate and serialize it with `@kaiyangjs/core`:

```ts
import { validateDocumentSemantic, serializeDocumentCanonical, deserializeDocument } from '@kaiyangjs/core';

const check = validateDocumentSemantic(minimalDoc);
if (!check.ok) {
  console.error('Document validation errors:', check.errors);
}

// Canonical JSON string with deterministic key ordering (ideal for Git diffs & snapshot hashing)
const json = serializeDocumentCanonical(minimalDoc);
const restored = deserializeDocument(json);
```
