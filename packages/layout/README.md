# @kaiyangjs/layout

English | [简体中文](./README.zh-CN.md)

> Zero-DOM deterministic topology layout engine featuring 7 batch layout algorithms, marquee subgraph relayout, overlap-free incremental node anchoring, and layout rebase—ready for Web Workers.

## Installation

```bash
pnpm add @kaiyangjs/layout
```

## Basic Usage

```ts
import { runDocumentLayout } from '@kaiyangjs/layout';

const result = runDocumentLayout(doc, { algorithm: 'dagre' });
```

## Requirements

- Node.js `>= 20.0.0`
- Modern browsers (Chrome `>= 90`)

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
