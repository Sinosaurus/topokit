# 大规模网络地形（拓扑）展示与交互编辑组件

# 技术架构方案与详细设计文档 · 阶段 2：SDD 规范层与 TDD 测试契约

| 项                     | 内容                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 文档版本               | v0.2（已纳入整体方案评审修订：对齐 `edge-label` 拾取序、拆分 Worker/服务端布局 SLA、升级 ReDoS Worker 超时策略、新增 V-12 `attrs` 体积门禁与属性测试）                                                                                                                                                                                                                                |
| 前置文档               | [阶段 1：技术选型与总体分层架构（v0.3）](./01-阶段1-技术选型与总体分层架构.md)                                                                                                                                                                                                                                                                                                        |
| 本阶段已纳入的评审决议 | 无 GPU 环境（Canvas2D 一等公民）、Node.js 服务端布局、多人实时协同（CRDT）、React 预留、系统字体、单节点 ≤ 12 图元                                                                                                                                                                                                                                                                    |
| 规范产物               | ① 本文 §1 TypeScript 协议（可机器提取：本文所有 ` ```typescript ` 代码块按顺序拼接即为 [`spec/topo-protocol.ts`](../spec/topo-protocol.ts)，已通过 `tsc --strict` 校验）；② [`spec/topo-document.schema.json`](../spec/topo-document.schema.json)（JSON Schema 2020-12）；③ [`spec/examples/itnet-mini.json`](../spec/examples/itnet-mini.json)（通过 Schema 校验的 IT 网络示例文档） |

---

## 0. 规范约定

| 约定             | 规则                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 坐标系           | 世界坐标，单位为“世界单位（wu）”，缩放 1.0 时 1 wu = 1 CSS px；y 轴向下；节点坐标为**中心点**                                                                  |
| 数值             | 坐标与尺寸为有限 `number`（禁止 `NaN` / `Infinity`，载入时校验）；跨线程/服务端传输坐标使用 `Float64Array` 保证确定性                                          |
| ID               | 字符串，匹配 `^[A-Za-z0-9][A-Za-z0-9._:\-]{0,127}$`；协同模式下由客户端生成 `<clientId 前缀>-<ULID>`；节点、边、分组共享一个 ID 空间，不得重复                 |
| 业务无关         | 协议中不出现任何业务字段；业务数据一律放在 `attrs`，通过 `AttrPath`（如 `attrs.metrics.cpu`）引用                                                              |
| 视图键 ViewKey   | `"__none__"` 表示不分区视图；`"zone:<dimensionId>"` 表示按某维度分区的视图。**坐标、锁定、拐点、分区框、分组框均按视图保存**，切换维度再切回时手工结果完整恢复 |
| 持久化 vs 运行时 | 带 `/** @runtime */` 标注的类型只存在于内存，不进入 `TopoDocument`                                                                                             |
| 版本             | `protocolVersion` 遵循 semver：次版本只允许新增可选字段；主版本变化必须提供迁移器 `migrate(vN → vN+1)`                                                         |
| 不变量编号       | `INV-<领域>-<序号>`；测试用例编号 `T-<领域>-<序号>`；语义校验规则 `V-<序号>`                                                                                   |

---

## 1. 数据协议（TypeScript）

### 1.1 基础类型

```typescript
// ============================================================
// Kaiyang Protocol v1.0.0 —— 由阶段 2 文档自动提取，请勿手改
// ============================================================

export const TOPO_PROTOCOL_VERSION = '1.0.0';

/** 元素 ID：^[A-Za-z0-9][A-Za-z0-9._:\-]{0,127}$，节点/边/分组共享 ID 空间 */
export type ElementId = string;
/** 协同客户端 ID */
export type ClientId = string;
/** '__none__' | `zone:${dimensionId}` */
export type ViewKey = string;
/** 主题 Token 名，如 'color.node.surface' */
export type TokenName = string;
/** 属性路径：'label' | 'type' | 'attrs.<a>.<b>'，数组下标用 'attrs.ips.0' */
export type AttrPath = string;
/** ISO-8601 时间字符串 */
export type ISODateTime = string;

export const VIEW_KEY_NONE = '__none__';

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** 紧凑坐标元组（持久化用，减少 JSON 体积）：[x, y] */
export type Vec2 = [number, number];

/** 通用属性值：JSON 兼容，禁止函数、Date、循环引用 */
export type AttrPrimitive = string | number | boolean | null;
export type AttrValue = AttrPrimitive | AttrValue[] | { [key: string]: AttrValue };
export interface Attrs {
  [key: string]: AttrValue;
}

export interface Disposable {
  dispose(): void;
}

export type DeepReadonly<T> = T extends (infer U)[]
  ? ReadonlyArray<DeepReadonly<U>>
  : T extends Map<infer K, infer V>
    ? ReadonlyMap<K, DeepReadonly<V>>
    : T extends Set<infer M>
      ? ReadonlySet<DeepReadonly<M>>
      : T extends object
        ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
        : T;

/** 混合逻辑时钟（HLC），用于协同排序与 LWW */
export interface HlcTimestamp {
  /** 物理毫秒时间 */
  wall: number;
  /** 同一毫秒内的逻辑计数 */
  logical: number;
  clientId: ClientId;
}
```

### 1.2 顶层文档 `TopoDocument`

```typescript
export interface TopoDocument {
  $schema?: string;
  protocolVersion: string;
  id: string;
  meta: DocumentMeta;
  /** 全量图（唯一事实源） */
  graph: GraphData;
  /** 可切换的分区维度定义 */
  zoneDimensions: ZoneDimensionDefinition[];
  /** 当前激活视图 */
  activeView: ViewKey;
  /** UI 分组（与分区正交，跨视图共享） */
  groups: GroupRecord[];
  /** 按视图保存的空间状态（坐标、锁定、拐点、分区框、分组框……） */
  views: { [viewKey: string]: ViewState };
  styles: StyleSheetData;
  filters?: FilterState;
  legend?: LegendSpec;
  theme: ThemeReference;
  /** 插件私有状态：键为插件名 */
  extensions?: { [pluginName: string]: AttrValue };
}

export interface DocumentMeta {
  title?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** 生成器标识，如 'topokit/1.0.0' */
  generator?: string;
  /** 文档依赖的 Domain Pack，载入时校验是否已注册 */
  domainPacks?: Array<{ name: string; version: string }>;
  /** 单调递增的保存修订号 */
  revision: number;
}

export interface ThemeReference {
  themeId: string;
  densityId: string;
  /** 文档内嵌的自定义主题（可选） */
  customThemes?: ThemeDefinition[];
  /** 字面量颜色在换肤时的处理策略 */
  overridePolicy: 'keep' | 'auto-contrast';
}
```

### 1.3 全量图模型

```typescript
export interface GraphData {
  nodes: NodeRecord[];
  edges: EdgeRecord[];
  /**
   * attrs 的写入策略：
   * - 'collab'：可在画布中编辑并参与协同
   * - 'external'：由业务系统同步，画布只读（运维/CMDB 场景推荐）
   */
  attrsPolicy: 'collab' | 'external';
}

export interface NodeRecord {
  id: ElementId;
  /** 节点模板类型名；未注册时回退到 'fallback' 模板并上报 integrity 事件 */
  type: string;
  label?: string;
  attrs: Attrs;
  /**
   * UI 分组归属（与 Zone 正交）；null 表示位于根。
   * 成员关系挂在子元素上，避免协同时并发修改成员数组。
   */
  groupId: ElementId | null;
  ports?: PortRecord[];
  /** 节点旋转角度（度，顺时针，默认 0） */
  rotation?: number;
  /** 显式图层层级（数值越大越靠前，用于置顶/置底/上移/下移） */
  zIndex?: number;
  /** 是否显示（缺省或 true 为显示，false 时隐藏该节点及其关联连线） */
  visible?: boolean;
}

export interface PortRecord {
  id: string;
  side: 'top' | 'right' | 'bottom' | 'left' | 'auto';
  /** 沿边的位置比例 [0,1]，缺省均匀分布 */
  offset?: number;
  label?: string;
  attrs?: Attrs;
}

export interface EdgeRecord {
  id: ElementId;
  /** 边模板类型名 */
  type: string;
  /** 端点只能是节点；分组之间的连线由投影层派生为聚合边 */
  source: ElementId;
  target: ElementId;
  sourcePort?: string;
  targetPort?: string;
  directed: boolean;
  label?: string;
  attrs: Attrs;
  /** 显式图层层级（数值越大越靠前，用于置顶/置底/上移/下移） */
  zIndex?: number;
}

/** 节点/边增量补丁（id 不可变） */
export type NodePatch = Partial<Omit<NodeRecord, 'id'>>;
export type EdgePatch = Partial<Omit<EdgeRecord, 'id'>>;

/** 批量数据补丁：业务系统数据刷新的标准入口 */
export interface GraphPatch {
  upsertNodes?: NodeRecord[];
  removeNodes?: ElementId[];
  upsertEdges?: EdgeRecord[];
  removeEdges?: ElementId[];
  /** upsert 已存在元素时 attrs 的合并方式 */
  attrsMerge: 'replace' | 'shallow-merge' | 'deep-merge';
  /** 删除节点时其关联边的处理 */
  cascade: 'remove-edges' | 'reject';
}
```

### 1.4 分区（Zone）：维度定义与投影

```typescript
/** Core 内置的通用分区解析器；插件解析器必须带命名空间 'scope/name' */
export type ZoneResolverRef =
  | {
      resolver: 'attr-value';
      params: {
        path: AttrPath;
        normalize?: 'none' | 'lowercase' | 'trim';
        /** zoneKey → 展示标签 */
        labels?: { [zoneKey: string]: string };
        /** 超出时按节点数降序保留前 maxZones-1 个，其余并入“其他” */
        maxZones?: number;
      };
    }
  | {
      resolver: 'attr-range';
      params: {
        path: AttrPath;
        /** 升序断点，n 个断点产生 n+1 个区间 */
        breaks: number[];
        labels?: string[];
      };
    }
  | {
      resolver: 'expression';
      params: {
        /** 按顺序匹配，首个命中生效 */
        rules: Array<{ zoneKey: string; label?: string; when: FilterExpr }>;
      };
    }
  | {
      resolver: `${string}/${string}`;
      params: { [key: string]: AttrValue };
    };

export interface ZoneDimensionDefinition {
  id: string;
  label: string;
  resolver: ZoneResolverRef;
  /** 未匹配节点：归入“其他”分区 / 隐藏 / 放在所有分区之外 */
  unmatched: 'other-zone' | 'hidden' | 'outside';
  otherZoneLabel?: string;
  /** 属性为数组时：取首个值 / 取 zoneOrder 中优先级最高者（一个维度下节点至多属于一个分区） */
  multiValue: 'first' | 'highest-priority';
  /** 分区排序（zoneKey 列表），未列出的按节点数降序追加 */
  zoneOrder?: string[];
  arrangement: ZoneArrangement;
  /** 分区内部默认子布局 */
  innerLayout: LayoutSpec;
  /** 分区内边距（wu） */
  padding: number;
  /** 相邻分区最小间距（wu） */
  gap: number;
  minZoneSize?: Size;
  /** 分区内容增长时的锚定方向（推开算法输入，详见阶段 3） */
  growAnchor: 'top-left' | 'center';
  /** 分区变空时：保留空框 / 移除 */
  emptyPolicy: 'keep-empty' | 'remove';
  /** 分区收缩后是否自动回拉相邻分区（默认 false，保持空间稳定） */
  compactOnShrink: boolean;
}

export type ZoneArrangement =
  | { kind: 'grid'; columns: number | 'auto' }
  | { kind: 'row' }
  | { kind: 'column' }
  | { kind: 'treemap'; weight: 'node-count' | { path: AttrPath } }
  /** 使用 ViewState.zoneFrames 中的手动框 */
  | { kind: 'manual' };

/** @runtime 分区实例（投影派生，不持久化） */
export interface ZoneInstance {
  /** 全局唯一：`${dimensionId}:${zoneKey}` */
  id: string;
  key: string;
  dimensionId: string;
  label: string;
  nodeIds: ReadonlySet<ElementId>;
  /** 当前世界坐标外框（含 padding） */
  frame: Rect;
  /** 内容包围盒（不含 padding） */
  contentBounds: Rect;
  locked: boolean;
  isOther: boolean;
}

