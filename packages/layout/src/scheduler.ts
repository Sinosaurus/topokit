import type {
  ChangeSet,
  ElementId,
  EngineStateReadonly,
  LayoutRequest,
  LayoutResult,
  TopoDocument,
  Vec2,
} from '@kaiyangjs/core';
import type { BatchLayoutOptions } from './batch-algorithms';
import { runDocumentLayout } from './doc-layout';
import { rebaseAndApplyLayout, runIncrementalLayout } from './incremental-core';

export interface LayoutWorkerTransport {
  runIncremental(req: LayoutRequest, signal: { aborted: boolean }): Promise<LayoutResult>;
  runBatch(
    doc: TopoDocument,
    opts?: BatchLayoutOptions,
    signal?: { aborted: boolean }
  ): Promise<Record<ElementId, Vec2>>;
}

export interface AsyncLayoutJobOutcome {
  readonly jobId: string;
  readonly status: 'applied' | 'cancelled' | 'stale-view';
  readonly appliedNodes: number;
  readonly skippedNodes: number;
  readonly addedNodesNeedingMicroLayout: readonly ElementId[];
  readonly durationMs: number;
}

/**
 * 阶段 4 P2 / INV-LAYOUT-04：异步布局任务调度器（零 DOM，支持浏览器 Worker 池与 Node 服务端双轨接入）
 * - 新任务到达时自动取消未完成的旧任务（最新优先）；
 * - 追踪布局执行期间发生的 interveningChanges，并在返回时通过 rebaseAndApplyLayout 安全合入（硬锁定与用户拖动节点 0 覆盖）。
 */
export class AsyncLayoutScheduler {
  private activeJobId: string | null = null;
  private activeSignal: { aborted: boolean } | null = null;
  private intervening: ChangeSet[] = [];
  private seq = 0;

  constructor(
    private readonly transport: LayoutWorkerTransport = {
      runIncremental: async (req) => runIncrementalLayout(req),
      runBatch: async (doc, opts) => runDocumentLayout(doc, opts),
    }
  ) {}

  /** 宿主引擎在布局执行期间每当发生 change:commit 时调用，供 Rebase 过滤用户已手动移动的节点 */
  recordInterveningChange(change: ChangeSet): void {
    if (this.activeJobId !== null) {
      this.intervening.push(change);
    }
  }

  cancelActive(): void {
    if (this.activeSignal) {
      this.activeSignal.aborted = true;
    }
    this.activeJobId = null;
    this.activeSignal = null;
    this.intervening = [];
  }

  async scheduleIncremental(
    req: LayoutRequest,
    state: EngineStateReadonly,
    applyPositions: (positions: Array<{ id: ElementId; value: Vec2 }>, jobId: string) => void
  ): Promise<AsyncLayoutJobOutcome> {
    this.cancelActive();
    const jobId = req.jobId || `layout-job-${++this.seq}`;
    const signal = { aborted: false };
    this.activeJobId = jobId;
    this.activeSignal = signal;
    this.intervening = [];

    const t0 = Date.now();
    let result: LayoutResult;
    try {
      result = await this.transport.runIncremental({ ...req, jobId }, signal);
    } catch (err) {
      if (this.activeJobId === jobId) {
        this.activeJobId = null;
        this.activeSignal = null;
        this.intervening = [];
      }
      throw err;
    }
    const durationMs = Math.max(0, Date.now() - t0);

    if (signal.aborted || this.activeJobId !== jobId) {
      return {
        jobId,
        status: 'cancelled',
        appliedNodes: 0,
        skippedNodes: req.graph.nodeIds.length,
        addedNodesNeedingMicroLayout: [],
        durationMs,
      };
    }

    const changes = this.intervening.slice();
    this.activeJobId = null;
    this.activeSignal = null;
    this.intervening = [];

    if (state.activeView !== req.viewKey) {
      return {
        jobId,
        status: 'stale-view',
        appliedNodes: 0,
        skippedNodes: req.graph.nodeIds.length,
        addedNodesNeedingMicroLayout: [],
        durationMs,
      };
    }

    const rebased = rebaseAndApplyLayout(req, result, changes, state);
    const positions: Array<{ id: ElementId; value: Vec2 }> = [];
    for (const op of rebased.ops) {
      if (op.op === 'position.set' && op.value) {
        positions.push({ id: op.id, value: op.value });
      }
    }
    if (positions.length > 0) {
      applyPositions(positions, jobId);
    }

    return {
      jobId,
      status: 'applied',
      appliedNodes: rebased.appliedNodes,
      skippedNodes: rebased.skippedNodes,
      addedNodesNeedingMicroLayout: rebased.addedNodesNeedingMicroLayout,
      durationMs,
    };
  }

  async scheduleBatch(
    doc: TopoDocument,
    opts?: BatchLayoutOptions
  ): Promise<{ jobId: string; status: 'applied' | 'cancelled'; positions: Record<ElementId, Vec2> }> {
    this.cancelActive();
    const jobId = `batch-layout-${++this.seq}`;
    const signal = { aborted: false };
    this.activeJobId = jobId;
    this.activeSignal = signal;

    let positions: Record<ElementId, Vec2>;
    try {
      positions = await this.transport.runBatch(doc, opts, signal);
    } catch (err) {
      if (this.activeJobId === jobId) {
        this.activeJobId = null;
        this.activeSignal = null;
        this.intervening = [];
      }
      throw err;
    }
    if (signal.aborted || this.activeJobId !== jobId) {
      return { jobId, status: 'cancelled', positions: {} };
    }
    this.activeJobId = null;
    this.activeSignal = null;
    this.intervening = [];
    return { jobId, status: 'applied', positions };
  }
}
