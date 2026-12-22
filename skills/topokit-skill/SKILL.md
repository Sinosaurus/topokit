---
name: topokit-skill
description: 使用 TopoKit（@nova-cbb/topo-* v3.0.0，Vue 3 + WebGL2/Canvas2D）构建、集成、迁移与排查企业级拓扑可视化。每当用户需要创建拓扑图、配置 <TopoView>、编写 TopoDocument JSON、调用 engine.execute 命令、自定义节点模板或呈现镜头（lenses）、配置节点/连线/流转动画与序号标签、SVG/图片图标与角标/聚合徽章、类地图缩放层级范围、2.5D 立体视图、宏观星图 LOD、分组/分区、战术标绘、Yjs 协同、SVG/PNG 导出，或通过 @nova-cbb/topo-adapter-x6 从 AntV X6 迁移时使用。
metadata:
  skill_version: "1.1.0"
  topokit_version: "3.0.0"
  protocol_version: "1.0.0"
  source_commit: "3ee322f"
  updated_at: "2026-12-23"
  language: "zh-CN"
---

# TopoKit 开发技能（v3.0.0）

> 版本标识：`skill@1.1.0` | `TopoKit@3.0.0`（`@nova-cbb/topo-*`）| `protocolVersion: 1.0.0` | `commit: 3ee322f` | `更新日期: 2026-12-23`
> 机器可读版本清单见 `VERSION.json`。由于 TopoKit 是完全自研的企业级拓扑引擎、不存在于大模型预训练知识中，编写代码前请务必先查阅下方对应的参考手册，切勿猜测命令名、Payload 字段或 Props 签名。

TopoKit 是一套基于 Vue 3 + TypeScript 的企业级拓扑引擎，包含零 DOM 微内核（`@nova-cbb/topo-core`）、WebGL2/Canvas2D 双后端渲染组件（`@nova-cbb/topo-vue`）、确定性布局引擎、插件生态、CRDT 实时协同、流式 SVG/PNG 导出以及 AntV X6 独立协议适配器。

## 适用场景

- 在 Vue 3（Vite / TypeScript）项目中接入或封装 `<TopoView>` 画布组件。
- 编写、校验或修改 `TopoDocument` JSON（节点、连线、端口、分组、分区、视图、样式、主题）。
- 调用无头引擎 API（`createTopoEngine`、`engine.execute`、`engine.transaction`、`engine.liveMetrics`、`engine.lenses`、`engine.visibility`、`engine.plugins`、`diffDocuments`）。
- 配置进阶视觉能力：节点 SVG/图片图标动态着色、图片/SVG 角标与聚合徽章、5 种节点动效、6 种连线动效（含序号标签与批量去除）、删除前二次确认弹框、类地图缩放层级范围、2.5D 等轴测立体视图、宏观星图 LOD。
- 编写自定义 `NodeTemplateDefinition`、`ThemeDefinition`、`VisualLensSpec`、`TopoPluginDefinition` 或自定义协议适配器 `TopoProtocolAdapter`。
- 集成 `@nova-cbb/topo-adapter-x6`、`@nova-cbb/topo-layout`、`@nova-cbb/topo-preset-itnet`、路径分析、图例过滤、鹰眼缩略图、私有 AI 布局、战术标绘、Yjs 协同或 SVG/PNG 导出。

## 完整参考手册导航（按需读取）

编写代码前，请仅加载当前任务所需的参考文件以节省上下文：

