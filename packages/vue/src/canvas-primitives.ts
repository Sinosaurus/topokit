import type { BadgeImageFit, BadgeShape, Rect, ResolvedTheme, TopoEngineInstance } from '@nova-cbb/topo-core';
import { buildTintedSvgDataUri, drawSvgIconOnCanvas, isSvgIconSource } from './svg-icon-cache';
import type { AggregatedBadgeConfig } from './types';

export interface FlowOverlayPalette {
  /** 流式激活主色 */
  activeColor: string;
  /** 常驻流式高亮色（无逐步动画时） */
  persistentColor: string;
  /** 已完成步骤色 */
  completedColor: string;
  /** 路径搜索高亮色 */
  highlightColor: string;
  /** 端点吸附悬停色 */
  endpointHoverColor: string;
  /** 未到达步骤徽章底色 */
  pendingBadgeBg: string;
  /** 徽章边框与文字色 */
  badgeStroke: string;
  badgeText: string;
  /** 流式连线内部脉冲虚线色 */
  pulseDashColor: string;
  /** 控制手柄填充色 */
  handleFill: string;
}

function rgbaTupleToCss(rgba: readonly [number, number, number, number] | undefined): string | undefined {
  if (!rgba) return undefined;
  const a = rgba[3] / 255;
  return a >= 0.995
    ? `rgb(${rgba[0]}, ${rgba[1]}, ${rgba[2]})`
    : `rgba(${rgba[0]}, ${rgba[1]}, ${rgba[2]}, ${a.toFixed(3)})`;
}

/**
 * 基于当前 ResolvedTheme（light / dark）派生流式高亮与交互叠加层的语义色板，
 * 确保浅色与深色主题下均具备高对比度与视觉一致性。
 */
export function resolveFlowPalette(theme: ResolvedTheme, customFlowColor?: string): FlowOverlayPalette {
  const isLight = theme.colorScheme === 'light';
  const warnToken = rgbaTupleToCss(theme.colors.get('color.level.warning'));
  const okToken = rgbaTupleToCss(theme.colors.get('color.level.normal'));
  const surfaceToken = rgbaTupleToCss(theme.colors.get('color.node.surface'));
  const subToken = rgbaTupleToCss(theme.colors.get('color.text.secondary'));

  return {
    activeColor: customFlowColor ?? (isLight ? '#EA580C' : '#F97316'),
    persistentColor: isLight ? '#0891B2' : '#22D3EE',
    completedColor: isLight ? '#0369A1' : '#0284C7',
    highlightColor: warnToken ?? (isLight ? '#D97706' : '#F59E0B'),
    endpointHoverColor: okToken ?? (isLight ? '#059669' : '#10B981'),
    pendingBadgeBg: subToken ?? (isLight ? '#64748B' : '#475569'),
    badgeStroke: isLight ? (surfaceToken ?? '#FFFFFF') : '#FFFFFF',
    badgeText: '#FFFFFF',
    pulseDashColor: isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(255, 255, 255, 0.92)',
    handleFill: surfaceToken ?? '#FFFFFF',
  };
}

export function drawRoundRectPath(ctx: CanvasRenderingContext2D, r: Rect, radius: number): void {
  const rad = Math.max(0, Math.min(radius, r.width * 0.5, r.height * 0.5));
  ctx.beginPath();
  if (rad <= 0.5) {
    ctx.rect(r.x, r.y, r.width, r.height);
    return;
  }
  // 优先使用现代 Canvas 2D 原生 roundRect()，针对 Chrome < 99 等老旧环境自动回退至手动贝塞尔路径
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(r.x, r.y, r.width, r.height, rad);
    return;
  }
  ctx.moveTo(r.x + rad, r.y);
  ctx.lineTo(r.x + r.width - rad, r.y);
  ctx.quadraticCurveTo(r.x + r.width, r.y, r.x + r.width, r.y + rad);
  ctx.lineTo(r.x + r.width, r.y + r.height - rad);
  ctx.quadraticCurveTo(r.x + r.width, r.y + r.height, r.x + r.width - rad, r.y + r.height);
  ctx.lineTo(r.x + rad, r.y + r.height);
  ctx.quadraticCurveTo(r.x, r.y + r.height, r.x, r.y + r.height - rad);
  ctx.lineTo(r.x, r.y + rad);
  ctx.quadraticCurveTo(r.x, r.y, r.x + rad, r.y);
  ctx.closePath();
}