/** @runtime 投影结果 */
export interface ZoneProjection {
  dimensionId: string | null;
  zones: ReadonlyMap<string, ZoneInstance>;
  /** 节点 → zoneKey；null 表示未归属（unmatched = 'outside'） */
  nodeZone: ReadonlyMap<ElementId, string | null>;
  /** 被 unmatched='hidden' 隐藏的节点 */
  hiddenNodes: ReadonlySet<ElementId>;
  revision: number;
}
```

### 1.5 嵌套 UI 分组（Group）

```typescript
export interface GroupRecord {
  id: ElementId;
  /** 父分组；null 为根。形成森林，最大深度由 EngineOptions.maxGroupDepth 约束（默认 8） */
  parentId: ElementId | null;
  label?: string;
  /** 分组模板类型名 */
  type: string;
  attrs: Attrs;
  /** 分组内部子布局；缺省继承 CompositeLayoutSpec.groupDefault */
  innerLayout?: LayoutSpec;
  expandPolicy: ExpandPolicy;
  /** 折叠时的聚合卡片模板 */
  collapsedTemplate?: string;
  /** 折叠时成员边的聚合方式 */
  aggregateEdges: 'merge-by-type' | 'merge-all' | 'none';
  /** 成员为空时：保留占位 / 自动移除 */
  emptyPolicy: 'keep' | 'auto-remove';
  /** 显式图层层级（同父级分组间数值越大越靠前，用于置顶/置底/上移/下移） */
  zIndex?: number;
  /** 是否显示（缺省或 true 为显示，false 时隐藏该分组及其全部子孙分组与成员节点） */
  visible?: boolean;
}

export interface ExpandPolicy {
  /** auto：随缩放自动展开/折叠；manual：仅响应用户操作 */
  mode: 'auto' | 'manual';
  /** 展开后外框的屏幕宽度 ≥ expandPx 时自动展开（CSS px，默认 480） */
  expandPx: number;
  /** 展开后外框的屏幕宽度 < collapsePx 时自动折叠（默认 320，必须 < expandPx，形成滞回区间） */
  collapsePx: number;
  /**
   * 手动状态的保持策略：
   * - 'ancestor-collapse'（默认）：任一祖先折叠时重置为自动
   * - 'session'：本次会话内一直保持
   * - 'persistent'：写入 ViewState.groupUi 持久化
   */
  manualStickiness: 'ancestor-collapse' | 'session' | 'persistent';
}

/** @runtime 分组展开状态（地图式缩放状态机的输出，见 §3.1） */
export type GroupPhase = 'collapsed' | 'expanding' | 'expanded' | 'collapsing';
export type GroupControl = 'auto' | 'manual-expanded' | 'manual-collapsed';

/** @runtime 跨分区分组在某视图中的呈现片段 */
export interface GroupFragment {
  groupId: ElementId;
  /** 所在分区；不分区视图为 null */
  zoneKey: string | null;
  frame: Rect;
  memberCount: number;
  /** 片段序号与总数，用于“G (1/3)”标记 */
  index: number;
  total: number;
  /** primary-zone 模式下非主分区的折叠代理 */
  isProxy: boolean;
}
```

### 1.6 视图状态、手工覆盖与锁定

```typescript
export interface ViewState {
  viewKey: ViewKey;
  /** 节点中心坐标（wu）；缺失表示待布局 */
  positions: { [nodeId: string]: Vec2 };
  /** 锁定/锚定 */
  pinned: { [nodeId: string]: PinState };
  /** 分区手动外框（arrangement = manual 或用户拖拽调整过的分区） */
  zoneFrames?: { [zoneKey: string]: ZoneFrameState };
  /** 分组外框的手工调整 */
  groupFrames?: { [groupId: string]: GroupFrameState };
  /** 连线手工路径 */
  edgeRoutes?: { [edgeId: string]: EdgeRouteOverride };
  /** 仅 manualStickiness = 'persistent' 的分组写入 */
  groupUi?: { [groupId: string]: { state: 'expanded' | 'collapsed' } };
  layoutSpec: CompositeLayoutSpec;
  /** 布局随机种子：同输入同种子 → 坐标逐位一致 */
  layoutSeed: number;
  /** 个人视口（协同模式下不同步，仅本地保存时写入） */
  viewport?: { x: number; y: number; zoom: number };
  settings: ViewSettings;
}

export interface PinState {
  /** hard：布局绝不移动；soft：以弹簧强度锚定，允许小幅位移 */
  kind: 'hard' | 'soft';
  /** soft 锚定强度 (0,1]，位移上限 = (1 - strength) × IncrementalPolicy.maxDisplacement */
  strength?: number;
  source: 'user' | 'layout' | 'ai';
  at: HlcTimestamp;
}

export interface ZoneFrameState {
  frame: Rect;
  locked: boolean;
  /** 用户手动调整过尺寸：自动撑大只增不减，不低于该尺寸 */
  manualSize?: boolean;
}

export interface GroupFrameState {
  /** 分组整体相对其内容自动包围盒的偏移 */
  offset?: Point;
  /** 手动最小尺寸 */
  manualSize?: Size;
  locked?: boolean;
}

export interface ViewSettings {
  /** 跨分区分组的呈现方式，详见阶段 3 */
  crossZoneGroup: 'fragment' | 'hull-overlay' | 'primary-zone';
  /** 把节点拖出其所属分区时的处理 */
  zoneDropPolicy: 'clamp' | 'reassign-attr' | 'free-with-warning';
  /** 拖拽节点后是否自动加硬锁定 */
  autoPinOnDrag: boolean;
  snapToGrid: boolean;
  gridSize: number;
  /** 平行边最大展开数，超过后显示为带计数的束 */
  maxParallelEdges: number;
  /** 平行边之间的法向间距（wu，默认 24） */
  parallelGap?: number;
  /** 视图级持久化的纯 JSON 呈现镜头快照（可选） */
  savedLenses?: VisualLensSpec[];
}
```

### 1.7 多边与控制点

```typescript
export interface EdgeRouteOverride {
  /**
   * auto-curve：保留自动平行边分配（单边直线、多边对称二次贝塞尔）
   * straight：强制端点直连线段
   * orthogonal：90° 正交曼哈顿折线（横平竖直，支持中段通道拖拽偏移与平行边分槽）
   * manual-curve：手动曲率，退出自动分配
   * manual-bends：手动拐点（BendPoint.smooth 控制平滑曲线或尖角折线）
   */
  mode: 'auto-curve' | 'straight' | 'orthogonal' | 'manual-curve' | 'manual-bends';
  /** 连线起止锚点模式：'edge'（默认，从节点边缘出发，箭头清晰可见）或 'center'（从节点中心出发） */
  anchorMode?: 'edge' | 'center';
  /** 源端自定义锚点（相对节点中心的归一化坐标，[-0.5, 0.5] 表示边缘） */
  sourceAnchor?: Point;
  /** 目标端自定义锚点（相对节点中心的归一化坐标，[-0.5, 0.5] 表示边缘） */
  targetAnchor?: Point;
  /** 手动曲率：控制点相对弦长的法向偏移比例，正值偏向源→目标方向左侧 */
  curvature?: number;
  /** 90° 正交模式下中段通道相对默认中点的偏移量（世界单位） */
  orthoOffset?: number;
  /** 90° 正交转角圆角半径（默认 6 wu，0 为直角） */
  cornerRadius?: number;
  bends?: BendPoint[];
  /** 自环参数 */
  loop?: { angle: number; radius: number };
  labelPosition?: { t: number; offset: number };
}

/**
 * 拐点采用“端点相对坐标系”存储：
 * 以源中心为原点、源→目标为 u 轴、其左法向为 v 轴；
 * 世界坐标 = S + t·(T−S) + n·perp(T−S)/|T−S|
 * 端点平移/旋转/缩放时拐点随之做相似变换（INV-EDGE-05）。
 */
export interface BendPoint {
  /** 沿弦方向的比例（允许 [-0.5, 1.5]） */
  t: number;
  /** 法向偏移（wu，左正右负） */
  n: number;
  /** 绝对锚定：存在时忽略 t/n，端点移动不影响；端点重合等退化场景自动转为绝对坐标 */
  absolute?: Point;
  /** 平滑（Catmull-Rom 转三次贝塞尔）或尖角 */
  smooth: boolean;
}

/** @runtime 平行边分配结果 */
export interface ParallelEdgeSlot {
  /** 无序端点对键：`${min(source,target)}|${max(source,target)}` */
  pairKey: string;
  edgeId: ElementId;
  /** 在束内的序号与总数（仅自动分配的边） */
  index: number;
  count: number;
  /** 最终曲率（已按方向归一化） */
  curvature: number;
  /** 超过 maxParallelEdges 时被折叠进束 */
  bundled: boolean;
}
```

### 1.8 主题、密度与样式覆盖

```typescript
export type SemanticPaintToken =
  | 'color.canvas.bg'
  | 'color.grid.minor'
  | 'color.grid.major'
  | 'color.zone.bg'
  | 'color.zone.bg.active'
  | 'color.zone.border'
  | 'color.zone.title'
  | 'color.group.bg'
  | 'color.group.border'
  | 'color.group.header'
  | 'color.group.collapsed'
  | 'color.node.surface'
  | 'color.node.border'
  | 'color.node.icon'
  | 'color.node.track'
  | 'color.edge.default'
  | 'color.edge.muted'
  | 'color.edge.arrow'
  | 'color.edge.label.bg'
  | 'color.text.primary'
  | 'color.text.secondary'
  | 'color.text.inverse'
  | 'color.text.halo'
  | 'color.level.critical'
  | 'color.level.major'
  | 'color.level.minor'
  | 'color.level.warning'
  | 'color.level.info'
  | 'color.level.normal'
  | 'color.level.unknown'
  | `color.categorical.${number}`
  | `color.sequential.${number}`
  | 'color.state.hover'
  | 'color.state.selected'
  | 'color.state.highlight'
  | 'opacity.state.dimmed'
  | 'color.accent'
  | 'color.snapline'
  | 'color.selection.box.fill'
  | 'color.selection.box.stroke'
  | 'color.minimap.viewport'
  | 'color.presence.cursor'
  | 'color.zone.dropTarget.stroke'
  | 'color.zone.dropTarget.fill'
  | 'color.group.dropTarget.stroke'
  | 'color.group.dropTarget.fill'
  | 'color.bar.track'
  | 'color.bar.normal'
  | 'color.bar.warning'
  | 'color.bar.critical';

export type ColorString = string;

export type PaintTokenValue =
  | ColorString
  | number
  | { ref: TokenName }
  /** OKLCH 空间派生：alpha 绝对值，lightness/chroma 为增量 */
  | { ref: TokenName; alpha?: number; lightness?: number; chroma?: number };

export interface ThemeDefinition {
  id: string;
  name: string;
  extends?: string;
  colorScheme: 'light' | 'dark';
  primitives: { [name: string]: ColorString | number };
  semantic: { [K in SemanticPaintToken]?: PaintTokenValue };
  /** 组件/插件级 Token，名称需带插件前缀，如 'minimap.frame.bg' */
  component?: { [name: string]: PaintTokenValue };
  effects?: {
    glow?: { enabled: boolean; intensity: number };
    shadow?: 'off' | 'low' | 'high';
  };
}

export type MetricToken =
  | 'node.card.width'
  | 'node.card.height'
  | 'radius.node'
  | 'space.node.padding'
  | 'edge.width.default'
  | 'edge.arrow.size'
  | 'edge.parallel.gap'
  | 'zone.title.height'
  | 'group.header.height'
  | 'group.padding'
  | `custom.${string}`;

export type FontToken =
  | 'font.node.title'
  | 'font.node.caption'
  | 'font.zone.title'
  | 'font.group.title'
  | 'font.edge.label'
  | `font.custom.${string}`;

export interface FontSpec {
  family: string;
  weight: number;
  size: number;
  lineHeight: number;
}

/** 密度档：所有影响几何的值（换肤不可改变） */
export interface DensityProfile {
  id: string;
  metrics: { [K in MetricToken]?: number };
  fonts: { [K in FontToken]?: FontSpec };
}

/** @runtime 解析后的主题 */
export interface ResolvedTheme {
  id: string;
  /** 每次 apply 自增，用于缓存失效 */
  version: number;
  colorScheme: 'light' | 'dark';
  colors: ReadonlyMap<TokenName, readonly [number, number, number, number]>;
  scalars: ReadonlyMap<TokenName, number>;
  effects: { glow: { enabled: boolean; intensity: number }; shadow: 'off' | 'low' | 'high' };
}

/** 样式值：Token 引用（换肤自动适配）或字面量（可带明暗变体） */
export type StyleScalar = string | number | boolean;
export type StyleValue =
  | { token: TokenName }
  | { literal: StyleScalar; adaptive?: { light?: StyleScalar; dark?: StyleScalar } };

export type StyleProperty =
  | 'fill'
  | 'stroke'
  | 'strokeWidth'
  | 'strokeDash'
  | 'opacity'
  | 'textColor'
  | 'iconTint'
  | 'edgeColor'
  | 'edgeWidth'
  | 'edgeDash'
  | 'arrowSource'
  | 'arrowTarget'
  /** 指定模板图元的属性，如 'primitive.alarm.fill' */
  | `primitive.${string}.${string}`;

