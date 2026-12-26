# `@kaiyangjs/adapter-x6`

English | [简体中文](./README.zh-CN.md)

Standalone **AntV X6 protocol and Graph API adapter** for Kaiyang, providing non-intrusive bidirectional X6 JSON conversion, a compatible Graph API facade, lightweight Cell/Node/Edge proxy instances, and the generic `TopoProtocolAdapter` integration contract.

## Installation

```bash
pnpm add @kaiyangjs/adapter-x6 @kaiyangjs/core
```

## Quick Start

```ts
import { createTopoEngine } from '@kaiyangjs/core';
import { createX6GraphAdapter, fromX6JSON, toX6JSON } from '@kaiyangjs/adapter-x6';

const engine = createTopoEngine();
const graph = createX6GraphAdapter(engine);

graph.fromJSON({
  nodes: [
    { id: 'n1', shape: 'router', x: 120, y: 200, width: 140, height: 60, label: 'Core Router' },
    { id: 'n2', shape: 'switch', x: 420, y: 200, width: 140, height: 60, label: 'Dist Switch' },
  ],
  edges: [{ id: 'e1', source: 'n1', target: 'n2', router: 'manhattan' }],
});

const node = graph.wrapNode('n1');
node?.attr('body/stroke', '#38bdf8').position(160, 220);

const exported = graph.toJSON();
```

To also use X6 viewport methods (`zoomToFit`, `clientToLocal`, `centerCell`, etc.) on `<TopoView ref="topoRef" />`, wrap the instance with `createX6ViewAdapter(topoRef.value)`.

## Requirements

- Node.js `>= 20.0.0`
- Modern browsers (Chrome `>= 90`)

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
