# 拓扑场景示例库

参考 AntV G6 / X6 的场景化示例组织方式，这里整理了 **13 大典型业务场景** 的完整 Vue 3 可运行示例。所有代码均基于 TopoKit 真实公开 API 编写，支持页面内直接交互并展开源码复制到你的项目中。

## 基础与定制

| 示例 | 覆盖能力 | 推荐人群 |
| :--- | :--- | :--- |
| [01. 最小拓扑与纯展示轻量模式](/examples/basic-topology) | `TopoDocument` 最小构建、`readonly` 只读大屏、Tooltip 悬浮提示、零布局轻量引入 | 需要快速嵌入只读拓扑图的业务页 / 监控大屏 |
| [02. 自定义设备卡片、图标与多线型路由](/examples/custom-node-edge) | 自定义 `DomainPack`、SVG 矢量图标注入、4 种连线模式（曲线/直线/90° 正交/手工拐点） | 需要定制业务卡片样式与复杂布线的架构师/前端 |
| [08. 节点、分组与连线自定义样式](/examples/custom-styling) | `style.setOverride`、`styles.classes` + `style.assignClass`、动态注册自定义主题与自动对比度保护 | 需要定制节点/分组/连线配色与品牌主题的业务团队 |

## 布局与容器

| 示例 | 覆盖能力 | 推荐人群 |
| :--- | :--- | :--- |
| [03. 七大布局、框选子图重排与增量加点](/examples/layout-showcase) | `runDocumentLayout` 全图布局、`runSubgraphLayout` 局部重排、`runDocumentIncrementalLayout` 无重叠增量加点 | 需要自动排版与动态发现设备入图的运维平台 |
| [04. 嵌套分组折叠与安全域分区泳道](/examples/group-and-zone) | `group.toggle` 折叠/展开、缩放自动折叠、`zoneDimension` 多维泳道切换与跨分区片段 | 数据中心网络、云安全域与机房层级展示 |

## 监控与图分析

| 示例 | 覆盖能力 | 推荐人群 |
| :--- | :--- | :--- |
| [05. 实时告警遥测、链路流转与 Diff 对比](/examples/monitoring-and-flow) | `engine.liveMetrics.patch` 2Hz 零历史刷新、`flowAnimation` 逐跳流转、`diffDocuments` 变更基线高亮 | AIOps 监控、根因定位与变更巡检系统 |
| [06. N 跳邻域、K 最短路与动态图例过滤](/examples/pathfinder-and-legend) | `computeNHopNeighborhood`、`findKShortestPaths`、`buildDynamicLegend` + `evaluateTopologyFilter` | 故障影响面分析、路径排查与多维筛选 |

## 插件、交互与性能

| 示例 | 覆盖能力 | 推荐人群 |
| :--- | :--- | :--- |
| [09. 微内核插件注入开发](/examples/plugin-development) | `TopoPluginDefinition` 6 大扩展点（图标、模板、自定义绘制层、命令、校验器、右键菜单） | 需要封装团队内部拓扑插件与规范校验的研发 |
| [10. 上下文右键菜单、悬浮工具栏与鹰眼缩略图](/examples/context-menu-and-overlay) | `@contextmenu` 上下文敏感菜单、`#overlay` 自定义 HUD 工具栏、`@topo/plugin-minimap` 鹰眼导航 | 构建完整交互式拓扑编辑器的前端团队 |
| [11. 大规模千级节点与 WebGL2 / LOD 性能体验](/examples/large-scale-webgl) | 500~5,000 节点生成、`webgl2 / canvas2d` 双后端热切换、4 档语义 LOD 自动降级 | 大型资产全景图、云网络监控大屏研发 |
| [12. 自定义端口锚点与连线动态重连](/examples/ports-and-reconnect) | `NodeRecord.ports`、`sourceAnchor/targetAnchor`、`edge.reconnect` 主备倒换与端口绘制层 | 网络设备端口接线图、工作流多端口编排 |
| [13. 外部属性检查器与双向编辑表单](/examples/inspector-form) | `v-model:selection` 联动表单、`allowMerge` 连续输入合并撤销、`serialize()` 实时快照 | 需要左侧画布 + 右侧属性面板的企业级编辑器 |

## 协同与导出

| 示例 | 覆盖能力 | 推荐人群 |
| :--- | :--- | :--- |
| [07. 高清分块 PNG / SVG 导出与双屏协同](/examples/export-and-collab) | `exportDocumentToSvg`、`exportFullGraphPng`、`YjsCollabAdapter` 双屏实时协同 | 团队协作画图、报告归档与大屏高清截图 |
