import type {
  BuiltinLocaleId,
  ChangeSet,
  CreateEngineOptions,
  ElementId,
  HitTarget,
  I18nProvider,
  Point,
  TelemetryCollector,
  ThemeDefinition,
  TopoDocument,
  TopoEngineInstance,
  ViewportState,
  VisualLensSpec,
} from '@kaiyangjs/core';
import type { EdgeAnchorMode, LodThresholdConfig } from '@kaiyangjs/scene';
import type { Rect } from '@kaiyangjs/core';
import { h, type PropType, type Ref, type Slots } from 'vue';
import { renderDeleteConfirmModal, type PendingDeleteDialogState } from './delete-confirm-modal';
import { renderGroupBindToolbar } from './group-bind-toolbar';
import type { KeyboardBindKeyMap } from './keyboard-shortcuts';
import type {
  ActiveRenderBackend,
  BadgeClickPayload,
  ConfirmDeleteProp,
  DeleteConfirmPayload,
  DrillDownOptions,
  EdgeAnimationConfig,
  EdgeCreatePayload,
  FlowAnimationState,
  InteractionMode,
  MacroConstellationConfig,
  NodeAnimationConfig,
  NodeClickPayload,
  RendererPreference,
  WheelMode,
  ZoomRangeConfig,
} from './types';
import { renderWorkbenchSlots } from './workbench-slots';

