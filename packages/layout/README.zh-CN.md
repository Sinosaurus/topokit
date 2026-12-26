# @kaiyangjs/layout

[English](./README.md) | 简体中文

> 零 DOM 确定性拓扑布局引擎，内置 7 种批量布局算法、框选子图重排、无重叠增量加点锚定与布局 Rebase，可直接运行于 Web Worker。

## 安装

```bash
pnpm add @kaiyangjs/layout
```

## 基本用法

```ts
import { runDocumentLayout } from '@kaiyangjs/layout';

const result = runDocumentLayout(doc, { algorithm: 'dagre' });
```

## 环境要求

- Node.js `>= 20.0.0`
- 现代浏览器（Chrome `>= 90`）

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
