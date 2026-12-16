# 动画使用（连线流光、节点动效与平滑视口漫游）

对标 AntV X6 **动画 · 动画使用**，完整演示 TopoKit 内置的三大动画体系：
1. **六种连线动效**：`grow`（一步步延伸流向目标节点）、`dash-dot`（虚线+光点）、`dash`（蚂蚁虚线）、`dot`（多粒子）、`comet`（彗星拖尾）、`pulse`（呼吸脉冲），支持 **正向 / 反向 / 双向对流**、**速度倍率** 与 **粒子数量** 控制；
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
