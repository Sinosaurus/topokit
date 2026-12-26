import {
  applyBindingTransform,
  interpolateTemplateString,
  type AttrValue,
  type BadgeImageFit,
  type BadgeShape,
  type BadgeSize,
  type Binding,
  type BindingMapperFn,
  type BoxSpec,
  type FontSpec,
  type LodRule,
  type MetricRef,
  type MetricToken,
  type NodeTemplateDefinition,
  type Rect,
  type ResolvedTheme,
  type TokenName,
} from '@kaiyangjs/core';

export type RgbaFloat = readonly [number, number, number, number];

export type SemanticLodLevel = 0 | 1 | 2 | 3;

export interface LodThresholdConfig {
  /** zoom < l0MaxZoom → L0 宏观圆点（默认 0.28） */
  l0MaxZoom: number;
  /** l0MaxZoom <= zoom < l1MaxZoom → L1 简卡图标（默认 0.55） */
  l1MaxZoom: number;
  /** l1MaxZoom <= zoom < l2MaxZoom → L2 摘要卡片（默认 0.90） */
  l2MaxZoom: number;
  /** zoom >= detailMinZoom → L3+ 超近景详情（默认 1.45） */
  detailMinZoom: number;
}

export const DEFAULT_LOD_THRESHOLDS: Readonly<LodThresholdConfig> = {
  l0MaxZoom: 0.28,
  l1MaxZoom: 0.55,
  l2MaxZoom: 0.9,
  detailMinZoom: 1.45,
};

export function normalizeLodThresholds(partial?: Partial<LodThresholdConfig> | null): LodThresholdConfig {
  const rawL0 =
    typeof partial?.l0MaxZoom === 'number' && Number.isFinite(partial.l0MaxZoom)
      ? partial.l0MaxZoom
      : DEFAULT_LOD_THRESHOLDS.l0MaxZoom;
  const rawL1 =
    typeof partial?.l1MaxZoom === 'number' && Number.isFinite(partial.l1MaxZoom)
      ? partial.l1MaxZoom
      : DEFAULT_LOD_THRESHOLDS.l1MaxZoom;
  const rawL2 =
    typeof partial?.l2MaxZoom === 'number' && Number.isFinite(partial.l2MaxZoom)
      ? partial.l2MaxZoom
      : DEFAULT_LOD_THRESHOLDS.l2MaxZoom;
  const rawDetail =
    typeof partial?.detailMinZoom === 'number' && Number.isFinite(partial.detailMinZoom)
      ? partial.detailMinZoom
      : DEFAULT_LOD_THRESHOLDS.detailMinZoom;
  const l0MaxZoom = Math.max(0.08, Math.min(2.5, rawL0));
  const l1MaxZoom = Math.max(l0MaxZoom + 0.05, Math.min(2.8, rawL1));
  const l2MaxZoom = Math.max(l1MaxZoom + 0.05, Math.min(3.2, rawL2));
  const detailMinZoom = Math.max(l2MaxZoom + 0.1, Math.min(3.5, rawDetail));
  return { l0MaxZoom, l1MaxZoom, l2MaxZoom, detailMinZoom };
}

export function resolveSemanticLodLevel(zoom: number, config?: Partial<LodThresholdConfig> | null): SemanticLodLevel {
  const cfg = normalizeLodThresholds(config);
  if (zoom < cfg.l0MaxZoom) return 0;
  if (zoom < cfg.l1MaxZoom) return 1;
  if (zoom < cfg.l2MaxZoom) return 2;
  return 3;
}

export const DEFAULT_METRIC_VALUES: Readonly<Record<string, number>> = {
  'node.card.width': 164,
  'node.card.height': 64,
  'radius.node': 8,
  'space.node.padding': 10,
  'edge.width.default': 1.2,
  'edge.arrow.size': 6,
  'edge.parallel.gap': 24,
  'zone.title.height': 24,
  'group.header.height': 26,
  'group.padding': 20,
};

export const DEFAULT_FONT_SPECS: Readonly<Record<string, FontSpec>> = {
  'font.node.title': { family: '"PingFang SC", system-ui, sans-serif', weight: 600, size: 12, lineHeight: 16 },
  'font.node.caption': { family: 'ui-monospace, SFMono-Regular, monospace', weight: 400, size: 11, lineHeight: 14 },
  'font.zone.title': { family: '"PingFang SC", system-ui, sans-serif', weight: 600, size: 12, lineHeight: 16 },
  'font.group.title': { family: '"PingFang SC", system-ui, sans-serif', weight: 600, size: 11.5, lineHeight: 16 },
  'font.edge.label': { family: 'system-ui, sans-serif', weight: 500, size: 10, lineHeight: 14 },
};

