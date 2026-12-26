# 动画使用（连线流光、节点动效与平滑视口漫游）

对标 AntV X6 **动画 · 动画使用**，完整演示 Kaiyang 内置的三大动画体系：

1. **七种连线动效**：`grow`（一步步延伸流向目标节点）、`arrow-flow`（移动箭头流）、`dash-dot`（虚线+光点）、`dash`（蚂蚁虚线）、`dot`（多粒子）、`comet`（彗星拖尾）、`pulse`（呼吸脉冲），支持 **正向 / 反向 / 双向对流 / 往返回流（`ping-pong` / `round-trip`）**、**速度倍率** 与 **粒子数量** 控制；
2. **五种节点动效**：`pulse`（脉冲光晕）、`ripple`（水波纹扩散）、`breathe`（呼吸缩放）、`shake`（告警抖动）、`rotate-ring`（旋转扫描环），支持通过 `:node-animations` 或 `node.attrs.animation` 独立为任意节点绑定；
3. **平滑相机漫游**：`focusNode` / `fitView` / `zoomToCenter` / `setCamera` 支持 `{ animate: true, durationMs, easing }` 平滑缓动过渡，且在用户手动拖拽或滚轮缩放时自动中断让权。

<demo
  vue="AnimationBasicsDemo.vue"
  title="连线流光、节点动效与平滑视口漫游"
  description="自由切换五种连线特效、流动方向（正向/反向/双向对流）、速度与粒子数、五种节点动效、独立节点告警叠加以及平滑镜头聚焦。"
/>

## 关键能力说明

- **低 LOD 自动全链路节点放大**：开启 `:flow-animation` 且 `keepNodesFixedSize`（默认 `true`）与 `expandAllStepNodes`（默认 `true`）生效时，即使画布处于低缩放倍率，整条链路中所有参与步骤的节点都会立即放大并保持真实可读尺寸，无需等到执行到某一步才逐个跳变放大。
- **三层连线动画配置优先级**：单边 `:edge-animations` prop > 边数据 `edge.attrs.animation` > Visual Lens `edgeFlows` > 全局 `:flow-animation`。
- **独立节点动画与流转解耦**：即使未开启 `:flow-animation`，也可以通过 `:node-animations="{ n3: { effect: 'shake', color: '#f43f5e' } }"` 或在文档节点上声明 `attrs: { animation: { effect: 'ripple', color: '#f59e0b' } }` 单独驱动节点动效，渲染管线会自动按需启停 `requestAnimationFrame`。
- **平滑相机过渡（不抢占交互）**：调用 `topoRef.value?.focusNode('n3', 1.22, { animate: true, durationMs: 420, easing: 'ease-in-out' })` 可实现平滑聚焦；过渡期间一旦检测到用户拖拽或滚轮缩放，立即取消过渡动画。

## 动画线序号 Label 与批量去除动画线

### 1. 为动画线添加序号标签

无论是单条连线的 `:edge-animations`（或 `edge.attrs.animation`），还是多阶段流转动画 `:flow-animation`，均可直接在动画线上渲染圆形/胶囊/圆角矩形序号标签：

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { TopoView, type EdgeAnimationConfig } from '@kaiyangjs/vue';

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const edgeAnimations = ref<Record<string, EdgeAnimationConfig>>({
  e1: { effect: 'comet', order: 1, color: '#38bdf8' },
  e2: { effect: 'comet', orderLabel: { text: '02', shape: 'pill', position: 0.45, background: '#f59e0b' } },
  e3: { effect: 'dash-dot', orderLabel: { text: '核心', shape: 'rounded', background: '#10b981' } },
});

// 批量去除指定动画线
function removeSelectedAnimations() {
  topoRef.value?.removeAnimatedEdges(['e1', 'e2']);
}

// 一键清空全部动画线
function clearAllAnimations() {
  topoRef.value?.clearAnimatedEdges();
}
</script>

<template>
  <TopoView
    ref="topoRef"
    :document="doc"
    v-model:edge-animations="edgeAnimations"
    @animations-removed="({ edgeIds }) => console.log('已移除动画线:', edgeIds)"
  />
</template>
```

### 2. 流转步骤自动编号

在 `:flow-animation` 中设置 `showEdgeOrder: true`，系统会自动为每一步骤中的连线标注 1-based 步骤序号，并支持通过 `step.orderLabel` 或 `step.edgeOrderLabels` 细粒度覆盖：

```ts
const flowAnimation = {
  active: true,
  currentStep: -1,
  showEdgeOrder: true,
  steps: [
    { nodeIds: ['n1', 'n2'], edgeIds: ['e1'] },
    { nodeIds: ['n2', 'n3'], edgeIds: ['e2'], orderLabel: '②' },
    { nodeIds: ['n3', 'n4'], edgeIds: ['e3'], edgeOrderLabels: { e3: { text: '出口', shape: 'pill' } } },
  ],
};
```
