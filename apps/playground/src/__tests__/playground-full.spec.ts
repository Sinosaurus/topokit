import { computed, createRenderer, nextTick, ref, shallowRef } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createTopoEngine,
  createTopologyDiffPlugin,
  validateDocumentSemantic,
  VIEW_KEY_NONE,
  type ElementId,
  type TelemetrySnapshot,
  type TopoDocument,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { BUILTIN_STATUS_ICON_SET } from '@kaiyangjs/scene';
import { TACTICAL_PLOT_PLUGIN_NAME, type TacticalPlotPluginApi } from '@kaiyangjs/plugin-tactical-plot';
import { createV3CapabilitiesDemoDocument } from '../v3-capabilities-scenario';
import {
  createMacroConstellationDemoDocument,
  createMacroConstellationIconDemoDocument,
  iconLabelBelowPack,
} from '../macro-constellation-scenario';
import {
  createPlaygroundI18n,
  PLAYGROUND_EN_MESSAGES,
  PLAYGROUND_ZH_MESSAGES,
  resolveInitialPlaygroundLocale,
} from '../i18n';
import { useAppStageHelpers } from '../composables/useAppStageHelpers';
import { useTacticalPlotting } from '../composables/useTacticalPlotting';
import { useContextMenuActions } from '../composables/useContextMenuActions';
import { useGraphOperations } from '../composables/useGraphOperations';
import type { TopoViewExposed } from '../types';

function makeItNetEngine() {
  const engine = createTopoEngine({ domainPacks: [itNetPack], plugins: [createTopologyDiffPlugin()] });
  const doc = createItNetBaseDoc();
  engine.load(doc);
  return engine;
}

