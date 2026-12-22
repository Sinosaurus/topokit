import type {
  ComposedLensState,
  DomainPackDefinition,
  EdgeTemplateDefinition,
  ElementId,
  FilterPredicateLookup,
  FontSpec,
  NodeTemplateDefinition,
  PluginIconDefinition,
  PluginZoneResolverFn,
  Point,
  Rect,
  VisualLensSpec,
} from '@nova-cbb/topo-core';
import type {
  ResolvedNodeOverlayIconGeometry,
  ResolvedNodeUnderlayGeometry,
} from './node-decorations-ir';
import type {
  BindingMapperLookup,
  EvaluatedEdgeVisual,
  EvaluatedNodeVisual,
  LodThresholdConfig,
  ResolvedPrimitive,
  RgbaFloat,
  SemanticLodLevel,
} from './template-runtime';
import type { IrEdgeLabelItem } from './scene-frame-helpers';

export interface IrZoneItem {
  readonly id: string;
  readonly key: string;
  readonly label: string;
  readonly nodeCount: number;
  readonly frame: Rect;
  readonly fill: string;
  readonly fillRgba: RgbaFloat;
  readonly stroke: string;
  readonly strokeRgba: RgbaFloat;
  readonly strokeWidth: number;
  readonly titleColor: string;
  readonly titleFont: FontSpec;
}

export interface IrGroupItem {
  readonly groupId: ElementId;
  readonly title: string;
  readonly frame: Rect;
  readonly fill: string;
  readonly fillRgba: RgbaFloat;
  readonly stroke: string;
  readonly strokeRgba: RgbaFloat;
  readonly strokeWidth: number;
  readonly dashed: boolean;
  readonly titleColor: string;
  readonly titleFont: FontSpec;
}

export interface IrEdgeItem {
  readonly id: ElementId;
  readonly source: ElementId;
  readonly target: ElementId;
  readonly sourcePoint: Point;
  readonly targetPoint: Point;
  readonly svgPath: string;
  readonly labelPoint: Point;
  readonly extraLabels?: readonly IrEdgeLabelItem[];
  readonly visual: EvaluatedEdgeVisual;
  readonly isAggregated?: boolean;
  readonly aggregatedCount?: number;
  readonly highlighted: boolean;
  readonly dimmed: boolean;
  readonly opacity: number;
  readonly flow?: { readonly enabled: boolean; readonly speed: number; readonly color?: string };
  readonly zIndex: number;
}

export interface IrNodeItem {
  readonly id: ElementId;
  readonly type: string;
  readonly center: readonly [number, number];
  readonly bounds: Rect;
  readonly shape: NodeTemplateDefinition['shape'];
  readonly lodMode: EvaluatedNodeVisual['lodMode'];
  readonly primitives: readonly ResolvedPrimitive[];
  readonly badgeHitBoxes: ReadonlyArray<{ readonly id: string; readonly bounds: Rect }>;
  readonly underlay?: ResolvedNodeUnderlayGeometry | null;
  readonly overlayIcon?: ResolvedNodeOverlayIconGeometry | null;
  readonly isCollapsedGroup?: boolean;
  readonly memberCount?: number;
  readonly highlighted: boolean;
  readonly dimmed: boolean;
  readonly opacity: number;
  readonly zIndex: number;
}

export interface SceneFrameIR {
  readonly bounds: Rect;
  readonly canvasBg: string;
  readonly canvasBgRgba: RgbaFloat;
  readonly lodLevel: SemanticLodLevel;
  readonly zones: readonly IrZoneItem[];
  readonly groups: readonly IrGroupItem[];
  readonly edges: readonly IrEdgeItem[];
  readonly nodes: readonly IrNodeItem[];
  readonly lensState: ComposedLensState;
}

export interface BuildSceneFrameOptions {
  readonly zoom?: number;
  readonly lodThresholds?: Partial<LodThresholdConfig>;
  readonly ignoreLod?: boolean;
  readonly collapsedGroups?: ReadonlySet<ElementId>;
  readonly positionsOverride?: Readonly<Record<ElementId, readonly [number, number]>>;
  readonly extraWorldBounds?: readonly Rect[];
  readonly selectedIds?: ReadonlySet<ElementId>;
  readonly hoverId?: ElementId | null;
  readonly highlightedIds?: ReadonlySet<ElementId> | null;
  readonly dimmedIds?: ReadonlySet<ElementId> | null;
  readonly lenses?: readonly VisualLensSpec[];
  readonly precomposedLens?: ComposedLensState;
  readonly domainPacks?: readonly DomainPackDefinition[];
  readonly nodeTemplates?:
    | ReadonlyMap<string, NodeTemplateDefinition>
    | ((type: string) => NodeTemplateDefinition | undefined);
  readonly edgeTemplates?:
    | ReadonlyMap<string, EdgeTemplateDefinition>
    | ((type: string) => EdgeTemplateDefinition | undefined);
  readonly icons?:
    | ReadonlyMap<string, PluginIconDefinition>
    | ((name: string) => PluginIconDefinition | undefined);
  readonly zoneResolvers?: (name: string) => PluginZoneResolverFn | undefined;
  readonly filterFns?: FilterPredicateLookup;
  readonly bindingMappers?: BindingMapperLookup;
  readonly metrics?: Readonly<Record<string, number>>;
  readonly fonts?: Readonly<Record<string, FontSpec>>;
}
