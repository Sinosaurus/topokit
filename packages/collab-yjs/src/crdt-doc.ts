import { TOPO_PROTOCOL_VERSION, VIEW_KEY_NONE, clonePlain } from '@nova-cbb/topo-core';
import type {
  AtomicOp,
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
  HlcTimestamp,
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
} from '@nova-cbb/topo-core';
import { compareHlc } from './hlc';

/**
 * 扁平 CRDT LWW 单元格（无数组映射，天然满足交换律、结合律、幂等律）。
 * 当 value === null 且 deleted === true 时表示墓碑（Tombstone）。
 */
export interface CrdtCell {
  key: string;
  value: unknown;
  deleted: boolean;
  hlc: HlcTimestamp;
}

/** 增量同步包：可乱序、重复、离线重连后批量合并 */
export interface CrdtUpdate {
  cells: CrdtCell[];
}

/**
 * 与真实 Yjs `Y.Doc` / `Y.Map` 兼容的最小结构接口。
 * 宿主项目若安装了 `yjs`，可通过 `bindToYDoc()` 直接挂载同步，无需硬绑定依赖。
 */
export interface YMapLike<T = unknown> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  delete(key: string): void;
  forEach(fn: (value: T, key: string) => void): void;
  observe?(fn: () => void): void;
  unobserve?(fn: () => void): void;
}

export interface YDocLike {
  getMap<T = unknown>(name: string): YMapLike<T>;
  transact(fn: () => void, origin?: unknown): void;
}

const DEFAULT_LAYOUT_SPEC: CompositeLayoutSpec = {
  root: { algorithm: 'grid' },
  incremental: {
    neighborhoodHops: 1,
    maxDisplacement: 120,
    stability: 0.85,
    fullRelayoutRatio: 0.3,
    compactOnRemove: false,
  },
};

const DEFAULT_VIEW_SETTINGS: ViewSettings = {
  crossZoneGroup: 'fragment',
  zoneDropPolicy: 'clamp',
  autoPinOnDrag: true,
  snapToGrid: false,
  gridSize: 10,
  maxParallelEdges: 8,
};

function defaultMeta(): DocumentMeta {
  return {
    createdAt: '2026-12-08T00:00:00Z',
    updatedAt: '2026-12-08T00:00:00Z',
    revision: 0,
  };
}

function defaultTheme(): ThemeReference {
  return {
    themeId: 'dark',
    densityId: 'comfortable',
    overridePolicy: 'auto-contrast',
  };
}

function encodeKeySegment(seg: string): string {
  return encodeURIComponent(seg);
}

function decodeKeySegment(seg: string): string {
  return decodeURIComponent(seg);
}

/**
 * 编译期协议字段穷举守卫：若 NodeRecord / EdgeRecord / GroupRecord 新增字段而未同步 CRDT 单元映射，TypeScript 编译期直接阻断。
 */
export const CRDT_NODE_FIELD_GUARD = {
  type: true,
  label: true,
  attrs: true,
  groupId: true,
  ports: true,
  zIndex: true,
  visible: true,
} as const satisfies Record<keyof Omit<NodeRecord, 'id'>, true>;

export const CRDT_EDGE_FIELD_GUARD = {
  type: true,
  source: true,
  target: true,
  sourcePort: true,
  targetPort: true,
  directed: true,
  label: true,
  attrs: true,
  zIndex: true,
} as const satisfies Record<keyof Omit<EdgeRecord, 'id'>, true>;

export const CRDT_GROUP_FIELD_GUARD = {
  parentId: true,
  label: true,
  type: true,
  attrs: true,
  innerLayout: true,
  expandPolicy: true,
  collapsedTemplate: true,
  aggregateEdges: true,
  emptyPolicy: true,
  zIndex: true,
  visible: true,
} as const satisfies Record<keyof Omit<GroupRecord, 'id'>, true>;

/**
 * 扁平无数组 CRDT 拓扑文档存储：
 * - 所有集合（nodes / edges / groups / views.* / styles.* / dimensions / extensions）均为键控 Map；
 * - 节点坐标 `view:<vk>:pos:<id>` 以 `[x, y]` 原子元组整体作为 LWW 单元，避免 X/Y 撕裂；
 * - 节点/边/分组的属性按字段拆分为独立 LWW 单元，使并发修改不同字段（如 label 与 groupId）无损合并；
 * - 任意到达顺序的 `mergeUpdate` 保证收敛到逐位一致的 `TopoDocument`（INV-COLLAB-01）。
 */
