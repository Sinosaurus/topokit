import { describe, expect, it, vi } from 'vitest';
import {
  createTopoEngine,
  resolveTheme,
  VIEW_KEY_NONE,
  type ThemeDefinition,
  type TopoDocument,
} from '@kaiyangjs/core';
import {
  buildOrthogonalSvgPath,
  buildSceneFrameIR,
  GestureArbiter,
  normalizeLodThresholds,
  parseCssColorToRgbaFloat,
  resolveBendWorldPoint,
  resolveScreenSpaceSeparation,
  resolveSemanticLodLevel,
  resolveTemplateBox,
  routeOrthogonalEdge,
  routeParallelEdges,
  solveSnap,
  worldToBendRelative,
  type PointerInput,
} from '../index';

const DARK_THEME_DEF: ThemeDefinition = {
  id: 'dark-test',
  name: 'Dark Test',
  colorScheme: 'dark',
  primitives: {
    canvas: '#0B101B',
    surface: '#172134',
    border: '#38BDF8',
    warn: '#FACC15',
    crit: '#F87171',
    ok: '#34D399',
    text: '#F1F5F9',
    sub: '#94A3B8',
    edge: '#64748B',
    zoneBg: '#141E30',
    zoneBorder: '#334155',
  },
  semantic: {
    'color.canvas.bg': { ref: 'canvas' },
    'color.zone.bg': { ref: 'zoneBg', alpha: 0.65 },
    'color.zone.border': { ref: 'zoneBorder' },
    'color.zone.title': { ref: 'sub' },
    'color.group.bg': { ref: 'border', alpha: 0.08 },
    'color.group.border': { ref: 'border', alpha: 0.6 },
    'color.group.header': { ref: 'text' },
    'color.node.surface': { ref: 'surface' },
    'color.node.border': { ref: 'border' },
    'color.text.primary': { ref: 'text' },
    'color.text.secondary': { ref: 'sub' },
    'color.edge.default': { ref: 'edge' },
    'color.level.normal': { ref: 'ok' },
    'color.level.warning': { ref: 'warn' },
    'color.level.critical': { ref: 'crit' },
  },
};

const THEME = resolveTheme(DARK_THEME_DEF);

function makeEmptyDoc(): TopoDocument {
  return createTopoEngine().serialize();
}

