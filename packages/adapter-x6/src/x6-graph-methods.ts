import type {
  AtomicOp,
  Disposable,
  EdgeRecord,
  ElementId,
  NodeRecord,
  Point,
  Rect,
  TopoDocument,
  TopoEngineInstance,
  TopoEventMap,
} from '@kaiyangjs/core';
import {
  fromX6JSON,
  isX6EdgeMetadata,
  normalizeX6Edge,
  normalizeX6Node,
  toX6JSON,
  type X6CellMetadata,
  type X6EdgeMetadata,
  type X6GraphData,
  type X6NodeMetadata,
} from './x6-protocol';
import {
  createX6CellProxy,
  createX6EdgeProxy,
  createX6NodeProxy,
  type X6EdgeProxy,
  type X6NodeProxy,
} from './x6-cell-proxy';

export type TopoCellRecord = NodeRecord | EdgeRecord;

export interface ConnectedEdgesOptions {
  incoming?: boolean;
  outgoing?: boolean;
}

export interface TopoX6GraphMethods {
  // ---- Model / Cells CRUD ----
  addNode(metadata: X6NodeMetadata): NodeRecord;
  addNodes(metadatas: readonly X6NodeMetadata[]): NodeRecord[];
  removeNode(id: ElementId): NodeRecord | null;
  addEdge(metadata: X6EdgeMetadata): EdgeRecord;
  addEdges(metadatas: readonly X6EdgeMetadata[]): EdgeRecord[];
  removeEdge(id: ElementId): EdgeRecord | null;
  addCell(cell: X6CellMetadata): TopoCellRecord;
  addCells(cells: readonly X6CellMetadata[]): TopoCellRecord[];
  removeCell(id: ElementId): TopoCellRecord | null;
  removeCells(ids: readonly ElementId[]): TopoCellRecord[];
  clearCells(): void;
  resetCells(cells: readonly X6CellMetadata[]): void;

  // ---- Model / Cells Query ----
  hasCell(id: ElementId): boolean;
  getCellById(id: ElementId): TopoCellRecord | null;
  getCells(): TopoCellRecord[];
  getCellCount(): number;
  getNodes(): NodeRecord[];
  getEdges(): EdgeRecord[];
  isNode(cellOrId: ElementId | TopoCellRecord): boolean;
  isEdge(cellOrId: ElementId | TopoCellRecord): boolean;
  getNodesInArea(rect: Rect): NodeRecord[];
  getNodesFromPoint(x: number | Point, y?: number): NodeRecord[];
  wrapCell(id: ElementId): X6NodeProxy | X6EdgeProxy | null;
  wrapNode(id: ElementId): X6NodeProxy | null;
  wrapEdge(id: ElementId): X6EdgeProxy | null;

  // ---- Graph Traversal ----
  getConnectedEdges(nodeId: ElementId, options?: ConnectedEdgesOptions): EdgeRecord[];
  getIncomingEdges(nodeId: ElementId): EdgeRecord[];
  getOutgoingEdges(nodeId: ElementId): EdgeRecord[];
  getNeighbors(nodeId: ElementId, options?: ConnectedEdgesOptions): NodeRecord[];
  getPredecessors(nodeId: ElementId): NodeRecord[];
  getSuccessors(nodeId: ElementId): NodeRecord[];
  getRootNodes(): NodeRecord[];
  getLeafNodes(): NodeRecord[];
  isRootNode(nodeId: ElementId): boolean;
  isLeafNode(nodeId: ElementId): boolean;
  isNeighbor(nodeA: ElementId, nodeB: ElementId, options?: ConnectedEdgesOptions): boolean;
  isPredecessor(nodeA: ElementId, nodeB: ElementId): boolean;
  isSuccessor(nodeA: ElementId, nodeB: ElementId): boolean;
  getShortestPath(sourceId: ElementId, targetId: ElementId, options?: { directed?: boolean }): ElementId[];

  // ---- Serialization & Batch ----
  fromJSON(data: X6GraphData | TopoDocument): void;
  toJSON(): { cells: X6CellMetadata[]; nodes: X6NodeMetadata[]; edges: X6EdgeMetadata[] };
  batchUpdate<T>(name: string, execute: () => T): T;

