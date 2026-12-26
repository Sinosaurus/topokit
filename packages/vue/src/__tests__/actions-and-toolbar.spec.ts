import { describe, expect, it, vi } from 'vitest';
import type { VNode } from 'vue';
import { createTopoEngine, VIEW_KEY_NONE, type TopoDocument } from '@kaiyangjs/core';
import { buildPickSnapshotForDoc, type SceneDragViewState } from '@kaiyangjs/canvas';
import { renderDeleteConfirmModal } from '../delete-confirm-modal';
import { renderGroupBindToolbar } from '../group-bind-toolbar';
import { createTopoViewActions } from '../topo-view-actions';

function makeDoc(): TopoDocument {
  const doc = createTopoEngine().getDocument();
  doc.graph.nodes = [
    { id: 'n1', type: 'device', label: 'N1', groupId: null, attrs: {} },
    { id: 'n2', type: 'device', label: 'N2', groupId: null, attrs: {} },
    { id: 'n3', type: 'device', label: 'N3', groupId: 'g1', attrs: {} },
    { id: 'nHidden', type: 'device', label: 'Hidden', groupId: 'gCollapsed', attrs: {} },
  ];
  doc.graph.edges = [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }];
  doc.groups = [
    {
      id: 'g1',
      label: 'Expanded Group',
      type: 'default-group',
      parentId: null,
      attrs: {},
      expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
    {
      id: 'gEmpty',
      label: 'Empty Group',
      type: 'default-group',
      parentId: null,
      attrs: {},
      expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
    {
      id: 'gCollapsed',
      label: 'Collapsed Group',
      type: 'default-group',
      parentId: null,
      attrs: {},
      expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
  ];
  doc.views[VIEW_KEY_NONE]!.positions = {
    n1: [100, 100],
    n2: [260, 140],
    n3: [400, 200],
    nHidden: [600, 600],
  };
  doc.views[VIEW_KEY_NONE]!.groupFrames = {
    g1: { offset: { x: 80, y: 80 }, manualSize: { width: 420, height: 220 } },
    gEmpty: { offset: { x: 500, y: 100 }, manualSize: { width: 180, height: 120 } },
  };
  return doc;
}

function makeDragState(): SceneDragViewState {
  return {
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
  };
}

function setupActions(readonly = false) {
  const engine = createTopoEngine({ readonly });
  engine.load(makeDoc());
  engine.execute('group.toggle', { groupId: 'gCollapsed', state: 'collapsed' });
  const actions = createTopoViewActions({
    getEngine: () => engine,
    getSelection: () => engine.selection.getIds(),
    getNodeSize: () => ({ width: 120, height: 60 }),
    getStaticScene: (eng) => {
      const doc = eng.getDocument();
      const positions = doc.views[doc.activeView]!.positions;
      return { snap: buildPickSnapshotForDoc(eng, doc, positions, false, makeDragState()) };
    },
  });
  return { engine, actions };
}

describe('topo-view-actions', () => {
  it('handles copy, cut, and paste for nodes and empty groups with readonly and empty-selection guards', () => {
    const { engine, actions } = setupActions(false);

    // Empty selection returns false
    engine.selection.clear();
    expect(actions.copy()).toBe(false);
    expect(actions.cut()).toBe(false);

    // Copy & paste node
    expect(actions.copy(['n1'])).toBe(true);
    expect(actions.paste({ x: 30, y: 40 })).toBe(true);
    expect(engine.getDocument().graph.nodes.length).toBe(5);

    // Copy & paste empty group
    const groupsBefore = engine.getDocument().groups.length;
    expect(actions.copy(['gEmpty'])).toBe(true);
    expect(actions.paste({ x: 50, y: 50 })).toBe(true);
    expect(engine.getDocument().groups.length).toBe(groupsBefore + 1);

    // Cut removes node
    const nodesBeforeCut = engine.getDocument().graph.nodes.length;
    expect(actions.cut(['n2'])).toBe(true);
    expect(engine.getDocument().graph.nodes.length).toBe(nodesBeforeCut - 1);

    // Readonly guards cut & paste (copy still allowed)
    const ro = setupActions(true);
    expect(ro.actions.copy(['n1'])).toBe(true);
    expect(ro.actions.cut(['n1'])).toBe(false);
    expect(ro.actions.paste({ x: 10, y: 10 })).toBe(false);
  });

  it('selectAll selects visible nodes and non-hidden groups while excluding hidden/collapsed children', () => {
    const { engine, actions } = setupActions(false);
    actions.selectAll();
    const sel = new Set(engine.selection.getIds());
    expect(sel.has('n1')).toBe(true);
    expect(sel.has('n2')).toBe(true);
    expect(sel.has('n3')).toBe(true);
    expect(sel.has('nHidden')).toBe(false);
    expect(sel.has('g1')).toBe(true);
    expect(sel.has('gEmpty')).toBe(true);
    expect(sel.has('gCollapsed')).toBe(true);
  });

  it('supports groupSelection, ungroupSelection, alignNodes, distributeNodes, rotateNodes, and setNodePorts', () => {
    const { engine, actions } = setupActions(false);

    // Group & ungroup
    engine.selection.set(['n1', 'n2']);
    const gid = actions.groupSelection('Cluster A');
    expect(gid).toBeTruthy();
    expect(engine.state.getGroup(gid!)?.label).toBe('Cluster A');
    expect(engine.state.getNode('n1')?.groupId).toBe(gid);
    actions.ungroupSelection([gid!]);
    expect(engine.state.getGroup(gid!)).toBeUndefined();
    expect(engine.selection.getIds()).toEqual([]);

    // Align nodes
    actions.alignNodes('top', ['n1', 'n2']);
    const posAfterAlign = engine.getDocument().views[VIEW_KEY_NONE]!.positions;
    expect(posAfterAlign.n1![1]).toBe(posAfterAlign.n2![1]);

    // Distribute nodes
    actions.distributeNodes('horizontal', ['n1', 'n2', 'n3'], 40);
    const posAfterDist = engine.getDocument().views[VIEW_KEY_NONE]!.positions;
    expect(posAfterDist.n2![0] - posAfterDist.n1![0]).toBeCloseTo(160, 0);
    expect(posAfterDist.n3![0] - posAfterDist.n2![0]).toBeCloseTo(160, 0);

    // Rotate nodes absolute & relative
    actions.rotateNodes(30, ['n1'], false);
    expect(engine.state.getNode('n1')?.rotation).toBe(30);
    actions.rotateNodes(15, ['n1'], true);
    expect(engine.state.getNode('n1')?.rotation).toBe(45);

    // Set ports
    const ports = [{ id: 'eth0', side: 'right' as const, offset: 0.3 }];
    actions.setNodePorts('n1', ports);
    expect(engine.state.getNode('n1')?.ports).toEqual(ports);
  });

  it('supports bindGroupByBounds, unbindAllGroupMembers, and setZOrder', () => {
    const { engine, actions } = setupActions(false);

    // Bind nodes inside explicit bounds into g1
    const bound = actions.bindGroupByBounds('g1', 'bind', { x: 0, y: 0, width: 500, height: 300 });
    expect(bound).not.toBeNull();
    expect(bound!.added).toEqual(expect.arrayContaining(['n1', 'n2']));

    // Unbind all members
    actions.unbindAllGroupMembers('g1');
    const children = engine.state.childrenOf('g1');
    expect(children.nodes).toEqual([]);
    expect(children.groups).toEqual([]);

    // Z-order actions
    actions.setZOrder('front', ['n1']);
    const zFront = engine.state.getNode('n1')?.zIndex ?? 0;
    actions.setZOrder('back', ['n1']);
    const zBack = engine.state.getNode('n1')?.zIndex ?? 0;
    expect(zFront).toBeGreaterThan(zBack);
  });
});

describe('group-bind-toolbar', () => {
  it('returns null when disabled, readonly, multi-select, node-selected, or collapsed group', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    engine.execute('group.toggle', { groupId: 'gCollapsed', state: 'collapsed' });
    const base = {
      engine,
      selection: ['g1'],
      enabled: true,
      readonly: false,
      isLight: false,
      getGroupFrame: () => ({ x: 100, y: 100, width: 200, height: 120 }),
      worldToScreen: (pt: { x: number; y: number }) => pt,
      onBindByBounds: vi.fn(),
      onUnbindAll: vi.fn(),
    };

    expect(renderGroupBindToolbar({ ...base, enabled: false })).toBeNull();
    expect(renderGroupBindToolbar({ ...base, readonly: true })).toBeNull();
    expect(renderGroupBindToolbar({ ...base, selection: ['g1', 'n1'] })).toBeNull();
    expect(renderGroupBindToolbar({ ...base, selection: ['n1'] })).toBeNull();
    expect(renderGroupBindToolbar({ ...base, selection: ['gCollapsed'] })).toBeNull();
    expect(renderGroupBindToolbar({ ...base, getGroupFrame: () => null })).toBeNull();
  });

  it('renders 3 action buttons with light/dark theme colors and invokes callbacks for expanded group', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const onBindByBounds = vi.fn();
    const onUnbindAll = vi.fn();

    const darkVNode = renderGroupBindToolbar({
      engine,
      selection: ['g1'],
      enabled: true,
      readonly: false,
      isLight: false,
      getGroupFrame: () => ({ x: 100, y: 100, width: 200, height: 120 }),
      worldToScreen: (pt) => pt,
      onBindByBounds,
      onUnbindAll,
    })!;
    expect(darkVNode).not.toBeNull();
    expect(darkVNode.props?.role).toBe('toolbar');
    expect((darkVNode.props!.style as Record<string, string>).background).toBe('rgba(15,23,42,0.94)');

    const lightVNode = renderGroupBindToolbar({
      engine,
      selection: ['g1'],
      enabled: true,
      readonly: false,
      isLight: true,
      getGroupFrame: () => ({ x: 100, y: 100, width: 200, height: 120 }),
      worldToScreen: (pt) => pt,
      onBindByBounds,
      onUnbindAll,
    })!;
    expect((lightVNode.props!.style as Record<string, string>).background).toBe('rgba(255,255,255,0.96)');

    const children = lightVNode.children as VNode[];
    const buttons = children.filter((c) => c.type === 'button');
    expect(buttons).toHaveLength(3);

    buttons[0]!.props!.onClick();
    expect(onBindByBounds).toHaveBeenCalledWith('g1', 'bind');
    buttons[1]!.props!.onClick();
    expect(onBindByBounds).toHaveBeenCalledWith('g1', 'sync');
    buttons[2]!.props!.onClick();
    expect(onUnbindAll).toHaveBeenCalledWith('g1');
  });
});

