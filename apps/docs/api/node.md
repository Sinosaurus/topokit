# 节点（Node）、连接桩与角标 API

对标 AntV X6 的 **Node · Port · Badge · Node Tools** API，完整列出 Kaiyang 节点数据模型、尺寸与排版自定义、多尺寸/图片角标、端口锚点与节点变更命令。

## 节点数据模型（`NodeRecord`）

节点记录存放在 `doc.graph.nodes` 数组中，几何坐标存放在对应视图的 `doc.views[viewKey].positions[nodeId]`：

| 字段       | 类型                | 必选 | 说明                                                                                                |
| :--------- | :------------------ | :--: | :-------------------------------------------------------------------------------------------------- |
| `id`       | `ElementId`         |  ✓   | 节点唯一 ID（节点/边/分组共享 ID 空间，格式 `^[A-Za-z0-9][A-Za-z0-9._:\-]{0,127}$`）                |
| `type`     | `string`            |  ✓   | 节点模板类型名（如 `'device-card'`）；未注册时自动回退到内置 `fallback` 模板并上报 `integrity` 事件 |
| `label`    | `string`            |  -   | 节点主标题文本                                                                                      |
| `attrs`    | `Attrs`             |  ✓   | JSON 兼容业务与外观扩展属性字典（如 `status`、`size`、`style`、`badges` 等）                        |
| `groupId`  | `ElementId \| null` |  ✓   | 所属父分组 ID；`null` 表示位于顶层根画布                                                            |
| `ports`    | `PortRecord[]`      |  -   | 节点挂载的连接桩列表，画布自动渲染端口圆点并供连线绑定 `sourcePort` / `targetPort`                  |
| `rotation` | `number`            |  -   | 节点顺时针旋转角度（度，范围归一至 `[0, 360)`），同步作用于渲染、命中、端口与连线裁切               |
| `zIndex`   | `number`            |  -   | 显式叠放层级（数值越大越靠前，可通过 `element.setZOrder` 命令维护）                                 |

## 节点尺寸、圆角与文字排版自定义

在不编写新模板的前提下，可通过 `node.attrs` 与 `styles.overrides` 直接覆盖单个节点的几何尺寸与文字排版（参见 [节点样式自定义示例](/examples/node-style-custom)）：

| 配置位置                                            | 类型                                | 说明                                                                               |
| :-------------------------------------------------- | :---------------------------------- | :--------------------------------------------------------------------------------- |
| `node.attrs.size`                                   | `{ width: number; height: number }` | 覆盖该节点的卡片宽高（世界单位 `wu`）；拖拽节点 8 方向缩放手柄时也会自动写回此字段 |
| `styles.overrides[id].fill`                         | `StyleValue`                        | 节点卡片填充背景色                                                                 |
| `styles.overrides[id].stroke`                       | `StyleValue`                        | 节点边框描边色                                                                     |
| `styles.overrides[id].strokeWidth`                  | `StyleValue`                        | 节点边框宽度                                                                       |
| `styles.overrides[id].textColor`                    | `StyleValue`                        | 节点文字主色调                                                                     |
| `styles.overrides[id]['primitive.<id>.radius']`     | `StyleValue`                        | 指定矩形图元圆角半径（如 `primitive.bg.radius`）                                   |
| `styles.overrides[id]['primitive.<id>.fontSize']`   | `StyleValue`                        | 指定文本图元字号（px）                                                             |
| `styles.overrides[id]['primitive.<id>.fontWeight']` | `StyleValue`                        | 指定文本图元字重（如 `400` / `600` / `700`）                                       |
| `styles.overrides[id]['primitive.<id>.textAlign']`  | `StyleValue`                        | 指定文本图元水平对齐（`'left' \| 'center' \| 'right'`）                            |

```ts
engine.transaction('customize-node-card', (apply) => {
  apply({
    op: 'node.update',
    id: 'srv-01',
    patch: { attrs: { ...oldAttrs, size: { width: 220, height: 84 } } },
  });
  apply({
    op: 'style.override.set',
    id: 'srv-01',
    value: {
      fill: { literal: '#1e293b' },
      stroke: { literal: '#38bdf8' },
      'primitive.bg.radius': { literal: 14 },
      'primitive.title.fontSize': { literal: 15 },
      'primitive.title.fontWeight': { literal: 700 },
      'primitive.title.textAlign': { literal: 'center' },
    },
  });
});
```

## 节点角标与聚合徽章（Badge）

