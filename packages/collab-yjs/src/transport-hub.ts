import { clonePlain, type ClientId, type Disposable, type PresenceState, type TopoDocument } from '@nova-cbb/topo-core';
import { CrdtTopoDoc, type CrdtUpdate } from './crdt-doc';

export type CollabRole = 'viewer' | 'editor' | 'admin';

export interface CollabTransport {
  connect(initialUpdate: CrdtUpdate): Promise<CrdtUpdate | null>;
  disconnect(): void;
  sendUpdate(update: CrdtUpdate): void;
  sendPresence(state: PresenceState): void;
  onUpdate(cb: (update: CrdtUpdate, fromClientId: ClientId) => void): Disposable;
  onPresence(cb: (state: PresenceState) => void): Disposable;
  onPeerLeave(cb: (clientId: ClientId) => void): Disposable;
  onConnectionChange(cb: (online: boolean) => void): Disposable;
  getOnlineClientIds(): ClientId[];
}

interface HubPeer {
  clientId: ClientId;
  online: boolean;
  updateListeners: Set<(update: CrdtUpdate, fromClientId: ClientId) => void>;
  presenceListeners: Set<(state: PresenceState) => void>;
  leaveListeners: Set<(clientId: ClientId) => void>;
  connListeners: Set<(online: boolean) => void>;
  lastPresence?: PresenceState;
}

interface BufferedPacket {
  fromClientId: ClientId;
  toClientId: ClientId;
  update: CrdtUpdate;
}

/**
 * 内存多端协同中心（用于测试、离线/重连模拟、乱序投递验证与本地演示）。
 * 维护权威 CRDT 合并状态，支持任意数量客户端接入。
 */
export class InMemoryCollabHub {
  private readonly authoritativeDoc = new CrdtTopoDoc();
  private readonly peers = new Map<ClientId, HubPeer>();
  private bufferedMode = false;
  private packetBuffer: BufferedPacket[] = [];

  createTransport(clientId: ClientId): CollabTransport {
    const peer: HubPeer = {
      clientId,
      online: false,
      updateListeners: new Set(),
      presenceListeners: new Set(),
      leaveListeners: new Set(),
      connListeners: new Set(),
    };
    this.peers.set(clientId, peer);

    return {
      connect: async (initialUpdate: CrdtUpdate): Promise<CrdtUpdate | null> => {
        peer.online = true;
        if (initialUpdate.cells.length > 0) {
          const applied = this.authoritativeDoc.mergeUpdate(initialUpdate);
          if (applied.length > 0) {
            this.broadcastUpdate(clientId, { cells: applied });
          }
        }
        // 将其他在线客户端的在线态同步给新接入者
        for (const other of this.peers.values()) {
          if (other.clientId !== clientId && other.online && other.lastPresence) {
            for (const cb of peer.presenceListeners) {
              cb(clonePlain(other.lastPresence));
            }
          }
        }
        const fullState = this.authoritativeDoc.encodeStateUpdate();
        return fullState.cells.length > 0 ? fullState : null;
      },

      disconnect: () => {
        if (!peer.online) return;
        peer.online = false;
        this.notifyPeerLeave(clientId);
      },

      sendUpdate: (update: CrdtUpdate) => {
        if (!peer.online || update.cells.length === 0) return;
        this.authoritativeDoc.mergeUpdate(update);
        this.broadcastUpdate(clientId, update);
      },

      sendPresence: (state: PresenceState) => {
        if (!peer.online) return;
        peer.lastPresence = clonePlain(state);
        for (const other of this.peers.values()) {
          if (other.clientId === clientId || !other.online) continue;
          for (const cb of other.presenceListeners) {
            cb(clonePlain(state));
          }
        }
      },

      onUpdate: (cb) => {
        peer.updateListeners.add(cb);
        return { dispose: () => peer.updateListeners.delete(cb) };
      },

      onPresence: (cb) => {
        peer.presenceListeners.add(cb);
        return { dispose: () => peer.presenceListeners.delete(cb) };
      },

      onPeerLeave: (cb) => {
        peer.leaveListeners.add(cb);
        return { dispose: () => peer.leaveListeners.delete(cb) };
      },

      onConnectionChange: (cb) => {
        peer.connListeners.add(cb);
        return { dispose: () => peer.connListeners.delete(cb) };
      },

      getOnlineClientIds: () => {
        const ids: ClientId[] = [];
        for (const p of this.peers.values()) {
          if (p.online) ids.push(p.clientId);
        }
        ids.sort();
        return ids;
      },
    };
  }

  /** 模拟指定客户端断网或恢复重连 */
  setOffline(clientId: ClientId, offline: boolean): void {
    const peer = this.peers.get(clientId);
    if (!peer) return;
    if (offline) {
      if (!peer.online) return;
      peer.online = false;
      for (const cb of peer.connListeners) cb(false);
      this.notifyPeerLeave(clientId);
    } else {
      if (peer.online) return;
      peer.online = true;
      for (const cb of peer.connListeners) cb(true);
      // 重连后下发 hub 当前全量权威状态补齐缺失更新
      const fullState = this.authoritativeDoc.encodeStateUpdate();
      if (fullState.cells.length > 0) {
        for (const cb of peer.updateListeners) {
          cb(clonePlain(fullState), '__hub__');
        }
      }
      // 同步其他在线客户端的在线态
      for (const other of this.peers.values()) {
        if (other.clientId !== clientId && other.online && other.lastPresence) {
          for (const cb of peer.presenceListeners) {
            cb(clonePlain(other.lastPresence));
          }
        }
      }
    }
  }

  /** 开启/关闭缓冲模式（用于模拟网络乱序投递） */
  setBufferedMode(enabled: boolean): void {
    this.bufferedMode = enabled;
  }

  /** 按指定顺序（默认逆序）冲刷已缓冲的数据包，用于验证 CRDT 乱序收敛 */
  flushOutOfOrder(order?: number[]): number {
    const packets = this.packetBuffer;
    this.packetBuffer = [];
    if (packets.length === 0) return 0;

    const indices = order ?? Array.from({ length: packets.length }, (_, i) => packets.length - 1 - i);
    let delivered = 0;
    for (const idx of indices) {
      const pkt = packets[idx];
      if (!pkt) continue;
      const target = this.peers.get(pkt.toClientId);
      if (!target || !target.online) continue;
      for (const cb of target.updateListeners) {
        cb(clonePlain(pkt.update), pkt.fromClientId);
      }
      delivered += 1;
    }
    return delivered;
  }

  getAuthoritativeDocument(): TopoDocument {
    return this.authoritativeDoc.toTopoDocument();
  }

  private broadcastUpdate(fromClientId: ClientId, update: CrdtUpdate): void {
    for (const other of this.peers.values()) {
      if (other.clientId === fromClientId || !other.online) continue;
      if (this.bufferedMode) {
        this.packetBuffer.push({
          fromClientId,
          toClientId: other.clientId,
          update: clonePlain(update),
        });
      } else {
        for (const cb of other.updateListeners) {
          cb(clonePlain(update), fromClientId);
        }
      }
    }
  }

  private notifyPeerLeave(clientId: ClientId): void {
    for (const other of this.peers.values()) {
      if (other.clientId === clientId || !other.online) continue;
      for (const cb of other.leaveListeners) {
        cb(clientId);
      }
    }
  }
}
