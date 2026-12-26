import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine, VIEW_KEY_NONE, type TopoDocument } from '@kaiyangjs/core';
import {
  createX6GraphAdapter,
  createX6ViewAdapter,
  exportWithProtocolAdapter,
  fromX6JSON,
  loadWithProtocolAdapter,
  toX6JSON,
  x6ProtocolAdapter,
  type TopoProtocolAdapter,
  type TopoViewAdapterTarget,
  type X6GraphData,
} from '../index';

describe('x6-cell-proxy.ts', () => {
  it('supports node proxy getters/setters, style attr paths, ports, zIndex, and setData overwrite preservation', () => {
    const engine = createTopoEngine();
    const graph = createX6GraphAdapter(engine);
    graph.addNode({
      id: 'n1',
      shape: 'router',
      x: 100,
      y: 200,
      width: 140,
      height: 60,
      label: 'Core',
      parent: 'g1',
      zIndex: 2,
      data: { role: 'edge', vendor: 'acme' },
      ports: [{ id: 'p1', side: 'left' }],
    });

    const node = graph.wrapNode('n1')!;
    expect(node.id).toBe('n1');
    expect(node.shape).toBe('router');
    expect(node.isNode()).toBe(true);
    expect(node.isEdge()).toBe(false);
    expect(node.getParentId()).toBe('g1');

    // Position & size & bbox
    expect(node.position()).toEqual({ x: 100, y: 200 });
    node.position(150, 250).translate(10, -20);
    expect(node.getPosition()).toEqual({ x: 160, y: 230 });
    expect(node.size()).toEqual({ width: 140, height: 60 });
    node.resize(200, 80);
    expect(node.getSize()).toEqual({ width: 200, height: 80 });
    expect(node.getBBox()).toEqual({ x: 60, y: 190, width: 200, height: 80 });

    // Label, prop, zIndex
    expect(node.getLabel()).toBe('Core');
    node.setLabel('Core-2');
    expect(node.prop('label')).toBe('Core-2');
    node.prop('size', { width: 180, height: 70 });
    expect(node.prop('size')).toEqual({ width: 180, height: 70 });
    node.prop('position', { x: 10, y: 20 });
    expect(node.prop('position')).toEqual({ x: 10, y: 20 });
    node.prop('customProp', 'hello');
    expect(node.prop('customProp')).toBe('hello');
    node.setZIndex(10).toFront().toBack();
    expect(typeof node.getZIndex()).toBe('number');

    // Attr style paths & setAttrs
    node
      .attr('body/fill', '#111111')
      .attr('body/stroke', '#222222')
      .attr('body/strokeWidth', 3)
      .attr('body/rx', 8)
      .attr('label/fill', '#ffffff')
      .attr('label/fontSize', 14)
      .attr('label/text', 'Renamed')
      .attr('rawKey', 'rawVal');
    expect(node.attr('body/fill')).toBe('#111111');
    expect(node.attr('body/stroke')).toBe('#222222');
    expect(node.attr('body/strokeWidth')).toBe(3);
    expect(node.attr('body/rx')).toBe(8);
    expect(node.attr('label/fill')).toBe('#ffffff');
    expect(node.attr('label/fontSize')).toBe(14);
    expect(node.attr('label/text')).toBe('Renamed');
    expect(node.attr('rawKey')).toBe('rawVal');

    // setData merge vs overwrite preserving internal size
    node.setData({ extra: 1 });
    expect(node.getData().role).toBe('edge');
    expect(node.getData().extra).toBe(1);
    node.setData({ only: true }, { overwrite: true });
    expect(node.getData().role).toBeUndefined();
    expect(node.getData().only).toBe(true);
    expect(node.getSize()).toEqual({ width: 180, height: 70 });

    // Ports
    node.addPort({ id: 'p2', group: 'right' }).removePort('p1');
    expect(node.getPorts().map((p) => p.id)).toEqual(['p2']);

    expect(node.toJSON().id).toBe('n1');
    node.remove();
    expect(graph.hasCell('n1')).toBe(false);
    expect(graph.wrapNode('n1')).toBeNull();
  });

  it('supports edge proxy getters/setters, vertices, labels, router, connector, and setData overwrite preserving labels', () => {
    const engine = createTopoEngine();
    const graph = createX6GraphAdapter(engine);
    graph.addNodes([
      { id: 'a', x: 0, y: 0 },
      { id: 'b', x: 200, y: 0 },
      { id: 'c', x: 400, y: 0 },
    ]);
    graph.addEdge({
      id: 'e1',
      shape: 'fiber',
      source: { cell: 'a', port: 'p1' },
      target: 'b',
      labels: ['10G'],
      zIndex: 1,
      data: { vlan: 10 },
    });

    const edge = graph.wrapEdge('e1')!;
    expect(edge.id).toBe('e1');
    expect(edge.shape).toBe('fiber');
    expect(edge.isNode()).toBe(false);
    expect(edge.isEdge()).toBe(true);
    expect(edge.getParentId()).toBeNull();
    expect(edge.getSource()).toEqual({ cell: 'a', port: 'p1' });
    expect(edge.getTarget()).toBe('b');
    expect(edge.getSourceCellId()).toBe('a');
    expect(edge.getTargetCellId()).toBe('b');

    edge.setTarget({ cell: 'c', port: 'p2' });
    expect(edge.getTarget()).toEqual({ cell: 'c', port: 'p2' });
    edge.setSource('b');
    expect(edge.getSource()).toBe('b');

    // Vertices
    edge
      .setVertices([{ x: 100, y: 50 }])
      .insertVertex({ x: 50, y: 25 }, 0)
      .removeVertexAt(1);
    expect(edge.getVertices()).toEqual([{ x: 50, y: 25 }]);

    // Labels + setData overwrite preserves internal labels
    edge.appendLabel('Backup');
    expect(edge.getLabels().map((l) => l.text)).toEqual(['10G', 'Backup']);
    edge.setData({ fresh: true }, { overwrite: true });
    expect(edge.getData().vlan).toBeUndefined();
    expect(edge.getLabels().map((l) => l.text)).toEqual(['10G', 'Backup']);
    edge.removeLabelAt(1);
    expect(edge.getLabels().map((l) => l.text)).toEqual(['10G']);

    // Router & connector
    edge.setRouter('manhattan');
    expect(edge.getRouter()).toBe('manhattan');
    edge.setConnector('smooth');
    expect(edge.getConnector()).toBe('smooth');
    edge.setConnector(null);
    expect(edge.getConnector()).toBeUndefined();
    edge.setRouter('normal');
    expect(edge.getRouter()).toBe('normal');
    edge.setRouter(null);
    expect(edge.getRouter()).toBeUndefined();

    // Attrs & prop
    edge
      .attr('line/stroke', '#22c55e')
      .attr('line/strokeWidth', 4)
      .attr('line/strokeDasharray', '5 5')
      .attr('line/sourceMarker', 'circle')
      .attr('line/targetMarker', 'triangle')
      .attr('label/text', 'Main');
    expect(edge.attr('line/stroke')).toBe('#22c55e');
    expect(edge.attr('line/strokeWidth')).toBe(4);
    expect(edge.attr('line/strokeDasharray')).toBe('5 5');
    expect(edge.attr('line/sourceMarker')).toBe('circle');
    expect(edge.attr('line/targetMarker')).toBe('triangle');
    expect(edge.attr('label/text')).toBe('Main');

    edge.setZIndex(5);
    expect(edge.prop('zIndex')).toBe(5);
    expect(edge.toJSON().id).toBe('e1');

    edge.remove();
    expect(graph.hasCell('e1')).toBe(false);
    expect(graph.wrapEdge('e1')).toBeNull();
  });
});

