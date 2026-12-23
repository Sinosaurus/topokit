import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine, TOPO_PROTOCOL_VERSION, type GroupFrameState, type TopoDocument } from '@nova-cbb/topo-core';
import { DEFAULT_LOD_THRESHOLDS, evaluateNodeTemplate, hitTest } from '@nova-cbb/topo-scene';
import { normalizeEdgeOrderLabel, resolveEdgeAnimation } from '@nova-cbb/topo-canvas';
import {
  createEdgeAnimationController,
  removeEdgeAnimationsFromEngine,
  setEdgeAnimationsOnEngine,
} from '@nova-cbb/topo-canvas';
import {
  buildDeleteConfirmPayload,
  createDeleteConfirmController,
  formatDefaultDeleteMessage,
  renderDeleteConfirmModal,
} from '../delete-confirm-modal';
import { buildTintedSvgDataUri, extractSvgMarkup, isSvgIconSource, recolorSvgMarkup } from '@nova-cbb/topo-canvas';
import { resolveCollapsedGroupCenter } from '@nova-cbb/topo-canvas';
import { buildPickSnapshotForDoc } from '@nova-cbb/topo-canvas';
import { commitActiveDragOnPointerUp } from '@nova-cbb/topo-canvas';
import { createInteractionState, type FlowAnimationState } from '../types';