export type StyleProps = { [K in StyleProperty]?: StyleValue };

export interface StyleSheetData {
  /** L4 命名样式类 */
  classes: StyleClass[];
  /** L3 数据驱动编码规则 */
  encodings: EncodingRule[];
  /** L4 样式类分配：元素 → 类 ID 列表（按应用顺序） */
  classAssignments: { [elementId: string]: string[] };
  /** L5 元素级手工覆盖 */
  overrides: { [elementId: string]: StyleProps };
}

export interface StyleClass {
  id: string;
  name: string;
  appliesTo: Array<'node' | 'edge' | 'group' | 'zone'>;
  props: StyleProps;
  /** 仅对分组生效：是否向子孙继承 */
  inherit?: boolean;
}

export interface EncodingRule {
  id: string;
  appliesTo: 'node' | 'edge' | 'group';
  /** 适用条件，缺省为全部 */
  when?: FilterExpr;
  /** 高者优先；同优先级后声明者优先 */
  priority: number;
  channels: { [K in StyleProperty]?: ChannelEncoding };
}

export type ChannelEncoding =
  | { kind: 'constant'; value: StyleValue }
  | { kind: 'categorical'; path: AttrPath; mapping: { [category: string]: StyleValue }; fallback?: StyleValue }
  /** values.length 必须等于 thresholds.length + 1 */
  | { kind: 'threshold'; path: AttrPath; thresholds: number[]; values: StyleValue[] }
  | { kind: 'sequential'; path: AttrPath; domain: [number, number]; tokens: TokenName[]; clamp: boolean };

/** @runtime 交互状态位（L6），不持久化 */
export const StateBit = {
  Hover: 1 << 0,
  Selected: 1 << 1,
  Highlighted: 1 << 2,
  Dimmed: 1 << 3,
  FilteredOut: 1 << 4,
  Dragging: 1 << 5,
  RemoteEditing: 1 << 6,
  AiPreview: 1 << 7,
} as const;
export type StateBits = number;

/** 状态修饰器：组合式叠加，不替换基础样式 */
export type StateModifier =
  | { op: 'addHalo'; color: StyleValue; width: number }
  | { op: 'multiplyOpacity'; factor: StyleValue }
  | { op: 'raiseZ' }
  | { op: 'forceFullDetail' }
  | { op: 'dashOutline'; color: StyleValue };
```

### 1.9 节点/边模板（注册期定义，随 Domain Pack 分发，不进入文档）

```typescript
export const TEMPLATE_BUDGET = {
  maxNodePrimitives: 12,
  maxTextPrimitives: 3,
  maxTextLines: 2,
  maxEdgePrimitives: 4,
  defaultCustomPrimitiveCost: 2,
} as const;

export interface MetricRef {
  metric: MetricToken;
}

/** 盒模型：数值为 wu；'50%' 为相对节点尺寸；负的 w/h 表示距右/下边的内缩量 */
export interface BoxSpec {
  x: number | string;
  y: number | string;
  w: number | string;
  h: number | string;
}

export type BindingTransform =
  | { op: 'dict-map'; mapping: { [key: string]: AttrPrimitive }; default?: AttrPrimitive }
  | { op: 'range-map'; breaks: number[]; values: AttrPrimitive[] }
  | { op: 'number-format'; unit?: 'percent' | 'bps' | 'bytes' | 'ms' | 'count'; decimals?: number; suffix?: string }
  | { op: 'template'; template: string };

/**
 * 属性数据绑定：
 * - 求值流水线顺序（bind 分支）：读取 `bind` 路径值 → 执行纯 JSON `transform` → 执行同构注册函数 `fn`（`map` 为向后兼容别名，推荐统一使用 `fn`）→ 空值回退 `fallback`。
 */
export type Binding<T> =
  | T
  | { token: TokenName }
  | {
      bind: AttrPath;
      transform?: BindingTransform;
      /** @deprecated 请使用 fn */ map?: string;
      fn?: string;
      args?: AttrValue[];
      fallback?: T | { token: TokenName };
    }
  | { template: string; fallback?: string };

export interface LodRule {
  /** 图元屏幕高度（CSS px）低于该值时隐藏 */
  minScreenPx?: number;
  minZoom?: number;
  maxZoom?: number;
  /** 关键信息：在 dot 档位以颜色形式保留（如告警等级） */
  essential?: boolean;
}

export type BadgeSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;

export type BadgeAnchor =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'top-center'
  | 'bottom-center'
  | 'center'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'left-top'
  | 'left-center'
  | 'left-bottom'
  | 'right-top'
  | 'right-center'
  | 'right-bottom'
  | 'outside-top'
  | 'outside-bottom'
  | 'outside-left'
  | 'outside-right'
  | 'outside-top-left'
  | 'outside-top-right'
  | 'outside-bottom-left'
  | 'outside-bottom-right'
  | 'outside-left-top'
  | 'outside-left-bottom'
  | 'outside-right-top'
  | 'outside-right-bottom';

export type BadgePlacement = 'inside' | 'border' | 'outside';
export type BadgeDirection = 'row' | 'column';
export type BadgeShape = 'circle' | 'rounded' | 'pill' | 'square';
export type BadgeImageFit = 'cover' | 'contain';

export interface NodeBadgeSpec {
  id: string;
  anchor?: BadgeAnchor;
  placement?: BadgePlacement;
  direction?: BadgeDirection;
  gap?: number;
  /** 外置排列时与节点边缘的间距（默认 2 wu，设为 0 可紧贴节点边缘） */
  margin?: number;
  text?: string;
  /** 图片源：支持 PNG/JPG/WebP URL、Data URI、内联 <svg> 源码或 .svg 路径 */
  image?: string;
  /** 图片填充方式：'cover'（默认裁切填满）| 'contain'（完整居中） */
  imageFit?: BadgeImageFit;
  /** SVG 图片动态着色（对内联 SVG / SVG Data URI / 外部 .svg 生效） */
  imageTint?: string;
  /** 内置或插件注册图标名 */
  icon?: string;
  size?: BadgeSize;
  fill?: string;
  textColor?: string;
  stroke?: string;
  strokeWidth?: number;
  borderRadius?: number;
  fontSize?: number;
  fontWeight?: number | string;
  fontFamily?: string;
  paddingX?: number;
  paddingY?: number;
  opacity?: number;
  shape?: BadgeShape;
  offset?: Point;
  visible?: boolean;
}

export type NodeUnderlayShape =
  | 'pentagon'
  | 'hexagon'
  | 'octagon'
  | 'diamond'
  | 'circle'
  | 'rect'
  | 'triangle'
  | 'star'
  | 'shield'
  | 'cloud'
  | 'trapezoid'
  | 'parallelogram';

export interface NodeUnderlaySpec {
  /** 内置多边形/图形（默认 'hexagon'；指定 icon / svgPath / image / points 时可省略） */
  shape?: NodeUnderlayShape;
  /** 自定义已注册图标名（来自 engine.plugins.registerIcon）或内置图标键 */
  icon?: string;
  /** 自定义 SVG Path 字符串（配合 viewBox 使用，默认 24） */
  svgPath?: string;
  /** svgPath 的 viewBox 尺寸（默认 24，或 [width, height]） */
  viewBox?: number | [number, number];
  /** 自定义图片 URL / Data URI（PNG/SVG/WebP 等，异步缓存加载） */
  image?: string;
  /** 自定义归一化顶点数组（以 [-0.5, 0.5] 为外框参考坐标） */
  points?: Point[];
  padding?: number | { x?: number; y?: number };
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  lineDash?: number[];
  opacity?: number;
  rotation?: number;
  radius?: number;
}

export interface NodeOverlayIconSpec {
  icon: string;
  position?: 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  size?: number;
  color?: string;
  backdrop?: string;
  strokeColor?: string;
  opacity?: number;
  strokeWidth?: number;
  svgPath?: string;
}

export interface EdgeLabelStyle {
  color?: string;
  background?: string;
  borderColor?: string;
  borderWidth?: number;
  borderRadius?: number;
  fontSize?: number;
  fontWeight?: number | string;
  fontFamily?: string;
  paddingX?: number;
  paddingY?: number;
  opacity?: number;
  /** 是否跟随连线在当前采样点处的切线角度自动旋转（自动保持文字正向可读） */
  autoRotate?: boolean;
  /** 手动旋转角度（单位：度；若同时开启 autoRotate 则在其基础上叠加偏移角度） */
  rotation?: number;
}

export interface EdgeLabelSpec {
  id?: string;
  text: string;
  position?: number | 'start' | 'center' | 'end';
  offset?: number | Point;
  /** 是否跟随连线切线角度自动旋转（便捷属性，等价于 style.autoRotate） */
  autoRotate?: boolean;
  /** 手动旋转角度（单位：度，便捷属性，等价于 style.rotation） */
  rotation?: number;
  style?: EdgeLabelStyle;
}

export interface BarThresholdSpec {
  warning: number;
  critical: number;
  warningFill?: Binding<string>;
  criticalFill?: Binding<string>;
}

export type PrimitiveSpec =
  | {
      kind: 'rect';
      id: string;
      box: BoxSpec;
      radius?: Binding<number>;
      fill?: Binding<string>;
      stroke?: Binding<string>;
      strokeWidth?: Binding<number>;
      lod?: LodRule;
    }
  | { kind: 'icon'; id: string; box: BoxSpec; icon: Binding<string>; tint?: Binding<string>; lod?: LodRule }
  | {
      kind: 'text';
      id: string;
      box: BoxSpec;
      text: Binding<string>;
      font: { token: FontToken };
      color: Binding<string>;
      maxLines?: 1 | 2;
      overflow?: 'ellipsis' | 'clip';
      align?: 'left' | 'center' | 'right';
      lod?: LodRule;
    }
  | {
      kind: 'badge';
      id: string;
      anchor: BadgeAnchor;
      placement?: BadgePlacement;
      direction?: BadgeDirection;
      gap?: number;
      shape?: BadgeShape;
      visible?: Binding<boolean>;
      text?: Binding<string>;
      image?: Binding<string>;
      imageFit?: Binding<BadgeImageFit>;
      imageTint?: Binding<string>;
      size?: Binding<BadgeSize>;
      fill: Binding<string>;
      textColor?: Binding<string>;
      offset?: Point;
      lod?: LodRule;
    }
  | {
      kind: 'bar';
      id: string;
      box: BoxSpec;
      value: Binding<number>;
      max?: number;
      fill: Binding<string>;
      track?: Binding<string>;
      thresholds?: BarThresholdSpec;
      lod?: LodRule;
    }
  | {
      kind: 'custom';
      id: string;
      primitive: string;
      cost?: number;
      box: BoxSpec;
      props: { [key: string]: Binding<AttrValue> };
      lod?: LodRule;
    };

export interface LensBadgeAttachment {
  id: string;
  anchor: BadgeAnchor;
  placement?: BadgePlacement;
  direction?: BadgeDirection;
  gap?: number;
  shape?: BadgeShape;
  text?: string;
  /** 图片源：支持 PNG/JPG/WebP URL、Data URI、内联 <svg> 源码或 .svg 路径 */
  image?: string;
  imageFit?: BadgeImageFit;
  imageTint?: string;
  fill: StyleValue;
  textColor?: StyleValue;
  size?: BadgeSize;
}

export interface VisualLensNodeRule {
  id?: string;
  when: FilterExpr;
  state?: 'highlight' | 'dim' | 'normal';
  style?: StyleProps;
  badges?: LensBadgeAttachment[];
}

export interface VisualLensEdgeRule {
  id?: string;
  when: FilterExpr;
  state?: 'highlight' | 'dim' | 'normal';
  style?: StyleProps;
  flowAnimation?: { enabled: boolean; speed?: number; color?: StyleValue };
}

/** 纯 JSON 呈现镜头定义：默认作为运行时瞬态合成层，可按需序列化至 ViewSettings.savedLenses */
export interface VisualLensSpec {
  id: string;
  name?: string;
  enabled?: boolean;
  /** 优先级（数值越大越后应用） */
  priority: number;
  /** 未命中任何 highlight 规则元素的默认处理策略 */
  unmatchedPolicy?: 'keep' | 'dim';
  nodeRules?: VisualLensNodeRule[];
  edgeRules?: VisualLensEdgeRule[];
}

export interface NodeTemplateDefinition {
  type: string;
  size: { width: MetricRef | number; height: MetricRef | number };
  /** 精确拾取与连线锚点使用的轮廓 */
  shape: 'rect' | 'round-rect' | 'circle' | 'diamond' | 'hexagon';
  primitives: PrimitiveSpec[];
  lodFallback?: Array<{ maxScreenSize: number; render: 'dot' | 'shape' | 'shape+icon' }>;
  /** 自适应宽度：使用确定性宽度估算器（阶段 1 §10.6），不依赖字体测量 */
  autoSize?: { textPrimitive: string; minWidth: number; maxWidth: number };
  states?: { [K in 'hover' | 'selected' | 'highlighted' | 'dimmed']?: StateModifier[] };
}

