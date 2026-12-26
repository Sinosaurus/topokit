# `@kaiyangjs/core` 引擎、事务命令与事件

`@kaiyangjs/core` 是 Kaiyang 的无头图引擎微内核，零 DOM 依赖。你可以直接通过 `<TopoView @ready="engine => ..." />` 获取实例，也可以在 Web Worker 或 Node.js 环境中调用 `createTopoEngine()` 独立运行。

## 创建引擎：`createTopoEngine(options?)`

```ts
function createTopoEngine(options?: CreateEngineOptions): TopoEngineInstance;
```

| 参数字段      | 类型                              | 默认值                                    | 说明                                                          |
| :------------ | :-------------------------------- | :---------------------------------------- | :------------------------------------------------------------ |
| `id`          | `string`                          | `'topo-engine-1'`                         | 引擎唯一标识                                                  |
| `theme`       | `string \| ThemeDefinition`       | `'dark'`                                  | 初始主题 ID 或自定义主题定义                                  |
| `readonly`    | `boolean`                         | `false`                                   | 是否以只读模式启动                                            |
| `history`     | `Partial<HistoryOptions>`         | `{ maxEntries: 200, mergeWindowMs: 300 }` | 撤销栈容量与连续操作合并时间窗                                |
| `domainPacks` | `readonly DomainPackDefinition[]` | `[]`                                      | 注册领域包（包含节点/边模板、分区维度、编码规则、主题与插件） |
| `plugins`     | `readonly PluginRegistration[]`   | `[]`                                      | 额外注册的微内核插件列表                                      |
| `now`         | `() => number`                    | `Date.now`                                | 自定义时钟函数（常用于确定性单测）                            |

```ts
import { createTopoEngine } from '@kaiyangjs/core';
import { itNetPack, createItNetDemoDocument } from '@kaiyangjs/preset-itnet';

const engine = createTopoEngine({
  theme: 'dark',
  domainPacks: [itNetPack],
});
engine.load(createItNetDemoDocument());
```

## 引擎生命周期与文档方法

### `engine.load(doc)`

加载并校验一份完整的 `TopoDocument`。内部会执行深拷贝、合并领域包中的 `zoneDimensions` 与 `encodings`、分组森林无环归一和语义校验（校验失败抛出 `E_SEMANTIC`），并重置历史栈、实时遥测与选区。

```ts
load(doc: TopoDocument): void
```

### `engine.serialize()`

返回当前文档的完整深拷贝 JSON 快照，可直接持久化到后端数据库或文件。

```ts
serialize(): TopoDocument
```

### `engine.getDocument()`

返回当前文档的**零拷贝只读视图**，仅供渲染和只读查询热路径使用，严禁直接修改返回值中的字段（修改请走 `execute` 或 `transaction`）。

```ts
getDocument(): TopoDocument
```

### `engine.setReadonly(readonly)` / `engine.isReadonly()`

动态切换或查询引擎只读状态。只读状态下除 `origin: 'system' | 'external'` 外的写事务均会抛出 `E_COMMAND_VETOED`。

```ts
setReadonly(readonly: boolean): void
isReadonly(): boolean
```

### `engine.getVisibleProjection()`

结合当前折叠分组集合，计算当前可见的节点集、边集、跨组聚合边（`agg:*`）与分组渲染片段。

```ts
getVisibleProjection(): VisibleProjection
```

### `engine.dispose()`

销毁引擎实例：逆序卸载所有插件并调用其 `dispose()`，释放 `liveMetrics`、清空历史栈与所有事件监听器。

```ts
dispose(): void
```

## `engine.execute()` 同步内置命令

`engine.execute(command, payload, opts?)` 是修改图数据的首选入口。所有命令默认包裹为单个原子事务、自动入撤销栈，并广播 `change` 与 `history:change` 事件。

```ts
execute<K extends keyof CommandMap>(
  type: K,
  payload: CommandMap[K]['payload'],
  opts?: ExecuteOptions & { allowMerge?: boolean }
): CommandMap[K]['result']
```