const SCRATCH_TRIM_4 = new Float32Array(4);
const SCRATCH_TRIM_6 = new Float32Array(6);

export function trimEdgePath(
  pts: Float32Array,
  curveKind: 0 | 1 | 2,
  trimStart: number,
  trimEnd: number
): Float32Array {
  if ((trimStart <= 0 && trimEnd <= 0) || pts.length < 4) return pts;
  const out = pts.length === 4 ? SCRATCH_TRIM_4 : pts.length === 6 ? SCRATCH_TRIM_6 : new Float32Array(pts.length);
  out.set(pts);
  if (curveKind === 1 && out.length >= 6) {
    const x0 = out[0]!, y0 = out[1]!, cx = out[2]!, cy = out[3]!, x2 = out[4]!, y2 = out[5]!;
    const approx = Math.hypot(cx - x0, cy - y0) + Math.hypot(x2 - cx, y2 - cy);
    if (approx <= trimStart + trimEnd + 4) return out;
    const t0 = trimStart > 0 ? Math.min(0.4, trimStart / approx) : 0;
    const t1 = trimEnd > 0 ? Math.max(0.6, 1 - trimEnd / approx) : 1;
    if (t0 >= t1) return out;
    const q = (t: number): [number, number] => {
      const m = 1 - t;
      return [m * m * x0 + 2 * m * t * cx + t * t * x2, m * m * y0 + 2 * m * t * cy + t * t * y2];
    };
    const [sx, sy] = q(t0);
    const [ex, ey] = q(t1);
    const [mx, my] = q((t0 + t1) * 0.5);
    out[0] = sx; out[1] = sy;
    out[2] = 2 * mx - 0.5 * (sx + ex); out[3] = 2 * my - 0.5 * (sy + ey);
    out[4] = ex; out[5] = ey;
    return out;
  }
  const n = out.length >> 1;
  if (trimStart > 0 && n >= 2) {
    const dx = out[2]! - out[0]!, dy = out[3]! - out[1]!, seg = Math.hypot(dx, dy);
    if (seg > trimStart + 2) { const k = trimStart / seg; out[0] = out[0]! + dx * k; out[1] = out[1]! + dy * k; }
  }
  if (trimEnd > 0 && n >= 2) {
    const li = (n - 1) * 2, pi = (n - 2) * 2;
    const dx = out[li]! - out[pi]!, dy = out[li + 1]! - out[pi + 1]!, seg = Math.hypot(dx, dy);
    if (seg > trimEnd + 2) { const k = trimEnd / seg; out[li] = out[li]! - dx * k; out[li + 1] = out[li + 1]! - dy * k; }
  }
  return out;
}

export function drawCenteredFlowDashes(
  ctx: CanvasRenderingContext2D,
  pts: Float32Array,
  curveKind: 0 | 1 | 2,
  dashLen: number,
  gapLen: number,
  phasePx: number,
  halfW: number
): void {
  if (pts.length < 4) return;
  const xs: number[] = [];
  const ys: number[] = [];
  if (curveKind === 1 && pts.length >= 6) {
    const x0 = pts[0]!, y0 = pts[1]!, cx = pts[2]!, cy = pts[3]!, x2 = pts[4]!, y2 = pts[5]!;
    const chord = Math.hypot(x2 - x0, y2 - y0) || 1;
    const dev = Math.abs((cx - x0) * (y2 - y0) - (cy - y0) * (x2 - x0)) / chord;
    if (dev < 0.5) {
      xs.push(x0, x2);
      ys.push(y0, y2);
    } else {
      for (let s = 0; s <= 24; s++) {
        const t = s / 24, m = 1 - t;
        xs.push(m * m * x0 + 2 * m * t * cx + t * t * x2);
        ys.push(m * m * y0 + 2 * m * t * cy + t * t * y2);
      }
    }
  } else {
    for (let i = 0; i + 1 < pts.length; i += 2) {
      xs.push(pts[i]!);
      ys.push(pts[i + 1]!);
    }
  }
  const n = xs.length;
  if (n < 2) return;
  const cum: number[] = [0];
  for (let i = 1; i < n; i++) {
    cum.push(cum[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, ys[i]! - ys[i - 1]!));
  }
  const total = cum[n - 1]!;
  if (total < 2) return;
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
  const period = dashLen + gapLen;
  const offset = ((phasePx % period) + period) % period;
  for (let d = offset - period; d < total; d += period) {
    const s0 = Math.max(0, d);
    const s1 = Math.min(total, d + dashLen);
    if (s1 - s0 < 1.5) continue;
    const [ax, ay] = sampleAt(s0);
    const [bx, by] = sampleAt(s1);
    const segLen = Math.hypot(bx - ax, by - ay);
    if (segLen < 1) continue;
    ctx.save();
    ctx.translate((ax + bx) * 0.5, (ay + by) * 0.5);
    ctx.rotate(Math.atan2(by - ay, bx - ax));
    drawRoundRectPath(ctx, { x: -segLen * 0.5, y: -halfW, width: segLen, height: halfW * 2 }, halfW);
    ctx.fill();
    ctx.restore();
  }
}

