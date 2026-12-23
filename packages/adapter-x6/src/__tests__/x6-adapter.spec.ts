import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine, VIEW_KEY_NONE } from '@nova-cbb/topo-core';
import {
  createX6GraphAdapter,
  createX6ViewAdapter,
  exportWithProtocolAdapter,
  fromX6JSON,
  loadWithProtocolAdapter,
  toX6JSON,
  x6ProtocolAdapter,
  type X6GraphData,
} from '../index';

describe('@nova-cbb/topo-adapter-x6 独立协议与 Graph 适配器', () => {
  it('支持 X6 节点与边协议双向转换（fromX6JSON / toX6JSON / x6ProtocolAdapter）', () => {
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
          labels: [{ attrs: { label: { text: '10GE' } }, position: 0.5 }],
          attrs: {
            line: { stroke: '#22c55e', strokeWidth: 2.5, strokeDasharray: '6 4' },
          },
        },
      ],
    };

    expect(x6ProtocolAdapter.canHandle?.(x6Data)).toBe(true);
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

    const engine = createTopoEngine();
    loadWithProtocolAdapter(engine, x6ProtocolAdapter, x6Data);
    const exported = exportWithProtocolAdapter(engine, x6ProtocolAdapter);
    expect(exported.nodes).toHaveLength(2);
    expect(exported.edges).toHaveLength(1);
    expect(exported.cells).toHaveLength(3);
    expect(exported.nodes[0]!.shape).toBe('router');
    expect(exported.nodes[0]!.x).toBe(120);
    expect(exported.nodes[0]!.y).toBe(200);
    expect(exported.edges[0]!.source).toEqual({ cell: 'n1', port: 'p-right' });
    expect(exported.edges[0]!.target).toBe('n2');

    expect(toX6JSON(doc).cells).toHaveLength(3);
  });

  it('支持独立 createX6GraphAdapter CRUD / 查询 / 图遍历 / 批处理 / 实例代理', () => {
    const engine = createTopoEngine();
    const graph = createX6GraphAdapter(engine);

    const n1 = graph.addNode({ id: 'a', shape: 'server', x: 100, y: 100, width: 120, height: 60, label: 'A' });
    const n2 = graph.addNode({ id: 'b', shape: 'server', x: 300, y: 100, width: 120, height: 60, label: 'B' });
    const e1 = graph.addEdge({ id: 'e-ab', source: 'a', target: 'b', label: 'A->B' });

    expect(n1.id).toBe('a');
    expect(n2.id).toBe('b');
    expect(e1.id).toBe('e-ab');
    expect(graph.getCellCount()).toBe(3);
    expect(graph.getNodesInArea({ x: 50, y: 50, width: 100, height: 100 }).map((n) => n.id)).toEqual(['a']);
    expect(graph.getNodesFromPoint(100, 100).map((n) => n.id)).toEqual(['a']);
    expect(graph.getShortestPath('a', 'b', { directed: true })).toEqual(['a', 'b']);

    // 批处理与撤销重做
    const changeSpy = vi.fn();
    graph.on('change', changeSpy);
    graph.batchUpdate('add-c', () => {
      graph.addNode({ id: 'c', x: 500, y: 100 });
      graph.addEdge({ id: 'e-bc', source: 'b', target: 'c' });
    });
    expect(graph.getCellCount()).toBe(5);
    expect(changeSpy).toHaveBeenCalledTimes(1);
    graph.undo();
    expect(graph.getCellCount()).toBe(3);
    graph.redo();
    expect(graph.getCellCount()).toBe(5);

    // Cell / Node / Edge 轻量实例代理
    const node = graph.wrapNode('a')!;
    node.position(150, 160).resize(180, 72).attr('body/stroke', '#38bdf8').setLabel('A-Updated');
    expect(node.getPosition()).toEqual({ x: 150, y: 160 });
    expect(node.getSize()).toEqual({ width: 180, height: 72 });
    expect(node.attr('body/stroke')).toBe('#38bdf8');
    expect(node.getLabel()).toBe('A-Updated');

    const edge = graph.wrapEdge('e-ab')!;
    edge
      .setLabels(['10GE'])
      .setVertices([{ x: 220, y: 140 }])
      .setRouter('manhattan');
    expect(edge.getLabels().map((l) => l.text)).toEqual(['10GE']);
    expect(edge.getRouter()).toBe('manhattan');
    edge.remove();
    expect(graph.hasCell('e-ab')).toBe(false);
  });

  it('支持独立 createX6ViewAdapter 视口控制与坐标换算', () => {
    const engine = createTopoEngine();
    const fitView = vi.fn();
    const focusNode = vi.fn();
    const setCamera = vi.fn();
    const zoomToCenter = vi.fn();

    const viewAdapter = createX6ViewAdapter({
      engine,
      fitView,
      focusNode,
      setCamera,
      zoomToCenter,
      worldToScreen: (pt) => ({ x: pt.x * 2 + 10, y: pt.y * 2 + 20 }),
      screenToWorld: (pt) => ({ x: (pt.x - 10) / 2, y: (pt.y - 20) / 2 }),
    });

    viewAdapter.zoomTo(1.5);
    expect(zoomToCenter).toHaveBeenCalledWith(1.5, { absolute: true });

    viewAdapter.zoomToFit({ padding: 32 });
    expect(fitView).toHaveBeenCalledTimes(1);

    viewAdapter.centerCell('a');
    expect(focusNode).toHaveBeenCalledWith('a', undefined, undefined);

    expect(viewAdapter.localToClient(10, 20)).toEqual({ x: 30, y: 60 });
    expect(viewAdapter.clientToLocal({ x: 30, y: 60 })).toEqual({ x: 10, y: 20 });
  });

  it('fromX6JSON 使用合法 VIEW_KEY_NONE 并在维度切换往返后无损保留节点坐标与 visible=false', () => {
    const doc = fromX6JSON({
      nodes: [
        { id: 'x1', shape: 'server', x: 150, y: 240, label: 'Visible', data: { tier: 'app' } },
        { id: 'x2', shape: 'server', x: 360, y: 240, label: 'Hidden', visible: false, data: { tier: 'db' } },
      ],
      edges: [],
    });
    expect(doc.activeView).toBe(VIEW_KEY_NONE);
    expect(doc.views[VIEW_KEY_NONE]?.positions.x1).toEqual([150, 240]);
    expect(doc.graph.nodes.find((n) => n.id === 'x2')?.visible).toBe(false);

    doc.zoneDimensions.push({
      id: 'tier',
      label: 'Tier',
      resolver: { resolver: 'attr-value', params: { path: 'attrs.tier' } },
      unmatched: 'other-zone',
      multiValue: 'first',
      arrangement: { kind: 'row' },
      innerLayout: { algorithm: 'grid' },
      padding: 20,
      gap: 32,
      growAnchor: 'top-left',
      emptyPolicy: 'remove',
      compactOnShrink: false,
    });

    const engine = createTopoEngine();
    engine.load(doc);
    engine.execute('zone.switchDimension', { dimensionId: 'tier' });
    expect(engine.state.activeView).toBe('zone:tier');
    engine.execute('zone.switchDimension', { dimensionId: null });
    expect(engine.state.activeView).toBe(VIEW_KEY_NONE);
    expect(engine.state.getView(VIEW_KEY_NONE)?.positions.x1).toEqual([150, 240]);
    expect(engine.visibility.isNodeVisible('x2')).toBe(false);
  });
});
