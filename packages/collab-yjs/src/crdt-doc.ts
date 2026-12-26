import { clonePlain } from '@kaiyangjs/core';
import type {
  AtomicOp,
  Attrs,
  EdgeRecord,
  GroupRecord,
  HlcTimestamp,
  NodeRecord,
  TopoDocument,
  Vec2,
  ViewState,
} from '@kaiyangjs/core';
import { compareHlc } from './hlc';
import { materializeTopoDocument } from './crdt-materialize';
import {
  CRDT_EDGE_FIELD_GUARD,
  CRDT_GROUP_FIELD_GUARD,
  CRDT_NODE_FIELD_GUARD,
  encodeKeySegment,
  stableEqual,
  type CrdtCell,
  type CrdtUpdate,
  type YDocLike,
  type YMapLike,
} from './crdt-types';

export {
  CRDT_EDGE_FIELD_GUARD,
  CRDT_GROUP_FIELD_GUARD,
  CRDT_NODE_FIELD_GUARD,
  type CrdtCell,
  type CrdtUpdate,
  type YDocLike,
  type YMapLike,
};

/**
 * 扁平无数组 CRDT 拓扑文档存储：
 * - 所有集合（nodes / edges / groups / views.* / styles.* / dimensions / extensions）均为键控 Map；
 * - 节点坐标 `view:<vk>:pos:<id>` 以 `[x, y]` 原子元组整体作为 LWW 单元，避免 X/Y 撕裂；
 * - 节点/边/分组的属性按字段拆分为独立 LWW 单元，使并发修改不同字段（如 label 与 groupId）无损合并；
 * - 任意到达顺序的 `mergeUpdate` 保证收敛到逐位一致的 `TopoDocument`（INV-COLLAB-01）。
 */
export class CrdtTopoDoc {
  private readonly cells = new Map<string, CrdtCell>();
  private boundYDoc: { doc: YDocLike; map: YMapLike<CrdtCell>; observer?: () => void } | null = null;
  private applyingFromYDoc = false;