- `VERSION.json` - 全量 15 个 `@nova-cbb/topo-*` 子包的精确版本映射、运行环境要求与升级同步检查清单。
- `references/01-document-and-protocol.md` - 完整 `TopoDocument` v1.0.0 文档骨架、`NodeRecord`、`EdgeRecord`、`PortRecord`、`GroupRecord`、`ExpandPolicy`、`ZoneDimensionDefinition`、`NodeTemplateDefinition`、`BindingTransform`、`NodeBadgeSpec`、`AggregatedBadgeConfig` 与全部 31 种 `AtomicOp`。
- `references/02-engine-core-api.md` - `createTopoEngine`、生命周期方法、全部 19 个 `engine.execute()` 命令与精确 Payload、`engine.transaction()`、全部 21 个 `TopoEventMap` 事件、全部 11 大子系统（`state`、`selection`、`history`、`theme`、`viewport`、`groups`、`zones`、`liveMetrics`、`lenses`、`visibility`、`plugins` 11 个扩展点）与 `diffDocuments()`。
- `references/03-vue-component-and-slots.md` - `<TopoView>` 全部 32 个 Props、全部 19 个 Emits、全部 8 个工作台具名插槽及作用域参数、全部 Expose 实例方法、全部 8 个 `useTopo*` Composables，以及 `ViewportFitOptions`、`ZoomRangeConfig`、`View3DConfig`、`MacroConstellationConfig`、`DeleteConfirmConfig`、`EdgeAnimationConfig`、`NodeAnimationConfig`、`FlowAnimationState` 完整类型定义。
- `references/04-style-theme-and-lenses.md` - L1 到 L6 样式优先级、`StyleValue`（`{ token }` 与 `{ literal, adaptive }`）、`StyleProps`、`primitive.<id>.<prop>`、4 种 `EncodingRule` 编码器、`ThemeDefinition` 与常用语义 Paint Tokens、`VisualLensSpec`（`nodeRules`/`edgeRules`）与 SVG 着色工具函数。
- `references/05-layout-and-plugins.md` - `@nova-cbb/topo-layout`（`runDocumentLayout`、`runSubgraphLayout`、`runDocumentIncrementalLayout`）、`@nova-cbb/topo-preset-itnet`（`itNetPack`、`createItNetDemoDocument`）、`pathfinder`、`legend-filter`、`minimap`、`ai-layout` 与 `tactical-plot`。
- `references/06-x6-adapter-and-protocols.md` - `@nova-cbb/topo-adapter-x6`（`fromX6JSON`、`toX6JSON`、`createX6GraphAdapter`、`createX6ViewAdapter`、Cell/Node/Edge 轻量代理、双向字段映射表）与自定义 `TopoProtocolAdapter` 模板。
- `references/07-collab-export-and-recipes.md` - `@nova-cbb/topo-collab-yjs`、`@nova-cbb/topo-export-svg`、`@nova-cbb/topo-export-png` 以及端到端 Vue 3 生产级综合示例。

## 全量 15 包按需安装矩阵（均为 v3.0.0）

- **基础核心 + Vue 3 视图**：`@nova-cbb/topo-core`、`@nova-cbb/topo-vue`（peer 依赖 `vue >= 3.4`）。
- **IT 网络运维领域包**：`@nova-cbb/topo-preset-itnet`（导出 `itNetPack`、`createItNetDemoDocument`）。
- **确定性布局引擎**：`@nova-cbb/topo-layout`（支持 `dagre`、`elk-layered`、`grid`、`force`、`circular`、`concentric`、`radial`）。
- **外部协议与 AntV X6 迁移**：`@nova-cbb/topo-adapter-x6`。
- **生态插件**：`@nova-cbb/topo-plugin-pathfinder`、`@nova-cbb/topo-plugin-legend-filter`、`@nova-cbb/topo-plugin-minimap`、`@nova-cbb/topo-plugin-ai-layout`、`@nova-cbb/topo-plugin-tactical-plot`。
- **多人协同与导出**：`@nova-cbb/topo-collab-yjs`、`@nova-cbb/topo-export-svg`、`@nova-cbb/topo-export-png`。
- **底层共享包**：`@nova-cbb/topo-scene`、`@nova-cbb/topo-adapter-kit`。

## 标准开发工作流

