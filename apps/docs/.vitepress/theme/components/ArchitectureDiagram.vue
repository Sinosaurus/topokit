<script setup lang="ts">
interface ArchPackage {
  name: string;
  desc: string;
}

interface ArchLayer {
  level: string;
  title: string;
  subtitle: string;
  packages: ArchPackage[];
  traits: string[];
  tone: 'app' | 'eco' | 'geo' | 'core';
}

import { computed } from 'vue';
import { useData } from 'vitepress';

const { lang } = useData();
const isEn = computed(() => lang.value.toLowerCase().startsWith('en'));

const zhLayers: ArchLayer[] = [
  {
    level: '01',
    title: '应用与框架层',
    subtitle: '面向业务应用的响应式组件封装与画布生命周期桥接',
    packages: [
      { name: '@kaiyangjs/vue', desc: '<TopoView> 组件 + 7 个 useTopo* Composables' },
      { name: '@kaiyangjs/adapter-kit', desc: 'Props 浅比较桥接 / 受控选区 / GL 配额管理' },
    ],
    traits: ['Vue 3 渲染层', '浏览器 DOM'],
    tone: 'app',
  },
  {
    level: '02',
    title: '生态与领域层',
    subtitle: '垂直领域开箱预设、图分析插件、多人协同与高清导出能力',
    packages: [
      { name: '@kaiyangjs/preset-itnet', desc: 'IT 网络设备卡片、矢量图标与安全域分区预设' },
      { name: '@kaiyangjs/plugin-*', desc: 'pathfinder / legend-filter / minimap / ai-layout' },
      { name: '@kaiyangjs/collab-yjs & export-*', desc: 'Yjs CRDT 实时协同 / SVG & 分块 PNG 导出' },
    ],
    traits: ['按需引入', '零冗余拆包'],
    tone: 'eco',
  },
  {
    level: '03',
    title: '几何与布局层',
    subtitle: '纯 TypeScript 空间计算、混合 BVH 索引、多线型路由与确定性布局',
    packages: [
      { name: '@kaiyangjs/scene', desc: 'BVH 空间拾取 / 4 线型路由 / 语义 LOD / 对齐吸附' },
      { name: '@kaiyangjs/layout', desc: '7 种批量布局 / 框选子图重排 / 增量锚定与 Rebase' },
    ],
    traits: ['零 DOM 依赖', '支持 Web Worker'],
    tone: 'geo',
  },
  {
    level: '04',
    title: '微内核与协议层',
    subtitle: '业务无关的文档协议、原子事务引擎、高频遥测旁路与插件宿主',
    packages: [
      { name: '@kaiyangjs/core', desc: '27 种原子事务 / 撤销栈 / 样式编码 / 主题 / LiveMetrics / PluginHost' },
    ],
    traits: ['零 DOM 依赖', 'Node / Worker 通用'],
    tone: 'core',
  },
];

const enLayers: ArchLayer[] = [
  {
    level: '01',
    title: 'Application & Framework Layer',
    subtitle: 'Reactive Vue 3 component wrapper and canvas lifecycle bridge',
    packages: [
      { name: '@kaiyangjs/vue', desc: '<TopoView> component + 7 useTopo* composables' },
      { name: '@kaiyangjs/adapter-kit', desc: 'Shallow-diff props bridge / controlled selection / GL quota' },
    ],
    traits: ['Vue 3 Renderer', 'Browser DOM'],
    tone: 'app',
  },
  {
    level: '02',
    title: 'Ecosystem & Domain Layer',
    subtitle: 'Out-of-the-box domain presets, graph analysis plugins, collab & export',
    packages: [
      { name: '@kaiyangjs/preset-itnet', desc: 'IT network device cards, vector icons & security-zone presets' },
      { name: '@kaiyangjs/plugin-*', desc: 'pathfinder / legend-filter / minimap / ai-layout' },
      { name: '@kaiyangjs/collab-yjs & export-*', desc: 'Yjs CRDT real-time collab / SVG & tiled PNG export' },
    ],
    traits: ['On-Demand Import', 'Tree-Shakable'],
    tone: 'eco',
  },
  {
    level: '03',
    title: 'Geometry & Layout Layer',
    subtitle: 'Pure TypeScript spatial indexing, hybrid BVH, multi-routing & deterministic layouts',
    packages: [
      { name: '@kaiyangjs/scene', desc: 'BVH picking / 4 edge routers / semantic LOD / snap alignment' },
      { name: '@kaiyangjs/layout', desc: '7 batch layouts / subgraph relayout / incremental anchor & rebase' },
    ],
    traits: ['Zero-DOM', 'Web Worker Ready'],
    tone: 'geo',
  },
  {
    level: '04',
    title: 'Microkernel & Protocol Layer',
    subtitle: 'Domain-agnostic document protocol, atomic transactions, live metrics & plugin host',
    packages: [
      {
        name: '@kaiyangjs/core',
        desc: '27 atomic commands / undo stack / style encodings / themes / LiveMetrics / PluginHost',
      },
    ],
    traits: ['Zero-DOM', 'Node / Worker Ready'],
    tone: 'core',
  },
];