export interface EdgeTemplateDefinition {
  type: string;
  line: { width: Binding<number>; color: Binding<string>; dash?: Binding<string> };
  arrow?: {
    source?: 'none' | 'triangle' | 'vee' | 'circle';
    target?: 'none' | 'triangle' | 'vee' | 'circle';
    size?: MetricRef | number;
  };
  label?: {
    text: Binding<string>;
    font: { token: FontToken };
    color: Binding<string>;
    background?: Binding<string>;
    lod?: LodRule;
  };
  states?: { [K in 'hover' | 'selected' | 'highlighted' | 'dimmed']?: StateModifier[] };
}
```

### 1.10 筛选与图例

```typescript
export type FilterExpr =
  | { op: 'and' | 'or'; args: FilterExpr[] }
  | { op: 'not'; arg: FilterExpr }
  | { op: 'eq' | 'ne'; path: AttrPath; value: AttrPrimitive }
  | { op: 'in' | 'nin'; path: AttrPath; values: AttrPrimitive[] }
  | { op: 'gt' | 'gte' | 'lt' | 'lte'; path: AttrPath; value: number }
  | { op: 'range'; path: AttrPath; min?: number; max?: number }
  | { op: 'exists'; path: AttrPath }
  | { op: 'contains' | 'startsWith'; path: AttrPath; value: string; caseInsensitive?: boolean }
  /** pattern ≤ 256 字符，编译期拒绝嵌套量词（ReDoS 防护） */
  | { op: 'regex'; path: AttrPath; pattern: string; flags?: string }
  | { op: 'kind'; value: 'node' | 'edge' | 'group' }
  | { op: 'type'; values: string[] }
  | { op: 'inZone'; zoneKeys: string[] }
  | { op: 'inGroup'; groupIds: ElementId[]; deep: boolean }
  /** 插件注册的纯谓词函数 */
  | { op: 'fn'; name: string; args?: AttrValue[] };

export interface FilterClause {
  id: string;
  label?: string;
  enabled: boolean;
  expr: FilterExpr;
}

export interface FilterState {
  /** 已启用子句按 AND 组合 */
  clauses: FilterClause[];
  /** 不匹配元素：隐藏 / 置灰 */
  mode: 'hide' | 'dim';
  /** 节点被隐藏时其关联边的处理 */
  edgePolicy: 'hide-if-any-end-hidden' | 'hide-if-both-ends-hidden';
  /** 匹配元素的 N 跳邻居同样保留（0 = 不保留） */
  keepNeighbors: number;
}

export interface LegendItem {
  id: string;
  label: string;
  swatch: { shape: 'circle' | 'square' | 'line' | 'icon'; color?: StyleValue; icon?: string; dash?: string };
  /** 点击图例项时使用的过滤条件 */
  filter: FilterExpr;
}

export type LegendSource =
  | { kind: 'encoding'; ruleId: string; channel: StyleProperty }
  | { kind: 'zones' }
  | { kind: 'node-types' }
  | { kind: 'edge-types' }
  | { kind: 'static'; items: LegendItem[] };

export interface LegendSection {
  id: string;
  title: string;
  source: LegendSource;
  showCounts: boolean;
}

export interface LegendSpec {
  sections: LegendSection[];
  interaction: 'toggle-filter' | 'highlight' | 'none';
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
}
```

### 1.11 布局规格、增量策略与约束

```typescript
export type BuiltinLayout =
  | 'grid'
  | 'force'
  | 'dagre'
  | 'elk-layered'
  | 'radial'
  | 'concentric'
  | 'circular'
  | 'preset';
/** 插件布局必须带命名空间 */
export type LayoutAlgorithmName = BuiltinLayout | `${string}/${string}`;

export interface LayoutSpec {
  algorithm: LayoutAlgorithmName;
  options?: { [key: string]: AttrValue };
}

export interface IncrementalPolicy {
  /** 受影响范围：变更元素的 k 跳邻域（默认 1） */
  neighborhoodHops: number;
  /** 受影响且未锁定节点的最大位移（wu） */
  maxDisplacement: number;
  /** 稳定性权重 [0,1]：越大越倾向保持原位 */
  stability: number;
  /** 变更节点占比超过该值时退化为全量布局（默认 0.3），锁定仍生效 */
  fullRelayoutRatio: number;
  /** 删除节点后是否压缩空洞（默认 false） */
  compactOnRemove: boolean;
}

export type LayoutConstraint =
  | { kind: 'align'; axis: 'x' | 'y'; nodes: ElementId[] }
  | { kind: 'order'; axis: 'x' | 'y'; nodes: ElementId[]; gap?: number }
  | {
      kind: 'relative';
      node: ElementId;
      of: ElementId;
      position: 'left' | 'right' | 'above' | 'below';
      distance?: number;
    }
  | { kind: 'inside'; nodes: ElementId[]; rect: Rect }
  | { kind: 'separate'; a: ElementId[]; b: ElementId[]; minGap: number };

export interface CompositeLayoutSpec {
  /** 顶层：有分区时为分区排布后的整体，无分区时为全图 */
  root: LayoutSpec;
  zoneDefault?: LayoutSpec;
  zoneOverrides?: { [zoneKey: string]: LayoutSpec };
  groupDefault?: LayoutSpec;
  incremental: IncrementalPolicy;
  constraints?: LayoutConstraint[];
}
```

### 1.12 AI 布局 DSL

两条技术路线共用同一 DSL：路线 A 只用 `actions`（LLM 输出策略，本地算坐标）；路线 B 额外输出 `anchors`（粗粒度空间锚点，本地精修）。**LLM 永远不直接写入最终坐标**（INV-AI-04）。

```typescript
export const AI_DSL_LIMITS = {
  maxActions: 50,
  maxIdsPerSelector: 200,
  maxAnchorGrid: 16,
  maxNeighborHops: 3,
  maxConstraints: 100,
} as const;

export interface AiLayoutPlan {
  dslVersion: '1.0';
  intent: {
    /** 用户原始指令（审计） */
    utterance: string;
    /** 模型对意图的复述，用于预览确认 */
    summary?: string;
  };
  scope: AiScope;
  actions: AiLayoutAction[];
  anchors?: AiSpatialAnchors;
}

export type AiScope =
  | { kind: 'all' }
  | { kind: 'zones'; zoneKeys: string[] }
  | { kind: 'groups'; groupIds: ElementId[] }
  | { kind: 'selection' }
  | { kind: 'filter'; expr: FilterExpr };

/** 选择器：LLM 用表达式描述集合，而不是枚举万级 ID */
export type AiSelector =
  | { kind: 'ids'; ids: ElementId[] }
  | { kind: 'filter'; expr: FilterExpr }
  | { kind: 'zone'; zoneKey: string }
  | { kind: 'group'; groupId: ElementId; deep: boolean }
  | { kind: 'neighbors'; of: AiSelector; hops: number; direction: 'in' | 'out' | 'both' };

export type AiTarget = { kind: 'root' } | { kind: 'zone'; zoneKey: string } | { kind: 'group'; groupId: ElementId };

export type AiOptimizeGoal =
  | 'min-crossings'
  | 'min-edge-length'
  | 'align-grid'
  | 'compact'
  | 'symmetry'
  | 'hierarchy-top-down';

export type AiLayoutAction =
  | { op: 'switchDimension'; dimensionId: string }
  | { op: 'arrangeZones'; arrangement: ZoneArrangement; order?: string[] }
  | { op: 'setLayout'; target: AiTarget; layout: LayoutSpec }
  | { op: 'createGroup'; label: string; members: AiSelector; parentId?: ElementId | null }
  | { op: 'align'; selector: AiSelector; axis: 'x' | 'y' }
  | { op: 'distribute'; selector: AiSelector; axis: 'x' | 'y'; gap?: number }
  | { op: 'order'; selector: AiSelector; axis: 'x' | 'y'; by: AttrPath; direction: 'asc' | 'desc' }
  | {
      op: 'place';
      selector: AiSelector;
      relation: 'left-of' | 'right-of' | 'above' | 'below' | 'center-of' | 'top-of-container' | 'bottom-of-container';
      reference?: AiSelector;
    }
  | { op: 'pin' | 'unpin'; selector: AiSelector }
  | { op: 'optimize'; goals: AiOptimizeGoal[]; budgetMs?: number }
  | { op: 'highlight'; selector: AiSelector };

export interface AiSpatialAnchors {
  /** 归一化画布粗网格（每维 ≤ 16） */
  grid: { cols: number; rows: number };
  placements: Array<{ selector: AiSelector; cell: [number, number]; span?: [number, number] }>;
}

/** 本地校验结果：可回传 LLM 做最多 2 轮修复 */
export interface AiPlanValidation {
  ok: boolean;
  errors: Array<{ code: AiValidationCode; path: string; message: string }>;
  warnings: Array<{ code: string; path: string; message: string }>;
  /** 解析后的影响面 */
  affectedNodeCount: number;
  requiresConfirmation: boolean;
}

export type AiValidationCode =
  | 'V-AI-SCHEMA' // 结构不符合 DSL Schema
  | 'V-AI-REF' // 引用的 ID / zoneKey / dimensionId 不存在
  | 'V-AI-EMPTY' // 选择器解析为空
  | 'V-AI-LIMIT' // 超出 AI_DSL_LIMITS
  | 'V-AI-CONFLICT' // 约束冲突（如 order/relative 成环）
  | 'V-AI-PINNED' // 试图移动硬锁定节点且未显式 unpin
  | 'V-AI-SCOPE'; // 动作超出 scope
```

### 1.13 命令、原子操作、变更集与事务

```typescript
export type ChangeOrigin = 'local' | 'remote' | 'history' | 'layout' | 'ai' | 'external' | 'system';

/** 引擎唯一认可的状态变更形式；每个原子操作都可由引擎自动求逆 */
export type AtomicOp =
  | { op: 'node.add'; node: NodeRecord }
  | { op: 'node.remove'; id: ElementId }
  | { op: 'node.update'; id: ElementId; patch: NodePatch }
  | { op: 'edge.add'; edge: EdgeRecord }
  | { op: 'edge.remove'; id: ElementId }
  | { op: 'edge.update'; id: ElementId; patch: EdgePatch }
  | { op: 'group.add'; group: GroupRecord }
  | { op: 'group.remove'; id: ElementId }
  | { op: 'group.update'; id: ElementId; patch: Partial<Omit<GroupRecord, 'id'>> }
  | { op: 'position.set'; view: ViewKey; id: ElementId; value: Vec2 | null }
  | { op: 'pin.set'; view: ViewKey; id: ElementId; value: PinState | null }
  | { op: 'route.set'; view: ViewKey; id: ElementId; value: EdgeRouteOverride | null }
  | { op: 'zoneFrame.set'; view: ViewKey; zoneKey: string; value: ZoneFrameState | null }
  | { op: 'groupFrame.set'; view: ViewKey; id: ElementId; value: GroupFrameState | null }
  | { op: 'groupUi.set'; view: ViewKey; id: ElementId; value: { state: 'expanded' | 'collapsed' } | null }
  | { op: 'view.layoutSpec.set'; view: ViewKey; value: CompositeLayoutSpec }
  | { op: 'view.settings.set'; view: ViewKey; value: ViewSettings }
  | { op: 'view.create'; value: ViewState }
  | { op: 'view.remove'; view: ViewKey }
  | { op: 'doc.activeView.set'; value: ViewKey }
  | { op: 'dimension.upsert'; value: ZoneDimensionDefinition }
  | { op: 'dimension.remove'; id: string }
  | { op: 'style.override.set'; id: ElementId; value: StyleProps | null }
  | { op: 'style.class.upsert'; value: StyleClass }
  | { op: 'style.class.remove'; id: string }
  | { op: 'style.assign'; id: ElementId; classes: string[] }
  | { op: 'encoding.upsert'; value: EncodingRule }
  | { op: 'encoding.remove'; id: string }
  | { op: 'filter.set'; value: FilterState | null }
  | { op: 'legend.set'; value: LegendSpec | null }
  | { op: 'theme.set'; value: ThemeReference }
  | { op: 'extension.set'; plugin: string; value: AttrValue | null };

export interface AppliedOp {
  op: AtomicOp;
  /** 由引擎根据应用前状态生成 */
  inverse: AtomicOp;
}

export interface ChangeImpact {
  nodes: { added: ElementId[]; removed: ElementId[]; updated: ElementId[] };
  edges: { added: ElementId[]; removed: ElementId[]; updated: ElementId[] };
  groups: { added: ElementId[]; removed: ElementId[]; updated: ElementId[] };
  /** 坐标/尺寸/拐点/分区框变化 */
  geometryChanged: boolean;
  /** 增删元素、端点变化、分组归属变化 */
  structureChanged: boolean;
  styleChanged: boolean;
  viewChanged: boolean;
}

