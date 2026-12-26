import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine, type Point } from '@kaiyangjs/core';
import {
  colorWithAlpha,
  computeAttackArrowControlPoint,
  createTacticalPlotController,
  createTacticalPlotPlugin,
  DEFAULT_TACTICAL_PLOT_EXTENSION_KEY,
  deserializeTacticalPlotsFromDoc,
  distToSegment,
  evalQuadBezier,
  evalQuadBezierTangent,
  getTacticalPlotBounds,
  getTacticalPlotHandles,
  getTacticalPlotsWorldBounds,
  hitTestTacticalPlots,
  renderTacticalPlotsToSvg,
  serializeTacticalPlotsToAttrValue,
  TACTICAL_PLOT_PLUGIN_NAME,
  translateTacticalPlot,
  updateTacticalPlotHandle,
  type TacticalPlotItem,
  type TacticalPlotPluginApi,
} from '../index';

function createHostStub(readonly = false) {
  return {
    requestRender: vi.fn(),
    invalidateCache: vi.fn(),
    ensureAnimationLoop: vi.fn(),
    isReadonly: () => readonly,
    clearTopologySelection: vi.fn(),
    getZoom: () => 1,
    toWorld: (x: number, y: number): Point => ({ x, y }),
    projectWorldToScreen: (x: number, y: number): Point => ({ x, y }),
  };
}

function mkPointerEvent(
  x: number,
  y: number,
  extra?: Partial<{ shiftKey: boolean; button: number; underlyingTopologyHit: boolean }>
) {
  return {
    world: { x, y },
    screen: { x, y },
    client: { x, y },
    button: extra?.button ?? 0,
    shiftKey: extra?.shiftKey ?? false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    underlyingTopologyHit: extra?.underlyingTopologyHit ?? false,
  };
}

