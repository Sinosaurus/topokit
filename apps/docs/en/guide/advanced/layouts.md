# Layouts & Incremental Placement

`@kaiyangjs/layout` is a zero-DOM deterministic layout engine: given the same graph and `layoutSeed`, it produces bit-for-bit identical coordinates whether running on the browser main thread, in a Web Worker, or in Node.js.

## Built-in Batch Layouts

`runDocumentLayout(doc, opts?)` supports 7 built-in layout algorithms:

| Algorithm (`opts.algorithm`) | Best For                                                   | Highlights                                                              |
| :--------------------------- | :--------------------------------------------------------- | :---------------------------------------------------------------------- |
| `'dagre'`                    | Directed hierarchies, security domains, microservice tiers | Sugiyama layered layout with direction (`TB/LR/BT/RL`) and rank spacing |
| `'elk-layered'`              | Complex multi-port / long cross-layer links                | ELK layered layout with rich cross-layer edge constraints               |
| `'grid'`                     | Rack/host matrices, uniform asset grids                    | Even row/column grid for undirected host pools                          |
| `'force'`                    | Freeform associations, asset discovery graphs              | Deterministic seeded force-directed layout (Mulberry32 PRNG)            |
| `'circular'`                 | Ring backbones, peer clusters                              | Uniform circular placement                                              |
| `'concentric'`               | Core–aggregation–access 3-tier networks                    | Degree-based concentric rings                                           |
| `'radial'`                   | Root-cause / blast-radius views around a focal node        | Hop-by-hop radial expansion around a center node                        |

### Applying a Layout as an Undoable Transaction

```ts
import { runDocumentLayout, type BuiltinLayoutAlgorithm } from '@kaiyangjs/layout';
import type { TopoEngineInstance } from '@kaiyangjs/core';

export function applyLayout(engine: TopoEngineInstance, algorithm: BuiltinLayoutAlgorithm) {
  const doc = engine.getDocument();
  const nextPositions = runDocumentLayout(doc, {
    algorithm,
    seed: doc.views[doc.activeView]?.layoutSeed ?? 42,
  });

  // Single atomic command — pushes to undo stack for Ctrl/Cmd+Z
  engine.execute('node.setPosition', {
    positions: Object.entries(nextPositions).map(([id, value]) => ({ id, value })),
  });
}
```

## Subgraph Relayout (`runSubgraphLayout`)

Re-arrange only a marquee-selected subset of nodes in place within their existing bounding centroid while keeping every other node untouched:

```ts
import { runSubgraphLayout } from '@kaiyangjs/layout';

const selectedIds = engine.selection.getIds();
const doc = engine.getDocument();
const patch = runSubgraphLayout(doc, selectedIds, {
  algorithm: 'circular',
  avoidOverlap: true,
});

engine.execute('node.setPosition', {
  positions: Object.entries(patch).map(([id, value]) => ({ id, value })),
});
```

## Incremental Anchored Placement (`runDocumentIncrementalLayout`)

When new devices are discovered live, running a full relayout destroys the user's mental map. `runDocumentIncrementalLayout` places new nodes into collision-free space near their connected neighbors while guaranteeing:

- **0 displacement** for `hard`-pinned nodes;
- **0 displacement** for distant unrelated regions;
- **0 overlap** between newly placed and existing nodes.

```ts
import { runDocumentIncrementalLayout } from '@kaiyangjs/layout';

const doc = engine.getDocument();
const deltaPositions = runDocumentIncrementalLayout(doc, {
  targetIds: ['srv-new-01', 'srv-new-02'],
  treatTargetsAsNew: true,
  stability: 0.85,
  maxDisplacement: 120,
});
engine.execute('node.setPosition', {
  positions: Object.entries(deltaPositions).map(([id, value]) => ({ id, value })),
});
```

## Async Layout Rebase (`rebaseAndApplyLayout`)

For multi-thousand-node layouts running in a Web Worker, if the user drags or pins nodes while the Worker is still computing, `rebaseAndApplyLayout` preserves those concurrent user edits when applying results so nodes never snap back unexpectedly.

## Private Intranet AI Layout (`@kaiyangjs/plugin-ai-layout`)

Describe layout intent in natural language (e.g., _"Place firewalls on the far left, core switches centered, databases aligned right"_) with enterprise security guarantees:

- **Public-network circuit breaker**: blocks public LLM endpoints by default, allowing only private/intranet subnets or explicit allowlists.
- **Bidirectional pseudonymization**: strips `password / token / secret` fields and aliases node labels to `N_0001` before calling the model.
- **Structured intent, never raw pixels**: the LLM outputs a validated `AiLayoutPlan` executed deterministically by `@kaiyangjs/layout`.
