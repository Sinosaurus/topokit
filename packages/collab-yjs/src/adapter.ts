import { VIEW_KEY_NONE, clonePlain, normalizeGroupForest } from '@kaiyangjs/core';
import type {
  AppliedOp,
  AtomicOp,
  ChangeImpact,
  ChangeOrigin,
  ChangeSet,
  ClientId,
  CollabAdapter,
  CollabStatus,
  CollabUndoManager,
  Disposable,
  ElementId,
  IntegrityIssue,
  TopoDocument,
  TopoEngineInstance,
} from '@kaiyangjs/core';
import { CrdtTopoDoc, diffDocumentsToAtomicOps, type CrdtUpdate } from './crdt-doc';
import { createHlcClock, type HlcClock } from './hlc';
import { createPresenceChannel, type CollabPresenceChannel } from './presence';
import { InMemoryCollabHub, type CollabRole, type CollabTransport } from './transport-hub';

export { InMemoryCollabHub, type CollabRole, type CollabTransport };

export interface YjsCollabAdapterOptions {
  clientId: ClientId;
  user: { id: string; name: string; color: string };
  transport: CollabTransport;
  role?: CollabRole;
  conflictPolicy?: 'soft-lock' | 'hard-lock';
  presenceThrottleMs?: number;
  undoMergeWindowMs?: number;
  now?: () => number;
  onIntegrityIssue?: (issue: IntegrityIssue) => void;
}