describe('x6-graph-methods.ts', () => {
  it('supports CRUD, queries, traversal, shortest paths (direct/cycle/disconnected), and batchUpdate', () => {
    const engine = createTopoEngine();
    const graph = createX6GraphAdapter(engine);

    graph.batchUpdate('init-topology', () => {
      graph.addNodes([
        { id: 'n1', x: 0, y: 0, width: 100, height: 60 },
        { id: 'n2', x: 200, y: 0, width: 100, height: 60 },
        { id: 'n3', x: 400, y: 0, width: 100, height: 60 },
        { id: 'n4', x: 200, y: 200, width: 100, height: 60 },
        { id: 'island', x: 800, y: 800, width: 100, height: 60 },
      ]);
      graph.addEdges([
        { id: 'e12', source: 'n1', target: 'n2' },
        { id: 'e23', source: 'n2', target: 'n3' },
        { id: 'e31', source: 'n3', target: 'n1' }, // cycle
        { id: 'e24', source: 'n2', target: 'n4' },
      ]);
    });

    expect(graph.getNodes()).toHaveLength(5);
    expect(graph.getEdges()).toHaveLength(4);
    expect(graph.getCellCount()).toBe(9);
    expect(graph.isNode('n1')).toBe(true);
    expect(graph.isEdge('e12')).toBe(true);
    expect(graph.getNodesInArea({ x: -10, y: -10, width: 250, height: 50 }).map((n) => n.id)).toEqual(['n1', 'n2']);
    expect(graph.getNodesFromPoint(210, 10).map((n) => n.id)).toEqual(['n2']);

    // Connected edges & neighbors
    expect(
      graph
        .getConnectedEdges('n2')
        .map((e) => e.id)
        .sort()
    ).toEqual(['e12', 'e23', 'e24']);
    expect(graph.getIncomingEdges('n2').map((e) => e.id)).toEqual(['e12']);
    expect(
      graph
        .getOutgoingEdges('n2')
        .map((e) => e.id)
        .sort()
    ).toEqual(['e23', 'e24']);
    expect(
      graph
        .getNeighbors('n2')
        .map((n) => n.id)
        .sort()
    ).toEqual(['n1', 'n3', 'n4']);
    expect(graph.isNeighbor('n1', 'n2')).toBe(true);
    expect(graph.isNeighbor('n1', 'island')).toBe(false);

    // Predecessors / successors in a graph with a cycle
    expect(graph.isSuccessor('n1', 'n4')).toBe(true);
    expect(graph.isSuccessor('n4', 'n1')).toBe(false);
    expect(graph.isPredecessor('n4', 'n1')).toBe(true);
    expect(graph.isLeafNode('n4')).toBe(true);
    expect(graph.isRootNode('island')).toBe(true);

    // Shortest paths: self, direct, multi-hop, directed vs undirected, disconnected, missing
    expect(graph.getShortestPath('n1', 'n1')).toEqual(['n1']);
    expect(graph.getShortestPath('n1', 'n2')).toEqual(['n1', 'n2']);
    expect(graph.getShortestPath('n1', 'n4', { directed: true })).toEqual(['n1', 'n2', 'n4']);
    expect(graph.getShortestPath('n4', 'n1', { directed: true })).toEqual([]);
    expect(graph.getShortestPath('n4', 'n1', { directed: false })).toEqual(['n4', 'n2', 'n1']);
    expect(graph.getShortestPath('n1', 'island')).toEqual([]);
    expect(graph.getShortestPath('n1', 'missing')).toEqual([]);

    // Batch update produced a single undo step
    expect(graph.canUndo()).toBe(true);
    graph.undo();
    expect(graph.getCellCount()).toBe(0);
    graph.redo();
    expect(graph.getCellCount()).toBe(9);

    // Selection & removeCell cascade
    graph.select(['n4', 'e24']);
    expect(graph.isSelected('n4')).toBe(true);
    expect(graph.getSelectedCellCount()).toBe(2);
    graph.unselect('e24');
    expect(graph.getSelectedCells().map((c) => c.id)).toEqual(['n4']);
    graph.cleanSelection();
    expect(graph.getSelectedCellCount()).toBe(0);

    expect(graph.removeCell('n4')?.id).toBe('n4');
    expect(graph.hasCell('e24')).toBe(false);

    const onChange = vi.fn();
    const sub = graph.on('change', onChange);
    graph.addCell({ id: 'n-extra', x: 50, y: 50 });
    expect(onChange).toHaveBeenCalledTimes(1);
    sub.dispose();
  });
});

