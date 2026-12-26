import { describe, expect, it } from 'vitest';
import {
  clonePlain,
  CommandVetoError,
  createTopoEngine,
  resolveElementStyle,
  resolveZoneOverlapsVpsc,
  TelemetryCollector,
  validateDocumentSemantic,
  VIEW_KEY_NONE,
  type DomainPackDefinition,
  type NodeTemplateDefinition,
  type TopoDocument,
  type TopoPluginDefinition,
  type ZoneDimensionDefinition,
  type ZoneInstance,
} from '@kaiyangjs/core';
import {
  buildSceneFrameIR,
  computeGroupTitleLayout,
  computeNodePortsLayout,
  evaluateNodeTemplate,
  layoutNodeBadges,
  routeOrthogonalEdge,
  routeParallelEdges,
  solveSnap,
  synthesizeSemanticBadges,
  toBadgeLayoutInputs,
} from '@kaiyangjs/scene';
import { runDocumentIncrementalLayout, runDocumentLayout, runSubgraphLayout } from '@kaiyangjs/layout';

function createBaseEngine() {
  let tick = 1_700_000_000_000;
  return createTopoEngine({ now: () => (tick += 1) });
}

function addNode(
  engine: ReturnType<typeof createTopoEngine>,
  id: string,
  pos: [number, number],
  overrides?: {
    type?: string;
    label?: string;
    groupId?: string | null;
    zIndex?: number;
    attrs?: Record<string, unknown>;
    visible?: boolean;
    rotation?: number;
  }
) {
  engine.execute('graph.applyPatch', {
    attrsMerge: 'replace',
    cascade: 'remove-edges',
    upsertNodes: [
      {
        id,
        type: overrides?.type ?? 'device',
        label: overrides?.label ?? id,
        groupId: overrides?.groupId ?? null,
        zIndex: overrides?.zIndex,
        visible: overrides?.visible,
        rotation: overrides?.rotation,
        attrs: (overrides?.attrs ?? {}) as TopoDocument['graph']['nodes'][number]['attrs'],
      },
    ],
  });
  engine.execute('node.setPosition', { positions: [{ id, value: pos }] });
}

function addEdge(
  engine: ReturnType<typeof createTopoEngine>,
  id: string,
  source: string,
  target: string,
  overrides?: {
    type?: string;
    label?: string;
    directed?: boolean;
    zIndex?: number;
    sourcePort?: string;
    targetPort?: string;
    attrs?: Record<string, unknown>;
  }
) {
  engine.execute('graph.applyPatch', {
    attrsMerge: 'replace',
    cascade: 'remove-edges',
    upsertEdges: [
      {
        id,
        type: overrides?.type ?? 'link',
        source,
        target,
        label: overrides?.label,
        directed: overrides?.directed ?? true,
        zIndex: overrides?.zIndex,
        sourcePort: overrides?.sourcePort,
        targetPort: overrides?.targetPort,
        attrs: (overrides?.attrs ?? {}) as TopoDocument['graph']['edges'][number]['attrs'],
      },
    ],
  });
}

function rectOverlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  eps = 1e-3
): boolean {
  return (
    a.x < b.x + b.width - eps && a.x + a.width > b.x + eps && a.y < b.y + b.height - eps && a.y + a.height > b.y + eps
  );
}

