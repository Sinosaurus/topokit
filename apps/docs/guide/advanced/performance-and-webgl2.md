# WebGL2 渲染与万级节点调优

TopoKit 针对中大型拓扑（1,000 ~ 10,000+ 节点与边）做了多层渲染与空间索引优化，确保缩放平移与拖拽交互持续稳定流畅。

## 双引擎渲染管线（WebGL2 + Canvas2D）

`<TopoView>` 默认使用 `renderer="auto"`，内部自动管理双画布渲染管线：

- **WebGL2 实例化后端**：将背景分区框、节点卡片底形与批量连线打包为 GPU Instanced Buffers 一次绘制，大幅降低万级图元时的 CPU DrawCall 开销；文本标签与高精度矢量图标叠加在顶层按需绘制。
- **Canvas2D 后端**：当运行环境不支持 WebGL2、或浏览器触发 `webglcontextlost` 且超过配额时，无缝回退到 Canvas2D 并触发 `@backend-change` 事件通知上层，用户完全无感知。
- **单页多实例 GPU 上下文配额保护**：`@nova-cbb/topo-adapter-kit` 会统一管理同页面多个 `<TopoView>` 实例的 WebGL 上下文数量，避免超出浏览器上限导致白屏。

你可以显式指定渲染模式：

```vue
<!-- 自动策略（推荐） -->
<TopoView :document="doc" renderer="auto" @backend-change="onBackendChange" />

<!-- 强制 Canvas2D（例如轻量小图或低配嵌入式环境） -->
<TopoView :document="doc" renderer="canvas2d" />
```

## 4 级语义 LOD（Level of Detail）

随着缩放比例 `zoom` 变化，画布会自动按语义层级裁剪细节，避免在宏观视角下绘制大量肉眼看不清的文字与进度条：

| LOD 级别 | 视觉呈现 | 适用缩放区间（默认） |
| :--- | :--- | :--- |
| `LOD 0`（宏观） | 仅绘制圆点/色块与大号分区/分组标题 | 极低缩放俯瞰全景 |
| `LOD 1`（概览） | 节点外框 + 核心图标 + 关键告警徽章 | 中低缩放浏览结构 |
| `LOD 2`（标准） | 完整卡片、标题、状态边框与连线标签 | 日常编辑与巡检 |
| `LOD 3`（精详） | 全量副标题（IP）、进度条与细粒度手柄 | 放大排查单点故障 |

你可以通过 `lod-config` 自定义切换阈值：

```vue
<TopoView
  :document="doc"
  :lod-config="{ l0Max: 0.25, l1Max: 0.55, l2Max: 0.95 }"
/>
```

## 拖拽局部重绘与静态场景缓存

在拖拽节点或平移视口时，TopoKit 不会每帧重算整张图的静态几何：

1. **静态快照缓存**：未发生文档变更时，节点包围盒、混合 BVH 空间索引与平行边路由均复用缓存。
2. **动态覆盖层分离**：拖拽节点时，仅把被拖节点及其关联边提取到动态覆盖层单独绘制，其余数千个静止节点直接复用离屏缓存帧。
3. **可见性休眠**：内置 `IntersectionObserver`，当 `<TopoView>` 滚动出视口或所在 Tab 隐藏时自动暂停流转动画循环。

## 宏观星图模式（Macro Constellation）

面对 1,000 ~ 10,000+ 节点的超大规模拓扑，单纯依靠缩略圆点容易在全局视野下出现“节点挤成一团、连线变成毛线团、告警淹没在背景中”的问题。开启 `macro-constellation` 后，画布会在 `L0 -> L1 -> L2 -> L3` 间提供连续平滑的多尺度视觉与交互过渡：

| 阶段 | 视觉与交互表现 |
| :--- | :--- |
| **L0 宏观星云态** | 底层渲染星云密度光晕与磨砂聚簇气泡（含成员计数与告警/警告聚合角标）；普通节点吸收进聚簇以保持画布通透；跨簇连线按二次贝塞尔走廊自动捆绑，簇内背景边柔和降噪；高告警与核心枢纽节点穿透聚合，以脉冲信标 + 屏幕空间 AABB 防重叠胶囊标签“视觉逃逸”。 |
| **L0 气泡交互** | 悬停聚簇气泡切换 `pointer` 光标并展示外环高亮与“双击下钻”提示；**单击气泡**开启“星团聚光灯”（高亮该星团及跨簇主干边，压暗无关星团，支持 `Shift` 多选）；按住气泡拖动 `>= 4px` 自动平移画布避免误拖上百成员；**双击气泡**直接下钻并自动解除单簇聚合，平铺展示簇内个体节点。 |
| **L0 → L1 过渡带** | `clusterMix` 平滑衰减，普通节点随 `ordinaryNodeAlphaMul` 渐显淡入，气泡与分组边框平滑切换，无跳变闪烁。 |
| **L2 / L3 精详态** | 聚簇气泡与逃逸标签完全退场，跨簇边解绑还原真实路由，交由原生节点卡片、端口与明细指标接管。 |

### 开启方式

```vue
<TopoView
  :document="largeDoc"
  :min-zoom="0.05"
  :macro-constellation="{
    bundleStrength: 0.62,
    adaptiveEdgeAlpha: true,
    showClusterBubbles: true,
    enableVisualEscape: true,
    maxEscapeLabels: 18,
    hubMinDegree: 8,
  }"
/>
```

### 底层性能保障

- **按快照 `WeakMap` 缓存聚簇拓扑**：平移与缩放帧 $O(1)$ 复用聚簇质心、成员映射与逃逸排序，气泡命中检测降至 $O(K)$（$K$ 为星团数量）；切换主题、修改配置或接入实时指标时自动失效重算。
- **跨簇捆绑零 GC 分配**：复用模块级 `Float32Array(6)` 缓冲计算二次贝塞尔控制点，兼容 WebGL2 实例化与 Canvas2D 双渲染管线。
- **视口可见边自适应透明度**：按视口裁剪后的实际可见边数量动态计算透明度衰减系数，放大局部后连线自然恢复清晰度。

## 万级节点性能排查清单

1. **始终使用 `shallowRef` 持有文档和引擎实例**，避免 Vue 递归遍历 10,000 个节点的 `attrs` 生成 Proxy。
2. **高频状态刷新走 `engine.liveMetrics.batchUpdate()`**，切勿直接修改整个 `document` prop。
3. **大规模拓扑优先开启 `macro-constellation`**，或结合嵌套分组 + `autoGroupCollapseOnZoom` 在全局视图自动收敛细节。
4. **打开 `TelemetryCollector` 观测帧耗**：通过 `topoRef.value?.getTelemetrySnapshot()` 获取 `p50 / p95 / p99` 渲染帧耗时与内存水位预警。
