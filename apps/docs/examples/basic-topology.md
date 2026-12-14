# 最小拓扑与纯展示轻量模式

**适用场景**：监控大屏、工单详情页或 CMDB 资产卡片中只需要“只读展示一张拓扑图 + 鼠标悬浮查看详情 + 缩放聚焦”，不需要拖拽编辑、不需要前端重排布局，要求首屏包体尽可能小。

## 在线交互演示

<demo vue="BasicTopologyDemo.vue" title="最小拓扑与纯展示轻量模式" description="只读模式开启：左键拖动直接平移画布，悬停节点查看 Tooltip，点击上方按钮居中或聚焦告警节点。" />

## 核心知识点

- **最小依赖组合**：仅引入 `@nova-cbb/topo-core`、`@nova-cbb/topo-scene`、`@nova-cbb/topo-adapter-kit`、`@nova-cbb/topo-vue`（不引入 `@nova-cbb/topo-layout`、导出器或协同包）。
- **只读模式**：通过 `:readonly="true"` 自动屏蔽编辑手势，左键任意处拖动即可平滑平移画布。
- **数据驱动染色**：在 `styles.encodings` 中声明 `attrs.status` 到主题 Token 的映射，告警节点自动高亮边框。
- **零代理引用**：使用 `shallowRef` 持有 `engineRef` 与 `selectedIds`，避免 Vue 深度 Proxy 开销。
