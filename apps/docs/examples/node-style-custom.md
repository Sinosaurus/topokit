# 节点大小、圆角与文字排版自定义

**适用场景**：不同重要级别的设备或业务节点，常需要差异化的**卡片尺寸（宽高）**、**圆角造型（直角 / 圆角 / 胶囊）**以及**文字展示样式（字号、字重、颜色、左/中/右对齐）**，同时保持支持 `Ctrl+Z` 撤销与画布 8 方向拖拽缩放。

## 在线交互演示

<demo vue="NodeStyleCustomDemo.vue" title="节点尺寸、圆角与文字排版实时定制" description="选中画布中的任意节点，点击上方按钮或拖动滑块实时调节宽高、字号、字重、对齐方式、文字配色与圆角，也可直接拖拽节点的 8 方向手柄缩放尺寸。" />

## 核心知识点

- **自定义节点大小（`attrs.size`）**：通过 `node.update` 写入 `attrs.size = { width, height }` 即可精确控制单个节点的宽高（最小约束 `96 × 44`），与画布 8 方向拖拽缩放共用同一数据源。
- **标题与副标题文字定制**：通过 `style.setOverride` 支持：
  - 主标题快捷属性：`textColor`、`fontSize`（`8 ~ 36`）、`fontWeight`（`100 ~ 900`）、`textAlign`（`'left' | 'center' | 'right'`）。
  - 子图元精准覆写：`primitive.title.*`、`primitive.subtitle.*`（如 `primitive.subtitle.color`、`primitive.subtitle.fontSize`、`primitive.subtitle.align`、`primitive.title.text`）。
- **卡片造型与图标配色**：通过 `fill`、`stroke`、`strokeWidth`、`iconTint` 与 `primitive.bg.radius` 自由切换直角、标准圆角或胶囊风格卡片。
