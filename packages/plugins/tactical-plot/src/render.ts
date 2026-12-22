import type { Point, Rect } from '@nova-cbb/topo-core';
import {
  computeAttackArrowControlPoint,
  evalQuadBezier,
  evalQuadBezierTangent,
  getTacticalPlotBounds,
  getTacticalPlotHandles,
} from './geometry';
import {
  resolveTacticalFactionTheme,
  type TacticalFactionTheme,
  type TacticalPlotDraft,
  type TacticalPlotItem,
} from './types';

/** 零 DOM Canvas2D 结构化绘图接口（兼容浏览器 CanvasRenderingContext2D、OffscreenCanvas 与 Node 测试桩） */
export interface TacticalCanvas2DLike {
  save(): void;
  restore(): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  arcTo?(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number, counterclockwise?: boolean): void;
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void;
  roundRect?(x: number, y: number, w: number, h: number, radii?: number | number[]): void;
  rect?(x: number, y: number, w: number, h: number): void;
  fill(): void;
  stroke(): void;
  setLineDash(segments: number[]): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): { width: number };
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): {
    addColorStop(offset: number, color: string): void;
  };
  setTransform?(a: number, b: number, c: number, d: number, e: number, f: number): void;
  translate?(x: number, y: number): void;
  scale?(x: number, y: number): void;
  globalAlpha: number;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  lineDashOffset: number;
  shadowColor: string;
  shadowBlur: number;
  font: string;
  textAlign: string;
  textBaseline: string;
}

export interface RenderTacticalPlotsArgs {
  ctx: TacticalCanvas2DLike;
  plots: readonly TacticalPlotItem[];
  draft: TacticalPlotDraft | null;
  selectedPlotId: string | null;
  hoverPlotId: string | null;
  zoom: number;
  dpr?: number;
  flowPhase: number;
  includeOverlays: boolean;
  isLightTheme: boolean;
  is25D?: boolean;
  projectWorldToScreen?: (wx: number, wy: number, wz?: number) => Point;
}

function drawRoundRectPath(ctx: TacticalCanvas2DLike, rect: Rect, r: number): void {
  const { x, y, width: w, height: h } = rect;
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
    return;
  }
  if (typeof ctx.arcTo === 'function' && rad > 0) {
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
    return;
  }
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

function withUprightBillboard(
  ctx: TacticalCanvas2DLike,
  origin: Point,
  args: Pick<RenderTacticalPlotsArgs, 'is25D' | 'projectWorldToScreen' | 'dpr' | 'zoom'>,
  fn: () => void
): void {
  if (
    args.is25D &&
    args.projectWorldToScreen &&
    typeof ctx.setTransform === 'function' &&
    typeof ctx.translate === 'function' &&
    typeof ctx.scale === 'function'
  ) {
    const scr = args.projectWorldToScreen(origin.x, origin.y, 0);
    const dpr = args.dpr ?? 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.translate(scr.x, scr.y);
    ctx.scale(args.zoom, args.zoom);
    ctx.translate(-origin.x, -origin.y);
    fn();
    ctx.restore();
    return;
  }
  fn();
}

function drawTacticalLabelPill(
  ctx: TacticalCanvas2DLike,
  text: string,
  cx: number,
  cy: number,
  theme: TacticalFactionTheme,
  fontSize: number,
  isLightTheme: boolean
): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  ctx.save();
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  const textW = ctx.measureText(trimmed).width;
  const padX = 9;
  const h = fontSize + 10;
  const w = textW + padX * 2;
  const x = cx - w * 0.5;
  const y = cy - h * 0.5;

  ctx.fillStyle = isLightTheme ? 'rgba(255, 255, 255, 0.94)' : theme.badgeBg;
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 1.4;
  drawRoundRectPath(ctx, { x, y, width: w, height: h }, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isLightTheme ? theme.primary : theme.badgeText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(trimmed, cx, cy + 0.5);
  ctx.restore();
}

