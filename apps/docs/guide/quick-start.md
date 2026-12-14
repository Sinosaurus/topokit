# 快速上手

这一页将带你按实际业务场景选择最小依赖组合，并在 5 分钟内跑通第一张可交互的 Vue 3 拓扑图。

## 按场景安装依赖

TopoKit 采用严格按需拆包策略。你可以根据自己的页面是 **纯只读展示** 还是 **完整编辑工作台** 来决定安装哪些包：

### 场景 A：纯展示 / 监控大屏（最轻量）

仅需展示拓扑图、支持平移缩放、点击选中、实时状态高亮与 Tooltip 悬浮提示时，只需要安装核心 4 个包（不含布局、协同与重型工作台 UI）：

```bash
pnpm add @nova-cbb/topo-core @nova-cbb/topo-scene @nova-cbb/topo-adapter-kit @nova-cbb/topo-vue
```

如果你直接使用官方 IT 网络设备卡片与安全域分区，再加一个领域包即可：

```bash
pnpm add @nova-cbb/topo-preset-itnet
```

::: tip 包体参考（实测 ESM + Gzip）
- 核心展示链路（`@nova-cbb/topo-core` + `@nova-cbb/topo-scene` + `@nova-cbb/topo-adapter-kit` + `@nova-cbb/topo-vue`）：约 **87.5 kB gzip**
- `@nova-cbb/topo-preset-itnet`：约 **3.8 kB gzip**
- `@nova-cbb/topo-layout`：约 **9.0 kB gzip**（仅在前端自动排布时需要）
- `@nova-cbb/topo-export-svg` / `@nova-cbb/topo-export-png`：分别约 **2.8 kB** / **3.3 kB gzip**（建议点击导出时动态 `import()` 懒加载）
:::

### 场景 B：完整拓扑编辑与分析工作台

按需叠加布局、图例过滤、路径分析、小地图、导出或多人协同：

```bash
pnpm add @nova-cbb/topo-core @nova-cbb/topo-scene @nova-cbb/topo-adapter-kit @nova-cbb/topo-vue @nova-cbb/topo-preset-itnet \
  @nova-cbb/topo-layout @nova-cbb/topo-plugin-pathfinder @nova-cbb/topo-plugin-legend-filter \
  @nova-cbb/topo-export-svg @nova-cbb/topo-export-png
```

## 第一个拓扑图

下面是一个可直接交互的 Vue 3 单文件组件示例：加载内置 IT 网络演示拓扑，开启深色运维主题、安全域分区视图，并监听选中与就绪事件（点击下方代码展开按钮可查看并复制完整 SFC 源码）。

<demo vue="QuickStartDemo.vue" title="第一个交互拓扑图" description="点击工具栏按钮切换深浅主题与安全域分区视图；支持滚轮缩放、拖拽节点与悬停查看 Tooltip。" />

::: warning 重要：不要用深度 `ref` / `reactive` 包裹引擎实例
`TopoEngineInstance` 内部维护高频空间索引与渲染缓存。保存引擎引用或选中集时，请始终使用 `shallowRef`（不要使用 `ref` 或 `reactive`），否则 Vue 的深度 Proxy 追踪会带来额外开销。
:::

## 只读大屏模式的 3 个建议

如果你的页面只需要做纯展示（例如监控大屏、详情页嵌入拓扑卡片）：

1. 传入 `:readonly="true"`，自动关闭拖拽改坐标、删除与连线编辑，画布左键直接平移。
2. 如果后端已经返回了每个节点的坐标 `views.__none__.positions`，前端无需引入 `@nova-cbb/topo-layout`。
3. 如需支持“导出 PNG / SVG”，在按钮点击回调中使用 `await import('@nova-cbb/topo-export-svg')` 按需加载，避免进入首屏主包。

完整代码可参考 [示例：最小拓扑与纯展示轻量模式](/examples/basic-topology)。

## 下一步

- 了解拓扑 JSON 数据结构：[文档与数据模型](/guide/essentials/data-model)
- 查看 `<TopoView>` 所有属性与事件：[组件、事件与 Composables](/guide/essentials/component-and-events)
