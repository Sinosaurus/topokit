# 02. `@kaiyangjs/core` 无头引擎内核全量 API（Kaiyang 1.0.0-beta.0）

零 DOM 依赖微内核，可在浏览器主线程、Web Worker 与 Node.js 服务端一致运行。

## 创建引擎：`createTopoEngine(options?)`

```ts
import { createTopoEngine } from '@kaiyangjs/core';
import { itNetPack, createItNetDemoDocument } from '@kaiyangjs/preset-itnet';

const engine = createTopoEngine({
  id: 'topo-engine-1', // 默认 'topo-engine-1'
  theme: 'light', // 'dark' | 'light' | ThemeDefinition（默认 'dark'）
  readonly: false, // 默认 false
  history: { maxEntries: 200, mergeWindowMs: 300 },
  domainPacks: [itNetPack],
  plugins: [],
  now: Date.now,
});
engine.load(createItNetDemoDocument());
```

### 生命周期与文档操作方法

- `engine.load(doc: TopoDocument): void` - 深拷贝文档、合并领域包中的分区维度与编码规则、执行分组无环归一与语义校验（失败抛出 `E_SEMANTIC`），并重置历史栈、实时遥测与选区。
- `engine.serialize(): TopoDocument` - 返回深拷贝后的完整 JSON 快照，可直接持久化到后端或文件。
- `engine.getDocument(): TopoDocument` - 返回零拷贝只读视图，仅供渲染与查询使用，**严禁直接修改返回值**。
- `engine.setReadonly(readonly: boolean)` / `engine.isReadonly(): boolean` - 只读模式下非 `system`/`external` 写操作会抛出 `E_COMMAND_VETOED`。
- `engine.getVisibleProjection(): VisibleProjection` - 结合折叠分组计算可见节点、边、跨组聚合边（`agg:*`）与分组片段。
- `engine.dispose(): void` - 逆序卸载所有插件并清空历史栈、事件监听器与实时遥测。

## 全部 19 个内置同步命令：`engine.execute(command, payload, opts?)`

可选参数 `opts?: { origin?: 'local' | 'remote' | 'history' | 'layout' | 'ai' | 'system' | 'external'; recordHistory?: boolean; preview?: boolean; allowMerge?: boolean }`
（`origin: 'remote'` 不进本地撤销栈；`preview: true` 不广播 `change` 且不入历史栈。）

| 命令名                   | 精确 Payload 结构                                                                                                                                                                                                 | 返回值              |
| :----------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------ |
| `'graph.applyPatch'`     | `{ upsertNodes?: NodeRecord[]; removeNodes?: ElementId[]; upsertEdges?: EdgeRecord[]; removeEdges?: ElementId[]; attrsMerge: 'replace' \| 'shallow-merge' \| 'deep-merge'; cascade: 'remove-edges' \| 'reject' }` | `ChangeSet \| null` |
| `'node.move'`            | `{ view?: string; ids: ElementId[]; delta: { x: number; y: number }; snap?: boolean }`                                                                                                                            | `void`              |
| `'node.setPosition'`     | `{ view?: string; positions: Array<{ id: ElementId; value: [number, number] }> }`                                                                                                                                 | `void`              |
| `'node.pin'`             | `{ view?: string; ids: ElementId[]; pin: { kind: 'soft' \| 'hard'; reason?: string; strength?: number; source?: string } \| null }`                                                                               | `void`              |
| `'group.create'`         | `{ label?: string; type?: string; members: ElementId[]; parentId?: ElementId \| null }`                                                                                                                           | `ElementId`         |
| `'group.addMembers'`     | `{ groupId: ElementId; members: ElementId[] }`                                                                                                                                                                    | `void`              |
| `'group.removeMembers'`  | `{ groupId: ElementId; members: ElementId[] }`                                                                                                                                                                    | `void`              |
| `'group.reparent'`       | `{ groupId: ElementId; parentId: ElementId \| null }`                                                                                                                                                             | `void`              |
| `'group.dissolve'`       | `{ groupId: ElementId; keepChildren: boolean }`                                                                                                                                                                   | `void`              |
| `'group.toggle'`         | `{ groupId: ElementId; state: 'expanded' \| 'collapsed' \| 'auto' }`                                                                                                                                              | `void`              |
| `'edge.setRoute'`        | `{ view?: string; edgeId: ElementId; route: EdgeRouteOverride \| null }`                                                                                                                                          | `void`              |
| `'edge.reconnect'`       | `{ edgeId: ElementId; end: 'source' \| 'target'; nodeId: ElementId; port?: string }`                                                                                                                              | `void`              |
| `'style.setOverride'`    | `{ ids: ElementId[]; props: StyleProps; merge: boolean }`                                                                                                                                                         | `void`              |
| `'style.assignClass'`    | `{ ids: ElementId[]; classId: string; mode: 'add' \| 'remove' \| 'replace' }`                                                                                                                                     | `void`              |
| `'theme.set'`            | `Partial<ThemeReference>`（`{ themeId?, densityId?, overridePolicy? }`）                                                                                                                                          | `void`              |
| `'element.setZOrder'`    | `{ ids: ElementId[]; action: 'front' \| 'back' \| 'forward' \| 'backward' }`                                                                                                                                      | `void`              |
| `'zone.switchDimension'` | `{ dimensionId: string \| null }`                                                                                                                                                                                 | `void`              |
| `'zone.setFrame'`        | `{ zoneKey: string; frame: Rect; locked?: boolean }`                                                                                                                                                              | `void`              |
| `'filter.set'`           | `FilterState \| null`                                                                                                                                                                                             | `void`              |

## 原子事务：`engine.transaction(label, fn, opts?)`