function createItNetBaseDoc(): TopoDocument {
  const doc = createTopoEngine({ domainPacks: [itNetPack] }).getDocument();
  doc.zoneDimensions = itNetPack.zoneDimensions ? [...itNetPack.zoneDimensions] : [];
  doc.groups = [
    {
      id: 'grp-core',
      parentId: null,
      label: 'Core Group',
      type: 'default-group',
      attrs: {},
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
    {
      id: 'grp-sub',
      parentId: 'grp-core',
      label: 'Nested Sub Group',
      type: 'default-group',
      attrs: {},
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
  ];
  doc.graph.nodes = [
    {
      id: 'sw-core-01',
      type: 'device-card',
      label: 'Core-SW-1',
      groupId: 'grp-core',
      attrs: { deviceType: 'switch', secZone: 'core', status: 'up', mgmtIp: '10.0.0.1' },
    },
    {
      id: 'srv-app-01',
      type: 'device-card',
      label: 'App-SRV-1',
      groupId: 'grp-sub',
      attrs: { deviceType: 'server', secZone: 'app', status: 'down', mgmtIp: '10.0.1.1' },
    },
    {
      id: 'srv-app-02',
      type: 'device-card',
      label: 'App-SRV-2',
      groupId: null,
      attrs: { deviceType: 'server', secZone: 'app', status: 'degraded', mgmtIp: '10.0.1.2' },
    },
    {
      id: 'fw-edge-01',
      type: 'device-card',
      label: 'Edge-FW-1',
      groupId: null,
      attrs: { deviceType: 'firewall', secZone: 'dmz', status: 'error', alarm: false, mgmtIp: '10.0.2.1' },
    },
    {
      id: 'rt-wan-01',
      type: 'device-card',
      label: 'WAN-RT-1',
      groupId: null,
      attrs: { deviceType: 'router', secZone: 'border', status: 'up', severity: 'critical', mgmtIp: '10.0.3.1' },
    },
  ];
  doc.graph.edges = [
    { id: 'e1', type: 'physical-link', source: 'sw-core-01', target: 'srv-app-01', directed: true, attrs: {} },
    { id: 'e2', type: 'logical-link', source: 'srv-app-01', target: 'srv-app-02', directed: true, attrs: {} },
    { id: 'e3', type: 'physical-link', source: 'fw-edge-01', target: 'sw-core-01', directed: true, attrs: {} },
  ];
  doc.views[VIEW_KEY_NONE]!.positions = {
    'sw-core-01': [100, 100],
    'srv-app-01': [300, 140],
    'srv-app-02': [520, 220],
    'fw-edge-01': [80, 320],
    'rt-wan-01': [680, 60],
  };
  return doc;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('v3-capabilities-scenario', () => {
  it('passes semantic validation and loads into engine with expected ports, rotations, group titleStyle, badges, dual labels, and valid statusIcons', () => {
    const doc = createV3CapabilitiesDemoDocument();
    const validation = validateDocumentSemantic(doc);
    expect(validation.ok).toBe(true);
    expect(validation.errors).toEqual([]);

    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    expect(() => engine.load(doc)).not.toThrow();

    expect(doc.id).toBe('demo-v3-capabilities');
    expect(doc.groups).toHaveLength(3);
    expect(doc.graph.nodes).toHaveLength(8);
    expect(doc.graph.edges).toHaveLength(9);

    // Ports referenced by edges must exist on their endpoint nodes
    const nodeById = new Map(doc.graph.nodes.map((n) => [n.id, n]));
    for (const edge of doc.graph.edges) {
      if (edge.sourcePort) {
        const srcPorts = nodeById.get(edge.source)?.ports ?? [];
        expect(srcPorts.some((p) => p.id === edge.sourcePort)).toBe(true);
      }
      if (edge.targetPort) {
        const tgtPorts = nodeById.get(edge.target)?.ports ?? [];
        expect(tgtPorts.some((p) => p.id === edge.targetPort)).toBe(true);
      }
    }

    // Specific node rotations
    expect(nodeById.get('v3-rot-fw')?.rotation).toBe(15);
    expect(nodeById.get('v3-app-2')?.rotation).toBe(-12);

    // Group titleStyle / flat title fields
    const leftGroup = doc.groups.find((g) => g.id === 'grp-v3-left')!;
    const rightGroup = doc.groups.find((g) => g.id === 'grp-v3-right')!;
    const bottomGroup = doc.groups.find((g) => g.id === 'grp-v3-bottom')!;
    expect(leftGroup.attrs.titleStyle).toEqual({
      position: 'left',
      writingMode: 'vertical-lr',
      wrap: true,
      fontSize: 12,
    });
    expect(rightGroup.attrs.titlePosition).toBe('right');
    expect(rightGroup.attrs.titleWritingMode).toBe('vertical-lr');
    expect(rightGroup.attrs.titleWrap).toBe(true);
    expect(bottomGroup.attrs.titleStyle).toEqual({
      position: 'bottom',
      writingMode: 'horizontal-tb',
      wrap: true,
      fontSize: 12,
    });

    // Semantic badges and explicit group badges
    expect(leftGroup.attrs.childrenCount).toBe(2);
    expect(leftGroup.attrs.markCount).toBe(5);
    expect(Array.isArray(rightGroup.attrs.badges)).toBe(true);
    expect((rightGroup.attrs.badges as unknown[]).length).toBe(3);

    // Dual / secondary edge labels
    const mainTrunk = doc.graph.edges.find((e) => e.id === 'v3-e-port-1')!;
    expect(mainTrunk.attrs.sourceLabel).toBe('GE0/1');
    expect(mainTrunk.attrs.targetLabel).toBe('ETH0');
    expect(mainTrunk.attrs.secondaryLabel).toBe('RTT 1.2ms');

    // Every statusIcon must be a valid BUILTIN_STATUS_ICON_SET key ('lock', never 'locked')
    const allStatusIcons: string[] = [];
    for (const g of doc.groups) {
      if (Array.isArray(g.attrs.statusIcons)) allStatusIcons.push(...(g.attrs.statusIcons as string[]));
    }
    for (const n of doc.graph.nodes) {
      if (Array.isArray(n.attrs.statusIcons)) allStatusIcons.push(...(n.attrs.statusIcons as string[]));
    }
    expect(allStatusIcons).toContain('lock');
    expect(allStatusIcons).not.toContain('locked');
    for (const icon of allStatusIcons) {
      expect(BUILTIN_STATUS_ICON_SET[icon]).toBeDefined();
    }
  });
});

describe('macro-constellation-scenario', () => {
  it('passes semantic validation with exact 18 clusters, 2038 nodes, tiny gateway fanout, and deterministic output', () => {
    const docA = createMacroConstellationDemoDocument();
    const docB = createMacroConstellationDemoDocument();

    const validation = validateDocumentSemantic(docA);
    expect(validation.ok).toBe(true);
    expect(validation.errors).toEqual([]);

    // Hand-summed cluster counts:
    // Row 0: 28+14+160+8 = 210
    // Row 1: 42+96+360+18+280 = 796
    // Row 2: 64+220+110+240+36 = 670
    // Row 3: 190+140+22+10 = 362
    // Total: 210 + 796 + 670 + 362 = 2038
    expect(docA.groups).toHaveLength(18);
    expect(docA.graph.nodes).toHaveLength(2038);
    expect(docA.graph.edges.length).toBeGreaterThan(2500);

    // Extreme small cluster mc-grp-0-3 has exactly 8 nodes and 60+ cross-cluster edges
    const tinyNodes = new Set(docA.graph.nodes.filter((n) => n.groupId === 'mc-grp-0-3').map((n) => n.id));
    expect(tinyNodes.size).toBe(8);
    const crossEdges = docA.graph.edges.filter((e) => {
      const sIn = tinyNodes.has(e.source);
      const tIn = tinyNodes.has(e.target);
      return sIn !== tIn;
    });
    expect(crossEdges.length).toBeGreaterThanOrEqual(60);

    // Alert distribution has both critical/down and warning/degraded nodes
    const criticalCount = docA.graph.nodes.filter((n) => n.attrs.severity === 'critical').length;
    const warningCount = docA.graph.nodes.filter((n) => n.attrs.severity === 'warning').length;
    expect(criticalCount).toBeGreaterThanOrEqual(6);
    expect(warningCount).toBeGreaterThanOrEqual(18);

    // Determinism across repeated calls
    expect(docA.views[VIEW_KEY_NONE]!.positions).toEqual(docB.views[VIEW_KEY_NONE]!.positions);
    expect(docA.graph.nodes.map((n) => n.id)).toEqual(docB.graph.nodes.map((n) => n.id));
    expect(docA.graph.edges.length).toBe(docB.graph.edges.length);
  });

  it('builds icon-circle variant passing semantic validation with icon-label-below node type', () => {
    const iconDoc = createMacroConstellationIconDemoDocument();
    expect(validateDocumentSemantic(iconDoc).ok).toBe(true);
    expect(iconDoc.id).toBe('demo-macro-constellation-icon');
    expect(iconDoc.graph.nodes).toHaveLength(2038);
    expect(iconDoc.graph.nodes.every((n) => n.type === 'icon-label-below')).toBe(true);
    expect(iconLabelBelowPack.nodeTemplates?.[0]?.type).toBe('icon-label-below');
  });
});

describe('playground i18n', () => {
  it('maintains exact key parity between zh-CN and en-US dictionaries', () => {
    const zhKeys = Object.keys(PLAYGROUND_ZH_MESSAGES).sort();
    const enKeys = Object.keys(PLAYGROUND_EN_MESSAGES).sort();
    expect(zhKeys).toEqual(enKeys);
  });

  it('switches locales, interpolates params, and falls back to raw key when missing', () => {
    const i18n = createPlaygroundI18n('zh-CN');
    expect(i18n.getLocale()).toBe('zh-CN');
    expect(i18n.t('toolbar.focusMode')).toBe('焦点隔离');
    expect(i18n.t('flow.label', { cur: 2, total: 5 })).toBe('流转 2/5');
    expect(i18n.t('stage.macroLabel', { tier: 'L0', groups: 18 })).toBe('宏观星图 · L0 · 18 簇');
    expect(i18n.t('nonexistent.missing.key')).toBe('nonexistent.missing.key');

    i18n.setLocale('en-US');
    expect(i18n.getLocale()).toBe('en-US');
    expect(i18n.t('toolbar.focusMode')).toBe('Focus');
    expect(i18n.t('flow.label', { cur: 2, total: 5 })).toBe('Flow 2/5');
    expect(i18n.t('nonexistent.missing.key')).toBe('nonexistent.missing.key');
  });

  it('resolves default locale to zh-CN in zero-DOM Node runtime', () => {
    expect(resolveInitialPlaygroundLocale()).toBe('zh-CN');
  });
});

describe('useAppStageHelpers', () => {
  it('tracks hiddenElementsCount and restores all hidden elements unless readonly', () => {
    const engine = makeItNetEngine();
    const engineInstance = shallowRef<TopoEngineInstance | null>(engine);
    const revisionTick = ref(0);
    const isReadonly = ref(false);
    const flashToast = vi.fn();

    const helpers = useAppStageHelpers({
      engineInstance,
      topoViewRef: ref(null),
      selectedIds: shallowRef([]),
      revisionTick,
      isReadonly,
      macroConstellation: ref(false),
      viewMode: ref('2d'),
      showView3dControls: ref(false),
      flashToast,
    });

    expect(helpers.hiddenElementsCount.value).toBe(0);
    engine.visibility.hide(['srv-app-01', 'grp-sub']);
    revisionTick.value += 1;
    expect(helpers.hiddenElementsCount.value).toBe(2);

    // Readonly blocks showAll
    isReadonly.value = true;
    helpers.handleShowAllHidden();
    expect(helpers.hiddenElementsCount.value).toBe(2);

    // Writable restores all
    isReadonly.value = false;
    helpers.handleShowAllHidden();
    expect(helpers.hiddenElementsCount.value).toBe(0);
    expect(flashToast).toHaveBeenCalledTimes(1);

    // Null engine guard
    engineInstance.value = null;
    revisionTick.value += 1;
    expect(helpers.hiddenElementsCount.value).toBe(0);
  });

  it('collects macro alert nodes (down/error/critical/alarm) and cycles focus cursor', () => {
    const engine = makeItNetEngine();
    const exitDrillDown = vi.fn();
    const focusNode = vi.fn();
    const selectedIds = shallowRef<readonly ElementId[]>([]);
    const macroConstellation = ref(false);
    const flashToast = vi.fn();

    const helpers = useAppStageHelpers({
      engineInstance: shallowRef(engine),
      topoViewRef: ref({ exitDrillDown, focusNode } as unknown as TopoViewExposed),
      selectedIds,
      revisionTick: ref(0),
      isReadonly: ref(false),
      macroConstellation,
      viewMode: ref('2d'),
      showView3dControls: ref(false),
      flashToast,
    });

    // Disabled when macroConstellation is false
    expect(helpers.macroAlertIds.value).toEqual([]);
    helpers.focusNextMacroAlert();
    expect(focusNode).not.toHaveBeenCalled();

    // Enabled collects srv-app-01 (down), fw-edge-01 (error), rt-wan-01 (critical)
    macroConstellation.value = true;
    expect(helpers.macroAlertIds.value).toEqual(['srv-app-01', 'fw-edge-01', 'rt-wan-01']);

    helpers.focusNextMacroAlert();
    expect(selectedIds.value).toEqual(['srv-app-01']);
    expect(exitDrillDown).toHaveBeenCalledTimes(1);
    expect(focusNode).toHaveBeenLastCalledWith('srv-app-01', 1.12, { animate: true, durationMs: 380 });

    helpers.focusNextMacroAlert();
    expect(selectedIds.value).toEqual(['fw-edge-01']);

    helpers.focusNextMacroAlert();
    expect(selectedIds.value).toEqual(['rt-wan-01']);

    // Wraps back to first alert
    helpers.focusNextMacroAlert();
    expect(selectedIds.value).toEqual(['srv-app-01']);
  });

  it('toggles viewMode between 2d and 2.5d along with showView3dControls', () => {
    const viewMode = ref<'2d' | '2.5d'>('2d');
    const showView3dControls = ref(false);
    const helpers = useAppStageHelpers({
      engineInstance: shallowRef(null),
      topoViewRef: ref(null),
      selectedIds: shallowRef([]),
      revisionTick: ref(0),
      isReadonly: ref(false),
      macroConstellation: ref(false),
      viewMode,
      showView3dControls,
      flashToast: vi.fn(),
    });

    helpers.toggleViewMode25D();
    expect(viewMode.value).toBe('2.5d');
    expect(showView3dControls.value).toBe(true);

    helpers.toggleViewMode25D();
    expect(viewMode.value).toBe('2d');
    expect(showView3dControls.value).toBe(false);
  });
});

describe('useTacticalPlotting', () => {
  it('syncs plugin state, tools, factions, defaults, persistence, preset, and undo/redo', async () => {
    const engineInstance = shallowRef<TopoEngineInstance | null>(null);
    const locale = ref<'zh-CN' | 'en-US'>('zh-CN');
    const flashToast = vi.fn();

    let tp!: ReturnType<typeof useTacticalPlotting>;
    const renderer = createRenderer<Record<string, unknown>, Record<string, unknown>>({
      createElement: () => ({}),
      createText: () => ({}),
      createComment: () => ({}),
      setText: () => {},
      setElementText: () => {},
      insert: () => {},
      remove: () => {},
      parentNode: () => null,
      nextSibling: () => null,
      patchProp: () => {},
    });
    const app = renderer.createApp({
      setup() {
        tp = useTacticalPlotting({ engineInstance, locale, flashToast });
        return () => null;
      },
    });
    app.mount({});
    try {
      const engine = createTopoEngine({ domainPacks: [itNetPack], plugins: [tp.tacticalPlotPlugin] });
      engine.load(createItNetBaseDoc());
      engineInstance.value = engine;
      await nextTick();

      const api = engine.plugins.getApi<TacticalPlotPluginApi>(TACTICAL_PLOT_PLUGIN_NAME)!;
      expect(api).toBeDefined();

      // Open dock, pick marker tool & switch faction to confirm marker icon auto-mapping
      tp.toggleTacticalDock();
      expect(tp.showTacticalDock.value).toBe(true);
      tp.selectPlotTool('marker');
      expect(tp.tacticalTool.value).toBe('marker');
      expect(tp.defaultMarkerIcon.value).toBe('target');

      tp.setFaction('blue');
      expect(tp.tacticalFaction.value).toBe('blue');
      expect(tp.defaultMarkerIcon.value).toBe('shield');

      tp.setFaction('amber');
      expect(tp.defaultMarkerIcon.value).toBe('breach');

      // Toggle same tool off
      tp.selectPlotTool('marker');
      expect(tp.tacticalTool.value).toBeNull();

      // Sync default dashed/animated to plugin state
      tp.defaultDashed.value = true;
      tp.defaultAnimated.value = false;
      await nextTick();

      // Persistence toggle
      expect(tp.persistTacticalPlots.value).toBe(false);
      tp.togglePersistTacticalPlots();
      expect(tp.persistTacticalPlots.value).toBe(true);
      expect(api.getState().persistToDoc).toBe(true);

      // Load preset in English locale
      locale.value = 'en-US';
      tp.loadRedBlueDemoPreset();
      expect(tp.tacticalPlots.value).toHaveLength(8);
      expect(tp.tacticalPlots.value[0]?.label).toBe('Red Breach / Compromised Zone');

      // Select, update, lock, refuse delete when locked, unlock and delete
      const firstId = tp.tacticalPlots.value[0]!.id;
      api.setSelectedPlotId(firstId);
      expect(tp.selectedPlot.value?.id).toBe(firstId);
      tp.updateSelectedPlot((prev) => ({ ...prev, locked: true, label: 'Locked Zone' }));
      expect(tp.selectedPlot.value?.label).toBe('Locked Zone');
      tp.deleteSelectedPlot();
      expect(tp.tacticalPlots.value).toHaveLength(8);
      expect(flashToast).toHaveBeenCalledWith('Plot is locked. Unlock it before deleting.');

      tp.updateSelectedPlot((prev) => ({ ...prev, locked: false }));
      tp.deleteSelectedPlot();
      expect(tp.tacticalPlots.value).toHaveLength(7);

      // Undo / redo & clear
      tp.undoPlot();
      expect(tp.tacticalPlots.value).toHaveLength(8);
      tp.redoPlot();
      expect(tp.tacticalPlots.value).toHaveLength(7);
      tp.clearAllPlots();
      expect(tp.tacticalPlots.value).toHaveLength(0);

      // Closing dock clears active tool
      tp.selectPlotTool('rect');
      tp.toggleTacticalDock();
      expect(tp.showTacticalDock.value).toBe(false);
      expect(tp.tacticalTool.value).toBeNull();

      engine.dispose();
    } finally {
      app.unmount();
    }
  });
});

describe('useContextMenuActions', () => {
  function setupCtx(opts?: { readonly?: boolean }) {
    const engine = makeItNetEngine();
    const engineInstance = shallowRef<TopoEngineInstance | null>(engine);
    const selectedIds = shallowRef<readonly ElementId[]>([]);
    const selectedNodeIds = computed(() => selectedIds.value.filter((id) => Boolean(engine.state.getNode(id))));
    const revisionTick = ref(0);
    const isReadonly = ref(opts?.readonly ?? false);
    const canUndo = ref(false);
    const canRedo = ref(false);
    const flashToast = vi.fn();
    let seq = 1;
    const topoViewRef = ref<TopoViewExposed | null>({
      fitView: vi.fn(),
      openContextMenuAt: vi.fn(),
      drillDownGroup: vi.fn(),
      bindGroupByBounds: vi.fn(() => ({ added: ['srv-app-02'], removed: [] })),
      unbindAllGroupMembers: vi.fn(),
      drillDownGroupId: null,
    } as unknown as TopoViewExposed);
    const handleUndo = vi.fn(() => engine.history.undo());
    const handleRedo = vi.fn(() => engine.history.redo());
    const handleRunNHop = vi.fn();
    const startFlowAnimation = vi.fn();
    const handleRunSelectionLayout = vi.fn();
    const handleRunIncrementalLayout = vi.fn();
    const handleDetachFromGroup = vi.fn();
    const handleCreateGroup = vi.fn();
    const handleApplyEdgeStyle = vi.fn();

    const ctx = useContextMenuActions({
      engineInstance,
      topoViewRef,
      selectedIds,
      selectedNodeIds,
      edgeAnchorMode: ref<'edge' | 'center'>('edge'),
      canUndo,
      canRedo,
      isReadonly,
      revisionTick,
      nextDynamicIndex: () => seq++,
      t: (k) => k,
      flashToast,
      handleUndo,
      handleRedo,
      handleRunNHop,
      startFlowAnimation,
      handleRunSelectionLayout,
      handleRunIncrementalLayout,
      handleDetachFromGroup,
      handleCreateGroup,
      handleApplyEdgeStyle,
    });
    return {
      engine,
      selectedIds,
      revisionTick,
      isReadonly,
      flashToast,
      topoViewRef,
      handleApplyEdgeStyle,
      ctx,
    };
  }

  it('opens node menu and runs style, pin, rename, duplicate, align, distribute, hide, delete with undo', () => {
    vi.stubGlobal('window', { prompt: vi.fn(() => 'Renamed-Core') });
    const { engine, selectedIds, ctx } = setupCtx();

    ctx.onCanvasContextMenu({
      target: { kind: 'node', id: 'sw-core-01', world: { x: 100, y: 100 } },
      world: { x: 100, y: 100 },
      screen: { x: 100, y: 100 },
      client: { x: 100, y: 100 },
    });
    expect(ctx.ctxMenu.value.visible).toBe(true);
    expect(ctx.ctxMenu.value.kind).toBe('node');
    expect(ctx.ctxMenu.value.targetLabel).toBe('Core-SW-1');

    // Rename & undo
    ctx.handleContextMenuAction({ action: 'node.rename' });
    expect(engine.state.getNode('sw-core-01')?.label).toBe('Renamed-Core');
    engine.history.undo();
    expect(engine.state.getNode('sw-core-01')?.label).toBe('Core-SW-1');

    // Style override & reset
    ctx.handleContextMenuAction({ action: 'node.fill', value: '#123456' });
    ctx.handleContextMenuAction({ action: 'node.stroke', value: '#654321' });
    ctx.handleContextMenuAction({ action: 'node.strokeWidth', value: 3 });
    expect(engine.getDocument().styles.overrides['sw-core-01']?.fill).toEqual({ literal: '#123456' });
    ctx.handleContextMenuAction({ action: 'style.reset' });
    expect(engine.getDocument().styles.overrides['sw-core-01']).toBeUndefined();

    // Pin toggle & undo
    ctx.handleContextMenuAction({ action: 'node.togglePin' });
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.pinned['sw-core-01']).toMatchObject({
      kind: 'hard',
      source: 'user',
    });
    engine.history.undo();
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.pinned['sw-core-01']).toBeUndefined();

    // Duplicate creates copy offset by (+40, +40)
    ctx.handleContextMenuAction({ action: 'node.duplicate' });
    const copyId = 'sw-core-01-copy-1';
    expect(engine.state.getNode(copyId)?.label).toBe('Core-SW-1 (副本)');
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions[copyId]).toEqual([140, 140]);

    // Align left & distribute horizontally across 3 nodes
    selectedIds.value = ['sw-core-01', 'srv-app-01', 'srv-app-02'];
    ctx.handleContextMenuAction({ action: 'node.align', value: 'left' });
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions['srv-app-01']![0]).toBe(100);
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions['srv-app-02']![0]).toBe(100);

    // Move to different positions then distribute h
    engine.execute('node.setPosition', {
      positions: [
        { id: 'sw-core-01', value: [0, 100] },
        { id: 'srv-app-01', value: [40, 140] },
        { id: 'srv-app-02', value: [200, 220] },
      ],
    });
    ctx.handleContextMenuAction({ action: 'node.distribute', value: 'h' });
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions['srv-app-01']![0]).toBe(100);

    // Toggle flow highlight & fixed LOD
    ctx.handleContextMenuAction({ action: 'node.toggleFlowHighlight' });
    expect(engine.state.getNode('sw-core-01')?.attrs.flowHighlight).toBe(true);
    ctx.handleContextMenuAction({ action: 'node.toggleFixedLod' });
    expect(engine.state.getNode('sw-core-01')?.attrs.fixedLod).toBe(true);

    // Hide & delete node
    selectedIds.value = ['srv-app-02'];
    ctx.handleContextMenuAction({ action: 'node.hide' });
    expect(engine.visibility.getHiddenIds().nodes).toContain('srv-app-02');
    ctx.handleContextMenuAction({ action: 'node.delete' });
    expect(engine.state.getNode('srv-app-02')).toBeUndefined();
    engine.history.undo();
    expect(engine.state.getNode('srv-app-02')).toBeDefined();
  });

  it('handles edge menu actions (hides in readonly without plugin items) and group/canvas actions', () => {
    vi.stubGlobal('window', { prompt: vi.fn(() => '100G-Link') });
    const { engine, isReadonly, topoViewRef, handleApplyEdgeStyle, ctx } = setupCtx({ readonly: true });

    // Edge menu stays closed in readonly mode when no plugin items exist
    ctx.onCanvasContextMenu({
      target: { kind: 'edge', id: 'e1', world: { x: 200, y: 120 } },
      world: { x: 200, y: 120 },
      screen: { x: 200, y: 120 },
      client: { x: 200, y: 120 },
    });
    expect(ctx.ctxMenu.value.visible).toBe(false);

    isReadonly.value = false;
    ctx.onCanvasContextMenu({
      target: { kind: 'edge', id: 'e1', world: { x: 200, y: 120 } },
      world: { x: 200, y: 120 },
      screen: { x: 200, y: 120 },
      client: { x: 200, y: 120 },
    });
    expect(ctx.ctxMenu.value.visible).toBe(true);
    expect(ctx.ctxMenu.value.kind).toBe('edge');

    ctx.handleContextMenuAction({ action: 'edge.mode', value: 'orthogonal' });
    expect(handleApplyEdgeStyle).toHaveBeenCalledWith('orthogonal');
    ctx.handleContextMenuAction({ action: 'edge.color', value: '#ff0000' });
    ctx.handleContextMenuAction({ action: 'edge.width', value: 4 });
    ctx.handleContextMenuAction({ action: 'edge.dash', value: '6,4' });
    ctx.handleContextMenuAction({ action: 'edge.arrow', value: 'both' });
    expect(engine.getDocument().styles.overrides.e1?.arrowSource).toEqual({ literal: 'triangle' });
    expect(engine.getDocument().styles.overrides.e1?.arrowTarget).toEqual({ literal: 'triangle' });

    ctx.handleContextMenuAction({ action: 'edge.anchorMode', value: 'center' });
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.edgeRoutes?.e1?.anchorMode).toBe('center');
    ctx.handleContextMenuAction({ action: 'edge.rename' });
    expect(engine.state.getEdge('e1')?.label).toBe('100G-Link');
    ctx.handleContextMenuAction({ action: 'edge.addBend' });
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.edgeRoutes?.e1?.mode).toBe('manual-bends');
    ctx.handleContextMenuAction({ action: 'edge.resetRoute' });
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.edgeRoutes?.e1).toBeUndefined();

    // Group menu actions
    ctx.onCanvasContextMenu({
      target: { kind: 'group', id: 'grp-sub', world: { x: 300, y: 140 } },
      world: { x: 300, y: 140 },
      screen: { x: 300, y: 140 },
      client: { x: 300, y: 140 },
    });
    expect(ctx.ctxMenu.value.kind).toBe('group');
    expect(ctx.ctxMenu.value.hasParentGroup).toBe(true);
    ctx.handleContextMenuAction({ action: 'group.theme', value: 'rgba(1,2,3,0.1)|#010203' });
    expect(engine.getDocument().styles.overrides['grp-sub']?.stroke).toEqual({ literal: '#010203' });
    ctx.handleContextMenuAction({ action: 'group.toggleCollapse' });
    expect(engine.groups.getPhase('grp-sub').phase).toBe('collapsed');
    ctx.handleContextMenuAction({ action: 'group.bindByBounds', value: 'bind' });
    expect(topoViewRef.value?.bindGroupByBounds).toHaveBeenCalledWith('grp-sub', 'bind');
    ctx.handleContextMenuAction({ action: 'group.detachParent' });
    expect(engine.state.getGroup('grp-sub')?.parentId).toBeNull();
    ctx.handleContextMenuAction({ action: 'group.dissolve' });
    expect(engine.state.getGroup('grp-sub')).toBeUndefined();

    // Canvas menu actions
    ctx.onCanvasContextMenu({
      target: { kind: 'canvas', id: null, world: { x: 420, y: 310 } },
      world: { x: 420, y: 310 },
      screen: { x: 420, y: 310 },
      client: { x: 420, y: 310 },
    });
    expect(ctx.ctxMenu.value.kind).toBe('canvas');
    ctx.handleContextMenuAction({ action: 'canvas.addNode' });
    expect(engine.state.getNode('node-custom-1')).toBeDefined();
    ctx.handleContextMenuAction({ action: 'canvas.addGroup' });
    expect(engine.state.getGroup('group-custom-2')).toBeDefined();
    ctx.handleContextMenuAction({ action: 'canvas.toggleGridSnap' });
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.settings.snapToGrid).toBe(true);
    ctx.handleContextMenuAction({ action: 'canvas.fitView' });
    expect(topoViewRef.value?.fitView).toHaveBeenCalledTimes(1);
  });
});

