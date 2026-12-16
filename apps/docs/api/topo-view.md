# `@nova-cbb/topo-vue` 组件与 Composables

`@nova-cbb/topo-vue` 提供核心画布组件 `<TopoView>`、8 大工作台具名插槽以及 8 个用于内部插槽或子组件的响应式 Composable 函数。本页参照 AntV X6 / G6 的 API 参考格式，完整列出每个属性、事件、插槽、实例方法与 Composable 的签名与用法。

## `<TopoView>` Props

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `document` | `TopoDocument` | `undefined` | 拓扑文档数据（支持响应式更新；传入新文档时自动触发 `engine.load(doc)`） |
| `engineOptions` | `CreateEngineOptions` | `undefined` | 透传给 `createTopoEngine()` 的初始化选项，用于注入 `domainPacks`、`plugins`、`history` 等 |
| `theme` | `string \| ThemeDefinition` | `'dark'` | 主题 ID（内置 `'dark'` / `'light'`）或自定义 `ThemeDefinition` 对象 |
| `zoneDimension` | `string \| null` | `undefined` | 当前激活的业务分区维度 ID；传入 `null` 切回自由视图 `__none__` |
| `readonly` | `boolean` | `false` | 只读展示模式：禁止拖拽编辑、改线与写事务，保留平移、缩放、选中与悬浮提示 |
| `selection` | `readonly ElementId[]` | `[]` | 当前选中的元素 ID 列表，支持 `v-model:selection` 双向绑定 |
| `lenses` | `readonly VisualLensSpec[]` | `undefined` | 受控呈现镜头列表（纯 JSON 声明式高亮/压暗/附加角标/边流光，自动同步至 `engine.lenses`） |
| `highlightedIds` | `ReadonlySet<ElementId>` | `undefined` | 高亮强调的元素 ID 集合（常用于路径分析、N 跳邻域、Diff 差异结果） |
| `dimmedIds` | `ReadonlySet<ElementId>` | `undefined` | 置灰压暗的元素 ID 集合（常用于动态图例过滤、搜索聚焦） |
| `edgeAnchorMode` | `'edge' \| 'center'` | `'edge'` | 连线端点裁剪策略：`'edge'` 贴节点边框裁剪，`'center'` 连至节点中心 |
| `edgeWidthScale` | `number` | `1` | 全局连线与箭头粗细比例缩放（推荐 `0.4 ~ 3.0`，不修改文档原始线宽） |
| `focusMode` | `boolean` | `false` | 焦点隔离模式：悬停或选中元素时自动高亮 1 跳关联节点与连线并压暗其余元素 |
| `drillDownGroupId` | `ElementId \| null` | `undefined` | 受控分组下钻目标 ID（支持 `v-model:drillDownGroupId`） |
| `flowAnimation` | `FlowAnimationState \| null` | `null` | 多阶段链路流转动画状态配置（见下方类型说明） |
| `nodeAnimations` | `Readonly<Record<ElementId, NodeAnimationConfig>> \| null` | `null` | 独立节点动画映射表（支持 `pulse` / `ripple` / `breathe` / `shake` / `rotate-ring`） |
| `edgeAnimations` | `Readonly<Record<ElementId, EdgeAnimationConfig>> \| null` | `null` | 独立连线动画映射表（支持 `dash-dot` / `dash` / `dot` / `comet` / `pulse` 及双向对流） |
| `interactionMode` | `'select' \| 'pan'` | `'select'` | 左键默认交互模式：`'select'` 框选/拖拽，`'pan'` 拖动画布（按住空格键可临时切为平移） |
| `wheelMode` | `'auto' \| 'zoom' \| 'pan'` | `'auto'` | 滚轮行为：`'auto'` 自动识别触控板双指平移与滚轮缩放，`'zoom'` 始终缩放，`'pan'` 始终平移 |
| `renderer` | `'auto' \| 'webgl2' \| 'canvas2d'` | `'auto'` | 渲染后端偏好：`'auto'` 优先 WebGL2 并在不支持或上下文丢失时平滑降级到 Canvas2D |
| `locale` | `'zh-CN' \| 'en-US' \| string` | `'zh-CN'` | 内置国际化语言标识（当未传入自定义 `i18n` 时生效） |
| `i18n` | `I18nProvider` | `undefined` | 自定义国际化实例（通过 `createI18nProvider()` 创建） |
| `telemetry` | `TelemetryCollector` | `undefined` | 外部传入的性能遥测采集器实例 |
| `lodConfig` | `Partial<LodThresholdConfig>` | `undefined` | 自定义语义 LOD 缩放层级阈值 |
| `autoGroupCollapseOnZoom` | `boolean` | `false` | 是否启用缩放自动折叠分组（依据各分组 `expandPolicy` 的 `collapsePx` / `expandPx` 滞回阈值） |

### 动画类型定义（`FlowAnimationState` / `EdgeAnimationConfig` / `NodeAnimationConfig`）