function computeAttackArrowOutline(p0: Point, p1: Point): {
  pc: Point;
  neckPt: Point;
  polygon: Point[];
} | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 12) return null;

  const pc = computeAttackArrowControlPoint(p0, p1);
  const tailHalfW = Math.max(3, Math.min(dist * 0.022, 7));
  const neckHalfW = Math.max(9, Math.min(dist * 0.062, 20));
  const headHalfW = neckHalfW * 2.05;
  const headLen = Math.max(20, Math.min(dist * 0.22, 46));
  const neckT = Math.max(0.55, 1 - headLen / Math.max(dist, 1));

  const samples = 18;
  const leftSide: Point[] = [];
  const rightSide: Point[] = [];

  for (let i = 0; i <= samples; i++) {
    const t = (i / samples) * neckT;
    const pt = evalQuadBezier(p0, pc, p1, t);
    const tan = evalQuadBezierTangent(p0, pc, p1, t);
    const tLen = Math.hypot(tan.x, tan.y) || 1;
    const nx = -tan.y / tLen;
    const ny = tan.x / tLen;
    const progress = i / samples;
    const halfW = tailHalfW + (neckHalfW - tailHalfW) * Math.pow(progress, 1.15);
    leftSide.push({ x: pt.x + nx * halfW, y: pt.y + ny * halfW });
    rightSide.push({ x: pt.x - nx * halfW, y: pt.y - ny * halfW });
  }

  const neckPt = evalQuadBezier(p0, pc, p1, neckT);
  const headTan = evalQuadBezierTangent(p0, pc, p1, 1);
  const hLen = Math.hypot(headTan.x, headTan.y) || 1;
  const hnx = -headTan.y / hLen;
  const hny = headTan.x / hLen;
  const leftWing = { x: neckPt.x + hnx * headHalfW, y: neckPt.y + hny * headHalfW };
  const rightWing = { x: neckPt.x - hnx * headHalfW, y: neckPt.y - hny * headHalfW };

  const polygon: Point[] = [...leftSide, leftWing, p1, rightWing];
  for (let i = rightSide.length - 1; i >= 0; i--) polygon.push(rightSide[i]!);
  return { pc, neckPt, polygon };
}

