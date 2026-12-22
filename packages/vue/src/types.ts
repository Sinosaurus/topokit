import type { InjectionKey, ShallowRef } from 'vue';
import type { BadgeImageFit, BadgeShape, ElementId, HitTarget, Point, Rect, TopoEngineInstance } from '@nova-cbb/topo-core';
import type { OrthogonalRouteResult } from '@nova-cbb/topo-scene';

export interface NodeClickPayload {
  nodeId: ElementId;
  /** 点击命中部位：'badge' 表示点击了节点角标，'node' 表示点击了节点主体 */
  part: 'node' | 'badge';
  /** 点击角标时返回对应角标 ID（即 primitiveId），点击节点主体时为 null */
  badgeId: string | null;
  target: HitTarget;
  world: Point;
  screen: Point;
  modifiers: { shift: boolean; ctrl: boolean; alt: boolean; meta: boolean };
  nativeEvent: PointerEvent;
}

export interface BadgeClickPayload {
  nodeId: ElementId;
  badgeId: string;
  target: HitTarget;
  world: Point;
  screen: Point;
  modifiers: { shift: boolean; ctrl: boolean; alt: boolean; meta: boolean };
  nativeEvent: PointerEvent;
}

export type RendererPreference = 'auto' | 'webgl2' | 'canvas2d';
export type ActiveRenderBackend = 'webgl2' | 'canvas2d';
export type InteractionMode = 'select' | 'pan' | 'connect';
export type WheelMode = 'auto' | 'zoom' | 'pan';

export type EdgeAnimationEffect = 'dash-dot' | 'dash' | 'dot' | 'comet' | 'pulse' | 'grow';
export type EdgeAnimationDirection = 'forward' | 'reverse' | 'bidirectional';

export interface EdgeAnimationOrderLabelConfig {
  /** 序号文本（如 1 / "01" / "步骤1"） */
  text: number | string;
  /** 沿连线的相对位置：0..1 或 'start' | 'center' | 'end'（默认 0.5） */
  position?: number | 'start' | 'center' | 'end';
  /** 法向偏移（px）或 { x, y } 偏移 */
  offset?: number | Point;
  /** 背景色（默认继承动画主色） */
  background?: string;
  /** 文字颜色（默认 #FFFFFF） */
  color?: string;
  /** 边框颜色（默认 #FFFFFF） */
  borderColor?: string;
  /** 边框宽度（默认 1.5） */
  borderWidth?: number;
  /** 字号（默认 11） */
  fontSize?: number;
  /** 形状：circle（默认圆形）| pill（胶囊）| rounded（圆角矩形） */
  shape?: 'circle' | 'pill' | 'rounded';
  /** 圆形半径 / 最小高度半值（默认 10） */
  radius?: number;
}

export interface EdgeAnimationConfig {
  /** 是否启用动画（默认 true） */
  enabled?: boolean;
  /** 连线动效类型（默认 'dash-dot'） */
  effect?: EdgeAnimationEffect;
  /** 流动方向：正向 / 反向 / 双向对流（默认 'forward'） */
  direction?: EdgeAnimationDirection;
  /** 速度倍率（默认 1，建议范围 0.2 ~ 4） */
  speed?: number;
  /** 粒子 / 彗星数量（默认 1，范围 1 ~ 6） */
  packetCount?: number;
  /** 自定义流光主色（省略时继承主题/流转配色） */
  color?: string;
  /** 动画线序号（快捷写法，如 1 / "01"） */
  order?: number | string;
  /** 动画线序号标签（支持数字/字符串或完整样式与位置配置） */
  orderLabel?: number | string | EdgeAnimationOrderLabelConfig;
}

export interface DeleteConfirmPayload {
  ids: readonly ElementId[];
  nodeIds: readonly ElementId[];
  edgeIds: readonly ElementId[];
  groupIds: readonly ElementId[];
}

export interface DeleteConfirmConfig {
  /** 是否启用二次确认弹框（默认 true） */
  enabled?: boolean;
  /** 弹框标题 */
  title?: string;
  /** 弹框提示文案或动态生成函数 */
  message?: string | ((payload: DeleteConfirmPayload) => string);
  /** 确认按钮文案 */
  confirmText?: string;
  /** 取消按钮文案 */
  cancelText?: string;
}

