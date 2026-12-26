import type { Point, Rect } from '@kaiyangjs/core';
import { sampleEdgePointAtT } from '@kaiyangjs/scene';
import { drawArrowHead, drawCenteredFlowDashes, drawRoundRectPath } from './canvas-primitives';
import { sampleEdgePointAndNormalAtT } from './edge-labels';
import type { ResolvedEdgeAnimation, ResolvedEdgeOrderLabel, ResolvedNodeAnimation } from './animation-config';

export {
  evaluateEasing,
  normalizeEdgeAnimationConfig,
  normalizeEdgeOrderLabel,
  normalizeNodeAnimationConfig,
  resolveEdgeAnimation,
  resolveNodeAnimation,
} from './animation-config';
export type { ResolvedEdgeAnimation, ResolvedEdgeOrderLabel, ResolvedNodeAnimation } from './animation-config';

/** 在动画连线上绘制醒目的序号标签（圆形 / 胶囊 / 圆角矩形，长文本自动扩展为胶囊不裁切） */
export function drawEdgeOrderLabel(
  ctx: CanvasRenderingContext2D,
  pts: Float32Array,
  curveKind: 0 | 1 | 2,
  defaultPos: Point,
  orderLabel: ResolvedEdgeOrderLabel,
  fallbackBg: string
): void {
  const sampled = sampleEdgePointAndNormalAtT(pts, curveKind, orderLabel.position);
  let lx = sampled ? sampled.point.x : defaultPos.x;
  let ly = sampled ? sampled.point.y : defaultPos.y;
  if (typeof orderLabel.offset === 'number') {
    const nx = sampled ? sampled.normal.x : 0;
    const ny = sampled ? sampled.normal.y : -1;
    lx += nx * orderLabel.offset;
    ly += ny * orderLabel.offset;
  } else if (orderLabel.offset) {
    lx += orderLabel.offset.x;
    ly += orderLabel.offset.y;
  }

  ctx.save();
  ctx.font = `700 ${orderLabel.fontSize}px system-ui, -apple-system, sans-serif`;
  const textW = ctx.measureText(orderLabel.text).width;
  const minH = Math.max(orderLabel.radius * 2, orderLabel.fontSize + 6);
  const isWideText = textW + 10 > minH;
  const boxW = isWideText ? textW + 12 : minH;
  const boxH = minH;
  const bg = orderLabel.background ?? fallbackBg;
  const rad = orderLabel.shape === 'rounded' ? 5 : boxH * 0.5;

  ctx.shadowColor = 'rgba(15, 23, 42, 0.25)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = bg;
  if (orderLabel.shape === 'circle' && !isWideText) {
    ctx.beginPath();
    ctx.arc(lx, ly, boxH * 0.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    drawRoundRectPath(ctx, { x: lx - boxW * 0.5, y: ly - boxH * 0.5, width: boxW, height: boxH }, rad);
    ctx.fill();
  }

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  if (orderLabel.borderWidth > 0) {
    ctx.strokeStyle = orderLabel.borderColor;
    ctx.lineWidth = orderLabel.borderWidth;
    ctx.stroke();
  }

  ctx.fillStyle = orderLabel.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(orderLabel.text, lx, ly + 0.5);
  ctx.restore();
}

/**
 * 计算 grow 效果的推进比例 [0, 1]：前 82% 周期平滑向前延伸至目标节点，后 18% 满格连通停留。
 */
export function computeGrowProgress(flowPhase: number, speed = 1): number {
  const cycle = (((flowPhase * 0.58 * speed) % 1) + 1) % 1;
  const activeSpan = 0.82;
  if (cycle >= activeSpan) return 1;
  const u = cycle / activeSpan;
  return 1 - Math.pow(1 - u, 1.65);
}

/**
 * 将直线 / 二次贝塞尔 / 多段折线按弧长采样并截取 [tStart, tEnd] 子段点列。
 */
export function samplePartialEdgePolyline(
  pts: Float32Array,
  curveKind: 0 | 1 | 2,
  tStart: number,
  tEnd: number
): Array<[number, number]> {
  const a = Math.max(0, Math.min(1, tStart));
  const b = Math.max(0, Math.min(1, tEnd));
  if (pts.length < 4 || b <= a + 1e-4) return [];

  const xs: number[] = [];
  const ys: number[] = [];
  if (curveKind === 1 && pts.length >= 6) {
    const x0 = pts[0]!,
      y0 = pts[1]!,
      cx = pts[2]!,
      cy = pts[3]!,
      x2 = pts[4]!,
      y2 = pts[5]!;
    const steps = 28;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const m = 1 - t;
      xs.push(m * m * x0 + 2 * m * t * cx + t * t * x2);
      ys.push(m * m * y0 + 2 * m * t * cy + t * t * y2);
    }
  } else {
    for (let i = 0; i + 1 < pts.length; i += 2) {
      xs.push(pts[i]!);
      ys.push(pts[i + 1]!);
    }
  }
  const n = xs.length;
  if (n < 2) return [];

  const cum: number[] = [0];
  for (let i = 1; i < n; i++) {
    cum.push(cum[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, ys[i]! - ys[i - 1]!));
  }
  const total = cum[n - 1]!;
  if (total < 1e-3) return [];

  const dStart = a * total;
  const dEnd = b * total;
  const sampleAt = (dist: number): [number, number] => {
    if (dist <= 0) return [xs[0]!, ys[0]!];
    if (dist >= total) return [xs[n - 1]!, ys[n - 1]!];
    for (let i = 1; i < n; i++) {
      if (cum[i]! >= dist) {
        const seg = cum[i]! - cum[i - 1]!;
        const k = seg > 1e-6 ? (dist - cum[i - 1]!) / seg : 0;
        return [xs[i - 1]! + (xs[i]! - xs[i - 1]!) * k, ys[i - 1]! + (ys[i]! - ys[i - 1]!) * k];
      }
    }
    return [xs[n - 1]!, ys[n - 1]!];
  };

  const out: Array<[number, number]> = [sampleAt(dStart)];
  for (let i = 1; i < n - 1; i++) {
    const d = cum[i]!;
    if (d > dStart + 1e-3 && d < dEnd - 1e-3) {
      out.push([xs[i]!, ys[i]!]);
    }
  }
  out.push(sampleAt(dEnd));
  return out;
}