`opts` 可选配置：

| 字段            | 类型                                                                             | 默认值    | 说明                                     |
| :-------------- | :------------------------------------------------------------------------------- | :-------- | :--------------------------------------- |
| `origin`        | `'local' \| 'remote' \| 'history' \| 'layout' \| 'ai' \| 'system' \| 'external'` | `'local'` | 变更来源；`'remote'` 不会进入本地撤销栈  |
| `recordHistory` | `boolean`                                                                        | `true`    | 设为 `false` 可跳过历史栈记录            |
| `preview`       | `boolean`                                                                        | `false`   | 预览事务不广播 `change` 且不入历史栈     |
| `allowMerge`    | `boolean`                                                                        | `false`   | 允许在合并时间窗内与上一条同标签历史合并 |

以下为引擎支持的**全部 24 个同步命令**：

### 图数据增量补丁

#### `'graph.applyPatch'`

一次性批量增删改节点与连线。

```ts
// Payload
{
  upsertNodes?: readonly NodeRecord[];
  removeNodes?: readonly ElementId[];
  upsertEdges?: readonly EdgeRecord[];
  removeEdges?: readonly ElementId[];
  attrsMerge: 'replace' | 'shallow-merge' | 'deep-merge';
  cascade: 'remove-edges' | 'reject'; // 删除节点时级联删关联边或拒绝删除
}
// Return: ChangeSet | null
```

```ts
engine.execute('graph.applyPatch', {
  upsertNodes: [{ id: 'srv-09', type: 'device-card', label: '新业务节点', groupId: null, attrs: { status: 'up' } }],
  removeEdges: ['e-old-1'],
  attrsMerge: 'shallow-merge',
  cascade: 'remove-edges',
});
```

### 节点定位与钉住

#### `'node.move'`

按相对偏移量 `delta` 批量平移节点。

```ts
// Payload: { view?: string; ids: readonly ElementId[]; delta: { x: number; y: number }; snap?: boolean }
// Return: void
engine.execute('node.move', { ids: ['sw-core-01', 'sw-core-02'], delta: { x: 40, y: 0 }, snap: true });
```

#### `'node.setPosition'`

批量设置节点的绝对世界坐标（常用于应用 `@kaiyangjs/layout` 布局结果）。

```ts
// Payload: { view?: string; positions: readonly { id: ElementId; value: [number, number] }[] }
// Return: void
engine.execute('node.setPosition', {
  positions: [
    { id: 'rt-wan-01', value: [200, 120] },
    { id: 'fw-dmz-01', value: [520, 120] },
  ],
});
```

#### `'node.pin'`

为节点设置软钉/硬钉或取消钉住（`pin: null`）。`hard` 钉住的节点在增量布局中保证 0 位移。

```ts
// Payload: { view?: string; ids: readonly ElementId[]; pin: { kind: 'soft' | 'hard'; reason?: string } | null }
// Return: void
engine.execute('node.pin', { ids: ['rt-wan-01'], pin: { kind: 'hard', reason: '核心锚点' } });
```

#### `'node.align'` / `'node.distribute'`

批量对齐或等距分布节点（自动过滤硬钉节点，单事务可撤销）。

```ts
// Payload: { view?: string; ids: readonly ElementId[]; alignment: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' }
engine.execute('node.align', { ids: ['n1', 'n2', 'n3'], alignment: 'left' });

// Payload: { view?: string; ids: readonly ElementId[]; axis: 'horizontal' | 'vertical'; gap?: number }
engine.execute('node.distribute', { ids: ['n1', 'n2', 'n3'], axis: 'horizontal', gap: 60 });
```

#### `'node.rotate'`

设置节点绝对旋转角度或按增量角度旋转（单位：度，规范化至 `[-180, 180]`）。

```ts
// Payload: { ids: readonly ElementId[]; rotation: number; relative?: boolean }
engine.execute('node.rotate', { ids: ['n1'], rotation: 15, relative: true });
```

#### `'node.setPorts'`