模板中声明 `kind: 'badge'` 图元即可为节点四角挂载圆点、计数、聚合徽章或 SVG/图片角标（参见 [节点角标与徽章示例](/examples/node-badges)）：

| 字段        | 类型                                                           | 必选 | 说明                                                                                                  |
| :---------- | :------------------------------------------------------------- | :--: | :---------------------------------------------------------------------------------------------------- |
| `id`        | `string`                                                       |  ✓   | 角标图元唯一 ID，点击角标时会作为 `badgeId` 透传                                                      |
| `anchor`    | `'top-left' \| 'top-right' \| 'bottom-left' \| 'bottom-right'` |  ✓   | 锚定在节点的四个角                                                                                    |
| `size`      | `Binding<'xs' \| 'sm' \| 'md' \| 'lg' \| 'xl' \| number>`      |  -   | 预设尺寸档（对应半径 `6 / 8 / 10 / 13 / 16 wu`）或直接传入数值半径                                    |
| `text`      | `Binding<string>`                                              |  -   | 角标文字（如 `'3'`、`'×6'`、`'NEW'`），在 `pill` / `rounded` / `square` 形态下支持与 `image` 并排展示 |
| `image`     | `Binding<string>`                                              |  -   | 图片角标资源（支持 PNG/JPG/WebP URL、Data URI、内联 `<svg>` 源码或 `.svg` 路径）                      |
| `imageFit`  | `Binding<'cover' \| 'contain'>`                                |  -   | 图片填充方式：`'cover'`（默认裁切填满）或 `'contain'`（完整居中）                                     |
| `imageTint` | `Binding<string>`                                              |  -   | SVG 图片动态着色颜色（对内联 SVG 与 SVG Data URI 自动重着色）                                         |
| `fill`      | `Binding<string>`                                              |  ✓   | 角标背景填充色                                                                                        |
| `textColor` | `Binding<string>`                                              |  -   | 角标文字颜色                                                                                          |
| `visible`   | `Binding<boolean>`                                             |  -   | 条件显隐绑定                                                                                          |
| `offset`    | `{ x: number; y: number }`                                     |  -   | 相对角点锚点的微调偏移量                                                                              |

### 聚合徽章支持图片（节点与折叠分组）

节点设置 `attrs.aggregatedCount > 1`（或 `attrs.aggregatedNodeIds`）以及折叠分组展示聚合计数徽章时，支持通过 `attrs.aggregatedBadgeImage` 或 `attrs.aggregatedBadge` 配置图片（支持 PNG/WebP URL、Data URI、内联 `<svg>` 源码，支持纯图或图文并排）：

```ts
// 方式一：快捷图片字段（自动图文并排：左侧缩略图 + 右侧 ×6）
node.attrs = {
  aggregatedCount: 6,
  aggregatedBadgeImage: '/icons/cluster.png',
};

// 方式二：完整 AggregatedBadgeConfig（支持内联 SVG 着色、imageFit 与纯图显示）
node.attrs = {
  aggregatedCount: 12,
  aggregatedBadge: {
    image: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#fff"/></svg>',
    imageFit: 'contain',
    imageTint: '#38bdf8',
    text: '×12', // 传入 '' 时仅展示纯图片圆形/圆角徽章
    shape: 'pill', // 'circle' | 'rounded' | 'pill' | 'square'
    fill: '#0f172a',
    size: 20,
  },
};
```

### 区分节点本体与角标点击事件

`<TopoView>` 提供 `@node-click` 与 `@badge-click` 两个独立事件，无需手动判断坐标：

```vue
<TopoView
  :document="doc"
  @node-click="
    ({ nodeId, part, badgeId }) => {
      if (part === 'badge') console.log('点击了角标:', nodeId, badgeId);
      else console.log('点击了节点本体:', nodeId);
    }
  "
  @badge-click="({ nodeId, badgeId }) => openAlertDrawer(nodeId, badgeId)"
/>
```

### 语义状态角标与内置状态图标集（`childrenCount` / `markCount` / `statusIcons` / `statusColors`）

节点或分组的 `attrs` 可直接声明语义化数量与状态字段，引擎会自动合成为标准角标并与自定义 `attrs.badges` 合并排布（支持通过 `@kaiyangjs/scene` 导出的 `BUILTIN_STATUS_ICON_SET` 与 `synthesizeSemanticBadges` 复用）：

