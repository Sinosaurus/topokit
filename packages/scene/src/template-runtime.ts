import type {
  AttrValue,
  FontSpec,
  NodeRecord,
  NodeTemplateDefinition,
  ResolvedElementStyle,
  ResolvedLensBadge,
  ResolvedTheme,
} from '@kaiyangjs/core';
import { layoutNodeBadges, normalizeAttrBadges, type BadgeLayoutInput } from './badge-layout';
import { synthesizeSemanticBadges } from './status-badges';
import {
  DEFAULT_FONT_SPECS,
  DEFAULT_METRIC_VALUES,
  extractNodeSizeOverride,
  FALLBACK_NODE_TEMPLATE,
  MIN_NODE_HEIGHT,
  MIN_NODE_WIDTH,
  parseCssColorToRgbaFloat,
  passesLodRule,
  resolveBadgeRadius,
  resolveBindingValue,
  resolveMetricSize,
  resolveSemanticLodLevel,
  resolveTemplateBox,
  resolveThemeTokenColor,
  type BindingMapperLookup,
  type EvaluatedNodeVisual,
  type LodThresholdConfig,
  type ResolvedPrimitive,
} from './template-primitives';

export * from './template-primitives';

/**
 * 声明式节点模板求值器（阶段 1 §6.4 / §10.6，纯计算零 DOM）
 * 统一服务于 WebGL2 实例化渲染、Canvas2D 渲染与全图分块高清 PNG 导出。
 */
