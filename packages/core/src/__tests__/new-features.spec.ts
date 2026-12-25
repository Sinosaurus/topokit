import { describe, expect, it } from 'vitest';
import {
  createTopoEngine,
  TopoClipboard,
  type AtomicOp,
  type ElementId,
  type TopoClipboardEngineLike,
  type TopoClipboardStorage,
  type TopoDocument,
} from '../index';

function makeDoc(): TopoDocument {
  return {
    protocolVersion: '1.0',
    id: 'test-new-features',
    meta: { createdAt: '2026-12-24T00:00:00Z', updatedAt: '2026-12-24T00:00:00Z', revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        {
          id: 'n1',
          type: 'device',
          label: 'Node 1',
          groupId: null,
          attrs: {},
          ports: [
            { id: 'p-right', side: 'right', offset: 0.5 },
            { id: 'p-bottom', side: 'bottom', offset: 0.5 },
          ],
        },
        {
          id: 'n2',
          type: 'device',
          label: 'Node 2',
          groupId: null,
          attrs: {},
          ports: [{ id: 'p-left', side: 'left', offset: 0.5 }],
        },
        {
          id: 'n3',
          type: 'device',
          label: 'Node 3',
          groupId: null,
          attrs: {},
        },
      ],
      edges: [
        {
          id: 'e1',
          type: 'link',
          source: 'n1',
          target: 'n2',
          sourcePort: 'p-right',
          targetPort: 'p-left',
          directed: true,
          attrs: {},
        },
      ],
    },
    groups: [
      {
        id: 'g1',
        parentId: null,
        label: 'Group 1',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
    ],
    zoneDimensions: [],
    activeView: 'default',
    views: {
      default: {
        viewKey: 'default',
        positions: {
          n1: [100, 100],
          n2: [260, 180],
          n3: [500, 220],
        },
        pinned: {},
        layoutSpec: {
          root: { algorithm: 'grid' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 120,
            stability: 0.85,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: 42,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: false,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 8,
        },
      },
    },
    styles: { classes: [], classAssignments: {}, overrides: {}, encodings: [] },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

function asClipboardEngine(eng: ReturnType<typeof createTopoEngine>): TopoClipboardEngineLike {
  return {
    get doc() {
      return eng.getDocument();
    },
    transaction: <T>(label: string, fn: (tx: { apply(op: AtomicOp): void }) => T): T =>
      eng.transaction(label, (apply) => fn({ apply })),
    setSelection: (ids: ElementId[]) => eng.selection.set(ids),
  };
}

describe('core new features (clipboard, align, distribute, rotate, setPorts, bindByBounds)', () => {
  it('supports cross-session copy/cut/paste via storage with unique IDs and offset stepping', () => {
    const rawStore = new Map<string, string>();
    const mockStorage: TopoClipboardStorage = {
      getItem: (k) => rawStore.get(k) ?? null,
      setItem: (k, v) => {
        rawStore.set(k, v);
      },
      removeItem: (k) => {
        rawStore.delete(k);
      },
    };

    const engA = createTopoEngine();
    engA.load(makeDoc());
    const clipA = new TopoClipboard({ storage: mockStorage });
    const copied = clipA.copy(engA.getDocument(), ['n1', 'n2']);
    expect(copied).not.toBeNull();
    expect(copied!.nodes).toHaveLength(2);
    expect(copied!.edges).toHaveLength(1);

    // Cross-session: a brand new TopoClipboard + new engine reading from the same storage
    const engB = createTopoEngine();
    engB.load(makeDoc());
    const clipB = new TopoClipboard({ storage: mockStorage });
    const pasted1 = clipB.paste(asClipboardEngine(engB), { offset: { x: 20, y: 10 } });
    expect(pasted1).not.toBeNull();
    expect(pasted1!.nodeIds).toHaveLength(2);
    expect(pasted1!.edgeIds).toHaveLength(1);
    expect(engB.getDocument().graph.nodes).toHaveLength(5);
    const firstPastedPos = engB.getDocument().views.default!.positions[pasted1!.nodeIds[0]!]!;
    expect(firstPastedPos).toEqual([120, 110]);

    // Cut removes source nodes & incident edges and stores them in clipboard
    const cutPayload = clipB.cut(asClipboardEngine(engB), ['n3']);
    expect(cutPayload?.nodes.map((n) => n.id)).toEqual(['n3']);
    expect(engB.state.getNode('n3')).toBeUndefined();
  });

  it('aligns and evenly distributes nodes with undo support', () => {
    const eng = createTopoEngine();
    eng.load(makeDoc());
    const sizes = {
      n1: { width: 100, height: 40 },
      n2: { width: 100, height: 40 },
      n3: { width: 100, height: 40 },
    };

    eng.execute('node.align', { ids: ['n1', 'n2', 'n3'], type: 'top', sizes });
    const posAfterAlign = eng.getDocument().views.default!.positions;
    expect(posAfterAlign.n1![1]).toBe(100);
    expect(posAfterAlign.n2![1]).toBe(100);
    expect(posAfterAlign.n3![1]).toBe(100);

    eng.execute('node.distribute', { ids: ['n1', 'n2', 'n3'], axis: 'horizontal', sizes });
    const posAfterDist = eng.getDocument().views.default!.positions;
    expect(posAfterDist.n1![0]).toBe(100);
    expect(posAfterDist.n2![0]).toBe(300);
    expect(posAfterDist.n3![0]).toBe(500);

    eng.execute('node.distribute', { ids: ['n1', 'n2', 'n3'], axis: 'horizontal', gap: 50, sizes });
    const posAfterGap = eng.getDocument().views.default!.positions;
    expect(posAfterGap.n1![0]).toBe(100);
    expect(posAfterGap.n2![0]).toBe(250);
    expect(posAfterGap.n3![0]).toBe(400);

    eng.history.undo();
    expect(eng.getDocument().views.default!.positions.n2![0]).toBe(300);
  });

  it('rotates nodes (absolute & relative) and normalizes angle to [0, 360)', () => {
    const eng = createTopoEngine();
    eng.load(makeDoc());
    eng.execute('node.rotate', { ids: ['n1'], rotation: 45 });
    expect(eng.state.getNode('n1')?.rotation).toBe(45);

    eng.execute('node.rotate', { ids: ['n1'], rotation: -90, relative: true });
    expect(eng.state.getNode('n1')?.rotation).toBe(315);

    eng.execute('node.rotate', { ids: ['n1'], rotation: 360 });
    expect(eng.state.getNode('n1')?.rotation).toBe(0);
  });

  it('updates node ports via node.setPorts and cleans dangling edge port references', () => {
    const eng = createTopoEngine();
    eng.load(makeDoc());
    expect(eng.state.getEdge('e1')?.sourcePort).toBe('p-right');

    eng.execute('node.setPorts', {
      nodeId: 'n1',
      ports: [{ id: 'p-top', side: 'top', offset: 0.5 }],
    });
    expect(eng.state.getNode('n1')?.ports).toHaveLength(1);
    expect(eng.state.getEdge('e1')?.sourcePort).toBeUndefined();
    expect(eng.state.getEdge('e1')?.targetPort).toBe('p-left');

    eng.history.undo();
    expect(eng.state.getEdge('e1')?.sourcePort).toBe('p-right');
    expect(eng.state.getNode('n1')?.ports).toHaveLength(2);
  });

  it('binds and unbinds nodes by bounding box via group.bindByBounds', () => {
    const eng = createTopoEngine();
    eng.load(makeDoc());

    const resBind = eng.execute('group.bindByBounds', {
      groupId: 'g1',
      bounds: { x: 50, y: 50, width: 250, height: 180 },
      mode: 'bind',
    });
    expect(resBind.added.sort()).toEqual(['n1', 'n2']);
    expect(resBind.removed).toEqual([]);
    expect(eng.state.getNode('n1')?.groupId).toBe('g1');
    expect(eng.state.getNode('n2')?.groupId).toBe('g1');
    expect(eng.state.getNode('n3')?.groupId).toBeNull();

    // Sync with smaller bounds unbinds n2
    const resSync = eng.execute('group.bindByBounds', {
      groupId: 'g1',
      bounds: { x: 50, y: 50, width: 100, height: 100 },
      mode: 'sync',
    });
    expect(resSync.added).toEqual([]);
    expect(resSync.removed).toEqual(['n2']);
    expect(eng.state.getNode('n1')?.groupId).toBe('g1');
    expect(eng.state.getNode('n2')?.groupId).toBeNull();
  });

  it('rejects duplicate port IDs in node.setPorts', () => {
    const eng = createTopoEngine();
    eng.load(makeDoc());
    expect(() =>
      eng.execute('node.setPorts', {
        nodeId: 'n1',
        ports: [
          { id: 'dup', side: 'left', offset: 0.5 },
          { id: 'dup', side: 'right', offset: 0.5 },
        ],
      })
    ).toThrow(/Duplicate port id/);
  });

  it('group.bindByBounds skips hidden nodes and preserves nested child group membership', () => {
    const doc = makeDoc();
    doc.groups.push({
      id: 'g-child',
      parentId: 'g1',
      label: 'Child Group',
      type: 'default-group',
      attrs: {},
      expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    });
    doc.graph.nodes[0]!.groupId = 'g-child';
    doc.graph.nodes[1]!.visible = false;

    const eng = createTopoEngine();
    eng.load(doc);

    const res = eng.execute('group.bindByBounds', {
      groupId: 'g1',
      bounds: { x: 0, y: 0, width: 600, height: 400 },
      mode: 'sync',
    });
    expect(res.added).toEqual(['n3']);
    expect(eng.state.getNode('n1')?.groupId).toBe('g-child');
    expect(eng.state.getNode('n2')?.groupId).toBeNull();
    expect(eng.state.getNode('n3')?.groupId).toBe('g1');
  });

  it('preserves group-endpoint edges on clipboard copy/paste, removes them on cut, and guards failed cut', () => {
    const rawStore = new Map<string, string>();
    const mockStorage: TopoClipboardStorage = {
      getItem: (k) => rawStore.get(k) ?? null,
      setItem: (k, v) => {
        rawStore.set(k, v);
      },
      removeItem: (k) => {
        rawStore.delete(k);
      },
    };
    const doc = makeDoc();
    doc.groups.push({
      id: 'g2',
      parentId: null,
      label: 'Group 2',
      type: 'default-group',
      attrs: {},
      expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    });
    doc.graph.edges.push(
      { id: 'e-g1-g2', type: 'link', source: 'g1', target: 'g2', directed: true, attrs: {} },
      { id: 'e-g1-n3', type: 'link', source: 'g1', target: 'n3', directed: true, attrs: {} }
    );

    const eng = createTopoEngine();
    eng.load(doc);
    const clip = new TopoClipboard({ storage: mockStorage });

    const copied = clip.copy(eng.getDocument(), ['g1', 'g2']);
    expect(copied!.edges.map((e) => e.id)).toEqual(['e-g1-g2']);

    const pasted = clip.paste(asClipboardEngine(eng), { offset: { x: 10, y: 10 } });
    expect(pasted!.groupIds).toHaveLength(2);
    expect(pasted!.edgeIds).toHaveLength(1);
    const pastedEdge = eng.state.getEdge(pasted!.edgeIds[0]!)!;
    expect(pasted!.groupIds).toContain(pastedEdge.source);
    expect(pasted!.groupIds).toContain(pastedEdge.target);

    // Failed cut must not overwrite previous clipboard payload
    const beforeFailed = clip.read();
    const throwingEngine: TopoClipboardEngineLike = {
      get doc() {
        return eng.getDocument();
      },
      transaction: () => {
        throw new Error('E_COMMAND_VETOED');
      },
      setSelection: () => {},
    };
    expect(() => clip.cut(throwingEngine, ['n3'])).toThrow(/E_COMMAND_VETOED/);
    expect(clip.read()?.nodes.map((n) => n.id)).toEqual(beforeFailed?.nodes.map((n) => n.id));

    // Cutting g1 must also remove attached group edges (e-g1-g2, e-g1-n3)
    clip.cut(asClipboardEngine(eng), ['g1']);
    expect(eng.state.getGroup('g1')).toBeUndefined();
    expect(eng.state.getEdge('e-g1-g2')).toBeUndefined();
    expect(eng.state.getEdge('e-g1-n3')).toBeUndefined();
  });
});