describe('Core / Scene / Layout feature regression suite', () => {
  it('[FEAT-01] supports node & edge CRUD and cascades dangling edge removal on node delete', () => {
    const engine = createBaseEngine();
    addNode(engine, 'n1', [100, 100], { label: 'Core-A', attrs: { role: 'core', meta: { rack: 1, tier: 'A' } } });
    addNode(engine, 'n2', [300, 100], { label: 'Edge-B' });
    addEdge(engine, 'e1', 'n1', 'n2', { label: 'uplink' });

    expect(engine.state.getNode('n1')?.label).toBe('Core-A');
    expect(engine.state.getEdge('e1')?.source).toBe('n1');

    // Deep-merge update preserves sibling nested attr keys
    engine.execute('graph.applyPatch', {
      upsertNodes: [{ id: 'n1', type: 'device', label: 'Core-A2', groupId: null, attrs: { meta: { rack: 2 } } }],
      attrsMerge: 'deep-merge',
      cascade: 'remove-edges',
    });
    expect(engine.state.getNode('n1')?.label).toBe('Core-A2');
    expect(engine.state.getNode('n1')?.attrs).toEqual({ role: 'core', meta: { rack: 2, tier: 'A' } });

    // Reject mode refuses to create a dangling edge
    expect(() =>
      engine.execute('graph.applyPatch', {
        removeNodes: ['n1'],
        attrsMerge: 'replace',
        cascade: 'reject',
      })
    ).toThrow(/E_DANGLING_EDGE/);
    expect(engine.state.getNode('n1')).toBeDefined();
    expect(engine.state.getEdge('e1')).toBeDefined();

    // Default cascade removes incident edge along with the node
    engine.execute('graph.applyPatch', {
      removeNodes: ['n1'],
      attrsMerge: 'replace',
      cascade: 'remove-edges',
    });
    expect(engine.state.getNode('n1')).toBeUndefined();
    expect(engine.state.getEdge('e1')).toBeUndefined();
    expect(engine.state.getNode('n2')).toBeDefined();
  });

  it('[FEAT-02] isolates per-view node positions and supports undo/redo for view.create, doc.activeView.set, and view.remove', () => {
    const engine = createBaseEngine();
    addNode(engine, 'n1', [10, 20]);

    const altViewKey = 'view:alt';
    engine.transaction('create-alt-view', (apply) => {
      apply({
        op: 'view.create',
        value: {
          viewKey: altViewKey,
          positions: { n1: [500, 600] },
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
          layoutSeed: 7,
          settings: {
            crossZoneGroup: 'fragment',
            zoneDropPolicy: 'clamp',
            autoPinOnDrag: false,
            snapToGrid: false,
            gridSize: 10,
            maxParallelEdges: 8,
          },
        },
      });
      apply({ op: 'doc.activeView.set', value: altViewKey });
    });

    expect(engine.state.activeView).toBe(altViewKey);
    expect(engine.state.getView(altViewKey)?.positions['n1']).toEqual([500, 600]);
    expect(engine.state.getView(VIEW_KEY_NONE)?.positions['n1']).toEqual([10, 20]);

    // Mutate position in alt view; base view stays untouched
    engine.execute('node.setPosition', { positions: [{ id: 'n1', value: [777, 888] }] });
    expect(engine.state.getView(altViewKey)?.positions['n1']).toEqual([777, 888]);
    expect(engine.state.getView(VIEW_KEY_NONE)?.positions['n1']).toEqual([10, 20]);

    // Switch back and remove alt view, then verify undo/redo restores it with positions
    engine.transaction('remove-alt-view', (apply) => {
      apply({ op: 'doc.activeView.set', value: VIEW_KEY_NONE });
      apply({ op: 'view.remove', view: altViewKey });
    });
    expect(engine.state.getView(altViewKey)).toBeUndefined();
    expect(engine.state.activeView).toBe(VIEW_KEY_NONE);

    engine.history.undo();
    expect(engine.state.getView(altViewKey)?.positions['n1']).toEqual([777, 888]);
    expect(engine.state.activeView).toBe(altViewKey);

    engine.history.redo();
    expect(engine.state.getView(altViewKey)).toBeUndefined();
    expect(engine.state.activeView).toBe(VIEW_KEY_NONE);
  });

  it('[FEAT-03] preserves built-in node shapes, registers custom plugin templates, and enforces template budgets', () => {
    const shapes: Array<NodeTemplateDefinition['shape']> = ['rect', 'round-rect', 'circle', 'diamond', 'hexagon'];
    const customPlugin: TopoPluginDefinition = {
      name: 'shape-pack-plugin',
      version: '1.0.0',
      setup(ctx) {
        for (const s of shapes) {
          ctx.templates.registerNode({
            type: `shape-${s}`,
            size: { width: 100, height: 60 },
            shape: s,
            primitives: [
              {
                kind: 'rect',
                id: 'bg',
                box: { x: 0, y: 0, w: '100%', h: '100%' },
                fill: { token: 'color.node.surface' },
                stroke: { token: 'color.node.border' },
                strokeWidth: 1.5,
              },
            ],
          });
        }
      },
    };
    const engine = createTopoEngine({ plugins: [customPlugin] });
    for (const [idx, s] of shapes.entries()) {
      addNode(engine, `n-${s}`, [idx * 160, 100], { type: `shape-${s}` });
    }

    const ir = buildSceneFrameIR(engine.getDocument(), engine.theme.getCurrent(), {
      nodeTemplates: (type) => engine.plugins.getNodeTemplate(type),
    });
    for (const s of shapes) {
      expect(ir.nodes.find((n) => n.id === `n-${s}`)?.shape).toBe(s);
    }

    // Over-budget template (>12 primitives) rejected
    expect(() =>
      engine.plugins.registerNodeTemplate({
        type: 'too-many-prims',
        size: { width: 100, height: 60 },
        shape: 'rect',
        primitives: Array.from({ length: 13 }, (_, i) => ({
          kind: 'rect' as const,
          id: `r-${i}`,
          box: { x: 0, y: 0, w: 10, h: 10 },
          fill: { token: 'color.node.surface' },
        })),
      })
    ).toThrow(/E_TEMPLATE_BUDGET/);

    // Over-budget template (>3 text primitives) rejected
    expect(() =>
      engine.plugins.registerNodeTemplate({
        type: 'too-many-texts',
        size: { width: 100, height: 60 },
        shape: 'rect',
        primitives: Array.from({ length: 4 }, (_, i) => ({
          kind: 'text' as const,
          id: `t-${i}`,
          box: { x: 0, y: i * 12, w: 80, h: 12 },
          text: { template: 'x' },
          font: { token: 'font.node.title' },
          color: { token: 'color.text.primary' },
        })),
      })
    ).toThrow(/E_TEMPLATE_BUDGET/);

    // Over-budget text maxLines (>2) rejected
    expect(() =>
      engine.plugins.registerNodeTemplate({
        type: 'too-many-lines',
        size: { width: 100, height: 60 },
        shape: 'rect',
        primitives: [
          {
            kind: 'text',
            id: 't0',
            box: { x: 0, y: 0, w: 80, h: 40 },
            text: { template: 'x' },
            font: { token: 'font.node.title' },
            color: { token: 'color.text.primary' },
            maxLines: 3 as unknown as 2,
          },
        ],
      })
    ).toThrow(/E_TEMPLATE_BUDGET/);
  });

  it('[FEAT-04] evaluates icon + label-below node layout and resolves SVG icons with namespace boundary fallback', () => {
    const engine = createBaseEngine();
    engine.plugins.registerIcon({ name: 'net/Router', viewBox: 24, svgPath: 'M2 12 L22 12' });
    engine.plugins.registerIcon({ name: 'switch', viewBox: 24, svgPath: 'M4 4 H20 V20 H4 Z' });

    // Exact, case-insensitive, namespaced <-> bare, and no partial-word false hit
    expect(engine.plugins.getIcon('net/router')?.svgPath).toBe('M2 12 L22 12');
    expect(engine.plugins.getIcon('router')?.svgPath).toBe('M2 12 L22 12');
    expect(engine.plugins.getIcon('pack/switch')?.svgPath).toBe('M4 4 H20 V20 H4 Z');
    expect(engine.plugins.getIcon('ter')).toBeUndefined();

    const tpl: NodeTemplateDefinition = {
      type: 'icon-label-below',
      size: { width: 96, height: 84 },
      shape: 'round-rect',
      primitives: [
        {
          kind: 'icon',
          id: 'glyph',
          box: { x: 28, y: 8, w: 40, h: 40 },
          icon: { bind: 'attrs.icon', fallback: 'net/router' },
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 4, y: 56, w: 88, h: 20 },
          text: { bind: 'label', fallback: '' },
          font: { token: 'font.node.title' },
          color: { token: 'color.text.primary' },
          align: 'center',
        },
      ],
    };

    const visual = evaluateNodeTemplate({
      node: { id: 'r1', type: 'icon-label-below', label: 'GW-01', attrs: { icon: 'router', iconColor: '#00CC88' } },
      center: [200, 150],
      template: tpl,
      theme: engine.theme.getCurrent(),
      zoom: 1,
    });

    const iconPrim = visual.primitives.find((p) => p.kind === 'icon');
    const textPrim = visual.primitives.find((p) => p.kind === 'text');
    expect(iconPrim?.kind).toBe('icon');
    expect(textPrim?.kind).toBe('text');
    if (iconPrim?.kind === 'icon' && textPrim?.kind === 'text') {
      expect(iconPrim.icon).toBe('router');
      expect(iconPrim.tint).toBe('#00CC88');
      expect(iconPrim.rect.y + iconPrim.rect.height).toBeLessThanOrEqual(textPrim.rect.y);
      expect(textPrim.text).toBe('GW-01');
      expect(textPrim.align).toBe('center');
    }
  });

  it('[FEAT-05] synthesizes semantic badges alongside explicit badges and lays them out without overlap', () => {
    const attrs = {
      childrenCount: 5,
      markCount: 140,
      statusIcons: ['warning', 'online'],
      statusColors: ['#ff8800', '#22c55e'],
      badges: [
        { id: 'explicit-a', anchor: 'top-right' as const, text: 'VIP', size: 'sm' as const, fill: '#6366f1' },
        { id: 'explicit-b', anchor: 'top-right' as const, text: 'HA', size: 'sm' as const, fill: '#0ea5e9' },
      ],
    };

    const merged = synthesizeSemanticBadges(attrs, attrs.badges);
    const byId = new Map(merged.map((b) => [b.id, b]));
    expect(byId.get('explicit-a')?.text).toBe('VIP');
    expect(byId.get('explicit-b')?.text).toBe('HA');
    expect(byId.get('__semantic_childrenCount__')?.text).toBe('5');
    expect(byId.get('__semantic_markCount__')?.text).toBe('99+');
    expect(byId.get('__semantic_statusIcon_0__')?.fill).toBe('#ff8800');
    expect(byId.get('__semantic_statusIcon_1__')?.fill).toBe('#22c55e');

    const placed = layoutNodeBadges({ x: 100, y: 100, width: 164, height: 64 }, toBadgeLayoutInputs(merged));
    expect(placed).toHaveLength(6);

    const boxes = placed.map((b) => ({
      id: b.id,
      x: b.cx - b.width / 2,
      y: b.cy - b.height / 2,
      width: b.width,
      height: b.height,
    }));
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(rectOverlaps(boxes[i]!, boxes[j]!)).toBe(false);
      }
    }
  });

  it('[FEAT-06] hides and restores nodes via visibility API and omits hidden nodes from SceneFrameIR', () => {
    const engine = createBaseEngine();
    addNode(engine, 'n1', [100, 100]);
    addNode(engine, 'n2', [300, 100]);
    addEdge(engine, 'e1', 'n1', 'n2');

    engine.visibility.hide(['n1']);
    expect(engine.visibility.isNodeVisible('n1')).toBe(false);
    expect(engine.visibility.isNodeVisible('n2')).toBe(true);
    expect(engine.visibility.getHiddenIds().nodes).toEqual(['n1']);
    expect(engine.state.getNode('n1')?.visible).toBe(false);

    const hiddenIr = buildSceneFrameIR(engine.getDocument(), engine.theme.getCurrent());
    expect(hiddenIr.nodes.map((n) => n.id)).toEqual(['n2']);
    expect(hiddenIr.edges).toHaveLength(0);

    engine.visibility.show(['n1']);
    expect(engine.visibility.isNodeVisible('n1')).toBe(true);
    expect(engine.visibility.getHiddenIds().nodes).toEqual([]);

    engine.visibility.hide(['n1', 'n2']);
    expect(engine.visibility.getHiddenIds().nodes.sort()).toEqual(['n1', 'n2']);
    engine.visibility.showAll();
    expect(engine.visibility.getHiddenIds().nodes).toEqual([]);
    const restoredIr = buildSceneFrameIR(engine.getDocument(), engine.theme.getCurrent());
    expect(restoredIr.nodes.map((n) => n.id).sort()).toEqual(['n1', 'n2']);
    expect(restoredIr.edges).toHaveLength(1);
  });

  it('[FEAT-07] normalizes absolute, relative, 360-wrap, and negative node rotations', () => {
    const engine = createBaseEngine();
    addNode(engine, 'n1', [100, 100]);

    engine.execute('node.rotate', { ids: ['n1'], rotation: 90 });
    expect(engine.state.getNode('n1')?.rotation).toBe(90);

    engine.execute('node.rotate', { ids: ['n1'], rotation: 300, relative: true });
    expect(engine.state.getNode('n1')?.rotation).toBe(30);

    engine.execute('node.rotate', { ids: ['n1'], rotation: 360 });
    expect(engine.state.getNode('n1')?.rotation).toBe(0);

    engine.execute('node.rotate', { ids: ['n1'], rotation: -45 });
    expect(engine.state.getNode('n1')?.rotation).toBe(315);

    engine.execute('node.rotate', { ids: ['n1'], rotation: -405, relative: true });
    expect(engine.state.getNode('n1')?.rotation).toBe(270);
  });

  it('[FEAT-08] respects hard pins with zero displacement, allows soft/null pins to move in layout', () => {
    const engine = createBaseEngine();
    addNode(engine, 'a', [100, 100]);
    addNode(engine, 'b', [100, 100]);
    addNode(engine, 'c', [100, 100]);
    addEdge(engine, 'e-ab', 'a', 'b');
    addEdge(engine, 'e-bc', 'b', 'c');

    engine.execute('node.pin', { ids: ['a'], pin: { kind: 'hard', source: 'user' } });
    engine.execute('node.pin', { ids: ['b'], pin: { kind: 'soft', source: 'user', strength: 0.4 } });
    engine.execute('node.pin', { ids: ['c'], pin: null });

    const laidOut = runDocumentLayout(engine.getDocument(), { algorithm: 'dagre', respectHardPins: true });
    expect(laidOut['a']).toEqual([100, 100]);
    expect(laidOut['b']).not.toEqual([100, 100]);
    expect(laidOut['c']).not.toEqual([100, 100]);

    // Clearing hard pin releases node 'a' to be repositioned by layout
    engine.execute('node.pin', { ids: ['a'], pin: null });
    expect(engine.state.getView(VIEW_KEY_NONE)?.pinned['a']).toBeUndefined();
    const unpinnedOut = runDocumentLayout(engine.getDocument(), { algorithm: 'dagre', respectHardPins: true });
    expect(unpinnedOut['a']).not.toEqual([100, 100]);
  });

  it('[FEAT-09] reorders Z-index (front/back/forward/backward) independently for nodes, edges, and sibling groups', () => {
    const engine = createBaseEngine();
    addNode(engine, 'n1', [0, 0], { zIndex: 1 });
    addNode(engine, 'n2', [100, 0], { zIndex: 2 });
    addNode(engine, 'n3', [200, 0], { zIndex: 3 });

    addEdge(engine, 'e1', 'n1', 'n2', { zIndex: 1 });
    addEdge(engine, 'e2', 'n2', 'n3', { zIndex: 2 });
    addEdge(engine, 'e3', 'n1', 'n3', { zIndex: 3 });

    const parentG = engine.execute('group.create', { label: 'Parent', members: [] });
    const gA = engine.execute('group.create', { label: 'GA', parentId: parentG, members: [] });
    const gB = engine.execute('group.create', { label: 'GB', parentId: parentG, members: [] });
    const gC = engine.execute('group.create', { label: 'GC', parentId: parentG, members: [] });
    engine.transaction('seed-group-z', (apply) => {
      apply({ op: 'group.update', id: gA, patch: { zIndex: 1 } });
      apply({ op: 'group.update', id: gB, patch: { zIndex: 2 } });
      apply({ op: 'group.update', id: gC, patch: { zIndex: 3 } });
    });

    engine.execute('element.setZOrder', { ids: ['n1'], action: 'front' });
    expect(engine.state.getNode('n1')?.zIndex).toBe(3);
    expect(engine.state.getNode('n2')?.zIndex).toBe(1);
    expect(engine.state.getNode('n3')?.zIndex).toBe(2);

    engine.execute('element.setZOrder', { ids: ['n1'], action: 'back' });
    expect(engine.state.getNode('n1')?.zIndex).toBe(1);
    expect(engine.state.getNode('n2')?.zIndex).toBe(2);
    expect(engine.state.getNode('n3')?.zIndex).toBe(3);

    engine.execute('element.setZOrder', { ids: ['e1'], action: 'forward' });
    expect(engine.state.getEdge('e2')?.zIndex).toBe(1);
    expect(engine.state.getEdge('e1')?.zIndex).toBe(2);
    expect(engine.state.getEdge('e3')?.zIndex).toBe(3);

    engine.execute('element.setZOrder', { ids: ['e3'], action: 'backward' });
    expect(engine.state.getEdge('e2')?.zIndex).toBe(1);
    expect(engine.state.getEdge('e3')?.zIndex).toBe(2);
    expect(engine.state.getEdge('e1')?.zIndex).toBe(3);

    // Sibling groups reorder without touching parent group zIndex
    engine.execute('element.setZOrder', { ids: [gC], action: 'back' });
    expect(engine.state.getGroup(gC)?.zIndex).toBe(1);
    expect(engine.state.getGroup(gA)?.zIndex).toBe(2);
    expect(engine.state.getGroup(gB)?.zIndex).toBe(3);
    expect(engine.state.getGroup(parentG)?.zIndex).toBeUndefined();
  });

  it('[FEAT-10] aligns nodes across all 6 modes and distributes horizontally & vertically with undo', () => {
    const engine = createBaseEngine();
    addNode(engine, 'a', [100, 100]);
    addNode(engine, 'b', [220, 160]);
    addNode(engine, 'c', [400, 300]);
    const sizes = {
      a: { width: 100, height: 40 },
      b: { width: 80, height: 60 },
      c: { width: 120, height: 40 },
    };
    const pos = () => engine.state.getView(VIEW_KEY_NONE)!.positions;

    // Bounds: left = 50, right = 460, centerX = 255, top = 80, bottom = 320, centerY = 200
    engine.execute('node.align', { ids: ['a', 'b', 'c'], type: 'left', sizes });
    expect(pos()['a']).toEqual([100, 100]);
    expect(pos()['b']).toEqual([90, 160]);
    expect(pos()['c']).toEqual([110, 300]);
    engine.history.undo();

    engine.execute('node.align', { ids: ['a', 'b', 'c'], type: 'right', sizes });
    expect(pos()['a']).toEqual([410, 100]);
    expect(pos()['b']).toEqual([420, 160]);
    expect(pos()['c']).toEqual([400, 300]);
    engine.history.undo();

    engine.execute('node.align', { ids: ['a', 'b', 'c'], type: 'center-x', sizes });
    expect(pos()['a']?.[0]).toBe(255);
    expect(pos()['b']?.[0]).toBe(255);
    expect(pos()['c']?.[0]).toBe(255);
    engine.history.undo();

    engine.execute('node.align', { ids: ['a', 'b', 'c'], type: 'top', sizes });
    expect(pos()['a']?.[1]).toBe(100);
    expect(pos()['b']?.[1]).toBe(110);
    expect(pos()['c']?.[1]).toBe(100);
    engine.history.undo();

    engine.execute('node.align', { ids: ['a', 'b', 'c'], type: 'bottom', sizes });
    expect(pos()['a']?.[1]).toBe(300);
    expect(pos()['b']?.[1]).toBe(290);
    expect(pos()['c']?.[1]).toBe(300);
    engine.history.undo();

    engine.execute('node.align', { ids: ['a', 'b', 'c'], type: 'center-y', sizes });
    expect(pos()['a']?.[1]).toBe(200);
    expect(pos()['b']?.[1]).toBe(200);
    expect(pos()['c']?.[1]).toBe(200);
    engine.history.undo();

    // Horizontal even distribute: span 460-50 = 410, totalW = 300, gap = 55 -> b center = 150 + 55 + 40 = 245
    engine.execute('node.distribute', { ids: ['a', 'b', 'c'], axis: 'horizontal', sizes });
    expect(pos()['a']?.[0]).toBe(100);
    expect(pos()['b']?.[0]).toBe(245);
    expect(pos()['c']?.[0]).toBe(400);
    engine.history.undo();
    expect(pos()['b']?.[0]).toBe(220);

    // Vertical even distribute: span 320-80 = 240, totalH = 140, gap = 50 -> b center = 120 + 50 + 30 = 200
    engine.execute('node.distribute', { ids: ['a', 'b', 'c'], axis: 'vertical', sizes });
    expect(pos()['a']?.[1]).toBe(100);
    expect(pos()['b']?.[1]).toBe(200);
    expect(pos()['c']?.[1]).toBe(300);
    engine.history.undo();
    expect(pos()['b']?.[1]).toBe(160);
  });

  it('[FEAT-11] lays out node ports, cleans up dangling port refs on setPorts, and reconnects edges to groups', () => {
    const engine = createBaseEngine();
    addNode(engine, 'n1', [100, 100]);
    addNode(engine, 'n2', [400, 100]);
    const g1 = engine.execute('group.create', { label: 'Cluster', members: [] });

    engine.execute('node.setPorts', {
      nodeId: 'n1',
      ports: [
        { id: 'p-east', side: 'right', offset: 0.5 },
        { id: 'p-north', side: 'top', offset: 0.5 },
      ],
    });
    engine.execute('node.setPorts', {
      nodeId: 'n2',
      ports: [{ id: 'p-west', side: 'left', offset: 0.5 }],
    });
    addEdge(engine, 'e1', 'n1', 'n2', { sourcePort: 'p-east', targetPort: 'p-west' });

    const pts = computeNodePortsLayout(
      { x: 100, y: 100, width: 120, height: 60, rotation: 90 },
      engine.state.getNode('n1')?.ports
    );
    // p-east starts at local (+60, 0), rotated 90 deg CW -> (100, 160), normal (0, 1)
    expect(pts[0]?.x).toBeCloseTo(100, 4);
    expect(pts[0]?.y).toBeCloseTo(160, 4);
    expect(pts[0]?.normalX).toBeCloseTo(0, 4);
    expect(pts[0]?.normalY).toBeCloseTo(1, 4);

    // Removing p-east clears dangling sourcePort on e1 while preserving targetPort
    engine.execute('node.setPorts', { nodeId: 'n1', ports: [{ id: 'p-north', side: 'top', offset: 0.5 }] });
    expect(engine.state.getEdge('e1')?.sourcePort).toBeUndefined();
    expect(engine.state.getEdge('e1')?.targetPort).toBe('p-west');

    // Edge endpoint can reconnect to a group ID
    engine.execute('edge.reconnect', { edgeId: 'e1', end: 'target', nodeId: g1 });
    expect(engine.state.getEdge('e1')?.target).toBe(g1);
    expect(validateDocumentSemantic(engine.getDocument()).ok).toBe(true);
  });

  it('[FEAT-12] routes straight, curve, orthogonal with viaPoint, manual-bends, parallel symmetric/bundled, and self-loop edges', () => {
    // 1. Orthogonal viaPoint strictly routes across the viaPoint with 90-degree segments
    const orthoVia = routeOrthogonalEdge(
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { sourceSize: { width: 100, height: 60 }, targetSize: { width: 100, height: 60 }, viaPoint: { x: 200, y: 150 } }
    );
    expect(orthoVia.handlePos).toEqual({ x: 200, y: 150 });
    let passesThroughVia = false;
    for (let i = 2; i < orthoVia.points.length; i += 2) {
      const x1 = orthoVia.points[i - 2]!;
      const y1 = orthoVia.points[i - 1]!;
      const x2 = orthoVia.points[i]!;
      const y2 = orthoVia.points[i + 1]!;
      const isOrtho = Math.abs(x2 - x1) < 0.5 || Math.abs(y2 - y1) < 0.5;
      expect(isOrtho).toBe(true);
      const onVert = Math.abs(x1 - 200) < 0.5 && Math.min(y1, y2) - 0.5 <= 150 && 150 <= Math.max(y1, y2) + 0.5;
      const onHoriz = Math.abs(y1 - 150) < 0.5 && Math.min(x1, x2) - 0.5 <= 200 && 200 <= Math.max(x1, x2) + 0.5;
      if (onVert || onHoriz) passesThroughVia = true;
    }
    expect(passesThroughVia).toBe(true);

    // 2. Parallel edge symmetry, bundling over maxParallelEdges, and self-loop cubic control points
    const pPositions: Record<string, [number, number]> = { a: [0, 0], b: [300, 0] };
    const pEdges = [
      { id: 'e1', type: 'link', source: 'a', target: 'b', directed: true, attrs: {} },
      { id: 'e2', type: 'link', source: 'b', target: 'a', directed: true, attrs: {} },
      { id: 'e3', type: 'link', source: 'a', target: 'b', directed: true, attrs: {} },
      { id: 'e4', type: 'link', source: 'a', target: 'b', directed: true, attrs: {} },
      { id: 'self', type: 'link', source: 'a', target: 'a', directed: true, attrs: {} },
    ];
    const routed = routeParallelEdges(pEdges, pPositions, {}, { parallelGap: 20, maxParallelEdges: 3 });
    const r1 = routed.find((r) => r.edgeId === 'e1')!;
    const r2 = routed.find((r) => r.edgeId === 'e2')!;
    const r3 = routed.find((r) => r.edgeId === 'e3')!;
    const r4 = routed.find((r) => r.edgeId === 'e4')!;
    const rSelf = routed.find((r) => r.edgeId === 'self')!;
    // e1 (slot 0) and e3 (slot 2) are symmetric across y=0; e3 & e4 bundle into the last slot
    expect(r1.apexPoint.y).toBeCloseTo(-20, 4);
    expect(r2.apexPoint.y).toBeCloseTo(0, 4);
    expect(r3.bundled).toBe(true);
    expect(r4.bundled).toBe(true);
    expect(r3.apexPoint.y).toBeCloseTo(20, 4);
    expect(rSelf.selfLoop).toBeDefined();

    // 3. SceneFrameIR emits distinct SVG paths for straight, curve, orthogonal, manual-bends, and self-loop
    const engine = createBaseEngine();
    addNode(engine, 'n1', [0, 0]);
    addNode(engine, 'n2', [300, 0]);
    addEdge(engine, 'e-straight', 'n1', 'n2');
    addEdge(engine, 'e-curve', 'n1', 'n2');
    addEdge(engine, 'e-ortho', 'n1', 'n2');
    addEdge(engine, 'e-bends', 'n1', 'n2');
    addEdge(engine, 'e-self', 'n1', 'n1');
    engine.execute('edge.setRoute', { edgeId: 'e-straight', route: { mode: 'straight' } });
    engine.execute('edge.setRoute', { edgeId: 'e-ortho', route: { mode: 'orthogonal', orthoOffset: 24 } });
    engine.execute('edge.setRoute', {
      edgeId: 'e-bends',
      route: { mode: 'manual-bends', bends: [{ t: 0.5, n: 60, smooth: false }] },
    });

    const ir = buildSceneFrameIR(engine.getDocument(), engine.theme.getCurrent());
    expect(ir.edges.find((e) => e.id === 'e-straight')?.svgPath).toBe('M 0.0 0.0 L 300.0 0.0');
    expect(ir.edges.find((e) => e.id === 'e-curve')?.svgPath).toContain(' Q ');
    expect(ir.edges.find((e) => e.id === 'e-ortho')?.svgPath).toMatch(/^M .* L /);
    expect(ir.edges.find((e) => e.id === 'e-bends')?.svgPath).toBe('M 0.0 0.0 L 150.0 60.0 L 300.0 0.0');
    expect(ir.edges.find((e) => e.id === 'e-self')?.svgPath).toContain(' C ');
  });

  it('[FEAT-13] emits edge arrows and multi-label (sourceLabel/targetLabel/secondaryLabel) in SceneFrameIR', () => {
    const engine = createBaseEngine();
    engine.plugins.registerEdgeTemplate({
      type: 'traced-link',
      line: { width: { bind: 'attrs.width', fallback: 2 }, color: { template: '#38bdf8' } },
      arrow: { source: 'vee', target: 'triangle', size: 8 },
    });
    addNode(engine, 'n1', [0, 0]);
    addNode(engine, 'n2', [400, 0]);
    addEdge(engine, 'e1', 'n1', 'n2', {
      type: 'traced-link',
      label: 'primary',
      directed: true,
      attrs: {
        sourceLabel: 'eth0',
        targetLabel: 'eth1',
        secondaryLabel: '10Gbps',
      },
    });

    const ir = buildSceneFrameIR(engine.getDocument(), engine.theme.getCurrent(), {
      edgeTemplates: (type) => engine.plugins.getEdgeTemplate(type),
    });
    const edge = ir.edges.find((e) => e.id === 'e1')!;
    expect(edge.visual.arrowSource).toBe('vee');
    expect(edge.visual.arrowTarget).toBe('triangle');
    expect(edge.visual.arrowSize).toBe(8);
    expect(edge.visual.labelText).toBe('primary');

    const extraTexts = edge.extraLabels?.map((l) => l.text) ?? [];
    expect(extraTexts).toContain('eth0');
    expect(extraTexts).toContain('eth1');
    expect(extraTexts).toContain('10Gbps');
  });

  it('[FEAT-14] runs full nested group lifecycle including cycle rejection, bindByBounds, and collapsed edge aggregation', () => {
    const engine = createBaseEngine();
    addNode(engine, 'n1', [50, 50]);
    addNode(engine, 'n2', [100, 50]);
    addNode(engine, 'n3', [500, 50]);
    addNode(engine, 'n4', [80, 60]);
    addEdge(engine, 'e-13', 'n1', 'n3', { type: 'fiber' });
    addEdge(engine, 'e-23', 'n2', 'n3', { type: 'fiber' });

    const outer = engine.execute('group.create', { label: 'Outer', members: ['n1'] });
    const inner = engine.execute('group.create', { label: 'Inner', parentId: outer, members: ['n2'] });
    expect(engine.state.getNode('n1')?.groupId).toBe(outer);
    expect(engine.state.getNode('n2')?.groupId).toBe(inner);

    // Cycle rejection via addMembers and reparent
    expect(() => engine.execute('group.addMembers', { groupId: inner, members: [outer] })).toThrow(/E_SEMANTIC/);
    expect(() => engine.execute('group.reparent', { groupId: outer, parentId: inner })).toThrow(/E_SEMANTIC/);

    // bindByBounds sync binds n4 (inside) and unbinds nothing; then moving n4 outside unbinds it
    const syncIn = engine.execute('group.bindByBounds', {
      groupId: outer,
      bounds: { x: 0, y: 0, width: 200, height: 150 },
      mode: 'sync',
    });
    expect(syncIn.added).toContain('n4');
    expect(engine.state.getNode('n4')?.groupId).toBe(outer);

    const unbindRes = engine.execute('group.bindByBounds', {
      groupId: outer,
      bounds: { x: 0, y: 0, width: 70, height: 150 },
      mode: 'unbind',
    });
    expect(unbindRes.removed).toContain('n4');
    expect(engine.state.getNode('n4')?.groupId).toBeNull();

    // Collapsed outer group aggregates both fiber edges into a single aggregated edge toward n3
    engine.execute('group.toggle', { groupId: outer, state: 'collapsed' });
    expect(engine.groups.getPhase(outer)).toEqual({ phase: 'collapsed', control: 'manual-collapsed' });
    const proj = engine.getVisibleProjection();
    expect(proj.visibleNodes.has('n1')).toBe(false);
    expect(proj.visibleNodes.has('n2')).toBe(false);
    expect(proj.visibleEdges).toHaveLength(1);
    expect(proj.visibleEdges[0]?.source).toBe(outer);
    expect(proj.visibleEdges[0]?.target).toBe('n3');
    expect(proj.visibleEdges[0]?.aggregatedCount).toBe(2);

    // removeMembers lifts n1 out to root; dissolve(keepChildren: true) promotes inner and n2
    engine.execute('group.removeMembers', { groupId: outer, members: ['n1'] });
    expect(engine.state.getNode('n1')?.groupId).toBeNull();
    engine.execute('group.dissolve', { groupId: outer, keepChildren: true });
    expect(engine.state.getGroup(outer)).toBeUndefined();
    expect(engine.state.getGroup(inner)?.parentId).toBeNull();
    expect(engine.state.getNode('n2')?.groupId).toBe(inner);
  });

  it('[FEAT-15] lays out group titles on all 4 sides with vertical-lr wrapping and semantic status icons', () => {
    const frame = { x: 0, y: 0, width: 120, height: 90 };
    const top = computeGroupTitleLayout(frame, 'Long Group Header Title', { titlePosition: 'top', titleWrap: true });
    const bottom = computeGroupTitleLayout(frame, 'Footer', { titlePosition: 'bottom' });
    const left = computeGroupTitleLayout(frame, '左侧竖排分组标题文字', { titlePosition: 'left', titleWrap: true });
    const right = computeGroupTitleLayout(frame, '右侧竖排分组标题文字', { titlePosition: 'right', titleWrap: true });

    expect(top.style.writingMode).toBe('horizontal-tb');
    expect(top.headerRect.y).toBe(0);
    expect(top.lines.length).toBeGreaterThan(1);

    expect(bottom.headerRect.y).toBeGreaterThan(frame.y + frame.height * 0.5);

    expect(left.style.writingMode).toBe('vertical-lr');
    expect(left.headerRect.x).toBe(0);
    expect(left.lines.length).toBeGreaterThan(1);

    expect(right.style.writingMode).toBe('vertical-lr');
    expect(right.headerRect.x + right.headerRect.width).toBeCloseTo(frame.x + frame.width, 4);

    // Group semantic status icons synthesize deterministically
    const statusBadges = synthesizeSemanticBadges({
      statusIcons: ['critical', 'shield'],
      statusColors: { critical: '#dc2626' },
      markCount: 3,
    });
    expect(statusBadges.find((b) => b.id === '__semantic_statusIcon_0__')?.fill).toBe('#dc2626');
    expect(statusBadges.find((b) => b.id === '__semantic_statusIcon_1__')?.text).toBe('🛡');
    expect(statusBadges.find((b) => b.id === '__semantic_markCount__')?.text).toBe('3');
  });

  it('[FEAT-16] projects business zones and resolves VPSC overlaps with locked invariance, dual-locked X→Y escape, and coincident convergence', () => {
    const engine = createBaseEngine();
    const dim: ZoneDimensionDefinition = {
      id: 'tier',
      label: 'Tier',
      resolver: { resolver: 'attr-value', params: { path: 'attrs.tier' } },
      arrangement: { kind: 'row' },
      innerLayout: { algorithm: 'grid' },
      multiValue: 'first',
      unmatched: 'other-zone',
      emptyPolicy: 'remove',
      padding: 24,
      gap: 32,
      growAnchor: 'top-left',
      compactOnShrink: false,
    };
    addNode(engine, 'a', [0, 0], { attrs: { tier: 'dmz' } });
    addNode(engine, 'b', [200, 0], { attrs: { tier: 'core' } });
    addNode(engine, 'c', [400, 0], { attrs: {} });
    engine.transaction('add-dim', (apply) => {
      apply({ op: 'dimension.upsert', value: dim });
    });
    engine.execute('zone.switchDimension', { dimensionId: 'tier' });
    const proj = engine.zones.getProjection();
    expect(proj.zones.get('dmz')?.nodeIds.has('a')).toBe(true);
    expect(proj.zones.get('core')?.nodeIds.has('b')).toBe(true);
    expect(proj.zones.get('__other__')?.nodeIds.has('c')).toBe(true);

    const makeZone = (key: string, x: number, y: number, w: number, h: number, locked: boolean): ZoneInstance => ({
      id: `tier:${key}`,
      key,
      dimensionId: 'tier',
      label: key,
      nodeIds: new Set([key]),
      frame: { x, y, width: w, height: h },
      contentBounds: { x, y, width: w, height: h },
      locked,
      isOther: false,
    });

    // Dual-locked X sandwich forces movable zone to escape along Y axis while locked zones stay fixed
    const left = makeZone('left', 0, 0, 100, 100, true);
    const right = makeZone('right', 110, 0, 100, 100, true);
    const middle = makeZone('mid', 55, 0, 100, 100, false);
    const resEscape = resolveZoneOverlapsVpsc([left, right, middle], 10);
    expect(left.frame).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    expect(right.frame).toEqual({ x: 110, y: 0, width: 100, height: 100 });
    expect(Math.abs(middle.frame.y)).toBeGreaterThan(0);
    expect(rectOverlaps(middle.frame, left.frame)).toBe(false);
    expect(rectOverlaps(middle.frame, right.frame)).toBe(false);
    expect(resEscape.offsets.get('left')).toBeUndefined();

    // Coincident movable zones converge cleanly with zero pairwise overlap
    const z1 = makeZone('z1', 50, 50, 80, 60, false);
    const z2 = makeZone('z2', 50, 50, 80, 60, false);
    const z3 = makeZone('z3', 50, 50, 80, 60, false);
    resolveZoneOverlapsVpsc([z1, z2, z3], 12);
    expect(rectOverlaps(z1.frame, z2.frame)).toBe(false);
    expect(rectOverlaps(z1.frame, z3.frame)).toBe(false);
    expect(rectOverlaps(z2.frame, z3.frame)).toBe(false);
  });

  it('[FEAT-17] runs all 7 layout algorithms deterministically with finite non-coincident positions', () => {
    const engine = createBaseEngine();
    for (let i = 0; i < 6; i++) addNode(engine, `n${i}`, [0, 0]);
    addEdge(engine, 'e1', 'n0', 'n1');
    addEdge(engine, 'e2', 'n0', 'n2');
    addEdge(engine, 'e3', 'n1', 'n3');
    addEdge(engine, 'e4', 'n2', 'n4');
    addEdge(engine, 'e5', 'n3', 'n5');

    const algorithms = ['dagre', 'elk-layered', 'grid', 'force', 'circular', 'concentric', 'radial'] as const;
    const doc = engine.getDocument();
    for (const algorithm of algorithms) {
      const first = runDocumentLayout(doc, { algorithm });
      const second = runDocumentLayout(doc, { algorithm });
      expect(second).toEqual(first);
      expect(Object.keys(first)).toHaveLength(6);
      for (const pos of Object.values(first)) {
        expect(Number.isFinite(pos[0])).toBe(true);
        expect(Number.isFinite(pos[1])).toBe(true);
      }
      const uniqueCoords = new Set(Object.values(first).map(([x, y]) => `${Math.round(x)},${Math.round(y)}`));
      expect(uniqueCoords.size).toBeGreaterThanOrEqual(5);
    }
  });

  it('[FEAT-18] keeps anchor nodes fixed in subgraph and incremental layout with undo', () => {
    const engine = createBaseEngine();
    addNode(engine, 'anchor', [900, 900]);
    addNode(engine, 's1', [100, 100]);
    addNode(engine, 's2', [100, 100]);
    addNode(engine, 's3', [120, 100]);
    addEdge(engine, 'e12', 's1', 's2');
    addEdge(engine, 'e23', 's2', 's3');

    const subPositions = runSubgraphLayout(engine.getDocument(), ['s1', 's2', 's3'], { algorithm: 'grid' });
    expect(subPositions['anchor']).toBeUndefined();
    expect(Object.keys(subPositions).sort()).toEqual(['s1', 's2', 's3']);

    engine.execute('node.setPosition', {
      positions: Object.entries(subPositions).map(([id, value]) => ({ id, value })),
    });
    expect(engine.state.getView(VIEW_KEY_NONE)?.positions['anchor']).toEqual([900, 900]);

    engine.history.undo();
    expect(engine.state.getView(VIEW_KEY_NONE)?.positions['s1']).toEqual([100, 100]);
    expect(engine.state.getView(VIEW_KEY_NONE)?.positions['s2']).toEqual([100, 100]);

    // Incremental layout resolves only target overlap without touching unrelated anchor
    const incPositions = runDocumentIncrementalLayout(engine.getDocument(), {
      targetIds: ['s2'],
      treatTargetsAsNew: true,
    });
    expect(incPositions['anchor']).toBeUndefined();
    expect(incPositions['s1']).toBeUndefined();
    expect(incPositions['s2']).toBeDefined();
    expect(incPositions['s2']).not.toEqual([100, 100]);
  });

  it('[FEAT-19] applies style classes, override merge/replace, encoding rules, dark/light hot-switch, and rolls back vetoed theme tx', () => {
    const engine = createBaseEngine();
    addNode(engine, 'n1', [0, 0], { attrs: { cpu: 92 } });
    engine.transaction('seed-styles', (apply) => {
      apply({
        op: 'style.class.upsert',
        value: {
          id: 'critical',
          name: 'Critical',
          appliesTo: ['node'],
          props: { stroke: { literal: '#ef4444' }, strokeWidth: { literal: 3 } },
        },
      });
      apply({
        op: 'encoding.upsert',
        value: {
          id: 'cpu-fill',
          appliesTo: 'node',
          priority: 10,
          channels: {
            fill: {
              kind: 'threshold',
              path: 'attrs.cpu',
              thresholds: [50, 80],
              values: [{ literal: '#10b981' }, { literal: '#f59e0b' }, { literal: '#dc2626' }],
            },
          },
        },
      });
    });
    engine.execute('style.assignClass', { ids: ['n1'], classId: 'critical', mode: 'replace' });

    const resolvedFromClassAndEnc = () => {
      const doc = engine.getDocument();
      const node = doc.graph.nodes.find((n) => n.id === 'n1')!;
      return resolveElementStyle({
        elementId: node.id,
        kind: 'node',
        templateDefaults: {},
        styleSheet: doc.styles,
        attrs: node.attrs as Record<string, unknown>,
        ancestorGroupClasses: [],
        stateBits: 0,
        theme: engine.theme.getCurrent(),
        overridePolicy: doc.theme.overridePolicy,
      });
    };

    const s1 = resolvedFromClassAndEnc();
    expect(s1.props.stroke).toBe('#ef4444');
    expect(s1.props.strokeWidth).toBe(3);
    expect(s1.props.fill).toBe('#dc2626');

    // Override merge keeps strokeWidth while replacing stroke; replace drops strokeWidth
    engine.execute('style.setOverride', {
      ids: ['n1'],
      props: { stroke: { literal: '#0ea5e9' }, strokeWidth: { literal: 4 } },
      merge: false,
    });
    engine.execute('style.setOverride', {
      ids: ['n1'],
      props: { stroke: { literal: '#22d3ee' } },
      merge: true,
    });
    expect(resolvedFromClassAndEnc().props.stroke).toBe('#22d3ee');
    expect(resolvedFromClassAndEnc().props.strokeWidth).toBe(4);

    engine.execute('style.setOverride', {
      ids: ['n1'],
      props: { stroke: { literal: '#a855f7' } },
      merge: false,
    });
    expect(resolvedFromClassAndEnc().props.stroke).toBe('#a855f7');
    expect(resolvedFromClassAndEnc().props.strokeWidth).toBe(3);

    // Dark-theme auto-contrast brightens low-contrast literal colors instead of leaving them illegible
    engine.execute('style.setOverride', {
      ids: ['n1'],
      props: { stroke: { literal: '#222222' } },
      merge: false,
    });
    expect(resolvedFromClassAndEnc().props.stroke).not.toBe('#222222');

    // Hot-switch dark <-> light
    engine.execute('theme.set', { themeId: 'dark' });
    expect(engine.theme.getCurrent().id).toBe('dark');
    engine.execute('theme.set', { themeId: 'light' });
    expect(engine.theme.getCurrent().id).toBe('light');

    // Vetoed theme tx rolls back both document themeId and active resolved theme
    const vetoDispose = engine.plugins.registerLocalTxHook('veto-theme', (ctx) => {
      if (ctx.label === 'theme.set') ctx.veto('theme locked');
    });
    expect(() => engine.execute('theme.set', { themeId: 'dark' })).toThrow(CommandVetoError);
    expect(engine.getDocument().theme.themeId).toBe('light');
    expect(engine.theme.getCurrent().id).toBe('light');
    vetoDispose.dispose();
  });

  it('[FEAT-20] broadcasts high-frequency LiveMetricsChannel updates while bypassing undo history', () => {
    const engine = createBaseEngine();
    addNode(engine, 'n1', [0, 0], { attrs: { cpu: 10 } });
    const revBefore = engine.state.revision;
    const undoSeqBefore = engine.history.topUndoSeq;

    const events: Array<{ version: number; nodeIds: readonly string[] }> = [];
    const unsubscribe = engine.liveMetrics.subscribe((ev) => {
      events.push({ version: ev.version, nodeIds: ev.nodeIds });
    });

    const v1 = engine.liveMetrics.setNode('n1', { cpu: 88, mem: 64 });
    const v2 = engine.liveMetrics.patch({ nodes: { n1: { cpu: 91 } } });
    unsubscribe();
    engine.liveMetrics.setNode('n1', { cpu: 99 });

    expect(v2).toBe(v1 + 1);
    expect(events).toHaveLength(2);
    expect(events[0]?.nodeIds).toEqual(['n1']);
    expect(engine.liveMetrics.resolveNodeAttrs(engine.state.getNode('n1')!)).toEqual({ cpu: 99, mem: 64 });
    expect(engine.state.getNode('n1')?.attrs).toEqual({ cpu: 10 });
    expect(engine.state.revision).toBe(revBefore);
    expect(engine.history.topUndoSeq).toBe(undoSeqBefore);
  });

  it('[FEAT-21] orders plugins by enforce + Kahn dependencies, rejects duplicate commands, vetoes local tx, and cleans up LIFO', () => {
    const order: string[] = [];
    const pack: DomainPackDefinition = {
      name: 'microkernel-test-pack',
      version: '1.0.0',
      plugins: [
        {
          name: 'p-post',
          version: '1.0.0',
          enforce: 'post',
          setup(ctx) {
            order.push('setup:post');
            ctx.onDispose(() => order.push('dispose:post'));
          },
        },
        {
          name: 'p-consumer',
          version: '1.0.0',
          enforce: 'pre',
          dependsOn: ['p-provider'],
          setup(ctx) {
            order.push('setup:consumer');
            ctx.onDispose(() => order.push('dispose:consumer'));
          },
        },
        {
          name: 'p-provider',
          version: '1.0.0',
          enforce: 'normal',
          setup(ctx) {
            order.push('setup:provider');
            ctx.commands.register({ id: 'mk.ping', handler: () => 'pong' });
            ctx.txHooks.registerLocal('no-delete-locked', (txCtx) => {
              if (txCtx.appliedOps.some((op) => op.op === 'node.remove' && op.id === 'protected')) {
                txCtx.veto('protected node');
              }
            });
            ctx.onDispose(() => order.push('dispose:provider'));
          },
        },
      ],
    };

    const engine = createTopoEngine({ domainPacks: [pack] });
    expect(order).toEqual(['setup:provider', 'setup:consumer', 'setup:post']);
    expect(engine.plugins.executeCommand('mk.ping')).toBe('pong');

    // Duplicate command ID rejected
    expect(() => engine.plugins.registerCommand({ id: 'mk.ping', handler: () => 'dup' })).toThrow(/E_PLUGIN_COMMAND/);

    // Local tx hook vetoes delete of protected node and rolls back cleanly
    addNode(engine, 'protected', [0, 0]);
    expect(() =>
      engine.execute('graph.applyPatch', {
        removeNodes: ['protected'],
        attrsMerge: 'replace',
        cascade: 'remove-edges',
      })
    ).toThrow(CommandVetoError);
    expect(engine.state.getNode('protected')).toBeDefined();

    // LIFO unload cleanup on dispose
    engine.dispose();
    expect(order.slice(3)).toEqual(['dispose:post', 'dispose:consumer', 'dispose:provider']);
  });

  it('[FEAT-22] tracks undo/redo history and ignores Infinity and negative TelemetryCollector samples', () => {
    const engine = createBaseEngine();
    addNode(engine, 'n1', [10, 20]);
    engine.execute('node.move', { ids: ['n1'], delta: { x: 40, y: 60 } });
    expect(engine.state.getView(VIEW_KEY_NONE)?.positions['n1']).toEqual([50, 80]);
    expect(engine.history.canUndo).toBe(true);
    expect(engine.history.canRedo).toBe(false);

    engine.history.undo();
    expect(engine.state.getView(VIEW_KEY_NONE)?.positions['n1']).toEqual([10, 20]);
    expect(engine.history.canRedo).toBe(true);

    engine.history.redo();
    expect(engine.state.getView(VIEW_KEY_NONE)?.positions['n1']).toEqual([50, 80]);

    const warnings: string[] = [];
    const collector = new TelemetryCollector({
      frameWarnMs: 20,
      onWarning: (w) => warnings.push(w.kind),
    });
    collector.record('frameMs', 10);
    collector.record('frameMs', 25);
    collector.record('frameMs', Number.POSITIVE_INFINITY);
    collector.record('frameMs', Number.NEGATIVE_INFINITY);
    collector.record('frameMs', Number.NaN);
    collector.record('frameMs', -5);

    const summary = collector.snapshot().metrics.frameMs;
    expect(summary.count).toBe(2);
    expect(summary.max).toBe(25);
    expect(summary.mean).toBe(17.5);
    expect(warnings).toEqual(['frame-budget']);
  });

  it('[FEAT-23] solves snaplines for align-x, align-y, spacing-x, spacing-y, grid fallback, and highest-priority clampBounds', () => {
    // align-x & align-y
    const alignRes = solveSnap({ x: 103, y: 52, width: 80, height: 40 }, [{ x: 100, y: 50, width: 80, height: 40 }], {
      tolerance: 6,
    });
    expect(alignRes.rect.x).toBe(100);
    expect(alignRes.rect.y).toBe(50);
    expect(alignRes.guides.map((g) => g.kind)).toEqual(['align-x', 'align-y']);

    // spacing-x: A(0..50) --gap 20--> B(70..120) --gap 20--> moving ideal x=140
    const spX = solveSnap(
      { x: 143, y: 200, width: 50, height: 40 },
      [
        { x: 0, y: 0, width: 50, height: 40 },
        { x: 70, y: 0, width: 50, height: 40 },
      ],
      { tolerance: 6 }
    );
    expect(spX.rect.x).toBe(140);
    expect(spX.guides.some((g) => g.kind === 'spacing-x')).toBe(true);

    // spacing-y: A(0..40) --gap 30--> B(70..110) --gap 30--> moving ideal y=140
    const spY = solveSnap(
      { x: 300, y: 144, width: 50, height: 40 },
      [
        { x: 0, y: 0, width: 50, height: 40 },
        { x: 0, y: 70, width: 50, height: 40 },
      ],
      { tolerance: 6 }
    );
    expect(spY.rect.y).toBe(140);
    expect(spY.guides.some((g) => g.kind === 'spacing-y')).toBe(true);

    // grid fallback when no alignment/spacing guide hits
    const gridRes = solveSnap({ x: 23, y: 47, width: 40, height: 20 }, [], {
      tolerance: 5,
      snapToGrid: true,
      gridSize: 10,
    });
    expect(gridRes.rect.x).toBe(20);
    expect(gridRes.rect.y).toBe(50);
    expect(gridRes.guides).toHaveLength(0);

    // clampBounds overrides alignment snap (highest priority)
    const clamped = solveSnap({ x: 102, y: 102, width: 40, height: 40 }, [{ x: 100, y: 100, width: 40, height: 40 }], {
      tolerance: 6,
      clampBounds: { x: 0, y: 0, width: 120, height: 110 },
    });
    expect(clamped.rect.x).toBe(80);
    expect(clamped.rect.y).toBe(70);
  });

  it('[FEAT-24] catches dangling edge, group parent cycle, and duplicate ID in validateDocumentSemantic and passes clean docs', () => {
    const engine = createBaseEngine();
    addNode(engine, 'n1', [0, 0]);
    addNode(engine, 'n2', [200, 0]);
    addEdge(engine, 'e1', 'n1', 'n2');

    const clean = engine.serialize();
    expect(validateDocumentSemantic(clean).ok).toBe(true);

    const dangling = clonePlain(clean);
    dangling.graph.edges.push({
      id: 'e-bad',
      type: 'link',
      source: 'n1',
      target: 'missing',
      directed: true,
      attrs: {},
    });
    expect(validateDocumentSemantic(dangling).errors.some((e) => e.rule === 'V-03')).toBe(true);

    const cyclic = clonePlain(clean);
    cyclic.groups.push(
      {
        id: 'ga',
        parentId: 'gb',
        type: 'default-group',
        label: 'GA',
        attrs: {},
        expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'session' },
        aggregateEdges: 'none',
        emptyPolicy: 'keep',
      },
      {
        id: 'gb',
        parentId: 'ga',
        type: 'default-group',
        label: 'GB',
        attrs: {},
        expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'session' },
        aggregateEdges: 'none',
        emptyPolicy: 'keep',
      }
    );
    expect(validateDocumentSemantic(cyclic).errors.some((e) => e.rule === 'V-04')).toBe(true);

    const dup = clonePlain(clean);
    dup.graph.edges.push({ id: 'n1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} });
    expect(validateDocumentSemantic(dup).errors.some((e) => e.rule === 'V-01')).toBe(true);
  });
});
