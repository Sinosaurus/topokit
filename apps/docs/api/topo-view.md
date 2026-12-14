# `@nova-cbb/topo-vue` 组件与 Composables

`@nova-cbb/topo-vue` 提供核心画布组件 `<TopoView>` 以及 7 个用于内部插槽或子组件的响应式 Composable 函数。本页参照 AntV X6 / G6 的 API 参考格式，完整列出每个属性、事件、插槽、实例方法与 Composable 的签名与用法。

## `<TopoView>` Props

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `document` | `TopoDocument` | `undefined` | 拓扑文档数据（支持响应式更新；传入新文档时自动触发 `engine.load(doc)`） |
| `engineOptions` | `CreateEngineOptions` | `undefined` | 透传给 `createTopoEngine()` 的初始化选项，用于注入 `domainPacks`、`plugins`、`history` 等 |
| `theme` | `string \| ThemeDefinition` | `'ops-dark'` | 主题 ID（内置 `'ops-dark'` / `'light'`）或自定义 `ThemeDefinition` 对象 |
| `zoneDimension` | `string \| null` | `undefined` | 当前激活的业务分区维度 ID；传入 `null` 切回自由视图 `__none__` |
| `readonly` | `boolean` | `false` | 只读展示模式：禁止拖拽编辑、改线与写事务，保留平移、缩放、选中与悬浮提示 |
| `selection` | `readonly ElementId[]` | `[]` | 当前选中的元素 ID 列表，支持 `v-model:selection` 双向绑定 |
| `highlightedIds` | `ReadonlySet<ElementId>` | `undefined` | 高亮强调的元素 ID 集合（常用于路径分析、N 跳邻域、Diff 差异结果） |
| `dimmedIds` | `ReadonlySet<ElementId>` | `undefined` | 置灰压暗的元素 ID 集合（常用于动态图例过滤、搜索聚焦） |
| `edgeAnchorMode` | `'edge' \| 'center'` | `'edge'` | 连线端点裁剪策略：`'edge'` 贴节点边框裁剪，`'center'` 连至节点中心 |
| `flowAnimation` | `FlowAnimationState \| null` | `null` | 多阶段链路流转动画状态配置（见下方类型说明） |
| `interactionMode` | `'select' \| 'pan'` | `'select'` | 左键默认交互模式：`'select'` 框选/拖拽，`'pan'` 拖动画布（按住空格键可临时切为平移） |
| `wheelMode` | `'auto' \| 'zoom' \| 'pan'` | `'auto'` | 滚轮行为：`'auto'` 自动识别触控板双指平移与滚轮缩放，`'zoom'` 始终缩放，`'pan'` 始终平移 |
| `renderer` | `'auto' \| 'webgl2' \| 'canvas2d'` | `'auto'` | 渲染后端偏好：`'auto'` 优先 WebGL2 并在不支持或上下文丢失时平滑降级到 Canvas2D |
| `locale` | `'zh-CN' \| 'en-US' \| string` | `'zh-CN'` | 内置国际化语言标识（当未传入自定义 `i18n` 时生效） |
| `i18n` | `I18nProvider` | `undefined` | 自定义国际化实例（通过 `createI18nProvider()` 创建） |
| `telemetry` | `TelemetryCollector` | `undefined` | 外部传入的性能遥测采集器实例 |
| `lodConfig` | `Partial<LodThresholdConfig>` | `undefined` | 自定义语义 LOD 缩放层级阈值 |
| `autoGroupCollapseOnZoom` | `boolean` | `false` | 是否启用缩放自动折叠分组（依据各分组 `expandPolicy` 的 `collapsePx` / `expandPx` 滞回阈值） |

### `FlowAnimationState` 类型定义

```ts
export interface FlowAnimationStep {
  readonly nodeIds: readonly ElementId[];
  readonly edgeIds: readonly ElementId[];
  readonly label?: string;
}

export interface FlowAnimationState {
  readonly active: boolean;
  readonly steps: readonly FlowAnimationStep[];
  /** 当前高亮进行的步骤下标（0-based） */
  readonly currentStep: number;
  /** 流转光点与脉冲高亮色，默认跟随主题 accent */
  readonly color?: string;
  /** 是否开启流动虚线动画，默认 true */
  readonly animated?: boolean;
  /** 放大时是否保持参与节点固定视觉尺寸 */
  readonly keepNodesFixedSize?: boolean;
}
```