export function drawRoundedPolyline(ctx: CanvasRenderingContext2D, pts: Float32Array, cornerRadius = 6): void {
  const nPts = Math.floor(pts.length / 2);
  if (nPts < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0]!, pts[1]!);
  if (cornerRadius <= 0 || nPts === 2) {
    for (let i = 1; i < nPts; i++) {
      ctx.lineTo(pts[i * 2]!, pts[i * 2 + 1]!);
    }
    return;
  }
  for (let i = 1; i < nPts - 1; i++) {
    const px = pts[(i - 1) * 2]!;
    const py = pts[(i - 1) * 2 + 1]!;
    const cx = pts[i * 2]!;
    const cy = pts[i * 2 + 1]!;
    const nx = pts[(i + 1) * 2]!;
    const ny = pts[(i + 1) * 2 + 1]!;
    const len1 = Math.hypot(cx - px, cy - py);
    const len2 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(cornerRadius, len1 * 0.45, len2 * 0.45);
    if (r < 0.5) {
      ctx.lineTo(cx, cy);
    } else {
      ctx.arcTo(cx, cy, nx, ny, r);
    }
  }
  ctx.lineTo(pts[(nPts - 1) * 2]!, pts[(nPts - 1) * 2 + 1]!);
}

export function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  color: string,
  size = 7,
  kind: 'triangle' | 'vee' | 'circle' = 'triangle'
): void {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  ctx.save();
  if (kind === 'circle') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(toX - ux * (size * 0.5), toY - uy * (size * 0.5), size * 0.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'vee') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(toX - ux * size + px * (size * 0.55), toY - uy * size + py * (size * 0.55));
    ctx.lineTo(toX, toY);
    ctx.lineTo(toX - ux * size - px * (size * 0.55), toY - uy * size - py * (size * 0.55));
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - ux * size + px * (size * 0.52), toY - uy * size + py * (size * 0.52));
    ctx.lineTo(toX - ux * size - px * (size * 0.52), toY - uy * size - py * (size * 0.52));
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  overflow: 'ellipsis' | 'clip'
): string {
  if (maxWidth <= 8 || ctx.measureText(text).width <= maxWidth) return text;
  const suffix = overflow === 'ellipsis' ? '…' : '';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + suffix).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + suffix : suffix;
}

const MAX_ICON_PATH2D_CACHE = 512;
const ICON_PATH2D_CACHE = new Map<string, Path2D>();
const MAX_ICON_SPRITE_CACHE = 256;
const ICON_SPRITE_CACHE = new Map<string, HTMLCanvasElement>();

