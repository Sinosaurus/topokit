import type {
  NodeOverlayIconSpec,
  NodeUnderlayShape,
  NodeUnderlaySpec,
  PluginIconDefinition,
  Point,
  Rect,
  ResolvedTheme,
} from '@kaiyangjs/core';
import { resolveThemeTokenColor } from './template-primitives';

const UNDERLAY_SHAPES = new Set<NodeUnderlayShape>([
  'pentagon',
  'hexagon',
  'octagon',
  'diamond',
  'circle',
  'rect',
  'triangle',
  'star',
  'shield',
  'cloud',
  'trapezoid',
  'parallelogram',
]);

function computePointsBounds(points: ReadonlyArray<[number, number]>, fallback: Rect): Rect {
  if (points.length === 0) return fallback;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const pt = points[i]!;
    if (pt[0] < minX) minX = pt[0];
    if (pt[1] < minY) minY = pt[1];
    if (pt[0] > maxX) maxX = pt[0];
    if (pt[1] > maxY) maxY = pt[1];
  }
  return { x: minX, y: minY, width: Math.max(0, maxX - minX), height: Math.max(0, maxY - minY) };
}

/** 内置矢量底托路径（24×24 viewBox） */
export const BUILTIN_UNDERLAY_SVG_PATHS: Readonly<Record<string, string>> = {
  shield: 'M12 2L20 5.5V11.8C20 16.9 16.6 21.1 12 22.5C7.4 21.1 4 16.9 4 11.8V5.5L12 2Z',
  cloud:
    'M7 19H17.5C19.98 19 22 17.05 22 14.65C22 12.42 20.26 10.58 18.04 10.34C17.42 7.28 14.72 5 11.5 5C7.91 5 5 7.86 5 11.4C5 11.56 5.01 11.72 5.02 11.88C3.28 12.46 2 14.08 2 16C2 17.66 4.24 19 7 19Z',
};

export function normalizeNodeUnderlay(raw: unknown): NodeUnderlaySpec | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return null;
    const lower = s.toLowerCase() as NodeUnderlayShape;
    if (UNDERLAY_SHAPES.has(lower)) return { shape: lower };
    if (s.startsWith('icon:')) {
      const iconName = s.slice(5).trim();
      return iconName ? { icon: iconName } : null;
    }
    if (s.startsWith('image:')) {
      const imgUrl = s.slice(6).trim();
      return imgUrl ? { image: imgUrl } : null;
    }
    if (s.startsWith('data:image/') || s.startsWith('http://') || s.startsWith('https://') || s.startsWith('blob:')) {
      return { image: s };
    }
    return { icon: s };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawShape = typeof obj.shape === 'string' ? (obj.shape.trim().toLowerCase() as NodeUnderlayShape) : undefined;
  const shape = rawShape && UNDERLAY_SHAPES.has(rawShape) ? rawShape : undefined;
  const icon = typeof obj.icon === 'string' && obj.icon.trim() ? obj.icon.trim() : undefined;
  const svgPath = typeof obj.svgPath === 'string' && obj.svgPath.trim() ? obj.svgPath.trim() : undefined;
  const image = typeof obj.image === 'string' && obj.image.trim() ? obj.image.trim() : undefined;
  const points: Point[] | undefined = Array.isArray(obj.points)
    ? obj.points
        .filter((p): p is Point =>
          Boolean(
            p && typeof p === 'object' && typeof (p as Point).x === 'number' && typeof (p as Point).y === 'number'
          )
        )
        .map((p) => ({ x: p.x, y: p.y }))
    : undefined;

  if (!shape && !icon && !svgPath && !image && (!points || points.length < 3)) return null;

  let viewBox: number | [number, number] | undefined;
  if (typeof obj.viewBox === 'number' && Number.isFinite(obj.viewBox) && obj.viewBox > 0) {
    viewBox = obj.viewBox;
  } else if (
    Array.isArray(obj.viewBox) &&
    obj.viewBox.length === 2 &&
    typeof obj.viewBox[0] === 'number' &&
    typeof obj.viewBox[1] === 'number'
  ) {
    viewBox = [obj.viewBox[0], obj.viewBox[1]];
  }

  return {
    shape,
    icon,
    svgPath,
    viewBox,
    image,
    points: points && points.length >= 3 ? points : undefined,
    padding:
      typeof obj.padding === 'number' || (obj.padding && typeof obj.padding === 'object')
        ? (obj.padding as NodeUnderlaySpec['padding'])
        : undefined,
    fill: typeof obj.fill === 'string' ? obj.fill : undefined,
    stroke: typeof obj.stroke === 'string' ? obj.stroke : undefined,
    strokeWidth: typeof obj.strokeWidth === 'number' ? obj.strokeWidth : undefined,
    lineDash: Array.isArray(obj.lineDash)
      ? obj.lineDash.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
      : undefined,
    opacity: typeof obj.opacity === 'number' ? obj.opacity : undefined,
    rotation: typeof obj.rotation === 'number' ? obj.rotation : undefined,
    radius: typeof obj.radius === 'number' ? obj.radius : undefined,
  };
}

function buildPolygonPoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  sides: number,
  rotationRad: number
): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < sides; i++) {
    const angle = rotationRad + (i * Math.PI * 2) / sides;
    pts.push([cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]);
  }
  return pts;
}

function buildStarPoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  spikes: number,
  innerRatio: number,
  rotationRad: number
): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const total = spikes * 2;
  for (let i = 0; i < total; i++) {
    const angle = rotationRad + (i * Math.PI) / spikes;
    const k = i % 2 === 0 ? 1 : innerRatio;
    pts.push([cx + rx * k * Math.cos(angle), cy + ry * k * Math.sin(angle)]);
  }
  return pts;
}

/** 将圆角多边形顶点序列编译为标准 SVG path `d` 字符串（与 Canvas2D quadraticCurveTo 完全同构） */
export function buildRoundedPolygonSvgPath(pts: ReadonlyArray<readonly [number, number]>, cornerRadius = 0): string {
  const n = pts.length;
  if (n < 3) return '';
  if (cornerRadius <= 0.5) {
    const segs = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`);
    segs.push('Z');
    return segs.join(' ');
  }
  const segs: string[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]!;
    const curr = pts[i]!;
    const next = pts[(i + 1) % n]!;
    const len1 = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    const len2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    const r = Math.min(cornerRadius, len1 * 0.35, len2 * 0.35);
    const p1x = curr[0] + ((prev[0] - curr[0]) / (len1 || 1)) * r;
    const p1y = curr[1] + ((prev[1] - curr[1]) / (len1 || 1)) * r;
    const p2x = curr[0] + ((next[0] - curr[0]) / (len2 || 1)) * r;
    const p2y = curr[1] + ((next[1] - curr[1]) / (len2 || 1)) * r;
    segs.push(`${i === 0 ? 'M' : 'L'} ${p1x.toFixed(1)} ${p1y.toFixed(1)}`);
    segs.push(`Q ${curr[0].toFixed(1)} ${curr[1].toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`);
  }
  segs.push('Z');
  return segs.join(' ');
}

export type ResolvedNodeUnderlayGeometry =
  | {
      readonly kind: 'image';
      readonly outerRect: Rect;
      readonly cx: number;
      readonly cy: number;
      readonly halfW: number;
      readonly halfH: number;
      readonly imageUrl: string;
      readonly opacity: number;
      readonly rotationDeg: number;
      readonly rotationRad: number;
    }
  | {
      readonly kind: 'svg-path';
      readonly outerRect: Rect;
      readonly drawRect: Rect;
      readonly cx: number;
      readonly cy: number;
      readonly halfW: number;
      readonly halfH: number;
      readonly svgPath: string;
      readonly viewBoxW: number;
      readonly viewBoxH: number;
      readonly fill: string;
      readonly stroke: string;
      readonly strokeWidth: number;
      readonly lineDash?: readonly number[];
      readonly opacity: number;
      readonly rotationDeg: number;
      readonly rotationRad: number;
    }
  | {
      readonly kind: 'custom-icon-draw';
      readonly outerRect: Rect;
      readonly cx: number;
      readonly cy: number;
      readonly halfW: number;
      readonly halfH: number;
      readonly draw: (ctx: unknown, rect: Rect, tint: string) => void;
      readonly stroke: string;
      readonly opacity: number;
      readonly rotationDeg: number;
      readonly rotationRad: number;
    }
  | {
      readonly kind: 'rect';
      readonly outerRect: Rect;
      readonly cx: number;
      readonly cy: number;
      readonly halfW: number;
      readonly halfH: number;
      readonly cornerRadius: number;
      readonly fill: string;
      readonly stroke: string;
      readonly strokeWidth: number;
      readonly lineDash?: readonly number[];
      readonly opacity: number;
      readonly rotationDeg: number;
      readonly rotationRad: number;
    }
  | {
      readonly kind: 'ellipse';
      readonly outerRect: Rect;
      readonly cx: number;
      readonly cy: number;
      readonly rx: number;
      readonly ry: number;
      readonly fill: string;
      readonly stroke: string;
      readonly strokeWidth: number;
      readonly lineDash?: readonly number[];
      readonly opacity: number;
      readonly rotationDeg: number;
      readonly rotationRad: number;
    }
  | {
      readonly kind: 'polygon';
      readonly outerRect: Rect;
      readonly cx: number;
      readonly cy: number;
      readonly points: ReadonlyArray<readonly [number, number]>;
      readonly cornerRadius: number;
      readonly fill: string;
      readonly stroke: string;
      readonly strokeWidth: number;
      readonly lineDash?: readonly number[];
      readonly opacity: number;
    };

/**
 * 零 DOM 节点衬底几何求值器（同时供 Canvas2D 与无头矢量 SVG 导出复用）
 */
export function resolveNodeUnderlayGeometry(
  bounds: Rect,
  rawUnderlay: unknown,
  theme: ResolvedTheme,
  alphaMul = 1,
  lookupIcon?: (name: string) => PluginIconDefinition | undefined
): ResolvedNodeUnderlayGeometry | null {
  const spec = normalizeNodeUnderlay(rawUnderlay);
  if (!spec) return null;

  const padX =
    typeof spec.padding === 'number' ? spec.padding : typeof spec.padding?.x === 'number' ? spec.padding.x : 18;
  const padY =
    typeof spec.padding === 'number' ? spec.padding : typeof spec.padding?.y === 'number' ? spec.padding.y : 14;

  const cx = bounds.x + bounds.width * 0.5;
  const cy = bounds.y + bounds.height * 0.5;
  const halfW = bounds.width * 0.5 + padX;
  const halfH = bounds.height * 0.5 + padY;
  const outerRect: Rect = {
    x: cx - halfW,
    y: cy - halfH,
    width: halfW * 2,
    height: halfH * 2,
  };

  const defaultStroke = resolveThemeTokenColor(theme, 'color.node.border', '#10B981');
  const defaultFill = theme.colorScheme === 'light' ? 'rgba(16, 185, 129, 0.08)' : 'rgba(16, 185, 129, 0.12)';
  const fill = spec.fill ?? defaultFill;
  const stroke = spec.stroke ?? defaultStroke;
  const strokeWidth = spec.strokeWidth ?? 1.8;
  const opacity = Math.max(0, Math.min(1, (spec.opacity ?? 0.95) * alphaMul));
  const cornerRadius = spec.radius ?? 4;
  const rotationDeg = spec.rotation ?? 0;
  const rotationRad = (rotationDeg * Math.PI) / 180;

  if (spec.image) {
    return {
      kind: 'image',
      outerRect,
      cx,
      cy,
      halfW,
      halfH,
      imageUrl: spec.image,
      opacity,
      rotationDeg,
      rotationRad,
    };
  }

  if (spec.svgPath) {
    const viewBoxW = Array.isArray(spec.viewBox) ? spec.viewBox[0] : (spec.viewBox ?? 24);
    const viewBoxH = Array.isArray(spec.viewBox) ? spec.viewBox[1] : (spec.viewBox ?? 24);
    return {
      kind: 'svg-path',
      outerRect,
      drawRect: outerRect,
      cx,
      cy,
      halfW,
      halfH,
      svgPath: spec.svgPath,
      viewBoxW,
      viewBoxH,
      fill,
      stroke,
      strokeWidth,
      lineDash: spec.lineDash,
      opacity,
      rotationDeg,
      rotationRad,
    };
  }

  if (spec.icon) {
    const registered = lookupIcon?.(spec.icon);
    const builtinPath = BUILTIN_UNDERLAY_SVG_PATHS[spec.icon.toLowerCase()];
    const resolvedSvg = registered?.svgPath ?? builtinPath;
    if (resolvedSvg) {
      const vb = registered?.viewBox ?? 24;
      return {
        kind: 'svg-path',
        outerRect,
        drawRect: outerRect,
        cx,
        cy,
        halfW,
        halfH,
        svgPath: resolvedSvg,
        viewBoxW: vb,
        viewBoxH: vb,
        fill,
        stroke,
        strokeWidth,
        lineDash: spec.lineDash,
        opacity,
        rotationDeg,
        rotationRad,
      };
    }
    if (registered?.draw) {
      return {
        kind: 'custom-icon-draw',
        outerRect,
        cx,
        cy,
        halfW,
        halfH,
        draw: registered.draw,
        stroke,
        opacity,
        rotationDeg,
        rotationRad,
      };
    }
  }

  const shape: NodeUnderlayShape = spec.shape ?? 'hexagon';
  if (shape === 'shield' || shape === 'cloud') {
    const svgPath = BUILTIN_UNDERLAY_SVG_PATHS[shape]!;
    const drawRect: Rect = {
      x: cx - halfW * 1.15,
      y: cy - halfH * 1.24,
      width: halfW * 2.3,
      height: halfH * 2.48,
    };
    return {
      kind: 'svg-path',
      outerRect: drawRect,
      drawRect,
      cx,
      cy,
      halfW: drawRect.width * 0.5,
      halfH: drawRect.height * 0.5,
      svgPath,
      viewBoxW: 24,
      viewBoxH: 24,
      fill,
      stroke,
      strokeWidth,
      lineDash: spec.lineDash,
      opacity,
      rotationDeg,
      rotationRad,
    };
  }

  if (spec.points && spec.points.length >= 3) {
    const cosR = Math.cos(rotationRad);
    const sinR = Math.sin(rotationRad);
    const points: Array<[number, number]> = spec.points.map((p) => {
      const lx = p.x * halfW * 2;
      const ly = p.y * halfH * 2;
      return [cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR];
    });
    return {
      kind: 'polygon',
      outerRect: computePointsBounds(points, outerRect),
      cx,
      cy,
      points,
      cornerRadius,
      fill,
      stroke,
      strokeWidth,
      lineDash: spec.lineDash,
      opacity,
    };
  }

  if (shape === 'rect') {
    return {
      kind: 'rect',
      outerRect,
      cx,
      cy,
      halfW,
      halfH,
      cornerRadius,
      fill,
      stroke,
      strokeWidth,
      lineDash: spec.lineDash,
      opacity,
      rotationDeg,
      rotationRad,
    };
  }

  if (shape === 'circle') {
    const rx = halfW * 1.12;
    const ry = halfH * 1.18;
    return {
      kind: 'ellipse',
      outerRect: { x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2 },
      cx,
      cy,
      rx,
      ry,
      fill,
      stroke,
      strokeWidth,
      lineDash: spec.lineDash,
      opacity,
      rotationDeg,
      rotationRad,
    };
  }

  if (shape === 'star') {
    const points = buildStarPoints(cx, cy, halfW * 1.32, halfH * 1.42, 5, 0.54, -Math.PI / 2 + rotationRad);
    return {
      kind: 'polygon',
      outerRect: computePointsBounds(points, {
        x: cx - halfW * 1.32,
        y: cy - halfH * 1.42,
        width: halfW * 2.64,
        height: halfH * 2.84,
      }),
      cx,
      cy,
      points,
      cornerRadius: cornerRadius * 0.6,
      fill,
      stroke,
      strokeWidth,
      lineDash: spec.lineDash,
      opacity,
    };
  }

  if (shape === 'trapezoid' || shape === 'parallelogram') {
    let rawPts: Array<[number, number]>;
    if (shape === 'trapezoid') {
      const topHalfW = halfW * 0.82;
      const botHalfW = halfW * 1.12;
      const hY = halfH * 1.06;
      rawPts = [
        [-topHalfW, -hY],
        [topHalfW, -hY],
        [botHalfW, hY],
        [-botHalfW, hY],
      ];
    } else {
      const skew = halfW * 0.22;
      const hY = halfH * 1.06;
      rawPts = [
        [-halfW + skew, -hY],
        [halfW + skew, -hY],
        [halfW - skew, hY],
        [-halfW - skew, hY],
      ];
    }
    const cosR = Math.cos(rotationRad);
    const sinR = Math.sin(rotationRad);
    const points: Array<[number, number]> = rawPts.map(([lx, ly]) => [
      cx + lx * cosR - ly * sinR,
      cy + lx * sinR + ly * cosR,
    ]);
    return {
      kind: 'polygon',
      outerRect: computePointsBounds(points, outerRect),
      cx,
      cy,
      points,
      cornerRadius,
      fill,
      stroke,
      strokeWidth,
      lineDash: spec.lineDash,
      opacity,
    };
  }

  let sides = 6;
  let baseRot = 0;
  let scaleX = 1.18;
  let scaleY = 1.16;
  if (shape === 'triangle') {
    sides = 3;
    baseRot = -Math.PI / 2;
    scaleX = 1.42;
    scaleY = 1.48;
  } else if (shape === 'pentagon') {
    sides = 5;
    baseRot = -Math.PI / 2;
    scaleX = 1.24;
    scaleY = 1.26;
  } else if (shape === 'hexagon') {
    sides = 6;
    baseRot = 0;
    scaleX = 1.2;
    scaleY = 1 / Math.sin(Math.PI / 3);
  } else if (shape === 'octagon') {
    sides = 8;
    baseRot = Math.PI / 8;
    scaleX = 1.12;
    scaleY = 1 / Math.cos(Math.PI / 8);
  } else if (shape === 'diamond') {
    sides = 4;
    baseRot = 0;
    scaleX = 1.38;
    scaleY = 1.45;
  }
  const points = buildPolygonPoints(cx, cy, halfW * scaleX, halfH * scaleY, sides, baseRot + rotationRad);
  return {
    kind: 'polygon',
    outerRect: computePointsBounds(points, {
      x: cx - halfW * scaleX,
      y: cy - halfH * scaleY,
      width: halfW * scaleX * 2,
      height: halfH * scaleY * 2,
    }),
    cx,
    cy,
    points,
    cornerRadius,
    fill,
    stroke,
    strokeWidth,
    lineDash: spec.lineDash,
    opacity,
  };
}

export function normalizeNodeOverlayIcon(raw: unknown): NodeOverlayIconSpec | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const icon = raw.trim();
    if (!icon) return null;
    return { icon };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const icon = typeof obj.icon === 'string' ? obj.icon.trim() : '';
  const svgPath = typeof obj.svgPath === 'string' ? obj.svgPath.trim() : undefined;
  if (!icon && !svgPath) return null;
  return {
    icon: icon || 'custom',
    position: typeof obj.position === 'string' ? (obj.position as NodeOverlayIconSpec['position']) : undefined,
    size: typeof obj.size === 'number' ? obj.size : undefined,
    color: typeof obj.color === 'string' ? obj.color : undefined,
    backdrop: typeof obj.backdrop === 'string' ? obj.backdrop : undefined,
    strokeColor: typeof obj.strokeColor === 'string' ? obj.strokeColor : undefined,
    opacity: typeof obj.opacity === 'number' ? obj.opacity : undefined,
    strokeWidth: typeof obj.strokeWidth === 'number' ? obj.strokeWidth : undefined,
    svgPath,
  };
}

function defaultOverlayColor(icon: string): string {
  switch (icon.toLowerCase()) {
    case 'cross':
    case 'x':
    case 'error':
    case 'ban':
      return '#EF4444';
    case 'check':
    case 'ok':
    case 'success':
      return '#10B981';
    case 'warning':
    case 'warn':
    case 'pause':
      return '#F59E0B';
    case 'offline':
    case 'lock':
      return '#94A3B8';
    default:
      return '#38BDF8';
  }
}

export interface ResolvedNodeOverlayIconGeometry {
  readonly icon: string;
  readonly cx: number;
  readonly cy: number;
  readonly size: number;
  readonly radius: number;
  readonly color: string;
  readonly backdrop: string;
  readonly strokeColor?: string;
  readonly strokeWidth: number;
  readonly opacity: number;
  readonly svgPath?: string;
}

export function resolveNodeOverlayIconGeometry(
  bounds: Rect,
  rawOverlay: unknown,
  theme: ResolvedTheme,
  alphaMul = 1
): ResolvedNodeOverlayIconGeometry | null {
  const spec = normalizeNodeOverlayIcon(rawOverlay);
  if (!spec) return null;

  const pos = spec.position ?? 'center';
  const defaultSize = pos === 'center' ? Math.max(18, Math.min(44, Math.min(bounds.width, bounds.height) * 0.54)) : 20;
  const size = Math.max(12, Math.min(64, spec.size ?? defaultSize));
  const pad = 6;
  let cx = bounds.x + bounds.width * 0.5;
  let cy = bounds.y + bounds.height * 0.5;
  if (pos === 'top-left') {
    cx = bounds.x + pad + size * 0.35;
    cy = bounds.y + pad + size * 0.35;
  } else if (pos === 'top-right') {
    cx = bounds.x + bounds.width - pad - size * 0.35;
    cy = bounds.y + pad + size * 0.35;
  } else if (pos === 'bottom-left') {
    cx = bounds.x + pad + size * 0.35;
    cy = bounds.y + bounds.height - pad - size * 0.35;
  } else if (pos === 'bottom-right') {
    cx = bounds.x + bounds.width - pad - size * 0.35;
    cy = bounds.y + bounds.height - pad - size * 0.35;
  }

  const color = spec.color ?? defaultOverlayColor(spec.icon);
  const backdrop =
    spec.backdrop !== undefined
      ? spec.backdrop
      : theme.colorScheme === 'light'
        ? 'rgba(255, 255, 255, 0.88)'
        : 'rgba(15, 23, 42, 0.82)';
  const strokeWidth = spec.strokeWidth ?? Math.max(2.2, size * 0.14);

  return {
    icon: spec.icon,
    cx,
    cy,
    size,
    radius: size * 0.5,
    color,
    backdrop,
    strokeColor: spec.strokeColor,
    strokeWidth,
    opacity: Math.max(0, Math.min(1, (spec.opacity ?? 1) * alphaMul)),
    svgPath: spec.svgPath,
  };
}
