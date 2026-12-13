# 13. 外部属性检查器与双向编辑表单

**适用场景**：完整的企业级拓扑编辑器通常采用「左侧画布 + 右侧属性检查器（Inspector）」布局。用户在画布点选节点、连线或分组后，右侧表单实时回显属性，并在修改表单时以事务形式驱动画布即时更新与撤销重做。

## 在线交互演示

<demo vue="InspectorFormDemo.vue" title="画布选区联动右侧 Inspector 表单（支持实时编码与撤销）" description="点击左侧画布任意节点、连线或分组，在右侧修改名称、IP、状态、CPU 滑块、告警角标或连线路由，观察画布与撤销栈实时同步。" />

## 核心知识点

- **选区驱动表单同步**：通过 `v-model:selection` 与 `@change` 事件计数器驱动 `computed`，零冗余地将引擎中选中的 `NodeRecord` / `EdgeRecord` / `GroupRecord` 映射到表单。
- **连续输入历史合并（`allowMerge: true`）**：在表单 `input` / 滑块拖动触发 `engine.transaction(..., { allowMerge: true })`，同一时间窗内的连续输入会自动合并为单条撤销记录，按 `Ctrl+Z` 不会逐字回退。
- **数据驱动编码实时联动**：修改节点的 `attrs.status`（`up / degraded / down`）、`attrs.metrics.cpu` 与 `attrs.alarmCount` 时，画布上的卡片边框色、进度条与告警红点会自动重算重绘。