export interface ChangeSet {
  txId: string;
  label: string;
  origin: ChangeOrigin;
  clientId: ClientId;
  hlc: HlcTimestamp;
  ops: AppliedOp[];
  impact: ChangeImpact;
}

/** 只读状态视图：命令 plan、插件、事务上下文共用 */
export interface EngineStateReadonly {
  readonly revision: number;
  readonly activeView: ViewKey;
  getNode(id: ElementId): DeepReadonly<NodeRecord> | undefined;
  getEdge(id: ElementId): DeepReadonly<EdgeRecord> | undefined;
  getGroup(id: ElementId): DeepReadonly<GroupRecord> | undefined;
  getView(view: ViewKey): DeepReadonly<ViewState> | undefined;
  edgesOf(nodeId: ElementId, direction?: 'in' | 'out' | 'both'): readonly ElementId[];
  childrenOf(groupId: ElementId | null): { groups: readonly ElementId[]; nodes: readonly ElementId[] };
  ancestorsOf(groupId: ElementId): readonly ElementId[];
  projection(): ZoneProjection;
}

export interface TransactionContext {
  readonly txId: string;
  readonly state: EngineStateReadonly;
  apply(op: AtomicOp): void;
  execute<K extends keyof CommandMap>(type: K, payload: CommandMap[K]['payload']): CommandMap[K]['result'];
  /** 嵌套事务保存点 */
  savepoint(): number;
  rollbackTo(savepoint: number): void;
}

export interface ExecuteOptions {
  txLabel?: string;
  /** 默认 true；remote/layout 预览等场景为 false */
  recordHistory?: boolean;
  origin?: ChangeOrigin;
  /** 预览：在手势事务中应用但不广播、不入历史 */
  preview?: boolean;
}

/** 内置命令表（插件命令以 'scope/name' 扩展） */
export interface CommandMap {
  'graph.applyPatch': { payload: GraphPatch; result: ChangeSet | null };
  'node.move': { payload: { view?: ViewKey; ids: ElementId[]; delta: Point; snap?: boolean }; result: void };
  'node.setPosition': { payload: { view?: ViewKey; positions: Array<{ id: ElementId; value: Vec2 }> }; result: void };
  'node.pin': { payload: { view?: ViewKey; ids: ElementId[]; pin: Omit<PinState, 'at'> | null }; result: void };
  'node.setPorts': { payload: { nodeId: ElementId; ports: PortRecord[] }; result: void };
  'node.rotate': { payload: { ids: ElementId[]; rotation: number; relative?: boolean }; result: void };
  'node.align': {
    payload: { view?: ViewKey; ids: ElementId[]; type: AlignType; sizes?: { [nodeId: string]: Size } };
    result: void;
  };
  'node.distribute': {
    payload: {
      view?: ViewKey;
      ids: ElementId[];
      axis: 'horizontal' | 'vertical';
      gap?: number;
      sizes?: { [nodeId: string]: Size };
    };
    result: void;
  };
  'group.create': {
    payload: { label?: string; type?: string; members: ElementId[]; parentId?: ElementId | null };
    result: ElementId;
  };
  'group.addMembers': { payload: { groupId: ElementId; members: ElementId[] }; result: void };
  'group.removeMembers': { payload: { groupId: ElementId; members: ElementId[] }; result: void };
  'group.reparent': { payload: { groupId: ElementId; parentId: ElementId | null }; result: void };
  'group.dissolve': { payload: { groupId: ElementId; keepChildren: boolean }; result: void };
  'group.toggle': { payload: { groupId: ElementId; state: 'expanded' | 'collapsed' | 'auto' }; result: void };
  'group.bindByBounds': {
    payload: {
      groupId: ElementId;
      bounds: Rect;
      mode?: 'bind' | 'unbind' | 'sync';
      sizes?: { [nodeId: string]: Size };
    };
    result: { added: ElementId[]; removed: ElementId[] };
  };
  'edge.setRoute': { payload: { view?: ViewKey; edgeId: ElementId; route: EdgeRouteOverride | null }; result: void };
  'edge.reconnect': {
    payload: { edgeId: ElementId; end: 'source' | 'target'; nodeId: ElementId; port?: string };
    result: void;
  };
  'style.setOverride': { payload: { ids: ElementId[]; props: StyleProps; merge: boolean }; result: void };
  'style.assignClass': {
    payload: { ids: ElementId[]; classId: string; mode: 'add' | 'remove' | 'replace' };
    result: void;
  };
  'zone.switchDimension': { payload: { dimensionId: string | null }; result: void };
  'zone.setFrame': { payload: { zoneKey: string; frame: Rect; locked?: boolean }; result: void };
  'layout.run': {
    payload: { view?: ViewKey; mode: 'full' | 'incremental'; scope?: AiScope };
    result: Promise<LayoutResultSummary>;
  };
  'ai.applyPlan': { payload: { plan: AiLayoutPlan; preview: boolean }; result: Promise<AiPlanValidation> };
  'element.setZOrder': { payload: { ids: ElementId[]; action: ZOrderAction }; result: void };
  'element.setVisible': { payload: { ids: ElementId[]; visible: boolean }; result: void };
  'filter.set': { payload: FilterState | null; result: void };
  'theme.set': { payload: Partial<ThemeReference>; result: void };
}

export type AlignType = 'left' | 'right' | 'top' | 'bottom' | 'center-x' | 'center-y';

export type ZOrderAction = 'front' | 'back' | 'forward' | 'backward';

export interface LayoutResultSummary {
  jobId: string;
  executor: 'main' | 'worker' | 'server';
  movedNodes: number;
  durationMs: number;
  fellBackFrom?: 'server' | 'worker';
}

export interface HistoryOptions {
  /** 默认 200 */
  maxEntries: number;
  /** 同类可合并命令的合并窗口（默认 500 ms） */
  mergeWindowMs: number;
  /** 历史栈内存上限（默认 32 MB），超出丢弃最旧条目 */
  maxMemoryBytes: number;
}

/** @runtime */
export interface HistoryEntry {
  id: string;
  label: string;
  changeSets: ChangeSet[];
  createdAt: number;
  approxBytes: number;
}
```

### 1.14 协同协议

```typescript
export type CollabStatus = 'offline' | 'connecting' | 'syncing' | 'live' | 'reconnecting' | 'denied';

export interface PresenceState {
  clientId: ClientId;
  user: { id: string; name: string; color: string };
  viewKey: ViewKey;
  cursor: Point | null;
  selection: ElementId[];
  /** 正在拖拽的元素（软锁提示） */
  dragging: ElementId[];
  /** 拖拽中的实时位置（仅 Awareness 广播，不写入文档） */
  draggingPreview?: { [id: string]: Vec2 };
  viewport?: Rect;
  /** hard-lock 模式下的编辑租约 */
  leases?: Array<{ id: ElementId; expiresAt: number }>;
}

export interface PresenceChannel {
  setLocal(patch: Partial<Omit<PresenceState, 'clientId'>>): void;
  getAll(): ReadonlyMap<ClientId, PresenceState>;
  onChange(cb: (changed: ClientId[]) => void): Disposable;
}

export interface CollabUndoManager {
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  /** 结束当前合并窗口 */
  stopCapturing(): void;
}

/** Core 只依赖此接口；@kaiyangjs/collab-yjs 提供实现 */
export interface CollabAdapter extends Disposable {
  readonly clientId: ClientId;
  readonly status: CollabStatus;
  /** 连接并完成初始同步，返回合并后的权威文档 */
  connect(local: TopoDocument | null): Promise<TopoDocument>;
  /** 推送已提交的本地变更（预览变更不得推送） */
  pushLocal(cs: ChangeSet): void;
  onRemote(cb: (cs: ChangeSet) => void): Disposable;
  onStatus(cb: (s: CollabStatus) => void): Disposable;
  readonly presence: PresenceChannel;
  readonly undoManager: CollabUndoManager;
  conflictPolicy: 'soft-lock' | 'hard-lock';
}
```

### 1.15 布局计算协议（主线程 / Worker / Node 服务端共用）

```typescript
export interface LayoutContainer {
  id: string;
  kind: 'zone' | 'group';
  /** 父容器下标，-1 为根 */
  parent: number;
  spec: LayoutSpec;
  padding: number;
  /** 已有外框 [x, y, w, h]；NaN 表示待计算 */
  frame: [number, number, number, number];
  locked: boolean;
}

export interface CompactGraph {
  nodeIds: string[];
  /** [w0, h0, w1, h1, ...] */
  sizes: Float32Array;
  /** [x0, y0, ...]，NaN 表示无坐标 */
  positions: Float64Array;
  /** 0 = 自由，1 = soft，2 = hard */
  pinKind: Uint8Array;
  pinStrength: Float32Array;
  /** 边：端点为 nodeIds 下标 */
  edgeSource: Uint32Array;
  edgeTarget: Uint32Array;
  /** 节点所属的最内层容器下标，-1 为根 */
  containerOf: Int32Array;
  containers: LayoutContainer[];
  /** 增量模式：1 = 需要计算 */
  dirty?: Uint8Array;
}

export interface LayoutRequest {
  jobId: string;
  /** 请求所基于的文档修订号；结果返回时若修订号已变则进入 rebase/丢弃流程 */
  baseRevision: number;
  viewKey: ViewKey;
  mode: 'full' | 'incremental' | 'subtree';
  spec: CompositeLayoutSpec;
  seed: number;
  graph: CompactGraph;
  constraints: LayoutConstraint[];
  /** 超时（ms），超时后执行降级策略 */
  timeoutMs: number;
}

export interface LayoutProgress {
  jobId: string;
  phase: 'prepare' | 'zones' | 'containers' | 'nodes' | 'routing' | 'finalize';
  ratio: number;
}

export interface LayoutResult {
  jobId: string;
  baseRevision: number;
  positions: Float64Array;
  /** 与 containers 顺序一致的 [x, y, w, h, ...] */
  containerFrames: Float64Array;
  stats: {
    durationMs: number;
    iterations: number;
    executor: 'main' | 'worker' | 'server';
    crossings?: number;
    maxDisplacement?: number;
  };
}
```

### 1.16 事件与错误

```typescript
export type HitTargetKind =
  | 'node'
  | 'edge'
  | 'edge-bend'
  | 'edge-endpoint'
  | 'edge-label'
  | 'group'
  | 'group-header'
  | 'group-toggle'
  | 'zone'
  | 'zone-title'
  | 'canvas'
  | 'overlay-handle'
  | 'resize-handle'
  | 'connect-handle'
  | 'rotate-handle'
  | 'port';

export interface HitTarget {
  kind: HitTargetKind;
  id: ElementId | null;
  /** 命中的模板图元（如 'alarm' 徽章），用于细粒度交互 */
  primitiveId?: string;
  /** edge-bend 时为拐点下标 */
  index?: number;
  world: Point;
}

export interface TopoElementEvent {
  target: HitTarget;
  screen: Point;
  modifiers: { shift: boolean; ctrl: boolean; alt: boolean; meta: boolean };
  /** 宿主平台原始输入事件（保持 unknown 以确保 Core 零 DOM 依赖 FF-01） */
  originalEvent?: unknown;
}

export interface IntegrityIssue {
  kind:
    | 'dangling-edge'
    | 'group-cycle'
    | 'group-depth'
    | 'missing-template'
    | 'invalid-position'
    | 'unknown-zone'
    | 'zone-overlap-locked'
    | 'palette-overflow';
  ids: ElementId[];
  resolution: 'filtered' | 'auto-fixed' | 'fallback' | 'reported';
  detail?: string;
}

export interface TopoError {
  code: TopoErrorCode;
  message: string;
  recoverable: boolean;
  cause?: unknown;
}

export type TopoErrorCode =
  | 'E_SCHEMA' // 文档未通过 JSON Schema
  | 'E_SEMANTIC' // 未通过语义校验（V-xx）
  | 'E_MIGRATION'
  | 'E_TX_ABORTED'
  | 'E_COMMAND_VETOED'
  | 'E_TEMPLATE_BUDGET'
  | 'E_THEME_INVALID'
  | 'E_LAYOUT_TIMEOUT'
  | 'E_LAYOUT_FAILED'
  | 'E_BACKEND_LOST'
  | 'E_COLLAB_DENIED'
  | 'E_AI_INVALID_PLAN'
  | 'E_PLUGIN';

export interface ViewportState {
  x: number;
  y: number;
  zoom: number;
  lodLevel: 0 | 1 | 2 | 3;
}

