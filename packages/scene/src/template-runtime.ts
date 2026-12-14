import {
  type BadgeSize,
  type Binding,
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
  type ResolvedTheme,
  type TokenName,
} from '@nova-cbb/topo-core';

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
      text: string;
      image?: string;
      fill: string;
      fillRgba: RgbaFloat;
      textColor: string;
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
    if (val.endsWith('%')) {
      const pct = Number.parseFloat(val.slice(0, -1));
      return Number.isFinite(pct) ? (span * pct) / 100 : 0;
    }
    const num = Number.parseFloat(val);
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

function resolveThemeTokenColor(theme: ResolvedTheme, token: TokenName, fallback = '#64748B'): string {
  const rgba = theme.colors.get(token);
  if (rgba) return rgbaTupleToCss(rgba, fallback);
  if (token === 'color.node.track') {
    return theme.colorScheme === 'light' ? 'rgba(15,23,42,0.12)' : 'rgba(148,163,184,0.22)';
  }
  if (token === 'color.node.icon') {
    return rgbaTupleToCss(theme.colors.get('color.node.border'), '#38BDF8');
  }
  return fallback;
}

export function resolveBindingValue<T>(
  binding: Binding<T> | undefined,
  record: { id: string; type: string; label?: string; attrs: Record<string, unknown> },
  theme: ResolvedTheme,
  fallback: T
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

  if ('bind' in binding) {
    const raw = readRecordPath(record, binding.bind);
    if (raw !== undefined && raw !== null && raw !== '') {
      return raw as T;
    }
    if (binding.fallback !== undefined) {
      if (typeof binding.fallback === 'object' && binding.fallback !== null && 'token' in binding.fallback) {
        return resolveThemeTokenColor(theme, binding.fallback.token, String(fallback ?? '#64748B')) as unknown as T;
      }
      return binding.fallback as T;
    }
    return fallback;
  }

  return fallback;
}

