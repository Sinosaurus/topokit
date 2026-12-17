import {
  applyBindingTransform,
  interpolateTemplateString,
  type AttrValue,
  type BadgeShape,
  type BadgeSize,
  type Binding,
  type BindingMapperFn,
  type BoxSpec,
  type EdgeRecord,
  type EdgeTemplateDefinition,
  type FontSpec,
  type LodRule,
  type MetricRef,
  type MetricToken,
  type NodeRecord,
  type NodeTemplateDefinition,
  type Rect,
  type ResolvedElementStyle,
  type ResolvedLensBadge,
  type ResolvedTheme,
  type TokenName,
} from '@nova-cbb/topo-core';
import {
  layoutNodeBadges,
  normalizeAttrBadges,
  type BadgeLayoutInput,
} from './badge-layout';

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

export function resolveSemanticLodLevel(
  zoom: number,
  config?: Partial<LodThresholdConfig> | null
): SemanticLodLevel {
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

export function parseCssColorToRgbaFloat(
  css: string | null | undefined,
  fallback: RgbaFloat = [0.4, 0.45, 0.54, 1]
): RgbaFloat {
  if (!css) return fallback;
  const s = css.trim();
  if (s.toLowerCase() === 'transparent') return [0, 0, 0, 0];
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0]! + hex[0]!, 16) / 255;
      const g = parseInt(hex[1]! + hex[1]!, 16) / 255;
      const b = parseInt(hex[2]! + hex[2]!, 16) / 255;
      return [r, g, b, 1];
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16) / 255;
      const g = parseInt(hex.slice(2, 4), 16) / 255;
      const b = parseInt(hex.slice(4, 6), 16) / 255;
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return [r, g, b, a];
    }
  }
  const m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (m) {
    const r = Math.max(0, Math.min(255, Number(m[1]))) / 255;
    const g = Math.max(0, Math.min(255, Number(m[2]))) / 255;
    const b = Math.max(0, Math.min(255, Number(m[3]))) / 255;
    const a = m[4] !== undefined ? Math.max(0, Math.min(1, Number(m[4]))) : 1;
    return [r, g, b, a];
  }
  return fallback;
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