export interface TopoEventMap {
  change: ChangeSet;
  'selection:change': { ids: ElementId[]; origin: ChangeOrigin };
  'viewport:change': ViewportState;
  'element:click': TopoElementEvent;
  'element:dblclick': TopoElementEvent;
  'element:contextmenu': TopoElementEvent;
  'hover:change': { target: HitTarget | null };
  'history:change': { canUndo: boolean; canRedo: boolean; label?: string };
  'zone:dimension-change': { from: string | null; to: string | null };
  'group:phase': { groupId: ElementId; phase: GroupPhase; control: GroupControl };
  'layout:progress': LayoutProgress;
  'layout:done': LayoutResultSummary;
  'layout:failed': { jobId: string; error: TopoError };
  'backend:change': { kind: 'webgpu' | 'webgl2' | 'canvas2d'; reason: string };
  'theme:change': { themeId: string; version: number };
  'lens:change': { activeIds: string[] };
  'collab:status': { status: CollabStatus };
  'presence:change': { clients: ClientId[] };
  integrity: IntegrityIssue;
  'perf:warning': { kind: 'frame-budget' | 'hook-budget' | 'memory'; detail: string };
  error: TopoError;
}
```

---

## 2. 语义校验规则（JSON Schema 之外的约束）

JSON Schema 负责结构与类型校验；以下语义规则由 `validateDocumentSemantic(doc)` 在载入与保存前执行，违规返回 `E_SEMANTIC` 或触发 `integrity` 修复。

| 编号     | 校验规则                                                                                                                                                                                                                                | 严重级别              | 处理方式                                                                                      |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------- |
| **V-01** | **全局 ID 唯一性**：`nodes`、`edges`、`groups` 的 `id` 共享同一命名空间，不得重复                                                                                                                                                       | Error                 | 拒绝载入（`E_SEMANTIC`）                                                                      |
| **V-02** | **有限数值**：`positions`、`zoneFrames`、`groupFrames`、`bends`、`viewport` 中所有数值必须满足 `Number.isFinite(x)`                                                                                                                     | Error / Auto-fix      | 载入时若为 `NaN/Infinity`，剔除对应坐标并上报 `integrity(invalid-position)`                   |
| **V-03** | **悬空边处理**：`edge.source` 和 `edge.target` 必须在 `nodes` 中存在                                                                                                                                                                    | Integrity             | 非协同模式报错；协同模式下过滤不渲染并上报 `integrity(dangling-edge)`                         |
| **V-04** | **分组森林无环与深度上限**：`GroupRecord.parentId` 不得成环，且最大嵌套深度 `<= maxGroupDepth`（默认 8）                                                                                                                                | Integrity             | 成环时按 §10.4.3 字典序最大断环；超深时将超深节点提升至第 8 层并上报 `integrity(group-depth)` |
| **V-05** | **滞回区间合法性**：每个 `GroupRecord.expandPolicy` 必须满足 `collapsePx < expandPx`（且建议 `expandPx / collapsePx >= 1.25`）                                                                                                          | Error                 | 拒绝或自动修正 `collapsePx = expandPx * 0.65`                                                 |
| **V-06** | **视图一致性**：`activeView` 必须在 `views` 中存在（或为 `__none__` 且可自动初始化）；若 `activeView` 为 `zone:<dimId>`，则 `<dimId>` 必须在 `zoneDimensions` 中存在                                                                    | Error                 | 缺失视图时自动初始化空 `ViewState`；未知维度回退 `__none__` 并上报 `integrity(unknown-zone)`  |
| **V-07** | **编码规则阈值一致性**：`ChannelEncoding(threshold)` 必须满足 `values.length === thresholds.length + 1` 且 `thresholds` 严格递增                                                                                                        | Error                 | 拒绝该规则                                                                                    |
| **V-08** | **正则 ReDoS 防护**：`FilterExpr(regex)` 长度 `<= 256`；编译期先过静态检查器拒绝嵌套量词，**执行期强制运行于独立 Filter Worker 并设单次 50 ms 硬超时**（超时终止 Worker 并废弃该子句，弥补静态检查无法覆盖 `(a\|a)*` 等重叠分支的局限） | Error / Runtime Guard | 编译期拒绝非法模式；运行时超时废弃该过滤子句并上报 `E_SEMANTIC`                               |
| **V-09** | **分区维度断点递增**：`attr-range` 的 `breaks` 数组必须严格递增                                                                                                                                                                         | Error                 | 拒绝该维度定义                                                                                |
| **V-10** | **模板图元预算**：注册期校验单节点 `<= 12` 图元、文本 `<= 3` 个（每文本 `<= 2` 行）、单边 `<= 4` 图元                                                                                                                                   | Error                 | 抛出 `E_TEMPLATE_BUDGET`                                                                      |
| **V-11** | **主题纯洁性**：`ThemeDefinition` 不得包含任何 Metric Token；`extends` 不得成环                                                                                                                                                         | Error                 | 抛出 `E_THEME_INVALID`                                                                        |
| **V-12** | **业务属性体积上限（R-10 治理）**：单节点/单边 `attrs` 序列化后字节数 `> 8 KB` 触发 `perf:warning(memory)`，超过 `64 KB` 拒绝载入                                                                                                       | Warning / Error       | 防止大监控数组撑爆 JS Heap SLA                                                                |

---

## 3. 核心状态机设计

### 3.1 地图式缩放下钻状态机（Group Zoom & Drill-Down）

每个 `GroupRecord` 在运行时维护两个正交状态维度：

- **展示阶段 `phase`**：`collapsed | expanding | expanded | collapsing`
- **控制权 `control`**：`auto | manual-expanded | manual-collapsed`

#### 3.1.1 触发与滞回规则

设分组 $G$ 展开后的世界包围盒宽度为 $W_{\text{world}}(G)$，当前视口缩放倍率为 $z$，屏幕像素宽度为：
$$W_{\text{screen}}(G) = W_{\text{world}}(G) \cdot z$$

- **自动展开条件**：`control === 'auto'` 且 `expandPolicy.mode === 'auto'` 且父分组已展开（或无父分组），当 $W_{\text{screen}}(G) \ge \text{expandPx}$ 时触发展开。
- **自动折叠条件**：`control === 'auto'` 且 `expandPolicy.mode === 'auto'`，当 $W_{\text{screen}}(G) < \text{collapsePx}$ 时触发折叠。
- **滞回区间（Hysteresis）**：当 $\text{collapsePx} \le W_{\text{screen}}(G) < \text{expandPx}$ 时，**保持当前状态不变**，彻底消除边界缩放抖动。
- **祖先约束（INV-GROUP-01）**：若分组 $G$ 的任一祖先处于 `collapsed` 或 `collapsing`，则 $G$ 对用户不可见且不参与自动展开判定。

```mermaid
stateDiagram-v2
  [*] --> Collapsed_Auto: 初始（远景或默认）

  state "Collapsed (control=auto)" as Collapsed_Auto
  state "Expanding (过渡动画 180ms)" as Expanding
  state "Expanded (control=auto)" as Expanded_Auto
  state "Collapsing (过渡动画 180ms)" as Collapsing
  state "Expanded (control=manual-expanded)" as Manual_Exp
  state "Collapsed (control=manual-collapsed)" as Manual_Col

  Collapsed_Auto --> Expanding: W_screen >= expandPx（且祖先已展开）
  Expanding --> Expanded_Auto: 动画完成 / 重算布局与 Zone 防重叠
  Expanding --> Collapsing: 动画中途用户手动折叠或 W_screen < collapsePx

  Expanded_Auto --> Collapsing: W_screen < collapsePx
  Collapsing --> Collapsed_Auto: 动画完成 / 聚合边生成

  Collapsed_Auto --> Manual_Exp: 用户点击展开 / 双击下钻
  Expanded_Auto --> Manual_Exp: 用户显式锁定展开
  Expanded_Auto --> Manual_Col: 用户点击折叠
  Collapsed_Auto --> Manual_Col: 用户显式锁定折叠

  Manual_Exp --> Manual_Col: 用户点击折叠
  Manual_Col --> Manual_Exp: 用户点击展开

  Manual_Exp --> Expanded_Auto: 重置为 auto / 祖先折叠(stickiness=ancestor-collapse)
  Manual_Col --> Collapsed_Auto: 重置为 auto / 祖先折叠(stickiness=ancestor-collapse)
```

#### 3.1.2 黏性（Stickiness）与缩放联动细节

| `manualStickiness`          | 祖先折叠时                          | 会话内缩放时               | 持久化                   |
| --------------------------- | ----------------------------------- | -------------------------- | ------------------------ |
| `ancestor-collapse`（默认） | `control` 重置为 `auto`             | 忽略缩放阈值，保持手动状态 | 否                       |
| `session`                   | 保留 `manual-*`（祖先再展开时恢复） | 忽略缩放阈值，保持手动状态 | 否                       |
| `persistent`                | 保留 `manual-*`                     | 忽略缩放阈值，保持手动状态 | 写入 `ViewState.groupUi` |

- **防重入与布局联动**：同一帧内多个分组同时跨越阈值时，合并为一个批量投影更新；展开导致尺寸变大时，若处于分区视图，触发分区自动撑大与防重叠（阶段 3 §2.2），视口以**触发源分组中心为锚点**补偿平移，避免下钻时目标“飞出屏幕”。

---

### 3.2 编辑与 Undo/Redo 事务状态机（含协同模式）

#### 3.2.1 事务生命周期

引擎写操作分为**即时事务**（如点击删除、批量改样式）和**交互流事务**（如拖拽节点、拖拽拐点、框选拖入分组）。

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> ActiveTx: execute() / beginTransaction()
  ActiveTx --> Previewing: preview(ops)（仅交互手势中）
  Previewing --> Previewing: 下一帧更新（替换上一帧预览，不入历史、不发协同）
  Previewing --> ActiveTx: 结束预览，准备提交
  ActiveTx --> Committed: commit()（生成 ChangeSet + 逆操作）
  ActiveTx --> RolledBack: rollback() / 抛错 / Esc 取消
  Previewing --> RolledBack: Esc 取消 / 指针丢失
  Committed --> Idle: 通知渲染、入本地 History、若 local 则 pushLocal()
  RolledBack --> Idle: 恢复到事务前快照，动态层还原
```

#### 3.2.2 事务与历史栈规则

1. **原子性（INV-TX-01）**：`transaction(label, fn)` 内所有 `AtomicOp` 要么全部生效，要么在抛错/取消时按逆序全部回滚。支持 `savepoint / rollbackTo`。
2. **预览隔离（INV-TX-02）**：`Previewing` 阶段的变更只更新主线程本地内存与动态渲染层，**严禁**写入 `History`、**严禁**触发 `CollabAdapter.pushLocal()`、**严禁**修改 `meta.revision`。手势结束 `commit()` 时，将整个手势合并为**单条** `node.move` / `edge.setRoute` 事务提交。
3. **命令合并（Coalescing）**：同一命令类型（如键盘方向键连续微调）在 `mergeWindowMs`（默认 500 ms）内连续提交且 `mergeWith` 返回非空时，合并为同一 `HistoryEntry`。
4. **协同模式下的 Undo 隔离（INV-COLLAB-03）**：
   - `origin === 'remote'` 的变更**不进入**本地 `History`。
   - 协同模式下撤销由 `CollabAdapter.undoManager`（Yjs `UndoManager`）接管，仅追踪本地 `origin`；撤销时生成反向 `ChangeSet(origin='history')` 并广播到远端，确保多端最终一致。
   - 若被撤销的元素已被其他协作者删除，撤销该字段退化为空操作（no-op）并派发轻量提示，不破坏图一致性。

---

## 4. TDD 验收契约与测试矩阵

### 4.1 渲染与精确拾取（Hit-Testing）

#### 核心不变量

| 编号           | 不变量                                                                                                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **INV-HIT-01** | **层叠优先级确定性**：同一点同时命中多种元素时，返回顺序严格为 `overlay-handle > edge-bend > edge-endpoint > node > edge-label > edge > group-toggle > group-header > group > zone-title > zone > canvas` |
| **INV-HIT-02** | **隐藏/被裁元素不可拾取**：被 `filter(mode='hide')` 隐藏、处于已折叠分组内部、或被静/动分层隐藏的静态副本，拾取结果绝不返回它们                                                                           |
| **INV-HIT-03** | **容差一致性**：边的拾取容差为 $\max(\text{edgeWidth}/2, 4\text{ CSS px} / \text{zoom})$，与线宽和当前缩放绑定；拐点手柄命中半径固定为 `6 CSS px / zoom`                                                  |
| **INV-HIT-04** | **渲染后端等价性**：WebGPU、WebGL2、Canvas2D 三种后端在相同 `Scene IR` 下渲染输出 SSIM ≥ 0.98                                                                                                             |

#### Given-When-Then 边界测试用例

- **T-HIT-01（重叠节点拾取）**
  - **Given** 节点 `N1`（渲染 Z 序 10）与 `N2`（Z 序 20，且被选中）有 50% 面积重叠。
  - **When** 在重叠区域点击。
  - **Then** `hitTest` 必须返回 `{ kind: 'node', id: 'N2' }`。
