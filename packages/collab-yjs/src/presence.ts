import { clonePlain } from '@kaiyangjs/core';
import type { ClientId, Disposable, ElementId, PresenceChannel, PresenceState, ViewKey } from '@kaiyangjs/core';

export const DEFAULT_PRESENCE_THROTTLE_MS = 50;
export const DEFAULT_LEASE_TTL_MS = 5000;

export interface PresenceChannelOptions {
  clientId: ClientId;
  user: { id: string; name: string; color: string };
  initialViewKey: ViewKey;
  /** 高频在线态（cursor / draggingPreview）的节流窗口，默认 50ms（20 Hz） */
  throttleMs?: number;
  /** 可注入时钟，便于确定性测试与零 DOM 依赖 */
  now?: () => number;
  /** 本地在线态需要广播给远端时的回调 */
  onBroadcastLocal?: (state: PresenceState) => void;
}

export interface CollabPresenceChannel extends PresenceChannel {
  /** 立即冲刷被节流的本地在线态（例如拖拽结束时） */
  flushLocal(): void;
  /** 接收远端客户端发来的在线态快照 */
  applyRemoteState(state: PresenceState): void;
  /** 远端客户端离线时移除其在线态 */
  removePeer(clientId: ClientId): void;
  /** hard-lock 模式下为指定元素申请/续期编辑租约（默认 5000ms） */
  acquireLease(ids: readonly ElementId[], ttlMs?: number): boolean;
  /** 释放本地持有的部分或全部租约 */
  releaseLease(ids?: readonly ElementId[]): void;
  /** 查询指定元素当前是否被其他客户端持有未过期的硬锁租约 */
  getActiveLeaseOwner(elementId: ElementId, excludeClientId?: ClientId): ClientId | null;
  /** 查询指定元素当前是否被其他客户端软锁（dragging 列表中） */
  getSoftLockHolders(elementId: ElementId, excludeClientId?: ClientId): ClientId[];
  /** 获取本地广播计数（用于验证节流与 INV-COLLAB-02） */
  readonly broadcastCount: number;
  /** 释放节流定时器与监听器 */
  dispose?(): void;
}

/**
 * 协同在线态通道实现：
 * - INV-COLLAB-02：cursor / draggingPreview 仅经由 Presence 通道广播，50ms 节流，绝不写入 CRDT 文档；
 * - 支持 soft-lock（dragging 提示）与 hard-lock（5s 租约，自动过期失效）。
 */
