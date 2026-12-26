# @kaiyangjs/collab-yjs

[English](./README.md) | 简体中文

> 基于 Yjs CRDT 的实时多人协同适配器，支持 HLC 冲突消解、在线光标 Presence 与元素软锁，远端变更不污染本地撤销栈。

## 安装

```bash
pnpm add @kaiyangjs/collab-yjs
```

## 基本用法

```ts
import { YjsCollabAdapter, attachCollabToEngine } from '@kaiyangjs/collab-yjs';
```

## 环境要求

- Node.js `>= 20.0.0`
- 现代浏览器（Chrome `>= 90`）

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
