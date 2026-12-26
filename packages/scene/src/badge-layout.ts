import type {
  BadgeAnchor,
  BadgeDirection,
  BadgeImageFit,
  BadgePlacement,
  BadgeShape,
  NodeBadgeSpec,
  Point,
  Rect,
} from '@kaiyangjs/core';
import type { RgbaFloat } from './template-runtime';

export interface BadgeLayoutInput {
  id: string;
  anchor: BadgeAnchor;
  placement?: BadgePlacement;
  direction?: BadgeDirection;
  gap?: number;
  margin?: number;
  shape?: BadgeShape;
  radius: number;
  text: string;
  image?: string;
  imageFit?: BadgeImageFit;
  imageTint?: string;
  icon?: string;
  fill: string;
  fillRgba: RgbaFloat;
  textColor: string;
  stroke?: string;
  strokeWidth?: number;
  borderRadius?: number;
  fontSize?: number;
  fontWeight?: number | string;
  fontFamily?: string;
  paddingX?: number;
  paddingY?: number;
  opacity?: number;
  offset?: Point;
}

export interface PlacedBadgeResult {
  id: string;
  cx: number;
  cy: number;
  radius: number;
  width: number;
  height: number;
  shape: BadgeShape;
  text: string;
  image?: string;
  imageFit?: BadgeImageFit;
  imageTint?: string;
  icon?: string;
  fill: string;
  fillRgba: RgbaFloat;
  textColor: string;
  stroke?: string;
  strokeWidth?: number;
  borderRadius?: number;
  fontSize?: number;
  fontWeight?: number | string;
  fontFamily?: string;
  paddingX?: number;
  paddingY?: number;
  opacity?: number;
}

export function resolveEffectivePlacement(anchor: BadgeAnchor, explicit?: BadgePlacement): BadgePlacement {
  if (explicit) return explicit;
  if (
    anchor.startsWith('outside-') ||
    anchor === 'left' ||
    anchor === 'right' ||
    anchor.startsWith('left-') ||
    anchor.startsWith('right-')
  ) {
    return 'outside';
  }
  return 'inside';
}

export function resolveEffectiveDirection(anchor: BadgeAnchor, explicit?: BadgeDirection): BadgeDirection {
  if (explicit) return explicit;
  if (
    anchor === 'left' ||
    anchor === 'right' ||
    anchor.startsWith('left-') ||
    anchor.startsWith('right-') ||
    anchor.startsWith('outside-left') ||
    anchor.startsWith('outside-right')
  ) {
    return 'column';
  }
  return 'row';
}

function estimateCharUnits(text: string): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    units += code > 255 ? 1.15 : 0.68;
  }
  return units;
}

function estimateBadgeDimensions(
  radius: number,
  shape: BadgeShape,
  text: string,
  image?: string,
  icon?: string,
  fontSize?: number,
  paddingX?: number,
  paddingY?: number
): { width: number; height: number } {
  const safeR = typeof radius === 'number' && Number.isFinite(radius) && radius > 0 ? radius : 9;
  const dia = safeR * 2;
  const effFont =
    typeof fontSize === 'number' && Number.isFinite(fontSize) && fontSize > 0
      ? fontSize
      : Math.max(7.5, Math.min(15, safeR * 1.05));
  const padX = typeof paddingX === 'number' && Number.isFinite(paddingX) ? Math.max(0, paddingX) : 5;
  const padY = typeof paddingY === 'number' && Number.isFinite(paddingY) ? Math.max(0, paddingY) : 2;
  const height = Math.max(dia, effFont + padY * 2);

  if (shape === 'circle' || (image && !text)) {
    return { width: dia, height: dia };
  }
  if (!text && icon) {
    return { width: dia, height: dia };
  }
  if ((shape === 'pill' || shape === 'rounded' || shape === 'square') && text.length > 0) {
    const mediaExtra = image ? effFont + 5 : icon ? effFont + 3 : 0;
    const textW = estimateCharUnits(text) * effFont;
    const estW = Math.max(dia, textW + padX * 2 + mediaExtra);
    return { width: Math.min(160, Math.ceil(estW)), height };
  }
  return { width: dia, height };
}

interface AnchorGeometry {
  baseX: number;
  baseY: number;
  dirX: -1 | 0 | 1;
  dirY: -1 | 0 | 1;
  shiftFromEdgeX: -1 | 0 | 1;
  shiftFromEdgeY: -1 | 0 | 1;
}

