# 04. 样式优先级、主题、数据编码、呈现镜头与 SVG 着色（TopoKit 3.0.0）

## 六层样式优先级（由低到高）

`L1 主题` -> `L2 模板` -> `L3 数据编码` -> `L4 样式类` -> `L5 单元素覆盖` -> `L6 交互状态与呈现镜头`

## 样式值（`StyleValue`）与属性表（`StyleProps`）

在 `StyleProps` 中切勿直接传入裸 CSS 字符串，必须使用 `{ token }` 或 `{ literal, adaptive? }` 包装：

```ts
export type StyleValue =
  | { token: TokenName }
  | {
      literal: string | number | boolean;
      adaptive?: { light?: string | number | boolean; dark?: string | number | boolean };
    };
```

### 支持的标准 `StyleProps` 键

- **通用**：`fill`、`stroke`、`strokeWidth`、`strokeDash`（如 `'6 4'`）、`opacity`（`0..1`）、`textColor`
- **节点专属**：`iconTint`、`primitive.<id>.<prop>`（如 `primitive.bg.radius`、`primitive.title.fontSize`、`primitive.title.fontWeight`、`primitive.title.textAlign`、`primitive.alarm.fill`）
- **连线专属**：`edgeColor`、`edgeWidth`、`edgeDash`、`arrowSource`、`arrowTarget`（`'none' | 'triangle' | 'vee' | 'circle'`）

### 常用样式命令

```ts
// L5 单元素覆盖
engine.execute('style.setOverride', {
  ids: ['srv-db-01'],
  props: {
    fill: { literal: '#1e1b4b', adaptive: { light: '#eef2ff', dark: '#1e1b4b' } },
    stroke: { token: 'color.level.warning' },
    strokeWidth: { literal: 2.5 },
    'primitive.bg.radius': { literal: 14 },
  },
  merge: true, // true 增量合并；false 全量替换该元素的覆盖项
});

// L4 样式类分配
engine.execute('style.assignClass', {
  ids: ['sw-core-01'],
  classId: 'critical-tier',
  mode: 'add', // 'add' | 'remove' | 'replace'
});
```

## L3 数据驱动编码（`doc.styles.encodings`）

内置 4 种编码器：

- `'constant'`：`{ value: StyleValue }`
- `'categorical'`：`{ path, mapping, fallback? }`（如 `attrs.status` 映射告警色）
- `'threshold'`：`{ path, thresholds: number[], values: StyleValue[] }`（如 CPU 阈值 `70 / 90`）
- `'sequential'`：`{ path, domain: [min, max], tokens: TokenName[], clamp }`

## 自定义主题（`ThemeDefinition`）与常用语义 Paint Tokens

内置 `'dark'`（深色大屏）与 `'light'`（浅色办公）两套主题，支持通过 `engine.theme.register(...)` 继承并扩展：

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
engine.theme.apply('brand-ocean');

// 切换明暗主题时开启自动对比度保护
engine.execute('theme.set', { themeId: 'light', overridePolicy: 'auto-contrast' });
```

### 常用语义 Paint Tokens

- **画布与网格**：`color.canvas.bg`、`color.grid.minor`、`color.grid.major`、`color.snapline`
- **节点与进度条**：`color.node.surface`、`color.node.border`、`color.node.icon`、`color.node.track`、`color.bar.track`、`color.bar.normal`、`color.bar.warning`、`color.bar.critical`
- **连线**：`color.edge.default`、`color.edge.muted`、`color.edge.arrow`、`color.edge.label.bg`
- **分组与分区**：`color.group.bg`、`color.group.border`、`color.group.header`、`color.group.dropTarget.stroke`、`color.group.dropTarget.fill`、`color.zone.bg`、`color.zone.border`、`color.zone.dropTarget.stroke`、`color.zone.dropTarget.fill`
- **告警等级**：`color.level.critical`、`color.level.major`、`color.level.warning`、`color.level.normal`、`color.level.unknown`
- **交互状态**：`color.state.hover`、`color.state.selected`、`color.state.highlight`、`opacity.state.dimmed`、`color.accent`

## 呈现镜头（`VisualLensSpec`）

纯 JSON 运行时叠加层，按 `priority` 正交合成，不污染文档数据。可通过 `<TopoView :lenses="..." />` 或 `engine.lenses.set(spec)` 使用：

```ts
const handle = engine.lenses.set({
  id: 'high-cpu-lens',
  name: '高 CPU 告警视图',
  priority: 10,
  unmatchedPolicy: 'dim',
  nodeRules: [
    {
      when: { op: 'gte', path: 'attrs.cpu', value: 85 },
      state: 'highlight',
      style: { stroke: { token: 'color.level.critical' }, strokeWidth: { literal: 2.5 } },
      badges: [
        {
          id: 'hot',
          anchor: 'top-right',
          text: 'HOT',
          image: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#fff"/></svg>',
          imageFit: 'contain',
          fill: { token: 'color.level.critical' },
        },
      ],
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

// 按需持久化到当前视图或从视图恢复
engine.lenses.saveToView();
engine.lenses.restoreFromView();
handle.dispose();
```

## SVG 图标与角标着色工具函数（`@nova-cbb/topo-vue`）

```ts
import {
  isSvgIconSource,
  recolorSvgMarkup,
  buildTintedSvgDataUri,
  resolveBadgeImageSource,
  extractAggregatedBadgeConfig,
} from '@nova-cbb/topo-vue';
```

- 内联 `<svg>` 与 `data:image/svg+xml` 在内存中直接改写颜色（自动保留 `none`/`transparent`/`url(...)` 与 `currentColor`），无损矢量缩放。
- 外部 `.svg` 路径通过离屏 Canvas `source-in` 缓存着色（受 CORS 限制时自动回退原图）。
