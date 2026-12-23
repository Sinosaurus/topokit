import type { Rect, ResolvedTheme, TopoEngineInstance } from '@nova-cbb/topo-core';
import {
  normalizeNodeOverlayIcon,
  normalizeNodeUnderlay,
  resolveNodeOverlayIconGeometry,
  resolveNodeUnderlayGeometry,
} from '@nova-cbb/topo-scene';
import { createLruCache, type LruCache } from './canvas-image-cache';
import { drawRoundRectPath, getOrLoadCanvasImage } from './canvas-primitives';

export { normalizeNodeOverlayIcon, normalizeNodeUnderlay };

const UNDERLAY_PATH2D_CACHE = createLruCache<string, Path2D>(256);
const OVERLAY_PATH2D_CACHE = createLruCache<string, Path2D>(256);

export function clearNodeDecorationCaches(): void {
  UNDERLAY_PATH2D_CACHE.clear();
  OVERLAY_PATH2D_CACHE.clear();
}

function getCachedPath2D(cache: LruCache<string, Path2D>, svgPath: string): Path2D | null {
  if (typeof Path2D === 'undefined') return null;
  let p2d = cache.get(svgPath);
  if (!p2d) {
    p2d = new Path2D(svgPath);
    cache.set(svgPath, p2d);
  }
  return p2d;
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
  lineDash?: readonly number[]
): void {
  const p2d = getCachedPath2D(UNDERLAY_PATH2D_CACHE, svgPath);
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
      ctx.setLineDash(lineDash.map((d) => d / avgScale));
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
  const geom = resolveNodeUnderlayGeometry(
    bounds,
    rawUnderlay,
    theme,
    alphaMul,
    engine ? (name) => engine.plugins.getIcon(name) : undefined
  );
  if (!geom) return;

  ctx.save();
  ctx.globalAlpha = geom.opacity;

  if (geom.kind === 'image') {
    const imgEntry = getOrLoadCanvasImage(geom.imageUrl, onImageLoaded);
    if (imgEntry && imgEntry.status === 'loaded' && imgEntry.img.naturalWidth > 0 && imgEntry.img.naturalHeight > 0) {
      if (geom.rotationRad !== 0) {
        ctx.translate(geom.cx, geom.cy);
        ctx.rotate(geom.rotationRad);
        ctx.drawImage(imgEntry.img, -geom.halfW, -geom.halfH, geom.halfW * 2, geom.halfH * 2);
      } else {
        ctx.drawImage(imgEntry.img, geom.outerRect.x, geom.outerRect.y, geom.outerRect.width, geom.outerRect.height);
      }
    }
    ctx.restore();
    return;
  }

  if (geom.kind === 'custom-icon-draw') {
    try {
      if (geom.rotationRad !== 0) {
        ctx.translate(geom.cx, geom.cy);
        ctx.rotate(geom.rotationRad);
        geom.draw(ctx, { x: -geom.halfW, y: -geom.halfH, width: geom.halfW * 2, height: geom.halfH * 2 }, geom.stroke);
      } else {
        geom.draw(ctx, geom.outerRect, geom.stroke);
      }
    } catch {
      // 隔离自定义图标绘制异常
    }
    ctx.restore();
    return;
  }

  if (geom.kind === 'svg-path') {
    if (geom.rotationRad !== 0) {
      ctx.translate(geom.cx, geom.cy);
      ctx.rotate(geom.rotationRad);
      drawSvgPathInRect(
        ctx,
        geom.svgPath,
        geom.viewBoxW,
        geom.viewBoxH,
        {
          x: -geom.drawRect.width * 0.5,
          y: -geom.drawRect.height * 0.5,
          width: geom.drawRect.width,
          height: geom.drawRect.height,
        },
        geom.fill,
        geom.stroke,
        geom.strokeWidth,
        geom.lineDash
      );
    } else {
      drawSvgPathInRect(
        ctx,
        geom.svgPath,
        geom.viewBoxW,
        geom.viewBoxH,
        geom.drawRect,
        geom.fill,
        geom.stroke,
        geom.strokeWidth,
        geom.lineDash
      );
    }
    ctx.restore();
    return;
  }

  if (geom.kind === 'rect') {
    if (geom.rotationRad !== 0) {
      ctx.translate(geom.cx, geom.cy);
      ctx.rotate(geom.rotationRad);
      drawRoundRectPath(
        ctx,
        { x: -geom.halfW, y: -geom.halfH, width: geom.halfW * 2, height: geom.halfH * 2 },
        geom.cornerRadius
      );
    } else {
      drawRoundRectPath(ctx, geom.outerRect, geom.cornerRadius);
    }
  } else if (geom.kind === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(geom.cx, geom.cy, geom.rx, geom.ry, geom.rotationRad, 0, Math.PI * 2);
  } else {
    tracePolygonPath(ctx, geom.points, geom.cornerRadius);
  }

  if (geom.fill && geom.fill !== 'none' && geom.fill !== 'transparent') {
    ctx.fillStyle = geom.fill;
    ctx.fill();
  }
  if (geom.stroke && geom.stroke !== 'none' && geom.strokeWidth > 0) {
    ctx.strokeStyle = geom.stroke;
    ctx.lineWidth = geom.strokeWidth;
    if (geom.lineDash && geom.lineDash.length > 0) {
      ctx.setLineDash([...geom.lineDash]);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function drawNodeOverlayIcon(
  ctx: CanvasRenderingContext2D,
  bounds: Rect,
  rawOverlay: unknown,
  theme: ResolvedTheme,
  alphaMul = 1
): void {
  const geom = resolveNodeOverlayIconGeometry(bounds, rawOverlay, theme, alphaMul);
  if (!geom) return;

  const { cx, cy, size, radius: r, color, backdrop, strokeColor, strokeWidth: strokeW, opacity } = geom;

  ctx.save();
  ctx.globalAlpha = opacity;

  if (backdrop && backdrop !== 'none' && backdrop !== 'transparent') {
    ctx.fillStyle = backdrop;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    ctx.fill();
    if (strokeColor) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  if (geom.svgPath) {
    const p2d = getCachedPath2D(OVERLAY_PATH2D_CACHE, geom.svgPath);
    if (p2d) {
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
  }

  const key = geom.icon.toLowerCase();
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
    ctx.fillText(geom.icon.slice(0, 2), cx, cy + 0.5);
  }

  ctx.restore();
}
