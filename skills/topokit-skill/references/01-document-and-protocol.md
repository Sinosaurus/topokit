# 01. 文档协议（TopoDocument）、数据模型、模板与角标（protocolVersion 1.0.0 / Kaiyang 1.0.0-beta.0）

## 最小合法 `TopoDocument` 骨架

所有传入 `engine.load(doc)` 或 `<TopoView :document="doc" />` 的文档都必须通过语义校验 `validateDocumentSemantic`。以下为可直接复用的最小完整文档：

```ts
import type { TopoDocument } from '@kaiyangjs/core';

export const minimalDoc: TopoDocument = {
  protocolVersion: '1.0.0',
  id: 'doc-prod-01',
  meta: {
    title: '生产网络拓扑',
    createdAt: '2026-12-23T00:00:00Z',
    updatedAt: '2026-12-23T00:00:00Z',
    revision: 1,
  },
  graph: {
    attrsPolicy: 'collab',
    nodes: [
      {
        id: 'rt-wan-01',
        type: 'device-card',
        label: '核心路由器',
        groupId: null,
        ports: [{ id: 'p-out', side: 'right', offset: 0.5 }],
        attrs: { status: 'up', cpu: 42 },
      },
      {
        id: 'sw-core-01',
        type: 'device-card',
        label: '核心交换机',
        groupId: 'grp-core',
        ports: [{ id: 'p-in', side: 'left', offset: 0.5 }],
        attrs: { status: 'warning', cpu: 78 },
      },
    ],
    edges: [
      {
        id: 'e-rt-sw',
        type: 'physical-link',
        source: 'rt-wan-01',
        target: 'sw-core-01',
        sourcePort: 'p-out',
        targetPort: 'p-in',
        directed: true,
        label: '10GE',
        attrs: { bandwidth: '10Gbps', latencyMs: 1.2 },
      },
    ],
  },
  zoneDimensions: [],
  activeView: '__none__',
  groups: [
    {
      id: 'grp-core',
      parentId: null,
      label: '核心集群',
      type: 'default-group',
      attrs: {},
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
  ],
  views: {
    __none__: {
      viewKey: '__none__',
      positions: {
        'rt-wan-01': [120, 180],
        'sw-core-01': [420, 180],
      },
      pinned: {},
      layoutSpec: {
        root: { algorithm: 'preset' },
        incremental: {
          neighborhoodHops: 1,
          maxDisplacement: 120,
          stability: 0.8,
          fullRelayoutRatio: 0.3,
          compactOnRemove: false,
        },
      },
      layoutSeed: 42,
      settings: {
        crossZoneGroup: 'fragment',
        zoneDropPolicy: 'clamp',
        autoPinOnDrag: false,
        snapToGrid: false,
        gridSize: 20,
        maxParallelEdges: 4,
      },
    },
  },
  styles: { classes: [], encodings: [], classAssignments: {}, overrides: {} },
  theme: { themeId: 'light', densityId: 'comfortable', overridePolicy: 'keep' },
};
```

## 元素 ID 命名规则

节点、连线、分组共享同一个 `ElementId` 命名空间，合法格式为：
`^[A-Za-z0-9][A-Za-z0-9._:\-]{0,127}$`

## 节点（`NodeRecord`）与连接桩（`PortRecord`）

| 字段      | 类型                | 必选 | 说明                                                                                                                     |
| :-------- | :------------------ | :--: | :----------------------------------------------------------------------------------------------------------------------- |
| `id`      | `ElementId`         |  是  | 元素唯一 ID                                                                                                              |
| `type`    | `string`            |  是  | 节点模板类型名（未注册时自动回退到内置 `fallback` 模板）                                                                 |
| `label`   | `string`            |  否  | 节点主标题文本                                                                                                           |
| `attrs`   | `Attrs`             |  是  | JSON 兼容业务与外观扩展属性字典                                                                                          |
| `groupId` | `ElementId \| null` |  是  | 所属父分组 ID；`null` 表示位于根画布                                                                                     |
| `ports`   | `PortRecord[]`      |  否  | `{ id: string; side: 'top' \| 'right' \| 'bottom' \| 'left' \| 'auto'; offset?: number; label?: string; attrs?: Attrs }` |
| `zIndex`  | `number`            |  否  | 显式叠放层级（数值越大越靠前）                                                                                           |

### 渲染器内置识别的 `node.attrs` 特殊键