将多条 `AtomicOp` 合并为单次可撤销步骤（按一次 `Ctrl/Cmd + Z` 整体回滚）：

```ts
engine.transaction('add-service', (apply) => {
  apply({
    op: 'node.add',
    node: { id: 'svc-pay', type: 'device-card', label: '支付服务', groupId: null, attrs: { status: 'up' } },
  });
  apply({ op: 'position.set', view: engine.state.activeView, id: 'svc-pay', value: [460, 260] });
  apply({
    op: 'edge.add',
    edge: { id: 'e-1', type: 'physical-link', source: 'sw-core-01', target: 'svc-pay', directed: true, attrs: {} },
  });
});
```

## 全部 21 个引擎事件（`engine.events.on` / `once` / `off`）

`engine.events.on(name, handler)` 返回 `Disposable`，调用 `sub.dispose()` 即可退订：

- `'change'`（`ChangeSet`）
- `'selection:change'`（`{ ids: readonly ElementId[]; origin: ChangeOrigin }`）
- `'viewport:change'`（`ViewportState`：`{ x, y, zoom, lodLevel: 0|1|2|3 }`）
- `'element:click'` / `'element:dblclick'` / `'element:contextmenu'`（`{ target: HitTarget; world: Point; originalEvent? }`）
- `'hover:change'`（`{ target: HitTarget | null }`）
- `'history:change'`（`{ canUndo: boolean; canRedo: boolean; label?: string }`）
- `'zone:dimension-change'`（`{ from: string | null; to: string | null }`）
- `'group:phase'`（`{ groupId: ElementId; phase: GroupPhase; control: GroupControl }`）
- `'layout:progress'` / `'layout:done'` / `'layout:failed'`
- `'backend:change'`（`{ from: string; to: string; reason: string }`）
- `'theme:change'`（`{ themeId: string; version: number }`）
- `'lens:change'`（`{ activeIds: string[] }`）
- `'collab:status'`（`{ status: 'disconnected' | 'connecting' | 'syncing' | 'live' | 'degraded' }`）
- `'presence:change'`（`{ peers: readonly PresenceState[] }`）
- `'integrity'`（`{ report: IntegrityReport }`）
- `'perf:warning'`（`{ kind: 'frame-budget' | 'memory' | 'layout-slow'; detail: string }`）
- `'error'`（`TopoError`）

## 全部 11 大引擎子系统

1. **`engine.state`**（只读快照查询）：`revision`、`activeView`、`getNode(id)`、`getEdge(id)`、`getGroup(id)`、`getView(viewKey)`、`edgesOf(nodeId, direction?)`、`childrenOf(groupId)`、`ancestorsOf(groupId)`、`projection()`。
2. **`engine.selection`**：`getIds()`、`set(ids, origin?)`、`clear(origin?)`。
3. **`engine.history`**：`canUndo`、`canRedo`、`label`、`undo()`、`redo()`、`clear()`。
4. **`engine.theme`**：`getCurrent()`、`register(ThemeDefinition)`、`apply(themeIdOrDef)`。
5. **`engine.viewport`**：`getState()`、`setState(Partial<ViewportState>)`。
6. **`engine.groups`**：`getPhase(groupId)`、`getCollapsedIds()`、`syncZoomCollapse(zoom, groupWorldWidths)`。
7. **`engine.zones`**：`getActiveDimensionId()`、`getProjection()`。
8. **`engine.visibility`**（隐藏元素自动从渲染、命中、分区投影、路径分析、图例统计与布局中排除）：
   - `setVisible(ids, visible)`、`hide(ids)`、`show(ids)`、`showAll()`、`isNodeVisible(id)`、`isGroupVisible(id)`、`getHiddenIds()` -> `{ nodes: ElementId[]; groups: ElementId[] }`。
9. **`engine.liveMetrics`**（高频瞬态遥测旁路通道，不进撤销栈、不改 `revision`）：
   - `setNode(id, metrics)`、`setEdge(id, metrics)`、`patch({ nodes?, edges? })`、`clearNodes(ids?)`、`clearEdges(ids?)`、`clearAll()`、`getNode(id)`、`getEdge(id)`、`hasData()`、`getVersion()`、`subscribe(listener)`。
10. **`engine.lenses`**（运行时呈现镜头栈）：
    - `set(spec)` -> `Disposable`、`remove(id)`、`setEnabled(id, bool)`、`get(id)`、`list()`、`getActive()`、`clear()`、`compose()`、`saveToView(viewKey?)`、`restoreFromView(viewKey?)`。
11. **`engine.plugins`**（`TopoPluginDefinition`：`{ name, version, dependsOn?, enforce?: 'pre'|'normal'|'post', setup(ctx, options?), teardown? }`）：
    - `ctx` 提供 11 大扩展点：`templates`、`icons`、`commands`、`layouts`、`renderLayers`、`contextMenu`、`validators`、`zoneResolvers.register('scope/name', fn)`、`filterFns.register(name, fn)`、`bindingMappers.register(name, fn)`、`txHooks.registerLocal(id, hook)`（仅拦截本地事务，支持否决或联动追加操作）。
    - 通过 `engine.plugins.getApi(pluginName)` 获取插件暴露的运行态 API。

## 拓扑文档版本对比：`diffDocuments()`

```ts
import { diffDocuments } from '@kaiyangjs/core';

const diff = diffDocuments(baseDoc, targetDoc, {
  includeGeometry: false,
  geometryEpsilon: 0.5,
  ignoreAttrKeys: ['updatedAt'],
});
// diff.summary: { addedNodes, removedNodes, modifiedNodes, addedEdges, removedEdges, modifiedEdges, ... }
// diff.nodeStatusById.get('n1') -> 'added' | 'removed' | 'modified' | 'unchanged'
```