function drawAttackArrow(
  ctx: TacticalCanvas2DLike,
  p0: Point,
  p1: Point,
  theme: TacticalFactionTheme,
  item: Pick<TacticalPlotItem, 'label' | 'style'>,
  flowPhase: number,
  isLightTheme: boolean
): void {
  const outline = computeAttackArrowOutline(p0, p1);
  if (!outline) return;
  const { pc, neckPt, polygon } = outline;

  ctx.save();
  const grad = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
  const fillAlpha = item.style?.fillOpacity ?? 0.58;
  grad.addColorStop(0, `${theme.primary}28`);
  grad.addColorStop(0.55, `${theme.primary}88`);
  grad.addColorStop(1, theme.primary);

  ctx.beginPath();
  ctx.moveTo(polygon[0]!.x, polygon[0]!.y);
  for (let i = 1; i < polygon.length; i++) ctx.lineTo(polygon[i]!.x, polygon[i]!.y);
  ctx.closePath();

  ctx.globalAlpha = Math.max(0.25, Math.min(1, fillAlpha + 0.25));
  ctx.fillStyle = grad;
  ctx.shadowColor = theme.glow;
  ctx.shadowBlur = 14;
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = theme.secondary;
  ctx.lineWidth = item.style?.strokeWidth ?? 1.8;
  if (item.style?.dashed) ctx.setLineDash([8, 5]);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.setLineDash([]);

  if (item.style?.animated) {
    ctx.strokeStyle = '#FFFFFF';
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.setLineDash([10, 12]);
    ctx.lineDashOffset = -flowPhase * 42;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo(pc.x, pc.y, neckPt.x, neckPt.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();

  if (item.label) {
    const mid = evalQuadBezier(p0, pc, p1, 0.48);
    drawTacticalLabelPill(ctx, item.label, mid.x, mid.y - 18, theme, item.style?.fontSize ?? 12.5, isLightTheme);
  }
}

function drawStraightArrow(
  ctx: TacticalCanvas2DLike,
  p0: Point,
  p1: Point,
  theme: TacticalFactionTheme,
  item: Pick<TacticalPlotItem, 'label' | 'style'>,
  flowPhase: number,
  isLightTheme: boolean
): void {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 6) return;

  const ang = Math.atan2(dy, dx);
  const sw = item.style?.strokeWidth ?? 3.2;
  const headLen = Math.max(14, sw * 4.8);
  const ux = dx / dist;
  const uy = dy / dist;
  const shaftEndX = p1.x - ux * headLen * 0.78;
  const shaftEndY = p1.y - uy * headLen * 0.78;

  ctx.save();
  ctx.strokeStyle = theme.primary;
  ctx.fillStyle = theme.primary;
  ctx.lineWidth = sw;
  ctx.lineCap = 'round';
  ctx.shadowColor = theme.glow;
  ctx.shadowBlur = 8;

  if (item.style?.dashed || item.style?.animated) {
    ctx.setLineDash([10, 6]);
    if (item.style?.animated) ctx.lineDashOffset = -flowPhase * 34;
  }
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(shaftEndX, shaftEndY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p1.x - headLen * Math.cos(ang - 0.42), p1.y - headLen * Math.sin(ang - 0.42));
  ctx.lineTo(p1.x - headLen * 0.72 * ux, p1.y - headLen * 0.72 * uy);
  ctx.lineTo(p1.x - headLen * Math.cos(ang + 0.42), p1.y - headLen * Math.sin(ang + 0.42));
  ctx.closePath();
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.arc(p0.x, p0.y, Math.max(3.5, sw * 1.15), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (item.label) {
    drawTacticalLabelPill(
      ctx,
      item.label,
      (p0.x + p1.x) * 0.5,
      (p0.y + p1.y) * 0.5 - 16,
      theme,
      item.style?.fontSize ?? 12,
      isLightTheme
    );
  }
}

function drawTacticalEllipse(
  ctx: TacticalCanvas2DLike,
  p0: Point,
  p1: Point,
  theme: TacticalFactionTheme,
  item: Pick<TacticalPlotItem, 'label' | 'style'>,
  flowPhase: number,
  isLightTheme: boolean
): void {
  const cx = (p0.x + p1.x) * 0.5;
  const cy = (p0.y + p1.y) * 0.5;
  const rx = Math.max(8, Math.abs(p1.x - p0.x) * 0.5);
  const ry = Math.max(8, Math.abs(p1.y - p0.y) * 0.5);

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = theme.primary;
  ctx.globalAlpha = item.style?.fillOpacity ?? 0.14;
  ctx.fill();

  ctx.globalAlpha = 0.92;
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = item.style?.strokeWidth ?? 2.2;
  ctx.shadowColor = theme.glow;
  ctx.shadowBlur = 10;
  if (item.style?.dashed !== false) {
    ctx.setLineDash([9, 5]);
    if (item.style?.animated) ctx.lineDashOffset = -flowPhase * 24;
  }
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.shadowBlur = 0;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 1.6;
  const tick = 7;
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry - tick); ctx.lineTo(cx, cy - ry + tick);
  ctx.moveTo(cx, cy + ry - tick); ctx.lineTo(cx, cy + ry + tick);
  ctx.moveTo(cx - rx - tick, cy); ctx.lineTo(cx - rx + tick, cy);
  ctx.moveTo(cx + rx - tick, cy); ctx.lineTo(cx + rx + tick, cy);
  ctx.stroke();
  ctx.restore();

  if (item.label) {
    drawTacticalLabelPill(ctx, item.label, cx, cy - ry - 14, theme, item.style?.fontSize ?? 12.5, isLightTheme);
  }
}

function drawTacticalRect(
  ctx: TacticalCanvas2DLike,
  p0: Point,
  p1: Point,
  theme: TacticalFactionTheme,
  item: Pick<TacticalPlotItem, 'label' | 'style'>,
  flowPhase: number,
  isLightTheme: boolean
): void {
  const x = Math.min(p0.x, p1.x);
  const y = Math.min(p0.y, p1.y);
  const w = Math.max(16, Math.abs(p1.x - p0.x));
  const h = Math.max(16, Math.abs(p1.y - p0.y));

  ctx.save();
  drawRoundRectPath(ctx, { x, y, width: w, height: h }, 8);
  ctx.fillStyle = theme.primary;
  ctx.globalAlpha = item.style?.fillOpacity ?? 0.12;
  ctx.fill();

  ctx.globalAlpha = 0.88;
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = item.style?.strokeWidth ?? 2;
  if (item.style?.dashed !== false) {
    ctx.setLineDash([8, 5]);
    if (item.style?.animated) ctx.lineDashOffset = -flowPhase * 22;
  }
  ctx.stroke();
  ctx.setLineDash([]);

  const cLen = Math.min(16, w * 0.25, h * 0.25);
  ctx.strokeStyle = theme.secondary;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y + cLen); ctx.lineTo(x, y); ctx.lineTo(x + cLen, y);
  ctx.moveTo(x + w - cLen, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + cLen);
  ctx.moveTo(x + w, y + h - cLen); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - cLen, y + h);
  ctx.moveTo(x + cLen, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - cLen);
  ctx.stroke();
  ctx.restore();

  if (item.label) {
    drawTacticalLabelPill(ctx, item.label, x + w * 0.5, y - 14, theme, item.style?.fontSize ?? 12.5, isLightTheme);
  }
}