export class CrdtTopoDoc {
  private readonly cells = new Map<string, CrdtCell>();
  private boundYDoc: { doc: YDocLike; map: YMapLike<CrdtCell> } | null = null;

  /** 获取当前所有单元格的深拷贝快照（用于全量同步或新客户端接入） */
  encodeStateUpdate(): CrdtUpdate {
    const list: CrdtCell[] = [];
    for (const cell of this.cells.values()) {
      list.push(clonePlain(cell));
    }
    list.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return { cells: list };
  }

  /** 将单元格写入本地 LWW Map；仅当 incoming.hlc 严格大于现有 HLC 时覆盖 */
  private putCell(cell: CrdtCell): boolean {
    const existing = this.cells.get(cell.key);
    if (existing && compareHlc(cell.hlc, existing.hlc) <= 0) {
      return false;
    }
    const copy = clonePlain(cell);
    this.cells.set(copy.key, copy);
    if (this.boundYDoc) {
      this.boundYDoc.doc.transact(() => {
        this.boundYDoc?.map.set(copy.key, copy);
      }, 'topo-crdt');
    }
    return true;
  }

  /** 合并远端增量更新，返回实际生效的单元格列表 */
  mergeUpdate(update: CrdtUpdate): CrdtCell[] {
    const applied: CrdtCell[] = [];
    for (const cell of update.cells) {
      if (this.putCell(cell)) {
        applied.push(clonePlain(cell));
      }
    }
    return applied;
  }

  /** 绑定到外部 Yjs Y.Doc（若宿主环境使用真实 Yjs 传输层） */
  bindToYDoc(ydoc: YDocLike, mapName = 'topo_crdt_cells'): void {
    const ymap = ydoc.getMap<CrdtCell>(mapName);
    this.boundYDoc = { doc: ydoc, map: ymap };
    // 先将 Y.Doc 中已有单元格合入本地
    const incoming: CrdtCell[] = [];
    ymap.forEach(cell => {
      if (cell && typeof cell.key === 'string') {
        incoming.push(cell);
      }
    });
    if (incoming.length > 0) {
      this.mergeUpdate({ cells: incoming });
    }
    // 将本地较新单元格回写到 Y.Doc
    ydoc.transact(() => {
      for (const [k, cell] of this.cells) {
        const cur = ymap.get(k);
        if (!cur || compareHlc(cell.hlc, cur.hlc) > 0) {
          ymap.set(k, clonePlain(cell));
        }
      }
    }, 'topo-crdt-init');
  }

  /** 从完整 TopoDocument 初始化/导入所有扁平 LWW 单元格 */
  importDocument(doc: TopoDocument, nextHlc: () => HlcTimestamp): CrdtUpdate {
    const emitted: CrdtCell[] = [];
    const write = (key: string, value: unknown, deleted = false) => {
      const cell: CrdtCell = { key, value: clonePlain(value), deleted, hlc: nextHlc() };
      if (this.putCell(cell)) emitted.push(cell);
    };

    write('doc:id', doc.id);
    write('doc:protocolVersion', doc.protocolVersion);
    write('doc:meta', doc.meta);
    write('doc:attrsPolicy', doc.graph.attrsPolicy);
    write('doc:activeView', doc.activeView);
    write('doc:theme', doc.theme);
    if (doc.filters !== undefined) write('doc:filters', doc.filters);
    if (doc.legend !== undefined) write('doc:legend', doc.legend);

    for (const node of doc.graph.nodes) {
      emitted.push(...this.writeNodeRecord(node, nextHlc));
    }
    for (const edge of doc.graph.edges) {
      emitted.push(...this.writeEdgeRecord(edge, nextHlc));
    }
    for (const group of doc.groups) {
      emitted.push(...this.writeGroupRecord(group, nextHlc));
    }
    for (const dim of doc.zoneDimensions) {
      write(`dim:${encodeKeySegment(dim.id)}`, dim);
    }
    for (const view of Object.values(doc.views)) {
      emitted.push(...this.writeViewState(view, nextHlc));
    }
    for (const cls of doc.styles.classes) {
      write(`style:class:${encodeKeySegment(cls.id)}`, cls);
    }
    for (const enc of doc.styles.encodings) {
      write(`style:enc:${encodeKeySegment(enc.id)}`, enc);
    }
    for (const [eid, classes] of Object.entries(doc.styles.classAssignments)) {
      write(`style:assign:${encodeKeySegment(eid)}`, classes);
    }
    for (const [eid, override] of Object.entries(doc.styles.overrides)) {
      write(`style:override:${encodeKeySegment(eid)}`, override);
    }
    if (doc.extensions) {
      for (const [plugin, val] of Object.entries(doc.extensions)) {
        write(`ext:${encodeKeySegment(plugin)}`, val);
      }
    }

    return { cells: emitted };
  }

