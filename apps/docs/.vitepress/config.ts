import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { defineConfig } from 'vitepress';
import type { ThemeConfig } from 'vitepress-theme-nova';
import { themeMarkdown, themeViteConfig } from 'vitepress-theme-nova/node';

import { fileURLToPath } from 'node:url';

const DOCS_DIR = resolve(import.meta.dirname, '..');
const REPO_ROOT = resolve(DOCS_DIR, '../..');
const novaVite = themeViteConfig();

// 在 pnpm 严格隔离下，vitepress-demo-plugin 作为 vitepress-theme-nova 的间接依赖存在，
// 通过 ESM import.meta.resolve 定位主题包目录后再解析 demo 插件真实路径并加入 alias。
const novaEntryPath = fileURLToPath(import.meta.resolve('vitepress-theme-nova/node'));
const novaRequire = createRequire(novaEntryPath);
const demoPluginStyle = novaRequire.resolve('vitepress-demo-plugin/style.css');
const demoPluginClient = novaRequire.resolve('vitepress-demo-plugin/client');

export default defineConfig<ThemeConfig>({
  lang: 'zh-CN',
  title: 'TopoKit',
  description: '面向万级节点的高性能 Vue 3 企业级拓扑引擎，支持 WebGL2/Canvas2D 双后端、微内核插件、多维分区与实时协同。',
  lastUpdated: true,
  cleanUrls: true,
  head: [
    ['meta', { name: 'theme-color', content: '#1d4ed8' }],
  ],
  markdown: {
    config(md) {
      themeMarkdown(md, {
        demoRoot: resolve(DOCS_DIR, 'demos'),
        mermaidNativeLabels: true
      });
    },
  },
  vite: {
    optimizeDeps: novaVite.optimizeDeps,
    ssr: {
      noExternal: [
        ...(novaVite.ssr.noExternal ?? []),
        'vitepress-demo-plugin',
        '@nova-cbb/topo-core',
        '@nova-cbb/topo-scene',
        '@nova-cbb/topo-layout',
        '@nova-cbb/topo-adapter-kit',
        '@nova-cbb/topo-preset-itnet',
        '@nova-cbb/topo-export-svg',
        '@nova-cbb/topo-export-png',
        '@nova-cbb/topo-plugin-pathfinder',
        '@nova-cbb/topo-plugin-legend-filter',
        '@nova-cbb/topo-plugin-minimap',
        '@nova-cbb/topo-plugin-ai-layout',
        '@nova-cbb/topo-collab-yjs',
        '@nova-cbb/topo-vue',
      ],
    },
    resolve: {
      alias: {
        'vitepress-demo-plugin/style.css': demoPluginStyle,
        'vitepress-demo-plugin/client': demoPluginClient,
        '@nova-cbb/topo-core': resolve(REPO_ROOT, 'packages/core/src/index.ts'),
        '@nova-cbb/topo-scene': resolve(REPO_ROOT, 'packages/scene/src/index.ts'),
        '@nova-cbb/topo-layout': resolve(REPO_ROOT, 'packages/layout/src/index.ts'),
        '@nova-cbb/topo-adapter-kit': resolve(REPO_ROOT, 'packages/adapter-kit/src/index.ts'),
        '@nova-cbb/topo-preset-itnet': resolve(REPO_ROOT, 'packages/presets/itnet/src/index.ts'),
        '@nova-cbb/topo-export-svg': resolve(REPO_ROOT, 'packages/export-svg/src/index.ts'),
        '@nova-cbb/topo-export-png': resolve(REPO_ROOT, 'packages/export-png/src/index.ts'),
        '@nova-cbb/topo-plugin-pathfinder': resolve(REPO_ROOT, 'packages/plugins/pathfinder/src/index.ts'),
        '@nova-cbb/topo-plugin-legend-filter': resolve(REPO_ROOT, 'packages/plugins/legend-filter/src/index.ts'),
        '@nova-cbb/topo-plugin-minimap': resolve(REPO_ROOT, 'packages/plugins/minimap/src/index.ts'),
        '@nova-cbb/topo-plugin-ai-layout': resolve(REPO_ROOT, 'packages/plugins/ai-layout/src/index.ts'),
        '@nova-cbb/topo-collab-yjs': resolve(REPO_ROOT, 'packages/collab-yjs/src/index.ts'),
        '@nova-cbb/topo-vue': resolve(REPO_ROOT, 'packages/vue/src/index.ts'),
      },
    },
  },
  themeConfig: {
    siteTitle: 'TopoKit',
    navTags: [
      { text: 'v3.0', tone: 'brand', title: 'TopoKit v3.0' }
    ],
    nav: [
      { text: '指南', link: '/guide/introduction', activeMatch: '/guide/' },
      { text: '示例', link: '/examples/', activeMatch: '/examples/' },
      { text: 'API', link: '/api/', activeMatch: '/api/' },
      {
        text: '生态包',
        items: [
          { text: '@nova-cbb/topo-vue 组件层', link: '/api/topo-view' },
          { text: '@nova-cbb/topo-core 引擎内核', link: '/api/engine-core' },
          { text: '全量 13 包按需矩阵', link: '/api/' },
        ],
      },
    ],
    sidebar: {
      '/guide/': [
        {
          text: '开始',
          items: [
            { text: '简介', link: '/guide/introduction' },
            { text: '快速上手', link: '/guide/quick-start' },
          ],
        },
        {
          text: '核心基础',
          items: [
            { text: '文档与数据模型', link: '/guide/essentials/data-model' },
            { text: '组件、事件与 Composables', link: '/guide/essentials/component-and-events' },
            { text: '样式、数据编码与主题', link: '/guide/essentials/styling-and-theme' },
            { text: '交互手势、快捷键与只读模式', link: '/guide/essentials/interaction' },
          ],
        },
        {
          text: '深入指南',
          items: [
            { text: '布局算法与增量排布', link: '/guide/advanced/layouts' },
            { text: '嵌套分组与业务分区', link: '/guide/advanced/groups-and-zones' },
            { text: '实时遥测、流转动画与 Diff', link: '/guide/advanced/live-telemetry-and-flow' },
            { text: '插件微内核与领域包扩展', link: '/guide/advanced/plugins-and-domain-pack' },
            { text: 'WebGL2 渲染与万级节点调优', link: '/guide/advanced/performance-and-webgl2' },
            { text: '多人协同与高清导出', link: '/guide/advanced/collab-and-export' },
          ],
        },
      ],
      '/examples/': [
        {
          text: '示例总览',
          items: [
            { text: '拓扑场景示例库', link: '/examples/' },
          ],
        },
        {
          text: '基础与样式定制',
          items: [
            { text: '最小拓扑与纯展示轻量模式', link: '/examples/basic-topology' },
            { text: '自定义设备卡片、图标与多线型路由', link: '/examples/custom-node-edge' },
            { text: '节点、分组与连线自定义样式', link: '/examples/custom-styling' },
          ],
        },
        {
          text: '布局与容器',
          items: [
            { text: '七大布局、框选子图重排与增量加点', link: '/examples/layout-showcase' },
            { text: '嵌套分组折叠与安全域分区泳道', link: '/examples/group-and-zone' },
          ],
        },
        {
          text: '监控与图分析',
          items: [
            { text: '实时告警遥测、链路流转与 Diff 对比', link: '/examples/monitoring-and-flow' },
            { text: 'N 跳邻域、K 最短路与动态图例过滤', link: '/examples/pathfinder-and-legend' },
          ],
        },
        {
          text: '插件、交互与性能',
          items: [
            { text: '微内核插件注入开发', link: '/examples/plugin-development' },
            { text: '上下文右键菜单、工具栏与鹰眼', link: '/examples/context-menu-and-overlay' },
            { text: '大规模千级节点与 WebGL2 / LOD', link: '/examples/large-scale-webgl' },
            { text: '自定义端口锚点与连线动态重连', link: '/examples/ports-and-reconnect' },
            { text: '外部属性检查器与双向编辑表单', link: '/examples/inspector-form' },
          ],
        },
        {
          text: '协同与导出',
          items: [
            { text: '高清分块 PNG / SVG 导出与双屏协同', link: '/examples/export-and-collab' },
          ],
        },
      ],
      '/api/': [
        {
          text: 'API 参考',
          items: [
            { text: 'API 总览与生命周期', link: '/api/' },
            { text: '@nova-cbb/topo-vue 组件与 Composables', link: '/api/topo-view' },
            { text: '@nova-cbb/topo-core 引擎、命令与事件', link: '/api/engine-core' },
            { text: '布局、分析插件、协同与导出', link: '/api/layout-and-plugins' },
          ],
        },
      ],
    },
    outline: {
      level: [2, 3],
      label: '本页目录',
    },
    search: {
      provider: 'local',
    },
    docFooter: {
      prev: '上一篇',
      next: '下一篇',
    },
    footer: {
      message: '基于 VitePress 2 与 vitepress-theme-nova 构建',
      copyright: 'TopoKit Enterprise Topology Engine',
    },
  },
});
