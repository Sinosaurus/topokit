import type {
  Attrs,
  AttrValue,
  BendPoint,
  EdgeLabelSpec,
  EdgeRecord,
  EdgeRouteOverride,
  ElementId,
  NodeRecord,
  Point,
  PortRecord,
  Rect,
  Size,
  StyleProps,
  TopoEngineInstance,
} from '@kaiyangjs/core';
import {
  edgeRecordToX6,
  nodeRecordToX6,
  normalizeX6Edge,
  normalizeX6Node,
  type X6EdgeEndpoint,
  type X6EdgeLabelMetadata,
  type X6EdgeMetadata,
  type X6NodeMetadata,
  type X6PortItem,
} from './x6-protocol';

export interface X6CellProxy {
  readonly id: ElementId;
  readonly shape: string;
  isNode(): this is X6NodeProxy;
  isEdge(): this is X6EdgeProxy;
  getData(): Record<string, unknown>;
  setData(data: Record<string, unknown>, options?: { overwrite?: boolean }): this;
  attr(): Record<string, unknown>;
  attr<T = unknown>(path: string): T | undefined;
  attr(path: string, value: unknown): this;
  setAttrs(attrs: Record<string, unknown>): this;
  prop(path?: string): unknown;
  prop(path: string, value: unknown): this;
  getZIndex(): number | undefined;
  setZIndex(zIndex: number): this;
  toFront(): this;
  toBack(): this;
  getParentId(): ElementId | null;
  remove(): void;
  toJSON(): X6NodeMetadata | X6EdgeMetadata;
}

export interface X6NodeProxy extends X6CellProxy {
  position(): Point;
  position(x: number, y: number): this;
  getPosition(): Point;
  setPosition(x: number | Point, y?: number): this;
  translate(tx: number, ty: number): this;
  size(): Size;
  size(width: number, height: number): this;
  getSize(): Size;
  setSize(width: number | Size, height?: number): this;
  resize(width: number, height: number): this;
  getBBox(): Rect;
  getLabel(): string | undefined;
  setLabel(label: string): this;
  getPorts(): PortRecord[];
  addPort(port: PortRecord | X6PortItem): this;
  removePort(portId: string): this;
  toJSON(): X6NodeMetadata;
}