export const topoViewProps = {
  document: { type: Object as PropType<TopoDocument>, required: false },
  engineOptions: { type: Object as PropType<CreateEngineOptions>, required: false },
  theme: { type: [String, Object] as PropType<string | ThemeDefinition>, default: 'dark' },
  zoneDimension: { type: null as unknown as PropType<string | null>, default: undefined },
  readonly: { type: Boolean, default: false },
  selection: { type: Array as PropType<readonly ElementId[]>, default: () => [] },
  /** 呈现镜头栈（推荐：支持多专题按 priority 正交叠加，仅管理通过本 prop 传入的镜头，不清除插件命令式注册的镜头） */
  lenses: { type: Array as PropType<readonly VisualLensSpec[]>, default: undefined },
  /** @deprecated 向后兼容快捷高亮集合，新需求推荐使用 lenses */
  highlightedIds: { type: Object as PropType<ReadonlySet<ElementId>>, default: undefined },
  /** @deprecated 向后兼容快捷置灰集合，新需求推荐使用 lenses */
  dimmedIds: { type: Object as PropType<ReadonlySet<ElementId>>, default: undefined },
  edgeAnchorMode: { type: String as PropType<EdgeAnchorMode>, default: 'edge' },
  edgeWidthScale: { type: Number, default: 1 },
  focusMode: { type: Boolean, default: false },
  flowAnimation: { type: Object as PropType<FlowAnimationState | null>, default: null },
  /** 节点独立动画映射表（支持 pulse / ripple / breathe / shake / rotate-ring） */
  nodeAnimations: {
    type: Object as PropType<Readonly<Record<ElementId, NodeAnimationConfig>> | null>,
    default: null,
  },
  /** 连线独立动画映射表（支持 dash-dot / dash / dot / comet / pulse 与正向/反向/双向对流） */
  edgeAnimations: {
    type: Object as PropType<Readonly<Record<ElementId, EdgeAnimationConfig>> | null>,
    default: null,
  },
  interactionMode: { type: String as PropType<InteractionMode>, default: 'select' },
  /** 是否启用手动创建连线（悬停/选中节点时显示四侧连接端口） */
  connectable: { type: Boolean, default: false },
  /** 手动创建连线时使用的默认边类型 */
  defaultEdgeType: { type: String, default: 'physical-link' },
  /** 手动创建连线时默认是否为有向边 */
  defaultEdgeDirected: { type: Boolean, default: true },
  wheelMode: { type: String as PropType<WheelMode>, default: 'auto' },
  renderer: { type: String as PropType<RendererPreference>, default: 'auto' },
  locale: { type: String as PropType<BuiltinLocaleId | string>, default: 'zh-CN' },
  i18n: { type: Object as PropType<I18nProvider>, default: undefined },
  telemetry: { type: Object as PropType<TelemetryCollector>, default: undefined },
  lodConfig: { type: Object as PropType<Partial<LodThresholdConfig>>, default: undefined },
  /** 宏观星图大规模渲染模式（L0 聚簇星云气泡 + 跨簇边捆绑 + 密度衰减 + 视觉逃逸 + L0~L3 平滑 LOD 过渡） */
  macroConstellation: {
    type: [Boolean, Object] as PropType<boolean | MacroConstellationConfig>,
    default: false,
  },
  autoGroupCollapseOnZoom: { type: Boolean, default: false },
  drillDownGroupId: { type: null as unknown as PropType<ElementId | null>, default: undefined },
  /** 分组下钻视图的外部存根与组内边聚合/捆绑/淡化配置 */
  drillDownOptions: { type: Object as PropType<DrillDownOptions | null>, default: undefined },
  /** 删除节点或连线前是否弹出二次确认框（支持 boolean / 自定义文案对象 / 异步确认回调） */
  confirmDelete: { type: [Boolean, Object, Function] as PropType<ConfirmDeleteProp>, default: false },
  /** 画布允许的最小缩放层级（类似地图 minZoom，默认 0.08） */
  minZoom: { type: Number, default: 0.08 },
  /** 画布允许的最大缩放层级（类似地图 maxZoom，默认 3.5） */
  maxZoom: { type: Number, default: 3.5 },
  /** 默认进入（首次自适应视图）时的最小/最大缩放范围，支持 `[min, max]` 或 `{ min?, max? }` */
  initialZoomRange: { type: [Array, Object] as PropType<ZoomRangeConfig | null>, default: undefined },
  /** 默认进入时的初始缩放层级（类似地图默认 zoom；设置后首次进入居中画布内容并应用该缩放层级） */
  defaultZoom: { type: Number as PropType<number | undefined>, default: undefined },
  /** 视图显示模式：'2d'（默认平面）| '2.5d'（等轴测倾斜立体效果） */
  viewMode: {
    type: String as PropType<import('@kaiyangjs/canvas').ViewMode>,
    default: '2d',
  },
  /** 2.5D 视图参数（俯仰角 pitch、偏航角 yaw、节点浮空高度、地台厚度、3D 飞线弧高、立牌模式） */
  view3dConfig: {
    type: Object as PropType<Partial<import('@kaiyangjs/canvas').View3DConfig> | null>,
    default: undefined,
  },
  /** 可配置键盘快捷键映射（按动作名覆盖默认组合键） */
  keyboardBindKey: { type: Object as PropType<KeyboardBindKeyMap | undefined>, default: undefined },
  /** 禁用的内置键盘快捷键动作名列表 */
  excludes: { type: Array as PropType<readonly string[] | undefined>, default: undefined },
  /** 多条平行连线之间的间距（像素，默认 24） */
  parallelGap: { type: Number as PropType<number | undefined>, default: undefined },
  /** 是否允许选中单个节点或已展开分组时显示缩放手柄并支持自由缩放 */
  resizable: { type: Boolean, default: true },
  /** 是否允许选中单节点时显示旋转手柄并支持节点旋转 */
  rotatable: { type: Boolean, default: true },
  /** 选中单个已展开分组时是否显示包围盒绑定/解绑悬浮工具条 */
  showGroupBindToolbar: { type: Boolean, default: false },
} as const;

