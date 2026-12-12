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
  type HitHandle,
  type PickableEdge,
  type PickableGroup,
  type PickableNode,
  type PickableSceneSnapshot,
  type PickableZone,
} from './hit-test';

export { HybridSpatialIndex, type SpatialItem } from './spatial-index';
export {
  GestureArbiter,
  type BehaviorTrigger,
  type GestureBehavior,
  type PointerInput,
} from './gesture-arbiter';
export {
  solveSnap,
  type SnapGuide,
  type SnapSolveOptions,
  type SnapSolveResult,
} from './snapline';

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
  DEFAULT_FONT_SPECS,
  DEFAULT_METRIC_VALUES,
  evaluateEdgeTemplate,
  evaluateNodeTemplate,
  FALLBACK_NODE_TEMPLATE,
  parseCssColorToRgbaFloat,
  resolveBindingValue,
  resolveMetricSize,
  resolveNodeTemplateSize,
  resolveTemplateBox,
  rgbaTupleToCss,
  type EvaluatedEdgeVisual,
  type EvaluatedNodeVisual,
  type ResolvedPrimitive,
  type RgbaFloat,
} from './template-runtime';
