import type { ElementId, Point, TopoDocument } from '@kaiyangjs/core';
import type { EvaluatedEdgeVisual, SemanticLodLevel } from '@kaiyangjs/scene';
import { renderEdgeAnimationEffect, type ResolvedEdgeAnimation } from './animation-helpers';
import { drawArrowHead, drawRoundedPolyline } from './canvas-primitives';
import { appendTriangleArrow, type BatchedC2dEdge } from './scene-edges-cache';

export interface C2dEdgeBatch {
  color: string;
  width: number;
  alpha: number;
  dash: readonly number[];
  items: BatchedC2dEdge[];
}

export interface ArrowTriBatch {
  color: string;
  alpha: number;
  items: Array<[number, number, number, number, number]>;
}

/** 特殊加粗流转连线：单通道 Canvas2D 绘制，显式采样避免二次贝塞尔虚线偏心错位 */
export function drawFlowStyledEdge(params: {
  ctx: CanvasRenderingContext2D;
  edgeId: ElementId;
  doc: TopoDocument;
  drawPts: Float32Array;
  renderCurveKind: 0 | 1 | 2;
  meta: { mode?: string; smooth?: boolean } | undefined;
  isFlowActive: boolean;
  resolvedEdgeAnim: ResolvedEdgeAnimation | null;
  edgeFlowColor: string;
  flowPhase: number;
  showArrows: boolean;
  edgeEval: EvaluatedEdgeVisual;
  arrowSz: number;
  arrowColor: string;
}): void {
  const {
    ctx,
    edgeId,
    doc,
    drawPts,
    renderCurveKind,
    meta,
    isFlowActive,
    resolvedEdgeAnim,
    edgeFlowColor,
    flowPhase,
    showArrows,
    edgeEval,
    arrowSz,
    arrowColor,
  } = params;

  const drawPath = () => {
    if (renderCurveKind === 1 && drawPts.length >= 6) {
      const x0 = drawPts[0]!,
        y0 = drawPts[1]!;
      const cx = drawPts[2]!,
        cy = drawPts[3]!;
      const x2 = drawPts[4]!,
        y2 = drawPts[5]!;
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
          ctx.lineTo(m * m * x0 + 2 * m * t * cx + t * t * x2, m * m * y0 + 2 * m * t * cy + t * t * y2);
        }
      }
    } else if (meta?.mode === 'orthogonal') {
      const cr = doc.views[doc.activeView]?.edgeRoutes?.[edgeId]?.cornerRadius ?? 6;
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

export function enqueueOrDrawEdgeArrows(params: {
  ctx: CanvasRenderingContext2D;
  arrowTriBatches: Map<string, ArrowTriBatch>;
  arrowColor: string;
  arrowAlpha: number;
  arrowSz: number;
  arrowTarget: EvaluatedEdgeVisual['arrowTarget'];
  arrowSource: EvaluatedEdgeVisual['arrowSource'];
  arrowFrom: Point;
  arrowTo: Point;
  sourceArrowFrom: Point;
  sourceArrowTo: Point;
}): void {
  const {
    ctx,
    arrowTriBatches,
    arrowColor,
    arrowAlpha,
    arrowSz,
    arrowTarget,
    arrowSource,
    arrowFrom,
    arrowTo,
    sourceArrowFrom,
    sourceArrowTo,
  } = params;
  const arrowBatchKey = `${arrowColor}|${arrowAlpha.toFixed(2)}`;
  if (arrowTarget !== 'none') {
    if (arrowTarget === 'triangle') {
      let batch = arrowTriBatches.get(arrowBatchKey);
      if (!batch) {
        batch = { color: arrowColor, alpha: arrowAlpha, items: [] };
        arrowTriBatches.set(arrowBatchKey, batch);
      }
      batch.items.push([arrowFrom.x, arrowFrom.y, arrowTo.x, arrowTo.y, arrowSz]);
    } else {
      drawArrowHead(ctx, arrowFrom.x, arrowFrom.y, arrowTo.x, arrowTo.y, arrowColor, arrowSz, arrowTarget);
    }
  }
  if (arrowSource !== 'none') {
    if (arrowSource === 'triangle') {
      let batch = arrowTriBatches.get(arrowBatchKey);
      if (!batch) {
        batch = { color: arrowColor, alpha: arrowAlpha, items: [] };
        arrowTriBatches.set(arrowBatchKey, batch);
      }
      batch.items.push([sourceArrowFrom.x, sourceArrowFrom.y, sourceArrowTo.x, sourceArrowTo.y, arrowSz]);
    } else {
      drawArrowHead(
        ctx,
        sourceArrowFrom.x,
        sourceArrowFrom.y,
        sourceArrowTo.x,
        sourceArrowTo.y,
        arrowColor,
        arrowSz,
        arrowSource
      );
    }
  }
}

export function flushC2dEdgeBatches(
  ctx: CanvasRenderingContext2D,
  c2dBatches: Map<string, C2dEdgeBatch>,
  semLod: SemanticLodLevel
): void {
  ctx.save();
  let prevDashWasNonEmpty = false;
  for (const batch of c2dBatches.values()) {
    ctx.globalAlpha = batch.alpha;
    ctx.strokeStyle = batch.color;
    ctx.lineWidth = batch.width;
    if (batch.dash.length > 0) {
      ctx.setLineDash(batch.dash as number[]);
      prevDashWasNonEmpty = true;
    } else if (prevDashWasNonEmpty) {
      ctx.setLineDash([]);
      prevDashWasNonEmpty = false;
    }
    ctx.beginPath();
    for (let i = 0; i < batch.items.length; i++) {
      const it = batch.items[i]!;
      const p = it.pts;
      if (it.curveKind === 1 && p.length >= 6) {
        ctx.moveTo(p[0]!, p[1]!);
        if (semLod === 0) {
          ctx.lineTo(p[4]!, p[5]!);
        } else {
          ctx.quadraticCurveTo(p[2]!, p[3]!, p[4]!, p[5]!);
        }
      } else if (p.length >= 4) {
        ctx.moveTo(p[0]!, p[1]!);
        const nPts = p.length >> 1;
        for (let k = 1; k < nPts; k++) ctx.lineTo(p[k * 2]!, p[k * 2 + 1]!);
      }
      if ((i & 63) === 63 && i + 1 < batch.items.length) {
        ctx.stroke();
        ctx.beginPath();
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function flushArrowTriBatches(ctx: CanvasRenderingContext2D, arrowTriBatches: Map<string, ArrowTriBatch>): void {
  ctx.save();
  for (const batch of arrowTriBatches.values()) {
    ctx.globalAlpha = batch.alpha;
    ctx.fillStyle = batch.color;
    ctx.beginPath();
    for (let i = 0; i < batch.items.length; i++) {
      const a = batch.items[i]!;
      appendTriangleArrow(ctx, a[0], a[1], a[2], a[3], a[4]);
    }
    ctx.fill();
  }
  ctx.restore();
}