interface LocalUndoEntry {
  label: string;
  ops: AppliedOp[];
  createdAt: number;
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

function computeImpactFromOps(ops: readonly AtomicOp[]): ChangeImpact {
  const impact = emptyImpact();
  for (const op of ops) {
    switch (op.op) {
      case 'node.add':
        impact.nodes.added.push(op.node.id);
        impact.structureChanged = true;
        break;
      case 'node.remove':
        impact.nodes.removed.push(op.id);
        impact.structureChanged = true;
        break;
      case 'node.update':
        impact.nodes.updated.push(op.id);
        if (op.patch.groupId !== undefined) impact.structureChanged = true;
        break;
      case 'edge.add':
        impact.edges.added.push(op.edge.id);
        impact.structureChanged = true;
        break;
      case 'edge.remove':
        impact.edges.removed.push(op.id);
        impact.structureChanged = true;
        break;
      case 'edge.update':
        impact.edges.updated.push(op.id);
        if (op.patch.source !== undefined || op.patch.target !== undefined) {
          impact.structureChanged = true;
        }
        break;
      case 'group.add':
        impact.groups.added.push(op.group.id);
        impact.structureChanged = true;
        break;
      case 'group.remove':
        impact.groups.removed.push(op.id);
        impact.structureChanged = true;
        break;
      case 'group.update':
        impact.groups.updated.push(op.id);
        if (op.patch.parentId !== undefined) impact.structureChanged = true;
        break;
      case 'position.set':
      case 'pin.set':
      case 'route.set':
      case 'zoneFrame.set':
      case 'groupFrame.set':
        impact.geometryChanged = true;
        break;
      case 'view.create':
      case 'view.remove':
      case 'doc.activeView.set':
      case 'groupUi.set':
      case 'view.layoutSpec.set':
      case 'view.settings.set':
        impact.viewChanged = true;
        break;
      case 'style.override.set':
      case 'style.class.upsert':
      case 'style.class.remove':
      case 'style.assign':
      case 'encoding.upsert':
      case 'encoding.remove':
      case 'theme.set':
        impact.styleChanged = true;
        break;
      default:
        break;
    }
  }
  return impact;
}

function extractTouchedElementIds(ops: readonly AtomicOp[]): ElementId[] {
  const ids = new Set<ElementId>();
  for (const op of ops) {
    switch (op.op) {
      case 'node.remove':
      case 'node.update':
      case 'edge.remove':
      case 'edge.update':
      case 'group.remove':
      case 'group.update':
      case 'position.set':
      case 'pin.set':
      case 'route.set':
      case 'groupFrame.set':
      case 'groupUi.set':
      case 'style.override.set':
      case 'style.assign':
        ids.add(op.id);
        break;
      default:
        break;
    }
  }
  return Array.from(ids);
}

function hasExternalAttrsMutation(ops: readonly AtomicOp[]): boolean {
  for (const op of ops) {
    if (op.op === 'node.update' || op.op === 'edge.update') {
      if (op.patch.attrs && Object.keys(op.patch.attrs).length > 0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * `@kaiyangjs/collab-yjs` 核心协同适配器，严格实现 `CollabAdapter` 协议：
 * - INV-COLLAB-01：扁平 CRDT LWW-Map + HLC 强最终一致收敛（含离线队列与乱序同步）
 * - INV-COLLAB-02：draggingPreview / cursor 经由节流 PresenceChannel 广播，零文档污染
 * - INV-COLLAB-03：Per-Client Local CollabUndoManager，仅撤销本客户端提交的操作
 * - T-COLLAB-01 & 分组成环自愈：字典序最小在线客户端确定性修复悬空边与分组成环
 * - RBAC（viewer 拒写）、attrsPolicy='external' 写保护、soft-lock / hard-lock 5s 租约
 */
export class YjsCollabAdapter implements CollabAdapter {
  readonly clientId: ClientId;
  readonly presence: CollabPresenceChannel;
  readonly undoManager: CollabUndoManager;
  readonly crdtDoc = new CrdtTopoDoc();
  conflictPolicy: 'soft-lock' | 'hard-lock';

  private _status: CollabStatus = 'offline';
  private readonly role: CollabRole;
  private readonly transport: CollabTransport;
  private readonly clock: HlcClock;
  private readonly now: () => number;
  private readonly undoMergeWindowMs: number;
  private readonly onIntegrityIssue?: (issue: IntegrityIssue) => void;

  private readonly remoteListeners = new Set<(cs: ChangeSet) => void>();
  private readonly statusListeners = new Set<(s: CollabStatus) => void>();
  private readonly transportDisposables: Disposable[] = [];

  private offlineQueue: CrdtUpdate[] = [];
  private undoStack: LocalUndoEntry[] = [];
  private redoStack: LocalUndoEntry[] = [];
  private readonly maxUndoEntries = 200;
  private captureStopped = false;
  private remoteTxSeq = 1;
  private connectPromise: Promise<TopoDocument> | null = null;
  private disposed = false;

  constructor(options: YjsCollabAdapterOptions) {
    this.clientId = options.clientId;
    this.role = options.role ?? 'editor';
    this.transport = options.transport;
    this.conflictPolicy = options.conflictPolicy ?? 'soft-lock';
    this.now = options.now ?? (() => Date.now());
    this.undoMergeWindowMs = options.undoMergeWindowMs ?? 500;
    this.onIntegrityIssue = options.onIntegrityIssue;
    this.clock = createHlcClock(this.clientId, this.now);

    this.presence = createPresenceChannel({
      clientId: this.clientId,
      user: options.user,
      initialViewKey: VIEW_KEY_NONE,
      throttleMs: options.presenceThrottleMs,
      now: this.now,
      onBroadcastLocal: (state) => {
        if (this._status === 'live') {
          this.transport.sendPresence(state);
        }
      },
    });

    this.undoManager = {
      undo: () => this.performLocalUndo(),
      redo: () => this.performLocalRedo(),
      canUndo: () => this.undoStack.length > 0,
      canRedo: () => this.redoStack.length > 0,
      stopCapturing: () => {
        this.captureStopped = true;
      },
    };
  }

  get status(): CollabStatus {
    return this._status;
  }

  private setStatus(next: CollabStatus): void {
    if (this._status === next) return;
    this._status = next;
    for (const cb of this.statusListeners) {
      cb(next);
    }
  }

  async connect(local: TopoDocument | null): Promise<TopoDocument> {
    if (this.disposed) {
      throw new Error('E_COLLAB_DENIED: CollabAdapter has been disposed');
    }
    if (this._status === 'live') {
      return this.crdtDoc.toTopoDocument();
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    const run = async (): Promise<TopoDocument> => {
      this.setStatus('connecting');
      for (const d of this.transportDisposables) d.dispose();
      this.transportDisposables.length = 0;

      // 注册传输层订阅
      this.transportDisposables.push(
        this.transport.onUpdate((update, fromClientId) => {
          this.handleIncomingUpdate(update, fromClientId);
        }),
        this.transport.onPresence((state) => {
          this.presence.applyRemoteState(state);
        }),
        this.transport.onPeerLeave((peerId) => {
          this.presence.removePeer(peerId);
        }),
        this.transport.onConnectionChange((online) => {
          if (!online) {
            this.setStatus('reconnecting');
          } else {
            this.setStatus('syncing');
            this.flushOfflineQueue();
            this.setStatus('live');
            this.presence.flushLocal();
          }
        })
      );

      try {
        let initialUpdate: CrdtUpdate = { cells: [] };
        if (local) {
          initialUpdate = this.crdtDoc.importDocument(local, () => this.clock.tick());
        }

        this.setStatus('syncing');
        const remoteState = await this.transport.connect(initialUpdate);
        if (remoteState && remoteState.cells.length > 0) {
          for (const cell of remoteState.cells) {
            this.clock.receive(cell.hlc);
          }
          this.crdtDoc.mergeUpdate(remoteState);
        }

        this.setStatus('live');
        // 初始同步完成后检查并执行确定性自愈
        this.healStructuralAnomalies();
        return this.crdtDoc.toTopoDocument();
      } catch (err) {
        for (const d of this.transportDisposables) d.dispose();
        this.transportDisposables.length = 0;
        this.setStatus('offline');
        throw err;
      }
    };

    const promise = run().finally(() => {
      if (this.connectPromise === promise) {
        this.connectPromise = null;
      }
    });
    this.connectPromise = promise;
    return promise;
  }

  pushLocal(cs: ChangeSet): void {
    if (this.disposed) return;
    // 远端同步来的变更绝不再回推
    if (cs.origin === 'remote' || cs.ops.length === 0) return;

    // 1. RBAC 校验：viewer 不可写
    if (this.role === 'viewer') {
      throw new Error('E_COLLAB_DENIED: Viewer role is read-only and cannot push changes');
    }

    const atomicOps = cs.ops.map((a) => a.op);

    // 2. attrsPolicy === 'external' 写保护（直读单元格避免全量快照）
    if (
      this.crdtDoc.getAttrsPolicy() === 'external' &&
      cs.origin !== 'external' &&
      cs.origin !== 'system' &&
      hasExternalAttrsMutation(atomicOps)
    ) {
      throw new Error(
        'E_COLLAB_DENIED: Document attrsPolicy is "external"; attrs mutations require external/system origin'
      );
    }

    // 3. hard-lock 5s 租约校验
    if (this.conflictPolicy === 'hard-lock') {
      const touched = extractTouchedElementIds(atomicOps);
      for (const id of touched) {
        const owner = this.presence.getActiveLeaseOwner(id, this.clientId);
        if (owner !== null) {
          throw new Error(`E_COLLAB_DENIED: Element "${id}" is hard-locked by client "${owner}"`);
        }
      }
    }

    // 4. 写入本地 CRDT 文档
    const emittedCells = [];
    for (const op of atomicOps) {
      emittedCells.push(...this.crdtDoc.applyAtomicOp(op, () => this.clock.tick()));
    }

    // 5. 记录到本客户端独立 UndoManager（INV-COLLAB-03）
    if (cs.origin !== 'history' && cs.origin !== 'system') {
      this.recordLocalUndoEntry(cs.label, cs.ops);
    }

    if (emittedCells.length === 0) return;
    const update: CrdtUpdate = { cells: emittedCells };

    // 6. 在线即刻广播，离线则入队待重连补齐
    if (this._status === 'live') {
      this.transport.sendUpdate(update);
    } else {
      this.offlineQueue.push(update);
    }
  }

  onRemote(cb: (cs: ChangeSet) => void): Disposable {
    this.remoteListeners.add(cb);
    return {
      dispose: () => {
        this.remoteListeners.delete(cb);
      },
    };
  }

  onStatus(cb: (s: CollabStatus) => void): Disposable {
    this.statusListeners.add(cb);
    return {
      dispose: () => {
        this.statusListeners.delete(cb);
      },
    };
  }

  /** 获取当前 CRDT 投影后的权威 TopoDocument 快照 */
  getDocumentSnapshot(): TopoDocument {
    return this.crdtDoc.toTopoDocument();
  }

  /**
   * 确定性结构自愈（T-COLLAB-01 & 分组成环）：
   * 仅由当前在线客户端中字典序最小的 clientId 执行写回，避免多端重复修复风暴。
   * 返回本次实际执行的自愈操作数。
   */
  healStructuralAnomalies(): AtomicOp[] {
    const online = this.transport.getOnlineClientIds();
    if (online.length === 0 || online[0] !== this.clientId) {
      return [];
    }
    if (this.role === 'viewer') return [];

    const beforeDoc = this.crdtDoc.toTopoDocument();
    const healOps: AtomicOp[] = [];

    // 1. 悬空边检测与清理（T-COLLAB-01；支持节点与分组作为端点）
    const endpointIds = new Set<ElementId>([
      ...beforeDoc.graph.nodes.map((n) => n.id),
      ...beforeDoc.groups.map((g) => g.id),
    ]);
    const danglingEdgeIds: ElementId[] = [];
    for (const edge of beforeDoc.graph.edges) {
      if (!endpointIds.has(edge.source) || !endpointIds.has(edge.target)) {
        danglingEdgeIds.push(edge.id);
        healOps.push({ op: 'edge.remove', id: edge.id });
      }
    }
    if (danglingEdgeIds.length > 0) {
      this.onIntegrityIssue?.({
        kind: 'dangling-edge',
        ids: danglingEdgeIds,
        resolution: 'auto-fixed',
        detail: `Healed by elected client ${this.clientId}`,
      });
    }

    // 2. 分组成环检测与破环（复用 Core 的 normalizeGroupForest 最大 ID 破环规则）
    const norm = normalizeGroupForest(beforeDoc.groups);
    if (norm.brokenCycles.length > 0) {
      const brokenIds: ElementId[] = [];
      for (const gid of norm.brokenCycles) {
        brokenIds.push(gid);
        healOps.push({ op: 'group.update', id: gid, patch: { parentId: null } });
      }
      this.onIntegrityIssue?.({
        kind: 'group-cycle',
        ids: brokenIds,
        resolution: 'auto-fixed',
        detail: `Broken group cycle by elected client ${this.clientId}`,
      });
    }

    if (healOps.length === 0) return [];

    const emittedCells = [];
    for (const op of healOps) {
      emittedCells.push(...this.crdtDoc.applyAtomicOp(op, () => this.clock.tick()));
    }
    if (emittedCells.length > 0) {
      const update: CrdtUpdate = { cells: emittedCells };
      if (this._status === 'live') {
        this.transport.sendUpdate(update);
      } else {
        this.offlineQueue.push(update);
      }
      // 通知本地引擎同步自愈结果
      this.emitChangeSetToEngine('collab:self-heal', 'remote', this.clientId, healOps);
    }

    return healOps;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.presence.dispose?.();
    for (const d of this.transportDisposables) d.dispose();
    this.transportDisposables.length = 0;
    this.transport.disconnect();
    this.setStatus('offline');
    this.remoteListeners.clear();
    this.statusListeners.clear();
  }

  private handleIncomingUpdate(update: CrdtUpdate, fromClientId: ClientId): void {
    if (this.disposed || update.cells.length === 0) return;

    const beforeDoc = this.crdtDoc.toTopoDocument();
    for (const cell of update.cells) {
      this.clock.receive(cell.hlc);
    }
    const appliedCells = this.crdtDoc.mergeUpdate(update);
    if (appliedCells.length === 0) return;

    const afterDoc = this.crdtDoc.toTopoDocument();
    const diffOps = diffDocumentsToAtomicOps(beforeDoc, afterDoc);
    if (diffOps.length > 0) {
      this.emitChangeSetToEngine('collab:remote-sync', 'remote', fromClientId, diffOps);
    }

    // 合并远端更新后检查是否出现并发引发的悬空边或分组成环
    this.healStructuralAnomalies();
  }

  private flushOfflineQueue(): void {
    if (this.offlineQueue.length === 0) return;
    const queued = this.offlineQueue;
    this.offlineQueue = [];
    const mergedCells = queued.flatMap((u) => u.cells);
    if (mergedCells.length > 0) {
      this.transport.sendUpdate({ cells: mergedCells });
    }
  }

  private recordLocalUndoEntry(label: string, ops: readonly AppliedOp[]): void {
    const currentTime = this.now();
    const clonedOps = clonePlain(ops) as AppliedOp[];
    const top = this.undoStack[this.undoStack.length - 1];

    if (!this.captureStopped && top && top.label === label && currentTime - top.createdAt <= this.undoMergeWindowMs) {
      top.ops.push(...clonedOps);
      top.createdAt = currentTime;
    } else {
      this.undoStack.push({ label, ops: clonedOps, createdAt: currentTime });
      if (this.undoStack.length > this.maxUndoEntries) {
        this.undoStack.splice(0, this.undoStack.length - this.maxUndoEntries);
      }
    }
    this.captureStopped = false;
    this.redoStack = [];
  }

  private performLocalUndo(): boolean {
    const entry = this.undoStack.pop();
    if (!entry) return false;
    this.captureStopped = true;

    const reverseOps: AtomicOp[] = [];
    for (let i = entry.ops.length - 1; i >= 0; i--) {
      const item = entry.ops[i];
      if (item) reverseOps.push(clonePlain(item.inverse));
    }

    const emittedCells = [];
    for (const op of reverseOps) {
      emittedCells.push(...this.crdtDoc.applyAtomicOp(op, () => this.clock.tick()));
    }

    if (emittedCells.length > 0) {
      const update: CrdtUpdate = { cells: emittedCells };
      if (this._status === 'live') {
        this.transport.sendUpdate(update);
      } else {
        this.offlineQueue.push(update);
      }
      this.emitChangeSetToEngine(`undo:${entry.label}`, 'history', this.clientId, reverseOps);
    }

    this.redoStack.push(entry);
    if (this.redoStack.length > this.maxUndoEntries) {
      this.redoStack.splice(0, this.redoStack.length - this.maxUndoEntries);
    }
    return true;
  }

  private performLocalRedo(): boolean {
    const entry = this.redoStack.pop();
    if (!entry) return false;
    this.captureStopped = true;

    const forwardOps: AtomicOp[] = entry.ops.map((item) => clonePlain(item.op));
    const emittedCells = [];
    for (const op of forwardOps) {
      emittedCells.push(...this.crdtDoc.applyAtomicOp(op, () => this.clock.tick()));
    }

    if (emittedCells.length > 0) {
      const update: CrdtUpdate = { cells: emittedCells };
      if (this._status === 'live') {
        this.transport.sendUpdate(update);
      } else {
        this.offlineQueue.push(update);
      }
      this.emitChangeSetToEngine(`redo:${entry.label}`, 'history', this.clientId, forwardOps);
    }

    this.undoStack.push(entry);
    if (this.undoStack.length > this.maxUndoEntries) {
      this.undoStack.splice(0, this.undoStack.length - this.maxUndoEntries);
    }
    return true;
  }

  private emitChangeSetToEngine(
    label: string,
    origin: ChangeOrigin,
    sourceClientId: ClientId,
    ops: readonly AtomicOp[]
  ): void {
    const appliedOps: AppliedOp[] = ops.map((op) => ({ op, inverse: op }));
    const cs: ChangeSet = {
      txId: `collab-tx-${this.remoteTxSeq++}`,
      label,
      origin,
      clientId: sourceClientId,
      hlc: this.clock.peek(),
      ops: appliedOps,
      impact: computeImpactFromOps(ops),
    };
    for (const cb of this.remoteListeners) {
      cb(cs);
    }
  }
}

/**
 * 将 `YjsCollabAdapter` 双向挂载到 `TopoEngineInstance`：
 * - 本地已提交的引擎变更自动推送到 `adapter.pushLocal(cs)`；
 * - 远端同步与协同 Undo/Redo 变更以 `origin: 'remote', recordHistory: false` 应用回本地引擎，杜绝回环；
 * - 转发 `collab:status` 与 `presence:change` 事件到 `engine.events`。
 */
export function attachCollabToEngine(engine: TopoEngineInstance, adapter: CollabAdapter): Disposable {
  let applyingRemote = false;

  const offEngineChange = engine.events.on('change', (cs) => {
    if (applyingRemote) return;
    if (cs.origin === 'remote') return;
    adapter.pushLocal(cs);
  });

  const offRemote = adapter.onRemote((cs) => {
    applyingRemote = true;
    try {
      engine.transaction(
        cs.label,
        (apply) => {
          for (const { op } of cs.ops) {
            if (!isSafeToApply(engine, op)) continue;
            apply(op);
          }
        },
        { origin: 'remote', recordHistory: false }
      );
    } finally {
      applyingRemote = false;
    }
  });

  const offStatus = adapter.onStatus((status) => {
    engine.events.emit('collab:status', { status });
  });

  const offPresence = adapter.presence.onChange((clients) => {
    engine.events.emit('presence:change', { clients });
  });

  return {
    dispose() {
      offEngineChange.dispose();
      offRemote.dispose();
      offStatus.dispose();
      offPresence.dispose();
    },
  };
}

/** 幂等防御：避免远端重复删除或对已删除节点执行更新时抛错 */
function isSafeToApply(engine: TopoEngineInstance, op: AtomicOp): boolean {
  switch (op.op) {
    case 'node.add':
      return !engine.state.getNode(op.node.id);
    case 'node.remove':
    case 'node.update':
      return Boolean(engine.state.getNode(op.id));
    case 'edge.add': {
      const hasEndpoint = (id: ElementId) => Boolean(engine.state.getNode(id) || engine.state.getGroup(id));
      return !engine.state.getEdge(op.edge.id) && hasEndpoint(op.edge.source) && hasEndpoint(op.edge.target);
    }
    case 'edge.remove':
    case 'edge.update':
      return Boolean(engine.state.getEdge(op.id));
    case 'group.add':
      return !engine.state.getGroup(op.group.id);
    case 'group.remove':
    case 'group.update':
      return Boolean(engine.state.getGroup(op.id));
    default:
      return true;
  }
}
