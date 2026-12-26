import type { Rect } from '@kaiyangjs/core';
import { createLruCache, disposeOffscreenCanvas, getOrLoadCanvasImage } from './canvas-image-cache';

const SVG_URL_RE = /\.svg(?:[?#].*)?$/i;
const TINTED_CANVAS_CACHE = createLruCache<string, HTMLCanvasElement>(128, disposeOffscreenCanvas);
const TINTED_DATA_URI_CACHE = createLruCache<string, string | null>(256);

export function clearTintedIconCache(): void {
  TINTED_CANVAS_CACHE.clear();
  TINTED_DATA_URI_CACHE.clear();
}

/**
 * 判断图标字符串是否为 SVG 图标源：
 * 1. 内联 SVG 源码：`<svg ...>...</svg>`
 * 2. SVG Data URI：`data:image/svg+xml,...` / `data:image/svg+xml;base64,...`
 * 3. SVG URL / 路径：`/icons/router.svg`、`https://.../node.svg?v=1`
 */
export function isSvgIconSource(icon: string): boolean {
  if (!icon || typeof icon !== 'string') return false;
  const trimmed = icon.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('<svg') || trimmed.startsWith('<?xml')) {
    return trimmed.includes('<svg');
  }
  if (/^data:image\/svg\+xml/i.test(trimmed)) return true;
  if (SVG_URL_RE.test(trimmed)) return true;
  return false;
}

function decodeBase64Utf8(b64: string): string | null {
  try {
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      if (typeof TextDecoder !== 'undefined') {
        return new TextDecoder('utf-8').decode(bytes);
      }
      return bin;
    }
    const nodeBuffer = (
      globalThis as { Buffer?: { from(input: string, enc: string): { toString(enc: string): string } } }
    ).Buffer;
    if (nodeBuffer) {
      return nodeBuffer.from(b64, 'base64').toString('utf8');
    }
  } catch {
    return null;
  }
  return null;
}

/** 从内联 SVG 或 data:image/svg+xml 中提取纯 SVG XML 文本 */
export function extractSvgMarkup(icon: string): string | null {
  const trimmed = icon.trim();
  if (trimmed.startsWith('<svg') || (trimmed.startsWith('<?xml') && trimmed.includes('<svg'))) {
    const startIdx = trimmed.indexOf('<svg');
    return startIdx >= 0 ? trimmed.slice(startIdx) : null;
  }
  const dataMatch = trimmed.match(/^data:image\/svg\+xml([^,]*),(.*)$/i);
  if (!dataMatch) return null;
  const meta = dataMatch[1] ?? '';
  const body = dataMatch[2] ?? '';
  if (/;base64/i.test(meta)) {
    const decoded = decodeBase64Utf8(body.trim());
    return decoded && decoded.includes('<svg') ? decoded : null;
  }
  try {
    const decoded = decodeURIComponent(body);
    return decoded.includes('<svg') ? decoded : null;
  } catch {
    return body.includes('<svg') ? body : null;
  }
}

function shouldKeepPaintValue(val: string): boolean {
  const v = val.trim().toLowerCase();
  return !v || v === 'none' || v === 'transparent' || v.startsWith('url(');
}

function escapeAttrValue(val: string): string {
  return val.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * 动态修改 SVG 源码颜色：
 * - 在根 `<svg>` 标签注入/更新 `color` 属性，使 `currentColor` 自动生效；
 * - 将非 `none` / `transparent` / `url(...)` 的 `fill`、`stroke` 属性与内联 `style` 替换为目标颜色；
 * - 若 SVG 未声明任何 `fill` 或 `stroke`，在根 `<svg>` 补充 `fill="<color>"` 确保单色矢量图标正常着色。
 */
export function recolorSvgMarkup(svgMarkup: string, color: string): string {
  const cleanColor = color.trim();
  if (!cleanColor || !svgMarkup.includes('<svg')) return svgMarkup;
  const safeColor = escapeAttrValue(cleanColor);

  let hasAnyPaint = false;
  let result = svgMarkup.replace(
    /\b(fill|stroke)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (full, prop: string, dq?: string, sq?: string) => {
      const val = dq ?? sq ?? '';
      if (shouldKeepPaintValue(val)) return full;
      hasAnyPaint = true;
      return `${prop}="${safeColor}"`;
    }
  );

  result = result.replace(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (_full, dq?: string, sq?: string) => {
    const rawStyle = dq ?? sq ?? '';
    const updated = rawStyle.replace(/\b(fill|stroke)\s*:\s*([^;]+)/gi, (decl, prop: string, val: string) => {
      if (shouldKeepPaintValue(val)) return decl;
      hasAnyPaint = true;
      return `${prop}:${cleanColor}`;
    });
    return `style="${escapeAttrValue(updated)}"`;
  });

  result = result.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    let nextAttrs = attrs;
    if (/\bcolor\s*=\s*(?:"[^"]*"|'[^']*')/i.test(nextAttrs)) {
      nextAttrs = nextAttrs.replace(/\bcolor\s*=\s*(?:"[^"]*"|'[^']*')/i, `color="${safeColor}"`);
    } else {
      nextAttrs = `${nextAttrs} color="${safeColor}"`;
    }
    if (!hasAnyPaint && !/\bfill\s*=/i.test(nextAttrs) && !/\bstroke\s*=/i.test(nextAttrs)) {
      nextAttrs = `${nextAttrs} fill="${safeColor}"`;
    }
    return `<svg${nextAttrs}>`;
  });

  return result;
}

