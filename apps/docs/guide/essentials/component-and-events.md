# 组件、事件与 Composables

`@nova-cbb/topo-vue` 提供了开箱即用的 `<TopoView>` 组件以及一组配套的 `useTopo*` 组合式函数，遵循 Vue 3 的单向数据流与 `v-model` 习惯。

## `<TopoView>` 基础用法

```vue
<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { ElementId, HitTarget, Point, TopoEngineInstance } from '@nova-cbb/topo-core';
import { TopoView } from '@nova-cbb/topo-vue';
import { createItNetDemoDocument, itNetPack } from '@nova-cbb/topo-preset-itnet';

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selected = shallowRef<readonly ElementId[]>([]);
const doc = createItNetDemoDocument();

function onReady(engine: TopoEngineInstance) {
  engineRef.value = engine;
}

function onContextMenu(payload: { target: HitTarget; world: Point; screen: Point; client: Point }) {
  console.log('右键命中:', payload.target.kind, payload.target.id);
}

function resetCamera() {
  topoRef.value?.fitView();
}
</script>

<template>
  <TopoView
    ref="topoRef"
    :document="doc"
    :engine-options="{ domainPacks: [itNetPack] }"
    theme="ops-dark"
    edge-anchor-mode="edge"
    interaction-mode="select"
    renderer="auto"
    v-model:selection="selected"
    @ready="onReady"
    @contextmenu="onContextMenu"
  >
    <template #tooltip="{ target }">
      <div class="tip">{{ target.kind }}: {{ target.id }}</div>
    </template>

    <template #overlay="{ engine }">
      <!-- 在此处挂载自定义悬浮工具条或小地图，可使用 useTopo* Composables -->
      <div class="corner-badge">节点数：{{ engine.state.nodeCount }}</div>
    </template>
  </TopoView>
</template>
```

## 常用 Props 概览

| Prop | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `document` | `TopoDocument` | — | 拓扑文档对象（变更时由桥接器浅比较同步） |
| `engineOptions` | `CreateEngineOptions` | — | 初始化选项，可传入 `domainPacks`、`plugins`、`history` 等 |
| `theme` | `string \| ThemeDefinition` | `'ops-dark'` | 内置 `'ops-dark'` / `'light'` 或自定义主题对象 |
| `zoneDimension` | `string \| null` | `undefined` | 激活的业务分区维度 ID，`null` 表示自由视图 |
| `readonly` | `boolean` | `false` | 只读模式（禁止编辑手势，左键直接拖动画布） |
| `selection` | `readonly ElementId[]` | `[]` | 支持 `v-model:selection` 双向绑定 |
| `highlightedIds` | `ReadonlySet<ElementId>` | `undefined` | 高亮集合（常用于路径分析或搜索命中） |
| `dimmedIds` | `ReadonlySet<ElementId>` | `undefined` | 置灰集合（常用于图例过滤或邻域聚焦） |
| `edgeAnchorMode` | `'edge' \| 'center'` | `'edge'` | 连线端点裁剪模式：贴边连接或中心连接 |
| `flowAnimation` | `FlowAnimationState \| null` | `null` | 链路流转动画状态对象 |
| `interactionMode` | `'select' \| 'pan'` | `'select'` | 默认左键交互模式 |
| `wheelMode` | `'auto' \| 'zoom' \| 'pan'` | `'auto'` | 滚轮行为（自动区分鼠标滚轮与触控板） |
| `renderer` | `'auto' \| 'webgl2' \| 'canvas2d'` | `'auto'` | 渲染后端策略 |
| `locale` | `'zh-CN' \| 'en-US' \| string` | `'zh-CN'` | 画布内置提示语与无障碍播报语言 |
| `autoGroupCollapseOnZoom` | `boolean` | `false` | 缩小时是否根据分组 `expandPolicy` 自动折叠 |

完整属性与类型定义见 [API 参考：@nova-cbb/topo-vue](/api/topo-view)。

## 事件（Emits）

| 事件名 | 载荷 | 触发时机 |
| :--- | :--- | :--- |
| `ready` | `(engine: TopoEngineInstance)` | 引擎初始化并完成首次渲染后触发 |
| `update:selection` | `(ids: readonly ElementId[])` | 选中集变化时触发 |
| `change` | `(changeSet: ChangeSet)` | 任意文档事务提交或撤销/重做后触发 |
| `viewport-change` | `(vp: ViewportState)` | 平移、缩放或 LOD 档位切换时触发 |
| `history-change` | `({ canUndo, canRedo, label? })` | 撤销/重做栈状态变化时触发 |
| `backend-change` | `({ kind, reason })` | 渲染后端初始化或降级/切换时触发 |
| `contextmenu` | `({ target, world, screen, client })` | 在画布或元素上右键时触发 |

## 插槽（Slots）

`<TopoView>` 提供两个轻量插槽，均使用绝对定位叠加在画布上方：

- **`#tooltip="{ target, anchor }"`**：鼠标悬停在节点、连线、分组上时自动跟随光标定位显示（`pointer-events: none`）。
- **`#overlay="{ engine }"`**：铺满画布区域的覆盖层，适合放置悬浮工具栏、缩放控件、图例卡片或小地图。内部子元素只需设置 `pointer-events: auto` 即可交互。

## 使用 `useTopo*` Composables

在 `<TopoView>` 的 `#overlay` 插槽子组件中，可以直接调用内置 Composables，无需层层透传 props：

```vue
<!-- ZoomControls.vue -->
<script setup lang="ts">
import { useTopoViewport, useTopoHistory, useTopoTheme } from '@nova-cbb/topo-vue';

const { zoom, fitView } = useTopoViewport();
const { canUndo, canRedo, undo, redo } = useTopoHistory();
const theme = useTopoTheme();
</script>

<template>
  <div class="floating-controls" style="pointer-events: auto">
    <button :disabled="!canUndo" @click="undo()">撤销</button>
    <button :disabled="!canRedo" @click="redo()">重做</button>
    <button @click="fitView()">适应画布 ({{ Math.round(zoom * 100) }}%)</button>
    <button @click="theme.apply(theme.current.value === 'ops-dark' ? 'light' : 'ops-dark')">
      切换深浅色
    </button>
  </div>
</template>
```

可用 Composables 列表：

- `useTopoEngine()`：返回 `ShallowRef<TopoEngineInstance | null>`
- `useTopoSelection()`：返回 `{ selectedIds, clear }`
- `useTopoHistory()`：返回 `{ canUndo, canRedo, undo, redo }`
- `useTopoViewport()`：返回 `{ zoom, fitView }`
- `useTopoTheme()`：返回 `{ current, apply }`
- `useTopoBackend()`：返回当前生效后端 `ShallowRef<'webgl2' | 'canvas2d'>`
- `useTopoContext()`：获取完整注入上下文

## 组件暴露方法（Expose）

通过 `ref` 引用 `<TopoView>` 实例时，可直接调用以下方法：

- `fitView()`：缩放并居中适配全部可见元素
- `focusNode(id)`：平滑定位并聚焦到指定节点
- `setCamera(x, y, zoom)` / `zoomToCenter(factor)`：精细控制相机视角
- `setRenderer(pref)`：运行时切换 `'auto' | 'webgl2' | 'canvas2d'`
- `exportFullGraphPng(opts?)`：调用分块流式全图高清 PNG 导出
- `getSceneMetrics()` / `getTelemetrySnapshot()`：读取当前图元统计与帧耗时分位指标