function makeRichDoc(): TopoDocument {
  const doc = makeEmptyDoc();
  doc.zoneDimensions = [
    {
      id: 'region',
      label: 'Region',
      resolver: { resolver: 'attr-value', params: { path: 'attrs.region' } },
      unmatched: 'other-zone',
      multiValue: 'first',
      arrangement: { kind: 'grid', columns: 'auto' },
      innerLayout: { algorithm: 'grid' },
      gap: 40,
      padding: 24,
      growAnchor: 'top-left',
      emptyPolicy: 'remove',
      compactOnShrink: false,
    },
  ];
  doc.activeView = 'zone:region';
  doc.groups = [
    {
      id: 'g-outer',
      type: 'cluster',
      label: 'Outer',
      parentId: null,
      attrs: {},
      expandPolicy: { mode: 'auto', collapsePx: 80, expandPx: 160, manualStickiness: 'session' },
      aggregateEdges: 'none',
      emptyPolicy: 'keep',
    },
    {
      id: 'g-inner',
      type: 'cluster',
      label: 'Inner',
      parentId: 'g-outer',
      attrs: {},
      expandPolicy: { mode: 'auto', collapsePx: 80, expandPx: 160, manualStickiness: 'session' },
      aggregateEdges: 'none',
      emptyPolicy: 'keep',
    },
    {
      id: 'g-collapsed',
      type: 'cluster',
      label: 'Collapsed',
      parentId: null,
      attrs: {},
      expandPolicy: { mode: 'auto', collapsePx: 80, expandPx: 160, manualStickiness: 'session' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
    {
      id: 'g-collapsed-child',
      type: 'cluster',
      label: 'CollapsedChild',
      parentId: 'g-collapsed',
      attrs: {},
      expandPolicy: { mode: 'auto', collapsePx: 80, expandPx: 160, manualStickiness: 'session' },
      aggregateEdges: 'none',
      emptyPolicy: 'keep',
    },
  ];
  doc.graph.nodes = [
    {
      id: 'n1',
      type: 'router',
      label: 'R1',
      groupId: 'g-outer',
      attrs: {
        region: 'east',
        childrenCount: 3,
        markCount: 120,
        statusIcons: ['online', 'warning'],
        badges: [{ id: 'explicit-b', text: 'VIP', anchor: 'top-left', fill: '#6366f1' }],
        underlay: { shape: 'hexagon', padding: 30, fill: '#1e293b' },
      },
    },
    { id: 'n2', type: 'switch', label: 'S1', groupId: 'g-inner', attrs: { region: 'east' } },
    { id: 'n3', type: 'server', label: 'C1', groupId: 'g-collapsed', attrs: { region: 'west' } },
    { id: 'n4', type: 'server', label: 'C2', groupId: 'g-collapsed-child', attrs: { region: 'west' } },
    { id: 'n5', type: 'server', label: 'Free', groupId: null, attrs: { region: 'east' } },
    { id: 'n6', type: 'server', label: 'WestFree', groupId: null, attrs: { region: 'west' } },
  ];
  doc.graph.edges = [
    { id: 'e-par-1', type: 'fiber', source: 'n1', target: 'n2', directed: true, label: 'A', attrs: {} },
    { id: 'e-par-2', type: 'fiber', source: 'n1', target: 'n2', directed: false, label: 'B', attrs: {} },
    { id: 'e-grp-grp', type: 'link', source: 'g-outer', target: 'g-collapsed', directed: false, attrs: {} },
    { id: 'e-grp-node', type: 'link', source: 'g-outer', target: 'n5', directed: true, attrs: {} },
    { id: 'e-ortho', type: 'fiber', source: 'n1', target: 'n5', directed: false, attrs: {} },
    { id: 'e-straight', type: 'fiber', source: 'n2', target: 'n5', directed: false, attrs: {} },
    { id: 'e-bend', type: 'fiber', source: 'n1', target: 'n5', directed: false, attrs: {} },
    { id: 'e-self', type: 'fiber', source: 'n5', target: 'n5', directed: true, attrs: {} },
  ];
  doc.views['zone:region'] = {
    viewKey: 'zone:region',
    positions: {
      n1: [100, 100],
      n2: [360, 100],
      n3: [120, 110], // intentionally overlapping east zone to trigger VPSC separation
      n4: [200, 110],
      n5: [560, 260],
      n6: [120, 110], // visible node overlapping east zone to trigger VPSC separation
    },
    pinned: {},
    edgeRoutes: {
      'e-ortho': { mode: 'orthogonal', cornerRadius: 6 },
      'e-straight': { mode: 'straight' },
      'e-bend': { mode: 'manual-bends', bends: [{ t: 0.5, n: -40, smooth: true }] },
    },
    layoutSpec: doc.views[VIEW_KEY_NONE]!.layoutSpec,
    layoutSeed: 42,
    settings: { ...doc.views[VIEW_KEY_NONE]!.settings },
  };
  return doc;
}

describe('buildSceneFrameIR', () => {
  it('compiles an empty document to default world bounds and empty primitive collections', () => {
    const ir = buildSceneFrameIR(makeEmptyDoc(), THEME);

    expect(ir.bounds).toEqual({ x: 0, y: 0, width: 800, height: 600 });
    expect(ir.canvasBg).toBe('rgba(11,16,27,1.000)');
    expect(ir.zones).toEqual([]);
    expect(ir.groups).toEqual([]);
    expect(ir.edges).toEqual([]);
    expect(ir.nodes).toEqual([]);
    expect(ir.lodLevel).toBe(3);
  });

  it('compiles zones with VPSC separation, nested expanded groups, and collapsed group representative card', () => {
    const doc = makeRichDoc();
    const collapsed = new Set(['g-collapsed', 'g-collapsed-child']);
    const ir = buildSceneFrameIR(doc, THEME, { collapsedGroups: collapsed });

    expect(ir.zones).toHaveLength(2);
    const east = ir.zones.find((z) => z.key.includes('east'))!;
    const west = ir.zones.find((z) => z.key.includes('west'))!;
    // VPSC guarantees east and west frames do not overlap
    const horizSeparated =
      east.frame.x + east.frame.width <= west.frame.x + 0.5 || west.frame.x + west.frame.width <= east.frame.x + 0.5;
    const vertSeparated =
      east.frame.y + east.frame.height <= west.frame.y + 0.5 || west.frame.y + west.frame.height <= east.frame.y + 0.5;
    expect(horizSeparated || vertSeparated).toBe(true);

    expect(ir.groups.map((g) => g.groupId).sort()).toEqual(['g-inner', 'g-outer']);
    const collapsedCards = ir.nodes.filter((n) => n.isCollapsedGroup);
    expect(collapsedCards).toHaveLength(1);
    expect(collapsedCards[0]?.id).toBe('g-collapsed');
    expect(collapsedCards[0]?.memberCount).toBe(2);
    expect(ir.nodes.find((n) => n.id === 'n3')).toBeUndefined();
    expect(ir.nodes.find((n) => n.id === 'n4')).toBeUndefined();
  });

  it('routes group-endpoint edges, parallel edges, orthogonal, manual-bends, straight, and self-loop paths', () => {
    const ir = buildSceneFrameIR(makeRichDoc(), THEME, { collapsedGroups: new Set(['g-collapsed']) });
    const byId = new Map(ir.edges.map((e) => [e.id, e]));

    expect(byId.get('e-grp-grp')).toBeDefined();
    expect(byId.get('e-grp-node')).toBeDefined();
    expect(byId.get('e-par-1')?.svgPath).not.toBe(byId.get('e-par-2')?.svgPath);
    expect(byId.get('e-straight')?.svgPath).toMatch(/^M [\d.-]+ [\d.-]+ L [\d.-]+ [\d.-]+$/);
    expect(byId.get('e-ortho')?.svgPath).toContain(' Q ');
    expect(byId.get('e-bend')?.svgPath).toContain(' Q ');
    expect(byId.get('e-self')?.svgPath).toContain(' C ');
  });

  it('switches node lodMode across dot, shape+icon, compact, full, and honors ignoreLod', () => {
    const doc = makeEmptyDoc();
    doc.graph.nodes = [{ id: 'n1', type: 'box', label: 'Node1', groupId: null, attrs: {} }];
    doc.views[VIEW_KEY_NONE]!.positions = { n1: [0, 0] };
    const thresholds = { l0MaxZoom: 0.3, l1MaxZoom: 0.6, l2MaxZoom: 0.9, detailMinZoom: 1.4 };

    expect(buildSceneFrameIR(doc, THEME, { zoom: 0.2, lodThresholds: thresholds }).nodes[0]?.lodMode).toBe('dot');
    expect(buildSceneFrameIR(doc, THEME, { zoom: 0.4, lodThresholds: thresholds }).nodes[0]?.lodMode).toBe(
      'shape+icon'
    );
    expect(buildSceneFrameIR(doc, THEME, { zoom: 0.7, lodThresholds: thresholds }).nodes[0]?.lodMode).toBe('compact');
    expect(buildSceneFrameIR(doc, THEME, { zoom: 1.2, lodThresholds: thresholds }).nodes[0]?.lodMode).toBe('full');

    const forced = buildSceneFrameIR(doc, THEME, { zoom: 0.1, lodThresholds: thresholds, ignoreLod: true });
    expect(forced.lodLevel).toBe(3);
    expect(forced.nodes[0]?.lodMode).toBe('full');
  });

  it('emits semantic and explicit badges, expands bounds for underlays, and applies highlight/dim opacity', () => {
    const doc = makeRichDoc();
    const ir = buildSceneFrameIR(doc, THEME, {
      highlightedIds: new Set(['n1']),
      dimmedIds: new Set(['n1', 'n2', 'e-par-1']),
    });
    const n1 = ir.nodes.find((n) => n.id === 'n1')!;
    const n2 = ir.nodes.find((n) => n.id === 'n2')!;
    const e1 = ir.edges.find((e) => e.id === 'e-par-1')!;

    const badgeIds = n1.primitives.filter((p) => p.kind === 'badge').map((p) => p.id);
    expect(badgeIds).toContain('explicit-b');
    expect(badgeIds).toContain('__semantic_childrenCount__');
    expect(badgeIds).toContain('__semantic_markCount__');
    expect(badgeIds).toContain('__semantic_statusIcon_0__');
    expect(n1.badgeHitBoxes.length).toBeGreaterThanOrEqual(4);

    // Underlay expands bounds beyond node card itself
    expect(n1.underlay).not.toBeNull();
    expect(ir.bounds.x).toBeLessThanOrEqual(n1.underlay!.outerRect.x);
    expect(ir.bounds.y).toBeLessThanOrEqual(n1.underlay!.outerRect.y);

    // Highlight overrides dim for n1
    expect(n1.highlighted).toBe(true);
    expect(n1.dimmed).toBe(false);
    expect(n1.opacity).toBe(1);
    expect(n2.dimmed).toBe(true);
    expect(n2.opacity).toBe(0.22);
    expect(e1.dimmed).toBe(true);
    expect(e1.opacity).toBe(0.2);
  });

  it('produces identical SceneFrameIR deterministically across repeated builds', () => {
    const doc = makeRichDoc();
    const a = buildSceneFrameIR(doc, THEME, { collapsedGroups: new Set(['g-collapsed']) });
    const b = buildSceneFrameIR(doc, THEME, { collapsedGroups: new Set(['g-collapsed']) });
    expect(a).toEqual(b);
  });
});

describe('GestureArbiter', () => {
  const ptr = (x: number, y: number, extra?: Partial<PointerInput>): PointerInput => ({
    screen: { x, y },
    world: { x, y },
    button: 'primary',
    pointerType: 'mouse',
    modifiers: { shift: false, ctrl: false, alt: false, meta: false },
    hit: { kind: 'node', id: 'n1', world: { x, y } },
    ...extra,
  });

  it('claims immediately on highest-priority behavior, cancels earlier maybe, and enforces readonly', () => {
    const arbiter = new GestureArbiter();
    const maybeCancel = vi.fn();
    const claimMove = vi.fn();
    const claimUp = vi.fn();

    arbiter.register({
      name: 'low-maybe',
      priority: 1,
      trigger: { targets: ['node'] },
      onPointerDown: () => 'maybe',
      onCancel: maybeCancel,
    });
    arbiter.register({
      name: 'mid-claim',
      priority: 5,
      trigger: { buttons: ['primary'], targets: ['node'] },
      onPointerDown: () => 'claim',
      onPointerMove: claimMove,
      onPointerUp: claimUp,
    });
    arbiter.register({
      name: 'high-ro-only',
      priority: 10,
      trigger: { allowReadonly: true },
      onPointerDown: () => 'ignore',
    });

    // Readonly blocks non-allowReadonly behaviors
    arbiter.setReadonly(true);
    expect(arbiter.pointerDown(ptr(10, 10))).toBeNull();
    arbiter.setReadonly(false);

    expect(arbiter.pointerDown(ptr(10, 10))).toBe('mid-claim');
    expect(arbiter.activeBehaviorName).toBe('mid-claim');
    expect(arbiter.pointerMove(ptr(20, 20))).toBe('mid-claim');
    expect(claimMove).toHaveBeenCalledTimes(1);
    arbiter.pointerUp(ptr(20, 20));
    expect(claimUp).toHaveBeenCalledTimes(1);
    expect(arbiter.activeBehaviorName).toBeNull();
    expect(maybeCancel).not.toHaveBeenCalled();
  });

  it('enforces mouse 3px and touch 8px thresholds, triggers click below threshold, and cancels losers on lock', () => {
    const arbiter = new GestureArbiter();
    const highClick = vi.fn();
    const highMove = vi.fn();
    const lowCancel = vi.fn();

    const disposeHigh = arbiter.register({
      name: 'high',
      priority: 10,
      trigger: { targets: ['canvas'] },
      onPointerDown: () => 'maybe',
      onPointerMove: highMove,
      onClick: highClick,
    });
    arbiter.register({
      name: 'low',
      priority: 1,
      trigger: { targets: ['canvas'] },
      onPointerDown: () => 'maybe',
      onCancel: lowCancel,
    });

    const canvasHit = { kind: 'canvas' as const, id: null, world: { x: 0, y: 0 } };
    // Below 3px mouse threshold -> click
    arbiter.pointerDown(ptr(0, 0, { hit: canvasHit }));
    expect(arbiter.pointerMove(ptr(2, 1, { hit: canvasHit }))).toBeNull();
    arbiter.pointerUp(ptr(2, 1, { hit: canvasHit }));
    expect(highClick).toHaveBeenCalledTimes(1);
    expect(lowCancel).toHaveBeenCalledTimes(1);

    // Touch requires 8px -> 5px stays unlocked, 8px locks winner
    arbiter.pointerDown(ptr(0, 0, { hit: canvasHit, pointerType: 'touch' }));
    expect(arbiter.pointerMove(ptr(5, 0, { hit: canvasHit, pointerType: 'touch' }))).toBeNull();
    expect(arbiter.pointerMove(ptr(8, 0, { hit: canvasHit, pointerType: 'touch' }))).toBe('high');
    expect(highMove).toHaveBeenCalledTimes(1);

    arbiter.cancel();
    expect(arbiter.activeBehaviorName).toBeNull();

    disposeHigh();
    arbiter.pointerDown(ptr(0, 0, { hit: canvasHit }));
    expect(arbiter.pointerMove(ptr(10, 0, { hit: canvasHit }))).toBe('low');
  });
});

describe('resolveScreenSpaceSeparation', () => {
  it('returns empty map for zero nodes, one node, or non-zoomed fixedScale', () => {
    expect(resolveScreenSpaceSeparation([], { fixedScale: 2 }).size).toBe(0);
    expect(
      resolveScreenSpaceSeparation([{ id: 'a', cx: 0, cy: 0, width: 100, height: 60 }], { fixedScale: 2 }).size
    ).toBe(0);
    expect(
      resolveScreenSpaceSeparation(
        [
          { id: 'a', cx: 0, cy: 0, width: 100, height: 60 },
          { id: 'b', cx: 10, cy: 0, width: 100, height: 60 },
        ],
        { fixedScale: 1 }
      ).size
    ).toBe(0);
  });

  it('separates overlapping fixed nodes symmetrically, preserves non-overlapping nodes, and is deterministic', () => {
    const items = [
      { id: 'a', cx: 0, cy: 0, width: 100, height: 60 },
      { id: 'b', cx: 20, cy: 0, width: 100, height: 60 },
      { id: 'c', cx: 1000, cy: 1000, width: 100, height: 60 },
    ];
    const r1 = resolveScreenSpaceSeparation(items, { fixedScale: 2, gapScreen: 20 });
    const r2 = resolveScreenSpaceSeparation(items, { fixedScale: 2, gapScreen: 20 });

    expect(r1).toEqual(r2);
    expect(r1.has('c')).toBe(false);
    const da = r1.get('a')!;
    const db = r1.get('b')!;
    expect(da.offsetX).toBeCloseTo(-db.offsetX, 4);
    expect(da.offsetX).toBeLessThan(0);
    expect(db.offsetX).toBeGreaterThan(0);
    // Final screen separation >= width + gapScreen = 120
    const finalScreenDist = Math.abs((20 + db.offsetX) / 2 - da.offsetX / 2);
    expect(finalScreenDist).toBeGreaterThanOrEqual(119);
  });
});

describe('routeOrthogonalEdge and buildOrthogonalSvgPath', () => {
  it('routes horizontal Z-path, vertical N-path, and U-turn detour for coincident endpoints', () => {
    const h = routeOrthogonalEdge(
      { x: 0, y: 0 },
      { x: 400, y: 40 },
      { sourceSize: { width: 100, height: 40 }, targetSize: { width: 100, height: 40 } }
    );
    expect(h.trunkAxis).toBe('x');
    expect(h.baseTrunkCoord).toBe(200);
    // sx=50, sy=0, mid=200,0, mid=200,40, tx=350,40
    expect(Array.from(h.points)).toEqual([50, 0, 200, 0, 200, 40, 350, 40]);

    const v = routeOrthogonalEdge(
      { x: 0, y: 0 },
      { x: 20, y: 300 },
      { sourceSize: { width: 100, height: 40 }, targetSize: { width: 100, height: 40 } }
    );
    expect(v.trunkAxis).toBe('y');
    expect(v.baseTrunkCoord).toBe(150);
    expect(Array.from(v.points)).toEqual([0, 20, 0, 150, 20, 150, 20, 280]);

    const same = routeOrthogonalEdge(
      { x: 100, y: 100 },
      { x: 100, y: 100 },
      { sourceSize: { width: 100, height: 40 }, targetSize: { width: 100, height: 40 } }
    );
    // Right sides at 150; detour trunk at 150 + 28 = 178
    expect(same.trunkAxis).toBe('x');
    expect(same.baseTrunkCoord).toBe(178);
    expect(Array.from(same.points)).toEqual([150, 100, 178, 100, 178, 100, 150, 100]);
  });

  it('supports viaPoint, orthoOffset, slotIndex/slotCount, and sharp vs rounded SVG paths', () => {
    const off = routeOrthogonalEdge(
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      {
        slotIndex: 0,
        slotCount: 2,
        slotGap: 20,
        orthoOffset: 15,
        sourceSize: { width: 100, height: 40 },
        targetSize: { width: 100, height: 40 },
      }
    );
    // k = -0.5 -> slotShift = -10 -> baseTrunkCoord = 200 - 10 = 190; with orthoOffset=15 -> midX = 205
    expect(off.baseTrunkCoord).toBe(190);
    expect(off.handlePos.x).toBe(205);

    const via = routeOrthogonalEdge(
      { x: 0, y: 0 },
      { x: 400, y: 200 },
      { viaPoint: { x: 250, y: -60 }, sourceSize: { width: 100, height: 40 }, targetSize: { width: 100, height: 40 } }
    );
    expect(via.handlePos).toEqual({ x: 250, y: -60 });
    for (let i = 0; i + 2 < via.points.length; i += 2) {
      const sameX = Math.abs(via.points[i]! - via.points[i + 2]!) < 0.01;
      const sameY = Math.abs(via.points[i + 1]! - via.points[i + 3]!) < 0.01;
      expect(sameX || sameY).toBe(true);
    }

    const sharp = buildOrthogonalSvgPath(new Float32Array([0, 0, 50, 0, 50, 50]), 0);
    expect(sharp).toBe('M 0.0 0.0 L 50.0 0.0 L 50.0 50.0');
    const rounded = buildOrthogonalSvgPath(new Float32Array([0, 0, 50, 0, 50, 50]), 10);
    expect(rounded).toBe('M 0.0 0.0 L 40.0 0.0 Q 50.0 0.0 50.0 10.0 L 50.0 50.0');
  });
});

describe('routeParallelEdges and bend helpers', () => {
  const pos = { a: [0, 0] as [number, number], b: [200, 0] as [number, number] };

  it('routes single edge flat and distributes odd/even parallel edges symmetrically with 2x control calibration', () => {
    const single = routeParallelEdges(
      [{ id: 'e1', type: 'l', source: 'a', target: 'b', directed: false, attrs: {} }],
      pos,
      {},
      { parallelGap: 20, maxParallelEdges: 8 }
    );
    expect(single[0]?.curvature).toBe(0);
    expect(single[0]?.apexPoint).toEqual({ x: 100, y: 0 });
    expect(single[0]?.labelT).toBe(0.5);

    const three = routeParallelEdges(
      [
        { id: 'e1', type: 'l', source: 'a', target: 'b', directed: false, attrs: {} },
        { id: 'e2', type: 'l', source: 'b', target: 'a', directed: false, attrs: {} },
        { id: 'e3', type: 'l', source: 'a', target: 'b', directed: false, attrs: {} },
      ],
      pos,
      {},
      { parallelGap: 20, maxParallelEdges: 8 }
    );
    // slot offsets: -20, 0, +20; control points: -40, 0, +40
    expect(three.map((r) => r.apexPoint.y)).toEqual([-20, 0, 20]);
    expect(three.map((r) => r.controlPoint.y)).toEqual([-40, 0, 40]);

    const two = routeParallelEdges(
      [
        { id: 'e1', type: 'l', source: 'a', target: 'b', directed: false, attrs: {} },
        { id: 'e2', type: 'l', source: 'a', target: 'b', directed: false, attrs: {} },
      ],
      pos,
      {},
      { parallelGap: 20, maxParallelEdges: 8 }
    );
    expect(two.map((r) => r.apexPoint.y)).toEqual([-10, 10]);
  });

  it('folds overflow edges into a bundle when exceeding maxParallelEdges and emits self-loop cubic parameters', () => {
    const res = routeParallelEdges(
      [
        { id: 'e1', type: 'l', source: 'a', target: 'b', directed: false, attrs: {} },
        { id: 'e2', type: 'l', source: 'a', target: 'b', directed: false, attrs: {} },
        { id: 'e3', type: 'l', source: 'a', target: 'b', directed: false, attrs: {} },
        { id: 'e4', type: 'l', source: 'a', target: 'b', directed: false, attrs: {} },
        { id: 'self', type: 'l', source: 'a', target: 'a', directed: true, attrs: {} },
      ],
      pos,
      {},
      { parallelGap: 16, maxParallelEdges: 3 }
    );
    const bundled = res.filter((r) => r.bundled);
    expect(bundled.map((r) => r.edgeId)).toEqual(['e3', 'e4']);
    expect(bundled[0]?.index).toBe(2);
    expect(bundled[1]?.index).toBe(2);

    const selfLoop = res.find((r) => r.edgeId === 'self')!;
    expect(selfLoop.selfLoop).toBeDefined();
    expect(selfLoop.selfLoop?.radius).toBe(36);
  });

  it('round-trips relative bends and handles absolute and degenerate zero-length bends', () => {
    const rel = worldToBendRelative({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 25, y: 30 });
    expect(rel).toEqual({ t: 0.25, n: 30 });
    expect(resolveBendWorldPoint({ x: 0, y: 0 }, { x: 100, y: 0 }, { ...rel, smooth: false })).toEqual({
      pt: { x: 25, y: 30 },
      degenerated: false,
    });
    expect(
      resolveBendWorldPoint({ x: 0, y: 0 }, { x: 100, y: 0 }, { t: 0, n: 0, smooth: false, absolute: { x: 7, y: 9 } })
    ).toEqual({
      pt: { x: 7, y: 9 },
      degenerated: false,
    });
    expect(resolveBendWorldPoint({ x: 10, y: 20 }, { x: 10, y: 20 }, { t: 0.5, n: 25, smooth: false })).toEqual({
      pt: { x: 10, y: -5 },
      degenerated: true,
    });
  });
});

describe('solveSnap', () => {
  it('snaps align-x, align-y, and triadic spacing-x at exact tolerance boundary', () => {
    const a = { x: 0, y: 0, width: 40, height: 20 };
    const b = { x: 60, y: 50, width: 40, height: 20 }; // gapAB = 20, ideal next x = 120

    // Moving left edge at 125 with tolerance 5 snaps to spacing-x=120; top edge at 54 snaps to align-y=50
    const res = solveSnap({ x: 125, y: 54, width: 40, height: 20 }, [a, b], { tolerance: 5 });
    expect(res.rect).toEqual({ x: 120, y: 50, width: 40, height: 20 });
    expect(res.delta).toEqual({ x: -5, y: -4 });
    expect(res.guides.map((g) => g.kind)).toEqual(['spacing-x', 'align-y']);

    // Beyond tolerance on all 3 snap lines (a: 0/10/20, b: 50/60/70; moving: 120/130/140) does not snap
    const miss = solveSnap({ x: 126, y: 120, width: 40, height: 20 }, [a, b], { tolerance: 5 });
    expect(miss.rect).toEqual({ x: 126, y: 120, width: 40, height: 20 });
    expect(miss.guides).toEqual([]);
  });

  it('snaps triadic spacing-y at exact tolerance boundary and still snaps Y to grid when only X aligns', () => {
    const a = { x: 0, y: 0, width: 40, height: 20 };
    const b = { x: 0, y: 50, width: 40, height: 20 }; // gapAB = 30, ideal next y = 100

    // Moving top edge at 105 with tolerance 5 snaps to spacing-y=100; left edge at 4 snaps to align-x=0
    const res = solveSnap({ x: 4, y: 105, width: 40, height: 20 }, [a, b], { tolerance: 5 });
    expect(res.rect).toEqual({ x: 0, y: 100, width: 40, height: 20 });
    expect(res.delta).toEqual({ x: -4, y: -5 });
    expect(res.guides).toEqual([
      { kind: 'align-x', pos: 0, from: 0, to: 125 },
      { kind: 'spacing-y', pos: 20, from: 70, to: 100 },
    ]);

    // Beyond tolerance on spacing-y falls back to grid snap on Y even though align-x matched
    const gridFallback = solveSnap({ x: 2, y: 113, width: 40, height: 20 }, [a, b], {
      tolerance: 5,
      snapToGrid: true,
      gridSize: 10,
    });
    expect(gridFallback.rect).toEqual({ x: 0, y: 110, width: 40, height: 20 });
    expect(gridFallback.guides.map((g) => g.kind)).toEqual(['align-x']);
  });

  it('handles disabled snap, empty statics with grid fallback, and highest-priority clampBounds', () => {
    const disabled = solveSnap({ x: 13, y: 17, width: 40, height: 20 }, [{ x: 15, y: 15, width: 40, height: 20 }], {
      tolerance: 0,
      snapToGrid: false,
    });
    expect(disabled.rect).toEqual({ x: 13, y: 17, width: 40, height: 20 });
    expect(disabled.guides).toEqual([]);

    const gridAndClamp = solveSnap({ x: 13, y: 117, width: 40, height: 20 }, [], {
      tolerance: 5,
      snapToGrid: true,
      gridSize: 10,
      clampBounds: { x: 0, y: 0, width: 100, height: 100 },
    });
    expect(gridAndClamp.rect).toEqual({ x: 10, y: 80, width: 40, height: 20 });
    expect(gridAndClamp.guides).toEqual([]);
  });
});

describe('template-primitives helpers', () => {
  it('normalizes LOD thresholds, resolves boxes, and parses CSS colors', () => {
    const norm = normalizeLodThresholds({ l0MaxZoom: 0.01, l1MaxZoom: 0.02, l2MaxZoom: 0.03, detailMinZoom: 0.04 });
    expect(norm.l0MaxZoom).toBe(0.08);
    expect(norm.l1MaxZoom).toBeCloseTo(0.13, 6);
    expect(norm.l2MaxZoom).toBeCloseTo(0.18, 6);
    expect(norm.detailMinZoom).toBeCloseTo(0.28, 6);

    expect(resolveSemanticLodLevel(0.27, { l0MaxZoom: 0.28 })).toBe(0);
    expect(resolveSemanticLodLevel(0.28, { l0MaxZoom: 0.28, l1MaxZoom: 0.55 })).toBe(1);
    expect(resolveSemanticLodLevel(0.55, { l0MaxZoom: 0.28, l1MaxZoom: 0.55, l2MaxZoom: 0.9 })).toBe(2);
    expect(resolveSemanticLodLevel(0.9, { l0MaxZoom: 0.28, l1MaxZoom: 0.55, l2MaxZoom: 0.9 })).toBe(3);

    expect(resolveTemplateBox({ x: 10, y: '50% - 8', w: -10, h: '25%' }, 100, 200, 200, 80)).toEqual({
      x: 110,
      y: 232,
      width: 180,
      height: 20,
    });

    expect(parseCssColorToRgbaFloat('transparent')).toEqual([0, 0, 0, 0]);
    expect(parseCssColorToRgbaFloat('#f00')).toEqual([1, 0, 0, 1]);
    expect(parseCssColorToRgbaFloat('#00ff0080')[3]).toBeCloseTo(128 / 255, 6);
    expect(parseCssColorToRgbaFloat('rgba(255, 0, 128, 0.5)')).toEqual([1, 0, 128 / 255, 0.5]);
  });
});
