import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { defineConfig } from 'vitepress';
import type { ThemeConfig } from 'vitepress-theme-nova';
import { themeMarkdown, themeViteConfig } from 'vitepress-theme-nova/node';

import { fileURLToPath } from 'node:url';
import { listPublishablePackages, replImportMap, sourceAliases } from '../../../tooling/workspace-packages.mjs';

const DOCS_DIR = resolve(import.meta.dirname, '..');
const normalizeBase = (raw: string): string => {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '/') return '/';
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}/`;
};

const DOCS_BASE = normalizeBase(process.env.DOCS_BASE || '/');
// 内网/子路径部署自动同源指向 ${DOCS_BASE}playground/；如演练场独立部署可通过 PLAYGROUND_URL 覆盖
const PLAYGROUND_URL = (process.env.PLAYGROUND_URL || '').trim() || '/playground/';
const novaVite = themeViteConfig();

// 在 pnpm 严格隔离下，vitepress-demo-plugin / @vue/repl / es-module-shims 作为 vitepress-theme-nova 的间接依赖存在，
// 通过 ESM import.meta.resolve 定位主题包真实目录后再解析其真实路径并加入 alias。
const novaEntryPath = fileURLToPath(import.meta.resolve('vitepress-theme-nova/node'));
const novaRequire = createRequire(novaEntryPath);
const novaNodeModules = resolve(novaEntryPath, '../../../..');
const demoPluginStyle = novaRequire.resolve('vitepress-demo-plugin/style.css');
const demoPluginClient = novaRequire.resolve('vitepress-demo-plugin/client');
const vueReplCodemirror = resolve(novaNodeModules, '@vue/repl/dist/codemirror-editor.js');
const vueReplEntry = resolve(novaNodeModules, '@vue/repl/dist/vue-repl.js');

export default defineConfig<ThemeConfig>({
  base: DOCS_BASE,
  lang: 'zh-CN',
  title: 'TopoKit',
  description: '面向万级节点的高性能 Vue 3 企业级拓扑引擎，支持 WebGL2/Canvas2D 双后端、微内核插件、多维分区与实时协同。',
  lastUpdated: true,
  cleanUrls: true,
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${DOCS_BASE}logo.svg` }],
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
    define: {
      __TOPO_REPL_IMPORT_MAP__: JSON.stringify(replImportMap()),
    },
    optimizeDeps: novaVite.optimizeDeps,
    ssr: {
      noExternal: [
        ...(novaVite.ssr.noExternal ?? []),
        'vitepress-demo-plugin',
        ...listPublishablePackages().map(p => p.name),
      ],
    },
    resolve: {
      alias: {
        'vitepress-demo-plugin/style.css': demoPluginStyle,
        'vitepress-demo-plugin/client': demoPluginClient,
        '@vue/repl/codemirror-editor': vueReplCodemirror,
        '@vue/repl': vueReplEntry,
        ...sourceAliases({ includePrivate: false }),
      },
    },
  },
  themeConfig: {
    logo: '/logo.svg',
    fullWidth: true,
    siteTitle: 'TopoKit',
    navTags: [
      { text: 'v3.0', tone: 'brand', title: 'TopoKit v3.0' }
    ],
    nav: [
      { text: '指南', link: '/guide/introduction', activeMatch: '/guide/' },
      { text: '示例', link: '/examples/', activeMatch: '/examples/' },
      { text: 'API', link: '/api/', activeMatch: '/api/' },
      { text: '协议接入', link: '/protocols/', activeMatch: '/protocols/' },
      { text: '演练场', link: PLAYGROUND_URL, target: '_blank', rel: 'noreferrer' },
      {
        text: '生态包',
        items: [
          { text: '@nova-cbb/topo-vue 组件层', link: '/api/topo-view' },
          { text: '@nova-cbb/topo-core 引擎内核', link: '/api/engine-core' },
          { text: '@nova-cbb/topo-adapter-x6 X6 适配器', link: '/protocols/antv-x6' },
          { text: '全量 15 包按需矩阵', link: '/api/' },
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
          text: '示例总览（对标 AntV X6）',
          items: [
            { text: '拓扑场景示例库', link: '/examples/' },
          ],
        },
        {
          text: '场景案例（Showcase）',
          items: [
            { text: 'AI 智能体 DAG 流程编排', link: '/examples/showcase-dag-workflow' },
            { text: '最小拓扑与纯展示轻量模式', link: '/examples/basic-topology' },
            { text: '大规模千级节点与 WebGL2 / LOD', link: '/examples/large-scale-webgl' },
            { text: '宏观星图（聚簇与跨簇光弧）', link: '/examples/macro-constellation' },
            { text: '2D / 2.5D（3D）立体视角切换', link: '/examples/view-2d-3d' },
            { text: '外部属性检查器与双向编辑表单', link: '/examples/inspector-form' },
          ],
        },
        {
          text: '节点（Node）',
          items: [
            { text: '内置节点形态画廊', link: '/examples/node-builtin-shapes' },
            { text: '自定义设备卡片与多线型路由', link: '/examples/custom-node-edge' },
            { text: '图标图形 + 底部文字自定义节点', link: '/examples/node-icon-label-below' },
            { text: '节点 SVG 图标与动态着色', link: '/examples/node-svg-icon-color' },
            { text: '节点大小、圆角与文字排版自定义', link: '/examples/node-style-custom' },
            { text: '节点角标与聚合徽章展示', link: '/examples/node-badges' },
            { text: '节点角标高级排布与自定义样式', link: '/examples/node-badges-layout' },
            { text: '节点、分组与连线自定义样式', link: '/examples/custom-styling' },
            { text: '自定义端口锚点与连线动态重连', link: '/examples/ports-and-reconnect' },
            { text: '嵌套分组折叠与安全域分区泳道', link: '/examples/group-and-zone' },
            { text: '节点工具（悬浮条与缩放手柄）', link: '/examples/node-tools' },
          ],
        },
        {
          text: '边（Edge）',
          items: [
            { text: '边样式与全局线宽', link: '/examples/edge-styling' },
            { text: '边箭头与双向标记', link: '/examples/edge-arrows' },
            { text: '边标签与动态数据标注', link: '/examples/edge-labels' },
            { text: '边标签多文案、位置与样式自定义', link: '/examples/edge-label-styling' },
            { text: '手动创建连线（拖拽端口与连线模式）', link: '/examples/edge-connect' },
            { text: '边连线形态、平行边扇形与锚点', link: '/examples/edge-connectors' },
            { text: '边辅助工具（拐点、滑块与悬浮条）', link: '/examples/edge-tools' },
          ],
        },
        {
          text: '动画（Animation）',
          items: [
            { text: '动画使用（流光、脉冲与步进）', link: '/examples/animation-basics' },
            { text: '动画线序号与批量去除动画线', link: '/examples/animation-order-batch' },
            { text: '动画案例（实时遥测、流转与 Diff）', link: '/examples/monitoring-and-flow' },
          ],
        },
        {
          text: '布局（Layout）',
          items: [
            { text: '一般布局（七大布局与增量加点）', link: '/examples/layout-showcase' },
            { text: '树布局（组织架构 / 脑图 / 辐射）', link: '/examples/layout-tree' },
          ],
        },
        {
          text: '企业级高级能力',
          items: [
            { text: 'N 跳邻域、K 最短路与动态图例过滤', link: '/examples/pathfinder-and-legend' },
            { text: '节点与分组显隐控制', link: '/examples/node-visibility' },
            { text: '战术标绘与矢量态势标注', link: '/examples/tactical-plot' },
            { text: '微内核插件注入开发', link: '/examples/plugin-development' },
            { text: '上下文右键菜单、工具栏与鹰眼', link: '/examples/context-menu-and-overlay' },
            { text: '删除节点与连线前二次确认弹框', link: '/examples/delete-confirm' },
            { text: '高清分块 PNG / SVG 导出与双屏协同', link: '/examples/export-and-collab' },
          ],
        },
      ],
      '/protocols/': [
        {
          text: '外部协议接入',
          items: [
            { text: '协议接入架构与自定义 Adapter', link: '/protocols/' },
            { text: 'AntV X6 适配器 (@nova-cbb/topo-adapter-x6)', link: '/protocols/antv-x6' },
          ],
        },
      ],
      '/api/': [
        {
          text: '总览',
          items: [
            { text: 'API 总览与生命周期', link: '/api/' },
          ],
        },
        {
          text: '画布（Graph）',
          items: [
            { text: '画布配置、事件、插槽与 Composables', link: '/api/topo-view' },
            { text: '视口变换、平移缩放与坐标系', link: '/api/viewport-and-coordinate' },
          ],
        },
        {
          text: '元素（Element）',
          items: [
            { text: '节点、连接桩与角标', link: '/api/node' },
            { text: '边、路由、箭头与流转动画', link: '/api/edge' },
            { text: '分组、下钻与业务分区', link: '/api/group-and-zone' },
            { text: '样式、主题与数据编码', link: '/api/style-and-theme' },
          ],
        },
        {
          text: '内核与数据模型（Engine）',
          items: [
            { text: '无头引擎、事务命令与事件', link: '/api/engine-core' },
          ],
        },
        {
          text: '扩展生态（Extensions）',
          items: [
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
    socialLinks: [
      { icon: 'github', link: 'https://github.com/Sinosaurus/topokit' },
    ],
    footer: {
      message: '基于 VitePress 2 与 vitepress-theme-nova 构建',
      copyright: 'TopoKit Enterprise Topology Engine',
    },
  },
});
