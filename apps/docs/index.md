---
layout: home

hero:
  name: TopoKit
  text: 面向万级节点的 Vue 3 拓扑引擎
  tagline: 零 DOM 业务无关内核、WebGL2 / Canvas2D 双引擎渲染、按需拆包与声明式领域扩展，从轻量只读展示到企业级运维编排工作台一站覆盖。
  image:
    src: /logo-hero.svg
    alt: TopoKit Logo
  actions:
    - theme: brand
      text: 快速上手
      link: /guide/quick-start
    - theme: alt
      text: 浏览拓扑示例
      link: /examples/
    - theme: alt
      text: 在线演练场
      link: /playground/
      target: _blank
      rel: noreferrer
    - theme: alt
      text: API 参考
      link: /api/

features:
  - title: 渐进式按需加载
    details: 16 个独立 ESM 包严格分层。纯展示场景只需 @nova-cbb/topo-core + @nova-cbb/topo-scene + @nova-cbb/topo-canvas + @nova-cbb/topo-vue（核心按需组合），布局、导出、协同与插件全部按需引入。
  - title: WebGL2 + Canvas2D 双后端
    details: 内置混合 BVH 空间索引与 4 级语义 LOD，大规模拓扑自动切换 WebGL2 实例化渲染，环境受限时无感回退 Canvas2D。
  - title: 业务分区与嵌套分组正交
    details: Zone 分区按节点属性实时投影且不破坏原坐标，支持 VPSC 自动防重叠；Group 分组支持无限嵌套、缩放自动折叠与跨分区片段呈现。
  - title: 四种连线路由与手动拐点
    details: 原生支持平行贝塞尔自动曲线、直线、90° 曼哈顿正交折线（含通道平移滑块）与相对坐标多拐点折线，端点拖拽自动贴边吸附。
  - title: 零历史实时遥测与流转动画
    details: LiveMetricsChannel 将 2Hz+ 监控指标与撤销栈彻底隔离；支持多阶段链路流转动画与双版本拓扑结构 Diff 高亮。
  - title: 微内核插件与 CRDT 协同
    details: 统一 PluginHost 支持自定义节点模板、矢量图标、命令、渲染层与右键菜单；官方内置 Yjs CRDT 协同、N 跳寻路、动态图例与分块高清 PNG/SVG 导出。
---

<script setup>
import { withBase } from 'vitepress';
</script>

## 90 秒了解 TopoKit v3.0

快速浏览 TopoKit 的零 DOM 微内核架构、万级节点 WebGL2 / Canvas2D 双引擎性能、业务分区与分组正交交互，以及多人协同与内网私有 AI 布局能力：

<div style="margin: 20px 0 36px; border-radius: 16px; overflow: hidden; border: 1px solid rgba(56, 189, 248, 0.28); box-shadow: 0 18px 48px rgba(2, 6, 23, 0.35); background: #050a14;">
  <video
    controls
    playsinline
    preload="metadata"
    :poster="withBase('/videos/TopoKit_v3_Intro_poster.jpg')"
    style="display: block; width: 100%; height: auto; aspect-ratio: 16 / 9;"
  >
    <source :src="withBase('/videos/TopoKit_v3_Intro.mp4')" type="video/mp4" />
    您的浏览器暂不支持 HTML5 视频播放，可<a :href="withBase('/videos/TopoKit_v3_Intro.mp4')" download>点击下载介绍视频</a>。
  </video>
</div>

## 5 分钟感受 TopoKit

只需准备一份声明式 `TopoDocument` 并挂载 `<TopoView>`，即可获得缩放、平移、选中、主题切换与语义 LOD 能力：

```vue
<script setup lang="ts">
import { shallowRef } from 'vue';
import type { ElementId } from '@nova-cbb/topo-core';
import { TopoView } from '@nova-cbb/topo-vue';
import { itNetPack, createItNetDemoDocument } from '@nova-cbb/topo-preset-itnet';

const doc = createItNetDemoDocument();
const selection = shallowRef<readonly ElementId[]>([]);
</script>

<template>
  <div style="width: 100%; height: 560px">
    <TopoView
      :document="doc"
      :engine-options="{ domainPacks: [itNetPack] }"
      theme="dark"
      v-model:selection="selection"
    />
  </div>
</template>
```

::: tip 学习路径建议
- **刚接触 TopoKit**：按顺序阅读 [简介](/guide/introduction) → [快速上手](/guide/quick-start) → [核心基础](/guide/essentials/data-model)。
- **直接找业务写法**：直接打开 [拓扑场景示例库](/examples/)，每个示例都提供完整的 Vue 3 SFC 代码与关键配置拆解。
- **只做只读大屏展示**：重点查看 [纯展示轻量接入示例](/examples/basic-topology)。
:::
