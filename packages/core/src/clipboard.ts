import type {
  AtomicOp,
  DeepReadonly,
  EdgeRecord,
  ElementId,
  GroupRecord,
  NodeRecord,
  Point,
  TopoDocument,
  Vec2,
  ViewKey,
} from '../../../spec/topo-protocol';
import { clonePlain } from './transaction';

export const TOPO_CLIPBOARD_STORAGE_KEY = 'topokit:clipboard:v1';

export interface TopoClipboardStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface TopoClipboardPayload {
  version: 1;
  createdAt: number;
  pasteCount: number;
  nodes: NodeRecord[];
  edges: EdgeRecord[];
  groups: GroupRecord[];
  positions: { [nodeId: string]: Vec2 };
}

export interface TopoClipboardEngineLike {
  readonly doc: DeepReadonly<TopoDocument>;
  transaction<T>(label: string, fn: (tx: { apply(op: AtomicOp): void }) => T): T;
  setSelection(ids: ElementId[]): void;
}

export interface TopoClipboardPasteOptions {
  offset?: Point;
  viewKey?: ViewKey;
  selectPasted?: boolean;
}

export interface TopoClipboardPasteResult {
  nodeIds: ElementId[];
  edgeIds: ElementId[];
  groupIds: ElementId[];
}

