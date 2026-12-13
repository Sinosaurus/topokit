# 03. 七大布局、框选子图重排与增量加点

**适用场景**：需要为用户提供一键切换多种拓扑排布风格（分层、网格、力导向、环形、同心圆、辐射），同时支持“只对框选中的局部节点重新排版”以及“新发现设备增量入图时不打乱老节点位置”。

## 在线交互演示

<demo vue="LayoutShowcaseDemo.vue" title="多算法布局、局部重排与增量扩容" description="点击顶部按钮体验全图布局切换；按住 Shift 框选多个节点后可单独重排子图；点击“+ 增量扩容节点”观察无重叠增量锚定。" />

## 核心知识点

- `runDocumentLayout(doc, algorithm, opts)`：全图确定性布局，同 `layoutSeed` 下逐位一致，封装为单步事务支持 `Ctrl+Z` 撤销。
- `runSubgraphLayout(doc, selectedIds, algorithm, { preserveCentroid: true })`：仅在框选区域原有质心内就地重排，其余节点纹丝不动。
- `runDocumentIncrementalLayout(doc, newNodeIds, opts)`：将新增节点无重叠地摆放到其直连邻居附近，保持老节点稳定。
