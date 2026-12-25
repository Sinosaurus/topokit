# 拓扑场景示例库

对标 [AntV X6 官方示例库](https://x6.antv.antgroup.com/zh/examples/) 的 **5 大分类、16 个子类**，并结合 Kaiyang 企业级扩展能力，这里提供 **36 个完整可运行的 Vue 3 交互示例**。所有示例均基于 Kaiyang 真实公开 API 编写，支持页面内直接操作并展开源码复制。

## 场景案例（Showcase）

| 对标 X6 子类           | Kaiyang 示例                                                 | 覆盖能力                                                                            |
| :--------------------- | :----------------------------------------------------------- | :---------------------------------------------------------------------------------- |
| 使用场景（DAG / 流程） | [AI 智能体 DAG 流程编排](/examples/showcase-dag-workflow)    | 多分支 DAG 编排、Dagre `LR/TB` 排版、`flowAnimation` 流动动画、`focusMode` 链路隔离 |
| 使用场景（基础拓扑）   | [最小拓扑与纯展示轻量模式](/examples/basic-topology)         | `TopoDocument` 最小构建、`readonly` 只读大屏、Tooltip 悬浮提示、零布局轻量引入      |
| 使用场景（大规模性能） | [大规模千级节点与 WebGL2 / LOD](/examples/large-scale-webgl) | 500~5,000 节点生成、`webgl2 / canvas2d` 双后端热切换、4 档语义 LOD 自动降级         |
| 使用场景（宏观星图）   | [宏观星图（聚簇与跨簇光弧）](/examples/macro-constellation)  | L0 玻璃拟态气泡与健康环、聚合跨簇主干光弧、故障逃逸信标、单击聚光与双击下钻/飞跃    |
| 使用场景（立体视角）   | [2D / 2.5D（3D）立体视角切换](/examples/view-2d-3d)          | `v-model:viewMode` 平滑切换、等轴测地台厚度、节点浮空阴影、3D 飞线与立牌文字锐利    |
| 使用场景（编辑器表单） | [外部属性检查器与双向编辑表单](/examples/inspector-form)     | `v-model:selection` 联动表单、`allowMerge` 连续输入合并撤销、`serialize()` 实时快照 |

## 节点（Node）

| 对标 X6 子类                  | Kaiyang 示例                                                     | 覆盖能力                                                                                                |
| :---------------------------- | :--------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| 内置节点                      | [内置节点形态画廊](/examples/node-builtin-shapes)                | Rectangle、RoundRect、Pill、Circle、Text、Image Card 多种开箱即用形态与明暗主题切换                     |
| 自定义节点（模板与图标）      | [自定义设备卡片、图标与多线型路由](/examples/custom-node-edge)   | 自定义 `DomainPack`、SVG 矢量图标注入、4 种连线模式（曲线/直线/90° 正交/手工拐点）                      |
| 自定义节点（图形 + 下方文字） | [图标图形 + 底部文字自定义节点](/examples/node-icon-label-below) | 顶部圆形/方形主体、居中自定义 SVG 图标、底部独立文字底框/无底色纯文字三段式节点                         |
| 自定义节点（SVG 图标着色）    | [节点 SVG 图标与动态着色](/examples/node-svg-icon-color)         | 内联 `<svg>` / `data:image/svg+xml` / `.svg` 图标直出，通过 `attrs.iconColor` 实时修改 SVG 颜色         |
| 自定义节点（尺寸与排版）      | [节点大小、圆角与文字排版自定义](/examples/node-style-custom)    | `attrs.size` 自定义宽高、8 方向缩放、字号/字重/对齐/文字色与卡片圆角实时调整                            |
| 自定义节点（角标与徽章）      | [节点角标与聚合徽章展示](/examples/node-badges)                  | `xs~xl` 及数值半径多尺寸角标、SVG 图片角标、`×N` 聚合徽章、`@node-click` 与 `@badge-click` 区分         |
| 自定义节点（角标高级排布）    | [节点角标高级排布与自定义样式](/examples/node-badges-layout)     | `attrs.badges` 任意数量贴边外排（`margin`/`direction`）、4 种几何形态、描边/字号/图标样式与置底外框联动 |
| 自定义节点（样式与主题）      | [节点、分组与连线自定义样式](/examples/custom-styling)           | `style.setOverride`、`styles.classes` + `style.assignClass`、动态主题与自动对比度保护                   |
| 连接桩（Ports）               | [自定义端口锚点与连线动态重连](/examples/ports-and-reconnect)    | `NodeRecord.ports`、`sourceAnchor/targetAnchor`、`edge.reconnect` 主备倒换与端口绘制层                  |
| 节点工具（Node Tools）        | [节点工具（悬浮条与缩放手柄）](/examples/node-tools)             | 选中悬浮工具条、行内重命名、克隆节点、`element.setZOrder` 置顶、删除与 8 方向缩放                       |

## 分组（Group）

| 能力子类                 | Kaiyang 示例                                                   | 覆盖能力                                                                                                               |
| :----------------------- | :------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| 嵌套折叠与业务分区       | [嵌套分组折叠与安全域分区泳道](/examples/group-and-zone)       | `group.toggle` 折叠/展开、缩放自动折叠、`zoneDimension` 多维泳道切换与跨分区片段                                       |
| 分组角标与状态图标集     | [分组角标排布、自定义样式与状态图标集](/examples/group-badges) | 与节点对齐的 `attrs.badges`（贴边外排/骑边/内侧、4 种形态、描边/图标/字号）、`childrenCount`/`markCount`/`statusIcons` |
| 标题排版、绑定与分组连线 | [分组标题排版、包围盒绑定与分组连线](/examples/group-advanced) | 四向标题与 `vertical-lr` 竖排自动换行、分组↔分组/分组↔节点/节点↔组内节点连线、按包围盒一键绑定/解绑与下钻视图          |

## 边（Edge）

| 对标 X6 子类     | Kaiyang 示例                                                   | 覆盖能力                                                                                                                                |
| :--------------- | :------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| 样式             | [边样式与全局线宽](/examples/edge-styling)                     | 实线/粗红告警线/虚线/点划线、`edgeWidthScale` 全局线宽滑块、`focusMode` 高密连线降噪                                                    |
| 箭头             | [边箭头与双向标记](/examples/edge-arrows)                      | `none` / `triangle` / `vee` / `circle` 4 种内置箭头、`arrowSource` + `arrowTarget` 双向实时组合                                         |
| 标签             | [边标签与动态数据标注](/examples/edge-labels)                  | 边标签行内编辑、标签拾取优先命中、批量模拟刷新吞吐与延迟指标标签                                                                        |
| 标签样式与多文案 | [边标签多文案、位置与样式自定义](/examples/edge-label-styling) | `attrs.labelStyle` 与 `attrs.labels` 起/中/终与百分比定位、法向/二维偏移、跟随连线角度自动旋转（`autoRotate`）与胶囊/描边/透明/告警样式 |
| 手动创建连线     | [手动创建连线（拖拽端口与连线模式）](/examples/edge-connect)   | `:connectable="true"` 四侧端口拖拽建边、`interaction-mode="connect"` 整节点连线、`edge.add` 事务与 `@edge-create` 事件                  |
| 路由             | [自定义设备卡片、图标与多线型路由](/examples/custom-node-edge) | 4 种路由模式对比（光滑曲线、直线、90° 正交路由、手工拐点）                                                                              |
| 连线             | [边连线形态、平行边扇形与锚点](/examples/edge-connectors)      | 5 条平行边自动贝塞尔扇形展开、圆角正交/直线切换、贴边 `edge` vs 中心 `center` 锚点                                                      |
| 辅助工具         | [边辅助工具（拐点、滑块与悬浮条）](/examples/edge-tools)       | 手工拐点手柄、正交菱形滑块、端点重连、悬浮工具条（反转方向/重置拐点/删除）                                                              |

## 动画（Animation）

| 对标 X6 子类       | Kaiyang 示例                                                           | 覆盖能力                                                                                                                |
| :----------------- | :--------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| 动画使用           | [动画使用（流光、脉冲与步进）](/examples/animation-basics)             | 7 种连线动效（含 `arrow-flow`）、往返回流（`ping-pong`）、节点脉冲光晕、播放/暂停与步进控制                             |
| 多线同时出发与回流 | [多条连线同时出发、并行分流与箭头回流](/examples/animation-multi-edge) | 单点 4 路扇出同步发射、`mode: 'parallel'` 全链路并行、`activeSteps` 多步并发与 `:edge-animations` 异色并发箭头回流      |
| 动画序号与批量控制 | [动画线序号 Label 与批量去除动画线](/examples/animation-order-batch)   | 动画线圆形/胶囊/圆角矩形序号标签、`showEdgeOrder` 自动编号、`removeAnimatedEdges` / `clearAnimatedEdges` 批量去除与清空 |
| 动画案例           | [实时告警遥测、链路流转与 Diff 对比](/examples/monitoring-and-flow)    | `engine.liveMetrics.patch` 2Hz 零历史刷新、`flowAnimation` 逐跳流转、`diffDocuments` 变更高亮                           |

## 布局（Layout）

| 对标 X6 子类 | Kaiyang 示例                                                  | 覆盖能力                                                                                            |
| :----------- | :------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------- |
| 一般布局     | [七大布局、框选子图重排与增量加点](/examples/layout-showcase) | `runDocumentLayout` 七大布局、`runSubgraphLayout` 局部重排、`runDocumentIncrementalLayout` 增量加点 |
| 树布局       | [树布局（组织架构 / 脑图 / 辐射）](/examples/layout-tree)     | 组织架构树（TB）、脑图树（LR）、中心辐射树（Radial）三种经典树形布局一键切换                        |

## 企业级高级能力（Kaiyang 特色）

| 能力模块      | Kaiyang 示例                                                                    | 覆盖能力                                                                                                                  |
| :------------ | :------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------ |
| 图分析与筛选  | [N 跳邻域、K 最短路与动态图例过滤](/examples/pathfinder-and-legend)             | `computeNHopNeighborhood`、`findKShortestPaths`、`buildDynamicLegend` + `evaluateTopologyFilter`                          |
| 元素显隐管理  | [节点与分组显隐控制](/examples/node-visibility)                                 | `engine.visibility` 全链路显隐（渲染/命中/Zone/分析/布局联动）、分组级联与选区自动剔除                                    |
| 战术标绘插件  | [战术标绘与矢量态势标注](/examples/tactical-plot)                               | `@kaiyang/plugin-tactical-plot` 8 类图元、空心命中/锁定穿透、交错撤销与矢量导出                                           |
| 微内核插件    | [微内核插件注入开发](/examples/plugin-development)                              | `TopoPluginDefinition` 6 大扩展点（图标、模板、自定义绘制层、命令、校验器、右键菜单）                                     |
| 交互与 HUD    | [上下文右键菜单、悬浮工具栏与鹰眼](/examples/context-menu-and-overlay)          | `@contextmenu` 上下文敏感菜单、`#overlay` 自定义 HUD 工具栏、`@kaiyang/plugin-minimap`                                    |
| 删除安全确认  | [删除节点与连线前二次确认弹框](/examples/delete-confirm)                        | `confirmDelete` 内置弹框/自定义动态文案/外部异步确认回调、`requestDelete()`、`@before-delete` 与 `@delete-cancel`         |
| v3 编辑与回流 | [v3 编辑增强、端口、分组排版与多线箭头回流](/examples/v3-editing-and-animation) | 跨会话剪贴板、对齐分布、节点旋转、端口绑定与 `node.setPorts`、竖排分组标题、分组角标、`parallelGap`、双标签与多线箭头回流 |
| 协同与导出    | [高清分块 PNG / SVG 导出与双屏协同](/examples/export-and-collab)                | `exportDocumentToSvg`、`exportFullGraphPng`、`YjsCollabAdapter` 双屏实时协同                                              |
