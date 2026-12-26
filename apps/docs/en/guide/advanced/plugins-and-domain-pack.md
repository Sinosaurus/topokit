# Plugin Microkernel & Domain Packs

`@kaiyangjs/core` stays 100% domain-agnostic (enforced by CI fitness checks preventing business-term leakage). All domain-specific node cards, vector icons, commands, custom render layers, and validators are injected through **Domain Packs** and the **PluginHost** microkernel.

## Writing a Custom Plugin

A plugin is a plain `TopoPluginDefinition` object that registers extension points in `setup(ctx)`. If `setup` throws, `PluginHost` automatically rolls back all resources registered by that plugin so the engine stays clean.

```ts
import type { TopoPluginDefinition } from '@kaiyangjs/core';

export function createCloudIconsPlugin(): TopoPluginDefinition {
  return {
    name: 'my-org:cloud-icons',
    version: '1.0.0',
    enforce: 'pre',
    setup(ctx) {
      // 1. Register a 24x24 vector icon for template icon primitives
      ctx.icons.register({
        name: 'k8s-pod',
        viewBox: 24,
        svgPath: 'M12 2L20.5 7V17L12 22L3.5 17V7L12 2ZM12 7.5L16.5 10.2V15.5L12 18.2L7.5 15.5V10.2L12 7.5Z',
      });

      // 2. Register a custom command
      ctx.commands.register({
        id: 'cloud.pingSelected',
        label: 'Probe Selected Connectivity',
        handler: () => {
          const engine = ctx.getEngine();
          return engine?.selection.getIds() ?? [];
        },
      });

      // 3. Register a custom render layer (e.g., SLA rings or heatmaps)
      ctx.renderLayers.register({
        id: 'cloud-sla-ring',
        stage: 'afterNodes',
        zIndex: 10,
        render(frame) {
          // frame exposes ctx, zoom, worldBounds, etc.
          void frame;
        },
      });
    },
  };
}
```

## Custom Node Templates (`NodeTemplateDefinition`)

Node templates use declarative primitives (`rect` / `icon` / `text` / `bar` / `badge`) with built-in LOD fallbacks, rendering identically across Canvas2D, WebGL2, and SVG export:

```ts
import type { DomainPackDefinition } from '@kaiyangjs/core';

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

Pass it via `<TopoView :engine-options="{ domainPacks: [cloudDomainPack] }" />`.

## Official Plugins & Presets

| Package                           | Factory                      | Capabilities                                                                                          |
| :-------------------------------- | :--------------------------- | :---------------------------------------------------------------------------------------------------- |
| `@kaiyangjs/preset-itnet`         | `itNetPack`                  | IT device cards, vector icons, security/subnet/device-type zones, status encodings & i18n dictionary  |
| `@kaiyangjs/plugin-pathfinder`    | `createPathfinderPlugin()`   | N-hop neighborhood, Yen's K-shortest acyclic paths, multi-field search & auto-expand collapsed groups |
| `@kaiyangjs/plugin-legend-filter` | `createLegendFilterPlugin()` | Dynamic legend counts, ReDoS-safe regex filter, neighborhood-preserving dim/hide                      |
| `@kaiyangjs/plugin-minimap`       | —                            | World bounding-box projection & interactive camera viewport sync                                      |
| `@kaiyangjs/plugin-ai-layout`     | —                            | Intranet LLM endpoint guard, bidirectional pseudonymization & deterministic AI layout execution       |