- `size`：`{ width: number; height: number }`，覆盖单节点卡片宽高（世界单位 `wu`）。
- `icon`：内置图标名、`.svg` 路径、`data:image/svg+xml`、内联 `<svg>...</svg>` 源码或普通图片 URL。
- `iconColor` / `iconTint`：动态修改 SVG 图标颜色（优先级：`attrs.iconColor`/`iconTint` > `styles.overrides[id].iconTint` > 模板 `primitive.tint`）。
- `badges`：`NodeBadgeSpec[]`，声明式四角/边框/外置角标列表。
- `aggregatedCount`：`number`（大于 1 时自动绘制叠层底卡与右上角聚合计数徽章）或 `aggregatedNodeIds`：`string[]`。
- `aggregatedBadgeImage`：`string`，聚合徽章图片的快捷配置（支持 PNG/WebP URL、Data URI 或内联 `<svg>`）。
- `aggregatedBadge`：`AggregatedBadgeConfig`，聚合徽章完整配置（节点与折叠分组的 `group.attrs` 均支持）。
- `animation`：`NodeAnimationConfig | NodeAnimationEffect | boolean`，文档声明式节点动效。
- `fixedLod` / `fixedSize`：锁定节点 LOD 细节层级或视觉尺寸。

## 角标（`NodeBadgeSpec`）与聚合徽章（`AggregatedBadgeConfig`）

支持 PNG/JPG/WebP URL、Data URI、内联 `<svg>` 源码、`.svg` 路径与内置图标。在 `'pill' | 'rounded' | 'square'` 形态下支持**左侧图片缩略图 + 右侧文字并排展示**。

```ts
export interface NodeBadgeSpec {
  id: string;
  anchor?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top' | 'bottom' | 'left' | 'right';
  placement?: 'inside' | 'border' | 'outside';
  direction?: 'row' | 'column';
  gap?: number;
  margin?: number;
  shape?: 'circle' | 'rounded' | 'pill' | 'square';
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number; // 对应半径 6 / 8 / 10 / 13 / 16 wu
  text?: string;
  image?: string; // PNG/JPG/WebP URL、Data URI、内联 <svg> 或 .svg 路径
  imageFit?: 'cover' | 'contain'; // 默认 'cover'（裁切填满）| 'contain'（完整居中）
  imageTint?: string; // SVG 图片动态着色
  icon?: string; // 内置或插件图标名
  fill?: string;
  textColor?: string;
  stroke?: string;
  strokeWidth?: number;
  borderRadius?: number;
  fontSize?: number;
  fontWeight?: number | string;
  fontFamily?: string;
  paddingX?: number;
  paddingY?: number;
  opacity?: number;
  offset?: { x: number; y: number };
}

export interface AggregatedBadgeConfig {
  image?: string;
  imageFit?: 'cover' | 'contain';
  imageTint?: string;
  text?: string; // 默认 `×${count}`；传入 '' 时仅展示纯图片徽章
  fill?: string;
  textColor?: string;
  stroke?: string;
  shape?: 'circle' | 'rounded' | 'pill' | 'square';
  size?: number; // 圆形直径或胶囊高度，默认 18
}
```

## 连线（`EdgeRecord`）与路由覆盖（`EdgeRouteOverride`）

| 字段                        | 类型        | 必选 | 说明                                                      |
| :-------------------------- | :---------- | :--: | :-------------------------------------------------------- |
| `id`                        | `ElementId` |  是  | 连线唯一 ID                                               |
| `type`                      | `string`    |  是  | 边模板类型名（如 `'physical-link'`、`'logical-link'`）    |
| `source` / `target`         | `ElementId` |  是  | 起终点节点 ID（必须是节点；分组跨界连线由投影层自动聚合） |
| `sourcePort` / `targetPort` | `string`    |  否  | 对应节点的连接桩 ID                                       |
| `directed`                  | `boolean`   |  是  | 是否有向边（控制默认终点箭头）                            |
| `label`                     | `string`    |  否  | 连线中点标签                                              |
| `attrs`                     | `Attrs`     |  是  | 业务属性（如 `animation`、`bandwidth`、`latencyMs`）      |
| `zIndex`                    | `number`    |  否  | 显式渲染层级                                              |

`EdgeRouteOverride`（存放在 `views[viewKey].edgeRoutes[edgeId]`，或通过 `edge.setRoute` 修改）：

| 字段                            | 类型                                                                             | 默认值                  | 说明                                                           |
| :------------------------------ | :------------------------------------------------------------------------------- | :---------------------- | :------------------------------------------------------------- |
| `mode`                          | `'auto-curve' \| 'straight' \| 'orthogonal' \| 'manual-curve' \| 'manual-bends'` | `'auto-curve'`          | 平行边自动扇形曲线 / 直线 / 90° 圆角正交 / 手动曲率 / 手动拐点 |
| `anchorMode`                    | `'edge' \| 'center'`                                                             | 继承画布                | 覆盖单边端点裁剪策略                                           |
| `sourceAnchor` / `targetAnchor` | `{ x: number; y: number }`                                                       | `undefined`             | 相对节点中心的归一化锚点 `[-0.5, 0.5]`                         |
| `curvature`                     | `number`                                                                         | `0`                     | `manual-curve` 曲率法向偏移比例                                |
| `orthoOffset`                   | `number`                                                                         | `0`                     | `orthogonal` 中段通道偏移量                                    |
| `cornerRadius`                  | `number`                                                                         | `6`                     | `orthogonal` 转角圆角半径（`0` 为直角）                        |
| `bends`                         | `Array<{ t: number; n: number; smooth?: boolean }>`                              | `undefined`             | `manual-bends` 相对拐点数组                                    |
| `labelPosition`                 | `{ t: number; offset: number }`                                                  | `{ t: 0.5, offset: 0 }` | 标签沿边位置比例与法向偏移                                     |

