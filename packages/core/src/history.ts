import type { ChangeSet, HistoryEntry, HistoryOptions } from '../../../spec/topo-protocol';

let globalHistoryActionSeq = 0;

/** 生成跨引擎与瞬态工具栈共享的全局单调递增历史操作序号，确保 Cmd/Ctrl+Z 按真实操作时序交错撤销/重做 */
export function nextHistoryActionSeq(): number {
  globalHistoryActionSeq += 1;
  return globalHistoryActionSeq;
}

interface SequencedHistoryEntry extends HistoryEntry {
  undoSeq: number;
  redoSeq: number;
}

function estimateValueBytes(value: unknown, depth = 0): number {
  if (value === null || value === undefined) return 8;
  if (typeof value === 'string') return value.length * 2 + 16;
  if (typeof value === 'number' || typeof value === 'boolean') return 8;
  if (depth >= 4) return 64;
  if (Array.isArray(value)) {
    let sum = 24;
    const limit = Math.min(value.length, 32);
    for (let i = 0; i < limit; i++) sum += estimateValueBytes(value[i], depth + 1);
    if (value.length > limit) sum += (value.length - limit) * 24;
    return sum;
  }
  if (typeof value === 'object') {
    let sum = 32;
    let count = 0;
    for (const k of Object.keys(value as Record<string, unknown>)) {
      sum += k.length * 2 + estimateValueBytes((value as Record<string, unknown>)[k], depth + 1);
      count += 1;
      if (count >= 32) break;
    }
    return sum;
  }
  return 16;
}

function estimateChangeSetBytes(cs: ChangeSet): number {
  let bytes = cs.ops.length * 160;
  for (const item of cs.ops) {
    bytes += estimateValueBytes(item.op, 0) + estimateValueBytes(item.inverse, 0);
  }
  return bytes;
}

/**
 * 阶段 2 §3.2.2 / 阶段 4 §1.3.2：
 * 支持条数上限 (maxEntries)、内存字节上限 (maxMemoryBytes) 双水位淘汰与时间窗连续微调合并 (mergeWindowMs) 的撤销/重做栈。
 */
export class HistoryStack {
  private undoStack: SequencedHistoryEntry[] = [];
  private redoStack: SequencedHistoryEntry[] = [];
  private totalBytes = 0;
  private counter = 0;
  private readonly opts: HistoryOptions;
  private readonly nowFn: () => number;

  constructor(opts?: Partial<HistoryOptions>, nowFn: () => number = () => Date.now()) {
    this.opts = {
      maxEntries: opts?.maxEntries ?? 200,
      mergeWindowMs: opts?.mergeWindowMs ?? 500,
      maxMemoryBytes: opts?.maxMemoryBytes ?? 32 * 1024 * 1024,
    };
    this.nowFn = nowFn;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get memoryBytes(): number {
    return this.totalBytes;
  }

  get topLabel(): string | undefined {
    return this.undoStack[this.undoStack.length - 1]?.label;
  }

  get topUndoSeq(): number {
    return this.undoStack[this.undoStack.length - 1]?.undoSeq ?? 0;
  }

  get topRedoSeq(): number {
    return this.redoStack[this.redoStack.length - 1]?.redoSeq ?? 0;
  }

  push(cs: ChangeSet, allowMerge = false): void {
    // INV-COLLAB-03: 远端协同变更绝不进入本地撤销栈
    if (cs.origin === 'remote' || cs.ops.length === 0) return;

    const now = this.nowFn();
    const bytes = estimateChangeSetBytes(cs);

    // 清空重做分支
    for (const r of this.redoStack) this.totalBytes -= r.approxBytes;
    this.redoStack.length = 0;

    // 连续同类命令在时间窗内合并为同一撤销单元
    const top = this.undoStack[this.undoStack.length - 1];
    if (allowMerge && top && top.label === cs.label && now - top.createdAt <= this.opts.mergeWindowMs) {
      top.changeSets.push(cs);
      top.approxBytes += bytes;
      top.createdAt = now;
      top.undoSeq = nextHistoryActionSeq();
      this.totalBytes += bytes;
      this.evictIfNeeded();
      return;
    }

    this.counter += 1;
    const entry: SequencedHistoryEntry = {
      id: `hist-${this.counter}`,
      label: cs.label,
      changeSets: [cs],
      createdAt: now,
      approxBytes: bytes,
      undoSeq: nextHistoryActionSeq(),
      redoSeq: 0,
    };
    this.undoStack.push(entry);
    this.totalBytes += bytes;
    this.evictIfNeeded();
  }

  popUndo(): HistoryEntry | undefined {
    const entry = this.undoStack.pop();
    if (entry) {
      entry.redoSeq = nextHistoryActionSeq();
      this.redoStack.push(entry);
    }
    return entry;
  }

  popRedo(): HistoryEntry | undefined {
    const entry = this.redoStack.pop();
    if (entry) {
      entry.undoSeq = nextHistoryActionSeq();
      this.undoStack.push(entry);
    }
    return entry;
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.totalBytes = 0;
  }

  private evictIfNeeded(): void {
    while (
      this.undoStack.length > this.opts.maxEntries ||
      (this.undoStack.length > 1 && this.totalBytes > this.opts.maxMemoryBytes)
    ) {
      const oldest = this.undoStack.shift()!;
      this.totalBytes -= oldest.approxBytes;
    }
  }
}