describe('tactical-plot comprehensive unit suite', () => {
  describe('geometry.ts', () => {
    it('handles degenerate/empty points across distance, bezier, bounds, world bounds, handles, and hit-test', () => {
      expect(distToSegment({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 })).toBe(5);
      expect(distToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);

      expect(computeAttackArrowControlPoint({ x: 10, y: 20 }, { x: 10, y: 20 })).toEqual({ x: 10, y: 20 });
      const mid = evalQuadBezier({ x: 0, y: 0 }, { x: 50, y: 100 }, { x: 100, y: 0 }, 0.5);
      expect(mid).toEqual({ x: 50, y: 50 });
      const tan = evalQuadBezierTangent({ x: 0, y: 0 }, { x: 50, y: 100 }, { x: 100, y: 0 }, 0.5);
      expect(tan).toEqual({ x: 100, y: 0 });

      const emptyPlot: TacticalPlotItem = { id: 'empty', kind: 'freehand', faction: 'red', points: [] };
      expect(getTacticalPlotBounds(emptyPlot)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
      expect(getTacticalPlotsWorldBounds([])).toBeNull();
      expect(
        getTacticalPlotsWorldBounds([emptyPlot, { ...emptyPlot, points: [{ x: 1, y: 2 }], visible: false }])
      ).toBeNull();
      expect(hitTestTacticalPlots({ x: 0, y: 0 }, 1, [], null)).toBeNull();
      expect(getTacticalPlotHandles(emptyPlot)).toEqual([]);
    });

    it('computes bounds, world bounds, hit-test (solid vs hollow, skipLocked), and transforms for all plot kinds', () => {
      const plots: TacticalPlotItem[] = [
        {
          id: 'aa',
          kind: 'attack-arrow',
          faction: 'red',
          points: [
            { x: 0, y: 0 },
            { x: 200, y: 0 },
          ],
          label: 'AA',
        },
        {
          id: 'ar',
          kind: 'arrow',
          faction: 'blue',
          points: [
            { x: 0, y: 80 },
            { x: 150, y: 80 },
          ],
          label: 'AR',
        },
        {
          id: 'el',
          kind: 'ellipse',
          faction: 'blue',
          points: [
            { x: 300, y: 0 },
            { x: 500, y: 160 },
          ],
          label: 'EL',
        },
        {
          id: 'rc',
          kind: 'rect',
          faction: 'amber',
          points: [
            { x: 300, y: 200 },
            { x: 500, y: 360 },
          ],
          label: 'RC',
        },
        { id: 'fl', kind: 'flag', faction: 'red', points: [{ x: 100, y: 260 }], label: 'FL' },
        { id: 'mk', kind: 'marker', faction: 'neutral', points: [{ x: 200, y: 260 }], label: 'MK' },
        {
          id: 'fh',
          kind: 'freehand',
          faction: 'red',
          points: [
            { x: 0, y: 300 },
            { x: 40, y: 320 },
            { x: 80, y: 310 },
          ],
        },
        { id: 'tx', kind: 'text', faction: 'amber', points: [{ x: 100, y: 400 }], label: 'TX' },
      ];

      const worldBounds = getTacticalPlotsWorldBounds(plots);
      expect(worldBounds).not.toBeNull();
      expect(worldBounds!.width).toBeGreaterThan(400);
      expect(worldBounds!.height).toBeGreaterThan(350);

      // Hollow vs solid area hit test for ellipse and rect
      expect(hitTestTacticalPlots({ x: 400, y: 80 }, 1, plots, null, { allowSolidAreaHit: false })).toBeNull();
      expect(hitTestTacticalPlots({ x: 400, y: 80 }, 1, plots, null, { allowSolidAreaHit: true })?.plotId).toBe('el');
      expect(hitTestTacticalPlots({ x: 400, y: 280 }, 1, plots, null, { allowSolidAreaHit: false })).toBeNull();
      expect(hitTestTacticalPlots({ x: 400, y: 280 }, 1, plots, null, { allowSolidAreaHit: true })?.plotId).toBe('rc');

      // Direct line, freehand, text, and skipLocked
      expect(hitTestTacticalPlots({ x: 75, y: 80 }, 1, plots, null)?.plotId).toBe('ar');
      expect(hitTestTacticalPlots({ x: 40, y: 320 }, 1, plots, null)?.plotId).toBe('fh');
      expect(hitTestTacticalPlots({ x: 100, y: 400 }, 1, plots, null)?.plotId).toBe('tx');
      const lockedOnly = [{ ...plots[4]!, locked: true }];
      expect(hitTestTacticalPlots({ x: 100, y: 250 }, 1, lockedOnly, null, { skipLocked: true })).toBeNull();

      // Attack-arrow curved body midpoint hits
      const pc = computeAttackArrowControlPoint(plots[0]!.points[0]!, plots[0]!.points[1]!);
      const curveMid = evalQuadBezier(plots[0]!.points[0]!, pc, plots[0]!.points[1]!, 0.5);
      expect(hitTestTacticalPlots(curveMid, 1, plots, null)?.plotId).toBe('aa');

      // Translate & update handle for arrow and rect corners
      const movedArrow = translateTacticalPlot(plots[1]!, 10, -5);
      expect(movedArrow.points).toEqual([
        { x: 10, y: 75 },
        { x: 160, y: 75 },
      ]);
      const resizedArrow = updateTacticalPlotHandle(plots[1]!, 0, { x: 20, y: 60 });
      expect(resizedArrow.points[0]).toEqual({ x: 20, y: 60 });
      const resizedRect = updateTacticalPlotHandle(plots[3]!, 3, { x: 280, y: 390 });
      expect(resizedRect.points).toEqual([
        { x: 280, y: 200 },
        { x: 500, y: 390 },
      ]);
    });
  });

  describe('render-svg.ts & colorWithAlpha', () => {
    it('returns empty string for empty or hidden plots and escapes XML across all plot kinds in light & dark themes', () => {
      expect(renderTacticalPlotsToSvg([])).toBe('');
      expect(
        renderTacticalPlotsToSvg([{ id: 'h', kind: 'flag', faction: 'red', points: [{ x: 0, y: 0 }], visible: false }])
      ).toBe('');

      const xss = '<>&"\'';
      const all: TacticalPlotItem[] = [
        {
          id: `id-${xss}`,
          kind: 'attack-arrow',
          faction: 'red',
          points: [
            { x: 0, y: 0 },
            { x: 200, y: 100 },
          ],
          label: `aa${xss}`,
          style: { dashed: true },
        },
        {
          id: 'ar',
          kind: 'arrow',
          faction: 'blue',
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 50 },
          ],
          label: `ar${xss}`,
        },
        {
          id: 'el',
          kind: 'ellipse',
          faction: 'amber',
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 60 },
          ],
          label: `el${xss}`,
        },
        {
          id: 'rc',
          kind: 'rect',
          faction: 'neutral',
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 60 },
          ],
          label: `rc${xss}`,
        },
        { id: 'fl', kind: 'flag', faction: 'red', points: [{ x: 50, y: 80 }], label: `fl${xss}` },
        { id: 'mk', kind: 'marker', faction: 'blue', points: [{ x: 90, y: 80 }], label: `mk${xss}` },
        {
          id: 'fh',
          kind: 'freehand',
          faction: 'neutral',
          points: [
            { x: 10, y: 10 },
            { x: 30, y: 30 },
          ],
          label: `fh${xss}`,
        },
        { id: 'tx', kind: 'text', faction: 'amber', points: [{ x: 40, y: 40 }], label: `tx${xss}` },
      ];

      const darkSvg = renderTacticalPlotsToSvg(all, { isLightTheme: false });
      const lightSvg = renderTacticalPlotsToSvg(all, { isLightTheme: true });
      expect(darkSvg).toContain('id="layer-tactical-plots"');
      expect(lightSvg).toContain('rgba(255,255,255,0.94)');
      expect(darkSvg).toContain('data-plot-id="id-&lt;&gt;&amp;&quot;&apos;"');
      expect(darkSvg).toContain('&lt;&gt;&amp;&quot;&apos;');
      expect(darkSvg).not.toContain('label="aa<');
    });

    it('colorWithAlpha converts hex3, hex6, hex8, rgb, rgba, hsl, hsla, named colors, and clamps alpha', () => {
      expect(colorWithAlpha('#abc', 0.5)).toBe('rgba(170, 187, 204, 0.5)');
      expect(colorWithAlpha('#112233ff', 2)).toBe('rgba(17, 34, 51, 1)');
      expect(colorWithAlpha('rgba(10, 20, 30, 0.9)', -1)).toBe('rgba(10, 20, 30, 0)');
      expect(colorWithAlpha('hsla(240, 100%, 50%, 0.8)', 0.25)).toBe('hsla(240, 100%, 50%, 0.25)');
      expect(colorWithAlpha('steelblue', 0.6)).toBe('rgba(70, 130, 180, 0.6)');
      expect(colorWithAlpha('var(--custom)', 0.5)).toBe('var(--custom)');
    });
  });

  describe('controller.ts', () => {
    it('supports add/update/remove/clear, local undo/redo, previewPlots without commit, readonly guard, and syncFromEngineDoc', () => {
      const engine = createTopoEngine();
      let plots: readonly TacticalPlotItem[] = [];
      let persist = false;
      const invalidate = vi.fn();
      const ctrl = createTacticalPlotController({
        getEngine: () => engine,
        getPlots: () => plots,
        isPersistEnabled: () => persist,
        getExtensionKey: () => DEFAULT_TACTICAL_PLOT_EXTENSION_KEY,
        emitUpdatePlots: (next) => {
          plots = next;
        },
        invalidateC2dCache: invalidate,
        ensureFlowLoop: vi.fn(),
        requestRender: vi.fn(),
      });

      const p1: TacticalPlotItem = { id: 'p1', kind: 'flag', faction: 'red', points: [{ x: 10, y: 20 }], label: 'F1' };
      const p2: TacticalPlotItem = {
        id: 'p2',
        kind: 'marker',
        faction: 'blue',
        points: [{ x: 30, y: 40 }],
        label: 'M1',
      };

      // Preview does NOT push undo history or write to doc
      ctrl.previewPlots([p1]);
      expect(plots).toHaveLength(1);
      expect(ctrl.canUndoLocal()).toBe(false);

      // Commit records history
      ctrl.commitPlots([p1], 'add-p1', { prevSnapshot: [] });
      expect(ctrl.canUndoLocal()).toBe(true);
      ctrl.commitPlots([p1, p2], 'add-p2');
      expect(plots).toHaveLength(2);

      // Undo / redo local sequence
      expect(ctrl.undoTacticalPlot()).toBe(true);
      expect(plots.map((p) => p.id)).toEqual(['p1']);
      expect(ctrl.redoTacticalPlot()).toBe(true);
      expect(plots.map((p) => p.id)).toEqual(['p1', 'p2']);

      // Persist switch writes to doc, external doc change syncs back
      persist = true;
      ctrl.handlePersistSwitch(true);
      expect(deserializeTacticalPlotsFromDoc(engine.serialize())).toHaveLength(2);

      engine.transaction('ext-update', (apply) => {
        apply({
          op: 'extension.set',
          plugin: DEFAULT_TACTICAL_PLOT_EXTENSION_KEY,
          value: serializeTacticalPlotsToAttrValue([p2]),
        });
      });
      ctrl.syncFromEngineDoc();
      expect(plots.map((p) => p.id)).toEqual(['p2']);

      // Save / load round-trip
      ctrl.saveTacticalPlotsToDocument();
      const loaded = ctrl.loadTacticalPlotsFromDocument();
      expect(loaded.map((p) => p.id)).toEqual(['p2']);
      engine.dispose();

      // Readonly guard when persistToDoc: true
      const roEngine = createTopoEngine({ readonly: true });
      let roPlots: readonly TacticalPlotItem[] = [];
      const roCtrl = createTacticalPlotController({
        getEngine: () => roEngine,
        getPlots: () => roPlots,
        isPersistEnabled: () => true,
        getExtensionKey: () => DEFAULT_TACTICAL_PLOT_EXTENSION_KEY,
        emitUpdatePlots: (next) => {
          roPlots = next;
        },
        invalidateC2dCache: vi.fn(),
        ensureFlowLoop: vi.fn(),
        requestRender: vi.fn(),
      });
      roCtrl.commitPlots([p1], 'blocked-ro');
      expect(roPlots).toHaveLength(0);
      roEngine.dispose();
    });
  });

  describe('plugin.ts lifecycle, gestures, redundant change skip, and lock pass-through', () => {
    it('skips redundant state emits on unrelated engine changes, restores draggingOrig on pointerCancel, and cleans up on dispose', () => {
      const stateChanges = vi.fn();
      const flag: TacticalPlotItem = {
        id: 'f1',
        kind: 'flag',
        faction: 'red',
        points: [{ x: 100, y: 100 }],
        label: 'F',
      };
      const engine = createTopoEngine({
        plugins: [createTacticalPlotPlugin({ persistToDoc: true, initialPlots: [flag] })],
      });
      const api = engine.plugins.getApi<TacticalPlotPluginApi>(TACTICAL_PLOT_PLUGIN_NAME)!;
      const tool = engine.plugins.getCanvasTool('tactical-plot')!;
      const unsub = api.onStateChange(stateChanges);
      const host = createHostStub();

      // Unrelated document change without history bump must NOT trigger state listener or sync
      stateChanges.mockClear();
      engine.transaction(
        'add-unrelated-node',
        (apply) => {
          apply({ op: 'node.add', node: { id: 'u1', type: 'node', label: 'U', groupId: null, attrs: {} } });
        },
        { recordHistory: false }
      );
      expect(stateChanges).not.toHaveBeenCalled();

      // Drag then pointerCancel restores original position
      expect(tool.onPointerDown!(mkPointerEvent(102, 82), host)).toBe(true);
      tool.onPointerMove!(mkPointerEvent(250, 260), host);
      expect(api.getPlots()[0]!.points[0]!.x).toBeGreaterThan(200);
      tool.onPointerCancel!(host);
      expect(api.getPlots()[0]!.points[0]).toEqual({ x: 100, y: 100 });

      // Update, lock, delete guard, force delete, clear
      api.updatePlot('f1', (prev) => ({ ...prev, locked: true }));
      expect(api.deletePlot('f1')).toBe(false);
      // Locked plot passes pointerDown through when underlying topology is hit
      expect(tool.onPointerDown!(mkPointerEvent(102, 82, { underlyingTopologyHit: true }), host)).toBe(false);
      expect(api.deletePlot('f1', { force: true })).toBe(true);
      expect(api.getPlots()).toHaveLength(0);

      api.setPlots([flag]);
      api.clearPlots();
      expect(api.getPlots()).toHaveLength(0);

      unsub.dispose();
      engine.dispose();
      // Subsequent events after dispose should not throw
      expect(engine.plugins.getCanvasTool('tactical-plot')).toBeUndefined();
    });
  });
});