```ts
export type EdgeAnimationEffect = 'dash-dot' | 'dash' | 'dot' | 'comet' | 'pulse' | 'grow';
export type EdgeAnimationDirection = 'forward' | 'reverse' | 'bidirectional';
export type NodeAnimationEffect = 'pulse' | 'ripple' | 'breathe' | 'shake' | 'rotate-ring';

export interface EdgeAnimationConfig {
  enabled?: boolean;
  effect?: EdgeAnimationEffect;       // 默认 'dash-dot'，'grow' 为逐步延伸流向目标节点
  direction?: EdgeAnimationDirection; // 默认 'forward'
  speed?: number;                     // 默认 1（范围 0.1 ~ 6）
  packetCount?: number;               // 默认 1（范围 1 ~ 6）
  color?: string;
}

export interface NodeAnimationConfig {
  enabled?: boolean;
  effect?: NodeAnimationEffect;       // 默认 'pulse'
  color?: string;
  speed?: number;                     // 默认 1（范围 0.1 ~ 6）
  intensity?: number;                 // 默认 1（范围 0.3 ~ 2）
}

export interface FlowAnimationStep {
  readonly nodeIds: readonly ElementId[];
  readonly edgeIds: readonly ElementId[];
  readonly label?: string;
}

export interface FlowAnimationState {
  readonly active: boolean;
  readonly steps: readonly FlowAnimationStep[];
  /** 当前高亮进行的步骤下标（0-based），-1 表示全链路同时流转 */
  readonly currentStep: number;
  /** 流转光点与脉冲高亮色，默认随主题自适应 */
  readonly color?: string;
  /** 是否开启动画，默认 true */
  readonly animated?: boolean;
  /** 缩小时是否保持参与节点固定视觉尺寸，默认 true */
  readonly keepNodesFixedSize?: boolean;
  /** 开启动画时是否立即放大所有参与步骤的节点，默认 true */
  readonly expandAllStepNodes?: boolean;
  /** 连线动效类型，默认 'dash-dot' */
  readonly effect?: EdgeAnimationEffect;
  /** 连线流动方向，默认 'forward' */
  readonly direction?: EdgeAnimationDirection;
  /** 连线流动速度倍率，默认 1 */
  readonly speed?: number;
  /** 粒子/彗星数量，默认 1 */
  readonly packetCount?: number;
  /** 流转激活节点的动效类型，默认 'pulse' */
  readonly nodeEffect?: NodeAnimationEffect;
}
```

## `<TopoView>` Events

| 事件名 | 回调签名 | 触发时机 |
| :--- | :--- | :--- |
| `ready` | `(engine: TopoEngineInstance) => void` | 引擎创建、文档加载、渲染器初始化及首次 `fitView()` 完成后触发（仅触发一次） |
| `update:selection` | `(ids: readonly ElementId[]) => void` | 点击、框选或程序修改选区时触发（配合 `v-model:selection` 使用） |
| `update:drillDownGroupId` | `(groupId: ElementId \| null) => void` | 进入、切换或退出分组下钻视图时触发（配合 `v-model:drillDownGroupId`） |
| `drill-down-change` | `(groupId: ElementId \| null) => void` | 分组下钻状态变更时触发 |
| `node-click` | `(payload: NodeClickPayload) => void` | 左键单击节点本体或节点角标时触发（`payload.part` 为 `'node'` 或 `'badge'`） |
| `badge-click` | `(payload: BadgeClickPayload) => void` | 左键单击节点角标时触发（携带 `nodeId` 与 `badgeId`） |
| `change` | `(changeSet: ChangeSet) => void` | 任意已提交的文档事务变更后触发 |
| `viewport-change` | `(vp: ViewportState) => void` | 平移、缩放、居中或 LOD 层级切换时触发 |
| `history-change` | `(state: { canUndo: boolean; canRedo: boolean; label?: string }) => void` | 撤销栈或重做栈状态发生变化时触发 |
| `backend-change` | `(info: { kind: 'webgl2' \| 'canvas2d'; reason: string }) => void` | 渲染后端初始化、用户手动切换或 WebGL2 异常降级时触发 |
| `contextmenu` | `(payload: { target: HitTarget; world: Point; screen: Point; client: Point }) => void` | 在画布或元素上右键点击（或调用 `openContextMenuAt`）时触发 |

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
  @ready="engine => console.log('Engine ready:', engine.id)"
  @contextmenu="({ target, client }) => openMyMenu(target, client)"
  @viewport-change="vp => (currentZoom = vp.zoom)"
