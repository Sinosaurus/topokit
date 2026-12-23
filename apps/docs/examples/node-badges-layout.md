# 节点角标高级排布与自定义样式

**适用场景**：当基础模板角标无法满足复杂业务标识需求时，可以通过节点 `attrs.badges` 声明任意数量的自定义角标，自由控制**贴边外排 / 骑边 / 内侧**放置模式、**水平 / 垂直**多角标顺排方向、**贴边间距**、**4 种几何形态**（圆形、圆角、胶囊、方形）以及描边、字号、内边距、图标与透明度等全量视觉样式。

> 若需要了解基础的模板预设角标尺寸（`xs ~ xl`）、聚合数量徽章（`×N`）与点击事件区分，请先阅读 [节点角标与聚合徽章展示](/examples/node-badges)。

## 在线交互演示

<demo
  vue="NodeBadgesLayoutDemo.vue"
  title="多角标贴边外排、数量增减、4 种形态与自定义样式"
  description="画布初始展示了水平外排、垂直外排、4 种几何形态与描边样式、以及图标角标叠加置底六边形大外框的效果；选中任意节点即可通过顶部工具栏实时调整数量、方向、贴边间距、放置模式与形状。"
/>

## 数据结构：`attrs.badges`

在 `NodeRecord.attrs` 中传入 `badges: NodeBadgeSpec[]`，即可在同一节点的不同方位挂载任意多个角标：

```ts
{
  id: 'fw-01',
  type: 'device-card',
  label: '核心边界防火墙',
  groupId: null,
  attrs: {
    deviceType: 'firewall',
    badges: [
      {
        id: 'role-primary',
        text: '主',
        anchor: 'left-top',
        placement: 'outside',
        direction: 'row',
        margin: 0,           // 0 表示紧贴节点边缘，默认 2 wu
        gap: 3,              // 同组多个角标之间的间距
        shape: 'rounded',    // 'circle' | 'rounded' | 'pill' | 'square'
        fill: '#10B981',
        textColor: '#FFFFFF',
        stroke: '#047857',
        strokeWidth: 1.4,
        fontSize: 10,
        fontWeight: 700,
        paddingX: 5,
        paddingY: 2,
      },
      {
        id: 'role-vip',
        text: 'VIP',
        anchor: 'right',
        placement: 'outside',
        margin: 2,
        shape: 'pill',
        fill: '#22C55E',
        textColor: '#052E16',
        stroke: '#15803D',
        strokeWidth: 1.4,
      },
    ],
  },
}
```

## 方位与排布控制

| 属性        | 类型 / 可选值                                                                                                                                                                                                                                                                         | 默认值         | 说明                                                                         |
| :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------- | :--------------------------------------------------------------------------- |
| `anchor`    | `'top-left' \| 'top-right' \| 'bottom-left' \| 'bottom-right' \| 'top-center' \| 'bottom-center' \| 'left-top' \| 'left-center' \| 'left-bottom' \| 'right-top' \| 'right-center' \| 'right-bottom' \| 'top' \| 'bottom' \| 'left' \| 'right' \| 'center'`（亦支持 `outside-*` 简写） | `'top-right'`  | 角标锚定在节点的具体边角或边中点                                             |
| `placement` | `'outside' \| 'border' \| 'inside'`                                                                                                                                                                                                                                                   | `'border'`     | `outside` 贴节点外侧排列；`border` 骑跨节点边框居中；`inside` 收拢在节点内部 |
| `direction` | `'row' \| 'column'`                                                                                                                                                                                                                                                                   | 按锚点自动推断 | 同一 `anchor` 下挂载多个角标时的顺排方向，自动按角标真实尺寸向外累加不重叠   |
| `margin`    | `number`（世界单位 `wu`）                                                                                                                                                                                                                                                             | `2`            | `outside` 外排时与节点边缘的距离；设为 `0` 可完全紧贴节点边框                |
| `gap`       | `number`（世界单位 `wu`）                                                                                                                                                                                                                                                             | `4`            | 同组相邻角标之间的间距                                                       |
| `offset`    | `{ x: number; y: number }`                                                                                                                                                                                                                                                            | —              | 在自动排布结果上的精细微调偏移量                                             |

## 形态与自定义样式

| 属性                                     | 类型 / 可选值                                    | 说明                                                                                                     |
| :--------------------------------------- | :----------------------------------------------- | :------------------------------------------------------------------------------------------------------- |
| `shape`                                  | `'circle' \| 'rounded' \| 'pill' \| 'square'`    | 几何外观：圆形、圆角矩形、全圆角胶囊、直角方形（图片角标同样按该形态裁剪）                               |
| `size`                                   | `'xs' \| 'sm' \| 'md' \| 'lg' \| 'xl' \| number` | 基准半径（默认 `'md'` = `9 wu`）；对于 `rounded` / `pill` / `square`，高度随尺寸缩放，宽度随文案自动撑开 |
| `fill` / `textColor`                     | `string`                                         | 背景填充色与文字/图标前景色                                                                              |
| `stroke` / `strokeWidth`                 | `string` / `number`                              | 外描边颜色与线宽，适合高对比徽章或浅底线框标签                                                           |
| `borderRadius`                           | `number`                                         | 覆盖 `rounded` 形态的默认圆角半径                                                                        |
| `fontSize` / `fontWeight` / `fontFamily` | `number` / `number \| string` / `string`         | 独立控制角标文字排版                                                                                     |
| `paddingX` / `paddingY`                  | `number`                                         | 文本或图标与角标边缘的水平/垂直内边距                                                                    |
| `opacity`                                | `number`（`0 ~ 1`）                              | 角标整体透明度                                                                                           |
| `icon` / `image`                         | `string`                                         | 支持内置/注册矢量图标名（如 `'shield'`）或图片 URL / SVG Data URI                                        |

## 与置底大外框（`underlay`）的层级配合

当节点同时配置了 `attrs.underlay`（六边形、五边形、护盾、云朵或自定义 `svgPath` 大外框）和多个外排 `badges` 时，渲染管线保证严格层级：

`安全域 / 分组` < **`节点置底大外框 (underlay)`** < `连线` < `节点本体与边框` < `节点内容` < **`节点角标 (badges)`** < `覆盖状态图标 (overlayIcon)`

无论是在 Canvas2D 还是 WebGL2 混合渲染模式下，大外框都不会遮挡角标、节点边框或进出连线，且所有自定义角标同样完整支持 `@badge-click` 精准命中。
