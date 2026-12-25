import { VIEW_KEY_NONE } from '../../../spec/topo-protocol';
import type {
  AttrPath,
  AttrPrimitive,
  Attrs,
  AttrValue,
  ElementId,
  FilterExpr,
  TopoDocument,
} from '../../../spec/topo-protocol';

export interface SemanticValidationResult {
  ok: boolean;
  errors: Array<{ rule: string; message: string; ids?: ElementId[] }>;
  warnings: Array<{ rule: string; message: string; ids?: ElementId[] }>;
}

const ATTRS_WARN_BYTES = 8 * 1024;
const ATTRS_REJECT_BYTES = 64 * 1024;
const MAX_GROUP_DEPTH = 8;

function utf8ByteLength(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

/** V-08: 静态扫描正则嵌套量词，作为第一道 ReDoS 拦截器 */
export function assertSafeRegex(pattern: string, flags = ''): RegExp {
  if (pattern.length > 256) {
    throw new Error('E_SEMANTIC: regex pattern exceeds 256 characters');
  }
  const groupHasInnerQuantifier: boolean[] = [];
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '(') {
      groupHasInnerQuantifier.push(false);
    } else if (ch === ')') {
      const innerQuant = groupHasInnerQuantifier.pop() ?? false;
      const next = pattern[i + 1];
      if (innerQuant && (next === '+' || next === '*' || next === '{')) {
        throw new Error('E_SEMANTIC: nested quantifier rejected (ReDoS guard)');
      }
      if (innerQuant && groupHasInnerQuantifier.length > 0) {
        groupHasInnerQuantifier[groupHasInnerQuantifier.length - 1] = true;
      }
    } else if ((ch === '+' || ch === '*' || ch === '{') && groupHasInnerQuantifier.length > 0) {
      groupHasInnerQuantifier[groupHasInnerQuantifier.length - 1] = true;
    }
  }
  return new RegExp(pattern, flags);
}

