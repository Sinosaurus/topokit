# 多条连线同时出发、并行分流与箭头回流

在微服务扇出广播、主备双活切换、全链路压测与故障回溯等场景中，往往需要**同时触发多条连线**执行流转动画，或在到达目标节点后让箭头沿原路**自动回流**。

Kaiyang 提供四种开箱即用的多边并发触发方式，所有同时出发的连线共享同一全局时钟相位，确保多条分支同步启停、不漂移：

1. **单步多边扇出（Fan-Out）**：在 `FlowAnimationStep.edgeIds` 中填入多条出边 ID，到达该步骤时从源节点同时向多个下游发射；
2. **全链路并行模式（`mode: 'parallel'`）**：将所有步骤中的所有连线一次性同时激活；
3. **指定多步并发（`activeSteps: number[]`）**：精确指定需要同时点亮与流转的多个步骤下标；
4. **独立多边字典（`:edge-animations`）**：为每条连线单独配置特效、主色、速度、序号标签与 `ping-pong` / `round-trip` 箭头回流。

<demo
  vue="AnimationMultiEdgeDemo.vue"
  title="多条连线同时出发、并行分流与箭头回流"
  description="切换单点 4 路扇出、全链路并行并发、指定多步同时激活以及多边异色并发 + 箭头回流四种模式。"
/>

## 常用写法

### 1. 同一步骤同时触发多条出边（扇出 / 平行边并发）

```ts
const flowAnimation = {
  active: true,
  currentStep: 0,
  effect: 'grow',
  direction: 'ping-pong', // 到达终点后沿原路反向回流，箭头同步翻转
  reflow: true,
  steps: [
    {
      nodeIds: ['gw', 'risk', 'billing', 'order'],
      edgeIds: ['e-gw-risk-1', 'e-gw-risk-2', 'e-gw-billing', 'e-gw-order'],
    },
  ],
};
```

### 2. 全步骤并行或指定多步同时激活

```ts
// 方式 A：所有步骤同时出发
const parallelFlow = {
  active: true,
  mode: 'parallel' as const,
  currentStep: -1,
  effect: 'arrow-flow' as const,
  steps,
};

// 方式 B：仅同时激活第 0 步与第 2 步
const multiStepFlow = {
  active: true,
  currentStep: 0,
  activeSteps: [0, 2],
  effect: 'comet' as const,
  steps,
};
```

### 3. 多条连线独立配色与箭头回流（`edgeAnimations`）

```ts
const edgeAnimations = {
  'e-gw-risk-1': { effect: 'arrow-flow', direction: 'ping-pong', color: '#38bdf8', order: '1A' },
  'e-gw-risk-2': { effect: 'arrow-flow', direction: 'ping-pong', color: '#0ea5e9', order: '1B' },
  'e-gw-billing': { effect: 'grow', reflow: true, color: '#10b981', order: '2' },
  'e-gw-order': { effect: 'grow', reflow: true, color: '#f59e0b', order: '3' },
};
```
