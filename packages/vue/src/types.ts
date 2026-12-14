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
export type InteractionMode = 'select' | 'pan';
export type WheelMode = 'auto' | 'zoom' | 'pan';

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
  /** 强调色（默认 #F59E0B） */
  color?: string;
  /** 是否启用流动虚线 + 光点脉冲动画（默认 true） */
  animated?: boolean;
  /** 动画节点是否免疫 LOD 并保持屏幕固定大小（默认 true） */
  keepNodesFixedSize?: boolean;
}

export interface TopoProvidedContext {
  engine: ShallowRef<TopoEngineInstance | null>;
  selection: ShallowRef<readonly ElementId[]>;
  canUndo: ShallowRef<boolean>;
  canRedo: ShallowRef<boolean>;
  zoom: ShallowRef<number>;
  themeId: ShallowRef<string>;
  backend: ShallowRef<ActiveRenderBackend>;
  fitView: () => void;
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
  | 'resize'
  | 'brush';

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
    resizingState: null,
    brushRect: null,
    activeSnapGuides: [],
    dragStaticValid: false,
    dragDynamicNodeSet: null,
    dragIncidentEdgeIds: null,
  };
}

