import { StateBit } from '../../../spec/topo-protocol';
import type {
  AttrPath,
  ElementId,
  EncodingRule,
  PaintTokenValue,
  ResolvedTheme,
  StyleProps,
  StyleScalar,
  StyleSheetData,
  StyleValue,
  ThemeDefinition,
  TokenName,
} from '../../../spec/topo-protocol';
import { evaluateFilterExpr, type FilterPredicateLookup } from './validation';

const METRIC_TOKEN_PREFIXES = [
  'node.card.',
  'radius.',
  'space.',
  'edge.width.',
  'edge.arrow.',
  'edge.parallel.',
  'zone.title.height',
  'group.header.height',
  'group.padding',
  'font.',
];

const COLOR_STYLE_PROPS = new Set(['fill', 'stroke', 'textColor', 'iconTint', 'edgeColor']);

function isMetricToken(name: string): boolean {
  return METRIC_TOKEN_PREFIXES.some((p) => name === p || name.startsWith(p));
}

function parseColorString(str: string): [number, number, number, number] | null {
  const s = str.trim();
  if (s.startsWith('#')) {
    const clean = s.slice(1);
    if (clean.length === 3) {
      return [
        parseInt(clean[0]! + clean[0]!, 16),
        parseInt(clean[1]! + clean[1]!, 16),
        parseInt(clean[2]! + clean[2]!, 16),
        255,
      ];
    }
    if (clean.length === 6 || clean.length === 8) {
      return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
        clean.length === 8 ? parseInt(clean.slice(6, 8), 16) : 255,
      ];
    }
  }
  const rgbMatch = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (rgbMatch) {
    return [
      Number(rgbMatch[1]),
      Number(rgbMatch[2]),
      Number(rgbMatch[3]),
      rgbMatch[4] !== undefined ? Math.round(Number(rgbMatch[4]) * 255) : 255,
    ];
  }
  return null;
}

function rgbaToHex(rgba: readonly [number, number, number, number]): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  const base = `#${toHex(rgba[0])}${toHex(rgba[1])}${toHex(rgba[2])}`;
  return Math.round(rgba[3]) < 255 ? `${base}${toHex(rgba[3])}` : base;
}

function relativeLuminance(rgb: readonly [number, number, number, number]): number {
  const chan = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * chan(rgb[0]) + 0.7152 * chan(rgb[1]) + 0.0722 * chan(rgb[2]);
}

export function contrastRatioHex(hexA: string, hexB: string): number {
  const a = parseColorString(hexA) ?? [0, 0, 0, 255];
  const b = parseColorString(hexB) ?? [0, 0, 0, 255];
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) * 0.5;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgba(h: number, s: number, l: number, a: number): [number, number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v, a];
  }
  const hue2rgb = (p: number, q: number, tInput: number) => {
    let t = tInput;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
    a,
  ];
}

/** T-THEME-02: 保持色相不变，仅调节亮度使字面量颜色与画布背景对比度 >= 3.05 */
function ensureAutoContrast(hexColor: string, bgRgba: readonly [number, number, number, number]): string {
  const fg = parseColorString(hexColor);
  if (!fg) return hexColor;
  const bgHex = rgbaToHex(bgRgba);
  if (contrastRatioHex(hexColor, bgHex) >= 3.0) return hexColor;

  const bgLum = relativeLuminance(bgRgba);
  const [h, s, l0] = rgbToHsl(fg[0], fg[1], fg[2]);
  const brighten = bgLum < 0.5;
  let lo = brighten ? l0 : 0;
  let hi = brighten ? 1 : l0;
  let best = hexColor;

  for (let iter = 0; iter < 16; iter++) {
    const mid = (lo + hi) * 0.5;
    const candHex = rgbaToHex(hslToRgba(h, s, mid, fg[3]));
    if (contrastRatioHex(candHex, bgHex) >= 3.05) {
      best = candHex;
      if (brighten) hi = mid;
      else lo = mid;
    } else {
      if (brighten) lo = mid;
      else hi = mid;
    }
  }
  return best;
}

let themeVersionCounter = 0;

