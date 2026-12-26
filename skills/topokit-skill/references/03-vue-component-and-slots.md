# 03. `@kaiyangjs/vue` 组件、插槽、Composables 与核心交互特性（Kaiyang 1.0.0-beta.0）

## `<TopoView>` 全部 32 个 Props

| 属性名                    | 类型                                                     | 默认值            | 说明                                                                                         |
| :------------------------ | :------------------------------------------------------- | :---------------- | :------------------------------------------------------------------------------------------- |
| `document`                | `TopoDocument`                                           | `undefined`       | 拓扑文档数据；传入新对象时自动触发 `engine.load(doc)`                                        |
| `engineOptions`           | `CreateEngineOptions`                                    | `undefined`       | 透传给 `createTopoEngine()`（用于传入 `domainPacks`、`plugins`、`history` 等）               |
| `theme`                   | `string \| ThemeDefinition`                              | `'dark'`          | 内置主题 `'dark'` / `'light'` 或自定义 `ThemeDefinition`                                     |
| `zoneDimension`           | `string \| null`                                         | `undefined`       | 当前激活业务分区维度 ID；`null` 切回自由视图 `__none__`                                      |
| `readonly`                | `boolean`                                                | `false`           | 只读模式：禁止拖拽编辑与改线，保留平移、缩放、选中与悬浮提示                                 |
| `selection`               | `readonly ElementId[]`                                   | `[]`              | 受控选区列表（支持 `v-model:selection`）                                                     |
| `lenses`                  | `readonly VisualLensSpec[]`                              | `undefined`       | 受控呈现镜头栈（按 `priority` 正交叠加，推荐替代 `highlightedIds`/`dimmedIds`）              |
| `highlightedIds`          | `ReadonlySet<ElementId>`                                 | `undefined`       | 已弃用快捷高亮集合，新需求请改用 `lenses`                                                    |
| `dimmedIds`               | `ReadonlySet<ElementId>`                                 | `undefined`       | 已弃用快捷压暗集合，新需求请改用 `lenses`                                                    |
| `edgeAnchorMode`          | `'edge' \| 'center'`                                     | `'edge'`          | `'edge'` 贴节点边框裁剪（箭头完整可见）；`'center'` 指向节点中心                             |
| `edgeWidthScale`          | `number`                                                 | `1`               | 全局连线与箭头线宽缩放倍率（推荐 `0.4 ~ 3.0`）                                               |
| `focusMode`               | `boolean`                                                | `false`           | 焦点隔离：悬停或选中节点时高亮 1 跳邻居并压暗其余元素                                        |
| `flowAnimation`           | `FlowAnimationState \| null`                             | `null`            | 多步骤链路流转动画配置                                                                       |
| `nodeAnimations`          | `Record<ElementId, NodeAnimationConfig> \| null`         | `null`            | 节点独立动效：`'pulse' \| 'ripple' \| 'breathe' \| 'shake' \| 'rotate-ring'`                 |
| `edgeAnimations`          | `Record<ElementId, EdgeAnimationConfig> \| null`         | `null`            | 连线独立动效：`'dash-dot' \| 'dash' \| 'dot' \| 'comet' \| 'pulse' \| 'grow'` + `orderLabel` |
| `interactionMode`         | `'select' \| 'pan' \| 'connect'`                         | `'select'`        | 左键默认交互模式（任意模式下按住 `Space` 或中键均可临时平移）                                |
| `connectable`             | `boolean`                                                | `false`           | 开启后悬停/选中节点显示四向端口手柄，支持拖拽创建连线                                        |
| `defaultEdgeType`         | `string`                                                 | `'physical-link'` | 手动拖拽创建连线时的默认边类型                                                               |
| `defaultEdgeDirected`     | `boolean`                                                | `true`            | 手动拖拽创建连线时默认是否有向边                                                             |
| `wheelMode`               | `'auto' \| 'zoom' \| 'pan'`                              | `'auto'`          | `'auto'` 自动区分触控板双指平移与滚轮/捏合缩放                                               |
| `renderer`                | `'auto' \| 'webgl2' \| 'canvas2d'`                       | `'auto'`          | 双后端策略：`'auto'` 优先 WebGL2，异常时平滑降级到 Canvas2D                                  |
| `locale`                  | `'zh-CN' \| 'en-US' \| string`                           | `'zh-CN'`         | 内置国际化语言标识                                                                           |
| `i18n`                    | `I18nProvider`                                           | `undefined`       | 自定义国际化实例（通过 `createI18nProvider` 创建）                                           |
| `telemetry`               | `TelemetryCollector`                                     | `undefined`       | 外部性能遥测采集器                                                                           |
| `lodConfig`               | `Partial<LodThresholdConfig>`                            | `undefined`       | 自定义 4 档语义 LOD 缩放阈值                                                                 |
| `macroConstellation`      | `boolean \| MacroConstellationConfig`                    | `false`           | 宏观星图大数据模式：L0 聚簇气泡 + 跨簇边捆绑 + 密度衰减 + 故障逃逸信标                       |
| `autoGroupCollapseOnZoom` | `boolean`                                                | `false`           | 随缩放自动触发分组折叠/展开滞回状态机                                                        |
| `drillDownGroupId`        | `ElementId \| null`                                      | `undefined`       | 受控分组下钻 ID（支持 `v-model:drillDownGroupId`）                                           |
| `confirmDelete`           | `boolean \| DeleteConfirmConfig \| ConfirmDeleteHandler` | `false`           | 删除节点/连线前的二次确认弹框或异步回调                                                      |
| `minZoom`                 | `number`                                                 | `0.08`            | 全局最小缩放层级（类地图 `minZoom`）                                                         |
| `maxZoom`                 | `number`                                                 | `3.5`             | 全局最大缩放层级（类地图 `maxZoom`，动态修改时即时钳位）                                     |
| `initialZoomRange`        | `[number, number] \| { min?: number; max?: number }`     | `undefined`       | 默认进入 / `fitView` 的最小最大缩放范围（自动收敛于 `[minZoom, maxZoom]` 内）                |
| `defaultZoom`             | `number`                                                 | `undefined`       | 默认进入时的初始缩放层级（居中图内容并应用该倍率）                                           |
| `viewMode`                | `'2d' \| '2.5d'`                                         | `'2d'`            | 视图投影模式：平面 2D 或等轴测倾斜 2.5D（支持 `v-model:viewMode`）                           |
| `view3dConfig`            | `Partial<View3DConfig> \| null`                          | `undefined`       | 2.5D 参数（`pitch`、`yaw`、`nodeElevation`、`groupExtrusion`、`arcLift`、`billboardNodes`）  |

