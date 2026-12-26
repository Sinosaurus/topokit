import type { ElementId, TopoDocument } from '@kaiyangjs/core';
import {
  layoutNodeBadges,
  normalizeAttrBadges,
  parseCssColorToRgbaFloat,
  resolveThemeTokenColor,
  synthesizeSemanticBadges,
  toBadgeLayoutInputs,
  type PickableNode,
} from '@kaiyangjs/scene';
import { drawAggregatedCountBadge, drawBadgePrimitive, drawRoundRectPath, truncateText } from './canvas-primitives';
import { collectGroupDescendantNodes, withAlpha } from './geometry-helpers';
import {
  blendRgbaOverOpaque,
  punchCanvasOverlayRoundRect,
  type NodeRenderSharedContext,
} from './scene-node-primitives';

export function drawCollapsedGroupNodeCard(
  shared: NodeRenderSharedContext,
  pn: PickableNode,
  groupById: ReadonlyMap<ElementId, TopoDocument['groups'][number]>,
  dropTargetGroupId: ElementId | null
): void {
  const {
    ctx,
    opts,
    glCollectors,
    engine,
    doc,
    theme,
    i18n,
    selectedSet,
    hiSet,
    dimSet,
    hoverTarget,
    bgCss,
    bgRgba,
    surfaceCss,
    borderDefault,
    textPrim,
    textSec,
    accentCss,
  } = shared;

  const b = pn.bounds;
  const isSel = selectedSet.has(pn.id);
  const isHi = hiSet.has(pn.id);
  const isDim = !isSel && !isHi && dimSet.has(pn.id);
  const isCollapsedDropHover = opts.includeOverlays && dropTargetGroupId === pn.id;
  const alphaMul = isDim ? 0.2 : 1;

  const grp = groupById.get(pn.id);
  const grpOv = doc.styles.overrides[pn.id];
  const customFill =
    grpOv?.fill && 'literal' in grpOv.fill && typeof grpOv.fill.literal === 'string' ? grpOv.fill.literal : null;
  const customStroke =
    grpOv?.stroke && 'literal' in grpOv.stroke && typeof grpOv.stroke.literal === 'string'
      ? grpOv.stroke.literal
      : null;
  const aggCount = collectGroupDescendantNodes(engine, pn.id).length;
  const dropFill = resolveThemeTokenColor(theme, 'color.group.dropTarget.fill', 'rgba(14, 165, 233, 0.24)');
  const dropStroke = resolveThemeTokenColor(theme, 'color.group.dropTarget.stroke', '#0EA5E9');
  const fillCss = isCollapsedDropHover ? dropFill : (customFill ?? surfaceCss);
  const strokeCss = isCollapsedDropHover ? dropStroke : isSel ? accentCss : (customStroke ?? borderDefault);
  const strokeW = isCollapsedDropHover ? 3.2 : isSel ? 2.8 : 2;

  if (aggCount > 1 && !glCollectors) {
    ctx.save();
    ctx.globalAlpha = alphaMul * 0.42;
    ctx.fillStyle = customFill ?? surfaceCss;
    ctx.strokeStyle = customStroke ?? borderDefault;
    ctx.lineWidth = 1.2;
    drawRoundRectPath(ctx, { x: b.x + 5, y: b.y + 5, width: b.width, height: b.height }, 10);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = alphaMul * 0.68;
    drawRoundRectPath(ctx, { x: b.x + 2.5, y: b.y + 2.5, width: b.width, height: b.height }, 10);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if (glCollectors && !isCollapsedDropHover) {
    const rawGrpFill = parseCssColorToRgbaFloat(fillCss);
    const grpFill = isDim ? blendRgbaOverOpaque(withAlpha(rawGrpFill, alphaMul), bgRgba) : rawGrpFill;
    glCollectors.fgShapes.push({
      cx: b.x + b.width * 0.5,
      cy: b.y + b.height * 0.5,
      w: b.width,
      h: b.height,
      radius: 10,
      strokeWidth: strokeW,
      shapeKind: 0,
      fill: grpFill,
      stroke: withAlpha(parseCssColorToRgbaFloat(strokeCss), alphaMul),
    });
    if (opts.webglOverlayOnly && (shared.overlayDirtyRef === undefined || shared.overlayDirtyRef.value)) {
      punchCanvasOverlayRoundRect(ctx, b, 10, grpFill[3]);
    }
  } else {
    ctx.save();
    if (isDim) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = bgCss;
      drawRoundRectPath(ctx, b, 10);
      ctx.fill();
      ctx.globalAlpha = alphaMul;
    }
    if (isCollapsedDropHover) {
      ctx.shadowColor = dropFill;
      ctx.shadowBlur = 18;
    }
    ctx.fillStyle = fillCss;
    ctx.strokeStyle = strokeCss;
    ctx.lineWidth = strokeW;
    drawRoundRectPath(ctx, b, 10);
    ctx.fill();
    ctx.stroke();
    if (isCollapsedDropHover) {
      ctx.shadowBlur = 0;
      ctx.strokeStyle = dropStroke;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 4]);
      drawRoundRectPath(
        ctx,
        { x: b.x + 4, y: b.y + 4, width: Math.max(0, b.width - 8), height: Math.max(0, b.height - 8) },
        7
      );
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  ctx.save();
  if (isDim) ctx.globalAlpha = alphaMul;
  const fx = b.x + 12;
  const fy = b.y + 19;
  ctx.strokeStyle = strokeCss;
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(fx, fy + 2);
  ctx.lineTo(fx + 4.5, fy + 2);
  ctx.lineTo(fx + 6.2, fy + 4);
  ctx.lineTo(fx + 13, fy + 4);
  ctx.lineTo(fx + 13, fy + 12);
  ctx.lineTo(fx, fy + 12);
  ctx.closePath();
  ctx.stroke();

  const rightReserve = (pn.toggleRect ? 28 : 10) + (aggCount > 0 ? 38 : 0);
  ctx.fillStyle = textPrim;
  ctx.font = '600 12.5px system-ui, sans-serif';
  const grpTitle = truncateText(ctx, grp?.label ?? pn.id, Math.max(40, b.width - 36 - rightReserve), 'ellipsis');
  ctx.fillText(grpTitle, b.x + 31, b.y + 30);

  if (aggCount > 0) {
    drawAggregatedCountBadge(ctx, {
      rightX: pn.toggleRect ? pn.toggleRect.x - 6 : b.x + b.width - 10,
      topY: b.y + 10,
      count: aggCount,
      defaultFill: dropStroke,
      attrs: grp?.attrs as Record<string, unknown> | undefined,
      onImageLoaded: shared.onImageLoaded,
    });
  }

  if (pn.toggleRect) {
    const tr = pn.toggleRect;
    const isHoverToggle = opts.includeOverlays && hoverTarget?.kind === 'group-toggle' && hoverTarget?.id === pn.id;
    ctx.fillStyle = isHoverToggle ? 'rgba(56, 189, 248, 0.24)' : 'rgba(148, 163, 184, 0.12)';
    ctx.strokeStyle = isHoverToggle ? accentCss : strokeCss;
    ctx.lineWidth = isHoverToggle ? 1.5 : 1.1;
    drawRoundRectPath(ctx, tr, 4);
    ctx.fill();
    ctx.stroke();
    const tcx = tr.x + tr.width * 0.5;
    const tcy = tr.y + tr.height * 0.5;
    ctx.strokeStyle = isHoverToggle ? accentCss : textPrim;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(tcx - 4, tcy);
    ctx.lineTo(tcx + 4, tcy);
    ctx.moveTo(tcx, tcy - 4);
    ctx.lineTo(tcx, tcy + 4);
    ctx.stroke();
  }

  ctx.fillStyle = textSec;
  ctx.font = '10.5px system-ui, sans-serif';
  const hintStr = isCollapsedDropHover ? i18n.t('canvas.dropIntoGroupShort') : i18n.t('canvas.collapsedGroupHint');
  ctx.fillText(truncateText(ctx, hintStr, b.width - 24, 'ellipsis'), b.x + 12, b.y + 52);
  ctx.restore();

  const grpAttrs = grp?.attrs as Record<string, unknown> | undefined;
  const grpBadges = synthesizeSemanticBadges(grpAttrs, normalizeAttrBadges(grpAttrs?.badges));
  if (grpBadges.length > 0) {
    const laidOut = layoutNodeBadges(b, toBadgeLayoutInputs(grpBadges));
    ctx.save();
    if (isDim) ctx.globalAlpha = alphaMul;
    for (const badge of laidOut) {
      const isBadgeHover = Boolean(
        opts.includeOverlays &&
        hoverTarget?.kind === 'group' &&
        hoverTarget.id === pn.id &&
        hoverTarget.primitiveId === badge.id
      );
      drawBadgePrimitive(ctx, {
        cx: badge.cx,
        cy: badge.cy,
        width: badge.width,
        height: badge.height,
        radius: badge.radius,
        shape: badge.shape,
        fill: badge.fill,
        textColor: badge.textColor,
        text: badge.text,
        image: badge.image,
        imageFit: badge.imageFit,
        imageTint: badge.imageTint,
        icon: badge.icon,
        stroke: badge.stroke,
        strokeWidth: badge.strokeWidth,
        borderRadius: badge.borderRadius,
        fontSize: badge.fontSize,
        fontWeight: badge.fontWeight,
        fontFamily: badge.fontFamily,
        opacity: badge.opacity,
        engine,
        isHover: isBadgeHover,
        hoverRingColor: accentCss,
        onImageLoaded: shared.onImageLoaded,
      });
    }
    ctx.restore();
  }
}