export const topoViewEmits = {
  ready: (_engine: TopoEngineInstance) => true,
  'update:selection': (_ids: readonly ElementId[]) => true,
  'update:drillDownGroupId': (_groupId: ElementId | null) => true,
  'update:edgeAnimations': (_next: Readonly<Record<ElementId, EdgeAnimationConfig>>) => true,
  'update:flowAnimation': (_next: FlowAnimationState | null) => true,
  'animations-removed': (_payload: { edgeIds: readonly ElementId[] }) => true,
  'before-delete': (_payload: DeleteConfirmPayload) => true,
  'delete-cancel': (_payload: DeleteConfirmPayload) => true,
  'drill-down-change': (_groupId: ElementId | null) => true,
  change: (_cs: ChangeSet) => true,
  'viewport-change': (_vp: ViewportState) => true,
  'history-change': (_h: { canUndo: boolean; canRedo: boolean; label?: string }) => true,
  'backend-change': (_b: { kind: ActiveRenderBackend; reason: string }) => true,
  contextmenu: (_payload: { target: HitTarget; world: Point; screen: Point; client: Point }) => true,
  'node-click': (_payload: NodeClickPayload) => true,
  'badge-click': (_payload: BadgeClickPayload) => true,
  'edge-create': (_payload: EdgeCreatePayload) => true,
  'update:viewMode': (_mode: import('@kaiyangjs/canvas').ViewMode) => true,
  'view-mode-change': (_mode: import('@kaiyangjs/canvas').ViewMode) => true,
};

export interface RenderTopoViewRootParams {
  containerRef: Ref<HTMLDivElement | null>;
  glCanvasRef: Ref<HTMLCanvasElement | null>;
  canvasRef: Ref<HTMLCanvasElement | null>;
  slots: Slots;
  engine: TopoEngineInstance | null;
  i18n: I18nProvider;
  activeBackend: ActiveRenderBackend;
  is25DActive?: boolean;
  cursor: string;
  ariaAnnouncement: string;
  selection: readonly ElementId[];
  hoverTarget: HitTarget | null;
  hoverScreen: Point;
  drillDownGroupId: ElementId | null;
  setDrillDownGroup: (id: ElementId | null) => void;
  resolveTargetWorld: (id: ElementId) => Point | null;
  worldToScreen: (pt: Point) => Point;
  screenToWorld: (pt: Point) => Point;
  pendingDeleteDialog: PendingDeleteDialogState | null;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
  showGroupBindToolbar: boolean;
  readonly: boolean;
  getGroupFrame: (groupId: ElementId) => Rect | null;
  onBindGroupByBounds: (groupId: ElementId, mode: 'bind' | 'sync' | 'unbind') => void;
  onUnbindAllGroupMembers: (groupId: ElementId) => void;
  onKeyDown: (e: KeyboardEvent) => void;
  onPointerDown: (e: PointerEvent) => void;
  onPointerMove: (e: PointerEvent) => void;
  onPointerUp: (e: PointerEvent) => void;
  onPointerCancel: () => void;
  onLostPointerCapture: () => void;
  onDblClick: (e: MouseEvent) => void;
  onContextmenu: (e: MouseEvent) => void;
  onWheel: (e: WheelEvent) => void;
}

