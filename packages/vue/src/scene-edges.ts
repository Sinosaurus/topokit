import {
  resolveElementStyle,
  StateBit,
  type ComposedLensState,
  type ElementId,
  type I18nProvider,
  type HitTarget,
  type StyleScalar,
  type TopoDocument,
  type TopoEngineInstance,
} from '@nova-cbb/topo-core';
import {
  evaluateEdgeTemplate,
  parseCssColorToRgbaFloat,
  type EvaluatedEdgeVisual,
  type RgbaFloat,
  type SemanticLodLevel,
} from '@nova-cbb/topo-scene';
import { EXTERNAL_STUB_PREFIX, withAlpha } from './geometry-helpers';
import {
  drawArrowHead,
  drawRoundedPolyline,
  type resolveFlowPalette,
  trimEdgePath,
} from './canvas-primitives';
import { drawEdgeOrderLabel, renderEdgeAnimationEffect, resolveEdgeAnimation } from './animation-helpers';
import { collectEdgeLabels, drawEdgeLabels } from './edge-labels';
import { computeAdaptiveEdgeAlpha, computeBundledControlPoint, type MacroConstellationFrame } from './macro-constellation';
import type { PickSnapshotResult } from './scene-builder';
import type { DrawSceneOptions, EdgeAnimationConfig, FlowAnimationState } from './types';
import type { WebGL2EdgeInstance, WebGL2ShapeInstance } from './webgl2-renderer';

export interface SceneEdgesRenderArgs {
  ctx: CanvasRenderingContext2D;
  opts: DrawSceneOptions;
  glCollectors?: {
    bgShapes: WebGL2ShapeInstance[];
    edges: WebGL2EdgeInstance[];
    fgShapes: WebGL2ShapeInstance[];
    clearColor: RgbaFloat;
  };
  underlayNodeIds?: ReadonlySet<ElementId>;
  engine: TopoEngineInstance;
  doc: TopoDocument;
  theme: ReturnType<TopoEngineInstance['theme']['getCurrent']>;
  lensState?: ComposedLensState;
  semLod: SemanticLodLevel;
  snapshot: PickSnapshotResult;
  selectedSet: ReadonlySet<ElementId>;
  hoverTarget: HitTarget | null;
  hiSet: ReadonlySet<ElementId> | null | undefined;
  dimSet: ReadonlySet<ElementId> | null | undefined;
  edgeWidthScale: number;
  i18n: I18nProvider;
  bgCss: string;
  flowAnim: FlowAnimationState | null;
  edgeAnimations?: Readonly<Record<ElementId, EdgeAnimationConfig>> | null;
  flowPalette: ReturnType<typeof resolveFlowPalette>;
  flowColor: string;
  flowActiveEdges: ReadonlySet<ElementId>;
  flowCompletedEdges: ReadonlySet<ElementId>;
  flowPhase: number;
  hasLiveMetrics: boolean;
  accentCss: string;
  textSec: string;
  viewMinX: number;
  viewMinY: number;
  viewMaxX: number;
  viewMaxY: number;
  macroFrame?: MacroConstellationFrame | null;
  runPluginRenderStage: (stage: 'beforeEdges' | 'afterEdges' | 'afterNodes' | 'afterOverlay') => void;
}

/** 跨簇二次贝塞尔捆绑复用缓冲，避免每条跨簇边每帧重复分配 Float32Array */
const BUNDLED_EDGE_PTS = new Float32Array(6);
/** 2.5D 空中飞线复用缓冲 */
const ARC_25D_EDGE_PTS = new Float32Array(6);