function drawTacticalFlag(
  ctx: TacticalCanvas2DLike,
  origin: Point,
  theme: TacticalFactionTheme,
  item: Pick<TacticalPlotItem, 'label' | 'style'>,
  flowPhase: number,
  isLightTheme: boolean
): void {
  const s = item.style?.scale ?? 1;
  const x = origin.x;
  const y = origin.y;

  ctx.save();
  if (item.style?.animated) {
    const wave = (flowPhase * 0.9) % 1;
    ctx.strokeStyle = theme.primary;
    ctx.globalAlpha = (1 - wave) * 0.65;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y, (10 + wave * 18) * s, (4.5 + wave * 8) * s, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.globalAlpha = 0.28;
  ctx.fillStyle = theme.primary;
  ctx.beginPath();
  ctx.ellipse(x, y, 12 * s, 5 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.ellipse(x, y, 8 * s, 3.4 * s, 0, 0, Math.PI * 2);
  ctx.stroke();

  const poleTopY = y - 48 * s;
  ctx.strokeStyle = isLightTheme ? '#334155' : '#E2E8F0';
  ctx.lineWidth = 2.6 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, poleTopY);
  ctx.stroke();

  ctx.fillStyle = theme.secondary;
  ctx.beginPath();
  ctx.arc(x, poleTopY - 2 * s, 3.2 * s, 0, Math.PI * 2);
  ctx.fill();

  const waveOffset = item.style?.animated ? Math.sin(flowPhase * 5.2) * 2.6 * s : 0;
  const flagW = 36 * s;
  const flagH = 22 * s;
  const grad = ctx.createLinearGradient(x, poleTopY, x + flagW, poleTopY + flagH);
  grad.addColorStop(0, theme.primary);
  grad.addColorStop(1, theme.secondary);

  ctx.shadowColor = theme.glow;
  ctx.shadowBlur = 10;
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x + 1.5 * s, poleTopY + 1 * s);
  ctx.quadraticCurveTo(x + flagW * 0.5, poleTopY - 3 * s + waveOffset, x + flagW, poleTopY + 2 * s - waveOffset * 0.6);
  ctx.lineTo(x + flagW * 0.78, poleTopY + flagH * 0.5 + waveOffset * 0.3);
  ctx.lineTo(x + flagW, poleTopY + flagH - 1 * s - waveOffset * 0.6);
  ctx.quadraticCurveTo(x + flagW * 0.5, poleTopY + flagH - 4 * s + waveOffset, x + 1.5 * s, poleTopY + flagH);
  ctx.closePath();
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#FFFFFF';
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 1.1 * s;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  ctx.arc(x + flagW * 0.34, poleTopY + flagH * 0.48, 2.8 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (item.label) {
    drawTacticalLabelPill(ctx, item.label, x + 6 * s, y + 18 * s, theme, item.style?.fontSize ?? 12, isLightTheme);
  }
}

function drawTacticalMarker(
  ctx: TacticalCanvas2DLike,
  origin: Point,
  theme: TacticalFactionTheme,
  item: Pick<TacticalPlotItem, 'label' | 'style'>,
  flowPhase: number,
  isLightTheme: boolean
): void {
  const s = item.style?.scale ?? 1;
  const r = 18 * s;
  const x = origin.x;
  const y = origin.y;
  const icon = item.style?.markerIcon ?? 'target';

  ctx.save();
  if (item.style?.animated) {
    const wave = (flowPhase * 0.85) % 1;
    ctx.strokeStyle = theme.primary;
    ctx.globalAlpha = (1 - wave) * 0.6;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r + wave * 20 * s, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.globalAlpha = 0.94;
  ctx.shadowColor = theme.glow;
  ctx.shadowBlur = 12;
  ctx.fillStyle = isLightTheme ? '#FFFFFF' : theme.badgeBg;
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = isLightTheme ? theme.primary : '#FFFFFF';
  ctx.fillStyle = isLightTheme ? theme.primary : '#FFFFFF';
  ctx.lineWidth = 1.9 * s;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (icon === 'shield') {
    ctx.beginPath();
    ctx.moveTo(x, y - 9 * s);
    ctx.lineTo(x + 8 * s, y - 5.5 * s);
    ctx.lineTo(x + 6.8 * s, y + 3.2 * s);
    ctx.quadraticCurveTo(x, y + 10.5 * s, x, y + 10.5 * s);
    ctx.quadraticCurveTo(x, y + 10.5 * s, x - 6.8 * s, y + 3.2 * s);
    ctx.lineTo(x - 8 * s, y - 5.5 * s);
    ctx.closePath();
    ctx.stroke();
  } else if (icon === 'breach') {
    ctx.beginPath();
    ctx.moveTo(x + 2 * s, y - 9.5 * s);
    ctx.lineTo(x - 6 * s, y + 1 * s);
    ctx.lineTo(x + 0.5 * s, y + 1 * s);
    ctx.lineTo(x - 2 * s, y + 9.5 * s);
    ctx.lineTo(x + 6 * s, y - 1 * s);
    ctx.lineTo(x - 0.5 * s, y - 1 * s);
    ctx.closePath();
    ctx.fill();
  } else if (icon === 'hq') {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? 9.5 * s : 4.2 * s;
      const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
      const px = x + Math.cos(a) * rad;
      const py = y + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(x, y, 6.5 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 10.5 * s, y); ctx.lineTo(x - 4 * s, y);
    ctx.moveTo(x + 4 * s, y); ctx.lineTo(x + 10.5 * s, y);
    ctx.moveTo(x, y - 10.5 * s); ctx.lineTo(x, y - 4 * s);
    ctx.moveTo(x, y + 4 * s); ctx.lineTo(x, y + 10.5 * s);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 2 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  if (item.label) {
    drawTacticalLabelPill(ctx, item.label, x, y + r + 15 * s, theme, item.style?.fontSize ?? 12, isLightTheme);
  }
}

function drawFreehand(
  ctx: TacticalCanvas2DLike,
  points: readonly Point[],
  theme: TacticalFactionTheme,
  item: Pick<TacticalPlotItem, 'label' | 'style'>,
  flowPhase: number,
  isLightTheme: boolean
): void {
  if (points.length < 2) return;
  ctx.save();
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = item.style?.strokeWidth ?? 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = theme.glow;
  ctx.shadowBlur = 6;
  if (item.style?.dashed) {
    ctx.setLineDash([8, 5]);
    if (item.style?.animated) ctx.lineDashOffset = -flowPhase * 28;
  }
  ctx.beginPath();
  ctx.moveTo(points[0]!.x, points[0]!.y);
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i]!.x + points[i + 1]!.x) * 0.5;
    const midY = (points[i]!.y + points[i + 1]!.y) * 0.5;
    ctx.quadraticCurveTo(points[i]!.x, points[i]!.y, midX, midY);
  }
  const last = points[points.length - 1]!;
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  if (item.label) {
    drawTacticalLabelPill(ctx, item.label, points[0]!.x, points[0]!.y - 16, theme, item.style?.fontSize ?? 12, isLightTheme);
  }
}

