import type {
  Disposable,
  Point,
  PluginCanvasToolHost,
  TopoEngineInstance,
  TopoPluginDefinition,
} from '@kaiyangjs/core';
import { cloneTacticalPlots, createTacticalPlotController } from './controller';
import {
  getTacticalPlotsWorldBounds,
  hitTestTacticalPlots,
  translateTacticalPlot,
  updateTacticalPlotHandle,
} from './geometry';
import { renderTacticalPlots, renderTacticalPlotsToSvg, type TacticalCanvas2DLike } from './render';
import {
  createTacticalPlotId,
  DEFAULT_TACTICAL_PLOT_EXTENSION_KEY,
  getDefaultTacticalLabel,
  TACTICAL_PLOT_PLUGIN_NAME,
  type TacticalFaction,
  type TacticalLabelResolver,
  type TacticalPlotDblClickPayload,
  type TacticalPlotDraft,
  type TacticalPlotItem,
  type TacticalPlotStyle,
  type TacticalPlotTool,
} from './types';

export interface TacticalPlotPluginOptions {
  initialPlots?: readonly TacticalPlotItem[];
  persistToDoc?: boolean;
  extensionKey?: string;
  defaultFaction?: TacticalFaction;
  defaultStyle?: Partial<TacticalPlotStyle>;
  resolveDefaultLabel?: TacticalLabelResolver;
  onPlotsChange?: (plots: readonly TacticalPlotItem[]) => void;
  onSelectionChange?: (selectedPlotId: string | null) => void;
  onToolChange?: (tool: TacticalPlotTool) => void;
  onPlotCreate?: (plot: TacticalPlotItem) => void;
  onPlotUpdate?: (plot: TacticalPlotItem) => void;
  onPlotDelete?: (plotId: string) => void;
  onPlotDblClick?: (payload: TacticalPlotDblClickPayload) => void;
}