| `attrs` 字段    | 类型       | 默认位置与样式说明                                                                                    |
| :-------------- | :--------- | :---------------------------------------------------------------------------------------------------- |
| `childrenCount` | `number`   | 右下角蓝色数字徽章（大于 99 自动显示 `99+`）                                                          |
| `markCount`     | `number`   | 左上角琥珀色标记数徽章（大于 99 自动显示 `99+`）                                                      |
| `statusIcons`   | `string[]` | 右上角状态图标序列，内置 `online` / `offline` / `warning` / `error` / `locked` / `maintenance` 等预设 |
| `statusColors`  | `string[]` | 按索引覆写对应 `statusIcons[i]` 的徽章背景色                                                          |

```ts
node.attrs = {
  childrenCount: 12,
  markCount: 108,
  statusIcons: ['online', 'warning', 'locked'],
  statusColors: ['#22c55e', '#f59e0b'],
};
```

## 连接桩（`PortRecord`）

在 `node.ports` 中定义端口，连线通过 `sourcePort` / `targetPort` 精确连接到指定端口（参见 [端口锚点示例](/examples/ports-and-reconnect)）：

| 字段     | 类型                                               | 必选 | 说明                                                |
| :------- | :------------------------------------------------- | :--: | :-------------------------------------------------- |
| `id`     | `string`                                           |  ✓   | 节点内唯一端口标识（如 `'eth0'`、`'in-1'`）         |
| `side`   | `'top' \| 'right' \| 'bottom' \| 'left' \| 'auto'` |  ✓   | 端口所在的节点边框方向                              |
| `offset` | `number`                                           |  -   | 沿该边的位置比例 `[0, 1]`，缺省按同侧端口数均匀分布 |
| `label`  | `string`                                           |  -   | 端口显示标签                                        |
| `attrs`  | `Attrs`                                            |  -   | 端口扩展业务属性（如速率、VLAN）                    |

## 节点模板定义（`NodeTemplateDefinition`）

通过 `DomainPackDefinition` 或插件 `ctx.registerNodeTemplate(tpl)` 注册自定义节点模板：

| 字段         | 类型                                                                          | 必选 | 说明                                                                              |
| :----------- | :---------------------------------------------------------------------------- | :--: | :-------------------------------------------------------------------------------- |
| `type`       | `string`                                                                      |  ✓   | 模板类型名，对应 `NodeRecord.type`                                                |
| `size`       | `{ width: MetricRef \| number; height: MetricRef \| number }`                 |  ✓   | 默认卡片尺寸                                                                      |
| `shape`      | `'rect' \| 'round-rect' \| 'circle' \| 'diamond' \| 'hexagon'`                |  ✓   | 用于精确拾取和贴边锚点裁剪的几何轮廓                                              |
| `primitives` | `PrimitiveSpec[]`                                                             |  ✓   | 图元列表（`rect` / `icon` / `text` / `badge` / `bar` / `custom`，预算上限 12 个） |
| `autoSize`   | `{ textPrimitive: string; minWidth: number; maxWidth: number }`               |  -   | 根据文本图元确定性估算自适应宽度                                                  |
| `states`     | `Record<'hover' \| 'selected' \| 'highlighted' \| 'dimmed', StateModifier[]>` |  -   | 交互状态叠加修饰器                                                                |

## 节点 SVG 图标与动态着色

节点图标图元（`kind: 'icon'`）与角标图元（`kind: 'badge'` 的 `image` 字段）均原生支持 **SVG 格式**，并支持运行时动态修改 SVG 颜色：

- **支持的 SVG 来源**：
  1. 内联 SVG 源码：`'<svg viewBox="0 0 24 24">...</svg>'`
  2. SVG Data URI：`'data:image/svg+xml;utf8,...'` 或 `'data:image/svg+xml;base64,...'`
  3. 外部或本地 `.svg` 资源路径：`'/icons/router.svg'`、`'/assets/switch.svg'`
- **动态修改颜色方式**（优先级从高到低）：
  1. 节点业务属性：`node.attrs.iconColor` 或 `node.attrs.iconTint`
  2. 样式覆写：`styles.overrides[id].iconTint`
  3. 模板图元绑定：`primitive.tint`
- **着色机制**：内联 SVG 与 Data URI 在内存中直接改写非 `none` / `transparent` / `url(...)` 的 `fill`、`stroke` 与根 `color`（使 `currentColor` 自动生效），无损矢量缩放；外部 `.svg` 路径通过离屏 Canvas `source-in` 着色缓存渲染（受 CORS 限制时自动回退原图）。