  /** 将单个 AtomicOp 转换为扁平 CRDT 单元格变更并写入本地存储 */
  applyAtomicOp(op: AtomicOp, nextHlc: () => HlcTimestamp): CrdtCell[] {
    const emitted: CrdtCell[] = [];
    const write = (key: string, value: unknown, deleted = false) => {
      const cell: CrdtCell = { key, value: clonePlain(value), deleted, hlc: nextHlc() };
      if (this.putCell(cell)) emitted.push(cell);
    };

    switch (op.op) {
      case 'node.add':
        emitted.push(...this.writeNodeRecord(op.node, nextHlc));
        break;
      case 'node.remove':
        write(`node:${encodeKeySegment(op.id)}:alive`, false, true);
        break;
      case 'node.update': {
        const prefix = `node:${encodeKeySegment(op.id)}`;
        if (op.patch.type !== undefined) write(`${prefix}:type`, op.patch.type);
        if ('label' in op.patch) {
          write(`${prefix}:label`, op.patch.label ?? null, op.patch.label === undefined);
        }
        if (op.patch.groupId !== undefined) write(`${prefix}:groupId`, op.patch.groupId);
        if ('ports' in op.patch) {
          write(`${prefix}:ports`, op.patch.ports ?? null, op.patch.ports === undefined);
        }
        if ('zIndex' in op.patch) {
          write(`${prefix}:zIndex`, op.patch.zIndex ?? null, op.patch.zIndex === undefined);
        }
        if ('visible' in op.patch) {
          const isHidden = op.patch.visible === false;
          write(`${prefix}:visible`, isHidden ? false : null, !isHidden);
        }
        if (op.patch.attrs !== undefined) {
          this.syncAttrsMap(`${prefix}:attr:`, op.patch.attrs, write);
        }
        break;
      }
      case 'edge.add':
        emitted.push(...this.writeEdgeRecord(op.edge, nextHlc));
        break;
      case 'edge.remove':
        write(`edge:${encodeKeySegment(op.id)}:alive`, false, true);
        break;
      case 'edge.update': {
        const prefix = `edge:${encodeKeySegment(op.id)}`;
        if (op.patch.type !== undefined) write(`${prefix}:type`, op.patch.type);
        if (op.patch.source !== undefined) write(`${prefix}:source`, op.patch.source);
        if (op.patch.target !== undefined) write(`${prefix}:target`, op.patch.target);
        if ('sourcePort' in op.patch) {
          write(`${prefix}:sourcePort`, op.patch.sourcePort ?? null, op.patch.sourcePort === undefined);
        }
        if ('targetPort' in op.patch) {
          write(`${prefix}:targetPort`, op.patch.targetPort ?? null, op.patch.targetPort === undefined);
        }
        if (op.patch.directed !== undefined) write(`${prefix}:directed`, op.patch.directed);
        if ('label' in op.patch) {
          write(`${prefix}:label`, op.patch.label ?? null, op.patch.label === undefined);
        }
        if ('zIndex' in op.patch) {
          write(`${prefix}:zIndex`, op.patch.zIndex ?? null, op.patch.zIndex === undefined);
        }
        if (op.patch.attrs !== undefined) {
          this.syncAttrsMap(`${prefix}:attr:`, op.patch.attrs, write);
        }
        break;
      }
      case 'group.add':
        emitted.push(...this.writeGroupRecord(op.group, nextHlc));
        break;
      case 'group.remove':
        write(`group:${encodeKeySegment(op.id)}:alive`, false, true);
        break;
      case 'group.update': {
        const prefix = `group:${encodeKeySegment(op.id)}`;
        if (op.patch.parentId !== undefined) write(`${prefix}:parentId`, op.patch.parentId);
        if ('label' in op.patch) {
          write(`${prefix}:label`, op.patch.label ?? null, op.patch.label === undefined);
        }
        if (op.patch.type !== undefined) write(`${prefix}:type`, op.patch.type);
        if ('innerLayout' in op.patch) {
          write(`${prefix}:innerLayout`, op.patch.innerLayout ?? null, op.patch.innerLayout === undefined);
        }
        if (op.patch.expandPolicy !== undefined) write(`${prefix}:expandPolicy`, op.patch.expandPolicy);
        if ('collapsedTemplate' in op.patch) {
          write(
            `${prefix}:collapsedTemplate`,
            op.patch.collapsedTemplate ?? null,
            op.patch.collapsedTemplate === undefined
          );
        }
        if (op.patch.aggregateEdges !== undefined) write(`${prefix}:aggregateEdges`, op.patch.aggregateEdges);
        if (op.patch.emptyPolicy !== undefined) write(`${prefix}:emptyPolicy`, op.patch.emptyPolicy);
        if ('zIndex' in op.patch) {
          write(`${prefix}:zIndex`, op.patch.zIndex ?? null, op.patch.zIndex === undefined);
        }
        if ('visible' in op.patch) {
          const isHidden = op.patch.visible === false;
          write(`${prefix}:visible`, isHidden ? false : null, !isHidden);
        }
        if (op.patch.attrs !== undefined) {
          this.syncAttrsMap(`${prefix}:attr:`, op.patch.attrs, write);
        }
        break;
      }
      case 'position.set': {
        const vk = encodeKeySegment(op.view);
        write(`view:${vk}:alive`, true);
        // 原子 [x, y] 元组作为单个 LWW 单元，杜绝 X/Y 撕裂
        write(
          `view:${vk}:pos:${encodeKeySegment(op.id)}`,
          op.value ? ([op.value[0], op.value[1]] as Vec2) : null,
          op.value === null
        );
        break;
      }
      case 'pin.set': {
        const vk = encodeKeySegment(op.view);
        write(`view:${vk}:alive`, true);
        write(`view:${vk}:pin:${encodeKeySegment(op.id)}`, op.value, op.value === null);
        break;
      }
      case 'route.set': {
        const vk = encodeKeySegment(op.view);
        write(`view:${vk}:alive`, true);
        write(`view:${vk}:route:${encodeKeySegment(op.id)}`, op.value, op.value === null);
        break;
      }
      case 'zoneFrame.set': {
        const vk = encodeKeySegment(op.view);
        write(`view:${vk}:alive`, true);
        write(`view:${vk}:zoneFrame:${encodeKeySegment(op.zoneKey)}`, op.value, op.value === null);
        break;
      }
      case 'groupFrame.set': {
        const vk = encodeKeySegment(op.view);
        write(`view:${vk}:alive`, true);
        write(`view:${vk}:groupFrame:${encodeKeySegment(op.id)}`, op.value, op.value === null);
        break;
      }
      case 'groupUi.set': {
        const vk = encodeKeySegment(op.view);
        write(`view:${vk}:alive`, true);
        write(`view:${vk}:groupUi:${encodeKeySegment(op.id)}`, op.value, op.value === null);
        break;
      }
      case 'view.layoutSpec.set': {
        const vk = encodeKeySegment(op.view);
        write(`view:${vk}:alive`, true);
        write(`view:${vk}:layoutSpec`, op.value);
        break;
      }
      case 'view.settings.set': {
        const vk = encodeKeySegment(op.view);
        write(`view:${vk}:alive`, true);
        write(`view:${vk}:settings`, op.value);
        break;
      }
      case 'view.create':
        emitted.push(...this.writeViewState(op.value, nextHlc));
        break;
      case 'doc.activeView.set':
        write('doc:activeView', op.value);
        break;
      case 'dimension.upsert':
        write(`dim:${encodeKeySegment(op.value.id)}`, op.value);
        break;
      case 'dimension.remove':
        write(`dim:${encodeKeySegment(op.id)}`, null, true);
        break;
      case 'style.override.set':
        write(`style:override:${encodeKeySegment(op.id)}`, op.value, op.value === null);
        break;
      case 'style.class.upsert':
        write(`style:class:${encodeKeySegment(op.value.id)}`, op.value);
        break;
      case 'style.class.remove':
        write(`style:class:${encodeKeySegment(op.id)}`, null, true);
        break;
      case 'style.assign':
        write(`style:assign:${encodeKeySegment(op.id)}`, op.classes, op.classes.length === 0);
        break;
      case 'encoding.upsert':
        write(`style:enc:${encodeKeySegment(op.value.id)}`, op.value);
        break;
      case 'encoding.remove':
        write(`style:enc:${encodeKeySegment(op.id)}`, null, true);
        break;
      case 'filter.set':
        write('doc:filters', op.value, op.value === null);
        break;
      case 'legend.set':
        write('doc:legend', op.value, op.value === null);
        break;
      case 'theme.set':
        write('doc:theme', op.value);
        break;
      case 'extension.set':
        write(`ext:${encodeKeySegment(op.plugin)}`, op.value, op.value === null);
        break;
    }

    return emitted;
  }

