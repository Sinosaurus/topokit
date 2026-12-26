# `@kaiyangjs/vue` 组件与 Composables

`@kaiyangjs/vue` 提供核心画布组件 `<TopoView>`、8 大工作台具名插槽以及 8 个用于内部插槽或子组件的响应式 Composable 函数。本页参照 AntV X6 / G6 的 API 参考格式，完整列出每个属性、事件、插槽、实例方法与 Composable 的签名与用法。

## `<TopoView>` Props

| 属性名                    | 类型                                                                       | 默认值            | 说明                                                                                                                                              |
| :------------------------ | :------------------------------------------------------------------------- | :---------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| `document`                | `TopoDocument`                                                             | `undefined`       | 拓扑文档数据（支持响应式更新；传入新文档时自动触发 `engine.load(doc)`）                                                                           |
| `engineOptions`           | `CreateEngineOptions`                                                      | `undefined`       | 透传给 `createTopoEngine()` 的初始化选项，用于注入 `domainPacks`、`plugins`、`history` 等                                                         |
| `theme`                   | `string \| ThemeDefinition`                                                | `'dark'`          | 主题 ID（内置 `'dark'` / `'light'`）或自定义 `ThemeDefinition` 对象                                                                               |
| `zoneDimension`           | `string \| null`                                                           | `undefined`       | 当前激活的业务分区维度 ID；传入 `null` 切回自由视图 `__none__`                                                                                    |
| `readonly`                | `boolean`                                                                  | `false`           | 只读展示模式：禁止拖拽编辑、改线与写事务，保留平移、缩放、选中与悬浮提示                                                                          |
| `selection`               | `readonly ElementId[]`                                                     | `[]`              | 当前选中的元素 ID 列表，支持 `v-model:selection` 双向绑定                                                                                         |
| `lenses`                  | `readonly VisualLensSpec[]`                                                | `undefined`       | 受控呈现镜头列表（纯 JSON 声明式高亮/压暗/附加角标/边流光，自动同步至 `engine.lenses`）                                                           |
| `highlightedIds`          | `ReadonlySet<ElementId>`                                                   | `undefined`       | 高亮强调的元素 ID 集合（常用于路径分析、N 跳邻域、Diff 差异结果）                                                                                 |
| `dimmedIds`               | `ReadonlySet<ElementId>`                                                   | `undefined`       | 置灰压暗的元素 ID 集合（常用于动态图例过滤、搜索聚焦）                                                                                            |
| `edgeAnchorMode`          | `'edge' \| 'center'`                                                       | `'edge'`          | 连线端点裁剪策略：`'edge'` 贴节点边框裁剪，`'center'` 连至节点中心                                                                                |
| `edgeWidthScale`          | `number`                                                                   | `1`               | 全局连线与箭头粗细比例缩放（推荐 `0.4 ~ 3.0`，不修改文档原始线宽）                                                                                |
| `focusMode`               | `boolean`                                                                  | `false`           | 焦点隔离模式：悬停或选中元素时自动高亮 1 跳关联节点与连线并压暗其余元素                                                                           |
| `macroConstellation`      | `boolean \| MacroConstellationConfig`                                      | `false`           | 宏观星图大数据渲染模式：在 L0/L1 缩放态启用密度星云、聚簇气泡、跨簇边捆绑、视觉逃逸信标/防重叠标签与单击聚光灯/双击下钻                           |
| `drillDownGroupId`        | `ElementId \| null`                                                        | `undefined`       | 受控分组下钻目标 ID（支持 `v-model:drillDownGroupId`）                                                                                            |
| `flowAnimation`           | `FlowAnimationState \| null`                                               | `null`            | 多阶段链路流转动画状态配置（见下方类型说明）                                                                                                      |
| `nodeAnimations`          | `Readonly<Record<ElementId, NodeAnimationConfig>> \| null`                 | `null`            | 独立节点动画映射表（支持 `pulse` / `ripple` / `breathe` / `shake` / `rotate-ring`）                                                               |
| `edgeAnimations`          | `Readonly<Record<ElementId, EdgeAnimationConfig>> \| null`                 | `null`            | 独立连线动画映射表（支持 `dash-dot` / `dash` / `dot` / `comet` / `pulse` 及双向对流）                                                             |
| `interactionMode`         | `'select' \| 'pan' \| 'connect'`                                           | `'select'`        | 左键默认交互模式：`'select'` 框选/拖拽，`'pan'` 拖动画布，`'connect'` 拖拽创建连线（按住空格键可临时切为平移）                                    |
| `connectable`             | `boolean`                                                                  | `false`           | 开启后节点悬浮自动展示四向端口手柄，允许直接拖拽创建连线                                                                                          |
| `defaultEdgeType`         | `string`                                                                   | `'physical-link'` | 手动拖拽创建连线时的默认边模板类型                                                                                                                |
| `defaultEdgeDirected`     | `boolean`                                                                  | `true`            | 手动拖拽创建连线时默认是否有向边                                                                                                                  |
| `confirmDelete`           | `boolean \| DeleteConfirmConfig \| ConfirmDeleteHandler`                   | `false`           | 删除节点/连线前的二次确认配置：传 `true` 启用内置确认弹框，传对象自定义标题/文案/按钮，传函数（支持异步 `Promise<boolean>`）接入自定义 UI 弹框    |
| `wheelMode`               | `'auto' \| 'zoom' \| 'pan'`                                                | `'auto'`          | 滚轮行为：`'auto'` 自动识别触控板双指平移与滚轮缩放，`'zoom'` 始终缩放，`'pan'` 始终平移                                                          |
| `renderer`                | `'auto' \| 'webgl2' \| 'canvas2d'`                                         | `'auto'`          | 渲染后端偏好：`'auto'` 优先 WebGL2 并在不支持或上下文丢失时平滑降级到 Canvas2D                                                                    |
| `locale`                  | `'zh-CN' \| 'en-US' \| string`                                             | `'zh-CN'`         | 内置国际化语言标识（当未传入自定义 `i18n` 时生效）                                                                                                |
| `i18n`                    | `I18nProvider`                                                             | `undefined`       | 自定义国际化实例（通过 `createI18nProvider()` 创建）                                                                                              |
| `telemetry`               | `TelemetryCollector`                                                       | `undefined`       | 外部传入的性能遥测采集器实例                                                                                                                      |
| `lodConfig`               | `Partial<LodThresholdConfig>`                                              | `undefined`       | 自定义语义 LOD 缩放层级阈值                                                                                                                       |
| `autoGroupCollapseOnZoom` | `boolean`                                                                  | `false`           | 是否启用缩放自动折叠分组（依据各分组 `expandPolicy` 的 `collapsePx` / `expandPx` 滞回阈值）                                                       |
| `minZoom`                 | `number`                                                                   | `0.08`            | 画布允许的最小缩放层级（类似地图 `minZoom`，滚轮/捏合/API 均严格受限）                                                                            |
| `maxZoom`                 | `number`                                                                   | `3.5`             | 画布允许的最大缩放层级（类似地图 `maxZoom`，滚轮/捏合/API 均严格受限）                                                                            |
| `initialZoomRange`        | `[number, number] \| { min?: number; max?: number }`                       | `undefined`       | 默认进入（首次自适应视野）时的最小/最大缩放范围，自动收敛在 `[minZoom, maxZoom]` 内（默认 `[minZoom, Math.min(maxZoom, 1.5)]`）                   |
| `defaultZoom`             | `number`                                                                   | `undefined`       | 默认进入时的初始缩放层级（类似地图默认 zoom；设置后首次进入居中内容并应用该倍率，仍受 `[minZoom, maxZoom]` 约束）                                 |
| `viewMode`                | `'2d' \| '2.5d'`                                                           | `'2d'`            | 视图投影模式：`'2d'` 标准平面，`'2.5d'` 等轴测倾斜立体视角（支持 `v-model:viewMode`）                                                             |
| `view3dConfig`            | `Partial<View3DConfig> \| null`                                            | `undefined`       | 2.5D 视图参数（`pitch` 俯仰角、`yaw` 偏航角、`nodeElevation` 浮空高度、`groupExtrusion` 地台厚度、`arcLift` 飞线弧高、`billboardNodes` 立牌模式） |
| `keyboardBindKey`         | `Partial<Record<KeyboardActionName, string \| readonly string[] \| null>>` | `undefined`       | 自定义快捷键绑定映射（如 `{ selectAll: 'ctrl+a', delete: null }`；传 `null` 禁用单个动作）                                                        |
| `excludes`                | `readonly KeyboardActionName[]`                                            | `undefined`       | 需禁用的内置快捷键动作名列表（如 `['delete', 'cut']`）                                                                                            |
| `parallelGap`             | `number`                                                                   | `24`              | 同对节点间多条平行边的展开间距（世界单位 `wu`）                                                                                                   |
| `showGroupBindToolbar`    | `boolean`                                                                  | `true`            | 选中节点进入/离开分组包围盒时是否自动展示悬浮的「绑定/解绑分组」快捷工具条                                                                        |

