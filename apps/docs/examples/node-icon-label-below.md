# 图标图形 + 底部文字自定义节点

**适用场景**：在经典网络拓扑、物联网设备图或云架构图中，常见「**节点本体为圆形/方形图标 + 无背景纯文字外置在正下方**」的结构。将模板 `size` 仅设置为图形本身尺寸（如 `68 × 68`），并通过 `y: '100%+9'` 将文字放在图形外侧下方，可以确保**选中框、连线端点、角标/徽章与置底大外框全部紧贴图形本身**，不会因文字区被拉宽或拉远。

## 在线交互演示

<demo
  vue="NodeIconLabelBelowDemo.vue"
  title="图形主体与外置无背景文字分离的自定义节点"
  description="节点真实边界仅包裹上方圆形或圆角方形主体，无背景文字通过百分比偏移外置在正下方；点击任意节点即可看到选中框、进出连线箭头与角标全部紧贴图形边缘。"
/>

## 模板结构拆解

核心要点：**`size` 只包图形，不包文字**；内部图标用 `50%-16` 始终居中，外部文字用 `y: '100%+9'` 紧跟图形底边，即使缩放节点尺寸也会自动跟随：

```ts
{
  type: 'icon-label-below',
  size: { width: 68, height: 68 }, // 真实边界仅包裹图形本体
  shape: 'circle',                 // 连线裁剪与选中光晕自动贴合圆形边缘
  primitives: [
    // 1. 节点主体形状（100% 填满 68×68 边界）
    {
      kind: 'rect',
      id: 'shape',
      box: { x: 0, y: 0, w: '100%', h: '100%' },
      radius: { bind: 'attrs.shapeRadius', fallback: 34 },
      fill: { bind: 'attrs.shapeFill', fallback: '#00A82D' },
      stroke: { bind: 'attrs.shapeStroke', fallback: '#047857' },
      strokeWidth: 2,
    },
    // 2. 图形正中央图标
    {
      kind: 'icon',
      id: 'icon',
      box: { x: '50%-16', y: '50%-16', w: 32, h: 32 },
      icon: { bind: 'attrs.iconName', fallback: 'dot-core' },
      tint: { bind: 'attrs.iconTint', fallback: '#FF1E1E' },
    },
    // 3. 图形下方外置无背景居中文字（不占节点主体边界）
    {
      kind: 'text',
      id: 'labelText',
      box: { x: '50%-62', y: '100%+9', w: 124, h: 16 },
      text: { bind: 'label', fallback: '文字描述' },
      font: { token: 'font.node.title' },
      color: { bind: 'attrs.labelColor', fallback: { token: 'color.text.primary' } },
      align: 'center',
      maxLines: 1,
      overflow: 'ellipsis',
    },
  ],
}
```

## 为什么必须把图形与文字边界分离

- **角标与徽章紧贴图形**：`attrs.badges`（无论是 `border` 骑边还是 `outside` 贴边外排）都基于节点真实 `bounds`（即 `68 × 68` 圆形）计算坐标，不再悬空在文字区外的空白角落。
- **连线精准触达圆边**：配合 `shape: 'circle'`，连线起止箭头直接裁剪到圆周边缘，而不是停在看不见的矩形外框上。
- **缩放与选框贴合**：选中光晕自动按圆形贴合，缩放节点大小时居中图标与下方外置文字按 `50%-16` / `100%+9` 表达式自动保持相对位置。
- **默认无背景更清爽**：纯文字自动跟随明暗主题 `color.text.primary`，如需背景条时再按需添加可选 `labelBg` 图元即可。