function resolveAnchorGeometry(
  anchor: BadgeAnchor,
  placement: BadgePlacement,
  originX: number,
  originY: number,
  width: number,
  height: number,
  outMargin = 2
): AnchorGeometry {
  const norm = anchor.startsWith('outside-') ? anchor.slice('outside-'.length) : anchor;
  const cx = originX + width * 0.5;
  const cy = originY + height * 0.5;

  if (placement === 'inside' || placement === 'border') {
    const pad = placement === 'border' ? 0 : 8;
    switch (norm) {
      case 'top-left':
        return { baseX: originX + pad, baseY: originY + pad, dirX: 1, dirY: 1, shiftFromEdgeX: 0, shiftFromEdgeY: 0 };
      case 'top-right':
        return {
          baseX: originX + width - pad,
          baseY: originY + pad,
          dirX: -1,
          dirY: 1,
          shiftFromEdgeX: 0,
          shiftFromEdgeY: 0,
        };
      case 'bottom-left':
        return {
          baseX: originX + pad,
          baseY: originY + height - pad,
          dirX: 1,
          dirY: -1,
          shiftFromEdgeX: 0,
          shiftFromEdgeY: 0,
        };
      case 'bottom-right':
        return {
          baseX: originX + width - pad,
          baseY: originY + height - pad,
          dirX: -1,
          dirY: -1,
          shiftFromEdgeX: 0,
          shiftFromEdgeY: 0,
        };
      case 'top-center':
      case 'top':
        return { baseX: cx, baseY: originY + pad, dirX: 0, dirY: 1, shiftFromEdgeX: 0, shiftFromEdgeY: 0 };
      case 'bottom-center':
      case 'bottom':
        return { baseX: cx, baseY: originY + height - pad, dirX: 0, dirY: -1, shiftFromEdgeX: 0, shiftFromEdgeY: 0 };
      case 'center':
        return { baseX: cx, baseY: cy, dirX: 0, dirY: 0, shiftFromEdgeX: 0, shiftFromEdgeY: 0 };
      case 'left-top':
        return { baseX: originX + pad, baseY: originY + pad, dirX: 1, dirY: 1, shiftFromEdgeX: 0, shiftFromEdgeY: 0 };
      case 'left-center':
      case 'left':
        return { baseX: originX + pad, baseY: cy, dirX: 1, dirY: 0, shiftFromEdgeX: 0, shiftFromEdgeY: 0 };
      case 'left-bottom':
        return {
          baseX: originX + pad,
          baseY: originY + height - pad,
          dirX: 1,
          dirY: -1,
          shiftFromEdgeX: 0,
          shiftFromEdgeY: 0,
        };
      case 'right-top':
        return {
          baseX: originX + width - pad,
          baseY: originY + pad,
          dirX: -1,
          dirY: 1,
          shiftFromEdgeX: 0,
          shiftFromEdgeY: 0,
        };
      case 'right-center':
      case 'right':
        return { baseX: originX + width - pad, baseY: cy, dirX: -1, dirY: 0, shiftFromEdgeX: 0, shiftFromEdgeY: 0 };
      case 'right-bottom':
        return {
          baseX: originX + width - pad,
          baseY: originY + height - pad,
          dirX: -1,
          dirY: -1,
          shiftFromEdgeX: 0,
          shiftFromEdgeY: 0,
        };
      default:
        return {
          baseX: originX + width - pad,
          baseY: originY + pad,
          dirX: -1,
          dirY: 1,
          shiftFromEdgeX: 0,
          shiftFromEdgeY: 0,
        };
    }
  }

  // placement === 'outside': 紧贴节点边缘往外排列（默认 margin = 2 wu，支持自定义 0 或任意值）
  const outGap = Math.max(0, outMargin);
  switch (norm) {
    case 'left':
    case 'left-center':
      return { baseX: originX - outGap, baseY: cy, dirX: -1, dirY: 0, shiftFromEdgeX: -1, shiftFromEdgeY: 0 };
    case 'left-top':
      return { baseX: originX - outGap, baseY: originY, dirX: -1, dirY: 1, shiftFromEdgeX: -1, shiftFromEdgeY: 1 };
    case 'left-bottom':
      return {
        baseX: originX - outGap,
        baseY: originY + height,
        dirX: -1,
        dirY: -1,
        shiftFromEdgeX: -1,
        shiftFromEdgeY: -1,
      };
    case 'right':
    case 'right-center':
      return { baseX: originX + width + outGap, baseY: cy, dirX: 1, dirY: 0, shiftFromEdgeX: 1, shiftFromEdgeY: 0 };
    case 'right-top':
      return {
        baseX: originX + width + outGap,
        baseY: originY,
        dirX: 1,
        dirY: 1,
        shiftFromEdgeX: 1,
        shiftFromEdgeY: 1,
      };
    case 'right-bottom':
      return {
        baseX: originX + width + outGap,
        baseY: originY + height,
        dirX: 1,
        dirY: -1,
        shiftFromEdgeX: 1,
        shiftFromEdgeY: -1,
      };
    case 'top':
    case 'top-center':
      return { baseX: cx, baseY: originY - outGap, dirX: 0, dirY: -1, shiftFromEdgeX: 0, shiftFromEdgeY: -1 };
    case 'top-left':
      return { baseX: originX, baseY: originY - outGap, dirX: 1, dirY: -1, shiftFromEdgeX: 1, shiftFromEdgeY: -1 };
    case 'top-right':
      return {
        baseX: originX + width,
        baseY: originY - outGap,
        dirX: -1,
        dirY: -1,
        shiftFromEdgeX: -1,
        shiftFromEdgeY: -1,
      };
    case 'bottom':
    case 'bottom-center':
      return { baseX: cx, baseY: originY + height + outGap, dirX: 0, dirY: 1, shiftFromEdgeX: 0, shiftFromEdgeY: 1 };
    case 'bottom-left':
      return {
        baseX: originX,
        baseY: originY + height + outGap,
        dirX: 1,
        dirY: 1,
        shiftFromEdgeX: 1,
        shiftFromEdgeY: 1,
      };
    case 'bottom-right':
      return {
        baseX: originX + width,
        baseY: originY + height + outGap,
        dirX: -1,
        dirY: 1,
        shiftFromEdgeX: -1,
        shiftFromEdgeY: 1,
      };
    case 'center':
      return { baseX: cx, baseY: cy, dirX: 0, dirY: 0, shiftFromEdgeX: 0, shiftFromEdgeY: 0 };
    default:
      return {
        baseX: originX + width + outGap,
        baseY: originY,
        dirX: 1,
        dirY: 1,
        shiftFromEdgeX: 1,
        shiftFromEdgeY: 1,
      };
  }
}