function readTargetPath(
  target: { id: string; type: string; label?: string; attrs: Record<string, unknown> },
  path: AttrPath
): AttrValue | undefined {
  if (path === 'id') return target.id;
  if (path === 'type') return target.type;
  if (path === 'label') return target.label ?? null;
  const clean = path.startsWith('attrs.') ? path.slice(6) : path;
  let cur: unknown = target.attrs;
  for (const part of clean.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur as AttrValue | undefined;
}

export interface FilterEvalContext {
  readonly kind?: 'node' | 'edge' | 'group';
  readonly zoneKey?: string | null;
  readonly groupId?: ElementId | null;
  readonly groupAncestors?: ReadonlySet<ElementId>;
  readonly filterFns?: FilterPredicateLookup;
}

export type PluginFilterPredicateFn = (
  target: { id: string; type: string; label?: string; attrs: Attrs | Record<string, unknown> },
  args: readonly AttrValue[] | undefined,
  ctx?: FilterEvalContext
) => boolean;

export type FilterPredicateLookup =
  | ReadonlyMap<string, PluginFilterPredicateFn>
  | ((name: string) => PluginFilterPredicateFn | undefined);

function resolveFilterFn(lookup: FilterPredicateLookup | undefined, name: string): PluginFilterPredicateFn | undefined {
  if (!lookup) return undefined;
  return typeof lookup === 'function' ? lookup(name) : lookup.get(name);
}

const compiledInSetCache = new WeakMap<readonly AttrPrimitive[], ReadonlySet<AttrPrimitive>>();

function includesPrimitiveFast(values: readonly AttrPrimitive[], candidate: AttrPrimitive): boolean {
  if (values.length < 16) return values.includes(candidate);
  let set = compiledInSetCache.get(values);
  if (!set) {
    set = new Set(values);
    compiledInSetCache.set(values, set);
  }
  return set.has(candidate);
}

/** 通用过滤表达式求值器（供分区 expression 解析器、编码规则 when 条件、镜头规则及插件筛选共用） */
export function evaluateFilterExpr(
  expr: FilterExpr,
  target: { id: string; type: string; label?: string; attrs: Attrs | Record<string, unknown> },
  ctx?: FilterEvalContext
): boolean {
  switch (expr.op) {
    case 'and':
      return expr.args.every((a) => evaluateFilterExpr(a, target, ctx));
    case 'or':
      return expr.args.some((a) => evaluateFilterExpr(a, target, ctx));
    case 'not':
      return !evaluateFilterExpr(expr.arg, target, ctx);
    case 'eq':
      return readTargetPath(target, expr.path) === expr.value;
    case 'ne':
      return readTargetPath(target, expr.path) !== expr.value;
    case 'in': {
      const v = readTargetPath(target, expr.path);
      return !Array.isArray(v) && typeof v !== 'object' && includesPrimitiveFast(expr.values, v ?? null);
    }
    case 'nin': {
      const v = readTargetPath(target, expr.path);
      return Array.isArray(v) || typeof v === 'object' || !includesPrimitiveFast(expr.values, v ?? null);
    }
    case 'gt': {
      const v = readTargetPath(target, expr.path);
      return typeof v === 'number' && v > expr.value;
    }
    case 'gte': {
      const v = readTargetPath(target, expr.path);
      return typeof v === 'number' && v >= expr.value;
    }
    case 'lt': {
      const v = readTargetPath(target, expr.path);
      return typeof v === 'number' && v < expr.value;
    }
    case 'lte': {
      const v = readTargetPath(target, expr.path);
      return typeof v === 'number' && v <= expr.value;
    }
    case 'range': {
      const v = readTargetPath(target, expr.path);
      if (typeof v !== 'number') return false;
      if (expr.min !== undefined && v < expr.min) return false;
      if (expr.max !== undefined && v > expr.max) return false;
      return true;
    }
    case 'exists':
      return readTargetPath(target, expr.path) !== undefined;
    case 'contains': {
      const v = readTargetPath(target, expr.path);
      if (typeof v !== 'string') return false;
      return expr.caseInsensitive ? v.toLowerCase().includes(expr.value.toLowerCase()) : v.includes(expr.value);
    }
    case 'startsWith': {
      const v = readTargetPath(target, expr.path);
      if (typeof v !== 'string') return false;
      return expr.caseInsensitive ? v.toLowerCase().startsWith(expr.value.toLowerCase()) : v.startsWith(expr.value);
    }
    case 'regex': {
      const v = readTargetPath(target, expr.path);
      if (typeof v !== 'string') return false;
      const re = assertSafeRegex(expr.pattern, expr.flags);
      return re.test(v);
    }
    case 'kind':
      return (ctx?.kind ?? 'node') === expr.value;
    case 'type':
      return expr.values.includes(target.type);
    case 'inZone':
      return ctx?.zoneKey !== undefined && ctx.zoneKey !== null && expr.zoneKeys.includes(ctx.zoneKey);
    case 'inGroup':
      if (expr.deep) {
        return Boolean(ctx?.groupAncestors && expr.groupIds.some((gid) => ctx.groupAncestors!.has(gid)));
      }
      return Boolean(ctx?.groupId !== undefined && ctx.groupId !== null && expr.groupIds.includes(ctx.groupId));
    case 'fn': {
      const fn = resolveFilterFn(ctx?.filterFns, expr.name);
      return fn ? Boolean(fn(target, expr.args, ctx)) : false;
    }
  }
}

function collectFilterRegexErrors(expr: FilterExpr, errors: SemanticValidationResult['errors']): void {
  if (expr.op === 'and' || expr.op === 'or') {
    for (const child of expr.args) collectFilterRegexErrors(child, errors);
  } else if (expr.op === 'not') {
    collectFilterRegexErrors(expr.arg, errors);
  } else if (expr.op === 'regex') {
    try {
      assertSafeRegex(expr.pattern, expr.flags);
    } catch (err) {
      errors.push({
        rule: 'V-08',
        message: err instanceof Error ? err.message : 'Unsafe regex pattern',
      });
    }
  }
}

export function validateDocumentSemantic(doc: TopoDocument): SemanticValidationResult {
  const errors: SemanticValidationResult['errors'] = [];
  const warnings: SemanticValidationResult['warnings'] = [];

  // V-01: 节点、边、分组共享全局唯一 ID 空间
  const seenIds = new Set<ElementId>();
  const nodeIds = new Set<ElementId>();
  const duplicateIds: ElementId[] = [];
  const checkId = (id: ElementId) => {
    if (seenIds.has(id)) duplicateIds.push(id);
    else seenIds.add(id);
  };
  for (const n of doc.graph.nodes) {
    checkId(n.id);
    nodeIds.add(n.id);
  }
  for (const e of doc.graph.edges) checkId(e.id);
  for (const g of doc.groups) checkId(g.id);
  if (duplicateIds.length > 0) {
    errors.push({
      rule: 'V-01',
      message: `Duplicate element IDs across shared namespace: ${duplicateIds.join(', ')}`,
      ids: duplicateIds,
    });
  }

  // V-02: 全量有限数值校验（positions / zoneFrames / groupFrames / bends / viewport）
  for (const [viewKey, view] of Object.entries(doc.views)) {
    for (const [nodeId, pos] of Object.entries(view.positions)) {
      if (!Number.isFinite(pos[0]) || !Number.isFinite(pos[1])) {
        errors.push({ rule: 'V-02', message: `Non-finite position in view ${viewKey} for ${nodeId}`, ids: [nodeId] });
      }
    }
    for (const [zk, zf] of Object.entries(view.zoneFrames ?? {})) {
      const f = zf.frame;
      if (!Number.isFinite(f.x) || !Number.isFinite(f.y) || !Number.isFinite(f.width) || !Number.isFinite(f.height)) {
        errors.push({ rule: 'V-02', message: `Non-finite zoneFrame in view ${viewKey} for ${zk}` });
      }
    }
    for (const [gid, gf] of Object.entries(view.groupFrames ?? {})) {
      if (gf.offset && (!Number.isFinite(gf.offset.x) || !Number.isFinite(gf.offset.y))) {
        errors.push({ rule: 'V-02', message: `Non-finite groupFrame offset in view ${viewKey}`, ids: [gid] });
      }
    }
    for (const [eid, rt] of Object.entries(view.edgeRoutes ?? {})) {
      for (const b of rt.bends ?? []) {
        if (!Number.isFinite(b.t) || !Number.isFinite(b.n)) {
          errors.push({ rule: 'V-02', message: `Non-finite bend in view ${viewKey}`, ids: [eid] });
        }
      }
    }
    if (
      view.viewport &&
      (!Number.isFinite(view.viewport.x) || !Number.isFinite(view.viewport.y) || !Number.isFinite(view.viewport.zoom))
    ) {
      errors.push({ rule: 'V-02', message: `Non-finite viewport in view ${viewKey}` });
    }
  }

  // V-03: 悬空边检测（支持节点与分组互连：节点↔节点、分组↔分组、分组↔节点）
  const endpointIds = new Set<ElementId>(nodeIds);
  for (const g of doc.groups) endpointIds.add(g.id);
  for (const e of doc.graph.edges) {
    if (!endpointIds.has(e.source) || !endpointIds.has(e.target)) {
      errors.push({
        rule: 'V-03',
        message: `Dangling edge ${e.id} references missing endpoint (${e.source} -> ${e.target})`,
        ids: [e.id],
      });
    }
  }

  // V-04: 分组森林无环与深度上限检测
  const groupById = new Map(doc.groups.map((g) => [g.id, g]));
  for (const g of doc.groups) {
    const seen = new Set<ElementId>([g.id]);
    let cur = g.parentId;
    let depth = 1;
    let hasCycle = false;
    while (cur !== null) {
      if (seen.has(cur)) {
        hasCycle = true;
        break;
      }
      seen.add(cur);
      depth++;
      cur = groupById.get(cur)?.parentId ?? null;
    }
    if (hasCycle) {
      errors.push({ rule: 'V-04', message: `Group ${g.id} participates in a parentId cycle`, ids: [g.id] });
    } else if (depth > MAX_GROUP_DEPTH) {
      errors.push({ rule: 'V-04', message: `Group ${g.id} depth (${depth}) exceeds ${MAX_GROUP_DEPTH}`, ids: [g.id] });
    }
  }

  // V-05: 滞回区间 collapsePx < expandPx
  for (const g of doc.groups) {
    if (g.expandPolicy.collapsePx >= g.expandPolicy.expandPx) {
      errors.push({
        rule: 'V-05',
        message: `Group ${g.id} expandPolicy invalid: collapsePx >= expandPx`,
        ids: [g.id],
      });
    }
  }

  // V-06: activeView 与分区维度存在性校验
  if (doc.activeView !== VIEW_KEY_NONE && doc.activeView.startsWith('zone:')) {
    const dimId = doc.activeView.slice(5);
    if (!doc.zoneDimensions.some((d) => d.id === dimId)) {
      errors.push({
        rule: 'V-06',
        message: `activeView "${doc.activeView}" references undefined zoneDimension "${dimId}"`,
      });
    }
  }

  // V-07: 编码规则 threshold 严格递增且长度匹配，同时检查 when 表达式中的 regex (V-08)
  for (const enc of doc.styles.encodings) {
    if (enc.when) collectFilterRegexErrors(enc.when, errors);
    for (const [prop, ch] of Object.entries(enc.channels)) {
      if (ch && ch.kind === 'threshold') {
        if (ch.values.length !== ch.thresholds.length + 1) {
          errors.push({
            rule: 'V-07',
            message: `Encoding ${enc.id}.${prop} values.length must equal thresholds.length + 1`,
          });
        }
        for (let i = 1; i < ch.thresholds.length; i++) {
          if (ch.thresholds[i]! <= ch.thresholds[i - 1]!) {
            errors.push({
              rule: 'V-07',
              message: `Encoding ${enc.id}.${prop} thresholds must be strictly ascending`,
            });
            break;
          }
        }
      }
    }
  }

  // V-08: FilterState 全部子句安全正则检查
  if (doc.filters) {
    for (const clause of doc.filters.clauses) {
      collectFilterRegexErrors(clause.expr, errors);
    }
  }

  // V-09: 分区 attr-range breaks 严格递增 + expression 规则中的 regex 检查
  for (const dim of doc.zoneDimensions) {
    if (dim.resolver.resolver === 'attr-range') {
      const breaks = dim.resolver.params.breaks;
      for (let i = 1; i < breaks.length; i++) {
        if (breaks[i]! <= breaks[i - 1]!) {
          errors.push({
            rule: 'V-09',
            message: `Zone dimension ${dim.id} breaks must be strictly ascending`,
          });
          break;
        }
      }
    } else if (dim.resolver.resolver === 'expression') {
      for (const rule of dim.resolver.params.rules) {
        collectFilterRegexErrors(rule.when, errors);
      }
    }
  }

  // V-12: 单元素 attrs 序列化体积限制（> 8 KB 告警，> 64 KB 拒绝）
  const checkAttrsSize = (id: ElementId, attrs: Record<string, unknown>) => {
    const size = utf8ByteLength(JSON.stringify(attrs));
    if (size > ATTRS_REJECT_BYTES) {
      errors.push({
        rule: 'V-12',
        message: `Element ${id} attrs size (${size} B) exceeds 64 KB hard limit`,
        ids: [id],
      });
    } else if (size > ATTRS_WARN_BYTES) {
      warnings.push({
        rule: 'V-12',
        message: `Element ${id} attrs size (${size} B) exceeds 8 KB warning threshold`,
        ids: [id],
      });
    }
  };
  for (const n of doc.graph.nodes) checkAttrsSize(n.id, n.attrs);
  for (const e of doc.graph.edges) checkAttrsSize(e.id, e.attrs);

  return { ok: errors.length === 0, errors, warnings };
}