## `<TopoView>` Events

| 事件名 | 回调签名 | 触发时机 |
| :--- | :--- | :--- |
| `ready` | `(engine: TopoEngineInstance) => void` | 引擎创建、文档加载、渲染器初始化及首次 `fitView()` 完成后触发（仅触发一次） |
| `update:selection` | `(ids: readonly ElementId[]) => void` | 点击、框选或程序修改选区时触发（配合 `v-model:selection` 使用） |
| `change` | `(changeSet: ChangeSet) => void` | 任意已提交的文档事务变更后触发 |
| `viewport-change` | `(vp: ViewportState) => void` | 平移、缩放、居中或 LOD 层级切换时触发 |
| `history-change` | `(state: { canUndo: boolean; canRedo: boolean; label?: string }) => void` | 撤销栈或重做栈状态发生变化时触发 |
| `backend-change` | `(info: { kind: 'webgl2' \| 'canvas2d'; reason: string }) => void` | 渲染后端初始化、用户手动切换或 WebGL2 异常降级时触发 |
| `contextmenu` | `(payload: { target: HitTarget; world: Point; screen: Point; client: Point }) => void` | 在画布或元素上右键点击（或调用 `openContextMenuAt`）时触发 |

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

## `<TopoView>` Slots

| 插槽名 | 作用域参数 | 说明 |
| :--- | :--- | :--- |
| `tooltip` | `{ target: HitTarget; anchor: Point }` | 鼠标悬浮命中节点/边/分组时自动定位渲染的悬浮提示内容 |
| `overlay` | `{ engine: TopoEngineInstance }` | 覆盖在画布之上的自定义 HUD 容器（如自定义工具栏、鹰眼小地图、状态浮层；默认 `pointer-events: none`，子元素按需开启 `pointer-events: auto`） |

```vue
<TopoView :document="doc">
  <template #tooltip="{ target }">
    <div v-if="target.kind === 'node' && target.id" class="my-tip">
      节点 ID：{{ target.id }}
    </div>
  </template>
  <template #overlay="{ engine }">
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

### `fitView(padding?)`

将当前所有可见节点和分组自动居中并缩放至完整铺满画布容器。

```ts
fitView(padding?: number): void
```

| 参数 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `padding` | `number` | `48` | 四周留白像素值 |

```ts
topoRef.value?.fitView(64);
```

### `focusNode(nodeId, targetZoom?)`

将镜头平滑聚焦定位到指定节点中心。

```ts
focusNode(nodeId: ElementId, targetZoom?: number): void
```

| 参数 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `nodeId` | `ElementId` | 必填 | 目标节点 ID |
| `targetZoom` | `number` | 保持当前缩放（若过小则提升） | 目标缩放倍率 |

```ts
topoRef.value?.focusNode('srv-db-01', 1.2);
```

### `setCamera(next)`

直接设置画布平移坐标与缩放比例。

```ts
setCamera(next: { tx?: number; ty?: number; zoom?: number }): void
```

```ts
topoRef.value?.setCamera({ tx: 100, ty: 80, zoom: 1.0 });
```

### `zoomToCenter(factor)`

以当前画布视口中心为基准点按倍率缩放。

```ts
zoomToCenter(factor: number): void
```

```ts
topoRef.value?.zoomToCenter(1.2); // 放大 20%
topoRef.value?.zoomToCenter(0.8); // 缩小 20%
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

## Vue 3 Composables

以下 Composable 函数通过 Vue `provide / inject` 注入，需在 `<TopoView>` 内部插槽（如 `#overlay`）或其子组件中调用：

### `useTopoContext()`

获取完整注入上下文（`TopoProvidedContext`）：

```ts
function useTopoContext(): {
  engine: ShallowRef<TopoEngineInstance | null>;
  selection: ShallowRef<readonly ElementId[]>;
  canUndo: ShallowRef<boolean>;
  canRedo: ShallowRef<boolean>;
  zoom: ShallowRef<number>;
  themeId: ShallowRef<string>;
  backend: ShallowRef<'webgl2' | 'canvas2d'>;
  fitView: (padding?: number) => void;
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
  fitView: (padding?: number) => void;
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