export function resolveTemplateBox(box: BoxSpec, originX: number, originY: number, parentW: number, parentH: number): Rect {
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

function readRecordPath(record: { id: string; type: string; label?: string; attrs: Record<string, unknown> }, path: string): unknown {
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
  const w = typeof r.width === 'number' && Number.isFinite(r.width) && r.width > 0 ? Math.max(MIN_NODE_WIDTH, r.width) : undefined;
  const h = typeof r.height === 'number' && Number.isFinite(r.height) && r.height > 0 ? Math.max(MIN_NODE_HEIGHT, r.height) : undefined;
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

/**
 * 声明式节点模板求值器（阶段 1 §6.4 / §10.6，纯计算零 DOM）
 * 统一服务于 WebGL2 实例化渲染、Canvas2D 渲染与全图分块高清 PNG 导出。
 */
export function evaluateNodeTemplate(params: {
  node: Pick<NodeRecord, 'id' | 'type' | 'label' | 'attrs'>;
  center: readonly [number, number];
  template?: NodeTemplateDefinition;
  style?: ResolvedElementStyle;
  theme: ResolvedTheme;
  zoom: number;
  metrics?: Readonly<Record<string, number>>;
  fonts?: Readonly<Record<string, FontSpec>>;
  sizeOverride?: { width?: number; height?: number };
  lodThresholds?: Partial<LodThresholdConfig>;
  /** 免疫 LOD 降级（强制保持 full 完整细节渲染） */
  ignoreLod?: boolean;
  /** 同构纯函数绑定映射查找表（可选） */
  bindingMappers?: BindingMapperLookup;
  /** 呈现镜头（VisualLens）附加角标（可选） */
  extraBadges?: readonly ResolvedLensBadge[];
}): EvaluatedNodeVisual {
  const { node, center, theme, bindingMappers } = params;
  const rawAttrs = node.attrs as Record<string, unknown> | undefined;
  const isLodImmune = Boolean(
    params.ignoreLod || rawAttrs?.fixedLod === true || rawAttrs?.fixedSize === true
  );
  const zoom = isLodImmune ? Math.max(1, params.zoom) : params.zoom;
  const tpl = params.template ?? FALLBACK_NODE_TEMPLATE;
  const metrics = params.metrics ?? DEFAULT_METRIC_VALUES;
  const fonts = params.fonts ?? DEFAULT_FONT_SPECS;
  const styleProps = params.style?.props ?? {};

  const attrSize = extractNodeSizeOverride(node.attrs as Record<string, unknown>);
  const baseWidth = resolveMetricSize(tpl.size.width, 164, metrics);
  const baseHeight = resolveMetricSize(tpl.size.height, 64, metrics);
  const minW = Math.min(MIN_NODE_WIDTH, baseWidth);
  const minH = Math.min(MIN_NODE_HEIGHT, baseHeight);
  const width =
    params.sizeOverride?.width !== undefined && Number.isFinite(params.sizeOverride.width)
      ? Math.max(minW, params.sizeOverride.width)
      : (attrSize?.width ?? baseWidth);
  const height =
    params.sizeOverride?.height !== undefined && Number.isFinite(params.sizeOverride.height)
      ? Math.max(minH, params.sizeOverride.height)
      : (attrSize?.height ?? baseHeight);
  const originX = center[0] - width * 0.5;
  const originY = center[1] - height * 0.5;
  const screenSize = Math.max(width, height) * zoom;

  let lodMode: EvaluatedNodeVisual['lodMode'] = 'full';
  if (!isLodImmune) {
    if (params.lodThresholds !== undefined) {
      const semLod = resolveSemanticLodLevel(zoom, params.lodThresholds);
      lodMode = semLod === 0 ? 'dot' : semLod === 1 ? 'shape+icon' : semLod === 2 ? 'compact' : 'full';
    } else if (tpl.lodFallback && tpl.lodFallback.length > 0) {
      const sorted = [...tpl.lodFallback].sort((a, b) => a.maxScreenSize - b.maxScreenSize);
      for (const rule of sorted) {
        if (screenSize <= rule.maxScreenSize) {
          lodMode = rule.render;
          break;
        }
      }
    }
  }

  const record = {
    id: node.id,
    type: node.type,
    label: node.label,
    attrs: node.attrs as Record<string, unknown>,
  };

  if (lodMode === 'dot') {
    let dotFill =
      typeof styleProps.stroke === 'string'
        ? styleProps.stroke
        : resolveThemeTokenColor(theme, 'color.node.border', '#38BDF8');
    // 若模板中声明了 essential 徽章且当前有值，在 dot 档位以高亮色保留关键状态
    for (const p of tpl.primitives) {
      if (p.kind === 'badge' && p.lod?.essential) {
        const badgeText = String(resolveBindingValue(p.text, record, theme, '', bindingMappers));
        const badgeImg = String(resolveBindingValue(p.image, record, theme, '', bindingMappers)).trim();
        const numVal = Number(badgeText);
        if (badgeImg !== '' || (badgeText !== '' && (!Number.isFinite(numVal) || numVal > 0))) {
          dotFill = String(resolveBindingValue(p.fill, record, theme, '#EF4444', bindingMappers));
          break;
        }
      }
    }
    const dotRadius =
      params.lodThresholds !== undefined
        ? Math.max(6, Math.min(width, height) * 0.28)
        : Math.max(4, Math.min(width, height) * 0.2);
    return {
      width,
      height,
      shape: tpl.shape,
      lodMode,
      primitives: [
        {
          kind: 'dot',
          id: 'lod-dot',
          cx: center[0],
          cy: center[1],
          radius: dotRadius,
          fill: dotFill,
          fillRgba: parseCssColorToRgbaFloat(dotFill),
        },
      ],
    };
  }

  const primitives: ResolvedPrimitive[] = [];
  const badgeInputs: BadgeLayoutInput[] = [];
  let primaryRectHandled = false;
  let primaryTextHandled = false;

  for (const spec of tpl.primitives) {
    if (lodMode === 'shape' && spec.kind !== 'rect') continue;
    if (lodMode === 'shape+icon' && spec.kind !== 'rect' && spec.kind !== 'icon' && !(spec.kind === 'badge' && spec.lod?.essential)) {
      continue;
    }
    if (lodMode === 'compact') {
      if (spec.kind === 'bar') continue;
      if (spec.kind === 'badge' && !spec.lod?.essential) continue;
      if (spec.kind === 'text') {
        const isPrimaryText = spec.id === 'title' || !primaryTextHandled;
        if (!isPrimaryText) continue;
      }
    }

    const primOverride = (prop: string): unknown => styleProps[`primitive.${spec.id}.${prop}`];

    if (spec.kind === 'rect') {
      const rect = resolveTemplateBox(spec.box, originX, originY, width, height);
      if (!passesLodRule(spec.lod, rect.height * zoom, zoom)) continue;

      const isPrimary = !primaryRectHandled || spec.id === 'bg';
      if (isPrimary) primaryRectHandled = true;

      const rawFill =
        primOverride('fill') ??
        (isPrimary && styleProps.fill !== undefined ? styleProps.fill : undefined) ??
        resolveBindingValue(spec.fill, record, theme, '', bindingMappers);
      const rawStroke =
        primOverride('stroke') ??
        (isPrimary && styleProps.stroke !== undefined ? styleProps.stroke : undefined) ??
        resolveBindingValue(spec.stroke, record, theme, '', bindingMappers);
      const rawStrokeW =
        primOverride('strokeWidth') ??
        (isPrimary && styleProps.strokeWidth !== undefined ? styleProps.strokeWidth : undefined) ??
        resolveBindingValue(spec.strokeWidth, record, theme, 1.5, bindingMappers);
      const rawRadius = primOverride('radius') ?? resolveBindingValue(spec.radius, record, theme, 0, bindingMappers);

      const fillStr = rawFill ? String(rawFill) : null;
      const strokeStr = rawStroke ? String(rawStroke) : null;

      primitives.push({
        kind: 'rect',
        id: spec.id,
        rect,
        radius: Number(rawRadius) || 0,
        fill: fillStr,
        fillRgba: fillStr ? parseCssColorToRgbaFloat(fillStr) : null,
        stroke: strokeStr,
        strokeRgba: strokeStr ? parseCssColorToRgbaFloat(strokeStr) : null,
        strokeWidth: Number(rawStrokeW) || 0,
      });
    } else if (spec.kind === 'icon') {
      let rect = resolveTemplateBox(spec.box, originX, originY, width, height);
      const bypassLod = lodMode === 'shape+icon' || lodMode === 'compact';
      if (lodMode === 'shape+icon') {
        const iconSize = Math.max(18, Math.min(width, height) * 0.56);
        rect = {
          x: center[0] - iconSize * 0.5,
          y: center[1] - iconSize * 0.5,
          width: iconSize,
          height: iconSize,
        };
      }
      if (!bypassLod && !passesLodRule(spec.lod, Math.min(rect.width, rect.height) * zoom, zoom)) continue;
      const iconName = String(primOverride('icon') ?? resolveBindingValue(spec.icon, record, theme, 'generic-box', bindingMappers));
      const tint = String(
        primOverride('tint') ??
          styleProps.iconTint ??
          resolveBindingValue(spec.tint, record, theme, resolveThemeTokenColor(theme, 'color.node.icon', '#38BDF8'), bindingMappers)
      );
      primitives.push({
        kind: 'icon',
        id: spec.id,
        rect,
        icon: iconName,
        tint,
        tintRgba: parseCssColorToRgbaFloat(tint),
      });
    } else if (spec.kind === 'text') {
      const rect = resolveTemplateBox(spec.box, originX, originY, width, height);
      const baseFont = fonts[spec.font.token] ?? DEFAULT_FONT_SPECS['font.node.title']!;
      const rawFontSize = Number(
        primOverride('fontSize') ?? (spec.id === 'title' ? styleProps.fontSize : undefined)
      );
      const rawFontWeight = Number(
        primOverride('fontWeight') ?? (spec.id === 'title' ? styleProps.fontWeight : undefined)
      );
      const font: FontSpec =
        (Number.isFinite(rawFontSize) && rawFontSize > 0) ||
        (Number.isFinite(rawFontWeight) && rawFontWeight > 0)
          ? {
              ...baseFont,
              size:
                Number.isFinite(rawFontSize) && rawFontSize > 0
                  ? Math.max(8, Math.min(36, rawFontSize))
                  : baseFont.size,
              weight:
                Number.isFinite(rawFontWeight) && rawFontWeight > 0
                  ? Math.max(100, Math.min(900, rawFontWeight))
                  : baseFont.weight,
            }
          : baseFont;
      const bypassLod = lodMode === 'compact' && (spec.id === 'title' || !primaryTextHandled);
      if (!bypassLod && !passesLodRule(spec.lod, font.size * zoom, zoom)) continue;
      const text = String(primOverride('text') ?? resolveBindingValue(spec.text, record, theme, '', bindingMappers) ?? '');
      if (!text) continue;
      primaryTextHandled = true;
      const color = String(
        primOverride('color') ??
          (spec.id === 'title' && styleProps.textColor !== undefined ? styleProps.textColor : undefined) ??
          resolveBindingValue(spec.color, record, theme, resolveThemeTokenColor(theme, 'color.text.primary', '#F1F5F9'), bindingMappers)
      );
      const rawAlign = String(
        primOverride('align') ?? (spec.id === 'title' ? styleProps.textAlign : undefined) ?? spec.align ?? 'left'
      );
      const align: 'left' | 'center' | 'right' =
        rawAlign === 'center' || rawAlign === 'right' ? rawAlign : 'left';
      primitives.push({
        kind: 'text',
        id: spec.id,
        rect,
        text,
        font,
        color,
        colorRgba: parseCssColorToRgbaFloat(color),
        maxLines: spec.maxLines ?? 1,
        overflow: spec.overflow ?? 'ellipsis',
        align,
      });
    } else if (spec.kind === 'bar') {
      const rect = resolveTemplateBox(spec.box, originX, originY, width, height);
      if (!passesLodRule(spec.lod, rect.height * zoom, zoom)) continue;
      const rawVal = Number(primOverride('value') ?? resolveBindingValue(spec.value, record, theme, 0, bindingMappers));
      if (!Number.isFinite(rawVal)) continue;
      const maxVal = spec.max ?? 100;
      const ratio = maxVal > 0 ? Math.max(0, Math.min(1, rawVal / maxVal)) : 0;
      let fillStr = String(
        primOverride('fill') ??
          resolveBindingValue(spec.fill, record, theme, resolveThemeTokenColor(theme, 'color.bar.normal', '#34D399'), bindingMappers)
      );
      const warnRatio = spec.thresholds?.warning ?? 0.6;
      const critRatio = spec.thresholds?.critical ?? 0.8;
      if (primOverride('fill') === undefined && ratio > critRatio) {
        fillStr = String(
          resolveBindingValue(
            spec.thresholds?.criticalFill,
            record,
            theme,
            resolveThemeTokenColor(theme, 'color.bar.critical', '#F87171'),
            bindingMappers
          )
        );
      } else if (primOverride('fill') === undefined && ratio > warnRatio) {
        fillStr = String(
          resolveBindingValue(
            spec.thresholds?.warningFill,
            record,
            theme,
            resolveThemeTokenColor(theme, 'color.bar.warning', '#FBBF24'),
            bindingMappers
          )
        );
      }
      const trackStr = String(
        primOverride('track') ??
          resolveBindingValue(spec.track, record, theme, resolveThemeTokenColor(theme, 'color.bar.track', 'rgba(148,163,184,0.22)'), bindingMappers)
      );
      primitives.push({
        kind: 'bar',
        id: spec.id,
        rect,
        ratio,
        value: rawVal,
        max: maxVal,
        fill: fillStr,
        fillRgba: parseCssColorToRgbaFloat(fillStr),
        track: trackStr,
        trackRgba: parseCssColorToRgbaFloat(trackStr),
      });
    } else if (spec.kind === 'badge') {
      const rawSize = primOverride('size') ?? resolveBindingValue(spec.size, record, theme, 'md', bindingMappers);
      const badgeRadius = resolveBadgeRadius(rawSize);
      const bypassLod = (lodMode === 'shape+icon' || lodMode === 'compact') && Boolean(spec.lod?.essential);
      if (!bypassLod && !passesLodRule(spec.lod, badgeRadius * 2 * zoom, zoom)) continue;
      const visibleVal = spec.visible !== undefined ? resolveBindingValue(spec.visible, record, theme, true, bindingMappers) : true;
      if (!visibleVal) continue;
      const textVal = primOverride('text') ?? resolveBindingValue(spec.text, record, theme, '', bindingMappers);
      const textStr = textVal === undefined || textVal === null ? '' : String(textVal);
      const imageVal = primOverride('image') ?? resolveBindingValue(spec.image, record, theme, '', bindingMappers);
      const imageStr = typeof imageVal === 'string' ? imageVal.trim() : '';
      if (imageStr === '' && (textStr === '' || textStr === '0')) continue;

      const fillStr = String(
        primOverride('fill') ??
          resolveBindingValue(spec.fill, record, theme, resolveThemeTokenColor(theme, 'color.level.critical', '#EF4444'), bindingMappers)
      );
      const textColorStr = String(
        primOverride('textColor') ?? resolveBindingValue(spec.textColor, record, theme, '#FFFFFF', bindingMappers)
      );

      badgeInputs.push({
        id: spec.id,
        anchor: spec.anchor,
        placement: spec.placement,
        direction: spec.direction,
        gap: spec.gap,
        shape: spec.shape,
        radius: badgeRadius,
        text: textStr,
        image: imageStr || undefined,
        fill: fillStr,
        fillRgba: parseCssColorToRgbaFloat(fillStr),
        textColor: textColorStr,
        offset: spec.offset,
      });
    }
  }

  if (lodMode !== 'shape') {
    const attrBadges = normalizeAttrBadges(rawAttrs?.badges);
    for (const ab of attrBadges) {
      const r = resolveBadgeRadius(ab.size);
      const fillStr = ab.fill ?? resolveThemeTokenColor(theme, 'color.level.critical', '#EF4444');
      badgeInputs.push({
        id: ab.id ?? 'attr-badge',
        anchor: ab.anchor ?? 'top-right',
        placement: ab.placement,
        direction: ab.direction,
        gap: ab.gap,
        margin: ab.margin,
        shape: ab.shape,
        radius: r,
        text: ab.text ?? '',
        image: ab.image,
        icon: ab.icon,
        fill: fillStr,
        fillRgba: parseCssColorToRgbaFloat(fillStr),
        textColor: ab.textColor ?? '#FFFFFF',
        stroke: ab.stroke,
        strokeWidth: ab.strokeWidth,
        borderRadius: ab.borderRadius,
        fontSize: ab.fontSize,
        fontWeight: ab.fontWeight,
        fontFamily: ab.fontFamily,
        paddingX: ab.paddingX,
        paddingY: ab.paddingY,
        opacity: ab.opacity,
        offset: ab.offset,
      });
    }
  }

  if (params.extraBadges && params.extraBadges.length > 0 && lodMode !== 'shape') {
    for (const lb of params.extraBadges) {
      const r = resolveBadgeRadius(lb.size);
      badgeInputs.push({
        id: lb.id,
        anchor: lb.anchor,
        placement: lb.placement,
        direction: lb.direction,
        gap: lb.gap,
        shape: lb.shape,
        radius: r,
        text: lb.text ?? '',
        fill: lb.fill,
        fillRgba: parseCssColorToRgbaFloat(lb.fill),
        textColor: lb.textColor,
      });
    }
  }

  if (badgeInputs.length > 0) {
    const placedBadges = layoutNodeBadges({ x: originX, y: originY, width, height }, badgeInputs);
    for (const pb of placedBadges) {
      primitives.push({
        kind: 'badge',
        id: pb.id,
        cx: pb.cx,
        cy: pb.cy,
        radius: pb.radius,
        width: pb.width,
        height: pb.height,
        shape: pb.shape,
        text: pb.text,
        image: pb.image,
        icon: pb.icon,
        fill: pb.fill,
        fillRgba: pb.fillRgba,
        textColor: pb.textColor,
        stroke: pb.stroke,
        strokeWidth: pb.strokeWidth,
        borderRadius: pb.borderRadius,
        fontSize: pb.fontSize,
        fontWeight: pb.fontWeight,
        fontFamily: pb.fontFamily,
        paddingX: pb.paddingX,
        paddingY: pb.paddingY,
        opacity: pb.opacity,
      });
    }
  }

  return {
    width,
    height,
    shape: tpl.shape,
    lodMode,
    primitives,
  };
}

export { evaluateEdgeTemplate, resolveNodeBadgeHitBoxes } from './template-edge-and-badges';