describe('x6-view-adapter.ts', () => {
  function makeMockView(canvasWidth = 800, canvasHeight = 600) {
    const engine = createTopoEngine();
    engine.viewport.setState({ x: 100, y: 50, zoom: 2, lodLevel: 2 });
    const target: TopoViewAdapterTarget = {
      engine,
      fitView: vi.fn(),
      focusNode: vi.fn(),
      setCamera: vi.fn((next) => {
        const cur = engine.viewport.getState();
        engine.viewport.setState({
          ...cur,
          x: next.tx ?? cur.x,
          y: next.ty ?? cur.y,
          zoom: next.zoom ?? cur.zoom,
        });
      }),
      zoomToCenter: vi.fn((z) => {
        const cur = engine.viewport.getState();
        engine.viewport.setState({ ...cur, zoom: z });
      }),
      getSceneMetrics: () => ({ canvasWidth, canvasHeight }),
    };
    return { engine, target };
  }

  it('throws if engine is not ready yet', () => {
    const target = { engine: null } as unknown as TopoViewAdapterTarget;
    expect(() => createX6ViewAdapter(target)).toThrow();
  });

  it('centerPoint includes half canvas dimensions and scales by current zoom', () => {
    const { target } = makeMockView(800, 600);
    const adapter = createX6ViewAdapter(target);

    adapter.centerPoint(100, 50, { animate: true, durationMs: 120 });
    // tx = 800/2 - 100*2 = 200, ty = 600/2 - 50*2 = 200
    expect(target.setCamera).toHaveBeenCalledWith({ tx: 200, ty: 200 }, { animate: true, durationMs: 120 });

    adapter.centerPoint();
    expect(target.fitView).toHaveBeenCalledTimes(1);
  });

  it('zoomToFit and centerContent map minScale/maxScale to minZoom/maxZoom', () => {
    const { target } = makeMockView();
    const adapter = createX6ViewAdapter(target);

    adapter.zoomToFit({ padding: 24, minScale: 0.25, maxScale: 3, animate: false, durationMs: 0 });
    expect(target.fitView).toHaveBeenLastCalledWith({
      padding: 24,
      minZoom: 0.25,
      maxZoom: 3,
      animate: false,
      durationMs: 0,
    });

    adapter.centerContent({ padding: 16, minScale: 0.5, maxScale: 2 });
    expect(target.fitView).toHaveBeenLastCalledWith({
      padding: 16,
      minZoom: 0.5,
      maxZoom: 2,
      animate: undefined,
      durationMs: undefined,
    });
  });

  it('supports zoom, zoomTo, translate, translateBy, centerCell, and coordinate conversions', () => {
    const { target } = makeMockView();
    const adapter = createX6ViewAdapter(target);

    expect(adapter.zoom()).toBe(2);
    adapter.zoom(0.5);
    expect(target.zoomToCenter).toHaveBeenLastCalledWith(2.5, undefined);
    adapter.zoomTo(10, { maxScale: 4 });
    expect(target.zoomToCenter).toHaveBeenLastCalledWith(4, { maxScale: 4, absolute: true });

    expect(adapter.translate()).toEqual({ tx: 100, ty: 50 });
    adapter.translate(20, 30);
    expect(adapter.translate()).toEqual({ tx: 20, ty: 30 });
    adapter.translateBy(10, -5);
    expect(adapter.translate()).toEqual({ tx: 30, ty: 25 });

    adapter.centerCell({ id: 'n1' }, { animate: true });
    expect(target.focusNode).toHaveBeenCalledWith('n1', undefined, { animate: true });

    const local = adapter.clientToLocal(110, 65);
    expect(adapter.localToClient(local)).toEqual({ x: 110, y: 65 });
  });
});

