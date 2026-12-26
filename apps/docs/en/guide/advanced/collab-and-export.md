# Multiplayer Collaboration & High-Res Export

Enterprise topology workbenches often require real-time team editing and crisp exports for incident reports, executive slides, or architecture reviews. Kaiyang provides dedicated packages: `@kaiyangjs/collab-yjs`, `@kaiyangjs/export-svg`, and `@kaiyangjs/export-png`.

## Yjs CRDT Real-Time Collaboration (`@kaiyangjs/collab-yjs`)

Built on Hybrid Logical Clocks (HLC) and field-level CRDT cells, `@kaiyangjs/collab-yjs` bidirectionally syncs engine transactions with remote peers while providing live presence cursors and soft edit lease locks:

```ts
import { InMemoryCollabHub, YjsCollabAdapter, attachCollabToEngine, type CollabTransport } from '@kaiyangjs/collab-yjs';
import type { TopoEngineInstance } from '@kaiyangjs/core';

// Use InMemoryCollabHub for local testing/demos; swap in WebSocket / y-websocket in production
const hub = new InMemoryCollabHub();
const transport: CollabTransport = hub.createTransport('user-alice');

const adapter = new YjsCollabAdapter({
  clientId: 'user-alice',
  user: { id: 'alice', name: 'Alice', color: '#38bdf8' },
  role: 'editor', // 'owner' | 'editor' | 'viewer'
  conflictPolicy: 'soft-lock',
  transport,
});

// 1. Attach bidirectional sync to the engine
const detach = attachCollabToEngine(engine, adapter);

// 2. Connect and start exchanging CRDT deltas
await adapter.connect(engine.serialize());

// 3. Subscribe to online peer presence & selections
const unsubPresence = adapter.presence.onChange((peers) => {
  console.log('Active collaborators:', peers);
});

// Clean up on unmount
unsubPresence.dispose();
detach();
adapter.dispose();
```

Key collaboration guarantees:

- **Remote edits never pollute local undo**: synced remote transactions are tagged `origin: 'remote'`, so `Ctrl/Cmd+Z` only undoes your own edits.
- **Lease locks & role enforcement**: `viewer` roles reject local mutations automatically; dragging a node broadcasts a short edit lease to minimize concurrent conflicts.

## Vector SVG Export (`@kaiyangjs/export-svg`)

Zero-DOM SVG exporter that runs identically in the browser or Node.js servers:

- Shared `<defs>` for arrows and markers;
- Semantic 4-layer groups (`layer-zones`, `layer-groups`, `layer-edges`, `layer-nodes`) ready for Figma or Illustrator editing;
- Strict `escapeXml` sanitization on all titles, labels, and watermarks to prevent stored XSS.

```ts
import { exportDocumentToSvg } from '@kaiyangjs/export-svg';

export function downloadSvg(engine: TopoEngineInstance) {
  const svgString = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent(), {
    padding: 48,
    collapsedGroups: engine.groups.getCollapsedIds(),
    watermark: 'Kaiyang · Architecture Diagram',
  });

  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'topology.svg';
  a.click();
  URL.revokeObjectURL(url);
}
```

## Tiled Streaming High-Res PNG Export (`@kaiyangjs/export-png`)

Creating a single offscreen Canvas for a multi-thousand-node graph exceeding 8000×6000 px easily crashes browsers due to OOM or canvas dimension limits.

`<TopoView>`'s built-in `exportFullGraphPng()` delegates to `@kaiyangjs/export-png`'s **horizontal strip + column tile streaming encoder**:

- Peak memory stays bounded to a single horizontal strip (512 px tall by default);
- Streams all tiles into a continuous RFC 1950 zlib stream with standard `pHYs` print DPI metadata;
- Safely clamps scale when exceeding `32,767 px` per side or the 64 MP pixel budget.

```ts
async function downloadFullPng() {
  const result = await topoRef.value?.exportFullGraphPng({
    scale: 2, // 2x Retina (144/192 DPI)
    padding: 48,
    watermark: 'Kaiyang Export',
  });
  if (!result) return;

  const blob = new Blob([result.png], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `topology-${result.plan.width}x${result.plan.height}.png`;
  a.click();
  URL.revokeObjectURL(url);
}
```
