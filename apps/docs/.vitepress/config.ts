import { defineConfig } from 'vitepress';

export default defineConfig({
  lang: 'zh-CN',
  title: 'TopoKit',
  description: '面向万级节点的高性能 Vue 3 企业级拓扑引擎，支持 WebGL2/Canvas2D 双后端、微内核插件、多维分区与实时协同。',
  lastUpdated: true,
  cleanUrls: true,
  head: [
    ['meta', { name: 'theme-color', content: '#0ea5e9' }],
  ],
  themeConfig: {
    siteTitle: 'TopoKit',
    nav: [
      { text: '指南', link: '/guide/introduction', activeMatch: '/guide/' },
      { text: '示例', link: '/examples/', activeMatch: '/examples/' },
      { text: 'API', link: '/api/', activeMatch: '/api/' },
      {
        text: '生态包',
        items: [
          { text: '@topo/vue 组件层', link: '/api/topo-view' },
          { text: '@topo/core 引擎内核', link: '/api/engine-core' },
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
          text: '基础与定制',
          items: [
            { text: '01. 最小拓扑与纯展示轻量模式', link: '/examples/basic-topology' },
            { text: '02. 自定义设备卡片、图标与多线型路由', link: '/examples/custom-node-edge' },
          ],
        },
        {
          text: '布局与容器',
          items: [
            { text: '03. 七大布局、框选子图重排与增量加点', link: '/examples/layout-showcase' },
            { text: '04. 嵌套分组折叠与安全域分区泳道', link: '/examples/group-and-zone' },
          ],
        },
        {
          text: '监控与图分析',
          items: [
            { text: '05. 实时告警遥测、链路流转与 Diff 对比', link: '/examples/monitoring-and-flow' },
            { text: '06. N 跳邻域、K 最短路与动态图例过滤', link: '/examples/pathfinder-and-legend' },
          ],
        },
        {
          text: '协同与导出',
          items: [
            { text: '07. 高清分块 PNG / SVG 导出与双屏协同', link: '/examples/export-and-collab' },
          ],
        },
      ],
      '/api/': [
        {
          text: 'API 参考',
          items: [
            { text: '生态包矩阵与按需安装', link: '/api/' },
            { text: '@topo/vue 组件与 Composables', link: '/api/topo-view' },
            { text: '@topo/core 引擎与事务命令', link: '/api/engine-core' },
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
      message: '基于 VitePress 与 vitepress-theme-nova 构建',
      copyright: 'TopoKit Enterprise Topology Engine',
    },
  },
});
