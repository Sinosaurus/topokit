import type {
  BadgeAnchor,
  BadgeDirection,
  BadgeImageFit,
  BadgePlacement,
  BadgeShape,
  BadgeSize,
  Disposable,
  ElementId,
  ResolvedTheme,
  StyleProps,
  StyleScalar,
  StyleValue,
  TopoDocument,
  VisualLensSpec,
} from '../../../spec/topo-protocol';
import { clonePlain } from './transaction';
import { evaluateFilterExpr, type FilterPredicateLookup } from './validation';

export interface ResolvedLensBadge {
  readonly id: string;
  readonly anchor: BadgeAnchor;
  readonly placement?: BadgePlacement;
  readonly direction?: BadgeDirection;
  readonly gap?: number;
  readonly shape?: BadgeShape;
  readonly text?: string;
  readonly image?: string;
  readonly imageFit?: BadgeImageFit;
  readonly imageTint?: string;
  readonly fill: string;
  readonly textColor: string;
  readonly size?: BadgeSize;
}

export interface ResolvedLensEdgeFlow {
  readonly enabled: boolean;
  readonly speed: number;
  readonly color?: string;
}

export interface ComposedLensState {
  readonly activeLensIds: readonly string[];
  readonly highlightedIds: ReadonlySet<ElementId>;
  readonly dimmedIds: ReadonlySet<ElementId>;
  readonly nodeStyles: ReadonlyMap<ElementId, Readonly<Record<string, StyleScalar>>>;
  readonly nodeBadges: ReadonlyMap<ElementId, readonly ResolvedLensBadge[]>;
  readonly edgeStyles: ReadonlyMap<ElementId, Readonly<Record<string, StyleScalar>>>;
  readonly edgeFlows: ReadonlyMap<ElementId, ResolvedLensEdgeFlow>;
}

export const EMPTY_COMPOSED_LENS_STATE: ComposedLensState = /* @__PURE__ */ Object.freeze({
  activeLensIds: /* @__PURE__ */ Object.freeze([] as string[]),
  highlightedIds: /* @__PURE__ */ new Set<ElementId>(),
  dimmedIds: /* @__PURE__ */ new Set<ElementId>(),
  nodeStyles: /* @__PURE__ */ new Map<ElementId, Readonly<Record<string, StyleScalar>>>(),
  nodeBadges: /* @__PURE__ */ new Map<ElementId, readonly ResolvedLensBadge[]>(),
  edgeStyles: /* @__PURE__ */ new Map<ElementId, Readonly<Record<string, StyleScalar>>>(),
  edgeFlows: /* @__PURE__ */ new Map<ElementId, ResolvedLensEdgeFlow>(),
});

/**
 * 快捷构造按 ID 集合高亮的纯 JSON 呈现镜头（免去手写冗长的 nodeRules / edgeRules 样板）
 */
export function createHighlightLens(
  id: string,
  elementIds: Iterable<ElementId>,
  opts?: {
    name?: string;
    priority?: number;
    unmatchedPolicy?: 'keep' | 'dim';
    nodeStyle?: StyleProps;
    edgeStyle?: StyleProps;
    flowAnimation?: { enabled: boolean; speed?: number; color?: StyleValue };
  }
): VisualLensSpec {
  const ids = Array.from(new Set(elementIds));
  return {
    id,
    name: opts?.name,
    priority: opts?.priority ?? 50,
    unmatchedPolicy: opts?.unmatchedPolicy ?? 'dim',
    nodeRules:
      ids.length > 0
        ? [{ when: { op: 'in', path: 'id', values: ids }, state: 'highlight', style: opts?.nodeStyle }]
        : [],
    edgeRules:
      ids.length > 0
        ? [
            {
              when: { op: 'in', path: 'id', values: ids },
              state: 'highlight',
              style: opts?.edgeStyle,
              flowAnimation: opts?.flowAnimation,
            },
          ]
        : [],
  };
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

function compareCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function stableEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!stableEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as Record<string, unknown>);
    const kb = Object.keys(b as Record<string, unknown>);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!stableEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
    }
    return true;
  }
  return false;
}

function resolveLensStyleValue(val: StyleValue, theme: ResolvedTheme): StyleScalar {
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
  return val.literal;
}

function applyResolvedProps(dst: Record<string, StyleScalar>, src: StyleProps | undefined, theme: ResolvedTheme): void {
  if (!src) return;
  for (const [k, v] of Object.entries(src)) {
    if (v !== undefined) {
      dst[k] = resolveLensStyleValue(v, theme);
    }
  }
}

/**
 * 纯 JSON 呈现镜头合成器（零 DOM，支持多专题按 priority 稳定正交叠加）
 */