- **T-HIT-02（高缩放下细边与拐点拾取）**
  - **Given** 边 `E1` 线宽 `1 wu`，在世界坐标 `(200, 300)` 有一个拐点 `B0`，当前 `zoom = 0.25`。
  - **When** 在距离 `E1` 中心线 `12 wu`（屏幕距离 `3 CSS px` < 容差 `4 CSS px`）处点击，以及在距离 `B0` `20 wu`（屏幕距离 `5 CSS px` < `6 CSS px`）处点击。
  - **Then** 分别命中 `E1`（`kind: 'edge'`）和 `B0`（`kind: 'edge-bend', index: 0`）。
- **T-HIT-03（折叠分组内部不可拾取）**
  - **Given** 节点 `N1` 属于分组 `G1`，`G1` 处于 `collapsed` 状态，其折叠卡片占据区域 `R`。
  - **When** 在 `N1` 原先的坐标（位于 `R` 内）点击。
  - **Then** 返回 `{ kind: 'group', id: 'G1' }`，绝不返回 `N1`。
- **T-HIT-04（R-Tree 增量更新一致性）**
  - **Given** 10,000 个节点场景，拖移其中 50 个节点到新位置并提交事务。
  - **When** 对这 50 个节点的旧位置与新位置各执行 100 次拾取。
  - **Then** 旧位置均未命中已移走节点，新位置 100% 命中，且单次查询耗时 `p99 <= 0.5 ms`。
- **T-HIT-05（边标签压在另一条边上时的拾取优先级）**
  - **Given** 边 `E1` 的可见标签矩形与另一条边 `E2` 的线段相交于世界点 `P`（且当前处于 `L3` 全细节档位）。
  - **When** 在点 `P` 点击。
  - **Then** 遵循 `INV-HIT-01`（`edge-label > edge`），返回 `{ kind: 'edge-label', id: 'E1' }`；当缩放降至 `L1`（边标签隐藏）时再在点 `P` 点击，返回 `{ kind: 'edge', id: 'E2' }`。

---

### 4.2 主题换肤与样式合并

#### 核心不变量

| 编号             | 不变量                                                                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **INV-THEME-01** | 换肤前后，`GeometryStore.version`、所有节点世界坐标、边控制点、分区/分组包围盒**逐位相等**                                                                              |
| **INV-THEME-02** | 换肤过程中 `LayoutOrchestrator.run` 调用次数为 `0`；文本测量缓存命中率 `100%`                                                                                           |
| **INV-THEME-03** | GPU 路径：`apply` 后第一帧与“冷启动即为新主题”的截图 SSIM ≥ 0.995；Canvas2D 路径：双缓冲原子切换，绝不出现“半新半旧”混合帧                                              |
| **INV-THEME-04** | **8 层样式优先级**：`L0 引擎默认 < L1 主题 < L2 模板 < L3 编码规则 < L4 样式类（含分组继承） < L5 元素覆盖 < L6 状态修饰 < L7 临时层`，L0~L5 逐属性覆盖，L6/L7 组合修饰 |

#### Given-When-Then 边界测试用例

- **T-THEME-01（多源样式逐属性合并 + 状态叠加）**
  - **Given** 节点 `N1` 匹配编码规则 `status=down -> stroke: color.level.critical`，所属分组 `G1` 挂载样式类 `{ inherit: true, fill: color.categorical.2 }`，`N1` 自身有手工覆盖 `{ strokeWidth: 4 }`，且当前处于 `Selected` 状态。
  - **When** 解析 `N1` 的最终渲染样式并切换主题 `light -> dark`。
  - **Then** `fill` 取自 `G1` 继承的新主题 `color.categorical.2`，`stroke` 取自编码规则的新主题 `color.level.critical`，`strokeWidth` 保持 `4`，且外围保留 `Selected` 光晕；布局函数未被调用。
- **T-THEME-02（字面量对比度自动校正）**
  - **Given** `theme.overridePolicy = 'auto-contrast'`，节点 `N1` 手工覆盖 `fill: { literal: '#111111' }`（无 `adaptive`）。
  - **When** 从浅色主题切换到深色主题（画布底色 `#0B101B`）。
  - **Then** 渲染出的 `fill` 在 OKLCH 空间自动提亮至与 `#0B101B` 对比度 ≥ 3:1，同时原始持久化数据中的 `{ literal: '#111111' }` 保持不被改写。
- **T-THEME-03（非法主题拒绝）**
  - **Given** 一个包含 `"node.card.width": 200`（Metric Token）的自定义 `ThemeDefinition`。
  - **When** 调用 `theme.apply(badTheme)`。
  - **Then** 抛出 `E_THEME_INVALID`，当前主题保持不变。

---

### 4.3 业务分区（Zone）投影、自动撑大与防重叠

#### 核心不变量

| 编号            | 不变量                                                                                                                  |
| --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **INV-ZONE-01** | **单维度单归属**：在同一激活维度下，任意节点至多属于 1 个 Zone（`unmatched='outside'` 时为 `null`）                     |
| **INV-ZONE-02** | **互不重叠**：任意两个非锁定分区的外框 $F_i, F_j$ 在防重叠解算后满足水平或垂直间距 $\ge \text{gap}$                     |
| **INV-ZONE-03** | **包含性**：对每个未隐藏且有归属的节点 $u \in Z_i$，其外接矩形完全位于 $Z_i.\text{frame}$ 内缩 `padding` 之后的内容区内 |
| **INV-ZONE-04** | **视图状态正交保持**：切换维度 `D1 -> D2 -> D1` 后，视图 `zone:D1` 的坐标、锁定与手工分区框完整保留                     |

#### Given-When-Then 边界测试用例

- **T-ZONE-01（多值属性归属确定性）**
  - **Given** 维度 `tags` 配置 `multiValue: 'highest-priority'`，`zoneOrder: ['core', 'dmz']`，节点 `N1` 的 `attrs.tags = ['dmz', 'core']`。
  - **When** 计算分区投影。
  - **Then** `N1` 归属 `core` 分区；切换到 `multiValue: 'first'` 时归属 `dmz` 分区。
- **T-ZONE-02（分组展开撑大分区并推开相邻分区）**
  - **Given** 分区 `Z1`（frame `[0,0,300,300]`）右侧相邻分区 `Z2`（frame `[340,0,300,300]`，`gap = 40`），`Z1` 内有一折叠分组 `G1`。
  - **When** 展开 `G1`，导致 `Z1` 内容所需宽度增至 `460`（含 padding 需 `508`）。
  - **Then** `Z1.frame.width` 自动撑大至 `508`，`Z2.frame.x` 向右推开至 `>= 548`（保持间距 `>= 40`），且 `Z2` 内部所有节点整体跟随平移相同偏移 $\Delta x$（相对位置不变）。
- **T-ZONE-03（锁定分区冲突处理）**
  - **Given** `Z2` 被用户设置 `locked: true`，`Z1` 撑大后与 `Z2` 发生不可避让碰撞。
  - **When** 执行防重叠解算。
  - **Then** `Z2` 位置保持不动，`Z1` 优先向空闲方向（如左/下）扩张；若四面均被锁定分区阻挡，发出 `integrity(zone-overlap-locked)` 事件而非死循环。

---

### 4.4 跨分区 UI 分组与地图式缩放下钻

#### 核心不变量

| 编号             | 不变量                                                                                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **INV-GROUP-01** | **祖先遮蔽**：任一祖先处于 `collapsed` 时，子孙分组与成员节点均不可见，且不触发自动展开                                                               |
| **INV-GROUP-02** | **跨分区正交性**：任意节点的 `groupId` 与其所在 `Zone` 无约束耦合；切换分区维度不会删除或拆散 UI 分组                                                 |
| **INV-GROUP-03** | **滞回稳定性**：对 `control='auto'` 的分组，当 `zoom` 在 $[\text{collapsePx}/W, \text{expandPx}/W)$ 区间内微幅来回抖动时，展开/折叠状态改变次数为 `0` |
| **INV-GROUP-04** | **分组森林无环**：任何并发或批量重设 `parentId` 后，投影层看到的分组树严格无环，且深度 `<= maxGroupDepth`                                             |

#### Given-When-Then 边界测试用例

- **T-GROUP-01（跨分区分组在三种模式下的投影）**
  - **Given** 分组 `G1` 包含 `N1`（在 `Z1`）和 `N2`（在 `Z2`）。
  - **When** 分别设置 `crossZoneGroup` 为 `'fragment'`、`'hull-overlay'`、`'primary-zone'`。
  - **Then** `'fragment'` 生成 2 个 `GroupFragment`（标记 `1/2` 与 `2/2`）；`'hull-overlay'` 在独立覆盖层绘制包含 `N1, N2` 的凸包/轮廓；`'primary-zone'` 在节点数较多（相等时按 `zoneOrder` / 字典序）的主分区展开，另一分区显示折叠代理且不重复渲染 `N2`。
- **T-GROUP-02（缩放滞回与手动覆盖优先级）**
  - **Given** `G1` 的 $W_{\text{world}} = 400$，`expandPx = 480`（阈值 zoom=1.2），`collapsePx = 320`（阈值 zoom=0.8）。
  - **When** 依次执行：`zoom = 0.7 -> 1.25`（自动展开）`-> 1.0 -> 1.15 -> 0.85`（在滞回区内波动）`-> 手动点击折叠 -> zoom = 2.0`。
  - **Then** `1.25` 时展开；在 `0.85~1.15` 波动时始终保持展开；手动折叠后即使缩放到 `2.0` 仍保持折叠（`control='manual-collapsed'`）。
- **T-GROUP-03（框选跨分区节点直接拖入分组）**
  - **Given** `Z1` 中的 `N1` 与 `Z2` 中的 `N2` 被框选。
  - **When** 将选区拖入位于 `Z1` 内的分组 `G1` 上方释放。
  - **Then** 单条事务提交：`N1, N2` 的 `groupId` 均变为 `G1`；`N1, N2` 的 `Zone` 归属（由业务属性决定）保持不变。

---

### 4.5 多边曲率与拐点编辑

#### 核心不变量

| 编号            | 不变量                                                                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **INV-EDGE-01** | **对称零碰撞分配**：同端点对之间有 $k$ 条 `auto-curve` 边（$k \le \text{maxParallelEdges}$），无论每条边方向是 `A->B` 还是 `B->A`，其在世界空间中的法向偏移量两两互异，视觉上严格分离 |
| **INV-EDGE-02** | **端点相对坐标相似变换**：`manual-bends` 边使用 `(t, n)` 存储拐点；当端点 `A` 或 `B` 移动、旋转或两节点间距缩放时，拐点按弦长向量做相似变换，且与用户的相对弯曲形状保持一致           |
| **INV-EDGE-03** | **手工曲率独立**：`manual-curve` 或 `manual-bends` 边不参与自动平行边槽位计数，增删其他平行边不改变其路径                                                                             |

#### Given-When-Then 边界测试用例

- **T-EDGE-01（双向平行边分离）**
  - **Given** `A -> B` 有 2 条边 `E1, E2`，`B -> A` 有 1 条边 `E3`，均为 `auto-curve`。
  - **When** 计算平行边槽位。
  - **Then** 按无序端点对 `A|B` 统一编号为 3 条边，世界空间法向偏移对称分布为 `[-d, 0, +d]`，反向边 `E3` 不会与 `E1` 重叠。
- **T-EDGE-02（超出上限折叠成束）**
  - **Given** `maxParallelEdges = 8`，`A` 与 `B` 之间有 15 条 `auto-curve` 边。
  - **When** 投影计算。
  - **Then** 渲染 1 条束边（`bundled = true`，标签携带数量 `15`）或按策略展开前 7 条 + 1 条聚合束，不产生 15 条重叠细线。
- **T-EDGE-03（端点重合退化保护）**
  - **Given** 边 `E1` 处于 `manual-bends` 模式，拥有拐点 `{ t: 0.5, n: 60, smooth: true }`。
  - **When** 用户将 `target` 节点拖到与 `source` 节点完全重合（距离 `< 1e-3 wu`）。
  - **Then** 不产生 `NaN`，拐点自动冻结为当前世界坐标 `absolute` 并按自环/退化路径安全绘制。

---

### 4.6 增量布局、锚定与跨环境确定性

#### 核心不变量

| 编号              | 不变量                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **INV-LAYOUT-01** | **硬锁定不动性**：任意 `pinKind === 'hard'` 的节点，在全量或增量布局前后坐标变化量为 `0`                                                                                                          |
| **INV-LAYOUT-02** | **软锁定与增量位移上限**：增量布局时，未锁定受影响节点位移 $\le \text{maxDisplacement}$，`soft` 锁定节点位移 $\le (1 - \text{strength}) \cdot \text{maxDisplacement}$，非受影响区域节点位移为 `0` |
| **INV-LAYOUT-03** | **跨环境确定性（FF-08）**：相同 `LayoutRequest`（相同 `seed`）在浏览器主线程、Web Worker、Node.js 服务端执行，输出坐标 `Float64Array` **逐位相等**                                                |
| **INV-LAYOUT-04** | **过期结果保护**：布局异步返回时若 `doc.revision !== request.baseRevision`，绝不盲目覆盖用户在等待期间移动过的节点位置                                                                            |

