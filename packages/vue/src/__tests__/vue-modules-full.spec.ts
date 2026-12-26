import { createRenderer, defineComponent, effectScope, h, provide, ref, shallowRef, type Slots, type VNode } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createTopoEngine,
  TelemetryCollector,
  VIEW_KEY_NONE,
  type ElementId,
  type HitTarget,
  type I18nProvider,
  type Point,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import { C2D_AFFINE_CACHE_MIN_NODES, resolveViewProjection, type ViewMode } from '@kaiyangjs/canvas';
import {
  useTopoBackend,
  useTopoContext,
  useTopoEngine,
  useTopoHistory,
  useTopoLenses,
  useTopoSelection,
  useTopoTheme,
  useTopoViewport,
} from '../composables';
import {
  createPropLensSyncer,
  dispatchContextMenuAtClientPoint,
  renderTopoViewRoot,
  topoViewEmits,
  topoViewProps,
} from '../topo-view-vnode';
import {
  applyDrillDownGroupChange,
  getActiveTopoViewInstanceCount,
  releaseTopoViewCaches,
  retainTopoViewCaches,
} from '../topo-view-lifecycle';
import { createTopoViewProjectionController } from '../topo-view-projection';
import { renderWorkbenchSlots } from '../workbench-slots';
import { createRenderPipeline } from '../render-pipeline';
import * as vueExports from '../exports';
import { clampZoom } from '../viewport-controller';
import { resolveShortcutAction } from '../keyboard-shortcuts';
import { createInteractionState, TOPO_CTX_KEY, type TopoProvidedContext } from '../types';

