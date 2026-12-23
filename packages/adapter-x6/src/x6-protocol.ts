import {
  TOPO_PROTOCOL_VERSION,
  VIEW_KEY_NONE,
  type Attrs,
  type AttrValue,
  type BendPoint,
  type EdgeLabelSpec,
  type EdgeLabelStyle,
  type EdgeRecord,
  type EdgeRouteOverride,
  type ElementId,
  type NodeRecord,
  type Point,
  type PortRecord,
  type StyleProps,
  type TopoDocument,
  type Vec2,
} from '@nova-cbb/topo-core';

function createEmptyDocument(): TopoDocument {
  const now = new Date().toISOString();
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'topo-x6-doc',
    meta: { title: 'Untitled Topology', createdAt: now, updatedAt: now, domainPacks: [], revision: 0 },
    graph: { attrsPolicy: 'collab', nodes: [], edges: [] },
    groups: [],
    zoneDimensions: [],
    activeView: VIEW_KEY_NONE,
    views: {
      [VIEW_KEY_NONE]: {
        viewKey: VIEW_KEY_NONE,
        positions: {},
        pinned: {},
        edgeRoutes: {},
        layoutSpec: {
          root: { algorithm: 'dagre' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 120,
            stability: 0.85,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: 1,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: false,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 6,
        },
      },
    },
    styles: { classes: [], classAssignments: {}, encodings: [], overrides: {} },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

export interface X6PortItem {
  id: string;
  group?: string;
  side?: PortRecord['side'];
  offset?: number;
  label?: string;
  args?: { x?: number; y?: number };
  attrs?: Attrs;
}

export interface X6PortsConfig {
  groups?: Record<string, { position?: string | { name?: string }; attrs?: Attrs }>;
  items?: X6PortItem[];
}

export interface X6NodeMetadata {
  id?: ElementId;
  /** X6 标准形态名，等价于 TopoKit 的 type（如 'device-card' / 'rect'） */
  shape?: string;
  /** TopoKit 原生模板类型名（与 shape 互通） */
  type?: string;
  x?: number;
  y?: number;
  position?: Point;
  width?: number;
  height?: number;
  size?: { width: number; height: number };
  label?: string;
  attrs?: Record<string, unknown>;
  /** 业务数据（合并进 attrs，导出时同步回填） */
  data?: Record<string, unknown>;
  ports?: PortRecord[] | X6PortsConfig;
  /** X6 父容器 ID，等价于 TopoKit 的 groupId */
  parent?: ElementId | null;
  groupId?: ElementId | null;
  zIndex?: number;
  visible?: boolean;
}

export type X6EdgeEndpoint = ElementId | { cell: ElementId; port?: string };

export interface X6EdgeLabelMetadata {
  id?: string;
  text?: string;
  position?: number | 'start' | 'center' | 'end' | { distance?: number; offset?: number | Point };
  offset?: number | Point;
  autoRotate?: boolean;
  rotation?: number;
  style?: EdgeLabelStyle;
  attrs?: {
    text?: { text?: string; fill?: string; fontSize?: number; fontWeight?: number | string };
    label?: { text?: string; fill?: string; fontSize?: number; fontWeight?: number | string };
    rect?: { fill?: string; stroke?: string; strokeWidth?: number; rx?: number; ry?: number };
    body?: { fill?: string; stroke?: string; strokeWidth?: number; rx?: number; ry?: number };
  };
}

export interface X6EdgeMetadata {
  id?: ElementId;
  /** X6 标准边形态名，等价于 TopoKit 的 type */
  shape?: string;
  type?: string;
  source: X6EdgeEndpoint;
  target: X6EdgeEndpoint;
  sourcePort?: string;
  targetPort?: string;
  directed?: boolean;
  label?: string;
  labels?: Array<string | X6EdgeLabelMetadata>;
  /** X6 路径拐点数组（世界坐标） */
  vertices?: Point[];
  /** X6 路由器配置：'manhattan' / 'orth' / 'metro' / 'normal' */
  router?: string | { name: string; args?: Record<string, unknown> };
  /** X6 连接器配置：'rounded' / 'smooth' / 'normal' */
  connector?: string | { name: string; args?: Record<string, unknown> };
  attrs?: Record<string, unknown>;
  data?: Record<string, unknown>;
  zIndex?: number;
}

export type X6CellMetadata = X6NodeMetadata | X6EdgeMetadata;

export interface X6GraphData {
  nodes?: X6NodeMetadata[];
  edges?: X6EdgeMetadata[];
  cells?: X6CellMetadata[];
}

export interface NormalizedX6NodeResult {
  node: NodeRecord;
  position?: Vec2;
  styleOverride?: StyleProps;
}

export interface NormalizedX6EdgeResult {
  edge: EdgeRecord;
  route?: EdgeRouteOverride;
  styleOverride?: StyleProps;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function isX6EdgeMetadata(cell: X6CellMetadata): cell is X6EdgeMetadata {
  return (
    isRecord(cell) && 'source' in cell && 'target' in cell && cell.source !== undefined && cell.target !== undefined
  );
}

function mapGroupToSide(group?: string): PortRecord['side'] {
  if (!group) return 'auto';
  const g = group.toLowerCase();
  if (g === 'top' || g === 't' || g === 'north') return 'top';
  if (g === 'right' || g === 'r' || g === 'east') return 'right';
  if (g === 'bottom' || g === 'b' || g === 'south') return 'bottom';
  if (g === 'left' || g === 'l' || g === 'west') return 'left';
  return 'auto';
}

function normalizeX6Ports(ports?: PortRecord[] | X6PortsConfig): PortRecord[] | undefined {
  if (!ports) return undefined;
  if (Array.isArray(ports)) {
    return ports.map((p) => ({
      id: p.id,
      side: p.side ?? 'auto',
      ...(p.offset !== undefined ? { offset: p.offset } : {}),
      ...(p.label !== undefined ? { label: p.label } : {}),
      ...(p.attrs ? { attrs: p.attrs } : {}),
    }));
  }
  if (isRecord(ports) && Array.isArray(ports.items)) {
    const groups = isRecord(ports.groups) ? ports.groups : undefined;
    return ports.items.map((item) => {
      const grpObj = item.group && groups ? groups[item.group] : undefined;
      const grpPos = isRecord(grpObj) ? grpObj.position : undefined;
      const grpPosName =
        typeof grpPos === 'string'
          ? grpPos
          : isRecord(grpPos) && typeof grpPos.name === 'string'
            ? grpPos.name
            : item.group;
      return {
        id: item.id,
        side: item.side ?? mapGroupToSide(grpPosName),
        ...(item.offset !== undefined ? { offset: item.offset } : {}),
        ...(item.label !== undefined ? { label: item.label } : {}),
        ...(item.attrs ? { attrs: item.attrs } : {}),
      };
    });
  }
  return undefined;
}

function normalizeMarker(raw: unknown): 'none' | 'triangle' | 'vee' | 'circle' | undefined {
  if (raw === null || raw === false || raw === 'none') return 'none';
  if (raw === 'circle' || raw === 'diamond') return 'circle';
  if (raw === 'vee' || raw === 'classic') return 'vee';
  if (raw === 'block' || raw === 'triangle') return 'triangle';
  if (isRecord(raw) && typeof raw.name === 'string') return normalizeMarker(raw.name);
  return undefined;
}

function normalizeX6Label(raw: string | X6EdgeLabelMetadata): EdgeLabelSpec | null {
  if (typeof raw === 'string') {
    const t = raw.trim();
    return t ? { text: t } : null;
  }
  if (!isRecord(raw)) return null;
  const meta = raw as X6EdgeLabelMetadata;
  const textNode = isRecord(meta.attrs?.label)
    ? meta.attrs.label
    : isRecord(meta.attrs?.text)
      ? meta.attrs.text
      : undefined;
  const rectNode = isRecord(meta.attrs?.rect)
    ? meta.attrs.rect
    : isRecord(meta.attrs?.body)
      ? meta.attrs.body
      : undefined;
  const text = (
    typeof meta.text === 'string' ? meta.text : typeof textNode?.text === 'string' ? textNode.text : ''
  ).trim();
  if (!text) return null;

  let position: EdgeLabelSpec['position'];
  let offset: EdgeLabelSpec['offset'] = meta.offset;
  if (
    typeof meta.position === 'number' ||
    meta.position === 'start' ||
    meta.position === 'center' ||
    meta.position === 'end'
  ) {
    position = meta.position;
  } else if (isRecord(meta.position)) {
    if (typeof meta.position.distance === 'number') position = meta.position.distance;
    if (meta.position.offset !== undefined) offset = meta.position.offset as number | Point;
  }

  const style: EdgeLabelStyle = { ...meta.style };
  if (typeof textNode?.fill === 'string' && !style.color) style.color = textNode.fill;
  if (typeof textNode?.fontSize === 'number' && style.fontSize === undefined) style.fontSize = textNode.fontSize;
  if (
    (typeof textNode?.fontWeight === 'number' || typeof textNode?.fontWeight === 'string') &&
    style.fontWeight === undefined
  ) {
    style.fontWeight = textNode.fontWeight;
  }
  if (typeof rectNode?.fill === 'string' && !style.background) style.background = rectNode.fill;
  if (typeof rectNode?.stroke === 'string' && !style.borderColor) style.borderColor = rectNode.stroke;
  if (typeof rectNode?.strokeWidth === 'number' && style.borderWidth === undefined)
    style.borderWidth = rectNode.strokeWidth;
  if (typeof rectNode?.rx === 'number' && style.borderRadius === undefined) style.borderRadius = rectNode.rx;
  if (typeof meta.autoRotate === 'boolean' && style.autoRotate === undefined) style.autoRotate = meta.autoRotate;
  if (typeof meta.rotation === 'number' && style.rotation === undefined) style.rotation = meta.rotation;

  return {
    ...(typeof meta.id === 'string' && meta.id ? { id: meta.id } : {}),
    text,
    ...(position !== undefined ? { position } : {}),
    ...(offset !== undefined ? { offset } : {}),
    ...(Object.keys(style).length > 0 ? { style } : {}),
  };
}

export function normalizeX6Node(meta: X6NodeMetadata, defaultType = 'device-card'): NormalizedX6NodeResult {
  const id = meta.id ?? genId('n');
  const type = meta.type ?? meta.shape ?? defaultType;
  const rawAttrs: Record<string, unknown> = isRecord(meta.attrs) ? { ...meta.attrs } : {};
  const bodyAttr = isRecord(rawAttrs.body) ? rawAttrs.body : undefined;
  const labelAttr = isRecord(rawAttrs.label) ? rawAttrs.label : isRecord(rawAttrs.text) ? rawAttrs.text : undefined;

  const mergedAttrs: Attrs = {};
  if (isRecord(meta.data)) {
    for (const [k, v] of Object.entries(meta.data)) mergedAttrs[k] = v as AttrValue;
  }
  for (const [k, v] of Object.entries(rawAttrs)) {
    if (k === 'body' || k === 'label' || k === 'text') continue;
    mergedAttrs[k] = v as AttrValue;
  }

  const width = meta.size?.width ?? meta.width;
  const height = meta.size?.height ?? meta.height;
  if (typeof width === 'number' || typeof height === 'number') {
    const prevSize = isRecord(mergedAttrs.size) ? mergedAttrs.size : {};
    mergedAttrs.size = {
      ...(typeof prevSize.width === 'number' ? { width: prevSize.width } : {}),
      ...(typeof prevSize.height === 'number' ? { height: prevSize.height } : {}),
      ...(typeof width === 'number' ? { width } : {}),
      ...(typeof height === 'number' ? { height } : {}),
    };
  }

  const label = meta.label ?? (typeof labelAttr?.text === 'string' ? labelAttr.text : undefined);

  const styleOverride: StyleProps = {};
  if (typeof bodyAttr?.fill === 'string') styleOverride.fill = { literal: bodyAttr.fill };
  if (typeof bodyAttr?.stroke === 'string') styleOverride.stroke = { literal: bodyAttr.stroke };
  if (typeof bodyAttr?.strokeWidth === 'number') styleOverride.strokeWidth = { literal: bodyAttr.strokeWidth };
  if (typeof bodyAttr?.rx === 'number') styleOverride['primitive.bg.radius'] = { literal: bodyAttr.rx };
  if (typeof labelAttr?.fill === 'string') styleOverride.textColor = { literal: labelAttr.fill };
  if (typeof labelAttr?.fontSize === 'number')
    styleOverride['primitive.title.fontSize'] = { literal: labelAttr.fontSize };

  const px = meta.position?.x ?? meta.x;
  const py = meta.position?.y ?? meta.y;
  const position: Vec2 | undefined =
    typeof px === 'number' && Number.isFinite(px) && typeof py === 'number' && Number.isFinite(py)
      ? [px, py]
      : undefined;

  const ports = normalizeX6Ports(meta.ports);
  const node: NodeRecord = {
    id,
    type,
    ...(label !== undefined ? { label } : {}),
    attrs: mergedAttrs,
    groupId: meta.groupId ?? meta.parent ?? null,
    ...(ports ? { ports } : {}),
    ...(typeof meta.zIndex === 'number' ? { zIndex: meta.zIndex } : {}),
    ...(meta.visible === false ? { visible: false } : {}),
  };

  return {
    node,
    position,
    ...(Object.keys(styleOverride).length > 0 ? { styleOverride } : {}),
  };
}

export function normalizeX6Edge(meta: X6EdgeMetadata, defaultType = 'physical-link'): NormalizedX6EdgeResult {
  const id = meta.id ?? genId('e');
  const type = meta.type ?? meta.shape ?? defaultType;
  const source = typeof meta.source === 'string' ? meta.source : meta.source.cell;
  const sourcePort = meta.sourcePort ?? (typeof meta.source === 'object' ? meta.source.port : undefined);
  const target = typeof meta.target === 'string' ? meta.target : meta.target.cell;
  const targetPort = meta.targetPort ?? (typeof meta.target === 'object' ? meta.target.port : undefined);

  const rawAttrs: Record<string, unknown> = isRecord(meta.attrs) ? { ...meta.attrs } : {};
  const lineAttr = isRecord(rawAttrs.line) ? rawAttrs.line : undefined;

  const mergedAttrs: Attrs = {};
  if (isRecord(meta.data)) {
    for (const [k, v] of Object.entries(meta.data)) mergedAttrs[k] = v as AttrValue;
  }
  for (const [k, v] of Object.entries(rawAttrs)) {
    if (k === 'line') continue;
    mergedAttrs[k] = v as AttrValue;
  }

  let label = meta.label;
  if (Array.isArray(meta.labels) && meta.labels.length > 0) {
    const normalized = meta.labels.map(normalizeX6Label).filter((x): x is EdgeLabelSpec => x !== null);
    if (normalized.length > 0) {
      mergedAttrs.labels = normalized as unknown as AttrValue;
      if (!label) label = normalized[0]!.text;
    }
  }

  const styleOverride: StyleProps = {};
  if (typeof lineAttr?.stroke === 'string') styleOverride.edgeColor = { literal: lineAttr.stroke };
  if (typeof lineAttr?.strokeWidth === 'number') styleOverride.edgeWidth = { literal: lineAttr.strokeWidth };
  if (typeof lineAttr?.strokeDasharray === 'string' || typeof lineAttr?.strokeDasharray === 'number') {
    styleOverride.edgeDash = { literal: String(lineAttr.strokeDasharray) };
  }
  const srcMarker = normalizeMarker(lineAttr?.sourceMarker);
  const tgtMarker = normalizeMarker(lineAttr?.targetMarker);
  if (srcMarker) styleOverride.arrowSource = { literal: srcMarker };
  if (tgtMarker) styleOverride.arrowTarget = { literal: tgtMarker };

  let route: EdgeRouteOverride | undefined;
  const routerName = typeof meta.router === 'string' ? meta.router : meta.router?.name;
  const connectorName = typeof meta.connector === 'string' ? meta.connector : meta.connector?.name;
  const connectorRadius =
    isRecord(meta.connector) && isRecord(meta.connector.args) && typeof meta.connector.args.radius === 'number'
      ? meta.connector.args.radius
      : undefined;

  if (Array.isArray(meta.vertices) && meta.vertices.length > 0) {
    const bends: BendPoint[] = meta.vertices.map((v) => ({
      t: 0,
      n: 0,
      absolute: { x: v.x, y: v.y },
      smooth: connectorName === 'smooth',
    }));
    route = { mode: 'manual-bends', bends };
  } else if (routerName === 'manhattan' || routerName === 'orth' || routerName === 'metro') {
    route = { mode: 'orthogonal', ...(connectorRadius !== undefined ? { cornerRadius: connectorRadius } : {}) };
  } else if (routerName === 'normal' || connectorName === 'normal') {
    route = { mode: 'straight' };
  } else if (connectorName === 'smooth') {
    route = { mode: 'auto-curve' };
  }

  const edge: EdgeRecord = {
    id,
    type,
    source,
    target,
    ...(sourcePort ? { sourcePort } : {}),
    ...(targetPort ? { targetPort } : {}),
    directed: meta.directed ?? (tgtMarker === 'none' ? false : true),
    ...(label !== undefined ? { label } : {}),
    attrs: mergedAttrs,
    ...(typeof meta.zIndex === 'number' ? { zIndex: meta.zIndex } : {}),
  };

  return {
    edge,
    route,
    ...(Object.keys(styleOverride).length > 0 ? { styleOverride } : {}),
  };
}

export function nodeRecordToX6(node: NodeRecord, doc: TopoDocument): X6NodeMetadata {
  const view = doc.views[doc.activeView];
  const pos = view?.positions[node.id];
  const sizeObj = isRecord(node.attrs.size) ? node.attrs.size : undefined;
  const width = typeof sizeObj?.width === 'number' ? sizeObj.width : undefined;
  const height = typeof sizeObj?.height === 'number' ? sizeObj.height : undefined;
  return {
    id: node.id,
    shape: node.type,
    type: node.type,
    ...(pos ? { x: pos[0], y: pos[1] } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...(node.label !== undefined ? { label: node.label } : {}),
    attrs: { ...node.attrs },
    data: { ...node.attrs },
    ...(node.ports ? { ports: node.ports.map((p) => ({ ...p })) } : {}),
    parent: node.groupId,
    groupId: node.groupId,
    ...(node.zIndex !== undefined ? { zIndex: node.zIndex } : {}),
    ...(node.visible === false ? { visible: false } : {}),
  };
}

export function edgeRecordToX6(edge: EdgeRecord, doc: TopoDocument): X6EdgeMetadata {
  const view = doc.views[doc.activeView];
  const route = view?.edgeRoutes?.[edge.id];
  const vertices = route?.bends?.filter((b) => b.absolute).map((b) => ({ x: b.absolute!.x, y: b.absolute!.y })) ?? [];
  const router = route?.mode === 'orthogonal' ? 'manhattan' : route?.mode === 'straight' ? 'normal' : undefined;
  const connector =
    route?.mode === 'auto-curve'
      ? 'smooth'
      : route?.cornerRadius
        ? { name: 'rounded', args: { radius: route.cornerRadius } }
        : undefined;
  const rawLabels = Array.isArray(edge.attrs.labels) ? (edge.attrs.labels as unknown as EdgeLabelSpec[]) : undefined;

  return {
    id: edge.id,
    shape: edge.type,
    type: edge.type,
    source: edge.sourcePort ? { cell: edge.source, port: edge.sourcePort } : edge.source,
    target: edge.targetPort ? { cell: edge.target, port: edge.targetPort } : edge.target,
    ...(edge.sourcePort ? { sourcePort: edge.sourcePort } : {}),
    ...(edge.targetPort ? { targetPort: edge.targetPort } : {}),
    directed: edge.directed,
    ...(edge.label !== undefined ? { label: edge.label } : {}),
    ...(rawLabels ? { labels: rawLabels } : {}),
    ...(vertices.length > 0 ? { vertices } : {}),
    ...(router ? { router } : {}),
    ...(connector ? { connector } : {}),
    attrs: { ...edge.attrs },
    data: { ...edge.attrs },
    ...(edge.zIndex !== undefined ? { zIndex: edge.zIndex } : {}),
  };
}

export function fromX6JSON(
  data: X6GraphData,
  options?: { title?: string; defaultNodeType?: string; defaultEdgeType?: string }
): TopoDocument {
  const doc = createEmptyDocument();
  if (options?.title) doc.meta.title = options.title;
  const view = doc.views[doc.activeView]!;
  const allCells: X6CellMetadata[] = [...(data.nodes ?? []), ...(data.edges ?? []), ...(data.cells ?? [])];

  const seenNodes = new Set<ElementId>();
  const seenEdges = new Set<ElementId>();

  for (const cell of allCells) {
    if (isX6EdgeMetadata(cell)) {
      const { edge, route, styleOverride } = normalizeX6Edge(cell, options?.defaultEdgeType);
      if (seenEdges.has(edge.id)) continue;
      seenEdges.add(edge.id);
      doc.graph.edges.push(edge);
      if (route) {
        view.edgeRoutes = view.edgeRoutes ?? {};
        view.edgeRoutes[edge.id] = route;
      }
      if (styleOverride) doc.styles.overrides[edge.id] = styleOverride;
    } else {
      const { node, position, styleOverride } = normalizeX6Node(cell, options?.defaultNodeType);
      if (seenNodes.has(node.id)) continue;
      seenNodes.add(node.id);
      doc.graph.nodes.push(node);
      if (position) view.positions[node.id] = position;
      if (styleOverride) doc.styles.overrides[node.id] = styleOverride;
    }
  }
  return doc;
}

export function toX6JSON(doc: TopoDocument): {
  cells: X6CellMetadata[];
  nodes: X6NodeMetadata[];
  edges: X6EdgeMetadata[];
} {
  const nodes = doc.graph.nodes.map((n) => nodeRecordToX6(n, doc));
  const edges = doc.graph.edges.map((e) => edgeRecordToX6(e, doc));
  return {
    cells: [...nodes, ...edges],
    nodes,
    edges,
  };
}
