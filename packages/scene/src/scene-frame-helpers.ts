import {
  resolveElementStyle,
  type ComposedLensState,
  type EdgeRecord,
  type ElementId,
  type EncodingRule,
  type FilterPredicateLookup,
  type FontSpec,
  type GroupRecord,
  type NodeRecord,
  type NodeTemplateDefinition,
  type Point,
  type Rect,
  type ResolvedTheme,
  type StyleScalar,
  type TopoDocument,
} from '@kaiyangjs/core';
import {
  DEFAULT_FONT_SPECS,
  evaluateNodeTemplate,
  parseCssColorToRgbaFloat,
  resolveThemeTokenColor,
  type BindingMapperLookup,
  type EvaluatedNodeVisual,
  type LodThresholdConfig,
  type ResolvedPrimitive,
} from './template-runtime';

export interface IrEdgeLabelItem {
  readonly text: string;
  readonly point: Point;
  readonly color?: string;
  readonly background?: string;
  readonly borderColor?: string;
  readonly fontSize?: number;
}

export function lookupFromMapOrFn<V>(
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

export function buildCollapsedGroupPrimitives(
  group: GroupRecord,
  bounds: Rect,
  memberCount: number,
  theme: ResolvedTheme,
  doc: TopoDocument,
  fonts: Readonly<Record<string, FontSpec>>
): ResolvedPrimitive[] {
  const surfaceCss = resolveThemeTokenColor(theme, 'color.node.surface', '#172134');
  const borderDefault = resolveThemeTokenColor(theme, 'color.group.border', '#38BDF8');
  const textPrimary = resolveThemeTokenColor(theme, 'color.text.primary', '#F1F5F9');
  const textSecondary = resolveThemeTokenColor(theme, 'color.text.secondary', '#94A3B8');
  const grpOv = doc.styles.overrides[group.id];
  const stroke =
    grpOv?.stroke && 'literal' in grpOv.stroke && typeof grpOv.stroke.literal === 'string'
      ? grpOv.stroke.literal
      : borderDefault;
  const titleFont = fonts['font.node.title'] ?? DEFAULT_FONT_SPECS['font.node.title']!;
  const captionFont = fonts['font.node.caption'] ?? DEFAULT_FONT_SPECS['font.node.caption']!;

  return [
    {
      kind: 'rect',
      id: 'group-stack-back',
      rect: { x: bounds.x + 4, y: bounds.y + 4, width: bounds.width, height: bounds.height },
      radius: 10,
      fill: surfaceCss,
      fillRgba: parseCssColorToRgbaFloat(surfaceCss),
      stroke,
      strokeRgba: parseCssColorToRgbaFloat(stroke),
      strokeWidth: 1,
    },
    {
      kind: 'rect',
      id: 'bg',
      rect: bounds,
      radius: 10,
      fill: surfaceCss,
      fillRgba: parseCssColorToRgbaFloat(surfaceCss),
      stroke,
      strokeRgba: parseCssColorToRgbaFloat(stroke),
      strokeWidth: 1.8,
    },
    {
      kind: 'text',
      id: 'title',
      rect: { x: bounds.x + 14, y: bounds.y + 14, width: bounds.width - 28, height: 18 },
      text: group.label ?? group.id,
      font: titleFont,
      color: textPrimary,
      colorRgba: parseCssColorToRgbaFloat(textPrimary),
      maxLines: 1,
      overflow: 'ellipsis',
      align: 'left',
    },
    {
      kind: 'text',
      id: 'subtitle',
      rect: { x: bounds.x + 14, y: bounds.y + 42, width: bounds.width - 28, height: 16 },
      text: `${memberCount} nodes (collapsed)`,
      font: captionFont,
      color: textSecondary,
      colorRgba: parseCssColorToRgbaFloat(textSecondary),
      maxLines: 1,
      overflow: 'ellipsis',
      align: 'left',
    },
  ];
}

export function resolveIrEdgeExtraLabels(
  edge: EdgeRecord,
  s: readonly [number, number],
  t: readonly [number, number],
  quadCtrl: Point | null
): IrEdgeLabelItem[] | undefined {
  const attrs = edge.attrs as Record<string, unknown> | undefined;
  const resolvedList: IrEdgeLabelItem[] = [];

  const evalPoint = (u: number, offsetY = 0): Point => {
    const base = quadCtrl
      ? {
          x: (1 - u) * (1 - u) * s[0] + 2 * (1 - u) * u * quadCtrl.x + u * u * t[0],
          y: (1 - u) * (1 - u) * s[1] + 2 * (1 - u) * u * quadCtrl.y + u * u * t[1],
        }
      : {
          x: s[0] + (t[0] - s[0]) * u,
          y: s[1] + (t[1] - s[1]) * u,
        };
    return offsetY ? { x: base.x, y: base.y + offsetY } : base;
  };

  const resolvePos = (rawPos: unknown, fallback: number): number =>
    rawPos === 'start'
      ? 0.16
      : rawPos === 'end'
        ? 0.84
        : rawPos === 'center'
          ? 0.5
          : typeof rawPos === 'number' && Number.isFinite(rawPos)
            ? Math.max(0.04, Math.min(0.96, rawPos))
            : fallback;

  const pushLabelObject = (entry: unknown, defaultPos: number, defaultOffsetY = 0): void => {
    if (typeof entry === 'string') {
      const txt = entry.trim();
      if (txt) resolvedList.push({ text: txt, point: evalPoint(defaultPos, defaultOffsetY) });
      return;
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
    const obj = entry as Record<string, unknown>;
    const txt = typeof obj.text === 'string' ? obj.text.trim() : '';
    if (!txt) return;
    const u = resolvePos(obj.position, defaultPos);
    const st =
      obj.style && typeof obj.style === 'object' && !Array.isArray(obj.style)
        ? (obj.style as Record<string, unknown>)
        : undefined;
    resolvedList.push({
      text: txt,
      point: evalPoint(u, defaultOffsetY),
      color: typeof st?.color === 'string' ? st.color : undefined,
      background: typeof st?.background === 'string' ? st.background : undefined,
      borderColor: typeof st?.borderColor === 'string' ? st.borderColor : undefined,
      fontSize: typeof st?.fontSize === 'number' ? st.fontSize : undefined,
    });
  };

  const rawLabels = attrs?.labels;
  if (Array.isArray(rawLabels)) {
    for (const entry of rawLabels) pushLabelObject(entry, 0.5);
  }
  pushLabelObject(attrs?.sourceLabel ?? attrs?.startLabel, 0.18);
  pushLabelObject(attrs?.secondaryLabel ?? attrs?.subLabel, 0.5, 14);
  pushLabelObject(attrs?.targetLabel ?? attrs?.endLabel, 0.82);

  return resolvedList.length > 0 ? resolvedList : undefined;
}

export function collectVisibleDescendantNodeIds(
  rootGid: ElementId,
  hiddenGroups: ReadonlySet<ElementId>,
  directNodesByGroup: ReadonlyMap<ElementId, readonly ElementId[]>,
  childGroupsByParent: ReadonlyMap<ElementId, readonly ElementId[]>
): ElementId[] {
  const out: ElementId[] = [];
  const q: ElementId[] = [rootGid];
  const seen = new Set<ElementId>();
  while (q.length > 0) {
    const cur = q.shift()!;
    if (seen.has(cur) || hiddenGroups.has(cur)) continue;
    seen.add(cur);
    for (const nid of directNodesByGroup.get(cur) ?? []) out.push(nid);
    for (const sub of childGroupsByParent.get(cur) ?? []) q.push(sub);
  }
  return out;
}
