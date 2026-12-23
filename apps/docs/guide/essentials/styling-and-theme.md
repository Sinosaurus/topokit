# 样式、数据编码与主题

TopoKit 采用 **声明式 8 层样式合并引擎**，将“主题色板”、“数据驱动编码（Encoding）”和“单元素手工覆盖（Override）”清晰分离。你不需要在业务代码里写大量 `if/else` 去改颜色，只需要声明数据字段到样式 Token 的映射，切换深浅主题时颜色会自动适配。

## 内置主题与切换

引擎内置两套开箱即用的主题：

- `'dark'`（默认）：运维暗色主题，深海蓝底色配合高对比度告警色，适合监控大屏与夜间值守。
- `'light'`：明亮办公主题，适合白底报表、文档截图与打印导出。

切换方式有两种：

```vue
<!-- 方式 1：通过 Prop 响应式切换 -->
<TopoView :document="doc" :theme="isDark ? 'dark' : 'light'" />
```

```ts
// 方式 2：通过引擎实例动态注册并应用自定义主题
engine.theme.register({
  id: 'brand-ocean',
  name: 'Brand Ocean',
  extends: 'dark',
  tokens: {
    'color.canvas.bg': '#07131f',
    'color.node.surface': '#0e2236',
    'color.node.border': '#0ea5e9',
    'color.accent': '#38bdf8',
  },
});
engine.theme.apply('brand-ocean');
```

::: warning 自定义主题校验规则（V-11）
自定义主题只允许覆写视觉 Token（如 `color.*`、`font.*`），**严禁包含尺寸度量 Token（`metric.*`）**，否则注册时会抛出校验异常。这样做可以保证切换主题绝不会触发节点尺寸突变或重新布局。
:::

## 数据驱动编码（EncodingRule）

类似于可视化语法中的视觉通道映射，你可以把节点的 `attrs.status`、`attrs.cpu` 等字段直接映射为边框色、填充色或线宽：

```ts
import type { EncodingRule } from '@nova-cbb/topo-core';

const statusStrokeEncoding: EncodingRule = {
  id: 'node-status-stroke',
  appliesTo: 'node',
  priority: 10,
  channels: {
    stroke: {
      kind: 'categorical',
      path: 'attrs.status',
      mapping: {
        up: { token: 'color.level.normal' },
        degraded: { token: 'color.level.warning' },
        down: { token: 'color.level.critical' },
      },
      fallback: { token: 'color.level.unknown' },
    },
  },
};
```

除了分类映射（`categorical`），还支持：

- **条件守卫 `when`**：仅当某个属性满足条件时生效。
- **连续色阶 `sequential`**：把数值区间（如延迟 `0 ~ 200ms`、负载 `0 ~ 100%`）映射到渐变色带。
- **自动联动动态图例**：使用 `@nova-cbb/topo-plugin-legend-filter` 时，系统会自动读取 `doc.styles.encodings` 生成带实时计数的图例项，无需手写两份配置。

## 单元素样式覆盖与自动对比度保护

用户可以通过事务命令单独修改某个节点、分组或连线的样式：

```ts
engine.execute('style.setOverride', {
  ids: ['srv-db-01'],
  props: {
    fill: { literal: '#1e293b' },
    stroke: { literal: '#f59e0b' },
    strokeWidth: { literal: 2.5 },
  },
  merge: true,
});
```

当文档 `theme.overridePolicy` 设为 `'auto-contrast'`（默认值）时，如果用户在浅色主题下给节点设置了深色字面量颜色（例如 `#111827`），切换回暗色主题时引擎会自动将对比度提升至 `>= 3:1`，且**不会篡改原始文档里的 `StyleSheetData`**，切回浅色主题依然保持原色。

## 节点、分组、连线的样式调整

所有单元素样式调整均通过 `engine.execute('style.setOverride', { ids, props, merge })`（或声明式样式类 `style.assignClass`）完成，天然支持 `Ctrl/Cmd + Z` 撤销与重做。

