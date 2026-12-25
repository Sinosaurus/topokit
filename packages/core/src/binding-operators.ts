import type { AttrPath, AttrPrimitive, AttrValue, BindingTransform } from '../../../spec/topo-protocol';

export interface BindingEvalTarget {
  readonly id: string;
  readonly type: string;
  readonly label?: string;
  readonly attrs: Readonly<Record<string, unknown>>;
}

export type BindingMapperFn = (
  value: AttrValue | undefined,
  args: readonly AttrValue[] | undefined,
  target: BindingEvalTarget
) => AttrValue | undefined;

export function readBindingTargetPath(target: BindingEvalTarget, path: AttrPath): AttrValue | undefined {
  if (!path) return undefined;
  if (path === 'id') return target.id;
  if (path === 'type') return target.type;
  if (path === 'label') return target.label ?? null;
  const clean = path.startsWith('attrs.') ? path.slice(6) : path;
  let cur: unknown = target.attrs;
  for (const seg of clean.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur as AttrValue | undefined;
}

type TemplateSegment = { readonly literal: string } | { readonly path: string };
const MAX_TEMPLATE_CACHE_SIZE = 256;
const compiledTemplateCache = new Map<string, readonly TemplateSegment[]>();

function compileTemplateSegments(template: string): readonly TemplateSegment[] {
  const hit = compiledTemplateCache.get(template);
  if (hit) return hit;
  const segments: TemplateSegment[] = [];
  const re = /\{([A-Za-z0-9_.-]+)\}/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(template)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ literal: template.slice(lastIdx, match.index) });
    }
    segments.push({ path: match[1]! });
    lastIdx = re.lastIndex;
  }
  if (lastIdx < template.length) {
    segments.push({ literal: template.slice(lastIdx) });
  }
  if (compiledTemplateCache.size >= MAX_TEMPLATE_CACHE_SIZE) {
    compiledTemplateCache.clear();
  }
  compiledTemplateCache.set(template, segments);
  return segments;
}

/**
 * 安全纯文本模板插值（无 eval / Function 构造，带预编译片段缓存）：
 * 支持 `{id}`、`{type}`、`{label}` 及 `{attrs.a.b}` 占位符，缺失字段替换为空字符串。
 */
export function interpolateTemplateString(template: string, target: BindingEvalTarget): string {
  const segments = compileTemplateSegments(template);
  if (segments.length === 0) return '';
  let out = '';
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if ('literal' in seg) {
      out += seg.literal;
    } else {
      const val = readBindingTargetPath(target, seg.path);
      if (val !== undefined && val !== null) {
        out += typeof val === 'object' ? JSON.stringify(val) : String(val);
      }
    }
  }
  return out;
}

function formatScaledUnit(value: number, base: number, units: readonly string[], decimals: number): string {
  const abs = Math.abs(value);
  let idx = 0;
  let scaled = value;
  while (Math.abs(scaled) >= base && idx < units.length - 1) {
    scaled /= base;
    idx += 1;
  }
  if (abs === 0) return `0 ${units[0]!}`;
  const digits = idx === 0 && Number.isInteger(scaled) ? 0 : decimals;
  return `${scaled.toFixed(digits)} ${units[idx]!}`;
}

export function formatNumberDeclarative(raw: number, spec: Extract<BindingTransform, { op: 'number-format' }>): string {
  if (!Number.isFinite(raw)) return '';
  const decimals = Math.max(0, Math.min(6, spec.decimals ?? 1));
  let formatted: string;
  switch (spec.unit) {
    case 'percent': {
      const d = spec.decimals ?? 0;
      formatted = `${raw.toFixed(Math.max(0, Math.min(6, d)))}%`;
      break;
    }
    case 'bps':
      formatted = formatScaledUnit(raw, 1000, ['bps', 'Kbps', 'Mbps', 'Gbps', 'Tbps'], decimals);
      break;
    case 'bytes':
      formatted = formatScaledUnit(raw, 1024, ['B', 'KB', 'MB', 'GB', 'TB'], decimals);
      break;
    case 'ms':
      formatted =
        Math.abs(raw) >= 1000 ? `${(raw / 1000).toFixed(decimals)} s` : `${raw.toFixed(spec.decimals ?? 0)} ms`;
      break;
    case 'count': {
      const abs = Math.abs(raw);
      if (abs >= 1e9) formatted = `${(raw / 1e9).toFixed(decimals)}B`;
      else if (abs >= 1e6) formatted = `${(raw / 1e6).toFixed(decimals)}M`;
      else if (abs >= 1e3) formatted = `${(raw / 1e3).toFixed(decimals)}K`;
      else formatted = Number.isInteger(raw) ? String(raw) : raw.toFixed(decimals);
      break;
    }
    default:
      formatted = spec.decimals !== undefined ? raw.toFixed(decimals) : String(raw);
      break;
  }
  return spec.suffix ? `${formatted}${spec.suffix}` : formatted;
}

function toStrictFiniteNumber(raw: AttrValue | undefined): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * 纯 JSON 内置转换算子求值器（主线程 / Web Worker / Node 导出器三端零依赖一致）：
 * - dict-map：离散枚举字典映射
 * - range-map：升序断点区间映射
 * - number-format：带宽/字节/百分比/时延/计数格式化
 * - template：安全字符串插值
 */
export function applyBindingTransform(
  raw: AttrValue | undefined,
  transform: BindingTransform,
  target: BindingEvalTarget
): AttrPrimitive | undefined {
  switch (transform.op) {
    case 'dict-map': {
      const key = raw === undefined || raw === null ? '' : String(raw);
      if (Object.prototype.hasOwnProperty.call(transform.mapping, key)) {
        return transform.mapping[key];
      }
      return transform.default;
    }
    case 'range-map': {
      const num = toStrictFiniteNumber(raw);
      if (num === null || transform.values.length === 0) return undefined;
      let bucket = transform.breaks.length;
      for (let i = 0; i < transform.breaks.length; i++) {
        if (num < transform.breaks[i]!) {
          bucket = i;
          break;
        }
      }
      const clamped = Math.min(transform.values.length - 1, Math.max(0, bucket));
      return transform.values[clamped];
    }
    case 'number-format': {
      const num = toStrictFiniteNumber(raw);
      if (num === null) return undefined;
      return formatNumberDeclarative(num, transform);
    }
    case 'template':
      return interpolateTemplateString(transform.template, target);
  }
}
