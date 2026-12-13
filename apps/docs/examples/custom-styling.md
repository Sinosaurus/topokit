# 08. 节点、分组与连线自定义样式

**适用场景**：除了使用内置主题外，业务经常需要针对**单个节点、分组容器或主干连线**定制专属配色、加粗告警边框、虚线链路，或者通过声明式样式类（`StyleClass`）与自定义企业品牌主题统一换肤。

## 在线交互演示

<demo vue="CustomStylingDemo.vue" title="节点 / 分组 / 连线自定义样式与主题热切换" description="点击上方按钮实时修改选中节点、分组容器或主干连线的样式，并切换自定义「深海赛博」主题；所有样式修改均支持 Ctrl+Z 撤销。" />

## 核心知识点

- **单元素样式覆写（`style.setOverride`）**：支持对 `node`、`group`、`edge` 任意元素 ID 传入 `fill`、`stroke`、`strokeWidth`、`edgeColor`、`edgeWidth`、`edgeDash` 等属性，并可设置 `merge: true` 局部合并。
- **声明式样式类（`styles.classes` + `style.assignClass`）**：将一套视觉配置抽象为命名类（如 `tier-gold`），通过 `mode: 'add' | 'remove' | 'replace'` 批量挂载或卸下，避免在每个节点重复写硬编码颜色。
- **动态注册自定义主题（`engine.theme.register` + `apply`）**：继承 `'ops-dark'` 或 `'light'` 仅覆写语义颜色 Token（如 `color.canvas.bg`、`color.node.surface`、`color.zone.border`），配合 `overridePolicy: 'auto-contrast'` 在明暗主题间自动保护文字与边框可读性。
