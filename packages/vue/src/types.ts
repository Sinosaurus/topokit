import type { InjectionKey, ShallowRef } from 'vue';
import type { ElementId, HitTarget, Point, Rect, TopoEngineInstance } from '@nova-cbb/topo-core';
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
}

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

export interface FlowAnimationStep {
  nodeIds: readonly ElementId[];
  edgeIds: readonly ElementId[];
  label?: string;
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
  fitView: (opts?: ViewportTransitionOptions) => void;
}

export const TOPO_CTX_KEY: InjectionKey<TopoProvidedContext> = Symbol('TopoContext');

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
  | 'brush';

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
  };
}

