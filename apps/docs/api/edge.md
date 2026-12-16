# 边（Edge）、路由、箭头与流转动画 API

对标 AntV X6 的 **Edge · Connector · Router · Anchor · Arrow** API，集中说明 TopoKit 连线数据模型、线型与全局线宽、双向箭头、4 种路由模式、平行边扇形展开与流转动画配置。

## 边数据模型（`EdgeRecord`）

边记录存放在 `doc.graph.edges` 中，路由覆盖存放在对应视图的 `doc.views[viewKey].edgeRoutes[edgeId]`：

| 字段 | 类型 | 必选 | 说明 |
| :--- | :--- | :---: | :--- |
| `id` | `ElementId` | ✓ | 连线唯一 ID |
| `type` | `string` | ✓ | 边模板类型名（如 `'physical-link'`、`'logical-link'`） |
| `source` | `ElementId` | ✓ | 起点节点 ID（必须是节点；分组间连线由引擎投影层自动派生为聚合边） |
| `target` | `ElementId` | ✓ | 终点节点 ID |
| `sourcePort` | `string` | - | 起点连接桩 ID（对应起点 `NodeRecord.ports[].id`） |
| `targetPort` | `string` | - | 终点连接桩 ID（对应终点 `NodeRecord.ports[].id`） |
| `directed` | `boolean` | ✓ | 是否有向边（控制默认是否绘制终点箭头） |
| `label` | `string` | - | 连线中点标签文本（支持标签拾取优先命中） |
| `attrs` | `Attrs` | ✓ | 扩展业务属性（如 `bandwidth`、`latencyMs`、`protocol`） |
| `zIndex` | `number` | - | 显式渲染层级 |

## 边样式、全局线宽与焦点隔离

### 单边样式属性（`StyleProps`）

通过 `engine.execute('style.setOverride', ...)` 或 `styles.classes` 配置单条或多条边的视觉样式（参见 [边样式示例](/examples/edge-styling)）：

| 样式键 | 类型 | 说明 |
| :--- | :--- | :--- |
| `edgeColor` / `stroke` | `StyleValue` | 连线与箭头颜色 |
| `edgeWidth` / `strokeWidth` | `StyleValue` | 基础线宽（世界单位 `wu`） |
| `edgeDash` / `strokeDash` | `StyleValue` | 虚线模式字符串，如 `'6 4'`（虚线）、`'8 4 2 4'`（点划线）、`''`（实线） |
| `opacity` | `StyleValue` | 连线透明度 `[0, 1]` |
| `arrowSource` | `StyleValue` | 起点箭头形态：`'none' \| 'triangle' \| 'vee' \| 'circle'` |
| `arrowTarget` | `StyleValue` | 终点箭头形态：`'none' \| 'triangle' \| 'vee' \| 'circle'` |

### 全局线宽与高密连线降噪（`<TopoView>` Props）

| 属性 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `edgeWidthScale` | `number` | `1` | 按比例统一缩放全图连线与箭头粗细（推荐 `0.4 ~ 3.0`），不污染文档原始数据 |
| `focusMode` | `boolean` | `false` | 开启后悬停或选中任意节点时，自动高亮 1 跳关联连线与邻居节点并压暗其余连线 |
| `edgeAnchorMode` | `'edge' \| 'center'` | `'edge'` | 全局端点裁剪策略：`'edge'` 贴节点轮廓裁剪（箭头完整可见），`'center'` 指向节点中心 |

## 双向箭头配置

支持 4 种内置箭头形态（参见 [边箭头示例](/examples/edge-arrows)）：

- `'none'`：无标记
- `'triangle'`：实心三角形箭头
- `'vee'`：开放式燕尾箭头
- `'circle'`：圆形端点标记

```ts
engine.execute('style.setOverride', {
  ids: ['e-sync-01'],
  props: {
    arrowSource: { literal: 'circle' },
    arrowTarget: { literal: 'vee' },
    edgeColor: { literal: '#0ea5e9' },
  },
  merge: true,
});
```

## 路由模式与平行边（`EdgeRouteOverride`）

通过 `engine.execute('edge.setRoute', { edgeId, route })` 配置单条连线的路径生成策略（传入 `null` 恢复默认）：

