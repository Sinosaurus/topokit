import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine, fromX6JSON, toX6JSON, type X6GraphData } from '../index';

describe('AntV X6 兼容协议与 Graph API', () => {
  it('支持 X6 节点与边协议双向转换（fromX6JSON / toX6JSON）', () => {
    const x6Data: X6GraphData = {
      nodes: [
        {
          id: 'n1',
          shape: 'router',
          x: 120,
          y: 200,
          width: 140,
          height: 60,
          label: '核心路由',
          data: { ip: '10.0.0.1' },
          zIndex: 5,
          ports: {
            items: [
              { id: 'p-right', group: 'right' },
              { id: 'p-bottom', group: 'bottom' },
            ],
          },
          attrs: {
            body: { fill: '#1e293b', stroke: '#38bdf8', strokeWidth: 2, rx: 10 },
            label: { fill: '#f8fafc', fontSize: 13 },
          },
        },
        {
          id: 'n2',
          shape: 'switch',
          position: { x: 420, y: 200 },
          size: { width: 140, height: 60 },
          label: '汇聚交换',
        },
      ],
      edges: [
        {
          id: 'e1',
          source: { cell: 'n1', port: 'p-right' },
          target: 'n2',
          router: 'manhattan',
          connector: 'rounded',
          vertices: [{ x: 260, y: 180 }],
          labels: [
            { attrs: { label: { text: '10GE' } }, position: 0.5 },
          ],
          attrs: {
            line: { stroke: '#22c55e', strokeWidth: 2.5, strokeDasharray: '6 4' },
          },
        },
      ],
    };

    const doc = fromX6JSON(x6Data);
    expect(doc.graph.nodes).toHaveLength(2);
    expect(doc.graph.edges).toHaveLength(1);
    expect(doc.graph.nodes[0]!.type).toBe('router');
    expect(doc.graph.nodes[0]!.attrs.ip).toBe('10.0.0.1');
    expect(doc.graph.nodes[0]!.ports).toHaveLength(2);
    expect(doc.views[doc.activeView]!.positions.n1).toEqual([120, 200]);
    expect(doc.styles.overrides.n1?.fill).toEqual({ literal: '#1e293b' });
    expect(doc.styles.overrides.n1?.stroke).toEqual({ literal: '#38bdf8' });
    expect(doc.graph.edges[0]!.sourcePort).toBe('p-right');
    expect((doc.graph.edges[0]!.attrs.labels as Array<{ text: string }>)?.[0]?.text).toBe('10GE');
    expect(doc.views[doc.activeView]!.edgeRoutes?.e1?.mode).toBe('manual-bends');
    expect(doc.styles.overrides.e1?.edgeDash).toEqual({ literal: '6 4' });

    const exported = toX6JSON(doc);
    expect(exported.nodes).toHaveLength(2);
    expect(exported.edges).toHaveLength(1);
    expect(exported.cells).toHaveLength(3);
    expect(exported.nodes[0]!.shape).toBe('router');
    expect(exported.nodes[0]!.x).toBe(120);
    expect(exported.nodes[0]!.y).toBe(200);
    expect(exported.edges[0]!.source).toEqual({ cell: 'n1', port: 'p-right' });
    expect(exported.edges[0]!.target).toBe('n2');
  });

  it('支持 addNode / addEdge / addCells / removeCells / clearCells / resetCells', () => {
    const graph = createTopoEngine();

    const n1 = graph.addNode({ id: 'a', shape: 'server', x: 100, y: 100, width: 120, height: 60, label: 'A' });
    const n2 = graph.addNode({ id: 'b', shape: 'server', x: 300, y: 100, width: 120, height: 60, label: 'B' });
    const e1 = graph.addEdge({ id: 'e-ab', source: 'a', target: 'b', label: 'A->B' });

    expect(n1.id).toBe('a');
    expect(n2.id).toBe('b');
    expect(e1.id).toBe('e-ab');
    expect(graph.hasCell('a')).toBe(true);
    expect(graph.hasCell('e-ab')).toBe(true);
    expect(graph.getCellCount()).toBe(3);
    expect(graph.getNodes()).toHaveLength(2);
    expect(graph.getEdges()).toHaveLength(1);
    expect(graph.isNode('a')).toBe(true);
    expect(graph.isEdge('e-ab')).toBe(true);
    expect(graph.getCellById('e-ab')).toEqual(e1);

    // 空间查询
    expect(graph.getNodesInArea({ x: 50, y: 50, width: 100, height: 100 }).map(n => n.id)).toEqual(['a']);
    expect(graph.getNodesFromPoint(100, 100).map(n => n.id)).toEqual(['a']);
    expect(graph.getNodesFromPoint({ x: 300, y: 100 }).map(n => n.id)).toEqual(['b']);

    // 删除节点同时级联移除关联边
    graph.removeNode('a');
    expect(graph.hasCell('a')).toBe(false);
    expect(graph.hasCell('e-ab')).toBe(false);
    expect(graph.getCellCount()).toBe(1);

    // resetCells 与 clearCells
    graph.resetCells([
      { id: 'x', x: 0, y: 0, label: 'X' },
      { id: 'y', x: 200, y: 0, label: 'Y' },
      { id: 'exy', source: 'x', target: 'y' },
    ]);
    expect(graph.getCellCount()).toBe(3);
    graph.clearCells();
    expect(graph.getCellCount()).toBe(0);
  });

  it('支持图遍历 API（neighbors / predecessors / successors / roots / leaves / shortestPath）', () => {
    const graph = createTopoEngine();
    graph.fromJSON({
      nodes: [
        { id: 'n1', x: 0, y: 0 },
        { id: 'n2', x: 100, y: 0 },
        { id: 'n3', x: 200, y: 0 },
        { id: 'n4', x: 300, y: 0 },
      ],
      edges: [
        { id: 'e12', source: 'n1', target: 'n2' },
        { id: 'e23', source: 'n2', target: 'n3' },
        { id: 'e34', source: 'n3', target: 'n4' },
      ],
    });

    expect(graph.getRootNodes().map(n => n.id)).toEqual(['n1']);
    expect(graph.getLeafNodes().map(n => n.id)).toEqual(['n4']);
    expect(graph.isRootNode('n1')).toBe(true);
    expect(graph.isLeafNode('n4')).toBe(true);
    expect(graph.getIncomingEdges('n2').map(e => e.id)).toEqual(['e12']);
    expect(graph.getOutgoingEdges('n2').map(e => e.id)).toEqual(['e23']);
    expect(graph.getNeighbors('n2').map(n => n.id).sort()).toEqual(['n1', 'n3']);
    expect(graph.isNeighbor('n2', 'n3', { outgoing: true })).toBe(true);
    expect(graph.getPredecessors('n4').map(n => n.id)).toEqual(['n3', 'n2', 'n1']);
    expect(graph.getSuccessors('n1').map(n => n.id)).toEqual(['n2', 'n3', 'n4']);
    expect(graph.isPredecessor('n4', 'n1')).toBe(true);
    expect(graph.isSuccessor('n1', 'n4')).toBe(true);
    expect(graph.getShortestPath('n1', 'n4', { directed: true })).toEqual(['n1', 'n2', 'n3', 'n4']);
    expect(graph.getShortestPath('n4', 'n1', { directed: true })).toEqual([]);
    expect(graph.getShortestPath('n4', 'n1', { directed: false })).toEqual(['n4', 'n3', 'n2', 'n1']);
  });

  it('支持 batchUpdate 合并历史、撤销重做、选区、层级与事件 on/off/once', () => {
    const graph = createTopoEngine();
    const changeSpy = vi.fn();
    const onceSpy = vi.fn();
    graph.on('change', changeSpy);
    graph.once('change', onceSpy);

    graph.batchUpdate('init-pair', () => {
      graph.addNode({ id: 'n1', x: 0, y: 0 });
      graph.addNode({ id: 'n2', x: 100, y: 0 });
      graph.addEdge({ id: 'e1', source: 'n1', target: 'n2' });
    });

    expect(graph.getCellCount()).toBe(3);
    expect(changeSpy).toHaveBeenCalledTimes(1);
    expect(onceSpy).toHaveBeenCalledTimes(1);
    expect(graph.canUndo()).toBe(true);

    // 一次 undo 回滚整个 batchUpdate
    graph.undo();
    expect(graph.getCellCount()).toBe(0);
    expect(graph.canRedo()).toBe(true);
    expect(onceSpy).toHaveBeenCalledTimes(1);

    graph.redo();
    expect(graph.getCellCount()).toBe(3);

    // 选区管理
    graph.select(['n1', 'n2']);
    expect(graph.isSelected('n1')).toBe(true);
    expect(graph.getSelectedCellCount()).toBe(2);
    graph.unselect('n1');
    expect(graph.getSelectedCells().map(c => c.id)).toEqual(['n2']);
    graph.resetSelection('e1');
    expect(graph.isSelected('e1')).toBe(true);
    graph.cleanSelection();
    expect(graph.getSelectedCellCount()).toBe(0);

    // Z-Order 与 off 解绑
    graph.toFront('n1');
    graph.toBack('n2');
    const beforeOff = changeSpy.mock.calls.length;
    graph.off('change', changeSpy);
    graph.addNode({ id: 'n3', x: 200, y: 0 });
    expect(changeSpy.mock.calls.length).toBe(beforeOff);

    graph.cleanHistory();
    expect(graph.canUndo()).toBe(false);
  });

  it('支持 X6 Cell / Node / Edge 轻量实例代理（position / size / attr / prop / labels / vertices）', () => {
    const graph = createTopoEngine();
    graph.addNode({ id: 'n1', shape: 'router', x: 100, y: 120, width: 140, height: 60, label: '核心路由' });
    graph.addNode({ id: 'n2', shape: 'switch', x: 360, y: 120, width: 140, height: 60, label: '汇聚交换' });
    graph.addEdge({ id: 'e1', source: 'n1', target: 'n2', label: '10GE' });

    const node = graph.wrapNode('n1')!;
    expect(node.isNode()).toBe(true);
    expect(node.isEdge()).toBe(false);
    expect(node.position()).toEqual({ x: 100, y: 120 });

    node.position(200, 240).translate(10, -20).resize(180, 80).setLabel('核心路由-主');
    expect(node.getPosition()).toEqual({ x: 210, y: 220 });
    expect(node.getSize()).toEqual({ width: 180, height: 80 });
    expect(node.getLabel()).toBe('核心路由-主');
    expect(node.getBBox()).toEqual({ x: 120, y: 180, width: 180, height: 80 });

    node.attr('body/fill', '#0f172a').attr('body/stroke', '#38bdf8').setData({ ip: '10.0.0.1' });
    expect(node.attr('body/fill')).toBe('#0f172a');
    expect(node.attr('body/stroke')).toBe('#38bdf8');
    expect(node.getData().ip).toBe('10.0.0.1');

    node.addPort({ id: 'p1', group: 'right' });
    expect(node.getPorts().map(p => p.id)).toEqual(['p1']);
    node.removePort('p1');
    expect(node.getPorts()).toEqual([]);

    const edge = graph.wrapEdge('e1')!;
    expect(edge.isEdge()).toBe(true);
    edge.attr('line/stroke', '#22c55e').setVertices([{ x: 260, y: 180 }]).insertVertex({ x: 300, y: 180 });
    expect(edge.attr('line/stroke')).toBe('#22c55e');
    expect(edge.getVertices()).toEqual([
      { x: 260, y: 180 },
      { x: 300, y: 180 },
    ]);
    edge.removeVertexAt(0);
    expect(edge.getVertices()).toEqual([{ x: 300, y: 180 }]);

    edge.setLabels(['主链路']).appendLabel({ attrs: { label: { text: '100G' } }, position: 0.75 });
    expect(edge.getLabels().map(l => l.text)).toEqual(['主链路', '100G']);
    edge.removeLabelAt(0);
    expect(edge.getLabels().map(l => l.text)).toEqual(['100G']);

    edge.setRouter('manhattan');
    expect(edge.getRouter()).toBe('manhattan');
    edge.setTarget({ cell: 'n2', port: 'in-1' });
    expect(edge.getTarget()).toEqual({ cell: 'n2', port: 'in-1' });

    expect(graph.wrapCell('e1')?.isEdge()).toBe(true);
    edge.remove();
    expect(graph.hasCell('e1')).toBe(false);
  });
});