export function resolveTheme(def: ThemeDefinition, registry?: ReadonlyMap<string, ThemeDefinition>): ResolvedTheme {
  const allTokenNames = [...Object.keys(def.semantic), ...Object.keys(def.component ?? {})];
  const badMetrics = allTokenNames.filter(isMetricToken);
  if (badMetrics.length > 0) {
    throw new Error(`E_THEME_INVALID: Theme "${def.id}" contains forbidden Metric tokens: ${badMetrics.join(', ')}`);
  }

  const chain: ThemeDefinition[] = [];
  const visited = new Set<string>();
  let cur: ThemeDefinition | undefined = def;
  while (cur) {
    if (visited.has(cur.id)) {
      throw new Error(`E_THEME_INVALID: Cyclic theme extends detected at "${cur.id}"`);
    }
    visited.add(cur.id);
    chain.push(cur);
    cur = cur.extends && registry ? registry.get(cur.extends) : undefined;
  }
  chain.reverse();

  const mergedPrimitives: Record<string, string | number> = {};
  const mergedEntries: Record<string, PaintTokenValue> = {};
  let effects = { glow: { enabled: false, intensity: 0 }, shadow: 'off' as 'off' | 'low' | 'high' };

  for (const t of chain) {
    Object.assign(mergedPrimitives, t.primitives);
    for (const [k, v] of Object.entries(t.semantic)) {
      if (v !== undefined) mergedEntries[k] = v;
    }
    for (const [k, v] of Object.entries(t.component ?? {})) {
      if (v !== undefined) mergedEntries[k] = v;
    }
    if (t.effects) {
      effects = {
        glow: t.effects.glow ?? effects.glow,
        shadow: t.effects.shadow ?? effects.shadow,
      };
    }
  }

  const colors = new Map<TokenName, readonly [number, number, number, number]>();
  const scalars = new Map<TokenName, number>();

  const resolveValue = (val: PaintTokenValue, depth = 0): string | number => {
    if (depth > 8) throw new Error('E_THEME_INVALID: Token reference depth exceeded');
    if (typeof val === 'string' || typeof val === 'number') return val;
    const refTarget = mergedEntries[val.ref] ?? mergedPrimitives[val.ref];
    if (refTarget === undefined) return '#000000';
    return resolveValue(refTarget, depth + 1);
  };

  for (const [token, rawVal] of Object.entries(mergedEntries)) {
    const resolved = resolveValue(rawVal);
    if (typeof resolved === 'number') {
      scalars.set(token, resolved);
    } else {
      let rgba = parseColorString(resolved) ?? [0, 0, 0, 255];
      if (typeof rawVal === 'object') {
        if ('lightness' in rawVal && rawVal.lightness !== undefined) {
          const [h, s, l] = rgbToHsl(rgba[0], rgba[1], rgba[2]);
          rgba = hslToRgba(h, s, Math.max(0, Math.min(1, l + rawVal.lightness)), rgba[3]);
        }
        if ('alpha' in rawVal && rawVal.alpha !== undefined) {
          rgba[3] = Math.round(Math.max(0, Math.min(1, rawVal.alpha)) * 255);
        }
      }
      colors.set(token, rgba);
    }
  }

  themeVersionCounter += 1;
  return {
    id: def.id,
    version: themeVersionCounter,
    colorScheme: def.colorScheme,
    colors,
    scalars,
    effects,
  };
}

export interface ResolvedElementStyle {
  props: Record<string, StyleScalar>;
  modifiers: string[];
}

