# 视口变换、平移缩放与坐标系

对标 AntV X6 的 **画布平移（Panning）· 画布缩放（MouseWheel）· 视口变换（Transform）· 坐标系（Coordinate）· 网格（Grid）** API，集中说明 TopoKit 的相机模型、交互手势配置、编程式视口控制与坐标换算方法。

## 相机与视口状态（`ViewportState`）

引擎内部与 `<TopoView>` 统一维护世界坐标系到屏幕坐标系的仿射变换：

```ts
export interface ViewportState {
  /** 画布水平平移偏移量（屏幕 CSS px） */
  x: number;
  /** 画布垂直平移偏移量（屏幕 CSS px） */
  y: number;
  /** 当前缩放倍率，钳位范围 [0.08, 3.5] */
  zoom: number;
  /** 当前语义 LOD 层级：0=极简点态，1=轮廓，2=轮廓+图标，3=全量详情 */
  lodLevel: 0 | 1 | 2 | 3;
}
```

读取或监听视口变化：

```ts
// 读取引擎当前视口快照
const vp = engine.viewport.getState();

// 监听视口变化（平移、缩放、fitView、LOD 切换均触发）
const sub = engine.events.on('viewport:change', (next) => {
  console.log('zoom:', next.zoom, 'lod:', next.lodLevel);
});
```

