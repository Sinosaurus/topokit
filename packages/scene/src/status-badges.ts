import type { Attrs, NodeBadgeSpec } from '@kaiyangjs/core';
import type { BadgeLayoutInput } from './badge-layout';
import { parseCssColorToRgbaFloat, resolveBadgeRadius } from './template-primitives';

export interface StatusIconPreset {
  name: string;
  symbol: string;
  defaultColor: string;
  textColor: string;
}

/**
 * 内置状态图标集（用于 statusIcons / statusColors 语义角标渲染）。
 */
export const BUILTIN_STATUS_ICON_SET: Readonly<Record<string, StatusIconPreset>> = {
  online: { name: 'online', symbol: '●', defaultColor: '#22c55e', textColor: '#ffffff' },
  offline: { name: 'offline', symbol: '○', defaultColor: '#64748b', textColor: '#ffffff' },
  normal: { name: 'normal', symbol: '✓', defaultColor: '#10b981', textColor: '#ffffff' },
  ok: { name: 'ok', symbol: '✓', defaultColor: '#10b981', textColor: '#ffffff' },
  check: { name: 'check', symbol: '✓', defaultColor: '#10b981', textColor: '#ffffff' },
  warning: { name: 'warning', symbol: '!', defaultColor: '#f59e0b', textColor: '#111827' },
  warn: { name: 'warn', symbol: '!', defaultColor: '#f59e0b', textColor: '#111827' },
  error: { name: 'error', symbol: '×', defaultColor: '#ef4444', textColor: '#ffffff' },
  cross: { name: 'cross', symbol: '×', defaultColor: '#ef4444', textColor: '#ffffff' },
  critical: { name: 'critical', symbol: '▲', defaultColor: '#dc2626', textColor: '#ffffff' },
  info: { name: 'info', symbol: 'i', defaultColor: '#3b82f6', textColor: '#ffffff' },
  lock: { name: 'lock', symbol: '🔒', defaultColor: '#6366f1', textColor: '#ffffff' },
  shield: { name: 'shield', symbol: '🛡', defaultColor: '#0ea5e9', textColor: '#ffffff' },
  star: { name: 'star', symbol: '★', defaultColor: '#eab308', textColor: '#111827' },
  flag: { name: 'flag', symbol: '⚑', defaultColor: '#ec4899', textColor: '#ffffff' },
  maintenance: { name: 'maintenance', symbol: '⚙', defaultColor: '#8b5cf6', textColor: '#ffffff' },
  sync: { name: 'sync', symbol: '↻', defaultColor: '#06b6d4', textColor: '#ffffff' },
};

export function resolveStatusIconPreset(name: string): StatusIconPreset {
  const key = name.trim().toLowerCase();
  return (
    BUILTIN_STATUS_ICON_SET[key] ?? {
      name,
      symbol: name.slice(0, 2),
      defaultColor: '#475569',
      textColor: '#ffffff',
    }
  );
}

/**
 * 将节点或分组 attrs 中的语义角标字段（childrenCount / markCount / statusIcons / statusColors）
 * 合成为标准 NodeBadgeSpec 列表，并与显式 attrs.badges 合并（保留用户显式 badge 优先）。
 */