> 提示：红蓝对抗战术标绘已拆分为独立零 DOM 插件包 `@kaiyangjs/plugin-tactical-plot`，通过 `engineOptions.plugins: [createTacticalPlotPlugin(...)]` 按需挂载至画布工具 SPI（支持矢量 SVG/PNG 导出、锁定点击穿透与按序撤销）。

### 宏观星图配置（`MacroConstellationConfig`）

```ts
export interface MacroConstellationConfig {
  /** 是否启用宏观星图模式，默认 true */
  readonly enabled?: boolean;
  /** 触发宏观星图的最小节点数阈值（默认 0，传入配置即生效） */
  readonly minNodeCount?: number;
  /** L0/L1 跨簇边二次贝塞尔捆绑强度（0 ~ 0.9，默认 0.62） */
  readonly bundleStrength?: number;
  /** 是否按视口可见边密度自动衰减背景边透明度（默认 true） */
  readonly adaptiveEdgeAlpha?: boolean;
  /** 是否在 L0 阶段绘制星云光晕与聚簇气泡，并平滑吸收普通节点（默认 true） */
  readonly showClusterBubbles?: boolean;
  /** 是否启用高告警/核心枢纽节点视觉逃逸与屏幕空间防重叠标签（默认 true） */
  readonly enableVisualEscape?: boolean;
  /** 逃逸悬浮标签数量上限（默认 18，最大 80） */
  readonly maxEscapeLabels?: number;
  /** 识别告警状态的属性键列表（默认 ['severity', 'status', 'alertLevel']） */
  readonly alertAttrKeys?: readonly string[];
  /** 识别核心枢纽节点的最小度数阈值（默认 8） */
  readonly hubMinDegree?: number;
}
```

