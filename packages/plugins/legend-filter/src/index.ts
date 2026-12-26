import {
  computeEffectiveHiddenSets,
  type Attrs,
  type ElementId,
  type NodeRecord,
  type TopoDocument,
  type TopoEngineInstance,
  type TopoPluginDefinition,
} from '@kaiyangjs/core';

export interface DynamicLegendItem {
  readonly key: string;
  readonly group: 'node-encoding' | 'edge-type';
  readonly attrPath: string;
  readonly value: string;
  readonly label: string;
  readonly tokenOrColor: string;
  readonly count: number;
}

function readAttrValue(attrs: Attrs, rawPath: string): unknown {
  const clean = rawPath.startsWith('attrs.') ? rawPath.slice(6) : rawPath;
  const segs = clean.split('.');
  let cur: unknown = attrs;
  for (const s of segs) {
    if (cur === null || typeof cur !== 'object' || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[s];
  }
  return cur;
}

function readAttrString(attrs: Attrs, rawPath: string): string | null {
  const cur = readAttrValue(attrs, rawPath);
  if (typeof cur === 'string' || typeof cur === 'number' || typeof cur === 'boolean') {
    return String(cur);
  }
  return null;
}

/**
 * 阶段 4 §1.1.1 / V-08：静态扫描正则 AST，拒绝超长与嵌套量词（如 (a+)+, ([a-z]*)*）以防止灾难性回溯
 */
export function assertSafeRegex(pattern: string, flags = ''): RegExp {
  if (pattern.length > 256) {
    throw new Error('E_SEMANTIC: regex exceeds 256 chars');
  }
  const groupStack: Array<{ hasInnerQuantifier: boolean; branches: string[]; curStart: number; hasAlt: boolean }> = [];
  let inCharClass = false;
  let charClassStart = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') {
      i++;
      charClassStart = false;
      continue;
    }
    if (inCharClass) {
      if (ch === ']' && !charClassStart) {
        inCharClass = false;
      }
      charClassStart = false;
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
      charClassStart = true;
      continue;
    }
    if (ch === '(') {
      groupStack.push({ hasInnerQuantifier: false, branches: [], curStart: i + 1, hasAlt: false });
    } else if (ch === '|' && groupStack.length > 0) {
      const top = groupStack[groupStack.length - 1]!;
      top.hasAlt = true;
      top.branches.push(pattern.slice(top.curStart, i));
      top.curStart = i + 1;
    } else if (ch === ')') {
      const frame = groupStack.pop();
      const next = pattern[i + 1];
      const isQuantified = next === '+' || next === '*' || next === '{';
      if (frame && isQuantified) {
        if (frame.hasInnerQuantifier) {
          throw new Error('E_SEMANTIC: nested quantifier rejected (ReDoS guard)');
        }
        if (frame.hasAlt) {
          frame.branches.push(pattern.slice(frame.curStart, i));
          let ambiguousAlt = false;
          for (let a = 0; a < frame.branches.length && !ambiguousAlt; a++) {
            const ba = frame.branches[a]!;
            if (ba.length === 0) {
              ambiguousAlt = true;
              break;
            }
            for (let b = a + 1; b < frame.branches.length; b++) {
              const bb = frame.branches[b]!;
              if (ba === bb || ba.startsWith(bb) || bb.startsWith(ba)) {
                ambiguousAlt = true;
                break;
              }
            }
          }
          if (ambiguousAlt) {
            throw new Error('E_SEMANTIC: overlapping alternating quantifier rejected (ReDoS guard)');
          }
        }
      }
      if (frame?.hasInnerQuantifier && groupStack.length > 0) {
        groupStack[groupStack.length - 1]!.hasInnerQuantifier = true;
      }
    } else if ((ch === '+' || ch === '*' || ch === '{') && groupStack.length > 0) {
      groupStack[groupStack.length - 1]!.hasInnerQuantifier = true;
    }
  }
  return new RegExp(pattern, flags);
}

export type FilterClauseOp = 'eq' | 'neq' | 'contains' | 'startsWith' | 'gt' | 'lt' | 'in' | 'regex';

export interface FilterClause {
  readonly path: string;
  readonly op: FilterClauseOp;
  readonly value: string | number | boolean | readonly (string | number)[];
  readonly flags?: string;
}

export type CompiledNodePredicate = (node: NodeRecord) => boolean;

/**
 * 阶段 4 §1.1.1：将过滤子句预编译为无反射开销闭包（仅编译非 regex 安全算子；regex 子句通过 FilterWorker 隔离执行）
 */