export interface X6EdgeProxy extends X6CellProxy {
  getSource(): X6EdgeEndpoint;
  getTarget(): X6EdgeEndpoint;
  getSourceCellId(): ElementId;
  getTargetCellId(): ElementId;
  setSource(endpoint: X6EdgeEndpoint): this;
  setTarget(endpoint: X6EdgeEndpoint): this;
  getVertices(): Point[];
  setVertices(vertices: Point[]): this;
  insertVertex(vertex: Point, index?: number): this;
  removeVertexAt(index: number): this;
  getLabels(): EdgeLabelSpec[];
  setLabels(labels: Array<string | X6EdgeLabelMetadata>): this;
  appendLabel(label: string | X6EdgeLabelMetadata): this;
  removeLabelAt(index: number): this;
  getRouter(): string | undefined;
  setRouter(router: string | { name: string; args?: Record<string, unknown> } | null): this;
  getConnector(): string | { name: string; args?: Record<string, unknown> } | undefined;
  setConnector(connector: string | { name: string; args?: Record<string, unknown> } | null): this;
  toJSON(): X6EdgeMetadata;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function mapPathToStyleProp(path: string, value: unknown): { style?: StyleProps; label?: string } {
  const style: StyleProps = {};
  if (path === 'body/fill' && typeof value === 'string') style.fill = { literal: value };
  else if (path === 'body/stroke' && typeof value === 'string') style.stroke = { literal: value };
  else if (path === 'body/strokeWidth' && typeof value === 'number') style.strokeWidth = { literal: value };
  else if (path === 'body/rx' && typeof value === 'number') style['primitive.bg.radius'] = { literal: value };
  else if ((path === 'label/fill' || path === 'text/fill') && typeof value === 'string')
    style.textColor = { literal: value };
  else if ((path === 'label/fontSize' || path === 'text/fontSize') && typeof value === 'number') {
    style['primitive.title.fontSize'] = { literal: value };
  } else if ((path === 'label/text' || path === 'text/text') && typeof value === 'string') {
    return { label: value };
  } else if (path === 'line/stroke' && typeof value === 'string') style.edgeColor = { literal: value };
  else if (path === 'line/strokeWidth' && typeof value === 'number') style.edgeWidth = { literal: value };
  else if (path === 'line/strokeDasharray' && (typeof value === 'string' || typeof value === 'number')) {
    style.edgeDash = { literal: String(value) };
  } else if (path === 'line/sourceMarker' && typeof value === 'string') {
    style.arrowSource = { literal: value };
  } else if (path === 'line/targetMarker' && typeof value === 'string') {
    style.arrowTarget = { literal: value };
  }
  return Object.keys(style).length > 0 ? { style } : {};
}

function readStyleValue(engine: TopoEngineInstance, id: ElementId, path: string): unknown {
  const ov = engine.getDocument().styles.overrides[id];
  const unwrap = (v: unknown) => (isRecord(v) && 'literal' in v ? v.literal : v);
  if (path === 'body/fill') return unwrap(ov?.fill);
  if (path === 'body/stroke') return unwrap(ov?.stroke);
  if (path === 'body/strokeWidth') return unwrap(ov?.strokeWidth);
  if (path === 'body/rx') return unwrap(ov?.['primitive.bg.radius']);
  if (path === 'label/fill' || path === 'text/fill') return unwrap(ov?.textColor);
  if (path === 'label/fontSize' || path === 'text/fontSize') return unwrap(ov?.['primitive.title.fontSize']);
  if (path === 'label/text' || path === 'text/text') {
    return engine.state.getNode(id)?.label ?? engine.state.getEdge(id)?.label;
  }
  if (path === 'line/stroke') return unwrap(ov?.edgeColor);
  if (path === 'line/strokeWidth') return unwrap(ov?.edgeWidth);
  if (path === 'line/strokeDasharray') return unwrap(ov?.edgeDash);
  if (path === 'line/sourceMarker') return unwrap(ov?.arrowSource);
  if (path === 'line/targetMarker') return unwrap(ov?.arrowTarget);
  return undefined;
}

export function createX6NodeProxy(engine: TopoEngineInstance, id: ElementId): X6NodeProxy | null {
  if (!engine.state.getNode(id)) return null;

  const getRecord = (): NodeRecord => {
    const n = engine.state.getNode(id);
    if (!n) throw new Error(`Node "${id}" no longer exists`);
    return n as NodeRecord;
  };

  const getPosition = (): Point => {
    const doc = engine.getDocument();
    const pos = doc.views[doc.activeView]?.positions[id];
    return pos ? { x: pos[0], y: pos[1] } : { x: 0, y: 0 };
  };

  const setPosition = (x: number | Point, y?: number): X6NodeProxy => {
    const px = typeof x === 'number' ? x : x.x;
    const py = typeof x === 'number' ? (y ?? 0) : x.y;
    engine.execute('node.setPosition', { positions: [{ id, value: [px, py] }] });
    return proxy;
  };

  const getSize = (): Size => {
    const sz = getRecord().attrs.size;
    if (isRecord(sz)) {
      return {
        width: typeof sz.width === 'number' ? sz.width : 164,
        height: typeof sz.height === 'number' ? sz.height : 64,
      };
    }
    return { width: 164, height: 64 };
  };

  const setSize = (width: number | Size, height?: number): X6NodeProxy => {
    const w = typeof width === 'number' ? width : width.width;
    const h = typeof width === 'number' ? (height ?? getSize().height) : width.height;
    const cur = getRecord();
    const nextAttrs: Attrs = { ...cur.attrs, size: { width: w, height: h } };
    engine.transaction('x6:node.setSize', (apply) => {
      apply({ op: 'node.update', id, patch: { attrs: nextAttrs } });
    });
    return proxy;
  };

  const setAttrs = (attrs: Record<string, unknown>): X6NodeProxy => {
    const { node, styleOverride } = normalizeX6Node({ id, attrs });
    const cur = getRecord();
    engine.transaction('x6:node.setAttrs', (apply) => {
      const mergedAttrs: Attrs = { ...cur.attrs, ...node.attrs };
      apply({
        op: 'node.update',
        id,
        patch: {
          attrs: mergedAttrs,
          ...(node.label !== undefined ? { label: node.label } : {}),
        },
      });
      if (styleOverride) {
        const prev = engine.getDocument().styles.overrides[id] ?? {};
        apply({ op: 'style.override.set', id, value: { ...prev, ...styleOverride } });
      }
    });
    return proxy;
  };

  function attr(): Record<string, unknown>;
  function attr<T = unknown>(path: string): T | undefined;
  function attr(path: string, value: unknown): X6NodeProxy;
  function attr(path?: string, value?: unknown): unknown {
    if (path === undefined) return { ...getRecord().attrs };
    if (arguments.length === 1) {
      const styleVal = readStyleValue(engine, id, path);
      if (styleVal !== undefined) return styleVal;
      return getRecord().attrs[path];
    }
    const mapped = mapPathToStyleProp(path, value);
    if (mapped.label !== undefined) {
      proxy.setLabel(mapped.label);
    } else if (mapped.style) {
      engine.execute('style.setOverride', { ids: [id], props: mapped.style, merge: true });
    } else {
      const cur = getRecord();
      engine.transaction('x6:node.attr', (apply) => {
        apply({ op: 'node.update', id, patch: { attrs: { ...cur.attrs, [path]: value as AttrValue } } });
      });
    }
    return proxy;
  }

  function position(): Point;
  function position(x: number, y: number): X6NodeProxy;
  function position(x?: number, y?: number): Point | X6NodeProxy {
    if (x === undefined) return getPosition();
    return setPosition(x, y);
  }

  function size(): Size;
  function size(width: number, height: number): X6NodeProxy;
  function size(width?: number, height?: number): Size | X6NodeProxy {
    if (width === undefined) return getSize();
    return setSize(width, height);
  }

  function prop(path?: string): unknown;
  function prop(path: string, value: unknown): X6NodeProxy;
  function prop(path?: string, value?: unknown): unknown {
    if (path === undefined) return proxy.toJSON();
    if (arguments.length === 1) {
      if (path === 'position') return getPosition();
      if (path === 'size') return getSize();
      if (path === 'label') return getRecord().label;
      if (path === 'zIndex') return getRecord().zIndex;
      if (path === 'data') return proxy.getData();
      if (path === 'shape') return getRecord().type;
      return getRecord().attrs[path];
    }
    if (path === 'position' && isRecord(value)) return setPosition(value as unknown as Point);
    if (path === 'size' && isRecord(value)) return setSize(value as unknown as Size);
    if (path === 'label' && typeof value === 'string') return proxy.setLabel(value);
    if (path === 'zIndex' && typeof value === 'number') return proxy.setZIndex(value);
    if (path === 'data' && isRecord(value)) return proxy.setData(value);
    const cur = getRecord();
    engine.transaction('x6:node.prop', (apply) => {
      apply({ op: 'node.update', id, patch: { attrs: { ...cur.attrs, [path]: value as AttrValue } } });
    });
    return proxy;
  }

  const proxy: X6NodeProxy = {
    get id() {
      return id;
    },
    get shape() {
      return getRecord().type;
    },
    isNode: (): this is X6NodeProxy => true,
    isEdge: (): this is X6EdgeProxy => false,
    getData: () => ({ ...getRecord().attrs }),
    setData(data, options) {
      const cur = getRecord();
      const nextAttrs: Attrs = options?.overwrite
        ? {
            ...(cur.attrs.size !== undefined && !('size' in data) ? { size: cur.attrs.size } : {}),
            ...(data as Attrs),
          }
        : { ...cur.attrs, ...(data as Attrs) };
      engine.transaction('x6:node.setData', (apply) => {
        apply({ op: 'node.update', id, patch: { attrs: nextAttrs } });
      });
      return proxy;
    },
    attr,
    setAttrs,
    prop,
    getZIndex: () => getRecord().zIndex,
    setZIndex(zIndex) {
      engine.transaction('x6:node.setZIndex', (apply) => {
        apply({ op: 'node.update', id, patch: { zIndex } });
      });
      return proxy;
    },
    toFront() {
      engine.execute('element.setZOrder', { ids: [id], action: 'front' });
      return proxy;
    },
    toBack() {
      engine.execute('element.setZOrder', { ids: [id], action: 'back' });
      return proxy;
    },
    getParentId: () => getRecord().groupId,
    remove() {
      engine.execute('graph.applyPatch', { removeNodes: [id], cascade: 'remove-edges', attrsMerge: 'shallow-merge' });
    },
    position,
    getPosition,
    setPosition,
    translate(tx, ty) {
      const p = getPosition();
      return setPosition(p.x + tx, p.y + ty);
    },
    size,
    getSize,
    setSize,
    resize: (w, h) => setSize(w, h),
    getBBox() {
      const p = getPosition();
      const s = getSize();
      return { x: p.x - s.width * 0.5, y: p.y - s.height * 0.5, width: s.width, height: s.height };
    },
    getLabel: () => getRecord().label,
    setLabel(label) {
      engine.transaction('x6:node.setLabel', (apply) => {
        apply({ op: 'node.update', id, patch: { label } });
      });
      return proxy;
    },
    getPorts: () => [...(getRecord().ports ?? [])],
    addPort(port) {
      const cur = getRecord();
      const norm = normalizeX6Node({ id, ports: { items: [port as X6PortItem] } }).node.ports?.[0];
      if (!norm) return proxy;
      const nextPorts = [...(cur.ports ?? []).filter((p) => p.id !== norm.id), norm];
      engine.transaction('x6:node.addPort', (apply) => {
        apply({ op: 'node.update', id, patch: { ports: nextPorts } });
      });
      return proxy;
    },
    removePort(portId) {
      const cur = getRecord();
      const nextPorts = (cur.ports ?? []).filter((p) => p.id !== portId);
      engine.transaction('x6:node.removePort', (apply) => {
        apply({ op: 'node.update', id, patch: { ports: nextPorts } });
      });
      return proxy;
    },
    toJSON: () => nodeRecordToX6(getRecord(), engine.getDocument()),
  };

  return proxy;
}

export function createX6EdgeProxy(engine: TopoEngineInstance, id: ElementId): X6EdgeProxy | null {
  if (!engine.state.getEdge(id)) return null;

  const getRecord = (): EdgeRecord => {
    const e = engine.state.getEdge(id);
    if (!e) throw new Error(`Edge "${id}" no longer exists`);
    return e as EdgeRecord;
  };

  const setAttrs = (attrs: Record<string, unknown>): X6EdgeProxy => {
    const cur = getRecord();
    const { edge, styleOverride } = normalizeX6Edge({
      id,
      source: cur.source,
      target: cur.target,
      attrs,
    });
    engine.transaction('x6:edge.setAttrs', (apply) => {
      apply({ op: 'edge.update', id, patch: { attrs: { ...cur.attrs, ...edge.attrs } } });
      if (styleOverride) {
        const prev = engine.getDocument().styles.overrides[id] ?? {};
        apply({ op: 'style.override.set', id, value: { ...prev, ...styleOverride } });
      }
    });
    return proxy;
  };

  function attr(): Record<string, unknown>;
  function attr<T = unknown>(path: string): T | undefined;
  function attr(path: string, value: unknown): X6EdgeProxy;
  function attr(path?: string, value?: unknown): unknown {
    if (path === undefined) return { ...getRecord().attrs };
    if (arguments.length === 1) {
      const styleVal = readStyleValue(engine, id, path);
      if (styleVal !== undefined) return styleVal;
      return getRecord().attrs[path];
    }
    const mapped = mapPathToStyleProp(path, value);
    if (mapped.label !== undefined) {
      engine.transaction('x6:edge.setLabel', (apply) => {
        apply({ op: 'edge.update', id, patch: { label: mapped.label } });
      });
    } else if (mapped.style) {
      engine.execute('style.setOverride', { ids: [id], props: mapped.style, merge: true });
    } else {
      const cur = getRecord();
      engine.transaction('x6:edge.attr', (apply) => {
        apply({ op: 'edge.update', id, patch: { attrs: { ...cur.attrs, [path]: value as AttrValue } } });
      });
    }
    return proxy;
  }

  function prop(path?: string): unknown;
  function prop(path: string, value: unknown): X6EdgeProxy;
  function prop(path?: string, value?: unknown): unknown {
    if (path === undefined) return proxy.toJSON();
    if (arguments.length === 1) {
      if (path === 'source') return proxy.getSource();
      if (path === 'target') return proxy.getTarget();
      if (path === 'vertices') return proxy.getVertices();
      if (path === 'labels') return proxy.getLabels();
      if (path === 'zIndex') return getRecord().zIndex;
      if (path === 'data') return proxy.getData();
      return getRecord().attrs[path];
    }
    if (path === 'source') return proxy.setSource(value as X6EdgeEndpoint);
    if (path === 'target') return proxy.setTarget(value as X6EdgeEndpoint);
    if (path === 'vertices' && Array.isArray(value)) return proxy.setVertices(value as Point[]);
    if (path === 'labels' && Array.isArray(value)) return proxy.setLabels(value as Array<string | X6EdgeLabelMetadata>);
    if (path === 'zIndex' && typeof value === 'number') return proxy.setZIndex(value);
    if (path === 'data' && isRecord(value)) return proxy.setData(value);
    const cur = getRecord();
    engine.transaction('x6:edge.prop', (apply) => {
      apply({ op: 'edge.update', id, patch: { attrs: { ...cur.attrs, [path]: value as AttrValue } } });
    });
    return proxy;
  }

  const getVertices = (): Point[] => {
    const doc = engine.getDocument();
    const route = doc.views[doc.activeView]?.edgeRoutes?.[id];
    return route?.bends?.filter((b) => b.absolute).map((b) => ({ x: b.absolute!.x, y: b.absolute!.y })) ?? [];
  };

  const setVertices = (vertices: Point[]): X6EdgeProxy => {
    const route: EdgeRouteOverride | null =
      vertices.length === 0
        ? null
        : {
            mode: 'manual-bends',
            bends: vertices.map<BendPoint>((v) => ({
              t: 0,
              n: 0,
              absolute: { x: v.x, y: v.y },
              smooth: false,
            })),
          };
    engine.execute('edge.setRoute', { edgeId: id, route });
    return proxy;
  };

  const getLabels = (): EdgeLabelSpec[] => {
    const cur = getRecord();
    if (Array.isArray(cur.attrs.labels)) return [...(cur.attrs.labels as unknown as EdgeLabelSpec[])];
    return cur.label ? [{ text: cur.label }] : [];
  };

  const setLabels = (labels: Array<string | X6EdgeLabelMetadata>): X6EdgeProxy => {
    const cur = getRecord();
    const { edge } = normalizeX6Edge({
      id,
      source: cur.source,
      target: cur.target,
      labels,
    });
    engine.transaction('x6:edge.setLabels', (apply) => {
      const nextAttrs: Attrs = { ...cur.attrs };
      if (edge.attrs.labels !== undefined) nextAttrs.labels = edge.attrs.labels;
      else delete nextAttrs.labels;
      apply({
        op: 'edge.update',
        id,
        patch: { attrs: nextAttrs, label: edge.label },
      });
    });
    return proxy;
  };

  const proxy: X6EdgeProxy = {
    get id() {
      return id;
    },
    get shape() {
      return getRecord().type;
    },
    isNode: (): this is X6NodeProxy => false,
    isEdge: (): this is X6EdgeProxy => true,
    getData: () => ({ ...getRecord().attrs }),
    setData(data, options) {
      const cur = getRecord();
      const nextAttrs: Attrs = options?.overwrite
        ? {
            ...(cur.attrs.labels !== undefined && !('labels' in data) ? { labels: cur.attrs.labels } : {}),
            ...(data as Attrs),
          }
        : { ...cur.attrs, ...(data as Attrs) };
      engine.transaction('x6:edge.setData', (apply) => {
        apply({ op: 'edge.update', id, patch: { attrs: nextAttrs } });
      });
      return proxy;
    },
    attr,
    setAttrs,
    prop,
    getZIndex: () => getRecord().zIndex,
    setZIndex(zIndex) {
      engine.transaction('x6:edge.setZIndex', (apply) => {
        apply({ op: 'edge.update', id, patch: { zIndex } });
      });
      return proxy;
    },
    toFront() {
      engine.execute('element.setZOrder', { ids: [id], action: 'front' });
      return proxy;
    },
    toBack() {
      engine.execute('element.setZOrder', { ids: [id], action: 'back' });
      return proxy;
    },
    getParentId: () => null,
    remove() {
      engine.execute('graph.applyPatch', { removeEdges: [id], cascade: 'remove-edges', attrsMerge: 'shallow-merge' });
    },
    getSource() {
      const e = getRecord();
      return e.sourcePort ? { cell: e.source, port: e.sourcePort } : e.source;
    },
    getTarget() {
      const e = getRecord();
      return e.targetPort ? { cell: e.target, port: e.targetPort } : e.target;
    },
    getSourceCellId: () => getRecord().source,
    getTargetCellId: () => getRecord().target,
    setSource(endpoint) {
      const nodeId = typeof endpoint === 'string' ? endpoint : endpoint.cell;
      const port = typeof endpoint === 'object' ? endpoint.port : undefined;
      engine.execute('edge.reconnect', { edgeId: id, end: 'source', nodeId, port });
      return proxy;
    },
    setTarget(endpoint) {
      const nodeId = typeof endpoint === 'string' ? endpoint : endpoint.cell;
      const port = typeof endpoint === 'object' ? endpoint.port : undefined;
      engine.execute('edge.reconnect', { edgeId: id, end: 'target', nodeId, port });
      return proxy;
    },
    getVertices,
    setVertices,
    insertVertex(vertex, index) {
      const list = getVertices();
      if (index === undefined || index >= list.length) list.push(vertex);
      else list.splice(Math.max(0, index), 0, vertex);
      return setVertices(list);
    },
    removeVertexAt(index) {
      const list = getVertices();
      if (index >= 0 && index < list.length) {
        list.splice(index, 1);
        setVertices(list);
      }
      return proxy;
    },
    getLabels,
    setLabels,
    appendLabel(label) {
      const existing = getLabels();
      return setLabels([...existing, label]);
    },
    removeLabelAt(index) {
      const existing = getLabels();
      if (index >= 0 && index < existing.length) {
        existing.splice(index, 1);
        setLabels(existing);
      }
      return proxy;
    },
    getRouter: () => {
      const mode = engine.getDocument().views[engine.state.activeView]?.edgeRoutes?.[id]?.mode;
      if (mode === 'orthogonal') return 'manhattan';
      if (mode === 'straight') return 'normal';
      return mode;
    },
    setRouter(router) {
      const cur = getRecord();
      if (router === null) {
        engine.execute('edge.setRoute', { edgeId: id, route: null });
        return proxy;
      }
      const { route } = normalizeX6Edge({ id, source: cur.source, target: cur.target, router });
      engine.execute('edge.setRoute', { edgeId: id, route: route ?? null });
      return proxy;
    },
    getConnector: () => {
      const r = engine.getDocument().views[engine.state.activeView]?.edgeRoutes?.[id];
      if (!r) return undefined;
      if (r.mode === 'auto-curve') return 'smooth';
      if (r.cornerRadius) return { name: 'rounded', args: { radius: r.cornerRadius } };
      return 'normal';
    },
    setConnector(connector) {
      const cur = getRecord();
      if (connector === null) {
        engine.execute('edge.setRoute', { edgeId: id, route: null });
        return proxy;
      }
      const { route } = normalizeX6Edge({ id, source: cur.source, target: cur.target, connector });
      engine.execute('edge.setRoute', { edgeId: id, route: route ?? null });
      return proxy;
    },
    toJSON: () => edgeRecordToX6(getRecord(), engine.getDocument()),
  };

  return proxy;
}

export function createX6CellProxy(engine: TopoEngineInstance, id: ElementId): X6NodeProxy | X6EdgeProxy | null {
  return createX6NodeProxy(engine, id) ?? createX6EdgeProxy(engine, id);
}