export function synthesizeSemanticBadges(
  attrs: Attrs | Record<string, unknown> | undefined,
  existingBadges?: readonly NodeBadgeSpec[]
): NodeBadgeSpec[] {
  const result: NodeBadgeSpec[] = existingBadges ? [...existingBadges] : [];
  if (!attrs) return result;

  const existingIds = new Set(result.map((b) => b.id));

  // 1. childrenCount：子节点/下挂数量角标（右下角）
  const childrenCount = attrs.childrenCount;
  if (typeof childrenCount === 'number' && Number.isFinite(childrenCount) && childrenCount > 0) {
    const id = '__semantic_childrenCount__';
    if (!existingIds.has(id)) {
      result.push({
        id,
        anchor: 'bottom-right',
        placement: 'border',
        shape: 'pill',
        text: String(Math.floor(childrenCount)),
        size: 'sm',
        fill: '#2563eb',
        textColor: '#ffffff',
        stroke: '#ffffff',
        strokeWidth: 1,
      });
      existingIds.add(id);
    }
  }

  // 2. markCount：标记/告警/批注数量角标（右上角）
  const markCount = attrs.markCount;
  if (typeof markCount === 'number' && Number.isFinite(markCount) && markCount > 0) {
    const id = '__semantic_markCount__';
    if (!existingIds.has(id)) {
      result.push({
        id,
        anchor: 'top-right',
        placement: 'border',
        shape: 'pill',
        text: markCount > 99 ? '99+' : String(Math.floor(markCount)),
        size: 'sm',
        fill: '#ef4444',
        textColor: '#ffffff',
        stroke: '#ffffff',
        strokeWidth: 1,
      });
      existingIds.add(id);
    }
  }

  // 3. statusIcons + statusColors：状态图标集角标（左下角横向排列）
  const rawIcons = attrs.statusIcons;
  const rawColors = attrs.statusColors;
  const colorList = Array.isArray(rawColors) ? rawColors : undefined;
  const colorMap =
    rawColors && typeof rawColors === 'object' && !Array.isArray(rawColors)
      ? (rawColors as Record<string, unknown>)
      : undefined;

  if (Array.isArray(rawIcons) && rawIcons.length > 0) {
    for (let i = 0; i < rawIcons.length; i++) {
      const entry = rawIcons[i];
      if (typeof entry !== 'string' || !entry.trim()) continue;
      const id = `__semantic_statusIcon_${i}__`;
      if (existingIds.has(id)) continue;

      const isImage =
        entry.startsWith('http://') ||
        entry.startsWith('https://') ||
        entry.startsWith('data:') ||
        entry.startsWith('<svg') ||
        entry.endsWith('.svg') ||
        entry.endsWith('.png') ||
        entry.endsWith('.webp');

      const preset = resolveStatusIconPreset(entry);
      const mappedColor =
        (typeof colorList?.[i] === 'string' ? (colorList[i] as string) : undefined) ??
        (typeof colorMap?.[entry] === 'string' ? (colorMap[entry] as string) : undefined) ??
        preset.defaultColor;

      result.push({
        id,
        anchor: 'bottom-left',
        placement: 'border',
        direction: 'row',
        gap: 3,
        shape: 'circle',
        size: 'sm',
        ...(isImage ? { image: entry, imageFit: 'contain', imageTint: mappedColor } : { text: preset.symbol }),
        fill: isImage ? 'rgba(15,23,42,0.75)' : mappedColor,
        textColor: preset.textColor,
        stroke: '#ffffff',
        strokeWidth: 1,
      });
      existingIds.add(id);
    }
  } else if (Array.isArray(rawColors) && rawColors.length > 0) {
    // 仅有 statusColors 无 statusIcons 时，渲染状态色点组（左下角横向排列）
    for (let i = 0; i < rawColors.length; i++) {
      const col = rawColors[i];
      if (typeof col !== 'string' || !col.trim()) continue;
      const id = `__semantic_statusColor_${i}__`;
      if (existingIds.has(id)) continue;
      result.push({
        id,
        anchor: 'bottom-left',
        placement: 'border',
        direction: 'row',
        gap: 3,
        shape: 'circle',
        size: 'xs',
        fill: col,
        stroke: '#ffffff',
        strokeWidth: 1,
      });
      existingIds.add(id);
    }
  }

  return result;
}

/**
 * 将 NodeBadgeSpec 列表转换为可直接传入 layoutNodeBadges 的 BadgeLayoutInput 列表。
 */
export function toBadgeLayoutInputs(specs: readonly NodeBadgeSpec[]): BadgeLayoutInput[] {
  return specs.map((b, idx) => {
    const fill = b.fill ?? '#EF4444';
    return {
      id: b.id ?? `badge-${idx}`,
      anchor: b.anchor ?? 'top-right',
      placement: b.placement,
      direction: b.direction,
      gap: b.gap,
      margin: b.margin,
      shape: b.shape,
      radius: resolveBadgeRadius(b.size),
      text: b.text ?? '',
      image: b.image,
      imageFit: b.imageFit,
      imageTint: b.imageTint,
      icon: b.icon,
      fill,
      fillRgba: parseCssColorToRgbaFloat(fill),
      textColor: b.textColor ?? '#FFFFFF',
      stroke: b.stroke,
      strokeWidth: b.strokeWidth,
      borderRadius: b.borderRadius,
      fontSize: b.fontSize,
      fontWeight: b.fontWeight,
      fontFamily: b.fontFamily,
      paddingX: b.paddingX,
      paddingY: b.paddingY,
      offset: b.offset,
      opacity: b.opacity,
    };
  });
}