function getOrCreateIconSprite(
  svgPath: string,
  viewBox: number,
  tint: string,
  spritePx: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${svgPath}|${viewBox}|${tint}|${spritePx}`;
  const cached = ICON_SPRITE_CACHE.get(key);
  if (cached) return cached;
  const off = document.createElement('canvas');
  off.width = spritePx;
  off.height = spritePx;
  const octx = off.getContext('2d');
  if (!octx) return null;
  let p2d = ICON_PATH2D_CACHE.get(svgPath);
  if (!p2d) {
    if (ICON_PATH2D_CACHE.size >= MAX_ICON_PATH2D_CACHE) ICON_PATH2D_CACHE.clear();
    p2d = new Path2D(svgPath);
    ICON_PATH2D_CACHE.set(svgPath, p2d);
  }
  const scale = spritePx / viewBox;
  octx.scale(scale, scale);
  octx.strokeStyle = tint;
  octx.lineWidth = 1.6 / (spritePx / 2 / viewBox);
  octx.lineCap = 'round';
  octx.lineJoin = 'round';
  octx.stroke(p2d);
  if (ICON_SPRITE_CACHE.size >= MAX_ICON_SPRITE_CACHE) ICON_SPRITE_CACHE.clear();
  ICON_SPRITE_CACHE.set(key, off);
  return off;
}

/**
 * 可扩展模板图标渲染器：优先从 PluginHost 图标注册表加载 SVG Path2D 或自定义绘制回调，
 * 对 Path2D 图标按 (path, tint, size) 预光栅化为离屏精灵，高频缩放帧用 drawImage 替代逐笔 stroke(Path2D)。
 */
export function drawTemplateIcon(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  iconName: string,
  tint: string,
  engine?: TopoEngineInstance,
  onImageLoaded?: () => void
): void {
  if (drawSvgIconOnCanvas(ctx, rect, iconName, tint, onImageLoaded)) {
    return;
  }
  const registered = engine?.plugins.getIcon(iconName);
  if (registered?.draw) {
    ctx.save();
    try {
      registered.draw(ctx, rect, tint);
    } catch {
      // 插件图标绘制异常隔离，不影响主画布渲染
    } finally {
      ctx.restore();
    }
    return;
  }
  if (registered?.svgPath && typeof Path2D !== 'undefined') {
    const vb = registered.viewBox ?? 24;
    const size = Math.min(rect.width, rect.height) * 0.86;
    const ox = rect.x + (rect.width - size) * 0.5;
    const oy = rect.y + (rect.height - size) * 0.5;
    // 以 2x 超采样缓存离屏精灵，保证 Retina 与放大视角均清晰
    const spritePx = Math.min(96, Math.max(24, Math.ceil(size * 2)));
    const sprite = getOrCreateIconSprite(registered.svgPath, vb, tint, spritePx);
    if (sprite) {
      ctx.drawImage(sprite, ox, oy, size, size);
      return;
    }
    let p2d = ICON_PATH2D_CACHE.get(registered.svgPath);
    if (!p2d) {
      if (ICON_PATH2D_CACHE.size >= MAX_ICON_PATH2D_CACHE) {
        ICON_PATH2D_CACHE.clear();
      }
      p2d = new Path2D(registered.svgPath);
      ICON_PATH2D_CACHE.set(registered.svgPath, p2d);
    }
    const scale = size / vb;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    ctx.strokeStyle = tint;
    ctx.lineWidth = 1.6 / scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(p2d);
    ctx.restore();
    return;
  }
  const cx = rect.x + rect.width * 0.5;
  const cy = rect.y + rect.height * 0.5;
  const r = Math.min(rect.width, rect.height) * 0.42;
  ctx.save();
  ctx.strokeStyle = tint;
  ctx.lineWidth = 1.5;
  drawRoundRectPath(ctx, { x: cx - r * 0.75, y: cy - r * 0.75, width: r * 1.5, height: r * 1.5 }, 3);
  ctx.stroke();
  ctx.restore();
}

export interface CanvasImageCacheEntry {
  status: 'loading' | 'loaded' | 'error';
  img: HTMLImageElement;
  listeners: Set<() => void>;
}

const MAX_BADGE_IMAGE_CACHE = 256;
const BADGE_IMAGE_CACHE = new Map<string, CanvasImageCacheEntry>();

export function getOrLoadCanvasImage(src: string, onLoaded?: () => void): CanvasImageCacheEntry | null {
  if (!src || typeof Image === 'undefined') return null;
  let entry = BADGE_IMAGE_CACHE.get(src);
  if (!entry) {
    if (BADGE_IMAGE_CACHE.size >= MAX_BADGE_IMAGE_CACHE) {
      const oldestKey = BADGE_IMAGE_CACHE.keys().next().value;
      if (oldestKey !== undefined) BADGE_IMAGE_CACHE.delete(oldestKey);
    }
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    const listeners = new Set<() => void>();
    entry = { status: 'loading', img, listeners };
    BADGE_IMAGE_CACHE.set(src, entry);
    img.onload = () => {
      entry!.status = 'loaded';
      const cbs = Array.from(entry!.listeners);
      entry!.listeners.clear();
      for (const cb of cbs) cb();
    };
    img.onerror = () => {
      entry!.status = 'error';
      entry!.listeners.clear();
    };
    img.src = src;
  }
  if (entry.status === 'loading' && onLoaded) {
    entry.listeners.add(onLoaded);
  }
  return entry;
}

/** 将角标/徽章图片源（PNG/JPG/WebP URL、Data URI、内联 <svg> 源码）统一解析为可供 Canvas Image 加载的地址 */
export function resolveBadgeImageSource(image: string, imageTint?: string): string {
  const trimmed = image.trim();
  if (!trimmed) return '';
  if (isSvgIconSource(trimmed)) {
    return buildTintedSvgDataUri(trimmed, imageTint) ?? trimmed;
  }
  return trimmed;
}

export interface DrawBadgeOptions {
  cx: number;
  cy: number;
  radius: number;
  width?: number;
  height?: number;
  shape?: BadgeShape;
  text: string;
  image?: string;
  imageFit?: BadgeImageFit;
  imageTint?: string;
  icon?: string;
  fill: string;
  textColor: string;
  stroke?: string;
  strokeWidth?: number;
  borderRadius?: number;
  fontSize?: number;
  fontWeight?: number | string;
  fontFamily?: string;
  opacity?: number;
  engine?: TopoEngineInstance;
  /** true 时表示底圆已由 WebGL2 绘制，仅绘制图片/文字/悬停环 */
  skipFillCircle?: boolean;
  isHover?: boolean;
  hoverRingColor?: string;
  onImageLoaded?: () => void;
}

function traceBadgeShapePath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  shape: BadgeShape,
  borderRadius?: number
): void {
  if (shape === 'circle') {
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(w, h) * 0.5, 0, Math.PI * 2);
    return;
  }
  const rect: Rect = { x: cx - w * 0.5, y: cy - h * 0.5, width: w, height: h };
  const rad =
    typeof borderRadius === 'number' && Number.isFinite(borderRadius)
      ? Math.max(0, borderRadius)
      : shape === 'pill'
        ? h * 0.5
        : shape === 'square'
          ? 2
          : Math.min(6, h * 0.28);
  drawRoundRectPath(ctx, rect, rad);
}

/**
 * 节点角标渲染器：支持 circle / rounded / pill / square 四种形态、自定义边框/字号/透明度/图标、
 * 图片裁切渲染（异步缓存与回退）以及悬停态高亮环。
 */
export function drawBadgePrimitive(ctx: CanvasRenderingContext2D, opts: DrawBadgeOptions): void {
  const {
    cx,
    cy,
    radius,
    text,
    image,
    imageFit = 'cover',
    imageTint,
    icon,
    fill,
    textColor,
    stroke,
    strokeWidth,
    borderRadius,
    fontSize: customFontSize,
    fontWeight,
    fontFamily,
    opacity,
    engine,
    skipFillCircle,
    isHover,
    hoverRingColor,
    onImageLoaded,
  } = opts;
  const shape: BadgeShape = opts.shape ?? 'circle';
  const w = typeof opts.width === 'number' && Number.isFinite(opts.width) && opts.width > 0 ? opts.width : radius * 2;
  const h = typeof opts.height === 'number' && Number.isFinite(opts.height) && opts.height > 0 ? opts.height : radius * 2;

  const resolvedImageSrc = image ? resolveBadgeImageSource(image, imageTint) : '';
  const imgEntry = resolvedImageSrc ? getOrLoadCanvasImage(resolvedImageSrc, onImageLoaded) : null;
  const hasLoadedImage = Boolean(
    imgEntry && imgEntry.status === 'loaded' && imgEntry.img.naturalWidth > 0 && imgEntry.img.naturalHeight > 0
  );

  ctx.save();
  if (typeof opacity === 'number' && Number.isFinite(opacity)) {
    ctx.globalAlpha *= Math.max(0, Math.min(1, opacity));
  }

  if (!skipFillCircle || hasLoadedImage || shape !== 'circle') {
    ctx.fillStyle = fill;
    traceBadgeShapePath(ctx, cx, cy, w, h, shape, borderRadius);
    ctx.fill();
  }

  const fontScale = text.length >= 3 ? 0.88 : text.length === 2 ? 1.02 : 1.16;
  const fontSize =
    typeof customFontSize === 'number' && Number.isFinite(customFontSize) && customFontSize > 0
      ? customFontSize
      : Math.max(7.5, Math.min(15, radius * fontScale));

  if (hasLoadedImage && imgEntry && text && shape !== 'circle') {
    if (stroke && (strokeWidth ?? 1.2) > 0) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = strokeWidth ?? 1.2;
      traceBadgeShapePath(ctx, cx, cy, w, h, shape, borderRadius);
      ctx.stroke();
    }
    const thumbSz = Math.max(8, Math.min(h - 4, fontSize + 4));
    const thumbX = cx - w * 0.5 + 4;
    const thumbY = cy - thumbSz * 0.5;
    ctx.save();
    drawRoundRectPath(ctx, { x: thumbX, y: thumbY, width: thumbSz, height: thumbSz }, thumbSz * 0.5);
    ctx.clip();
    const iw = imgEntry.img.naturalWidth;
    const ih = imgEntry.img.naturalHeight;
    const scale = imageFit === 'contain' ? Math.min(thumbSz / iw, thumbSz / ih) : Math.max(thumbSz / iw, thumbSz / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(imgEntry.img, thumbX + (thumbSz - dw) * 0.5, thumbY + (thumbSz - dh) * 0.5, dw, dh);
    ctx.restore();

    ctx.fillStyle = textColor;
    ctx.font = `${fontWeight ?? 700} ${fontSize.toFixed(1)}px ${fontFamily ?? 'system-ui, sans-serif'}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, thumbX + thumbSz + 3, cy + 0.5);
  } else if (hasLoadedImage && imgEntry) {
    ctx.save();
    traceBadgeShapePath(ctx, cx, cy, w, h, shape, borderRadius);
    ctx.clip();
    const iw = imgEntry.img.naturalWidth;
    const ih = imgEntry.img.naturalHeight;
    const scale = imageFit === 'contain' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(imgEntry.img, cx - dw * 0.5, cy - dh * 0.5, dw, dh);
    ctx.restore();

    ctx.strokeStyle = isHover ? (hoverRingColor ?? '#38BDF8') : (stroke ?? 'rgba(255, 255, 255, 0.72)');
    ctx.lineWidth = isHover ? 2 : (strokeWidth ?? 1.2);
    traceBadgeShapePath(ctx, cx, cy, w, h, shape, borderRadius);
    ctx.stroke();
  } else {
    if (stroke && (strokeWidth ?? 1.2) > 0) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = strokeWidth ?? 1.2;
      traceBadgeShapePath(ctx, cx, cy, w, h, shape, borderRadius);
      ctx.stroke();
    }

    if (icon && text) {
      const iconSz = Math.min(h - 4, fontSize + 2);
      const totalGap = 3;
      const iconX = cx - w * 0.5 + 5;
      drawTemplateIcon(ctx, { x: iconX, y: cy - iconSz * 0.5, width: iconSz, height: iconSz }, icon, textColor, engine, onImageLoaded);
      ctx.fillStyle = textColor;
      ctx.font = `${fontWeight ?? 700} ${fontSize.toFixed(1)}px ${fontFamily ?? 'system-ui, sans-serif'}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, iconX + iconSz + totalGap, cy + 0.5);
    } else if (icon) {
      const iconSz = Math.min(w, h) * 0.68;
      drawTemplateIcon(
        ctx,
        { x: cx - iconSz * 0.5, y: cy - iconSz * 0.5, width: iconSz, height: iconSz },
        icon,
        textColor,
        engine,
        onImageLoaded
      );
    } else if (text) {
      ctx.fillStyle = textColor;
      ctx.font = `${fontWeight ?? 700} ${fontSize.toFixed(1)}px ${fontFamily ?? 'system-ui, sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, cx, cy + 0.5);
    }
  }

  if (isHover) {
    ctx.strokeStyle = hoverRingColor ?? '#38BDF8';
    ctx.lineWidth = 2;
    traceBadgeShapePath(ctx, cx, cy, w + 4.4, h + 4.4, shape, borderRadius !== undefined ? borderRadius + 2 : undefined);
    ctx.stroke();
  }
  ctx.restore();
}