function makeBaseDoc(overrides?: {
  nodes?: TopoDocument['graph']['nodes'];
  edges?: TopoDocument['graph']['edges'];
  groups?: TopoDocument['groups'];
  positions?: Record<string, [number, number]>;
  groupFrames?: Record<string, GroupFrameState>;
}): TopoDocument {
  const now = new Date().toISOString();
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'feature-bug-test',
    meta: { title: 'Feature & Bug Test', createdAt: now, updatedAt: now, domainPacks: [], revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: overrides?.nodes ?? [
        { id: 'n1', type: 'device-card', label: 'Node 1', groupId: null, attrs: {} },
        { id: 'n2', type: 'device-card', label: 'Node 2', groupId: null, attrs: {} },
        { id: 'n3', type: 'device-card', label: 'Node 3', groupId: null, attrs: {} },
      ],
      edges: overrides?.edges ?? [
        {
          id: 'e1',
          source: 'n1',
          target: 'n2',
          type: 'physical-link',
          directed: true,
          attrs: { animation: { enabled: true, order: 1 } },
        },
        { id: 'e2', source: 'n2', target: 'n3', type: 'physical-link', directed: true, attrs: { flowHighlight: true } },
      ],
    },
    groups: overrides?.groups ?? [],
    zoneDimensions: [],
    activeView: 'default',
    views: {
      default: {
        viewKey: 'default',
        positions: overrides?.positions ?? { n1: [100, 100], n2: [300, 100], n3: [500, 100] },
        pinned: {},
        edgeRoutes: {},
        groupFrames: overrides?.groupFrames,
        layoutSpec: {
          root: { algorithm: 'dagre' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 120,
            stability: 0.85,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: 1,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: false,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 6,
        },
      },
    },
    styles: { classes: [], classAssignments: {}, encodings: [], overrides: {} },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

describe('Feature 1: Edge animation order label', () => {
  it('normalizes numeric, string, and object orderLabel configs', () => {
    const n = normalizeEdgeOrderLabel(2);
    expect(n?.text).toBe('2');
    expect(n?.position).toBeCloseTo(0.5, 3);
    expect(n?.shape).toBe('circle');

    const obj = normalizeEdgeOrderLabel({
      text: 'S1',
      position: 'start',
      offset: -14,
      background: '#EF4444',
      color: '#FFFFFF',
      shape: 'pill',
    });
    expect(obj?.text).toBe('S1');
    expect(obj?.position).toBeCloseTo(0.2, 2);
    expect(obj?.offset).toBe(-14);
    expect(obj?.background).toBe('#EF4444');
    expect(obj?.shape).toBe('pill');
  });

  it('resolves orderLabel from edge animation config and flowAnimation steps', () => {
    const fromAttr = resolveEdgeAnimation({
      edgeId: 'e1',
      attrRaw: { enabled: true, order: 3, color: '#10B981' },
      isFlowActive: false,
    });
    expect(fromAttr?.orderLabel?.text).toBe('3');
    expect(fromAttr?.color).toBe('#10B981');

    const flowAnim: FlowAnimationState = {
      active: true,
      currentStep: 1,
      showEdgeOrder: true,
      steps: [
        { edgeIds: ['e1'], nodeIds: ['n1'] },
        { edgeIds: ['e2'], nodeIds: ['n2'], edgeOrderLabels: { e2: '2A' } },
      ],
    };
    const fromFlowAuto = resolveEdgeAnimation({
      edgeId: 'e1',
      isFlowActive: true,
      flowAnim,
    });
    expect(fromFlowAuto?.orderLabel?.text).toBe('1');

    const fromFlowCustom = resolveEdgeAnimation({
      edgeId: 'e2',
      isFlowActive: true,
      flowAnim,
    });
    expect(fromFlowCustom?.orderLabel?.text).toBe('2A');
  });
});

describe('Feature 2: Batch remove edge animations', () => {
  it('removes specified or all animated edges from engine in a single undoable transaction', () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());

    const removedOne = removeEdgeAnimationsFromEngine(engine, ['e1']);
    expect(removedOne).toEqual(['e1']);
    expect(engine.state.getEdge('e1')?.attrs['animation']).toBeUndefined();
    expect(engine.state.getEdge('e2')?.attrs['flowHighlight']).toBe(true);

    // Undo restores e1 animation
    engine.history.undo();
    expect(engine.state.getEdge('e1')?.attrs['animation']).toBeDefined();

    // Remove all animated edges at once
    const removedAll = removeEdgeAnimationsFromEngine(engine);
    expect(removedAll).toEqual(['e1', 'e2']);
    expect(engine.state.getEdge('e1')?.attrs['animation']).toBeUndefined();
    expect(engine.state.getEdge('e2')?.attrs['flowHighlight']).toBeUndefined();

    // Batch set animations back
    const updated = setEdgeAnimationsOnEngine(engine, {
      e1: { effect: 'comet', order: 1 },
      e2: { effect: 'dash', order: 2 },
    });
    expect(updated).toEqual(['e1', 'e2']);
    expect((engine.state.getEdge('e1')?.attrs['animation'] as { order?: number } | undefined)?.order).toBe(1);
  });

  it('batch removes and clears both doc-level and prop-level animations via controller', () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());
    const emitUpdateEdgeAnimations = vi.fn();
    const emitUpdateFlowAnimation = vi.fn();
    const emitAnimationsRemoved = vi.fn();
    let propEdgeAnims: Record<string, { enabled?: boolean; order?: number }> = {
      e2: { enabled: true, order: 2 },
    };
    let propFlowAnim: FlowAnimationState | null = {
      active: true,
      currentStep: 0,
      steps: [{ edgeIds: ['e1', 'e2'], nodeIds: [] }],
    };

    const ctrl = createEdgeAnimationController({
      getEngine: () => engine,
      getPropEdgeAnimations: () => propEdgeAnims,
      getPropFlowAnimation: () => propFlowAnim,
      invalidateFlowCache: vi.fn(),
      invalidateC2dCache: vi.fn(),
      ensureFlowLoop: vi.fn(),
      requestRender: vi.fn(),
      emitUpdateEdgeAnimations,
      emitUpdateFlowAnimation,
      emitAnimationsRemoved,
    });

    expect(ctrl.getAnimatedEdgeIds().sort()).toEqual(['e1', 'e2']);
    const removed = ctrl.removeAnimatedEdges(['e1']);
    expect(removed).toEqual(['e1']);
    expect(emitAnimationsRemoved).toHaveBeenCalledWith({ edgeIds: ['e1'] });
    expect(ctrl.getEffectiveFlowAnimation()?.steps[0]?.edgeIds).toEqual(['e2']);

    const cleared = ctrl.clearAnimatedEdges();
    expect(cleared).toContain('e2');
    expect(ctrl.getEffectiveFlowAnimation()).toBeNull();
    expect(ctrl.getEffectiveEdgeAnimations()).toEqual({});
    expect(ctrl.getAnimatedEdgeIds()).toEqual([]);

    propEdgeAnims = {};
    propFlowAnim = null;
    ctrl.resetEdgeSuppression();
    ctrl.resetFlowSuppression();
  });
});