describe('protocol-adapter.ts & x6-protocol.ts round-trip', () => {
  it('round-trips nodes, ports, labels, positions, groupId, visible, edges, and optional fields', () => {
    const x6Input: X6GraphData = {
      nodes: [
        {
          id: 'n1',
          shape: 'router',
          x: 120,
          y: 240,
          width: 160,
          height: 70,
          label: 'Router-1',
          parent: 'grp-1',
          zIndex: 4,
          visible: false,
          ports: {
            groups: {
              east: { position: { name: 'right' } },
              south: { position: 'bottom' },
            },
            items: [
              { id: 'p-e', group: 'east', label: 'E0' },
              { id: 'p-s', group: 'south' },
            ],
          },
          data: { ip: '10.1.1.1' },
        },
        {
          // Minimal node with missing optional fields
          id: 'n2',
        },
      ],
      edges: [
        {
          id: 'e1',
          shape: 'fiber',
          source: { cell: 'n1', port: 'p-e' },
          target: 'n2',
          directed: false,
          router: 'manhattan',
          connector: { name: 'rounded', args: { radius: 8 } },
          labels: [{ text: '100GE', position: { distance: 0.5, offset: 6 } }],
          zIndex: 3,
          data: { status: 'up' },
        },
      ],
    };

    expect(x6ProtocolAdapter.canHandle?.(x6Input)).toBe(true);
    expect(x6ProtocolAdapter.canHandle?.({ foo: 'bar' })).toBe(false);
    expect(x6ProtocolAdapter.canHandle?.([])).toBe(false);

    const doc = fromX6JSON(x6Input, { title: 'Round Trip' });
    expect(doc.meta.title).toBe('Round Trip');
    const n1 = doc.graph.nodes.find((n) => n.id === 'n1')!;
    expect(n1.groupId).toBe('grp-1');
    expect(n1.visible).toBe(false);
    expect(n1.zIndex).toBe(4);
    expect(n1.ports).toEqual([
      { id: 'p-e', side: 'right', label: 'E0' },
      { id: 'p-s', side: 'bottom' },
    ]);
    expect(doc.views[VIEW_KEY_NONE]!.positions.n1).toEqual([120, 240]);

    const n2 = doc.graph.nodes.find((n) => n.id === 'n2')!;
    expect(n2.type).toBe('device-card');
    expect(n2.groupId).toBeNull();
    expect(doc.views[VIEW_KEY_NONE]!.positions.n2).toBeUndefined();

    const exported = toX6JSON(doc);
    expect(exported.nodes).toHaveLength(2);
    expect(exported.nodes[0]).toMatchObject({
      id: 'n1',
      shape: 'router',
      x: 120,
      y: 240,
      width: 160,
      height: 70,
      label: 'Router-1',
      parent: 'grp-1',
      groupId: 'grp-1',
      zIndex: 4,
      visible: false,
    });
    expect(exported.edges[0]).toMatchObject({
      id: 'e1',
      shape: 'fiber',
      source: { cell: 'n1', port: 'p-e' },
      target: 'n2',
      directed: false,
      router: 'manhattan',
      connector: { name: 'rounded', args: { radius: 8 } },
      zIndex: 3,
    });
  });

  it('supports loading and exporting via a custom TopoProtocolAdapter', () => {
    interface TinyFormat {
      nodeIds: string[];
    }
    const tinyAdapter: TopoProtocolAdapter<TinyFormat> = {
      id: 'tiny',
      name: 'Tiny Format',
      fromProtocol: (data) =>
        fromX6JSON({
          nodes: data.nodeIds.map((id, i) => ({ id, x: i * 100, y: 0 })),
        }),
      toProtocol: (doc: TopoDocument) => ({ nodeIds: doc.graph.nodes.map((n) => n.id) }),
    };

    const engine = createTopoEngine();
    loadWithProtocolAdapter(engine, tinyAdapter, { nodeIds: ['x', 'y', 'z'] });
    expect(exportWithProtocolAdapter(engine, tinyAdapter)).toEqual({ nodeIds: ['x', 'y', 'z'] });
  });
});
