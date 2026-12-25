import type {
  AtomicOp,
  ChangeOrigin,
  ChangeSet,
  CommandMap,
  Disposable,
  EdgeTemplateDefinition,
  ElementId,
  EncodingRule,
  EngineStateReadonly,
  ExecuteOptions,
  GroupControl,
  GroupPhase,
  HistoryOptions,
  LegendSpec,
  NodeTemplateDefinition,
  ResolvedTheme,
  ThemeDefinition,
  TopoDocument,
  TopoEventMap,
  ViewKey,
  ViewportState,
  VisualLensSpec,
  ZoneDimensionDefinition,
  ZoneProjection,
} from '../../../spec/topo-protocol';
import { EventBus } from './event-bus';
import { normalizeGroupForest, projectVisibleGraph, stepGroupZoomState, type VisibleProjection } from './group';
import { HistoryStack } from './history';
import { composeVisualLenses, EMPTY_COMPOSED_LENS_STATE, RuntimeLensManager, type ComposedLensState } from './lens';
import { LiveMetricsChannel } from './live-metrics';
import { CommandVetoError, PluginHost, type PluginIconDefinition, type PluginRegistration } from './plugin-host';
import { resolveTheme } from './theme';
import { clonePlain, createTransactionEngine, type TransactionEngine, type TransactionRunContext } from './transaction';
import { validateDocumentSemantic } from './validation';
import { computeZoneProjection } from './zone';
import { BUILTIN_DARK_THEME, BUILTIN_LIGHT_THEME, createEmptyDocument } from './engine-defaults';
import { executeEngineCommand } from './engine-commands';

export interface DomainPackDefinition {
  readonly name: string;
  readonly version: string;
  /** 声明式矢量图标列表（无需执行插件 setup 即可被引擎与零 DOM SVG 导出器同构读取） */
  readonly icons?: readonly PluginIconDefinition[];
  readonly nodeTemplates?: readonly NodeTemplateDefinition[];
  readonly edgeTemplates?: readonly EdgeTemplateDefinition[];
  readonly encodings?: readonly EncodingRule[];
  readonly zoneDimensions?: readonly ZoneDimensionDefinition[];
  readonly legend?: LegendSpec;
  readonly themes?: readonly ThemeDefinition[];
  readonly plugins?: readonly PluginRegistration[];
}

export interface CreateEngineOptions {
  id?: string;
  theme?: string | ThemeDefinition;
  readonly?: boolean;
  history?: Partial<HistoryOptions>;
  plugins?: readonly PluginRegistration[];
  domainPacks?: readonly DomainPackDefinition[];
  now?: () => number;
}

export interface TopoEngineInstance extends Disposable {
  readonly id: string;
  readonly state: EngineStateReadonly;
  readonly events: EventBus<TopoEventMap>;
  readonly plugins: PluginHost;
  readonly liveMetrics: LiveMetricsChannel;

  readonly selection: {
    getIds(): readonly ElementId[];
    set(ids: readonly ElementId[], origin?: ChangeOrigin): void;
    clear(origin?: ChangeOrigin): void;
  };

  readonly history: {
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly label: string | undefined;
    readonly topUndoSeq: number;
    readonly topRedoSeq: number;
    undo(): ChangeSet | null;
    redo(): ChangeSet | null;
    clear(): void;
  };

  readonly theme: {
    getCurrent(): ResolvedTheme;
    register(def: ThemeDefinition): void;
    apply(themeIdOrDef: string | ThemeDefinition): ResolvedTheme;
  };

  readonly viewport: {
    getState(): ViewportState;
    setState(next: Partial<ViewportState>): void;
  };

  readonly groups: {
    getPhase(groupId: ElementId): { phase: GroupPhase; control: GroupControl };
    getCollapsedIds(): ReadonlySet<ElementId>;
    syncZoomCollapse(zoom: number, groupWorldWidths: ReadonlyMap<ElementId, number>): boolean;
  };

  readonly zones: {
    getActiveDimensionId(): string | null;
    getProjection(): ZoneProjection;
  };