describe('Feature 3: Delete confirmation modal & callback', () => {
  it('deletes immediately when confirmDelete is false', async () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());
    const emitSelection = vi.fn();
    const ctrl = createDeleteConfirmController({
      getEngine: () => engine,
      getSelection: () => ['e1'],
      getConfirmDelete: () => false,
      getLocale: () => 'zh-CN',
      emitSelection,
    });

    const ok = await ctrl.requestDelete(['e1']);
    expect(ok).toBe(true);
    expect(engine.state.getEdge('e1')).toBeUndefined();
    expect(ctrl.pendingDialog.value).toBeNull();
  });

  it('opens built-in confirmation modal and respects cancel and confirm', async () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());
    const emitSelection = vi.fn();
    const emitDeleteCancel = vi.fn();
    const ctrl = createDeleteConfirmController({
      getEngine: () => engine,
      getSelection: () => ['n1', 'e2'],
      getConfirmDelete: () => true,
      getLocale: () => 'zh-CN',
      emitSelection,
      emitDeleteCancel,
    });

    const payload = buildDeleteConfirmPayload(engine, ['n1', 'e2']);
    expect(payload.nodeIds).toEqual(['n1']);
    expect(payload.edgeIds).toEqual(['e2']);
    expect(formatDefaultDeleteMessage(payload, true)).toContain('1 个节点、1 条连线');

    // Cancel path
    const pCancel = ctrl.requestDelete(['n1']);
    expect(ctrl.pendingDialog.value).not.toBeNull();
    const vnode = renderDeleteConfirmModal({
      dialog: ctrl.pendingDialog.value,
      isLight: false,
      onConfirm: ctrl.confirmPendingDelete,
      onCancel: ctrl.cancelPendingDelete,
    });
    expect(vnode).not.toBeNull();
    ctrl.cancelPendingDelete();
    expect(await pCancel).toBe(false);
    expect(engine.state.getNode('n1')).toBeDefined();
    expect(emitDeleteCancel).toHaveBeenCalledTimes(1);

    // Confirm path
    const pConfirm = ctrl.requestDelete(['n1']);
    expect(ctrl.pendingDialog.value).not.toBeNull();
    ctrl.confirmPendingDelete();
    expect(await pConfirm).toBe(true);
    expect(engine.state.getNode('n1')).toBeUndefined();
    expect(engine.state.getEdge('e1')).toBeUndefined();
  });

  it('supports custom async confirmDelete handler', async () => {
    const engine = createTopoEngine();
    engine.load(makeBaseDoc());
    const handler = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const ctrl = createDeleteConfirmController({
      getEngine: () => engine,
      getSelection: () => ['e2'],
      getConfirmDelete: () => handler,
      getLocale: () => 'zh-CN',
      emitSelection: vi.fn(),
    });

    expect(await ctrl.requestDelete(['e2'])).toBe(false);
    expect(engine.state.getEdge('e2')).toBeDefined();

    expect(await ctrl.requestDelete(['e2'])).toBe(true);
    expect(engine.state.getEdge('e2')).toBeUndefined();
  });
});