function makeGroupedDoc(): TopoDocument {
  const doc = createTopoEngine().getDocument();
  doc.groups = [
    {
      id: 'g-root',
      parentId: null,
      label: 'Cluster A',
      type: 'default-group',
      attrs: {},
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
    {
      id: 'g-child',
      parentId: 'g-root',
      label: 'Rack 1',
      type: 'default-group',
      attrs: {},
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
  ];
  doc.graph.nodes = [
    { id: 'n1', type: 'device', label: 'Node 1', groupId: 'g-child', attrs: {} },
    { id: 'n2', type: 'device', label: 'Node 2', groupId: null, attrs: {} },
  ];
  doc.graph.edges = [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }];
  doc.views[VIEW_KEY_NONE]!.positions = { n1: [100, 120], n2: [320, 120] };
  doc.views[VIEW_KEY_NONE]!.groupUi = {
    'g-root': { state: 'expanded' },
    'g-child': { state: 'expanded' },
  };
  return doc;
}

function makeI18n(): I18nProvider {
  const table: Record<string, string> = {
    'canvas.ariaRegionLabel': 'Topology Canvas',
    'canvas.drillDownRoot': 'Root',
    'canvas.drillDownExit': 'Exit Drill-Down',
  };
  let cur = 'en-US';
  return {
    getLocale: () => cur,
    setLocale: (loc: string) => {
      cur = loc;
    },
    registerLocale: () => {},
    t: (key: string) => table[key] ?? key,
    onChange: () => ({ dispose: () => {} }),
  };
}

interface TestNode {
  kind: 'el' | 'text' | 'comment';
  tag?: string;
  text?: string;
  children: TestNode[];
}

function mountWithProvider<T>(ctx: TopoProvidedContext | null, capture: () => T): { value: T; unmount: () => void } {
  let result!: T;
  const renderer = createRenderer<TestNode, TestNode>({
    createElement: (tag) => ({ kind: 'el', tag, children: [] }),
    createText: (text) => ({ kind: 'text', text, children: [] }),
    createComment: (text) => ({ kind: 'comment', text, children: [] }),
    setText: (node, text) => {
      node.text = text;
    },
    setElementText: (node, text) => {
      node.text = text;
      node.children = [];
    },
    patchProp: () => {},
    insert: (child, parent) => {
      parent.children.push(child);
    },
    remove: (child) => {
      void child;
    },
    parentNode: () => null,
    nextSibling: () => null,
  });

  const Consumer = defineComponent({
    setup() {
      result = capture();
      return () => h('span');
    },
  });

  const Root = defineComponent({
    setup() {
      if (ctx) provide(TOPO_CTX_KEY, ctx);
      return () => h(Consumer);
    },
  });

  const rootContainer: TestNode = { kind: 'el', tag: 'root', children: [] };
  const app = renderer.createApp(Root);
  app.mount(rootContainer);
  return { value: result, unmount: () => app.unmount() };
}

function makeProvidedContext(engine: TopoEngineInstance): TopoProvidedContext {
  return {
    engine: shallowRef<TopoEngineInstance | null>(engine),
    selection: shallowRef<readonly ElementId[]>(['n1']),
    canUndo: shallowRef(false),
    canRedo: shallowRef(false),
    zoom: shallowRef(1.25),
    camera: shallowRef({ x: 10, y: 20, tx: 10, ty: 20, zoom: 1.25 }),
    hoverTarget: shallowRef<HitTarget | null>(null),
    activeLensIds: shallowRef<readonly string[]>([]),
    drillDownGroupId: shallowRef<ElementId | null>(null),
    themeId: shallowRef('dark'),
    backend: shallowRef('canvas2d'),
    worldToScreen: (pt) => ({ x: pt.x * 1.25 + 10, y: pt.y * 1.25 + 20 }),
    screenToWorld: (pt) => ({ x: (pt.x - 10) / 1.25, y: (pt.y - 20) / 1.25 }),
    fitView: vi.fn(),
  };
}

function findVNodes(node: unknown, predicate: (v: VNode) => boolean, out: VNode[] = []): VNode[] {
  if (Array.isArray(node)) {
    for (const item of node) findVNodes(item, predicate, out);
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  const v = node as VNode;
  if (predicate(v)) out.push(v);
  if (Array.isArray(v.children)) findVNodes(v.children, predicate, out);
  return out;
}

describe('composables', () => {
  it('throws an explicit error when useTopoContext is called outside <TopoView>', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => {
        mountWithProvider(null, () => useTopoContext());
      }).toThrow('useTopoContext() must be called inside <TopoView>');
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('returns reactive engine, selection, history, viewport, theme, lenses, and backend handles synced with context', () => {
    const engine = createTopoEngine();
    engine.load(makeGroupedDoc());
    const ctx = makeProvidedContext(engine);

    const mounted = mountWithProvider(ctx, () => ({
      engineRef: useTopoEngine(),
      selection: useTopoSelection(),
      history: useTopoHistory(),
      viewport: useTopoViewport(),
      theme: useTopoTheme(),
      lenses: useTopoLenses(),
      backend: useTopoBackend(),
    }));

    try {
      const api = mounted.value;
      expect(api.engineRef.value).toBe(engine);
      expect(api.backend.value).toBe('canvas2d');

      // Selection clear mutates shared ref
      expect(api.selection.selectedIds.value).toEqual(['n1']);
      api.selection.clear();
      expect(ctx.selection.value).toEqual([]);

      // Viewport coordinates and fitView delegate directly
      expect(api.viewport.zoom.value).toBe(1.25);
      expect(api.viewport.worldToScreen({ x: 40, y: 80 })).toEqual({ x: 60, y: 120 });
      expect(api.viewport.screenToWorld({ x: 60, y: 120 })).toEqual({ x: 40, y: 80 });
      api.viewport.fitView({ padding: 24 });
      expect(ctx.fitView).toHaveBeenCalledWith({ padding: 24 });

      // History undo/redo mutate real engine document
      engine.transaction('rename n1', (apply) => {
        apply({ op: 'node.update', id: 'n1', patch: { label: 'Renamed' } });
      });
      expect(engine.state.getNode('n1')?.label).toBe('Renamed');
      api.history.undo();
      expect(engine.state.getNode('n1')?.label).toBe('Node 1');
      api.history.redo();
      expect(engine.state.getNode('n1')?.label).toBe('Renamed');

      // Theme apply updates real engine theme
      api.theme.apply('light');
      expect(engine.theme.getCurrent().id).toBe('light');

      // Lenses CRUD delegates to real engine lens stack
      api.lenses.set({
        id: 'lens-alert',
        priority: 10,
        enabled: true,
        nodeRules: [{ when: { op: 'eq', path: 'label', value: 'Renamed' }, state: 'highlight' }],
      });
      expect(engine.lenses.list().map((l) => l.id)).toEqual(['lens-alert']);
      expect(api.lenses.setEnabled('lens-alert', false)).toBe(true);
      expect(engine.lenses.list()[0]?.enabled).toBe(false);
      expect(api.lenses.remove('lens-alert')).toBe(true);
      expect(api.lenses.remove('non-existent')).toBe(false);
      api.lenses.set({ id: 'lens-tmp', priority: 5, enabled: true });
      api.lenses.saveToView(VIEW_KEY_NONE);
      api.lenses.clear();
      expect(engine.lenses.list()).toHaveLength(0);
      api.lenses.restoreFromView(VIEW_KEY_NONE);
      expect(engine.lenses.list().map((l) => l.id)).toEqual(['lens-tmp']);

      // Reactive mirrors propagate
      ctx.backend.value = 'webgl2';
      expect(api.backend.value).toBe('webgl2');
      ctx.themeId.value = 'light';
      expect(api.theme.current.value).toBe('light');
    } finally {
      mounted.unmount();
    }
  });
});

describe('workbench-slots', () => {
  it('flips tooltip anchor left/up when hover point is near the container bottom-right boundary', () => {
    const tooltipSpy = vi.fn(() => [h('div', 'tip')]);
    const vnodes = renderWorkbenchSlots({
      slots: { tooltip: tooltipSpy } as unknown as Slots,
      engine: null,
      i18n: makeI18n(),
      selection: [],
      hoverTarget: { kind: 'node', id: 'n1', world: { x: 10, y: 20 } },
      hoverScreen: { x: 750, y: 550 },
      containerWidth: 800,
      containerHeight: 600,
      drillDownGroupId: null,
      setDrillDownGroup: vi.fn(),
      resolveTargetWorld: () => null,
      worldToScreen: (pt) => pt,
      screenToWorld: (pt) => pt,
    });

    // Only tooltip renders when engine is null
    expect(vnodes).toHaveLength(1);
    const tip = vnodes[0] as VNode;
    expect(tip.props?.class).toBe('topo-slot-tooltip');
    expect(tip.props?.style).toMatchObject({
      left: '736px',
      top: '536px',
      transform: 'translateX(-100%) translateY(-100%)',
    });
    expect(tooltipSpy).toHaveBeenCalledWith({
      target: { kind: 'node', id: 'n1', world: { x: 10, y: 20 } },
      anchor: { x: 750, y: 550 },
    });
  });

  it('renders nested default breadcrumb with root, parent, current label, and exit controls', () => {
    const engine = createTopoEngine();
    engine.load(makeGroupedDoc());
    const setDrillDown = vi.fn();

    const vnodes = renderWorkbenchSlots({
      slots: {} as Slots,
      engine,
      i18n: makeI18n(),
      selection: [],
      hoverTarget: null,
      hoverScreen: { x: 0, y: 0 },
      drillDownGroupId: 'g-child',
      setDrillDownGroup: setDrillDown,
      resolveTargetWorld: () => null,
      worldToScreen: (pt) => pt,
      screenToWorld: (pt) => pt,
    });

    expect(vnodes).toHaveLength(1);
    const nav = vnodes[0] as VNode;
    expect(nav.props?.class).toBe('topo-drilldown-breadcrumb');
    const buttons = findVNodes(nav, (v) => v.type === 'button');
    // Root button + g-root parent button + Exit button
    expect(buttons).toHaveLength(3);
    expect(buttons[0]?.children).toBe('Root');
    expect(buttons[1]?.children).toBe('Cluster A');
    expect(buttons[2]?.children).toBe('Exit Drill-Down');

    const btn0 = buttons[0]!;
    const btn1 = buttons[1]!;
    const btn2 = buttons[2]!;
    (btn0.props!.onClick as () => void)();
    (btn1.props!.onClick as () => void)();
    (btn2.props!.onClick as () => void)();
    expect(setDrillDown.mock.calls).toEqual([[null], ['g-root'], [null]]);
  });

  it('prefers custom breadcrumb slot and single-selection popover over hover target', () => {
    const engine = createTopoEngine();
    engine.load(makeGroupedDoc());
    const breadcrumbSpy = vi.fn(() => [h('span', 'custom-bc')]);
    const popoverSpy = vi.fn(() => [h('span', 'pop')]);
    const setDrillDown = vi.fn();

    const vnodes = renderWorkbenchSlots({
      slots: {
        breadcrumb: breadcrumbSpy,
        toolbar: () => [h('div', 'tb')],
        legend: () => [h('div', 'lg')],
        minimap: () => [h('div', 'mm')],
        inspector: () => [h('div', 'ins')],
        popover: popoverSpy,
        overlay: () => [h('div', 'ov')],
      } as unknown as Slots,
      engine,
      i18n: makeI18n(),
      selection: ['n1'],
      hoverTarget: { kind: 'node', id: 'n2', world: { x: 300, y: 400 } },
      hoverScreen: { x: 10, y: 10 },
      drillDownGroupId: 'g-child',
      setDrillDownGroup: setDrillDown,
      resolveTargetWorld: (id) => (id === 'n1' ? { x: 100, y: 120 } : null),
      worldToScreen: (pt) => ({ x: pt.x + 5, y: pt.y + 10 }),
      screenToWorld: (pt) => ({ x: pt.x - 5, y: pt.y - 10 }),
    });

    expect(vnodes).toHaveLength(7);
    expect(breadcrumbSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        drillDownGroupId: 'g-child',
        chain: [
          { id: 'g-root', label: 'Cluster A' },
          { id: 'g-child', label: 'Rack 1' },
        ],
      })
    );
    expect(popoverSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        targetId: 'n1',
        world: { x: 100, y: 120 },
        anchor: { x: 105, y: 130 },
      })
    );
  });

  it('falls back to hoverTarget world for popover when no single element is selected', () => {
    const engine = createTopoEngine();
    engine.load(makeGroupedDoc());
    const popoverSpy = vi.fn(() => [h('span', 'pop')]);

    const vnodes = renderWorkbenchSlots({
      slots: { popover: popoverSpy } as unknown as Slots,
      engine,
      i18n: makeI18n(),
      selection: ['n1', 'n2'],
      hoverTarget: { kind: 'node', id: 'n2', world: { x: 320, y: 120 } },
      hoverScreen: { x: 0, y: 0 },
      drillDownGroupId: null,
      setDrillDownGroup: vi.fn(),
      resolveTargetWorld: () => null,
      worldToScreen: (pt) => pt,
      screenToWorld: (pt) => pt,
    });

    expect(vnodes).toHaveLength(1);
    expect(popoverSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        targetId: 'n2',
        world: { x: 320, y: 120 },
        anchor: { x: 320, y: 120 },
      })
    );
  });
});

