# Kaiyang（开阳）· `@kaiyang/*` v1.0.0-beta.0

[English](./README.md) | 简体中文

面向万级节点的**框架无关**企业级拓扑引擎 Monorepo（提供官方 Vue 3 适配）：零 DOM 业务无关内核、WebGL2 / Canvas2D 双渲染后端、4 级语义 LOD 与宏观星图聚簇、微内核插件体系、业务分区与嵌套分组正交、2.5D 立体视角、实时遥测旁路与 CRDT 多人协同。

## 特性概览

- **严格按需拆包（16 个对外 ESM 包）**：纯只读展示仅需 `@kaiyang/core` + `@kaiyang/scene` + `@kaiyang/adapter-kit` + `@kaiyang/vue`，其余布局、路径分析、动态图例、战术标绘、协同与高清导出按需引入。
- **Vite 8（Rolldown + Oxc）构建体系**：彻底摆脱 esbuild，支持根目录 `vite.config.ts` 统一配置与子包级配置叠加。
- **WebGL2 + Canvas2D 双引擎**：内置混合 BVH 空间索引、4 级语义 LOD 与宏观星图聚簇，支持 `webglcontextlost` 优雅降级与自动恢复。
- **现代 Web 标准与向下兼容**：优先采用 `structuredClone`、`ctx.roundRect()`、`ResizeObserver`、`clip-path: inset(50%)` 等现代标准 API，并在老旧浏览器环境下自动平滑回退。

## 快速安装

```bash
# 最小只读展示链路
pnpm add @kaiyang/core @kaiyang/scene @kaiyang/adapter-kit @kaiyang/vue

# 可选生态包（按需安装）
pnpm add @kaiyang/preset-itnet @kaiyang/layout \
  @kaiyang/plugin-pathfinder @kaiyang/plugin-legend-filter \
  @kaiyang/plugin-minimap @kaiyang/plugin-tactical-plot \
  @kaiyang/collab-yjs @kaiyang/export-svg @kaiyang/export-png \
  @kaiyang/adapter-x6
```

## 常用脚本

```bash
pnpm run build:packages   # 使用根目录 vite.config.ts 构建全部 16 个发布包
pnpm run check:publish    # 校验全部子包产物、类型声明、README 与 LICENSE
pnpm run test             # 运行全部单元测试与 10k 节点 SLA 压测
pnpm run docs:dev         # 启动 VitePress 2 双语文档站点（/ 与 /en/）
pnpm run playground       # 启动完整拓扑交互工作台
```

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