export function compileNodeFilterClauses(clauses: readonly FilterClause[]): {
  syncPredicate: CompiledNodePredicate;
  regexClauses: readonly FilterClause[];
} {
  const syncPreds: CompiledNodePredicate[] = [];
  const regexClauses: FilterClause[] = [];

  for (const clause of clauses) {
    if (clause.op === 'regex') {
      // 第一道防线：编译期静态初筛（拒绝超长和嵌套量词）
      assertSafeRegex(String(clause.value), clause.flags ?? '');
      regexClauses.push(clause);
      continue;
    }

    const { path, op, value } = clause;
    const readTarget = (n: NodeRecord): unknown => {
      if (path === 'id') return n.id;
      if (path === 'label') return n.label ?? '';
      if (path === 'type') return n.type;
      return readAttrValue(n.attrs, path);
    };

    if (op === 'eq') {
      syncPreds.push((n) => readTarget(n) === value);
    } else if (op === 'neq') {
      syncPreds.push((n) => readTarget(n) !== value);
    } else if (op === 'contains') {
      const needle = String(value).toLowerCase();
      syncPreds.push((n) =>
        String(readTarget(n) ?? '')
          .toLowerCase()
          .includes(needle)
      );
    } else if (op === 'startsWith') {
      const prefix = String(value).toLowerCase();
      syncPreds.push((n) =>
        String(readTarget(n) ?? '')
          .toLowerCase()
          .startsWith(prefix)
      );
    } else if (op === 'gt') {
      const threshold = Number(value);
      syncPreds.push((n) => {
        const num = Number(readTarget(n));
        return Number.isFinite(num) && num > threshold;
      });
    } else if (op === 'lt') {
      const threshold = Number(value);
      syncPreds.push((n) => {
        const num = Number(readTarget(n));
        return Number.isFinite(num) && num < threshold;
      });
    } else if (op === 'in') {
      const set = new Set(Array.isArray(value) ? value : [value]);
      syncPreds.push((n) => set.has(readTarget(n) as string | number));
    }
  }

  return {
    syncPredicate: (node) => {
      for (let i = 0; i < syncPreds.length; i++) {
        if (!syncPreds[i]!(node)) return false;
      }
      return true;
    },
    regexClauses,
  };
}

export interface RegexWorkerTaskInput {
  readonly pattern: string;
  readonly flags: string;
  readonly candidates: ReadonlyArray<{ id: ElementId; text: string }>;
}

export interface RegexWorkerHandle {
  execute(input: RegexWorkerTaskInput): Promise<readonly ElementId[]>;
  terminate(): void;
}

/**
 * 阶段 4 §1.1.1 / V-08：带 50 ms 硬超时与 terminate() 自动重建的 Regex FilterWorker 执行器
 * - 任何 regex 子句若触发灾难性回溯（如 (a|a)*）超过 timeoutMs（默认 50 ms），立即终止 Worker、重建实例并上报 E_SEMANTIC。
 */
export class SafeRegexFilterExecutor {
  private worker: RegexWorkerHandle | null = null;
  private terminateCount = 0;

  constructor(
    private readonly createWorker: () => RegexWorkerHandle,
    private readonly timeoutMs = 50
  ) {}

  get terminatedWorkers(): number {
    return this.terminateCount;
  }

