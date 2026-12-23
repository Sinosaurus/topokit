# 文档与数据模型

TopoKit 使用一份可序列化、带版本号的声明式 JSON 结构 —— `TopoDocument` 来描述整张拓扑。无论是在浏览器中渲染、保存到数据库，还是通过 Yjs 多人协同同步，本质上都在操作这份标准文档。

## 核心设计理念：图结构与视图分离

刚开始接触拓扑引擎时，最容易把“节点坐标”和“节点业务属性”混写在一起。TopoKit 刻意将它们拆开：

- **`graph`（逻辑图）**：描述“有哪些节点、哪些连线、它们的业务属性 `attrs` 是什么”。
- **`groups`（UI 分组）**：描述“哪些节点归属于同一个可折叠的视觉分组”。
- **`views`（多视图坐标与路由）**：描述“在某一个视角下，每个节点摆在哪里、哪些节点被钉住 `pinned`、每条连线用什么线型 `edgeRoutes`”。

这样设计带来的直接好处是：**当你从“自由视图 (`__none__`)”切换到“按安全域分区 (`zone:securityDomain`)”再切回来时，原本手工排好的位置和连线拐点完好无损。**

## 最小合法文档结构

你可以直接手写或由后端接口组装如下 JSON 传入 `<TopoView :document="doc">`：

```ts
import { TOPO_PROTOCOL_VERSION, type TopoDocument } from '@nova-cbb/topo-core';

export const minimalDoc: TopoDocument = {
  protocolVersion: TOPO_PROTOCOL_VERSION,
  id: 'doc-minimal-01',
  meta: {
    title: '微服务调用拓扑',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    domainPacks: [],
    revision: 1,
  },
  graph: {
    attrsPolicy: 'collab',
    nodes: [
      {
        id: 'api-gw',
        type: 'default-node',
        label: 'API 网关',
        groupId: null,
        attrs: { status: 'up', qps: 1280 },
      },
      {
        id: 'order-svc',
        type: 'default-node',
        label: '订单服务',
        groupId: null,
        attrs: { status: 'up', qps: 640 },
      },
      {
        id: 'mysql-main',
        type: 'default-node',
        label: '主库 MySQL',
        groupId: null,
        attrs: { status: 'degraded', qps: 420 },
      },
    ],
    edges: [
      {
        id: 'e-gw-order',
        type: 'default-edge',
        source: 'api-gw',
        target: 'order-svc',
        directed: true,
        label: 'HTTP/2',
        attrs: { latencyMs: 12 },
      },
      {
        id: 'e-order-db',
        type: 'default-edge',
        source: 'order-svc',
        target: 'mysql-main',
        directed: true,
        label: 'JDBC',
        attrs: { latencyMs: 38 },
      },
    ],
  },
  groups: [],
  zoneDimensions: [],
  activeView: '__none__',
  views: {
    __none__: {
      viewKey: '__none__',
      positions: {
        'api-gw': [160, 200],
        'order-svc': [420, 200],
        'mysql-main': [680, 200],
      },
      pinned: {},
      edgeRoutes: {},
      layoutSpec: {
        root: { algorithm: 'layered' },
        incremental: {
          neighborhoodHops: 1,
          maxDisplacement: 120,
          stability: 0.85,
          fullRelayoutRatio: 0.3,
          compactOnRemove: false,
        },
      },
      layoutSeed: 42,
      settings: {
        crossZoneGroup: 'fragment',
        zoneDropPolicy: 'clamp',
        autoPinOnDrag: true,
        snapToGrid: true,
        gridSize: 10,
        maxParallelEdges: 8,
      },
    },
  },
  styles: {
    classes: [],
    encodings: [],
    classAssignments: {},
    overrides: {},
  },
  theme: {
    themeId: 'dark',
    densityId: 'comfortable',
    overridePolicy: 'auto-contrast',
  },
};
```

## 关键字段速查

### 1. 节点 `NodeRecord`

| 字段      | 类型                      | 说明                                                                        |
| :-------- | :------------------------ | :-------------------------------------------------------------------------- |
| `id`      | `string`                  | 全局唯一 ID（与边、分组共享同一命名空间，不可重名）                         |
| `type`    | `string`                  | 对应节点模板名（如 `device-card` 或默认 `default-node`）                    |
| `label`   | `string?`                 | 节点主标题                                                                  |
| `groupId` | `string \| null`          | 所属 UI 分组 ID，`null` 表示顶层节点                                        |
| `attrs`   | `Record<string, unknown>` | 任意业务属性（IP、状态、CPU、安全域等），供模板绑定、编码染色和分区投影使用 |

::: warning 属性体积约束（规则 V-12）
单个节点的 `attrs` 序列化体积建议控制在 **8 KB** 以内，超过 **64 KB** 会在加载校验时被拒绝。高频监控时序数据请勿直接塞进 `attrs`，应改用 [实时遥测通道](/guide/advanced/live-telemetry-and-flow)。
:::

### 2. 连线 `EdgeRecord`

| 字段                | 类型                      | 说明                                               |
| :------------------ | :------------------------ | :------------------------------------------------- |
| `id`                | `string`                  | 全局唯一 ID                                        |
| `type`              | `string`                  | 对应边模板名（如 `physical-link`、`logical-link`） |
| `source` / `target` | `string`                  | 起止节点 ID，加载时会校验不能悬空（规则 V-03）     |
| `directed`          | `boolean`                 | 是否有向边（决定是否绘制方向箭头）                 |
| `label`             | `string?`                 | 连线标签文本                                       |
| `attrs`             | `Record<string, unknown>` | 业务属性（带宽、延迟、权重等）                     |

### 3. 视图 `ViewState`

`views[activeView]` 中保存当前视角的全部几何信息：

- `positions`：`Record<ElementId, [number, number]>`，节点中心点世界坐标。
- `pinned`：`Record<ElementId, 'soft' | 'hard'>`，钉住状态；自动布局时 `hard` 节点绝不移动。
- `edgeRoutes`：每条边的独立路由覆盖，支持 `auto-curve`、`straight`、`orthogonal`、`manual-bends` 四种模式，以及自定义起止锚点 `sourceAnchor` / `targetAnchor`。

## 语义校验与序列化

在加载外部 JSON 前，你可以直接调用 `@nova-cbb/topo-core` 提供的校验与规范化序列化工具：

```ts
import { validateDocumentSemantic, serializeDocumentCanonical, deserializeDocument } from '@nova-cbb/topo-core';

const check = validateDocumentSemantic(minimalDoc);
if (!check.ok) {
  console.error('文档存在语义错误:', check.errors);
}

// 规范化 JSON 字符串（键排序稳定，适合做 Git Diff 或快照哈希）
const json = serializeDocumentCanonical(minimalDoc);
const restored = deserializeDocument(json);
```