function drawTacticalText(
  ctx: TacticalCanvas2DLike,
  origin: Point,
  theme: TacticalFactionTheme,
  item: Pick<TacticalPlotItem, 'label' | 'style'>,
  isLightTheme: boolean
): void {
  const text = (item.label ?? '态势标注').trim() || '态势标注';
  const s = item.style?.scale ?? 1;
  const fontSize = (item.style?.fontSize ?? 13) * s;
  ctx.save();
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  const tw = ctx.measureText(text).width;
  const h = fontSize + 14 * s;
  const w = tw + 26 * s;
  const x = origin.x - w * 0.5;
  const y = origin.y - h * 0.5;

  ctx.fillStyle = isLightTheme ? 'rgba(255, 255, 255, 0.95)' : 'rgba(15, 23, 42, 0.92)';
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 1.6 * s;
  ctx.shadowColor = theme.glow;
  ctx.shadowBlur = 10;
  drawRoundRectPath(ctx, { x, y, width: w, height: h }, 7 * s);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = theme.primary;
  drawRoundRectPath(ctx, { x: x + 3 * s, y: y + 4 * s, width: 4 * s, height: h - 8 * s }, 2 * s);
  ctx.fill();

  ctx.fillStyle = isLightTheme ? '#0F172A' : '#F8FAFC';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 13 * s, origin.y + 0.5);
  ctx.restore();
}

