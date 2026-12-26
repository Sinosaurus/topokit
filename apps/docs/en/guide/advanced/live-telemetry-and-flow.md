# Live Telemetry, Flow Animation & Diff

In network operations and microservice observability, topology views must stream high-frequency CPU, packet-loss, and alarm updates, animate request/fault propagation paths, and highlight structural changes between releases.

## Zero-History Live Telemetry (`LiveMetricsChannel`)

Updating device CPU and alarm counts every second via `engine.execute('node.updateAttrs', ...)` would flood the undo stack and inflate document revisions.

Kaiyang provides a dedicated bypass channel — **`engine.liveMetrics`** — completely isolated from document transactions and undo history:

```ts
// Push 2Hz real-time telemetry without polluting history or mutating TopoDocument
const timer = window.setInterval(() => {
  engine.liveMetrics.patch({
    nodes: {
      'srv-k8s-01': {
        status: Math.random() > 0.85 ? 'degraded' : 'up',
        alarmCount: Math.random() > 0.85 ? 2 : 0,
        metrics: { cpu: Math.round(30 + Math.random() * 65) },
      },
      'srv-k8s-02': {
        status: 'down',
        alarmCount: 4,
        metrics: { cpu: 96 },
      },
    },
  });
}, 500);

// Clear temporary telemetry overlays to restore baseline document attributes
engine.liveMetrics.clearAll();
```

The renderer automatically merges the latest `liveMetrics` snapshot into node cards, progress bars, alarm badges, and data-encoded stroke colors and triggers minimal redraws.

## Link Flow Animation (`flowAnimation`)

Drive multi-stage path animations (e.g., root-cause propagation or packet hops from Firewall → Core Switch → App Server) via `:flow-animation`:

```ts
import { ref } from 'vue';
import type { FlowAnimationState } from '@kaiyangjs/vue';

const flowState = ref<FlowAnimationState | null>({
  active: true,
  currentStep: 1,
  animated: true,
  color: '#38bdf8',
  steps: [
    {
      label: 'Internet Ingress',
      nodeIds: ['rt-wan-01', 'fw-dmz-01'],
      edgeIds: ['e-wan-fw1'],
    },
    {
      label: 'Core Matrix Forwarding',
      nodeIds: ['fw-dmz-01', 'sw-core-01'],
      edgeIds: ['e-fw1-sw1'],
    },
    {
      label: 'Cluster to Database',
      nodeIds: ['sw-core-01', 'srv-k8s-01', 'srv-db-01'],
      edgeIds: ['e-sw1-srv1', 'e-srv1-db'],
    },
  ],
});
```

When enabled, the canvas renders:

- Directional animated light pulses along active edges;
- Step sequence badges on participating nodes (distinguishing active, completed, and pending hops);
- Optional dimming of unrelated background elements when paired with `highlightedIds` / `dimmedIds`.

## Structural Topology Diff (`diffDocuments`)

Compare baseline and current topology snapshots before/after deployments or drift checks using `@kaiyangjs/core`:

```ts
import { diffDocuments, createTopologyDiffPlugin } from '@kaiyangjs/core';

const result = diffDocuments(baselineDoc, currentDoc, {
  includeGeometry: false,
});

console.log('Diff summary:', result.summary);
// { addedNodes, removedNodes, modifiedNodes, addedEdges, removedEdges, ... }

// Highlight added and modified elements on the canvas
const changedIds = new Set([
  ...result.nodes.filter((item) => item.status !== 'unchanged').map((item) => item.id),
  ...result.edges.filter((item) => item.status !== 'unchanged').map((item) => item.id),
  ...result.groups.filter((item) => item.status !== 'unchanged').map((item) => item.id),
]);
```

You can also register `createTopologyDiffPlugin()` in `engineOptions.plugins` to expose the `diff.compare` command to toolbars and context menus.

See [Live Telemetry, Flow & Diff](/en/examples/monitoring-and-flow) for a live interactive demo.