export type ConfirmDeleteHandler = (payload: DeleteConfirmPayload) => boolean | Promise<boolean>;
export type ConfirmDeleteProp = boolean | DeleteConfirmConfig | ConfirmDeleteHandler;

export type NodeAnimationEffect = 'pulse' | 'ripple' | 'breathe' | 'shake' | 'rotate-ring';

export interface NodeAnimationConfig {
  /** 是否启用动画（默认 true） */
  enabled?: boolean;
  /** 节点动效类型（默认 'pulse'） */
  effect?: NodeAnimationEffect;
  /** 动效主色（省略时继承主题强调色） */
  color?: string;
  /** 速度倍率（默认 1，建议范围 0.2 ~ 4） */
  speed?: number;
  /** 动效强度（默认 1，范围 0.3 ~ 2） */
  intensity?: number;
}

export type ViewportEasing = 'linear' | 'ease-out' | 'ease-in-out';

export interface ViewportTransitionOptions {
  /** 是否启用平滑相机过渡动画（默认 false，立即生效） */
  animate?: boolean;
  /** 过渡时长（毫秒，默认 320） */
  durationMs?: number;
  /** 缓动曲线（默认 'ease-out'） */
  easing?: ViewportEasing;
}

/** 类似地图缩放层级范围：支持 `[min, max]` 元组或 `{ min?, max? }` 对象 */
export type ZoomRangeConfig = readonly [number, number] | { min?: number; max?: number };

export interface ViewportFitOptions extends ViewportTransitionOptions {
  /** 自适应视野时的最小缩放下限（受全局 minZoom 约束） */
  minZoom?: number;
  /** 自适应视野时的最大缩放上限（受全局 maxZoom 约束） */
  maxZoom?: number;
  /** 四周留白（CSS px，默认 40） */
  padding?: number;
}

/** 节点/折叠分组聚合徽章配置（支持自定义图片、内联 SVG 与图文并排） */
export interface AggregatedBadgeConfig {
  /** 图片源：支持 PNG/JPG/WebP URL、Data URI、内联 <svg> 源码或 .svg 路径 */
  image?: string;
  /** 图片填充方式：'cover'（默认）| 'contain' */
  imageFit?: BadgeImageFit;
  /** SVG 图片动态着色 */
  imageTint?: string;
  /** 自定义文本（默认 `×{count}`；传入 `''` 时可仅展示纯图片徽章） */
  text?: string;
  fill?: string;
  textColor?: string;
  stroke?: string;
  shape?: BadgeShape;
  /** 圆形徽章直径或胶囊高度（默认 18） */
  size?: number;
}

export interface FlowAnimationStep {
  nodeIds: readonly ElementId[];
  edgeIds: readonly ElementId[];
  label?: string;
  /** 该步骤下连线默认显示的序号文案（省略且启用 showEdgeOrder 时自动使用 1-based 步骤号） */
  orderLabel?: number | string;
  /** 按边 ID 覆盖单条连线的序号标签配置 */
  edgeOrderLabels?: Readonly<Record<ElementId, number | string | EdgeAnimationOrderLabelConfig>>;
}

export interface MacroConstellationConfig {
  /** 是否启用宏观星图渲染模式（默认 true） */
  enabled?: boolean;
  /** 自动激活宏观星图的最小节点数阈值（默认 0，开启即生效；可设为如 200 仅在大图时激活） */
  minNodeCount?: number;
  /** L0/L1 跨簇连线二次贝塞尔捆绑强度 β（0 ~ 0.9，默认 0.62） */
  bundleStrength?: number;
  /** 是否启用按可见边密度自适应透明度衰减（默认 true） */
  adaptiveEdgeAlpha?: boolean;
  /** L0 宏观缩放层级是否绘制聚簇气泡与星云密度光晕（默认 true） */
  showClusterBubbles?: boolean;
  /** 是否启用视觉逃逸：告警/高连接度核心节点在 L0 阶段穿透聚合保持可见（默认 true） */
  enableVisualEscape?: boolean;
  /** L0/L1 屏幕空间防重叠逃逸标签数量上限（默认 18） */
  maxEscapeLabels?: number;
  /** 判定异常/告警态逃逸的通用节点属性键列表（默认 ['severity', 'status', 'alertLevel']） */
  alertAttrKeys?: readonly string[];
  /** 触发高连接度枢纽逃逸的最小度数阈值（默认 8） */
  hubMinDegree?: number;
}