### 1. 节点样式调整（Node & 角标）

#### 基础卡片与子图元属性

| 样式键（`props`）         | 类型                            | 作用说明                                                                                                                                                                                   |
| :------------------------ | :------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fill`                    | `string`                        | 节点主卡片背景填充色                                                                                                                                                                       |
| `stroke`                  | `string`                        | 节点主卡片边框色                                                                                                                                                                           |
| `strokeWidth`             | `number`                        | 节点主卡片边框线宽                                                                                                                                                                         |
| `textColor`               | `string`                        | 节点主标题（`title`）文字颜色                                                                                                                                                              |
| `fontSize` / `fontWeight` | `number`                        | 节点主标题字号（`8 ~ 36`）与字重（`100 ~ 900`）                                                                                                                                            |
| `textAlign`               | `'left' \| 'center' \| 'right'` | 节点主标题文字对齐方式                                                                                                                                                                     |
| `iconTint`                | `string`                        | 节点矢量图标着色                                                                                                                                                                           |
| `primitive.<id>.<prop>`   | `any`                           | 精准覆写模板内指定图元属性（如 `primitive.bg.radius`、`primitive.subtitle.fontSize`、`primitive.subtitle.align`、`primitive.alarm.size`、`primitive.alarm.fill`、`primitive.alarm.image`） |

```ts
// 修改节点卡片配色、圆角与角标大小
engine.execute('style.setOverride', {
  ids: ['sw-core-01'],
  props: {
    fill: { literal: '#172554' },
    stroke: { literal: '#38bdf8' },
    strokeWidth: { literal: 2.4 },
    textColor: { literal: '#f8fafc' },
    iconTint: { literal: '#7dd3fc' },
    'primitive.bg.radius': { literal: 12 },
    'primitive.alarm.size': { literal: 'lg' },
  },
  merge: true,
});
```

#### 节点尺寸与聚合展示

- **自定义宽高**：通过 `node.attrs.size = { width: 200, height: 76 }`（或在画布中拖拽 8 方向缩放手柄）调整节点尺寸。
- **聚合数量展示**：当节点带有 `attrs.aggregatedCount > 1`（或 `attrs.aggregatedNodeIds.length > 1`）时，自动渲染叠层底卡效果并在右上角显示 `×N` 聚合数量徽章。

#### 节点角标（Badge）多尺寸与图片渲染

节点模板的 `kind: 'badge'` 图元支持多档尺寸、图片渲染与位置微调：

- **尺寸档位（`BadgeSize`）**：支持 `'xs' | 'sm' | 'md' | 'lg' | 'xl'`（对应半径 `6 / 7.5 / 9 / 12 / 15` 世界单位，默认 `'md'`）或自定义数值半径（自动约束在 `4 ~ 32`）。
- **图片渲染（`image`）**：支持静态资源路径、图片地址、SVG Data URI 或位图，自动圆形裁剪并按 `cover` 比例绘制，内置 LRU 图片缓存（上限 256 项）；图片加载中或失败时自动回退显示 `text`。
- **内置 `device-card` 快捷属性**：使用 `@nova-cbb/topo-preset-itnet` 时，可直接在节点 `attrs` 上配置：
  - 右上角告警角标：`alarmCount`、`alarmBadgeSize`、`alarmBadgeImage`
  - 左上角标签角标：`badgeImage`、`badgeText`、`badgeSize`、`badgeFill`

```ts
// 在节点 attrs 中配置大号图片角标与告警数字角标
const node = {
  id: 'gw-edge-01',
  type: 'device-card',
  label: '边缘安全网关',
  groupId: null,
  attrs: {
    status: 'up',
    alarmCount: 3,
    alarmBadgeSize: 'lg',
    badgeImage: '/icons/shield.svg',
    badgeSize: 'xl',
    badgeFill: '#0284c7',
  },
};
```

### 2. 分组样式调整（Group）

分组容器同时支持**展开态虚线框**与**折叠态聚合卡片**的自定义样式覆写：

| 样式键（`props`） | 类型     | 作用说明                                           |
| :---------------- | :------- | :------------------------------------------------- |
| `fill`            | `string` | 分组背景填充色（展开态建议使用半透明 `rgba(...)`） |
| `stroke`          | `string` | 分组边框色（展开态虚线框与折叠态卡片边框同步生效） |
| `strokeWidth`     | `number` | 分组边框线宽（默认展开态 `1.4`、折叠态 `2.0`）     |

```ts
// 自定义分组容器颜色与边框粗细
engine.execute('style.setOverride', {
  ids: ['grp-ha-fw'],
  props: {
    fill: { literal: 'rgba(168, 85, 247, 0.14)' },
    stroke: { literal: '#a855f7' },
    strokeWidth: { literal: 2.2 },
  },
  merge: true,
});
```

### 3. 连线样式调整（Edge）

连线支持单条/批量样式覆写、线型路由切换、全局线宽缩放以及高扇出焦点隔离：

| 样式键（`props`）             | 类型                                        | 作用说明                              |
| :---------------------------- | :------------------------------------------ | :------------------------------------ |
| `edgeColor`                   | `string`                                    | 连线与箭头颜色                        |
| `edgeWidth`                   | `number`                                    | 连线基础线宽（默认 `1.2`）            |
| `edgeDash`                    | `string`                                    | 虚线样式（如 `'8,4'`、`''` 表示实线） |
| `arrowSource` / `arrowTarget` | `'none' \| 'triangle' \| 'vee' \| 'circle'` | 起止端箭头样式                        |

```ts
// 批量修改主干连线的颜色、线宽、虚线与箭头
engine.execute('style.setOverride', {
  ids: ['e-wan-fw1', 'e-fw1-sw1'],
  props: {
    edgeColor: { literal: '#f43f5e' },
    edgeWidth: { literal: 2.8 },
    edgeDash: { literal: '8,4' },
    arrowTarget: { literal: 'vee' },
  },
  merge: true,
});
```

- **全局线宽比例（`edgeWidthScale`）**：通过 `<TopoView :edge-width-scale="0.8" />`（默认 `1`，推荐范围 `0.4 ~ 3.0`）可按比例实时缩放全图连线与箭头粗细，在密集连线场景下快速减重，无需逐条修改文档数据。
- **焦点隔离模式（`focusMode`）**：开启 `<TopoView :focus-mode="true" />` 后，鼠标悬停或选中任意节点/连线时自动高亮其 1 跳关联链路并压暗其余元素，大幅提升高扇出中心节点的阅读清晰度。
- **线型路由切换**：通过 `engine.execute('edge.setRoute', { edgeId, route })` 可切换 `auto-curve`（平行边自动展开）、`straight`、`orthogonal`（90° 正交）与 `manual-bends`（多拐点）。

### 4. 批量重置自定义样式

将指定元素的覆写置为 `null` 即可恢复主题与模板默认样式：

```ts
engine.transaction('style:clear', (apply) => {
  apply({ op: 'style.override.set', id: 'srv-db-01', value: null });
  apply({ op: 'style.assign', id: 'srv-db-01', classes: [] });
});
```

## 8 层样式优先级顺序

从低到高依次合并（按属性粒度覆盖，互不抹除其他属性）：

1. 节点 / 边模板默认样式（`templateDefaults`）
2. 主题基础 Token
3. 祖先分组继承的样式类（`classAssignments`）
4. 元素自身绑定的样式类
5. 数据驱动编码规则（`encodings`，按 `priority` 升序）
6. 单元素手工覆盖（`styles.overrides[id]`）
7. 交互状态修饰（`hover` / `selected` / `dimmed` / `highlighted`）
8. 自动对比度保护（`auto-contrast`）
