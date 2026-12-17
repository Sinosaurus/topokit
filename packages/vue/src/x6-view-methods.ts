import type { Ref, ShallowRef } from 'vue';
import type {
  ElementId,
  NodeRecord,
  Point,
  Rect,
  TopoEngineInstance,
  TopoX6GraphMethods,
} from '@nova-cbb/topo-core';
import type { HybridSpatialIndex } from '@nova-cbb/topo-scene';
import type { PickSnapshotResult } from './scene-builder';
import type { ViewportTransitionOptions } from './types';

export interface X6ZoomOptions {
  absolute?: boolean;
  minScale?: number;
  maxScale?: number;
  center?: Point;
}

export interface X6ZoomToFitOptions extends ViewportTransitionOptions {
  padding?: number;
  minScale?: number;
  maxScale?: number;
}

export interface TopoX6ViewMethods extends TopoX6GraphMethods {
  // ---- Viewport Zoom & Scale ----
  zoom(): number;
  zoom(factor: number, options?: X6ZoomOptions): void;
  zoomTo(factor: number, options?: { center?: Point }): void;
  zoomToFit(options?: X6ZoomToFitOptions): void;
  zoomToRect(rect: Rect, options?: X6ZoomToFitOptions): void;
  scale(): { sx: number; sy: number };
  scale(sx: number, sy?: number, ox?: number, oy?: number): void;

  // ---- Viewport Translate / Pan ----
  translate(): { tx: number; ty: number };
  translate(tx: number, ty: number): void;
  translateBy(dx: number, dy: number): void;

  // ---- Centering ----
  center(options?: ViewportTransitionOptions): void;
  centerContent(options?: ViewportTransitionOptions): void;
  centerPoint(x?: number | Point, y?: number, options?: ViewportTransitionOptions): void;
  centerCell(cellOrId: ElementId | { id: ElementId }, options?: ViewportTransitionOptions): void;

  // ---- Area / BBox ----
  getGraphArea(): Rect;
  getContentArea(): Rect;
  getContentBBox(): Rect;

  // ---- Coordinate Conversion ----
  clientToLocal(x: number | Point, y?: number): Point;
  localToClient(x: number | Point, y?: number): Point;
  pageToLocal(x: number | Point, y?: number): Point;
  localToPage(x: number | Point, y?: number): Point;
  graphToLocal(x: number | Point, y?: number): Point;
  localToGraph(x: number | Point, y?: number): Point;
}

export interface X6ViewMethodsDeps {
  engineRef: ShallowRef<TopoEngineInstance | null>;
  containerRef: Ref<HTMLDivElement | null>;
  canvasRef: Ref<HTMLCanvasElement | null>;
  cam: { tx: number; ty: number; zoom: number };
  setCamera: (next: { tx?: number; ty?: number; zoom?: number }, opts?: ViewportTransitionOptions) => void;
  zoomToCenter: (targetZoom: number, opts?: ViewportTransitionOptions) => void;
  fitView: (opts?: ViewportTransitionOptions) => void;
  focusNode: (targetId: ElementId, targetZoom?: number, opts?: ViewportTransitionOptions) => void;
  worldToScreen: (pt: Point) => Point;
  screenToWorld: (pt: Point) => Point;
  getStaticScene: (engine: TopoEngineInstance) => { snap: PickSnapshotResult };
  nodeSpatialIndex?: HybridSpatialIndex;
}

function parsePoint(x: number | Point, y?: number): Point {
  return typeof x === 'number' ? { x, y: y ?? 0 } : { x: x.x, y: x.y };
}