/** 从节点或分组 attrs 中提取聚合徽章配置（支持 attrs.aggregatedBadgeImage 与 attrs.aggregatedBadge 对象） */
export function extractAggregatedBadgeConfig(attrs?: Record<string, unknown> | null): AggregatedBadgeConfig | null {
  if (!attrs || typeof attrs !== 'object') return null;
  const rawObj = attrs.aggregatedBadge;
  const rawImg = typeof attrs.aggregatedBadgeImage === 'string' ? attrs.aggregatedBadgeImage.trim() : '';
  if (!rawImg && (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj))) return null;
  const obj = rawObj && typeof rawObj === 'object' && !Array.isArray(rawObj) ? (rawObj as Record<string, unknown>) : {};
  const image = typeof obj.image === 'string' && obj.image.trim() ? obj.image.trim() : (rawImg || undefined);
  const shape = obj.shape === 'circle' || obj.shape === 'rounded' || obj.shape === 'pill' || obj.shape === 'square'
    ? obj.shape
    : undefined;
  return {
    image,
    imageFit: obj.imageFit === 'contain' || obj.imageFit === 'cover' ? obj.imageFit : undefined,
    imageTint: typeof obj.imageTint === 'string' && obj.imageTint.trim() ? obj.imageTint.trim() : undefined,
    text: typeof obj.text === 'string' ? obj.text : undefined,
    fill: typeof obj.fill === 'string' && obj.fill.trim() ? obj.fill.trim() : undefined,
    textColor: typeof obj.textColor === 'string' && obj.textColor.trim() ? obj.textColor.trim() : undefined,
    stroke: typeof obj.stroke === 'string' && obj.stroke.trim() ? obj.stroke.trim() : undefined,
    shape,
    size: typeof obj.size === 'number' && Number.isFinite(obj.size) && obj.size > 0 ? obj.size : undefined,
  };
}

