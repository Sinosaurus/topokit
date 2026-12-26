# 红蓝战术标绘与态势标注

`@kaiyangjs/plugin-tactical-plot` 是开阳（Kaiyang）官方提供的**零 DOM、按需加载**矢量战术标绘插件。它通过内核 `PluginHost.canvasTools` SPI 注入画布渲染与指针交互管线，无需在拓扑图上叠放额外的 HTML/SVG 图层，即可在 2D、2.5D 视角以及无头 SVG / 高清 PNG 导出中保持像素级一致。

> 在线交互体验请查看 [战术标绘与矢量态势标注示例](/examples/tactical-plot) 或在演练场顶部工具栏点击「红蓝标绘」。

## 安装与注册

战术标绘作为独立扩展包按需安装，未注册时不向基础包引入任何体积开销：

```bash
pnpm add @kaiyangjs/plugin-tactical-plot
```

在初始化 `TopoView`（或无头 `createTopoEngine`）时，将 `createTacticalPlotPlugin()` 传入 `engineOptions.plugins`，并在 `@ready` 回调中通过 `engine.plugins.getApi` 获取控制句柄：

```ts
import {
  createTacticalPlotPlugin,
  TACTICAL_PLOT_PLUGIN_NAME,
  type TacticalPlotPluginApi,
} from '@kaiyangjs/plugin-tactical-plot';

const tacticalPlugin = createTacticalPlotPlugin({
  defaultFaction: 'red',
  persistToDoc: false,
  defaultStyle: {
    animated: true,
    dashed: false,
    markerIcon: 'target',
  },
  onPlotDblClick({ plot }) {
    // 可在此处弹出业务侧文案编辑器或聚焦工具栏输入框
    console.log('双击标绘:', plot.id, plot.label);
  },
});
```

```vue
<TopoView :document="doc" :engine-options="{ domainPacks: [itNetPack], plugins: [tacticalPlugin] }" @ready="onReady" />
```

```ts
function onReady(engine: TopoEngineInstance) {
  const api = engine.plugins.getApi<TacticalPlotPluginApi>(TACTICAL_PLOT_PLUGIN_NAME);
  if (!api) return;

  // 订阅状态快照，驱动外部工具栏按钮高亮、计数与撤销状态
  const sub = api.onStateChange((snapshot) => {
    console.log(snapshot.activeTool, snapshot.plots.length, snapshot.canUndo);
  });

  // 切换为红方突击箭头绘制工具
  api.setFaction('red');
  api.setActiveTool('attack-arrow');
}
```

## 8 类标绘图元与 4 种阵营

### 图元类型（`TacticalPlotKind`）

| `kind`           | 名称       | 绘制手势     | 典型用途                                                       |
| ---------------- | ---------- | ------------ | -------------------------------------------------------------- |
| `'attack-arrow'` | 突击箭头   | 拖拽起止点   | 红方主攻路径、横向移动、流量渗透方向（渐变曲柄燕尾）           |
| `'arrow'`        | 直线箭头   | 拖拽起止点   | 蓝方溯源反制、调度链路、单向指令流                             |
| `'ellipse'`      | 防区椭圆   | 拖拽外接矩形 | 失陷区、封控圈、重点防护范围（支持空心命中）                   |
| `'rect'`         | 防线矩形   | 拖拽对角点   | 核心纵深防区、隔离边界框（支持空心命中）                       |
| `'flag'`         | 战旗       | 单击落点     | 红方夺旗点、蓝方核心阵地锚点                                   |
| `'marker'`       | 战术点标   | 单击落点     | 靶心 `target`、拦截盾 `shield`、突破告警 `breach`、指挥部 `hq` |
| `'freehand'`     | 自由画笔   | 拖拽手绘     | 临时态势批注、手工圈画可疑路径                                 |
| `'text'`         | 文字标注牌 | 单击落点     | 独立态势文字说明牌                                             |

### 阵营预设（`TacticalFaction`）

内置 4 套高对比度阵营色板（`TACTICAL_FACTION_PALETTE`），也可通过 `style.color` 覆盖单条标绘颜色：

- `'red'`：红方（进攻 / 失陷 / 告警，玫瑰红）
- `'blue'`：蓝方（防守 / 隔离 / 反制，天蓝）
- `'amber'`：警戒（高危告警 / 疑似突破，琥珀金）
- `'neutral'`：中立（通用演练 / 辅助说明，翡翠绿）

## 交互规范与防误触设计

插件在 `canvasTools` 中内置了完整的交互状态机，兼顾高效标绘与底层拓扑可操作性：

- **单次绘制后自动返回选择态**：完成一次拖拽或点击落点后自动切回 `activeTool = null`（选择态），避免误触画布继续生成多余图元；按住 `Shift` 键可**连续绘制**多个同类图元。
- **空心区域命中**：`ellipse`（防区椭圆）与 `rect`（防线矩形）采用**边框 + 标题牌命中策略**，点击区域内部空白处不会抢占底层拓扑节点或连线的点选与拖拽。
- **锁定态（`locked: true`）点击穿透**：锁定后的标绘禁止拖拽移动、禁止调整控制手柄、禁止 `Delete` 删除；当点击命中锁定标绘且下方存在拓扑节点/连线时，事件会自动**穿透到底层拓扑**，不阻碍正常运维操作。
- **拖拽与缩放手柄**：选中标绘后，双点图元（箭头/椭圆/矩形）会展示端点或四角控制柄，单点图元（战旗/点标/文字）支持整体拖拽与通过 `style.scale`（或四角手柄）缩放。
- **键盘快捷键**：
  - `Esc`：依次执行「取消当前绘制手势 → 退出绘制工具回到选择态 → 清除当前标绘选中」。
  - `Delete` / `Backspace`：删除当前选中的未锁定标绘。

