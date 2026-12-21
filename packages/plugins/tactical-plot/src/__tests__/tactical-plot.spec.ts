import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine } from '@nova-cbb/topo-core';
import {
  computeAttackArrowControlPoint,
  createTacticalPlotController,
  createTacticalPlotPlugin,
  DEFAULT_TACTICAL_PLOT_EXTENSION_KEY,
  deserializeTacticalPlotsFromDoc,
  getDefaultTacticalLabel,
  getTacticalPlotBounds,
  getTacticalPlotHandles,
  hitTestTacticalPlots,
  renderTacticalPlots,
  renderTacticalPlotsToSvg,
  serializeTacticalPlotsToAttrValue,
  TACTICAL_PLOT_PLUGIN_NAME,
  translateTacticalPlot,
  updateTacticalPlotHandle,
  type TacticalCanvas2DLike,
  type TacticalPlotItem,
} from '../index';

function createMockCtx(): TacticalCanvas2DLike {
  const grad = { addColorStop: vi.fn() };
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 8 })),
    createLinearGradient: vi.fn(() => grad),
    setTransform: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    shadowColor: '',
    shadowBlur: 0,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  };
}

describe('@nova-cbb/topo-plugin-tactical-plot geometry, hollow hit-test & rendering', () => {
  const attackArrow: TacticalPlotItem = {
    id: 'p-attack',
    kind: 'attack-arrow',
    faction: 'red',
    points: [
      { x: 100, y: 100 },
      { x: 360, y: 200 },
    ],
    label: '红方突击路径',
    style: { animated: true },
  };

  const ellipseZone: TacticalPlotItem = {
    id: 'p-ellipse',
    kind: 'ellipse',
    faction: 'blue',
    points: [
      { x: 400, y: 100 },
      { x: 600, y: 260 },
    ],
    label: '蓝方防区',
    style: { dashed: true },
  };

  const rectZone: TacticalPlotItem = {
    id: 'p-rect',
    kind: 'rect',
    faction: 'blue',
    points: [
      { x: 100, y: 400 },
      { x: 400, y: 600 },
    ],
    label: '蓝方隔离防线',
  };

  const flagItem: TacticalPlotItem = {
    id: 'p-flag',
    kind: 'flag',
    faction: 'red',
    points: [{ x: 220, y: 340 }],
    label: '夺旗点',
    style: { animated: true },
  };

  const markerItem: TacticalPlotItem = {
    id: 'p-marker',
    kind: 'marker',
    faction: 'amber',
    points: [{ x: 520, y: 340 }],
    label: '突破点',
    style: { markerIcon: 'breach', animated: true },
  };

  it('computes bounds, handles, translation, and handle resize accurately', () => {
    const pc = computeAttackArrowControlPoint(attackArrow.points[0]!, attackArrow.points[1]!);
    expect(Number.isFinite(pc.x) && Number.isFinite(pc.y)).toBe(true);
    expect(getTacticalPlotHandles(attackArrow)).toHaveLength(2);
    expect(getTacticalPlotHandles(ellipseZone)).toHaveLength(4);
    expect(getTacticalPlotHandles({ ...ellipseZone, locked: true })).toHaveLength(0);

    const moved = translateTacticalPlot(flagItem, 30, -20);
    expect(moved.points[0]).toEqual({ x: 250, y: 320 });

    const resized = updateTacticalPlotHandle(ellipseZone, 2, { x: 640, y: 300 });
    expect(resized.points[1]).toEqual({ x: 640, y: 300 });
    expect(getTacticalPlotBounds(flagItem).width).toBeGreaterThan(20);
  });

  it('uses hollow border + label pill hit-testing on ellipse/rect so interior topology nodes are never blocked', () => {
    const plots = [attackArrow, ellipseZone, rectZone, flagItem, markerItem];

    // Hollow interior of ellipse (center 500, 180) and rect (center 250, 500) must NOT hit!
    expect(hitTestTacticalPlots({ x: 500, y: 180 }, 1, plots, null)).toBeNull();
    expect(hitTestTacticalPlots({ x: 250, y: 500 }, 1, plots, null)).toBeNull();

    // Ellipse right perimeter border (600, 180) and top label pill (500, 86) DO hit!
    expect(hitTestTacticalPlots({ x: 600, y: 180 }, 1, plots, null)).toEqual({
      plotId: 'p-ellipse',
      kind: 'body',
      handleIndex: -1,
    });
    expect(hitTestTacticalPlots({ x: 500, y: 86 }, 1, plots, null)?.plotId).toBe('p-ellipse');

    // Rect left border (100, 500) hits, handle (600, 260) on selected ellipse takes priority
    expect(hitTestTacticalPlots({ x: 100, y: 500 }, 1, plots, null)?.plotId).toBe('p-rect');
    expect(hitTestTacticalPlots({ x: 602, y: 258 }, 1, plots, 'p-ellipse')).toEqual({
      plotId: 'p-ellipse',
      kind: 'handle',
      handleIndex: 2,
    });
  });

  it('renders Canvas2D (2D & 2.5D upright billboard) and headless SVG cleanly', () => {
    const ctx = createMockCtx();
    const allPlots: TacticalPlotItem[] = [
      attackArrow,
      { id: 'p-arrow', kind: 'arrow', faction: 'blue', points: [{ x: 50, y: 40 }, { x: 200, y: 80 }], label: '直线箭头' },
      ellipseZone,
      rectZone,
      flagItem,
      markerItem,
      { id: 'p-freehand', kind: 'freehand', faction: 'neutral', points: [{ x: 10, y: 10 }, { x: 40, y: 25 }, { x: 70, y: 15 }] },
      { id: 'p-text', kind: 'text', faction: 'red', points: [{ x: 320, y: 460 }], label: '重点关注 <XSS>' },
    ];

    expect(() =>
      renderTacticalPlots({
        ctx,
        plots: allPlots,
        draft: { kind: 'attack-arrow', faction: 'red', points: [{ x: 0, y: 0 }, { x: 120, y: 80 }], label: '草稿' },
        selectedPlotId: 'p-ellipse',
        hoverPlotId: 'p-flag',
        zoom: 1,
        dpr: 2,
        flowPhase: 1.5,
        includeOverlays: true,
        isLightTheme: false,
        is25D: true,
        projectWorldToScreen: (wx, wy) => ({ x: wx, y: wy }),
      })
    ).not.toThrow();

    const svg = renderTacticalPlotsToSvg(allPlots, { isLightTheme: false });
    expect(svg).toContain('id="layer-tactical-plots"');
    expect(svg).toContain('&lt;XSS&gt;');
    expect(getDefaultTacticalLabel('flag', 'red')).toContain('红方');
  });
});