function drawSinglePlot(
  ctx: TacticalCanvas2DLike,
  item: Pick<TacticalPlotItem, 'kind' | 'faction' | 'points' | 'label' | 'style'>,
  args: RenderTacticalPlotsArgs
): void {
  const pts = item.points;
  if (pts.length === 0) return;
  const theme = resolveTacticalFactionTheme(item.faction, item.style?.color);
  const { flowPhase, isLightTheme } = args;

  switch (item.kind) {
    case 'attack-arrow':
      if (pts.length >= 2) drawAttackArrow(ctx, pts[0]!, pts[1]!, theme, item, flowPhase, isLightTheme);
      break;
    case 'arrow':
      if (pts.length >= 2) drawStraightArrow(ctx, pts[0]!, pts[1]!, theme, item, flowPhase, isLightTheme);
      break;
    case 'ellipse':
      if (pts.length >= 2) drawTacticalEllipse(ctx, pts[0]!, pts[1]!, theme, item, flowPhase, isLightTheme);
      break;
    case 'rect':
      if (pts.length >= 2) drawTacticalRect(ctx, pts[0]!, pts[1]!, theme, item, flowPhase, isLightTheme);
      break;
    case 'flag':
      withUprightBillboard(ctx, pts[0]!, args, () => drawTacticalFlag(ctx, pts[0]!, theme, item, flowPhase, isLightTheme));
      break;
    case 'marker':
      withUprightBillboard(ctx, pts[0]!, args, () => drawTacticalMarker(ctx, pts[0]!, theme, item, flowPhase, isLightTheme));
      break;
    case 'freehand':
      drawFreehand(ctx, pts, theme, item, flowPhase, isLightTheme);
      break;
    case 'text':
      withUprightBillboard(ctx, pts[0]!, args, () => drawTacticalText(ctx, pts[0]!, theme, item, isLightTheme));
      break;
  }
}