  // ---- Selection ----
  select(ids: ElementId | readonly ElementId[]): void;
  unselect(ids: ElementId | readonly ElementId[]): void;
  resetSelection(ids?: ElementId | readonly ElementId[]): void;
  cleanSelection(): void;
  isSelected(id: ElementId): boolean;
  getSelectedCells(): TopoCellRecord[];
  getSelectedCellCount(): number;

  // ---- History ----
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  cleanHistory(): void;

  // ---- Z-Order ----
  toFront(id: ElementId): void;
  toBack(id: ElementId): void;

  // ---- Events ----
  on<K extends keyof TopoEventMap>(event: K, handler: (payload: TopoEventMap[K]) => void): Disposable;
  off<K extends keyof TopoEventMap>(event: K, handler?: (payload: TopoEventMap[K]) => void): void;
  once<K extends keyof TopoEventMap>(event: K, handler: (payload: TopoEventMap[K]) => void): Disposable;
}

function isTopoDocument(data: X6GraphData | TopoDocument): data is TopoDocument {
  return Boolean(data && typeof data === 'object' && 'protocolVersion' in data && 'graph' in data && 'views' in data);
}

function toIdArray(ids?: ElementId | readonly ElementId[]): ElementId[] {
  if (!ids) return [];
  return Array.isArray(ids) ? [...ids] : [ids as ElementId];
}

