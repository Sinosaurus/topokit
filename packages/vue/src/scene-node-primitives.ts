import {
  StateBit,
  type ComposedLensState,
  type ElementId,
  type HitTarget,
  type I18nProvider,
  type TopoDocument,
  type TopoEngineInstance,
} from '@nova-cbb/topo-core';
import {
  evaluateSceneNodeVisual,
  parseCssColorToRgbaFloat,
  resolveThemeTokenColor,
  type EvaluatedNodeVisual,
  type LodThresholdConfig,
  type PickableNode,
  type RgbaFloat,
} from '@nova-cbb/topo-scene';
import {
  drawAggregatedCountBadge,
  drawBadgePrimitive,
  drawRoundRectPath,
  drawTemplateIcon,
  type resolveFlowPalette,
  truncateText,
} from './canvas-primitives';
import { collectGroupDescendantNodes, TRANSPARENT_RGBA, withAlpha } from './geometry-helpers';
import {
  computeNodeAnimationTransform,
  renderNodeAnimationHalo,
  resolveNodeAnimation,
} from './animation-helpers';
import { drawNodeOverlayIcon, drawNodeUnderlay } from './node-decorations';
import type {
  ConnectingEdgeState,
  DraggingEndpointState,
  DrawSceneOptions,
  FlowAnimationState,
  NodeAnimationConfig,
} from './types';
import type { WebGL2EdgeInstance, WebGL2ShapeInstance } from './webgl2-renderer';

export interface NodeRenderSharedContext {
  ctx: CanvasRenderingContext2D;
  opts: DrawSceneOptions;
  glCollectors?: {
    bgShapes: WebGL2ShapeInstance[];
    edges: WebGL2EdgeInstance[];
    fgShapes: WebGL2ShapeInstance[];
    clearColor: RgbaFloat;
  };
  engine: TopoEngineInstance;
  doc: TopoDocument;
  theme: ReturnType<TopoEngineInstance['theme']['getCurrent']>;
  lodCfg: LodThresholdConfig;
  i18n: I18nProvider;
  lensState: ComposedLensState;
  selectedSet: ReadonlySet<ElementId>;
  hiSet: ReadonlySet<ElementId>;
  dimSet: ReadonlySet<ElementId>;
  hoverTarget: HitTarget | null;
  draggingEndpoint: DraggingEndpointState | null;
  connectingState?: ConnectingEdgeState | null;
  hasLiveMetrics: boolean;
  flowAnim: FlowAnimationState | null;
  nodeAnimations?: Readonly<Record<ElementId, NodeAnimationConfig>> | null;
  flowPalette: ReturnType<typeof resolveFlowPalette>;
  flowColor: string;
  flowActiveNodes: ReadonlySet<ElementId>;
  flowCompletedNodes: ReadonlySet<ElementId>;
  flowPhase: number;
  fixedScale: number;
  bgCss: string;
  bgRgba: RgbaFloat;
  surfaceCss: string;
  borderDefault: string;
  textPrim: string;
  textSec: string;
  accentCss: string;
  surfaceRgba: RgbaFloat;
  borderDefaultRgba: RgbaFloat;
  onImageLoaded?: () => void;
  /** 可选：本帧 Canvas2D 叠加层是否已有已绘制内容（用于跳过无意义的 destination-out 抠除） */
  overlayDirtyRef?: { value: boolean };
  /** 可选：当前 snapshot/LOD/主题 下的节点求值缓存 */
  nodeEvalCache?: Map<ElementId, EvaluatedNodeVisual>;
}

/**
 * 将半透明前景色预混合到不透明画布背景色上，避免重叠节点在压暗（isDim）状态下透出下层节点颜色。
 */
export function blendRgbaOverOpaque(fg: RgbaFloat, bg: RgbaFloat): RgbaFloat {
  const a = Math.max(0, Math.min(1, fg[3]));
  const inv = 1 - a;
  return [fg[0] * a + bg[0] * inv, fg[1] * a + bg[1] * inv, fg[2] * a + bg[2] * inv, 1];
}

/**
 * WebGL2 + Canvas2D 双画布叠层模式下，在 Canvas2D 叠加层中按不透明度抠除当前节点主体区域，
 * 避免下层节点留在 Canvas2D 上的图标、文字、角标或边标签穿透显示到上层节点表面。
 */
