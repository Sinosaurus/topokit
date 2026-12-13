# 11. 大规模千级节点与 WebGL2 / LOD 性能体验

**适用场景**：面向大型数据中心、全网资产发现或云原生集群全景图（数千至上万节点）时，直观验证 TopoKit 的 **WebGL2 / Canvas2D 双后端热切换** 与 **4 档语义 LOD（完整卡片 → 精简标签 → 图标轮廓 → 彩色圆点）** 渲染表现。

## 在线交互演示

<demo vue="LargeScaleWebglDemo.vue" title="500 / 2,000 / 5,000 节点动态生成与双后端切换" description="点击切换节点规模与渲染后端（auto / webgl2 / canvas2d），使用鼠标滚轮持续缩放画布，观察右上角 LOD 层级（L0~L3）与视觉细节自动降级。" />

## 核心知识点

- **WebGL2 实例化加速 + 平滑降级**：`renderer="auto"` 默认优先启用 WebGL2 实例化绘制背景/节点/连线；也可通过 `topoRef.setRenderer('webgl2' | 'canvas2d')` 在运行时无闪烁热切换，同时通过 `@backend-change` 获取当前激活后端。
- **语义 LOD（Level of Detail）**：随着视口缩放比例变化，引擎自动在 `L3`（完整卡片 + 属性胶囊）→ `L2`（精简卡片）→ `L1`（形状 + 图标）→ `L0`（高密度状态圆点）间平滑过渡，保证超大图平移缩放依然流畅。
- **纯展示只读优化**：对于超大资产全景图，建议开启 `:readonly="true"` 与 `attrsPolicy: 'external'`，关闭不必要的拖拽吸附与历史快照开销。