export interface FlowAnimationState {
  active: boolean;
  steps: readonly FlowAnimationStep[];
  /** 当前高亮步骤下标（0-based），-1 表示全链路同时流转 */
  currentStep: number;
  /** 强调色（默认随主题自动适配） */
  color?: string;
  /** 是否启用流动虚线 + 光点脉冲动画（默认 true） */
  animated?: boolean;
  /** 是否在流转步骤连线上自动显示序号标签（默认 false） */
  showEdgeOrder?: boolean;
  /** 动画节点是否免疫 LOD 并保持屏幕固定大小（默认 true） */
  keepNodesFixedSize?: boolean;
  /** 开启流转动画时是否立即放大所有参与步骤的节点（默认 true；false 时仅放大当前步与已完成步） */
  expandAllStepNodes?: boolean;
  /** 连线动画特效（默认 'dash-dot'） */
  effect?: EdgeAnimationEffect;
  /** 连线流动方向（默认 'forward'） */
  direction?: EdgeAnimationDirection;
  /** 连线流动速度倍率（默认 1） */
  speed?: number;
  /** 连线光点 / 彗星数量（默认 1） */
  packetCount?: number;
  /** 流转中激活节点的动效类型（默认 'pulse'） */
  nodeEffect?: NodeAnimationEffect;
}