批量更新节点的端口集合，并自动清理指向已删除端口的边 `sourcePort` / `targetPort` 引用。

```ts
// Payload: { nodeId: ElementId; ports: readonly PortSpec[] }
engine.execute('node.setPorts', {
  nodeId: 'sw-core-01',
  ports: [
    { id: 'p-top', side: 'top', offset: 0.5 },
    { id: 'p-bottom', side: 'bottom', offset: 0.5 },
  ],
});
```

### 分组管理

#### `'group.create'`

将指定成员节点编入新分组，返回新创建的 `groupId`。

```ts
// Payload: { label?: string; type?: string; members: readonly ElementId[]; parentId?: ElementId | null }
// Return: ElementId
const gid = engine.execute('group.create', {
  label: '核心高可用集群',
  members: ['sw-core-01', 'sw-core-02'],
});
```

#### `'group.addMembers'` / `'group.removeMembers'`

向已有分组追加或移出成员节点。

```ts
// Payload: { groupId: ElementId; members: readonly ElementId[] }
engine.execute('group.addMembers', { groupId: gid, members: ['srv-k8s-01'] });
engine.execute('group.removeMembers', { groupId: gid, members: ['srv-k8s-01'] });
```

#### `'group.reparent'`

修改分组的父分组（内置环检测，防止出现循环嵌套）。

```ts
// Payload: { groupId: ElementId; parentId: ElementId | null }
engine.execute('group.reparent', { groupId: childGroupId, parentId: parentGroupId });
```

#### `'group.dissolve'`

解散分组。`keepChildren: true` 保留子节点并将其提升至父分组；`false` 一并删除子元素。

```ts
// Payload: { groupId: ElementId; keepChildren: boolean }
engine.execute('group.dissolve', { groupId: gid, keepChildren: true });
```

#### `'group.toggle'`

切换分组的展开/折叠/自动策略状态。

```ts
// Payload: { groupId: ElementId; state: 'expanded' | 'collapsed' | 'auto' }
engine.execute('group.toggle', { groupId: gid, state: 'collapsed' });
engine.execute('group.toggle', { groupId: gid, state: 'expanded' });
```

#### `'group.bindByBounds'`

按指定分组包围盒 `bounds` 将盒内未归属/同父级可见节点绑定到分组，或将盒外直属成员移回父级。

```ts
// Payload: { groupId: ElementId; bounds: Rect; mode?: 'bind' | 'unbind' | 'sync'; sizes?: { [nodeId: string]: Size } }
// Return: { added: ElementId[]; removed: ElementId[] }
const res = engine.execute('group.bindByBounds', {
  groupId: 'grp-core',
  bounds: { x: 0, y: 0, width: 400, height: 300 },
  mode: 'sync',
});
```

## 跨会话剪贴板：`TopoClipboard`

`@kaiyangjs/core` 导出零 DOM 的 `TopoClipboard`（配合可注入存储适配器，浏览器侧默认持久化到 `localStorage`），支持跨标签页复制、剪切与粘贴节点/内部连线/样式：

```ts
import { TopoClipboard } from '@kaiyangjs/core';

const clipboard = new TopoClipboard({ storageKey: 'my-topo-clipboard' });
clipboard.copy(engine, ['sw-core-01', 'srv-01']);
const pastedIds = clipboard.paste(engine, { offset: { x: 40, y: 40 } });
```

### 连线路由与重连

#### `'edge.setRoute'`

设置或重置单条连线的路由模式（`auto-curve` / `straight` / `orthogonal` / `manual-bends`）。

```ts
// Payload: { view?: string; edgeId: ElementId; route: EdgeRouteOverride | null }
engine.execute('edge.setRoute', {
  edgeId: 'e-fw1-sw1',
  route: { mode: 'orthogonal', cornerRadius: 6 },
});
```

#### `'edge.reconnect'`

将连线的起点或终点重连到另一个节点（或端口）。

```ts
// Payload: { edgeId: ElementId; end: 'source' | 'target'; nodeId: ElementId; port?: string }
engine.execute('edge.reconnect', { edgeId: 'e-srv1-db', end: 'source', nodeId: 'srv-k8s-02' });
```

