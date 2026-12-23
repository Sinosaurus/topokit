# 插件微内核与领域包扩展

`@nova-cbb/topo-core` 严格保持 100% 业务无关（CI 门禁强制检查无 IT/业务词汇泄漏）。所有业务特定的节点卡片、矢量图标、快捷键命令、自定义画布绘制层与校验规则，都通过 **Domain Pack（领域包）** 与 **PluginHost（微内核插件宿主）** 注入。

## 编写一个自定义插件

每个插件是一个实现 `TopoPluginDefinition` 的纯对象，通过 `setup(ctx)` 注册扩展点。如果 `setup` 抛出异常，PluginHost 会自动回滚该插件已注册的所有资源，确保引擎状态不被破坏。

```ts
import type { TopoPluginDefinition } from '@nova-cbb/topo-core';

export function createCloudIconsPlugin(): TopoPluginDefinition {
  return {
    name: 'my-org:cloud-icons',
    version: '1.0.0',
    enforce: 'pre',
    setup(ctx) {
      // 1. 注册 24x24 矢量图标，供节点模板中的 icon 图元绑定
      ctx.icons.register({
        name: 'k8s-pod',
        viewBox: 24,
        svgPath: 'M12 2L20.5 7V17L12 22L3.5 17V7L12 2ZM12 7.5L16.5 10.2V15.5L12 18.2L7.5 15.5V10.2L12 7.5Z',
      });

      // 2. 注册自定义命令（可在命令面板或业务按钮中调用）
      ctx.commands.register({
        id: 'cloud.pingSelected',
        label: '探测选中节点连通性',
        handler: () => {
          const engine = ctx.getEngine();
          return engine?.selection.getIds() ?? [];
        },
      });

      // 3. 注册自定义渲染层（如在节点之后绘制 SLA 水印或热力光圈）
      ctx.renderLayers.register({
        id: 'cloud-sla-ring',
        stage: 'afterNodes',
        zIndex: 10,
        render(frame) {
          // frame 提供 ctx / zoom / worldBounds 等渲染上下文
          void frame;
        },
      });
    },
  };
}
```

## 自定义节点模板（`NodeTemplateDefinition`）

TopoKit 的节点模板使用声明式图元描述（`rect` / `icon` / `text` / `bar` / `badge`），同时支持内置 LOD 降级策略，在 Canvas2D、WebGL2 与 SVG 导出中保持一致外观：

```ts
import type { DomainPackDefinition } from '@nova-cbb/topo-core';

export const cloudDomainPack: DomainPackDefinition = {
  name: '@my-org/preset-cloud',
  version: '1.0.0',
  plugins: [createCloudIconsPlugin()],
  nodeTemplates: [
    {
      type: 'service-card',
      size: { width: 180, height: 68 },
      shape: 'round-rect',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 8,
          fill: { token: 'color.node.surface' },
          stroke: { token: 'color.node.border' },
          strokeWidth: 1.5,
        },
        {
          kind: 'icon',
          id: 'icon',
          box: { x: 10, y: 12, w: 24, h: 24 },
          icon: { bind: 'attrs.iconName', fallback: 'k8s-pod' },
          tint: { token: 'color.node.icon' },
          lod: { minScreenPx: 10 },
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 42, y: 10, w: -10, h: 16 },
          text: { bind: 'label', fallback: 'Unnamed Service' },
          font: { token: 'font.node.title' },
          color: { token: 'color.text.primary' },
          maxLines: 1,
          overflow: 'ellipsis',
        },
        {
          kind: 'text',
          id: 'sub',
          box: { x: 42, y: 30, w: -10, h: 14 },
          text: { bind: 'attrs.endpoint', fallback: '' },
          font: { token: 'font.node.caption' },
          color: { token: 'color.text.secondary' },
          maxLines: 1,
          overflow: 'ellipsis',
        },
        {
          kind: 'bar',
          id: 'load',
          box: { x: 10, y: 54, w: -10, h: 5 },
          value: { bind: 'attrs.metrics.cpu', fallback: 0 },
          max: 100,
          fill: { token: 'color.level.normal' },
          track: { token: 'color.node.track' },
        },
      ],
      lodFallback: [
        { maxScreenSize: 8, render: 'dot' },
        { maxScreenSize: 28, render: 'shape+icon' },
      ],
    },
  ],
};
```

挂载时只需传入 `<TopoView :engine-options="{ domainPacks: [cloudDomainPack] }" />` 即可生效。

## 官方插件一览

| 插件包                                | 工厂函数                     | 能力                                                                |
| :------------------------------------ | :--------------------------- | :------------------------------------------------------------------ |
| `@nova-cbb/topo-preset-itnet`         | `itNetPack`                  | IT 设备卡片、矢量图标、安全域/网段/设备类型分区、状态染色与双语词典 |
| `@nova-cbb/topo-plugin-pathfinder`    | `createPathfinderPlugin()`   | N 跳邻域、Yen's K 最短无环路径、多字段搜索与折叠分组自动展开        |
| `@nova-cbb/topo-plugin-legend-filter` | `createLegendFilterPlugin()` | 动态图例计数、安全正则过滤（防 ReDoS）、邻域保留置灰/隐藏           |
| `@nova-cbb/topo-plugin-minimap`       | —                            | 世界包围盒投影与缩略图反向相机联动                                  |
| `@nova-cbb/topo-plugin-ai-layout`     | —                            | 内网私有模型端点守卫、双向脱敏与确定性 AI 布局计划执行              |
