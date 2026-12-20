# 节点角标与聚合徽章展示

**适用场景**：在运维监控、安全态势或资产拓扑中，需要在节点四角叠加不同尺寸的告警计数、状态图片图标或聚合数量徽章（`×N`），并且能够将**点击角标**（如弹出告警列表）与**点击节点本体**（如选中节点）清晰区分开。

## 在线交互演示

<demo vue="NodeBadgesDemo.vue" title="多尺寸角标、图片角标、聚合徽章与点击事件区分" description="画布展示了 XS/SM/MD/LG/XL 及自定义数值半径的角标、SVG 图片角标和聚合数量徽章（×6）；分别点击节点本体与角标，观察上方事件监控栏的实时反馈。" />

## 核心知识点

- **5 档预设尺寸 + 自定义数值半径**：在模板或样式覆写中通过 `size` 指定 `'xs' | 'sm' | 'md' | 'lg' | 'xl'`（对应半径 `6 / 7.5 / 9 / 12 / 15`）或直接传入 `4 ~ 32` 数值半径，文字大小自动按比例缩放。
- **图片渲染与异步缓存**：通过 `image` 字段支持静态路径、PNG/JPG/WebP URL、Data URI 或内联 `<svg>` 源码，支持 `imageFit: 'cover' | 'contain'` 与 `imageTint`（SVG 动态着色），在 `pill` / `rounded` / `square` 形态下还支持**图片缩略图 + 文字并排展示**；加载中或失败时自动回退显示 `text`。
- **角标与节点点击区分**：
  - `@node-click`：载荷 `NodeClickPayload` 提供 `part: 'node' | 'badge'` 和 `badgeId: string | null`。
  - `@badge-click`：仅在点击角标时触发，载荷 `BadgeClickPayload` 直接携带 `nodeId` 与 `badgeId`。
  - 溢出节点边角的大尺寸角标（如 `lg` / `xl` / 自定义数值）同样会被空间索引与命中测试完整覆盖。
- **聚合数量徽章（支持图片）**：为节点设置 `attrs.aggregatedCount > 1`（或 `attrs.aggregatedNodeIds`）即可自动渲染叠层底卡与右上角 `×N` 数量徽章；同时支持在节点或分组的 `attrs.aggregatedBadgeImage` / `attrs.aggregatedBadge` 中配置图片与内联 SVG（支持纯图片徽章或图片 + `×N` 并排显示）。
- **进阶排布与自定义样式**：如需在节点外侧自由排布任意数量角标、控制贴边间距（`margin`）、切换 `circle / rounded / pill / square` 形态或定制描边与字号，请前往专题章节 [节点角标高级排布与自定义样式](/examples/node-badges-layout)。