```vue
<TopoView
  :document="largeDoc"
  :min-zoom="0.05"
  :macro-constellation="{ bundleStrength: 0.65, maxEscapeLabels: 18, hubMinDegree: 8 }"
/>
```

> 交互与视觉演进说明（L0 → L3）：
>
> - 深 L0 阶段默认渲染**玻璃拟态星团气泡 + 健康度比例环 + 外置无截断分组名胶囊 + 聚合跨簇主干光弧**，矩形分组底框默认隐退，仅在 **hover / 选中** 或放大至 L1 时平滑浮现。
> - 深 L0 阶段自动过滤普通高连接度 `hub` 蓝点噪音，仅保留 `critical` / `warn` 故障逃逸信标（双通道先点后字防遮挡），并剥离标签中重复的星团前缀。
> - 支持悬停星团查看相邻星团与链路数、单击聚光/再次单击解除、双击星团平滑下钻、双击故障信标飞跃定位至设备详情。

### 2.5D 立体视角配置（`View3DConfig`）

```ts
export type ViewMode = '2d' | '2.5d';

export interface View3DConfig {
  /** 视图模式：'2d'（平面）| '2.5d'（等轴测倾斜立体） */
  mode: ViewMode;
  /** 俯仰倾角（度，0 = 纯 2D 俯视，建议 20 ~ 65，默认 46） */
  pitch: number;
  /** 平面偏航旋转角（度，-60 ~ 60，默认 -22） */
  yaw: number;
  /** 节点浮空高度（世界像素，默认 14） */
  nodeElevation: number;
  /** 分组/分区立体地台厚度（世界像素，默认 12） */
  groupExtrusion: number;
  /** 跨组/高亮/流转连线 3D 飞线弧高（世界像素，默认 52） */
  arcLift: number;
  /** 是否开启立牌模式（节点卡片正对屏幕保持文字锐利，默认 true） */
  billboardNodes: boolean;
}
```

| 常量 / 函数（`@kaiyangjs/scene` 与 `@kaiyangjs/vue` 共享）        | 说明                                                                                                                        |
| :---------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- |
| `DEFAULT_VIEW_3D_CONFIG`                                          | 默认 2.5D 配置（`pitch: 46`、`yaw: -22`、`nodeElevation: 14`、`groupExtrusion: 12`、`arcLift: 52`、`billboardNodes: true`） |
| `resolveViewProjection(cam, width, height, cfg)`                  | 计算地面仿射投影矩阵、抬升偏移与状态                                                                                        |
| `projectWorldToScreen(proj, x, y, z?)`                            | 世界坐标（含浮空高度 `z`）投影至屏幕坐标                                                                                    |
| `unprojectScreenToWorld(proj, sx, sy)`                            | 屏幕坐标反解至地面世界坐标                                                                                                  |
| `computeProjectedFitCamera(bounds, cw, ch, pad, cfg, zoomBounds)` | 闭式计算 2.5D 视角下完整居中适配的相机参数                                                                                  |

### 动画类型定义（`FlowAnimationState` / `EdgeAnimationConfig` / `NodeAnimationConfig`）