### 样式与主题

#### `'style.setOverride'`

为指定元素集合写入或清除单元素样式覆盖。

```ts
// Payload: { ids: readonly ElementId[]; props: StyleProps; merge: boolean }
engine.execute('style.setOverride', {
  ids: ['srv-db-01'],
  props: { stroke: { literal: '#f59e0b' }, strokeWidth: { literal: 2.5 } },
  merge: true,
});
```

#### `'style.assignClass'`

为元素添加、移除或替换声明式样式类。

```ts
// Payload: { ids: readonly ElementId[]; classId: string; mode: 'add' | 'remove' | 'replace' }
engine.execute('style.assignClass', { ids: ['srv-k8s-01'], classId: 'critical-tier', mode: 'add' });
```

#### `'theme.set'`

更新文档持久化的主题引用配置（如 `themeId`、`densityId`、`overridePolicy`）。

```ts
// Payload: Partial<ThemeReference>
engine.execute('theme.set', { themeId: 'light', overridePolicy: 'auto-contrast' });
```

### 渲染层级（Z-Order）

#### `'element.setZOrder'`

调整节点、连线或分组的渲染叠放层级（支持置顶、置底、上移一层、下移一层），所有变更进入撤销栈。

```ts
// Payload: { ids: readonly ElementId[]; action: 'front' | 'back' | 'forward' | 'backward' }
engine.execute('element.setZOrder', { ids: ['sw-core-01'], action: 'front' });
engine.execute('element.setZOrder', { ids: ['grp-compute'], action: 'backward' });
```

### 业务分区与过滤

#### `'zone.switchDimension'`

切换当前激活的业务分区维度（传入 `null` 返回自由视图 `__none__`）。

```ts
// Payload: { dimensionId: string | null }
engine.execute('zone.switchDimension', { dimensionId: 'securityDomain' });
```

#### `'zone.setFrame'`

在当前分区视图下手动设置某个分区泳道的包围框坐标与锁定态。

```ts
// Payload: { zoneKey: string; frame: Rect; locked?: boolean }
engine.execute('zone.setFrame', {
  zoneKey: 'dmz',
  frame: { x: 40, y: 40, width: 420, height: 320 },
  locked: true,
});
```

#### `'filter.set'`

更新文档级别的持久化过滤配置（传 `null` 清除）。

```ts
// Payload: FilterState | null
engine.execute('filter.set', null);
```

## `engine.transaction()` 原子事务与 31 种 `AtomicOp`

当需要在一个可撤销步骤中组合多次修改（例如同时新增节点、连线并设置坐标与路由）时，使用 `engine.transaction(label, fn, opts?)`。

::: warning 注意字段名是 `op`
每条原子操作对象都以 **`op`** 字段区分类型（而非 `kind`），TypeScript 会严格校验每个 `op` 对应的参数结构。
:::

```ts
engine.transaction('add-service-and-link', (apply) => {
  apply({
    op: 'node.add',
    node: { id: 'svc-pay', type: 'device-card', label: '支付节点', groupId: null, attrs: { status: 'up' } },
  });
  apply({
    op: 'position.set',
    view: engine.state.activeView,
    id: 'svc-pay',
    value: [460, 260],
  });
  apply({
    op: 'edge.add',
    edge: {
      id: 'e-core-pay',
      type: 'physical-link',
      source: 'sw-core-01',
      target: 'svc-pay',
      directed: true,
      attrs: {},
    },
  });
});
```

### 全部 31 种 `AtomicOp` 速查表

