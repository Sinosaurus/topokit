import {
  composeVisualLenses,
  computeZoneProjection,
  projectVisibleGraph,
  resolveElementStyle,
  StateBit,
  type ComposedLensState,
  type DomainPackDefinition,
  type EdgeRecord,
  type EdgeTemplateDefinition,
  type ElementId,
  type EncodingRule,
  type FilterPredicateLookup,
  type FontSpec,
  type NodeRecord,
  type NodeTemplateDefinition,
  type PluginIconDefinition,
  type PluginZoneResolverFn,
  type Point,
  type Rect,
  type ResolvedTheme,
  type StyleScalar,
  type TopoDocument,
  type VisualLensSpec,
} from '@nova-cbb/topo-core';
import { buildOrthogonalSvgPath, routeOrthogonalEdge } from './orthogonal-edge';
import { resolveBendWorldPoint, routeParallelEdges } from './parallel-edge';
import {
  DEFAULT_FONT_SPECS,
  DEFAULT_METRIC_VALUES,
  evaluateEdgeTemplate,
  evaluateNodeTemplate,
  FALLBACK_NODE_TEMPLATE,
  parseCssColorToRgbaFloat,
  resolveNodeBadgeHitBoxes,
  resolveNodeTemplateSize,
  resolveSemanticLodLevel,
  resolveThemeTokenColor,
  type BindingMapperLookup,
  type EvaluatedEdgeVisual,
  type EvaluatedNodeVisual,
  type LodThresholdConfig,
  type ResolvedPrimitive,
  type RgbaFloat,
  type SemanticLodLevel,
} from './template-runtime';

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
  readonly visual: EvaluatedEdgeVisual;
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

function lookupFromMapOrFn<V>(
  src: ReadonlyMap<string, V> | ((key: string) => V | undefined) | undefined,
  key: string
): V | undefined {
  if (!src) return undefined;
  return typeof src === 'function' ? src(key) : src.get(key);
}

/**
 * 单节点零 DOM 样式 + 呈现镜头 + 声明式模板联合求值器
 * 供 WebGL2/Canvas2D 实时视口裁剪渲染与 SceneFrameIR 全图编译共同复用。
 */
export function evaluateSceneNodeVisual(params: {
  node: Pick<NodeRecord, 'id' | 'type' | 'label' | 'attrs'>;
  center: readonly [number, number];
  doc: TopoDocument;
  theme: ResolvedTheme;
  zoom: number;
  template?: NodeTemplateDefinition;
  packEncodings?: readonly EncodingRule[];
  lensState?: ComposedLensState;
  stateBits?: number;
  sizeOverride?: { width?: number; height?: number };
  lodThresholds?: Partial<LodThresholdConfig>;
  ignoreLod?: boolean;
  filterFns?: FilterPredicateLookup;
  bindingMappers?: BindingMapperLookup;
  metrics?: Readonly<Record<string, number>>;
  fonts?: Readonly<Record<string, FontSpec>>;
}): EvaluatedNodeVisual {
  const surfaceCss = resolveThemeTokenColor(params.theme, 'color.node.surface', '#172134');
  const borderDefault = resolveThemeTokenColor(params.theme, 'color.node.border', '#38BDF8');

  const resolvedStyle = resolveElementStyle({
    elementId: params.node.id,
    kind: 'node',
    templateDefaults: {
      fill: { literal: surfaceCss },
      stroke: { literal: borderDefault },
      strokeWidth: { literal: 1.6 },
    },
    styleSheet: params.doc.styles,
    packEncodings: params.packEncodings,
    attrs: params.node.attrs as Record<string, unknown>,
    ancestorGroupClasses: [],
    stateBits: params.stateBits ?? 0,
    theme: params.theme,
    overridePolicy: params.doc.theme.overridePolicy,
    filterFns: params.filterFns,
  });

  const lensProps = params.lensState?.nodeStyles.get(params.node.id);
  const mergedStyle = lensProps
    ? {
        props: { ...resolvedStyle.props, ...(lensProps as Record<string, StyleScalar>) },
        modifiers: resolvedStyle.modifiers,
      }
    : resolvedStyle;

  const extraBadges = params.lensState?.nodeBadges.get(params.node.id);

  return evaluateNodeTemplate({
    node: params.node,
    center: params.center,
    template: params.template,
    style: mergedStyle,
    theme: params.theme,
    zoom: params.zoom,
    metrics: params.metrics,
    fonts: params.fonts,
    sizeOverride: params.sizeOverride,
    lodThresholds: params.lodThresholds,
    ignoreLod: params.ignoreLod,
    bindingMappers: params.bindingMappers,
    extraBadges,
  });
}