export function renderTopoViewRoot(p: RenderTopoViewRootParams) {
  return h(
    'div',
    {
      ref: p.containerRef,
      class: 'topo-view-root',
      role: 'region',
      tabindex: 0,
      'aria-label': p.i18n.t('canvas.ariaRegionLabel'),
      'data-render-backend': p.activeBackend,
      style: {
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        userSelect: 'none',
        outline: 'none',
      },
      onKeydown: p.onKeyDown,
    },
    [
      h('canvas', {
        ref: p.glCanvasRef,
        'aria-hidden': 'true',
        style: {
          position: 'absolute',
          inset: '0',
          display: p.activeBackend === 'webgl2' && !p.is25DActive ? 'block' : 'none',
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        },
      }),
      h('canvas', {
        ref: p.canvasRef,
        'aria-hidden': 'true',
        style: {
          position: 'relative',
          display: 'block',
          width: '100%',
          height: '100%',
          cursor: p.cursor,
        },
        onPointerdown: p.onPointerDown,
        onPointermove: p.onPointerMove,
        onPointerup: p.onPointerUp,
        onPointercancel: p.onPointerCancel,
        onLostpointercapture: p.onLostPointerCapture,
        onDblclick: p.onDblClick,
        onContextmenu: p.onContextmenu,
        onWheel: p.onWheel,
      }),
      h(
        'div',
        {
          role: 'status',
          'aria-live': 'polite',
          'aria-atomic': 'true',
          style: {
            position: 'absolute',
            width: '1px',
            height: '1px',
            padding: '0',
            margin: '-1px',
            overflow: 'hidden',
            clipPath: 'inset(50%)',
            whiteSpace: 'nowrap',
            border: '0',
          },
        },
        p.ariaAnnouncement
      ),
      ...renderWorkbenchSlots({
        slots: p.slots,
        engine: p.engine,
        i18n: p.i18n,
        selection: p.selection,
        hoverTarget: p.hoverTarget,
        hoverScreen: p.hoverScreen,
        containerWidth: p.containerRef.value?.clientWidth,
        containerHeight: p.containerRef.value?.clientHeight,
        drillDownGroupId: p.drillDownGroupId,
        setDrillDownGroup: p.setDrillDownGroup,
        resolveTargetWorld: p.resolveTargetWorld,
        worldToScreen: p.worldToScreen,
        screenToWorld: p.screenToWorld,
      }),
      renderGroupBindToolbar({
        engine: p.engine,
        selection: p.selection,
        enabled: p.showGroupBindToolbar,
        readonly: p.readonly,
        isLight: p.engine?.theme.getCurrent().colorScheme === 'light',
        getGroupFrame: p.getGroupFrame,
        worldToScreen: p.worldToScreen,
        onBindByBounds: p.onBindGroupByBounds,
        onUnbindAll: p.onUnbindAllGroupMembers,
      }),
      renderDeleteConfirmModal({
        dialog: p.pendingDeleteDialog,
        isLight: p.engine?.theme.getCurrent().colorScheme === 'light',
        onConfirm: p.onConfirmDelete,
        onCancel: p.onCancelDelete,
      }),
    ]
  );
}

export function createPropLensSyncer() {
  const syncedPropLensIds = new Set<string>();
  return (eng: TopoEngineInstance, nextSpecs: readonly VisualLensSpec[] | undefined): void => {
    if (nextSpecs === undefined) return;
    const incomingIds = new Set(nextSpecs.map((s) => s.id));
    const toRemove: string[] = [];
    for (const prevId of syncedPropLensIds) {
      if (!incomingIds.has(prevId)) toRemove.push(prevId);
    }
    syncedPropLensIds.clear();
    for (const id of incomingIds) syncedPropLensIds.add(id);
    eng.lenses.syncBatch(nextSpecs, toRemove);
  };
}

export function dispatchContextMenuAtClientPoint(params: {
  clientX: number;
  clientY: number;
  engine: TopoEngineInstance | null;
  canvas: HTMLCanvasElement | null;
  selection: readonly ElementId[];
  toWorld: (clientX: number, clientY: number) => Point;
  hitTestAtWorld: (engine: TopoEngineInstance, world: Point) => HitTarget;
  emitContextmenu: (payload: { target: HitTarget; world: Point; screen: Point; client: Point }) => void;
}): void {
  const { clientX, clientY, engine, canvas, selection, toWorld, hitTestAtWorld, emitContextmenu } = params;
  if (!engine || !canvas) return;
  const rect = canvas.getBoundingClientRect();
  const screen = { x: clientX - rect.left, y: clientY - rect.top };
  const world = toWorld(clientX, clientY);
  const hit = hitTestAtWorld(engine, world);
  if (
    hit.id &&
    !hit.id.startsWith('agg:') &&
    (hit.kind === 'node' ||
      hit.kind === 'edge' ||
      hit.kind === 'edge-label' ||
      hit.kind === 'group' ||
      hit.kind === 'group-header') &&
    !selection.includes(hit.id)
  ) {
    engine.selection.set([hit.id]);
  }
  emitContextmenu({ target: hit, world, screen, client: { x: clientX, y: clientY } });
}
