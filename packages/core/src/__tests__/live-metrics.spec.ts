import { describe, expect, it } from 'vitest';
import { createTopoEngine } from '../index';

describe('LiveMetricsChannel (零历史高频瞬态遥测通道)', () => {
  it('高频推送指标不污染 Undo/Redo 历史栈与持久化文档，并支持合并读取与订阅通知', () => {
    const engine = createTopoEngine({ id: 'live-metrics-1' });
    engine.transaction('init-graph', (apply) => {
      apply({
        op: 'node.add',
        node: { id: 'n1', type: 'box', label: 'Node 1', groupId: null, attrs: { load: 0.1, region: 'east' } },
      });
      apply({
        op: 'node.add',
        node: { id: 'n2', type: 'box', label: 'Node 2', groupId: null, attrs: { load: 0.2 } },
      });
      apply({
        op: 'edge.add',
        edge: { id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, label: '', attrs: { util: 0.15 } },
      });
    });
    engine.history.clear();

    const doc = engine.getDocument();
    const n1 = doc.graph.nodes.find((n) => n.id === 'n1')!;
    const e1 = doc.graph.edges.find((e) => e.id === 'e1')!;

    // 无实时数据时零拷贝直接返回原 attrs 引用
    expect(engine.liveMetrics.hasData()).toBe(false);
    expect(engine.liveMetrics.resolveNodeAttrs(n1)).toBe(n1.attrs);
    expect(engine.liveMetrics.resolveEdgeAttrs(e1)).toBe(e1.attrs);

    const events: Array<{ version: number; nodes: number; edges: number; cleared: boolean }> = [];
    const unsub = engine.liveMetrics.subscribe((ev) => {
      events.push({ version: ev.version, nodes: ev.nodeIds.length, edges: ev.edgeIds.length, cleared: ev.cleared });
    });

    const v1 = engine.liveMetrics.patch({
      nodes: { n1: { load: 0.92, status: 'warning' } },
      edges: { e1: { util: 0.88 } },
    });
    expect(v1).toBe(1);
    expect(engine.liveMetrics.hasData()).toBe(true);
    expect(engine.history.canUndo).toBe(false);

    // 合并视图包含实时值，同时持久化文档原值保持不变
    const mergedNode = engine.liveMetrics.resolveNodeAttrs(n1);
    expect(mergedNode.load).toBe(0.92);
    expect(mergedNode.status).toBe('warning');
    expect(mergedNode.region).toBe('east');
    expect(engine.serialize().graph.nodes.find((n) => n.id === 'n1')?.attrs.load).toBe(0.1);

    const mergedEdge = engine.liveMetrics.resolveEdgeAttrs(e1);
    expect(mergedEdge.util).toBe(0.88);

    // 清理后恢复零拷贝
    engine.liveMetrics.clearNodes(['n1']);
    expect(engine.liveMetrics.resolveNodeAttrs(n1)).toBe(n1.attrs);

    engine.liveMetrics.clearAll();
    expect(engine.liveMetrics.hasData()).toBe(false);
    expect(events).toHaveLength(3);
    expect(events[2]?.cleared).toBe(true);

    unsub();
    engine.liveMetrics.setNode('n2', { load: 0.99 });
    expect(events).toHaveLength(3);

    // 重新 load 文档自动清空旧遥测数据
    engine.load(engine.serialize());
    expect(engine.liveMetrics.hasData()).toBe(false);
    engine.dispose();
  });
});
