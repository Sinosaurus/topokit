# Kaiyang（开阳）· `@kaiyangjs/*` v1.0.0-beta.0

[English](./README.md) | 简体中文

面向万级节点的**框架无关 WebGL2 / Canvas2D 拓扑引擎**（提供官方 Vue 3 适配）：零 DOM 业务无关内核、双渲染后端、4 级语义 LOD 与宏观星图聚簇、业务分区与嵌套分组正交、2.5D 立体视角、高频实时遥测旁路与 Yjs CRDT 多人协同。

## 核心特性

- **16 个按需 ESM 子包**：纯只读展示仅需 `@kaiyangjs/core`、`@kaiyangjs/scene`、`@kaiyangjs/adapter-kit` 与 `@kaiyangjs/vue`。布局、路径分析、动态图例、战术标绘、Yjs 协同与矢量/位图导出均按需引入。
- **WebGL2 + Canvas2D 双后端**：内置混合 BVH 空间索引、4 级语义 LOD 与宏观星图聚簇，支持 `webglcontextlost` 优雅降级与自动恢复。
- **零 DOM 无头内核**：`@kaiyangjs/core`、`@kaiyangjs/scene` 与 `@kaiyangjs/layout` 可直接运行于 Web Worker 或 Node.js 20+，适用于离线确定性布局与服务端 SVG 导出。
- **文档与视图分离**：维护单一规范拓扑图模型，同时无损投影多种视图（自由布局、安全域泳道、网段分区、2.5D 立体视角），不破坏手工坐标。
- **实时遥测与丰富动画**：通过 `LiveMetricsChannel` 旁路推送 2Hz+ CPU/时延指标且不污染撤销栈，支持多连线流转动画、箭头回流与逐跳回放。
- **AntV X6 迁移适配器**：通过 `@kaiyangjs/adapter-x6` 提供无侵入的协议双向转换（`fromX6JSON` / `toX6JSON`）与 `createX6GraphAdapter` 兼容层。

## 快速开始

### 安装

```bash
# 最小只读与交互画布链路
pnpm add @kaiyangjs/core @kaiyangjs/scene @kaiyangjs/adapter-kit @kaiyangjs/vue

# 可选生态包（按需安装）
pnpm add @kaiyangjs/preset-itnet @kaiyangjs/layout \
  @kaiyangjs/plugin-pathfinder @kaiyangjs/plugin-legend-filter \
  @kaiyangjs/plugin-minimap @kaiyangjs/plugin-tactical-plot \
  @kaiyangjs/collab-yjs @kaiyangjs/export-svg @kaiyangjs/export-png \
  @kaiyangjs/adapter-x6
```

### 最小 Vue 3 示例

```vue
<script setup lang="ts">
import { shallowRef } from 'vue';
import { VIEW_KEY_NONE, createTopoEngine, type TopoDocument } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';

const base = createTopoEngine().getDocument();
const doc = shallowRef<TopoDocument>({
  ...base,
  id: 'demo-minimal',
  graph: {
    ...base.graph,
    nodes: [
      { id: 'gw', type: 'default-node', label: '核心网关', groupId: null, attrs: {} },
      { id: 'sw', type: 'default-node', label: '汇聚交换机', groupId: null, attrs: {} },
    ],
    edges: [{ id: 'e1', type: 'default-edge', source: 'gw', target: 'sw', label: '10Gbps', directed: true, attrs: {} }],
  },
  views: {
    [VIEW_KEY_NONE]: {
      ...base.views[VIEW_KEY_NONE]!,
      positions: { gw: [160, 180], sw: [440, 180] },
    },
  },
});
</script>

<template>
  <TopoView :document="doc" style="width: 100%; height: 480px" />
</template>
```

## 子包一览（16 个对外发布 ESM 包）

| 包名                              | 职责                                                                                                          |
| :-------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| `@kaiyangjs/core`                 | 零 DOM 引擎内核：文档协议、事务、撤销/重做、样式引擎、分组/分区、Diff、实时遥测、国际化                       |
| `@kaiyangjs/scene`                | 几何计算、连线路由（曲线/正交/拐点）、混合 BVH 空间索引与语义 LOD 原语                                        |
| `@kaiyangjs/canvas`               | 框架无关的 Canvas2D / WebGL2 渲染原语与绘制管线                                                               |
| `@kaiyangjs/adapter-kit`          | 框架无关的 Props 同步、选区防循环回写与事件桥接层                                                             |
| `@kaiyangjs/adapter-x6`           | AntV X6 双向协议转换器（`fromX6JSON` / `toX6JSON`）与 Graph/View 兼容适配器                                   |
| `@kaiyangjs/vue`                  | Vue 3 `<TopoView>` 组件、交互手势、2.5D 视图、宏观星图与 `useTopo*` Composables                               |
| `@kaiyangjs/layout`               | 7 种确定性布局（`dagre`、`elk-layered`、`grid`、`force`、`circular`、`concentric`、`radial`）、子图与增量布局 |
| `@kaiyangjs/preset-itnet`         | IT/网络运维领域包：设备卡片、矢量图标、安全域/网段分区与中英双语词典                                          |
| `@kaiyangjs/plugin-pathfinder`    | N 跳邻域、Yen K 最短路、多字段搜索与折叠祖先节点自动展开                                                      |
| `@kaiyangjs/plugin-legend-filter` | 数据驱动动态图例、预编译过滤谓词与 ReDoS 安全正则匹配                                                         |
| `@kaiyangjs/plugin-minimap`       | 轻量鹰眼缩略图插件，支持点击/拖拽导航                                                                         |
| `@kaiyangjs/plugin-ai-layout`     | 内网安全 AI 辅助布局插件，支持双向脱敏与外网硬熔断                                                            |
| `@kaiyangjs/plugin-tactical-plot` | 矢量战术标绘插件（8 类图元、锁定穿透、撤销/重做与无头导出）                                                   |
| `@kaiyangjs/collab-yjs`           | 实时 CRDT 协同（`YjsCollabAdapter`）、在线光标 Presence 与软锁                                                |
| `@kaiyangjs/export-svg`           | 零 DOM 语义矢量 SVG 导出器，支持 `<defs>` 符号复用与 XSS 安全 XML 转义                                        |
| `@kaiyangjs/export-png`           | 流式分块 PNG 导出器，支持 `pHYs` DPI 元数据写入以防止大图 OOM                                                 |

## 常用开发脚本

```bash
pnpm run build:packages   # 使用 Vite 8（Rolldown + Oxc）构建全部 16 个发布包
pnpm run check:publish    # 校验全部子包产物、.d.ts 类型声明、README 与 LICENSE
pnpm run test             # 运行全部单元测试与 10k 节点 SLA 压测
pnpm run docs:dev         # 启动 VitePress 2 双语文档站点（/ 与 /en/）
pnpm run playground       # 启动完整拓扑交互工作台
```

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