/>
```

## `<TopoView>` Slots（8 大工作台具名插槽）

所有插槽严格位于画布外围交互层（画布内部保持 100% 零 DOM 渲染）：

| 插槽名 | 定位区域 | 作用域参数 | 说明 |
| :--- | :--- | :--- | :--- |
| `tooltip` | 跟随鼠标 | `{ target: HitTarget; anchor: Point }` | 鼠标悬浮命中节点/边/分组时自动定位渲染的悬浮提示内容 |
| `breadcrumb` | 左上角 | `{ chain: BreadcrumbChainItem[]; drillDownGroupId: ElementId \| null; select: (id: ElementId \| null) => void; exit: () => void }` | 自定义分组下钻面包屑导航（提供此插槽时覆盖内置默认面包屑） |
| `toolbar` | 右上角 | `{ engine: TopoEngineInstance; selection: readonly ElementId[] }` | 画布顶部快捷操作工具栏 |
| `legend` | 左下角 | `{ engine: TopoEngineInstance }` | 动态图例与过滤面板 |
| `minimap` | 右下角 | `{ engine: TopoEngineInstance }` | 鹰眼缩略图导航容器 |
| `inspector` | 右侧 | `{ engine: TopoEngineInstance; selection: readonly ElementId[] }` | 选中元素属性检查器面板 |
| `popover` | 跟随选中/悬浮元素 | `{ engine: TopoEngineInstance; targetId: ElementId; world: Point; anchor: Point; worldToScreen: (pt: Point) => Point; screenToWorld: (pt: Point) => Point }` | 自动锚定在单选节点（或悬浮元素）屏幕坐标处的快捷气泡工具条 |
| `overlay` | 全屏叠层 | `{ engine: TopoEngineInstance; worldToScreen: (pt: Point) => Point; screenToWorld: (pt: Point) => Point }` | 覆盖在画布之上的自由 HUD 容器（默认 `pointer-events: none`，子元素按需开启 `pointer-events: auto`） |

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

| 属性名 | 类型 | 说明 |
| :--- | :--- | :--- |
| `engine` | `TopoEngineInstance \| null` | 底层引擎实例（同 `@ready` 参数） |
| `telemetry` | `TelemetryCollector` | 当前生效的性能遥测采集器 |
| `activeBackend` | `'webgl2' \| 'canvas2d'` | 当前实际运行中的渲染后端 |
| `drillDownGroupId` | `ElementId \| null` | 当前下钻聚焦的分组 ID，`null` 表示全图视图 |

### `drillDownGroup(groupId)` / `exitDrillDown()`

进入指定分组的下钻视图（仅展示该分组内部元素以及保留的外部跨界连线存根）或退出下钻返回全图：

```ts
topoRef.value?.drillDownGroup('grp-compute');
topoRef.value?.exitDrillDown();
```

### `fitView(opts?)`

将当前所有可见节点和分组自动居中并缩放至完整铺满画布容器。支持可选平滑过渡参数 `ViewportTransitionOptions`。

```ts
fitView(opts?: ViewportTransitionOptions): void
```

```ts
topoRef.value?.fitView();
topoRef.value?.fitView({ animate: true, durationMs: 360, easing: 'ease-out' });
```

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

使用 `@nova-cbb/topo-export-png` 的水平条带 + 列切片流式编码器导出整张拓扑图的高清 PNG 二进制数据（不限当前视口，不会 OOM）。

```ts
exportFullGraphPng(opts?: ExportFullGraphPngOptions): Promise<TiledPngExportResult | null>
```

| 参数字段 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `scale` | `number` | `2` | 导出缩放倍率（`1` = 1x，`2` = 2x Retina，`4` = 4x 印刷级） |
| `padding` | `number` | `48` | 世界坐标四周留白 |
| `watermark` | `string` | `undefined` | 右下角水印文字 |
| `bandHeight` | `number` | `512` | 单次光栅化条带高度（像素） |
| `maxTileWidth` | `number` | `4096` | 单瓦片最大宽度（像素） |
| `maxTotalPixels` | `number` | `67108864` (64MP) | 总像素上限，超出时自动钳位 `effectiveScale` |

```ts
const res = await topoRef.value?.exportFullGraphPng({ scale: 2, watermark: 'TopoKit' });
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
}
```

### `useTopoEngine()`

```ts
function useTopoEngine(): ShallowRef<TopoEngineInstance | null>
```

### `useTopoSelection()`

```ts
function useTopoSelection(): {
  selectedIds: ShallowRef<readonly ElementId[]>;
  clear: () => void;
}
```

### `useTopoHistory()`

```ts
function useTopoHistory(): {
  canUndo: ShallowRef<boolean>;
  canRedo: ShallowRef<boolean>;
  undo: () => ChangeSet | null | undefined;
  redo: () => ChangeSet | null | undefined;
}
```

### `useTopoViewport()`

```ts
function useTopoViewport(): {
  zoom: ShallowRef<number>;
  camera: ShallowRef<TopoCameraSnapshot>;
  worldToScreen: (world: Point) => Point;
  screenToWorld: (screen: Point) => Point;
  fitView: () => void;
}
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
}
```

### `useTopoTheme()`

```ts
function useTopoTheme(): {
  current: ShallowRef<string>;
  apply: (theme: string | ThemeDefinition) => ResolvedTheme | undefined;
}
```

### `useTopoBackend()`

```ts
function useTopoBackend(): ShallowRef<'webgl2' | 'canvas2d'>
```

```vue
<!-- 在 #overlay 插槽内的自定义工具栏组件中 -->
<script setup lang="ts">
import { useTopoHistory, useTopoViewport, useTopoTheme } from '@nova-cbb/topo-vue';

const { canUndo, canRedo, undo, redo } = useTopoHistory();
const { zoom, fitView } = useTopoViewport();
const { current: themeId, apply: applyTheme } = useTopoTheme();
</script>
```