```ts
export type EdgeAnimationEffect = 'dash-dot' | 'dash' | 'dot' | 'comet' | 'pulse' | 'grow' | 'arrow-flow';
export type EdgeAnimationDirection = 'forward' | 'reverse' | 'bidirectional' | 'ping-pong' | 'round-trip';
export type NodeAnimationEffect = 'pulse' | 'ripple' | 'breathe' | 'shake' | 'rotate-ring';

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
  effect?: EdgeAnimationEffect; // 默认 'dash-dot'，'grow' 逐步延伸，'arrow-flow' 方向箭头流
  direction?: EdgeAnimationDirection; // 默认 'forward'，'ping-pong' / 'round-trip' 支持箭头往返回流
  /** 是否开启往返回流（设为 true 时等价于 direction: 'ping-pong'） */
  reflow?: boolean;
  speed?: number; // 默认 1（范围 0.1 ~ 6）
  packetCount?: number; // 默认 1（范围 1 ~ 6）
  color?: string;
  /** 动画线序号快捷写法（如 1 / '01'） */
  order?: number | string;
  /** 动画线序号标签（支持数字/字符串或完整样式与位置配置） */
  orderLabel?: number | string | EdgeAnimationOrderLabelConfig;
}

export interface NodeAnimationConfig {
  enabled?: boolean;
  effect?: NodeAnimationEffect; // 默认 'pulse'
  color?: string;
  speed?: number; // 默认 1（范围 0.1 ~ 6）
  intensity?: number; // 默认 1（范围 0.3 ~ 2）
}

export interface FlowAnimationStep {
  readonly nodeIds: readonly ElementId[];
  readonly edgeIds: readonly ElementId[];
  readonly label?: string;
  /** 该步骤下连线默认显示的序号文案（省略且启用 showEdgeOrder 时自动使用 1-based 步骤号） */
  readonly orderLabel?: number | string;
  /** 按边 ID 覆盖单条连线的序号标签配置 */
  readonly edgeOrderLabels?: Readonly<Record<ElementId, number | string | EdgeAnimationOrderLabelConfig>>;
}

export interface FlowAnimationState {
  readonly active: boolean;
  readonly steps: readonly FlowAnimationStep[];
  /** 当前高亮进行的步骤下标（0-based），-1 表示全链路同时流转 */
  readonly currentStep: number;
  /** 多条线并发模式：'sequential'（单步推进，默认）| 'parallel'（所有步骤或 activeSteps 同时并发流转） */
  readonly mode?: 'sequential' | 'parallel';
  /** 并发激活的步骤下标列表（同时渲染多条链路动画） */
  readonly activeSteps?: readonly number[];
  /** 流转光点与脉冲高亮色，默认随主题自适应 */
  readonly color?: string;
  /** 是否开启动画，默认 true */
  readonly animated?: boolean;
  /** 是否在流转步骤连线上自动显示序号标签（默认 false） */
  readonly showEdgeOrder?: boolean;
  /** 缩小时是否保持参与节点固定视觉尺寸，默认 true */
  readonly keepNodesFixedSize?: boolean;
  /** 开启动画时是否立即放大所有参与步骤的节点，默认 true */
  readonly expandAllStepNodes?: boolean;
  /** 连线动效类型，默认 'dash-dot' */
  readonly effect?: EdgeAnimationEffect;
  /** 连线流动方向，默认 'forward' */
  readonly direction?: EdgeAnimationDirection;
  /** 是否开启箭头往返回流（默认 false） */
  readonly reflow?: boolean;
  /** 连线流动速度倍率，默认 1 */
  readonly speed?: number;
  /** 粒子/彗星数量，默认 1 */
  readonly packetCount?: number;
  /** 流转激活节点的动效类型，默认 'pulse' */
  readonly nodeEffect?: NodeAnimationEffect;
}
```

## `<TopoView>` Events

| 事件名                    | 回调签名                                                                               | 触发时机                                                                                                             |
| :------------------------ | :------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- |
| `ready`                   | `(engine: TopoEngineInstance) => void`                                                 | 引擎创建、文档加载、渲染器初始化及首次 `fitView()` 完成后触发（仅触发一次）                                          |
| `update:selection`        | `(ids: readonly ElementId[]) => void`                                                  | 点击、框选或程序修改选区时触发（配合 `v-model:selection` 使用）                                                      |
| `update:drillDownGroupId` | `(groupId: ElementId \| null) => void`                                                 | 进入、切换或退出分组下钻视图时触发（配合 `v-model:drillDownGroupId`）                                                |
| `drill-down-change`       | `(groupId: ElementId \| null) => void`                                                 | 分组下钻状态变更时触发                                                                                               |
| `node-click`              | `(payload: NodeClickPayload) => void`                                                  | 左键单击节点本体或节点角标时触发（`payload.part` 为 `'node'` 或 `'badge'`）                                          |
| `badge-click`             | `(payload: BadgeClickPayload) => void`                                                 | 左键单击节点角标时触发（携带 `nodeId` 与 `badgeId`）                                                                 |
| `change`                  | `(changeSet: ChangeSet) => void`                                                       | 任意已提交的文档事务变更后触发                                                                                       |
| `viewport-change`         | `(vp: ViewportState) => void`                                                          | 平移、缩放、居中或 LOD 层级切换时触发                                                                                |
| `history-change`          | `(state: { canUndo: boolean; canRedo: boolean; label?: string }) => void`              | 撤销栈或重做栈状态发生变化时触发                                                                                     |
| `backend-change`          | `(info: { kind: 'webgl2' \| 'canvas2d'; reason: string }) => void`                     | 渲染后端初始化、用户手动切换或 WebGL2 异常降级时触发                                                                 |
| `contextmenu`             | `(payload: { target: HitTarget; world: Point; screen: Point; client: Point }) => void` | 在画布或元素上右键点击（或调用 `openContextMenuAt`）时触发                                                           |
| `edge-create`             | `(payload: EdgeCreatePayload) => void`                                                 | 在 `connectable` 或 `interactionMode='connect'` 下手动拖拽完成新连线创建时触发                                       |
| `update:edgeAnimations`   | `(next: Readonly<Record<ElementId, EdgeAnimationConfig>>) => void`                     | 调用 `removeAnimatedEdges` / `clearAnimatedEdges` 后同步更新受控 `:edge-animations`（支持 `v-model:edgeAnimations`） |
| `update:flowAnimation`    | `(next: FlowAnimationState \| null) => void`                                           | 调用 `removeAnimatedEdges` / `clearAnimatedEdges` 后同步更新受控 `:flow-animation`（支持 `v-model:flowAnimation`）   |
| `animations-removed`      | `(payload: { edgeIds: readonly ElementId[] }) => void`                                 | 批量去除或清空动画连线后触发，携带实际移除动画的边 ID 列表                                                           |
| `before-delete`           | `(payload: DeleteConfirmPayload) => void`                                              | 触发键盘 `Delete`/`Backspace` 或 `requestDelete()` 删除前触发，包含待删 `ids`/`nodeIds`/`edgeIds`/`groupIds`         |
| `delete-cancel`           | `(payload: DeleteConfirmPayload) => void`                                              | 用户在二次确认弹框中点击取消（或自定义确认回调返回 `false`）时触发                                                   |
| `update:viewMode`         | `(mode: ViewMode) => void`                                                             | 切换 `2d` / `2.5d` 视角时触发（配合 `v-model:viewMode`）                                                             |
| `view-mode-change`        | `(mode: ViewMode) => void`                                                             | 视图投影模式变更时触发                                                                                               |