export interface TopoCameraSnapshot {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface TopoProvidedContext {
  engine: ShallowRef<TopoEngineInstance | null>;
  selection: ShallowRef<readonly ElementId[]>;
  canUndo: ShallowRef<boolean>;
  canRedo: ShallowRef<boolean>;
  zoom: ShallowRef<number>;
  camera: ShallowRef<TopoCameraSnapshot>;
  hoverTarget: ShallowRef<HitTarget | null>;
  activeLensIds: ShallowRef<readonly string[]>;
  drillDownGroupId: ShallowRef<ElementId | null>;
  themeId: ShallowRef<string>;
  backend: ShallowRef<ActiveRenderBackend>;
  worldToScreen: (world: Point) => Point;
  screenToWorld: (screen: Point) => Point;
  fitView: (opts?: ViewportFitOptions) => void;
}

export const TOPO_CTX_KEY: InjectionKey<TopoProvidedContext> = /* @__PURE__ */ Symbol('TopoContext');

export interface RenderedEdgeMeta {
  mode: 'auto-curve' | 'straight' | 'orthogonal' | 'manual-curve' | 'manual-bends';
  smooth: boolean;
  ortho?: OrthogonalRouteResult;
  labelPos: Point;
  arrowFrom: Point;
  arrowTo: Point;
  sourceArrowFrom: Point;
  sourceArrowTo: Point;
}

export interface DrawSceneOptions {
  pixelWidth: number;
  pixelHeight: number;
  dpr: number;
  tx: number;
  ty: number;
  zoom: number;
  includeOverlays: boolean;
  /** true 时底层分区/分组/连线/节点几何由 WebGL2 绘制，Canvas2D 仅叠加清晰文本、图标、箭头与交互层 */
  webglOverlayOnly?: boolean;
  /** 2D / 2.5D 视图投影状态（未传或 active=false 时按标准 2D 绘制） */
  viewProjection?: import('./view-projection').ViewProjectionState;
  /** 拖拽静默缓存生成时跳过的动态节点与关联边 */
  excludeNodeIds?: ReadonlySet<ElementId>;
  excludeEdgeIds?: ReadonlySet<ElementId>;
  watermark?: {
    text: string;
    worldRight: number;
    worldBottom: number;
  };
}

export type DragMode =
  | 'none'
  | 'pan'
  | 'node'
  | 'group'
  | 'bend'
  | 'ortho'
  | 'endpoint'
  | 'connect'
  | 'resize'
  | 'brush'
  | 'canvas-tool';

export interface ConnectingEdgeState {
  sourceNodeId: ElementId;
  sourceHandleIndex: number | null;
  sourceWorld: Point;
  previewWorld: Point;
  hoverNodeId: ElementId | null;
}

export interface EdgeCreatePayload {
  edge: import('@nova-cbb/topo-core').EdgeRecord;
  sourceNodeId: ElementId;
  targetNodeId: ElementId;
}

export interface DraggingBendState {
  edgeId: ElementId;
  index: number;
  previewWorld: Point;
  smooth: boolean;
}

export interface DraggingOrthoState {
  edgeId: ElementId;
  previewVia: Point;
}

export interface DraggingEndpointState {
  edgeId: ElementId;
  end: 'source' | 'target';
  previewWorld: Point;
  hoverNodeId: ElementId | null;
}

export interface ResizingState {
  kind: 'node' | 'group';
  id: ElementId;
  handleIndex: number;
  startRect: Rect;
  previewRect: Rect;
  zoneOffset: [number, number];
}

export interface ExportFullGraphPngOptions {
  scale?: number;
  padding?: number;
  bandHeight?: number;
  maxTileWidth?: number;
  watermark?: string;
}

export interface InteractionMutableState {
  dragMode: DragMode;
  dragThresholdPassed: boolean;
  readonlyPanCandidate: boolean;
  downHit: HitTarget | null;
  downModifiers: { shift: boolean; ctrl: boolean; alt: boolean; meta: boolean };
  downWorld: Point;
  downScreen: Point;
  downClientScreen: Point;
  curDragWorld: Point;
  dragDelta: Point;
  draggingIds: ElementId[];
  draggingGroupIds: ElementId[];
  preDragPositions: Record<string, [number, number]>;
  preDragGroupFrames: Array<{ groupId: ElementId; zoneKey: string | null; frame: Rect }>;
  preDragZoneFrames: Array<{ zoneKey: string; label: string; frame: Rect }>;
  preDragZoneOffsets: Record<string, [number, number]>;
  dropTargetGroupId: ElementId | null;
  dropTargetZoneKey: string | null;
  detachFromGroup: boolean;
  detachFromZone: boolean;
  draggingBend: DraggingBendState | null;
  draggingOrtho: DraggingOrthoState | null;
  draggingEndpoint: DraggingEndpointState | null;
  connectingState: ConnectingEdgeState | null;
  resizingState: ResizingState | null;
  brushRect: Rect | null;
  activeSnapGuides: import('@nova-cbb/topo-scene').SnapGuide[];
  dragStaticValid: boolean;
  dragDynamicNodeSet: Set<ElementId> | null;
  dragIncidentEdgeIds: Set<ElementId> | null;
  activeCanvasToolId: string | null;
}

export function createInteractionState(): InteractionMutableState {
  return {
    dragMode: 'none',
    dragThresholdPassed: false,
    readonlyPanCandidate: false,
    downHit: null,
    downModifiers: { shift: false, ctrl: false, alt: false, meta: false },
    downWorld: { x: 0, y: 0 },
    downScreen: { x: 0, y: 0 },
    downClientScreen: { x: 0, y: 0 },
    curDragWorld: { x: 0, y: 0 },
    dragDelta: { x: 0, y: 0 },
    draggingIds: [],
    draggingGroupIds: [],
    preDragPositions: {},
    preDragGroupFrames: [],
    preDragZoneFrames: [],
    preDragZoneOffsets: {},
    dropTargetGroupId: null,
    dropTargetZoneKey: null,
    detachFromGroup: false,
    detachFromZone: false,
    draggingBend: null,
    draggingOrtho: null,
    draggingEndpoint: null,
    connectingState: null,
    resizingState: null,
    brushRect: null,
    activeSnapGuides: [],
    dragStaticValid: false,
    dragDynamicNodeSet: null,
    dragIncidentEdgeIds: null,
    activeCanvasToolId: null,
  };
}