  /** 直接读取 attrsPolicy 单元格，避免构造完整 TopoDocument 快照 */
  getAttrsPolicy(): 'collab' | 'external' {
    const cell = this.cells.get('doc:attrsPolicy');
    if (!cell || cell.deleted) return 'collab';
    return cell.value === 'external' ? 'external' : 'collab';
  }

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
    if (this.boundYDoc && !this.applyingFromYDoc) {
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
    if (this.boundYDoc?.observer) {
      this.boundYDoc.map.unobserve?.(this.boundYDoc.observer);
    }
    const ymap = ydoc.getMap<CrdtCell>(mapName);
    this.boundYDoc = { doc: ydoc, map: ymap };
    // 先将 Y.Doc 中已有单元格合入本地
    const incoming: CrdtCell[] = [];
    ymap.forEach((cell) => {
      if (cell && typeof cell.key === 'string') {
        incoming.push(cell);
      }
    });
    if (incoming.length > 0) {
      this.applyingFromYDoc = true;
      try {
        this.mergeUpdate({ cells: incoming });
      } finally {
        this.applyingFromYDoc = false;
      }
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
    // 监听后续远端 Yjs 更新（跳过本地 origin）
    const observer = (...args: unknown[]) => {
      const tx = args[1] as { origin?: unknown } | undefined;
      if (tx?.origin === 'topo-crdt' || tx?.origin === 'topo-crdt-init') return;
      const remoteCells: CrdtCell[] = [];
      ymap.forEach((cell) => {
        if (cell && typeof cell.key === 'string') {
          remoteCells.push(cell);
        }
      });
      if (remoteCells.length === 0) return;
      this.applyingFromYDoc = true;
      try {
        this.mergeUpdate({ cells: remoteCells });
      } finally {
        this.applyingFromYDoc = false;
      }
    };
    if (ymap.observe) {
      ymap.observe(observer);
      this.boundYDoc.observer = observer;
    }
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

    const hadExistingCells = this.cells.size > 0;
    for (const node of doc.graph.nodes) {
      emitted.push(...this.writeNodeRecord(node, nextHlc, hadExistingCells));
    }
    for (const edge of doc.graph.edges) {
      emitted.push(...this.writeEdgeRecord(edge, nextHlc, hadExistingCells));
    }
    for (const group of doc.groups) {
      emitted.push(...this.writeGroupRecord(group, nextHlc, hadExistingCells));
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
        if ('rotation' in op.patch) {
          write(`${prefix}:rotation`, op.patch.rotation ?? null, op.patch.rotation === undefined);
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
      case 'view.remove': {
        const prefix = `view:${encodeKeySegment(op.view)}`;
        this.tombstoneStalePrefixCells(prefix, new Set(), write);
        break;
      }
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
    return materializeTopoDocument(this.cells);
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
      if (!existing || existing.deleted || !stableEqual(existing.value, v)) {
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

  private tombstoneStalePrefixCells(
    prefix: string,
    writtenKeys: ReadonlySet<string>,
    write: (key: string, value: unknown, deleted?: boolean) => void
  ): void {
    const scope = `${prefix}:`;
    const stale: string[] = [];
    for (const [k, cell] of this.cells) {
      if (k.startsWith(scope) && !cell.deleted && !writtenKeys.has(k)) {
        stale.push(k);
      }
    }
    for (const k of stale) {
      write(k, null, true);
    }
  }

  private writeNodeRecord(node: NodeRecord, nextHlc: () => HlcTimestamp, tombstoneStale = true): CrdtCell[] {
    const emitted: CrdtCell[] = [];
    const writtenKeys = new Set<string>();
    const prefix = `node:${encodeKeySegment(node.id)}`;
    const write = (key: string, value: unknown, deleted = false) => {
      writtenKeys.add(key);
      const cell: CrdtCell = { key, value: clonePlain(value), deleted, hlc: nextHlc() };
      if (this.putCell(cell)) emitted.push(cell);
    };
    write(`${prefix}:alive`, true);
    write(`${prefix}:type`, node.type);
    if (node.label !== undefined) write(`${prefix}:label`, node.label);
    write(`${prefix}:groupId`, node.groupId);
    if (node.ports !== undefined) write(`${prefix}:ports`, node.ports);
    if (node.rotation !== undefined) write(`${prefix}:rotation`, node.rotation);
    if (node.zIndex !== undefined) write(`${prefix}:zIndex`, node.zIndex);
    if (node.visible === false) write(`${prefix}:visible`, false);
    for (const [k, v] of Object.entries(node.attrs)) {
      write(`${prefix}:attr:${encodeKeySegment(k)}`, v);
    }
    if (tombstoneStale) {
      this.tombstoneStalePrefixCells(prefix, writtenKeys, write);
    }
    return emitted;
  }

  private writeEdgeRecord(edge: EdgeRecord, nextHlc: () => HlcTimestamp, tombstoneStale = true): CrdtCell[] {
    const emitted: CrdtCell[] = [];
    const writtenKeys = new Set<string>();
    const prefix = `edge:${encodeKeySegment(edge.id)}`;
    const write = (key: string, value: unknown, deleted = false) => {
      writtenKeys.add(key);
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
    if (tombstoneStale) {
      this.tombstoneStalePrefixCells(prefix, writtenKeys, write);
    }
    return emitted;
  }

  private writeGroupRecord(group: GroupRecord, nextHlc: () => HlcTimestamp, tombstoneStale = true): CrdtCell[] {
    const emitted: CrdtCell[] = [];
    const writtenKeys = new Set<string>();
    const prefix = `group:${encodeKeySegment(group.id)}`;
    const write = (key: string, value: unknown, deleted = false) => {
      writtenKeys.add(key);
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
    if (tombstoneStale) {
      this.tombstoneStalePrefixCells(prefix, writtenKeys, write);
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

export { diffDocumentsToAtomicOps } from './doc-diff';