function punchCanvasOverlayRoundRect(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; width: number; height: number },
  radius: number,
  punchAlpha: number
): void {
  if (punchAlpha <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = Math.max(0, Math.min(1, punchAlpha));
  ctx.fillStyle = '#000000';
  drawRoundRectPath(ctx, rect, radius);
  ctx.fill();
  ctx.restore();
}

function punchCanvasOverlayCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  punchAlpha: number
): void {
  if (punchAlpha <= 0.01 || radius <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = Math.max(0, Math.min(1, punchAlpha));
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawEvaluatedSceneNode(
  shared: NodeRenderSharedContext,
  pn: PickableNode,
  nodeRec: NonNullable<ReturnType<TopoEngineInstance['state']['getNode']>>,
  isSpecialFixed: boolean,
  offsetX = 0,
  offsetY = 0,
  extraAlpha = 1
): void {
  const {
    ctx,
    opts,
    glCollectors,
    engine,
    doc,
    theme,
    lodCfg,
    lensState,
    selectedSet,
    hiSet,
    dimSet,
    hoverTarget,
    draggingEndpoint,
    connectingState,
    hasLiveMetrics,
    flowAnim,
    nodeAnimations,
    flowPalette,
    flowColor,
    flowActiveNodes,
    flowCompletedNodes,
    flowPhase,
    fixedScale,
    bgCss,
    bgRgba,
    surfaceCss,
    borderDefault,
    textSec,
    accentCss,
    surfaceRgba,
    borderDefaultRgba,
    onImageLoaded,
  } = shared;

  const b = pn.bounds;
  const cx = b.x + b.width * 0.5;
  const cy = b.y + b.height * 0.5;
  const isSel = selectedSet.has(pn.id);
  const isHi = hiSet.has(pn.id);
  const isDim = !isSpecialFixed && !isSel && !isHi && dimSet.has(pn.id);
  const isHover = opts.includeOverlays && hoverTarget?.id === pn.id;
  const alphaMul = (isDim ? 0.2 : 1) * extraAlpha;
  const isFaded = alphaMul < 0.99;
  const collectors = isSpecialFixed ? undefined : glCollectors;

  let bits = 0;
  if (isSel) bits |= StateBit.Selected;
  if (isHover) bits |= StateBit.Hover;

  const effectiveNodeAttrs = hasLiveMetrics
    ? engine.liveMetrics.resolveNodeAttrs(nodeRec)
    : (nodeRec.attrs as Record<string, unknown>);

  const canCacheNodeEval =
    !isSpecialFixed &&
    !isSel &&
    !isHover &&
    shared.nodeEvalCache !== undefined &&
    (!lensState || (lensState.nodeStyles.size === 0 && lensState.nodeBadges.size === 0));
  let evaluated: EvaluatedNodeVisual | undefined = canCacheNodeEval
    ? shared.nodeEvalCache!.get(pn.id)
    : undefined;
  if (!evaluated) {
    evaluated = evaluateSceneNodeVisual({
      node: {
        id: nodeRec.id,
        type: nodeRec.type,
        label: nodeRec.label,
        attrs: effectiveNodeAttrs as TopoDocument['graph']['nodes'][number]['attrs'],
      },
      center: [cx, cy],
      doc,
      theme,
      zoom: isSpecialFixed ? Math.max(1, opts.zoom) : opts.zoom,
      template: engine.plugins.getNodeTemplate(nodeRec.type),
      lensState,
      stateBits: bits,
      lodThresholds: isSpecialFixed ? undefined : lodCfg,
      ignoreLod: isSpecialFixed,
      sizeOverride: { width: b.width, height: b.height },
      filterFns: name => engine.plugins.getFilterFn(name),
      bindingMappers: name => engine.plugins.getBindingMapper(name),
    });
    if (canCacheNodeEval) {
      shared.nodeEvalCache!.set(pn.id, evaluated);
    }
  }

  const isNodePersistentFlow = Boolean(nodeRec.attrs?.flowHighlight === true);
  const isNodeFlowActive = flowActiveNodes.has(pn.id) || isNodePersistentFlow;
  const isNodeFlowDone = !isNodeFlowActive && flowCompletedNodes.has(pn.id);
  const isEndpointHover =
    opts.includeOverlays &&
    (draggingEndpoint?.hoverNodeId === pn.id || connectingState?.hoverNodeId === pn.id);
  const resolvedNodeAnim = isDim
    ? null
    : resolveNodeAnimation({
        propConfig: nodeAnimations?.[pn.id],
        attrRaw: nodeRec.attrs?.animation,
        flowAnim,
        isNodeFlowActive,
      });
  const animTransform = computeNodeAnimationTransform(resolvedNodeAnim, flowPhase);
  const hasAnimTransform = animTransform.offsetX !== 0 || animTransform.offsetY !== 0 || animTransform.scale !== 1;
  const hasUnderlay = Boolean(evaluated.lodMode !== 'dot' && effectiveNodeAttrs?.underlay);
  const hasCustomPrim = evaluated.primitives.some(p => p.kind === 'custom');
  const effectiveCollectors =
    hasAnimTransform || resolvedNodeAnim || hasUnderlay || hasCustomPrim ? undefined : collectors;

  if (isSpecialFixed || hasAnimTransform) {
    ctx.save();
    ctx.translate(cx + offsetX + animTransform.offsetX, cy + offsetY + animTransform.offsetY);
    const totalScale = (isSpecialFixed ? fixedScale : 1) * animTransform.scale;
    if (totalScale !== 1) ctx.scale(totalScale, totalScale);
    ctx.translate(-cx, -cy);
  }

  if (resolvedNodeAnim && !isEndpointHover) {
    const animColor = resolvedNodeAnim.color
      ? resolvedNodeAnim.color
      : isNodePersistentFlow && !flowAnim
        ? flowPalette.persistentColor
        : flowColor;
    renderNodeAnimationHalo(
      ctx,
      { x: b.x, y: b.y, width: evaluated.width, height: evaluated.height },
      resolvedNodeAnim,
      animColor,
      flowPhase
    );
  } else if (isSel || isHover || isHi || isNodeFlowActive || isNodeFlowDone || isEndpointHover) {
    const nodeFlowColor = isNodePersistentFlow && !flowAnim ? flowPalette.persistentColor : flowColor;
    const haloCss = isEndpointHover
      ? flowPalette.endpointHoverColor
      : isNodeFlowActive || isNodeFlowDone
        ? nodeFlowColor
        : isHi
          ? flowPalette.highlightColor
          : accentCss;
    const haloAlpha = isEndpointHover
      ? 0.85
      : isNodeFlowActive || isNodeFlowDone
        ? 0.55
        : isHi
          ? 0.65
          : isSel
            ? 0.45
            : 0.25;
    const haloW = isNodeFlowActive || isNodeFlowDone || isEndpointHover ? 4.5 : isHi ? 4.5 : 4;
    const isCircleHalo = evaluated.lodMode === 'dot' || evaluated.shape === 'circle';
    const haloRadius = isCircleHalo ? Math.min(evaluated.width, evaluated.height) * 0.5 + 3 : 11;
    if (effectiveCollectors && !isNodeFlowActive && !isEndpointHover) {
      effectiveCollectors.fgShapes.push({
        cx,
        cy,
        w: evaluated.width + 6,
        h: evaluated.height + 6,
        radius: isCircleHalo ? haloRadius : 10,
        strokeWidth: haloW,
        shapeKind: isCircleHalo ? 1 : 0,
        fill: TRANSPARENT_RGBA,
        stroke: withAlpha(parseCssColorToRgbaFloat(haloCss), haloAlpha),
      });
    } else {
      ctx.save();
      ctx.strokeStyle = haloCss;
      ctx.lineWidth = haloW;
      ctx.globalAlpha = haloAlpha;
      if (isEndpointHover) ctx.setLineDash([6, 4]);
      drawRoundRectPath(
        ctx,
        { x: b.x - 3, y: b.y - 3, width: evaluated.width + 6, height: evaluated.height + 6 },
        haloRadius
      );
      ctx.stroke();
      ctx.restore();
    }
  }

  const rawAggCount =
    typeof effectiveNodeAttrs?.aggregatedCount === 'number'
      ? effectiveNodeAttrs.aggregatedCount
      : Array.isArray(effectiveNodeAttrs?.aggregatedNodeIds)
        ? effectiveNodeAttrs.aggregatedNodeIds.length
        : 0;
  const isAggregatedNode = rawAggCount > 1;
  const needsCanvasSave = isFaded || isAggregatedNode || hasUnderlay || evaluated.lodMode !== 'dot';
  if (needsCanvasSave) {
    ctx.save();
    if (isFaded) ctx.globalAlpha = alphaMul;
  }

  if (isSpecialFixed && hasUnderlay) {
    drawNodeUnderlay(
      ctx,
      { x: b.x, y: b.y, width: evaluated.width, height: evaluated.height },
      effectiveNodeAttrs.underlay,
      theme,
      alphaMul,
      engine,
      onImageLoaded
    );
  }

  if (isAggregatedNode && evaluated.lodMode !== 'dot') {
    ctx.save();
    ctx.fillStyle = surfaceCss;
    ctx.strokeStyle = borderDefault;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = alphaMul * 0.45;
    drawRoundRectPath(ctx, { x: b.x + 5, y: b.y + 5, width: evaluated.width, height: evaluated.height }, 8);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = alphaMul * 0.72;
    drawRoundRectPath(ctx, { x: b.x + 2.5, y: b.y + 2.5, width: evaluated.width, height: evaluated.height }, 8);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  for (const prim of evaluated.primitives) {
    if (prim.kind === 'dot') {
      if (effectiveCollectors) {
        const dotFill = isFaded
          ? blendRgbaOverOpaque(withAlpha(prim.fillRgba, alphaMul), bgRgba)
          : prim.fillRgba;
        effectiveCollectors.fgShapes.push({
          cx: prim.cx,
          cy: prim.cy,
          w: prim.radius * 2,
          h: prim.radius * 2,
          radius: prim.radius,
          strokeWidth: 0,
          shapeKind: 1,
          fill: dotFill,
          stroke: TRANSPARENT_RGBA,
        });
        if (opts.webglOverlayOnly && (shared.overlayDirtyRef === undefined || shared.overlayDirtyRef.value)) {
          punchCanvasOverlayCircle(ctx, prim.cx, prim.cy, prim.radius, dotFill[3]);
        }
      } else {
        if (isDim) {
          ctx.save();
          ctx.globalAlpha = 1;
          ctx.fillStyle = bgCss;
          ctx.beginPath();
          ctx.arc(prim.cx, prim.cy, prim.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = prim.fill;
        ctx.beginPath();
        ctx.arc(prim.cx, prim.cy, prim.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (prim.kind === 'rect') {
      const hasFill = Boolean(prim.fill && prim.fill.trim().toLowerCase() !== 'transparent');
      const hasStroke = Boolean(prim.stroke && prim.stroke.trim().toLowerCase() !== 'transparent' && prim.strokeWidth > 0);
      if (!hasFill && !hasStroke) continue;
      if (effectiveCollectors) {
        const rawFill = hasFill ? (prim.fillRgba ?? surfaceRgba) : TRANSPARENT_RGBA;
        const rectFill = hasFill
          ? isFaded
            ? blendRgbaOverOpaque(withAlpha(rawFill, alphaMul), bgRgba)
            : rawFill
          : TRANSPARENT_RGBA;
        effectiveCollectors.fgShapes.push({
          cx: prim.rect.x + prim.rect.width * 0.5,
          cy: prim.rect.y + prim.rect.height * 0.5,
          w: prim.rect.width,
          h: prim.rect.height,
          radius: prim.radius,
          strokeWidth: hasStroke ? prim.strokeWidth : 0,
          shapeKind: 0,
          fill: rectFill,
          stroke: hasStroke ? (prim.strokeRgba ? withAlpha(prim.strokeRgba, alphaMul) : withAlpha(borderDefaultRgba, alphaMul)) : TRANSPARENT_RGBA,
        });
        if (opts.webglOverlayOnly && hasFill && (shared.overlayDirtyRef === undefined || shared.overlayDirtyRef.value)) {
          punchCanvasOverlayRoundRect(ctx, prim.rect, prim.radius, rectFill[3]);
        }
      } else {
        if (isDim && hasFill) {
          ctx.save();
          ctx.globalAlpha = 1;
          ctx.fillStyle = bgCss;
          drawRoundRectPath(ctx, prim.rect, prim.radius);
          ctx.fill();
          ctx.restore();
        }
        drawRoundRectPath(ctx, prim.rect, prim.radius);
        if (hasFill && prim.fill) {
          ctx.fillStyle = prim.fill;
          ctx.fill();
        }
        if (hasStroke && prim.stroke) {
          ctx.strokeStyle = prim.stroke;
          ctx.lineWidth = prim.strokeWidth;
          ctx.stroke();
        }
      }
    } else if (prim.kind === 'bar') {
      const fillW = Math.max(prim.ratio > 0 ? 3 : 0, prim.rect.width * prim.ratio);
      if (effectiveCollectors) {
        effectiveCollectors.fgShapes.push({
          cx: prim.rect.x + prim.rect.width * 0.5,
          cy: prim.rect.y + prim.rect.height * 0.5,
          w: prim.rect.width,
          h: prim.rect.height,
          radius: prim.rect.height * 0.5,
          strokeWidth: 0,
          shapeKind: 0,
          fill: withAlpha(prim.trackRgba, alphaMul),
          stroke: TRANSPARENT_RGBA,
        });
        if (fillW > 0) {
          effectiveCollectors.fgShapes.push({
            cx: prim.rect.x + fillW * 0.5,
            cy: prim.rect.y + prim.rect.height * 0.5,
            w: fillW,
            h: prim.rect.height,
            radius: prim.rect.height * 0.5,
            strokeWidth: 0,
            shapeKind: 0,
            fill: withAlpha(prim.fillRgba, alphaMul),
            stroke: TRANSPARENT_RGBA,
          });
        }
      } else {
        ctx.fillStyle = prim.track;
        drawRoundRectPath(ctx, prim.rect, prim.rect.height * 0.5);
        ctx.fill();
        if (fillW > 0) {
          ctx.fillStyle = prim.fill;
          drawRoundRectPath(ctx, { ...prim.rect, width: fillW }, prim.rect.height * 0.5);
          ctx.fill();
        }
      }
    } else if (prim.kind === 'badge') {
      const isBadgeHover =
        opts.includeOverlays &&
        hoverTarget?.kind === 'node' &&
        hoverTarget?.id === pn.id &&
        hoverTarget?.primitiveId === prim.id;
      const badgeShape = prim.shape ?? 'circle';
      const useGlCircle = Boolean(
        effectiveCollectors &&
          !prim.image &&
          !prim.icon &&
          !prim.stroke &&
          prim.opacity === undefined &&
          badgeShape === 'circle'
      );
      if (useGlCircle && effectiveCollectors) {
        const badgeFill = isFaded
          ? blendRgbaOverOpaque(withAlpha(prim.fillRgba, alphaMul), bgRgba)
          : prim.fillRgba;
        effectiveCollectors.fgShapes.push({
          cx: prim.cx,
          cy: prim.cy,
          w: prim.radius * 2,
          h: prim.radius * 2,
          radius: prim.radius,
          strokeWidth: 0,
          shapeKind: 1,
          fill: badgeFill,
          stroke: TRANSPARENT_RGBA,
        });
        if (opts.webglOverlayOnly && (shared.overlayDirtyRef === undefined || shared.overlayDirtyRef.value)) {
          punchCanvasOverlayCircle(ctx, prim.cx, prim.cy, prim.radius, badgeFill[3]);
        }
      }
      drawBadgePrimitive(ctx, {
        cx: prim.cx,
        cy: prim.cy,
        radius: prim.radius,
        width: prim.width,
        height: prim.height,
        shape: badgeShape,
        text: prim.text,
        image: prim.image,
        imageFit: prim.imageFit,
        imageTint: prim.imageTint,
        icon: prim.icon,
        fill: prim.fill,
        textColor: prim.textColor,
        stroke: prim.stroke,
        strokeWidth: prim.strokeWidth,
        borderRadius: prim.borderRadius,
        fontSize: prim.fontSize,
        fontWeight: prim.fontWeight,
        fontFamily: prim.fontFamily,
        opacity: prim.opacity,
        engine,
        skipFillCircle: useGlCircle,
        isHover: isBadgeHover,
        hoverRingColor: accentCss,
        onImageLoaded,
      });
    } else if (prim.kind === 'icon') {
      drawTemplateIcon(ctx, prim.rect, prim.icon, prim.tint, engine, onImageLoaded);
    } else if (prim.kind === 'text') {
      ctx.fillStyle = prim.color;
      ctx.font = `${prim.font.weight} ${prim.font.size}px ${prim.font.family}`;
      ctx.textAlign = prim.align;
      const drawText = truncateText(ctx, prim.text, prim.rect.width, prim.overflow);
      const txPos =
        prim.align === 'center'
          ? prim.rect.x + prim.rect.width * 0.5
          : prim.align === 'right'
            ? prim.rect.x + prim.rect.width
            : prim.rect.x;
      ctx.fillText(drawText, txPos, prim.rect.y + prim.font.size);
      ctx.textAlign = 'left';
    } else if (prim.kind === 'custom') {
      const customDef = engine.plugins.getCustomPrimitive(prim.primitive);
      if (customDef?.drawCanvas) {
        ctx.save();
        try {
          customDef.drawCanvas(ctx, {
            id: prim.id,
            primitive: prim.primitive,
            rect: prim.rect,
            props: prim.props,
            isLightTheme: theme.colorScheme === 'light',
          });
        } catch (err) {
          // 隔离自定义图元绘制异常，防止阻断节点渲染管线
          console.warn(`[TopoView] custom primitive "${prim.primitive}" drawCanvas failed:`, err);
        } finally {
          ctx.restore();
        }
      }
    }
  }

  if (evaluated.lodMode !== 'dot' && effectiveNodeAttrs?.overlayIcon) {
    drawNodeOverlayIcon(
      ctx,
      { x: b.x, y: b.y, width: evaluated.width, height: evaluated.height },
      effectiveNodeAttrs.overlayIcon,
      theme,
      alphaMul
    );
  }

  if (isAggregatedNode) {
    drawAggregatedCountBadge(ctx, {
      rightX: b.x + evaluated.width + 6,
      topY: b.y - 7,
      count: rawAggCount,
      defaultFill: resolveThemeTokenColor(theme, 'color.group.dropTarget.stroke', '#0284C7'),
      defaultStroke: bgCss,
      attrs: effectiveNodeAttrs,
      onImageLoaded,
    });
  }

  if (opts.zoom >= lodCfg.detailMinZoom && !isDim && evaluated.lodMode === 'full' && nodeRec.attrs) {
    const pills: string[] = [];
    for (const [k, v] of Object.entries(nodeRec.attrs as Record<string, unknown>)) {
      if (
        k === 'size' ||
        k === 'flowHighlight' ||
        k === 'animation' ||
        k === 'fixedLod' ||
        k === 'fixedSize' ||
        k === 'position' ||
        k === 'aggregatedCount' ||
        k === 'aggregatedNodeIds' ||
        k === 'aggregatedBadge' ||
        k === 'aggregatedBadgeImage' ||
        k === 'badges' ||
        k === 'underlay' ||
        k === 'overlayIcon' ||
        v === null ||
        v === undefined
      ) {
        continue;
      }
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        const str = String(v).trim();
        if (!str) continue;
        pills.push(`${k}: ${str}`);
        if (pills.length >= 2) break;
      }
    }
    if (pills.length > 0) {
      ctx.save();
      ctx.font = '500 9px system-ui, sans-serif';
      let px = b.x;
      const py = b.y + b.height + 4;
      const maxRight = b.x + b.width + 24;
      for (const pill of pills) {
        const label = truncateText(ctx, pill, 96, 'ellipsis');
        const pw = Math.min(104, ctx.measureText(label).width + 10);
        if (px + pw > maxRight && px > b.x) break;
        ctx.fillStyle = surfaceCss;
        ctx.strokeStyle = borderDefault;
        ctx.lineWidth = 0.8;
        drawRoundRectPath(ctx, { x: px, y: py, width: pw, height: 14 }, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = textSec;
        ctx.fillText(label, px + 5, py + 10);
        px += pw + 4;
      }
      ctx.restore();
    }
  }

  if (needsCanvasSave) ctx.restore();
  if (isSpecialFixed || hasAnimTransform) {
    ctx.restore();
  }
}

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
    grpOv?.fill && 'literal' in grpOv.fill && typeof grpOv.fill.literal === 'string'
      ? grpOv.fill.literal
      : null;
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
    const grpFill = isDim
      ? blendRgbaOverOpaque(withAlpha(rawGrpFill, alphaMul), bgRgba)
      : rawGrpFill;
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
    if (opts.webglOverlayOnly) {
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
    const isHoverToggle =
      opts.includeOverlays && hoverTarget?.kind === 'group-toggle' && hoverTarget?.id === pn.id;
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
  const hintStr = isCollapsedDropHover
    ? i18n.t('canvas.dropIntoGroupShort')
    : i18n.t('canvas.collapsedGroupHint');
  ctx.fillText(truncateText(ctx, hintStr, b.width - 24, 'ellipsis'), b.x + 12, b.y + 52);
  ctx.restore();
}
