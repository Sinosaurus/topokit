# 什么是 TopoKit

TopoKit 是一套面向中大型网络运维、云基础设施、微服务调用链与安全态势场景的 **Vue 3 企业级拓扑引擎**。它通过严格的分层架构，把数据事务、空间索引、布局计算、领域模板与 Vue 组件彻底解耦，让你既能以极小体积接入只读拓扑大屏，也能扩展成支持多人协同、实时遥测与万级节点渲染的专业工作台。

## 为什么选择 TopoKit

传统的图可视化库往往存在两类痛点：要么偏重自由绘图、缺少企业级拓扑必需的 **事务撤销、分区防重叠、嵌套分组聚合与数据驱动样式**；要么将所有布局与功能打进单个巨型包，导致只做简单展示也要背负沉重体积。

TopoKit 从设计之初就围绕四个原则展开：

- **业务无关的零 DOM 内核**：`@topo/core`、`@topo/scene`、`@topo/layout` 均不依赖任何浏览器 DOM API，可在 Web Worker 或 Node 20+ 环境中独立运行，便于离线布局与服务端导出。
- **渐进式按需拆包**：全库拆分为 **13 个独立 ESM 包**。只读展示只需引入核心渲染链路；布局、图例过滤、路径分析、高清导出、Yjs 协同全部按需加载。
- **文档与视图分离**：同一个拓扑图结构（`graph.nodes` / `graph.edges`）可以同时拥有多个视图（自由视图、按安全域分区视图、按网段分区视图），切换视角时互不污染手工微调的坐标。
- **确定性与高性能**：内置混合 BVH 空间索引、4 级语义 LOD、WebGL2 / Canvas2D 双后端自动切换，以及相同 `layoutSeed` 下逐位一致的确定性布局算法。

## 分层架构一览

```mermaid
flowchart TB
  subgraph L1["应用与框架层"]
    direction LR
    VUE["@topo/vue<br/>&lt;TopoView&gt; + useTopo* Composables"]
    ADAPTER["@topo/adapter-kit<br/>Props 浅比较桥接 / GL 配额管理"]
  end

  subgraph L2["生态与领域层（按需引入）"]
    direction LR
    PRESET["@topo/preset-itnet<br/>IT 网络领域包与设备模板"]
    PLUGINS["@topo/plugin-*<br/>pathfinder / legend-filter / minimap / ai-layout"]
    COLLAB["@topo/collab-yjs &amp; export-*<br/>CRDT 协同 / SVG &amp; PNG 导出"]
  end

  subgraph L3["几何与布局层（零 DOM）"]
    direction LR
    SCENE["@topo/scene<br/>BVH 拾取 / 4 线型路由 / 对齐吸附"]
    LAYOUT["@topo/layout<br/>7 种批量布局 / 增量锚定 / Rebase"]
  end

  subgraph L4["微内核与协议层（零 DOM）"]
    CORE["@topo/core<br/>27 种原子事务 / 主题 / 实时遥测 / 微内核插件宿主"]
  end

  L1 --> L2
  L1 --> L3
  L2 --> L3
  L3 --> L4

  style L1 fill:#eff6ff,stroke:#1d4ed8,stroke-width:1.5px,color:#1e3a8a
  style L2 fill:#f0f9ff,stroke:#0284c7,stroke-width:1.5px,color:#0c4a6e
  style L3 fill:#f8fafc,stroke:#3b82f6,stroke-width:1.5px,color:#1e40af
  style L4 fill:#dbeafe,stroke:#1e40af,stroke-width:2px,color:#1e3a8a
```

## 与 G6 / X6 的定位差异

| 维度 | TopoKit | AntV G6 | AntV X6 |
| :--- | :--- | :--- | :--- |
| **核心定位** | 面向监控/运维/基础设施的企业级拓扑引擎 | 通用关系图分析与可视化 | 流程图、ER 图与画板编辑器 |
| **Vue 3 原生集成** | 原生 `<TopoView>` + `useTopo*` + `shallowRef` 零代理优化 | 需自行封装容器生命周期 | 通过 Vue 节点渲染扩展 |
| **业务分区 vs 嵌套分组** | 原生正交：Zone 属性投影（VPSC 防重叠）+ Group 嵌套折叠与跨区片段 | Combo 分组 | 节点嵌套父子关系 |
| **高频监控指标更新** | 内置 `LiveMetricsChannel`，2Hz+ 刷新完全绕过撤销栈 | 需自行控制局部重绘 | DOM/SVG 节点全量重绘成本较高 |
| **多人实时协同** | 官方 `@topo/collab-yjs`（HLC 冲突消解 + 租约锁） | 需自行对接 | 需自行对接 |

## 浏览器与运行环境要求

- **浏览器**：Chrome `>= 90`（或同内核 Edge / Electron），原生支持 WebGL2；在无 GPU 或上下文受限环境下自动降级为 Canvas2D。
- **框架与构建**：Vue `>= 3.3`、TypeScript `>= 5.0`、Node.js `>= 20.0.0`。

## 下一步

准备好动手了吗？继续阅读 [快速上手](/guide/quick-start)，5 分钟内跑通你的第一张交互拓扑图。
