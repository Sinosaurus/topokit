import type { ElementId, Point, TopoEngineInstance } from '@kaiyangjs/core';
import { createX6GraphAdapter, type X6GraphAdapter } from './protocol-adapter';

export interface X6ZoomOptions {
  absolute?: boolean;
  minScale?: number;
  maxScale?: number;
  animate?: boolean;
  durationMs?: number;
}

export interface X6ZoomToFitOptions {
  padding?: number;
  minScale?: number;
  maxScale?: number;
  animate?: boolean;
  durationMs?: number;
}

/**
 * 与 `<TopoView ref="topoRef" />` 暴露实例兼容的最小接口（零 Vue 依赖）。
 */
export interface TopoViewAdapterTarget {
  readonly engine: TopoEngineInstance | null;
  fitView(opts?: {
    padding?: number;
    minZoom?: number;
    maxZoom?: number;
    animate?: boolean;
    durationMs?: number;
  }): void;
  focusNode(nodeId: ElementId, targetZoom?: number, opts?: { animate?: boolean; durationMs?: number }): void;
  setCamera(next: { tx?: number; ty?: number; zoom?: number }, opts?: { animate?: boolean; durationMs?: number }): void;
  zoomToCenter(targetZoom: number, opts?: { animate?: boolean; durationMs?: number }): void;
  getSceneMetrics?(): { canvasWidth: number; canvasHeight: number } | null;
  worldToScreen?(pt: Point): Point;
  screenToWorld?(pt: Point): Point;
}

export interface TopoX6ViewAdapter extends X6GraphAdapter {
  zoom(): number;
  zoom(factor: number, options?: X6ZoomOptions): void;
  zoomTo(factor: number, options?: X6ZoomOptions): void;
  zoomToFit(options?: X6ZoomToFitOptions): void;
  translate(): { tx: number; ty: number };
  translate(tx: number, ty: number): void;
  translateBy(dx: number, dy: number): void;
  centerContent(options?: X6ZoomToFitOptions): void;
  centerPoint(x?: number, y?: number, options?: { animate?: boolean; durationMs?: number }): void;
  centerCell(cellOrId: ElementId | { id: ElementId }, options?: { animate?: boolean; durationMs?: number }): void;
  clientToLocal(x: number | Point, y?: number): Point;
  localToClient(x: number | Point, y?: number): Point;
}

function toPoint(x: number | Point, y?: number): Point {
  return typeof x === 'number' ? { x, y: y ?? 0 } : x;
}

/**
 * 为 `<TopoView ref="topoRef" />` 创建独立的 AntV X6 视图 + 图模型组合适配器。
 */
export function createX6ViewAdapter(view: TopoViewAdapterTarget): TopoX6ViewAdapter {
  const engine = view.engine;
  if (!engine) {
    throw new Error('[topo-adapter-x6] TopoView engine is not ready yet. Call createX6ViewAdapter after @ready.');
  }
  const graph = createX6GraphAdapter(engine);

  function zoom(): number;
  function zoom(factor: number, options?: X6ZoomOptions): void;
  function zoom(factor?: number, options?: X6ZoomOptions): number | void {
    const vp = engine!.viewport.getState();
    if (factor === undefined) return vp.zoom;
    const minS = options?.minScale ?? 0.08;
    const maxS = options?.maxScale ?? 6;
    const target = options?.absolute ? factor : vp.zoom + factor;
    const clamped = Math.max(minS, Math.min(maxS, target));
    view.zoomToCenter(clamped, options);
  }

  function translate(): { tx: number; ty: number };
  function translate(tx: number, ty: number): void;
  function translate(tx?: number, ty?: number): { tx: number; ty: number } | void {
    const vp = engine!.viewport.getState();
    if (tx === undefined) return { tx: vp.x, ty: vp.y };
    view.setCamera({ tx, ty: ty ?? vp.y });
  }

  return {
    ...graph,
    zoom,
    zoomTo(factor, options) {
      zoom(factor, { ...options, absolute: true });
    },
    zoomToFit(options) {
      view.fitView(
        options
          ? {
              padding: options.padding,
              minZoom: options.minScale,
              maxZoom: options.maxScale,
              animate: options.animate,
              durationMs: options.durationMs,
            }
          : undefined
      );
    },
    translate,
    translateBy(dx, dy) {
      const vp = engine.viewport.getState();
      view.setCamera({ tx: vp.x + dx, ty: vp.y + dy });
    },
    centerContent(options) {
      view.fitView(
        options
          ? {
              padding: options.padding,
              minZoom: options.minScale,
              maxZoom: options.maxScale,
              animate: options.animate,
              durationMs: options.durationMs,
            }
          : undefined
      );
    },
    centerPoint(x, y, options) {
      if (x === undefined || y === undefined) {
        view.fitView(options);
        return;
      }
      const vp = engine.viewport.getState();
      const metrics = view.getSceneMetrics?.();
      const cw = metrics?.canvasWidth ?? 0;
      const ch = metrics?.canvasHeight ?? 0;
      view.setCamera({ tx: cw * 0.5 - x * vp.zoom, ty: ch * 0.5 - y * vp.zoom }, options);
    },
    centerCell(cellOrId, options) {
      const id = typeof cellOrId === 'string' ? cellOrId : cellOrId.id;
      view.focusNode(id, undefined, options);
    },
    clientToLocal(x, y) {
      const pt = toPoint(x, y);
      if (view.screenToWorld) return view.screenToWorld(pt);
      const vp = engine.viewport.getState();
      const z = Math.max(vp.zoom, 1e-4);
      return { x: (pt.x - vp.x) / z, y: (pt.y - vp.y) / z };
    },
    localToClient(x, y) {
      const pt = toPoint(x, y);
      if (view.worldToScreen) return view.worldToScreen(pt);
      const vp = engine.viewport.getState();
      return { x: pt.x * vp.zoom + vp.x, y: pt.y * vp.zoom + vp.y };
    },
  };
}