describe('Feature 4: SVG node icons & dynamic color tinting', () => {
  it('detects inline SVG, data URI SVG, and .svg URLs', () => {
    expect(isSvgIconSource('<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>')).toBe(true);
    expect(isSvgIconSource('data:image/svg+xml;utf8,<svg></svg>')).toBe(true);
    expect(isSvgIconSource('/assets/icons/switch.svg?v=2')).toBe(true);
    expect(isSvgIconSource('router')).toBe(false);
    expect(isSvgIconSource('https://example.com/a.png')).toBe(false);
  });

  it('extracts and recolors inline and base64 SVG markup cleanly', () => {
    const rawSvg =
      '<svg viewBox="0 0 24 24"><path fill="#000000" stroke="none" d="M2 2h20v20H2z"/><circle stroke="#333" fill="none" cx="12" cy="12" r="5"/></svg>';
    const recolored = recolorSvgMarkup(rawSvg, '#10B981');
    expect(recolored).toContain('color="#10B981"');
    expect(recolored).toContain('fill="#10B981"');
    expect(recolored).toContain('stroke="none"');
    expect(recolored).toContain('stroke="#10B981"');
    expect(recolored).toContain('fill="none"');

    const b64 = btoa('<svg viewBox="0 0 16 16"><rect width="16" height="16"/></svg>');
    const extracted = extractSvgMarkup(`data:image/svg+xml;base64,${b64}`);
    expect(extracted).toContain('<rect');
    const dataUri = buildTintedSvgDataUri(`data:image/svg+xml;base64,${b64}`, '#F59E0B');
    expect(dataUri?.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(dataUri ?? '')).toContain('fill="#F59E0B"');
  });

  it('honors node.attrs.iconColor and iconTint in template evaluation', () => {
    const engine = createTopoEngine();
    engine.load(
      makeBaseDoc({
        nodes: [
          {
            id: 'svg-n1',
            type: 'device-card',
            label: 'SVG Node',
            groupId: null,
            attrs: {
              icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>',
              iconColor: '#EF4444',
            },
          },
        ],
        edges: [],
        positions: { 'svg-n1': [120, 120] },
      })
    );
    const evaluated = evaluateNodeTemplate({
      node: engine.getDocument().graph.nodes[0]!,
      center: [120, 120],
      template: {
        type: 'svg-icon-node',
        size: { width: 120, height: 80 },
        shape: 'round-rect',
        primitives: [
          {
            kind: 'icon',
            id: 'main-icon',
            box: { x: 40, y: 20, w: 40, h: 40 },
            icon: { bind: 'attrs.icon', fallback: 'generic-box' },
            tint: { token: 'color.node.icon' },
          },
        ],
      },
      theme: engine.theme.getCurrent(),
      zoom: 1,
    });
    const iconPrim = evaluated.primitives.find((p) => p.kind === 'icon');
    expect(iconPrim).toBeDefined();
    if (iconPrim && iconPrim.kind === 'icon') {
      expect(iconPrim.icon).toContain('<svg');
      expect(iconPrim.tint).toBe('#EF4444');
    }
  });
});

describe('BUG 1: Empty group remains visible and expandable after collapse', () => {
  it('resolves collapsed center and builds pickable collapsed node with toggleRect for empty group', () => {
    const doc = makeBaseDoc({
      nodes: [],
      edges: [],
      groups: [
        {
          id: 'g-empty',
          type: 'cluster',
          label: '空分组',
          parentId: null,
          expandPolicy: { mode: 'manual', expandPx: 140, collapsePx: 80, manualStickiness: 'session' },
          aggregateEdges: 'merge-all',
          emptyPolicy: 'keep',
          attrs: {},
        },
      ],
      positions: {},
      groupFrames: { 'g-empty': { offset: { x: 200, y: 150 }, manualSize: { width: 240, height: 140 } } },
    });
    const engine = createTopoEngine();
    engine.load(doc);
    engine.execute('group.toggle', { groupId: 'g-empty', state: 'collapsed' });

    const center = resolveCollapsedGroupCenter({
      descIds: [],
      positions: {},
      groupFrame: doc.views.default!.groupFrames!['g-empty'],
    });
    expect(center).toEqual({ x: 320, y: 220 });

    const snap = buildPickSnapshotForDoc(engine, engine.getDocument(), {}, false, {
      dragMode: 'none',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
      draggingGroupIds: [],
      draggingBend: null,
      draggingOrtho: null,
      draggingEndpoint: null,
      resizingState: null,
      preDragGroupFrames: [],
      selection: [],
      zoom: 1,
      edgeAnchorMode: 'edge',
      lodThresholds: DEFAULT_LOD_THRESHOLDS,
      drillDownGroupId: null,
    });

    const collapsedNode = snap.nodes.find((n) => n.id === 'g-empty');
    expect(collapsedNode).toBeDefined();
    expect(collapsedNode?.isCollapsedGroup).toBe(true);
    expect(collapsedNode?.toggleRect).toBeDefined();

    // Hit test on toggle button should hit group-toggle so user can re-expand the empty group
    const tr = collapsedNode!.toggleRect!;
    const hit = hitTest({ x: tr.x + tr.width / 2, y: tr.y + tr.height / 2 }, 1, snap);
    expect(hit.kind).toBe('group-toggle');
    expect(hit.id).toBe('g-empty');
  });
});

