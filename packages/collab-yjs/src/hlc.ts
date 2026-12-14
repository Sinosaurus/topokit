import type { ClientId, HlcTimestamp } from '@nova-cbb/topo-core';

/**
 * 严格全序比较两个混合逻辑时钟（HLC）时间戳。
 * 比较顺序：wall（物理毫秒） -> logical（逻辑计数） -> clientId（字典序）。
 * 返回负数表示 a < b，0 表示相等，正数表示 a > b。
 */
export function compareHlc(a: HlcTimestamp, b: HlcTimestamp): number {
  if (a.wall !== b.wall) return a.wall < b.wall ? -1 : 1;
  if (a.logical !== b.logical) return a.logical < b.logical ? -1 : 1;
  if (a.clientId === b.clientId) return 0;
  return a.clientId < b.clientId ? -1 : 1;
}

export interface HlcClock {
  readonly clientId: ClientId;
  /** 生成下一个严格递增的本地 HLC 时间戳 */
  tick(): HlcTimestamp;
  /** 合并远端 HLC 时间戳，保证因果偏序单调推进 */
  receive(remote: HlcTimestamp): HlcTimestamp;
  /** 查看当前时钟快照（不推进） */
  peek(): HlcTimestamp;
}

export function createHlcClock(
  clientId: ClientId,
  now: () => number = () => Date.now()
): HlcClock {
  let lastWall = 0;
  let lastLogical = 0;

  return {
    clientId,
    tick(): HlcTimestamp {
      const physical = Math.floor(now());
      if (physical > lastWall) {
        lastWall = physical;
        lastLogical = 0;
      } else {
        lastLogical += 1;
      }
      return { wall: lastWall, logical: lastLogical, clientId };
    },
    receive(remote: HlcTimestamp): HlcTimestamp {
      const physical = Math.floor(now());
      const maxWall = Math.max(physical, lastWall, remote.wall);
      if (maxWall === lastWall && maxWall === remote.wall) {
        lastLogical = Math.max(lastLogical, remote.logical) + 1;
      } else if (maxWall === lastWall) {
        lastLogical += 1;
      } else if (maxWall === remote.wall) {
        lastLogical = remote.logical + 1;
      } else {
        lastLogical = 0;
      }
      lastWall = maxWall;
      return { wall: lastWall, logical: lastLogical, clientId };
    },
    peek(): HlcTimestamp {
      return { wall: lastWall, logical: lastLogical, clientId };
    },
  };
}
