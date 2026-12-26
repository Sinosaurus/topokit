# v3 编辑增强、端口、分组排版与多线箭头回流

集中演示 Kaiyang v1.0.0-beta.0 新增的 13 项编辑与渲染能力：

- **编辑与快捷键**：可配置快捷键（`keyboardBindKey` / `excludes`）、跨会话 `localStorage` 剪贴板复制/剪切/粘贴、6 向对齐（`node.align`）与等距分布（`node.distribute`）、节点旋转手柄与命令（`node.rotate`）。
- **端口与连线**：节点端口渲染与边端口绑定（`ports` / `sourcePort` / `targetPort`）、`node.setPorts` 端口增删改、可配平行边间距（`parallelGap`）与同边双标签（`sourceLabel` / `targetLabel` / `secondaryLabel`）。
- **分组与语义角标**：分组标题四向方位/竖排（`vertical-lr`）/自动换行、分组角标与 `childrenCount` / `markCount` / `statusIcons` / `statusColors` 状态图标集、包围盒自动绑定悬浮工具条（`group.bindByBounds`）。
- **多线并发箭头回流**：多条连线同时运行 `'arrow-flow'` 动效，并支持 `'ping-pong'` / `'round-trip'` 往返回流。

<demo vue="V3EditingAndAnimationDemo.vue" title="v3 编辑增强、端口、分组排版与多线箭头回流" description="点击顶部按钮体验对齐、等距分布、旋转、端口切换、跨会话复制粘贴、平行边间距与多线并发箭头回流" />
