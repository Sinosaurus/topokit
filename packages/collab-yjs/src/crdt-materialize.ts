import { TOPO_PROTOCOL_VERSION, VIEW_KEY_NONE, clonePlain } from '@kaiyangjs/core';
import type {
  AttrValue,
  Attrs,
  CompositeLayoutSpec,
  DocumentMeta,
  EdgeRecord,
  EdgeRouteOverride,
  ElementId,
  EncodingRule,
  FilterState,
  GroupFrameState,
  GroupRecord,
  LegendSpec,
  NodeRecord,
  PinState,
  StyleClass,
  StyleProps,
  ThemeReference,
  TopoDocument,
  Vec2,
  ViewKey,
  ViewSettings,
  ViewState,
  ZoneDimensionDefinition,
  ZoneFrameState,
} from '@kaiyangjs/core';
import {
  decodeKeySegment,
  DEFAULT_LAYOUT_SPEC,
  DEFAULT_VIEW_SETTINGS,
  defaultMeta,
  defaultTheme,
  type CrdtCell,
} from './crdt-types';

interface RecordBucket {
  alive: boolean;
  fields: Map<string, unknown>;
  attrs: Array<[string, unknown]>;
}

interface ViewBucket {
  alive: boolean;
  fields: Map<string, unknown>;
  positions: { [id: string]: Vec2 };
  pinned: { [id: string]: PinState };
  edgeRoutes: { [id: string]: EdgeRouteOverride };
  zoneFrames: { [zk: string]: ZoneFrameState };
  groupFrames: { [gid: string]: GroupFrameState };
  groupUi: { [gid: string]: { state: 'expanded' | 'collapsed' } };
}

function getOrCreateBucket(map: Map<string, RecordBucket>, id: string): RecordBucket {
  let b = map.get(id);
  if (!b) {
    b = { alive: false, fields: new Map(), attrs: [] };
    map.set(id, b);
  }
  return b;
}

function getOrCreateViewBucket(map: Map<string, ViewBucket>, vk: string): ViewBucket {
  let b = map.get(vk);
  if (!b) {
    b = {
      alive: false,
      fields: new Map(),
      positions: {},
      pinned: {},
      edgeRoutes: {},
      zoneFrames: {},
      groupFrames: {},
      groupUi: {},
    };
    map.set(vk, b);
  }
  return b;
}

function bucketRecordCell(map: Map<string, RecordBucket>, rest: string, value: unknown): void {
  const colonIdx = rest.indexOf(':');
  if (colonIdx === -1) return;
  const id = decodeKeySegment(rest.slice(0, colonIdx));
  const field = rest.slice(colonIdx + 1);
  const bucket = getOrCreateBucket(map, id);
  if (field === 'alive') {
    if (value === true) bucket.alive = true;
  } else if (field.startsWith('attr:')) {
    bucket.attrs.push([decodeKeySegment(field.slice(5)), value]);
  } else {
    bucket.fields.set(field, value);
  }
}

function materializeAttrs(entries: Array<[string, unknown]>): Attrs {
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const out: Attrs = {};
  for (const [k, v] of entries) {
    out[k] = clonePlain(v) as AttrValue;
  }
  return out;
}

function readField<T>(fields: Map<string, unknown>, name: string): T | undefined {
  const val = fields.get(name);
  return val === undefined ? undefined : (clonePlain(val) as T);
}