export function createPresenceChannel(options: PresenceChannelOptions): CollabPresenceChannel {
  const {
    clientId,
    user,
    initialViewKey,
    throttleMs = DEFAULT_PRESENCE_THROTTLE_MS,
    now = () => Date.now(),
    onBroadcastLocal,
  } = options;

  const states = new Map<ClientId, PresenceState>();
  const listeners = new Set<(changed: ClientId[]) => void>();
  let lastBroadcastAt = -Infinity;
  let pendingBroadcast = false;
  type TimerHost = {
    setTimeout?: (cb: () => void, ms: number) => unknown;
    clearTimeout?: (handle: unknown) => void;
  };
  const timers = globalThis as TimerHost;
  let trailingTimer: unknown = null;
  let totalBroadcasts = 0;

  const clearTrailingTimer = () => {
    if (trailingTimer !== null) {
      timers.clearTimeout?.(trailingTimer);
      trailingTimer = null;
    }
  };

  const initialLocal: PresenceState = {
    clientId,
    user: clonePlain(user),
    viewKey: initialViewKey,
    cursor: null,
    selection: [],
    dragging: [],
  };
  states.set(clientId, initialLocal);

  const notify = (changed: ClientId[]) => {
    if (changed.length === 0) return;
    for (const cb of listeners) {
      cb(changed);
    }
  };

  const broadcastNow = () => {
    clearTrailingTimer();
    const local = states.get(clientId);
    if (!local) return;
    lastBroadcastAt = now();
    pendingBroadcast = false;
    totalBroadcasts += 1;
    onBroadcastLocal?.(clonePlain(local));
  };

  const pruneExpiredLeases = (
    state: PresenceState,
    currentTime: number
  ): Array<{ id: ElementId; expiresAt: number }> => {
    if (!state.leases || state.leases.length === 0) return [];
    return state.leases.filter((l) => l.expiresAt > currentTime);
  };

  return {
    get broadcastCount() {
      return totalBroadcasts;
    },

    setLocal(patch) {
      const current = states.get(clientId) ?? initialLocal;
      const next: PresenceState = {
        ...current,
        ...clonePlain(patch),
        clientId,
      };
      // 如果明确清除了 draggingPreview，则删除字段避免残留
      if (patch.draggingPreview === undefined && 'draggingPreview' in patch) {
        delete next.draggingPreview;
      }
      states.set(clientId, next);
      notify([clientId]);

      // 判断是否仅更新高频字段（cursor / draggingPreview / viewport）
      const keys = Object.keys(patch);
      const isHighFreqOnly =
        keys.length > 0 && keys.every((k) => k === 'cursor' || k === 'draggingPreview' || k === 'viewport');

      const elapsed = now() - lastBroadcastAt;
      if (!isHighFreqOnly || throttleMs <= 0 || elapsed >= throttleMs) {
        broadcastNow();
      } else {
        pendingBroadcast = true;
        if (trailingTimer === null && typeof timers.setTimeout === 'function') {
          trailingTimer = timers.setTimeout(
            () => {
              trailingTimer = null;
              if (pendingBroadcast) {
                broadcastNow();
              }
            },
            Math.max(0, throttleMs - elapsed)
          );
        }
      }
    },

    flushLocal() {
      if (pendingBroadcast) {
        broadcastNow();
      }
    },

    dispose() {
      clearTrailingTimer();
      pendingBroadcast = false;
      listeners.clear();
    },

    getAll(): ReadonlyMap<ClientId, PresenceState> {
      const result = new Map<ClientId, PresenceState>();
      for (const [cid, st] of states) {
        result.set(cid, clonePlain(st));
      }
      return result;
    },

    onChange(cb): Disposable {
      listeners.add(cb);
      return {
        dispose() {
          listeners.delete(cb);
        },
      };
    },

    applyRemoteState(remoteState) {
      if (remoteState.clientId === clientId) return;
      states.set(remoteState.clientId, clonePlain(remoteState));
      notify([remoteState.clientId]);
    },

    removePeer(peerClientId) {
      if (peerClientId === clientId) return;
      if (states.delete(peerClientId)) {
        notify([peerClientId]);
      }
    },

    acquireLease(ids, ttlMs = DEFAULT_LEASE_TTL_MS): boolean {
      const currentTime = now();
      // 先检查是否有其他客户端持有未过期租约
      for (const id of ids) {
        const owner = this.getActiveLeaseOwner(id, clientId);
        if (owner !== null) {
          return false;
        }
      }
      const local = states.get(clientId) ?? initialLocal;
      const active = pruneExpiredLeases(local, currentTime);
      const leaseMap = new Map<ElementId, number>();
      for (const item of active) {
        leaseMap.set(item.id, item.expiresAt);
      }
      const expiresAt = currentTime + ttlMs;
      for (const id of ids) {
        leaseMap.set(id, expiresAt);
      }
      const nextLeases = Array.from(leaseMap.entries()).map(([id, exp]) => ({
        id,
        expiresAt: exp,
      }));
      this.setLocal({ leases: nextLeases });
      return true;
    },

    releaseLease(ids) {
      const local = states.get(clientId);
      if (!local || !local.leases || local.leases.length === 0) return;
      if (!ids) {
        this.setLocal({ leases: [] });
        return;
      }
      const drop = new Set(ids);
      const remaining = local.leases.filter((l) => !drop.has(l.id));
      this.setLocal({ leases: remaining });
    },

    getActiveLeaseOwner(elementId, excludeClientId = clientId): ClientId | null {
      const currentTime = now();
      for (const [cid, st] of states) {
        if (cid === excludeClientId) continue;
        if (!st.leases) continue;
        for (const lease of st.leases) {
          if (lease.id === elementId && lease.expiresAt > currentTime) {
            return cid;
          }
        }
      }
      return null;
    },

    getSoftLockHolders(elementId, excludeClientId = clientId): ClientId[] {
      const holders: ClientId[] = [];
      for (const [cid, st] of states) {
        if (cid === excludeClientId) continue;
        if (st.dragging.includes(elementId)) {
          holders.push(cid);
        }
      }
      holders.sort();
      return holders;
    },
  };
}