describe('topo-view-vnode', () => {
  it('renders root region, conditional WebGL2 canvas visibility, aria live announcement, group bind toolbar, and delete modal', () => {
    const engine = createTopoEngine();
    engine.load(makeGroupedDoc());
    const onConfirmDelete = vi.fn();
    const onCancelDelete = vi.fn();

    const root = renderTopoViewRoot({
      containerRef: ref<HTMLDivElement | null>({ clientWidth: 800, clientHeight: 600 } as HTMLDivElement),
      glCanvasRef: ref<HTMLCanvasElement | null>(null),
      canvasRef: ref<HTMLCanvasElement | null>(null),
      slots: { toolbar: () => [h('span', 'tb')] } as unknown as Slots,
      engine,
      i18n: makeI18n(),
      activeBackend: 'webgl2',
      is25DActive: false,
      cursor: 'grab',
      ariaAnnouncement: '2 nodes selected',
      selection: ['g-root'],
      hoverTarget: null,
      hoverScreen: { x: 0, y: 0 },
      drillDownGroupId: 'g-root',
      setDrillDownGroup: vi.fn(),
      resolveTargetWorld: () => null,
      worldToScreen: (pt) => pt,
      screenToWorld: (pt) => pt,
      pendingDeleteDialog: {
        payload: { ids: ['n1'], nodeIds: ['n1'], edgeIds: [], groupIds: [] },
        title: 'Delete?',
        message: 'Confirm delete',
        confirmText: 'Yes',
        cancelText: 'No',
        resolve: vi.fn(),
      },
      onConfirmDelete,
      onCancelDelete,
      showGroupBindToolbar: true,
      readonly: false,
      getGroupFrame: (): Rect => ({ x: 50, y: 60, width: 200, height: 120 }),
      onBindGroupByBounds: vi.fn(),
      onUnbindAllGroupMembers: vi.fn(),
      onKeyDown: vi.fn(),
      onPointerDown: vi.fn(),
      onPointerMove: vi.fn(),
      onPointerUp: vi.fn(),
      onPointerCancel: vi.fn(),
      onLostPointerCapture: vi.fn(),
      onDblClick: vi.fn(),
      onContextmenu: vi.fn(),
      onWheel: vi.fn(),
    });

    expect(root.props?.role).toBe('region');
    expect(root.props?.['aria-label']).toBe('Topology Canvas');
    expect(root.props?.['data-render-backend']).toBe('webgl2');

    const canvases = findVNodes(root, (v) => v.type === 'canvas');
    expect(canvases).toHaveLength(2);
    expect(canvases[0]?.props?.style).toMatchObject({ display: 'block' });
    expect(canvases[1]?.props?.style).toMatchObject({ cursor: 'grab' });

    const status = findVNodes(root, (v) => v.props?.role === 'status');
    expect(status[0]?.children).toBe('2 nodes selected');

    expect(findVNodes(root, (v) => v.props?.class === 'topo-drilldown-breadcrumb')).toHaveLength(1);
    expect(findVNodes(root, (v) => v.props?.class === 'topo-slot-toolbar')).toHaveLength(1);
    expect(findVNodes(root, (v) => v.props?.class === 'topo-group-bind-toolbar')).toHaveLength(1);
    expect(findVNodes(root, (v) => v.props?.class === 'topo-delete-confirm-backdrop')).toHaveLength(1);

    // When 2.5D is active, GL canvas must be hidden even if backend is webgl2
    const root25d = renderTopoViewRoot({
      containerRef: ref<HTMLDivElement | null>(null),
      glCanvasRef: ref<HTMLCanvasElement | null>(null),
      canvasRef: ref<HTMLCanvasElement | null>(null),
      slots: {} as Slots,
      engine,
      i18n: makeI18n(),
      activeBackend: 'webgl2',
      is25DActive: true,
      cursor: 'default',
      ariaAnnouncement: '',
      selection: [],
      hoverTarget: null,
      hoverScreen: { x: 0, y: 0 },
      drillDownGroupId: null,
      setDrillDownGroup: vi.fn(),
      resolveTargetWorld: () => null,
      worldToScreen: (pt) => pt,
      screenToWorld: (pt) => pt,
      pendingDeleteDialog: null,
      onConfirmDelete,
      onCancelDelete,
      showGroupBindToolbar: false,
      readonly: true,
      getGroupFrame: () => null,
      onBindGroupByBounds: vi.fn(),
      onUnbindAllGroupMembers: vi.fn(),
      onKeyDown: vi.fn(),
      onPointerDown: vi.fn(),
      onPointerMove: vi.fn(),
      onPointerUp: vi.fn(),
      onPointerCancel: vi.fn(),
      onLostPointerCapture: vi.fn(),
      onDblClick: vi.fn(),
      onContextmenu: vi.fn(),
      onWheel: vi.fn(),
    });
    const canvases25d = findVNodes(root25d, (v) => v.type === 'canvas');
    expect(canvases25d[0]?.props?.style).toMatchObject({ display: 'none' });
    expect(findVNodes(root25d, (v) => v.props?.class === 'topo-drilldown-breadcrumb')).toHaveLength(0);
    expect(findVNodes(root25d, (v) => v.props?.class === 'topo-group-bind-toolbar')).toHaveLength(0);
    expect(findVNodes(root25d, (v) => v.props?.class === 'topo-delete-confirm-backdrop')).toHaveLength(0);
  });

  it('syncs prop lenses without removing imperatively registered lenses', () => {
    const engine = createTopoEngine();
    engine.lenses.set({ id: 'plugin-lens', priority: 1, enabled: true });
    const sync = createPropLensSyncer();

    sync(engine, undefined);
    expect(engine.lenses.list().map((l) => l.id)).toEqual(['plugin-lens']);

    sync(engine, [
      { id: 'prop-a', priority: 5, enabled: true },
      { id: 'prop-b', priority: 6, enabled: true },
    ]);
    expect(
      engine.lenses
        .list()
        .map((l) => l.id)
        .sort()
    ).toEqual(['plugin-lens', 'prop-a', 'prop-b']);

    sync(engine, [{ id: 'prop-b', priority: 6, enabled: true }]);
    expect(
      engine.lenses
        .list()
        .map((l) => l.id)
        .sort()
    ).toEqual(['plugin-lens', 'prop-b']);
  });

  it('dispatches contextmenu payload and selects unselected concrete hit targets while ignoring agg IDs', () => {
    const engine = createTopoEngine();
    engine.load(makeGroupedDoc());
    const emitContextmenu = vi.fn();
    const canvas = { getBoundingClientRect: () => ({ left: 100, top: 50 }) } as HTMLCanvasElement;

    dispatchContextMenuAtClientPoint({
      clientX: 140,
      clientY: 80,
      engine,
      canvas,
      selection: [],
      toWorld: (cx, cy) => ({ x: cx * 2, y: cy * 2 }),
      hitTestAtWorld: () => ({ kind: 'node', id: 'n2', world: { x: 280, y: 160 } }),
      emitContextmenu,
    });
    expect(engine.selection.getIds()).toEqual(['n2']);
    expect(emitContextmenu).toHaveBeenCalledWith({
      target: { kind: 'node', id: 'n2', world: { x: 280, y: 160 } },
      world: { x: 280, y: 160 },
      screen: { x: 40, y: 30 },
      client: { x: 140, y: 80 },
    });

    // Aggregate target must NOT override selection
    dispatchContextMenuAtClientPoint({
      clientX: 150,
      clientY: 90,
      engine,
      canvas,
      selection: ['n2'],
      toWorld: () => ({ x: 0, y: 0 }),
      hitTestAtWorld: () => ({ kind: 'node', id: 'agg:cluster-1', world: { x: 0, y: 0 } }),
      emitContextmenu,
    });
    expect(engine.selection.getIds()).toEqual(['n2']);

    expect(topoViewProps.minZoom.default).toBe(0.08);
    expect(topoViewProps.maxZoom.default).toBe(3.5);
    expect(topoViewEmits['view-mode-change']('2.5d')).toBe(true);
  });
});

