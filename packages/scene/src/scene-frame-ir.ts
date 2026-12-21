import {
  composeVisualLenses,
  computeZoneProjection,
  normalizeGroupForest,
  projectVisibleGraph,
  resolveElementStyle,
  resolveZoneOverlapsVpsc,
  StateBit,
  type ComposedLensState,
  type DomainPackDefinition,
  type EdgeRecord,
  type EdgeTemplateDefinition,
  type ElementId,
  type EncodingRule,
  type FilterPredicateLookup,
  type FontSpec,
  type GroupRecord,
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
  type ZoneInstance,
} from '@nova-cbb/topo-core';
import {
  resolveNodeOverlayIconGeometry,
  resolveNodeUnderlayGeometry,
  type ResolvedNodeOverlayIconGeometry,
  type ResolvedNodeUnderlayGeometry,
} from './node-decorations-ir';
import { buildOrthogonalSvgPath, routeOrthogonalEdge } from './orthogonal-edge';
import { resolveBendWorldPoint, routeParallelEdges } from './parallel-edge';
import {
  DEFAULT_FONT_SPECS,
  DEFAULT_METRIC_VALUES,
  evaluateEdgeTemplate,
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
import {
  buildCollapsedGroupPrimitives,
  collectVisibleDescendantNodeIds,
  evaluateSceneNodeVisual,
  lookupFromMapOrFn,
  resolveIrEdgeExtraLabels,
  type IrEdgeLabelItem,
} from './scene-frame-helpers';

export { evaluateSceneNodeVisual, type IrEdgeLabelItem };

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

/**
 * 零 DOM 场景帧中间表示（SceneFrameIR）编译器：
 * 将 TopoDocument + Zone/Group 投影（含 VPSC 防重叠、折叠分组代表卡、聚合连线）+ Theme Token + VisualLens 栈
 * 统一编译为纯数据图元流，供 Canvas2D、WebGL2 与零 DOM SVG/PNG 导出器共享。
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
  const positions: Record<ElementId, [number, number]> = {};
  for (const [nid, pt] of Object.entries(basePositions)) {
    if (pt) positions[nid] = [pt[0], pt[1]];
  }
  if (opts?.positionsOverride) {
    for (const [nid, pt] of Object.entries(opts.positionsOverride)) {
      if (pt) positions[nid] = [pt[0], pt[1]];
    }
  }
  const routeOverrides = view?.edgeRoutes ?? {};

  // 合并 DomainPack 静态模板、图标与默认编码规则
  const packNodeTpls = new Map<string, NodeTemplateDefinition>();
  const packEdgeTpls = new Map<string, EdgeTemplateDefinition>();
  const packIcons = new Map<string, PluginIconDefinition>();
  const packEncodings: EncodingRule[] = [];
  for (const pack of opts?.domainPacks ?? []) {
    for (const nt of pack.nodeTemplates ?? []) packNodeTpls.set(nt.type, nt);
    for (const et of pack.edgeTemplates ?? []) packEdgeTpls.set(et.type, et);
    for (const ic of pack.icons ?? []) packIcons.set(ic.name.toLowerCase(), ic);
    for (const enc of pack.encodings ?? []) packEncodings.push(enc);
  }

  const getNodeTpl = (type: string): NodeTemplateDefinition | undefined =>
    lookupFromMapOrFn(opts?.nodeTemplates, type) ?? packNodeTpls.get(type);
  const getEdgeTpl = (type: string): EdgeTemplateDefinition | undefined =>
    lookupFromMapOrFn(opts?.edgeTemplates, type) ?? packEdgeTpls.get(type);
  const getIcon = (name: string): PluginIconDefinition | undefined =>
    lookupFromMapOrFn(opts?.icons, name) ??
    lookupFromMapOrFn(opts?.icons, name.toLowerCase()) ??
    packIcons.get(name.toLowerCase());

  // 1. 分区投影与 VPSC 防重叠（与画布 computeEffectivePositionsForDoc 严格对齐）
  const zoneOpts = {
    zoneResolvers: opts?.zoneResolvers,
    filterFns: opts?.filterFns,
  };
  const activeDimId = doc.activeView.startsWith('zone:') ? doc.activeView.slice(5) : null;
  const activeDim = activeDimId ? doc.zoneDimensions.find(d => d.id === activeDimId) : undefined;
  const zoneProj = activeDim ? computeZoneProjection(doc, activeDim, zoneOpts) : null;

  const normGroups = normalizeGroupForest(doc.groups).groups;
  const groupById = new Map<ElementId, GroupRecord>(normGroups.map(g => [g.id, g]));
  const nodeById = new Map<ElementId, NodeRecord>(doc.graph.nodes.map(n => [n.id, n]));

  // 先做一轮可见性计算以确定哪些节点直接展开可见
  const initialVis = projectVisibleGraph(doc, collapsed, zoneOpts);

  const solvedZoneList: ZoneInstance[] = [];
  if (zoneProj && activeDim && zoneProj.zones.size > 0) {
    const pad = activeDim.padding ?? 32;
    const titleH = metrics['zone.title.height'] ?? 24;
    const origOrigins = new Map<string, { x: number; y: number }>();

    for (const z of zoneProj.zones.values()) {
      const savedEntry = view?.zoneFrames?.[z.key];
      const savedFrame = savedEntry?.frame;
      if (savedFrame && savedFrame.width > 0) {
        origOrigins.set(z.key, { x: savedFrame.x, y: savedFrame.y });
        solvedZoneList.push({
          ...z,
          locked: savedEntry?.locked ?? true,
          frame: { ...savedFrame },
        });
        continue;
      }
      let zx0 = Infinity;
      let zy0 = Infinity;
      let zx1 = -Infinity;
      let zy1 = -Infinity;
      for (const nid of z.nodeIds) {
        if (!initialVis.visibleNodes.has(nid)) continue;
        const nr = nodeById.get(nid);
        const p = positions[nid];
        if (!nr || !p) continue;
        const sz = resolveNodeTemplateSize(getNodeTpl(nr.type), metrics, nr.attrs as Record<string, unknown>);
        zx0 = Math.min(zx0, p[0] - sz.width * 0.5);
        zy0 = Math.min(zy0, p[1] - sz.height * 0.5);
        zx1 = Math.max(zx1, p[0] + sz.width * 0.5);
        zy1 = Math.max(zy1, p[1] + sz.height * 0.5);
      }
      if (!Number.isFinite(zx0)) continue;
      const fx = zx0 - pad;
      const fy = zy0 - pad - titleH;
      origOrigins.set(z.key, { x: fx, y: fy });
      solvedZoneList.push({
        ...z,
        locked: savedEntry?.locked ?? false,
        frame: {
          x: fx,
          y: fy,
          width: Math.max(activeDim.minZoneSize?.width ?? 180, zx1 - zx0 + pad * 2),
          height: Math.max(activeDim.minZoneSize?.height ?? 120, zy1 - zy0 + pad * 2 + titleH),
        },
      });
    }

    if (solvedZoneList.length > 1) {
      resolveZoneOverlapsVpsc(solvedZoneList, activeDim.gap ?? 40);
      for (const z of solvedZoneList) {
        const orig = origOrigins.get(z.key);
        if (!orig) continue;
        const dx = z.frame.x - orig.x;
        const dy = z.frame.y - orig.y;
        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
          for (const nid of z.nodeIds) {
            const cur = positions[nid];
            if (cur) positions[nid] = [cur[0] + dx, cur[1] + dy];
          }
        }
      }
    }
  }

  // 基于 VPSC 推开后的有效节点坐标重新计算跨分区 GroupFragments
  const effectiveDoc: TopoDocument =
    view && Object.keys(positions).length > 0
      ? {
          ...doc,
          views: {
            ...doc.views,
            [doc.activeView]: {
              ...view,
              positions,
            },
          },
        }
      : doc;
  const vis = projectVisibleGraph(effectiveDoc, collapsed, zoneOpts);

  // 2. 呈现镜头栈合成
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

  // 3. 节点与折叠分组代表卡求值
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

    const rawAttrs = node.attrs as Record<string, unknown> | undefined;
    const alphaMul = isDim ? 0.22 : 1;
    const underlay = rawAttrs?.underlay
      ? resolveNodeUnderlayGeometry(bounds, rawAttrs.underlay, theme, alphaMul, getIcon)
      : null;
    if (underlay) expandBounds(underlay.outerRect);
    const overlayIcon = rawAttrs?.overlayIcon
      ? resolveNodeOverlayIconGeometry(bounds, rawAttrs.overlayIcon, theme, alphaMul)
      : null;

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
      underlay,
      overlayIcon,
      highlighted: isHi,
      dimmed: isDim,
      opacity: alphaMul,
      zIndex: node.zIndex ?? 0,
    });
  }

  // 3b. 折叠根分组代表卡（确保折叠分组在 SceneFrameIR 与矢量 SVG 导出中完整可见）
  if (collapsed.size > 0) {
    const childGroupsByParent = new Map<ElementId, ElementId[]>();
    for (const g of normGroups) {
      if (g.parentId !== null) {
        let arr = childGroupsByParent.get(g.parentId);
        if (!arr) {
          arr = [];
          childGroupsByParent.set(g.parentId, arr);
        }
        arr.push(g.id);
      }
    }
    const directNodesByGroup = new Map<ElementId, ElementId[]>();
    for (const n of doc.graph.nodes) {
      if (vis.hiddenNodes.has(n.id) || !n.groupId) continue;
      let arr = directNodesByGroup.get(n.groupId);
      if (!arr) {
        arr = [];
        directNodesByGroup.set(n.groupId, arr);
      }
      arr.push(n.id);
    }

    for (const gid of collapsed) {
      if (vis.hiddenGroups.has(gid)) continue;
      const grp = groupById.get(gid);
      if (!grp) continue;
      let hasCollapsedAncestor = false;
      let p = grp.parentId;
      const seenAnc = new Set<ElementId>();
      while (p !== null && !seenAnc.has(p)) {
        seenAnc.add(p);
        if (collapsed.has(p)) {
          hasCollapsedAncestor = true;
          break;
        }
        p = groupById.get(p)?.parentId ?? null;
      }
      if (hasCollapsedAncestor) continue;

      const descIds = collectVisibleDescendantNodeIds(
        gid,
        vis.hiddenGroups,
        directNodesByGroup,
        childGroupsByParent
      );
      let cx: number;
      let cy: number;
      if (descIds.length > 0) {
        let sx = 0;
        let sy = 0;
        for (const nid of descIds) {
          const pt = positions[nid] ?? [0, 0];
          sx += pt[0];
          sy += pt[1];
        }
        cx = sx / descIds.length;
        cy = sy / descIds.length;
      } else {
        const gf = view?.groupFrames?.[gid];
        const fx = gf?.offset?.x ?? 120;
        const fy = gf?.offset?.y ?? 120;
        const fw = Math.max(140, gf?.manualSize?.width ?? 220);
        const fh = Math.max(80, gf?.manualSize?.height ?? 120);
        cx = fx + fw * 0.5;
        cy = fy + fh * 0.5;
      }

      const center: [number, number] = [cx, cy];
      positions[gid] = center;
      const bounds: Rect = { x: cx - 96, y: cy - 38, width: 192, height: 76 };
      nodeBoundsById.set(gid, bounds);
      expandBounds(bounds);

      const isSel = opts?.selectedIds?.has(gid) ?? false;
      const isHi = hiSet.has(gid);
      const isDim = !isSel && !isHi && dimSet.has(gid);

      irNodes.push({
        id: gid,
        type: 'collapsed-group',
        center,
        bounds,
        shape: 'round-rect',
        lodMode: 'full',
        primitives: buildCollapsedGroupPrimitives(grp, bounds, descIds.length, theme, doc, fonts),
        badgeHitBoxes: [],
        isCollapsedGroup: true,
        memberCount: descIds.length,
        highlighted: isHi,
        dimmed: isDim,
        opacity: isDim ? 0.22 : 1,
        zIndex: grp.zIndex ?? 0,
      });
    }

    irNodes.sort((a, b) => a.zIndex - b.zIndex);
  }

  // 4. 分区框输出
  const irZones: IrZoneItem[] = [];
  if (solvedZoneList.length > 0) {
    const zoneFont = fonts['font.zone.title'] ?? DEFAULT_FONT_SPECS['font.zone.title']!;
    for (const z of solvedZoneList) {
      expandBounds(z.frame);
      irZones.push({
        id: z.id,
        key: z.key,
        label: z.label,
        nodeCount: z.nodeIds.size,
        frame: z.frame,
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

  // 6. 连线与折叠分组聚合连线求值
  const edgeById = new Map<ElementId, EdgeRecord>(doc.graph.edges.map(e => [e.id, e]));
  const activeRepIds = new Set<ElementId>(nodeBoundsById.keys());
  const virtualEdges: Array<{
    record: EdgeRecord;
    isAggregated: boolean;
    aggregatedCount: number;
  }> = [];

  for (const ve of vis.visibleEdges) {
    if (!activeRepIds.has(ve.source) || !activeRepIds.has(ve.target)) continue;
    if (zoneProj?.hiddenNodes.has(ve.source) || zoneProj?.hiddenNodes.has(ve.target)) continue;
    const raw = edgeById.get(ve.id);
    if (raw) {
      virtualEdges.push({ record: raw, isAggregated: false, aggregatedCount: 1 });
    } else {
      virtualEdges.push({
        record: {
          id: ve.id,
          type: ve.type,
          source: ve.source,
          target: ve.target,
          label: ve.aggregatedCount > 1 ? `×${ve.aggregatedCount}` : '',
          directed: false,
          attrs: { aggregatedCount: ve.aggregatedCount },
        },
        isAggregated: true,
        aggregatedCount: ve.aggregatedCount,
      });
    }
  }

  virtualEdges.sort((a, b) => (a.record.zIndex ?? 0) - (b.record.zIndex ?? 0));
  const routingEdgeList = virtualEdges.map(v => v.record);

  const posForRouting: Record<string, [number, number]> = {};
  for (const [nid, pt] of Object.entries(positions)) {
    if (pt) posForRouting[nid] = [pt[0], pt[1]];
  }
  const parallelRouted = routeParallelEdges(routingEdgeList, posForRouting, routeOverrides, {
    parallelGap: metrics['edge.parallel.gap'] ?? 24,
    maxParallelEdges: view?.settings.maxParallelEdges ?? 8,
  });
  const routedById = new Map(parallelRouted.map(r => [r.edgeId, r]));

  const siblingsByPairKey = new Map<string, EdgeRecord[]>();
  const makePairKey = (u: ElementId, v: ElementId): string => (u <= v ? `${u}|${v}` : `${v}|${u}`);
  for (const { record: e } of virtualEdges) {
    const pk = makePairKey(e.source, e.target);
    let bucket = siblingsByPairKey.get(pk);
    if (!bucket) {
      bucket = [];
      siblingsByPairKey.set(pk, bucket);
    }
    bucket.push(e);
  }

  const irEdges: IrEdgeItem[] = [];
  for (const { record: edge, isAggregated, aggregatedCount } of virtualEdges) {
    const s = positions[edge.source];
    const t = positions[edge.target];
    if (!s || !t) continue;

    const isSel = opts?.selectedIds?.has(edge.id) ?? false;
    const isHi = hiSet.has(edge.id);
    const isDim = !isSel && !isHi && dimSet.has(edge.id);

    const baseEdgeStyle = resolveElementStyle({
      elementId: edge.id,
      kind: 'edge',
      templateDefaults: isAggregated
        ? {
            edgeWidth: { literal: Math.min(4.2, 1.6 + Math.log2(Math.max(1, aggregatedCount)) * 0.75) },
            edgeDash: { literal: '6,4' },
          }
        : {},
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
    let quadCtrl: Point | null = null;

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
        quadCtrl = c;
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
        quadCtrl = r.controlPoint;
        svgPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} Q ${r.controlPoint.x.toFixed(1)} ${r.controlPoint.y.toFixed(1)} ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
        labelPoint = {
          x: 0.25 * s[0] + 0.5 * r.controlPoint.x + 0.25 * t[0],
          y: 0.25 * s[1] + 0.5 * r.controlPoint.y + 0.25 * t[1],
        };
      } else {
        svgPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} L ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
      }
    }

    const extraLabels = resolveIrEdgeExtraLabels(edge, s, t, quadCtrl);

    irEdges.push({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourcePoint: { x: s[0], y: s[1] },
      targetPoint: { x: t[0], y: t[1] },
      svgPath,
      labelPoint,
      extraLabels,
      visual,
      isAggregated,
      aggregatedCount,
      highlighted: isHi,
      dimmed: isDim,
      opacity: isDim ? 0.2 : 1,
      flow: lensState.edgeFlows.get(edge.id),
      zIndex: edge.zIndex ?? 0,
    });
  }

  for (const extraRect of opts?.extraWorldBounds ?? []) {
    expandBounds(extraRect);
  }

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
