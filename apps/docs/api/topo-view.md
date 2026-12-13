# `@topo/vue` API 参考

`@topo/vue` 是 TopoKit 的官方 Vue 3 组件与组合式 API 封装层。

## `<TopoView>` Props

| Prop | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `document` | `TopoDocument` | `undefined` | 拓扑文档数据 |
| `engineOptions` | `CreateEngineOptions` | `undefined` | 引擎初始化参数（`domainPacks`、`plugins`、`history` 等） |
| `theme` | `string \| ThemeDefinition` | `'ops-dark'` | 主题 ID 或自定义主题定义 |
| `zoneDimension` | `string \| null` | `undefined` | 当前激活的业务分区维度 ID，`null` 为自由视图 |
| `readonly` | `boolean` | `false` | 是否开启只读模式 |
| `selection` | `readonly ElementId[]` | `[]` | 选中元素 ID 列表，支持 `v-model:selection` |
| `highlightedIds` | `ReadonlySet<ElementId>` | `undefined` | 高亮元素集合 |
| `dimmedIds` | `ReadonlySet<ElementId>` | `undefined` | 置灰元素集合 |
| `edgeAnchorMode` | `'edge' \| 'center'` | `'edge'` | 连线端点贴边裁剪或中心连接 |
| `flowAnimation` | `FlowAnimationState \| null` | `null` | 多阶段链路流转动画状态 |
| `interactionMode` | `'select' \| 'pan'` | `'select'` | 默认左键交互模式 |
| `wheelMode` | `'auto' \| 'zoom' \| 'pan'` | `'auto'` | 滚轮与触控板手势策略 |
| `renderer` | `'auto' \| 'webgl2' \| 'canvas2d'` | `'auto'` | 渲染后端选择 |
| `locale` | `'zh-CN' \| 'en-US' \| string` | `'zh-CN'` | 内置界面文案与无障碍播报语言 |
| `i18n` | `I18nProvider` | `undefined` | 自定义外部国际化实例 |
| `telemetry` | `TelemetryCollector` | `undefined` | 自定义外部性能遥测收集器 |
| `lodConfig` | `Partial<LodThresholdConfig>` | `undefined` | 4 级语义 LOD 缩放阈值覆盖 |
| `autoGroupCollapseOnZoom` | `boolean` | `false` | 缩小时是否按分组策略自动折叠 |

## `<TopoView>` Events

| 事件名 | 回调签名 |
| :--- | :--- |
| `ready` | `(engine: TopoEngineInstance) => void` |
| `update:selection` | `(ids: readonly ElementId[]) => void` |
| `change` | `(changeSet: ChangeSet) => void` |
| `viewport-change` | `(vp: ViewportState) => void` |
| `history-change` | `(state: { canUndo: boolean; canRedo: boolean; label?: string }) => void` |
| `backend-change` | `(info: { kind: 'webgl2' | 'canvas2d'; reason: string }) => void` |
| `contextmenu` | `(payload: { target: HitTarget; world: Point; screen: Point; client: Point }) => void` |

## `<TopoView>` Slots

- `tooltip`: `{ target: HitTarget; anchor: Point }`
- `overlay`: `{ engine: TopoEngineInstance }`

## `<TopoView>` Exposed 属性与方法

通过 `const topoRef = ref<InstanceType<typeof TopoView> | null>(null)` 访问：

- `engine`: `TopoEngineInstance | null`（只读 getter）
- `telemetry`: `TelemetryCollector`
- `activeBackend`: `'webgl2' | 'canvas2d'`
- `fitView()`: 自适应居中全部可见图元
- `focusNode(id: ElementId)`: 将视角聚焦到指定节点
- `setCamera(x: number, y: number, zoom: number)`: 直接设置相机参数
- `zoomToCenter(factor: number)`: 以画布中心为锚点按倍率缩放
- `setRenderer(pref: RendererPreference)`: 运行时切换渲染后端
- `openContextMenuAt(clientX: number, clientY: number)`: 编程方式触发右键命中事件
- `getSceneMetrics()`: 返回当前场景图元数量等指标
- `getTelemetrySnapshot()`: 返回 `TelemetrySnapshot`（含帧耗分位统计）
- `captureRgbaSnapshot()`: 捕获当前视口 RGBA 像素快照
- `exportFullGraphPng(opts?: ExportFullGraphPngOptions)`: 异步导出分块流式全图 PNG

## Composables

须在 `<TopoView>` 的 `#overlay` 子组件树内调用：

- `useTopoContext()`: 返回完整注入上下文 `TopoProvidedContext`
- `useTopoEngine()`: 返回 `ShallowRef<TopoEngineInstance | null>`
- `useTopoSelection()`: 返回 `{ selectedIds, clear }`
- `useTopoHistory()`: 返回 `{ canUndo, canRedo, undo, redo }`
- `useTopoViewport()`: 返回 `{ zoom, fitView }`
- `useTopoTheme()`: 返回 `{ current, apply }`
- `useTopoBackend()`: 返回 `ShallowRef<ActiveRenderBackend>`
