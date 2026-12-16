import type {
  EdgeRecord,
  EdgeTemplateDefinition,
  NodeRecord,
  NodeTemplateDefinition,
  Rect,
  ResolvedElementStyle,
  ResolvedLensBadge,
  ResolvedTheme,
} from '@nova-cbb/topo-core';
import {
  DEFAULT_METRIC_VALUES,
  FALLBACK_NODE_TEMPLATE,
  passesLodRule,
  parseCssColorToRgbaFloat,
  resolveBadgeRadius,
  resolveBindingValue,
  resolveMetricSize,
  resolveSemanticLodLevel,
  resolveThemeTokenColor,
  type BindingMapperLookup,
  type EvaluatedEdgeVisual,
  type EvaluatedNodeVisual,
  type LodThresholdConfig,
} from './template-runtime';

function parseDashArray(raw: string | undefined): number[] {
  if (!raw) return [];
  return raw
    .split(/[\s,]+/)
    .map(s => Number.parseFloat(s))
    .filter(n => Number.isFinite(n) && n > 0);
}

/**
 * 声明式连线模板求值器（零 DOM）
 */
export function evaluateEdgeTemplate(params: {
  edge?: Pick<EdgeRecord, 'id' | 'type' | 'label' | 'directed' | 'attrs'>;
  template?: EdgeTemplateDefinition;
  style?: ResolvedElementStyle;
  theme: ResolvedTheme;
  metrics?: Readonly<Record<string, number>>;
  bindingMappers?: BindingMapperLookup;
}): EvaluatedEdgeVisual {
  const { edge, template, theme, bindingMappers } = params;
  const styleProps = params.style?.props ?? {};
  const metrics = params.metrics ?? DEFAULT_METRIC_VALUES;
  const record = edge
    ? { id: edge.id, type: edge.type, label: edge.label, attrs: edge.attrs as Record<string, unknown> }
    : { id: '', type: '', label: '', attrs: {} };

  const defaultColor = resolveThemeTokenColor(theme, 'color.edge.default', '#64748B');
  const color = String(
    styleProps.edgeColor ??
      resolveBindingValue(template?.line.color, record, theme, defaultColor, bindingMappers)
  );
  const width = Number(
    styleProps.edgeWidth ??
      resolveBindingValue(
        template?.line.width,
        record,
        theme,
        resolveMetricSize({ metric: 'edge.width.default' }, 1.2, metrics),
        bindingMappers
      )
  );
  const dashRaw =
    styleProps.edgeDash !== undefined
      ? String(styleProps.edgeDash)
      : template?.line.dash !== undefined
        ? String(resolveBindingValue(template.line.dash, record, theme, '', bindingMappers))
        : '';

  const arrowSource =
    (styleProps.arrowSource as EvaluatedEdgeVisual['arrowSource'] | undefined) ??
    template?.arrow?.source ??
    'none';
  const arrowTarget =
    (styleProps.arrowTarget as EvaluatedEdgeVisual['arrowTarget'] | undefined) ??
    (edge?.directed ? (template?.arrow?.target ?? 'triangle') : 'none');
  const arrowSize = resolveMetricSize(template?.arrow?.size, 6, metrics);
  const labelText = template?.label
    ? String(resolveBindingValue(template.label.text, record, theme, edge?.label ?? '', bindingMappers))
    : (edge?.label ?? '');

  return {
    width: Number.isFinite(width) && width > 0 ? width : 1.2,
    color,
    colorRgba: parseCssColorToRgbaFloat(color),
    dash: parseDashArray(dashRaw),
    arrowSource,
    arrowTarget,
    arrowSize,
    labelText,
  };
}

/**
 * 轻量级节点角标命中热区求值器（与 evaluateNodeTemplate 保持完全一致的坐标与尺寸计算）
 */