export function createX6ViewMethods(deps: X6ViewMethodsDeps): TopoX6ViewMethods {
  const {
    engineRef,
    containerRef,
    canvasRef,
    cam,
    setCamera,
    zoomToCenter,
    focusNode,
    worldToScreen,
    screenToWorld,
    getStaticScene,
    nodeSpatialIndex,
  } = deps;

  const requireEngine = (): TopoEngineInstance => {
    const eng = engineRef.value;
    if (!eng) throw new Error('TopoView engine is not mounted yet');
    return eng;
  };

  const getContainerSize = () => {
    const el = containerRef.value;
    return { width: el?.clientWidth || 800, height: el?.clientHeight || 600 };
  };

  const getCanvasRect = () => {
    const el = canvasRef.value ?? containerRef.value;
    if (!el) return { left: 0, top: 0, width: 800, height: 600 };
    return el.getBoundingClientRect();
  };

  const getContentArea = (): Rect => {
    const eng = engineRef.value;
    if (!eng) return { x: 0, y: 0, width: 0, height: 0 };
    const { snap } = getStaticScene(eng);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of snap.nodes) {
      minX = Math.min(minX, n.bounds.x);
      minY = Math.min(minY, n.bounds.y);
      maxX = Math.max(maxX, n.bounds.x + n.bounds.width);
      maxY = Math.max(maxY, n.bounds.y + n.bounds.height);
    }
    for (const g of snap.groups) {
      minX = Math.min(minX, g.frame.x);
      minY = Math.min(minY, g.frame.y);
      maxX = Math.max(maxX, g.frame.x + g.frame.width);
      maxY = Math.max(maxY, g.frame.y + g.frame.height);
    }
    if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
    return { x: minX, y: minY, width: Math.max(0, maxX - minX), height: Math.max(0, maxY - minY) };
  };

  const zoomToRect = (rect: Rect, options?: X6ZoomToFitOptions): void => {
    if (rect.width <= 0 || rect.height <= 0) return;
    const { width: cw, height: ch } = getContainerSize();
    const pad = options?.padding ?? 40;
    const minScale = options?.minScale ?? 0.08;
    const maxScale = options?.maxScale ?? 3.5;
    const availW = Math.max(1, cw - pad * 2);
    const availH = Math.max(1, ch - pad * 2);
    const nextZoom = Math.max(minScale, Math.min(maxScale, Math.min(availW / rect.width, availH / rect.height)));
    const cx = rect.x + rect.width * 0.5;
    const cy = rect.y + rect.height * 0.5;
    setCamera({ tx: cw * 0.5 - cx * nextZoom, ty: ch * 0.5 - cy * nextZoom, zoom: nextZoom }, options);
  };

  const zoomTo = (factor: number, options?: { center?: Point }): void => {
    const clamped = Math.max(0.08, Math.min(3.5, factor));
    if (options?.center) {
      const screenPt = worldToScreen(options.center);
      setCamera({
        tx: screenPt.x - options.center.x * clamped,
        ty: screenPt.y - options.center.y * clamped,
        zoom: clamped,
      });
      return;
    }
    zoomToCenter(clamped);
  };

  function zoom(): number;
  function zoom(factor: number, options?: X6ZoomOptions): void;
  function zoom(factor?: number, options?: X6ZoomOptions): number | void {
    if (factor === undefined) return cam.zoom;
    const raw = options?.absolute ? factor : cam.zoom + factor;
    const minS = options?.minScale ?? 0.08;
    const maxS = options?.maxScale ?? 3.5;
    const next = Math.max(minS, Math.min(maxS, raw));
    zoomTo(next, { center: options?.center });
  }

  function scale(): { sx: number; sy: number };
  function scale(sx: number, sy?: number, ox?: number, oy?: number): void;
  function scale(sx?: number, _sy?: number, ox?: number, oy?: number): { sx: number; sy: number } | void {
    if (sx === undefined) return { sx: cam.zoom, sy: cam.zoom };
    const center = ox !== undefined && oy !== undefined ? { x: ox, y: oy } : undefined;
    zoomTo(sx, { center });
  }

  function translate(): { tx: number; ty: number };
  function translate(tx: number, ty: number): void;
  function translate(tx?: number, ty?: number): { tx: number; ty: number } | void {
    if (tx === undefined || ty === undefined) return { tx: cam.tx, ty: cam.ty };
    setCamera({ tx, ty });
  }

  const translateBy = (dx: number, dy: number): void => {
    setCamera({ tx: cam.tx + dx, ty: cam.ty + dy });
  };

  const centerPoint = (x?: number | Point, y?: number, options?: ViewportTransitionOptions): void => {
    const { width: cw, height: ch } = getContainerSize();
    let target: Point;
    if (x === undefined) {
      const area = getContentArea();
      target = { x: area.x + area.width * 0.5, y: area.y + area.height * 0.5 };
    } else {
      target = parsePoint(x, y);
    }
    setCamera({ tx: cw * 0.5 - target.x * cam.zoom, ty: ch * 0.5 - target.y * cam.zoom }, options);
  };

  const centerContent = (options?: ViewportTransitionOptions): void => {
    const area = getContentArea();
    if (area.width === 0 && area.height === 0) return;
    centerPoint(area.x + area.width * 0.5, area.y + area.height * 0.5, options);
  };

  const clientToLocal = (x: number | Point, y?: number): Point => {
    const pt = parsePoint(x, y);
    const rect = getCanvasRect();
    return screenToWorld({ x: pt.x - rect.left, y: pt.y - rect.top });
  };

  const localToClient = (x: number | Point, y?: number): Point => {
    const pt = parsePoint(x, y);
    const rect = getCanvasRect();
    const s = worldToScreen(pt);
    return { x: s.x + rect.left, y: s.y + rect.top };
  };

  const pageToLocal = (x: number | Point, y?: number): Point => {
    const pt = parsePoint(x, y);
    const sx = typeof window !== 'undefined' ? window.scrollX : 0;
    const sy = typeof window !== 'undefined' ? window.scrollY : 0;
    return clientToLocal({ x: pt.x - sx, y: pt.y - sy });
  };

  const localToPage = (x: number | Point, y?: number): Point => {
    const c = localToClient(x, y);
    const sx = typeof window !== 'undefined' ? window.scrollX : 0;
    const sy = typeof window !== 'undefined' ? window.scrollY : 0;
    return { x: c.x + sx, y: c.y + sy };
  };

  return {
    // Viewport / Transform / Coordinate
    zoom,
    zoomTo,
    zoomToFit: options => {
      const area = getContentArea();
      if (area.width === 0 && area.height === 0) return;
      zoomToRect(area, { padding: options?.padding ?? 40, maxScale: options?.maxScale ?? 1.5, ...options });
    },
    zoomToRect,
    scale,
    translate,
    translateBy,
    center: options => centerContent(options),
    centerContent,
    centerPoint,
    centerCell: (cellOrId, options) => {
      const id = typeof cellOrId === 'string' ? cellOrId : cellOrId.id;
      focusNode(id, cam.zoom, options);
    },
    getGraphArea: () => {
      const { width: cw, height: ch } = getContainerSize();
      const tl = screenToWorld({ x: 0, y: 0 });
      const br = screenToWorld({ x: cw, y: ch });
      return { x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y };
    },
    getContentArea,
    getContentBBox: () => {
      const area = getContentArea();
      const tl = localToClient(area.x, area.y);
      const br = localToClient(area.x + area.width, area.y + area.height);
      return { x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y };
    },
    clientToLocal,
    localToClient,
    pageToLocal,
    localToPage,
    graphToLocal: (x, y) => screenToWorld(parsePoint(x, y)),
    localToGraph: (x, y) => worldToScreen(parsePoint(x, y)),

    // Delegate TopoX6GraphMethods to engineRef
    addNode: m => requireEngine().addNode(m),
    addNodes: ms => requireEngine().addNodes(ms),
    removeNode: id => requireEngine().removeNode(id),
    addEdge: m => requireEngine().addEdge(m),
    addEdges: ms => requireEngine().addEdges(ms),
    removeEdge: id => requireEngine().removeEdge(id),
    addCell: c => requireEngine().addCell(c),
    addCells: cs => requireEngine().addCells(cs),
    removeCell: id => requireEngine().removeCell(id),
    removeCells: ids => requireEngine().removeCells(ids),
    clearCells: () => requireEngine().clearCells(),
    resetCells: cs => requireEngine().resetCells(cs),
    hasCell: id => requireEngine().hasCell(id),
    getCellById: id => requireEngine().getCellById(id),
    getCells: () => requireEngine().getCells(),
    getCellCount: () => requireEngine().getCellCount(),
    getNodes: () => requireEngine().getNodes(),
    getEdges: () => requireEngine().getEdges(),
    isNode: c => requireEngine().isNode(c),
    isEdge: c => requireEngine().isEdge(c),
    getNodesInArea: r => {
      const eng = requireEngine();
      if (!nodeSpatialIndex) return eng.getNodesInArea(r);
      getStaticScene(eng);
      const hits = nodeSpatialIndex.search(r);
      const out: NodeRecord[] = [];
      for (const h of hits) {
        const n = eng.state.getNode(h.id);
        if (n) out.push(n as NodeRecord);
      }
      return out;
    },
    getNodesFromPoint: (x, y) => {
      const eng = requireEngine();
      if (!nodeSpatialIndex) return eng.getNodesFromPoint(x, y);
      const pt = parsePoint(x, y);
      const { snap } = getStaticScene(eng);
      const hits = nodeSpatialIndex.search({ x: pt.x - 1, y: pt.y - 1, width: 2, height: 2 });
      const out: NodeRecord[] = [];
      for (const h of hits) {
        const pickNode = snap.nodeById.get(h.id);
        if (
          pickNode &&
          pt.x >= pickNode.bounds.x &&
          pt.x <= pickNode.bounds.x + pickNode.bounds.width &&
          pt.y >= pickNode.bounds.y &&
          pt.y <= pickNode.bounds.y + pickNode.bounds.height
        ) {
          const n = eng.state.getNode(h.id);
          if (n) out.push(n as NodeRecord);
        }
      }
      return out;
    },
    wrapCell: id => requireEngine().wrapCell(id),
    wrapNode: id => requireEngine().wrapNode(id),
    wrapEdge: id => requireEngine().wrapEdge(id),
    getConnectedEdges: (id, opts) => requireEngine().getConnectedEdges(id, opts),
    getIncomingEdges: id => requireEngine().getIncomingEdges(id),
    getOutgoingEdges: id => requireEngine().getOutgoingEdges(id),
    getNeighbors: (id, opts) => requireEngine().getNeighbors(id, opts),
    getPredecessors: id => requireEngine().getPredecessors(id),
    getSuccessors: id => requireEngine().getSuccessors(id),
    getRootNodes: () => requireEngine().getRootNodes(),
    getLeafNodes: () => requireEngine().getLeafNodes(),
    isRootNode: id => requireEngine().isRootNode(id),
    isLeafNode: id => requireEngine().isLeafNode(id),
    isNeighbor: (a, b, opts) => requireEngine().isNeighbor(a, b, opts),
    isPredecessor: (a, b) => requireEngine().isPredecessor(a, b),
    isSuccessor: (a, b) => requireEngine().isSuccessor(a, b),
    getShortestPath: (s, t, opts) => requireEngine().getShortestPath(s, t, opts),
    fromJSON: d => requireEngine().fromJSON(d),
    toJSON: () => requireEngine().toJSON(),
    batchUpdate: (name, fn) => requireEngine().batchUpdate(name, fn),
    select: ids => requireEngine().select(ids),
    unselect: ids => requireEngine().unselect(ids),
    resetSelection: ids => requireEngine().resetSelection(ids),
    cleanSelection: () => requireEngine().cleanSelection(),
    isSelected: id => requireEngine().isSelected(id),
    getSelectedCells: () => requireEngine().getSelectedCells(),
    getSelectedCellCount: () => requireEngine().getSelectedCellCount(),
    undo: () => requireEngine().undo(),
    redo: () => requireEngine().redo(),
    canUndo: () => requireEngine().canUndo(),
    canRedo: () => requireEngine().canRedo(),
    cleanHistory: () => requireEngine().cleanHistory(),
    toFront: id => requireEngine().toFront(id),
    toBack: id => requireEngine().toBack(id),
    on: (ev, fn) => requireEngine().on(ev, fn),
    off: (ev, fn) => requireEngine().off(ev, fn),
    once: (ev, fn) => requireEngine().once(ev, fn),
  };
}