function buildPlacedResult(
  it: { input: BadgeLayoutInput; shape: BadgeShape; width: number; height: number },
  cx: number,
  cy: number
): PlacedBadgeResult {
  const inp = it.input;
  return {
    id: inp.id,
    cx,
    cy,
    radius: inp.radius,
    width: it.width,
    height: it.height,
    shape: it.shape,
    text: inp.text,
    image: inp.image,
    imageFit: inp.imageFit,
    imageTint: inp.imageTint,
    icon: inp.icon,
    fill: inp.fill,
    fillRgba: inp.fillRgba,
    textColor: inp.textColor,
    stroke: inp.stroke,
    strokeWidth: inp.strokeWidth,
    borderRadius: inp.borderRadius,
    fontSize: inp.fontSize,
    fontWeight: inp.fontWeight,
    fontFamily: inp.fontFamily,
    paddingX: inp.paddingX,
    paddingY: inp.paddingY,
    opacity: inp.opacity,
  };
}

export function layoutNodeBadges(bounds: Rect, items: readonly BadgeLayoutInput[]): PlacedBadgeResult[] {
  if (items.length === 0) return [];

  interface PreparedItem {
    input: BadgeLayoutInput;
    placement: BadgePlacement;
    direction: BadgeDirection;
    shape: BadgeShape;
    width: number;
    height: number;
    gap: number;
    slotKey: string;
    geom: AnchorGeometry;
  }

  const groups = new Map<string, PreparedItem[]>();
  const orderedSlots: string[] = [];

  for (const item of items) {
    const placement = resolveEffectivePlacement(item.anchor, item.placement);
    const direction = resolveEffectiveDirection(item.anchor, item.direction);
    const shape: BadgeShape = item.shape ?? 'circle';
    const { width, height } = estimateBadgeDimensions(
      item.radius,
      shape,
      item.text,
      item.image,
      item.icon,
      item.fontSize,
      item.paddingX,
      item.paddingY
    );
    const gap = typeof item.gap === 'number' && Number.isFinite(item.gap) ? Math.max(0, item.gap) : 4;
    const outMargin = typeof item.margin === 'number' && Number.isFinite(item.margin) ? item.margin : 2;
    const geom = resolveAnchorGeometry(
      item.anchor,
      placement,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
      outMargin
    );
    const norm = item.anchor.startsWith('outside-') ? item.anchor.slice('outside-'.length) : item.anchor;
    const slotKey = `${norm}|${placement}|${direction}`;
    let list = groups.get(slotKey);
    if (!list) {
      list = [];
      groups.set(slotKey, list);
      orderedSlots.push(slotKey);
    }
    list.push({ input: item, placement, direction, shape, width, height, gap, slotKey, geom });
  }

  const results: PlacedBadgeResult[] = [];
  for (const slotKey of orderedSlots) {
    const list = groups.get(slotKey)!;
    const first = list[0]!;
    const { geom, direction } = first;

    if (direction === 'row') {
      if (geom.dirX === 0) {
        const totalW =
          list.reduce((acc, it) => acc + it.width, 0) + list.slice(0, -1).reduce((acc, it) => acc + it.gap, 0);
        let cursorX = geom.baseX - totalW * 0.5;
        for (const it of list) {
          const cx = cursorX + it.width * 0.5 + (it.input.offset?.x ?? 0);
          const cy = geom.baseY + geom.shiftFromEdgeY * (it.height * 0.5) + (it.input.offset?.y ?? 0);
          results.push(buildPlacedResult(it, cx, cy));
          cursorX += it.width + it.gap;
        }
      } else {
        let cursorOffset = 0;
        for (const it of list) {
          const halfW = it.width * 0.5;
          const cx = geom.baseX + geom.dirX * (cursorOffset + halfW) + (it.input.offset?.x ?? 0);
          const cy = geom.baseY + geom.shiftFromEdgeY * (it.height * 0.5) + (it.input.offset?.y ?? 0);
          results.push(buildPlacedResult(it, cx, cy));
          cursorOffset += it.width + it.gap;
        }
      }
    } else {
      if (geom.dirY === 0) {
        const totalH =
          list.reduce((acc, it) => acc + it.height, 0) + list.slice(0, -1).reduce((acc, it) => acc + it.gap, 0);
        let cursorY = geom.baseY - totalH * 0.5;
        for (const it of list) {
          const cx = geom.baseX + geom.shiftFromEdgeX * (it.width * 0.5) + (it.input.offset?.x ?? 0);
          const cy = cursorY + it.height * 0.5 + (it.input.offset?.y ?? 0);
          results.push(buildPlacedResult(it, cx, cy));
          cursorY += it.height + it.gap;
        }
      } else {
        let cursorOffset = 0;
        for (const it of list) {
          const halfH = it.height * 0.5;
          const cx = geom.baseX + geom.shiftFromEdgeX * (it.width * 0.5) + (it.input.offset?.x ?? 0);
          const cy = geom.baseY + geom.dirY * (cursorOffset + halfH) + (it.input.offset?.y ?? 0);
          results.push(buildPlacedResult(it, cx, cy));
          cursorOffset += it.height + it.gap;
        }
      }
    }
  }

  // 防跨 placement（如 inside 与 border）同锚点叠压：仅在实际发生 AABB 重叠时沿槽位主方向推开
  const metaByPlaced = new Map<
    PlacedBadgeResult,
    { norm: string; dirX: number; dirY: number; direction: BadgeDirection; gap: number }
  >();
  let idx = 0;
  for (const slotKey of orderedSlots) {
    const list = groups.get(slotKey)!;
    const norm = slotKey.slice(0, slotKey.indexOf('|'));
    for (const it of list) {
      const placed = results[idx++];
      if (placed) {
        metaByPlaced.set(placed, {
          norm,
          dirX: it.geom.dirX,
          dirY: it.geom.dirY,
          direction: it.direction,
          gap: it.gap,
        });
      }
    }
  }
  const boxesOverlap = (a: PlacedBadgeResult, b: PlacedBadgeResult): boolean => {
    const ax0 = a.cx - a.width * 0.5;
    const ay0 = a.cy - a.height * 0.5;
    const bx0 = b.cx - b.width * 0.5;
    const by0 = b.cy - b.height * 0.5;
    return ax0 < bx0 + b.width && ax0 + a.width > bx0 && ay0 < by0 + b.height && ay0 + a.height > by0;
  };
  for (let i = 0; i < results.length; i++) {
    const cur = results[i]!;
    const meta = metaByPlaced.get(cur)!;
    for (let j = 0; j < i; j++) {
      const prev = results[j]!;
      const prevMeta = metaByPlaced.get(prev)!;
      if (prevMeta.norm !== meta.norm) continue;
      if (!boxesOverlap(cur, prev)) continue;
      if (meta.direction === 'row') {
        const dir = meta.dirX === 0 ? -1 : meta.dirX;
        const prevLeft = prev.cx - prev.width * 0.5;
        const prevRight = prev.cx + prev.width * 0.5;
        cur.cx = dir < 0 ? prevLeft - meta.gap - cur.width * 0.5 : prevRight + meta.gap + cur.width * 0.5;
      } else {
        const dir = meta.dirY === 0 ? 1 : meta.dirY;
        const prevTop = prev.cy - prev.height * 0.5;
        const prevBottom = prev.cy + prev.height * 0.5;
        cur.cy = dir < 0 ? prevTop - meta.gap - cur.height * 0.5 : prevBottom + meta.gap + cur.height * 0.5;
      }
    }
  }

  return results;
}