/** 通用兜底节点模板（未注册或缺失模板时使用，100% 业务无关） */
export const FALLBACK_NODE_TEMPLATE: NodeTemplateDefinition = {
  type: 'fallback',
  size: { width: { metric: 'node.card.width' }, height: { metric: 'node.card.height' } },
  shape: 'round-rect',
  primitives: [
    {
      kind: 'rect',
      id: 'bg',
      box: { x: 0, y: 0, w: '100%', h: '100%' },
      radius: 8,
      fill: { token: 'color.node.surface' },
      stroke: { token: 'color.node.border' },
      strokeWidth: 1.6,
    },
    {
      kind: 'text',
      id: 'title',
      box: { x: 12, y: 12, w: -12, h: 16 },
      text: { bind: 'label', fallback: '' },
      font: { token: 'font.node.title' },
      color: { token: 'color.text.primary' },
      maxLines: 1,
      overflow: 'ellipsis',
      lod: { minScreenPx: 8 },
    },
    {
      kind: 'text',
      id: 'subtitle',
      box: { x: 12, y: 34, w: -12, h: 14 },
      text: { bind: 'id', fallback: '' },
      font: { token: 'font.node.caption' },
      color: { token: 'color.text.secondary' },
      maxLines: 1,
      overflow: 'ellipsis',
      lod: { minScreenPx: 8 },
    },
  ],
  lodFallback: [
    { maxScreenSize: 8, render: 'dot' },
    { maxScreenSize: 28, render: 'shape' },
  ],
};

export type ResolvedPrimitive =
  | {
      kind: 'rect';
      id: string;
      rect: Rect;
      radius: number;
      fill: string | null;
      fillRgba: RgbaFloat | null;
      stroke: string | null;
      strokeRgba: RgbaFloat | null;
      strokeWidth: number;
    }
  | {
      kind: 'dot';
      id: string;
      cx: number;
      cy: number;
      radius: number;
      fill: string;
      fillRgba: RgbaFloat;
    }
  | {
      kind: 'icon';
      id: string;
      rect: Rect;
      icon: string;
      tint: string;
      tintRgba: RgbaFloat;
    }
  | {
      kind: 'text';
      id: string;
      rect: Rect;
      text: string;
      font: FontSpec;
      color: string;
      colorRgba: RgbaFloat;
      maxLines: 1 | 2;
      overflow: 'ellipsis' | 'clip';
      align: 'left' | 'center' | 'right';
    }
  | {
      kind: 'bar';
      id: string;
      rect: Rect;
      ratio: number;
      value: number;
      max: number;
      fill: string;
      fillRgba: RgbaFloat;
      track: string;
      trackRgba: RgbaFloat;
    }
  | {
      kind: 'badge';
      id: string;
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
  | {
      kind: 'custom';
      id: string;
      primitive: string;
      rect: Rect;
      props: Readonly<Record<string, AttrValue>>;
    };

export const BADGE_SIZE_RADIUS: Readonly<Record<'xs' | 'sm' | 'md' | 'lg' | 'xl', number>> = {
  xs: 6,
  sm: 7.5,
  md: 9,
  lg: 12,
  xl: 15,
};

export function resolveBadgeRadius(size: BadgeSize | unknown): number {
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
    return Math.max(4, Math.min(32, size));
  }
  if (typeof size === 'string') {
    const preset = BADGE_SIZE_RADIUS[size as keyof typeof BADGE_SIZE_RADIUS];
    if (preset !== undefined) return preset;
    const parsed = Number.parseFloat(size);
    if (Number.isFinite(parsed) && parsed > 0) return Math.max(4, Math.min(32, parsed));
  }
  return BADGE_SIZE_RADIUS.md;
}

export interface EvaluatedNodeVisual {
  width: number;
  height: number;
  shape: NodeTemplateDefinition['shape'];
  lodMode: 'dot' | 'shape' | 'shape+icon' | 'compact' | 'full';
  primitives: ResolvedPrimitive[];
}

export interface EvaluatedEdgeVisual {
  width: number;
  color: string;
  colorRgba: RgbaFloat;
  dash: number[];
  arrowSource: 'none' | 'triangle' | 'vee' | 'circle';
  arrowTarget: 'none' | 'triangle' | 'vee' | 'circle';
  arrowSize: number;
  labelText: string;
}

export function rgbaTupleToCss(rgba?: readonly [number, number, number, number], fallback = '#64748B'): string {
  if (!rgba) return fallback;
  return `rgba(${rgba[0]},${rgba[1]},${rgba[2]},${(rgba[3] / 255).toFixed(3)})`;
}

const MAX_CSS_COLOR_CACHE = 512;
const CSS_COLOR_RGBA_CACHE = new Map<string, RgbaFloat | null>();
const TRANSPARENT_RGBA_CONST: RgbaFloat = [0, 0, 0, 0];