  /** 将当前扁平 CRDT 状态确定性地投影为规范排序的 TopoDocument */
  toTopoDocument(): TopoDocument {
    const getVal = <T>(key: string): T | undefined => {
      const cell = this.cells.get(key);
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

    // 收集节点、边、分组、视图、维度、样式与扩展
    const nodeIds = new Set<string>();
    const edgeIds = new Set<string>();
    const groupIds = new Set<string>();
    const viewKeys = new Set<string>([activeView]);
    const dimensions: ZoneDimensionDefinition[] = [];
    const classes: StyleClass[] = [];
    const encodings: EncodingRule[] = [];
    const classAssignments: { [id: string]: string[] } = {};
    const overrides: { [id: string]: StyleProps } = {};
    const extensions: { [plugin: string]: AttrValue } = {};

    for (const [key, cell] of this.cells) {
      if (key.startsWith('node:') && key.endsWith(':alive') && !cell.deleted && cell.value === true) {
        const encId = key.slice(5, -6);
        nodeIds.add(decodeKeySegment(encId));
      } else if (key.startsWith('edge:') && key.endsWith(':alive') && !cell.deleted && cell.value === true) {
        const encId = key.slice(5, -6);
        edgeIds.add(decodeKeySegment(encId));
      } else if (key.startsWith('group:') && key.endsWith(':alive') && !cell.deleted && cell.value === true) {
        const encId = key.slice(6, -6);
        groupIds.add(decodeKeySegment(encId));
      } else if (key.startsWith('view:') && key.endsWith(':alive') && !cell.deleted && cell.value === true) {
        const encVk = key.slice(5, -6);
        viewKeys.add(decodeKeySegment(encVk));
      } else if (key.startsWith('dim:') && !cell.deleted && cell.value) {
        dimensions.push(clonePlain(cell.value) as ZoneDimensionDefinition);
      } else if (key.startsWith('style:class:') && !cell.deleted && cell.value) {
        classes.push(clonePlain(cell.value) as StyleClass);
      } else if (key.startsWith('style:enc:') && !cell.deleted && cell.value) {
        encodings.push(clonePlain(cell.value) as EncodingRule);
      } else if (key.startsWith('style:assign:') && !cell.deleted && Array.isArray(cell.value)) {
        const eid = decodeKeySegment(key.slice('style:assign:'.length));
        if ((cell.value as string[]).length > 0) {
          classAssignments[eid] = clonePlain(cell.value) as string[];
        }
      } else if (key.startsWith('style:override:') && !cell.deleted && cell.value) {
        const eid = decodeKeySegment(key.slice('style:override:'.length));
        overrides[eid] = clonePlain(cell.value) as StyleProps;
      } else if (key.startsWith('ext:') && !cell.deleted && cell.value !== null && cell.value !== undefined) {
        const plugin = decodeKeySegment(key.slice(4));
        extensions[plugin] = clonePlain(cell.value) as AttrValue;
      }
    }

    const sortedNodeIds = Array.from(nodeIds).sort();
    const nodes: NodeRecord[] = sortedNodeIds.map(id => {
      const p = `node:${encodeKeySegment(id)}`;
      const attrs = this.collectAttrs(`${p}:attr:`);
      const label = getVal<string>(`${p}:label`);
      const ports = getVal<NodeRecord['ports']>(`${p}:ports`);
      const zIndex = getVal<number>(`${p}:zIndex`);
      const visible = getVal<boolean>(`${p}:visible`);
      const node: NodeRecord = {
        id,
        type: getVal<string>(`${p}:type`) ?? 'default',
        attrs,
        groupId: getVal<ElementId | null>(`${p}:groupId`) ?? null,
      };
      if (label !== undefined) node.label = label;
      if (ports !== undefined) node.ports = ports;
      if (typeof zIndex === 'number') node.zIndex = zIndex;
      if (visible === false) node.visible = false;
      return node;
    });

    const sortedEdgeIds = Array.from(edgeIds).sort();
    const edges: EdgeRecord[] = sortedEdgeIds.map(id => {
      const p = `edge:${encodeKeySegment(id)}`;
      const attrs = this.collectAttrs(`${p}:attr:`);
      const sourcePort = getVal<string>(`${p}:sourcePort`);
      const targetPort = getVal<string>(`${p}:targetPort`);
      const label = getVal<string>(`${p}:label`);
      const zIndex = getVal<number>(`${p}:zIndex`);
      const edge: EdgeRecord = {
        id,
        type: getVal<string>(`${p}:type`) ?? 'default',
        source: getVal<ElementId>(`${p}:source`) ?? '',
        target: getVal<ElementId>(`${p}:target`) ?? '',
        directed: getVal<boolean>(`${p}:directed`) ?? true,
        attrs,
      };
      if (sourcePort !== undefined) edge.sourcePort = sourcePort;
      if (targetPort !== undefined) edge.targetPort = targetPort;
      if (label !== undefined) edge.label = label;
      if (typeof zIndex === 'number') edge.zIndex = zIndex;
      return edge;
    });

    const sortedGroupIds = Array.from(groupIds).sort();
    const groups: GroupRecord[] = sortedGroupIds.map(id => {
      const p = `group:${encodeKeySegment(id)}`;
      const attrs = this.collectAttrs(`${p}:attr:`);
      const label = getVal<string>(`${p}:label`);
      const innerLayout = getVal<GroupRecord['innerLayout']>(`${p}:innerLayout`);
      const collapsedTemplate = getVal<string>(`${p}:collapsedTemplate`);
      const zIndex = getVal<number>(`${p}:zIndex`);
      const visible = getVal<boolean>(`${p}:visible`);
      const group: GroupRecord = {
        id,
        parentId: getVal<ElementId | null>(`${p}:parentId`) ?? null,
        type: getVal<string>(`${p}:type`) ?? 'default-group',
        attrs,
        expandPolicy: getVal<GroupRecord['expandPolicy']>(`${p}:expandPolicy`) ?? {
          mode: 'auto',
          expandPx: 480,
          collapsePx: 320,
          manualStickiness: 'ancestor-collapse',
        },
        aggregateEdges: getVal<GroupRecord['aggregateEdges']>(`${p}:aggregateEdges`) ?? 'merge-by-type',
        emptyPolicy: getVal<GroupRecord['emptyPolicy']>(`${p}:emptyPolicy`) ?? 'keep',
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

    const views: { [viewKey: string]: ViewState } = {};
    for (const vk of Array.from(viewKeys).sort()) {
      const encVk = encodeKeySegment(vk);
      const vp = `view:${encVk}:`;
      const positions: { [id: string]: Vec2 } = {};
      const pinned: { [id: string]: PinState } = {};
      const edgeRoutes: { [id: string]: EdgeRouteOverride } = {};
      const zoneFrames: { [zk: string]: ZoneFrameState } = {};
      const groupFrames: { [gid: string]: GroupFrameState } = {};
      const groupUi: { [gid: string]: { state: 'expanded' | 'collapsed' } } = {};

      for (const [k, cell] of this.cells) {
        if (!k.startsWith(vp) || cell.deleted || cell.value === null || cell.value === undefined) continue;
        const rest = k.slice(vp.length);
        if (rest.startsWith('pos:')) {
          const id = decodeKeySegment(rest.slice(4));
          positions[id] = clonePlain(cell.value) as Vec2;
        } else if (rest.startsWith('pin:')) {
          const id = decodeKeySegment(rest.slice(4));
          pinned[id] = clonePlain(cell.value) as PinState;
        } else if (rest.startsWith('route:')) {
          const id = decodeKeySegment(rest.slice(6));
          edgeRoutes[id] = clonePlain(cell.value) as EdgeRouteOverride;
        } else if (rest.startsWith('zoneFrame:')) {
          const zk = decodeKeySegment(rest.slice(10));
          zoneFrames[zk] = clonePlain(cell.value) as ZoneFrameState;
        } else if (rest.startsWith('groupFrame:')) {
          const gid = decodeKeySegment(rest.slice(11));
          groupFrames[gid] = clonePlain(cell.value) as GroupFrameState;
        } else if (rest.startsWith('groupUi:')) {
          const gid = decodeKeySegment(rest.slice(8));
          groupUi[gid] = clonePlain(cell.value) as { state: 'expanded' | 'collapsed' };
        }
      }

      const viewState: ViewState = {
        viewKey: vk,
        positions: sortRecordKeys(positions),
        pinned: sortRecordKeys(pinned),
        layoutSpec: getVal<CompositeLayoutSpec>(`${vp}layoutSpec`) ?? clonePlain(DEFAULT_LAYOUT_SPEC),
        layoutSeed: getVal<number>(`${vp}layoutSeed`) ?? 42,
        settings: getVal<ViewSettings>(`${vp}settings`) ?? clonePlain(DEFAULT_VIEW_SETTINGS),
      };
      if (Object.keys(edgeRoutes).length > 0) viewState.edgeRoutes = sortRecordKeys(edgeRoutes);
      if (Object.keys(zoneFrames).length > 0) viewState.zoneFrames = sortRecordKeys(zoneFrames);
      if (Object.keys(groupFrames).length > 0) viewState.groupFrames = sortRecordKeys(groupFrames);
      if (Object.keys(groupUi).length > 0) viewState.groupUi = sortRecordKeys(groupUi);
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

  private syncAttrsMap(
    attrPrefix: string,
    nextAttrs: Attrs,
    write: (key: string, value: unknown, deleted?: boolean) => void
  ): void {
    const incomingKeys = new Set<string>();
    for (const [k, v] of Object.entries(nextAttrs)) {
      const fullKey = `${attrPrefix}${encodeKeySegment(k)}`;
      incomingKeys.add(fullKey);
      const existing = this.cells.get(fullKey);
      if (!existing || existing.deleted || JSON.stringify(existing.value) !== JSON.stringify(v)) {
        write(fullKey, v, false);
      }
    }
    const toDelete: string[] = [];
    for (const [k, cell] of this.cells) {
      if (k.startsWith(attrPrefix) && !cell.deleted && !incomingKeys.has(k)) {
        toDelete.push(k);
      }
    }
    for (const k of toDelete) {
      write(k, null, true);
    }
  }

  private collectAttrs(prefix: string): Attrs {
    const out: Attrs = {};
    const keys: string[] = [];
    for (const [k, cell] of this.cells) {
      if (k.startsWith(prefix) && !cell.deleted) {
        keys.push(k);
      }
    }
    keys.sort();
    for (const k of keys) {
      const cell = this.cells.get(k);
      if (!cell || cell.deleted) continue;
      const attrKey = decodeKeySegment(k.slice(prefix.length));
      out[attrKey] = clonePlain(cell.value) as AttrValue;
    }
    return out;
  }

  private writeNodeRecord(node: NodeRecord, nextHlc: () => HlcTimestamp): CrdtCell[] {
    const emitted: CrdtCell[] = [];
    const prefix = `node:${encodeKeySegment(node.id)}`;
    const write = (key: string, value: unknown, deleted = false) => {
      const cell: CrdtCell = { key, value: clonePlain(value), deleted, hlc: nextHlc() };
      if (this.putCell(cell)) emitted.push(cell);
    };
    write(`${prefix}:alive`, true);
    write(`${prefix}:type`, node.type);
    if (node.label !== undefined) write(`${prefix}:label`, node.label);
    write(`${prefix}:groupId`, node.groupId);
    if (node.ports !== undefined) write(`${prefix}:ports`, node.ports);
    if (node.zIndex !== undefined) write(`${prefix}:zIndex`, node.zIndex);
    if (node.visible === false) write(`${prefix}:visible`, false);
    for (const [k, v] of Object.entries(node.attrs)) {
      write(`${prefix}:attr:${encodeKeySegment(k)}`, v);
    }
    return emitted;
  }

  private writeEdgeRecord(edge: EdgeRecord, nextHlc: () => HlcTimestamp): CrdtCell[] {
    const emitted: CrdtCell[] = [];
    const prefix = `edge:${encodeKeySegment(edge.id)}`;
    const write = (key: string, value: unknown, deleted = false) => {
      const cell: CrdtCell = { key, value: clonePlain(value), deleted, hlc: nextHlc() };
      if (this.putCell(cell)) emitted.push(cell);
    };
    write(`${prefix}:alive`, true);
    write(`${prefix}:type`, edge.type);
    write(`${prefix}:source`, edge.source);
    write(`${prefix}:target`, edge.target);
    if (edge.sourcePort !== undefined) write(`${prefix}:sourcePort`, edge.sourcePort);
    if (edge.targetPort !== undefined) write(`${prefix}:targetPort`, edge.targetPort);
    write(`${prefix}:directed`, edge.directed);
    if (edge.label !== undefined) write(`${prefix}:label`, edge.label);
    if (edge.zIndex !== undefined) write(`${prefix}:zIndex`, edge.zIndex);
    for (const [k, v] of Object.entries(edge.attrs)) {
      write(`${prefix}:attr:${encodeKeySegment(k)}`, v);
    }
    return emitted;
  }

  private writeGroupRecord(group: GroupRecord, nextHlc: () => HlcTimestamp): CrdtCell[] {
    const emitted: CrdtCell[] = [];
    const prefix = `group:${encodeKeySegment(group.id)}`;
    const write = (key: string, value: unknown, deleted = false) => {
      const cell: CrdtCell = { key, value: clonePlain(value), deleted, hlc: nextHlc() };
      if (this.putCell(cell)) emitted.push(cell);
    };
    write(`${prefix}:alive`, true);
    write(`${prefix}:parentId`, group.parentId);
    if (group.label !== undefined) write(`${prefix}:label`, group.label);
    write(`${prefix}:type`, group.type);
    if (group.innerLayout !== undefined) write(`${prefix}:innerLayout`, group.innerLayout);
    write(`${prefix}:expandPolicy`, group.expandPolicy);
    if (group.collapsedTemplate !== undefined) write(`${prefix}:collapsedTemplate`, group.collapsedTemplate);
    write(`${prefix}:aggregateEdges`, group.aggregateEdges);
    write(`${prefix}:emptyPolicy`, group.emptyPolicy);
    if (group.zIndex !== undefined) write(`${prefix}:zIndex`, group.zIndex);
    if (group.visible === false) write(`${prefix}:visible`, false);
    for (const [k, v] of Object.entries(group.attrs)) {
      write(`${prefix}:attr:${encodeKeySegment(k)}`, v);
    }
    return emitted;
  }

  private writeViewState(view: ViewState, nextHlc: () => HlcTimestamp): CrdtCell[] {
    const emitted: CrdtCell[] = [];
    const vk = encodeKeySegment(view.viewKey);
    const vp = `view:${vk}:`;
    const write = (key: string, value: unknown, deleted = false) => {
      const cell: CrdtCell = { key, value: clonePlain(value), deleted, hlc: nextHlc() };
      if (this.putCell(cell)) emitted.push(cell);
    };
    write(`${vp}alive`, true);
    write(`${vp}layoutSpec`, view.layoutSpec);
    write(`${vp}layoutSeed`, view.layoutSeed);
    write(`${vp}settings`, view.settings);
    for (const [id, pos] of Object.entries(view.positions)) {
      write(`${vp}pos:${encodeKeySegment(id)}`, [pos[0], pos[1]] as Vec2);
    }
    for (const [id, pin] of Object.entries(view.pinned)) {
      write(`${vp}pin:${encodeKeySegment(id)}`, pin);
    }
    for (const [id, route] of Object.entries(view.edgeRoutes ?? {})) {
      write(`${vp}route:${encodeKeySegment(id)}`, route);
    }
    for (const [zk, frame] of Object.entries(view.zoneFrames ?? {})) {
      write(`${vp}zoneFrame:${encodeKeySegment(zk)}`, frame);
    }
    for (const [gid, gf] of Object.entries(view.groupFrames ?? {})) {
      write(`${vp}groupFrame:${encodeKeySegment(gid)}`, gf);
    }
    for (const [gid, ui] of Object.entries(view.groupUi ?? {})) {
      write(`${vp}groupUi:${encodeKeySegment(gid)}`, ui);
    }
    return emitted;
  }
}

function sortRecordKeys<T>(rec: { [k: string]: T }): { [k: string]: T } {
  const out: { [k: string]: T } = {};
  for (const k of Object.keys(rec).sort()) {
    const v = rec[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export { diffDocumentsToAtomicOps } from './doc-diff';
