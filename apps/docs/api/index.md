# 生态包矩阵与按需安装

TopoKit 采用 Monorepo 多包架构，全部 **13 个可发布包** 均输出标准 ESM + TypeScript `.d.ts` 声明，支持 Tree-shaking 与按需懒加载。

## 全量包清单（实测产物体积）

| 包名 | 核心职责 | ESM JS | Gzip | 环境要求 |
| :--- | :--- | ---: | ---: | :--- |
| `@topo/core` | 业务无关微内核、27 种事务、主题、遥测、Diff、插件宿主 | 138.35 kB | 32.89 kB | 零 DOM（浏览器 / Worker / Node） |
| `@topo/scene` | 混合 BVH 拾取、4 种线型路由、手势仲裁、对齐吸附、LOD | 53.94 kB | 13.77 kB | 零 DOM |
| `@topo/adapter-kit` | 框架 Props 浅比较桥接与多实例 WebGL 上下文配额管理 | 3.03 kB | 1.04 kB | 零框架强绑定 |
| `@topo/vue` | Vue 3 `<TopoView>` 组件、WebGL2/Canvas2D 管线与 `useTopo*` | 182.25 kB | 39.86 kB | Vue `>= 3.3` + 浏览器 |
| `@topo/layout` | 7 种确定性批量布局、框选子图布局、增量锚定与 Rebase | 39.84 kB | 9.02 kB | 零 DOM（支持 Worker） |
| `@topo/preset-itnet` | IT 基础设施领域包（设备卡片、图标、三维分区、双语词典） | 14.66 kB | 3.80 kB | 零 DOM |
| `@topo/plugin-pathfinder` | N 跳邻域、Yen's K 最短路、多字段搜索与折叠自动展开 | 9.52 kB | 2.72 kB | 零 DOM |
| `@topo/plugin-legend-filter` | 动态图例计数、安全正则过滤（ReDoS 防护）与邻域置灰 | 11.46 kB | 3.31 kB | 零 DOM |
| `@topo/plugin-minimap` | 世界包围盒等比投影与缩略图反向相机联动 | 2.34 kB | 0.81 kB | 零 DOM |
| `@topo/plugin-ai-layout` | 内网私有模型端点白名单守卫、双向脱敏与确定性执行器 | 14.69 kB | 4.22 kB | 零 DOM |
| `@topo/export-svg` | `<defs>` 复用、四层语义分组与 `escapeXml` 防 XSS 导出 | 8.20 kB | 2.83 kB | 零 DOM |
| `@topo/export-png` | 单 zlib 流多 IDAT 分块流式高清 PNG 编码器（含 `pHYs` DPI） | 10.73 kB | 3.33 kB | 零 DOM |
| `@topo/collab-yjs` | HLC 冲突消解、CRDT 文档同步、在线光标与元素编辑租约 | 59.44 kB | 12.58 kB | 零 DOM |

## 推荐组合安装命令

### 1. 纯只读展示（最小体积）

```bash
pnpm add @topo/core @topo/scene @topo/adapter-kit @topo/vue
```

### 2. 网络运维标准工作台

```bash
pnpm add @topo/core @topo/scene @topo/adapter-kit @topo/vue \
  @topo/preset-itnet @topo/layout @topo/plugin-pathfinder \
  @topo/plugin-legend-filter @topo/plugin-minimap
```

### 3. 导出与多人协同扩展

```bash
pnpm add @topo/export-svg @topo/export-png @topo/collab-yjs
```