export type GrowArrowStyle = 'none' | 'triangle' | 'vee' | 'circle';

export interface EdgeGrowArrowOptions {
  arrowTarget?: GrowArrowStyle;
  arrowSource?: GrowArrowStyle;
  arrowSize?: number;
  arrowColor?: string;
}

/**
 * 渲染多种连线动画特效（dash-dot / dash / dot / comet / pulse / grow），支持正向、反向、双向对流与多粒子。
 */
export function renderEdgeAnimationEffect(
  ctx: CanvasRenderingContext2D,
  drawPts: Float32Array,
  curveKind: 0 | 1 | 2,
  anim: ResolvedEdgeAnimation,
  edgeFlowColor: string,
  flowPhase: number,
  tracePath: () => void,
  arrowOpts?: EdgeGrowArrowOptions
): void {
  const speed = anim.speed;
  const isReflow = anim.reflow === true || anim.direction === 'ping-pong' || anim.direction === 'round-trip';
  // 往返/回流周期：[0, 1) 为去程，[1, 2) 为回流返程（箭头同步反向指向起点）
  const roundCycle = (((flowPhase * 0.58 * speed) % 2) + 2) % 2;
  const isReturnLeg = isReflow && roundCycle >= 1;
  const legProgress = isReturnLeg ? roundCycle - 1 : roundCycle;
  const baseDirSign: 1 | -1 = anim.direction === 'reverse' ? -1 : 1;
  const dirSign: 1 | -1 = isReturnLeg ? (baseDirSign === 1 ? -1 : 1) : baseDirSign;

  const drawMovingArrows = (sign: 1 | -1, phaseT?: number) => {
    const count = Math.max(1, anim.packetCount);
    const aStyle: GrowArrowStyle =
      arrowOpts?.arrowTarget && arrowOpts.arrowTarget !== 'none' ? arrowOpts.arrowTarget : 'triangle';
    const aSize = Math.max(8, arrowOpts?.arrowSize ?? 11);
    const aColor = arrowOpts?.arrowColor ?? edgeFlowColor;
    for (let i = 0; i < count; i++) {
      const rawT =
        phaseT !== undefined ? (phaseT + i / count) % 1 : (((flowPhase * 0.68 * speed + i / count) % 1) + 1) % 1;
      const t = sign === 1 ? rawT : 1 - rawT;
      const clamped = Math.max(0.04, Math.min(0.96, t));
      const sampled = sampleEdgePointAndNormalAtT(drawPts, curveKind, clamped);
      if (!sampled) continue;
      const dx = Math.cos(sampled.angle) * sign;
      const dy = Math.sin(sampled.angle) * sign;
      const tipX = sampled.point.x + dx * (aSize * 0.45);
      const tipY = sampled.point.y + dy * (aSize * 0.45);
      const tailX = sampled.point.x - dx * (aSize * 0.55);
      const tailY = sampled.point.y - dy * (aSize * 0.55);
      ctx.globalAlpha = 0.96;
      drawArrowHead(ctx, tailX, tailY, tipX, tipY, aColor, aSize, aStyle);
    }
  };

  if (anim.effect === 'arrow-flow') {
    if (anim.direction === 'bidirectional' && !isReflow) {
      drawMovingArrows(1);
      drawMovingArrows(-1);
    } else if (isReflow) {
      const legProgress = isReturnLeg ? roundCycle - 1 : roundCycle;
      drawMovingArrows(dirSign, legProgress);
    } else {
      drawMovingArrows(dirSign);
    }
    return;
  }

  if (anim.effect === 'grow') {
    const progress = isReflow
      ? Math.min(1, (isReturnLeg ? roundCycle - 1 : roundCycle) / 0.85)
      : computeGrowProgress(flowPhase, speed);
    const drawSegment = (tStart: number, tEnd: number, headAtEnd: boolean, arrowStyle: GrowArrowStyle = 'none') => {
      const segPts = samplePartialEdgePolyline(drawPts, curveKind, tStart, tEnd);
      if (segPts.length < 2) return;
      const traceSeg = () => {
        ctx.beginPath();
        ctx.moveTo(segPts[0]![0], segPts[0]![1]);
        for (let i = 1; i < segPts.length; i++) {
          ctx.lineTo(segPts[i]![0], segPts[i]![1]);
        }
      };
      // 1) 已到达段外发光
      ctx.strokeStyle = edgeFlowColor;
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = 8.6;
      traceSeg();
      ctx.stroke();
      // 2) 已到达段加粗高亮核心线
      ctx.globalAlpha = 0.96;
      ctx.lineWidth = 4.4;
      traceSeg();
      ctx.stroke();
      // 3) 内部细亮芯
      ctx.strokeStyle = '#FFFFFF';
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 1.5;
      traceSeg();
      ctx.stroke();
      // 4) 前沿推进先锋光头 + 随动生长箭头（支持回流翻转指向起点）
      const tip = headAtEnd ? segPts[segPts.length - 1]! : segPts[0]!;
      const prevTip = headAtEnd ? segPts[segPts.length - 2]! : segPts[1]!;
      const arrivedBoost = progress >= 0.99 ? 1.2 : 1;
      ctx.fillStyle = edgeFlowColor;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(tip[0], tip[1], 7.6 * arrivedBoost, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(tip[0], tip[1], 3.6 * arrivedBoost, 0, Math.PI * 2);
      ctx.fill();

      if (arrowStyle !== 'none' && progress > 0.03) {
        const growScale = Math.min(1, progress / 0.14);
        const aSize = Math.max(4, (arrowOpts?.arrowSize ?? 11) * growScale);
        ctx.globalAlpha = Math.min(1, progress / 0.12);
        drawArrowHead(
          ctx,
          prevTip[0],
          prevTip[1],
          tip[0],
          tip[1],
          arrowOpts?.arrowColor ?? edgeFlowColor,
          aSize,
          arrowStyle
        );
      }
    };

    const defaultArrow: GrowArrowStyle =
      arrowOpts?.arrowTarget && arrowOpts.arrowTarget !== 'none' ? arrowOpts.arrowTarget : 'triangle';
    const revArrow: GrowArrowStyle =
      arrowOpts?.arrowSource && arrowOpts.arrowSource !== 'none' ? arrowOpts.arrowSource : defaultArrow;

    if (anim.direction === 'bidirectional' && !isReflow) {
      const halfP = progress * 0.5;
      drawSegment(0, halfP, true, arrowOpts?.arrowTarget ?? 'none');
      drawSegment(1 - halfP, 1, false, revArrow);
    } else if (dirSign === -1) {
      drawSegment(1 - progress, 1, false, isReflow ? defaultArrow : revArrow);
    } else {
      drawSegment(0, progress, true, isReflow ? defaultArrow : (arrowOpts?.arrowTarget ?? 'none'));
    }
    return;
  }

  if (anim.effect === 'pulse') {
    const wave = 0.5 + 0.5 * Math.sin(flowPhase * 4.6 * speed);
    ctx.strokeStyle = edgeFlowColor;
    ctx.globalAlpha = 0.2 + wave * 0.42;
    ctx.lineWidth = 6.5 + wave * 5.2;
    tracePath();
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.globalAlpha = 0.35 + wave * 0.55;
    ctx.lineWidth = 1.6 + wave * 1.4;
    tracePath();
    ctx.stroke();
    return;
  }

  if (anim.effect === 'dash-dot' || anim.effect === 'dash') {
    ctx.fillStyle = '#FFFFFF';
    ctx.globalAlpha = 0.92;
    const dashOffset = isReflow
      ? (isReturnLeg ? 1 - legProgress : legProgress) * 180 * baseDirSign
      : flowPhase * 52 * speed * dirSign;
    drawCenteredFlowDashes(ctx, drawPts, curveKind, 10, 14, dashOffset, 1.05);
    if (anim.direction === 'bidirectional' && !isReflow) {
      ctx.globalAlpha = 0.58;
      drawCenteredFlowDashes(ctx, drawPts, curveKind, 8, 16, -flowPhase * 52 * speed + 8, 0.85);
    }
  }

  const drawPackets = (sign: 1 | -1, isComet: boolean, phaseT?: number) => {
    const count = anim.packetCount;
    for (let i = 0; i < count; i++) {
      const rawT = phaseT !== undefined ? (phaseT + i / count) % 1 : (flowPhase * 0.72 * speed + i / count) % 1;
      const headT = sign === 1 ? rawT : 1 - rawT;

      if (isComet) {
        const tailSteps = 8;
        const tailSpan = 0.16;
        for (let s = tailSteps; s >= 1; s--) {
          const frac = s / tailSteps;
          const sampleT = headT - sign * tailSpan * frac;
          if (sampleT < 0 || sampleT > 1) continue;
          const pt = sampleEdgePointAtT(curveKind, drawPts, sampleT);
          if (!pt) continue;
          const radius = Math.max(1.2, 4.4 * (1 - frac * 0.78));
          ctx.fillStyle = edgeFlowColor;
          ctx.globalAlpha = (1 - frac) * 0.52;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, radius * 1.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const packetPt = sampleEdgePointAtT(curveKind, drawPts, headT);
      if (!packetPt) continue;
      ctx.fillStyle = edgeFlowColor;
      ctx.globalAlpha = isComet ? 0.56 : 0.45;
      ctx.beginPath();
      ctx.arc(packetPt.x, packetPt.y, isComet ? 7.8 : 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(packetPt.x, packetPt.y, isComet ? 3.8 : 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  if (anim.effect === 'dash-dot' || anim.effect === 'dot') {
    if (anim.direction === 'bidirectional' && !isReflow) {
      drawPackets(1, false);
      drawPackets(-1, false);
    } else {
      drawPackets(dirSign, false, isReflow ? legProgress : undefined);
    }
  } else if (anim.effect === 'comet') {
    if (anim.direction === 'bidirectional' && !isReflow) {
      drawPackets(1, true);
      drawPackets(-1, true);
    } else {
      drawPackets(dirSign, true, isReflow ? legProgress : undefined);
    }
  }
}

/**
 * 计算节点本体变换（breathe 缩放呼吸 / shake 告警抖动）。
 */
export function computeNodeAnimationTransform(
  anim: ResolvedNodeAnimation | null,
  flowPhase: number
): { offsetX: number; offsetY: number; scale: number } {
  if (!anim || !anim.enabled) return { offsetX: 0, offsetY: 0, scale: 1 };
  if (anim.effect === 'breathe') {
    const wave = Math.sin(flowPhase * 3.6 * anim.speed);
    return { offsetX: 0, offsetY: 0, scale: 1 + wave * 0.036 * anim.intensity };
  }
  if (anim.effect === 'shake') {
    const offsetX = Math.sin(flowPhase * 28 * anim.speed) * 3.2 * anim.intensity;
    return { offsetX, offsetY: 0, scale: 1 };
  }
  return { offsetX: 0, offsetY: 0, scale: 1 };
}

/**
 * 渲染节点外围动效（pulse / ripple / rotate-ring / breathe-glow / shake-glow）。
 */
export function renderNodeAnimationHalo(
  ctx: CanvasRenderingContext2D,
  bounds: Rect,
  anim: ResolvedNodeAnimation,
  color: string,
  flowPhase: number
): void {
  const speed = anim.speed;
  const intensity = anim.intensity;

  ctx.save();
  if (anim.effect === 'ripple') {
    for (let ring = 0; ring < 2; ring++) {
      const progress = (flowPhase * 0.85 * speed + ring * 0.5) % 1;
      const expand = 2 + progress * 16 * intensity;
      const alpha = (1 - progress) * 0.72;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.2, (2.8 - progress * 1.4) * intensity);
      ctx.globalAlpha = alpha;
      drawRoundRectPath(
        ctx,
        {
          x: bounds.x - expand,
          y: bounds.y - expand,
          width: bounds.width + expand * 2,
          height: bounds.height + expand * 2,
        },
        10 + expand * 0.45
      );
      ctx.stroke();
    }
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = 2.4;
    drawRoundRectPath(ctx, bounds, 8);
    ctx.stroke();
  } else if (anim.effect === 'rotate-ring') {
    const pad = 5;
    const outer: Rect = {
      x: bounds.x - pad,
      y: bounds.y - pad,
      width: bounds.width + pad * 2,
      height: bounds.height + pad * 2,
    };
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 2;
    drawRoundRectPath(ctx, outer, 12);
    ctx.stroke();

    ctx.globalAlpha = 0.94;
    ctx.lineWidth = 2.8 * Math.min(1.4, intensity);
    ctx.lineCap = 'round';
    ctx.setLineDash([18, 12]);
    ctx.lineDashOffset = -flowPhase * 58 * speed;
    drawRoundRectPath(ctx, outer, 12);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (anim.effect === 'breathe') {
    const wave = 0.5 + 0.5 * Math.sin(flowPhase * 3.6 * speed);
    const pad = 3 + wave * 3 * intensity;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.2 + wave * 2.2 * intensity;
    ctx.globalAlpha = 0.35 + wave * 0.45;
    drawRoundRectPath(
      ctx,
      {
        x: bounds.x - pad,
        y: bounds.y - pad,
        width: bounds.width + pad * 2,
        height: bounds.height + pad * 2,
      },
      11
    );
    ctx.stroke();
  } else if (anim.effect === 'shake') {
    const pad = 3.5;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.4 * Math.min(1.4, intensity);
    ctx.globalAlpha = 0.85;
    drawRoundRectPath(
      ctx,
      {
        x: bounds.x - pad,
        y: bounds.y - pad,
        width: bounds.width + pad * 2,
        height: bounds.height + pad * 2,
      },
      10
    );
    ctx.stroke();
  } else {
    // pulse（默认）
    const pulse = 0.5 + 0.5 * Math.sin(flowPhase * 5.2 * speed);
    const pad = 4 + pulse * 2.5 * intensity;
    ctx.strokeStyle = color;
    ctx.lineWidth = 4.8 + pulse * 2.2 * intensity;
    ctx.globalAlpha = 0.55 + pulse * 0.4;
    drawRoundRectPath(
      ctx,
      {
        x: bounds.x - pad,
        y: bounds.y - pad,
        width: bounds.width + pad * 2,
        height: bounds.height + pad * 2,
      },
      11
    );
    ctx.stroke();
    ctx.globalAlpha = 0.96;
    ctx.lineWidth = 3.2;
    drawRoundRectPath(ctx, bounds, 8);
    ctx.stroke();
  }
  ctx.restore();
}
