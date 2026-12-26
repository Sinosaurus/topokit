# @kaiyangjs/core

[English](./README.md) | 简体中文

> 零 DOM 企业级拓扑引擎微内核，提供文档协议、32 种原子事务、撤销重做、主题样式引擎、分组与分区投影、Diff 对比及 LiveMetrics 旁路遥测。

## 安装

```bash
pnpm add @kaiyangjs/core
```

## 基本用法

```ts
import { createTopoEngine } from '@kaiyangjs/core';

const engine = createTopoEngine({ theme: 'dark' });
```

## 环境要求

- Node.js `>= 20.0.0`
- 现代浏览器（Chrome `>= 90`）

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