## 分组（`GroupRecord`）、折叠策略（`ExpandPolicy`）与业务分区（`ZoneDimensionDefinition`）

- **`GroupRecord`**（`doc.groups[]`）：`id`、`parentId: ElementId | null`（内置防环，最大嵌套深度 8）、`label?`、`type`、`attrs`、`expandPolicy`、`collapsedTemplate?`、`aggregateEdges: 'merge-by-type' | 'merge-all' | 'none'`、`emptyPolicy: 'keep' | 'auto-remove'`、`zIndex?`。
- **`ExpandPolicy`**：`{ mode: 'auto' | 'manual', expandPx: number (默认 480), collapsePx: number (默认 320，必须小于 expandPx 形成滞回), manualStickiness: 'ancestor-collapse' | 'session' | 'persistent' }`。
- **`ZoneDimensionDefinition`**（`doc.zoneDimensions[]`）：`id`、`label`、`resolver`（`'attr-value' | 'attr-range' | 'expression'` 或插件 `'scope/name'`）、`unmatched: 'other-zone' | 'hidden' | 'outside'`、`arrangement: 'grid' | 'row' | 'column' | 'treemap' | 'manual'`、`innerLayout: LayoutSpec`、`padding`、`gap`、`growAnchor: 'top-left' | 'center'`、`emptyPolicy: 'keep-empty' | 'remove'`。

## 自定义节点模板（`NodeTemplateDefinition`）与绑定转换（`BindingTransform`）

通过 `DomainPackDefinition` 或插件 `ctx.registerNodeTemplate(tpl)` 注册：

- `type: string`
- `size: { width: MetricRef | number; height: MetricRef | number }`
- `shape: 'rect' | 'round-rect' | 'circle' | 'diamond' | 'hexagon'`
- `primitives: PrimitiveSpec[]`（单模板上限 12 个图元，支持 `'rect' | 'icon' | 'text' | 'badge' | 'bar' | 'custom'`）
- `autoSize?: { textPrimitive: string; minWidth: number; maxWidth: number }`
- `states?: Record<'hover' | 'selected' | 'highlighted' | 'dimmed', StateModifier[]>`

纯 JSON `BindingTransform` 转换算子（兼容浏览器与 Node 服务端 SVG 导出）：

- `{ op: 'dict-map', mapping: Record<string, AttrPrimitive>, default? }`
- `{ op: 'range-map', breaks: number[], values: AttrPrimitive[] }`
- `{ op: 'number-format', unit?: 'percent' | 'bps' | 'bytes' | 'ms' | 'count', decimals?, suffix? }`
- `{ op: 'template', template: string }`（如 `'CPU {{value}}%'`）
- `bar` 进度条图元支持 `thresholds?: { warning: number; critical: number; warningFill?: StyleValue; criticalFill?: StyleValue }`。

## 全部 31 种 `AtomicOp`（用于 `engine.transaction(label, apply => ...)`）

注意：每条操作必须使用 **`op`** 字段区分类型（切勿写成 `kind`）：

| 分类               | `op` 标识                                                                                                                   | 关键字段                                       |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------- |
| **节点**           | `node.add` / `node.remove` / `node.update`                                                                                  | `{ node }` / `{ id }` / `{ id, patch }`        |
| **连线**           | `edge.add` / `edge.remove` / `edge.update`                                                                                  | `{ edge }` / `{ id }` / `{ id, patch }`        |
| **分组**           | `group.add` / `group.remove` / `group.update`                                                                               | `{ group }` / `{ id }` / `{ id, patch }`       |
| **视图几何**       | `position.set` / `pin.set` / `route.set`                                                                                    | `{ view, id, value }`                          |
| **容器框与状态**   | `zoneFrame.set` / `groupFrame.set` / `groupUi.set`                                                                          | `{ view, zoneKey \| id, value }`               |
| **视图管理**       | `view.create` / `doc.activeView.set` / `view.layoutSpec.set` / `view.settings.set`                                          | `{ view }` / `{ viewKey }` / `{ view, value }` |
| **分区维度**       | `dimension.upsert` / `dimension.remove`                                                                                     | `{ dimension }` / `{ id }`                     |
| **样式与编码**     | `style.override.set` / `style.class.upsert` / `style.class.remove` / `style.assign` / `encoding.upsert` / `encoding.remove` | 对应样式表字段                                 |
| **过滤/主题/扩展** | `filter.set` / `legend.set` / `theme.set` / `extension.set`                                                                 | `{ value }` / `{ key, value }`                 |