export function normalizeAttrBadges(raw: unknown): NodeBadgeSpec[] {
  if (!Array.isArray(raw)) return [];
  const out: NodeBadgeSpec[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const b = item as Record<string, unknown>;
    if (b.visible === false) continue;
    const text = b.text !== undefined && b.text !== null ? String(b.text) : '';
    const image = typeof b.image === 'string' ? b.image.trim() : '';
    const icon = typeof b.icon === 'string' ? b.icon.trim() : '';
    if (!text && !image && !icon) continue;
    out.push({
      id: typeof b.id === 'string' && b.id.trim() ? b.id : `attr-badge-${i}`,
      anchor: (typeof b.anchor === 'string' ? b.anchor : 'top-right') as BadgeAnchor,
      placement: typeof b.placement === 'string' ? (b.placement as BadgePlacement) : undefined,
      direction: typeof b.direction === 'string' ? (b.direction as BadgeDirection) : undefined,
      gap: typeof b.gap === 'number' ? b.gap : undefined,
      margin: typeof b.margin === 'number' ? b.margin : undefined,
      shape: typeof b.shape === 'string' ? (b.shape as BadgeShape) : undefined,
      text,
      image: image || undefined,
      imageFit: b.imageFit === 'contain' || b.imageFit === 'cover' ? b.imageFit : undefined,
      imageTint: typeof b.imageTint === 'string' && b.imageTint.trim() ? b.imageTint.trim() : undefined,
      icon: icon || undefined,
      size: (typeof b.size === 'string' || typeof b.size === 'number' ? b.size : 'md') as NodeBadgeSpec['size'],
      fill: typeof b.fill === 'string' && b.fill.trim() ? b.fill : undefined,
      textColor: typeof b.textColor === 'string' && b.textColor.trim() ? b.textColor : undefined,
      stroke: typeof b.stroke === 'string' && b.stroke.trim() ? b.stroke : undefined,
      strokeWidth: typeof b.strokeWidth === 'number' ? b.strokeWidth : undefined,
      borderRadius: typeof b.borderRadius === 'number' ? b.borderRadius : undefined,
      fontSize: typeof b.fontSize === 'number' ? b.fontSize : undefined,
      fontWeight: typeof b.fontWeight === 'number' || typeof b.fontWeight === 'string' ? b.fontWeight : undefined,
      fontFamily: typeof b.fontFamily === 'string' && b.fontFamily.trim() ? b.fontFamily : undefined,
      paddingX: typeof b.paddingX === 'number' ? b.paddingX : undefined,
      paddingY: typeof b.paddingY === 'number' ? b.paddingY : undefined,
      opacity: typeof b.opacity === 'number' ? b.opacity : undefined,
      offset:
        b.offset && typeof b.offset === 'object' && !Array.isArray(b.offset)
          ? {
              x:
                typeof (b.offset as Record<string, unknown>).x === 'number'
                  ? ((b.offset as Record<string, unknown>).x as number)
                  : 0,
              y:
                typeof (b.offset as Record<string, unknown>).y === 'number'
                  ? ((b.offset as Record<string, unknown>).y as number)
                  : 0,
            }
          : undefined,
    });
  }
  return out;
}
