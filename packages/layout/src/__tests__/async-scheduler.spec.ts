import { describe, expect, it } from 'vitest';
import { createTopoEngine, VIEW_KEY_NONE, type ChangeSet, type LayoutRequest } from '@kaiyangjs/core';
import { createMinimalDocument } from '@kaiyangjs/testing';
import { AsyncLayoutScheduler } from '../scheduler';
import { runIncrementalLayout } from '../index';

describe('AsyncLayoutScheduler 异步调度、任务抢占取消与 Rebase 合入 (P2 / INV-LAYOUT-04)', () => {
  it('新布局任务抢占旧任务并取消过期回写，且保留布局期间用户手动拖动的节点', async () => {
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          { id: 'n1', type: 'card', label: 'A', groupId: null, attrs: {} },
          { id: 'n2', type: 'card', label: 'B', groupId: null, attrs: {} },
        ],
        edges: [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }],
      },
    });
    doc.views[VIEW_KEY_NONE]!.positions = { n1: [100, 100], n2: [260, 100] };

    const engine = createTopoEngine();
    engine.load(doc);

    const pendingResolvers: Array<() => void> = [];
    const scheduler = new AsyncLayoutScheduler({
      runIncremental: async (req) => {
        await new Promise<void>((resolve) => pendingResolvers.push(resolve));
        return runIncrementalLayout(req);
      },
      runBatch: async () => ({}),
    });

    const reqBase: LayoutRequest = {
      jobId: 'job-1',
      baseRevision: 1,
      viewKey: VIEW_KEY_NONE,
      mode: 'incremental',
      seed: 42,
      spec: doc.views[VIEW_KEY_NONE]!.layoutSpec,
      graph: {
        nodeIds: ['n1', 'n2'],
        positions: new Float64Array([100, 100, 260, 100]),
        sizes: new Float32Array([164, 64, 164, 64]),
        pinKind: new Uint8Array([0, 0]),
        pinStrength: new Float32Array([0, 0]),
        edgeSource: new Uint32Array([0]),
        edgeTarget: new Uint32Array([1]),
        containerOf: new Int32Array([-1, -1]),
        containers: [],
        dirty: new Uint8Array([1, 1]),
      },
      constraints: [],
      timeoutMs: 3000,
    };

    const appliedCalls: string[] = [];
    const p1 = scheduler.scheduleIncremental(reqBase, engine.state, (_pos, jobId) => {
      appliedCalls.push(jobId);
    });
    const p2 = scheduler.scheduleIncremental({ ...reqBase, jobId: 'job-2' }, engine.state, (positions, jobId) => {
      appliedCalls.push(jobId);
      engine.execute('node.setPosition', { positions });
    });

    // 在 job-2 执行期间，用户手动拖动了 n1
    engine.execute('node.setPosition', { positions: [{ id: 'n1', value: [999, 888] }] });
    const fakeChange: ChangeSet = {
      txId: 'tx-user',
      label: 'drag',
      origin: 'local',
      clientId: 'local-1',
      hlc: { wall: Date.now(), logical: 0, clientId: 'local-1' },
      ops: [
        {
          op: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [999, 888] },
          inverse: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n1', value: [100, 100] },
        },
      ],
      impact: {
        nodes: { added: [], removed: [], updated: ['n1'] },
        edges: { added: [], removed: [], updated: [] },
        groups: { added: [], removed: [], updated: [] },
        geometryChanged: true,
        structureChanged: false,
        styleChanged: false,
        viewChanged: false,
      },
    };
    scheduler.recordInterveningChange(fakeChange);

    // 放行两个异步任务
    pendingResolvers.forEach((r) => r());
    const [out1, out2] = await Promise.all([p1, p2]);

    expect(out1.status).toBe('cancelled');
    expect(out2.status).toBe('applied');
    expect(out2.skippedNodes).toBe(1);
    expect(out2.appliedNodes).toBe(1);
    expect(appliedCalls).toEqual(['job-2']);
    // n1 保持用户手动拖动后的坐标，未被异步布局覆盖
    expect(engine.state.getView(VIEW_KEY_NONE)?.positions.n1).toEqual([999, 888]);
  });

  it('transport 拒绝时清理 activeJobId，允许后续任务正常追踪 interveningChanges', async () => {
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [{ id: 'n1', type: 'card', label: 'A', groupId: null, attrs: {} }],
        edges: [],
      },
    });
    doc.views[VIEW_KEY_NONE]!.positions = { n1: [100, 100] };

    const engine = createTopoEngine();
    engine.load(doc);

    let failNext = true;
    const scheduler = new AsyncLayoutScheduler({
      runIncremental: async (req) => {
        if (failNext) {
          failNext = false;
          throw new Error('worker crashed');
        }
        return runIncrementalLayout(req);
      },
      runBatch: async () => {
        throw new Error('batch crashed');
      },
    });

    const req: LayoutRequest = {
      jobId: 'job-fail',
      baseRevision: 1,
      viewKey: VIEW_KEY_NONE,
      mode: 'incremental',
      seed: 42,
      spec: doc.views[VIEW_KEY_NONE]!.layoutSpec,
      graph: {
        nodeIds: ['n1'],
        positions: new Float64Array([100, 100]),
        sizes: new Float32Array([164, 64]),
        pinKind: new Uint8Array([0]),
        pinStrength: new Float32Array([0]),
        edgeSource: new Uint32Array([]),
        edgeTarget: new Uint32Array([]),
        containerOf: new Int32Array([-1]),
        containers: [],
        dirty: new Uint8Array([1]),
      },
      constraints: [],
      timeoutMs: 3000,
    };

    await expect(scheduler.scheduleIncremental(req, engine.state, () => {})).rejects.toThrow('worker crashed');
    await expect(scheduler.scheduleBatch(doc)).rejects.toThrow('batch crashed');

    // 确认调度器已恢复干净状态，后续任务可正常完成
    const okOutcome = await scheduler.scheduleIncremental({ ...req, jobId: 'job-ok' }, engine.state, () => {});
    expect(okOutcome.status).toBe('applied');
    expect(okOutcome.jobId).toBe('job-ok');
  });
});