### `NodeClickPayload` 与 `BadgeClickPayload` 类型定义

```ts
export interface NodeClickPayload {
  readonly nodeId: ElementId;
  /** 点击命中的部位：'node' 为节点本体，'badge' 为节点角标 */
  readonly part: 'node' | 'badge';
  /** 命中角标时为对应图元 ID，否则为 null */
  readonly badgeId: string | null;
  readonly target: HitTarget;
  readonly world: Point;
  readonly screen: Point;
  readonly modifiers: { shift: boolean; ctrl: boolean; alt: boolean; meta: boolean };
  readonly nativeEvent: PointerEvent;
}

export interface BadgeClickPayload {
  readonly nodeId: ElementId;
  readonly badgeId: string;
  readonly target: HitTarget;
  readonly world: Point;
  readonly screen: Point;
  readonly modifiers: { shift: boolean; ctrl: boolean; alt: boolean; meta: boolean };
  readonly nativeEvent: PointerEvent;
}
```

```vue
<TopoView
  ref="topoRef"
  :document="doc"
  v-model:selection="selectedIds"
  @ready="(engine) => console.log('Engine ready:', engine.id)"
  @contextmenu="({ target, client }) => openMyMenu(target, client)"
  @viewport-change="(vp) => (currentZoom = vp.zoom)"
/>
```

## `<TopoView>` Slots（8 大工作台具名插槽）

所有插槽严格位于画布外围交互层（画布内部保持 100% 零 DOM 渲染）：

| 插槽名       | 定位区域          | 作用域参数                                                                                                                                                   | 说明                                                                                                |
| :----------- | :---------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------- |
| `tooltip`    | 跟随鼠标          | `{ target: HitTarget; anchor: Point }`                                                                                                                       | 鼠标悬浮命中节点/边/分组时自动定位渲染的悬浮提示内容                                                |
| `breadcrumb` | 左上角            | `{ chain: BreadcrumbChainItem[]; drillDownGroupId: ElementId \| null; select: (id: ElementId \| null) => void; exit: () => void }`                           | 自定义分组下钻面包屑导航（提供此插槽时覆盖内置默认面包屑）                                          |
| `toolbar`    | 右上角            | `{ engine: TopoEngineInstance; selection: readonly ElementId[] }`                                                                                            | 画布顶部快捷操作工具栏                                                                              |
| `legend`     | 左下角            | `{ engine: TopoEngineInstance }`                                                                                                                             | 动态图例与过滤面板                                                                                  |
| `minimap`    | 右下角            | `{ engine: TopoEngineInstance }`                                                                                                                             | 鹰眼缩略图导航容器                                                                                  |
| `inspector`  | 右侧              | `{ engine: TopoEngineInstance; selection: readonly ElementId[] }`                                                                                            | 选中元素属性检查器面板                                                                              |
| `popover`    | 跟随选中/悬浮元素 | `{ engine: TopoEngineInstance; targetId: ElementId; world: Point; anchor: Point; worldToScreen: (pt: Point) => Point; screenToWorld: (pt: Point) => Point }` | 自动锚定在单选节点（或悬浮元素）屏幕坐标处的快捷气泡工具条                                          |
| `overlay`    | 全屏叠层          | `{ engine: TopoEngineInstance; worldToScreen: (pt: Point) => Point; screenToWorld: (pt: Point) => Point }`                                                   | 覆盖在画布之上的自由 HUD 容器（默认 `pointer-events: none`，子元素按需开启 `pointer-events: auto`） |

```vue
<TopoView :document="doc">
  <template #tooltip="{ target }">
    <div v-if="target.kind === 'node' && target.id" class="my-tip">
      节点 ID：{{ target.id }}
    </div>
  </template>
  <template #popover="{ targetId }">
    <div class="my-popover">快捷操作：{{ targetId }}</div>
  </template>
  <template #overlay="{ engine, worldToScreen }">
    <div style="position: absolute; right: 12px; bottom: 12px; pointer-events: auto;">
      节点总数：{{ engine.getDocument().graph.nodes.length }}
    </div>
  </template>
</TopoView>
```

## 组件实例方法（Expose）

通过模板引用 `const topoRef = ref<InstanceType<typeof TopoView> | null>(null)` 访问以下方法和只读属性。

