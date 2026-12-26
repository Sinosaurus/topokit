# External Protocol Integration & Custom Adapters

Kaiyang keeps its core (`@kaiyangjs/core`) and view layer (`@kaiyangjs/vue`) protocol-pure. Any third-party graph format or proprietary backend JSON integrates via a **standalone Adapter package** at the data boundary:

- **Zero runtime conversion overhead**: External data converts once on load into native `TopoDocument`; all 60fps WebGL2/Canvas2D rendering, spatial picking, pan/zoom, semantic LOD, undo history, and collaboration run on Kaiyang's native hot path.
- **Opt-in & zero bundle bloat**: Projects that don't use an external format bundle zero adapter code.
- **Unified contract**: Implement `TopoProtocolAdapter<TInput, TOutput, TOptions>` to plug in AntV X6, AntV G6, Cytoscape.js, GoJS, Mermaid, or any custom CMDB topology JSON.

## Architecture

```mermaid
flowchart TD
    EXT_IN["External Protocol Data (X6 / G6 / Cytoscape / Custom JSON)"]
    FROM["adapter.fromProtocol(data)"]
    DOC["TopoDocument (Native Protocol)"]
    ENGINE["TopoEngineInstance<br/>Transactions / Undo / Groups / Collab"]
    VIEW["TopoView Component<br/>WebGL2 / Canvas2D Renderer"]
    TO["adapter.toProtocol(doc)"]
    EXT_OUT["External Protocol Data (Write Back to Backend)"]

    EXT_IN -->|"Converts once at load boundary"| FROM
    FROM --> DOC
    DOC --> ENGINE
    DOC --> VIEW
    ENGINE -->|"Converts once at save/export boundary"| TO
    TO --> EXT_OUT
```

## Universal Protocol Contract (`TopoProtocolAdapter`)

`@kaiyangjs/adapter-x6` exports the generic `TopoProtocolAdapter` interface and helper utilities:

```ts
export interface TopoProtocolAdapter<TInput = unknown, TOutput = TInput, TOptions = Record<string, unknown>> {
  /** Unique protocol adapter identifier (e.g., 'antv-x6', 'antv-g6', 'cytoscape') */
  readonly id: string;
  /** Display name */
  readonly name: string;
  /** Convert external protocol data into a native TopoDocument */
  fromProtocol(data: TInput, options?: TOptions): TopoDocument;
  /** Export a native TopoDocument back to the external format */
  toProtocol(doc: TopoDocument): TOutput;
  /** Optional: detect whether an unknown payload belongs to this protocol */
  canHandle?(data: unknown): data is TInput;
}
```

### Generic Load & Export Helpers

```ts
import { createTopoEngine } from '@kaiyangjs/core';
import { x6ProtocolAdapter, loadWithProtocolAdapter, exportWithProtocolAdapter } from '@kaiyangjs/adapter-x6';

const engine = createTopoEngine();

// Load data using any protocol adapter
loadWithProtocolAdapter(engine, x6ProtocolAdapter, x6Data);

// Export edited document back to the target format
const exported = exportWithProtocolAdapter(engine, x6ProtocolAdapter);
```

## Writing a Custom Protocol Adapter

Implement `fromProtocol` and `toProtocol` as pure functions to connect any custom JSON format to `<TopoView>` and `TopoEngineInstance`:

```ts
import { TOPO_PROTOCOL_VERSION, type TopoDocument } from '@kaiyangjs/core';
import type { TopoProtocolAdapter } from '@kaiyangjs/adapter-x6';

interface CustomGraphData {
  nodes: Array<{ id: string; name: string; x: number; y: number; category?: string }>;
  links: Array<{ id?: string; from: string; to: string; bandwidth?: string }>;
}

export const customProtocolAdapter: TopoProtocolAdapter<CustomGraphData> = {
  id: 'custom-cmdb',
  name: 'CMDB Topology Adapter',

  canHandle(data): data is CustomGraphData {
    return Boolean(
      data &&
      typeof data === 'object' &&
      Array.isArray((data as CustomGraphData).nodes) &&
      Array.isArray((data as CustomGraphData).links)
    );
  },

  fromProtocol(input): TopoDocument {
    const positions: Record<string, [number, number]> = {};
    const nodes = input.nodes.map((n) => {
      positions[n.id] = [n.x, n.y];
      return {
        id: n.id,
        type: n.category ?? 'device-card',
        label: n.name,
        attrs: { category: n.category ?? 'default' },
        groupId: null,
      };
    });

    const edges = input.links.map((l, idx) => ({
      id: l.id ?? `edge-${idx + 1}`,
      type: 'physical-link',
      source: l.from,
      target: l.to,
      directed: true,
      label: l.bandwidth,
      attrs: l.bandwidth ? { bandwidth: l.bandwidth } : {},
    }));

    return {
      protocolVersion: TOPO_PROTOCOL_VERSION,
      revision: 0,
      meta: { id: 'custom-doc', title: 'CMDB Topology' },
      graph: { nodes, edges, groups: [] },
      views: {
        __none__: {
          positions,
          pins: {},
          edgeRoutes: {},
          groupFrames: {},
          zoneOffsets: {},
          camera: { x: 0, y: 0, zoom: 1 },
          settings: {
            edgeAnchorMode: 'edge',
            maxParallelEdges: 4,
            gridSnap: false,
            gridSize: 16,
          },
        },
      },
      activeView: '__none__',
      styles: { classes: {}, overrides: {} },
    };
  },

  toProtocol(doc): CustomGraphData {
    const view = doc.views[doc.activeView] ?? Object.values(doc.views)[0];
    return {
      nodes: doc.graph.nodes.map((n) => {
        const pos = view?.positions[n.id] ?? [0, 0];
        return {
          id: n.id,
          name: n.label ?? n.id,
          x: pos[0],
          y: pos[1],
          category: n.type,
        };
      }),
      links: doc.graph.edges.map((e) => ({
        id: e.id,
        from: e.source,
        to: e.target,
        bandwidth: e.label,
      })),
    };
  },
};
```

### Auto-Detecting Multiple Protocols

Use `canHandle` to route legacy X6 data, custom JSON, and native Kaiyang documents through a single entry point:

```ts
import { x6ProtocolAdapter, loadWithProtocolAdapter } from '@kaiyangjs/adapter-x6';
import { customProtocolAdapter } from './custom-adapter';

const adapters = [x6ProtocolAdapter, customProtocolAdapter];

export function loadAnyTopology(engine: TopoEngineInstance, payload: unknown) {
  if (payload && typeof payload === 'object' && 'protocolVersion' in payload) {
    engine.load(payload as TopoDocument);
    return;
  }
  const matched = adapters.find((a) => a.canHandle?.(payload));
  if (!matched) throw new Error('Unsupported topology protocol');
  loadWithProtocolAdapter(engine, matched as never, payload as never);
}
```

## Official & Recommended Adapters

| Protocol / Source                            | Package / Approach                               | Notes                                                                                                                                                |
| :------------------------------------------- | :----------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AntV X6**                                  | [`@kaiyangjs/adapter-x6`](/en/protocols/antv-x6) | Official standalone adapter: bidirectional X6 JSON conversion, `createX6GraphAdapter`, `createX6ViewAdapter`, and lightweight Cell/Node/Edge proxies |
| **AntV G6 / Cytoscape / GoJS / Custom JSON** | Implement `TopoProtocolAdapter`                  | ~50 lines following the template above for zero-intrusion access to Kaiyang rendering, layouts, and collaboration                                    |