export function composeVisualLenses(
  doc: TopoDocument,
  lenses: readonly VisualLensSpec[],
  theme: ResolvedTheme,
  opts?: {
    nodeZones?: ReadonlyMap<ElementId, string | null>;
    filterFns?: FilterPredicateLookup;
  }
): ComposedLensState {
  const active = lenses
    .filter((l) => l.enabled !== false)
    .slice()
    .sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : compareCodeUnit(a.id, b.id)));

  if (active.length === 0) {
    return EMPTY_COMPOSED_LENS_STATE;
  }

  const highlightedIds = new Set<ElementId>();
  const dimmedIds = new Set<ElementId>();
  const nodeStyles = new Map<ElementId, Record<string, StyleScalar>>();
  const nodeBadges = new Map<ElementId, ResolvedLensBadge[]>();
  const edgeStyles = new Map<ElementId, Record<string, StyleScalar>>();
  const edgeFlows = new Map<ElementId, ResolvedLensEdgeFlow>();

  // 预计算节点祖先分组集，供 inGroup 过滤算子快速判定（按分组 ID 记忆化，在镜头循环外构建）
  const EMPTY_ANCESTORS: ReadonlySet<ElementId> = new Set();
  const groupParent = new Map<ElementId, ElementId | null>();
  for (const g of doc.groups) groupParent.set(g.id, g.parentId);
  const ancestorsByGroupId = new Map<ElementId, ReadonlySet<ElementId>>();
  for (const g of doc.groups) {
    const set = new Set<ElementId>();
    let cur: ElementId | null = g.id;
    let guard = 0;
    while (cur && guard++ < 16) {
      if (set.has(cur)) break;
      set.add(cur);
      cur = groupParent.get(cur) ?? null;
    }
    ancestorsByGroupId.set(g.id, set);
  }
  const getAncestors = (gid: ElementId | null): ReadonlySet<ElementId> =>
    gid ? (ancestorsByGroupId.get(gid) ?? EMPTY_ANCESTORS) : EMPTY_ANCESTORS;

  for (const lens of active) {
    const matchedInThisLens = new Set<ElementId>();

    for (const node of doc.graph.nodes) {
      const ctx = {
        kind: 'node' as const,
        zoneKey: opts?.nodeZones?.get(node.id) ?? null,
        groupId: node.groupId,
        groupAncestors: getAncestors(node.groupId),
        filterFns: opts?.filterFns,
      };
      for (const rule of lens.nodeRules ?? []) {
        if (!evaluateFilterExpr(rule.when, node, ctx)) continue;
        if (rule.state !== 'dim') matchedInThisLens.add(node.id);
        if (rule.state === 'highlight') {
          highlightedIds.add(node.id);
          dimmedIds.delete(node.id);
        } else if (rule.state === 'dim') {
          if (!highlightedIds.has(node.id)) dimmedIds.add(node.id);
        } else if (rule.state === 'normal') {
          highlightedIds.delete(node.id);
          dimmedIds.delete(node.id);
        }

        if (rule.style) {
          let dst = nodeStyles.get(node.id);
          if (!dst) {
            dst = {};
            nodeStyles.set(node.id, dst);
          }
          applyResolvedProps(dst, rule.style, theme);
        }

        if (rule.badges && rule.badges.length > 0) {
          let list = nodeBadges.get(node.id);
          if (!list) {
            list = [];
            nodeBadges.set(node.id, list);
          }
          for (const b of rule.badges) {
            const fill = String(resolveLensStyleValue(b.fill, theme));
            const textColor = b.textColor ? String(resolveLensStyleValue(b.textColor, theme)) : '#FFFFFF';
            const existingIdx = list.findIndex((item) => item.id === b.id);
            const resolvedBadge: ResolvedLensBadge = {
              id: b.id,
              anchor: b.anchor,
              placement: b.placement,
              direction: b.direction,
              gap: b.gap,
              shape: b.shape,
              text: b.text,
              image: b.image,
              imageFit: b.imageFit,
              imageTint: b.imageTint,
              fill,
              textColor,
              size: b.size,
            };
            if (existingIdx >= 0) list[existingIdx] = resolvedBadge;
            else list.push(resolvedBadge);
          }
        }
      }
    }

    for (const edge of doc.graph.edges) {
      const ctx = { kind: 'edge' as const, filterFns: opts?.filterFns };
      for (const rule of lens.edgeRules ?? []) {
        if (!evaluateFilterExpr(rule.when, edge, ctx)) continue;
        if (rule.state !== 'dim') matchedInThisLens.add(edge.id);
        if (rule.state === 'highlight') {
          highlightedIds.add(edge.id);
          dimmedIds.delete(edge.id);
        } else if (rule.state === 'dim') {
          if (!highlightedIds.has(edge.id)) dimmedIds.add(edge.id);
        } else if (rule.state === 'normal') {
          highlightedIds.delete(edge.id);
          dimmedIds.delete(edge.id);
        }

        if (rule.style) {
          let dst = edgeStyles.get(edge.id);
          if (!dst) {
            dst = {};
            edgeStyles.set(edge.id, dst);
          }
          applyResolvedProps(dst, rule.style, theme);
        }

        if (rule.flowAnimation) {
          edgeFlows.set(edge.id, {
            enabled: rule.flowAnimation.enabled,
            speed: rule.flowAnimation.speed ?? 1,
            color: rule.flowAnimation.color
              ? String(resolveLensStyleValue(rule.flowAnimation.color, theme))
              : undefined,
          });
        }
      }
    }

    if (lens.unmatchedPolicy === 'dim') {
      for (const node of doc.graph.nodes) {
        if (!matchedInThisLens.has(node.id) && !highlightedIds.has(node.id)) {
          dimmedIds.add(node.id);
        }
      }
      for (const edge of doc.graph.edges) {
        if (!matchedInThisLens.has(edge.id) && !highlightedIds.has(edge.id)) {
          dimmedIds.add(edge.id);
        }
      }
    }
  }

  return {
    activeLensIds: active.map((l) => l.id),
    highlightedIds,
    dimmedIds,
    nodeStyles,
    nodeBadges,
    edgeStyles,
    edgeFlows,
  };
}

