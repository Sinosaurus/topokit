# 布局算法与增量排布

`@topo/layout` 是一个零 DOM 的确定性布局引擎：在相同的图结构与 `layoutSeed` 下，无论在浏览器主线程、Web Worker 还是 Node.js 服务端运行，都会输出逐位一致的节点坐标。

## 内置批量布局算法

`runDocumentLayout(doc, algorithm, opts?)` 支持以下 7 类常用拓扑布局：

| 算法名 | 适用场景 | 特点 |
| :--- | :--- | :--- |
| `'layered'` | 网络层级架构、调用链、DAG 流水线 | Sugiyama 分层排布，支持方向与层间距控制 |
| `'grid'` | 机柜/节点矩阵、大批量整齐平铺 | 均匀行列网格，适合无明显方向性的主机池 |
| `'force'` | 自由关联关系、社交/资产发现拓扑 | 确定性伪随机力导向（Mulberry32 种子） |
| `'circular'` | 环形骨干网、对等集群 | 按圆周均匀分布 |
| `'concentric'` | 核心-汇聚-接入三层网络 | 按节点度数自动分层同心圆 |
| `'radial'` | 以某台核心故障点为中心的辐射视图 | 围绕焦点节点逐跳向外辐射展开 |
| `'dagre'` | 紧凑有向层次图与分区内子图 | 适合安全域、微服务分层子图 |

### 全图布局并封装为可撤销事务

```ts
import { runDocumentLayout } from '@topo/layout';
import type { TopoEngineInstance } from '@topo/core';

export function applyLayout(
  engine: TopoEngineInstance,
  algorithm: 'layered' | 'grid' | 'force' | 'circular' | 'concentric' | 'radial'
) {
  const doc = engine.getDocument();
  const nextPositions = runDocumentLayout(doc, algorithm, {
    seed: doc.views[doc.activeView]?.layoutSeed ?? 42,
  });

  // 通过单步事务提交，支持 Ctrl+Z 一键撤销回布局前位置
  engine.transaction(`layout:${algorithm}`, apply => {
    apply({
      kind: 'view.setPositions',
      viewKey: doc.activeView,
      positions: nextPositions,
    });
  });
}
```

## 框选局部子图布局（`runSubgraphLayout`）

在大型拓扑中，用户往往只想重新排布框选中的一小块节点，而不想打乱整张图。使用 `runSubgraphLayout` 可以在选中节点原有的质心包围盒内就地重排，其余节点纹丝不动：

```ts
import { runSubgraphLayout } from '@topo/layout';

const selectedIds = engine.selection.getIds();
const doc = engine.getDocument();
const patch = runSubgraphLayout(doc, selectedIds, 'circular', {
  preserveCentroid: true,
});

engine.transaction('layout:subgraph-circular', apply => {
  apply({
    kind: 'view.setPositions',
    viewKey: doc.activeView,
    positions: patch,
  });
});
```

## 增量锚定布局（`runDocumentIncrementalLayout`）

当实时发现新设备并追加到拓扑中时，如果每次都跑全图重排，用户会瞬间丢失视觉上下文。`runDocumentIncrementalLayout` 会把新增节点优先放置在与其相连邻居附近的无重叠空位，同时保证：

- 所有 `hard` 钉住节点 **0 位移**；
- 远离新增节点的无关区域 **0 位移**；
- 新节点与既有节点 **0 重叠**。

```ts
import { runDocumentIncrementalLayout } from '@topo/layout';

const doc = engine.getDocument();
const deltaPositions = runDocumentIncrementalLayout(doc, ['srv-new-01', 'srv-new-02'], {
  stability: 0.85,
  maxDisplacement: 120,
});
```

## 异步布局安全重基（`rebaseAndApplyLayout`）

对于数千节点的耗时布局，建议放在 Web Worker 中执行。如果在 Worker 计算期间用户手动拖走了某些节点，`rebaseAndApplyLayout` 会在回写结果时自动保留用户在等待期间移动或钉住的节点，避免“布局完成后节点突然弹回旧位置”的糟糕体验。

## 内网私有大模型 AI 布局（`@topo/plugin-ai-layout`）

如果你的业务希望用自然语言描述布局意图（例如“把防火墙放在最左侧，核心交换机居中，数据库靠右对齐”），可以引入 `@topo/plugin-ai-layout`：

- **外网硬熔断**：默认阻断一切公网 LLM 域名，仅放行内网私网段或显式白名单。
- **双向伪名脱敏**：自动剥离 `password / token / secret`，并将节点名替换为 `N_0001` 发送给模型。
- **不信任像素坐标**：模型只输出结构化的 `AiLayoutPlan` 意图，经本地校验后交由 `@topo/layout` 确定性执行。