### 只读属性

| 属性名             | 类型                         | 说明                                       |
| :----------------- | :--------------------------- | :----------------------------------------- |
| `engine`           | `TopoEngineInstance \| null` | 底层引擎实例（同 `@ready` 参数）           |
| `telemetry`        | `TelemetryCollector`         | 当前生效的性能遥测采集器                   |
| `activeBackend`    | `'webgl2' \| 'canvas2d'`     | 当前实际运行中的渲染后端                   |
| `drillDownGroupId` | `ElementId \| null`          | 当前下钻聚焦的分组 ID，`null` 表示全图视图 |

### `drillDownGroup(groupId)` / `exitDrillDown()`

进入指定分组的下钻视图（仅展示该分组内部元素以及保留的外部跨界连线存根）或退出下钻返回全图：

```ts
topoRef.value?.drillDownGroup('grp-compute');
topoRef.value?.exitDrillDown();
```

### `fitView(opts?)`

将当前所有可见节点和分组自动居中并缩放至完整铺满画布容器。支持可选平滑过渡及本次缩放上下限参数 `ViewportFitOptions`（默认遵循 `initialZoomRange` 与全局 `[minZoom, maxZoom]`）。

```ts
fitView(opts?: ViewportFitOptions): void
```

```ts
topoRef.value?.fitView();
topoRef.value?.fitView({ animate: true, durationMs: 360, easing: 'ease-out', minZoom: 0.5, maxZoom: 1.2, padding: 48 });
```

### `getZoomBounds()`

返回当前生效的全局缩放层级范围 `{ min: number; max: number }`。

### `focusNode(nodeId, targetZoom?, opts?)`

将镜头聚焦定位到指定节点中心，传入 `opts` 时以缓动动画平滑飞行至目标节点。

```ts
focusNode(nodeId: ElementId, targetZoom?: number, opts?: ViewportTransitionOptions): void
```

```ts
topoRef.value?.focusNode('srv-db-01', 1.2, { animate: true, durationMs: 420, easing: 'ease-in-out' });
```

### `setCamera(next, opts?)`

设置画布平移坐标与缩放比例，支持可选平滑过渡。

```ts
setCamera(next: { tx?: number; ty?: number; zoom?: number }, opts?: ViewportTransitionOptions): void
```

```ts
topoRef.value?.setCamera({ tx: 100, ty: 80, zoom: 1.0 }, { animate: true, durationMs: 300 });
```

### `zoomToCenter(targetZoom, opts?)`

以当前画布视口中心为不动点缩放到指定绝对倍率，支持可选平滑过渡。

```ts
zoomToCenter(targetZoom: number, opts?: ViewportTransitionOptions): void
```

```ts
topoRef.value?.zoomToCenter(1.2, { animate: true, durationMs: 240 });
```

### `setRenderer(pref)`

运行时动态切换渲染后端。

```ts
setRenderer(pref: 'auto' | 'webgl2' | 'canvas2d'): void
```

```ts
topoRef.value?.setRenderer('canvas2d');
```

### `requestDelete(ids?)`（删除前二次确认）

按 `confirmDelete` 配置触发删除流程：未传入 `ids` 时删除当前选中元素；返回 `Promise<boolean>` 表示是否真正执行了删除。键盘 `Delete` / `Backspace` 内部同样走此流程。

```ts
requestDelete(ids?: readonly ElementId[]): Promise<boolean>
```

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { TopoView, type DeleteConfirmPayload } from '@kaiyangjs/vue';

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);

// 方式一：启用内置二次确认弹框（可自定义标题/文案/按钮）
const confirmConfig = {
  title: '确认删除拓扑元素',
  message: (p: DeleteConfirmPayload) => `将删除 ${p.nodeIds.length} 个节点、${p.edgeIds.length} 条连线，确认继续？`,
  confirmText: '确认删除',
  cancelText: '再想想',
};

// 方式二：接入第三方 UI 弹框（如 Element Plus / Ant Design Vue）
const customConfirm = async (payload: DeleteConfirmPayload) => {
  return window.confirm(`确定删除 ${payload.ids.length} 个元素吗？`);
};

async function onClickToolbarDelete() {
  const deleted = await topoRef.value?.requestDelete();
  console.log('是否已删除:', deleted);
}
</script>

<template>
  <TopoView
    ref="topoRef"
    :document="doc"
    :confirm-delete="confirmConfig"
    @before-delete="(p) => console.log('准备删除', p)"
    @delete-cancel="(p) => console.log('已取消删除', p)"
  />
</template>
```

### 批量管理连线动画（`removeAnimatedEdges` / `clearAnimatedEdges` / `setAnimatedEdges` / `getAnimatedEdgeIds`）

支持批量去除、清空、设置与查询当前所有动画连线（同时覆盖文档 `edge.attrs.animation`、`:edge-animations` prop 与 `:flow-animation`）：

```ts
removeAnimatedEdges(edgeIds: readonly ElementId[]): ElementId[]
clearAnimatedEdges(): ElementId[]
setAnimatedEdges(configs: Readonly<Record<ElementId, EdgeAnimationConfig | boolean>>): ElementId[]
getAnimatedEdgeIds(): ElementId[]
```

```ts
// 1. 批量为多条连线开启动画并携带序号标签
topoRef.value?.setAnimatedEdges({
  'e-1': { effect: 'comet', order: 1, color: '#38bdf8' },
  'e-2': { effect: 'comet', orderLabel: { text: '02', shape: 'pill', position: 0.45 } },
});