/**
 * 零 DOM 场景帧中间表示（SceneFrameIR）编译器：
 * 将 TopoDocument + Zone/Group 投影 + Theme Token + VisualLens 栈统一编译为纯数据图元流，
 * 供 Canvas2D、WebGL2 与零 DOM SVG/PNG 导出器共享。
 */
export function buildSceneFrameIR(
  doc: TopoDocument,
  theme: ResolvedTheme,
  opts?: BuildSceneFrameOptions
): SceneFrameIR {
  const zoom = opts?.zoom ?? 1;
  const metrics = opts?.metrics ?? DEFAULT_METRIC_VALUES;
  const fonts = opts?.fonts ?? DEFAULT_FONT_SPECS;
  const collapsed = opts?.collapsedGroups ?? new Set<ElementId>();
  const view = doc.views[doc.activeView];
  const basePositions = view?.positions ?? {};
  const positions: Record<ElementId, readonly [number, number]> = {
    ...basePositions,
    ...(opts?.positionsOverride ?? {}),
  };
  const routeOverrides = view?.edgeRoutes ?? {};

  // 合并 DomainPack 静态模板与默认编码规则
  const packNodeTpls = new Map<string, NodeTemplateDefinition>();
  const packEdgeTpls = new Map<string, EdgeTemplateDefinition>();
  const packEncodings: EncodingRule[] = [];
  for (const pack of opts?.domainPacks ?? []) {
    for (const nt of pack.nodeTemplates ?? []) packNodeTpls.set(nt.type, nt);
    for (const et of pack.edgeTemplates ?? []) packEdgeTpls.set(et.type, et);
    for (const enc of pack.encodings ?? []) packEncodings.push(enc);
  }

  const getNodeTpl = (type: string): NodeTemplateDefinition | undefined =>
    lookupFromMapOrFn(opts?.nodeTemplates, type) ?? packNodeTpls.get(type);
  const getEdgeTpl = (type: string): EdgeTemplateDefinition | undefined =>
    lookupFromMapOrFn(opts?.edgeTemplates, type) ?? packEdgeTpls.get(type);

  // 1. 分区投影与自动包围盒推导
  const activeDimId = doc.activeView.startsWith('zone:') ? doc.activeView.slice(5) : null;
  const activeDim = activeDimId ? doc.zoneDimensions.find(d => d.id === activeDimId) : undefined;
  const zoneProj = activeDim
    ? computeZoneProjection(doc, activeDim, {
        zoneResolvers: opts?.zoneResolvers,
        filterFns: opts?.filterFns,
      })
    : null;

  const vis = projectVisibleGraph(doc, collapsed);

  // 2. 呈现镜头栈合成（优先使用外部预合成结果，否则合并 opts.lenses 与视图持久化 savedLenses）
  const effectiveLenses = opts?.lenses ?? view?.settings.savedLenses ?? [];
  const lensState =
    opts?.precomposedLens ??
    composeVisualLenses(doc, effectiveLenses, theme, {
      nodeZones: zoneProj?.nodeZone,
      filterFns: opts?.filterFns,
    });

  const hiSet = new Set<ElementId>([
    ...(opts?.highlightedIds ?? []),
    ...lensState.highlightedIds,
  ]);
  const dimSet = new Set<ElementId>([
    ...(opts?.dimmedIds ?? []),
    ...lensState.dimmedIds,
  ]);
  for (const hid of hiSet) dimSet.delete(hid);

  const canvasBg = resolveThemeTokenColor(theme, 'color.canvas.bg', '#0B101B');
  const zoneBg = resolveThemeTokenColor(theme, 'color.zone.bg', 'rgba(20,30,48,0.65)');
  const zoneBorder = resolveThemeTokenColor(theme, 'color.zone.border', '#334155');
  const zoneTitleColor = resolveThemeTokenColor(theme, 'color.zone.title', '#94A3B8');
  const groupBg = resolveThemeTokenColor(theme, 'color.group.bg', 'rgba(148,163,184,0.08)');
  const groupBorder = resolveThemeTokenColor(theme, 'color.group.border', zoneBorder);
  const groupHeaderColor = resolveThemeTokenColor(theme, 'color.group.header', '#F1F5F9');

  // 3. 节点模板求值（按 zIndex 升序稳定排序）
  const orderedNodes = doc.graph.nodes
    .filter(n => vis.visibleNodes.has(n.id) && !zoneProj?.hiddenNodes.has(n.id))
    .slice()
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

  const irNodes: IrNodeItem[] = [];
  const nodeBoundsById = new Map<ElementId, Rect>();

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expandBounds = (r: Rect) => {
    if (r.width <= 0 && r.height <= 0) return;
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  };

  for (const node of orderedNodes) {
    const center = positions[node.id] ?? [0, 0];
    const tpl = getNodeTpl(node.type);
    const isSel = opts?.selectedIds?.has(node.id) ?? false;
    const isHover = opts?.hoverId === node.id;
    const isHi = hiSet.has(node.id);
    const isDim = !isSel && !isHi && dimSet.has(node.id);

    let bits = 0;
    if (isSel) bits |= StateBit.Selected;
    if (isHover) bits |= StateBit.Hover;
    if (isHi) bits |= StateBit.Highlighted;
    if (isDim) bits |= StateBit.Dimmed;

    const evaluated = evaluateSceneNodeVisual({
      node,
      center,
      doc,
      theme,
      zoom,
      template: tpl,
      packEncodings,
      lensState,
      stateBits: bits,
      lodThresholds: opts?.lodThresholds,
      ignoreLod: opts?.ignoreLod,
      filterFns: opts?.filterFns,
      bindingMappers: opts?.bindingMappers,
      metrics,
      fonts,
    });

    const bounds: Rect = {
      x: center[0] - evaluated.width * 0.5,
      y: center[1] - evaluated.height * 0.5,
      width: evaluated.width,
      height: evaluated.height,
    };
    nodeBoundsById.set(node.id, bounds);
    expandBounds(bounds);

    const badgeHitBoxes = resolveNodeBadgeHitBoxes({
      node,
      bounds,
      template: tpl,
      theme,
      zoom,
      lodThresholds: opts?.lodThresholds,
      ignoreLod: opts?.ignoreLod,
      bindingMappers: opts?.bindingMappers,
      extraBadges: lensState.nodeBadges.get(node.id),
    });

    irNodes.push({
      id: node.id,
      type: node.type,
      center,
      bounds,
      shape: evaluated.shape,
      lodMode: evaluated.lodMode,
      primitives: evaluated.primitives,
      badgeHitBoxes,
      highlighted: isHi,
      dimmed: isDim,
      opacity: isDim ? 0.22 : 1,
      zIndex: node.zIndex ?? 0,
    });
  }

  // 4. 分区框推导（优先读取 zoneFrames，否则按分区内可见节点包围盒 + padding 派生）
  const irZones: IrZoneItem[] = [];
  if (zoneProj && activeDim) {
    const pad = activeDim.padding ?? 28;
    const titleH = metrics['zone.title.height'] ?? 24;
    const zoneFont = fonts['font.zone.title'] ?? DEFAULT_FONT_SPECS['font.zone.title']!;
    for (const z of zoneProj.zones.values()) {
      const savedFrame = view?.zoneFrames?.[z.key]?.frame;
      let frame: Rect | null = savedFrame && savedFrame.width > 0 ? savedFrame : null;
      if (!frame) {
        let zx0 = Infinity;
        let zy0 = Infinity;
        let zx1 = -Infinity;
        let zy1 = -Infinity;
        for (const nid of z.nodeIds) {
          const nb = nodeBoundsById.get(nid);
          if (!nb) continue;
          zx0 = Math.min(zx0, nb.x);
          zy0 = Math.min(zy0, nb.y);
          zx1 = Math.max(zx1, nb.x + nb.width);
          zy1 = Math.max(zy1, nb.y + nb.height);
        }
        if (Number.isFinite(zx0)) {
          frame = {
            x: zx0 - pad,
            y: zy0 - pad - titleH,
            width: Math.max(activeDim.minZoneSize?.width ?? 180, zx1 - zx0 + pad * 2),
            height: Math.max(activeDim.minZoneSize?.height ?? 120, zy1 - zy0 + pad * 2 + titleH),
          };
        }
      }
      if (!frame) continue;
      expandBounds(frame);
      irZones.push({
        id: z.id,
        key: z.key,
        label: z.label,
        nodeCount: z.nodeIds.size,
        frame,
        fill: zoneBg,
        fillRgba: parseCssColorToRgbaFloat(zoneBg),
        stroke: zoneBorder,
        strokeRgba: parseCssColorToRgbaFloat(zoneBorder),
        strokeWidth: 1.5,
        titleColor: zoneTitleColor,
        titleFont: zoneFont,
      });
    }
  }

  // 5. 分组片段框（Group Fragments）
  const groupById = new Map(doc.groups.map(g => [g.id, g]));
  const groupFont = fonts['font.group.title'] ?? DEFAULT_FONT_SPECS['font.group.title']!;
  const nodeIdsByGroup = new Map<ElementId, ElementId[]>();
  for (const n of orderedNodes) {
    if (!n.groupId) continue;
    let bucket = nodeIdsByGroup.get(n.groupId);
    if (!bucket) {
      bucket = [];
      nodeIdsByGroup.set(n.groupId, bucket);
    }
    bucket.push(n.id);
  }
  const irGroups: IrGroupItem[] = [];
  for (const frag of vis.groupFragments) {
    const grp = groupById.get(frag.groupId);
    const titleBase = grp?.label ?? frag.groupId;
    const title = frag.total > 1 ? `${titleBase} (${frag.index}/${frag.total})` : titleBase;
    const grpOv = doc.styles.overrides[frag.groupId];
    const customFill =
      grpOv?.fill && 'literal' in grpOv.fill && typeof grpOv.fill.literal === 'string'
        ? grpOv.fill.literal
        : groupBg;
    const customStroke =
      grpOv?.stroke && 'literal' in grpOv.stroke && typeof grpOv.stroke.literal === 'string'
        ? grpOv.stroke.literal
        : groupBorder;
    const customStrokeW =
      grpOv?.strokeWidth && 'literal' in grpOv.strokeWidth && typeof grpOv.strokeWidth.literal === 'number'
        ? grpOv.strokeWidth.literal
        : 1.4;

    // 若 fragment frame 未初始化宽高，则按预索引成员节点包围盒 O(k) 派生
    let frame = frag.frame;
    if (frame.width <= 0 || frame.height <= 0) {
      let gx0 = Infinity;
      let gy0 = Infinity;
      let gx1 = -Infinity;
      let gy1 = -Infinity;
      for (const nid of nodeIdsByGroup.get(frag.groupId) ?? []) {
        const nb = nodeBoundsById.get(nid);
        if (!nb) continue;
        gx0 = Math.min(gx0, nb.x);
        gy0 = Math.min(gy0, nb.y);
        gx1 = Math.max(gx1, nb.x + nb.width);
        gy1 = Math.max(gy1, nb.y + nb.height);
      }
      if (Number.isFinite(gx0)) {
        const gPad = metrics['group.padding'] ?? 20;
        const gHead = metrics['group.header.height'] ?? 26;
        frame = {
          x: gx0 - gPad,
          y: gy0 - gPad - gHead,
          width: gx1 - gx0 + gPad * 2,
          height: gy1 - gy0 + gPad * 2 + gHead,
        };
      }
    }
    if (frame.width > 0 && frame.height > 0) {
      expandBounds(frame);
      irGroups.push({
        groupId: frag.groupId,
        title,
        frame,
        fill: customFill,
        fillRgba: parseCssColorToRgbaFloat(customFill),
        stroke: customStroke,
        strokeRgba: parseCssColorToRgbaFloat(customStroke),
        strokeWidth: customStrokeW,
        dashed: true,
        titleColor: groupHeaderColor,
        titleFont: groupFont,
      });
    }
  }

  // 6. 连线几何与样式求值
  const posForRouting: Record<string, [number, number]> = {};
  for (const [nid, pt] of Object.entries(positions)) {
    if (pt) posForRouting[nid] = [pt[0], pt[1]];
  }
  const parallelRouted = routeParallelEdges(doc.graph.edges, posForRouting, routeOverrides, {
    parallelGap: metrics['edge.parallel.gap'] ?? 24,
    maxParallelEdges: view?.settings.maxParallelEdges ?? 8,
  });
  const routedById = new Map(parallelRouted.map(r => [r.edgeId, r]));

  const orderedEdges = doc.graph.edges
    .filter(
      e =>
        vis.visibleNodes.has(e.source) &&
        vis.visibleNodes.has(e.target) &&
        !zoneProj?.hiddenNodes.has(e.source) &&
        !zoneProj?.hiddenNodes.has(e.target)
    )
    .slice()
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

  const siblingsByPairKey = new Map<string, EdgeRecord[]>();
  const makePairKey = (u: ElementId, v: ElementId): string => (u <= v ? `${u}|${v}` : `${v}|${u}`);
  for (const e of orderedEdges) {
    const pk = makePairKey(e.source, e.target);
    let bucket = siblingsByPairKey.get(pk);
    if (!bucket) {
      bucket = [];
      siblingsByPairKey.set(pk, bucket);
    }
    bucket.push(e);
  }

  const irEdges: IrEdgeItem[] = [];
  for (const edge of orderedEdges) {
    const s = positions[edge.source];
    const t = positions[edge.target];
    if (!s || !t) continue;

    const isSel = opts?.selectedIds?.has(edge.id) ?? false;
    const isHi = hiSet.has(edge.id);
    const isDim = !isSel && !isHi && dimSet.has(edge.id);

    const baseEdgeStyle = resolveElementStyle({
      elementId: edge.id,
      kind: 'edge',
      templateDefaults: {},
      styleSheet: doc.styles,
      packEncodings,
      attrs: edge.attrs as Record<string, unknown>,
      ancestorGroupClasses: [],
      stateBits: (isSel ? StateBit.Selected : 0) | (isHi ? StateBit.Highlighted : 0) | (isDim ? StateBit.Dimmed : 0),
      theme,
      overridePolicy: doc.theme.overridePolicy,
      filterFns: opts?.filterFns,
    });
    const lensEdgeProps = lensState.edgeStyles.get(edge.id);
    const mergedEdgeStyle = lensEdgeProps
      ? {
          props: { ...baseEdgeStyle.props, ...(lensEdgeProps as Record<string, StyleScalar>) },
          modifiers: baseEdgeStyle.modifiers,
        }
      : baseEdgeStyle;

    const visual = evaluateEdgeTemplate({
      edge,
      template: getEdgeTpl(edge.type),
      style: mergedEdgeStyle,
      theme,
      metrics,
      bindingMappers: opts?.bindingMappers,
    });

    const ov = routeOverrides[edge.id];
    let svgPath: string;
    let labelPoint: Point = { x: (s[0] + t[0]) * 0.5, y: (s[1] + t[1]) * 0.5 };
    if (ov?.mode === 'straight') {
      svgPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} L ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
    } else if (ov?.mode === 'orthogonal') {
      const pairSiblings = siblingsByPairKey.get(makePairKey(edge.source, edge.target)) ?? [edge];
      const slotIndex = Math.max(0, pairSiblings.findIndex(ed => ed.id === edge.id));
      const ortho = routeOrthogonalEdge(
        { x: s[0], y: s[1] },
        { x: t[0], y: t[1] },
        {
          slotIndex,
          slotCount: pairSiblings.length,
          orthoOffset: ov.orthoOffset ?? 0,
        }
      );
      svgPath = buildOrthogonalSvgPath(ortho.points, ov.cornerRadius ?? 6);
      labelPoint = ortho.labelPos;
    } else if (ov?.mode === 'manual-bends' && ov.bends && ov.bends.length > 0) {
      const pts = ov.bends.map(b => resolveBendWorldPoint({ x: s[0], y: s[1] }, { x: t[0], y: t[1] }, b).pt);
      const isSmooth = ov.bends[0]?.smooth ?? true;
      if (pts.length === 1 && isSmooth) {
        const c = pts[0]!;
        svgPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} Q ${c.x.toFixed(1)} ${c.y.toFixed(1)} ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
        labelPoint = { x: 0.25 * s[0] + 0.5 * c.x + 0.25 * t[0], y: 0.25 * s[1] + 0.5 * c.y + 0.25 * t[1] };
      } else {
        const segs = pts.map(p => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        svgPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} ${segs} L ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
        labelPoint = pts[Math.floor(pts.length * 0.5)] ?? labelPoint;
      }
    } else {
      const r = routedById.get(edge.id);
      if (r?.selfLoop) {
        const lp = r.selfLoop;
        svgPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} C ${lp.cp1.x.toFixed(1)} ${lp.cp1.y.toFixed(1)} ${lp.cp2.x.toFixed(1)} ${lp.cp2.y.toFixed(1)} ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
        labelPoint = { x: (lp.cp1.x + lp.cp2.x) * 0.5, y: (lp.cp1.y + lp.cp2.y) * 0.5 };
      } else if (r) {
        svgPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} Q ${r.controlPoint.x.toFixed(1)} ${r.controlPoint.y.toFixed(1)} ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
        labelPoint = {
          x: 0.25 * s[0] + 0.5 * r.controlPoint.x + 0.25 * t[0],
          y: 0.25 * s[1] + 0.5 * r.controlPoint.y + 0.25 * t[1],
        };
      } else {
        svgPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} L ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
      }
    }

    irEdges.push({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourcePoint: { x: s[0], y: s[1] },
      targetPoint: { x: t[0], y: t[1] },
      svgPath,
      labelPoint,
      visual,
      highlighted: isHi,
      dimmed: isDim,
      opacity: isDim ? 0.2 : 1,
      flow: lensState.edgeFlows.get(edge.id),
      zIndex: edge.zIndex ?? 0,
    });
  }

  // 若图中有未分配可见包围盒的折叠代表节点，兜底纳入默认尺寸
  if (!Number.isFinite(minX)) {
    const fallbackSize = resolveNodeTemplateSize(FALLBACK_NODE_TEMPLATE, metrics);
    for (const n of doc.graph.nodes) {
      if (!vis.visibleNodes.has(n.id)) continue;
      const p = positions[n.id] ?? [0, 0];
      expandBounds({
        x: p[0] - fallbackSize.width * 0.5,
        y: p[1] - fallbackSize.height * 0.5,
        width: fallbackSize.width,
        height: fallbackSize.height,
      });
    }
  }

  const worldBounds: Rect = Number.isFinite(minX)
    ? { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }
    : { x: 0, y: 0, width: 800, height: 600 };

  return {
    bounds: worldBounds,
    canvasBg,
    canvasBgRgba: parseCssColorToRgbaFloat(canvasBg),
    lodLevel: opts?.ignoreLod ? 3 : resolveSemanticLodLevel(zoom, opts?.lodThresholds),
    zones: irZones,
    groups: irGroups,
    edges: irEdges,
    nodes: irNodes,
    lensState,
  };
}
