# 样式、主题与数据编码 API

对标 AntV X6 的 **Attr · Highlighting · Theme** 配置体系，说明 Kaiyang 的分层样式优先级（L1 主题 → L2 模板 → L3 数据编码 → L4 样式类 → L5 单元素覆盖 → L6 交互状态与呈现镜头）。

## 样式值（`StyleValue`）与属性表（`StyleProps`）

Kaiyang 样式值支持 **语义 Token 引用**（换肤自动适配）或 **字面量（可带明暗变体）**：

```ts
export type StyleValue =
  | { token: TokenName }
  | {
      literal: string | number | boolean;
      adaptive?: { light?: string | number | boolean; dark?: string | number | boolean };
    };
```

### 支持的标准样式属性（`StyleProperty`）

| 属性键                                 | 适用对象                | 说明                                                                                                                 |
| :------------------------------------- | :---------------------- | :------------------------------------------------------------------------------------------------------------------- |
| `fill`                                 | 节点 / 分组 / 分区      | 主体背景填充色                                                                                                       |
| `stroke`                               | 节点 / 边 / 分组 / 分区 | 边框或连线描边色                                                                                                     |
| `strokeWidth`                          | 节点 / 边 / 分组        | 边框或连线宽度（`wu`）                                                                                               |
| `strokeDash`                           | 节点 / 边 / 分组        | 虚线模式字符串（如 `'6 4'`）                                                                                         |
| `opacity`                              | 节点 / 边 / 分组        | 整体透明度 `[0, 1]`                                                                                                  |
| `textColor`                            | 节点 / 边 / 分组        | 标题与标签文字颜色                                                                                                   |
| `iconTint`                             | 节点                    | 矢量图标着色                                                                                                         |
| `edgeColor` / `edgeWidth` / `edgeDash` | 边                      | 边专用颜色、线宽与虚线样式                                                                                           |
| `arrowSource` / `arrowTarget`          | 边                      | 起止端箭头形态（`'none' \| 'triangle' \| 'vee' \| 'circle'`）                                                        |
| `primitive.<id>.<prop>`                | 节点模板图元            | 精确覆盖节点模板内指定 ID 图元的属性（如 `primitive.bg.radius`、`primitive.title.fontSize`、`primitive.alarm.fill`） |

## 样式命令（`style.*`）

### `style.setOverride`（L5 元素级手工覆盖）

```ts
engine.execute('style.setOverride', {
  ids: ['srv-db-01', 'srv-db-02'],
  props: {
    fill: { literal: '#1e1b4b', adaptive: { light: '#eef2ff', dark: '#1e1b4b' } },
    stroke: { token: 'color.level.warning' },
    strokeWidth: { literal: 2 },
  },
  merge: true, // true 增量合并；false 全量替换该元素的覆盖项
});
```

### `style.assignClass`（L4 声明式样式类）

在 `doc.styles.classes` 定义可复用样式类（支持 `inherit: true` 让分组样式向下继承），再动态分配给元素：

```ts
engine.execute('style.assignClass', {
  ids: ['sw-core-01'],
  classId: 'critical-tier',
  mode: 'add', // 'add' | 'remove' | 'replace'
});
```

## 数据驱动编码（L3 `EncodingRule`）

通过 `doc.styles.encodings` 将业务属性自动映射为视觉通道，支持 4 种编码器：

| 编码器 `kind`   | 关键参数                                                   | 典型用途                                               |
| :-------------- | :--------------------------------------------------------- | :----------------------------------------------------- |
| `'constant'`    | `{ value: StyleValue }`                                    | 对命中 `when` 条件的子集统一赋常量样式                 |
| `'categorical'` | `{ path, mapping, fallback? }`                             | 离散分类映射（如 `attrs.status` → 告警等级色）         |
| `'threshold'`   | `{ path, thresholds: number[], values: StyleValue[] }`     | 连续数值分段映射（如 CPU 利用率 `0-70 / 70-90 / 90+`） |
| `'sequential'`  | `{ path, domain: [min, max], tokens: TokenName[], clamp }` | 连续色带插值映射                                       |

## 主题系统（`ThemeDefinition` & `engine.theme`）

内置两套开箱即用主题：`'dark'`（深色运维大屏）与 `'light'`（浅色办公视图）。你可以通过 `engine.theme.register(...)` 动态注册品牌自定义主题（支持 `extends` 继承内置主题并只覆盖少量 Token）：

```ts
engine.theme.register({
  id: 'brand-ocean',
  name: '深海蓝主题',
  extends: 'dark',
  colorScheme: 'dark',
  primitives: { oceanBg: '#071426', oceanAccent: '#38bdf8' },
  semantic: {
    'color.canvas.bg': { ref: 'oceanBg' },
    'color.accent': { ref: 'oceanAccent' },
    'color.node.surface': '#0f2544',
    'color.node.border': '#1e4b85',
  },
});

// 立即应用新主题
engine.theme.apply('brand-ocean');
```