describe('topo-view-lifecycle', () => {
  it('ref-counts shared cache lifetime across multiple mount/unmount cycles without underflowing below zero', () => {
    const baseline = getActiveTopoViewInstanceCount();
    retainTopoViewCaches();
    retainTopoViewCaches();
    expect(getActiveTopoViewInstanceCount()).toBe(baseline + 2);
    releaseTopoViewCaches();
    expect(getActiveTopoViewInstanceCount()).toBe(baseline + 1);
    releaseTopoViewCaches();
    expect(getActiveTopoViewInstanceCount()).toBe(baseline);
    if (baseline === 0) {
      releaseTopoViewCaches();
      expect(getActiveTopoViewInstanceCount()).toBe(0);
    }
  });

  it('expands a collapsed group on drill-down, clears hover, invalidates caches, fits view, and ignores unknown IDs', () => {
    const engine = createTopoEngine();
    engine.load(makeGroupedDoc());
    engine.execute('group.toggle', { groupId: 'g-root', state: 'collapsed' });
    expect(engine.groups.getPhase('g-root').phase).toBe('collapsed');

    const drillDownGroupIdRef = shallowRef<ElementId | null>(null);
    const hoverTarget = shallowRef<HitTarget | null>({ kind: 'node', id: 'n1', world: { x: 0, y: 0 } });
    const invalidateStaticCache = vi.fn();
    const invalidateC2dCache = vi.fn();
    const fitView = vi.fn();
    const requestRender = vi.fn();
    const onChanged = vi.fn();

    applyDrillDownGroupChange({
      nextId: 'g-root',
      emitEvents: true,
      engine,
      drillDownGroupIdRef,
      hoverTarget,
      invalidateStaticCache,
      invalidateC2dCache,
      fitView,
      requestRender,
      onChanged,
    });

    expect(engine.groups.getPhase('g-root').phase).toBe('expanded');
    expect(drillDownGroupIdRef.value).toBe('g-root');
    expect(hoverTarget.value).toBeNull();
    expect(invalidateStaticCache).toHaveBeenCalledTimes(1);
    expect(invalidateC2dCache).toHaveBeenCalledTimes(1);
    expect(fitView).toHaveBeenCalledWith({ animate: true, durationMs: 280 });
    expect(requestRender).toHaveBeenCalledTimes(1);
    expect(onChanged).toHaveBeenCalledWith('g-root');

    // Repeating same ID is a no-op
    applyDrillDownGroupChange({
      nextId: 'g-root',
      emitEvents: true,
      engine,
      drillDownGroupIdRef,
      hoverTarget,
      invalidateStaticCache,
      invalidateC2dCache,
      fitView,
      requestRender,
      onChanged,
    });
    expect(onChanged).toHaveBeenCalledTimes(1);

    // Unknown ID resolves back to null without animation when emitEvents=false
    applyDrillDownGroupChange({
      nextId: 'missing-group',
      emitEvents: false,
      engine,
      drillDownGroupIdRef,
      hoverTarget,
      invalidateStaticCache,
      invalidateC2dCache,
      fitView,
      requestRender,
      onChanged,
    });
    expect(drillDownGroupIdRef.value).toBeNull();
    expect(fitView).toHaveBeenLastCalledWith(undefined);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });
});