```ts
// 1. 直接在节点 attrs 中传入 SVG 图标并动态着色
const svgNode = {
  id: 'gw-01',
  type: 'device-card',
  label: '边缘网关',
  groupId: null,
  attrs: {
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M8 12h8M12 8v8"/></svg>',
    iconColor: '#38bdf8', // 动态着色为天蓝色；运行时更新即可实时变色
  },
};

// 2. 运行时通过事务动态切换节点 SVG 颜色（如故障告警变红）
engine.transaction('tint-svg-icon', (apply) => {
  apply({
    op: 'node.update',
    id: 'gw-01',
    patch: { attrs: { ...svgNode.attrs, iconColor: '#ef4444' } },
  });
});
```

`@kaiyangjs/vue` 同时导出 3 个纯工具函数，便于在自定义渲染或业务预览中复用：

```ts
import { isSvgIconSource, recolorSvgMarkup, buildTintedSvgDataUri } from '@kaiyangjs/vue';

isSvgIconSource('<svg viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>'); // true
const coloredSvg = recolorSvgMarkup('<svg viewBox="0 0 24 24"><path fill="#000" d="M2 2h20"/></svg>', '#10b981');
const dataUri = buildTintedSvgDataUri(coloredSvg, '#f59e0b');
```

## 节点动效（`NodeAnimationConfig`）

支持 5 种独立节点动效，既可通过 `<TopoView :node-animations="..." />` 运行时绑定，也可声明式写入 `node.attrs.animation`（参见 [动画使用示例](/examples/animation-basics)）：

| 动效值 (`effect`) | 视觉表现                     | 典型场景                     |
| :---------------- | :--------------------------- | :--------------------------- |
| `'pulse'`         | 节点外围脉冲光晕平滑闪烁     | 默认流转高亮、在线状态       |
| `'ripple'`        | 双层同心水波纹向外扩散淡出   | 告警扩散、雷达信号、热点设备 |
| `'breathe'`       | 节点本体柔和缩放呼吸 + 边光  | 负载波动、待机/运行中节点    |
| `'shake'`         | 轻微高频水平抖动 + 告警描边  | 异常故障、阻断错误提醒       |
| `'rotate-ring'`   | 环绕节点外框的旋转流光扫描环 | AI 推理中、同步/加载任务     |

```vue
<TopoView
  :document="doc"
  :node-animations="{
    'srv-01': { effect: 'ripple', color: '#f59e0b', speed: 1.2, intensity: 1.1 },
    'srv-02': { effect: 'shake', color: '#f43f5e' },
    'srv-03': { effect: 'rotate-ring', color: '#38bdf8' },
  }"
/>
```

## 节点相关命令速查

| 命令                  | Payload                                                                                            | 说明                                             |
| :-------------------- | :------------------------------------------------------------------------------------------------- | :----------------------------------------------- |
| `'graph.applyPatch'`  | `{ upsertNodes?, removeNodes?, attrsMerge, cascade }`                                              | 批量增删改节点                                   |
| `'node.move'`         | `{ view?, ids, delta: { x, y }, snap? }`                                                           | 按相对位移批量平移节点                           |
| `'node.setPosition'`  | `{ view?, positions: Array<{ id, value: [x, y] }> }`                                               | 批量设置节点绝对世界坐标                         |
| `'node.pin'`          | `{ view?, ids, pin: { kind: 'hard' \| 'soft', strength?, source } \| null }`                       | 硬钉/软钉锚定或解除锁定                          |
| `'node.align'`        | `{ view?, ids, type: 'left' \| 'right' \| 'top' \| 'bottom' \| 'center-x' \| 'center-y', sizes? }` | 批量对齐节点（支持撤销）                         |
| `'node.distribute'`   | `{ view?, ids, axis: 'horizontal' \| 'vertical', gap?, sizes? }`                                   | 水平/垂直等距分布（可选固定间距 `gap`）          |
| `'node.rotate'`       | `{ ids, rotation: number, relative?: boolean }`                                                    | 绝对/相对旋转节点（归一至 `[0, 360)`）           |
| `'node.setPorts'`     | `{ nodeId, ports: readonly PortRecord[] }`                                                         | 编辑端口数量与方位，同事务自动清理失效边端口引用 |
| `'element.setZOrder'` | `{ ids, action: 'front' \| 'back' \| 'forward' \| 'backward' }`                                    | 置顶、置底、上移一层、下移一层                   |