| 分类                    | `op` 标识                                                                                                                   | 关键字段                                                             |
| :---------------------- | :-------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- |
| **节点**                | `node.add` / `node.remove` / `node.update`                                                                                  | `{ node }` / `{ id }` / `{ id, patch }`                              |
| **连线**                | `edge.add` / `edge.remove` / `edge.update`                                                                                  | `{ edge }` / `{ id }` / `{ id, patch }`                              |
| **分组**                | `group.add` / `group.remove` / `group.update`                                                                               | `{ group }` / `{ id }` / `{ id, patch }`                             |
| **视图几何**            | `position.set` / `pin.set` / `route.set`                                                                                    | `{ view, id, value: Vec2 \| PinState \| EdgeRouteOverride \| null }` |
| **容器框与状态**        | `zoneFrame.set` / `groupFrame.set` / `groupUi.set`                                                                          | `{ view, zoneKey \| id, value }`                                     |
| **视图管理**            | `view.create` / `doc.activeView.set` / `view.layoutSpec.set` / `view.settings.set`                                          | `{ view }` / `{ viewKey }` / `{ view, value }`                       |
| **分区维度**            | `dimension.upsert` / `dimension.remove`                                                                                     | `{ dimension }` / `{ id }`                                           |
| **样式与编码**          | `style.override.set` / `style.class.upsert` / `style.class.remove` / `style.assign` / `encoding.upsert` / `encoding.remove` | 对应样式表字段                                                       |
| **过滤/图例/主题/扩展** | `filter.set` / `legend.set` / `theme.set` / `extension.set`                                                                 | `{ value }` / `{ key, value }`                                       |

## 事件系统（`TopoEventMap`）

通过 `engine.events.on(event, handler)` 订阅引擎事件，返回的 `Disposable` 对象可调用 `.dispose()` 退订；也支持 `engine.events.once(...)` 和 `engine.events.off(...)`。

```ts
const sub = engine.events.on('change', (cs) => {
  console.log(`事务 [${cs.label}] 变更了 ${cs.ops.length} 条原子操作`);
});
// 取消监听
sub.dispose();
```

| 事件名                    | Payload 类型                                                                      | 触发时机                               |
| :------------------------ | :-------------------------------------------------------------------------------- | :------------------------------------- |
| `'change'`                | `ChangeSet`                                                                       | 任意非预览事务提交、撤销或重做后       |
| `'selection:change'`      | `{ ids: readonly ElementId[]; origin: ChangeOrigin }`                             | 选区变化时                             |
| `'viewport:change'`       | `ViewportState`                                                                   | 画布平移、缩放或 LOD 层级改变时        |
| `'element:click'`         | `{ target: HitTarget; world: Point; originalEvent?: unknown }`                    | 单击元素时                             |
| `'element:dblclick'`      | `{ target: HitTarget; world: Point; originalEvent?: unknown }`                    | 双击元素时                             |
| `'element:contextmenu'`   | `{ target: HitTarget; world: Point; originalEvent?: unknown }`                    | 右键元素时                             |
| `'hover:change'`          | `{ target: HitTarget \| null }`                                                   | 鼠标悬浮目标改变时                     |
| `'history:change'`        | `{ canUndo: boolean; canRedo: boolean; label?: string }`                          | 撤销/重做栈变化时                      |
| `'zone:dimension-change'` | `{ from: string \| null; to: string \| null }`                                    | 切换业务分区维度后                     |
| `'group:phase'`           | `{ groupId: ElementId; phase: GroupPhase; control: GroupControl }`                | 分组折叠/展开状态变化时                |
| `'layout:progress'`       | `{ taskId: string; progress: number; stage: string }`                             | 异步布局进度上报                       |
| `'layout:done'`           | `{ taskId: string; durationMs: number }`                                          | 异步布局完成                           |
| `'layout:failed'`         | `{ taskId: string; error: TopoError }`                                            | 异步布局失败                           |
| `'backend:change'`        | `{ from: string; to: string; reason: string }`                                    | 渲染后端切换或降级                     |
| `'theme:change'`          | `{ themeId: string; version: number }`                                            | 主题切换后                             |
| `'lens:change'`           | `{ activeIds: string[] }`                                                         | 运行时呈现镜头增删、启停或从视图恢复后 |
| `'collab:status'`         | `{ status: 'disconnected' \| 'connecting' \| 'syncing' \| 'live' \| 'degraded' }` | 协同连接状态变化                       |
| `'presence:change'`       | `{ peers: readonly PresenceState[] }`                                             | 协同在线成员或光标更新                 |
| `'integrity'`             | `{ report: IntegrityReport }`                                                     | 完整性校验上报                         |
| `'perf:warning'`          | `{ kind: 'frame-budget' \| 'memory' \| 'layout-slow'; detail: string }`           | 帧超时或内存水位告警                   |
| `'error'`                 | `TopoError`                                                                       | 引擎级异常                             |