### 换肤对比度保护（`ThemeReference.overridePolicy`）

通过 `engine.execute('theme.set', { themeId: 'light', overridePolicy: 'auto-contrast' })` 开启自动对比度保护：当用户从暗色切到亮色主题时，引擎会对过暗或过亮的字面量颜色自动校正，防止文字或线条融入背景。

### 常用语义 Paint Token 速查

| 分类             | 常用 Token                                                                                                                                                                                                                       |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **画布与网格**   | `color.canvas.bg`、`color.grid.minor`、`color.grid.major`、`color.snapline`                                                                                                                                                      |
| **节点与进度条** | `color.node.surface`、`color.node.border`、`color.node.icon`、`color.node.track`、`color.bar.track`、`color.bar.normal`、`color.bar.warning`、`color.bar.critical`                                                               |
| **连线**         | `color.edge.default`、`color.edge.muted`、`color.edge.arrow`、`color.edge.label.bg`                                                                                                                                              |
| **分组与分区**   | `color.group.bg`、`color.group.border`、`color.group.header`、`color.group.dropTarget.stroke`、`color.group.dropTarget.fill`、`color.zone.bg`、`color.zone.border`、`color.zone.dropTarget.stroke`、`color.zone.dropTarget.fill` |
| **告警语义等级** | `color.level.critical`、`color.level.major`、`color.level.warning`、`color.level.normal`、`color.level.unknown`                                                                                                                  |
| **交互状态**     | `color.state.hover`、`color.state.selected`、`color.state.highlight`、`opacity.state.dimmed`、`color.accent`                                                                                                                     |

## 呈现镜头（Visual Lenses）

呈现镜头是叠加在主题与样式表之上的**纯 JSON 运行时瞬态合成层**，用于无侵入地叠加临时业务视角（如「高负载告警视图」「核心链路高亮」「变更影响面」），支持多镜头按 `priority` 优先级叠加，并可按需持久化到视图配置 `ViewSettings.savedLenses`。

### 通过 `<TopoView>` 或 `engine.lenses` 使用

```ts
// 方式 1：通过 engine.lenses 命令式注册（返回 Disposable 自动清理）
const handle = engine.lenses.set({
  id: 'high-cpu-lens',
  name: '高 CPU 告警镜头',
  priority: 10,
  unmatchedPolicy: 'dim',
  nodeRules: [
    {
      when: { op: 'gte', path: 'attrs.cpu', value: 85 },
      state: 'highlight',
      style: { stroke: { token: 'color.level.critical' }, strokeWidth: { literal: 2.5 } },
      badges: [{ id: 'hot', anchor: 'top-right', text: 'HOT', fill: { token: 'color.level.critical' } }],
    },
  ],
  edgeRules: [
    {
      when: { op: 'eq', path: 'attrs.status', value: 'congested' },
      state: 'highlight',
      flowAnimation: { enabled: true, speed: 1.5, color: { token: 'color.level.warning' } },
    },
  ],
});

// 持久化到当前视图 / 从视图恢复
engine.lenses.saveToView();
engine.lenses.restoreFromView();
```

也可直接通过 `<TopoView :lenses="lensList" />` 受控绑定，或在插槽组件中使用 [`useTopoLenses()`](/api/topo-view#usetopolenses)。

## 声明式绑定转换算子（`BindingTransform`）与进度条阈值

在节点/边模板的 `Binding<T>` 中，无需编写 JS 回调即可使用内置纯 JSON 转换算子（支持服务端 SVG 导出与安全序列化）：

| 算子 `op`         | 参数                                                                              | 示例                                        |
| :---------------- | :-------------------------------------------------------------------------------- | :------------------------------------------ |
| `'dict-map'`      | `{ mapping: Record<string, AttrPrimitive>; default? }`                            | 将 `'up' / 'down'` 映射为中文状态标签或颜色 |
| `'range-map'`     | `{ breaks: number[]; values: AttrPrimitive[] }`                                   | 按数值区间分段映射文本或等级                |
| `'number-format'` | `{ unit?: 'percent' \| 'bps' \| 'bytes' \| 'ms' \| 'count'; decimals?; suffix? }` | 将 `1250000000` 格式化为 `'1.25 Gbps'`      |
| `'template'`      | `{ template: string }`                                                            | 字符串插值模板，如 `'CPU {{value}}%'`       |

此外，`bar` 进度条图元新增 `thresholds?: BarThresholdSpec`（`{ warning, critical, warningFill?, criticalFill? }`），可按数值自动切换正常/告警/严重进度条配色。
