import type { EdgeLabelSpec, EdgeLabelStyle, Point } from '@kaiyangjs/core';
import { drawRoundRectPath } from './canvas-primitives';

export interface ResolvedEdgeLabelItem {
  text: string;
  position?: number;
  offset?: number | Point;
  style?: EdgeLabelStyle;
}

function normalizeLabelPosition(pos: EdgeLabelSpec['position']): number | undefined {
  if (pos === 'start') return 0.16;
  if (pos === 'center') return 0.5;
  if (pos === 'end') return 0.84;
  if (typeof pos === 'number' && Number.isFinite(pos)) {
    return Math.max(0.04, Math.min(0.96, pos));
  }
  return undefined;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function normalizeLabelStyle(raw: unknown): EdgeLabelStyle | undefined {
  if (!isObject(raw)) return undefined;
  const out: EdgeLabelStyle = {};
  if (typeof raw.color === 'string' && raw.color.trim()) out.color = raw.color.trim();
  if (typeof raw.background === 'string' && raw.background.trim()) out.background = raw.background.trim();
  if (typeof raw.borderColor === 'string' && raw.borderColor.trim()) out.borderColor = raw.borderColor.trim();
  if (typeof raw.borderWidth === 'number' && Number.isFinite(raw.borderWidth)) out.borderWidth = raw.borderWidth;
  if (typeof raw.borderRadius === 'number' && Number.isFinite(raw.borderRadius)) out.borderRadius = raw.borderRadius;
  if (typeof raw.fontSize === 'number' && Number.isFinite(raw.fontSize)) out.fontSize = raw.fontSize;
  if (typeof raw.fontWeight === 'number' || typeof raw.fontWeight === 'string') out.fontWeight = raw.fontWeight;
  if (typeof raw.paddingX === 'number' && Number.isFinite(raw.paddingX)) out.paddingX = raw.paddingX;
  if (typeof raw.paddingY === 'number' && Number.isFinite(raw.paddingY)) out.paddingY = raw.paddingY;
  if (typeof raw.opacity === 'number' && Number.isFinite(raw.opacity)) out.opacity = raw.opacity;
  if (typeof raw.autoRotate === 'boolean') out.autoRotate = raw.autoRotate;
  if (typeof raw.rotation === 'number' && Number.isFinite(raw.rotation)) out.rotation = raw.rotation;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeUprightAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  if (a > Math.PI * 0.5) a -= Math.PI;
  else if (a < -Math.PI * 0.5) a += Math.PI;
  return a;
}

export function collectEdgeLabels(
  attrs: Record<string, unknown> | undefined,
  fallbackText: string,
  routeLabelPosition?: number | { t: number; offset?: number }
): ResolvedEdgeLabelItem[] {
  const baseStyle = normalizeLabelStyle(attrs?.labelStyle);
  const rawList = Array.isArray(attrs?.labels) ? attrs.labels : null;
  const routeT =
    typeof routeLabelPosition === 'number'
      ? Math.max(0.04, Math.min(0.96, routeLabelPosition))
      : routeLabelPosition && typeof routeLabelPosition.t === 'number' && Number.isFinite(routeLabelPosition.t)
        ? Math.max(0.04, Math.min(0.96, routeLabelPosition.t))
        : undefined;
  const routeOffset =
    routeLabelPosition && typeof routeLabelPosition === 'object' && typeof routeLabelPosition.offset === 'number'
      ? routeLabelPosition.offset
      : undefined;

  const items: ResolvedEdgeLabelItem[] = [];
  if (rawList && rawList.length > 0) {
    for (const entry of rawList) {
      if (!isObject(entry)) continue;
      const text = typeof entry.text === 'string' ? entry.text.trim() : '';
      if (!text) continue;
      const pos = normalizeLabelPosition(entry.position as EdgeLabelSpec['position']) ?? routeT ?? 0.5;
      let offset: number | Point | undefined;
      if (typeof entry.offset === 'number' && Number.isFinite(entry.offset)) {
        offset = entry.offset;
      } else if (isObject(entry.offset) && typeof entry.offset.x === 'number' && typeof entry.offset.y === 'number') {
        offset = { x: entry.offset.x, y: entry.offset.y };
      } else if (routeOffset !== undefined) {
        offset = routeOffset;
      }
      const itemStyle = normalizeLabelStyle(entry.style);
      const topRotationPatch: EdgeLabelStyle = {};
      if (typeof entry.autoRotate === 'boolean') topRotationPatch.autoRotate = entry.autoRotate;
      if (typeof entry.rotation === 'number' && Number.isFinite(entry.rotation))
        topRotationPatch.rotation = entry.rotation;
      const hasTopPatch = Object.keys(topRotationPatch).length > 0;
      const mergedStyle =
        baseStyle || itemStyle || hasTopPatch ? { ...baseStyle, ...topRotationPatch, ...itemStyle } : undefined;
      items.push({ text, position: pos, offset, style: mergedStyle });
    }
    if (items.length > 0) return items;
  }

  // 同边双标签便捷属性：sourceLabel/startLabel + targetLabel/endLabel，或 fallbackText + secondaryLabel/subLabel
  const parseShortcutLabel = (
    raw: unknown,
    defaultPos: number,
    defaultOffset?: number
  ): ResolvedEdgeLabelItem | null => {
    if (typeof raw === 'string') {
      const text = raw.trim();
      return text ? { text, position: defaultPos, offset: defaultOffset, style: baseStyle } : null;
    }
    if (!isObject(raw)) return null;
    const text = typeof raw.text === 'string' ? raw.text.trim() : '';
    if (!text) return null;
    const pos = normalizeLabelPosition(raw.position as EdgeLabelSpec['position']) ?? defaultPos;
    let offset: number | Point | undefined = defaultOffset;
    if (typeof raw.offset === 'number' && Number.isFinite(raw.offset)) {
      offset = raw.offset;
    } else if (isObject(raw.offset) && typeof raw.offset.x === 'number' && typeof raw.offset.y === 'number') {
      offset = { x: raw.offset.x, y: raw.offset.y };
    }
    const itemStyle = normalizeLabelStyle(raw.style);
    const mergedStyle = baseStyle || itemStyle ? { ...baseStyle, ...itemStyle } : undefined;
    return { text, position: pos, offset, style: mergedStyle };
  };

  const srcLbl = parseShortcutLabel(attrs?.sourceLabel ?? attrs?.startLabel, 0.18);
  const tgtLbl = parseShortcutLabel(attrs?.targetLabel ?? attrs?.endLabel, 0.82);
  const secLbl = parseShortcutLabel(attrs?.secondaryLabel ?? attrs?.subLabel, routeT ?? 0.5, (routeOffset ?? 0) + 14);

  if (srcLbl) items.push(srcLbl);
  if (fallbackText) {
    items.push({
      text: fallbackText,
      position: routeT,
      offset: secLbl ? (routeOffset ?? 0) - 10 : routeOffset,
      style: baseStyle,
    });
  }
  if (secLbl) items.push(secLbl);
  if (tgtLbl) items.push(tgtLbl);

  return items;
}

export function sampleEdgePointAndNormalAtT(
  pts: Float32Array,
  curveKind: 0 | 1 | 2,
  t: number
): { point: Point; normal: Point; angle: number } | null {
  if (pts.length < 4) return null;
  const clampedT = Math.max(0, Math.min(1, t));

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
      const u = s / steps;
      const m = 1 - u;
      xs.push(m * m * x0 + 2 * m * u * cx + u * u * x2);
      ys.push(m * m * y0 + 2 * m * u * cy + u * u * y2);
    }
  } else {
    for (let i = 0; i + 1 < pts.length; i += 2) {
      xs.push(pts[i]!);
      ys.push(pts[i + 1]!);
    }
  }

  const n = xs.length;
  if (n < 2) return null;

  const cum: number[] = [0];
  for (let i = 1; i < n; i++) {
    cum.push(cum[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, ys[i]! - ys[i - 1]!));
  }
  const total = cum[n - 1]!;
  if (total < 1e-3) {
    return { point: { x: xs[0]!, y: ys[0]! }, normal: { x: 0, y: -1 }, angle: 0 };
  }

  const targetDist = clampedT * total;
  for (let i = 1; i < n; i++) {
    if (cum[i]! >= targetDist || i === n - 1) {
      const segLen = cum[i]! - cum[i - 1]!;
      const k = segLen > 1e-6 ? (targetDist - cum[i - 1]!) / segLen : 0;
      const px = xs[i - 1]! + (xs[i]! - xs[i - 1]!) * k;
      const py = ys[i - 1]! + (ys[i]! - ys[i - 1]!) * k;
      const dx = xs[i]! - xs[i - 1]!;
      const dy = ys[i]! - ys[i - 1]!;
      const len = Math.hypot(dx, dy) || 1;
      return {
        point: { x: px, y: py },
        normal: { x: -dy / len, y: dx / len },
        angle: Math.atan2(dy, dx),
      };
    }
  }
  return null;
}

