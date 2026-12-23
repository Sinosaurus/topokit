# 边标签多文案、位置与样式自定义

**适用场景**：在网络链路、微服务调用或数据流拓扑中，单条连线往往需要同时标注入口带宽、协议名称、延迟/告警状态等多个维度的信息，并通过不同的背景色、边框、圆角、字号与法向偏移让关键指标一目了然。

> 若需要了解边标签的基础动态文本刷新与拾取优先交互，请参考 [边标签与动态数据标注](/examples/edge-labels)。

## 在线交互演示

<demo
  vue="EdgeLabelStylingDemo.vue"
  title="边标签多文案、定位偏移与视觉样式自定义"
  description="画布展示了品牌胶囊、起/中/终三段多文案、告警红底、百分比定位 + 二维偏移、透明直角线框 5 种边标签风格；选中任意连线后可通过上方工具栏实时切换预设或微调样式。"
/>

## 两种配置方式

### 1. 单标签样式覆写（`label` + `attrs.labelStyle`）

当一条边只需要单个标签时，保留标准的 `edge.label`，在 `attrs.labelStyle` 中定制外观即可：

```ts
{
  id: 'e-pill',
  type: 'physical-link',
  source: 'gw',
  target: 'svc-a',
  directed: true,
  label: 'HTTPS · 主干 40G',
  attrs: {
    labelStyle: {
      color: '#F8FAFC',
      background: '#0284C7',
      borderColor: '#38BDF8',
      borderWidth: 1.2,
      borderRadius: 10,
      fontSize: 11,
      fontWeight: 700,
      paddingX: 10,
      paddingY: 4,
    },
  },
}
```

### 2. 单边多文案 + 独立位置与样式（`attrs.labels`）

当一条边需要展示多个标签时，在 `attrs.labels` 中传入 `EdgeLabelSpec[]`。若同时配置了 `attrs.labelStyle`，它会作为公共基础样式被每条标签的 `style` 逐项继承和覆盖：

```ts
{
  id: 'e-multi',
  type: 'physical-link',
  source: 'svc-a',
  target: 'db',
  directed: true,
  attrs: {
    // 所有子标签共享的默认样式
    labelStyle: { fontSize: 10, borderRadius: 6, paddingX: 6, paddingY: 3 },
    labels: [
      {
        id: 'l-start',
        text: 'TX 4.2Gbps',
        position: 'start',   // 起点附近（约 0.16 弧长处）
        offset: -13,         // 沿连线法线方向偏移 -13 wu
        style: { color: '#10B981', background: 'rgba(16, 185, 129, 0.14)', borderColor: '#10B981', borderWidth: 1 },
      },
      {
        id: 'l-center',
        text: 'TLS-SQL 主链路',
        position: 'center',  // 中点（0.5 弧长处）
        style: { color: '#FFFFFF', background: '#4F46E5', borderRadius: 9, fontSize: 11, fontWeight: 700, paddingX: 9 },
      },
      {
        id: 'l-end',
        text: 'RTT 1.8ms',
        position: 'end',     // 终点附近（约 0.84 弧长处）
        offset: 13,
        style: { color: '#F59E0B', background: 'rgba(245, 158, 11, 0.15)', borderColor: '#F59E0B', borderWidth: 1 },
      },
    ],
  },
}
```

## 位置与偏移规则（`EdgeLabelSpec`）

| 属性       | 类型 / 可选值                            | 默认值              | 说明                                                                                                                                                 |
| :--------- | :--------------------------------------- | :------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`     | `string`                                 | 必填                | 标签展示文案（超宽时按最大宽度自动压缩适配）                                                                                                         |
| `position` | `'start' \| 'center' \| 'end' \| number` | `'center'`（`0.5`） | 沿连线真实弧长的采样位置：`'start'` = `0.16`、`'center'` = `0.5`、`'end'` = `0.84`，或直接传 `[0.04, 0.96]` 任意比例，兼容直线、贝塞尔曲线与正交折线 |
| `offset`   | `number \| { x: number; y: number }`     | `0`                 | 传数值时沿连线当前采样点的**左法线方向**偏移（适合贴线上下错开）；传 `{ x, y }` 时按世界坐标直接偏移                                                 |
| `style`    | `EdgeLabelStyle`                         | —                   | 当前标签的独立样式，会与 `attrs.labelStyle` 合并（前者优先）                                                                                         |

## 样式属性参考（`EdgeLabelStyle`）

| 属性                    | 类型               | 默认值                         | 说明                                                                                                           |
| :---------------------- | :----------------- | :----------------------------- | :------------------------------------------------------------------------------------------------------------- |
| `color`                 | `string`           | 跟随主题文字色                 | 标签文本颜色                                                                                                   |
| `background`            | `string`           | 跟随主题 `color.edge.label.bg` | 标签底框填充色，支持 `rgba(...)` 半透明背景                                                                    |
| `borderColor`           | `string`           | 无                             | 外描边颜色                                                                                                     |
| `borderWidth`           | `number`           | 有 `borderColor` 时为 `1`      | 外描边线宽                                                                                                     |
| `borderRadius`          | `number`           | `4`                            | 底框圆角半径；设为 `0` 绘制直角矩形，设为 `10~12` 呈胶囊形态                                                   |
| `fontSize`              | `number`           | `10`                           | 字号（自动钳制在 `8 ~ 24`）                                                                                    |
| `fontWeight`            | `number \| string` | `500`                          | 字重（如 `500` / `600` / `700`）                                                                               |
| `paddingX` / `paddingY` | `number`           | `6` / `3`                      | 水平与垂直内边距                                                                                               |
| `opacity`               | `number`           | `1`                            | 标签整体不透明度（`0 ~ 1`）                                                                                    |
| `autoRotate`            | `boolean`          | `false`                        | 开启后沿连线当前采样点切线角度动态旋转，拖动节点时实时跟随；当连线从右向左延伸时自动翻转 180° 保证文字正向可读 |
| `rotation`              | `number`（度）     | `0`                            | 手动指定旋转角度；若与 `autoRotate: true` 同时设置，则在切线角度基础上叠加偏移                                 |