在 `<TopoView>` 内部插槽中也可使用 [`useTopoViewport()`](/api/topo-view#usetopoviewport) 响应式获取 `zoom` 与 `fitView`。

## 画布平移与滚轮缩放配置

通过 `<TopoView>` 的交互属性控制鼠标拖拽与滚轮行为：

| 属性                      | 类型                                                 | 默认值      | 说明                                                                                                      |
| :------------------------ | :--------------------------------------------------- | :---------- | :-------------------------------------------------------------------------------------------------------- |
| `interactionMode`         | `'select' \| 'pan'`                                  | `'select'`  | `'select'` 左键框选/拖拽元素；`'pan'` 左键拖动画布平移（任意模式下按住 `Space` 键或中键拖拽均可临时平移） |
| `wheelMode`               | `'auto' \| 'zoom' \| 'pan'`                          | `'auto'`    | `'auto'` 自动区分触控板双指平移与滚轮/捏合缩放；`'zoom'` 滚轮始终缩放；`'pan'` 滚轮始终平移               |
| `minZoom`                 | `number`                                             | `0.08`      | 画布允许的最小缩放层级（类似地图 `minZoom`），对滚轮缩放、捏合缩放与相机 API 全局生效                     |
| `maxZoom`                 | `number`                                             | `3.5`       | 画布允许的最大缩放层级（类似地图 `maxZoom`），动态修改时会即时钳位当前视口倍率                            |
| `initialZoomRange`        | `[number, number] \| { min?: number; max?: number }` | `undefined` | 默认进入（首次自适应视野）时的最小/最大缩放范围，例如 `[0.5, 1.2]`，自动收敛在 `[minZoom, maxZoom]` 内    |
| `defaultZoom`             | `number`                                             | `undefined` | 默认进入时的固定初始缩放层级（类似地图默认 zoom；设置后首次进入居中内容并应用该层级）                     |
| `readonly`                | `boolean`                                            | `false`     | 只读模式下禁止编辑拖拽，但始终保留画布平移与缩放                                                          |
| `autoGroupCollapseOnZoom` | `boolean`                                            | `false`     | 开启后随缩放倍率自动触发分组折叠/展开滞回状态机                                                           |

```vue
<TopoView
  ref="topoRef"
  :document="doc"
  interaction-mode="select"
  wheel-mode="auto"
  :min-zoom="0.4"
  :max-zoom="2.2"
  :initial-zoom-range="[0.6, 1.1]"
  @viewport-change="(vp) => (zoom = vp.zoom)"
/>
```

## 视口变换与平滑过渡动画（`<TopoView>` Expose）

所有相机变换方法均支持可选的 `ViewportTransitionOptions` 参数（开启后自动平滑缓动飞行，且在用户手动拖拽或滚轮缩放时自动中断让权）：

```ts
export interface ViewportTransitionOptions {
  /** 是否启用平滑相机过渡（默认 false，立即生效） */
  animate?: boolean;
  /** 过渡时长（毫秒，默认 320，范围 16 ~ 2000） */
  durationMs?: number;
  /** 缓动曲线（默认 'ease-out'） */
  easing?: 'linear' | 'ease-out' | 'ease-in-out';
}
```

| 方法              | 签名                                                                                            | 说明                                                                                                                                                             |
| :---------------- | :---------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fitView`         | `(opts?: ViewportFitOptions) => void`                                                           | 计算所有可见节点与分组的联合包围盒，自动居中并缩放至完整铺满画布；支持通过 `{ minZoom, maxZoom, padding }` 覆盖本次自适应缩放范围（默认遵循 `initialZoomRange`） |
| `focusNode`       | `(nodeId: ElementId, targetZoom?: number, opts?: ViewportTransitionOptions) => void`            | 将指定节点（若为分组 ID 则取其首个可见后代节点）居中到视口中心；未指定 `targetZoom` 时保持在 `[0.9, 1.35]` 区间                                                  |
| `zoomToCenter`    | `(targetZoom: number, opts?: ViewportTransitionOptions) => void`                                | 以当前画布视口中心为不动点，缩放到绝对目标倍率 `targetZoom`（自动钳位到 `[minZoom, maxZoom]`）                                                                   |
| `getZoomBounds`   | `() => { min: number; max: number }`                                                            | 获取当前生效的全局缩放上下限                                                                                                                                     |
| `setCamera`       | `(next: { tx?: number; ty?: number; zoom?: number }, opts?: ViewportTransitionOptions) => void` | 设置相机平移量 `(tx, ty)` 与绝对缩放倍率 `zoom`，同步触发重绘与 `viewport:change`                                                                                |
| `getSceneMetrics` | `() => { canvasWidth; canvasHeight; camera; positions; zones } \| null`                         | 获取当前画布宽高、相机参数 `{ tx, ty, zoom }`、节点有效世界坐标与分区外框                                                                                        |

```ts
// 缩放到 120%（平滑过渡 240ms）
const metrics = topoRef.value?.getSceneMetrics();
if (metrics) {
  topoRef.value?.zoomToCenter(metrics.camera.zoom * 1.2, { animate: true, durationMs: 240 });
}

// 平滑飞行聚焦并居中到指定节点
topoRef.value?.focusNode('srv-db-01', 1.15, { animate: true, durationMs: 420, easing: 'ease-in-out' });

// 平滑重置画布适应全图
topoRef.value?.fitView({ animate: true, durationMs: 360 });
```

## 坐标系与坐标换算

TopoKit 区分三套坐标系：

| 坐标系                     | 原点与单位                                                         | 典型用途                                                              |
| :------------------------- | :----------------------------------------------------------------- | :-------------------------------------------------------------------- |
| **世界坐标系（World）**    | 拓扑逻辑空间，单位 `wu`（`1 wu = zoom=1 时的 1 CSS px`）           | `ViewState.positions`、节点尺寸、连线拐点、分区外框、布局输出         |
| **屏幕坐标系（Screen）**   | `<TopoView>` 画布左上角 `(0, 0)`，单位 CSS `px`                    | `#overlay` 悬浮工具条定位、`#tooltip` 锚点                            |
| **客户端坐标系（Client）** | 浏览器可视窗口左上角 `(0, 0)`，同 `PointerEvent.clientX / clientY` | `position: fixed` 右键菜单定位、`openContextMenuAt(clientX, clientY)` |

### 换算函数（内置注入 vs 手动公式）

在 `<TopoView>` 内部插槽（`#overlay`、`#popover`）或子组件中，**推荐直接使用内置注入的 `worldToScreen` / `screenToWorld`**：

```ts
// 方式 1：在子组件或插槽内通过 Composable 直接获取
import { useTopoViewport } from '@nova-cbb/topo-vue';
const { zoom, camera, worldToScreen, screenToWorld, fitView } = useTopoViewport();

const screenPt = worldToScreen({ x: 320, y: 180 });
const worldPt = screenToWorld({ x: 120, y: 80 });
```

在画布外部也可基于当前相机状态 `{ tx, ty, zoom }`（来自 `getSceneMetrics().camera` 或 `engine.viewport.getState()`）自行换算：

```ts
// 世界坐标 -> 画布屏幕坐标
function worldToScreen(world: { x: number; y: number }, cam: { tx: number; ty: number; zoom: number }) {
  return {
    x: world.x * cam.zoom + cam.tx,
    y: world.y * cam.zoom + cam.ty,
  };
}

// 画布屏幕坐标 -> 世界坐标
function screenToWorld(screen: { x: number; y: number }, cam: { tx: number; ty: number; zoom: number }) {
  return {
    x: (screen.x - cam.tx) / cam.zoom,
    y: (screen.y - cam.ty) / cam.zoom,
  };
}
```

::: tip 事件回调已自带换算好的坐标
`@node-click`、`@badge-click`、`@contextmenu` 与 `engine.events.on('element:click', ...)` 的回调参数均已同时提供 `world` 与 `screen`（`@contextmenu` 额外提供 `client`），大多数交互场景无需手写换算。
:::

## 网格、背景与智能对齐吸附

### 视图网格与对齐设置（`ViewSettings`）

网格吸附与对齐参数存储在文档视图配置 `doc.views[viewKey].settings` 中：

| 字段            | 类型      | 默认值  | 说明                                           |
| :-------------- | :-------- | :------ | :--------------------------------------------- |
| `snapToGrid`    | `boolean` | `false` | 拖拽节点结束时是否自动对齐到网格点             |
| `gridSize`      | `number`  | `20`    | 网格步长（世界单位 `wu`）                      |
| `autoPinOnDrag` | `boolean` | `false` | 用户手动拖拽节点后是否自动加上 `hard` 钉住锁定 |

网格线颜色与画布背景色由当前主题的语义 Token 控制（详见 [样式与主题 API](/api/style-and-theme)）：

- `color.canvas.bg`：画布底色
- `color.grid.minor` / `color.grid.major`：次/主网格线颜色
- `color.snapline`：拖拽对齐辅助参考线颜色

### 语义 LOD 缩放阈值（`LodThresholdConfig`）

通过 `<TopoView :lod-config="..." />` 可定制 4 档语义细节层级切换阈值：

```ts
import { DEFAULT_LOD_THRESHOLDS, resolveSemanticLodLevel } from '@nova-cbb/topo-scene';
```

- **Level 0（点态）**：极低缩放倍率，仅绘制节点色点与主干边，保障万级节点流畅帧率。
- **Level 1（轮廓）**：绘制节点基本几何轮廓，隐藏文字与徽章。
- **Level 2（轮廓 + 图标）**：显示图标与核心标题，隐藏次要指标条。
- **Level 3（全量详情）**：渲染完整卡片、角标、进度条与边标签。