export function resolveNodeBadgeHitBoxes(params: {
  node: Pick<NodeRecord, 'id' | 'type' | 'label' | 'attrs'>;
  bounds: Rect;
  template?: NodeTemplateDefinition;
  style?: ResolvedElementStyle;
  theme: ResolvedTheme;
  zoom: number;
  lodThresholds?: Partial<LodThresholdConfig>;
  ignoreLod?: boolean;
  bindingMappers?: BindingMapperLookup;
  extraBadges?: readonly ResolvedLensBadge[];
}): Array<{ id: string; bounds: Rect }> {
  const tpl = params.template ?? FALLBACK_NODE_TEMPLATE;
  const hasBadges = tpl.primitives.some(p => p.kind === 'badge') || Boolean(params.extraBadges?.length);
  if (!hasBadges) return [];

  const rawAttrs = params.node.attrs as Record<string, unknown> | undefined;
  const isLodImmune = Boolean(
    params.ignoreLod || rawAttrs?.fixedLod === true || rawAttrs?.fixedSize === true
  );
  const zoom = isLodImmune ? Math.max(1, params.zoom) : params.zoom;
  const { bounds, theme } = params;
  const styleProps = params.style?.props ?? {};
  const screenSize = Math.max(bounds.width, bounds.height) * zoom;

  let lodMode: EvaluatedNodeVisual['lodMode'] = 'full';
  if (!isLodImmune) {
    if (params.lodThresholds !== undefined) {
      const semLod = resolveSemanticLodLevel(zoom, params.lodThresholds);
      lodMode = semLod === 0 ? 'dot' : semLod === 1 ? 'shape+icon' : semLod === 2 ? 'compact' : 'full';
    } else if (tpl.lodFallback && tpl.lodFallback.length > 0) {
      const sorted = [...tpl.lodFallback].sort((a, b) => a.maxScreenSize - b.maxScreenSize);
      for (const rule of sorted) {
        if (screenSize <= rule.maxScreenSize) {
          lodMode = rule.render;
          break;
        }
      }
    }
  }
  if (lodMode === 'dot' || lodMode === 'shape') return [];

  const record = {
    id: params.node.id,
    type: params.node.type,
    label: params.node.label,
    attrs: params.node.attrs as Record<string, unknown>,
  };

  const out: Array<{ id: string; bounds: Rect }> = [];
  for (const spec of tpl.primitives) {
    if (spec.kind !== 'badge') continue;
    if ((lodMode === 'shape+icon' || lodMode === 'compact') && !spec.lod?.essential) continue;

    const primOverride = (prop: string): unknown => styleProps[`primitive.${spec.id}.${prop}`];
    const rawSize = primOverride('size') ?? resolveBindingValue(spec.size, record, theme, 'md', params.bindingMappers);
    const badgeRadius = resolveBadgeRadius(rawSize);
    const bypassLod = (lodMode === 'shape+icon' || lodMode === 'compact') && Boolean(spec.lod?.essential);
    if (!bypassLod && !passesLodRule(spec.lod, badgeRadius * 2 * zoom, zoom)) continue;

    const visibleVal =
      spec.visible !== undefined ? resolveBindingValue(spec.visible, record, theme, true, params.bindingMappers) : true;
    if (!visibleVal) continue;
    const textVal = primOverride('text') ?? resolveBindingValue(spec.text, record, theme, '', params.bindingMappers);
    const textStr = textVal === undefined || textVal === null ? '' : String(textVal);
    const imageVal = primOverride('image') ?? resolveBindingValue(spec.image, record, theme, '', params.bindingMappers);
    const imageStr = typeof imageVal === 'string' ? imageVal.trim() : '';
    if (imageStr === '' && (textStr === '' || textStr === '0')) continue;

    const pad = 8;
    const ox = spec.offset?.x ?? 0;
    const oy = spec.offset?.y ?? 0;
    const cx = (spec.anchor.endsWith('right') ? bounds.x + bounds.width - pad : bounds.x + pad) + ox;
    const cy = (spec.anchor.startsWith('bottom') ? bounds.y + bounds.height - pad : bounds.y + pad) + oy;
    out.push({
      id: spec.id,
      bounds: {
        x: cx - badgeRadius,
        y: cy - badgeRadius,
        width: badgeRadius * 2,
        height: badgeRadius * 2,
      },
    });
  }
  if (params.extraBadges && params.extraBadges.length > 0) {
    const pad = 8;
    for (const lb of params.extraBadges) {
      const r = resolveBadgeRadius(lb.size);
      const cx = lb.anchor.endsWith('right') ? bounds.x + bounds.width - pad : bounds.x + pad;
      const cy = lb.anchor.startsWith('bottom') ? bounds.y + bounds.height - pad : bounds.y + pad;
      out.push({
        id: lb.id,
        bounds: { x: cx - r, y: cy - r, width: r * 2, height: r * 2 },
      });
    }
  }
  return out;
}
