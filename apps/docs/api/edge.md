# 边（Edge）、路由、箭头与流转动画 API

对标 AntV X6 的 **Edge · Connector · Router · Anchor · Arrow** API，集中说明 Kaiyang 连线数据模型、线型与全局线宽、双向箭头、4 种路由模式、平行边扇形展开与流转动画配置。

## 边数据模型（`EdgeRecord`）

边记录存放在 `doc.graph.edges` 中，路由覆盖存放在对应视图的 `doc.views[viewKey].edgeRoutes[edgeId]`：

| 字段         | 类型        | 必选 | 说明                                                              |
| :----------- | :---------- | :--: | :---------------------------------------------------------------- |
| `id`         | `ElementId` |  ✓   | 连线唯一 ID                                                       |
| `type`       | `string`    |  ✓   | 边模板类型名（如 `'physical-link'`、`'logical-link'`）            |
| `source`     | `ElementId` |  ✓   | 起点节点 ID（必须是节点；分组间连线由引擎投影层自动派生为聚合边） |
| `target`     | `ElementId` |  ✓   | 终点节点 ID                                                       |
| `sourcePort` | `string`    |  -   | 起点连接桩 ID（对应起点 `NodeRecord.ports[].id`）                 |
| `targetPort` | `string`    |  -   | 终点连接桩 ID（对应终点 `NodeRecord.ports[].id`）                 |
| `directed`   | `boolean`   |  ✓   | 是否有向边（控制默认是否绘制终点箭头）                            |
| `label`      | `string`    |  -   | 连线中点标签文本（支持标签拾取优先命中）                          |
| `attrs`      | `Attrs`     |  ✓   | 扩展业务属性（如 `bandwidth`、`latencyMs`、`protocol`）           |
| `zIndex`     | `number`    |  -   | 显式渲染层级                                                      |

## 边样式、全局线宽与焦点隔离

### 单边样式属性（`StyleProps`）

通过 `engine.execute('style.setOverride', ...)` 或 `styles.classes` 配置单条或多条边的视觉样式（参见 [边样式示例](/examples/edge-styling)）：

| 样式键                      | 类型         | 说明                                                                    |
| :-------------------------- | :----------- | :---------------------------------------------------------------------- |
| `edgeColor` / `stroke`      | `StyleValue` | 连线与箭头颜色                                                          |
| `edgeWidth` / `strokeWidth` | `StyleValue` | 基础线宽（世界单位 `wu`）                                               |
| `edgeDash` / `strokeDash`   | `StyleValue` | 虚线模式字符串，如 `'6 4'`（虚线）、`'8 4 2 4'`（点划线）、`''`（实线） |
| `opacity`                   | `StyleValue` | 连线透明度 `[0, 1]`                                                     |
| `arrowSource`               | `StyleValue` | 起点箭头形态：`'none' \| 'triangle' \| 'vee' \| 'circle'`               |
| `arrowTarget`               | `StyleValue` | 终点箭头形态：`'none' \| 'triangle' \| 'vee' \| 'circle'`               |

### 全局线宽与高密连线降噪（`<TopoView>` Props）

| 属性             | 类型                 | 默认值   | 说明                                                                               |
| :--------------- | :------------------- | :------- | :--------------------------------------------------------------------------------- |
| `edgeWidthScale` | `number`             | `1`      | 按比例统一缩放全图连线与箭头粗细（推荐 `0.4 ~ 3.0`），不污染文档原始数据           |
| `focusMode`      | `boolean`            | `false`  | 开启后悬停或选中任意节点时，自动高亮 1 跳关联连线与邻居节点并压暗其余连线          |
| `edgeAnchorMode` | `'edge' \| 'center'` | `'edge'` | 全局端点裁剪策略：`'edge'` 贴节点轮廓裁剪（箭头完整可见），`'center'` 指向节点中心 |
| `parallelGap`    | `number`             | `24`     | 多条平行边的展开间距（世界单位 `wu`）                                              |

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