## 十大子系统 API

### `engine.state`（只读快照查询）

零开销读取当前文档状态（`EngineStateReadonly`）：

- `revision: number` / `activeView: ViewKey`
- `getNode(id)` / `getEdge(id)` / `getGroup(id)`
- `getView(viewKey)`（包含 `positions`、`pinned`、`edgeRoutes`、`groupFrames` 等视图几何状态）
- `edgesOf(nodeId, direction?)` / `childrenOf(groupId)` / `ancestorsOf(groupId)` / `projection()`

### `engine.selection`

- `getIds(): readonly ElementId[]`
- `set(ids: readonly ElementId[], origin?: ChangeOrigin): void`
- `clear(origin?: ChangeOrigin): void`

### `engine.history`

- `canUndo: boolean` / `canRedo: boolean` / `label: string | undefined`
- `undo(): ChangeSet | null` / `redo(): ChangeSet | null` / `clear(): void`

### `engine.theme`

- `getCurrent(): ResolvedTheme`
- `register(def: ThemeDefinition): void`（立即校验 V-11，禁止在主题中混入 `metric.*`）
- `apply(themeIdOrDef: string | ThemeDefinition): ResolvedTheme`

### `engine.viewport`

- `getState(): ViewportState`
- `setState(next: Partial<ViewportState>): void`

### `engine.groups`

- `getPhase(groupId: ElementId): { phase: GroupPhase; control: GroupControl }`
- `getCollapsedIds(): ReadonlySet<ElementId>`
- `syncZoomCollapse(zoom: number, groupWorldWidths: ReadonlyMap<ElementId, number>): boolean`

### `engine.zones`

- `getActiveDimensionId(): string | null`
- `getProjection(): ZoneProjection`

### `engine.liveMetrics`（零历史实时遥测通道）

用于高频监控指标覆盖，与文档事务和撤销栈完全隔离：

| 方法                        | 签名                                                                                                                          | 说明                                                    |
| :-------------------------- | :---------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------ |
| `setNode`                   | `(id: ElementId, metrics: Record<string, unknown>) => void`                                                                   | 更新单个节点的实时指标覆盖                              |
| `setEdge`                   | `(id: ElementId, metrics: Record<string, unknown>) => void`                                                                   | 更新单条连线的实时指标覆盖                              |
| `patch`                     | `(batch: { nodes?: Record<ElementId, Record<string, unknown>>; edges?: Record<ElementId, Record<string, unknown>> }) => void` | 单帧批量推送多个节点/连线指标（推荐用于 2Hz+ 定时推送） |
| `clearNodes` / `clearEdges` | `(ids?: readonly ElementId[]) => void`                                                                                        | 清除指定或全部节点/连线覆盖                             |
| `clearAll`                  | `() => void`                                                                                                                  | 清空所有实时遥测，恢复文档原始属性                      |
| `getNode` / `getEdge`       | `(id: ElementId) => Record<string, unknown> \| undefined`                                                                     | 查询当前生效的指标覆盖                                  |
| `hasData` / `getVersion`    | `() => boolean` / `() => number`                                                                                              | 检查是否存在实时覆盖 / 获取单调递增版本号               |
| `subscribe`                 | `(listener: () => void) => () => void`                                                                                        | 订阅覆盖变更，返回退订函数                              |

### `engine.lenses`（运行时呈现镜头栈）

管理纯 JSON 运行时瞬态呈现镜头，支持按优先级叠加高亮、压暗、附加角标与边流光，并可按需持久化到视图配置：