function setCssColorCache(key: string, value: RgbaFloat | null): void {
  if (CSS_COLOR_RGBA_CACHE.has(key)) {
    CSS_COLOR_RGBA_CACHE.delete(key);
  } else if (CSS_COLOR_RGBA_CACHE.size >= MAX_CSS_COLOR_CACHE) {
    const oldestKey = CSS_COLOR_RGBA_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      CSS_COLOR_RGBA_CACHE.delete(oldestKey);
    }
  }
  CSS_COLOR_RGBA_CACHE.set(key, value);
}

export function parseCssColorToRgbaFloat(
  css: string | null | undefined,
  fallback: RgbaFloat = [0.4, 0.45, 0.54, 1]
): RgbaFloat {
  if (!css) return fallback;
  if (CSS_COLOR_RGBA_CACHE.has(css)) {
    const cached = CSS_COLOR_RGBA_CACHE.get(css)!;
    // LRU promote
    CSS_COLOR_RGBA_CACHE.delete(css);
    CSS_COLOR_RGBA_CACHE.set(css, cached);
    return cached ?? fallback;
  }
  const s = css.trim();
  let result: RgbaFloat | null = null;
  if (s.toLowerCase() === 'transparent') {
    result = TRANSPARENT_RGBA_CONST;
  } else if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0]! + hex[0]!, 16) / 255;
      const g = parseInt(hex[1]! + hex[1]!, 16) / 255;
      const b = parseInt(hex[2]! + hex[2]!, 16) / 255;
      result = [r, g, b, 1];
    } else if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16) / 255;
      const g = parseInt(hex.slice(2, 4), 16) / 255;
      const b = parseInt(hex.slice(4, 6), 16) / 255;
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      result = [r, g, b, a];
    }
  } else {
    const m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
    if (m) {
      const r = Math.max(0, Math.min(255, Number(m[1]))) / 255;
      const g = Math.max(0, Math.min(255, Number(m[2]))) / 255;
      const b = Math.max(0, Math.min(255, Number(m[3]))) / 255;
      const a = m[4] !== undefined ? Math.max(0, Math.min(1, Number(m[4]))) : 1;
      result = [r, g, b, a];
    }
  }
  setCssColorCache(css, result);
  return result ?? fallback;
}

export function resolveMetricSize(
  spec: MetricRef | number | undefined,
  fallback: number,
  metrics: Readonly<Record<string, number>> = DEFAULT_METRIC_VALUES
): number {
  if (typeof spec === 'number') return spec;
  if (spec && typeof spec === 'object' && 'metric' in spec) {
    return metrics[spec.metric as MetricToken] ?? fallback;
  }
  return fallback;
}

export function resolveTemplateBox(
  box: BoxSpec,
  originX: number,
  originY: number,
  parentW: number,
  parentH: number
): Rect {
  const resolveCoord = (val: number | string, span: number): number => {
    if (typeof val === 'number') return val;
    const trimmed = val.trim();
    const exprMatch = trimmed.match(/^(-?[\d.]+)%\s*([+-])\s*([\d.]+)$/);
    if (exprMatch) {
      const pct = Number.parseFloat(exprMatch[1]!);
      const sign = exprMatch[2] === '-' ? -1 : 1;
      const offset = Number.parseFloat(exprMatch[3]!);
      return Number.isFinite(pct) && Number.isFinite(offset) ? (span * pct) / 100 + sign * offset : 0;
    }
    if (trimmed.endsWith('%')) {
      const pct = Number.parseFloat(trimmed.slice(0, -1));
      return Number.isFinite(pct) ? (span * pct) / 100 : 0;
    }
    const num = Number.parseFloat(trimmed);
    return Number.isFinite(num) ? num : 0;
  };

  const rx = resolveCoord(box.x, parentW);
  const ry = resolveCoord(box.y, parentH);

  let rw: number;
  if (typeof box.w === 'number' && box.w < 0) {
    rw = Math.max(0, parentW - rx + box.w);
  } else {
    rw = Math.max(0, resolveCoord(box.w, parentW));
  }

  let rh: number;
  if (typeof box.h === 'number' && box.h < 0) {
    rh = Math.max(0, parentH - ry + box.h);
  } else {
    rh = Math.max(0, resolveCoord(box.h, parentH));
  }

  return {
    x: originX + rx,
    y: originY + ry,
    width: rw,
    height: rh,
  };
}