  readonly lenses: {
    set(spec: VisualLensSpec): Disposable;
    remove(id: string): boolean;
    setEnabled(id: string, enabled: boolean): boolean;
    syncBatch(upserts: readonly VisualLensSpec[], removeIds?: Iterable<string>): void;
    get(id: string): VisualLensSpec | undefined;
    list(): readonly VisualLensSpec[];
    getActive(): readonly VisualLensSpec[];
    hasFlowAnimation(): boolean;
    clear(): void;
    compose(): ComposedLensState;
    /** 显式将当前镜头栈序列化写入指定视图的 settings.savedLenses（纯 JSON 持久化） */
    saveToView(viewKey?: ViewKey): void;
    /** 从指定视图的 settings.savedLenses 恢复瞬态镜头栈 */
    restoreFromView(viewKey?: ViewKey): void;
  };

  readonly visibility: {
    setVisible(ids: readonly ElementId[], visible: boolean): void;
    hide(ids: readonly ElementId[]): void;
    show(ids: readonly ElementId[]): void;
    showAll(): void;
    isNodeVisible(id: ElementId): boolean;
    isGroupVisible(id: ElementId): boolean;
    getHiddenIds(): { nodes: ElementId[]; groups: ElementId[] };
  };

  getVisibleProjection(): VisibleProjection;
  setReadonly(readonly: boolean): void;
  isReadonly(): boolean;

  load(doc: TopoDocument): void;
  serialize(): TopoDocument;
  /** 零拷贝只读文档视图，仅供渲染与查询热路径使用，严禁直接修改返回值 */
  getDocument(): TopoDocument;

  execute<K extends keyof CommandMap>(
    type: K,
    payload: CommandMap[K]['payload'],
    opts?: ExecuteOptions & { allowMerge?: boolean }
  ): CommandMap[K]['result'];

  transaction<T>(
    label: string,
    fn: (apply: (op: AtomicOp) => void, ctx: TransactionRunContext) => T,
    opts?: ExecuteOptions & { allowMerge?: boolean }
  ): T;
}