  async evaluateClause(
    doc: TopoDocument,
    clause: FilterClause,
    candidateIds?: ReadonlySet<ElementId>
  ): Promise<{ matchedIds: Set<ElementId>; timedOut: boolean; errorCode?: 'E_SEMANTIC' }> {
    assertSafeRegex(String(clause.value), clause.flags ?? '');

    const candidates: Array<{ id: ElementId; text: string }> = [];
    for (const n of doc.graph.nodes) {
      if (candidateIds && !candidateIds.has(n.id)) continue;
      const raw =
        clause.path === 'id'
          ? n.id
          : clause.path === 'label'
            ? (n.label ?? '')
            : clause.path === 'type'
              ? n.type
              : (readAttrString(n.attrs, clause.path) ?? '');
      candidates.push({ id: n.id, text: raw });
    }

    if (!this.worker) {
      this.worker = this.createWorker();
    }
    const currentWorker = this.worker;

    type TimerHost = {
      setTimeout?: (cb: () => void, ms: number) => unknown;
      clearTimeout?: (id: unknown) => void;
    };
    const host = globalThis as unknown as TimerHost;
    let timer: unknown = null;
    try {
      const matched = await Promise.race<readonly ElementId[] | '__TIMEOUT__'>([
        currentWorker.execute({
          pattern: String(clause.value),
          flags: clause.flags ?? '',
          candidates,
        }),
        new Promise<'__TIMEOUT__'>((resolve) => {
          if (typeof host.setTimeout === 'function') {
            timer = host.setTimeout(() => resolve('__TIMEOUT__'), this.timeoutMs);
          }
        }),
      ]);

      if (matched === '__TIMEOUT__') {
        currentWorker.terminate();
        this.worker = null;
        this.terminateCount += 1;
        return { matchedIds: new Set(), timedOut: true, errorCode: 'E_SEMANTIC' };
      }

      return { matchedIds: new Set(matched), timedOut: false };
    } finally {
      if (timer !== null && typeof host.clearTimeout === 'function') {
        host.clearTimeout(timer);
      }
    }
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}

export interface BuildDynamicLegendOptions {
  /** 自定义标签解析回调（优先于 labels 映射表，适合结合 i18n provider 或领域词典） */
  resolveLabel?: (item: Pick<DynamicLegendItem, 'key' | 'group' | 'attrPath' | 'value'>) => string | undefined;
  /** 静态键/值到显示标签的映射表（优先匹配完整 key，其次匹配 value） */
  labels?: Readonly<Record<string, string>>;
  /** 是否把已隐藏（visible=false 或父分组隐藏）的节点与关联边计入动态图例数量（默认 false） */
  includeHidden?: boolean;
}

function resolveLegendItemLabel(
  item: Pick<DynamicLegendItem, 'key' | 'group' | 'attrPath' | 'value'>,
  options?: BuildDynamicLegendOptions
): string {
  const fromFn = options?.resolveLabel?.(item);
  if (typeof fromFn === 'string' && fromFn.length > 0) return fromFn;
  const fromMap = options?.labels?.[item.key] ?? options?.labels?.[item.value];
  if (typeof fromMap === 'string' && fromMap.length > 0) return fromMap;
  return item.value;
}

/**
 * 阶段 4 §1.1：从文档数据驱动编码规则与边类型自动生成带实时计数的动态图例项
 */
export function buildDynamicLegend(doc: TopoDocument, options?: BuildDynamicLegendOptions): DynamicLegendItem[] {
  const items: DynamicLegendItem[] = [];
  const hiddenNodes = options?.includeHidden ? null : computeEffectiveHiddenSets(doc).hiddenNodes;

  const channelEntries: Array<{
    path: string;
    mapping: Record<string, { token: string } | { literal: string | number | boolean }>;
    counts: Map<string, number>;
  }> = [];
  for (const enc of doc.styles.encodings) {
    if (enc.appliesTo !== 'node') continue;
    for (const ch of Object.values(enc.channels)) {
      if (!ch || ch.kind !== 'categorical') continue;
      channelEntries.push({ path: ch.path, mapping: ch.mapping, counts: new Map<string, number>() });
    }
  }

  if (channelEntries.length > 0) {
    for (const n of doc.graph.nodes) {
      if (hiddenNodes?.has(n.id)) continue;
      for (let i = 0; i < channelEntries.length; i++) {
        const entry = channelEntries[i]!;
        const val = readAttrString(n.attrs, entry.path);
        if (val !== null) entry.counts.set(val, (entry.counts.get(val) ?? 0) + 1);
      }
    }
  }

  for (const entry of channelEntries) {
    for (const [val, styleVal] of Object.entries(entry.mapping)) {
      const tokenOrColor = 'token' in styleVal ? styleVal.token : String(styleVal.literal);
      const key = `node:${entry.path}:${val}`;
      const label = resolveLegendItemLabel({ key, group: 'node-encoding', attrPath: entry.path, value: val }, options);
      items.push({
        key,
        group: 'node-encoding',
        attrPath: entry.path,
        value: val,
        label,
        tokenOrColor,
        count: entry.counts.get(val) ?? 0,
      });
    }
  }

  const edgeTypeCounts = new Map<string, number>();
  for (const e of doc.graph.edges) {
    if (hiddenNodes && (hiddenNodes.has(e.source) || hiddenNodes.has(e.target))) continue;
    edgeTypeCounts.set(e.type, (edgeTypeCounts.get(e.type) ?? 0) + 1);
  }
  for (const [etype, cnt] of Array.from(edgeTypeCounts.entries()).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const key = `edge:type:${etype}`;
    const label = resolveLegendItemLabel({ key, group: 'edge-type', attrPath: 'type', value: etype }, options);
    items.push({
      key,
      group: 'edge-type',
      attrPath: 'type',
      value: etype,
      label,
      tokenOrColor: 'color.edge.default',
      count: cnt,
    });
  }

  return items;
}

export interface TopologyFilterCriteria {
  /** 被关闭的图例项键集合（如 'node:attrs.status:down' 或 'edge:type:logical-link'） */
  disabledLegendKeys?: ReadonlySet<string>;
  /** 关键字过滤 */
  keyword?: string;
  /** 结构化过滤子句（由 compileNodeFilterClauses 编译执行） */
  clauses?: readonly FilterClause[];
  /** N 跳邻域保留（0..3），命中的节点沿无向邻接表多源 BFS 保留 k 跳邻居 */
  keepNeighbors?: number;
  /** 边可见性策略（默认 'hide-if-any-end-hidden'） */
  edgePolicy?: 'hide-if-any-end-hidden' | 'hide-if-both-ends-hidden';
  /** 不匹配元素的呈现策略：置灰 (dim) 或 隐藏 (hide) */
  unmatchedBehavior?: 'dim' | 'hide';
  /** 是否在筛选输入中包含显式 visible=false 或随分组隐藏的节点（默认 false） */
  includeHidden?: boolean;
}

export interface TopologyFilterEvaluation {
  matchedNodes: Set<ElementId>;
  dimmedNodes: Set<ElementId>;
  hiddenNodes: Set<ElementId>;
  matchedEdges: Set<ElementId>;
  dimmedEdges: Set<ElementId>;
  hiddenEdges: Set<ElementId>;
}

/**
 * 阶段 4 §1.1.2：O(|V| + |E|) 图例、编译谓词、keepNeighbors 邻域传播与 edgePolicy 联合过滤求值器
 */
export function evaluateTopologyFilter(doc: TopoDocument, criteria: TopologyFilterCriteria): TopologyFilterEvaluation {
  const disabled = criteria.disabledLegendKeys ?? new Set<string>();
  const kw = (criteria.keyword ?? '').trim().toLowerCase();
  const behavior = criteria.unmatchedBehavior ?? 'dim';
  const keepNeighbors = Math.max(0, Math.min(3, Math.floor(criteria.keepNeighbors ?? 0)));
  const edgePolicy = criteria.edgePolicy ?? 'hide-if-any-end-hidden';
  const compiled = criteria.clauses?.length ? compileNodeFilterClauses(criteria.clauses) : null;

  const knownNodePaths: string[] = [];
  for (const enc of doc.styles.encodings) {
    if (enc.appliesTo !== 'node') continue;
    for (const ch of Object.values(enc.channels)) {
      if (ch && ch.kind === 'categorical' && !knownNodePaths.includes(ch.path)) {
        knownNodePaths.push(ch.path);
      }
    }
  }
  knownNodePaths.sort((a, b) => b.length - a.length);

  const disabledNodeRules: Array<{ path: string; val: string }> = [];
  const disabledEdgeTypes = new Set<string>();
  for (const key of disabled) {
    if (key.startsWith('node:')) {
      const rest = key.slice(5);
      let matched = false;
      for (const kp of knownNodePaths) {
        const prefix = `${kp}:`;
        if (rest.startsWith(prefix)) {
          disabledNodeRules.push({ path: kp, val: rest.slice(prefix.length) });
          matched = true;
          break;
        }
      }
      if (!matched) {
        const sep = rest.indexOf(':');
        if (sep > 0) {
          disabledNodeRules.push({ path: rest.slice(0, sep), val: rest.slice(sep + 1) });
        }
      }
    } else if (key.startsWith('edge:type:')) {
      disabledEdgeTypes.add(key.slice(10));
    }
  }

  const baseMatched = new Set<ElementId>();
  const explicitHiddenNodes = criteria.includeHidden ? null : computeEffectiveHiddenSets(doc).hiddenNodes;
  for (const n of doc.graph.nodes) {
    if (explicitHiddenNodes?.has(n.id)) continue;
    let pass = true;
    for (const rule of disabledNodeRules) {
      if (readAttrString(n.attrs, rule.path) === rule.val) {
        pass = false;
        break;
      }
    }
    if (pass && compiled && !compiled.syncPredicate(n)) {
      pass = false;
    }
    if (pass && kw.length > 0) {
      const matchId = n.id.toLowerCase().includes(kw);
      const matchLabel = (n.label ?? '').toLowerCase().includes(kw);
      const matchAttr = Object.values(n.attrs).some(
        (v) => (typeof v === 'string' || typeof v === 'number') && String(v).toLowerCase().includes(kw)
      );
      if (!matchId && !matchLabel && !matchAttr) pass = false;
    }
    if (pass) baseMatched.add(n.id);
  }

  // N 跳邻域多源 BFS 保留（O(|V| + |E|)）
  const visibleMatched = new Set<ElementId>(baseMatched);
  if (keepNeighbors > 0 && baseMatched.size > 0) {
    const adj = new Map<ElementId, ElementId[]>();
    for (const e of doc.graph.edges) {
      if (explicitHiddenNodes && (explicitHiddenNodes.has(e.source) || explicitHiddenNodes.has(e.target))) continue;
      let lu = adj.get(e.source);
      if (!lu) {
        lu = [];
        adj.set(e.source, lu);
      }
      lu.push(e.target);
      let lv = adj.get(e.target);
      if (!lv) {
        lv = [];
        adj.set(e.target, lv);
      }
      lv.push(e.source);
    }

    let frontier = Array.from(baseMatched);
    for (let hop = 0; hop < keepNeighbors && frontier.length > 0; hop++) {
      const nextFrontier: ElementId[] = [];
      for (const u of frontier) {
        const nbrs = adj.get(u);
        if (!nbrs) continue;
        for (const v of nbrs) {
          if (!visibleMatched.has(v)) {
            visibleMatched.add(v);
            nextFrontier.push(v);
          }
        }
      }
      frontier = nextFrontier;
    }
  }

  const matchedNodes = visibleMatched;
  const dimmedNodes = new Set<ElementId>();
  const hiddenNodes = new Set<ElementId>();

  for (const n of doc.graph.nodes) {
    if (explicitHiddenNodes?.has(n.id)) {
      hiddenNodes.add(n.id);
      continue;
    }
    if (!matchedNodes.has(n.id)) {
      if (behavior === 'hide') hiddenNodes.add(n.id);
      else dimmedNodes.add(n.id);
    }
  }

  const matchedEdges = new Set<ElementId>();
  const dimmedEdges = new Set<ElementId>();
  const hiddenEdges = new Set<ElementId>();

  for (const e of doc.graph.edges) {
    if (explicitHiddenNodes && (explicitHiddenNodes.has(e.source) || explicitHiddenNodes.has(e.target))) {
      hiddenEdges.add(e.id);
      continue;
    }
    const typeBlocked = disabledEdgeTypes.has(e.type);
    const srcMatched = matchedNodes.has(e.source);
    const dstMatched = matchedNodes.has(e.target);
    const endpointsPass =
      edgePolicy === 'hide-if-both-ends-hidden' ? srcMatched || dstMatched : srcMatched && dstMatched;

    if (!endpointsPass && behavior === 'hide') {
      hiddenEdges.add(e.id);
    } else if (typeBlocked && behavior === 'hide') {
      hiddenEdges.add(e.id);
    } else if (!typeBlocked && endpointsPass) {
      matchedEdges.add(e.id);
    } else {
      dimmedEdges.add(e.id);
    }
  }

  return {
    matchedNodes,
    dimmedNodes,
    hiddenNodes,
    matchedEdges,
    dimmedEdges,
    hiddenEdges,
  };
}

export interface LegendFilterPluginApi {
  buildDynamicLegend: typeof buildDynamicLegend;
  evaluateTopologyFilter: typeof evaluateTopologyFilter;
}

/** 标准微内核插件封装：向 PluginHost 注册动态图例与筛选命令 */
export function createLegendFilterPlugin(): TopoPluginDefinition<void, LegendFilterPluginApi> {
  return {
    name: '@kaiyangjs/plugin-legend-filter',
    version: '1.0.0-beta.0',
    setup(ctx) {
      ctx.commands.register<BuildDynamicLegendOptions | undefined, DynamicLegendItem[]>({
        id: 'legend.build',
        label: 'Build Dynamic Legend',
        handler: (opts) => {
          const engine = ctx.getEngine<TopoEngineInstance>();
          return engine ? buildDynamicLegend(engine.getDocument(), opts) : [];
        },
      });
      return { buildDynamicLegend, evaluateTopologyFilter };
    },
  };
}
