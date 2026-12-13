# 拓扑场景示例库

参考 G6 / X6 的场景化示例组织方式，这里整理了 **7 大典型业务场景** 的完整 Vue 3 代码示例。所有代码均基于 TopoKit 真实公开 API 编写，可直接复制到你的 Vue 3 + TypeScript 项目中运行。

## 基础与定制

| 示例 | 覆盖能力 | 推荐人群 |
| :--- | :--- | :--- |
| [01. 最小拓扑与纯展示轻量模式](/examples/basic-topology) | `TopoDocument` 最小构建、`readonly` 只读大屏、Tooltip 悬浮提示、零布局轻量引入 | 需要快速嵌入只读拓扑图的业务页 / 监控大屏 |
| [02. 自定义设备卡片、图标与多线型路由](/examples/custom-node-edge) | 自定义 `DomainPack`、SVG 矢量图标注入、4 种连线模式（曲线/直线/90° 正交/手工拐点） | 需要定制业务卡片样式与复杂布线的架构师/前端 |

## 布局与容器

| 示例 | 覆盖能力 | 推荐人群 |
| :--- | :--- | :--- |
| [03. 七大布局、框选子图重排与增量加点](/examples/layout-showcase) | `runDocumentLayout` 全图布局、`runSubgraphLayout` 局部重排、`runDocumentIncrementalLayout` 无重叠增量加点 | 需要自动排版与动态发现设备入图的运维平台 |
| [04. 嵌套分组折叠与安全域分区泳道](/examples/group-and-zone) | `group.create/collapse/expand`、缩放自动折叠、`zoneDimension` 多维泳道切换与跨分区片段 | 数据中心网络、云安全域与机房层级展示 |

## 监控与图分析

| 示例 | 覆盖能力 | 推荐人群 |
| :--- | :--- | :--- |
| [05. 实时告警遥测、链路流转与 Diff 对比](/examples/monitoring-and-flow) | `engine.liveMetrics` 2Hz 零历史刷新、`flowAnimation` 逐跳流转、`diffDocuments` 变更基线高亮 | AIOps 监控、根因定位与变更巡检系统 |
| [06. N 跳邻域、K 最短路与动态图例过滤](/examples/pathfinder-and-legend) | `computeNHopNeighborhood`、`findKShortestPaths`、`buildDynamicLegend` + `evaluateTopologyFilter` | 故障影响面分析、路径排查与多维筛选 |

## 协同与导出

| 示例 | 覆盖能力 | 推荐人群 |
| :--- | :--- | :--- |
| [07. 高清分块 PNG / SVG 导出与双屏协同](/examples/export-and-collab) | `exportDocumentToSvg`、`exportFullGraphPng`、Yjs CRDT 双屏实时协同与在线成员光标 | 团队协作画图、报告归档与大屏高清截图 |
