import type {
  NodeOverlayIconSpec,
  NodeUnderlayShape,
  NodeUnderlaySpec,
  Point,
  Rect,
  ResolvedTheme,
  TopoEngineInstance,
} from '@nova-cbb/topo-core';
import { resolveThemeTokenColor } from '@nova-cbb/topo-scene';
import { drawRoundRectPath, getOrLoadCanvasImage } from './canvas-primitives';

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

/** 内置矢量底托路径（24×24 viewBox） */
const BUILTIN_UNDERLAY_SVG_PATHS: Readonly<Record<string, string>> = {
  shield: 'M12 2L20 5.5V11.8C20 16.9 16.6 21.1 12 22.5C7.4 21.1 4 16.9 4 11.8V5.5L12 2Z',
  cloud: 'M7 19H17.5C19.98 19 22 17.05 22 14.65C22 12.42 20.26 10.58 18.04 10.34C17.42 7.28 14.72 5 11.5 5C7.91 5 5 7.86 5 11.4C5 11.56 5.01 11.72 5.02 11.88C3.28 12.46 2 14.08 2 16C2 17.66 4.24 19 7 19Z',
};

const UNDERLAY_PATH2D_CACHE = new Map<string, Path2D>();

function getCachedPath2D(svgPath: string): Path2D | null {
  if (typeof Path2D === 'undefined') return null;
  let p2d = UNDERLAY_PATH2D_CACHE.get(svgPath);
  if (!p2d) {
    if (UNDERLAY_PATH2D_CACHE.size >= 256) UNDERLAY_PATH2D_CACHE.clear();
    p2d = new Path2D(svgPath);
    UNDERLAY_PATH2D_CACHE.set(svgPath, p2d);
  }
  return p2d;
}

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
        .filter(
          (p): p is Point =>
            Boolean(p && typeof p === 'object' && typeof (p as Point).x === 'number' && typeof (p as Point).y === 'number')
        )
        .map(p => ({ x: p.x, y: p.y }))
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

function tracePolygonPath(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<readonly [number, number]>,
  cornerRadius = 0
): void {
  const n = pts.length;
  if (n < 3) return;
  ctx.beginPath();
  if (cornerRadius <= 0.5) {
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < n; i++) {
      ctx.lineTo(pts[i]![0], pts[i]![1]);
    }
    ctx.closePath();
    return;
  }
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
    if (i === 0) ctx.moveTo(p1x, p1y);
    else ctx.lineTo(p1x, p1y);
    ctx.quadraticCurveTo(curr[0], curr[1], p2x, p2y);
  }
  ctx.closePath();
}

function drawSvgPathInRect(
  ctx: CanvasRenderingContext2D,
  svgPath: string,
  vbW: number,
  vbH: number,
  rect: Rect,
  fillCss: string,
  strokeCss: string,
  strokeWidth: number,
  lineDash?: number[]
): void {
  const p2d = getCachedPath2D(svgPath);
  if (!p2d) return;
  const sx = rect.width / vbW;
  const sy = rect.height / vbH;
  ctx.save();
  ctx.translate(rect.x, rect.y);
  ctx.scale(sx, sy);
  if (fillCss && fillCss !== 'none' && fillCss !== 'transparent') {
    ctx.fillStyle = fillCss;
    ctx.fill(p2d);
  }
  if (strokeCss && strokeCss !== 'none' && strokeWidth > 0) {
    const avgScale = Math.max(0.01, (sx + sy) * 0.5);
    ctx.strokeStyle = strokeCss;
    ctx.lineWidth = strokeWidth / avgScale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (lineDash && lineDash.length > 0) {
      ctx.setLineDash(lineDash.map(d => d / avgScale));
    }
    ctx.stroke(p2d);
  }
  ctx.restore();
}