describe('topo-view-projection', () => {
  const origRaf = globalThis.requestAnimationFrame;
  const origCancelRaf = globalThis.cancelAnimationFrame;

  afterEach(() => {
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancelRaf;
  });

  it('switches between 2D and 2.5D, applies/clears config overrides, and round-trips coordinates', () => {
    const viewModeMirror = shallowRef<ViewMode>('2d');
    const invalidateC2dCache = vi.fn();
    const requestRender = vi.fn();
    const onViewModeChanged = vi.fn();

    const ctrl = createTopoViewProjectionController({
      cam: { tx: 20, ty: 30, zoom: 2 },
      containerRef: ref<HTMLDivElement | null>({ clientWidth: 1000, clientHeight: 600 } as HTMLDivElement),
      viewModeMirror,
      getPropView3dConfig: () => ({ pitch: 35, yaw: 10 }),
      invalidateC2dCache,
      requestRender,
      onViewModeChanged,
    });

    // 2D inactive projection exact affine formula: screen = world * zoom + t
    expect(ctrl.getViewProjection().active).toBe(false);
    expect(ctrl.worldToScreen({ x: 10, y: 20 })).toEqual({ x: 40, y: 70 });
    expect(ctrl.screenToWorld({ x: 40, y: 70 })).toEqual({ x: 10, y: 20 });

    // Switch to 2.5D immediately with override config
    ctrl.setViewMode('2.5d', { animate: false, config: { pitch: 52, yaw: -18 } });
    expect(viewModeMirror.value).toBe('2.5d');
    expect(onViewModeChanged).toHaveBeenCalledWith('2.5d');
    expect(ctrl.animViewAngles).toEqual({ pitchDeg: 52, yawDeg: -18 });
    expect(ctrl.getViewProjection().active).toBe(true);

    // 2.5D worldToScreen / screenToWorld round-trips within floating tolerance
    const pt: Point = { x: 120, y: -45 };
    const screen = ctrl.worldToScreen(pt);
    const back = ctrl.screenToWorld(screen);
    expect(back.x).toBeCloseTo(pt.x, 4);
    expect(back.y).toBeCloseTo(pt.y, 4);

    // Setting same mode again does NOT re-fire onViewModeChanged
    ctrl.setViewMode('2.5d', { animate: false });
    expect(onViewModeChanged).toHaveBeenCalledTimes(1);

    // clearOverride restores prop pitch/yaw
    ctrl.clearOverride();
    expect(ctrl.getResolvedView3D().pitch).toBe(35);
    expect(ctrl.getResolvedView3D().yaw).toBe(10);

    ctrl.dispose();
  });

  it('cancels prior tween rAF on re-entry and on dispose', () => {
    let nextId = 1;
    const cancelled: number[] = [];
    const callbacks = new Map<number, FrameRequestCallback>();
    globalThis.requestAnimationFrame = (cb) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    };
    globalThis.cancelAnimationFrame = (id) => {
      cancelled.push(id);
      callbacks.delete(id);
    };

    const ctrl = createTopoViewProjectionController({
      cam: { tx: 0, ty: 0, zoom: 1 },
      containerRef: ref<HTMLDivElement | null>(null),
      viewModeMirror: shallowRef<ViewMode>('2d'),
      getPropView3dConfig: () => ({ pitch: 40, yaw: 0 }),
      invalidateC2dCache: vi.fn(),
      requestRender: vi.fn(),
      onViewModeChanged: vi.fn(),
    });

    ctrl.setViewMode('2.5d', { animate: true });
    expect(callbacks.size).toBe(1);
    ctrl.setViewMode('2d', { animate: true });
    expect(cancelled).toContain(1);
    ctrl.dispose();
    expect(cancelled).toContain(2);
    expect(callbacks.size).toBe(0);
  });
});

