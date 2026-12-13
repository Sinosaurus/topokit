# `@topo/core` API 参考

`@topo/core` 是零 DOM 的拓扑微内核，负责文档状态、可逆原子事务、撤销/重做栈、主题、实时遥测与插件宿主。

## 创建引擎：`createTopoEngine(options?)`

```ts
import { createTopoEngine, type CreateEngineOptions } from '@topo/core';

const engine = createTopoEngine({
  id: 'my-engine',
  theme: 'ops-dark',
  readonly: false,
  domainPacks: [],
  plugins: [],
});
```

### `CreateEngineOptions`

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `string?` | 引擎实例唯一标识 |
| `theme` | `string \| ThemeDefinition?` | 初始主题 ID 或自定义主题对象 |
| `readonly` | `boolean?` | 初始只读模式开关 |
| `history` | `Partial<HistoryOptions>?` | 历史栈深度与合并窗口配置 |
| `domainPacks` | `readonly DomainPackDefinition[]?` | 领域包列表（模板、图标、编码、分区维度） |
| `plugins` | `readonly PluginRegistration[]?` | 微内核插件列表 |

## `TopoEngineInstance` 核心成员

### 文档与生命周期

- `engine.load(doc: TopoDocument)`: 校验并加载完整文档（自动规范化分组森林并重置历史栈）
- `engine.serialize(): TopoDocument`: 返回深拷贝的可序列化文档快照
- `engine.getDocument(): TopoDocument`: 返回零拷贝只读文档视图（仅供查询与渲染热路径使用，切勿直接修改）
- `engine.getVisibleProjection()`: 返回当前折叠状态下的可见节点、可见边与跨分区分组片段
- `engine.setReadonly(ro: boolean)` / `engine.isReadonly()`: 切换/查询只读态
- `engine.dispose()`: 释放插件、遥测通道、历史栈与事件监听

### 命令与事务

- `engine.execute(commandType, payload, opts?)`: 执行内置语义命令（单步事务，默认计入历史栈）
- `engine.transaction(label, (apply, ctx) => T, opts?)`: 将多个 `AtomicOp` 打包为单个原子可撤销事务

常用命令与原子操作速查：

| 类型 | 用途 |
| :--- | :--- |
| `node.add` / `node.remove` / `node.updateAttrs` | 节点增删与属性更新 |
| `edge.add` / `edge.remove` / `edge.updateAttrs` | 连线增删与属性更新 |
| `group.create` / `group.collapse` / `group.expand` / `group.ungroup` | 分组创建、折叠、展开与解散 |
| `view.setPositions` / `view.setEdgeRoute` / `view.setPinned` | 视图坐标、连线路由与钉住状态 |
| `zone.switchDimension` | 切换业务分区维度（自动切换独立 `ViewState`） |
| `style.setOverride` | 单元素样式属性覆盖 |

### 子系统模块

- `engine.state`: 只读状态索引（`getNode` / `getEdge` / `getGroup` / `childrenOf` / `ancestorsOf` / `revision`）
- `engine.selection`: `getIds()` / `set(ids, origin?)` / `clear(origin?)`
- `engine.history`: `canUndo` / `canRedo` / `label` / `undo()` / `redo()` / `clear()`
- `engine.theme`: `getCurrent()` / `register(def)` / `apply(themeIdOrDef)`
- `engine.viewport`: `getState()` / `setState(partial)`
- `engine.groups`: `getPhase(groupId)` / `getCollapsedIds()` / `syncZoomCollapse(zoom, widths)`
- `engine.zones`: `getActiveDimensionId()` / `getProjection()`
- `engine.liveMetrics`: 零历史高频遥测通道（`update` / `batchUpdate` / `clear` / `clearAll` / `subscribe`）
- `engine.plugins`: 插件注册表（节点/边模板、矢量图标、命令、自定义渲染层、右键菜单与校验器）
- `engine.events`: 强类型事件总线（`change` / `selection:change` / `history:change` / `theme:change` / `group:phase` / `viewport:change` / `zone:dimension-change` / `perf:warning`）

## 工具函数导出

- **校验与迁移**：`validateDocumentSemantic`、`migrateDocument`、`verifyDocumentRoundTrip`
- **序列化与压缩**：`serializeDocumentCanonical`、`deserializeDocument`、`compressDocumentGzip`、`decompressDocumentGzip`
- **结构化对比**：`diffDocuments`、`createTopologyDiffPlugin`
- **国际化与遥测**：`createI18nProvider`、`TelemetryCollector`、`LiveMetricsChannel`