export function drawNodeUnderlay(
  ctx: CanvasRenderingContext2D,
  bounds: Rect,
  rawUnderlay: unknown,
  theme: ResolvedTheme,
  alphaMul = 1,
  engine?: TopoEngineInstance,
  onImageLoaded?: () => void
): void {
  const spec = normalizeNodeUnderlay(rawUnderlay);
  if (!spec) return;

  const padX =
    typeof spec.padding === 'number'
      ? spec.padding
      : typeof spec.padding?.x === 'number'
        ? spec.padding.x
        : 18;
  const padY =
    typeof spec.padding === 'number'
      ? spec.padding
      : typeof spec.padding?.y === 'number'
        ? spec.padding.y
        : 14;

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
  const defaultFill =
    theme.colorScheme === 'light' ? 'rgba(16, 185, 129, 0.08)' : 'rgba(16, 185, 129, 0.12)';
  const fillCss = spec.fill ?? defaultFill;
  const strokeCss = spec.stroke ?? defaultStroke;
  const strokeWidth = spec.strokeWidth ?? 1.8;
  const opacity = (spec.opacity ?? 0.95) * alphaMul;
  const cornerRadius = spec.radius ?? 4;
  const rotRad = ((spec.rotation ?? 0) * Math.PI) / 180;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));

  // 1) 自定义图片底托
  if (spec.image) {
    const imgEntry = getOrLoadCanvasImage(spec.image, onImageLoaded);
    if (imgEntry && imgEntry.status === 'loaded' && imgEntry.img.naturalWidth > 0 && imgEntry.img.naturalHeight > 0) {
      if (rotRad !== 0) {
        ctx.translate(cx, cy);
        ctx.rotate(rotRad);
        ctx.drawImage(imgEntry.img, -halfW, -halfH, halfW * 2, halfH * 2);
      } else {
        ctx.drawImage(imgEntry.img, outerRect.x, outerRect.y, outerRect.width, outerRect.height);
      }
      ctx.restore();
      return;
    }
  }

  // 2) 自定义 SVG Path 底托
  if (spec.svgPath) {
    const vbW = Array.isArray(spec.viewBox) ? spec.viewBox[0] : (spec.viewBox ?? 24);
    const vbH = Array.isArray(spec.viewBox) ? spec.viewBox[1] : (spec.viewBox ?? 24);
    if (rotRad !== 0) {
      ctx.translate(cx, cy);
      ctx.rotate(rotRad);
      drawSvgPathInRect(
        ctx,
        spec.svgPath,
        vbW,
        vbH,
        { x: -halfW, y: -halfH, width: halfW * 2, height: halfH * 2 },
        fillCss,
        strokeCss,
        strokeWidth,
        spec.lineDash
      );
    } else {
      drawSvgPathInRect(ctx, spec.svgPath, vbW, vbH, outerRect, fillCss, strokeCss, strokeWidth, spec.lineDash);
    }
    ctx.restore();
    return;
  }

  // 3) 自定义已注册图标或内置矢量图标底托
  if (spec.icon) {
    const registered = engine?.plugins.getIcon(spec.icon);
    const builtinPath = BUILTIN_UNDERLAY_SVG_PATHS[spec.icon.toLowerCase()];
    if (registered?.draw) {
      if (rotRad !== 0) {
        ctx.translate(cx, cy);
        ctx.rotate(rotRad);
        try {
          registered.draw(ctx, { x: -halfW, y: -halfH, width: halfW * 2, height: halfH * 2 }, strokeCss);
        } catch {
          // 隔离自定义图标绘制异常
        }
      } else {
        try {
          registered.draw(ctx, outerRect, strokeCss);
        } catch {
          // 隔离自定义图标绘制异常
        }
      }
      ctx.restore();
      return;
    }
    const resolvedSvg = registered?.svgPath ?? builtinPath;
    if (resolvedSvg) {
      const vb = registered?.viewBox ?? 24;
      if (rotRad !== 0) {
        ctx.translate(cx, cy);
        ctx.rotate(rotRad);
        drawSvgPathInRect(
          ctx,
          resolvedSvg,
          vb,
          vb,
          { x: -halfW, y: -halfH, width: halfW * 2, height: halfH * 2 },
          fillCss,
          strokeCss,
          strokeWidth,
          spec.lineDash
        );
      } else {
        drawSvgPathInRect(ctx, resolvedSvg, vb, vb, outerRect, fillCss, strokeCss, strokeWidth, spec.lineDash);
      }
      ctx.restore();
      return;
    }
  }

  // 4) 内置矢量图形（shield / cloud）
  const shape: NodeUnderlayShape = spec.shape ?? 'hexagon';
  if (shape === 'shield' || shape === 'cloud') {
    const svgPath = BUILTIN_UNDERLAY_SVG_PATHS[shape]!;
    const expandedRect: Rect = {
      x: cx - halfW * 1.15,
      y: cy - halfH * 1.24,
      width: halfW * 2.3,
      height: halfH * 2.48,
    };
    if (rotRad !== 0) {
      ctx.translate(cx, cy);
      ctx.rotate(rotRad);
      drawSvgPathInRect(
        ctx,
        svgPath,
        24,
        24,
        {
          x: -expandedRect.width * 0.5,
          y: -expandedRect.height * 0.5,
          width: expandedRect.width,
          height: expandedRect.height,
        },
        fillCss,
        strokeCss,
        strokeWidth,
        spec.lineDash
      );
    } else {
      drawSvgPathInRect(ctx, svgPath, 24, 24, expandedRect, fillCss, strokeCss, strokeWidth, spec.lineDash);
    }
    ctx.restore();
    return;
  }

  // 5) 自定义顶点多边形或内置几何多边形
  if (spec.points && spec.points.length >= 3) {
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    const mapped: Array<[number, number]> = spec.points.map(p => {
      const lx = p.x * halfW * 2;
      const ly = p.y * halfH * 2;
      return [cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR];
    });
    tracePolygonPath(ctx, mapped, cornerRadius);
  } else if (shape === 'rect') {
    if (rotRad !== 0) {
      ctx.translate(cx, cy);
      ctx.rotate(rotRad);
      drawRoundRectPath(ctx, { x: -halfW, y: -halfH, width: halfW * 2, height: halfH * 2 }, cornerRadius);
    } else {
      drawRoundRectPath(ctx, outerRect, cornerRadius);
    }
  } else if (shape === 'circle') {
    ctx.beginPath();
    ctx.ellipse(cx, cy, halfW * 1.12, halfH * 1.18, rotRad, 0, Math.PI * 2);
  } else if (shape === 'star') {
    const pts = buildStarPoints(cx, cy, halfW * 1.32, halfH * 1.42, 5, 0.54, -Math.PI / 2 + rotRad);
    tracePolygonPath(ctx, pts, cornerRadius * 0.6);
  } else if (shape === 'trapezoid') {
    const topHalfW = halfW * 0.82;
    const botHalfW = halfW * 1.12;
    const hY = halfH * 1.06;
    const rawPts: Array<[number, number]> = [
      [-topHalfW, -hY],
      [topHalfW, -hY],
      [botHalfW, hY],
      [-botHalfW, hY],
    ];
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    tracePolygonPath(
      ctx,
      rawPts.map(([lx, ly]) => [cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR]),
      cornerRadius
    );
  } else if (shape === 'parallelogram') {
    const skew = halfW * 0.22;
    const hY = halfH * 1.06;
    const rawPts: Array<[number, number]> = [
      [-halfW + skew, -hY],
      [halfW + skew, -hY],
      [halfW - skew, hY],
      [-halfW - skew, hY],
    ];
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    tracePolygonPath(
      ctx,
      rawPts.map(([lx, ly]) => [cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR]),
      cornerRadius
    );
  } else {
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
    const pts = buildPolygonPoints(cx, cy, halfW * scaleX, halfH * scaleY, sides, baseRot + rotRad);
    tracePolygonPath(ctx, pts, cornerRadius);
  }

  if (fillCss && fillCss !== 'none' && fillCss !== 'transparent') {
    ctx.fillStyle = fillCss;
    ctx.fill();
  }
  if (strokeCss && strokeCss !== 'none' && strokeWidth > 0) {
    ctx.strokeStyle = strokeCss;
    ctx.lineWidth = strokeWidth;
    if (spec.lineDash && spec.lineDash.length > 0) {
      ctx.setLineDash(spec.lineDash);
    }
    ctx.stroke();
  }
  ctx.restore();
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