export function renderSceneEdges(args: SceneEdgesRenderArgs): void {
  const {
    ctx,
    opts,
    glCollectors,
    underlayNodeIds,
    engine,
    doc,
    theme,
    semLod,
    snapshot,
    selectedSet,
    hiSet,
    dimSet,
    edgeWidthScale,
    i18n,
    bgCss,
    flowAnim,
    edgeAnimations,
    flowPalette,
    flowColor,
    flowActiveEdges,
    flowCompletedEdges,
    flowPhase,
    hasLiveMetrics,
    accentCss,
    textSec,
    viewMinX,
    viewMinY,
    viewMaxX,
    viewMaxY,
    macroFrame,
    runPluginRenderStage,
  } = args;
  const hoverTarget = { value: args.hoverTarget };
      // 3. 连线层（通过声明式 EdgeTemplate 求值 + WebGL2/Canvas2D 渲染，含 CPU 视口裁剪）
      const excludeEdges = opts.excludeEdgeIds;
      const visibleEdges: PickSnapshotResult['edges'] = [];
      for (let idx = 0; idx < snapshot.edges.length; idx++) {
        const e = snapshot.edges[idx]!;
        if (excludeEdges && excludeEdges.has(e.id)) continue;
        const pts = e.points;
        let eMinX = Infinity;
        let eMinY = Infinity;
        let eMaxX = -Infinity;
        let eMaxY = -Infinity;
        for (let j = 0; j + 1 < pts.length; j += 2) {
          const px = pts[j]!;
          const py = pts[j + 1]!;
          if (px < eMinX) eMinX = px;
          if (py < eMinY) eMinY = py;
          if (px > eMaxX) eMaxX = px;
          if (py > eMaxY) eMaxY = py;
        }
        if (eMaxX < viewMinX || eMinX > viewMaxX || eMaxY < viewMinY || eMinY > viewMaxY) continue;
        visibleEdges.push(e);
      }
      const macroDensityAlphaMul = macroFrame
        ? computeAdaptiveEdgeAlpha(visibleEdges.length, semLod, macroFrame.config.adaptiveEdgeAlpha)
        : 1;
      const selectedClusterGroupIds = new Set<ElementId>();
      if (macroFrame && macroFrame.lodState.clusterMix > 0.08 && selectedSet.size > 0) {
        for (let i = 0; i < macroFrame.clusters.length; i++) {
          const c = macroFrame.clusters[i]!;
          if (c.groupId && selectedSet.has(c.groupId)) selectedClusterGroupIds.add(c.groupId);
        }
      }
      const hasClusterSpotlight = selectedClusterGroupIds.size > 0;
      for (let edgeIdx = 0; edgeIdx < visibleEdges.length; edgeIdx++) {
        const e = visibleEdges[edgeIdx]!;
        const pts = e.points;
        const rawEdge = engine.state.getEdge(e.id);
        const isPersistentFlow = Boolean(rawEdge?.attrs?.flowHighlight === true);
        const lensFlow = args.lensState?.edgeFlows.get(e.id) ?? null;
        const baseFlowActive = flowActiveEdges.has(e.id) || isPersistentFlow;
        const resolvedEdgeAnim = resolveEdgeAnimation({
          edgeId: e.id,
          propConfig: edgeAnimations?.[e.id],
          attrRaw: rawEdge?.attrs?.animation,
          lensFlow,
          flowAnim,
          isFlowActive: baseFlowActive,
        });
        const isFlowActive = baseFlowActive || Boolean(resolvedEdgeAnim?.enabled);
        const isFlowDone = !isFlowActive && flowCompletedEdges.has(e.id);
        const isSel = selectedSet.has(e.id);
        const isHi = (hiSet?.has(e.id) ?? false) || isFlowActive || isFlowDone;
        const isDim = !isSel && !isHi && (dimSet?.has(e.id) ?? false);
        const meta = snapshot.edgeMeta.get(e.id);

        const effectiveEdgeAttrs = rawEdge
          ? hasLiveMetrics
            ? engine.liveMetrics.resolveEdgeAttrs(rawEdge)
            : (rawEdge.attrs as Record<string, unknown>)
          : undefined;
        const baseEdgeStyle = rawEdge
          ? resolveElementStyle({
              elementId: rawEdge.id,
              kind: 'edge',
              templateDefaults: {},
              styleSheet: doc.styles,
              attrs: effectiveEdgeAttrs!,
              ancestorGroupClasses: [],
              stateBits: isSel ? StateBit.Selected : 0,
              theme,
              overridePolicy: doc.theme.overridePolicy,
              filterFns: name => engine.plugins.getFilterFn(name),
            })
          : undefined;
        const lensEdgeProps = args.lensState?.edgeStyles.get(e.id);
        const edgeStyle =
          baseEdgeStyle && lensEdgeProps
            ? {
                props: { ...baseEdgeStyle.props, ...(lensEdgeProps as Record<string, StyleScalar>) },
                modifiers: baseEdgeStyle.modifiers,
              }
            : baseEdgeStyle;

        const edgeEval: EvaluatedEdgeVisual = evaluateEdgeTemplate({
          edge: (rawEdge && hasLiveMetrics ? { ...rawEdge, attrs: effectiveEdgeAttrs } : rawEdge) as never,
          template: rawEdge ? engine.plugins.getEdgeTemplate(rawEdge.type) : undefined,
          style: edgeStyle,
          theme,
          bindingMappers: name => engine.plugins.getBindingMapper(name),
        });

        const isEdgeHover =
          opts.includeOverlays &&
          (hoverTarget.value?.kind === 'edge' || hoverTarget.value?.kind === 'edge-label') &&
          hoverTarget.value?.id === e.id;
        const ep = snapshot.edgeEndpoints.get(e.id);
        const isExternalDrillEdge = Boolean(
          ep && (ep.source.startsWith(EXTERNAL_STUB_PREFIX) || ep.target.startsWith(EXTERNAL_STUB_PREFIX))
        );
        const maxEndDeg = ep
          ? Math.max(snapshot.nodeDegreeMap.get(ep.source) ?? 0, snapshot.nodeDegreeMap.get(ep.target) ?? 0)
          : 0;
        const isEndFocused = Boolean(
          ep &&
            (selectedSet.has(ep.source) ||
              selectedSet.has(ep.target) ||
              (opts.includeOverlays &&
                hoverTarget.value?.id !== null &&
                (hoverTarget.value?.id === ep.source || hoverTarget.value?.id === ep.target)))
        );
        const isHubFocus = isEndFocused && maxEndDeg >= 4;
        const isHubDeclutter = !isSel && !isHi && !isEdgeHover && !isEndFocused && maxEndDeg >= 6;
        const lensFlowColor = args.lensState?.edgeFlows.get(e.id)?.color;
        const widthScale = Number.isFinite(edgeWidthScale) ? Math.max(0.35, Math.min(3.0, edgeWidthScale)) : 1;
        const scaledEvalWidth = Math.max(0.4, edgeEval.width * widthScale);
        const isFlowStyled = (isFlowActive || isFlowDone) && !isDim;
        const srcCluster = macroFrame && ep ? macroFrame.nodeClusterMap.get(ep.source) : undefined;
        const tgtCluster = macroFrame && ep ? macroFrame.nodeClusterMap.get(ep.target) : undefined;
        const isSameCluster = Boolean(srcCluster && tgtCluster && srcCluster.id === tgtCluster.id);
        const isClusterSpotlitEdge = Boolean(
          hasClusterSpotlight &&
            !isSameCluster &&
            ((srcCluster?.groupId && selectedClusterGroupIds.has(srcCluster.groupId)) ||
              (tgtCluster?.groupId && selectedClusterGroupIds.has(tgtCluster.groupId)))
        );
        const isProtectedEdge = isSel || isHi || isEdgeHover || isEndFocused || isFlowStyled || isClusterSpotlitEdge;
        const strokeColor = lensEdgeProps?.edgeColor
          ? String(lensEdgeProps.edgeColor)
          : isHi
            ? (lensFlowColor ?? flowPalette.highlightColor)
            : isSel || isEdgeHover || isHubFocus || isClusterSpotlitEdge
              ? accentCss
              : edgeEval.color;
        const isCrossClusterBundled = Boolean(
          macroFrame &&
            !isFlowStyled &&
            !isSameCluster &&
            srcCluster &&
            tgtCluster &&
            macroFrame.lodState.bundleFactor > 0.015 &&
            pts.length >= 4
        );
        const hubAlphaFactor = isHubDeclutter && !isClusterSpotlitEdge ? (maxEndDeg >= 12 ? 0.36 : 0.56) : 1;
        const baseEdgeAlpha = isDim ? 0.14 : semLod === 0 && !isSel && !isHi && !isClusterSpotlitEdge ? 0.42 : 1;
        // 当 L0 聚合主干光弧接管跨簇关系时，平滑淡出原始细密跨簇连线，消除视觉“毛线团”
        const rawCrossClusterFade =
          macroFrame &&
          macroFrame.config.showClusterBubbles &&
          !isSameCluster &&
          !isProtectedEdge &&
          macroFrame.lodState.clusterMix > 0.25
            ? Math.max(0, 1 - (macroFrame.lodState.clusterMix - 0.25) / 0.48)
            : 1;
        const macroAlphaMul = macroFrame
          ? isClusterSpotlitEdge
            ? 0.82
            : !isProtectedEdge
              ? macroDensityAlphaMul *
                rawCrossClusterFade *
                (isSameCluster ? macroFrame.lodState.intraEdgeAlphaMul : 1) *
                (hasClusterSpotlight ? 0.22 : 1)
              : 1
          : 1;
        const edgeAlpha = baseEdgeAlpha * hubAlphaFactor * macroAlphaMul;
        if (macroFrame && !isProtectedEdge && edgeAlpha < 0.032) continue;
        const strokeRgba = withAlpha(parseCssColorToRgbaFloat(strokeColor), edgeAlpha);
        const baseLineWidth = isHi
          ? Math.max(2.4, scaledEvalWidth + 0.9)
          : isSel
            ? Math.max(2.0, scaledEvalWidth + 0.65)
            : isEdgeHover || isHubFocus || isClusterSpotlitEdge
              ? Math.max(1.85, scaledEvalWidth + 0.5)
              : isHubDeclutter
                ? Math.max(0.6, scaledEvalWidth * (maxEndDeg >= 12 ? 0.72 : 0.82))
                : scaledEvalWidth;
        const lineWidth = semLod === 0 && !isSel && !isHi && !isClusterSpotlitEdge ? Math.max(0.55, baseLineWidth * 0.7) : baseLineWidth;
        const effectiveDash = edgeEval.dash.length > 0 ? edgeEval.dash : isExternalDrillEdge ? [6, 4] : [];
        const dashPeriod = effectiveDash.length >= 2 ? effectiveDash[0]! + effectiveDash[1]! : 0;
        const edgeFlowColor = resolvedEdgeAnim?.color
          ? resolvedEdgeAnim.color
          : isPersistentFlow && !flowAnim
            ? flowPalette.persistentColor
            : flowColor;
        const arrowColor = isFlowActive ? edgeFlowColor : strokeColor;
        const scaledArrowBase = Math.max(4, edgeEval.arrowSize * Math.pow(widthScale, 0.5));
        const baseArrowSz = isFlowActive
          ? Math.max(scaledArrowBase + 4, 11)
          : isFlowDone
            ? Math.max(scaledArrowBase + 2, 9)
            : isSel || isHubFocus
              ? scaledArrowBase + 0.8
              : isHubDeclutter
                ? Math.max(4, scaledArrowBase * 0.85)
                : scaledArrowBase;
        const arrowSz = semLod === 1 ? baseArrowSz * 0.75 : baseArrowSz;
        const showArrows = (semLod >= 1 && !isCrossClusterBundled) || isSel || isHi;
        const trimK = isFlowStyled ? 0.85 : 0.72;
        const viewProj = opts.viewProjection;
        const is25dActive = Boolean(viewProj?.active && viewProj.arcLift > 2 && viewProj.sinP > 0.08);
        const srcGroupId = ep ? engine.state.getNode(ep.source)?.groupId ?? null : null;
        const tgtGroupId = ep ? engine.state.getNode(ep.target)?.groupId ?? null : null;
        const isCrossGroupEdge = Boolean(ep && srcGroupId !== tgtGroupId);
        const is25dFlyingArc = Boolean(
          is25dActive &&
            !isCrossClusterBundled &&
            !isDim &&
            pts.length >= 4 &&
            (isCrossGroupEdge || isFlowStyled || isSel || isHi || isEdgeHover)
        );
        let drawPts: Float32Array;
        if (isCrossClusterBundled && srcCluster && tgtCluster && macroFrame) {
          const x0 = pts[0]!;
          const y0 = pts[1]!;
          const x2 = pts[pts.length - 2]!;
          const y2 = pts[pts.length - 1]!;
          const [bx, by] = computeBundledControlPoint(
            x0,
            y0,
            x2,
            y2,
            srcCluster.cx,
            srcCluster.cy,
            tgtCluster.cx,
            tgtCluster.cy,
            macroFrame.graphCenter.x,
            macroFrame.graphCenter.y,
            macroFrame.lodState.bundleFactor
          );
          BUNDLED_EDGE_PTS[0] = x0;
          BUNDLED_EDGE_PTS[1] = y0;
          BUNDLED_EDGE_PTS[2] = bx;
          BUNDLED_EDGE_PTS[3] = by;
          BUNDLED_EDGE_PTS[4] = x2;
          BUNDLED_EDGE_PTS[5] = y2;
          drawPts = BUNDLED_EDGE_PTS;
        } else if (is25dFlyingArc && viewProj) {
          const x0 = pts[0]!;
          const y0 = pts[1]!;
          const x2 = pts[pts.length - 2]!;
          const y2 = pts[pts.length - 1]!;
          const dist = Math.hypot(x2 - x0, y2 - y0);
          const lift = Math.min(viewProj.arcLift * 1.4, Math.max(18, dist * 0.22)) * (isFlowStyled || isSel ? 1.2 : 1);
          const baseCx = e.curveKind === 1 && pts.length >= 6 ? pts[2]! : (x0 + x2) * 0.5;
          const baseCy = e.curveKind === 1 && pts.length >= 6 ? pts[3]! : (y0 + y2) * 0.5;
          ARC_25D_EDGE_PTS[0] = x0;
          ARC_25D_EDGE_PTS[1] = y0;
          ARC_25D_EDGE_PTS[2] = baseCx + viewProj.upWorldX * lift * 2;
          ARC_25D_EDGE_PTS[3] = baseCy + viewProj.upWorldY * lift * 2;
          ARC_25D_EDGE_PTS[4] = x2;
          ARC_25D_EDGE_PTS[5] = y2;
          drawPts = ARC_25D_EDGE_PTS;
        } else {
          drawPts =
            showArrows && !isDim
              ? trimEdgePath(
                  pts,
                  e.curveKind,
                  edgeEval.arrowSource !== 'none' ? arrowSz * trimK : 0,
                  edgeEval.arrowTarget !== 'none' ? arrowSz * trimK : 0
                )
              : pts;
        }
        const renderCurveKind = isCrossClusterBundled || is25dFlyingArc ? 1 : e.curveKind;
        if (is25dFlyingArc && !glCollectors) {
          ctx.save();
          ctx.globalAlpha = edgeAlpha * (theme.colorScheme === 'light' ? 0.14 : 0.24);
          ctx.strokeStyle = theme.colorScheme === 'light' ? '#0F172A' : '#020617';
          ctx.lineWidth = Math.max(1, lineWidth * 0.9);
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(pts[0]!, pts[1]!);
          ctx.lineTo(pts[pts.length - 2]!, pts[pts.length - 1]!);
          ctx.stroke();
          ctx.restore();
        }

        const touchesUnderlayNode = Boolean(
          underlayNodeIds && ep && (underlayNodeIds.has(ep.source) || underlayNodeIds.has(ep.target))
        );
        if (!isFlowStyled) {
          if (glCollectors && !touchesUnderlayNode) {
            if (renderCurveKind === 1 && drawPts.length >= 6) {
              glCollectors.edges.push({
                p0x: drawPts[0]!,
                p0y: drawPts[1]!,
                p1x: drawPts[2]!,
                p1y: drawPts[3]!,
                p2x: drawPts[4]!,
                p2y: drawPts[5]!,
                width: lineWidth,
                dashPeriod,
                color: strokeRgba,
              });
            } else {
              const nPts = Math.floor(drawPts.length / 2);
              for (let i = 0; i < nPts - 1; i++) {
                const x0 = drawPts[i * 2]!;
                const y0 = drawPts[i * 2 + 1]!;
                const x2 = drawPts[(i + 1) * 2]!;
                const y2 = drawPts[(i + 1) * 2 + 1]!;
                glCollectors.edges.push({
                  p0x: x0,
                  p0y: y0,
                  p1x: (x0 + x2) * 0.5,
                  p1y: (y0 + y2) * 0.5,
                  p2x: x2,
                  p2y: y2,
                  width: lineWidth,
                  dashPeriod,
                  color: strokeRgba,
                });
              }
            }
          } else {
            const tracePath = () => {
              if (renderCurveKind === 1 && drawPts.length >= 6) {
                ctx.beginPath();
                ctx.moveTo(drawPts[0]!, drawPts[1]!);
                ctx.quadraticCurveTo(drawPts[2]!, drawPts[3]!, drawPts[4]!, drawPts[5]!);
              } else if (meta?.mode === 'orthogonal') {
                const cr = doc.views[doc.activeView]?.edgeRoutes?.[e.id]?.cornerRadius ?? 6;
                drawRoundedPolyline(ctx, drawPts, cr);
              } else {
                drawRoundedPolyline(ctx, drawPts, meta?.smooth ? 10 : 0);
              }
            };
            ctx.save();
            if ((isSel || isEdgeHover || isHubFocus || isHi) && !isDim) {
              ctx.strokeStyle = bgCss;
              ctx.lineWidth = lineWidth + 2.2;
              ctx.globalAlpha = 0.72;
              tracePath();
              ctx.stroke();
            }
            ctx.globalAlpha = edgeAlpha;
            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = lineWidth;
            if (effectiveDash.length > 0) ctx.setLineDash(effectiveDash);
            tracePath();
            ctx.stroke();
            ctx.restore();
          }
        }

        // 特殊加粗流转连线：仅由 Canvas2D 单通道绘制，并对共线/二次贝塞尔做显式折线采样，避免浏览器 quadraticCurveTo + setLineDash 偏心错位
        if (isFlowStyled) {
          const drawPath = () => {
            if (renderCurveKind === 1 && drawPts.length >= 6) {
              const x0 = drawPts[0]!, y0 = drawPts[1]!;
              const cx = drawPts[2]!, cy = drawPts[3]!;
              const x2 = drawPts[4]!, y2 = drawPts[5]!;
              const chord = Math.hypot(x2 - x0, y2 - y0) || 1;
              const dev = Math.abs((cx - x0) * (y2 - y0) - (cy - y0) * (x2 - x0)) / chord;
              ctx.beginPath();
              ctx.moveTo(x0, y0);
              if (dev < 0.5) {
                ctx.lineTo(x2, y2);
              } else {
                for (let s = 1; s <= 24; s++) {
                  const t = s / 24;
                  const m = 1 - t;
                  ctx.lineTo(
                    m * m * x0 + 2 * m * t * cx + t * t * x2,
                    m * m * y0 + 2 * m * t * cy + t * t * y2
                  );
                }
              }
            } else if (meta?.mode === 'orthogonal') {
              const cr = doc.views[doc.activeView]?.edgeRoutes?.[e.id]?.cornerRadius ?? 6;
              drawRoundedPolyline(ctx, drawPts, cr);
            } else {
              drawRoundedPolyline(ctx, drawPts, meta?.smooth ? 10 : 0);
            }
          };

          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          const isGrowMode = Boolean(isFlowActive && resolvedEdgeAnim?.enabled && resolvedEdgeAnim.effect === 'grow');
          if (isGrowMode) {
            // grow 模式：底层绘制淡色引导虚线轨，由特效层逐步推进高亮主线流向目标节点
            ctx.strokeStyle = edgeFlowColor;
            ctx.globalAlpha = 0.2;
            ctx.lineWidth = 2.2;
            ctx.setLineDash([5, 5]);
            drawPath();
            ctx.stroke();
            ctx.setLineDash([]);
          } else {
            // 1) 柔和外发光底轨
            ctx.strokeStyle = edgeFlowColor;
            ctx.globalAlpha = isFlowActive ? 0.28 : 0.16;
            ctx.lineWidth = isFlowActive ? 8.4 : 5.6;
            drawPath();
            ctx.stroke();
            // 2) 加粗核心主线
            ctx.globalAlpha = isFlowActive ? 0.96 : 0.78;
            ctx.lineWidth = isFlowActive ? 4.4 : 3.2;
            drawPath();
            ctx.stroke();
          }
          // 3) 动画特效层（dash-dot / dash / dot / comet / pulse / grow + 正向/反向/双向对流 + 多粒子）
          if (resolvedEdgeAnim?.enabled) {
            renderEdgeAnimationEffect(
              ctx,
              drawPts,
              renderCurveKind,
              resolvedEdgeAnim,
              edgeFlowColor,
              flowPhase,
              drawPath,
              isGrowMode
                ? {
                    arrowTarget: showArrows ? edgeEval.arrowTarget : 'none',
                    arrowSource: showArrows ? edgeEval.arrowSource : 'none',
                    arrowSize: arrowSz,
                    arrowColor,
                  }
                : undefined
            );
          }
          ctx.restore();
        }

        const isGrowAnimActive = Boolean(
          isFlowActive && resolvedEdgeAnim?.enabled && resolvedEdgeAnim.effect === 'grow'
        );
        if (showArrows && meta && !isDim && !isGrowAnimActive) {
          if (edgeEval.arrowTarget !== 'none') {
            drawArrowHead(
              ctx,
              meta.arrowFrom.x,
              meta.arrowFrom.y,
              meta.arrowTo.x,
              meta.arrowTo.y,
              arrowColor,
              arrowSz,
              edgeEval.arrowTarget
            );
          }
          if (edgeEval.arrowSource !== 'none') {
            drawArrowHead(
              ctx,
              meta.sourceArrowFrom.x,
              meta.sourceArrowFrom.y,
              meta.sourceArrowTo.x,
              meta.sourceArrowTo.y,
              arrowColor,
              arrowSz,
              edgeEval.arrowSource
            );
          }
        }

        const labelText = edgeEval.labelText || (e.id.startsWith('agg:') ? i18n.t('canvas.aggregateEdge') : '');
        const routeOv = doc.views[doc.activeView]?.edgeRoutes?.[e.id];
        const edgeLabels = collectEdgeLabels(effectiveEdgeAttrs, labelText, routeOv?.labelPosition);
        const showEdgeLabel = semLod >= 3 || (semLod === 2 && (isEdgeHover || isSel || isHi));
        if (edgeLabels.length > 0 && meta && showEdgeLabel && !isDim) {
          drawEdgeLabels({
            ctx,
            pts,
            curveKind: e.curveKind,
            defaultLabelPos: meta.labelPos,
            items: edgeLabels,
            bgCss,
            defaultTextColor: isHi ? '#F59E0B' : isSel ? accentCss : textSec,
          });
        }
        if (isFlowStyled && resolvedEdgeAnim?.orderLabel && meta) {
          drawEdgeOrderLabel(ctx, pts, e.curveKind, meta.labelPos, resolvedEdgeAnim.orderLabel, edgeFlowColor);
        }
      }

      runPluginRenderStage('afterEdges');

}