| 字段                            | 类型                                                                             | 默认值                  | 说明                                                                                                 |
| :------------------------------ | :------------------------------------------------------------------------------- | :---------------------- | :--------------------------------------------------------------------------------------------------- |
| `mode`                          | `'auto-curve' \| 'straight' \| 'orthogonal' \| 'manual-curve' \| 'manual-bends'` | `'auto-curve'`          | 路由模式：自动平行边扇形曲线 / 直线 / 90° 圆角正交 / 手动曲率 / 手动拐点                             |
| `anchorMode`                    | `'edge' \| 'center'`                                                             | 继承画布                | 覆盖该条边的起止端点裁剪模式                                                                         |
| `sourceAnchor` / `targetAnchor` | `{ x: number; y: number }`                                                       | `undefined`             | 自定义归一化锚点，相对节点中心 `[-0.5, 0.5]` 表示贴合外边框                                          |
| `curvature`                     | `number`                                                                         | `0`                     | `manual-curve` 模式下控制点相对弦长的法向偏移比例                                                    |
| `orthoOffset`                   | `number`                                                                         | `0`                     | `orthogonal` 模式下中段通道偏移量（拖动正交菱形滑块自动更新）                                        |
| `cornerRadius`                  | `number`                                                                         | `6`                     | `orthogonal` 模式下 90° 转角圆角半径（`0` 为尖直角）                                                 |
| `bends`                         | `BendPoint[]`                                                                    | `undefined`             | `manual-bends` 模式的拐点数组（采用端点相对坐标 `{ t, n, smooth }`，拖动节点时自动随端点做相似变换） |
| `labelPosition`                 | `{ t: number; offset: number }`                                                  | `{ t: 0.5, offset: 0 }` | 标签沿连线比例 `t` 与法向偏移                                                                        |

::: tip 平行边自动扇形展开与间距可配
当两个节点间存在多条 `auto-curve` 边时，引擎会自动按对称曲率将平行边呈扇形展开防止重叠，间距可通过 `<TopoView :parallel-gap="32" />` 或 `ViewSettings.parallelGap` 调整；超出 `ViewSettings.maxParallelEdges` 后自动折叠为带计数的边束（参见 [边连线与平行边示例](/examples/edge-connectors)）。
:::

## 同边双标签与多标签配置

除默认中点 `edge.label` 外，边记录的 `attrs` 支持在起止端及中点同时声明多组标签（会自动避让节点边界与箭头）：

- **同边双端标签快捷写法**：`attrs.sourceLabel`（别名 `startLabel`）与 `attrs.targetLabel`（别名 `endLabel`）分别定位在连线近起点（`t ≈ 0.18`）与近终点（`t ≈ 0.82`）处，适合标注接口名（如 `GE0/0/1` ↔ `GE0/0/2`）或双向流量。
- **主副双标签**：`edge.label` 搭配 `attrs.secondaryLabel`（别名 `subLabel`）在中点上下错位显示双行信息。
- **完整多标签数组**：`attrs.labels: EdgeLabelConfig[]`，每项可独立指定 `text`、`position`（`0..1` 或 `'start' | 'center' | 'end'`）、`offset`、`autoRotate` 与颜色/胶囊样式。

```ts
const edge = {
  id: 'e-trunk-01',
  type: 'physical-link',
  source: 'sw-1',
  target: 'sw-2',
  directed: true,
  label: '100G 主干',
  attrs: {
    sourceLabel: 'Eth1/1',
    targetLabel: 'Eth2/1',
    secondaryLabel: '延迟 1.2ms',
  },
};
```

## 连线动画与流转动画（`EdgeAnimationConfig` / `FlowAnimationState`）

Kaiyang 支持三层连线动画配置（优先级从高到低）：