describe('BUG 2: Overlapping nodes zIndex & hit-test order determinism', () => {
  it('picks later-rendered topmost node when two overlapping nodes share the same zIndex', () => {
    const hit = hitTest({ x: 150, y: 130 }, 1, {
      handles: [],
      nodes: [
        { id: 'bottom', bounds: { x: 100, y: 100, width: 120, height: 60 }, shape: 'rect', zIndex: 0, pickable: true },
        { id: 'top', bounds: { x: 100, y: 100, width: 120, height: 60 }, shape: 'rect', zIndex: 0, pickable: true },
      ],
      edges: [],
      groups: [],
    });
    expect(hit.kind).toBe('node');
    expect(hit.id).toBe('top');
  });

  it('raises dragged node zIndex above overlapped node on drop so it stays on top and separates cleanly', () => {
    const doc = makeBaseDoc({
      nodes: [
        { id: 'n1', type: 'device-card', label: 'Bottom', groupId: null, attrs: {} },
        { id: 'n2', type: 'device-card', label: 'Top', groupId: null, attrs: {} },
      ],
      edges: [],
      positions: { n1: [100, 100], n2: [300, 100] },
    });
    const engine = createTopoEngine();
    engine.load(doc);

    // Drag n1 directly onto n2's position (300, 100)
    const ix = createInteractionState();
    ix.dragMode = 'node';
    ix.draggingIds = ['n1'];
    ix.dragDelta = { x: 200, y: 0 };
    ix.preDragPositions = { n1: [100, 100], n2: [300, 100] };

    commitActiveDragOnPointerUp(engine, ix, {
      getEdgeAnchorMode: () => 'edge',
      computeEffectivePositions: (d) => {
        const pos = { ...d.views[d.activeView]!.positions };
        pos.n1 = [300, 100];
        return { positions: pos };
      },
    });

    const n1 = engine.state.getNode('n1')!;
    const n2 = engine.state.getNode('n2')!;
    expect(n1.zIndex ?? 0).toBeGreaterThan(n2.zIndex ?? 0);

    // Verify hit-test on the overlapped center now deterministically selects n1
    const snap = buildPickSnapshotForDoc(
      engine,
      engine.getDocument(),
      engine.getDocument().views.default!.positions,
      false,
      {
        dragMode: 'none',
        dragDelta: { x: 0, y: 0 },
        draggingIds: [],
        draggingGroupIds: [],
        draggingBend: null,
        draggingOrtho: null,
        draggingEndpoint: null,
        resizingState: null,
        preDragGroupFrames: [],
        selection: [],
        zoom: 1,
        edgeAnchorMode: 'edge',
        lodThresholds: DEFAULT_LOD_THRESHOLDS,
        drillDownGroupId: null,
      }
    );
    const hit = hitTest({ x: 300, y: 100 }, 1, snap);
    expect(hit.kind).toBe('node');
    expect(hit.id).toBe('n1');
  });
});