describe('delete-confirm-modal', () => {
  it('returns null when dialog is null', () => {
    expect(
      renderDeleteConfirmModal({
        dialog: null,
        isLight: false,
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
      })
    ).toBeNull();
  });

  it('renders dialog with role, tabindex, message, buttons, and invokes confirm/cancel callbacks', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const vnode = renderDeleteConfirmModal({
      dialog: {
        payload: { ids: ['n1'], nodeIds: ['n1'], edgeIds: [], groupIds: [] },
        title: 'Confirm Delete',
        message: 'Delete 1 node?',
        confirmText: 'Delete',
        cancelText: 'Cancel',
        resolve: () => {},
      },
      isLight: true,
      onConfirm,
      onCancel,
    })!;

    expect(vnode.props?.role).toBe('dialog');
    expect(vnode.props?.['aria-modal']).toBe('true');
    expect(vnode.props?.tabindex).toBe(-1);

    const panel = (vnode.children as VNode[])[0]!;
    const panelChildren = panel.children as VNode[];
    expect(panelChildren[0]!.children).toBe('Confirm Delete');
    expect(panelChildren[1]!.children).toBe('Delete 1 node?');

    const actions = panelChildren[2]!.children as VNode[];
    expect(actions).toHaveLength(2);
    expect(actions[0]!.children).toBe('Cancel');
    expect(actions[1]!.children).toBe('Delete');

    actions[0]!.props!.onClick();
    actions[1]!.props!.onClick();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    // Keyboard shortcuts on dialog backdrop
    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    vnode.props!.onKeydown({ key: 'Escape', preventDefault, stopPropagation });
    vnode.props!.onKeydown({ key: 'Enter', preventDefault, stopPropagation });
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });
});