function createMemoryStorage(): TopoClipboardStorage {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

function resolveDefaultStorage(): TopoClipboardStorage {
  try {
    const g = globalThis as { localStorage?: TopoClipboardStorage };
    if (
      g.localStorage &&
      typeof g.localStorage.getItem === 'function' &&
      typeof g.localStorage.setItem === 'function'
    ) {
      return g.localStorage;
    }
  } catch {
    // 隐私模式或受限沙箱环境回退到内存存储
  }
  return createMemoryStorage();
}

function sanitizeIdPrefix(id: string): string {
  const cleaned = id.replace(/[^A-Za-z0-9._:-]/g, '_').replace(/^[^A-Za-z0-9]+/, '');
  return (cleaned || 'el').slice(0, 96);
}

function allocateUniqueId(baseId: string, used: Set<string>, tag: string): ElementId {
  const prefix = sanitizeIdPrefix(baseId);
  let seq = 1;
  let candidate = `${prefix}-${tag}`;
  while (used.has(candidate)) {
    seq += 1;
    candidate = `${prefix}-${tag}${seq}`;
  }
  used.add(candidate);
  return candidate;
}

function collectSelectedSubgraph(
  doc: DeepReadonly<TopoDocument>,
  selectedIds: readonly ElementId[],
  viewKey?: ViewKey
): {
  nodes: NodeRecord[];
  edges: EdgeRecord[];
  groups: GroupRecord[];
  positions: { [nodeId: string]: Vec2 };
  nodeIdSet: Set<ElementId>;
  groupIdSet: Set<ElementId>;
} {
  const groupById = new Map<ElementId, DeepReadonly<GroupRecord>>();
  for (const g of doc.groups) groupById.set(g.id, g);

  const groupIdSet = new Set<ElementId>();
  const nodeIdSet = new Set<ElementId>();

  for (const id of selectedIds) {
    if (groupById.has(id)) groupIdSet.add(id);
  }
  // 展开所有被选中分组的子孙分组
  let changed = true;
  while (changed) {
    changed = false;
    for (const g of doc.groups) {
      if (g.parentId && groupIdSet.has(g.parentId) && !groupIdSet.has(g.id)) {
        groupIdSet.add(g.id);
        changed = true;
      }
    }
  }

  const allNodeIdSet = new Set<ElementId>(doc.graph.nodes.map((n) => n.id));
  for (const id of selectedIds) {
    if (allNodeIdSet.has(id)) nodeIdSet.add(id);
  }
  for (const n of doc.graph.nodes) {
    if (n.groupId && groupIdSet.has(n.groupId)) nodeIdSet.add(n.id);
  }

  const groups: GroupRecord[] = [];
  for (const g of doc.groups) {
    if (groupIdSet.has(g.id)) {
      const cloned = clonePlain(g as GroupRecord);
      if (cloned.parentId && !groupIdSet.has(cloned.parentId)) {
        cloned.parentId = null;
      }
      groups.push(cloned);
    }
  }

  const nodes: NodeRecord[] = [];
  for (const n of doc.graph.nodes) {
    if (nodeIdSet.has(n.id)) {
      const cloned = clonePlain(n as NodeRecord);
      if (cloned.groupId && !groupIdSet.has(cloned.groupId)) {
        cloned.groupId = null;
      }
      nodes.push(cloned);
    }
  }

  const endpointIdSet = new Set<ElementId>([...nodeIdSet, ...groupIdSet]);
  const edges: EdgeRecord[] = [];
  for (const e of doc.graph.edges) {
    if (endpointIdSet.has(e.source) && endpointIdSet.has(e.target)) {
      edges.push(clonePlain(e as EdgeRecord));
    }
  }

  const activeView = doc.views[viewKey ?? doc.activeView];
  const positions: { [nodeId: string]: Vec2 } = {};
  if (activeView) {
    for (const n of nodes) {
      const pos = activeView.positions[n.id];
      if (pos) positions[n.id] = [pos[0] ?? 0, pos[1] ?? 0];
    }
  }

  return { nodes, edges, groups, positions, nodeIdSet, groupIdSet };
}

function sortGroupsParentFirst(groups: readonly GroupRecord[]): GroupRecord[] {
  const byId = new Map<ElementId, GroupRecord>();
  for (const g of groups) byId.set(g.id, g);
  const visited = new Set<ElementId>();
  const ordered: GroupRecord[] = [];
  const visit = (g: GroupRecord) => {
    if (visited.has(g.id)) return;
    visited.add(g.id);
    if (g.parentId && byId.has(g.parentId)) {
      visit(byId.get(g.parentId)!);
    }
    ordered.push(g);
  };
  for (const g of groups) visit(g);
  return ordered;
}

export class TopoClipboard {
  private readonly storage: TopoClipboardStorage;
  private readonly storageKey: string;
  private memoryFallback: TopoClipboardPayload | null = null;

  constructor(options?: { storage?: TopoClipboardStorage; storageKey?: string }) {
    this.storage = options?.storage ?? resolveDefaultStorage();
    this.storageKey = options?.storageKey ?? TOPO_CLIPBOARD_STORAGE_KEY;
  }

  read(): TopoClipboardPayload | null {
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<TopoClipboardPayload>;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) {
          return {
            version: 1,
            createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
            pasteCount: typeof parsed.pasteCount === 'number' ? parsed.pasteCount : 0,
            nodes: parsed.nodes,
            edges: parsed.edges,
            groups: Array.isArray(parsed.groups) ? parsed.groups : [],
            positions: parsed.positions && typeof parsed.positions === 'object' ? parsed.positions : {},
          };
        }
      }
    } catch {
      // ignore corrupted storage
    }
    return this.memoryFallback ? clonePlain(this.memoryFallback) : null;
  }

  write(payload: TopoClipboardPayload): void {
    this.memoryFallback = clonePlain(payload);
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // quota exceeded or restricted storage; keep memory fallback
    }
  }

  clear(): void {
    this.memoryFallback = null;
    try {
      this.storage.removeItem(this.storageKey);
    } catch {
      // ignore
    }
  }

  private buildPayload(
    doc: DeepReadonly<TopoDocument>,
    selectedIds: readonly ElementId[],
    viewKey?: ViewKey
  ): TopoClipboardPayload | null {
    if (selectedIds.length === 0) return null;
    const sub = collectSelectedSubgraph(doc, selectedIds, viewKey);
    if (sub.nodes.length === 0 && sub.groups.length === 0) return null;
    return {
      version: 1,
      createdAt: Date.now(),
      pasteCount: 0,
      nodes: sub.nodes,
      edges: sub.edges,
      groups: sub.groups,
      positions: sub.positions,
    };
  }

  copy(
    doc: DeepReadonly<TopoDocument>,
    selectedIds: readonly ElementId[],
    viewKey?: ViewKey
  ): TopoClipboardPayload | null {
    const payload = this.buildPayload(doc, selectedIds, viewKey);
    if (!payload) return null;
    this.write(payload);
    return payload;
  }

  cut(
    engine: TopoClipboardEngineLike,
    selectedIds: readonly ElementId[],
    viewKey?: ViewKey
  ): TopoClipboardPayload | null {
    const payload = this.buildPayload(engine.doc, selectedIds, viewKey);
    if (!payload) return null;
    const nodeIds = new Set(payload.nodes.map((n) => n.id));
    const groupIds = new Set(payload.groups.map((g) => g.id));
    const selectedSet = new Set<ElementId>(selectedIds);
    const removedEndpointIds = new Set<ElementId>([...nodeIds, ...groupIds]);
    const incidentEdges = new Set<ElementId>();
    for (const e of engine.doc.graph.edges) {
      if (removedEndpointIds.has(e.source) || removedEndpointIds.has(e.target) || selectedSet.has(e.id)) {
        incidentEdges.add(e.id);
      }
    }
    engine.transaction('clipboard.cut', (tx) => {
      for (const eid of incidentEdges) tx.apply({ op: 'edge.remove', id: eid });
      for (const nid of nodeIds) tx.apply({ op: 'node.remove', id: nid });
      for (const gid of [...groupIds].reverse()) tx.apply({ op: 'group.remove', id: gid });
    });
    this.write(payload);
    engine.setSelection([]);
    return payload;
  }

  paste(engine: TopoClipboardEngineLike, options?: TopoClipboardPasteOptions): TopoClipboardPasteResult | null {
    const payload = this.read();
    if (!payload || (payload.nodes.length === 0 && payload.groups.length === 0)) return null;

    const stepOffset = options?.offset ?? { x: 32, y: 32 };
    const nextPasteCount = payload.pasteCount + 1;
    const dx = stepOffset.x * nextPasteCount;
    const dy = stepOffset.y * nextPasteCount;
    const targetView = options?.viewKey ?? engine.doc.activeView;

    const usedIds = new Set<string>();
    for (const n of engine.doc.graph.nodes) usedIds.add(n.id);
    for (const e of engine.doc.graph.edges) usedIds.add(e.id);
    for (const g of engine.doc.groups) usedIds.add(g.id);

    const groupIdMap = new Map<ElementId, ElementId>();
    const nodeIdMap = new Map<ElementId, ElementId>();
    const orderedGroups = sortGroupsParentFirst(payload.groups);

    for (const g of orderedGroups) {
      groupIdMap.set(g.id, allocateUniqueId(g.id, usedIds, 'copy'));
    }
    for (const n of payload.nodes) {
      nodeIdMap.set(n.id, allocateUniqueId(n.id, usedIds, 'copy'));
    }

    const newGroupIds: ElementId[] = [];
    const newNodeIds: ElementId[] = [];
    const newEdgeIds: ElementId[] = [];

    engine.transaction('clipboard.paste', (tx) => {
      for (const g of orderedGroups) {
        const nextId = groupIdMap.get(g.id)!;
        const cloned = clonePlain(g);
        cloned.id = nextId;
        cloned.parentId = g.parentId ? (groupIdMap.get(g.parentId) ?? null) : null;
        tx.apply({ op: 'group.add', group: cloned });
        newGroupIds.push(nextId);
      }

      for (const n of payload.nodes) {
        const nextId = nodeIdMap.get(n.id)!;
        const cloned = clonePlain(n);
        cloned.id = nextId;
        cloned.groupId = n.groupId ? (groupIdMap.get(n.groupId) ?? null) : null;
        tx.apply({ op: 'node.add', node: cloned });
        const origPos = payload.positions[n.id] ?? [0, 0];
        tx.apply({
          op: 'position.set',
          view: targetView,
          id: nextId,
          value: [origPos[0] + dx, origPos[1] + dy],
        });
        newNodeIds.push(nextId);
      }

      for (const e of payload.edges) {
        const nextSource = nodeIdMap.get(e.source) ?? groupIdMap.get(e.source);
        const nextTarget = nodeIdMap.get(e.target) ?? groupIdMap.get(e.target);
        if (!nextSource || !nextTarget) continue;
        const nextId = allocateUniqueId(e.id, usedIds, 'copy');
        const cloned = clonePlain(e);
        cloned.id = nextId;
        cloned.source = nextSource;
        cloned.target = nextTarget;
        tx.apply({ op: 'edge.add', edge: cloned });
        newEdgeIds.push(nextId);
      }
    });

    this.write({ ...payload, pasteCount: nextPasteCount });

    if (options?.selectPasted !== false) {
      engine.setSelection([...newGroupIds, ...newNodeIds]);
    }

    return { nodeIds: newNodeIds, edgeIds: newEdgeIds, groupIds: newGroupIds };
  }
}

export const defaultTopoClipboard = new TopoClipboard();
