import type {
  AppliedOp,
  AtomicOp,
  ChangeImpact,
  ChangeSet,
  EdgePatch,
  EdgeRecord,
  ElementId,
  EngineStateReadonly,
  GroupRecord,
  NodePatch,
  NodeRecord,
  TopoDocument,
  ViewKey,
  ViewState,
  ZoneProjection,
} from '../../../spec/topo-protocol';

/**
 * 优先使用现代 Web 标准 structuredClone 进行深拷贝，
 * 针对 Chrome < 98 / 老旧环境或 Vue Proxy 对象自动回退至纯 JSON 深拷贝。
 */
export function clonePlain<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  const nativeStructuredClone = (globalThis as { structuredClone?: <V>(input: V) => V }).structuredClone;
  if (typeof nativeStructuredClone === 'function') {
    try {
      return nativeStructuredClone(value);
    } catch {
      // Vue Proxy 或含不可克隆属性的对象回退至纯 JSON 深拷贝
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export interface TransactionRunContext {
  apply(op: AtomicOp): void;
  savepoint(): number;
  rollbackTo(sp: number): void;
}

export interface TransactionEngine {
  readonly state: EngineStateReadonly;
  apply(op: AtomicOp): ChangeSet;
  transaction<T>(
    label: string,
    fn: (apply: (op: AtomicOp) => void, ctx: TransactionRunContext) => T
  ): { result: T; changeSet: ChangeSet };
  invert(cs: ChangeSet): ChangeSet;
  snapshot(): TopoDocument;
  /** 零拷贝只读文档引用，仅供渲染与只读查询热路径使用，严禁修改返回值 */
  readonlyDoc(): TopoDocument;
}

interface IndexedStore {
  doc: TopoDocument;
  nodes: Map<ElementId, NodeRecord>;
  edges: Map<ElementId, EdgeRecord>;
  groups: Map<ElementId, GroupRecord>;
  outEdges: Map<ElementId, Set<ElementId>>;
  inEdges: Map<ElementId, Set<ElementId>>;
}

const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isUnsafeObjectKey(key: string): boolean {
  return UNSAFE_OBJECT_KEYS.has(key);
}

function buildIndexedStore(initialDoc: TopoDocument, skipClone = false): IndexedStore {
  const doc = skipClone ? initialDoc : clonePlain(initialDoc);
  const nodes = new Map<ElementId, NodeRecord>();
  const edges = new Map<ElementId, EdgeRecord>();
  const groups = new Map<ElementId, GroupRecord>();
  const outEdges = new Map<ElementId, Set<ElementId>>();
  const inEdges = new Map<ElementId, Set<ElementId>>();

  for (const n of doc.graph.nodes) nodes.set(n.id, n);
  for (const g of doc.groups) groups.set(g.id, g);
  for (const e of doc.graph.edges) {
    edges.set(e.id, e);
    addAdjacency(outEdges, e.source, e.id);
    addAdjacency(inEdges, e.target, e.id);
  }
  return { doc, nodes, edges, groups, outEdges, inEdges };
}

function addAdjacency(map: Map<ElementId, Set<ElementId>>, nodeId: ElementId, edgeId: ElementId): void {
  let set = map.get(nodeId);
  if (!set) {
    set = new Set<ElementId>();
    map.set(nodeId, set);
  }
  set.add(edgeId);
}

function removeAdjacency(map: Map<ElementId, Set<ElementId>>, nodeId: ElementId, edgeId: ElementId): void {
  map.get(nodeId)?.delete(edgeId);
}

function emptyImpact(): ChangeImpact {
  return {
    nodes: { added: [], removed: [], updated: [] },
    edges: { added: [], removed: [], updated: [] },
    groups: { added: [], removed: [], updated: [] },
    geometryChanged: false,
    structureChanged: false,
    styleChanged: false,
    viewChanged: false,
  };
}

function ensureView(doc: TopoDocument, viewKey: ViewKey): ViewState {
  let v = doc.views[viewKey];
  if (!v) {
    v = {
      viewKey,
      positions: {},
      pinned: {},
      layoutSpec: {
        root: { algorithm: 'grid' },
        incremental: {
          neighborhoodHops: 1,
          maxDisplacement: 100,
          stability: 0.8,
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
    };
    doc.views[viewKey] = v;
  }
  return v;
}

function applySingleOp(store: IndexedStore, op: AtomicOp, impact: ChangeImpact): AppliedOp {
  const { doc, nodes, edges, groups, outEdges, inEdges } = store;

  switch (op.op) {
    case 'node.add': {
      const copy = clonePlain(op.node);
      doc.graph.nodes.push(copy);
      nodes.set(copy.id, copy);
      impact.nodes.added.push(copy.id);
      impact.structureChanged = true;
      return { op, inverse: { op: 'node.remove', id: copy.id } };
    }
    case 'node.remove': {
      const existing = nodes.get(op.id);
      const prev = existing ? clonePlain(existing) : undefined;
      if (existing) {
        nodes.delete(op.id);
        const idx = doc.graph.nodes.indexOf(existing);
        if (idx >= 0) doc.graph.nodes.splice(idx, 1);
      }
      impact.nodes.removed.push(op.id);
      impact.structureChanged = true;
      return {
        op,
        inverse: prev ? { op: 'node.add', node: prev } : { op: 'node.remove', id: op.id },
      };
    }
    case 'node.update': {
      const node = nodes.get(op.id);
      const prevPatch: NodePatch = {};
      if (node) {
        for (const k of Object.keys(op.patch) as Array<keyof NodePatch>) {
          (prevPatch as Record<string, unknown>)[k] = node[k] !== undefined ? clonePlain(node[k]) : undefined;
          const val = op.patch[k];
          if (val === undefined) delete (node as unknown as Record<string, unknown>)[k];
          else (node as unknown as Record<string, unknown>)[k] = clonePlain(val);
        }
      }
      impact.nodes.updated.push(op.id);
      if ('groupId' in op.patch || 'visible' in op.patch) impact.structureChanged = true;
      return { op, inverse: { op: 'node.update', id: op.id, patch: prevPatch } };
    }
    case 'edge.add': {
      const copy = clonePlain(op.edge);
      doc.graph.edges.push(copy);
      edges.set(copy.id, copy);
      addAdjacency(outEdges, copy.source, copy.id);
      addAdjacency(inEdges, copy.target, copy.id);
      impact.edges.added.push(copy.id);
      impact.structureChanged = true;
      return { op, inverse: { op: 'edge.remove', id: copy.id } };
    }
    case 'edge.remove': {
      const existing = edges.get(op.id);
      const prev = existing ? clonePlain(existing) : undefined;
      if (existing) {
        edges.delete(op.id);
        removeAdjacency(outEdges, existing.source, existing.id);
        removeAdjacency(inEdges, existing.target, existing.id);
        const idx = doc.graph.edges.indexOf(existing);
        if (idx >= 0) doc.graph.edges.splice(idx, 1);
      }
      impact.edges.removed.push(op.id);
      impact.structureChanged = true;
      return {
        op,
        inverse: prev ? { op: 'edge.add', edge: prev } : { op: 'edge.remove', id: op.id },
      };
    }
    case 'edge.update': {
      const edge = edges.get(op.id);
      const prevPatch: EdgePatch = {};
      if (edge) {
        const oldSource = edge.source;
        const oldTarget = edge.target;
        for (const k of Object.keys(op.patch) as Array<keyof EdgePatch>) {
          const val = op.patch[k];
          (prevPatch as Record<string, unknown>)[k] = edge[k] !== undefined ? clonePlain(edge[k]) : undefined;
          if (val === undefined) delete (edge as unknown as Record<string, unknown>)[k];
          else (edge as unknown as Record<string, unknown>)[k] = clonePlain(val);
        }
        if (edge.source !== oldSource) {
          removeAdjacency(outEdges, oldSource, edge.id);
          addAdjacency(outEdges, edge.source, edge.id);
          impact.structureChanged = true;
        }
        if (edge.target !== oldTarget) {
          removeAdjacency(inEdges, oldTarget, edge.id);
          addAdjacency(inEdges, edge.target, edge.id);
          impact.structureChanged = true;
        }
      }
      impact.edges.updated.push(op.id);
      return { op, inverse: { op: 'edge.update', id: op.id, patch: prevPatch } };
    }
    case 'group.add': {
      const copy = clonePlain(op.group);
      doc.groups.push(copy);
      groups.set(copy.id, copy);
      impact.groups.added.push(copy.id);
      impact.structureChanged = true;
      return { op, inverse: { op: 'group.remove', id: copy.id } };
    }
    case 'group.remove': {
      const existing = groups.get(op.id);
      const prev = existing ? clonePlain(existing) : undefined;
      if (existing) {
        groups.delete(op.id);
        const idx = doc.groups.indexOf(existing);
        if (idx >= 0) doc.groups.splice(idx, 1);
      }
      impact.groups.removed.push(op.id);
      impact.structureChanged = true;
      return {
        op,
        inverse: prev ? { op: 'group.add', group: prev } : { op: 'group.remove', id: op.id },
      };
    }
    case 'group.update': {
      const grp = groups.get(op.id);
      const prevPatch: Partial<Omit<GroupRecord, 'id'>> = {};
      if (grp) {
        for (const k of Object.keys(op.patch) as Array<keyof typeof op.patch>) {
          (prevPatch as Record<string, unknown>)[k] = grp[k] !== undefined ? clonePlain(grp[k]) : undefined;
          const val = op.patch[k];
          if (val === undefined) delete (grp as unknown as Record<string, unknown>)[k];
          else (grp as unknown as Record<string, unknown>)[k] = clonePlain(val);
        }
      }
      impact.groups.updated.push(op.id);
      if ('parentId' in op.patch || 'visible' in op.patch) impact.structureChanged = true;
      return { op, inverse: { op: 'group.update', id: op.id, patch: prevPatch } };
    }
    case 'position.set': {
      const v = ensureView(doc, op.view);
      const cur = v.positions[op.id];
      const prev: [number, number] | null = cur ? [cur[0], cur[1]] : null;
      if (op.value === null) delete v.positions[op.id];
      else v.positions[op.id] = [op.value[0], op.value[1]];
      impact.nodes.updated.push(op.id);
      impact.geometryChanged = true;
      return { op, inverse: { op: 'position.set', view: op.view, id: op.id, value: prev } };
    }
    case 'pin.set': {
      const v = ensureView(doc, op.view);
      const prev = v.pinned[op.id] ? clonePlain(v.pinned[op.id]!) : null;
      if (op.value === null) delete v.pinned[op.id];
      else v.pinned[op.id] = clonePlain(op.value);
      impact.nodes.updated.push(op.id);
      return { op, inverse: { op: 'pin.set', view: op.view, id: op.id, value: prev } };
    }
    case 'route.set': {
      const v = ensureView(doc, op.view);
      const prev = v.edgeRoutes?.[op.id] ? clonePlain(v.edgeRoutes[op.id]!) : null;
      if (op.value === null) {
        if (v.edgeRoutes) {
          delete v.edgeRoutes[op.id];
          if (Object.keys(v.edgeRoutes).length === 0) delete v.edgeRoutes;
        }
      } else {
        if (!v.edgeRoutes) v.edgeRoutes = {};
        v.edgeRoutes[op.id] = clonePlain(op.value);
      }
      impact.edges.updated.push(op.id);
      impact.geometryChanged = true;
      return { op, inverse: { op: 'route.set', view: op.view, id: op.id, value: prev } };
    }
    case 'zoneFrame.set': {
      if (isUnsafeObjectKey(op.zoneKey)) {
        return { op, inverse: op };
      }
      const v = ensureView(doc, op.view);
      const prev =
        v.zoneFrames && Object.prototype.hasOwnProperty.call(v.zoneFrames, op.zoneKey)
          ? clonePlain(v.zoneFrames[op.zoneKey]!)
          : null;
      if (op.value === null) {
        if (v.zoneFrames) {
          delete v.zoneFrames[op.zoneKey];
          if (Object.keys(v.zoneFrames).length === 0) delete v.zoneFrames;
        }
      } else {
        if (!v.zoneFrames) v.zoneFrames = {};
        v.zoneFrames[op.zoneKey] = clonePlain(op.value);
      }
      impact.geometryChanged = true;
      return { op, inverse: { op: 'zoneFrame.set', view: op.view, zoneKey: op.zoneKey, value: prev } };
    }
    case 'groupFrame.set': {
      const v = ensureView(doc, op.view);
      const prev = v.groupFrames?.[op.id] ? clonePlain(v.groupFrames[op.id]!) : null;
      if (op.value === null) {
        if (v.groupFrames) {
          delete v.groupFrames[op.id];
          if (Object.keys(v.groupFrames).length === 0) delete v.groupFrames;
        }
      } else {
        if (!v.groupFrames) v.groupFrames = {};
        v.groupFrames[op.id] = clonePlain(op.value);
      }
      impact.geometryChanged = true;
      return { op, inverse: { op: 'groupFrame.set', view: op.view, id: op.id, value: prev } };
    }
    case 'groupUi.set': {
      const v = ensureView(doc, op.view);
      const prev = v.groupUi?.[op.id] ? clonePlain(v.groupUi[op.id]!) : null;
      if (op.value === null) {
        if (v.groupUi) {
          delete v.groupUi[op.id];
          if (Object.keys(v.groupUi).length === 0) delete v.groupUi;
        }
      } else {
        if (!v.groupUi) v.groupUi = {};
        v.groupUi[op.id] = clonePlain(op.value);
      }
      return { op, inverse: { op: 'groupUi.set', view: op.view, id: op.id, value: prev } };
    }
    case 'view.layoutSpec.set': {
      const v = ensureView(doc, op.view);
      const prev = clonePlain(v.layoutSpec);
      v.layoutSpec = clonePlain(op.value);
      return { op, inverse: { op: 'view.layoutSpec.set', view: op.view, value: prev } };
    }
    case 'view.settings.set': {
      const v = ensureView(doc, op.view);
      const prev = clonePlain(v.settings);
      v.settings = clonePlain(op.value);
      return { op, inverse: { op: 'view.settings.set', view: op.view, value: prev } };
    }
    case 'view.create': {
      const prev = doc.views[op.value.viewKey] ? clonePlain(doc.views[op.value.viewKey]!) : null;
      doc.views[op.value.viewKey] = clonePlain(op.value);
      impact.viewChanged = true;
      return {
        op,
        inverse: prev ? { op: 'view.create', value: prev } : { op: 'view.remove', view: op.value.viewKey },
      };
    }
    case 'view.remove': {
      const prev = doc.views[op.view] ? clonePlain(doc.views[op.view]!) : null;
      if (prev) {
        delete doc.views[op.view];
        impact.viewChanged = true;
      }
      return {
        op,
        inverse: prev ? { op: 'view.create', value: prev } : { op: 'view.remove', view: op.view },
      };
    }
    case 'doc.activeView.set': {
      const prev = doc.activeView;
      doc.activeView = op.value;
      impact.viewChanged = true;
      return { op, inverse: { op: 'doc.activeView.set', value: prev } };
    }
    case 'dimension.upsert': {
      const idx = doc.zoneDimensions.findIndex((d) => d.id === op.value.id);
      const prev = idx >= 0 ? clonePlain(doc.zoneDimensions[idx]!) : null;
      if (idx >= 0) doc.zoneDimensions[idx] = clonePlain(op.value);
      else doc.zoneDimensions.push(clonePlain(op.value));
      impact.viewChanged = true;
      return {
        op,
        inverse: prev ? { op: 'dimension.upsert', value: prev } : { op: 'dimension.remove', id: op.value.id },
      };
    }
    case 'dimension.remove': {
      const idx = doc.zoneDimensions.findIndex((d) => d.id === op.id);
      const prev = idx >= 0 ? clonePlain(doc.zoneDimensions[idx]!) : null;
      if (idx >= 0) doc.zoneDimensions.splice(idx, 1);
      impact.viewChanged = true;
      return {
        op,
        inverse: prev ? { op: 'dimension.upsert', value: prev } : { op: 'dimension.remove', id: op.id },
      };
    }
    case 'style.override.set': {
      const prev = doc.styles.overrides[op.id] ? clonePlain(doc.styles.overrides[op.id]!) : null;
      if (op.value === null) delete doc.styles.overrides[op.id];
      else doc.styles.overrides[op.id] = clonePlain(op.value);
      impact.styleChanged = true;
      return { op, inverse: { op: 'style.override.set', id: op.id, value: prev } };
    }
    case 'style.class.upsert': {
      const idx = doc.styles.classes.findIndex((c) => c.id === op.value.id);
      const prev = idx >= 0 ? clonePlain(doc.styles.classes[idx]!) : null;
      if (idx >= 0) doc.styles.classes[idx] = clonePlain(op.value);
      else doc.styles.classes.push(clonePlain(op.value));
      impact.styleChanged = true;
      return {
        op,
        inverse: prev ? { op: 'style.class.upsert', value: prev } : { op: 'style.class.remove', id: op.value.id },
      };
    }
    case 'style.class.remove': {
      const idx = doc.styles.classes.findIndex((c) => c.id === op.id);
      const prev = idx >= 0 ? clonePlain(doc.styles.classes[idx]!) : null;
      if (idx >= 0) doc.styles.classes.splice(idx, 1);
      impact.styleChanged = true;
      return {
        op,
        inverse: prev ? { op: 'style.class.upsert', value: prev } : { op: 'style.class.remove', id: op.id },
      };
    }
    case 'style.assign': {
      const prev = doc.styles.classAssignments[op.id] ? [...doc.styles.classAssignments[op.id]!] : [];
      if (op.classes.length === 0) delete doc.styles.classAssignments[op.id];
      else doc.styles.classAssignments[op.id] = [...op.classes];
      impact.styleChanged = true;
      return { op, inverse: { op: 'style.assign', id: op.id, classes: prev } };
    }
    case 'encoding.upsert': {
      const idx = doc.styles.encodings.findIndex((r) => r.id === op.value.id);
      const prev = idx >= 0 ? clonePlain(doc.styles.encodings[idx]!) : null;
      if (idx >= 0) doc.styles.encodings[idx] = clonePlain(op.value);
      else doc.styles.encodings.push(clonePlain(op.value));
      impact.styleChanged = true;
      return {
        op,
        inverse: prev ? { op: 'encoding.upsert', value: prev } : { op: 'encoding.remove', id: op.value.id },
      };
    }
    case 'encoding.remove': {
      const idx = doc.styles.encodings.findIndex((r) => r.id === op.id);
      const prev = idx >= 0 ? clonePlain(doc.styles.encodings[idx]!) : null;
      if (idx >= 0) doc.styles.encodings.splice(idx, 1);
      impact.styleChanged = true;
      return {
        op,
        inverse: prev ? { op: 'encoding.upsert', value: prev } : { op: 'encoding.remove', id: op.id },
      };
    }
    case 'filter.set': {
      const prev = doc.filters !== undefined ? clonePlain(doc.filters) : null;
      if (op.value === null) delete doc.filters;
      else doc.filters = clonePlain(op.value);
      return { op, inverse: { op: 'filter.set', value: prev } };
    }
    case 'legend.set': {
      const prev = doc.legend !== undefined ? clonePlain(doc.legend) : null;
      if (op.value === null) delete doc.legend;
      else doc.legend = clonePlain(op.value);
      return { op, inverse: { op: 'legend.set', value: prev } };
    }
    case 'theme.set': {
      const prev = clonePlain(doc.theme);
      doc.theme = clonePlain(op.value);
      impact.styleChanged = true;
      return { op, inverse: { op: 'theme.set', value: prev } };
    }
    case 'extension.set': {
      if (isUnsafeObjectKey(op.plugin)) {
        return { op, inverse: op };
      }
      const prev =
        doc.extensions &&
        Object.prototype.hasOwnProperty.call(doc.extensions, op.plugin) &&
        doc.extensions[op.plugin] !== undefined
          ? clonePlain(doc.extensions[op.plugin]!)
          : null;
      if (op.value === null) {
        if (doc.extensions) {
          delete doc.extensions[op.plugin];
          if (Object.keys(doc.extensions).length === 0) delete doc.extensions;
        }
      } else {
        if (!doc.extensions) doc.extensions = {};
        doc.extensions[op.plugin] = clonePlain(op.value);
      }
      return { op, inverse: { op: 'extension.set', plugin: op.plugin, value: prev } };
    }
    default: {
      const exhaustive: never = op;
      return { op: exhaustive, inverse: exhaustive };
    }
  }
}

export function createTransactionEngine(
  initialDoc: TopoDocument,
  options?: { skipClone?: boolean }
): TransactionEngine {
  const store = buildIndexedStore(initialDoc, options?.skipClone);
  let txCounter = 0;

  const state: EngineStateReadonly = {
    get revision() {
      return store.doc.meta.revision;
    },
    get activeView() {
      return store.doc.activeView;
    },
    getNode(id: ElementId) {
      return store.nodes.get(id);
    },
    getEdge(id: ElementId) {
      return store.edges.get(id);
    },
    getGroup(id: ElementId) {
      return store.groups.get(id);
    },
    getView(view: ViewKey) {
      return store.doc.views[view];
    },
    edgesOf(nodeId: ElementId, direction: 'in' | 'out' | 'both' = 'both') {
      if (direction === 'out') return Array.from(store.outEdges.get(nodeId) ?? []);
      if (direction === 'in') return Array.from(store.inEdges.get(nodeId) ?? []);
      const set = new Set<ElementId>([...(store.outEdges.get(nodeId) ?? []), ...(store.inEdges.get(nodeId) ?? [])]);
      return Array.from(set);
    },
    childrenOf(groupId: ElementId | null) {
      return {
        groups: store.doc.groups.filter((g) => g.parentId === groupId).map((g) => g.id),
        nodes: store.doc.graph.nodes.filter((n) => n.groupId === groupId).map((n) => n.id),
      };
    },
    ancestorsOf(groupId: ElementId) {
      const out: ElementId[] = [];
      const seen = new Set<ElementId>([groupId]);
      let cur = store.groups.get(groupId)?.parentId ?? null;
      while (cur && !seen.has(cur)) {
        out.push(cur);
        seen.add(cur);
        cur = store.groups.get(cur)?.parentId ?? null;
      }
      return out;
    },
    projection(): ZoneProjection {
      return {
        dimensionId: null,
        zones: new Map(),
        nodeZone: new Map(),
        hiddenNodes: new Set(),
        revision: store.doc.meta.revision,
      };
    },
  };

  function commitOps(label: string, rawOps: AtomicOp[], origin: ChangeSet['origin']): ChangeSet {
    const impact = emptyImpact();
    const applied: AppliedOp[] = [];
    for (const op of rawOps) {
      applied.push(applySingleOp(store, op, impact));
    }
    store.doc.meta.revision += 1;
    txCounter += 1;
    return {
      txId: `tx-${txCounter}`,
      label,
      origin,
      clientId: 'local',
      hlc: { wall: Date.now(), logical: txCounter, clientId: 'local' },
      ops: applied,
      impact,
    };
  }

  return {
    state,
    apply(op: AtomicOp): ChangeSet {
      return commitOps(op.op, [op], 'local');
    },
    transaction<T>(
      label: string,
      fn: (apply: (op: AtomicOp) => void, ctx: TransactionRunContext) => T
    ): { result: T; changeSet: ChangeSet } {
      const impact = emptyImpact();
      const applied: AppliedOp[] = [];
      const dummyRollbackImpact = emptyImpact();

      const rollbackToIndex = (targetIdx: number) => {
        const clamped = Math.max(0, Math.min(applied.length, targetIdx));
        while (applied.length > clamped) {
          const last = applied.pop()!;
          applySingleOp(store, last.inverse, dummyRollbackImpact);
        }
      };

      const applyFn = (op: AtomicOp) => {
        applied.push(applySingleOp(store, op, impact));
      };

      const ctx: TransactionRunContext = {
        apply: applyFn,
        savepoint: () => applied.length,
        rollbackTo: (sp: number) => rollbackToIndex(sp),
      };

      try {
        const result = fn(applyFn, ctx);
        store.doc.meta.revision += 1;
        txCounter += 1;
        return {
          result,
          changeSet: {
            txId: `tx-${txCounter}`,
            label,
            origin: 'local',
            clientId: 'local',
            hlc: { wall: Date.now(), logical: txCounter, clientId: 'local' },
            ops: applied,
            impact,
          },
        };
      } catch (err) {
        // INV-TX-01: O(k) 增量逆操作回滚（零全量文档深拷贝）
        rollbackToIndex(0);
        throw err;
      }
    },
    invert(cs: ChangeSet): ChangeSet {
      const inverseOps: AtomicOp[] = [];
      for (let i = cs.ops.length - 1; i >= 0; i--) {
        inverseOps.push(cs.ops[i]!.inverse);
      }
      return commitOps(`invert:${cs.label}`, inverseOps, 'history');
    },
    snapshot(): TopoDocument {
      return clonePlain(store.doc);
    },
    readonlyDoc(): TopoDocument {
      return store.doc;
    },
  };
}