## 瞬态图层 vs 持久化写入文档

通过 `persistToDoc`（或在运行时调用 `api.setPersistEnabled(boolean)`）可在两种存储模式间无缝切换：

| 模式                     | `persistToDoc` | 存储位置                                                           | Undo / Redo 行为                                           | 适用场景                                       |
| ------------------------ | -------------- | ------------------------------------------------------------------ | ---------------------------------------------------------- | ---------------------------------------------- |
| **画布瞬态模式（默认）** | `false`        | 插件内存状态                                                       | 与引擎命令流**按时间顺序交错撤销**，不污染 `TopoDocument`  | 临时会议讲解、态势推演、只读拓扑上叠加演示批注 |
| **文档持久化模式**       | `true`         | `TopoDocument.extensions[extensionKey]`（默认 `'tactical-plots'`） | 融入引擎 `history` 事务栈，自动随 JSON 导出与 Yjs 协同同步 | 需要保存演练方案、多人协同标绘、回放历史态势   |

你也可以在瞬态模式下按需手动调用 `api.saveToDocument()` 将当前标绘一次性写回文档，或调用 `api.loadFromDocument()` 从文档重新加载。

## 矢量 SVG 与高清 PNG 导出

因为 `@kaiyangjs/plugin-tactical-plot` 实现了 `canvasTools.renderSvg` 钩子，调用 `@kaiyangjs/export` 的 `exportSvg(engine)` 或 `exportPngTiled(engine)` 时，所有标绘（含突击箭头、虚线防区、战旗、点标与标注文字）都会自动以原生矢量路径随拓扑图一并导出，无需任何额外截图拼接代码。

## 核心配置与 API 速查

### `TacticalPlotPluginOptions`

| 选项                                             | 类型                                     | 默认值             | 说明                                                                                                        |
| ------------------------------------------------ | ---------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `initialPlots`                                   | `readonly TacticalPlotItem[]`            | `[]`               | 初始化时预置的标绘列表                                                                                      |
| `persistToDoc`                                   | `boolean`                                | `false`            | 是否自动持久化至 `TopoDocument.extensions`                                                                  |
| `extensionKey`                                   | `string`                                 | `'tactical-plots'` | 写入 `TopoDocument.extensions` 的键名                                                                       |
| `defaultFaction`                                 | `TacticalFaction`                        | `'red'`            | 默认阵营                                                                                                    |
| `defaultStyle`                                   | `Partial<TacticalPlotStyle>`             | `{}`               | 新建标绘的默认样式（`dashed`、`animated`、`markerIcon`、`strokeWidth`、`fillOpacity`、`fontSize`、`scale`） |
| `resolveDefaultLabel`                            | `(kind, faction, markerIcon?) => string` | 内置中文默认文案   | 自定义新建图元的默认文案（常用于英文/多语言定制）                                                           |
| `onPlotsChange`                                  | `(plots) => void`                        | —                  | 标绘列表变化回调                                                                                            |
| `onSelectionChange`                              | `(selectedId) => void`                   | —                  | 选中标绘 ID 变化回调                                                                                        |
| `onToolChange`                                   | `(tool) => void`                         | —                  | 当前激活工具变化回调                                                                                        |
| `onPlotCreate` / `onPlotUpdate` / `onPlotDelete` | `(plot) => void`                         | —                  | 单个标绘的增、改、删生命周期回调                                                                            |
| `onPlotDblClick`                                 | `({ plot, clientX, clientY }) => void`   | —                  | 双击标绘回调，便于打开自定义标签编辑器                                                                      |

### `TacticalPlotPluginApi` 常用方法

| 方法                                                                      | 说明                                                                                                                           |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `getState()` / `onStateChange(cb)`                                        | 获取或订阅完整状态快照（`plots`, `activeTool`, `faction`, `defaults`, `selectedPlotId`, `persistToDoc`, `canUndo`, `canRedo`） |
| `getPlots()` / `setPlots(next, opts?)`                                    | 读取或批量替换标绘列表（适合一键加载红蓝演练预设）                                                                             |
| `setActiveTool(tool)` / `setFaction(faction)` / `setDefaults(style)`      | 切换绘制工具、阵营与默认样式                                                                                                   |
| `updatePlot(id, updater)` / `deletePlot(id, { force? })` / `clearPlots()` | 更新单条标绘（改文案、锁定、显隐、配色）、删除或清空                                                                           |
| `undo()` / `redo()` / `canUndo()` / `canRedo()`                           | 执行标绘撤销与重做                                                                                                             |
| `setPersistEnabled(enabled)` / `saveToDocument()` / `loadFromDocument()`  | 切换持久化策略或手动与 `TopoDocument` 同步                                                                                     |

更多底层类型定义请参考 [扩展生态 API — `@kaiyangjs/plugin-tactical-plot`](/api/layout-and-plugins#kaiyangjs-plugin-tactical-plot-战术标绘插件)。
