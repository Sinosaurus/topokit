# 分组角标排布、自定义样式与状态图标集

**适用场景**：在企业级网络与云架构拓扑中，分组（Group）同样需要像节点一样携带主备状态、SLA 等级、告警计数、下挂数量或自定义图标角标。Kaiyang 让分组的 `attrs.badges` 与节点保持完全一致的布局和样式体系，并自动兼容**展开外框**与**折叠卡片**两种形态。

## 在线交互演示

<demo
  vue="GroupBadgesDemo.vue"
  title="分组贴边外排角标、4 种形态、图标角标与语义状态集"
  description="通过顶部工具栏实时增减左侧分组外排角标数量、切换水平/垂直排布、贴边间距、放置模式与几何形态，也可一键折叠分组观察角标自动贴合折叠卡片，并点击任意角标触发 @badge-click。"
/>

## 完整配置方式（与节点 `attrs.badges` 完全对齐）

```ts
const group = {
  id: 'grp-core-ha',
  parentId: null,
  label: '核心高可用集群',
  type: 'default-group',
  attrs: {
    // 1. 语义状态角标快捷字段（可选）
    childrenCount: 12,
    markCount: 5,
    statusIcons: ['online', 'warning', 'lock'],
    statusColors: ['#22C55E', '#F59E0B', '#6366F1'],

    // 2. 与节点完全一致的自定义角标数组（支持任意数量与组合）
    badges: [
      {
        id: 'gb-main',
        text: '主',
        anchor: 'left-top',
        placement: 'outside', // 'outside' | 'border' | 'inside'
        direction: 'row', // 'row' | 'column'
        margin: 0, // 紧贴分组外框边缘
        gap: 3, // 同锚点多角标顺排间距
        shape: 'rounded', // 'circle' | 'rounded' | 'pill' | 'square'
        fill: '#10B981',
        textColor: '#FFFFFF',
        stroke: '#047857',
        strokeWidth: 1.4,
        fontSize: 10,
        fontWeight: 700,
        paddingX: 5,
      },
      {
        id: 'gb-shield',
        icon: 'shield', // 支持插件图标或 image（PNG/SVG）
        anchor: 'top-left',
        placement: 'border',
        shape: 'circle',
        size: 'md',
        fill: '#0284C7',
        stroke: '#E0F2FE',
        strokeWidth: 1.4,
      },
    ],
  },
};
```

## 核心能力说明

- **与节点角标能力完全对等**：支持 `anchor`（13 个方位）、`placement`（`outside` 贴边外排 / `border` 骑边 / `inside` 内侧）、`direction`（`row` / `column`）、`margin`、`gap`、`shape`（`circle` / `rounded` / `pill` / `square`）、`stroke` / `strokeWidth`、`borderRadius`、`fontSize` / `fontWeight` / `fontFamily`、`paddingX` / `paddingY`、`opacity`、`icon` 及 `image` / `imageTint`。
- **展开/折叠双态无缝跟随**：分组展开时角标自动基于分组外框 `frame` 排布；分组折叠为代表卡片后，同一套角标配置自动贴合折叠卡片边界渲染，无需额外维护两份配置。
- **悬停高亮与独立点击事件**：鼠标悬停在分组角标（含外排角标）上会绘制高亮环，点击角标会选中分组并触发 `@badge-click`（返回 `nodeId` 为分组 ID、`badgeId` 为角标 ID），不会误触发画布平移。