const OVERLAY_PATH2D_CACHE = new Map<string, Path2D>();

export function drawNodeOverlayIcon(
  ctx: CanvasRenderingContext2D,
  bounds: Rect,
  rawOverlay: unknown,
  theme: ResolvedTheme,
  alphaMul = 1
): void {
  const spec = normalizeNodeOverlayIcon(rawOverlay);
  if (!spec) return;

  const pos = spec.position ?? 'center';
  const defaultSize =
    pos === 'center'
      ? Math.max(18, Math.min(44, Math.min(bounds.width, bounds.height) * 0.54))
      : 20;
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
  const strokeW = spec.strokeWidth ?? Math.max(2.2, size * 0.14);
  const r = size * 0.5;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, (spec.opacity ?? 1) * alphaMul));

  if (backdrop && backdrop !== 'none' && backdrop !== 'transparent') {
    ctx.fillStyle = backdrop;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    ctx.fill();
    if (spec.strokeColor) {
      ctx.strokeStyle = spec.strokeColor;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  if (spec.svgPath && typeof Path2D !== 'undefined') {
    let p2d = OVERLAY_PATH2D_CACHE.get(spec.svgPath);
    if (!p2d) {
      if (OVERLAY_PATH2D_CACHE.size >= 128) OVERLAY_PATH2D_CACHE.clear();
      p2d = new Path2D(spec.svgPath);
      OVERLAY_PATH2D_CACHE.set(spec.svgPath, p2d);
    }
    const scale = size / 24;
    ctx.save();
    ctx.translate(cx - size * 0.5, cy - size * 0.5);
    ctx.scale(scale, scale);
    ctx.strokeStyle = color;
    ctx.lineWidth = strokeW / scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(p2d);
    ctx.restore();
    ctx.restore();
    return;
  }

  const key = spec.icon.toLowerCase();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const ir = r * 0.62;
  if (key === 'cross' || key === 'x' || key === 'error') {
    ctx.beginPath();
    ctx.moveTo(cx - ir, cy - ir);
    ctx.lineTo(cx + ir, cy + ir);
    ctx.moveTo(cx + ir, cy - ir);
    ctx.lineTo(cx - ir, cy + ir);
    ctx.stroke();
  } else if (key === 'check' || key === 'ok' || key === 'success') {
    ctx.beginPath();
    ctx.moveTo(cx - ir * 0.9, cy + ir * 0.05);
    ctx.lineTo(cx - ir * 0.2, cy + ir * 0.72);
    ctx.lineTo(cx + ir * 0.95, cy - ir * 0.65);
    ctx.stroke();
  } else if (key === 'warning' || key === 'warn') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - ir * 0.95);
    ctx.lineTo(cx + ir * 0.95, cy + ir * 0.8);
    ctx.lineTo(cx - ir * 0.95, cy + ir * 0.8);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - ir * 0.3);
    ctx.lineTo(cx, cy + ir * 0.25);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy + ir * 0.55, Math.max(1.2, strokeW * 0.45), 0, Math.PI * 2);
    ctx.fill();
  } else if (key === 'ban' || key === 'offline') {
    ctx.beginPath();
    ctx.arc(cx, cy, ir * 0.95, 0, Math.PI * 2);
    ctx.stroke();
    const d = ir * 0.67;
    ctx.beginPath();
    ctx.moveTo(cx - d, cy + d);
    ctx.lineTo(cx + d, cy - d);
    ctx.stroke();
  } else if (key === 'pause') {
    const barW = Math.max(2.5, ir * 0.35);
    const barH = ir * 1.4;
    ctx.fillRect(cx - ir * 0.55, cy - barH * 0.5, barW, barH);
    ctx.fillRect(cx + ir * 0.2, cy - barH * 0.5, barW, barH);
  } else if (key === 'lock') {
    const bw = ir * 1.4;
    const bh = ir * 1.05;
    ctx.beginPath();
    ctx.arc(cx, cy - bh * 0.35, ir * 0.46, Math.PI, 0);
    ctx.stroke();
    drawRoundRectPath(ctx, { x: cx - bw * 0.5, y: cy - bh * 0.15, width: bw, height: bh }, 2.5);
    ctx.fill();
  } else if (key === 'question') {
    ctx.font = `700 ${Math.round(size * 0.78)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', cx, cy + 1);
  } else {
    ctx.font = `700 ${Math.round(size * 0.75)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.icon.slice(0, 2), cx, cy + 0.5);
  }

  ctx.restore();
}