describe('@nova-cbb/topo-plugin-tactical-plot SPI, lock protection & chronological undo/redo', () => {
  it('mounts via PluginHost.canvasTools, protects locked plots from Delete, and interleaves Undo/Redo chronologically with engine.history', () => {
    const engine = createTopoEngine({
      plugins: [createTacticalPlotPlugin({ persistToDoc: false })],
    });
    const api = engine.plugins.getApi<ReturnType<ReturnType<typeof createTacticalPlotPlugin>['setup']>>(
      TACTICAL_PLOT_PLUGIN_NAME
    )!;
    const tool = engine.plugins.getCanvasTool('tactical-plot')!;
    expect(api).toBeDefined();
    expect(tool).toBeDefined();

    // T1: create transient tactical plot
    api.setPlots([
      { id: 'locked-flag', kind: 'flag', faction: 'red', points: [{ x: 80, y: 80 }], label: 'Locked', locked: true },
    ]);
    const t1PlotSeq = tool.getTransientHistoryState?.()!.topUndoSeq ?? 0;

    // T2: perform topology node transaction on engine
    engine.transaction('add-node', apply => {
      apply({ op: 'node.add', node: { id: 'n1', type: 'server', label: 'N1', groupId: null, attrs: {} } });
    });
    const t2EngineSeq = engine.history.topUndoSeq;
    expect(t2EngineSeq).toBeGreaterThan(t1PlotSeq);

    // Locked plot must refuse Delete shortcut and non-forced api.deletePlot
    api.setSelectedPlotId('locked-flag');
    const hostStub = {
      requestRender: vi.fn(),
      invalidateCache: vi.fn(),
      ensureAnimationLoop: vi.fn(),
      isReadonly: () => false,
      clearTopologySelection: vi.fn(),
      getZoom: () => 1,
      toWorld: (x: number, y: number) => ({ x, y }),
      projectWorldToScreen: (x: number, y: number) => ({ x, y }),
    };
    const consumed = tool.onKeyDown!(
      { key: 'Delete', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, isEditableTarget: false },
      hostStub
    );
    expect(consumed).toBe(true);
    expect(api.getPlots()).toHaveLength(1);
    expect(api.deletePlot('locked-flag')).toBe(false);
    expect(api.getPlots()).toHaveLength(1);

    // Locked plot allows click-through when underlyingTopologyHit is true
    const intercepted = tool.onPointerDown!(
      {
        world: { x: 80, y: 70 },
        screen: { x: 80, y: 70 },
        client: { x: 80, y: 70 },
        button: 0,
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        underlyingTopologyHit: true,
      },
      hostStub
    );
    expect(intercepted).toBe(false);

    engine.dispose();
  });

  it('persists into TopoDocument.extensions when enabled and strips on switch off', () => {
    const engine = createTopoEngine();
    let plots: readonly TacticalPlotItem[] = [];
    let persist = true;
    const ctrl = createTacticalPlotController({
      getEngine: () => engine,
      getPlots: () => plots,
      isPersistEnabled: () => persist,
      getExtensionKey: () => DEFAULT_TACTICAL_PLOT_EXTENSION_KEY,
      emitUpdatePlots: next => {
        plots = next;
      },
      invalidateC2dCache: vi.fn(),
      ensureFlowLoop: vi.fn(),
      requestRender: vi.fn(),
    });
    engine.events.on('change', () => ctrl.syncFromEngineDoc());

    const sampleFlag: TacticalPlotItem = {
      id: 'plot-flag-1',
      kind: 'flag',
      faction: 'red',
      points: [{ x: 120, y: 180 }],
      label: '红方夺旗点',
    };
    ctrl.commitPlots([sampleFlag], 'tacticalPlot.create');
    expect(engine.serialize().extensions?.[DEFAULT_TACTICAL_PLOT_EXTENSION_KEY]).toEqual(
      serializeTacticalPlotsToAttrValue([sampleFlag])
    );
    expect(deserializeTacticalPlotsFromDoc(engine.serialize())).toHaveLength(1);

    persist = false;
    ctrl.handlePersistSwitch(false);
    expect(engine.serialize().extensions?.[DEFAULT_TACTICAL_PLOT_EXTENSION_KEY]).toBeUndefined();
    expect(plots).toHaveLength(1);
    engine.dispose();
  });
});
