import { TOPO_PROTOCOL_VERSION, VIEW_KEY_NONE } from '../../../spec/topo-protocol';
import type {
  AtomicOp,
  Attrs,
  ChangeOrigin,
  ChangeSet,
  CommandMap,
  CompositeLayoutSpec,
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
  ViewState,
  ZoneDimensionDefinition,
  ZoneProjection,
} from '../../../spec/topo-protocol';
import { EventBus } from './event-bus';
import { normalizeGroupForest, planDropIntoGroup, projectVisibleGraph, type VisibleProjection } from './group';
import { HistoryStack } from './history';
import { PluginHost, type PluginRegistration } from './plugin-host';
import { resolveTheme } from './theme';
import { clonePlain, createTransactionEngine, type TransactionEngine, type TransactionRunContext } from './transaction';
import { validateDocumentSemantic } from './validation';
import { computeZoneProjection } from './zone';

export interface DomainPackDefinition {
  readonly name: string;
  readonly version: string;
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

const BUILTIN_LIGHT_THEME: ThemeDefinition = {
  id: 'light',
  name: 'Light',
  colorScheme: 'light',
  primitives: {
    canvas: '#F1F5F9',
    surface: '#FFFFFF',
    border: '#1677FF',
    warn: '#D97706',
    crit: '#DC2626',
    ok: '#10B981',
    text: '#0F172A',
    sub: '#475569',
    edge: '#64748B',
    zoneBg: '#E2E8F0',
    zoneBorder: '#94A3B8',
  },
  semantic: {
    'color.canvas.bg': { ref: 'canvas' },
    'color.zone.bg': { ref: 'zoneBg', alpha: 0.65 },
    'color.zone.border': { ref: 'zoneBorder' },
    'color.node.surface': { ref: 'surface' },
    'color.node.border': { ref: 'border' },
    'color.text.primary': { ref: 'text' },
    'color.text.secondary': { ref: 'sub' },
    'color.edge.default': { ref: 'edge' },
    'color.level.normal': { ref: 'ok' },
    'color.level.warning': { ref: 'warn' },
    'color.level.critical': { ref: 'crit' },
    'color.level.unknown': { ref: 'sub' },
    'color.state.selected': { ref: 'border' },
    'color.state.hover': { ref: 'border' },
  },
};

const BUILTIN_DARK_THEME: ThemeDefinition = {
  id: 'ops-dark',
  name: 'Ops Dark',
  colorScheme: 'dark',
  primitives: {
    canvas: '#0B101B',
    surface: '#172134',
    border: '#38BDF8',
    warn: '#FACC15',
    crit: '#F87171',
    ok: '#34D399',
    text: '#F1F5F9',
    sub: '#94A3B8',
    edge: '#64748B',
    zoneBg: '#141E30',
    zoneBorder: '#334155',
  },
  semantic: {
    'color.canvas.bg': { ref: 'canvas' },
    'color.zone.bg': { ref: 'zoneBg', alpha: 0.68 },
    'color.zone.border': { ref: 'zoneBorder' },
    'color.node.surface': { ref: 'surface' },
    'color.node.border': { ref: 'border' },
    'color.text.primary': { ref: 'text' },
    'color.text.secondary': { ref: 'sub' },
    'color.edge.default': { ref: 'edge' },
    'color.level.normal': { ref: 'ok' },
    'color.level.warning': { ref: 'warn' },
    'color.level.critical': { ref: 'crit' },
    'color.level.unknown': { ref: 'sub' },
    'color.state.selected': { ref: 'border' },
    'color.state.hover': { ref: 'border' },
  },
};

function createEmptyDocument(): TopoDocument {
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'doc-empty',
    meta: {
      createdAt: '2026-12-08T00:00:00Z',
      updatedAt: '2026-12-08T00:00:00Z',
      revision: 0,
    },
    graph: { attrsPolicy: 'collab', nodes: [], edges: [] },
    zoneDimensions: [],
    activeView: VIEW_KEY_NONE,
    groups: [],
    views: {
      [VIEW_KEY_NONE]: {
        viewKey: VIEW_KEY_NONE,
        positions: {},
        pinned: {},
        layoutSpec: {
          root: { algorithm: 'grid' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 120,
            stability: 0.85,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: 42,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: true,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 8,
        },
      },
    },
    styles: { classes: [], encodings: [], classAssignments: {}, overrides: {} },
    theme: { themeId: 'ops-dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

function deepMergeAttrs(base: Attrs, incoming: Attrs): Attrs {
  const out: Attrs = clonePlain(base);
  for (const [k, v] of Object.entries(incoming)) {
    const existing = out[k];
    if (
      v !== null &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      existing !== null &&
      typeof existing === 'object' &&
      !Array.isArray(existing)
    ) {
      out[k] = deepMergeAttrs(existing as Attrs, v as Attrs);
    } else {
      out[k] = clonePlain(v);
    }
  }
  return out;
}

export interface TopoEngineInstance extends Disposable {
  readonly id: string;
  readonly state: EngineStateReadonly;
  readonly events: EventBus<TopoEventMap>;
  readonly plugins: PluginHost;

  readonly selection: {
    getIds(): readonly ElementId[];
    set(ids: readonly ElementId[], origin?: ChangeOrigin): void;
    clear(origin?: ChangeOrigin): void;
  };

  readonly history: {
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly label: string | undefined;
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
  };

  readonly zones: {
    getActiveDimensionId(): string | null;
    getProjection(): ZoneProjection;
  };

  getVisibleProjection(): VisibleProjection;
  setReadonly(readonly: boolean): void;
  isReadonly(): boolean;

  load(doc: TopoDocument): void;
  serialize(): TopoDocument;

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
  const historyStack = new HistoryStack(options?.history, nowFn);
  const themeRegistry = new Map<string, ThemeDefinition>([
    [BUILTIN_LIGHT_THEME.id, BUILTIN_LIGHT_THEME],
    [BUILTIN_DARK_THEME.id, BUILTIN_DARK_THEME],
  ]);

  let txEngine: TransactionEngine = createTransactionEngine(createEmptyDocument());
  let readonlyMode = options?.readonly ?? false;
  let selectionIds: ElementId[] = [];
  let viewportState: ViewportState = { x: 0, y: 0, zoom: 1, lodLevel: 3 };
  const groupRuntime = new Map<ElementId, { phase: GroupPhase; control: GroupControl }>();
  const packDimensions: ZoneDimensionDefinition[] = [];
  const packEncodings: EncodingRule[] = [];
  let groupCounter = 1;

  // 加载 Domain Packs
  for (const pack of options?.domainPacks ?? []) {
    for (const nt of pack.nodeTemplates ?? []) plugins.registerNodeTemplate(nt);
    for (const et of pack.edgeTemplates ?? []) plugins.registerEdgeTemplate(et);
    for (const t of pack.themes ?? []) themeRegistry.set(t.id, t);
    for (const d of pack.zoneDimensions ?? []) packDimensions.push(clonePlain(d));
    for (const enc of pack.encodings ?? []) packEncodings.push(clonePlain(enc));
    if (pack.plugins) plugins.loadAll(pack.plugins);
  }

  if (options?.plugins) {
    plugins.loadAll(options.plugins);
  }

  let currentTheme: ResolvedTheme = resolveTheme(
    typeof options?.theme === 'object'
      ? options.theme
      : themeRegistry.get(options?.theme ?? 'ops-dark') ?? BUILTIN_DARK_THEME,
    themeRegistry
  );

  const emitHistoryChange = () => {
    events.emit('history:change', {
      canUndo: historyStack.canUndo,
      canRedo: historyStack.canRedo,
      label: historyStack.topLabel,
    });
  };

  const runCommittedTx = <T>(
    label: string,
    fn: (apply: (op: AtomicOp) => void, ctx: TransactionRunContext) => T,
    opts?: ExecuteOptions & { allowMerge?: boolean }
  ): { result: T; changeSet: ChangeSet } => {
    if (readonlyMode && opts?.origin !== 'system' && opts?.origin !== 'external') {
      throw new Error('E_COMMAND_VETOED: Engine is in readonly mode');
    }
    const { result, changeSet } = txEngine.transaction(label, fn);
    const origin = opts?.origin ?? 'local';
    const taggedCs: ChangeSet = { ...changeSet, origin };

    if (!opts?.preview && opts?.recordHistory !== false && origin !== 'remote') {
      historyStack.push(taggedCs, Boolean(opts?.allowMerge));
      emitHistoryChange();
    }
    if (!opts?.preview) {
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
    const docSnap = txEngine.snapshot();
    return docSnap.zoneDimensions.find(d => d.id === dimId) ?? packDimensions.find(d => d.id === dimId);
  };

  const computeCurrentZoneProjection = (): ZoneProjection => {
    const dim = getActiveDimension();
    if (!dim) {
      return {
        dimensionId: null,
        zones: new Map(),
        nodeZone: new Map(),
        hiddenNodes: new Set(),
        revision: txEngine.state.revision,
      };
    }
    return computeZoneProjection(txEngine.snapshot(), dim);
  };

  const execute = <K extends keyof CommandMap>(
    type: K,
    payload: CommandMap[K]['payload'],
    opts?: ExecuteOptions & { allowMerge?: boolean }
  ): CommandMap[K]['result'] => {
    const label = opts?.txLabel ?? type;

    switch (type) {
      case 'graph.applyPatch': {
        const p = payload as CommandMap['graph.applyPatch']['payload'];
        const { changeSet } = runCommittedTx(
          label,
          apply => {
            const removeNodeSet = new Set(p.removeNodes ?? []);
            if (removeNodeSet.size > 0) {
              for (const nid of removeNodeSet) {
                const incidentEdges = txEngine.state.edgesOf(nid, 'both');
                if (incidentEdges.length > 0 && p.cascade === 'reject') {
                  throw new Error(`E_DANGLING_EDGE: Cannot remove node "${nid}" with incident edges when cascade='reject'`);
                }
                for (const eid of incidentEdges) apply({ op: 'edge.remove', id: eid });
                apply({ op: 'node.remove', id: nid });
              }
            }

            for (const eid of p.removeEdges ?? []) {
              if (txEngine.state.getEdge(eid)) apply({ op: 'edge.remove', id: eid });
            }

            for (const incoming of p.upsertNodes ?? []) {
              const existing = txEngine.state.getNode(incoming.id);
              if (!existing) {
                apply({ op: 'node.add', node: incoming });
              } else {
                const nextAttrs =
                  p.attrsMerge === 'replace'
                    ? incoming.attrs
                    : p.attrsMerge === 'shallow-merge'
                      ? { ...clonePlain(existing.attrs as Attrs), ...incoming.attrs }
                      : deepMergeAttrs(existing.attrs as Attrs, incoming.attrs);
                apply({
                  op: 'node.update',
                  id: incoming.id,
                  patch: {
                    type: incoming.type,
                    ...(incoming.label !== undefined ? { label: incoming.label } : {}),
                    ...(incoming.groupId !== undefined ? { groupId: incoming.groupId } : {}),
                    ...(incoming.ports !== undefined ? { ports: incoming.ports } : {}),
                    attrs: nextAttrs,
                  },
                });
              }
            }

            for (const incoming of p.upsertEdges ?? []) {
              const existing = txEngine.state.getEdge(incoming.id);
              if (!existing) {
                apply({ op: 'edge.add', edge: incoming });
              } else {
                const nextAttrs =
                  p.attrsMerge === 'replace'
                    ? incoming.attrs
                    : p.attrsMerge === 'shallow-merge'
                      ? { ...clonePlain(existing.attrs as Attrs), ...incoming.attrs }
                      : deepMergeAttrs(existing.attrs as Attrs, incoming.attrs);
                apply({
                  op: 'edge.update',
                  id: incoming.id,
                  patch: {
                    type: incoming.type,
                    source: incoming.source,
                    target: incoming.target,
                    directed: incoming.directed,
                    label: incoming.label,
                    attrs: nextAttrs,
                  },
                });
              }
            }
          },
          opts
        );
        return (changeSet.ops.length > 0 ? changeSet : null) as CommandMap[K]['result'];
      }

      case 'node.move': {
        const p = payload as CommandMap['node.move']['payload'];
        const viewKey = p.view ?? txEngine.state.activeView;
        runCommittedTx(
          label,
          apply => {
            const v = txEngine.state.getView(viewKey);
            const grid = v?.settings.gridSize ?? 10;
            const shouldSnap = p.snap ?? v?.settings.snapToGrid ?? false;
            for (const id of p.ids) {
              const cur = v?.positions[id];
              let nx = (cur?.[0] ?? 0) + p.delta.x;
              let ny = (cur?.[1] ?? 0) + p.delta.y;
              if (shouldSnap && grid > 0) {
                nx = Math.round(nx / grid) * grid;
                ny = Math.round(ny / grid) * grid;
              }
              apply({ op: 'position.set', view: viewKey, id, value: [nx, ny] });
              if (v?.settings.autoPinOnDrag && opts?.origin !== 'layout') {
                apply({
                  op: 'pin.set',
                  view: viewKey,
                  id,
                  value: {
                    kind: 'hard',
                    source: 'user',
                    at: { wall: nowFn(), logical: 0, clientId: 'local' },
                  },
                });
              }
            }
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'node.setPosition': {
        const p = payload as CommandMap['node.setPosition']['payload'];
        const viewKey = p.view ?? txEngine.state.activeView;
        runCommittedTx(
          label,
          apply => {
            for (const item of p.positions) {
              apply({ op: 'position.set', view: viewKey, id: item.id, value: item.value });
            }
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'node.pin': {
        const p = payload as CommandMap['node.pin']['payload'];
        const viewKey = p.view ?? txEngine.state.activeView;
        runCommittedTx(
          label,
          apply => {
            for (const id of p.ids) {
              apply({
                op: 'pin.set',
                view: viewKey,
                id,
                value: p.pin
                  ? { ...p.pin, at: { wall: nowFn(), logical: 0, clientId: 'local' } }
                  : null,
              });
            }
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'group.create': {
        const p = payload as CommandMap['group.create']['payload'];
        const groupId = `grp-${groupCounter++}-${nowFn().toString(36)}`;
        runCommittedTx(
          label,
          apply => {
            apply({
              op: 'group.add',
              group: {
                id: groupId,
                parentId: p.parentId ?? null,
                label: p.label ?? '新建分组',
                type: p.type ?? 'default-group',
                attrs: {},
                expandPolicy: {
                  mode: 'auto',
                  expandPx: 480,
                  collapsePx: 320,
                  manualStickiness: 'ancestor-collapse',
                },
                aggregateEdges: 'merge-by-type',
                emptyPolicy: 'keep',
              },
            });
            groupRuntime.set(groupId, { phase: 'expanded', control: 'auto' });
            const dropOps = planDropIntoGroup(p.members, groupId, { x: 0, y: 0 }, txEngine.state);
            for (const op of dropOps ?? []) {
              if (op.op !== 'position.set') apply(op);
            }
          },
          opts
        );
        return groupId as CommandMap[K]['result'];
      }

      case 'group.addMembers': {
        const p = payload as CommandMap['group.addMembers']['payload'];
        runCommittedTx(
          label,
          apply => {
            const dropOps = planDropIntoGroup(p.members, p.groupId, { x: 0, y: 0 }, txEngine.state);
            if (dropOps === null) throw new Error('E_SEMANTIC: Cyclic group drop rejected');
            for (const op of dropOps) {
              if (op.op !== 'position.set') apply(op);
            }
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'group.removeMembers': {
        const p = payload as CommandMap['group.removeMembers']['payload'];
        runCommittedTx(
          label,
          apply => {
            const targetGrp = txEngine.state.getGroup(p.groupId);
            const fallbackParent = targetGrp?.parentId ?? null;
            for (const id of p.members) {
              const n = txEngine.state.getNode(id);
              if (n && n.groupId === p.groupId) {
                apply({ op: 'node.update', id, patch: { groupId: fallbackParent } });
              }
              const g = txEngine.state.getGroup(id);
              if (g && g.parentId === p.groupId) {
                apply({ op: 'group.update', id, patch: { parentId: fallbackParent } });
              }
            }
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'group.reparent': {
        const p = payload as CommandMap['group.reparent']['payload'];
        if (p.parentId !== null) {
          const ancestors = txEngine.state.ancestorsOf(p.parentId);
          if (p.parentId === p.groupId || ancestors.includes(p.groupId)) {
            throw new Error('E_SEMANTIC: Cannot reparent group into itself or its descendant');
          }
        }
        runCommittedTx(
          label,
          apply => {
            apply({ op: 'group.update', id: p.groupId, patch: { parentId: p.parentId } });
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'group.dissolve': {
        const p = payload as CommandMap['group.dissolve']['payload'];
        runCommittedTx(
          label,
          apply => {
            const grp = txEngine.state.getGroup(p.groupId);
            if (!grp) return;
            const parent = grp.parentId;
            const children = txEngine.state.childrenOf(p.groupId);
            if (p.keepChildren) {
              for (const nid of children.nodes) {
                apply({ op: 'node.update', id: nid, patch: { groupId: parent } });
              }
              for (const gid of children.groups) {
                apply({ op: 'group.update', id: gid, patch: { parentId: parent } });
              }
            } else {
              for (const nid of children.nodes) {
                for (const eid of txEngine.state.edgesOf(nid, 'both')) {
                  apply({ op: 'edge.remove', id: eid });
                }
                apply({ op: 'node.remove', id: nid });
              }
            }
            apply({ op: 'group.remove', id: p.groupId });
            groupRuntime.delete(p.groupId);
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'group.toggle': {
        const p = payload as CommandMap['group.toggle']['payload'];
        const grp = txEngine.state.getGroup(p.groupId);
        if (!grp) return undefined as CommandMap[K]['result'];
        const next: { phase: GroupPhase; control: GroupControl } =
          p.state === 'expanded'
            ? { phase: 'expanded', control: 'manual-expanded' }
            : p.state === 'collapsed'
              ? { phase: 'collapsed', control: 'manual-collapsed' }
              : { phase: groupRuntime.get(p.groupId)?.phase ?? 'expanded', control: 'auto' };
        groupRuntime.set(p.groupId, next);

        if (grp.expandPolicy.manualStickiness === 'persistent') {
          runCommittedTx(
            label,
            apply => {
              apply({
                op: 'groupUi.set',
                view: txEngine.state.activeView,
                id: p.groupId,
                value: p.state === 'auto' ? null : { state: p.state },
              });
            },
            opts
          );
        }
        events.emit('group:phase', { groupId: p.groupId, phase: next.phase, control: next.control });
        return undefined as CommandMap[K]['result'];
      }

      case 'edge.setRoute': {
        const p = payload as CommandMap['edge.setRoute']['payload'];
        const viewKey = p.view ?? txEngine.state.activeView;
        runCommittedTx(
          label,
          apply => {
            apply({ op: 'route.set', view: viewKey, id: p.edgeId, value: p.route });
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'edge.reconnect': {
        const p = payload as CommandMap['edge.reconnect']['payload'];
        if (!txEngine.state.getNode(p.nodeId)) {
          throw new Error(`E_SEMANTIC: Target node "${p.nodeId}" does not exist`);
        }
        runCommittedTx(
          label,
          apply => {
            apply({
              op: 'edge.update',
              id: p.edgeId,
              patch:
                p.end === 'source'
                  ? { source: p.nodeId, sourcePort: p.port }
                  : { target: p.nodeId, targetPort: p.port },
            });
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'style.setOverride': {
        const p = payload as CommandMap['style.setOverride']['payload'];
        const snap = txEngine.snapshot();
        runCommittedTx(
          label,
          apply => {
            for (const id of p.ids) {
              const prev = snap.styles.overrides[id];
              const next = p.merge && prev ? { ...prev, ...p.props } : p.props;
              apply({ op: 'style.override.set', id, value: Object.keys(next).length > 0 ? next : null });
            }
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'style.assignClass': {
        const p = payload as CommandMap['style.assignClass']['payload'];
        const snap = txEngine.snapshot();
        runCommittedTx(
          label,
          apply => {
            for (const id of p.ids) {
              const cur = snap.styles.classAssignments[id] ?? [];
              let next: string[];
              if (p.mode === 'replace') next = [p.classId];
              else if (p.mode === 'add') next = cur.includes(p.classId) ? cur : [...cur, p.classId];
              else next = cur.filter(c => c !== p.classId);
              apply({ op: 'style.assign', id, classes: next });
            }
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'zone.switchDimension': {
        const p = payload as CommandMap['zone.switchDimension']['payload'];
        const prevDim = getActiveDimension()?.id ?? null;
        const targetView: ViewKey = p.dimensionId === null ? VIEW_KEY_NONE : `zone:${p.dimensionId}`;

        runCommittedTx(
          label,
          apply => {
            // 若维度来自 Domain Pack 但尚未写入文档，自动补齐
            if (p.dimensionId !== null) {
              const snap = txEngine.snapshot();
              const existsInDoc = snap.zoneDimensions.some(d => d.id === p.dimensionId);
              if (!existsInDoc) {
                const fromPack = packDimensions.find(d => d.id === p.dimensionId);
                if (!fromPack) {
                  throw new Error(`E_SEMANTIC: Unknown zone dimension "${p.dimensionId}"`);
                }
                apply({ op: 'dimension.upsert', value: fromPack });
              }
            }
            // INV-ZONE-04: 若目标视图尚不存在，从当前视图继承初始坐标以便无缝切换，且原视图状态完整保留
            if (!txEngine.state.getView(targetView)) {
              const curView = txEngine.state.getView(txEngine.state.activeView);
              const copiedPositions: { [nodeId: string]: [number, number] } = {};
              if (curView) {
                for (const [nid, pos] of Object.entries(curView.positions)) {
                  copiedPositions[nid] = [pos[0] ?? 0, pos[1] ?? 0];
                }
              }
              const defaultLayoutSpec: CompositeLayoutSpec = {
                root: { algorithm: 'grid' },
                incremental: {
                  neighborhoodHops: 1,
                  maxDisplacement: 120,
                  stability: 0.85,
                  fullRelayoutRatio: 0.3,
                  compactOnRemove: false,
                },
              };
              apply({
                op: 'view.create',
                value: {
                  viewKey: targetView,
                  positions: copiedPositions,
                  pinned: {},
                  layoutSpec: curView
                    ? (clonePlain(curView.layoutSpec) as unknown as CompositeLayoutSpec)
                    : defaultLayoutSpec,
                  layoutSeed: curView?.layoutSeed ?? 42,
                  settings: curView
                    ? (clonePlain(curView.settings) as unknown as ViewState['settings'])
                    : {
                        crossZoneGroup: 'fragment',
                        zoneDropPolicy: 'clamp',
                        autoPinOnDrag: true,
                        snapToGrid: false,
                        gridSize: 10,
                        maxParallelEdges: 8,
                      },
                },
              });
            }
            apply({ op: 'doc.activeView.set', value: targetView });
          },
          opts
        );
        events.emit('zone:dimension-change', { from: prevDim, to: p.dimensionId });
        return undefined as CommandMap[K]['result'];
      }

      case 'zone.setFrame': {
        const p = payload as CommandMap['zone.setFrame']['payload'];
        runCommittedTx(
          label,
          apply => {
            apply({
              op: 'zoneFrame.set',
              view: txEngine.state.activeView,
              zoneKey: p.zoneKey,
              value: { frame: p.frame, locked: p.locked ?? false, manualSize: true },
            });
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'filter.set': {
        const p = payload as CommandMap['filter.set']['payload'];
        runCommittedTx(
          label,
          apply => {
            apply({ op: 'filter.set', value: p });
          },
          opts
        );
        return undefined as CommandMap[K]['result'];
      }

      case 'theme.set': {
        const p = payload as CommandMap['theme.set']['payload'];
        const snap = txEngine.snapshot();
        const nextThemeRef = { ...snap.theme, ...p };
        if (p.themeId) {
          const def = themeRegistry.get(p.themeId);
          if (!def) throw new Error(`E_THEME_INVALID: Unknown themeId "${p.themeId}"`);
          currentTheme = resolveTheme(def, themeRegistry);
        }
        runCommittedTx(
          label,
          apply => {
            apply({ op: 'theme.set', value: nextThemeRef });
          },
          { ...opts, recordHistory: opts?.recordHistory ?? false }
        );
        events.emit('theme:change', { themeId: currentTheme.id, version: currentTheme.version });
        return undefined as CommandMap[K]['result'];
      }

      default:
        throw new Error(`Unsupported command "${String(type)}" in synchronous execute`);
    }
  };

  return {
    id: engineId,
    get state() {
      return txEngine.state;
    },
    events,
    plugins,

    selection: {
      getIds: () => selectionIds,
      set(ids, origin = 'local') {
        const dedup = Array.from(new Set(ids));
        if (
          dedup.length === selectionIds.length &&
          dedup.every((v, idx) => v === selectionIds[idx])
        ) {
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
      undo() {
        const entry = historyStack.popUndo();
        if (!entry) return null;
        let lastInverse: ChangeSet | null = null;
        for (let i = entry.changeSets.length - 1; i >= 0; i--) {
          lastInverse = txEngine.invert(entry.changeSets[i]!);
          events.emit('change', lastInverse);
        }
        emitHistoryChange();
        return lastInverse;
      },
      redo() {
        const entry = historyStack.popRedo();
        if (!entry) return null;
        let lastForward: ChangeSet | null = null;
        for (const cs of entry.changeSets) {
          const { changeSet } = txEngine.transaction(`redo:${cs.label}`, apply => {
            for (const { op } of cs.ops) apply(op);
          });
          lastForward = { ...changeSet, origin: 'history' };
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
    },

    zones: {
      getActiveDimensionId: () => getActiveDimension()?.id ?? null,
      getProjection: () => computeCurrentZoneProjection(),
    },

    getVisibleProjection() {
      return projectVisibleGraph(txEngine.snapshot(), getCollapsedGroupSet());
    },

    setReadonly(ro) {
      readonlyMode = ro;
    },
    isReadonly: () => readonlyMode,

    load(incomingDoc) {
      const copy = clonePlain(incomingDoc);
      // 注入 Domain Pack 默认分区维度与编码规则（若文档未自带）
      for (const dim of packDimensions) {
        if (!copy.zoneDimensions.some(d => d.id === dim.id)) {
          copy.zoneDimensions.push(clonePlain(dim));
        }
      }
      for (const enc of packEncodings) {
        if (!copy.styles.encodings.some(e => e.id === enc.id)) {
          copy.styles.encodings.push(clonePlain(enc));
        }
      }

      // 规范化分组无环森林
      const normGroups = normalizeGroupForest(copy.groups);
      copy.groups = normGroups.groups;

      const validation = validateDocumentSemantic(copy);
      if (!validation.ok) {
        const msg = validation.errors.map(e => `[${e.rule}] ${e.message}`).join('; ');
        throw new Error(`E_SEMANTIC: ${msg}`);
      }

      txEngine = createTransactionEngine(copy);
      historyStack.clear();
      selectionIds = [];
      groupRuntime.clear();

      const view = copy.views[copy.activeView];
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

    execute,

    transaction(label, fn, opts) {
      return runCommittedTx(label, fn, opts).result;
    },

    dispose() {
      plugins.dispose();
      historyStack.clear();
      events.clear();
    },
  };
}