export function createX6GraphMethods(engine: TopoEngineInstance): TopoX6GraphMethods {
  let activeBatchApply: ((op: AtomicOp) => void) | null = null;

  const runOps = <T>(label: string, fn: (apply: (op: AtomicOp) => void) => T): T => {
    if (activeBatchApply) return fn(activeBatchApply);
    return engine.transaction(label, (apply) => fn(apply));
  };

  const addNodes = (metadatas: readonly X6NodeMetadata[]): NodeRecord[] => {
    const added: NodeRecord[] = [];
    if (metadatas.length === 0) return added;
    const viewKey = engine.state.activeView;
    runOps('x6:addNodes', (apply) => {
      for (const meta of metadatas) {
        const { node, position, styleOverride } = normalizeX6Node(meta);
        apply({ op: 'node.add', node });
        if (position) apply({ op: 'position.set', view: viewKey, id: node.id, value: position });
        if (styleOverride) apply({ op: 'style.override.set', id: node.id, value: styleOverride });
        added.push(node);
      }
    });
    return added;
  };

  const addEdges = (metadatas: readonly X6EdgeMetadata[]): EdgeRecord[] => {
    const added: EdgeRecord[] = [];
    if (metadatas.length === 0) return added;
    const viewKey = engine.state.activeView;
    runOps('x6:addEdges', (apply) => {
      for (const meta of metadatas) {
        const { edge, route, styleOverride } = normalizeX6Edge(meta);
        apply({ op: 'edge.add', edge });
        if (route) apply({ op: 'route.set', view: viewKey, id: edge.id, value: route });
        if (styleOverride) apply({ op: 'style.override.set', id: edge.id, value: styleOverride });
        added.push(edge);
      }
    });
    return added;
  };

  const addCells = (cells: readonly X6CellMetadata[]): TopoCellRecord[] => {
    const nodes: X6NodeMetadata[] = [];
    const edges: X6EdgeMetadata[] = [];
    for (const c of cells) {
      if (isX6EdgeMetadata(c)) edges.push(c);
      else nodes.push(c);
    }
    const added: TopoCellRecord[] = [];
    const viewKey = engine.state.activeView;
    runOps('x6:addCells', (apply) => {
      for (const meta of nodes) {
        const { node, position, styleOverride } = normalizeX6Node(meta);
        apply({ op: 'node.add', node });
        if (position) apply({ op: 'position.set', view: viewKey, id: node.id, value: position });
        if (styleOverride) apply({ op: 'style.override.set', id: node.id, value: styleOverride });
        added.push(node);
      }
      for (const meta of edges) {
        const { edge, route, styleOverride } = normalizeX6Edge(meta);
        apply({ op: 'edge.add', edge });
        if (route) apply({ op: 'route.set', view: viewKey, id: edge.id, value: route });
        if (styleOverride) apply({ op: 'style.override.set', id: edge.id, value: styleOverride });
        added.push(edge);
      }
    });
    return added;
  };

  const getCellById = (id: ElementId): TopoCellRecord | null => {
    const n = engine.state.getNode(id);
    if (n) return n as NodeRecord;
    const e = engine.state.getEdge(id);
    if (e) return e as EdgeRecord;
    return null;
  };

  const removeCells = (ids: readonly ElementId[]): TopoCellRecord[] => {
    const removed: TopoCellRecord[] = [];
    if (ids.length === 0) return removed;
    const idSet = new Set(ids);
    const edgesToRemove = new Set<ElementId>();
    const nodesToRemove: NodeRecord[] = [];

    for (const id of idSet) {
      const n = engine.state.getNode(id);
      if (n) {
        nodesToRemove.push(n as NodeRecord);
        for (const eid of engine.state.edgesOf(id, 'both')) edgesToRemove.add(eid);
      } else {
        const e = engine.state.getEdge(id);
        if (e) edgesToRemove.add(e.id);
      }
    }

    if (nodesToRemove.length === 0 && edgesToRemove.size === 0) return removed;
    runOps('x6:removeCells', (apply) => {
      for (const eid of edgesToRemove) {
        const e = engine.state.getEdge(eid);
        if (e) {
          apply({ op: 'edge.remove', id: eid });
          if (idSet.has(eid)) removed.push(e as EdgeRecord);
        }
      }
      for (const n of nodesToRemove) {
        apply({ op: 'node.remove', id: n.id });
        removed.push(n);
      }
    });
    return removed;
  };

  const getConnectedEdges = (nodeId: ElementId, options?: ConnectedEdgesOptions): EdgeRecord[] => {
    const inc = options?.incoming;
    const out = options?.outgoing;
    const dir = inc && !out ? 'in' : out && !inc ? 'out' : 'both';
    const eids = engine.state.edgesOf(nodeId, dir);
    const outEdges: EdgeRecord[] = [];
    for (const eid of eids) {
      const e = engine.state.getEdge(eid);
      if (e) outEdges.push(e as EdgeRecord);
    }
    return outEdges;
  };

  const getNeighbors = (nodeId: ElementId, options?: ConnectedEdgesOptions): NodeRecord[] => {
    const edges = getConnectedEdges(nodeId, options);
    const seen = new Set<ElementId>();
    const out: NodeRecord[] = [];
    for (const e of edges) {
      const otherId = e.source === nodeId ? e.target : e.source;
      if (otherId === nodeId || seen.has(otherId)) continue;
      seen.add(otherId);
      const n = engine.state.getNode(otherId);
      if (n) out.push(n as NodeRecord);
    }
    return out;
  };

  const walkDirected = (startId: ElementId, dir: 'in' | 'out'): NodeRecord[] => {
    const visited = new Set<ElementId>([startId]);
    const queue: ElementId[] = [startId];
    const result: NodeRecord[] = [];
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++]!;
      const edges = getConnectedEdges(cur, dir === 'in' ? { incoming: true } : { outgoing: true });
      for (const e of edges) {
        const nextId = dir === 'in' ? e.source : e.target;
        if (visited.has(nextId)) continue;
        visited.add(nextId);
        const n = engine.state.getNode(nextId);
        if (n) {
          result.push(n as NodeRecord);
          queue.push(nextId);
        }
      }
    }
    return result;
  };

  const getNodesInArea = (rect: Rect): NodeRecord[] => {
    const doc = engine.getDocument();
    const posMap = doc.views[doc.activeView]?.positions ?? {};
    return doc.graph.nodes.filter((n) => {
      const p = posMap[n.id];
      if (!p) return false;
      return p[0] >= rect.x && p[0] <= rect.x + rect.width && p[1] >= rect.y && p[1] <= rect.y + rect.height;
    });
  };

  const getNodesFromPoint = (x: number | Point, y?: number): NodeRecord[] => {
    const px = typeof x === 'number' ? x : x.x;
    const py = typeof x === 'number' ? (y ?? 0) : x.y;
    const doc = engine.getDocument();
    const posMap = doc.views[doc.activeView]?.positions ?? {};
    return doc.graph.nodes.filter((n) => {
      const p = posMap[n.id];
      if (!p) return false;
      const sz = n.attrs.size as { width?: number; height?: number } | undefined;
      const hw = (typeof sz?.width === 'number' ? sz.width : 164) * 0.5;
      const hh = (typeof sz?.height === 'number' ? sz.height : 64) * 0.5;
      return px >= p[0] - hw && px <= p[0] + hw && py >= p[1] - hh && py <= p[1] + hh;
    });
  };

  return {
    addNode: (meta) => addNodes([meta])[0]!,
    addNodes,
    removeNode: (id) => {
      const res = removeCells([id]);
      return res.length > 0 && 'groupId' in res[0]! ? (res[0] as NodeRecord) : null;
    },
    addEdge: (meta) => addEdges([meta])[0]!,
    addEdges,
    removeEdge: (id) => {
      const res = removeCells([id]);
      return res.length > 0 && 'source' in res[0]! ? (res[0] as EdgeRecord) : null;
    },
    addCell: (cell) => addCells([cell])[0]!,
    addCells,
    removeCell: (id) => removeCells([id])[0] ?? null,
    removeCells,
    clearCells() {
      const doc = engine.getDocument();
      const ids = [...doc.graph.edges.map((e) => e.id), ...doc.graph.nodes.map((n) => n.id)];
      if (ids.length > 0) removeCells(ids);
    },
    resetCells(cells) {
      const doc = engine.getDocument();
      const viewKey = engine.state.activeView;
      runOps('x6:resetCells', (apply) => {
        for (const e of doc.graph.edges) apply({ op: 'edge.remove', id: e.id });
        for (const n of doc.graph.nodes) apply({ op: 'node.remove', id: n.id });
        const nodes: X6NodeMetadata[] = [];
        const edges: X6EdgeMetadata[] = [];
        for (const c of cells) {
          if (isX6EdgeMetadata(c)) edges.push(c);
          else nodes.push(c);
        }
        for (const meta of nodes) {
          const { node, position, styleOverride } = normalizeX6Node(meta);
          apply({ op: 'node.add', node });
          if (position) apply({ op: 'position.set', view: viewKey, id: node.id, value: position });
          if (styleOverride) apply({ op: 'style.override.set', id: node.id, value: styleOverride });
        }
        for (const meta of edges) {
          const { edge, route, styleOverride } = normalizeX6Edge(meta);
          apply({ op: 'edge.add', edge });
          if (route) apply({ op: 'route.set', view: viewKey, id: edge.id, value: route });
          if (styleOverride) apply({ op: 'style.override.set', id: edge.id, value: styleOverride });
        }
      });
    },

    hasCell: (id) => Boolean(engine.state.getNode(id) || engine.state.getEdge(id)),
    getCellById,
    getCells: () => {
      const doc = engine.getDocument();
      return [...doc.graph.nodes, ...doc.graph.edges];
    },
    getCellCount: () => {
      const doc = engine.getDocument();
      return doc.graph.nodes.length + doc.graph.edges.length;
    },
    getNodes: () => [...engine.getDocument().graph.nodes],
    getEdges: () => [...engine.getDocument().graph.edges],
    isNode: (cellOrId) => {
      if (typeof cellOrId === 'string') return Boolean(engine.state.getNode(cellOrId));
      return Boolean(cellOrId && !('source' in cellOrId));
    },
    isEdge: (cellOrId) => {
      if (typeof cellOrId === 'string') return Boolean(engine.state.getEdge(cellOrId));
      return Boolean(cellOrId && 'source' in cellOrId);
    },
    getNodesInArea,
    getNodesFromPoint,
    wrapCell: (id) => createX6CellProxy(engine, id),
    wrapNode: (id) => createX6NodeProxy(engine, id),
    wrapEdge: (id) => createX6EdgeProxy(engine, id),

    getConnectedEdges,
    getIncomingEdges: (nodeId) => getConnectedEdges(nodeId, { incoming: true }),
    getOutgoingEdges: (nodeId) => getConnectedEdges(nodeId, { outgoing: true }),
    getNeighbors,
    getPredecessors: (nodeId) => walkDirected(nodeId, 'in'),
    getSuccessors: (nodeId) => walkDirected(nodeId, 'out'),
    getRootNodes: () => engine.getDocument().graph.nodes.filter((n) => engine.state.edgesOf(n.id, 'in').length === 0),
    getLeafNodes: () => engine.getDocument().graph.nodes.filter((n) => engine.state.edgesOf(n.id, 'out').length === 0),
    isRootNode: (nodeId) => Boolean(engine.state.getNode(nodeId) && engine.state.edgesOf(nodeId, 'in').length === 0),
    isLeafNode: (nodeId) => Boolean(engine.state.getNode(nodeId) && engine.state.edgesOf(nodeId, 'out').length === 0),
    isNeighbor: (nodeA, nodeB, opts) => getNeighbors(nodeA, opts).some((n) => n.id === nodeB),
    isPredecessor: (nodeA, nodeB) => walkDirected(nodeA, 'in').some((n) => n.id === nodeB),
    isSuccessor: (nodeA, nodeB) => walkDirected(nodeA, 'out').some((n) => n.id === nodeB),
    getShortestPath(sourceId, targetId, options) {
      if (!engine.state.getNode(sourceId) || !engine.state.getNode(targetId)) return [];
      if (sourceId === targetId) return [sourceId];
      const directed = options?.directed ?? false;
      const visited = new Set<ElementId>([sourceId]);
      const parent = new Map<ElementId, ElementId>();
      const queue: ElementId[] = [sourceId];
      let head = 0;
      while (head < queue.length) {
        const cur = queue[head++]!;
        const edges = getConnectedEdges(cur, directed ? { outgoing: true } : undefined);
        for (const e of edges) {
          const next = e.source === cur ? e.target : e.source;
          if (visited.has(next)) continue;
          visited.add(next);
          parent.set(next, cur);
          if (next === targetId) {
            const path: ElementId[] = [targetId];
            let p: ElementId | undefined = cur;
            while (p) {
              path.push(p);
              p = parent.get(p);
            }
            return path.reverse();
          }
          queue.push(next);
        }
      }
      return [];
    },

    fromJSON(data) {
      if (isTopoDocument(data)) {
        engine.load(data);
        return;
      }
      engine.load(fromX6JSON(data));
    },
    toJSON: () => toX6JSON(engine.getDocument()),
    batchUpdate(name, fn) {
      if (activeBatchApply) return fn();
      return engine.transaction(`batch:${name}`, (apply) => {
        activeBatchApply = apply;
        try {
          return fn();
        } finally {
          activeBatchApply = null;
        }
      });
    },

    select(ids) {
      const next = new Set(engine.selection.getIds());
      for (const id of toIdArray(ids)) next.add(id);
      engine.selection.set(Array.from(next));
    },
    unselect(ids) {
      const removeSet = new Set(toIdArray(ids));
      engine.selection.set(engine.selection.getIds().filter((id) => !removeSet.has(id)));
    },
    resetSelection(ids) {
      engine.selection.set(toIdArray(ids));
    },
    cleanSelection() {
      engine.selection.clear();
    },
    isSelected: (id) => engine.selection.getIds().includes(id),
    getSelectedCells: () =>
      engine.selection
        .getIds()
        .map(getCellById)
        .filter((c): c is TopoCellRecord => c !== null),
    getSelectedCellCount: () => engine.selection.getIds().length,

    undo() {
      engine.history.undo();
    },
    redo() {
      engine.history.redo();
    },
    canUndo: () => engine.history.canUndo,
    canRedo: () => engine.history.canRedo,
    cleanHistory() {
      engine.history.clear();
    },

    toFront(id) {
      engine.execute('element.setZOrder', { ids: [id], action: 'front' });
    },
    toBack(id) {
      engine.execute('element.setZOrder', { ids: [id], action: 'back' });
    },

    on: (event, handler) => engine.events.on(event, handler),
    off: (event, handler) => engine.events.off(event, handler),
    once: (event, handler) => engine.events.once(event, handler),
  };
}