## `<TopoView>` 全部 19 个事件（Emits）

- `@ready(engine: TopoEngineInstance)` - 引擎创建、文档加载与首帧就绪后触发（仅一次）。
- `@update:selection(ids)` / `@update:drillDownGroupId(groupId)` / `@drill-down-change(groupId)`。
- `@node-click(NodeClickPayload)` - `{ nodeId, part: 'node' | 'badge', badgeId: string | null, target, world, screen, modifiers, nativeEvent }`。
- `@badge-click(BadgeClickPayload)` - `{ nodeId, badgeId, target, world, screen, modifiers, nativeEvent }`。
- `@edge-create(EdgeCreatePayload)` - 在 `connectable` 或 `interactionMode="connect"` 下拖拽完成连线创建时触发。
- `@change(ChangeSet)` / `@viewport-change(ViewportState)` / `@history-change({ canUndo, canRedo, label? })` / `@backend-change({ kind, reason })`。
- `@contextmenu({ target, world, screen, client })`。
- `@update:edgeAnimations(next)` / `@update:flowAnimation(next)` / `@animations-removed({ edgeIds })`。
- `@before-delete(DeleteConfirmPayload)` / `@delete-cancel(DeleteConfirmPayload)`。
- `@update:viewMode(mode)` / `@view-mode-change(mode)`。

## `<TopoView>` 全部 8 个工作台具名插槽（零 DOM 画布外围）