export function evaluateNodeTemplate(params: {
  node: Pick<NodeRecord, 'id' | 'type' | 'label' | 'attrs'>;
  center: readonly [number, number];
  template?: NodeTemplateDefinition;
  style?: ResolvedElementStyle;
  theme: ResolvedTheme;
  zoom: number;
  metrics?: Readonly<Record<string, number>>;
  fonts?: Readonly<Record<string, FontSpec>>;
  sizeOverride?: { width?: number; height?: number };
  lodThresholds?: Partial<LodThresholdConfig>;
  /** 免疫 LOD 降级（强制保持 full 完整细节渲染） */
  ignoreLod?: boolean;
  /** 同构纯函数绑定映射查找表（可选） */
  bindingMappers?: BindingMapperLookup;
  /** 呈现镜头（VisualLens）附加角标（可选） */
  extraBadges?: readonly ResolvedLensBadge[];
}): EvaluatedNodeVisual {
  const { node, center, theme, bindingMappers } = params;
  const rawAttrs = node.attrs as Record<string, unknown> | undefined;
  const isLodImmune = Boolean(params.ignoreLod || rawAttrs?.fixedLod === true || rawAttrs?.fixedSize === true);
  const zoom = isLodImmune ? Math.max(1, params.zoom) : params.zoom;
  const tpl = params.template ?? FALLBACK_NODE_TEMPLATE;
  const metrics = params.metrics ?? DEFAULT_METRIC_VALUES;
  const fonts = params.fonts ?? DEFAULT_FONT_SPECS;
  const styleProps = params.style?.props ?? {};

  const attrSize = extractNodeSizeOverride(node.attrs as Record<string, unknown>);
  const baseWidth = resolveMetricSize(tpl.size.width, 164, metrics);
  const baseHeight = resolveMetricSize(tpl.size.height, 64, metrics);
  const minW = Math.min(MIN_NODE_WIDTH, baseWidth);
  const minH = Math.min(MIN_NODE_HEIGHT, baseHeight);
  const width =
    params.sizeOverride?.width !== undefined && Number.isFinite(params.sizeOverride.width)
      ? Math.max(minW, params.sizeOverride.width)
      : (attrSize?.width ?? baseWidth);
  const height =
    params.sizeOverride?.height !== undefined && Number.isFinite(params.sizeOverride.height)
      ? Math.max(minH, params.sizeOverride.height)
      : (attrSize?.height ?? baseHeight);
  const originX = center[0] - width * 0.5;
  const originY = center[1] - height * 0.5;
  const screenSize = Math.max(width, height) * zoom;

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

  const record = {
    id: node.id,
    type: node.type,
    label: node.label,
    attrs: node.attrs as Record<string, unknown>,
  };

  if (lodMode === 'dot') {
    let dotFill =
      typeof styleProps.stroke === 'string'
        ? styleProps.stroke
        : resolveThemeTokenColor(theme, 'color.node.border', '#38BDF8');
    // 若模板中声明了 essential 徽章且当前有值，在 dot 档位以高亮色保留关键状态
    for (const p of tpl.primitives) {
      if (p.kind === 'badge' && p.lod?.essential) {
        const badgeText = String(resolveBindingValue(p.text, record, theme, '', bindingMappers));
        const badgeImg = String(resolveBindingValue(p.image, record, theme, '', bindingMappers)).trim();
        const numVal = Number(badgeText);
        if (badgeImg !== '' || (badgeText !== '' && (!Number.isFinite(numVal) || numVal > 0))) {
          dotFill = String(resolveBindingValue(p.fill, record, theme, '#EF4444', bindingMappers));
          break;
        }
      }
    }
    const dotRadius =
      params.lodThresholds !== undefined
        ? Math.max(6, Math.min(width, height) * 0.28)
        : Math.max(4, Math.min(width, height) * 0.2);
    return {
      width,
      height,
      shape: tpl.shape,
      lodMode,
      primitives: [
        {
          kind: 'dot',
          id: 'lod-dot',
          cx: center[0],
          cy: center[1],
          radius: dotRadius,
          fill: dotFill,
          fillRgba: parseCssColorToRgbaFloat(dotFill),
        },
      ],
    };
  }

  const primitives: ResolvedPrimitive[] = [];
  const badgeInputs: BadgeLayoutInput[] = [];
  let primaryRectHandled = false;
  let primaryTextHandled = false;

  for (const spec of tpl.primitives) {
    if (lodMode === 'shape' && spec.kind !== 'rect') continue;
    if (
      lodMode === 'shape+icon' &&
      spec.kind !== 'rect' &&
      spec.kind !== 'icon' &&
      !((spec.kind === 'badge' || spec.kind === 'custom') && spec.lod?.essential)
    ) {
      continue;
    }
    if (lodMode === 'compact') {
      if (spec.kind === 'bar') continue;
      if ((spec.kind === 'badge' || spec.kind === 'custom') && !spec.lod?.essential) continue;
      if (spec.kind === 'text') {
        const isPrimaryText = spec.id === 'title' || !primaryTextHandled;
        if (!isPrimaryText) continue;
      }
    }

    const primOverride = (prop: string): unknown => styleProps[`primitive.${spec.id}.${prop}`];

    if (spec.kind === 'rect') {
      const rect = resolveTemplateBox(spec.box, originX, originY, width, height);
      if (!passesLodRule(spec.lod, rect.height * zoom, zoom)) continue;

      const isPrimary = !primaryRectHandled || spec.id === 'bg';
      if (isPrimary) primaryRectHandled = true;

      const rawFill =
        primOverride('fill') ??
        (isPrimary && styleProps.fill !== undefined ? styleProps.fill : undefined) ??
        resolveBindingValue(spec.fill, record, theme, '', bindingMappers);
      const rawStroke =
        primOverride('stroke') ??
        (isPrimary && styleProps.stroke !== undefined ? styleProps.stroke : undefined) ??
        resolveBindingValue(spec.stroke, record, theme, '', bindingMappers);
      const rawStrokeW =
        primOverride('strokeWidth') ??
        (isPrimary && styleProps.strokeWidth !== undefined ? styleProps.strokeWidth : undefined) ??
        resolveBindingValue(spec.strokeWidth, record, theme, 1.5, bindingMappers);
      const rawRadius = primOverride('radius') ?? resolveBindingValue(spec.radius, record, theme, 0, bindingMappers);

      const fillStr = rawFill ? String(rawFill) : null;
      const strokeStr = rawStroke ? String(rawStroke) : null;

      primitives.push({
        kind: 'rect',
        id: spec.id,
        rect,
        radius: Number(rawRadius) || 0,
        fill: fillStr,
        fillRgba: fillStr ? parseCssColorToRgbaFloat(fillStr) : null,
        stroke: strokeStr,
        strokeRgba: strokeStr ? parseCssColorToRgbaFloat(strokeStr) : null,
        strokeWidth: Number(rawStrokeW) || 0,
      });
    } else if (spec.kind === 'icon') {
      let rect = resolveTemplateBox(spec.box, originX, originY, width, height);
      const bypassLod = lodMode === 'shape+icon' || lodMode === 'compact';
      if (lodMode === 'shape+icon') {
        const iconSize = Math.max(18, Math.min(width, height) * 0.56);
        rect = {
          x: center[0] - iconSize * 0.5,
          y: center[1] - iconSize * 0.5,
          width: iconSize,
          height: iconSize,
        };
      }
      if (!bypassLod && !passesLodRule(spec.lod, Math.min(rect.width, rect.height) * zoom, zoom)) continue;
      const iconName = String(
        primOverride('icon') ?? resolveBindingValue(spec.icon, record, theme, 'generic-box', bindingMappers)
      );
      const attrIconTint =
        typeof rawAttrs?.iconColor === 'string' && rawAttrs.iconColor.trim()
          ? rawAttrs.iconColor.trim()
          : typeof rawAttrs?.iconTint === 'string' && rawAttrs.iconTint.trim()
            ? rawAttrs.iconTint.trim()
            : undefined;
      const tint = String(
        primOverride('tint') ??
          styleProps.iconTint ??
          attrIconTint ??
          resolveBindingValue(
            spec.tint,
            record,
            theme,
            resolveThemeTokenColor(theme, 'color.node.icon', '#38BDF8'),
            bindingMappers
          )
      );
      primitives.push({
        kind: 'icon',
        id: spec.id,
        rect,
        icon: iconName,
        tint,
        tintRgba: parseCssColorToRgbaFloat(tint),
      });
    } else if (spec.kind === 'text') {
      const rect = resolveTemplateBox(spec.box, originX, originY, width, height);
      const baseFont = fonts[spec.font.token] ?? DEFAULT_FONT_SPECS['font.node.title']!;
      const rawFontSize = Number(primOverride('fontSize') ?? (spec.id === 'title' ? styleProps.fontSize : undefined));
      const rawFontWeight = Number(
        primOverride('fontWeight') ?? (spec.id === 'title' ? styleProps.fontWeight : undefined)
      );
      const font: FontSpec =
        (Number.isFinite(rawFontSize) && rawFontSize > 0) || (Number.isFinite(rawFontWeight) && rawFontWeight > 0)
          ? {
              ...baseFont,
              size:
                Number.isFinite(rawFontSize) && rawFontSize > 0
                  ? Math.max(8, Math.min(36, rawFontSize))
                  : baseFont.size,
              weight:
                Number.isFinite(rawFontWeight) && rawFontWeight > 0
                  ? Math.max(100, Math.min(900, rawFontWeight))
                  : baseFont.weight,
            }
          : baseFont;
      const bypassLod = lodMode === 'compact' && (spec.id === 'title' || !primaryTextHandled);
      if (!bypassLod && !passesLodRule(spec.lod, font.size * zoom, zoom)) continue;
      const text = String(
        primOverride('text') ?? resolveBindingValue(spec.text, record, theme, '', bindingMappers) ?? ''
      );
      if (!text) continue;
      primaryTextHandled = true;
      const color = String(
        primOverride('color') ??
          (spec.id === 'title' && styleProps.textColor !== undefined ? styleProps.textColor : undefined) ??
          resolveBindingValue(
            spec.color,
            record,
            theme,
            resolveThemeTokenColor(theme, 'color.text.primary', '#F1F5F9'),
            bindingMappers
          )
      );
      const rawAlign = String(
        primOverride('align') ?? (spec.id === 'title' ? styleProps.textAlign : undefined) ?? spec.align ?? 'left'
      );
      const align: 'left' | 'center' | 'right' = rawAlign === 'center' || rawAlign === 'right' ? rawAlign : 'left';
      primitives.push({
        kind: 'text',
        id: spec.id,
        rect,
        text,
        font,
        color,
        colorRgba: parseCssColorToRgbaFloat(color),
        maxLines: spec.maxLines ?? 1,
        overflow: spec.overflow ?? 'ellipsis',
        align,
      });
    } else if (spec.kind === 'bar') {
      const rect = resolveTemplateBox(spec.box, originX, originY, width, height);
      if (!passesLodRule(spec.lod, rect.height * zoom, zoom)) continue;
      const rawVal = Number(primOverride('value') ?? resolveBindingValue(spec.value, record, theme, 0, bindingMappers));
      if (!Number.isFinite(rawVal)) continue;
      const maxVal = spec.max ?? 100;
      const ratio = maxVal > 0 ? Math.max(0, Math.min(1, rawVal / maxVal)) : 0;
      let fillStr = String(
        primOverride('fill') ??
          resolveBindingValue(
            spec.fill,
            record,
            theme,
            resolveThemeTokenColor(theme, 'color.bar.normal', '#34D399'),
            bindingMappers
          )
      );
      const warnRatio = spec.thresholds?.warning ?? 0.6;
      const critRatio = spec.thresholds?.critical ?? 0.8;
      if (primOverride('fill') === undefined && ratio > critRatio) {
        fillStr = String(
          resolveBindingValue(
            spec.thresholds?.criticalFill,
            record,
            theme,
            resolveThemeTokenColor(theme, 'color.bar.critical', '#F87171'),
            bindingMappers
          )
        );
      } else if (primOverride('fill') === undefined && ratio > warnRatio) {
        fillStr = String(
          resolveBindingValue(
            spec.thresholds?.warningFill,
            record,
            theme,
            resolveThemeTokenColor(theme, 'color.bar.warning', '#FBBF24'),
            bindingMappers
          )
        );
      }
      const trackStr = String(
        primOverride('track') ??
          resolveBindingValue(
            spec.track,
            record,
            theme,
            resolveThemeTokenColor(theme, 'color.bar.track', 'rgba(148,163,184,0.22)'),
            bindingMappers
          )
      );
      primitives.push({
        kind: 'bar',
        id: spec.id,
        rect,
        ratio,
        value: rawVal,
        max: maxVal,
        fill: fillStr,
        fillRgba: parseCssColorToRgbaFloat(fillStr),
        track: trackStr,
        trackRgba: parseCssColorToRgbaFloat(trackStr),
      });
    } else if (spec.kind === 'badge') {
      const rawSize = primOverride('size') ?? resolveBindingValue(spec.size, record, theme, 'md', bindingMappers);
      const badgeRadius = resolveBadgeRadius(rawSize);
      const bypassLod = (lodMode === 'shape+icon' || lodMode === 'compact') && Boolean(spec.lod?.essential);
      if (!bypassLod && !passesLodRule(spec.lod, badgeRadius * 2 * zoom, zoom)) continue;
      const visibleVal =
        spec.visible !== undefined ? resolveBindingValue(spec.visible, record, theme, true, bindingMappers) : true;
      if (!visibleVal) continue;
      const textVal = primOverride('text') ?? resolveBindingValue(spec.text, record, theme, '', bindingMappers);
      const textStr = textVal === undefined || textVal === null ? '' : String(textVal);
      const imageVal = primOverride('image') ?? resolveBindingValue(spec.image, record, theme, '', bindingMappers);
      const imageStr = typeof imageVal === 'string' ? imageVal.trim() : '';
      const rawImageFit =
        primOverride('imageFit') ?? resolveBindingValue(spec.imageFit, record, theme, 'cover', bindingMappers);
      const imageFit = rawImageFit === 'contain' || rawImageFit === 'cover' ? rawImageFit : undefined;
      const rawImageTint =
        primOverride('imageTint') ?? resolveBindingValue(spec.imageTint, record, theme, '', bindingMappers);
      const imageTint = typeof rawImageTint === 'string' && rawImageTint.trim() ? rawImageTint.trim() : undefined;
      if (imageStr === '' && (textStr === '' || textStr === '0')) continue;

      const fillStr = String(
        primOverride('fill') ??
          resolveBindingValue(
            spec.fill,
            record,
            theme,
            resolveThemeTokenColor(theme, 'color.level.critical', '#EF4444'),
            bindingMappers
          )
      );
      const textColorStr = String(
        primOverride('textColor') ?? resolveBindingValue(spec.textColor, record, theme, '#FFFFFF', bindingMappers)
      );

      badgeInputs.push({
        id: spec.id,
        anchor: spec.anchor,
        placement: spec.placement,
        direction: spec.direction,
        gap: spec.gap,
        shape: spec.shape,
        radius: badgeRadius,
        text: textStr,
        image: imageStr || undefined,
        imageFit,
        imageTint,
        fill: fillStr,
        fillRgba: parseCssColorToRgbaFloat(fillStr),
        textColor: textColorStr,
        offset: spec.offset,
      });
    } else if (spec.kind === 'custom') {
      const rect = resolveTemplateBox(spec.box, originX, originY, width, height);
      const bypassLod = (lodMode === 'shape+icon' || lodMode === 'compact') && Boolean(spec.lod?.essential);
      if (!bypassLod && !passesLodRule(spec.lod, rect.height * zoom, zoom)) continue;
      const resolvedProps: Record<string, AttrValue> = {};
      for (const [k, propBinding] of Object.entries(spec.props ?? {})) {
        const ov = primOverride(k);
        if (ov !== undefined) {
          resolvedProps[k] = ov as AttrValue;
        } else {
          resolvedProps[k] = resolveBindingValue(propBinding, record, theme, null as AttrValue, bindingMappers);
        }
      }
      primitives.push({
        kind: 'custom',
        id: spec.id,
        primitive: spec.primitive,
        rect,
        props: resolvedProps,
      });
    }
  }

  if (lodMode !== 'shape') {
    const attrBadges = synthesizeSemanticBadges(node.attrs, normalizeAttrBadges(rawAttrs?.badges));
    for (const ab of attrBadges) {
      const r = resolveBadgeRadius(ab.size);
      const fillStr = ab.fill ?? resolveThemeTokenColor(theme, 'color.level.critical', '#EF4444');
      badgeInputs.push({
        id: ab.id ?? 'attr-badge',
        anchor: ab.anchor ?? 'top-right',
        placement: ab.placement,
        direction: ab.direction,
        gap: ab.gap,
        margin: ab.margin,
        shape: ab.shape,
        radius: r,
        text: ab.text ?? '',
        image: ab.image,
        imageFit: ab.imageFit,
        imageTint: ab.imageTint,
        icon: ab.icon,
        fill: fillStr,
        fillRgba: parseCssColorToRgbaFloat(fillStr),
        textColor: ab.textColor ?? '#FFFFFF',
        stroke: ab.stroke,
        strokeWidth: ab.strokeWidth,
        borderRadius: ab.borderRadius,
        fontSize: ab.fontSize,
        fontWeight: ab.fontWeight,
        fontFamily: ab.fontFamily,
        paddingX: ab.paddingX,
        paddingY: ab.paddingY,
        opacity: ab.opacity,
        offset: ab.offset,
      });
    }
  }

  if (params.extraBadges && params.extraBadges.length > 0 && lodMode !== 'shape') {
    for (const lb of params.extraBadges) {
      const r = resolveBadgeRadius(lb.size);
      badgeInputs.push({
        id: lb.id,
        anchor: lb.anchor,
        placement: lb.placement,
        direction: lb.direction,
        gap: lb.gap,
        shape: lb.shape,
        radius: r,
        text: lb.text ?? '',
        image: lb.image,
        imageFit: lb.imageFit,
        imageTint: lb.imageTint,
        fill: lb.fill,
        fillRgba: parseCssColorToRgbaFloat(lb.fill),
        textColor: lb.textColor,
      });
    }
  }

  if (badgeInputs.length > 0) {
    const placedBadges = layoutNodeBadges({ x: originX, y: originY, width, height }, badgeInputs);
    for (const pb of placedBadges) {
      primitives.push({
        kind: 'badge',
        id: pb.id,
        cx: pb.cx,
        cy: pb.cy,
        radius: pb.radius,
        width: pb.width,
        height: pb.height,
        shape: pb.shape,
        text: pb.text,
        image: pb.image,
        imageFit: pb.imageFit,
        imageTint: pb.imageTint,
        icon: pb.icon,
        fill: pb.fill,
        fillRgba: pb.fillRgba,
        textColor: pb.textColor,
        stroke: pb.stroke,
        strokeWidth: pb.strokeWidth,
        borderRadius: pb.borderRadius,
        fontSize: pb.fontSize,
        fontWeight: pb.fontWeight,
        fontFamily: pb.fontFamily,
        paddingX: pb.paddingX,
        paddingY: pb.paddingY,
        opacity: pb.opacity,
      });
    }
  }

  return {
    width,
    height,
    shape: tpl.shape,
    lodMode,
    primitives,
  };
}

export { evaluateEdgeTemplate, resolveNodeBadgeHitBoxes } from './template-edge-and-badges';
