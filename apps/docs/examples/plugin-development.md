# 09. 微内核插件注入开发

**适用场景**：当你希望把业务专属能力（如自定义图标库、专属卡片模板、SLA 级别光环绘制、拓扑规范巡检校验器、插件命令与自定义右键菜单）封装为独立可复用模块，并按依赖顺序热插拔注入 `<TopoView>` 时，可以直接基于 `TopoPluginDefinition` 开发微内核插件。

## 在线交互演示

<demo vue="PluginDevelopmentDemo.vue" title="覆盖 6 大扩展点的自定义微内核插件" description="点击按钮执行插件注册的命令与 SLA 单点风险校验器；右键点击任意节点可唤出插件动态注入的「设为 P0 核心等级」菜单项。" />

## 核心知识点

- **标准插件结构**：实现 `TopoPluginDefinition<Options, Api>`，通过 `:engine-options="{ plugins: [myPlugin] }"` 注入，支持 `dependsOn` 拓扑排序与 `enforce: 'pre' | 'normal' | 'post'` 分级。
- **6 大官方扩展点**：
  1. `ctx.icons.register(...)` — 注册 24×24 SVG 矢量图标；
  2. `ctx.templates.registerNode(...)` — 注册自定义节点模板（内置图元预算校验）；
  3. `ctx.renderLayers.register({ stage: 'afterNodes', render })` — 在 `beforeEdges / afterEdges / afterNodes / afterOverlay` 4 个渲染阶段插入自定义绘制层（异常自动隔离）；
  4. `ctx.commands.register(...)` — 注册插件命令，外部通过 `engine.plugins.executeCommand(id, payload)` 调用；
  5. `ctx.validators.register(...)` — 注册拓扑规范校验器，外部通过 `engine.plugins.runValidators(doc)` 产出结构化告警列表；
  6. `ctx.contextMenu.register(...)` — 按目标类型（`node | edge | group | canvas`）动态贡献右键菜单项。
- **自动资源回收**：插件通过 `ctx.*` 注册的所有扩展项会在引擎销毁或 `engine.plugins.unload(name)` 时自动逆序清理，无需手工解绑。