| 方法                             | 签名                                                                    | 说明                                                       |
| :------------------------------- | :---------------------------------------------------------------------- | :--------------------------------------------------------- |
| `set`                            | `(spec: VisualLensSpec) => Disposable`                                  | 注册或覆盖指定 ID 的镜头，返回 `Disposable` 便于自动清理   |
| `remove` / `setEnabled`          | `(id: string) => boolean` / `(id: string, enabled: boolean) => boolean` | 移除镜头或动态启停                                         |
| `get` / `list` / `getActive`     | `() => VisualLensSpec \| readonly VisualLensSpec[]`                     | 查询单个、全部或当前已启用的镜头列表                       |
| `clear`                          | `() => void`                                                            | 清空当前所有运行时镜头                                     |
| `compose`                        | `() => ComposedLensState`                                               | 将当前激活镜头按 `priority` 合并计算节点/边生效态          |
| `saveToView` / `restoreFromView` | `(viewKey?: ViewKey) => void`                                           | 将镜头栈序列化写入 `ViewSettings.savedLenses` 或从视图恢复 |

### `engine.plugins`（微内核插件宿主）

通过 `engineOptions.plugins` 注册符合 `TopoPluginDefinition` 的插件，支持 `dependsOn` Kahn 拓扑排序与 `enforce` 分级，并在 `setup(ctx)` 中提供 **11 大扩展点**：

- **基础扩展点**：`templates`（节点/边模板）、`icons`（矢量图标）、`commands`（自定义命令）、`layouts`（自定义布局）、`renderLayers`（自定义渲染阶段层）、`contextMenu`（右键菜单项）、`validators`（文档语义校验器）
- **新增可扩展呈现与事务扩展点**：
  - `ctx.zoneResolvers.register('scope/name', fn)`：注册自定义分区归属解析器
  - `ctx.filterFns.register(name, fn)`：注册自定义过滤谓词函数（配合 `FilterExpr` 的 `{ op: 'fn', name, args }`）
  - `ctx.bindingMappers.register(name, fn)`：注册自定义数据绑定转换函数
  - `ctx.txHooks.registerLocal(id, hook)`：注册本地事务钩子（仅对 `origin === 'local'` 生效，可调用 `ctx.veto(reason)` 否决并回滚，或调用 `ctx.apply(op)` 同事务联动追加操作，严禁拦截远端协同与 Undo 回放）

```ts
export interface TopoPluginDefinition<TOptions = unknown, TApi = unknown> {
  readonly name: string;
  readonly version: string;
  readonly dependsOn?: readonly string[];
  /** 加载顺序：'pre' 先于默认插件执行，'post' 最后执行 */
  readonly enforce?: 'pre' | 'normal' | 'post';
  setup(ctx: PluginSetupContext, options?: TOptions): TApi;
  teardown?(): void;
}
```

## 拓扑 Diff：`diffDocuments()`

`@kaiyangjs/core` 内置纯函数版本对比工具与插件封装：

```ts
function diffDocuments(
  baseDoc: TopoDocument,
  targetDoc: TopoDocument,
  options?: {
    includeGeometry?: boolean; // 默认 false，是否将坐标变化计为 modified
    geometryEpsilon?: number; // 坐标容差（默认 0.5）
    ignoreAttrKeys?: readonly string[];
    viewKey?: string;
  }
): TopologyDiffResult;
```

返回值 `TopologyDiffResult` 结构：

- `nodes: ElementDiffEntry<NodeRecord>[]`（每项含 `id`、`status: 'added' | 'removed' | 'modified' | 'unchanged'`、`changedFields`）
- `edges: ElementDiffEntry<EdgeRecord>[]`
- `groups: ElementDiffEntry<GroupRecord>[]`
- `nodeStatusById` / `edgeStatusById` / `groupStatusById`（快速按 ID 查询状态）
- `summary`: `{ addedNodes, removedNodes, modifiedNodes, addedEdges, removedEdges, modifiedEdges, addedGroups, removedGroups, modifiedGroups }`