describe('useGraphOperations', () => {
  function setupGraphOps() {
    const engine = makeItNetEngine();
    const selectedIds = shallowRef<readonly ElementId[]>([]);
    const selectedNodeIds = computed(() => selectedIds.value.filter((id) => Boolean(engine.state.getNode(id))));
    const selectedEdgeIds = computed(() => selectedIds.value.filter((id) => Boolean(engine.state.getEdge(id))));
    const isReadonly = ref(false);
    const zoneDim = ref<string | null>(null);
    const edgeAnchorMode = ref<'edge' | 'center'>('edge');
    const exportScale = ref(2);
    const revisionTick = ref(0);
    const telemetrySnap = shallowRef<TelemetrySnapshot | null>(null);
    const flashToast = vi.fn();
    let seq = 1;

    const fakePng = {
      png: new Uint8Array([137, 80, 78, 71]),
      plan: { width: 800, height: 600, effectiveScale: 2, dpi: 192, clamped: false },
      bandCount: 2,
      tileCount: 2,
    };
    const fitView = vi.fn();
    const exportFullGraphPng = vi.fn(async () => fakePng);
    const getTelemetrySnapshot = vi.fn(() => ({ frameMs: { p50: 4, p95: 8 } }) as unknown as TelemetrySnapshot);

    const ops = useGraphOperations({
      engineInstance: shallowRef(engine),
      topoViewRef: ref({ fitView, exportFullGraphPng, getTelemetrySnapshot } as unknown as TopoViewExposed),
      selectedIds,
      selectedNodeIds,
      selectedEdgeIds,
      isReadonly,
      zoneDim,
      edgeAnchorMode,
      exportScale,
      revisionTick,
      telemetrySnap,
      nextDynamicIndex: () => seq++,
      flashToast,
    });

    return { engine, selectedIds, isReadonly, zoneDim, edgeAnchorMode, telemetrySnap, flashToast, fitView, ops };
  }

  it('toggles anchor mode, applies global & selection layouts, and respects readonly guard', () => {
    vi.stubGlobal('window', { setTimeout: vi.fn((cb: () => void) => (cb(), 1)) });
    const { engine, selectedIds, isReadonly, edgeAnchorMode, fitView, flashToast, ops } = setupGraphOps();

    ops.toggleEdgeAnchorMode();
    expect(edgeAnchorMode.value).toBe('center');
    ops.toggleEdgeAnchorMode();
    expect(edgeAnchorMode.value).toBe('edge');

    const beforePos = { ...engine.getDocument().views[VIEW_KEY_NONE]!.positions };
    isReadonly.value = true;
    ops.handleRunLayout('grid');
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions).toEqual(beforePos);

    isReadonly.value = false;
    ops.handleRunLayout('grid');
    expect(ops.selectedLayout.value).toBe('grid');
    expect(fitView).toHaveBeenCalledTimes(1);

    // Selection layout requires >= 2 nodes
    selectedIds.value = ['sw-core-01'];
    ops.handleRunSelectionLayout('circular');
    expect(flashToast).toHaveBeenCalledWith(expect.stringContaining('至少 2 个节点'));

    // With 2 selected nodes, unselected node position must remain untouched
    const fixedBefore = engine.getDocument().views[VIEW_KEY_NONE]!.positions['rt-wan-01'];
    selectedIds.value = ['srv-app-01', 'srv-app-02'];
    ops.handleRunSelectionLayout('grid');
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions['rt-wan-01']).toEqual(fixedBefore);
  });

  it('runs incremental add, private AI layout DSL, grouping, edge style presets, and SVG/PNG exports', async () => {
    const click = vi.fn();
    vi.stubGlobal('window', { setTimeout: vi.fn((cb: () => void) => (cb(), 1)) });
    vi.stubGlobal('document', { createElement: vi.fn(() => ({ click, href: '', download: '' })) });
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const { engine, selectedIds, zoneDim, telemetrySnap, ops } = setupGraphOps();
    const initialCount = engine.getDocument().graph.nodes.length;
    const swBefore = [...engine.getDocument().views[VIEW_KEY_NONE]!.positions['sw-core-01']!];

    ops.handleDemoIncrementalAdd();
    expect(engine.getDocument().graph.nodes).toHaveLength(initialCount + 3);
    expect(engine.getDocument().views[VIEW_KEY_NONE]!.positions['sw-core-01']).toEqual(swBefore);

    // AI layout switches dimension to securityDomain
    ops.handleSimulatePrivateAiLayout();
    expect(zoneDim.value).toBe('securityDomain');

    // Group creation, collapse/expand all, detach preserving empty group frame
    selectedIds.value = ['srv-app-02', 'fw-edge-01'];
    ops.handleCreateGroup();
    const newGroupId = selectedIds.value[0]!;
    expect(engine.state.getGroup(newGroupId)).toBeDefined();

    ops.handleToggleAllGroups(true);
    expect(engine.groups.getPhase(newGroupId).phase).toBe('collapsed');
    ops.handleToggleAllGroups(false);
    expect(engine.groups.getPhase(newGroupId).phase).toBe('expanded');

    selectedIds.value = ['srv-app-02', 'fw-edge-01'];
    ops.handleDetachFromGroup();
    expect(engine.state.getNode('srv-app-02')?.groupId).toBeNull();
    expect(engine.getDocument().views[engine.state.activeView]?.groupFrames?.[newGroupId]).toBeDefined();

    // Edge style presets
    selectedIds.value = ['e1'];
    ops.handleApplyEdgeStyle('straight');
    expect(engine.getDocument().views[engine.state.activeView]?.edgeRoutes?.e1?.mode).toBe('straight');
    ops.handleApplyEdgeStyle('orthogonal');
    expect(engine.getDocument().views[engine.state.activeView]?.edgeRoutes?.e1?.mode).toBe('orthogonal');
    ops.handleApplyEdgeStyle('sharp-polyline');
    expect(engine.getDocument().views[engine.state.activeView]?.edgeRoutes?.e1?.mode).toBe('manual-bends');
    ops.handleApplyEdgeStyle('auto-curve');
    expect(engine.getDocument().views[engine.state.activeView]?.edgeRoutes?.e1).toBeUndefined();

    // Inject alarm device adds 1 node + 2 edges
    const beforeNodes = engine.getDocument().graph.nodes.length;
    const beforeEdges = engine.getDocument().graph.edges.length;
    ops.handleInjectAlarmDevice();
    expect(engine.getDocument().graph.nodes).toHaveLength(beforeNodes + 1);
    expect(engine.getDocument().graph.edges).toHaveLength(beforeEdges + 2);

    // SVG & PNG exports trigger download and record telemetry snapshot
    await ops.handleExportSvg();
    expect(click).toHaveBeenCalledTimes(1);
    await ops.handleExportPng();
    expect(click).toHaveBeenCalledTimes(2);
    expect(createUrlSpy).toHaveBeenCalledTimes(2);
    expect(revokeUrlSpy).toHaveBeenCalledTimes(2);
    expect(telemetrySnap.value).toBeTruthy();
  });
});