function passesLodRule(lod: LodRule | undefined, screenHeightPx: number, zoom: number): boolean {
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
}): EvaluatedNodeVisual {
  const { node, center, theme } = params;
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
  const width =
    params.sizeOverride?.width !== undefined && Number.isFinite(params.sizeOverride.width)
      ? Math.max(MIN_NODE_WIDTH, params.sizeOverride.width)
      : (attrSize?.width ?? baseWidth);
  const height =
    params.sizeOverride?.height !== undefined && Number.isFinite(params.sizeOverride.height)
      ? Math.max(MIN_NODE_HEIGHT, params.sizeOverride.height)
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
        const badgeText = String(resolveBindingValue(p.text, record, theme, ''));
        const badgeImg = String(resolveBindingValue(p.image, record, theme, '')).trim();
        const numVal = Number(badgeText);
        if (badgeImg !== '' || (badgeText !== '' && (!Number.isFinite(numVal) || numVal > 0))) {
          dotFill = String(resolveBindingValue(p.fill, record, theme, '#EF4444'));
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
        resolveBindingValue(spec.fill, record, theme, '');
      const rawStroke =
        primOverride('stroke') ??
        (isPrimary && styleProps.stroke !== undefined ? styleProps.stroke : undefined) ??
        resolveBindingValue(spec.stroke, record, theme, '');
      const rawStrokeW =
        primOverride('strokeWidth') ??
        (isPrimary && styleProps.strokeWidth !== undefined ? styleProps.strokeWidth : undefined) ??
        resolveBindingValue(spec.strokeWidth, record, theme, 1.5);
      const rawRadius = primOverride('radius') ?? resolveBindingValue(spec.radius, record, theme, 0);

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
      const iconName = String(primOverride('icon') ?? resolveBindingValue(spec.icon, record, theme, 'generic-box'));
      const tint = String(
        primOverride('tint') ??
          styleProps.iconTint ??
          resolveBindingValue(spec.tint, record, theme, resolveThemeTokenColor(theme, 'color.node.icon', '#38BDF8'))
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
      const font = fonts[spec.font.token] ?? DEFAULT_FONT_SPECS['font.node.title']!;
      const bypassLod = lodMode === 'compact' && (spec.id === 'title' || !primaryTextHandled);
      if (!bypassLod && !passesLodRule(spec.lod, font.size * zoom, zoom)) continue;
      const text = String(primOverride('text') ?? resolveBindingValue(spec.text, record, theme, '') ?? '');
      if (!text) continue;
      primaryTextHandled = true;
      const color = String(
        primOverride('color') ??
          (spec.id === 'title' && styleProps.textColor !== undefined ? styleProps.textColor : undefined) ??
          resolveBindingValue(spec.color, record, theme, resolveThemeTokenColor(theme, 'color.text.primary', '#F1F5F9'))
      );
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
        align: spec.align ?? 'left',
      });
    } else if (spec.kind === 'bar') {
      const rect = resolveTemplateBox(spec.box, originX, originY, width, height);
      if (!passesLodRule(spec.lod, rect.height * zoom, zoom)) continue;
      const rawVal = Number(primOverride('value') ?? resolveBindingValue(spec.value, record, theme, 0));
      if (!Number.isFinite(rawVal)) continue;
      const maxVal = spec.max ?? 100;
      const ratio = maxVal > 0 ? Math.max(0, Math.min(1, rawVal / maxVal)) : 0;
      let fillStr = String(
        primOverride('fill') ??
          resolveBindingValue(spec.fill, record, theme, resolveThemeTokenColor(theme, 'color.level.normal', '#34D399'))
      );
      // 比例阈值自动语义着色（>80% 告警红，>60% 警告琥珀）
      if (primOverride('fill') === undefined && ratio > 0.8) {
        fillStr = resolveThemeTokenColor(theme, 'color.level.critical', '#F87171');
      } else if (primOverride('fill') === undefined && ratio > 0.6) {
        fillStr = resolveThemeTokenColor(theme, 'color.level.warning', '#FBBF24');
      }
      const trackStr = String(
        primOverride('track') ??
          resolveBindingValue(spec.track, record, theme, resolveThemeTokenColor(theme, 'color.node.track', 'rgba(148,163,184,0.22)'))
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
      const rawSize = primOverride('size') ?? resolveBindingValue(spec.size, record, theme, 'md');
      const badgeRadius = resolveBadgeRadius(rawSize);
      const bypassLod = (lodMode === 'shape+icon' || lodMode === 'compact') && Boolean(spec.lod?.essential);
      if (!bypassLod && !passesLodRule(spec.lod, badgeRadius * 2 * zoom, zoom)) continue;
      const visibleVal = spec.visible !== undefined ? resolveBindingValue(spec.visible, record, theme, true) : true;
      if (!visibleVal) continue;
      const textVal = primOverride('text') ?? resolveBindingValue(spec.text, record, theme, '');
      const textStr = textVal === undefined || textVal === null ? '' : String(textVal);
      const imageVal = primOverride('image') ?? resolveBindingValue(spec.image, record, theme, '');
      const imageStr = typeof imageVal === 'string' ? imageVal.trim() : '';
      if (imageStr === '' && (textStr === '' || textStr === '0')) continue;

      const fillStr = String(
        primOverride('fill') ??
          resolveBindingValue(spec.fill, record, theme, resolveThemeTokenColor(theme, 'color.level.critical', '#EF4444'))
      );
      const textColorStr = String(
        primOverride('textColor') ?? resolveBindingValue(spec.textColor, record, theme, '#FFFFFF')
      );
      const pad = 8;
      const ox = spec.offset?.x ?? 0;
      const oy = spec.offset?.y ?? 0;
      const cx = (spec.anchor.endsWith('right') ? originX + width - pad : originX + pad) + ox;
      const cy = (spec.anchor.startsWith('bottom') ? originY + height - pad : originY + pad) + oy;

      primitives.push({
        kind: 'badge',
        id: spec.id,
        cx,
        cy,
        radius: badgeRadius,
        text: textStr,
        image: imageStr || undefined,
        fill: fillStr,
        fillRgba: parseCssColorToRgbaFloat(fillStr),
        textColor: textColorStr,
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

function parseDashArray(raw: string | undefined): number[] {
  if (!raw) return [];
  return raw
    .split(/[\s,]+/)
    .map(s => Number.parseFloat(s))
    .filter(n => Number.isFinite(n) && n > 0);
}

/**
 * 声明式连线模板求值器（零 DOM）
 */
export function evaluateEdgeTemplate(params: {
  edge?: Pick<EdgeRecord, 'id' | 'type' | 'label' | 'directed' | 'attrs'>;
  template?: EdgeTemplateDefinition;
  style?: ResolvedElementStyle;
  theme: ResolvedTheme;
  metrics?: Readonly<Record<string, number>>;
}): EvaluatedEdgeVisual {
  const { edge, template, theme } = params;
  const styleProps = params.style?.props ?? {};
  const metrics = params.metrics ?? DEFAULT_METRIC_VALUES;
  const record = edge
    ? { id: edge.id, type: edge.type, label: edge.label, attrs: edge.attrs as Record<string, unknown> }
    : { id: '', type: '', label: '', attrs: {} };

  const defaultColor = resolveThemeTokenColor(theme, 'color.edge.default', '#64748B');
  const color = String(
    styleProps.edgeColor ??
      resolveBindingValue(template?.line.color, record, theme, defaultColor)
  );
  const width = Number(
    styleProps.edgeWidth ??
      resolveBindingValue(template?.line.width, record, theme, resolveMetricSize({ metric: 'edge.width.default' }, 1.2, metrics))
  );
  const dashRaw =
    styleProps.edgeDash !== undefined
      ? String(styleProps.edgeDash)
      : template?.line.dash !== undefined
        ? String(resolveBindingValue(template.line.dash, record, theme, ''))
        : '';

  const arrowSource = (styleProps.arrowSource as EvaluatedEdgeVisual['arrowSource'] | undefined) ?? template?.arrow?.source ?? 'none';
  const arrowTarget =
    (styleProps.arrowTarget as EvaluatedEdgeVisual['arrowTarget'] | undefined) ??
    (edge?.directed ? (template?.arrow?.target ?? 'triangle') : 'none');
  const arrowSize = resolveMetricSize(template?.arrow?.size, 6, metrics);
  const labelText = template?.label
    ? String(resolveBindingValue(template.label.text, record, theme, edge?.label ?? ''))
    : (edge?.label ?? '');

  return {
    width: Number.isFinite(width) && width > 0 ? width : 1.2,
    color,
    colorRgba: parseCssColorToRgbaFloat(color),
    dash: parseDashArray(dashRaw),
    arrowSource,
    arrowTarget,
    arrowSize,
    labelText,
  };
}

/**
 * 轻量级节点角标命中热区求值器（仅遍历模板中的 badge 图元，与 evaluateNodeTemplate 保持完全一致的坐标与尺寸计算）
 */
export function resolveNodeBadgeHitBoxes(params: {
  node: Pick<NodeRecord, 'id' | 'type' | 'label' | 'attrs'>;
  bounds: Rect;
  template?: NodeTemplateDefinition;
  style?: ResolvedElementStyle;
  theme: ResolvedTheme;
  zoom: number;
  lodThresholds?: Partial<LodThresholdConfig>;
  ignoreLod?: boolean;
}): Array<{ id: string; bounds: Rect }> {
  const tpl = params.template ?? FALLBACK_NODE_TEMPLATE;
  const hasBadges = tpl.primitives.some(p => p.kind === 'badge');
  if (!hasBadges) return [];

  const rawAttrs = params.node.attrs as Record<string, unknown> | undefined;
  const isLodImmune = Boolean(
    params.ignoreLod || rawAttrs?.fixedLod === true || rawAttrs?.fixedSize === true
  );
  const zoom = isLodImmune ? Math.max(1, params.zoom) : params.zoom;
  const { bounds, theme } = params;
  const styleProps = params.style?.props ?? {};
  const screenSize = Math.max(bounds.width, bounds.height) * zoom;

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
  if (lodMode === 'dot' || lodMode === 'shape') return [];

  const record = {
    id: params.node.id,
    type: params.node.type,
    label: params.node.label,
    attrs: params.node.attrs as Record<string, unknown>,
  };

  const out: Array<{ id: string; bounds: Rect }> = [];
  for (const spec of tpl.primitives) {
    if (spec.kind !== 'badge') continue;
    if ((lodMode === 'shape+icon' || lodMode === 'compact') && !spec.lod?.essential) continue;

    const primOverride = (prop: string): unknown => styleProps[`primitive.${spec.id}.${prop}`];
    const rawSize = primOverride('size') ?? resolveBindingValue(spec.size, record, theme, 'md');
    const badgeRadius = resolveBadgeRadius(rawSize);
    const bypassLod = (lodMode === 'shape+icon' || lodMode === 'compact') && Boolean(spec.lod?.essential);
    if (!bypassLod && !passesLodRule(spec.lod, badgeRadius * 2 * zoom, zoom)) continue;

    const visibleVal = spec.visible !== undefined ? resolveBindingValue(spec.visible, record, theme, true) : true;
    if (!visibleVal) continue;
    const textVal = primOverride('text') ?? resolveBindingValue(spec.text, record, theme, '');
    const textStr = textVal === undefined || textVal === null ? '' : String(textVal);
    const imageVal = primOverride('image') ?? resolveBindingValue(spec.image, record, theme, '');
    const imageStr = typeof imageVal === 'string' ? imageVal.trim() : '';
    if (imageStr === '' && (textStr === '' || textStr === '0')) continue;

    const pad = 8;
    const ox = spec.offset?.x ?? 0;
    const oy = spec.offset?.y ?? 0;
    const cx = (spec.anchor.endsWith('right') ? bounds.x + bounds.width - pad : bounds.x + pad) + ox;
    const cy = (spec.anchor.startsWith('bottom') ? bounds.y + bounds.height - pad : bounds.y + pad) + oy;
    out.push({
      id: spec.id,
      bounds: {
        x: cx - badgeRadius,
        y: cy - badgeRadius,
        width: badgeRadius * 2,
        height: badgeRadius * 2,
      },
    });
  }
  return out;
}
