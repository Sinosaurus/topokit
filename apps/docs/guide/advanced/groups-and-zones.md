# 嵌套分组与业务分区

TopoKit 最核心的架构特性之一，是把 **UI 分组（Group）** 与 **业务分区（Zone）** 设计为完全正交的两套机制。理解它们的边界，就能轻松应对复杂的数据中心与安全域拓扑。

## Group 与 Zone 的核心区别

| 对比项         | UI 分组（Group）                                 | 业务分区（Zone）                                                  |
| :------------- | :----------------------------------------------- | :---------------------------------------------------------------- |
| **归属方式**   | 显式静态归属（`node.groupId`、`group.parentId`） | 动态只读投影（按 `attrs.secZone`、`attrs.subnet` 等属性实时分组） |
| **是否可嵌套** | 支持任意层级无环嵌套（内置环检测）               | 扁平分区泳道/网格，按维度切换                                     |
| **交互操作**   | 支持创建、解散、整体拖动、拖入/拖出、折叠与展开  | 切换维度即切换独立 `ViewState`，不破坏原视图坐标                  |
| **防重叠机制** | 展开框自适应子元素边界或支持 8 方向手动调尺寸    | 内置 VPSC 求解器自动撑大并推开相邻分区                            |

## 嵌套分组（Group）操作与折叠

### 编程方式创建与折叠分组

```ts
// 将多个节点编入一个新分组
const groupId = engine.execute('group.create', {
  label: '核心高可用集群',
  members: ['sw-core-01', 'sw-core-02'],
});

// 折叠分组（跨组连线自动聚合为代表边 agg:*）
engine.execute('group.toggle', { groupId, state: 'collapsed' });

// 展开分组（也支持传 'auto' 交回缩放自动策略）
engine.execute('group.toggle', { groupId, state: 'expanded' });
```

### 双击分组下钻与折叠控制边界

- **展开 / 收起分组**：统一由分组右上角 **`[−]` / `[+]` 图标按钮** 控制，避免与双击下钻手势冲突；折叠态分组卡片自动展示包含后代节点的聚合数量徽章（`×N`）。
- **双击分组下钻**：双击分组标题栏、框体或折叠卡片，会进入仅显示该分组内部元素的下钻视图，同时保留与分组外部节点的跨界连线（外部端点以虚线存根卡片呈现）。可通过顶部面包屑逐级返回，或通过 `<TopoView v-model:drillDownGroupId="groupId" />` 与实例方法 `drillDownGroup(id)` / `exitDrillDown()` 编程控制。
- **嵌套拖动与折叠态保护**：展开态的嵌套子分组可直接拖动平移或移出父分组，拖入目标分组时提供双层青色边框 + 内虚线框 + 释放胶囊反馈；当父分组处于折叠态时，内部子分组与节点会被隐藏并锁定，防止误拖出。

### 缩放自动折叠（Semantic Auto-Collapse）

当画布缩小到很远的比例时，可以开启 `auto-group-collapse-on-zoom`，让分组根据各自的 `expandPolicy` 自动收起，放大后再自动展开：

```vue
<TopoView :document="doc" :auto-group-collapse-on-zoom="true" />
```

每个分组的折叠滞回阈值（避免临界缩放抖动）由 `expandPolicy` 控制：

```ts
expandPolicy: {
  mode: 'auto',
  collapsePx: 240, // 分组在屏幕上的宽度小于 240px 时自动折叠
  expandPx: 420,   // 大于 420px 时自动展开（必须严格大于 collapsePx）
  manualStickiness: 'ancestor-collapse',
}
```

## 业务分区（Zone）与多维视角切换

在文档的 `zoneDimensions` 或领域包（如 `@nova-cbb/topo-preset-itnet`）中定义分区维度后，只需切换 `<TopoView :zone-dimension="...">` 即可在多个业务视角间无缝切换：

```ts
import type { ZoneDimensionDefinition } from '@nova-cbb/topo-core';

const securityDomainDimension: ZoneDimensionDefinition = {
  id: 'securityDomain',
  label: '安全域分区',
  resolver: {
    resolver: 'attr-value',
    params: {
      path: 'attrs.secZone',
      labels: {
        border: '互联网边界域',
        dmz: 'DMZ 隔离域',
        core: '核心交换域',
        app: '生产业务域',
      },
    },
  },
  unmatched: 'outside',
  multiValue: 'first',
  zoneOrder: ['border', 'dmz', 'core', 'app'],
  arrangement: { kind: 'grid', columns: 2 },
  innerLayout: { algorithm: 'dagre' },
  padding: 32,
  gap: 48,
  growAnchor: 'top-left',
  emptyPolicy: 'remove',
  compactOnShrink: false,
};
```

### 跨分区分组片段（Cross-Zone Group Fragment）

如果一个 UI 分组（例如“订单核心 HA 组”）里的两个节点恰好分属 `DMZ 域` 和 `核心域`，切换到安全域分区视角后，TopoKit 不会强行拉扯分组框横跨整个屏幕，而是自动将其投影为带序号的虚线片段：

- `订单核心 HA 组 (1/2)`（位于 DMZ 域内）
- `订单核心 HA 组 (2/2)`（位于核心域内）

切回自由视图（`zoneDimension = null`）时，它们会自动恢复为完整统一的分组框。

完整实战写法可参考 [示例：嵌套分组折叠与安全域分区泳道](/examples/group-and-zone)。