/** 将内联 SVG 或 SVG Data URI 转换为（可选着色的）data:image/svg+xml URI */
export function buildTintedSvgDataUri(icon: string, tint?: string): string | null {
  const key = `${icon}\0${tint ?? ''}`;
  const cached = TINTED_DATA_URI_CACHE.get(key);
  if (cached !== undefined) return cached;
  const markup = extractSvgMarkup(icon);
  const uri = markup
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(tint && tint.trim() ? recolorSvgMarkup(markup, tint) : markup)}`
    : null;
  TINTED_DATA_URI_CACHE.set(key, uri);
  return uri;
}

function getOrBuildTintedOffscreenCanvas(
  cacheKey: string,
  img: HTMLImageElement,
  tint: string,
  pixelW: number,
  pixelH: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const cached = TINTED_CANVAS_CACHE.get(cacheKey);
  if (cached) return cached;
  try {
    const off = document.createElement('canvas');
    off.width = pixelW;
    off.height = pixelH;
    const octx = off.getContext('2d');
    if (!octx) return null;
    octx.clearRect(0, 0, pixelW, pixelH);
    octx.drawImage(img, 0, 0, pixelW, pixelH);
    octx.globalCompositeOperation = 'source-in';
    octx.fillStyle = tint;
    octx.fillRect(0, 0, pixelW, pixelH);
    octx.globalCompositeOperation = 'source-over';
    TINTED_CANVAS_CACHE.set(cacheKey, off);
    return off;
  } catch {
    return null;
  }
}

/**
 * 在 Canvas 2D 上下文绘制 SVG 图标，并支持动态修改颜色。
 * - 内联 SVG / Data URI：通过 SVG XML 重着色后转 Data URI 绘制，无损缩放且无跨域限制；
 * - 外部 `.svg` URL：加载后通过离屏 Canvas `source-in` 着色缓存绘制（若受 CORS 限制则自动回退原图）。
 */
export function drawSvgIconOnCanvas(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  icon: string,
  tint?: string,
  onImageLoaded?: () => void
): boolean {
  if (!isSvgIconSource(icon)) return false;

  const dataUri = buildTintedSvgDataUri(icon, tint);
  const src = dataUri ?? icon.trim();
  const entry = getOrLoadCanvasImage(src, onImageLoaded);
  if (!entry || entry.status !== 'loaded' || entry.img.naturalWidth <= 0 || entry.img.naturalHeight <= 0) {
    return true;
  }

  const pad = Math.min(rect.width, rect.height) * 0.06;
  const availW = Math.max(2, rect.width - pad * 2);
  const availH = Math.max(2, rect.height - pad * 2);
  const scale = Math.min(availW / entry.img.naturalWidth, availH / entry.img.naturalHeight);
  const dw = entry.img.naturalWidth * scale;
  const dh = entry.img.naturalHeight * scale;
  const dx = rect.x + (rect.width - dw) * 0.5;
  const dy = rect.y + (rect.height - dh) * 0.5;

  // 外部 .svg URL 且指定了 tint：通过离屏 source-in 合成着色
  if (!dataUri && tint && tint.trim()) {
    const pxW = Math.max(16, Math.min(256, Math.ceil(dw * 2)));
    const pxH = Math.max(16, Math.min(256, Math.ceil(dh * 2)));
    const cacheKey = `${src}|${tint.trim()}|${pxW}x${pxH}`;
    const tinted = getOrBuildTintedOffscreenCanvas(cacheKey, entry.img, tint.trim(), pxW, pxH);
    if (tinted) {
      ctx.drawImage(tinted, dx, dy, dw, dh);
      return true;
    }
  }

  ctx.drawImage(entry.img, dx, dy, dw, dh);
  return true;
}