// 2. 批量去除指定连线动画
const removed = topoRef.value?.removeAnimatedEdges(['e-1', 'e-2']);

// 3. 一键清空画布全部动画连线
topoRef.value?.clearAnimatedEdges();
```

> 在无头引擎侧也可直接导入纯函数 `removeEdgeAnimationsFromEngine(engine, edgeIds?)` 与 `setEdgeAnimationsOnEngine(engine, configs)`，单事务提交并支持 `Ctrl/Cmd + Z` 一键撤销。

### 2.5D 立体视角与显隐快捷控制

```ts
setViewMode(mode: '2d' | '2.5d', opts?: { animate?: boolean; config?: Partial<View3DConfig> }): void
getViewProjection(): ViewProjectionState
setElementsVisible(ids: readonly ElementId[], visible: boolean): void
hideElements(ids: readonly ElementId[]): void
showElements(ids: readonly ElementId[]): void
showAllElements(): void
getHiddenElementIds(): { nodes: ElementId[]; groups: ElementId[] }
```

底层引擎同时提供完整显隐控制器 `engine.visibility`（默认从渲染、命中、Zone 分区投影、路径分析、图例统计与布局算法中排除隐藏元素，支持 `includeHidden?: boolean` 显式放开）：

| 方法名                             | 签名                                                    | 说明                                              |
| :--------------------------------- | :------------------------------------------------------ | :------------------------------------------------ |
| `engine.visibility.setVisible`     | `(ids: readonly ElementId[], visible: boolean) => void` | 批量设置节点/分组显隐，隐藏时自动剔除已选隐藏元素 |
| `engine.visibility.hide`           | `(ids: readonly ElementId[]) => void`                   | 快捷隐藏指定节点或分组（支持分组级联隐藏）        |
| `engine.visibility.show`           | `(ids: readonly ElementId[]) => void`                   | 快捷恢复显示指定节点或分组                        |
| `engine.visibility.showAll`        | `() => void`                                            | 一键恢复全部被隐藏的节点与分组                    |
| `engine.visibility.isNodeVisible`  | `(id: ElementId) => boolean`                            | 查询节点当前有效可见性（含祖先分组隐显判定）      |
| `engine.visibility.isGroupVisible` | `(id: ElementId) => boolean`                            | 查询分组当前有效可见性                            |
| `engine.visibility.getHiddenIds`   | `() => { nodes: ElementId[]; groups: ElementId[] }`     | 返回当前所有处于隐藏状态的节点与分组 ID 列表      |

### 剪贴板、对齐分布、旋转、端口与分组绑定

```ts
copy(ids?: readonly ElementId[]): boolean
cut(ids?: readonly ElementId[]): boolean
paste(offset?: Point): boolean
alignNodes(type: AlignType, ids?: readonly ElementId[]): void
distributeNodes(axis: 'horizontal' | 'vertical', ids?: readonly ElementId[], gap?: number): void
rotateNodes(rotation: number, ids?: readonly ElementId[], relative?: boolean): void
setNodePorts(nodeId: ElementId, ports: PortRecord[]): void
bindGroupByBounds(groupId: ElementId, mode?: 'bind' | 'sync' | 'unbind', bounds?: Rect): { added: ElementId[]; removed: ElementId[] } | null
```

- `copy` / `cut` / `paste`：基于跨标签页 `localStorage` 剪贴板（`TopoClipboard`）复制、剪切和粘贴节点、分组、内部连线、端口、旋转角与样式，粘贴自动分配不冲突 ID 并逐次错位偏移。
- `alignNodes` / `distributeNodes`：支持 6 向对齐（`'left' | 'right' | 'top' | 'bottom' | 'center-x' | 'center-y'`）与水平/垂直等距分布（可选固定间距 `gap`）。
- `rotateNodes`：绝对或增量旋转节点（度），与画布顶部旋转手柄（按住 `Shift` 15° 吸附）共用 `node.rotate` 命令。
- `setNodePorts`：批量更新节点的端口集合并自动清理悬空的边端口引用。
- `bindGroupByBounds`：按指定分组当前包围盒（或传入 `bounds`）执行绑定、同步或解绑操作。

### `worldToScreen(pt)` / `screenToWorld(pt)`

在世界坐标与画布局部屏幕坐标之间进行实时换算：

```ts
worldToScreen(world: Point): Point
screenToWorld(screen: Point): Point
```

### `openContextMenuAt(clientX, clientY)`

以编程方式在指定浏览器视口坐标执行空间命中测试并触发 `contextmenu` 事件（适合辅助功能或测试场景）。

```ts
openContextMenuAt(clientX: number, clientY: number): void
```

### `getSceneMetrics()`

返回当前渲染帧的节点数、边数、分组数、空间索引与缓存命中统计。

```ts
getSceneMetrics(): SceneMetrics
```

### `getTelemetrySnapshot()`

返回帧耗时（p50 / p95 / p99）、FPS 及内存水位快照。

```ts
getTelemetrySnapshot(): TelemetrySnapshot
```

### `captureRgbaSnapshot()`

截取当前可见视口的原始 RGBA 像素数据（`{ width, height, rgba: Uint8Array }`）。

```ts
captureRgbaSnapshot(): { width: number; height: number; rgba: Uint8Array } | null
```

### `exportFullGraphPng(opts?)`

使用 `@kaiyangjs/export-png` 的水平条带 + 列切片流式编码器导出整张拓扑图的高清 PNG 二进制数据（不限当前视口，不会 OOM）。

```ts
exportFullGraphPng(opts?: ExportFullGraphPngOptions): Promise<TiledPngExportResult | null>
```

| 参数字段         | 类型     | 默认值            | 说明                                                       |
| :--------------- | :------- | :---------------- | :--------------------------------------------------------- |
| `scale`          | `number` | `2`               | 导出缩放倍率（`1` = 1x，`2` = 2x Retina，`4` = 4x 印刷级） |
| `padding`        | `number` | `48`              | 世界坐标四周留白                                           |
| `watermark`      | `string` | `undefined`       | 右下角水印文字                                             |
| `bandHeight`     | `number` | `512`             | 单次光栅化条带高度（像素）                                 |
| `maxTileWidth`   | `number` | `4096`            | 单瓦片最大宽度（像素）                                     |
| `maxTotalPixels` | `number` | `67108864` (64MP) | 总像素上限，超出时自动钳位 `effectiveScale`                |

```ts
const res = await topoRef.value?.exportFullGraphPng({ scale: 2, watermark: 'Kaiyang' });
if (res) {
  const blob = new Blob([res.png as BlobPart], { type: 'image/png' });
  // 创建 ObjectURL 触发下载
}
```

## Vue 3 Composables（共 8 个）

以下 Composable 函数通过 Vue `provide / inject` 注入，需在 `<TopoView>` 内部插槽（如 `#overlay`、`#toolbar`、`#inspector`）或其子组件中调用：

