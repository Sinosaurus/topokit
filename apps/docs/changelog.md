# 更新日志

本文档记录 **Kaiyang（开阳）** 各版本的核心变更、性能优化与工程改进。

## v1.0.0-beta.1

**发布日期：** 2026-12-26

### 变更与发布

- 将 npm 包 scope 统一重命名为 `@kaiyangjs/*`，仓库地址迁移至 `Sinosaurus/kaiyangjs`。
- 新增基于 Git tag 触发的 npm 自动发布工作流（`.github/workflows/publish.yml`），并同步 `pnpm-lock.yaml`。
- 更新中英文介绍视频并移除遗留 TopoKit 资源，清理用户可见文案中过时的 `v3` 标签。

### 修复

- 修复文档在子路径部署（如 GitHub Pages `/kaiyangjs/`）时，导航栏「演练场」链接重复拼接 `DOCS_BASE` 导致访问 `/kaiyangjs/kaiyangjs/playground/` 404 的问题。

### 文档

- 新增中英文更新日志页面（`/changelog`、`/en/changelog`）。

---

## v1.0.0-beta.0

**发布日期：** 2026-12-26

### 新特性

- **品牌升级**：正式启用 **Kaiyang（开阳）** 品牌，完成 16 个独立 ESM 包的预发布基线。
- **国际化文档与演练场**：完整支持简体中文与 English 切换，覆盖指南、API 参考、协议接入与 40+ 交互式示例，并新增战术标绘专题文档。
- **2.5D 视角与宏观星图**：新增 2.5D 等轴测投影视角切换、宏观星图（Macro Constellation）LOD 聚簇模式、节点/分组显隐语义与独立战术标绘插件（`@kaiyangjs/plugin-tactical-plot`）。
- **框架无关画布层**：从 Vue 适配层抽取框架无关的 `@kaiyangjs/canvas` 包，完善分层与复用能力。
- **API 增强**：新增 `view.remove` 接口与自动生成的 `topo-protocol.d.ts` 类型声明。

### 性能优化

- 优化 WebGL2 渲染链路（自适应边 LOD、收集器复用、跳过密集 L1 箭头），2000 节点 / 4000 边场景 p95 帧耗时降低约 51%。
- 优化 Canvas2D 渲染（跳过密集背景虚线），2000 节点 / 4000 边场景 p95 耗时降低约 77%。
- 消除小地图（Minimap）DOM 抖动并引入 LRU 缓存与引用计数清理机制。

### 质量与工程治理

- 新增 460+ 回归测试，拆分多个超长模块以保持代码库模块化与可维护性。
- 修复连线创建交互、子组件 scoped 样式丢失以及 DOM 包 tsconfig 检测与发布/树摇校验问题。
- 对齐 CI 门禁，启用 `import/no-cycle` 循环依赖检查、`oxfmt`、`lefthook`、`vitest` `isolate: false` 与真实浏览器 E2E 测试。
- 归档并清理 `poc-r1`，新增 GPU 基准测试脚本与演练场分包构建。

---

## 早期里程碑

- **2026-12-20**：上线 GitHub Pages 文档站与演练场联合部署工作流（`deploy-pages.yml`）；新增宏观星图 LOD 与气泡交互。
- **2026-12-18**：抽取独立的 `adapter-x6` 适配包；新增边动画、删除二次确认与节点 SVG 图标动态着色。
- **2026-12-16**：扩展流转动画体系，统一暗色主题命名为 `dark`；补齐对标 AntV X6 的示例与 API 文档，集成深浅主题同步、全屏示例与 `@vue/repl` 在线编辑。
- **2026-12-14**：升级至 Vite 8（Rolldown / Oxc）；支持分组下钻、嵌套拖拽、z-order、聚焦模式、边宽缩放与节点角标。
- **2026-12-13**：搭建基于 VitePress 2 与 `vitepress-theme-nova` 的文档站点，集成实时 `<demo>` 交互预览。
- **2026-12-12**：初始化 Monorepo 工作区与规范，落地零 DOM 微内核、场景拾取、多路由/异步布局、WebGL2/Canvas2D 渲染、SVG/PNG 导出、内置插件与万级节点压测套件。
