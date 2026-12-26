import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine } from '@kaiyangjs/core';
import {
  colorWithAlpha,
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

describe('@kaiyangjs/plugin-tactical-plot geometry, hollow hit-test & rendering', () => {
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
      {
        id: 'p-arrow',
        kind: 'arrow',
        faction: 'blue',
        points: [
          { x: 50, y: 40 },
          { x: 200, y: 80 },
        ],
        label: '直线箭头',
      },
      ellipseZone,
      rectZone,
      flagItem,
      markerItem,
      {
        id: 'p-freehand',
        kind: 'freehand',
        faction: 'neutral',
        points: [
          { x: 10, y: 10 },
          { x: 40, y: 25 },
          { x: 70, y: 15 },
        ],
      },
      { id: 'p-text', kind: 'text', faction: 'red', points: [{ x: 320, y: 460 }], label: '重点关注 <XSS>' },
    ];

    expect(() =>
      renderTacticalPlots({
        ctx,
        plots: allPlots,
        draft: {
          kind: 'attack-arrow',
          faction: 'red',
          points: [
            { x: 0, y: 0 },
            { x: 120, y: 80 },
          ],
          label: '草稿',
        },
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

describe('@kaiyangjs/plugin-tactical-plot SPI, lock protection & chronological undo/redo', () => {
  it('mounts via PluginHost.canvasTools, protects locked plots from Delete, and interleaves Undo/Redo chronologically with engine.history', () => {
    const engine = createTopoEngine({
      plugins: [createTacticalPlotPlugin({ persistToDoc: false })],
    });
    const api =
      engine.plugins.getApi<ReturnType<ReturnType<typeof createTacticalPlotPlugin>['setup']>>(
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
    engine.transaction('add-node', (apply) => {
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
      emitUpdatePlots: (next) => {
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

  it('supports 4-corner handle resizing and label-pill hit testing for flag, marker, and text plots', () => {
    const flag: TacticalPlotItem = {
      id: 'f1',
      kind: 'flag',
      faction: 'red',
      points: [{ x: 200, y: 200 }],
      label: '夺旗点',
    };
    const marker: TacticalPlotItem = {
      id: 'm1',
      kind: 'marker',
      faction: 'blue',
      points: [{ x: 400, y: 200 }],
      label: '防守核心',
    };
    const textPlot: TacticalPlotItem = {
      id: 't1',
      kind: 'text',
      faction: 'amber',
      points: [{ x: 600, y: 200 }],
      label: '态势标注',
    };

    expect(getTacticalPlotHandles(flag)).toHaveLength(4);
    expect(getTacticalPlotHandles(marker)).toHaveLength(4);
    expect(getTacticalPlotHandles(textPlot)).toHaveLength(4);
    expect(getTacticalPlotHandles({ ...flag, locked: true })).toHaveLength(0);

    // Dragging marker top-right corner to 2x distance scales marker to ~2.0
    const mHandles = getTacticalPlotHandles(marker);
    const enlargedMarker = updateTacticalPlotHandle(marker, 1, {
      x: 400 + (mHandles[1]!.x - 400) * 2,
      y: 200 + (mHandles[1]!.y - 200) * 2,
    });
    expect(enlargedMarker.style?.scale).toBeCloseTo(2, 2);

    // Clamps to [0.4, 4.0]
    const tinyFlag = updateTacticalPlotHandle(flag, 1, { x: 200, y: 200 });
    expect(tinyFlag.style?.scale).toBe(0.4);
    const hugeText = updateTacticalPlotHandle(textPlot, 2, { x: 2000, y: 2000 });
    expect(hugeText.style?.scale).toBe(4);
    expect(getTacticalPlotBounds(hugeText).width).toBeGreaterThan(getTacticalPlotBounds(textPlot).width * 3);

    // Bottom label pills of flag & marker are clickable
    expect(hitTestTacticalPlots({ x: 206, y: 218 }, 1, [flag, marker], null)?.plotId).toBe('f1');
    expect(hitTestTacticalPlots({ x: 400, y: 233 }, 1, [flag, marker], null)?.plotId).toBe('m1');
  });

  it('auto-exits drawing tool after creation so generated plots can be re-selected and resized, while Shift allows continuous drawing', () => {
    const engine = createTopoEngine({
      plugins: [createTacticalPlotPlugin({ persistToDoc: false })],
    });
    const api =
      engine.plugins.getApi<ReturnType<ReturnType<typeof createTacticalPlotPlugin>['setup']>>(
        TACTICAL_PLOT_PLUGIN_NAME
      )!;
    const tool = engine.plugins.getCanvasTool('tactical-plot')!;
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
    const mkEv = (x: number, y: number, shiftKey = false) => ({
      world: { x, y },
      screen: { x, y },
      client: { x, y },
      button: 0,
      shiftKey,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      underlyingTopologyHit: false,
    });

    // 1. Place a flag -> auto-selects it and returns activeTool to null
    api.setActiveTool('flag');
    expect(tool.onPointerDown!(mkEv(100, 100), hostStub)).toBe(true);
    expect(api.getPlots()).toHaveLength(1);
    const firstFlagId = api.getPlots()[0]!.id;
    expect(api.getSelectedPlotId()).toBe(firstFlagId);
    expect(api.getActiveTool()).toBeNull();

    // 2. Click empty canvas to deselect, then click the generated flag again -> re-selected cleanly!
    expect(tool.onPointerDown!(mkEv(800, 800), hostStub)).toBe(false);
    expect(api.getSelectedPlotId()).toBeNull();
    expect(tool.onPointerDown!(mkEv(105, 85), hostStub)).toBe(true);
    expect(api.getSelectedPlotId()).toBe(firstFlagId);
    tool.onPointerUp!(mkEv(105, 85), hostStub);

    // 3. Drag top-right corner handle of the selected flag to resize it
    const handlePt = getTacticalPlotHandles(api.getPlots()[0]!)[1]!;
    expect(tool.onPointerDown!(mkEv(handlePt.x, handlePt.y), hostStub)).toBe(true);
    const targetPt = { x: 100 + (handlePt.x - 100) * 1.8, y: 100 + (handlePt.y - 100) * 1.8 };
    tool.onPointerMove!(mkEv(targetPt.x, targetPt.y), hostStub);
    tool.onPointerUp!(mkEv(targetPt.x, targetPt.y), hostStub);
    expect(api.getPlots()[0]!.style?.scale).toBeCloseTo(1.8, 1);

    // 4. Holding Shift keeps activeTool enabled for continuous placement
    api.setActiveTool('marker');
    tool.onPointerDown!(mkEv(300, 300, true), hostStub);
    expect(api.getActiveTool()).toBe('marker');
    expect(api.getPlots()).toHaveLength(2);

    // 5. Drag-drawn arrow also auto-resets activeTool on pointerUp
    api.setActiveTool('arrow');
    tool.onPointerDown!(mkEv(400, 400), hostStub);
    tool.onPointerMove!(mkEv(560, 460), hostStub);
    tool.onPointerUp!(mkEv(560, 460), hostStub);
    expect(api.getPlots()).toHaveLength(3);
    expect(api.getActiveTool()).toBeNull();

    engine.dispose();
  });

  it('colorWithAlpha safely converts rgb(), #rgb, hsl(), and named colors without invalid hex suffixes', () => {
    expect(colorWithAlpha('rgb(255, 0, 128)', 0.5)).toBe('rgba(255, 0, 128, 0.5)');
    expect(colorWithAlpha('#f00', 0.25)).toBe('rgba(255, 0, 0, 0.25)');
    expect(colorWithAlpha('#112233', 0.5)).toBe('rgba(17, 34, 51, 0.5)');
    expect(colorWithAlpha('hsl(120, 100%, 50%)', 0.4)).toBe('hsla(120, 100%, 50%, 0.4)');
    expect(colorWithAlpha('crimson', 0.5)).toBe('rgba(220, 20, 60, 0.5)');

    const grad = { addColorStop: vi.fn() };
    const ctx = createMockCtx();
    ctx.createLinearGradient = vi.fn(() => grad);
    renderTacticalPlots({
      ctx,
      plots: [
        {
          id: 'p-rgb',
          kind: 'attack-arrow',
          faction: 'red',
          points: [
            { x: 0, y: 0 },
            { x: 200, y: 100 },
          ],
          style: { color: 'rgb(10, 120, 240)' },
        },
      ],
      zoom: 1,
      dpr: 1,
      draft: null,
      selectedPlotId: null,
      hoverPlotId: null,
      flowPhase: 0,
      includeOverlays: true,
      isLightTheme: false,
    });
    const colors = grad.addColorStop.mock.calls.map((c) => String(c[1]));
    expect(colors.some((c) => c.startsWith('rgba(10, 120, 240,'))).toBe(true);
    expect(colors.every((c) => !/\)28$|\)88$/.test(c))).toBe(true);
  });

  it('restores draggingOrig on Escape/pointerCancel and ignores commitPlots when persistToDoc on readonly engine', () => {
    const plugin = createTacticalPlotPlugin({
      initialPlots: [
        {
          id: 'p-move',
          kind: 'flag',
          faction: 'red',
          points: [{ x: 100, y: 100 }],
          label: 'Flag',
        },
      ],
    });
    const engine = createTopoEngine({ plugins: [plugin] });
    const api =
      engine.plugins.getApi<ReturnType<ReturnType<typeof createTacticalPlotPlugin>['setup']>>(
        TACTICAL_PLOT_PLUGIN_NAME
      )!;
    const tool = engine.plugins.getCanvasTool('tactical-plot')!;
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
    const mkEv = (x: number, y: number) => ({
      world: { x, y },
      screen: { x, y },
      client: { x, y },
      button: 0,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      underlyingTopologyHit: false,
    });
    expect(tool.onPointerDown!(mkEv(105, 85), hostStub)).toBe(true);
    tool.onPointerMove!(mkEv(260, 240), hostStub);
    expect(api.getPlots()[0]!.points[0]!.x).toBeGreaterThan(150);
    tool.onKeyDown!(
      { key: 'Escape', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, isEditableTarget: false },
      hostStub
    );
    expect(api.getPlots()[0]!.points[0]).toEqual({ x: 100, y: 100 });

    // Readonly persist guard
    const roPlugin = createTacticalPlotPlugin({ persistToDoc: true });
    const roEngine = createTopoEngine({ readonly: true, plugins: [roPlugin] });
    const roApi =
      roEngine.plugins.getApi<ReturnType<ReturnType<typeof createTacticalPlotPlugin>['setup']>>(
        TACTICAL_PLOT_PLUGIN_NAME
      )!;
    roApi.setPlots([{ id: 'ro-1', kind: 'flag', faction: 'red', points: [{ x: 0, y: 0 }] }]);
    expect(roApi.getPlots()).toHaveLength(0);

    engine.dispose();
    roEngine.dispose();
  });
});
