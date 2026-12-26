# `@kaiyangjs/adapter-x6`

[English](./README.md) | 简体中文

Kaiyang 独立的 **AntV X6 协议与 Graph API 适配器**，提供零侵入的 X6 协议双向转换、同名 Graph API 门面、轻量 Cell/Node/Edge 实例代理以及通用协议接入契约 `TopoProtocolAdapter`。

## 安装

```bash
pnpm add @kaiyangjs/adapter-x6 @kaiyangjs/core
```

## 快速使用

```ts
import { createTopoEngine } from '@kaiyangjs/core';
import { createX6GraphAdapter, fromX6JSON, toX6JSON } from '@kaiyangjs/adapter-x6';

const engine = createTopoEngine();
const graph = createX6GraphAdapter(engine);

graph.fromJSON({
  nodes: [
    { id: 'n1', shape: 'router', x: 120, y: 200, width: 140, height: 60, label: '核心路由' },
    { id: 'n2', shape: 'switch', x: 420, y: 200, width: 140, height: 60, label: '汇聚交换' },
  ],
  edges: [{ id: 'e1', source: 'n1', target: 'n2', router: 'manhattan' }],
});

const node = graph.wrapNode('n1');
node?.attr('body/stroke', '#38bdf8').position(160, 220);

const exported = graph.toJSON();
```

如需在 `<TopoView ref="topoRef" />` 上同时使用 X6 视口方法（`zoomToFit`、`clientToLocal`、`centerCell` 等），可使用 `createX6ViewAdapter(topoRef.value)`。

## 环境要求

- Node.js `>= 20.0.0`
- 现代浏览器（Chrome `>= 90`）

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
