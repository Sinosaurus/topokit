# 分组（Group）与业务分区（Zone）API

对标 AntV X6 的 **Group / Embedding（嵌套父子节点）** 能力，并扩展支持 Kaiyang 独有的**正交多维业务分区泳道（Zone）**与**分组下钻（Drill-down）**。

::: info 分组（Group）与分区（Zone）的区别
- **分组（Group）**：由用户或业务显式编排的层级容器森林（可多层嵌套、折叠/展开、下钻），跨所有视图共享。
- **分区（Zone）**：按节点属性（如安全域、网段、机房、风险等级）自动投影生成的动态泳道，切换 `zoneDimension` 即可一键切换多维视角，二者完全正交。
:::

## 分组数据模型（`GroupRecord`）

分组记录存放在 `doc.groups` 数组中，成员节点通过 `node.groupId` 声明归属（参见 [分组与分区示例](/examples/group-and-zone)）：

| 字段                | 类型                                       | 必选 | 说明                                                                   |
| :------------------ | :----------------------------------------- | :--: | :--------------------------------------------------------------------- |
| `id`                | `ElementId`                                |  ✓   | 分组唯一 ID                                                            |
| `parentId`          | `ElementId \| null`                        |  ✓   | 父分组 ID；`null` 表示顶层分组（引擎自动检测防环，默认最大嵌套深度 8） |
| `label`             | `string`                                   |  -   | 分组标题栏展示名称                                                     |
| `type`              | `string`                                   |  ✓   | 分组模板类型名                                                         |
| `attrs`             | `Attrs`                                    |  ✓   | 业务属性字典                                                           |
| `expandPolicy`      | `ExpandPolicy`                             |  ✓   | 展开/折叠策略配置（见下表）                                            |
| `collapsedTemplate` | `string`                                   |  -   | 折叠态显示的聚合卡片模板名                                             |
| `aggregateEdges`    | `'merge-by-type' \| 'merge-all' \| 'none'` |  ✓   | 折叠后跨组连线的自动聚合策略                                           |
| `emptyPolicy`       | `'keep' \| 'auto-remove'`                  |  ✓   | 分组成员清空后是保留空框还是自动移除                                   |
| `zIndex`            | `number`                                   |  -   | 同父级分组间的显式叠放层级                                             |

### 折叠滞回策略（`ExpandPolicy`）

| 字段               | 类型                                               | 默认值                | 说明                                                                       |
| :----------------- | :------------------------------------------------- | :-------------------- | :------------------------------------------------------------------------- |
| `mode`             | `'auto' \| 'manual'`                               | `'manual'`            | `'auto'` 随画布缩放自动展开/折叠；`'manual'` 仅响应点击或命令              |
| `expandPx`         | `number`                                           | `480`                 | 分组外框屏幕宽度 ≥ `expandPx` 时自动展开                                   |
| `collapsePx`       | `number`                                           | `320`                 | 分组外框屏幕宽度 < `collapsePx` 时自动折叠（必须小于 `expandPx` 形成滞回） |
| `manualStickiness` | `'ancestor-collapse' \| 'session' \| 'persistent'` | `'ancestor-collapse'` | 手动折叠/展开态的保持范围                                                  |

## 分组标题四向方位、竖排与自动换行

在 `group.attrs` 中可通过 `titleStyle`（或平铺键 `titlePosition` / `titleWritingMode` / `titleWrap`）配置分组标题的排版方式：

| 字段                                            | 可选值 / 类型                            | 默认值                                   | 说明                                       |
| :---------------------------------------------- | :--------------------------------------- | :--------------------------------------- | :----------------------------------------- |
| `position` / `titlePosition`                    | `'top' \| 'bottom' \| 'left' \| 'right'` | `'top'`                                  | 标题所在方位（支持四向停靠）               |
| `writingMode` / `titleWritingMode`              | `'horizontal-tb' \| 'vertical-lr'`       | 随方位自动（左右侧默认 `'vertical-lr'`） | 横向或竖向排版（支持中英文竖排逐字排布）   |
| `wrap` / `titleWrap`                            | `boolean`                                | `true`                                   | 超出可用宽度/高度时自动折行                |
| `maxWidth`                                      | `number`                                 | 随分组边框自适应                         | 标题折行最大宽度（横排）或最大高度（竖排） |
| `fontSize` / `lineHeight` / `padding` / `color` | `number` / `string`                      | `12` / `fontSize*1.35` / `8` / 主题色    | 标题字号、行高、内边距与颜色               |

```ts
const group = {
  id: 'grp-dmz',
  parentId: null,
  type: 'default-group',
  label: 'DMZ 安全隔离边界区（竖排自动换行）',
  attrs: {
    titleStyle: { position: 'left', writingMode: 'vertical-lr', wrap: true },
    // 同时支持分组角标（展开框与折叠卡片均可见）
    badges: [{ id: 'alert', text: '3', anchor: 'top-right', fill: '#ef4444', textColor: '#fff' }],
    childrenCount: 6,
    statusIcons: ['shield', 'warning'],
  },
  expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'session' },
  aggregateEdges: 'merge-by-type',
  emptyPolicy: 'keep',
};
```

## 分组角标与语义状态图标

分组 `attrs` 支持与节点一致的 `badges` 数组，以及 `childrenCount`、`markCount`、`statusIcons`、`statusColors` 语义状态角标集合。无论分组处于**展开外框态**还是**折叠聚合卡片态**，角标均会自动渲染在对应角位并支持点击命中。

