# @kaiyangjs/core

English | [简体中文](./README.zh-CN.md)

> Zero-DOM enterprise topology engine microkernel providing document schema, 32 atomic transactions, undo/redo, theme styling engine, group/zone projections, diffing, and LiveMetrics telemetry bypass.

## Installation

```bash
pnpm add @kaiyangjs/core
```

## Basic Usage

```ts
import { createTopoEngine } from '@kaiyangjs/core';

const engine = createTopoEngine({ theme: 'dark' });
```

## Requirements

- Node.js `>= 20.0.0`
- Modern browsers (Chrome `>= 90`)

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
