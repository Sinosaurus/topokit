# @kaiyangjs/collab-yjs

English | [简体中文](./README.zh-CN.md)

> Real-time multiplayer collaboration adapter built on Yjs CRDT with HLC conflict resolution, presence cursors, and element soft locks, keeping remote updates out of the local undo stack.

## Installation

```bash
pnpm add @kaiyangjs/collab-yjs
```

## Basic Usage

```ts
import { YjsCollabAdapter, attachCollabToEngine } from '@kaiyangjs/collab-yjs';
```

## Requirements

- Node.js `>= 20.0.0`
- Modern browsers (Chrome `>= 90`)

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
