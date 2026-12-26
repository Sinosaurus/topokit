export declare const TOPO_PROTOCOL_VERSION = '1.0.0';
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
export declare const VIEW_KEY_NONE = '__none__';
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
export type AttrValue =
  | AttrPrimitive
  | AttrValue[]
  | {
      [key: string]: AttrValue;
    };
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
        ? {
            readonly [K in keyof T]: DeepReadonly<T[K]>;
          }
        : T;
/** 混合逻辑时钟（HLC），用于协同排序与 LWW */
export interface HlcTimestamp {
  /** 物理毫秒时间 */
  wall: number;
  /** 同一毫秒内的逻辑计数 */
  logical: number;
  clientId: ClientId;
}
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
  views: {
    [viewKey: string]: ViewState;
  };
  styles: StyleSheetData;
  filters?: FilterState;
  legend?: LegendSpec;
  theme: ThemeReference;
  /** 插件私有状态：键为插件名 */
  extensions?: {
    [pluginName: string]: AttrValue;
  };
}
export interface DocumentMeta {
  title?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** 生成器标识，如 'topokit/1.0.0' */
  generator?: string;
  /** 文档依赖的 Domain Pack，载入时校验是否已注册 */
  domainPacks?: Array<{
    name: string;
    version: string;
  }>;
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
/** Core 内置的通用分区解析器；插件解析器必须带命名空间 'scope/name' */
export type ZoneResolverRef =
  | {
      resolver: 'attr-value';
      params: {
        path: AttrPath;
        normalize?: 'none' | 'lowercase' | 'trim';
        /** zoneKey → 展示标签 */
        labels?: {
          [zoneKey: string]: string;
        };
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
        rules: Array<{
          zoneKey: string;
          label?: string;
          when: FilterExpr;
        }>;
      };
    }
  | {
      resolver: `${string}/${string}`;
      params: {
        [key: string]: AttrValue;
      };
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
  | {
      kind: 'grid';
      columns: number | 'auto';
    }
  | {
      kind: 'row';
    }
  | {
      kind: 'column';
    }
  | {
      kind: 'treemap';
      weight:
        | 'node-count'
        | {
            path: AttrPath;
          };
    }
  /** 使用 ViewState.zoneFrames 中的手动框 */
  | {
      kind: 'manual';
    };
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
export interface ViewState {
  viewKey: ViewKey;
  /** 节点中心坐标（wu）；缺失表示待布局 */
  positions: {
    [nodeId: string]: Vec2;
  };
  /** 锁定/锚定 */
  pinned: {
    [nodeId: string]: PinState;
  };
  /** 分区手动外框（arrangement = manual 或用户拖拽调整过的分区） */
  zoneFrames?: {
    [zoneKey: string]: ZoneFrameState;
  };
  /** 分组外框的手工调整 */
  groupFrames?: {
    [groupId: string]: GroupFrameState;
  };
  /** 连线手工路径 */
  edgeRoutes?: {
    [edgeId: string]: EdgeRouteOverride;
  };
  /** 仅 manualStickiness = 'persistent' 的分组写入 */
  groupUi?: {
    [groupId: string]: {
      state: 'expanded' | 'collapsed';
    };
  };
  layoutSpec: CompositeLayoutSpec;
  /** 布局随机种子：同输入同种子 → 坐标逐位一致 */
  layoutSeed: number;
  /** 个人视口（协同模式下不同步，仅本地保存时写入） */
  viewport?: {
    x: number;
    y: number;
    zoom: number;
  };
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
  loop?: {
    angle: number;
    radius: number;
  };
  labelPosition?: {
    t: number;
    offset: number;
  };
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
  | {
      ref: TokenName;
    }
  /** OKLCH 空间派生：alpha 绝对值，lightness/chroma 为增量 */
  | {
      ref: TokenName;
      alpha?: number;
      lightness?: number;
      chroma?: number;
    };
export interface ThemeDefinition {
  id: string;
  name: string;
  extends?: string;
  colorScheme: 'light' | 'dark';
  primitives: {
    [name: string]: ColorString | number;
  };
  semantic: {
    [K in SemanticPaintToken]?: PaintTokenValue;
  };
  /** 组件/插件级 Token，名称需带插件前缀，如 'minimap.frame.bg' */
  component?: {
    [name: string]: PaintTokenValue;
  };
  effects?: {
    glow?: {
      enabled: boolean;
      intensity: number;
    };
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
  metrics: {
    [K in MetricToken]?: number;
  };
  fonts: {
    [K in FontToken]?: FontSpec;
  };
}
/** @runtime 解析后的主题 */
export interface ResolvedTheme {
  id: string;
  /** 每次 apply 自增，用于缓存失效 */
  version: number;
  colorScheme: 'light' | 'dark';
  colors: ReadonlyMap<TokenName, readonly [number, number, number, number]>;
  scalars: ReadonlyMap<TokenName, number>;
  effects: {
    glow: {
      enabled: boolean;
      intensity: number;
    };
    shadow: 'off' | 'low' | 'high';
  };
}
/** 样式值：Token 引用（换肤自动适配）或字面量（可带明暗变体） */
export type StyleScalar = string | number | boolean;
export type StyleValue =
  | {
      token: TokenName;
    }
  | {
      literal: StyleScalar;
      adaptive?: {
        light?: StyleScalar;
        dark?: StyleScalar;
      };
    };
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
export type StyleProps = {
  [K in StyleProperty]?: StyleValue;
};
export interface StyleSheetData {
  /** L4 命名样式类 */
  classes: StyleClass[];
  /** L3 数据驱动编码规则 */
  encodings: EncodingRule[];
  /** L4 样式类分配：元素 → 类 ID 列表（按应用顺序） */
  classAssignments: {
    [elementId: string]: string[];
  };
  /** L5 元素级手工覆盖 */
  overrides: {
    [elementId: string]: StyleProps;
  };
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
  channels: {
    [K in StyleProperty]?: ChannelEncoding;
  };
}
export type ChannelEncoding =
  | {
      kind: 'constant';
      value: StyleValue;
    }
  | {
      kind: 'categorical';
      path: AttrPath;
      mapping: {
        [category: string]: StyleValue;
      };
      fallback?: StyleValue;
    }
  /** values.length 必须等于 thresholds.length + 1 */
  | {
      kind: 'threshold';
      path: AttrPath;
      thresholds: number[];
      values: StyleValue[];
    }
  | {
      kind: 'sequential';
      path: AttrPath;
      domain: [number, number];
      tokens: TokenName[];
      clamp: boolean;
    };
/** @runtime 交互状态位（L6），不持久化 */
export declare const StateBit: {
  readonly Hover: number;
  readonly Selected: number;
  readonly Highlighted: number;
  readonly Dimmed: number;
  readonly FilteredOut: number;
  readonly Dragging: number;
  readonly RemoteEditing: number;
  readonly AiPreview: number;
};
export type StateBits = number;
/** 状态修饰器：组合式叠加，不替换基础样式 */
export type StateModifier =
  | {
      op: 'addHalo';
      color: StyleValue;
      width: number;
    }
  | {
      op: 'multiplyOpacity';
      factor: StyleValue;
    }
  | {
      op: 'raiseZ';
    }
  | {
      op: 'forceFullDetail';
    }
  | {
      op: 'dashOutline';
      color: StyleValue;
    };
export declare const TEMPLATE_BUDGET: {
  readonly maxNodePrimitives: 12;
  readonly maxTextPrimitives: 3;
  readonly maxTextLines: 2;
  readonly maxEdgePrimitives: 4;
  readonly defaultCustomPrimitiveCost: 2;
};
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
  | {
      op: 'dict-map';
      mapping: {
        [key: string]: AttrPrimitive;
      };
      default?: AttrPrimitive;
    }
  | {
      op: 'range-map';
      breaks: number[];
      values: AttrPrimitive[];
    }
  | {
      op: 'number-format';
      unit?: 'percent' | 'bps' | 'bytes' | 'ms' | 'count';
      decimals?: number;
      suffix?: string;
    }
  | {
      op: 'template';
      template: string;
    };
/**
 * 属性数据绑定：
 * - 求值流水线顺序（bind 分支）：读取 `bind` 路径值 → 执行纯 JSON `transform` → 执行同构注册函数 `fn`（`map` 为向后兼容别名，推荐统一使用 `fn`）→ 空值回退 `fallback`。
 */
export type Binding<T> =
  | T
  | {
      token: TokenName;
    }
  | {
      bind: AttrPath;
      transform?: BindingTransform /** @deprecated 请使用 fn */;
      map?: string;
      fn?: string;
      args?: AttrValue[];
      fallback?:
        | T
        | {
            token: TokenName;
          };
    }
  | {
      template: string;
      fallback?: string;
    };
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
  padding?:
    | number
    | {
        x?: number;
        y?: number;
      };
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
  | {
      kind: 'icon';
      id: string;
      box: BoxSpec;
      icon: Binding<string>;
      tint?: Binding<string>;
      lod?: LodRule;
    }
  | {
      kind: 'text';
      id: string;
      box: BoxSpec;
      text: Binding<string>;
      font: {
        token: FontToken;
      };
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
      props: {
        [key: string]: Binding<AttrValue>;
      };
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
  flowAnimation?: {
    enabled: boolean;
    speed?: number;
    color?: StyleValue;
  };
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
  size: {
    width: MetricRef | number;
    height: MetricRef | number;
  };
  /** 精确拾取与连线锚点使用的轮廓 */
  shape: 'rect' | 'round-rect' | 'circle' | 'diamond' | 'hexagon';
  primitives: PrimitiveSpec[];
  lodFallback?: Array<{
    maxScreenSize: number;
    render: 'dot' | 'shape' | 'shape+icon';
  }>;
  /** 自适应宽度：使用确定性宽度估算器（阶段 1 §10.6），不依赖字体测量 */
  autoSize?: {
    textPrimitive: string;
    minWidth: number;
    maxWidth: number;
  };
  states?: {
    [K in 'hover' | 'selected' | 'highlighted' | 'dimmed']?: StateModifier[];
  };
}
export interface EdgeTemplateDefinition {
  type: string;
  line: {
    width: Binding<number>;
    color: Binding<string>;
    dash?: Binding<string>;
  };
  arrow?: {
    source?: 'none' | 'triangle' | 'vee' | 'circle';
    target?: 'none' | 'triangle' | 'vee' | 'circle';
    size?: MetricRef | number;
  };
  label?: {
    text: Binding<string>;
    font: {
      token: FontToken;
    };
    color: Binding<string>;
    background?: Binding<string>;
    lod?: LodRule;
  };
  states?: {
    [K in 'hover' | 'selected' | 'highlighted' | 'dimmed']?: StateModifier[];
  };
}
export type FilterExpr =
  | {
      op: 'and' | 'or';
      args: FilterExpr[];
    }
  | {
      op: 'not';
      arg: FilterExpr;
    }
  | {
      op: 'eq' | 'ne';
      path: AttrPath;
      value: AttrPrimitive;
    }
  | {
      op: 'in' | 'nin';
      path: AttrPath;
      values: AttrPrimitive[];
    }
  | {
      op: 'gt' | 'gte' | 'lt' | 'lte';
      path: AttrPath;
      value: number;
    }
  | {
      op: 'range';
      path: AttrPath;
      min?: number;
      max?: number;
    }
  | {
      op: 'exists';
      path: AttrPath;
    }
  | {
      op: 'contains' | 'startsWith';
      path: AttrPath;
      value: string;
      caseInsensitive?: boolean;
    }
  /** pattern ≤ 256 字符，编译期拒绝嵌套量词（ReDoS 防护） */
  | {
      op: 'regex';
      path: AttrPath;
      pattern: string;
      flags?: string;
    }
  | {
      op: 'kind';
      value: 'node' | 'edge' | 'group';
    }
  | {
      op: 'type';
      values: string[];
    }
  | {
      op: 'inZone';
      zoneKeys: string[];
    }
  | {
      op: 'inGroup';
      groupIds: ElementId[];
      deep: boolean;
    }
  /** 插件注册的纯谓词函数 */
  | {
      op: 'fn';
      name: string;
      args?: AttrValue[];
    };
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
  swatch: {
    shape: 'circle' | 'square' | 'line' | 'icon';
    color?: StyleValue;
    icon?: string;
    dash?: string;
  };
  /** 点击图例项时使用的过滤条件 */
  filter: FilterExpr;
}
export type LegendSource =
  | {
      kind: 'encoding';
      ruleId: string;
      channel: StyleProperty;
    }
  | {
      kind: 'zones';
    }
  | {
      kind: 'node-types';
    }
  | {
      kind: 'edge-types';
    }
  | {
      kind: 'static';
      items: LegendItem[];
    };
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
  options?: {
    [key: string]: AttrValue;
  };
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
  | {
      kind: 'align';
      axis: 'x' | 'y';
      nodes: ElementId[];
    }
  | {
      kind: 'order';
      axis: 'x' | 'y';
      nodes: ElementId[];
      gap?: number;
    }
  | {
      kind: 'relative';
      node: ElementId;
      of: ElementId;
      position: 'left' | 'right' | 'above' | 'below';
      distance?: number;
    }
  | {
      kind: 'inside';
      nodes: ElementId[];
      rect: Rect;
    }
  | {
      kind: 'separate';
      a: ElementId[];
      b: ElementId[];
      minGap: number;
    };
export interface CompositeLayoutSpec {
  /** 顶层：有分区时为分区排布后的整体，无分区时为全图 */
  root: LayoutSpec;
  zoneDefault?: LayoutSpec;
  zoneOverrides?: {
    [zoneKey: string]: LayoutSpec;
  };
  groupDefault?: LayoutSpec;
  incremental: IncrementalPolicy;
  constraints?: LayoutConstraint[];
}
export declare const AI_DSL_LIMITS: {
  readonly maxActions: 50;
  readonly maxIdsPerSelector: 200;
  readonly maxAnchorGrid: 16;
  readonly maxNeighborHops: 3;
  readonly maxConstraints: 100;
};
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
  | {
      kind: 'all';
    }
  | {
      kind: 'zones';
      zoneKeys: string[];
    }
  | {
      kind: 'groups';
      groupIds: ElementId[];
    }
  | {
      kind: 'selection';
    }
  | {
      kind: 'filter';
      expr: FilterExpr;
    };
/** 选择器：LLM 用表达式描述集合，而不是枚举万级 ID */
export type AiSelector =
  | {
      kind: 'ids';
      ids: ElementId[];
    }
  | {
      kind: 'filter';
      expr: FilterExpr;
    }
  | {
      kind: 'zone';
      zoneKey: string;
    }
  | {
      kind: 'group';
      groupId: ElementId;
      deep: boolean;
    }
  | {
      kind: 'neighbors';
      of: AiSelector;
      hops: number;
      direction: 'in' | 'out' | 'both';
    };
export type AiTarget =
  | {
      kind: 'root';
    }
  | {
      kind: 'zone';
      zoneKey: string;
    }
  | {
      kind: 'group';
      groupId: ElementId;
    };
export type AiOptimizeGoal =
  | 'min-crossings'
  | 'min-edge-length'
  | 'align-grid'
  | 'compact'
  | 'symmetry'
  | 'hierarchy-top-down';
export type AiLayoutAction =
  | {
      op: 'switchDimension';
      dimensionId: string;
    }
  | {
      op: 'arrangeZones';
      arrangement: ZoneArrangement;
      order?: string[];
    }
  | {
      op: 'setLayout';
      target: AiTarget;
      layout: LayoutSpec;
    }
  | {
      op: 'createGroup';
      label: string;
      members: AiSelector;
      parentId?: ElementId | null;
    }
  | {
      op: 'align';
      selector: AiSelector;
      axis: 'x' | 'y';
    }
  | {
      op: 'distribute';
      selector: AiSelector;
      axis: 'x' | 'y';
      gap?: number;
    }
  | {
      op: 'order';
      selector: AiSelector;
      axis: 'x' | 'y';
      by: AttrPath;
      direction: 'asc' | 'desc';
    }
  | {
      op: 'place';
      selector: AiSelector;
      relation: 'left-of' | 'right-of' | 'above' | 'below' | 'center-of' | 'top-of-container' | 'bottom-of-container';
      reference?: AiSelector;
    }
  | {
      op: 'pin' | 'unpin';
      selector: AiSelector;
    }
  | {
      op: 'optimize';
      goals: AiOptimizeGoal[];
      budgetMs?: number;
    }
  | {
      op: 'highlight';
      selector: AiSelector;
    };
export interface AiSpatialAnchors {
  /** 归一化画布粗网格（每维 ≤ 16） */
  grid: {
    cols: number;
    rows: number;
  };
  placements: Array<{
    selector: AiSelector;
    cell: [number, number];
    span?: [number, number];
  }>;
}
/** 本地校验结果：可回传 LLM 做最多 2 轮修复 */
export interface AiPlanValidation {
  ok: boolean;
  errors: Array<{
    code: AiValidationCode;
    path: string;
    message: string;
  }>;
  warnings: Array<{
    code: string;
    path: string;
    message: string;
  }>;
  /** 解析后的影响面 */
  affectedNodeCount: number;
  requiresConfirmation: boolean;
}
export type AiValidationCode =
  | 'V-AI-SCHEMA'
  | 'V-AI-REF'
  | 'V-AI-EMPTY'
  | 'V-AI-LIMIT'
  | 'V-AI-CONFLICT'
  | 'V-AI-PINNED'
  | 'V-AI-SCOPE';
export type ChangeOrigin = 'local' | 'remote' | 'history' | 'layout' | 'ai' | 'external' | 'system';
/** 引擎唯一认可的状态变更形式；每个原子操作都可由引擎自动求逆 */
export type AtomicOp =
  | {
      op: 'node.add';
      node: NodeRecord;
    }
  | {
      op: 'node.remove';
      id: ElementId;
    }
  | {
      op: 'node.update';
      id: ElementId;
      patch: NodePatch;
    }
  | {
      op: 'edge.add';
      edge: EdgeRecord;
    }
  | {
      op: 'edge.remove';
      id: ElementId;
    }
  | {
      op: 'edge.update';
      id: ElementId;
      patch: EdgePatch;
    }
  | {
      op: 'group.add';
      group: GroupRecord;
    }
  | {
      op: 'group.remove';
      id: ElementId;
    }
  | {
      op: 'group.update';
      id: ElementId;
      patch: Partial<Omit<GroupRecord, 'id'>>;
    }
  | {
      op: 'position.set';
      view: ViewKey;
      id: ElementId;
      value: Vec2 | null;
    }
  | {
      op: 'pin.set';
      view: ViewKey;
      id: ElementId;
      value: PinState | null;
    }
  | {
      op: 'route.set';
      view: ViewKey;
      id: ElementId;
      value: EdgeRouteOverride | null;
    }
  | {
      op: 'zoneFrame.set';
      view: ViewKey;
      zoneKey: string;
      value: ZoneFrameState | null;
    }
  | {
      op: 'groupFrame.set';
      view: ViewKey;
      id: ElementId;
      value: GroupFrameState | null;
    }
  | {
      op: 'groupUi.set';
      view: ViewKey;
      id: ElementId;
      value: {
        state: 'expanded' | 'collapsed';
      } | null;
    }
  | {
      op: 'view.layoutSpec.set';
      view: ViewKey;
      value: CompositeLayoutSpec;
    }
  | {
      op: 'view.settings.set';
      view: ViewKey;
      value: ViewSettings;
    }
  | {
      op: 'view.create';
      value: ViewState;
    }
  | {
      op: 'view.remove';
      view: ViewKey;
    }
  | {
      op: 'doc.activeView.set';
      value: ViewKey;
    }
  | {
      op: 'dimension.upsert';
      value: ZoneDimensionDefinition;
    }
  | {
      op: 'dimension.remove';
      id: string;
    }
  | {
      op: 'style.override.set';
      id: ElementId;
      value: StyleProps | null;
    }
  | {
      op: 'style.class.upsert';
      value: StyleClass;
    }
  | {
      op: 'style.class.remove';
      id: string;
    }
  | {
      op: 'style.assign';
      id: ElementId;
      classes: string[];
    }
  | {
      op: 'encoding.upsert';
      value: EncodingRule;
    }
  | {
      op: 'encoding.remove';
      id: string;
    }
  | {
      op: 'filter.set';
      value: FilterState | null;
    }
  | {
      op: 'legend.set';
      value: LegendSpec | null;
    }
  | {
      op: 'theme.set';
      value: ThemeReference;
    }
  | {
      op: 'extension.set';
      plugin: string;
      value: AttrValue | null;
    };
export interface AppliedOp {
  op: AtomicOp;
  /** 由引擎根据应用前状态生成 */
  inverse: AtomicOp;
}
export interface ChangeImpact {
  nodes: {
    added: ElementId[];
    removed: ElementId[];
    updated: ElementId[];
  };
  edges: {
    added: ElementId[];
    removed: ElementId[];
    updated: ElementId[];
  };
  groups: {
    added: ElementId[];
    removed: ElementId[];
    updated: ElementId[];
  };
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
  childrenOf(groupId: ElementId | null): {
    groups: readonly ElementId[];
    nodes: readonly ElementId[];
  };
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
  'graph.applyPatch': {
    payload: GraphPatch;
    result: ChangeSet | null;
  };
  'node.move': {
    payload: {
      view?: ViewKey;
      ids: ElementId[];
      delta: Point;
      snap?: boolean;
    };
    result: void;
  };
  'node.setPosition': {
    payload: {
      view?: ViewKey;
      positions: Array<{
        id: ElementId;
        value: Vec2;
      }>;
    };
    result: void;
  };
  'node.pin': {
    payload: {
      view?: ViewKey;
      ids: ElementId[];
      pin: Omit<PinState, 'at'> | null;
    };
    result: void;
  };
  'node.setPorts': {
    payload: {
      nodeId: ElementId;
      ports: PortRecord[];
    };
    result: void;
  };
  'node.rotate': {
    payload: {
      ids: ElementId[];
      rotation: number;
      relative?: boolean;
    };
    result: void;
  };
  'node.align': {
    payload: {
      view?: ViewKey;
      ids: ElementId[];
      type: AlignType;
      sizes?: {
        [nodeId: string]: Size;
      };
    };
    result: void;
  };
  'node.distribute': {
    payload: {
      view?: ViewKey;
      ids: ElementId[];
      axis: 'horizontal' | 'vertical';
      gap?: number;
      sizes?: {
        [nodeId: string]: Size;
      };
    };
    result: void;
  };
  'group.create': {
    payload: {
      label?: string;
      type?: string;
      members: ElementId[];
      parentId?: ElementId | null;
    };
    result: ElementId;
  };
  'group.addMembers': {
    payload: {
      groupId: ElementId;
      members: ElementId[];
    };
    result: void;
  };
  'group.removeMembers': {
    payload: {
      groupId: ElementId;
      members: ElementId[];
    };
    result: void;
  };
  'group.reparent': {
    payload: {
      groupId: ElementId;
      parentId: ElementId | null;
    };
    result: void;
  };
  'group.dissolve': {
    payload: {
      groupId: ElementId;
      keepChildren: boolean;
    };
    result: void;
  };
  'group.toggle': {
    payload: {
      groupId: ElementId;
      state: 'expanded' | 'collapsed' | 'auto';
    };
    result: void;
  };
  'group.bindByBounds': {
    payload: {
      groupId: ElementId;
      bounds: Rect;
      mode?: 'bind' | 'unbind' | 'sync';
      sizes?: {
        [nodeId: string]: Size;
      };
    };
    result: {
      added: ElementId[];
      removed: ElementId[];
    };
  };
  'edge.setRoute': {
    payload: {
      view?: ViewKey;
      edgeId: ElementId;
      route: EdgeRouteOverride | null;
    };
    result: void;
  };
  'edge.reconnect': {
    payload: {
      edgeId: ElementId;
      end: 'source' | 'target';
      nodeId: ElementId;
      port?: string;
    };
    result: void;
  };
  'style.setOverride': {
    payload: {
      ids: ElementId[];
      props: StyleProps;
      merge: boolean;
    };
    result: void;
  };
  'style.assignClass': {
    payload: {
      ids: ElementId[];
      classId: string;
      mode: 'add' | 'remove' | 'replace';
    };
    result: void;
  };
  'zone.switchDimension': {
    payload: {
      dimensionId: string | null;
    };
    result: void;
  };
  'zone.setFrame': {
    payload: {
      zoneKey: string;
      frame: Rect;
      locked?: boolean;
    };
    result: void;
  };
  'layout.run': {
    payload: {
      view?: ViewKey;
      mode: 'full' | 'incremental';
      scope?: AiScope;
    };
    result: Promise<LayoutResultSummary>;
  };
  'ai.applyPlan': {
    payload: {
      plan: AiLayoutPlan;
      preview: boolean;
    };
    result: Promise<AiPlanValidation>;
  };
  'element.setZOrder': {
    payload: {
      ids: ElementId[];
      action: ZOrderAction;
    };
    result: void;
  };
  'element.setVisible': {
    payload: {
      ids: ElementId[];
      visible: boolean;
    };
    result: void;
  };
  'filter.set': {
    payload: FilterState | null;
    result: void;
  };
  'theme.set': {
    payload: Partial<ThemeReference>;
    result: void;
  };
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
export type CollabStatus = 'offline' | 'connecting' | 'syncing' | 'live' | 'reconnecting' | 'denied';
export interface PresenceState {
  clientId: ClientId;
  user: {
    id: string;
    name: string;
    color: string;
  };
  viewKey: ViewKey;
  cursor: Point | null;
  selection: ElementId[];
  /** 正在拖拽的元素（软锁提示） */
  dragging: ElementId[];
  /** 拖拽中的实时位置（仅 Awareness 广播，不写入文档） */
  draggingPreview?: {
    [id: string]: Vec2;
  };
  viewport?: Rect;
  /** hard-lock 模式下的编辑租约 */
  leases?: Array<{
    id: ElementId;
    expiresAt: number;
  }>;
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
  modifiers: {
    shift: boolean;
    ctrl: boolean;
    alt: boolean;
    meta: boolean;
  };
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
  | 'E_SCHEMA'
  | 'E_SEMANTIC'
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
  'selection:change': {
    ids: ElementId[];
    origin: ChangeOrigin;
  };
  'viewport:change': ViewportState;
  'element:click': TopoElementEvent;
  'element:dblclick': TopoElementEvent;
  'element:contextmenu': TopoElementEvent;
  'hover:change': {
    target: HitTarget | null;
  };
  'history:change': {
    canUndo: boolean;
    canRedo: boolean;
    label?: string;
  };
  'zone:dimension-change': {
    from: string | null;
    to: string | null;
  };
  'group:phase': {
    groupId: ElementId;
    phase: GroupPhase;
    control: GroupControl;
  };
  'layout:progress': LayoutProgress;
  'layout:done': LayoutResultSummary;
  'layout:failed': {
    jobId: string;
    error: TopoError;
  };
  'backend:change': {
    kind: 'webgpu' | 'webgl2' | 'canvas2d';
    reason: string;
  };
  'theme:change': {
    themeId: string;
    version: number;
  };
  'lens:change': {
    activeIds: string[];
  };
  'collab:status': {
    status: CollabStatus;
  };
  'presence:change': {
    clients: ClientId[];
  };
  integrity: IntegrityIssue;
  'perf:warning': {
    kind: 'frame-budget' | 'hook-budget' | 'memory';
    detail: string;
  };
  error: TopoError;
}