export function renderTacticalPlots(args: RenderTacticalPlotsArgs): void {
  const { ctx, plots, draft, selectedPlotId, hoverPlotId, zoom, includeOverlays } = args;
  if (plots.length === 0 && !draft) return;

  const invZ = 1 / Math.max(zoom, 0.08);

  for (let i = 0; i < plots.length; i++) {
    const plot = plots[i]!;
    if (plot.visible === false) continue;
    drawSinglePlot(ctx, plot, args);

    if (includeOverlays && (plot.id === selectedPlotId || plot.id === hoverPlotId)) {
      const isSelected = plot.id === selectedPlotId;
      const bounds = getTacticalPlotBounds(plot);
      const pad = 6 * invZ;
      const isPointBillboard = plot.kind === 'flag' || plot.kind === 'marker' || plot.kind === 'text';
      const drawSelectionBox = () => {
        ctx.save();
        ctx.strokeStyle = isSelected ? (plot.locked ? '#F59E0B' : '#38BDF8') : 'rgba(148, 163, 184, 0.72)';
        ctx.lineWidth = (isSelected ? 1.8 : 1.2) * invZ;
        ctx.setLineDash([5 * invZ, 4 * invZ]);
        drawRoundRectPath(
          ctx,
          {
            x: bounds.x - pad,
            y: bounds.y - pad,
            width: bounds.width + pad * 2,
            height: bounds.height + pad * 2,
          },
          6 * invZ
        );
        ctx.stroke();
        ctx.setLineDash([]);

        if (isSelected) {
          const handles = getTacticalPlotHandles(plot);
          const hr = 5.5 * invZ;
          for (const h of handles) {
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#0284C7';
            ctx.lineWidth = 2 * invZ;
            ctx.beginPath();
            ctx.arc(h.x, h.y, hr, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }
        ctx.restore();
      };

      if (isPointBillboard && plot.points[0]) {
        withUprightBillboard(ctx, plot.points[0], args, drawSelectionBox);
      } else {
        drawSelectionBox();
      }
    }
  }

  if (draft && draft.points.length > 0) {
    ctx.save();
    ctx.globalAlpha = 0.85;
    drawSinglePlot(ctx, draft, args);
    ctx.restore();
  }
}

function escapeXml(raw: string): string {
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 零 DOM 矢量 SVG 导出：将战术标绘序列化为安全转义的 <g> 图层，实现画布渲染与无头 SVG 导出一致 */
export function renderTacticalPlotsToSvg(
  plots: readonly TacticalPlotItem[],
  opts?: { isLightTheme?: boolean }
): string {
  const visible = plots.filter(p => p.visible !== false && p.points.length > 0);
  if (visible.length === 0) return '';
  const isLight = opts?.isLightTheme ?? false;
  const parts: string[] = ['  <g id="layer-tactical-plots">'];

  const svgLabel = (text: string | undefined, cx: number, cy: number, theme: TacticalFactionTheme, fontSize = 12.5) => {
    const t = text?.trim();
    if (!t) return '';
    const w = Math.max(44, t.length * fontSize * 0.95 + 20);
    const h = fontSize + 10;
    const bg = isLight ? 'rgba(255,255,255,0.94)' : theme.badgeBg;
    const fg = isLight ? theme.primary : theme.badgeText;
    return `<rect x="${(cx - w * 0.5).toFixed(1)}" y="${(cy - h * 0.5).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="6" fill="${escapeXml(bg)}" stroke="${escapeXml(theme.primary)}" stroke-width="1.4"/><text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" fill="${escapeXml(fg)}" font-size="${fontSize}" font-weight="600" text-anchor="middle" dominant-baseline="central">${escapeXml(t)}</text>`;
  };

  for (const plot of visible) {
    const theme = resolveTacticalFactionTheme(plot.faction, plot.style?.color);
    const pts = plot.points;
    const dash = plot.style?.dashed ? ' stroke-dasharray="8,5"' : '';
    if (plot.kind === 'attack-arrow' && pts.length >= 2) {
      const outline = computeAttackArrowOutline(pts[0]!, pts[1]!);
      if (!outline) continue;
      const d = outline.polygon
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' ') + ' Z';
      const mid = evalQuadBezier(pts[0]!, outline.pc, pts[1]!, 0.48);
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><path d="${d}" fill="${escapeXml(theme.primary)}" fill-opacity="${(plot.style?.fillOpacity ?? 0.58).toFixed(2)}" stroke="${escapeXml(theme.secondary)}" stroke-width="${(plot.style?.strokeWidth ?? 1.8).toFixed(1)}"${dash}/>${svgLabel(plot.label, mid.x, mid.y - 18, theme, plot.style?.fontSize ?? 12.5)}</g>`
      );
    } else if (plot.kind === 'arrow' && pts.length >= 2) {
      const p0 = pts[0]!;
      const p1 = pts[1]!;
      const sw = plot.style?.strokeWidth ?? 3.2;
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><line x1="${p0.x.toFixed(1)}" y1="${p0.y.toFixed(1)}" x2="${p1.x.toFixed(1)}" y2="${p1.y.toFixed(1)}" stroke="${escapeXml(theme.primary)}" stroke-width="${sw.toFixed(1)}"${dash}/>${svgLabel(plot.label, (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5 - 16, theme, plot.style?.fontSize ?? 12)}</g>`
      );
    } else if (plot.kind === 'ellipse' && pts.length >= 2) {
      const cx = (pts[0]!.x + pts[1]!.x) * 0.5;
      const cy = (pts[0]!.y + pts[1]!.y) * 0.5;
      const rx = Math.max(8, Math.abs(pts[1]!.x - pts[0]!.x) * 0.5);
      const ry = Math.max(8, Math.abs(pts[1]!.y - pts[0]!.y) * 0.5);
      const edash = plot.style?.dashed !== false ? ' stroke-dasharray="9,5"' : '';
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${escapeXml(theme.primary)}" fill-opacity="${(plot.style?.fillOpacity ?? 0.14).toFixed(2)}" stroke="${escapeXml(theme.primary)}" stroke-width="${(plot.style?.strokeWidth ?? 2.2).toFixed(1)}"${edash}/>${svgLabel(plot.label, cx, cy - ry - 14, theme, plot.style?.fontSize ?? 12.5)}</g>`
      );
    } else if (plot.kind === 'rect' && pts.length >= 2) {
      const x = Math.min(pts[0]!.x, pts[1]!.x);
      const y = Math.min(pts[0]!.y, pts[1]!.y);
      const w = Math.max(16, Math.abs(pts[1]!.x - pts[0]!.x));
      const h = Math.max(16, Math.abs(pts[1]!.y - pts[0]!.y));
      const rdash = plot.style?.dashed !== false ? ' stroke-dasharray="8,5"' : '';
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="8" fill="${escapeXml(theme.primary)}" fill-opacity="${(plot.style?.fillOpacity ?? 0.12).toFixed(2)}" stroke="${escapeXml(theme.primary)}" stroke-width="${(plot.style?.strokeWidth ?? 2).toFixed(1)}"${rdash}/>${svgLabel(plot.label, x + w * 0.5, y - 14, theme, plot.style?.fontSize ?? 12.5)}</g>`
      );
    } else if (plot.kind === 'flag') {
      const p = pts[0]!;
      const s = plot.style?.scale ?? 1;
      const topY = p.y - 48 * s;
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><line x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${topY.toFixed(1)}" stroke="${isLight ? '#334155' : '#E2E8F0'}" stroke-width="${(2.6 * s).toFixed(1)}"/><path d="M ${(p.x + 1.5 * s).toFixed(1)} ${topY.toFixed(1)} L ${(p.x + 36 * s).toFixed(1)} ${(topY + 2 * s).toFixed(1)} L ${(p.x + 28 * s).toFixed(1)} ${(topY + 11 * s).toFixed(1)} L ${(p.x + 36 * s).toFixed(1)} ${(topY + 21 * s).toFixed(1)} L ${(p.x + 1.5 * s).toFixed(1)} ${(topY + 22 * s).toFixed(1)} Z" fill="${escapeXml(theme.primary)}"/>${svgLabel(plot.label, p.x + 6 * s, p.y + 18 * s, theme, plot.style?.fontSize ?? 12)}</g>`
      );
    } else if (plot.kind === 'marker') {
      const p = pts[0]!;
      const s = plot.style?.scale ?? 1;
      const r = 18 * s;
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${escapeXml(isLight ? '#FFFFFF' : theme.badgeBg)}" stroke="${escapeXml(theme.primary)}" stroke-width="${(2.4 * s).toFixed(1)}"/><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(5 * s).toFixed(1)}" fill="${escapeXml(theme.primary)}"/>${svgLabel(plot.label, p.x, p.y + r + 15 * s, theme, plot.style?.fontSize ?? 12)}</g>`
      );
    } else if (plot.kind === 'freehand' && pts.length >= 2) {
      const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><path d="${d}" fill="none" stroke="${escapeXml(theme.primary)}" stroke-width="${(plot.style?.strokeWidth ?? 3).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"${dash}/>${svgLabel(plot.label, pts[0]!.x, pts[0]!.y - 16, theme, plot.style?.fontSize ?? 12)}</g>`
      );
    } else if (plot.kind === 'text') {
      const p = pts[0]!;
      const s = plot.style?.scale ?? 1;
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}">${svgLabel(plot.label ?? '态势标注', p.x, p.y, theme, (plot.style?.fontSize ?? 13) * s)}</g>`
      );
    }
  }

  parts.push('  </g>');
  return parts.join('\n');
}