/**
 * 运行时瞬态镜头管理器（默认不产生 AtomicOp、不污染 Undo 历史栈与 Yjs 协同）
 */
export class RuntimeLensManager {
  private lenses = new Map<string, VisualLensSpec>();
  private activeCache: VisualLensSpec[] | null = null;
  private hasFlowCache: boolean | null = null;
  private rev = 0;
  private readonly onChanged?: (activeIds: string[]) => void;

  constructor(onChanged?: (activeIds: string[]) => void) {
    this.onChanged = onChanged;
  }

  get version(): number {
    return this.rev;
  }

  private markMutated(): void {
    this.rev += 1;
    this.activeCache = null;
    this.hasFlowCache = null;
    this.onChanged?.(this.peekActive().map((l) => l.id));
  }

  /** 内部零拷贝只读激活镜头视图（仅供引擎热路径与渲染循环读取，严禁外部修改） */
  peekActive(): readonly VisualLensSpec[] {
    if (!this.activeCache) {
      this.activeCache = Array.from(this.lenses.values())
        .filter((l) => l.enabled !== false)
        .sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : compareCodeUnit(a.id, b.id)));
    }
    return this.activeCache;
  }

  /** O(1) 缓存读取当前是否有激活镜头声明了连线流向动画 */
  hasFlowAnimation(): boolean {
    if (this.hasFlowCache === null) {
      this.hasFlowCache = this.peekActive().some((l) => Boolean(l.edgeRules?.some((r) => r.flowAnimation?.enabled)));
    }
    return this.hasFlowCache;
  }

  set(spec: VisualLensSpec): Disposable {
    this.lenses.set(spec.id, clonePlain(spec));
    this.markMutated();
    return {
      dispose: () => {
        this.remove(spec.id);
      },
    };
  }

  remove(id: string): boolean {
    const deleted = this.lenses.delete(id);
    if (deleted) this.markMutated();
    return deleted;
  }

  setEnabled(id: string, enabled: boolean): boolean {
    const cur = this.lenses.get(id);
    if (!cur) return false;
    if ((cur.enabled ?? true) === enabled) return true;
    this.lenses.set(id, { ...cur, enabled });
    this.markMutated();
    return true;
  }

  /** 批量增量同步（仅触发一次变更通知，且不影响未在 removeIds 中的外部插件镜头） */
  syncBatch(upserts: readonly VisualLensSpec[], removeIds?: Iterable<string>): void {
    let changed = false;
    if (removeIds) {
      for (const id of removeIds) {
        if (this.lenses.delete(id)) changed = true;
      }
    }
    for (const s of upserts) {
      const prev = this.lenses.get(s.id);
      const next = clonePlain(s);
      if (!prev || !stableEqual(prev, next)) {
        this.lenses.set(s.id, next);
        changed = true;
      }
    }
    if (changed) this.markMutated();
  }

  get(id: string): VisualLensSpec | undefined {
    const hit = this.lenses.get(id);
    return hit ? clonePlain(hit) : undefined;
  }

  list(): VisualLensSpec[] {
    return Array.from(this.lenses.values())
      .map((l) => clonePlain(l))
      .sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : compareCodeUnit(a.id, b.id)));
  }

  getActive(): VisualLensSpec[] {
    return this.peekActive().map((l) => clonePlain(l));
  }

  replaceAll(specs: readonly VisualLensSpec[]): void {
    if (this.lenses.size === 0 && specs.length === 0) return;
    this.lenses.clear();
    for (const s of specs) {
      this.lenses.set(s.id, clonePlain(s));
    }
    this.markMutated();
  }

  clear(): void {
    if (this.lenses.size === 0) return;
    this.lenses.clear();
    this.markMutated();
  }
}