/** 绘制节点或折叠分组右上角的聚合计数徽章（支持纯图片、图片+计数并排及默认文字胶囊） */
export function drawAggregatedCountBadge(
  ctx: CanvasRenderingContext2D,
  params: {
    rightX: number;
    topY: number;
    count: number;
    defaultFill: string;
    defaultStroke?: string;
    attrs?: Record<string, unknown> | null;
    onImageLoaded?: () => void;
  }
): void {
  const cfg = extractAggregatedBadgeConfig(params.attrs);
  const text = cfg?.text !== undefined ? cfg.text : `×${params.count}`;
  const hasImage = Boolean(cfg?.image);
  const bh = Math.max(14, Math.min(32, cfg?.size ?? 18));
  const shape: BadgeShape = cfg?.shape ?? (hasImage && !text ? 'circle' : 'pill');

  ctx.save();
  ctx.font = '700 10.5px system-ui, sans-serif';
  const textW = text ? ctx.measureText(text).width : 0;
  const imageExtra = hasImage && text && shape !== 'circle' ? bh - 2 : 0;
  const bw =
    shape === 'circle' || (hasImage && !text)
      ? bh
      : Math.max(24, Math.ceil(textW + 10 + imageExtra));
  const bx = params.rightX - bw;
  const by = params.topY;
  ctx.restore();

  drawBadgePrimitive(ctx, {
    cx: bx + bw * 0.5,
    cy: by + bh * 0.5,
    radius: bh * 0.5,
    width: bw,
    height: bh,
    shape,
    text,
    image: cfg?.image,
    imageFit: cfg?.imageFit,
    imageTint: cfg?.imageTint,
    fill: cfg?.fill ?? params.defaultFill,
    textColor: cfg?.textColor ?? '#FFFFFF',
    stroke: cfg?.stroke ?? params.defaultStroke,
    strokeWidth: params.defaultStroke || cfg?.stroke ? 1.6 : 0,
    fontSize: 10.5,
    fontWeight: 700,
    onImageLoaded: params.onImageLoaded,
  });
}