## 分组绑定 / 解绑悬浮工具条

当 `<TopoView :show-group-bind-toolbar="true" />`（默认开启）且画布处于可编辑状态时：

- 拖拽自由节点使其中心落入某分组包围盒内并选中，画布会自动弹出悬浮的 **「绑定到分组」** 快捷按钮；
- 选中分组内成员节点（或将其拖出分组边框外）时，会提供 **「解绑分组」** 快捷按钮。
- 也可直接调用 `topoRef.value?.bindGroupByBounds(groupId, 'sync')` 或执行 `engine.execute('group.bindByBounds', { groupId, bounds, mode: 'sync' })` 按包围盒完成绑定/同步/解绑。

## 分组下钻（Drill-down）

双击分组标题或调用组件实例方法可进入聚焦下钻模式，仅呈现该分组内部结构及外部跨界连线存根：

```ts
// 编程式进入 / 退出下钻
topoRef.value?.drillDownGroup('grp-compute');
topoRef.value?.exitDrillDown();
```

也可通过 `<TopoView v-model:drill-down-group-id="activeGroupId" @drill-down-change="onDrill" />` 受控绑定。

## 分组管理命令

| 命令                    | Payload                                                                  | 返回值                                         | 说明                                                  |
| :---------------------- | :----------------------------------------------------------------------- | :--------------------------------------------- | :---------------------------------------------------- |
| `'group.create'`        | `{ label?, type?, members: ElementId[], parentId?: ElementId \| null }`  | `ElementId`                                    | 将指定节点编入新分组，返回新建分组 ID                 |
| `'group.addMembers'`    | `{ groupId, members: ElementId[] }`                                      | `void`                                         | 向已有分组追加成员节点                                |
| `'group.removeMembers'` | `{ groupId, members: ElementId[] }`                                      | `void`                                         | 将成员节点移出分组（提升至父分组或根画布）            |
| `'group.reparent'`      | `{ groupId, parentId: ElementId \| null }`                               | `void`                                         | 变更父分组（内置循环嵌套检测）                        |
| `'group.toggle'`        | `{ groupId, state: 'expanded' \| 'collapsed' \| 'auto' }`                | `void`                                         | 切换分组展开、折叠或恢复自动策略                      |
| `'group.dissolve'`      | `{ groupId, keepChildren: boolean }`                                     | `void`                                         | 解散分组；`keepChildren: true` 保留子节点并提升至父级 |
| `'group.bindByBounds'`  | `{ groupId, bounds: Rect, mode?: 'bind' \| 'unbind' \| 'sync', sizes? }` | `{ added: ElementId[]; removed: ElementId[] }` | 按指定分组包围盒绑定、同步或解绑直属可见节点成员      |

## 业务分区维度（`ZoneDimensionDefinition`）

分区维度存放在 `doc.zoneDimensions` 中，也可由 `DomainPackDefinition` 自动注入：

| 字段              | 类型                                    | 必选 | 说明                                                                                                                              |
| :---------------- | :-------------------------------------- | :--: | :-------------------------------------------------------------------------------------------------------------------------------- |
| `id`              | `string`                                |  ✓   | 维度唯一标识（如 `'securityDomain'`、`'subnet'`）                                                                                 |
| `label`           | `string`                                |  ✓   | 维度展示名称                                                                                                                      |
| `resolver`        | `ZoneResolverRef`                       |  ✓   | 分区归属解析器：`'attr-value'`（离散属性值）、`'attr-range'`（数值区间）、`'expression'`（规则表达式）或插件解析器 `'scope/name'` |
| `unmatched`       | `'other-zone' \| 'hidden' \| 'outside'` |  ✓   | 未命中节点的处理方式                                                                                                              |
| `arrangement`     | `ZoneArrangement`                       |  ✓   | 分区排布方式：`grid`、`row`、`column`、`treemap` 或 `manual`                                                                      |
| `innerLayout`     | `LayoutSpec`                            |  ✓   | 分区内部默认子布局                                                                                                                |
| `padding` / `gap` | `number`                                |  ✓   | 分区内边距 / 相邻分区最小间距（世界单位 `wu`）                                                                                    |
| `growAnchor`      | `'top-left' \| 'center'`                |  ✓   | 分区扩容推开相邻分区时的锚定方向（VPSC 防重叠求解器输入）                                                                         |
| `emptyPolicy`     | `'keep-empty' \| 'remove'`              |  ✓   | 分区变空后的处理策略                                                                                                              |

## 分区相关命令与查询

| API                                   | 签名                                                                      | 说明                                                |
| :------------------------------------ | :------------------------------------------------------------------------ | :-------------------------------------------------- |
| `'zone.switchDimension'`              | `engine.execute('zone.switchDimension', { dimensionId: string \| null })` | 切换激活分区维度；传 `null` 切回自由视图 `__none__` |
| `'zone.setFrame'`                     | `engine.execute('zone.setFrame', { zoneKey, frame: Rect, locked? })`      | 手动设置分区外框几何尺寸与锁定态                    |
| `engine.zones.getActiveDimensionId()` | `() => string \| null`                                                    | 获取当前激活的分区维度 ID                           |
| `engine.zones.getProjection()`        | `() => ZoneProjection`                                                    | 获取当前所有分区实例、节点归属映射与隐藏节点集      |
