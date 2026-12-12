import type { ChangeSet, HistoryEntry, HistoryOptions } from '../../../spec/topo-protocol';

function estimateChangeSetBytes(cs: ChangeSet): number {
  return cs.ops.length * 160 + JSON.stringify(cs.ops).length * 2;
}

/**
 * 阶段 2 §3.2.2 / 阶段 4 §1.3.2：
 * 支持条数上限 (maxEntries)、内存字节上限 (maxMemoryBytes) 双水位淘汰与时间窗连续微调合并 (mergeWindowMs) 的撤销/重做栈。
 */
export class HistoryStack {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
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
    if (
      allowMerge &&
      top &&
      top.label === cs.label &&
      now - top.createdAt <= this.opts.mergeWindowMs
    ) {
      top.changeSets.push(cs);
      top.approxBytes += bytes;
      top.createdAt = now;
      this.totalBytes += bytes;
      this.evictIfNeeded();
      return;
    }

    this.counter += 1;
    const entry: HistoryEntry = {
      id: `hist-${this.counter}`,
      label: cs.label,
      changeSets: [cs],
      createdAt: now,
      approxBytes: bytes,
    };
    this.undoStack.push(entry);
    this.totalBytes += bytes;
    this.evictIfNeeded();
  }

  popUndo(): HistoryEntry | undefined {
    const entry = this.undoStack.pop();
    if (entry) this.redoStack.push(entry);
    return entry;
  }

  popRedo(): HistoryEntry | undefined {
    const entry = this.redoStack.pop();
    if (entry) this.undoStack.push(entry);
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