#### Given-When-Then 边界测试用例

- **T-LAYOUT-01（增删少量节点保持已有布局稳定）**
  - **Given** 1,000 节点已完成布局，其中 10 个节点设为 `hard` 锁定；新增 5 个节点并连接到其中 2 个节点（`neighborhoodHops = 1`，`maxDisplacement = 80`）。
  - **When** 执行 `layout.run({ mode: 'incremental' })`。
  - **Then** 10 个 `hard` 节点位移为 `0`；距离新增节点超过 1 跳的 980+ 个节点位移为 `0`；1 跳邻居位移 `<= 80`；新增 5 个节点无重叠放置。
- **T-LAYOUT-02（异步布局期间用户抢先编辑）**
  - **Given** 发起异步布局请求（`baseRevision = 10`）。在 Worker/服务端计算期间，用户拖动节点 `N5` 并加锁（`revision` 升至 `11`）。
  - **When** 布局结果（`baseRevision = 10`）返回。
  - **Then** `N5` 保留用户拖动后的新位置，其余未在期间被用户修改的节点按布局结果更新。

---

### 4.7 LOD 细节降级

#### 核心不变量

| 编号           | 不变量                                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------------------- |
| **INV-LOD-01** | **单调性**：缩放倍率增大时，可见图元集合单调不减                                                         |
| **INV-LOD-02** | **关键语义保留**：即使在最低档（`dot`），标记 `essential: true` 的信息（如告警等级色）仍通过节点着色保留 |

#### Given-When-Then 边界测试用例

- **T-LOD-01（多档位切换与软件模式自适应）**
  - **Given** 节点世界尺寸 `160×64 wu`，模板包含背景、图标、2 行文本、指标条、告警徽章（`essential: true`）。
  - **When** 依次缩放使屏幕宽度为 `3 px`、`14 px`、`40 px`、`140 px`。
  - **Then** `3 px` 渲染为带告警色的 `dot`（1 图元）；`14 px` 为 `shape + icon`；`40 px` 显示主标题；`140 px` 显示全部细节（指标条与副标题）。

---

### 4.8 AI 布局

#### 核心不变量

| 编号          | 不变量                                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------------------------- |
| **INV-AI-01** | **零幻觉引用**：任何包含不存在的 ID、`zoneKey`、`dimensionId` 的计划在校验阶段被拦截（`V-AI-REF`），绝不局部静默执行 |
| **INV-AI-02** | **硬锁定尊重**：AI 计划不得移动 `hard` 锁定节点，除非计划中显式包含 `unpin` 且经用户确认                             |
| **INV-AI-03** | **可预览与原子撤销**：`preview=true` 仅显示幽灵态预览；确认应用后生成单个事务，支持一键完整撤销                      |
| **INV-AI-04** | **LLM 不输出最终坐标**：DSL 只包含策略动作与可选粗网格锚点，最终像素坐标完全由本地/服务端确定性布局引擎生成          |

#### Given-When-Then 边界测试用例

- **T-AI-01（约束成环校验与自愈提示）**
  - **Given** LLM 返回的 `AiLayoutPlan` 中同时包含 `place(A, left-of, B)` 与 `place(B, left-of, A)`。
  - **When** 本地执行 `validateAiPlan(plan)`。
  - **Then** 返回 `ok: false`，错误码 `V-AI-CONFLICT` 并指出冲突的两条动作路径，可用于回传 LLM 修复；画布状态未受任何污染。

---

### 4.9 协同编辑与无 GPU 兜底

#### 核心不变量

| 编号                | 不变量                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **INV-COLLAB-01**   | **强最终一致性**：所有客户端在断开重连并同步完所有增量消息后，底层图数据、分组树与视图坐标状态逐字段相等                                   |
| **INV-COLLAB-02**   | **交互预览不污染他人历史**：拖拽过程中的 `Previewing` 帧通过 `Presence` 广播（或节流），不写入 Y.Doc，不进入其他用户的 `Undo` 栈           |
| **INV-COLLAB-03**   | **本地撤销隔离**：用户 A 按 `Ctrl+Z` 仅撤销 A 的操作，绝不回滚用户 B 已提交的编辑                                                          |
| **INV-FALLBACK-01** | **无 GPU 路径功能完整**：在禁用 GPU 环境下自动切换至 Canvas2D 后端后，除发光着色器特效外，拾取、分组下钻、多边编辑、换肤、导出全部功能可用 |

#### Given-When-Then 边界测试用例

- **T-COLLAB-01（并发移动同一节点与并发删除）**
  - **Given** 客户端 A 和 B 离线各自编辑：A 移动节点 `N1` 到 `[100, 100]`，B 删除了 `N1` 并新增了连向 `N1` 的边 `E9`。
  - **When** A 和 B 恢复网络并完成同步。
  - **Then** 两侧均收敛为：`N1` 不存在，`E9` 被标记为悬空边且不渲染（并触发清理），两侧 `GraphStore` 与 `ViewState` 状态完全一致。

---

### 4.10 基于属性的测试（PBT）与版本迁移黄金样例测试

除上述定点 GWT 边界用例外，核心不变量在 CI 中使用 **`fast-check`** 做随机化属性测试（每次 PR 运行 `200` 组随机种子）：

| 属性套件                        | 随机生成输入                                             | 必须恒成立的断言                                                                                      |
| ------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **PBT-TX（事务可逆性）**        | 随机图 + 随机 50 步 `AtomicOp` 事务序列                  | 对任意状态 $S$ 与事务 $T$：`apply(invert(apply(S, T)))` 与 $S$ 规范化深度相等；且再次 `apply(T)` 幂等 |
| **PBT-ZONE（VPSC 无重叠）**     | 5~80 个随机尺寸与随机 `locked` 标记的分区 + 随机撑大扰动 | 求解后所有非锁定分区对间距 `>= gap - 1e-4`；所有 `locked` 分区位移恒为 `0`                            |
| **PBT-GROUP（断环与深度）**     | 随机有向 `parentId` 映射（含多环与深度 `> 8` 长链）      | 投影输出严格构成森林、无环、最大深度 `<= 8`，且输入数组任意置换后断环结果完全一致                     |
| **PBT-EDGE（多边分离）**        | 任意正反向混合平行边集（$1 \le k \le 20$）               | 展开边的中点世界坐标两两距离 `>= gap - 1e-4`；无 `NaN` 坐标                                           |
| **PBT-MIGRATE（黄金样例往返）** | 每个历史主/次版本的黄金文档 `fixtures/vX.Y/*.json`       | `load(migrate(golden)) -> serialize()` 通过最新 JSON Schema 校验且关键实体零丢失                      |

---

## 5. 万级性能 SLA 与自动化压测方案

### 5.1 正式性能 SLA（10,000 节点 + 10,000 边，其中 30% 为平行多边）

> 基于阶段 1 定义的四类基准机：**A**（i5-8250U + UHD 620，1080p DPR=1）、**B**（M1，DPR=2）、**C**（独显，4K DPR=1）、**D**（4 vCPU 无 GPU 虚拟桌面，`--disable-gpu`）。下表均为**目标验收门槛**，将在 P0 阶段由 POC 与压测基线实测校准。

| 指标                                                   | GPU 基准档（A / B / C）                                      | 无 GPU 档（D，Canvas2D）                                            | 测量口径                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------- | --------------------------------------------------------------- |
| **首屏渲染（坐标已知）**                               | `<= 1.5 s`（A） / `<= 0.8 s`（B, C）                         | `<= 3.0 s`                                                          | `engine.load(doc)` 调用开始到首个完整帧提交结束                 |
| **首屏含自动布局 · Worker 档（`<= 8,000` 节点）**      | `<= 4.5 s`（A）                                              | `<= 6.0 s`（D）                                                     | 含本地 Worker 布局计算 + 首帧渲染（对齐阶段 3 §4.3.1 路由阈值） |
| **首屏含自动布局 · 服务端档（`10,000` 节点重型算法）** | `<= 6.0 s`（含局域网 RTT `<= 20 ms`）                        | `<= 7.5 s`（含首帧瓦片光栅化）                                      | `N > 8,000` 路由至 Node.js 服务端布局 + 二进制传输 + 首帧渲染   |
| **平移 / 缩放交互帧时间**                              | `p95 <= 18.0 ms`（LOD 开启）<br>`p95 <= 33.0 ms`（LOD 关闭） | `p95 <= 33.0 ms`（交互期位图变换）<br>停止后 `<= 500 ms` 全细节重绘 | 10 秒连续平移+缩放剧本，CDP Tracing 统计帧间隔                  |
| **拖拽 50 个选中节点**                                 | `p95 <= 16.7 ms`；输入到上屏 `<= 2 帧`                       | `p95 <= 33.0 ms`                                                    | PointerMove 到帧提交                                            |
| **单次精确拾取**                                       | `p99 <= 0.5 ms`                                              | `p99 <= 0.8 ms`                                                     | 密集区随机 10 万次 `hitTest`                                    |
| **主题切换（换肤）**                                   | `<= 1 帧`（<= 16.7 ms），无闪烁                              | 可见区 `<= 600 ms`（双缓冲原子切换）                                | `theme.apply()` 到新主题首帧上屏                                |
| **增量布局（100 节点变更）**                           | `<= 120 ms`（Worker）                                        | `<= 200 ms`（Worker）                                               | 仅计算变更邻域与受影响分区防重叠                                |
| **内存上限**                                           | JS Heap `<= 350 MB`<br>GPU 纹理+缓冲 `<= 256 MB`             | JS Heap `<= 450 MB`（含瓦片缓存）                                   | 连续交互 5 分钟后执行一次 GC 后采样                             |

### 5.2 自动化压测方案（`apps/bench`）

1. **确定性基准数据集生成器（`@kaiyangjs/testing`）**：
   - 使用固定种子的拓扑生成器构造 `bench-10k-itnet`：10,000 节点（包含 15 个分区、3 层嵌套分组 200 个）、10,000 边（30% 为 2~5 重平行边，10% 带拐点），约 3,000 个不同中文字符的标签。
2. **双环境自动化运行器**：
   - **环境 1（GPU 基准）**：无头 Chrome（开启硬件加速或固定 GPU Runner）+ Puppeteer + CDP `Performance` / `Tracing`。
   - **环境 2（无 GPU 兜底）**：启动参数追加 `--disable-gpu --use-gl=disabled` 模拟虚拟桌面。
   - **环境 3（Chrome 90 兼容性）**：Chromium 90 历史二进制运行功能冒烟与核心交互回归。
3. **脚本化压测剧本**：
   - `S1_COLD_LOAD`：载入 `bench-10k-itnet`，记录首屏耗时与字形图集构建耗时。
   - `S2_PAN_ZOOM`：全览 (`zoom=0.15`) -> 中景 (`0.6`) -> 局部 (`1.5`) -> 急速平移 10 秒，采集每帧主线程耗时、长任务 (> 50 ms) 次数与帧时间 p50/p95/p99。
   - `S3_DRAG_BATCH`：框选 50 个节点（跨 2 个分区）连续拖拽 3 秒，校验动态层帧耗时与输入延迟。
   - `S4_THEME_FLIP`：连续 20 次 `light <-> dark` 切换，采样逐帧截图校验无空白帧与耗时。
   - `S5_SOAK_5MIN`：混合操作（缩放、展开分组、撤销重做、增量补丁）持续 5 分钟，检测 JS Heap 与 GPU 资源句柄是否单调泄漏。
4. **CI 门禁**：结果输出为 `bench-report.json`，与基线分支对比，任意 SLA 超标或 `p95` 帧时间退化 `> 10%` 时阻断发版。

---

## 变更记录

| 版本 | 日期       | 变更摘要                                                                                                                                                                                                                                                                       |
| ---- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| v0.1 | 2026-12-06 | 初稿：完整 TS 数据协议、JSON Schema、两大核心状态机、GWT 测试矩阵与万级 SLA                                                                                                                                                                                                    |
| v0.2 | 2026-12-07 | 依据整体方案评审修订：补齐 `INV-HIT-01` 中的 `edge-label` 与 `T-HIT-05`；拆分全量布局 SLA 为 Worker 档（`<= 8,000` 节点）与服务端档（`10,000` 节点）；升级 `V-08` ReDoS 为 Worker 50 ms 超时防护；新增 `V-12` `attrs` 体积限制与 §4.10 `fast-check` 属性测试及黄金样例迁移测试 |