| 字段 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `mode` | `'auto-curve' \| 'straight' \| 'orthogonal' \| 'manual-curve' \| 'manual-bends'` | `'auto-curve'` | 路由模式：自动平行边扇形曲线 / 直线 / 90° 圆角正交 / 手动曲率 / 手动拐点 |
| `anchorMode` | `'edge' \| 'center'` | 继承画布 | 覆盖该条边的起止端点裁剪模式 |
| `sourceAnchor` / `targetAnchor` | `{ x: number; y: number }` | `undefined` | 自定义归一化锚点，相对节点中心 `[-0.5, 0.5]` 表示贴合外边框 |
| `curvature` | `number` | `0` | `manual-curve` 模式下控制点相对弦长的法向偏移比例 |
| `orthoOffset` | `number` | `0` | `orthogonal` 模式下中段通道偏移量（拖动正交菱形滑块自动更新） |
| `cornerRadius` | `number` | `6` | `orthogonal` 模式下 90° 转角圆角半径（`0` 为尖直角） |
| `bends` | `BendPoint[]` | `undefined` | `manual-bends` 模式的拐点数组（采用端点相对坐标 `{ t, n, smooth }`，拖动节点时自动随端点做相似变换） |
| `labelPosition` | `{ t: number; offset: number }` | `{ t: 0.5, offset: 0 }` | 标签沿连线比例 `t` 与法向偏移 |

::: tip 平行边自动扇形展开
当两个节点间存在多条 `auto-curve` 边时，引擎会自动按对称曲率将平行边呈扇形展开防止重叠；超出 `ViewSettings.maxParallelEdges` 后自动折叠为带计数的边束（参见 [边连线与平行边示例](/examples/edge-connectors)）。
:::

## 连线动画与流转动画（`EdgeAnimationConfig` / `FlowAnimationState`）

TopoKit 支持三层连线动画配置（优先级从高到低）：
1. **独立连线映射**：`<TopoView :edge-animations="{ e1: { effect: 'comet', direction: 'bidirectional', packetCount: 2 } }" />`
2. **文档声明式属性**：`edge.attrs.animation`（支持对象 `EdgeAnimationConfig`、特效名简写如 `'comet'` 或 `true`）
3. **全局流转 / 呈现镜头**：`<TopoView :flow-animation="state" />` 或 `VisualLensEdgeRule.flowAnimation`

内置 6 种连线动效：`'grow'`（一步步延伸流向目标节点）、`'dash-dot'`（虚线+光点）、`'dash'`（蚂蚁虚线）、`'dot'`（多粒子）、`'comet'`（彗星拖尾）、`'pulse'`（链路呼吸脉冲），均支持 `'forward' | 'reverse' | 'bidirectional'` 方向与 `speed` / `packetCount` 调节（参见 [动画使用示例](/examples/animation-basics)）：

```ts
export interface EdgeAnimationConfig {
  enabled?: boolean;
  effect?: 'dash-dot' | 'dash' | 'dot' | 'comet' | 'pulse' | 'grow';
  direction?: 'forward' | 'reverse' | 'bidirectional';
  speed?: number;        // 默认 1（0.1 ~ 6）
  packetCount?: number;  // 默认 1（1 ~ 6）
  color?: string;
}

export interface FlowAnimationState {
  readonly active: boolean;
  readonly steps: readonly { readonly nodeIds: readonly ElementId[]; readonly edgeIds: readonly ElementId[]; readonly label?: string }[];
  readonly currentStep: number; // -1 表示全链路同时流转
  readonly color?: string;
  readonly animated?: boolean;
  readonly keepNodesFixedSize?: boolean;
  readonly expandAllStepNodes?: boolean; // 默认 true：开启动画时立即放大所有参与步骤的节点
  readonly effect?: EdgeAnimationConfig['effect'];
  readonly direction?: EdgeAnimationConfig['direction'];
  readonly speed?: number;
  readonly packetCount?: number;
  readonly nodeEffect?: 'pulse' | 'ripple' | 'breathe' | 'shake' | 'rotate-ring';
}
```

## 边相关命令速查

| 命令 | Payload | 说明 |
| :--- | :--- | :--- |
| `'graph.applyPatch'` | `{ upsertEdges?, removeEdges?, attrsMerge, cascade }` | 批量增删改连线 |
| `'edge.setRoute'` | `{ view?, edgeId, route: EdgeRouteOverride \| null }` | 修改路由模式、拐点、正交偏移或恢复默认 |
| `'edge.reconnect'` | `{ edgeId, end: 'source' \| 'target', nodeId, port? }` | 将连线起点或终点动态重连到目标节点/端口 |
| `'element.setZOrder'` | `{ ids, action: 'front' \| 'back' \| 'forward' \| 'backward' }` | 调整连线渲染叠放层级 |