function walkDotPath(obj: unknown, path: string): unknown {
  if (!path) return undefined;
  const parts = path.split('.');
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function readRecordPath(
  record: { id: string; type: string; label?: string; attrs: Record<string, unknown> },
  path: string
): unknown {
  if (path === 'id') return record.id;
  if (path === 'type') return record.type;
  if (path === 'label') return record.label;
  if (path.startsWith('attrs.')) return walkDotPath(record.attrs, path.slice(6));
  return walkDotPath(record.attrs, path);
}

export type BindingMapperLookup = (name: string) => BindingMapperFn | undefined;

export function resolveThemeTokenColor(theme: ResolvedTheme, token: TokenName, fallback = '#64748B'): string {
  const rgba = theme.colors.get(token);
  if (rgba) return rgbaTupleToCss(rgba, fallback);
  if (token === 'color.node.track' || token === 'color.bar.track') {
    const alt = theme.colors.get('color.node.track');
    if (alt) return rgbaTupleToCss(alt, fallback);
    return theme.colorScheme === 'light' ? 'rgba(15,23,42,0.12)' : 'rgba(148,163,184,0.22)';
  }
  if (token === 'color.bar.normal') return resolveThemeTokenColor(theme, 'color.level.normal', '#34D399');
  if (token === 'color.bar.warning') return resolveThemeTokenColor(theme, 'color.level.warning', '#FBBF24');
  if (token === 'color.bar.critical') return resolveThemeTokenColor(theme, 'color.level.critical', '#F87171');
  if (token === 'color.node.icon') {
    return rgbaTupleToCss(theme.colors.get('color.node.border'), '#38BDF8');
  }
  return fallback;
}

function resolveBindingFallback<T>(
  fb: T | { token: TokenName } | undefined,
  theme: ResolvedTheme,
  defaultFallback: T
): T {
  if (fb === undefined) return defaultFallback;
  if (typeof fb === 'object' && fb !== null && 'token' in fb) {
    return resolveThemeTokenColor(theme, fb.token, String(defaultFallback ?? '#64748B')) as unknown as T;
  }
  return fb as T;
}

export function resolveBindingValue<T>(
  binding: Binding<T> | undefined,
  record: { id: string; type: string; label?: string; attrs: Record<string, unknown> },
  theme: ResolvedTheme,
  fallback: T,
  bindingMappers?: BindingMapperLookup
): T {
  if (binding === undefined || binding === null) return fallback;
  if (typeof binding !== 'object') return binding;

  if ('token' in binding) {
    const tokenName = binding.token;
    if (theme.scalars.has(tokenName)) {
      return theme.scalars.get(tokenName) as unknown as T;
    }
    return resolveThemeTokenColor(theme, tokenName, String(fallback ?? '#64748B')) as unknown as T;
  }

  if ('template' in binding) {
    const text = interpolateTemplateString(binding.template, record).trim();
    return (text !== '' ? text : (binding.fallback ?? fallback)) as unknown as T;
  }

  if ('bind' in binding) {
    let cur = readRecordPath(record, binding.bind) as AttrValue | undefined;
    if (binding.transform) {
      cur = applyBindingTransform(cur, binding.transform, record);
    }
    const mapperName = binding.fn ?? binding.map;
    if (mapperName && bindingMappers) {
      const fn = bindingMappers(mapperName);
      if (fn) cur = fn(cur, binding.args, record);
    }
    if (cur !== undefined && cur !== null && cur !== '') {
      return cur as unknown as T;
    }
    return resolveBindingFallback(binding.fallback, theme, fallback);
  }

  return fallback;
}

export function passesLodRule(lod: LodRule | undefined, screenHeightPx: number, zoom: number): boolean {
  if (!lod) return true;
  if (lod.minZoom !== undefined && zoom < lod.minZoom) return false;
  if (lod.maxZoom !== undefined && zoom > lod.maxZoom) return false;
  if (lod.minScreenPx !== undefined && screenHeightPx < lod.minScreenPx) return false;
  return true;
}

export const MIN_NODE_WIDTH = 96;
export const MIN_NODE_HEIGHT = 44;

export function extractNodeSizeOverride(
  attrs?: Record<string, unknown> | null
): { width?: number; height?: number } | null {
  if (!attrs || typeof attrs !== 'object') return null;
  const raw = attrs.size;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const w =
    typeof r.width === 'number' && Number.isFinite(r.width) && r.width > 0
      ? Math.max(MIN_NODE_WIDTH, r.width)
      : undefined;
  const h =
    typeof r.height === 'number' && Number.isFinite(r.height) && r.height > 0
      ? Math.max(MIN_NODE_HEIGHT, r.height)
      : undefined;
  if (w === undefined && h === undefined) return null;
  return { width: w, height: h };
}

export function resolveNodeTemplateSize(
  template: NodeTemplateDefinition | undefined,
  metrics: Readonly<Record<string, number>> = DEFAULT_METRIC_VALUES,
  attrs?: Record<string, unknown> | null
): { width: number; height: number } {
  const tpl = template ?? FALLBACK_NODE_TEMPLATE;
  const ov = extractNodeSizeOverride(attrs);
  return {
    width: ov?.width ?? resolveMetricSize(tpl.size.width, 164, metrics),
    height: ov?.height ?? resolveMetricSize(tpl.size.height, 64, metrics),
  };
}