1. **先查手册再写代码**：切勿凭经验猜测 API（例如 `graph.applyPatch` 使用 `upsertNodes`/`removeNodes`，`node.setPosition` 接收 `{ id, value: [x, y] }` 数组，`GroupRecord` 使用 `parentId`，`createX6ViewAdapter` 只接收 1 个参数 `topoRef.value`）。
2. **构造合法的 `TopoDocument`**：必须包含 `protocolVersion: '1.0.0'`、`id`、`meta`、`graph`、`zoneDimensions`、`activeView`、`groups`、`views[activeView]`、`styles` 与 `theme`。使用 IT 运维模板时在 `:engine-options` 传入 `{ domainPacks: [itNetPack] }`。
3. **在具备明确尺寸的容器中挂载 `<TopoView>`**：外层容器 `div` 必须设置非零 CSS `width` 与 `height`。务必在 `@ready="onReady"` 回调触发后再调用 `engine.execute(...)` 或 `engine.events.on(...)`。
4. **按场景选择正确的数据变更通道**：
   - 持久化、需要支持撤销/重做的图结构、坐标与样式变更：调用 `engine.execute(cmd, payload)` 或 `engine.transaction(label, apply => { ... })`。
   - 高频监控遥测（如 2Hz+ CPU/带宽跳动，不进撤销栈、不改 `revision`）：调用 `engine.liveMetrics.patch({ nodes, edges })`。
   - 临时业务高亮、压暗、附加角标或链路流光：使用 `:lenses` 属性或 `engine.lenses.set(spec)`。
   - 临时隐藏/恢复元素（不删除数据）：调用 `engine.visibility.hide(ids)` / `show(ids)` / `showAll()`（或组件 `topoRef.value.hideElements(...)`）。
5. **完成前校验**：在宿主项目中执行 `tsc --noEmit` / `vue-tsc --noEmit`；若在 TopoKit Monorepo 内修改源码，执行 `pnpm run test:ff && pnpm run test`。

## 关键避坑指南

- **严禁把 `engine` 包进 Vue `reactive()` 或 `ref()`**：深度代理会破坏内部空间索引与 WebGL 缓存，务必使用 `shallowRef` 或 `markRaw`（`<TopoView>` 内部已自动 `markRaw`）。
- **严格核对 Payload 结构**：
  - `graph.applyPatch` 必填 `attrsMerge` 与 `cascade`，且字段名为 `upsertNodes` / `removeNodes` / `upsertEdges` / `removeEdges`。
  - `node.setPosition` 需要 `{ positions: Array<{ id, value: [x, y] }> }`，而 `runDocumentLayout()` 返回的是 `Record<ElementId, [x, y]>`，提交前需用 `Object.entries(pos).map(([id, value]) => ({ id, value }))` 转换。
  - `engine.transaction()` 中的原子操作必须用 **`op`** 字段区分类型（不是 `kind`）。
  - `StyleProps` 中的值必须是 `StyleValue`（`{ token: '...' }` 或 `{ literal: ... }`），不要直接传裸 CSS 字符串。
  - `VisualLensSpec` 使用 `nodeRules` / `edgeRules` 与 `when: FilterExpr`，命令式注册方法是 `engine.lenses.set(spec)`（不是 `upsert`）。
  - `createX6ViewAdapter(topoRef.value)` 只接收 1 个参数（即 `<TopoView>` 实例引用）。
- **优先使用 `lenses` 替代 `highlightedIds`/`dimmedIds`**：镜头支持按 `priority` 多专题正交叠加，不会与插件高亮互相覆盖。
- **自定义 HTML/Vue UI 必须放在插槽中**：TopoKit 画布内部 100% 零 DOM，所有工具栏、提示框、气泡与悬浮面板请使用 `<TopoView>` 的 8 大具名插槽（`tooltip`、`breadcrumb`、`toolbar`、`legend`、`minimap`、`inspector`、`popover`、`overlay`）。
- **版本对应校验**：后续宿主项目升级 `@nova-cbb/topo-*` 时，先对比 `VERSION.json` 中的 `topokitVersion` 与 `protocolVersion`，再按升级清单同步更新本技能。