export interface TacticalPlotPluginStateSnapshot {
  readonly plots: readonly TacticalPlotItem[];
  readonly activeTool: TacticalPlotTool;
  readonly faction: TacticalFaction;
  readonly defaults: Partial<TacticalPlotStyle> | undefined;
  readonly selectedPlotId: string | null;
  readonly persistToDoc: boolean;
  readonly extensionKey: string;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export interface TacticalPlotPluginApi {
  getState(): TacticalPlotPluginStateSnapshot;
  getPlots(): readonly TacticalPlotItem[];
  setPlots(next: readonly TacticalPlotItem[], opts?: { label?: string; recordHistory?: boolean }): void;
  getActiveTool(): TacticalPlotTool;
  setActiveTool(tool: TacticalPlotTool): void;
  getFaction(): TacticalFaction;
  setFaction(faction: TacticalFaction): void;
  getDefaults(): Partial<TacticalPlotStyle> | undefined;
  setDefaults(defaults: Partial<TacticalPlotStyle> | undefined): void;
  getSelectedPlotId(): string | null;
  setSelectedPlotId(id: string | null): void;
  isPersistEnabled(): boolean;
  setPersistEnabled(enabled: boolean): void;
  updatePlot(id: string, updater: (prev: TacticalPlotItem) => TacticalPlotItem): void;
  deletePlot(id: string, opts?: { force?: boolean }): boolean;
  clearPlots(): void;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  saveToDocument(): void;
  loadFromDocument(): TacticalPlotItem[];
  onStateChange(cb: (state: TacticalPlotPluginStateSnapshot) => void): Disposable;
}

const DRAG_THRESHOLD_PX = 4;

export function createTacticalPlotPlugin(
  options?: TacticalPlotPluginOptions
): TopoPluginDefinition<void, TacticalPlotPluginApi> {
  return {
    name: TACTICAL_PLOT_PLUGIN_NAME,
    version: '1.0.0-beta.1',
    setup(ctx) {
      let plots: readonly TacticalPlotItem[] = options?.initialPlots ? cloneTacticalPlots(options.initialPlots) : [];
      let activeTool: TacticalPlotTool = null;
      let faction: TacticalFaction = options?.defaultFaction ?? 'red';
      let styleDefaults: Partial<TacticalPlotStyle> | undefined = options?.defaultStyle
        ? { ...options.defaultStyle }
        : undefined;
      let selectedPlotId: string | null = null;
      let persistToDoc = options?.persistToDoc ?? false;
      const extensionKey = options?.extensionKey || DEFAULT_TACTICAL_PLOT_EXTENSION_KEY;
      const resolveLabel = options?.resolveDefaultLabel ?? getDefaultTacticalLabel;

      let activeHost: PluginCanvasToolHost | null = null;
      let draft: TacticalPlotDraft | null = null;
      let dragMode: 'none' | 'draw' | 'move' | 'handle' = 'none';
      let dragThresholdPassed = false;
      let downScreen: Point = { x: 0, y: 0 };
      let downWorld: Point = { x: 0, y: 0 };
      let curWorld: Point = { x: 0, y: 0 };
      let draggingOrig: TacticalPlotItem | null = null;
      let draggingHandleIndex = -1;
      let hoverPlotId: string | null = null;
      let hoverHandleIndex = -1;

      const listeners = new Set<(state: TacticalPlotPluginStateSnapshot) => void>();

      const getEngine = (): TopoEngineInstance | null => ctx.getEngine<TopoEngineInstance>() ?? null;

      const notifyHostRender = () => {
        activeHost?.invalidateCache();
        activeHost?.ensureAnimationLoop();
        activeHost?.requestRender();
      };

      const ctrl = createTacticalPlotController({
        getEngine,
        getPlots: () => plots,
        isPersistEnabled: () => persistToDoc,
        getExtensionKey: () => extensionKey,
        emitUpdatePlots: (next) => {
          plots = next;
          if (selectedPlotId && !plots.some((p) => p.id === selectedPlotId)) {
            selectedPlotId = null;
            options?.onSelectionChange?.(null);
          }
          options?.onPlotsChange?.(plots);
          emitState();
        },
        invalidateC2dCache: () => activeHost?.invalidateCache(),
        ensureFlowLoop: () => activeHost?.ensureAnimationLoop(),
        requestRender: () => activeHost?.requestRender(),
      });

      const buildState = (): TacticalPlotPluginStateSnapshot => {
        const eng = getEngine();
        return {
          plots,
          activeTool,
          faction,
          defaults: styleDefaults,
          selectedPlotId,
          persistToDoc,
          extensionKey,
          canUndo: persistToDoc ? Boolean(eng?.history.canUndo) : ctrl.canUndoLocal(),
          canRedo: persistToDoc ? Boolean(eng?.history.canRedo) : ctrl.canRedoLocal(),
        };
      };

      function emitState(): void {
        const snap = buildState();
        for (const fn of listeners) fn(snap);
      }

      const setSelected = (nextId: string | null) => {
        if (selectedPlotId === nextId) return;
        selectedPlotId = nextId;
        options?.onSelectionChange?.(nextId);
        notifyHostRender();
        emitState();
      };

      const clearActiveTool = () => {
        if (!activeTool) return;
        activeTool = null;
        options?.onToolChange?.(null);
        emitState();
      };

      const cancelGesture = (restore = true) => {
        if (restore && (dragMode === 'move' || dragMode === 'handle') && draggingOrig) {
          const orig = draggingOrig;
          plots = plots.map((p) => (p.id === orig.id ? orig : p));
          options?.onPlotsChange?.(plots);
          activeHost?.invalidateCache();
          emitState();
        }
        draft = null;
        dragMode = 'none';
        dragThresholdPassed = false;
        draggingOrig = null;
        draggingHandleIndex = -1;
        activeHost?.requestRender();
      };

      const engine = getEngine();
      if (engine) {
        let lastExtRef: unknown = engine.getDocument().extensions?.[extensionKey];
        const unsubChange = engine.events.on('change', () => {
          const nextExtRef = engine.getDocument().extensions?.[extensionKey];
          if (nextExtRef === lastExtRef) return;
          lastExtRef = nextExtRef;
          ctrl.syncFromEngineDoc();
          emitState();
        });
        const unsubHist = engine.events.on('history:change', () => {
          lastExtRef = engine.getDocument().extensions?.[extensionKey];
          ctrl.syncFromEngineDoc();
          emitState();
        });
        ctx.onDispose(() => {
          unsubChange.dispose();
          unsubHist.dispose();
        });
        if (persistToDoc) {
          ctrl.handlePersistSwitch(true);
        }
      }

      ctx.canvasTools.register({
        id: 'tactical-plot',
        order: 50,
        hasActiveAnimation: () => plots.some((p) => p.visible !== false && p.style?.animated === true),
        getWorldBounds: () => getTacticalPlotsWorldBounds(plots),
        getCursor: () => {
          if (dragMode === 'move' || dragMode === 'handle') return 'move';
          if (hoverHandleIndex >= 0) return 'move';
          if (dragMode === 'draw' || activeTool) return 'crosshair';
          if (hoverPlotId) return 'pointer';
          return null;
        },
        onPointerDown: (ev, host) => {
          activeHost = host;
          if (ev.button !== 0) return false;
          downScreen = { ...ev.screen };
          downWorld = { ...ev.world };
          curWorld = { ...ev.world };

          // 优先响应当前选中标绘的控制手柄拖拽（即使仍处于绘制工具态也能直接缩放/调点）
          if (selectedPlotId && !host.isReadonly()) {
            const handleHit = hitTestTacticalPlots(ev.world, host.getZoom(), plots, selectedPlotId);
            if (handleHit && handleHit.kind === 'handle' && handleHit.plotId === selectedPlotId) {
              const target = plots.find((p) => p.id === handleHit.plotId) ?? null;
              if (target && !target.locked) {
                host.clearTopologySelection();
                draggingOrig = target;
                dragMode = 'handle';
                draggingHandleIndex = handleHit.handleIndex;
                dragThresholdPassed = true;
                notifyHostRender();
                return true;
              }
            }
          }

          if (activeTool && !host.isReadonly()) {
            const label = resolveLabel(activeTool, faction, styleDefaults?.markerIcon);
            host.clearTopologySelection();
            if (activeTool === 'flag' || activeTool === 'marker' || activeTool === 'text') {
              const created: TacticalPlotItem = {
                id: createTacticalPlotId(activeTool),
                kind: activeTool,
                faction,
                points: [{ ...ev.world }],
                label,
                style: styleDefaults ? { ...styleDefaults } : undefined,
              };
              ctrl.commitPlots([...plots, created], 'tacticalPlot.create');
              options?.onPlotCreate?.(created);
              setSelected(created.id);
              // 默认放置完成后自动切回选择态，支持二次选中/拖动/缩放；按住 Shift 可连续放置
              if (!ev.shiftKey) {
                clearActiveTool();
              }
              return true;
            }
            dragMode = 'draw';
            dragThresholdPassed = true;
            draft = {
              kind: activeTool,
              faction,
              points: activeTool === 'freehand' ? [{ ...ev.world }] : [{ ...ev.world }, { ...ev.world }],
              label,
              style: styleDefaults ? { ...styleDefaults } : undefined,
            };
            setSelected(null);
            notifyHostRender();
            return true;
          }

          const hit = hitTestTacticalPlots(ev.world, host.getZoom(), plots, selectedPlotId);
          if (hit) {
            const target = plots.find((p) => p.id === hit.plotId) ?? null;
            // 锁定标绘在底层存在拓扑元素时自动点击穿透，不劫持节点/连线交互
            if (target?.locked && ev.underlyingTopologyHit) {
              return false;
            }
            host.clearTopologySelection();
            setSelected(hit.plotId);
            if (target && !host.isReadonly() && !target.locked) {
              draggingOrig = target;
              if (hit.kind === 'handle') {
                dragMode = 'handle';
                draggingHandleIndex = hit.handleIndex;
                dragThresholdPassed = true;
              } else {
                dragMode = 'move';
                dragThresholdPassed = false;
              }
              notifyHostRender();
              return true;
            }
            // 已锁定标绘在空白处仅更新选中（便于工具栏点击解锁），拖拽继续交由宿主平移画布
            return false;
          }

          if (selectedPlotId) {
            setSelected(null);
          }
          return false;
        },
        onPointerMove: (ev, host) => {
          activeHost = host;
          curWorld = { ...ev.world };

          if (dragMode === 'draw' && draft) {
            if (draft.kind === 'freehand') {
              const last = draft.points[draft.points.length - 1];
              const minStep = 4 / Math.max(host.getZoom(), 0.1);
              if (!last || Math.hypot(ev.world.x - last.x, ev.world.y - last.y) >= minStep) {
                draft.points.push({ ...ev.world });
              }
            } else {
              draft.points[1] = { ...ev.world };
            }
            host.invalidateCache();
            host.requestRender();
            return true;
          }

          if (dragMode === 'move' || dragMode === 'handle') {
            if (!dragThresholdPassed) {
              if (Math.hypot(ev.screen.x - downScreen.x, ev.screen.y - downScreen.y) < DRAG_THRESHOLD_PX) {
                return true;
              }
              dragThresholdPassed = true;
            }
            if (draggingOrig) {
              const previewItem =
                dragMode === 'move'
                  ? translateTacticalPlot(draggingOrig, ev.world.x - downWorld.x, ev.world.y - downWorld.y)
                  : updateTacticalPlotHandle(draggingOrig, draggingHandleIndex, ev.world);
              ctrl.previewPlots(plots.map((p) => (p.id === previewItem.id ? previewItem : p)));
            }
            return true;
          }

          let hoverHit = !activeTool ? hitTestTacticalPlots(ev.world, host.getZoom(), plots, selectedPlotId) : null;
          if (!hoverHit && activeTool && selectedPlotId) {
            const candidate = hitTestTacticalPlots(ev.world, host.getZoom(), plots, selectedPlotId);
            if (candidate && candidate.kind === 'handle' && candidate.plotId === selectedPlotId) {
              hoverHit = candidate;
            }
          }
          const hoverTarget = hoverHit ? plots.find((p) => p.id === hoverHit.plotId) : null;
          const effectiveHit = hoverTarget?.locked && ev.underlyingTopologyHit ? null : hoverHit;
          const nextHoverId = effectiveHit?.plotId ?? null;
          const nextHoverHandle = effectiveHit?.kind === 'handle' ? effectiveHit.handleIndex : -1;
          if (hoverPlotId !== nextHoverId || hoverHandleIndex !== nextHoverHandle) {
            hoverPlotId = nextHoverId;
            hoverHandleIndex = nextHoverHandle;
            host.requestRender();
          }
          return false;
        },
        onPointerUp: (ev, host) => {
          activeHost = host;
          if (dragMode === 'draw' && draft) {
            const minSpan = 10 / Math.max(host.getZoom(), 0.1);
            const isValid =
              draft.kind === 'freehand'
                ? draft.points.length >= 2
                : draft.points.length >= 2 &&
                  Math.hypot(draft.points[1]!.x - draft.points[0]!.x, draft.points[1]!.y - draft.points[0]!.y) >=
                    minSpan;
            if (isValid) {
              const created: TacticalPlotItem = {
                id: createTacticalPlotId(draft.kind),
                kind: draft.kind,
                faction: draft.faction,
                points: draft.points.map((p) => ({ ...p })),
                label: draft.label,
                style: draft.style ? { ...draft.style } : undefined,
              };
              ctrl.commitPlots([...plots, created], 'tacticalPlot.create');
              options?.onPlotCreate?.(created);
              setSelected(created.id);
              // 默认绘制完成后自动切回选择态，方便直接二次选中与编辑；按住 Shift 可连续绘制
              if (!ev.shiftKey) {
                clearActiveTool();
              }
            }
            cancelGesture(false);
            return true;
          }

          if (dragMode === 'move' || dragMode === 'handle') {
            if (dragThresholdPassed && draggingOrig) {
              const finalItem =
                dragMode === 'move'
                  ? translateTacticalPlot(draggingOrig, curWorld.x - downWorld.x, curWorld.y - downWorld.y)
                  : updateTacticalPlotHandle(draggingOrig, draggingHandleIndex, curWorld);
              const prevSnapshot = plots.map((p) => (p.id === draggingOrig!.id ? draggingOrig! : p));
              const nextPlots = plots.map((p) => (p.id === finalItem.id ? finalItem : p));
              ctrl.commitPlots(nextPlots, 'tacticalPlot.update', { prevSnapshot });
              options?.onPlotUpdate?.(finalItem);
            }
            cancelGesture(false);
            return true;
          }

          return false;
        },
        onPointerCancel: () => {
          cancelGesture();
        },
        onDblClick: (ev, host) => {
          activeHost = host;
          if (plots.length === 0) return false;
          const hit = hitTestTacticalPlots(ev.world, host.getZoom(), plots, selectedPlotId);
          if (!hit) return false;
          const plot = plots.find((p) => p.id === hit.plotId);
          if (!plot) return false;
          if (plot.locked && ev.underlyingTopologyHit) return false;
          setSelected(plot.id);
          options?.onPlotDblClick?.({ plot, world: ev.world, screen: ev.screen });
          return true;
        },
        onKeyDown: (ev, host) => {
          activeHost = host;
          if (ev.key === 'Escape') {
            if (dragMode !== 'none') {
              cancelGesture();
              return true;
            }
            if (activeTool) {
              activeTool = null;
              options?.onToolChange?.(null);
              emitState();
              host.requestRender();
              return true;
            }
            if (selectedPlotId) {
              setSelected(null);
              return true;
            }
            return false;
          }
          if ((ev.key === 'Delete' || ev.key === 'Backspace') && !ev.isEditableTarget) {
            if (host.isReadonly() || !selectedPlotId) return false;
            const target = plots.find((p) => p.id === selectedPlotId);
            if (!target) return false;
            // 锁定保护：已锁定的标绘严禁被 Delete / Backspace 误删
            if (target.locked) return true;
            const removedId = target.id;
            ctrl.commitPlots(
              plots.filter((p) => p.id !== removedId),
              'tacticalPlot.delete'
            );
            setSelected(null);
            options?.onPlotDelete?.(removedId);
            return true;
          }
          return false;
        },
        getTransientHistoryState: () =>
          persistToDoc
            ? null
            : {
                topUndoSeq: ctrl.getTopUndoSeq(),
                topRedoSeq: ctrl.getTopRedoSeq(),
              },
        undoTransient: () => ctrl.undoLocalOnly(),
        redoTransient: () => ctrl.redoLocalOnly(),
        renderCanvas: (rawCtx, frame) => {
          renderTacticalPlots({
            ctx: rawCtx as TacticalCanvas2DLike,
            plots,
            draft: frame.includeOverlays ? draft : null,
            selectedPlotId: frame.includeOverlays ? selectedPlotId : null,
            hoverPlotId: frame.includeOverlays ? hoverPlotId : null,
            zoom: frame.zoom,
            dpr: frame.dpr,
            flowPhase: frame.flowPhase,
            includeOverlays: frame.includeOverlays,
            isLightTheme: frame.isLightTheme,
            is25D: frame.is25D,
            projectWorldToScreen: frame.projectWorldToScreen,
          });
        },
        renderSvg: (frame) => renderTacticalPlotsToSvg(plots, { isLightTheme: frame.isLightTheme }),
      });

      const api: TacticalPlotPluginApi = {
        getState: buildState,
        getPlots: () => plots,
        setPlots: (next, opts) => {
          ctrl.commitPlots(next, opts?.label ?? 'tacticalPlot.set', {
            recordHistory: opts?.recordHistory ?? true,
          });
        },
        getActiveTool: () => activeTool,
        setActiveTool: (tool) => {
          if (activeTool === tool) return;
          activeTool = tool;
          options?.onToolChange?.(tool);
          activeHost?.requestRender();
          emitState();
        },
        getFaction: () => faction,
        setFaction: (next) => {
          if (faction === next) return;
          faction = next;
          emitState();
        },
        getDefaults: () => styleDefaults,
        setDefaults: (next) => {
          styleDefaults = next ? { ...next } : undefined;
          emitState();
        },
        getSelectedPlotId: () => selectedPlotId,
        setSelectedPlotId: setSelected,
        isPersistEnabled: () => persistToDoc,
        setPersistEnabled: (enabled) => {
          if (persistToDoc === enabled) return;
          persistToDoc = enabled;
          ctrl.handlePersistSwitch(enabled);
          emitState();
        },
        updatePlot: (id, updater) => {
          const idx = plots.findIndex((p) => p.id === id);
          if (idx < 0) return;
          const updated = updater(plots[idx]!);
          const next = plots.map((p) => (p.id === id ? updated : p));
          ctrl.commitPlots(next, 'tacticalPlot.update', { allowMerge: true });
          options?.onPlotUpdate?.(updated);
        },
        deletePlot: (id, opts) => {
          const target = plots.find((p) => p.id === id);
          if (!target) return false;
          if (target.locked && !opts?.force) return false;
          ctrl.commitPlots(
            plots.filter((p) => p.id !== id),
            'tacticalPlot.delete'
          );
          if (selectedPlotId === id) setSelected(null);
          options?.onPlotDelete?.(id);
          return true;
        },
        clearPlots: () => {
          if (plots.length === 0) return;
          ctrl.commitPlots([], 'tacticalPlot.clear');
          setSelected(null);
        },
        undo: () => ctrl.undoTacticalPlot(),
        redo: () => ctrl.redoTacticalPlot(),
        canUndo: () => buildState().canUndo,
        canRedo: () => buildState().canRedo,
        saveToDocument: () => ctrl.saveTacticalPlotsToDocument(),
        loadFromDocument: () => ctrl.loadTacticalPlotsFromDocument(),
        onStateChange: (cb) => {
          listeners.add(cb);
          return {
            dispose: () => {
              listeners.delete(cb);
            },
          };
        },
      };

      return api;
    },
  };
}
