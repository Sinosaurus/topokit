# 06. N 跳邻域、K 最短路与动态图例过滤

**适用场景**：当某台核心设备触发故障告警时，运维人员需要立刻查看它的 **1~2 跳影响面**、计算从边界路由到目标数据库的 **K 条备用可达路径**，并通过右侧动态图例一键过滤“只看告警设备”或“隐藏逻辑链路”。

## 在线交互演示

<demo vue="PathfinderLegendDemo.vue" title="N 跳邻域、K 最短路与动态图例过滤" description="单击选中任意节点后点击“选中节点 2 跳邻域”，或点击右侧图例项开关、输入关键字实时置灰过滤。" />

## 核心知识点

- `computeNHopNeighborhood(doc, seeds, { maxHops })`：沿邻接表提取 N 跳影响面节点与链路。
- `findKShortestPaths(doc, sourceId, targetId, { k })`：Yen's K 最短无环路径搜索，支持按链路权重属性寻路。
- `buildDynamicLegend` + `evaluateTopologyFilter`：自动读取文档编码规则生成带实时计数的图例项，并输出 `dimmedIds` 置灰集合。