| 插槽名        | 定位区域                                     | 作用域参数                                                                                                                         |
| :------------ | :------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| `#tooltip`    | 跟随鼠标                                     | `{ target: HitTarget; anchor: Point }`                                                                                             |
| `#breadcrumb` | 左上角                                       | `{ chain: BreadcrumbChainItem[]; drillDownGroupId: ElementId \| null; select: (id: ElementId \| null) => void; exit: () => void }` |
| `#toolbar`    | 右上角                                       | `{ engine: TopoEngineInstance; selection: readonly ElementId[] }`                                                                  |
| `#legend`     | 左下角                                       | `{ engine: TopoEngineInstance }`                                                                                                   |
| `#minimap`    | 右下角                                       | `{ engine: TopoEngineInstance }`                                                                                                   |
| `#inspector`  | 右侧                                         | `{ engine: TopoEngineInstance; selection: readonly ElementId[] }`                                                                  |
| `#popover`    | 锚定在选中/悬浮元素处                        | `{ engine, targetId, world, anchor, worldToScreen, screenToWorld }`                                                                |
| `#overlay`    | 全屏 HUD 叠层（默认 `pointer-events: none`） | `{ engine, worldToScreen, screenToWorld }`                                                                                         |

## `<TopoView>` 实例暴露方法（`topoRef.value`）

- **只读属性**：`engine`、`telemetry`、`activeBackend`、`drillDownGroupId`、`viewMode`。
- **视口与坐标换算**：
  - `fitView(opts?: ViewportFitOptions)`，其中 `ViewportFitOptions = { animate?: boolean; durationMs?: number; easing?: 'linear' | 'ease-out' | 'ease-in-out'; minZoom?: number; maxZoom?: number; padding?: number }`
  - `focusNode(nodeId, targetZoom?, opts?: ViewportTransitionOptions)`
  - `setCamera(next: { tx?: number; ty?: number; zoom?: number }, opts?)`
  - `zoomToCenter(targetZoom, opts?)`
  - `getZoomBounds(): { min: number; max: number }`
  - `worldToScreen(world: Point): Point` / `screenToWorld(screen: Point): Point`
- **2.5D 立体视图**：`setViewMode('2d' | '2.5d', opts?: { animate?: boolean; config?: Partial<View3DConfig> })`、`getViewProjection()`。
- **分组与显隐**：`drillDownGroup(groupId | null)`、`exitDrillDown()`、`setElementsVisible(ids, visible)`、`hideElements(ids)`、`showElements(ids)`、`showAllElements()`、`getHiddenElementIds()`。
- **连线动画批量管理**：`setAnimatedEdges(configs)`、`removeAnimatedEdges(edgeIds)`、`clearAnimatedEdges()`、`getAnimatedEdgeIds()`。
- **删除与右键菜单**：`requestDelete(ids?): Promise<boolean>`、`openContextMenuAt(clientX, clientY)`。
- **渲染器、指标与光栅导出**：`setRenderer(pref)`、`getSceneMetrics()`、`getTelemetrySnapshot()`、`captureRgbaSnapshot()`、`exportFullGraphPng(opts?: ExportFullGraphPngOptions)`。

## 全部 8 个 Vue 3 Composables（用于 `<TopoView>` 内部插槽或子组件）

从 `@kaiyangjs/vue` 导入：

- `useTopoContext()` -> `{ engine, selection, canUndo, canRedo, zoom, camera, hoverTarget, activeLensIds, drillDownGroupId, themeId, backend, worldToScreen, screenToWorld, fitView }`
- `useTopoEngine()` -> `ShallowRef<TopoEngineInstance | null>`
- `useTopoSelection()` -> `{ selectedIds, clear }`
- `useTopoHistory()` -> `{ canUndo, canRedo, undo, redo }`
- `useTopoViewport()` -> `{ zoom, camera, worldToScreen, screenToWorld, fitView }`
- `useTopoLenses()` -> `{ activeLensIds, set, remove, setEnabled, clear, saveToView, restoreFromView }`
- `useTopoTheme()` -> `{ current, apply }`
- `useTopoBackend()` -> `ShallowRef<'webgl2' | 'canvas2d'>`