export interface DrawEdgeLabelsArgs {
  ctx: CanvasRenderingContext2D;
  pts: Float32Array;
  curveKind: 0 | 1 | 2;
  defaultLabelPos: Point;
  items: readonly ResolvedEdgeLabelItem[];
  bgCss: string;
  defaultTextColor: string;
}

export function drawEdgeLabels(args: DrawEdgeLabelsArgs): void {
  const { ctx, pts, curveKind, defaultLabelPos, items, bgCss, defaultTextColor } = args;
  if (items.length === 0) return;

  for (const item of items) {
    const st = item.style;
    let lx = defaultLabelPos.x;
    let ly = defaultLabelPos.y;
    let nx = 0;
    let ny = -1;
    let tangentAngle = 0;

    if (item.position !== undefined) {
      const sampled = sampleEdgePointAndNormalAtT(pts, curveKind, item.position);
      if (sampled) {
        lx = sampled.point.x;
        ly = sampled.point.y;
        nx = sampled.normal.x;
        ny = sampled.normal.y;
        tangentAngle = sampled.angle;
      }
    } else if (typeof item.offset === 'number' || st?.autoRotate) {
      const sampled = sampleEdgePointAndNormalAtT(pts, curveKind, 0.5);
      if (sampled) {
        nx = sampled.normal.x;
        ny = sampled.normal.y;
        tangentAngle = sampled.angle;
      }
    }

    if (typeof item.offset === 'number') {
      lx += nx * item.offset;
      ly += ny * item.offset;
    } else if (item.offset) {
      lx += item.offset.x;
      ly += item.offset.y;
    }

    const fontSize = Math.max(8, Math.min(24, st?.fontSize ?? 10));
    const fontWeight = st?.fontWeight ?? 500;
    const padX = Math.max(2, st?.paddingX ?? 6);
    const padY = Math.max(1, st?.paddingY ?? 3);
    const radius = Math.max(0, st?.borderRadius ?? 4);
    const textColor = st?.color ?? defaultTextColor;
    const fillBg = st?.background ?? bgCss;
    const borderColor = st?.borderColor;
    const borderWidth = st?.borderWidth ?? (borderColor ? 1 : 0);
    const baseRot = st?.autoRotate ? normalizeUprightAngle(tangentAngle) : 0;
    const extraRot = st?.rotation !== undefined ? (st.rotation * Math.PI) / 180 : 0;
    const finalAngle = baseRot + extraRot;

    ctx.save();
    if (st?.opacity !== undefined) {
      ctx.globalAlpha = Math.max(0, Math.min(1, st.opacity));
    }
    ctx.font = `${fontWeight} ${fontSize}px system-ui, sans-serif`;
    const textW = ctx.measureText(item.text).width;
    const boxW = Math.min(220, textW + padX * 2);
    const boxH = fontSize + padY * 2;

    const useTransform = Math.abs(finalAngle) > 1e-4;
    if (useTransform) {
      ctx.translate(lx, ly);
      ctx.rotate(finalAngle);
    }

    const bx = useTransform ? -boxW * 0.5 : lx - boxW * 0.5;
    const by = useTransform ? -boxH * 0.5 : ly - boxH * 0.5;
    const tx = useTransform ? 0 : lx;
    const ty = useTransform ? 0.5 : ly + 0.5;

    ctx.fillStyle = fillBg;
    if (radius > 0) {
      drawRoundRectPath(ctx, { x: bx, y: by, width: boxW, height: boxH }, radius);
      ctx.fill();
      if (borderColor && borderWidth > 0) {
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = borderWidth;
        ctx.stroke();
      }
    } else {
      ctx.fillRect(bx, by, boxW, boxH);
      if (borderColor && borderWidth > 0) {
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = borderWidth;
        ctx.strokeRect(bx, by, boxW, boxH);
      }
    }

    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.text, tx, ty, boxW - padX);
    ctx.restore();
  }
}