export function createTopoEngine(options?: CreateEngineOptions): TopoEngineInstance {
  const engineId = options?.id ?? 'topo-engine-1';
  const nowFn = options?.now ?? (() => Date.now());
  const events = new EventBus<TopoEventMap>();
  const plugins = new PluginHost();
  const liveMetrics = new LiveMetricsChannel();
  const historyStack = new HistoryStack(options?.history, nowFn);
  const themeRegistry = new Map<string, ThemeDefinition>([
    [BUILTIN_LIGHT_THEME.id, BUILTIN_LIGHT_THEME],
    [BUILTIN_DARK_THEME.id, BUILTIN_DARK_THEME],
    ['ops-dark', BUILTIN_DARK_THEME],
  ]);

  let txEngine: TransactionEngine = createTransactionEngine(createEmptyDocument());
  let readonlyMode = options?.readonly ?? false;
  let selectionIds: ElementId[] = [];
  let viewportState: ViewportState = { x: 0, y: 0, zoom: 1, lodLevel: 3 };
  const groupRuntime = new Map<ElementId, { phase: GroupPhase; control: GroupControl }>();
  const packDimensions: ZoneDimensionDefinition[] = [];
  const packEncodings: EncodingRule[] = [];
  let defaultPackLegend: LegendSpec | undefined;
  let groupCounter = 1;
  const lensManager = new RuntimeLensManager((activeIds) => {
    events.emit('lens:change', { activeIds });
  });

  // 加载 Domain Packs 静态定义（插件延后至 engine 绑定完成后统一激活）
  const pendingPlugins: PluginRegistration[] = [];
  for (const pack of options?.domainPacks ?? []) {
    for (const ic of pack.icons ?? []) plugins.registerIcon(ic);
    for (const nt of pack.nodeTemplates ?? []) plugins.registerNodeTemplate(nt);
    for (const et of pack.edgeTemplates ?? []) plugins.registerEdgeTemplate(et);
    for (const t of pack.themes ?? []) themeRegistry.set(t.id, t);
    for (const d of pack.zoneDimensions ?? []) packDimensions.push(clonePlain(d));
    for (const enc of pack.encodings ?? []) packEncodings.push(clonePlain(enc));
    if (pack.legend) defaultPackLegend = clonePlain(pack.legend);
    if (pack.plugins) pendingPlugins.push(...pack.plugins);
  }
  if (options?.plugins) {
    pendingPlugins.push(...options.plugins);
  }

  const applyPackDefaultsToDoc = (targetDoc: TopoDocument): void => {
    for (const dim of packDimensions) {
      if (!targetDoc.zoneDimensions.some((d) => d.id === dim.id)) {
        targetDoc.zoneDimensions.push(clonePlain(dim));
      }
    }
    for (const enc of packEncodings) {
      if (!targetDoc.styles.encodings.some((e) => e.id === enc.id)) {
        targetDoc.styles.encodings.push(clonePlain(enc));
      }
    }
    if (!targetDoc.legend && defaultPackLegend) {
      targetDoc.legend = clonePlain(defaultPackLegend);
    }
  };
  {
    const initialDoc = createEmptyDocument();
    applyPackDefaultsToDoc(initialDoc);
    txEngine = createTransactionEngine(initialDoc);
  }

  let currentTheme: ResolvedTheme = resolveTheme(
    typeof options?.theme === 'object'
      ? options.theme
      : (themeRegistry.get(options?.theme ?? 'dark') ?? BUILTIN_DARK_THEME),
    themeRegistry
  );

  const isGroupEffectivelyVisible = (id: ElementId): boolean => {
    const grp = txEngine.state.getGroup(id);
    if (!grp || grp.visible === false) return false;
    for (const aid of txEngine.state.ancestorsOf(id)) {
      if (txEngine.state.getGroup(aid)?.visible === false) return false;
    }
    return true;
  };

  const isNodeEffectivelyVisible = (id: ElementId): boolean => {
    const node = txEngine.state.getNode(id);
    if (!node || node.visible === false) return false;
    if (node.groupId) {
      return isGroupEffectivelyVisible(node.groupId);
    }
    return true;
  };

  const isEndpointEffectivelyVisible = (id: ElementId): boolean =>
    txEngine.state.getNode(id) ? isNodeEffectivelyVisible(id) : isGroupEffectivelyVisible(id);

  const pruneInvalidOrHiddenSelection = (origin: ChangeOrigin = 'local'): void => {
    if (selectionIds.length === 0) return;
    const next = selectionIds.filter((id) => {
      if (txEngine.state.getNode(id)) return isNodeEffectivelyVisible(id);
      if (txEngine.state.getGroup(id)) return isGroupEffectivelyVisible(id);
      const edge = txEngine.state.getEdge(id);
      if (edge) {
        return isEndpointEffectivelyVisible(edge.source) && isEndpointEffectivelyVisible(edge.target);
      }
      return false;
    });
    if (next.length !== selectionIds.length) {
      selectionIds = next;
      events.emit('selection:change', { ids: selectionIds, origin });
    }
  };

  const emitHistoryChange = () => {
    events.emit('history:change', {
      canUndo: historyStack.canUndo,
      canRedo: historyStack.canRedo,
      label: historyStack.topLabel,
    });
  };

  const assertWritable = (origin?: ChangeOrigin): void => {
    if (readonlyMode && origin !== 'system' && origin !== 'external') {
      const err = new CommandVetoError('Engine is in readonly mode');
      events.emit('error', { code: 'E_COMMAND_VETOED', message: err.reason, recoverable: true });
      throw err;
    }
  };

  const pruneLiveMetricsForChange = (cs: ChangeSet): void => {
    if (cs.impact.nodes.removed.length > 0 || cs.impact.edges.removed.length > 0) {
      liveMetrics.pruneRemoved(cs.impact.nodes.removed, cs.impact.edges.removed);
    }
  };

  const runCommittedTx = <T>(
    label: string,
    fn: (apply: (op: AtomicOp) => void, ctx: TransactionRunContext) => T,
    opts?: ExecuteOptions & { allowMerge?: boolean }
  ): { result: T; changeSet: ChangeSet } => {
    const origin = opts?.origin ?? 'local';
    assertWritable(origin);
    const { result, changeSet } = txEngine.transaction(label, (apply, ctx) => {
      const localOps: AtomicOp[] = [];
      const trackedApply = (op: AtomicOp) => {
        localOps.push(op);
        apply(op);
      };
      const trackedCtx: TransactionRunContext = {
        apply: trackedApply,
        savepoint: ctx.savepoint,
        rollbackTo: (sp) => {
          localOps.length = Math.max(0, Math.min(localOps.length, sp));
          ctx.rollbackTo(sp);
        },
      };
      const out = fn(trackedApply, trackedCtx);
      // 仅针对本地源事务运行插件校验与同事务联动钩子（严禁拦截远端协同与历史回放）
      if (origin === 'local' && !opts?.preview) {
        plugins.runLocalTxHooks((hookId) => ({
          label,
          state: txEngine.state,
          appliedOps: localOps,
          apply: trackedApply,
          veto: (reason: string) => {
            const vetoErr = new CommandVetoError(reason, hookId);
            events.emit('error', {
              code: 'E_COMMAND_VETOED',
              message: reason,
              recoverable: true,
              cause: vetoErr,
            });
            throw vetoErr;
          },
        }));
      }
      return out;
    });
    const taggedCs: ChangeSet = { ...changeSet, origin };

    if (!opts?.preview && opts?.recordHistory !== false && origin !== 'remote') {
      historyStack.push(taggedCs, Boolean(opts?.allowMerge));
      emitHistoryChange();
    }
    if (!opts?.preview) {
      pruneLiveMetricsForChange(taggedCs);
      if (
        taggedCs.impact.structureChanged ||
        taggedCs.impact.nodes.removed.length > 0 ||
        taggedCs.impact.edges.removed.length > 0 ||
        taggedCs.impact.groups.removed.length > 0
      ) {
        pruneInvalidOrHiddenSelection(origin);
      }
      events.emit('change', taggedCs);
    }
    return { result, changeSet: taggedCs };
  };

  const getCollapsedGroupSet = (): Set<ElementId> => {
    const collapsed = new Set<ElementId>();
    for (const [gid, rt] of groupRuntime) {
      if (rt.phase === 'collapsed' || rt.phase === 'collapsing') collapsed.add(gid);
    }
    return collapsed;
  };

  const getActiveDimension = (): ZoneDimensionDefinition | undefined => {
    const av = txEngine.state.activeView;
    if (!av.startsWith('zone:')) return undefined;
    const dimId = av.slice(5);
    const docSnap = txEngine.readonlyDoc();
    return docSnap.zoneDimensions.find((d) => d.id === dimId) ?? packDimensions.find((d) => d.id === dimId);
  };

  let cachedZoneProjKey = '';
  let cachedZoneProj: ZoneProjection | null = null;
  let cachedLensKey = '';
  let cachedLensComposed: ComposedLensState = EMPTY_COMPOSED_LENS_STATE;

  const computeCurrentZoneProjection = (): ZoneProjection => {
    const rev = txEngine.state.revision;
    const av = txEngine.state.activeView;
    const key = `${rev}|${av}`;
    if (cachedZoneProj && cachedZoneProjKey === key) {
      return cachedZoneProj;
    }
    const dim = getActiveDimension();
    if (!dim) {
      cachedZoneProj = {
        dimensionId: null,
        zones: new Map(),
        nodeZone: new Map(),
        hiddenNodes: new Set(),
        revision: rev,
      };
    } else {
      cachedZoneProj = computeZoneProjection(txEngine.readonlyDoc(), dim, {
        zoneResolvers: (name) => plugins.getZoneResolver(name),
        filterFns: (name) => plugins.getFilterFn(name),
      });
    }
    cachedZoneProjKey = key;
    return cachedZoneProj;
  };

  const commandCtx = {
    getTxEngine: () => txEngine,
    nowFn,
    nextGroupCounter: () => groupCounter++,
    events,
    groupRuntime,
    packDimensions,
    themeRegistry,
    getCurrentTheme: () => currentTheme,
    setCurrentTheme: (next: ResolvedTheme) => {
      currentTheme = next;
    },
    getActiveDimension,
    runCommittedTx,
  };

  const execute = <K extends keyof CommandMap>(
    type: K,
    payload: CommandMap[K]['payload'],
    opts?: ExecuteOptions & { allowMerge?: boolean }
  ): CommandMap[K]['result'] => executeEngineCommand(commandCtx, type, payload, opts);

  const engine: TopoEngineInstance = {
    id: engineId,
    get state() {
      return txEngine.state;
    },
    events,
    plugins,
    liveMetrics,

    selection: {
      getIds: () => selectionIds,
      set(ids, origin = 'local') {
        const dedup = Array.from(new Set(ids));
        if (dedup.length === selectionIds.length && dedup.every((v, idx) => v === selectionIds[idx])) {
          return;
        }
        selectionIds = dedup;
        events.emit('selection:change', { ids: selectionIds, origin });
      },
      clear(origin = 'local') {
        if (selectionIds.length === 0) return;
        selectionIds = [];
        events.emit('selection:change', { ids: [], origin });
      },
    },

    history: {
      get canUndo() {
        return historyStack.canUndo;
      },
      get canRedo() {
        return historyStack.canRedo;
      },
      get label() {
        return historyStack.topLabel;
      },
      get topUndoSeq() {
        return historyStack.topUndoSeq;
      },
      get topRedoSeq() {
        return historyStack.topRedoSeq;
      },
      undo() {
        assertWritable('history');
        const entry = historyStack.popUndo();
        if (!entry) return null;
        let lastInverse: ChangeSet | null = null;
        for (let i = entry.changeSets.length - 1; i >= 0; i--) {
          lastInverse = txEngine.invert(entry.changeSets[i]!);
          pruneLiveMetricsForChange(lastInverse);
          pruneInvalidOrHiddenSelection('history');
          events.emit('change', lastInverse);
        }
        emitHistoryChange();
        return lastInverse;
      },
      redo() {
        assertWritable('history');
        const entry = historyStack.popRedo();
        if (!entry) return null;
        let lastForward: ChangeSet | null = null;
        for (const cs of entry.changeSets) {
          const { changeSet } = txEngine.transaction(`redo:${cs.label}`, (apply) => {
            for (const { op } of cs.ops) apply(op);
          });
          lastForward = { ...changeSet, origin: 'history' };
          pruneLiveMetricsForChange(lastForward);
          pruneInvalidOrHiddenSelection('history');
          events.emit('change', lastForward);
        }
        emitHistoryChange();
        return lastForward;
      },
      clear() {
        historyStack.clear();
        emitHistoryChange();
      },
    },

    theme: {
      getCurrent: () => currentTheme,
      register(def) {
        resolveTheme(def, themeRegistry); // 立即校验 V-11
        themeRegistry.set(def.id, def);
      },
      apply(themeIdOrDef) {
        if (typeof themeIdOrDef === 'object') {
          currentTheme = resolveTheme(themeIdOrDef, themeRegistry);
          themeRegistry.set(themeIdOrDef.id, themeIdOrDef);
        } else {
          const def = themeRegistry.get(themeIdOrDef);
          if (!def) throw new Error(`E_THEME_INVALID: Unknown theme "${themeIdOrDef}"`);
          currentTheme = resolveTheme(def, themeRegistry);
        }
        events.emit('theme:change', { themeId: currentTheme.id, version: currentTheme.version });
        return currentTheme;
      },
    },

    viewport: {
      getState: () => viewportState,
      setState(next) {
        viewportState = { ...viewportState, ...next };
        events.emit('viewport:change', viewportState);
      },
    },

    groups: {
      getPhase(groupId) {
        return groupRuntime.get(groupId) ?? { phase: 'expanded', control: 'auto' };
      },
      getCollapsedIds: () => getCollapsedGroupSet(),
      syncZoomCollapse(zoom, groupWorldWidths) {
        const doc = txEngine.readonlyDoc();
        if (doc.groups.length === 0) return false;
        const depthMap = new Map<ElementId, number>();
        const visiting = new Set<ElementId>();
        const getDepth = (gid: ElementId): number => {
          const cached = depthMap.get(gid);
          if (cached !== undefined) return cached;
          if (visiting.has(gid)) return 0;
          visiting.add(gid);
          const g = txEngine.state.getGroup(gid);
          const d = g?.parentId ? getDepth(g.parentId) + 1 : 0;
          visiting.delete(gid);
          depthMap.set(gid, d);
          return d;
        };
        const ordered = [...doc.groups].sort((a, b) => getDepth(a.id) - getDepth(b.id));
        let changed = false;
        for (const g of ordered) {
          let ancestorCollapsed = false;
          let pid = g.parentId;
          const seen = new Set<ElementId>([g.id]);
          while (pid && !seen.has(pid)) {
            seen.add(pid);
            const prt = groupRuntime.get(pid);
            if (prt && (prt.phase === 'collapsed' || prt.phase === 'collapsing')) {
              ancestorCollapsed = true;
              break;
            }
            pid = txEngine.state.getGroup(pid)?.parentId ?? null;
          }
          const worldWidth = groupWorldWidths.get(g.id) ?? 0;
          if (worldWidth <= 0 && !ancestorCollapsed) continue;
          const cur = groupRuntime.get(g.id) ?? { phase: 'expanded' as GroupPhase, control: 'auto' as GroupControl };
          const next = stepGroupZoomState({
            group: g,
            worldWidth,
            zoom,
            phase: cur.phase,
            control: cur.control,
            ancestorCollapsed,
          });
          if (next.phase !== cur.phase || next.control !== cur.control) {
            groupRuntime.set(g.id, next);
            changed = true;
            events.emit('group:phase', { groupId: g.id, phase: next.phase, control: next.control });
          }
        }
        return changed;
      },
    },

    zones: {
      getActiveDimensionId: () => getActiveDimension()?.id ?? null,
      getProjection: () => computeCurrentZoneProjection(),
    },

    lenses: {
      set: (spec) => lensManager.set(spec),
      remove: (id) => lensManager.remove(id),
      setEnabled: (id, enabled) => lensManager.setEnabled(id, enabled),
      syncBatch: (upserts, removeIds) => lensManager.syncBatch(upserts, removeIds),
      get: (id) => lensManager.get(id),
      list: () => lensManager.list(),
      getActive: () => lensManager.getActive(),
      hasFlowAnimation: () => lensManager.hasFlowAnimation(),
      clear: () => lensManager.clear(),
      compose: () => {
        const activeSpecs = lensManager.peekActive();
        if (activeSpecs.length === 0) {
          return EMPTY_COMPOSED_LENS_STATE;
        }
        const docSnap = txEngine.readonlyDoc();
        const key = `${txEngine.state.revision}|${docSnap.activeView}|${lensManager.version}|${currentTheme.version}`;
        if (cachedLensKey === key) {
          return cachedLensComposed;
        }
        const zoneProj = computeCurrentZoneProjection();
        cachedLensComposed = composeVisualLenses(docSnap, activeSpecs, currentTheme, {
          nodeZones: zoneProj.nodeZone,
          filterFns: (name) => plugins.getFilterFn(name),
        });
        cachedLensKey = key;
        return cachedLensComposed;
      },
      saveToView(viewKey) {
        const docSnap = txEngine.readonlyDoc();
        const vk = viewKey ?? docSnap.activeView;
        const targetView = docSnap.views[vk];
        if (!targetView) return;
        const nextSettings = {
          ...clonePlain(targetView.settings),
          savedLenses: lensManager.list(),
        };
        runCommittedTx('lens.saveToView', (apply) => {
          apply({ op: 'view.settings.set', view: vk, value: nextSettings });
        });
      },
      restoreFromView(viewKey) {
        const docSnap = txEngine.readonlyDoc();
        const vk = viewKey ?? docSnap.activeView;
        const saved = docSnap.views[vk]?.settings.savedLenses;
        lensManager.replaceAll(saved ?? []);
      },
    },

    visibility: {
      setVisible(ids, visible) {
        execute('element.setVisible', { ids: [...ids], visible });
      },
      hide(ids) {
        execute('element.setVisible', { ids: [...ids], visible: false });
      },
      show(ids) {
        execute('element.setVisible', { ids: [...ids], visible: true });
      },
      showAll() {
        const docSnap = txEngine.readonlyDoc();
        const ids: ElementId[] = [];
        for (const n of docSnap.graph.nodes) {
          if (n.visible === false) ids.push(n.id);
        }
        for (const g of docSnap.groups) {
          if (g.visible === false) ids.push(g.id);
        }
        if (ids.length > 0) {
          execute('element.setVisible', { ids, visible: true }, { txLabel: 'element.showAll' });
        }
      },
      isGroupVisible(id) {
        return isGroupEffectivelyVisible(id);
      },
      isNodeVisible(id) {
        return isNodeEffectivelyVisible(id);
      },
      getHiddenIds() {
        const docSnap = txEngine.readonlyDoc();
        const nodes: ElementId[] = [];
        const groups: ElementId[] = [];
        for (const n of docSnap.graph.nodes) {
          if (n.visible === false) nodes.push(n.id);
        }
        for (const g of docSnap.groups) {
          if (g.visible === false) groups.push(g.id);
        }
        return { nodes, groups };
      },
    },

    getVisibleProjection() {
      return projectVisibleGraph(txEngine.readonlyDoc(), getCollapsedGroupSet(), {
        zoneResolvers: (name) => plugins.getZoneResolver(name),
        filterFns: (name) => plugins.getFilterFn(name),
      });
    },

    setReadonly(ro) {
      readonlyMode = ro;
    },
    isReadonly: () => readonlyMode,

    load(incomingDoc) {
      const copy = clonePlain(incomingDoc);
      applyPackDefaultsToDoc(copy);

      const normGroups = normalizeGroupForest(copy.groups);
      copy.groups = normGroups.groups;

      const validation = validateDocumentSemantic(copy);
      if (!validation.ok) {
        const msg = validation.errors.map((e) => `[${e.rule}] ${e.message}`).join('; ');
        throw new Error(`E_SEMANTIC: ${msg}`);
      }

      txEngine = createTransactionEngine(copy, { skipClone: true });
      cachedZoneProjKey = '';
      cachedZoneProj = null;
      cachedLensKey = '';
      cachedLensComposed = EMPTY_COMPOSED_LENS_STATE;
      historyStack.clear();
      liveMetrics.clearAll();
      selectionIds = [];
      groupRuntime.clear();

      const view = copy.views[copy.activeView];
      lensManager.replaceAll(view?.settings.savedLenses ?? []);
      for (const g of copy.groups) {
        const persisted = view?.groupUi?.[g.id]?.state;
        groupRuntime.set(g.id, {
          phase: persisted ?? 'expanded',
          control: persisted ? (persisted === 'expanded' ? 'manual-expanded' : 'manual-collapsed') : 'auto',
        });
      }

      for (const customTheme of copy.theme.customThemes ?? []) {
        themeRegistry.set(customTheme.id, customTheme);
      }
      const targetThemeDef = themeRegistry.get(copy.theme.themeId);
      if (targetThemeDef) {
        currentTheme = resolveTheme(targetThemeDef, themeRegistry);
      }

      emitHistoryChange();
    },

    serialize() {
      return txEngine.snapshot();
    },

    getDocument() {
      return txEngine.readonlyDoc();
    },

    execute,

    transaction(label, fn, opts) {
      return runCommittedTx(label, fn, opts).result;
    },

    dispose() {
      lensManager.clear();
      plugins.dispose();
      liveMetrics.dispose();
      historyStack.clear();
      events.clear();
    },
  };

  plugins.bindEngine(engine);
  if (pendingPlugins.length > 0) {
    plugins.loadAll(pendingPlugins);
  }
  return engine;
}