## 核心特性完整类型定义

### 1. 连线/节点/流转动画与序号标签

```ts
export interface EdgeAnimationOrderLabelConfig {
  text: number | string;
  position?: number | 'start' | 'center' | 'end'; // 默认 0.5
  offset?: number | Point;
  background?: string;
  color?: string;
  borderColor?: string;
  borderWidth?: number;
  fontSize?: number;
  shape?: 'circle' | 'pill' | 'rounded'; // 默认 'circle'
  radius?: number; // 默认 10
}

export interface EdgeAnimationConfig {
  enabled?: boolean;
  effect?: 'dash-dot' | 'dash' | 'dot' | 'comet' | 'pulse' | 'grow';
  direction?: 'forward' | 'reverse' | 'bidirectional';
  speed?: number; // 0.1 ~ 6
  packetCount?: number; // 1 ~ 6
  color?: string;
  order?: number | string;
  orderLabel?: number | string | EdgeAnimationOrderLabelConfig;
}

export interface NodeAnimationConfig {
  enabled?: boolean;
  effect?: 'pulse' | 'ripple' | 'breathe' | 'shake' | 'rotate-ring';
  color?: string;
  speed?: number; // 0.1 ~ 6
  intensity?: number; // 0.3 ~ 2
}

export interface FlowAnimationState {
  active: boolean;
  steps: ReadonlyArray<{
    nodeIds: readonly ElementId[];
    edgeIds: readonly ElementId[];
    label?: string;
    orderLabel?: number | string;
    edgeOrderLabels?: Readonly<Record<ElementId, number | string | EdgeAnimationOrderLabelConfig>>;
  }>;
  currentStep: number; // -1 表示全链路同时流转
  color?: string;
  animated?: boolean;
  showEdgeOrder?: boolean;
  keepNodesFixedSize?: boolean;
  expandAllStepNodes?: boolean;
  effect?: EdgeAnimationConfig['effect'];
  direction?: EdgeAnimationConfig['direction'];
  speed?: number;
  packetCount?: number;
  nodeEffect?: NodeAnimationConfig['effect'];
}
```

`@kaiyangjs/vue` 同时导出无头动画管理函数（单事务可撤销）：

- `setEdgeAnimationsOnEngine(engine, configs)`
- `removeEdgeAnimationsFromEngine(engine, edgeIds?)`（省略第二参数则清空全部动画线）

### 2. 删除前二次确认（`confirmDelete`）

- `confirmDelete: true` - 启用内置确认弹框。
- `confirmDelete: { title?, message?: string | ((payload: DeleteConfirmPayload) => string), confirmText?, cancelText? }` - 自定义文案与按钮。
- `confirmDelete: async (payload: DeleteConfirmPayload) => boolean` - 接入 Element Plus / Ant Design Vue 等自定义弹框。
- `DeleteConfirmPayload`：`{ ids, nodeIds, edgeIds, groupIds }`。

### 3. 2.5D 等轴测立体视图（`View3DConfig`）

默认值 `DEFAULT_VIEW_3D_CONFIG`：`{ mode: '2d', pitch: 46, yaw: -22, nodeElevation: 14, groupExtrusion: 12, arcLift: 52, billboardNodes: true }`。
导出投影辅助函数：`resolveViewProjection`、`projectWorldToScreen`、`unprojectScreenToWorld`、`computeProjectedFitCamera`。

### 4. 宏观星图模式（`MacroConstellationConfig`）

```ts
export interface MacroConstellationConfig {
  enabled?: boolean; // 默认 true
  minNodeCount?: number; // 默认 0
  bundleStrength?: number; // 0 ~ 0.9，默认 0.62
  adaptiveEdgeAlpha?: boolean; // 默认 true
  showClusterBubbles?: boolean; // 默认 true
  enableVisualEscape?: boolean; // 默认 true
  maxEscapeLabels?: number; // 默认 18，上限 80
  alertAttrKeys?: readonly string[]; // 默认 ['severity', 'status', 'alertLevel']
  hubMinDegree?: number; // 默认 8
}
```