const layers = computed(() => (isEn.value ? enLayers : zhLayers));
</script>

<template>
  <div class="topo-arch" role="region" :aria-label="isEn ? 'Kaiyang 4-Layer Architecture' : 'Kaiyang 四层分层架构图'">
    <div class="arch-legend">
      <span class="arch-legend-item">
        <span class="arch-swatch arch-swatch--layer" />
        {{ isEn ? 'Architecture Layers & Packages' : '架构分层与包含子包' }}
      </span>
      <span class="arch-legend-item">
        <span class="arch-swatch arch-swatch--trait" />
        {{ isEn ? 'Runtime Boundary / Traits' : '运行边界 / 工程特性' }}
      </span>
      <span class="arch-legend-item">
        <span class="arch-swatch arch-swatch--dep" />
        {{ isEn ? 'Unidirectional Dependencies (Top → Down)' : '单向依赖方向（上层依赖下层）' }}
      </span>
    </div>

    <div class="arch-flow">
      <div v-for="(layer, idx) in layers" :key="layer.level" class="arch-row">
        <!-- 中央主轴：架构分层卡片 + 向下依赖箭头 -->
        <div class="arch-main-col">
          <div class="arch-card" :class="`arch-card--${layer.tone}`">
            <div class="arch-card-head">
              <span class="arch-step">L{{ layer.level }}</span>
              <span class="arch-title">{{ layer.title }}</span>
            </div>
            <div class="arch-subtitle">{{ layer.subtitle }}</div>
            <div class="arch-pkg-grid" :class="{ 'arch-pkg-grid--single': layer.packages.length === 1 }">
              <div v-for="pkg in layer.packages" :key="pkg.name" class="arch-pkg">
                <code class="arch-pkg-name">{{ pkg.name }}</code>
                <span class="arch-pkg-desc">{{ pkg.desc }}</span>
              </div>
            </div>
          </div>

          <div v-if="idx < layers.length - 1" class="arch-arrow-down" aria-hidden="true">
            <span class="arch-arrow-stem" />
            <span class="arch-arrow-head" />
          </div>
        </div>

        <!-- 右侧分支：仿生命周期图风格的虚线运行边界标签 -->
        <div class="arch-trait-col">
          <span class="arch-branch-line" aria-hidden="true" />
          <div class="arch-trait-group">
            <span
              v-for="trait in layer.traits"
              :key="trait"
              class="arch-trait-badge"
              :class="{ 'arch-trait-badge--zerodom': trait.includes('零 DOM') }"
            >
              {{ trait }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.topo-arch {
  margin: 20px 0 28px;
  padding: 24px 20px 26px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
}

.arch-legend {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 20px;
  margin-bottom: 22px;
  padding-bottom: 14px;
  border-bottom: 1px dashed var(--vp-c-divider);
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.arch-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.arch-swatch {
  display: inline-block;
  width: 14px;
  height: 10px;
  border-radius: 3px;
}

.arch-swatch--layer {
  background: var(--vp-c-brand-1);
}

.arch-swatch--trait {
  border: 1.5px dashed #d97706;
  background: rgba(217, 119, 6, 0.1);
}

.arch-swatch--dep {
  border-bottom: 2px solid var(--vp-c-brand-1);
  border-radius: 0;
  height: 4px;
}

.arch-flow {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.arch-row {
  display: grid;
  grid-template-columns: minmax(320px, 600px) minmax(170px, 230px);
  align-items: start;
  width: 100%;
  max-width: 840px;
}

.arch-main-col {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.arch-card {
  width: 100%;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1.5px solid var(--vp-c-brand-1);
  background: var(--vp-c-bg);
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.05);
  transition:
    transform 0.16s ease,
    box-shadow 0.16s ease;
}

.arch-card:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(29, 78, 216, 0.12);
}

.arch-card--app {
  border-color: var(--vp-c-brand-1);
  background: linear-gradient(135deg, var(--vp-c-brand-soft), var(--vp-c-bg) 65%);
}

.arch-card--eco {
  border-color: #0284c7;
}

.arch-card--geo {
  border-color: #2563eb;
}

.arch-card--core {
  border-color: #1e3a8a;
  background: linear-gradient(135deg, rgba(30, 58, 138, 0.1), var(--vp-c-bg) 68%);
}

.dark .arch-card--core {
  border-color: #60a5fa;
  background: linear-gradient(135deg, rgba(37, 99, 235, 0.18), var(--vp-c-bg) 68%);
}

.arch-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.arch-step {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.arch-card--eco .arch-step {
  background: #0284c7;
}

.arch-card--geo .arch-step {
  background: #2563eb;
}

.arch-card--core .arch-step {
  background: #1e3a8a;
}

.dark .arch-card--core .arch-step {
  background: #3b82f6;
}

.arch-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--vp-c-text-1);
}

.arch-subtitle {
  font-size: 12px;
  line-height: 1.5;
  color: var(--vp-c-text-2);
  margin-bottom: 10px;
}

.arch-pkg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  gap: 8px;
}

