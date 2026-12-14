# 样式、数据编码与主题

TopoKit 采用 **声明式 8 层样式合并引擎**，将“主题色板”、“数据驱动编码（Encoding）”和“单元素手工覆盖（Override）”清晰分离。你不需要在业务代码里写大量 `if/else` 去改颜色，只需要声明数据字段到样式 Token 的映射，切换深浅主题时颜色会自动适配。

## 内置主题与切换

引擎内置两套开箱即用的主题：

- `'ops-dark'`（默认）：运维暗色主题，深海蓝底色配合高对比度告警色，适合监控大屏与夜间值守。
- `'light'`：明亮办公主题，适合白底报表、文档截图与打印导出。

切换方式有两种：

```vue
<!-- 方式 1：通过 Prop 响应式切换 -->
<TopoView :document="doc" :theme="isDark ? 'ops-dark' : 'light'" />
```

```ts
// 方式 2：通过引擎实例动态注册并应用自定义主题
engine.theme.register({
  id: 'brand-ocean',
  name: 'Brand Ocean',
  extends: 'ops-dark',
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

用户可以通过事务命令单独修改某个节点、分组或连线的颜色：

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