1. **独立连线映射**：`<TopoView :edge-animations="{ e1: { effect: 'comet', direction: 'bidirectional', packetCount: 2 } }" />`
2. **文档声明式属性**：`edge.attrs.animation`（支持对象 `EdgeAnimationConfig`、特效名简写如 `'comet'` 或 `true`）
3. **全局流转 / 呈现镜头**：`<TopoView :flow-animation="state" />` 或 `VisualLensEdgeRule.flowAnimation`

内置 7 种连线动效：`'arrow-flow'`（方向箭头流，天然支持往返回流）、`'grow'`（逐步延伸流向目标节点）、`'dash-dot'`（虚线+光点）、`'dash'`（蚂蚁虚线）、`'dot'`（多粒子）、`'comet'`（彗星拖尾）、`'pulse'`（链路呼吸脉冲），均支持 `'forward' | 'reverse' | 'bidirectional' | 'ping-pong' | 'round-trip'` 方向（`ping-pong` / `round-trip` 或 `reflow: true` 会在抵达终点后自动反转箭头朝向并回流）、多条连线并发流转（`edgeAnimations` / `flowAnimation.mode: 'parallel'` / `activeSteps`）以及 `speed` / `packetCount` 调节（参见 [动画使用示例](/examples/animation-basics) 与 [编辑增强与并发回流示例](/examples/v3-editing-and-animation)）：

```ts
export interface EdgeAnimationOrderLabelConfig {
  /** 序号文本（如 1 / '01' / '步骤1'） */
  text: number | string;
  /** 沿连线的相对位置：0..1 或 'start' | 'center' | 'end'（默认 0.5） */
  position?: number | 'start' | 'center' | 'end';
  /** 法向偏移（px）或 { x, y } 偏移 */
  offset?: number | Point;
  /** 背景色（默认继承动画主色） */
  background?: string;
  /** 文字颜色（默认 #FFFFFF） */
  color?: string;
  /** 边框颜色（默认 #FFFFFF） */
  borderColor?: string;
  /** 边框宽度（默认 1.5） */
  borderWidth?: number;
  /** 字号（默认 11） */
  fontSize?: number;
  /** 形状：circle（默认圆形）| pill（胶囊）| rounded（圆角矩形） */
  shape?: 'circle' | 'pill' | 'rounded';
  /** 圆形半径 / 最小高度半值（默认 10） */
  radius?: number;
}

export interface EdgeAnimationConfig {
  enabled?: boolean;
  effect?: 'dash-dot' | 'dash' | 'dot' | 'comet' | 'pulse' | 'grow' | 'arrow-flow';
  direction?: 'forward' | 'reverse' | 'bidirectional' | 'ping-pong' | 'round-trip';
  /** 快捷开启箭头往返回流（等价于 direction: 'ping-pong'） */
  reflow?: boolean;
  speed?: number; // 默认 1（0.1 ~ 6）
  packetCount?: number; // 默认 1（1 ~ 6）
  color?: string;
  /** 动画线序号快捷写法（如 1 / '01'） */
  order?: number | string;
  /** 动画线序号标签（支持数字/字符串或完整样式与位置配置） */
  orderLabel?: number | string | EdgeAnimationOrderLabelConfig;
}

export interface FlowAnimationState {
  readonly active: boolean;
  readonly steps: readonly {
    readonly nodeIds: readonly ElementId[];
    readonly edgeIds: readonly ElementId[];
    readonly label?: string;
    readonly orderLabel?: number | string;
    readonly edgeOrderLabels?: Readonly<Record<ElementId, number | string | EdgeAnimationOrderLabelConfig>>;
  }[];
  readonly currentStep: number; // -1 表示全链路同时流转
  /** 并发模式：'sequential'（单步，默认）| 'parallel'（多条线并发流转） */
  readonly mode?: 'sequential' | 'parallel';
  /** 指定同时激活的多个步骤下标 */
  readonly activeSteps?: readonly number[];
  readonly color?: string;
  readonly animated?: boolean;
  /** 是否在流转步骤连线上自动显示序号标签（默认 false） */
  readonly showEdgeOrder?: boolean;
  readonly keepNodesFixedSize?: boolean;
  readonly expandAllStepNodes?: boolean; // 默认 true：开启动画时立即放大所有参与步骤的节点
  readonly effect?: EdgeAnimationConfig['effect'];
  readonly direction?: EdgeAnimationConfig['direction'];
  readonly reflow?: boolean;
  readonly speed?: number;
  readonly packetCount?: number;
  readonly nodeEffect?: 'pulse' | 'ripple' | 'breathe' | 'shake' | 'rotate-ring';
}
```