function sortRecordKeys<T>(rec: { [k: string]: T }): { [k: string]: T } {
  const out: { [k: string]: T } = {};
  for (const k of Object.keys(rec).sort()) {
    const v = rec[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** 将扁平 CRDT 单元格表确定性地投影为规范排序的 TopoDocument */
export function materializeTopoDocument(cells: ReadonlyMap<string, CrdtCell>): TopoDocument {
  const getVal = <T>(key: string): T | undefined => {
    const cell = cells.get(key);
    if (!cell || cell.deleted) return undefined;
    return clonePlain(cell.value) as T;
  };

  const docId = getVal<string>('doc:id') ?? 'doc-collab';
  const protocolVersion = getVal<string>('doc:protocolVersion') ?? TOPO_PROTOCOL_VERSION;
  const meta = getVal<DocumentMeta>('doc:meta') ?? defaultMeta();
  const attrsPolicy = getVal<'collab' | 'external'>('doc:attrsPolicy') ?? 'collab';
  const activeView = getVal<ViewKey>('doc:activeView') ?? VIEW_KEY_NONE;
  const theme = getVal<ThemeReference>('doc:theme') ?? defaultTheme();
  const filters = getVal<FilterState>('doc:filters');
  const legend = getVal<LegendSpec>('doc:legend');

  // 单次 O(C) 遍历完成所有前缀分桶
  const nodeBuckets = new Map<string, RecordBucket>();
  const edgeBuckets = new Map<string, RecordBucket>();
  const groupBuckets = new Map<string, RecordBucket>();
  const viewBuckets = new Map<string, ViewBucket>();
  getOrCreateViewBucket(viewBuckets, activeView).alive = true;

  const dimensions: ZoneDimensionDefinition[] = [];
  const classes: StyleClass[] = [];
  const encodings: EncodingRule[] = [];
  const classAssignments: { [id: string]: string[] } = {};
  const overrides: { [id: string]: StyleProps } = {};
  const extensions: { [plugin: string]: AttrValue } = {};

  for (const [key, cell] of cells) {
    if (cell.deleted) continue;
    if (key.startsWith('node:')) {
      bucketRecordCell(nodeBuckets, key.slice(5), cell.value);
    } else if (key.startsWith('edge:')) {
      bucketRecordCell(edgeBuckets, key.slice(5), cell.value);
    } else if (key.startsWith('group:')) {
      bucketRecordCell(groupBuckets, key.slice(6), cell.value);
    } else if (key.startsWith('view:')) {
      const rest = key.slice(5);
      const colonIdx = rest.indexOf(':');
      if (colonIdx === -1) continue;
      const vk = decodeKeySegment(rest.slice(0, colonIdx));
      const sub = rest.slice(colonIdx + 1);
      const vb = getOrCreateViewBucket(viewBuckets, vk);
      if (sub === 'alive') {
        if (cell.value === true) vb.alive = true;
      } else if (cell.value !== null && cell.value !== undefined) {
        if (sub.startsWith('pos:')) {
          vb.positions[decodeKeySegment(sub.slice(4))] = clonePlain(cell.value) as Vec2;
        } else if (sub.startsWith('pin:')) {
          vb.pinned[decodeKeySegment(sub.slice(4))] = clonePlain(cell.value) as PinState;
        } else if (sub.startsWith('route:')) {
          vb.edgeRoutes[decodeKeySegment(sub.slice(6))] = clonePlain(cell.value) as EdgeRouteOverride;
        } else if (sub.startsWith('zoneFrame:')) {
          vb.zoneFrames[decodeKeySegment(sub.slice(10))] = clonePlain(cell.value) as ZoneFrameState;
        } else if (sub.startsWith('groupFrame:')) {
          vb.groupFrames[decodeKeySegment(sub.slice(11))] = clonePlain(cell.value) as GroupFrameState;
        } else if (sub.startsWith('groupUi:')) {
          vb.groupUi[decodeKeySegment(sub.slice(8))] = clonePlain(cell.value) as {
            state: 'expanded' | 'collapsed';
          };
        } else {
          vb.fields.set(sub, cell.value);
        }
      }
    } else if (key.startsWith('dim:') && cell.value) {
      dimensions.push(clonePlain(cell.value) as ZoneDimensionDefinition);
    } else if (key.startsWith('style:class:') && cell.value) {
      classes.push(clonePlain(cell.value) as StyleClass);
    } else if (key.startsWith('style:enc:') && cell.value) {
      encodings.push(clonePlain(cell.value) as EncodingRule);
    } else if (key.startsWith('style:assign:') && Array.isArray(cell.value)) {
      const eid = decodeKeySegment(key.slice('style:assign:'.length));
      if ((cell.value as string[]).length > 0) {
        classAssignments[eid] = clonePlain(cell.value) as string[];
      }
    } else if (key.startsWith('style:override:') && cell.value) {
      const eid = decodeKeySegment(key.slice('style:override:'.length));
      overrides[eid] = clonePlain(cell.value) as StyleProps;
    } else if (key.startsWith('ext:') && cell.value !== null && cell.value !== undefined) {
      const plugin = decodeKeySegment(key.slice(4));
      extensions[plugin] = clonePlain(cell.value) as AttrValue;
    }
  }

  const aliveNodeIds = Array.from(nodeBuckets.entries())
    .filter(([, b]) => b.alive)
    .map(([id]) => id)
    .sort();
  const nodes: NodeRecord[] = aliveNodeIds.map((id) => {
    const b = nodeBuckets.get(id)!;
    const attrs = materializeAttrs(b.attrs);
    const label = readField<string>(b.fields, 'label');
    const ports = readField<NodeRecord['ports']>(b.fields, 'ports');
    const rotation = readField<number>(b.fields, 'rotation');
    const zIndex = readField<number>(b.fields, 'zIndex');
    const visible = readField<boolean>(b.fields, 'visible');
    const node: NodeRecord = {
      id,
      type: readField<string>(b.fields, 'type') ?? 'default',
      attrs,
      groupId: readField<ElementId | null>(b.fields, 'groupId') ?? null,
    };
    if (label !== undefined) node.label = label;
    if (ports !== undefined) node.ports = ports;
    if (typeof rotation === 'number') node.rotation = rotation;
    if (typeof zIndex === 'number') node.zIndex = zIndex;
    if (visible === false) node.visible = false;
    return node;
  });

  const aliveEdgeIds = Array.from(edgeBuckets.entries())
    .filter(([, b]) => b.alive)
    .map(([id]) => id)
    .sort();
  const edges: EdgeRecord[] = aliveEdgeIds.map((id) => {
    const b = edgeBuckets.get(id)!;
    const attrs = materializeAttrs(b.attrs);
    const sourcePort = readField<string>(b.fields, 'sourcePort');
    const targetPort = readField<string>(b.fields, 'targetPort');
    const label = readField<string>(b.fields, 'label');
    const zIndex = readField<number>(b.fields, 'zIndex');
    const edge: EdgeRecord = {
      id,
      type: readField<string>(b.fields, 'type') ?? 'default',
      source: readField<ElementId>(b.fields, 'source') ?? '',
      target: readField<ElementId>(b.fields, 'target') ?? '',
      directed: readField<boolean>(b.fields, 'directed') ?? true,
      attrs,
    };
    if (sourcePort !== undefined) edge.sourcePort = sourcePort;
    if (targetPort !== undefined) edge.targetPort = targetPort;
    if (label !== undefined) edge.label = label;
    if (typeof zIndex === 'number') edge.zIndex = zIndex;
    return edge;
  });

  const aliveGroupIds = Array.from(groupBuckets.entries())
    .filter(([, b]) => b.alive)
    .map(([id]) => id)
    .sort();
  const groups: GroupRecord[] = aliveGroupIds.map((id) => {
    const b = groupBuckets.get(id)!;
    const attrs = materializeAttrs(b.attrs);
    const label = readField<string>(b.fields, 'label');
    const innerLayout = readField<GroupRecord['innerLayout']>(b.fields, 'innerLayout');
    const collapsedTemplate = readField<string>(b.fields, 'collapsedTemplate');
    const zIndex = readField<number>(b.fields, 'zIndex');
    const visible = readField<boolean>(b.fields, 'visible');
    const group: GroupRecord = {
      id,
      parentId: readField<ElementId | null>(b.fields, 'parentId') ?? null,
      type: readField<string>(b.fields, 'type') ?? 'default-group',
      attrs,
      expandPolicy: readField<GroupRecord['expandPolicy']>(b.fields, 'expandPolicy') ?? {
        mode: 'auto',
        expandPx: 480,
        collapsePx: 320,
        manualStickiness: 'ancestor-collapse',
      },
      aggregateEdges: readField<GroupRecord['aggregateEdges']>(b.fields, 'aggregateEdges') ?? 'merge-by-type',
      emptyPolicy: readField<GroupRecord['emptyPolicy']>(b.fields, 'emptyPolicy') ?? 'keep',
    };
    if (label !== undefined) group.label = label;
    if (innerLayout !== undefined) group.innerLayout = innerLayout;
    if (collapsedTemplate !== undefined) group.collapsedTemplate = collapsedTemplate;
    if (typeof zIndex === 'number') group.zIndex = zIndex;
    if (visible === false) group.visible = false;
    return group;
  });

  dimensions.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  classes.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  encodings.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const aliveViewKeys = Array.from(viewBuckets.entries())
    .filter(([, b]) => b.alive)
    .map(([vk]) => vk)
    .sort();
  const views: { [viewKey: string]: ViewState } = {};
  for (const vk of aliveViewKeys) {
    const vb = viewBuckets.get(vk)!;
    const viewState: ViewState = {
      viewKey: vk,
      positions: sortRecordKeys(vb.positions),
      pinned: sortRecordKeys(vb.pinned),
      layoutSpec: readField<CompositeLayoutSpec>(vb.fields, 'layoutSpec') ?? clonePlain(DEFAULT_LAYOUT_SPEC),
      layoutSeed: readField<number>(vb.fields, 'layoutSeed') ?? 42,
      settings: readField<ViewSettings>(vb.fields, 'settings') ?? clonePlain(DEFAULT_VIEW_SETTINGS),
    };
    if (Object.keys(vb.edgeRoutes).length > 0) viewState.edgeRoutes = sortRecordKeys(vb.edgeRoutes);
    if (Object.keys(vb.zoneFrames).length > 0) viewState.zoneFrames = sortRecordKeys(vb.zoneFrames);
    if (Object.keys(vb.groupFrames).length > 0) viewState.groupFrames = sortRecordKeys(vb.groupFrames);
    if (Object.keys(vb.groupUi).length > 0) viewState.groupUi = sortRecordKeys(vb.groupUi);
    views[vk] = viewState;
  }

  const doc: TopoDocument = {
    protocolVersion,
    id: docId,
    meta,
    graph: {
      attrsPolicy,
      nodes,
      edges,
    },
    zoneDimensions: dimensions,
    activeView,
    groups,
    views,
    styles: {
      classes,
      encodings,
      classAssignments: sortRecordKeys(classAssignments),
      overrides: sortRecordKeys(overrides),
    },
    theme,
  };
  if (filters !== undefined) doc.filters = filters;
  if (legend !== undefined) doc.legend = legend;
  if (Object.keys(extensions).length > 0) doc.extensions = sortRecordKeys(extensions);
  return doc;
}