### `useTopoContext()`

获取完整注入上下文（`TopoProvidedContext`）：

```ts
function useTopoContext(): {
  engine: ShallowRef<TopoEngineInstance | null>;
  selection: ShallowRef<readonly ElementId[]>;
  canUndo: ShallowRef<boolean>;
  canRedo: ShallowRef<boolean>;
  zoom: ShallowRef<number>;
  camera: ShallowRef<TopoCameraSnapshot>;
  hoverTarget: ShallowRef<HitTarget | null>;
  activeLensIds: ShallowRef<readonly string[]>;
  drillDownGroupId: ShallowRef<ElementId | null>;
  themeId: ShallowRef<string>;
  backend: ShallowRef<'webgl2' | 'canvas2d'>;
  worldToScreen: (world: Point) => Point;
  screenToWorld: (screen: Point) => Point;
  fitView: () => void;
};
```

### `useTopoEngine()`

```ts
function useTopoEngine(): ShallowRef<TopoEngineInstance | null>;
```

### `useTopoSelection()`

```ts
function useTopoSelection(): {
  selectedIds: ShallowRef<readonly ElementId[]>;
  clear: () => void;
};
```

### `useTopoHistory()`

```ts
function useTopoHistory(): {
  canUndo: ShallowRef<boolean>;
  canRedo: ShallowRef<boolean>;
  undo: () => ChangeSet | null | undefined;
  redo: () => ChangeSet | null | undefined;
};
```

### `useTopoViewport()`

```ts
function useTopoViewport(): {
  zoom: ShallowRef<number>;
  camera: ShallowRef<TopoCameraSnapshot>;
  worldToScreen: (world: Point) => Point;
  screenToWorld: (screen: Point) => Point;
  fitView: () => void;
};
```

### `useTopoLenses()`

```ts
function useTopoLenses(): {
  activeLensIds: ShallowRef<readonly string[]>;
  set: (spec: VisualLensSpec) => Disposable | undefined;
  remove: (id: string) => boolean;
  setEnabled: (id: string, enabled: boolean) => boolean;
  clear: () => void;
  saveToView: (viewKey?: ViewKey) => void;
  restoreFromView: (viewKey?: ViewKey) => void;
};
```

### `useTopoTheme()`

```ts
function useTopoTheme(): {
  current: ShallowRef<string>;
  apply: (theme: string | ThemeDefinition) => ResolvedTheme | undefined;
};
```

### `useTopoBackend()`

```ts
function useTopoBackend(): ShallowRef<'webgl2' | 'canvas2d'>;
```

```vue
<!-- 在 #overlay 插槽内的自定义工具栏组件中 -->
<script setup lang="ts">
import { useTopoHistory, useTopoViewport, useTopoTheme } from '@kaiyangjs/vue';

const { canUndo, canRedo, undo, redo } = useTopoHistory();
const { zoom, fitView } = useTopoViewport();
const { current: themeId, apply: applyTheme } = useTopoTheme();
</script>
```