### 动画线序号 Label 示例

```vue
<!-- 方式一：通过 :edge-animations 为单条动画线配置序号标签 -->
<TopoView
  ref="topoRef"
  :document="doc"
  :edge-animations="{
    e1: { effect: 'comet', order: 1, color: '#0ea5e9' },
    e2: {
      effect: 'dash-dot',
      orderLabel: { text: 'Step 2', shape: 'pill', position: 0.45, background: '#f59e0b', color: '#fff' },
    },
  }"
/>

<!-- 方式二：在多步骤流转动画中开启 showEdgeOrder 自动编号 -->
<TopoView
  :document="doc"
  :flow-animation="{
    active: true,
    currentStep: -1,
    showEdgeOrder: true,
    steps: [
      { nodeIds: ['n1', 'n2'], edgeIds: ['e1'] }, // 自动显示序号 1
      { nodeIds: ['n2', 'n3'], edgeIds: ['e2'], orderLabel: '02' }, // 自定义步骤序号
      { nodeIds: ['n3', 'n4'], edgeIds: ['e3'], edgeOrderLabels: { e3: { text: '核心', shape: 'rounded' } } },
    ],
  }"
/>
```

### 批量去除与管理动画线

通过 `<TopoView>` 实例方法或 `@kaiyangjs/vue` 导出的无头辅助函数，可一键批量去除指定动画线或清空全图动画线（单事务提交、支持撤销）：

```ts
import { removeEdgeAnimationsFromEngine, setEdgeAnimationsOnEngine } from '@kaiyangjs/vue';

// 组件实例方法（同时清理文档 attrs、prop edgeAnimations 与 flowAnimation）
const currentAnimated = topoRef.value?.getAnimatedEdgeIds(); // ['e1', 'e2', 'e3']
topoRef.value?.removeAnimatedEdges(['e1', 'e2']); // 批量去除指定连线动画
topoRef.value?.clearAnimatedEdges(); // 清空画布所有动画连线

// 无头引擎辅助函数（直接修改文档 attrs.animation，单事务可撤销）
setEdgeAnimationsOnEngine(engine, {
  e1: { effect: 'comet', order: 1 },
  e2: { effect: 'dash-dot', order: 2 },
});
removeEdgeAnimationsFromEngine(engine, ['e1', 'e2']); // 省略第二参数则清空全部
```

## 边相关命令速查

| 命令                  | Payload                                                         | 说明                                    |
| :-------------------- | :-------------------------------------------------------------- | :-------------------------------------- |
| `'graph.applyPatch'`  | `{ upsertEdges?, removeEdges?, attrsMerge, cascade }`           | 批量增删改连线                          |
| `'edge.setRoute'`     | `{ view?, edgeId, route: EdgeRouteOverride \| null }`           | 修改路由模式、拐点、正交偏移或恢复默认  |
| `'edge.reconnect'`    | `{ edgeId, end: 'source' \| 'target', nodeId, port? }`          | 将连线起点或终点动态重连到目标节点/端口 |
| `'element.setZOrder'` | `{ ids, action: 'front' \| 'back' \| 'forward' \| 'backward' }` | 调整连线渲染叠放层级                    |
