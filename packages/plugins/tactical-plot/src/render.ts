import type { Point } from '@kaiyangjs/core';
import { evalQuadBezier, getTacticalPlotBounds, getTacticalPlotHandles } from './geometry';
import {
  drawRoundRectPath,
  drawTacticalFlag,
  drawTacticalLabelPill,
  drawTacticalMarker,
  drawTacticalText,
} from './render-symbols';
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
  createLinearGradient(
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ): {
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

import { computeAttackArrowOutline } from './render-helpers';
export { renderTacticalPlotsToSvg } from './render-svg';

const NAMED_COLOR_RGB: Readonly<Record<string, [number, number, number]>> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  green: [0, 128, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  cyan: [0, 255, 255],
  magenta: [255, 0, 255],
  orange: [255, 165, 0],
  amber: [245, 158, 11],
  purple: [128, 0, 128],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  crimson: [220, 20, 60],
  navy: [0, 0, 128],
  teal: [0, 128, 128],
  lime: [0, 255, 0],
  gold: [255, 215, 0],
  silver: [192, 192, 192],
  indigo: [75, 0, 130],
  violet: [238, 130, 238],
  pink: [255, 192, 203],
  coral: [255, 127, 80],
  steelblue: [70, 130, 180],
  rebeccapurple: [102, 51, 153],
};

/** 将任意 CSS 颜色值（#rgb / #rrggbb / rgb() / hsl() / 命名色）安全转换为带透明度的颜色字符串 */
export function colorWithAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const c = color.trim();
  const hex3 = /^#([0-9a-f]{3})$/i.exec(c);
  if (hex3) {
    const h = hex3[1]!;
    const r = parseInt(h[0]! + h[0]!, 16);
    const g = parseInt(h[1]! + h[1]!, 16);
    const b = parseInt(h[2]! + h[2]!, 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  const hex6or8 = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c);
  if (hex6or8) {
    const h = hex6or8[1]!;
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*[\d.%]+)?\s*\)$/i.exec(c);
  if (rgb) {
    return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${a})`;
  }
  const hsl =
    /^hsla?\(\s*([\d.]+(?:deg|grad|rad|turn)?)\s*[,\s]\s*([\d.]+%)\s*[,\s]\s*([\d.]+%)(?:\s*[,/]\s*[\d.%]+)?\s*\)$/i.exec(
      c
    );
  if (hsl) {
    return `hsla(${hsl[1]}, ${hsl[2]}, ${hsl[3]}, ${a})`;
  }
  const named = NAMED_COLOR_RGB[c.toLowerCase()];
  if (named) {
    return `rgba(${named[0]}, ${named[1]}, ${named[2]}, ${a})`;
  }
  return c;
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
  grad.addColorStop(0, colorWithAlpha(theme.primary, 0.16));
  grad.addColorStop(0.55, colorWithAlpha(theme.primary, 0.53));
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
  ctx.moveTo(cx, cy - ry - tick);
  ctx.lineTo(cx, cy - ry + tick);
  ctx.moveTo(cx, cy + ry - tick);
  ctx.lineTo(cx, cy + ry + tick);
  ctx.moveTo(cx - rx - tick, cy);
  ctx.lineTo(cx - rx + tick, cy);
  ctx.moveTo(cx + rx - tick, cy);
  ctx.lineTo(cx + rx + tick, cy);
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
  ctx.moveTo(x, y + cLen);
  ctx.lineTo(x, y);
  ctx.lineTo(x + cLen, y);
  ctx.moveTo(x + w - cLen, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + cLen);
  ctx.moveTo(x + w, y + h - cLen);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - cLen, y + h);
  ctx.moveTo(x + cLen, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + h - cLen);
  ctx.stroke();
  ctx.restore();

  if (item.label) {
    drawTacticalLabelPill(ctx, item.label, x + w * 0.5, y - 14, theme, item.style?.fontSize ?? 12.5, isLightTheme);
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
    drawTacticalLabelPill(
      ctx,
      item.label,
      points[0]!.x,
      points[0]!.y - 16,
      theme,
      item.style?.fontSize ?? 12,
      isLightTheme
    );
  }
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
      withUprightBillboard(ctx, pts[0]!, args, () =>
        drawTacticalFlag(ctx, pts[0]!, theme, item, flowPhase, isLightTheme)
      );
      break;
    case 'marker':
      withUprightBillboard(ctx, pts[0]!, args, () =>
        drawTacticalMarker(ctx, pts[0]!, theme, item, flowPhase, isLightTheme)
      );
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