describe('render-pipeline', () => {
  const origRaf = globalThis.requestAnimationFrame;
  const origCancelRaf = globalThis.cancelAnimationFrame;
  const origWindow = (globalThis as { window?: unknown }).window;
  const origDocument = (globalThis as { document?: unknown }).document;

  afterEach(() => {
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancelRaf;
    if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = origWindow;
    if (origDocument === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = origDocument;
  });

  function setupDomStubs() {
    let nextRaf = 1;
    const rafQueue = new Map<number, FrameRequestCallback>();
    const cancelledRafs: number[] = [];

    let nextTimer = 1;
    const timers = new Map<number, () => void>();
    const clearedTimers: number[] = [];

    globalThis.requestAnimationFrame = (cb) => {
      const id = nextRaf++;
      rafQueue.set(id, cb);
      return id;
    };
    globalThis.cancelAnimationFrame = (id) => {
      cancelledRafs.push(id);
      rafQueue.delete(id);
    };

    const windowStub = {
      devicePixelRatio: 1,
      setTimeout: (cb: () => void) => {
        const id = nextTimer++;
        timers.set(id, cb);
        return id;
      },
      clearTimeout: (id: number) => {
        clearedTimers.push(id);
        timers.delete(id);
      },
    };
    (globalThis as { window?: unknown }).window = windowStub;

    const makeCanvasCtx = () => ({
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillStyle: '',
    });

    (globalThis as { document?: unknown }).document = {
      createElement: () => ({
        width: 1,
        height: 1,
        getContext: () => makeCanvasCtx(),
      }),
    };

    return {
      rafQueue,
      cancelledRafs,
      timers,
      clearedTimers,
      makeCanvasCtx,
      flushRaf: () => {
        const pending = Array.from(rafQueue.entries());
        rafQueue.clear();
        for (const [, cb] of pending) cb(performance.now());
      },
      flushTimers: () => {
        const pending = Array.from(timers.entries());
        timers.clear();
        for (const [, cb] of pending) cb();
      },
    };
  }

  it('coalesces multiple requestRender calls into one frame and falls back when WebGL2 canvas is absent or unavailable', () => {
    const env = setupDomStubs();
    const engine = createTopoEngine();
    engine.load(makeGroupedDoc());
    const telemetry = new TelemetryCollector();
    // Start at default 'canvas2d' (matching TopoView initial state) so fallback emit bug is caught
    const activeBackendMirror = shallowRef<'webgl2' | 'canvas2d'>('canvas2d');
    const drawSceneOnContext = vi.fn();
    const emitBackendChange = vi.fn();

    const canvasCtx = env.makeCanvasCtx();
    const pipeline = createRenderPipeline({
      ix: createInteractionState(),
      engineRef: shallowRef(engine),
      containerRef: ref<HTMLDivElement | null>({ clientWidth: 400, clientHeight: 300 } as HTMLDivElement),
      glCanvasRef: ref<HTMLCanvasElement | null>(null),
      canvasRef: ref<HTMLCanvasElement | null>({
        width: 0,
        height: 0,
        getContext: () => canvasCtx,
      } as unknown as HTMLCanvasElement),
      activeBackendMirror,
      cam: { tx: 0, ty: 0, zoom: 1 },
      initialRendererPref: 'auto',
      getFlowAnimation: () => null,
      getTelemetry: () => telemetry,
      drawSceneOnContext,
      drawDragDynamicOverlay: vi.fn(),
      emitBackendChange,
    });

    // Missing GL canvas triggers fallback telemetry & event
    pipeline.initOrSwitchBackend('auto');
    expect(activeBackendMirror.value).toBe('canvas2d');
    expect(emitBackendChange).toHaveBeenCalledWith({ kind: 'canvas2d', reason: 'gl-canvas-missing' });
    expect(telemetry.snapshot().counters.backendFallbackCount).toBe(1);

    // Coalesce 3 requestRender calls into 1 rAF
    pipeline.requestRender();
    pipeline.requestRender();
    pipeline.requestRender();
    expect(env.rafQueue.size).toBe(1);
    env.flushRaf();
    expect(drawSceneOnContext).toHaveBeenCalledTimes(1);
    expect(drawSceneOnContext).toHaveBeenCalledWith(
      canvasCtx,
      expect.objectContaining({ pixelWidth: 400, pixelHeight: 300, dpr: 1, webglOverlayOnly: false })
    );

    // When GL canvas exists but getContext('webgl2') returns null, fallback to canvas2d even from default 'canvas2d'
    activeBackendMirror.value = 'canvas2d';
    const glFallbackPipeline = createRenderPipeline({
      ix: createInteractionState(),
      engineRef: shallowRef(engine),
      containerRef: ref<HTMLDivElement | null>({ clientWidth: 400, clientHeight: 300 } as HTMLDivElement),
      glCanvasRef: ref<HTMLCanvasElement | null>({
        getContext: () => null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as HTMLCanvasElement),
      canvasRef: ref<HTMLCanvasElement | null>({
        width: 0,
        height: 0,
        getContext: () => canvasCtx,
      } as unknown as HTMLCanvasElement),
      activeBackendMirror,
      cam: { tx: 0, ty: 0, zoom: 1 },
      initialRendererPref: 'webgl2',
      getFlowAnimation: () => null,
      getTelemetry: () => telemetry,
      drawSceneOnContext,
      drawDragDynamicOverlay: vi.fn(),
      emitBackendChange,
    });
    glFallbackPipeline.initOrSwitchBackend('webgl2');
    expect(emitBackendChange).toHaveBeenCalledWith({ kind: 'canvas2d', reason: 'webgl2-unavailable' });
    expect(telemetry.snapshot().counters.backendFallbackCount).toBe(2);

    pipeline.dispose();
    glFallbackPipeline.dispose();
  });

  it('starts flow loop after invalidateFlowCache detects new flowHighlight, caches C2D snapshot, and cancels all timers on dispose', () => {
    const env = setupDomStubs();
    const engine = createTopoEngine();
    const doc = makeGroupedDoc();
    doc.graph.nodes = Array.from({ length: C2D_AFFINE_CACHE_MIN_NODES }, (_, i) => ({
      id: `n${i}`,
      type: 'device',
      label: `N${i}`,
      groupId: null,
      attrs: {},
    }));
    doc.graph.edges = [];
    doc.views[VIEW_KEY_NONE]!.positions = Object.fromEntries(doc.graph.nodes.map((n, i) => [n.id, [i * 10, 0]]));
    engine.load(doc);

    const drawSceneOnContext = vi.fn();
    const canvasCtx = env.makeCanvasCtx();
    let flowActive = false;

    const pipeline = createRenderPipeline({
      ix: createInteractionState(),
      engineRef: shallowRef(engine),
      containerRef: ref<HTMLDivElement | null>({ clientWidth: 500, clientHeight: 400 } as HTMLDivElement),
      glCanvasRef: ref<HTMLCanvasElement | null>(null),
      canvasRef: ref<HTMLCanvasElement | null>({
        width: 500,
        height: 400,
        getContext: () => canvasCtx,
      } as unknown as HTMLCanvasElement),
      activeBackendMirror: shallowRef<'webgl2' | 'canvas2d'>('canvas2d'),
      cam: { tx: 0, ty: 0, zoom: 1 },
      initialRendererPref: 'canvas2d',
      getFlowAnimation: () => (flowActive ? { active: true, animated: true, steps: [], currentStep: -1 } : null),
      getViewProjection: () => resolveViewProjection({ tx: 0, ty: 0, zoom: 1 }, 500, 400, { pitchDeg: 0, yawDeg: 0 }),
      getTelemetry: () => new TelemetryCollector(),
      drawSceneOnContext,
      drawDragDynamicOverlay: vi.fn(),
      emitBackendChange: vi.fn(),
    });

    // No flow animation initially -> ensureFlowLoop does not schedule rAF
    pipeline.ensureFlowLoop();
    expect(env.rafQueue.size).toBe(0);

    // Render large static scene -> schedules C2D snapshot timer
    pipeline.renderScene();
    expect(env.timers.size).toBe(1);

    // invalidateC2dCache clears snapshot timer
    pipeline.invalidateC2dCache();
    expect(env.clearedTimers.length).toBeGreaterThanOrEqual(1);

    // Re-render and flush snapshot timer, then interact -> next frame uses affine cache drawImage
    pipeline.renderScene();
    env.flushTimers();
    drawSceneOnContext.mockClear();
    pipeline.markCameraInteracting();
    pipeline.renderScene();
    expect(drawSceneOnContext).not.toHaveBeenCalled();
    expect(canvasCtx.drawImage).toHaveBeenCalledTimes(1);

    // Persistent flow attr requires invalidateFlowCache before loop starts
    engine.transaction('enable flow highlight', (apply) => {
      apply({ op: 'node.update', id: 'n0', patch: { attrs: { flowHighlight: true } } });
    });
    pipeline.ensureFlowLoop();
    expect(env.rafQueue.size).toBe(0);
    pipeline.invalidateFlowCache();
    pipeline.ensureFlowLoop();
    expect(env.rafQueue.size).toBe(1);
    env.flushRaf();
    expect(pipeline.getFlowPhase()).toBeGreaterThanOrEqual(0);

    // dispose cancels outstanding timers & rAFs
    flowActive = true;
    const scope = effectScope();
    scope.run(() => {
      pipeline.dispose();
    });
    scope.stop();
    expect(env.cancelledRafs.length).toBeGreaterThan(0);
  });
});

describe('exports', () => {
  it('re-exports public composables, viewport, shortcut, and helper functions verbatim', () => {
    expect(vueExports.useTopoContext).toBe(useTopoContext);
    expect(vueExports.useTopoEngine).toBe(useTopoEngine);
    expect(vueExports.useTopoSelection).toBe(useTopoSelection);
    expect(vueExports.useTopoHistory).toBe(useTopoHistory);
    expect(vueExports.useTopoViewport).toBe(useTopoViewport);
    expect(vueExports.useTopoTheme).toBe(useTopoTheme);
    expect(vueExports.useTopoLenses).toBe(useTopoLenses);
    expect(vueExports.useTopoBackend).toBe(useTopoBackend);
    expect(vueExports.clampZoom).toBe(clampZoom);
    expect(vueExports.resolveShortcutAction).toBe(resolveShortcutAction);
    expect(typeof vueExports.resolveViewProjection).toBe('function');
    expect(typeof vueExports.normalizeMacroConstellationConfig).toBe('function');
    expect(typeof vueExports.normalizeLodThresholds).toBe('function');
  });
});
