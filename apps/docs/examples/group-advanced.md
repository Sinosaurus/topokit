# 分组标题排版、包围盒绑定与分组连线

**适用场景**：面向机房机柜、安全域集群与跨区域逻辑拓扑，分组不仅作为视觉容器存在，还支持**四向标题与竖排换行**、**分组级连线（分组↔分组、分组↔节点、节点↔组内节点）**、**按包围盒一键绑定/解绑成员**以及**独立下钻视图**。

## 在线交互演示

<demo
  vue="GroupAdvancedDemo.vue"
  title="四向竖排标题、分组连线、包围盒绑定工具条与分组下钻"
  description="切换左侧分组标题的 4 个方位（含 vertical-lr 竖排自动换行）；悬停分组或节点边缘可拖拽四向手柄直接连线；单击分组边框可呼出包围盒绑定/解绑工具条；点击“下钻左侧分组”体验子图下钻与外部代理端点。"
/>

## 四大分组进阶能力

### 1. 分组标题四向方位、竖排（`vertical-lr`）与自动换行

在 `GroupRecord.attrs.titleStyle`（或扁平字段 `titlePosition` / `titleWritingMode` / `titleWrap`）中配置：

```ts
attrs: {
  titleStyle: {
    position: 'left',          // 'top' | 'bottom' | 'left' | 'right'
    writingMode: 'vertical-lr', // 'horizontal-tb' | 'vertical-lr'
    wrap: true,                // 超出长度自动换行/换列
    fontSize: 12,
  },
}
```

### 2. 分组全场景连线（分组↔分组、分组↔节点、节点↔组内节点）

- `edge.source` / `edge.target` 直接支持填写分组 ID（通过 `V-03` 校验，支持折叠态自动聚合、SVG/PNG 导出与解散分组时自动清理）。
- 开启 `:connectable="true"` 或 `interaction-mode="connect"` 后：
  - 悬停或单选分组（展开态或折叠态）均可拖出四向连接手柄发起连线；
  - 拖拽目标优先吸附**节点端口与组内节点**，未命中节点时自动吸附目标分组外框并高亮绿色边框；
  - 选中已有边后也可拖拽端点直接重连到任意分组。

### 3. 按包围盒绑定与解绑成员 UI

开启 `:show-group-bind-toolbar="true"` 后，单选任意展开分组时会自动显示悬浮工具条，也可通过命令或组件方法调用：

```ts
topoRef.value?.bindGroupByBounds('grp-left-v', 'add'); // 将落入外框内的游离节点纳入分组
topoRef.value?.bindGroupByBounds('grp-left-v', 'sync'); // 按外框同步成员（框内纳入、框外移出）
topoRef.value?.unbindAllGroupMembers('grp-left-v'); // 一键解绑全部成员
```

### 4. 分组下钻视图

通过 `v-model:drill-down-group-id` 或 `topoRef.value.drillDownGroup(groupId)` 进入分组子图视图，自动聚焦内部节点并在四周生成跨组外部连线的代理端点胶囊。
