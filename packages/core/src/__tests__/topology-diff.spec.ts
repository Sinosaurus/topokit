import { describe, expect, it } from 'vitest';
import { createTopoEngine, createTopologyDiffPlugin, diffDocuments } from '../index';

describe('TopologyDiff & createTopologyDiffPlugin (拓扑差异对比插件)', () => {
  it('能精确识别节点、边与分组的增删改及坐标偏移，并支持忽略指定属性键', () => {
    const engine = createTopoEngine({ id: 'diff-base' });
    const viewKey = engine.getDocument().activeView;
    engine.transaction('seed', (apply) => {
      apply({
        op: 'group.add',
        group: {
          id: 'g1',
          parentId: null,
          label: 'Zone A',
          type: 'group',
          attrs: {},
          expandPolicy: { mode: 'manual', expandPx: 140, collapsePx: 80, manualStickiness: 'session' },
          aggregateEdges: 'none',
          emptyPolicy: 'keep',
        },
      });
      apply({
        op: 'node.add',
        node: { id: 'n1', type: 'box', label: 'A', groupId: 'g1', attrs: { status: 'ok', ts: 1 } },
      });
      apply({ op: 'node.add', node: { id: 'n2', type: 'box', label: 'B', groupId: null, attrs: { status: 'ok' } } });
      apply({
        op: 'edge.add',
        edge: { id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, label: 'L1', attrs: {} },
      });
      apply({ op: 'position.set', view: viewKey, id: 'n1', value: [100, 100] });
      apply({ op: 'position.set', view: viewKey, id: 'n2', value: [300, 100] });
    });

    const baseDoc = engine.serialize();

    engine.transaction('mutate', (apply) => {
      apply({ op: 'node.update', id: 'n1', patch: { attrs: { status: 'critical', ts: 2 } } });
      apply({ op: 'node.remove', id: 'n2' });
      apply({ op: 'edge.remove', id: 'e1' });
      apply({ op: 'node.add', node: { id: 'n3', type: 'box', label: 'C', groupId: null, attrs: {} } });
      apply({ op: 'position.set', view: viewKey, id: 'n3', value: [420, 180] });
    });

    const targetDoc = engine.serialize();
    const diff = diffDocuments(baseDoc, targetDoc, { ignoreAttrKeys: ['ts'] });

    expect(diff.summary.addedNodes).toBe(1);
    expect(diff.summary.removedNodes).toBe(1);
    expect(diff.summary.modifiedNodes).toBe(1);
    expect(diff.summary.removedEdges).toBe(1);
    expect(diff.nodeStatusById.get('n3')).toBe('added');
    expect(diff.nodeStatusById.get('n2')).toBe('removed');
    expect(diff.nodeStatusById.get('n1')).toBe('modified');

    const modN1 = diff.nodes.find((n) => n.id === 'n1')!;
    expect(modN1.changedFields).toEqual(['attrs.status']);
    const remN2 = diff.nodes.find((n) => n.id === 'n2')!;
    expect(remN2.beforePosition).toEqual([300, 100]);

    engine.dispose();
  });

  it('通过标准微内核插件注册 diff.compare / diff.clear 命令与 afterNodes 渲染图层', () => {
    const engine = createTopoEngine({
      id: 'diff-plugin-1',
      plugins: [createTopologyDiffPlugin()],
    });
    const viewKey = engine.getDocument().activeView;

    engine.transaction('v1', (apply) => {
      apply({ op: 'node.add', node: { id: 'a', type: 'box', label: 'A', groupId: null, attrs: {} } });
      apply({ op: 'position.set', view: viewKey, id: 'a', value: [50, 50] });
    });
    const snap1 = engine.serialize();

    engine.transaction('v2', (apply) => {
      apply({ op: 'node.remove', id: 'a' });
      apply({ op: 'node.add', node: { id: 'b', type: 'box', label: 'B', groupId: null, attrs: {} } });
      apply({ op: 'position.set', view: viewKey, id: 'b', value: [200, 80] });
    });

    const res = engine.plugins.executeCommand<{ baseDoc: typeof snap1 }, ReturnType<typeof diffDocuments>>(
      'diff.compare',
      { baseDoc: snap1 }
    );
    expect(res.summary.addedNodes).toBe(1);
    expect(res.summary.removedNodes).toBe(1);

    const layers = engine.plugins.getRenderLayers('afterNodes');
    expect(layers.some((l) => l.id === 'topology-diff-overlay')).toBe(true);

    const drawnTags: string[] = [];
    const mockCtx = {
      save() {},
      restore() {},
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: '',
      setLineDash() {},
      strokeRect() {},
      fillRect() {},
      fillText(text: string) {
        drawnTags.push(text);
      },
    };
    const frame = {
      tx: engine.viewport.getState().x,
      ty: engine.viewport.getState().y,
      zoom: engine.viewport.getState().zoom,
      dpr: 1,
      width: 800,
      height: 600,
      phase: 0,
    };

    layers.find((l) => l.id === 'topology-diff-overlay')!.render(mockCtx, frame);
    expect(drawnTags.sort()).toEqual(['+', '-']);

    engine.plugins.executeCommand('diff.clear', undefined);
    drawnTags.length = 0;
    layers.find((l) => l.id === 'topology-diff-overlay')!.render(mockCtx, frame);
    expect(drawnTags).toHaveLength(0);

    engine.dispose();
  });
});