.arch-pkg-grid--single {
  grid-template-columns: 1fr;
}

.arch-pkg {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
}

.arch-pkg-name {
  font-size: 12px;
  font-weight: 700;
  color: var(--vp-c-brand-1);
  font-family: var(--vp-font-family-mono);
  background: transparent;
  padding: 0;
}

.arch-pkg-desc {
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--vp-c-text-2);
}

/* 垂直连接箭头 */
.arch-arrow-down {
  display: flex;
  flex-direction: column;
  align-items: center;
  height: 26px;
}

.arch-arrow-stem {
  width: 2px;
  flex: 1;
  background: var(--vp-c-brand-1);
  opacity: 0.55;
}

.arch-arrow-head {
  width: 0;
  height: 0;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  border-top: 7px solid var(--vp-c-brand-1);
  opacity: 0.85;
}

/* 右侧虚线分支标签 */
.arch-trait-col {
  display: flex;
  align-items: center;
  padding-top: 26px;
}

.arch-branch-line {
  width: 24px;
  height: 0;
  border-top: 1.5px dashed #d97706;
  flex-shrink: 0;
}

.arch-trait-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.arch-trait-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border-radius: 6px;
  border: 1.5px dashed #d97706;
  background: rgba(217, 119, 6, 0.08);
  color: #b45309;
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

.arch-trait-badge--zerodom {
  border-color: #0284c7;
  background: rgba(2, 132, 199, 0.08);
  color: #0369a1;
}

.dark .arch-branch-line {
  border-top-color: #f59e0b;
}

.dark .arch-trait-badge {
  border-color: #f59e0b;
  background: rgba(245, 158, 11, 0.14);
  color: #fcd34d;
}

.dark .arch-trait-badge--zerodom {
  border-color: #38bdf8;
  background: rgba(56, 189, 248, 0.14);
  color: #7dd3fc;
}

@media (max-width: 768px) {
  .arch-row {
    grid-template-columns: 1fr;
    gap: 8px;
  }

  .arch-trait-col {
    padding-top: 0;
    padding-bottom: 10px;
    justify-content: center;
  }

  .arch-branch-line {
    display: none;
  }
}
</style>