function readRawAttr(attrs: Record<string, unknown>, path: AttrPath): unknown {
  const clean = path.startsWith('attrs.') ? path.slice(6) : path;
  let cur: unknown = attrs;
  for (const seg of clean.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

function resolveStyleValue(
  propName: string,
  val: StyleValue,
  theme: ResolvedTheme,
  overridePolicy: 'keep' | 'auto-contrast'
): StyleScalar {
  if ('token' in val) {
    const c = theme.colors.get(val.token);
    if (c) return rgbaToHex(c);
    const s = theme.scalars.get(val.token);
    if (s !== undefined) return s;
    return val.token;
  }
  if (val.adaptive) {
    const adapted = theme.colorScheme === 'dark' ? val.adaptive.dark : val.adaptive.light;
    if (adapted !== undefined) return adapted;
  }
  if (
    overridePolicy === 'auto-contrast' &&
    typeof val.literal === 'string' &&
    (COLOR_STYLE_PROPS.has(propName) || propName.endsWith('.fill') || propName.endsWith('.stroke'))
  ) {
    const canvasBg =
      theme.colors.get('color.canvas.bg') ?? (theme.colorScheme === 'dark' ? [11, 16, 27, 255] : [255, 255, 255, 255]);
    return ensureAutoContrast(val.literal, canvasBg);
  }
  return val.literal;
}

export function resolveElementStyle(input: {
  elementId: ElementId;
  kind: 'node' | 'edge' | 'group';
  type?: string;
  templateDefaults: StyleProps;
  styleSheet: StyleSheetData;
  /** L2.5 DomainPack 默认编码规则（优先级高于模板默认值，低于文档级 encodings 同优先级后声明项） */
  packEncodings?: readonly EncodingRule[];
  attrs: Record<string, unknown>;
  ancestorGroupClasses: string[];
  stateBits: number;
  theme: ResolvedTheme;
  overridePolicy: 'keep' | 'auto-contrast';
  zoneKey?: string | null;
  groupId?: ElementId | null;
  groupAncestors?: ReadonlySet<ElementId>;
  filterFns?: FilterPredicateLookup;
}): ResolvedElementStyle {
  const merged: Record<string, StyleValue> = {};

  const applyProps = (src?: StyleProps) => {
    if (!src) return;
    for (const [k, v] of Object.entries(src)) {
      if (v !== undefined) merged[k] = v;
    }
  };

  applyProps(input.templateDefaults);

  const hasPackEnc = Boolean(input.packEncodings && input.packEncodings.length > 0);
  const hasDocEnc = input.styleSheet.encodings.length > 0;
  if (hasPackEnc || hasDocEnc) {
    const evalTarget = { id: input.elementId, type: input.type ?? input.kind, attrs: input.attrs };
    let combinedEncodings: readonly EncodingRule[];
    if (!hasPackEnc) {
      combinedEncodings = input.styleSheet.encodings;
    } else if (!hasDocEnc) {
      combinedEncodings = input.packEncodings!;
    } else {
      const docEncodingIds = new Set(input.styleSheet.encodings.map((r) => r.id));
      combinedEncodings = [
        ...input.packEncodings!.filter((r) => !docEncodingIds.has(r.id)),
        ...input.styleSheet.encodings,
      ];
    }
    const filterCtx = {
      kind: input.kind,
      zoneKey: input.zoneKey,
      groupId: input.groupId,
      groupAncestors: input.groupAncestors,
      filterFns: input.filterFns,
    };
    const applicableEncodings = combinedEncodings
      .filter((r) => r.appliesTo === input.kind && (!r.when || evaluateFilterExpr(r.when, evalTarget, filterCtx)))
      .sort((a, b) => a.priority - b.priority);

    for (const rule of applicableEncodings) {
      for (const [prop, channel] of Object.entries(rule.channels)) {
        if (!channel) continue;
        if (channel.kind === 'constant') {
          merged[prop] = channel.value;
        } else if (channel.kind === 'categorical') {
          const raw = readRawAttr(input.attrs, channel.path);
          const key = raw !== undefined && raw !== null ? String(raw) : '';
          const hit = channel.mapping[key] ?? channel.fallback;
          if (hit) merged[prop] = hit;
        } else if (channel.kind === 'threshold') {
          const raw = readRawAttr(input.attrs, channel.path);
          if (typeof raw === 'number') {
            let idx = channel.thresholds.length;
            for (let i = 0; i < channel.thresholds.length; i++) {
              if (raw < channel.thresholds[i]!) {
                idx = i;
                break;
              }
            }
            const hit = channel.values[idx];
            if (hit) merged[prop] = hit;
          }
        } else if (channel.kind === 'sequential') {
          const raw = readRawAttr(input.attrs, channel.path);
          if (typeof raw === 'number' && channel.tokens.length >= 2) {
            const [d0, d1] = channel.domain;
            const span = d1 - d0 || 1;
            let ratio = (raw - d0) / span;
            if (channel.clamp) ratio = Math.max(0, Math.min(1, ratio));
            if (ratio >= 0 && ratio <= 1) {
              const tIdx = Math.min(channel.tokens.length - 1, Math.round(ratio * (channel.tokens.length - 1)));
              merged[prop] = { token: channel.tokens[tIdx]! };
            }
          }
        }
      }
    }
  }

  const classById = new Map(input.styleSheet.classes.map((c) => [c.id, c]));
  for (const clsId of input.ancestorGroupClasses) {
    const cls = classById.get(clsId);
    if (cls && cls.inherit) applyProps(cls.props);
  }

  for (const clsId of input.styleSheet.classAssignments[input.elementId] ?? []) {
    const cls = classById.get(clsId);
    if (cls) applyProps(cls.props);
  }

  applyProps(input.styleSheet.overrides[input.elementId]);

  const props: Record<string, StyleScalar> = {};
  for (const [k, v] of Object.entries(merged)) {
    props[k] = resolveStyleValue(k, v, input.theme, input.overridePolicy);
  }

  const modifiers: string[] = [];
  if (input.stateBits & StateBit.Hover) modifiers.push('hover');
  if (input.stateBits & StateBit.Selected) modifiers.push('selected');
  if (input.stateBits & StateBit.Highlighted) modifiers.push('highlighted');
  if (input.stateBits & StateBit.Dimmed) modifiers.push('dimmed');

  return { props, modifiers };
}
