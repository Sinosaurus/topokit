export const IrKind = {
  Rect: 1,
  RoundRect: 2,
  Circle: 3,
  Polygon: 4,
  Icon: 5,
  Text: 6,
  Badge: 7,
  Bar: 8,
  Edge: 9,
} as const;
export type IrKindValue = (typeof IrKind)[keyof typeof IrKind];

export {
  hitTest,
  pointInRect,
  type HitHandle,
  type PickableEdge,
  type PickableGroup,
  type PickableNode,
  type PickableSceneSnapshot,
  type PickableZone,
} from './hit-test';

export { HybridSpatialIndex, type SpatialItem } from './spatial-index';
export { GestureArbiter, type BehaviorTrigger, type GestureBehavior, type PointerInput } from './gesture-arbiter';
export { solveSnap, type SnapGuide, type SnapSolveOptions, type SnapSolveResult } from './snapline';

export {
  resolveBendWorldPoint,
  routeParallelEdges,
  worldToBendRelative,
  type RoutedParallelEdge,
} from './parallel-edge';

export {
  buildOrthogonalSvgPath,
  routeOrthogonalEdge,
  type OrthogonalRouteOptions,
  type OrthogonalRouteResult,
} from './orthogonal-edge';

export {
  clipPointToNodeBoundary,
  projectWorldToNodeAnchor,
  resolveEdgeAnchorPoint,
  sampleEdgePointAtT,
  type AnchorShape,
  type EdgeAnchorMode,
} from './edge-anchor';

export {
  BADGE_SIZE_RADIUS,
  DEFAULT_FONT_SPECS,
  DEFAULT_LOD_THRESHOLDS,
  DEFAULT_METRIC_VALUES,
  evaluateEdgeTemplate,
  evaluateNodeTemplate,
  FALLBACK_NODE_TEMPLATE,
  normalizeLodThresholds,
  parseCssColorToRgbaFloat,
  resolveBadgeRadius,
  resolveBindingValue,
  resolveMetricSize,
  resolveNodeBadgeHitBoxes,
  resolveNodeTemplateSize,
  resolveSemanticLodLevel,
  resolveTemplateBox,
  resolveThemeTokenColor,
  rgbaTupleToCss,
  type BindingMapperLookup,
  type EvaluatedEdgeVisual,
  type EvaluatedNodeVisual,
  type LodThresholdConfig,
  type ResolvedPrimitive,
  type RgbaFloat,
  type SemanticLodLevel,
} from './template-runtime';

export {
  resolveScreenSpaceSeparation,
  type FixedNodeBoxInput,
  type FixedNodeDispersion,
  type ScreenSpaceSeparationOptions,
} from './fixed-node-layout';

export {
  buildSceneFrameIR,
  evaluateSceneNodeVisual,
  type BuildSceneFrameOptions,
  type IrEdgeItem,
  type IrEdgeLabelItem,
  type IrGroupItem,
  type IrNodeItem,
  type IrZoneItem,
  type SceneFrameIR,
} from './scene-frame-ir';

export {
  layoutNodeBadges,
  normalizeAttrBadges,
  resolveEffectiveDirection,
  resolveEffectivePlacement,
  type BadgeLayoutInput,
  type PlacedBadgeResult,
} from './badge-layout';

export {
  BUILTIN_UNDERLAY_SVG_PATHS,
  buildRoundedPolygonSvgPath,
  normalizeNodeOverlayIcon,
  normalizeNodeUnderlay,
  resolveNodeOverlayIconGeometry,
  resolveNodeUnderlayGeometry,
  type ResolvedNodeOverlayIconGeometry,
  type ResolvedNodeUnderlayGeometry,
} from './node-decorations-ir';

export {
  computeProjectedFitCamera,
  computeProjectedWorldBounds,
  computeZoomCameraTarget,
  DEFAULT_VIEW_3D_CONFIG,
  normalizeView3DConfig,
  projectWorldToScreen,
  resolveViewProjection,
  screenDeltaToCameraDelta,
  unprojectScreenToWorld,
  type View3DConfig,
  type View3DConfigInput,
  type ViewMode,
  type ViewProjectionState,
} from './view-projection';

export { computeNodePortsLayout, resolveNodePortPoint, rotatePointAround, type ResolvedPortPoint } from './port-layout';

export {
  computeGroupTitleLayout,
  parseGroupTitleStyle,
  wrapGroupTitleText,
  type GroupTitleLayoutResult,
  type GroupTitlePosition,
  type GroupTitleStyleConfig,
  type GroupTitleWritingMode,
} from './group-title-layout';

export {
  BUILTIN_STATUS_ICON_SET,
  resolveStatusIconPreset,
  synthesizeSemanticBadges,
  toBadgeLayoutInputs,
  type StatusIconPreset,
} from './status-badges';
