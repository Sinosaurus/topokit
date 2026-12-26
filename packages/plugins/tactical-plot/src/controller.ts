import { nextHistoryActionSeq, type AttrValue, type TopoDocument, type TopoEngineInstance } from '@kaiyangjs/core';
import {
  DEFAULT_TACTICAL_PLOT_EXTENSION_KEY,
  type TacticalFaction,
  type TacticalMarkerIcon,
  type TacticalPlotItem,
  type TacticalPlotKind,
  type TacticalPlotStyle,
} from './types';

const VALID_KINDS = new Set<TacticalPlotKind>([
  'attack-arrow',
  'arrow',
  'ellipse',
  'rect',
  'flag',
  'marker',
  'freehand',
  'text',
]);

const VALID_FACTIONS = new Set<TacticalFaction>(['red', 'blue', 'amber', 'neutral']);
const VALID_MARKER_ICONS = new Set<TacticalMarkerIcon>(['target', 'shield', 'breach', 'hq']);

/** 将战术标绘数组转换为严格 JSON 兼容的 AttrValue（剥离 undefined 键，确保通过 TopoDocument JSON Schema） */
export function serializeTacticalPlotsToAttrValue(plots: readonly TacticalPlotItem[]): AttrValue {
  return plots.map((plot) => {
    const out: { [key: string]: AttrValue } = {
      id: plot.id,
      kind: plot.kind,
      faction: plot.faction,
      points: plot.points.map((p) => ({ x: p.x, y: p.y })),
    };
    if (plot.label !== undefined) out.label = plot.label;
    if (plot.locked !== undefined) out.locked = plot.locked;
    if (plot.visible !== undefined) out.visible = plot.visible;
    if (plot.style) {
      const styleObj: { [key: string]: AttrValue } = {};
      if (plot.style.color !== undefined) styleObj.color = plot.style.color;
      if (plot.style.fillOpacity !== undefined) styleObj.fillOpacity = plot.style.fillOpacity;
      if (plot.style.strokeWidth !== undefined) styleObj.strokeWidth = plot.style.strokeWidth;
      if (plot.style.dashed !== undefined) styleObj.dashed = plot.style.dashed;
      if (plot.style.animated !== undefined) styleObj.animated = plot.style.animated;
      if (plot.style.markerIcon !== undefined) styleObj.markerIcon = plot.style.markerIcon;
      if (plot.style.fontSize !== undefined) styleObj.fontSize = plot.style.fontSize;
      if (plot.style.scale !== undefined) styleObj.scale = plot.style.scale;
      if (Object.keys(styleObj).length > 0) out.style = styleObj;
    }
    return out;
  });
}

/** 从 TopoDocument.extensions[key] 安全反序列化战术标绘数组 */
export function deserializeTacticalPlotsFromDoc(
  doc: TopoDocument | null | undefined,
  extensionKey = DEFAULT_TACTICAL_PLOT_EXTENSION_KEY
): TacticalPlotItem[] {
  const raw = doc?.extensions?.[extensionKey];
  if (!Array.isArray(raw)) return [];
  const items: TacticalPlotItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !rec.id) continue;
    if (typeof rec.kind !== 'string' || !VALID_KINDS.has(rec.kind as TacticalPlotKind)) continue;
    const faction: TacticalFaction =
      typeof rec.faction === 'string' && VALID_FACTIONS.has(rec.faction as TacticalFaction)
        ? (rec.faction as TacticalFaction)
        : 'red';
    if (!Array.isArray(rec.points)) continue;
    const points: Array<{ x: number; y: number }> = [];
    for (const pt of rec.points) {
      if (pt && typeof pt === 'object' && !Array.isArray(pt)) {
        const px = (pt as Record<string, unknown>).x;
        const py = (pt as Record<string, unknown>).y;
        if (typeof px === 'number' && Number.isFinite(px) && typeof py === 'number' && Number.isFinite(py)) {
          points.push({ x: px, y: py });
        }
      }
    }
    if (points.length === 0) continue;

    let style: TacticalPlotStyle | undefined;
    if (rec.style && typeof rec.style === 'object' && !Array.isArray(rec.style)) {
      const sr = rec.style as Record<string, unknown>;
      const parsed: TacticalPlotStyle = {};
      if (typeof sr.color === 'string') parsed.color = sr.color;
      if (typeof sr.fillOpacity === 'number' && Number.isFinite(sr.fillOpacity)) parsed.fillOpacity = sr.fillOpacity;
      if (typeof sr.strokeWidth === 'number' && Number.isFinite(sr.strokeWidth)) parsed.strokeWidth = sr.strokeWidth;
      if (typeof sr.dashed === 'boolean') parsed.dashed = sr.dashed;
      if (typeof sr.animated === 'boolean') parsed.animated = sr.animated;
      if (typeof sr.markerIcon === 'string' && VALID_MARKER_ICONS.has(sr.markerIcon as TacticalMarkerIcon)) {
        parsed.markerIcon = sr.markerIcon as TacticalMarkerIcon;
      }
      if (typeof sr.fontSize === 'number' && Number.isFinite(sr.fontSize)) parsed.fontSize = sr.fontSize;
      if (typeof sr.scale === 'number' && Number.isFinite(sr.scale)) parsed.scale = sr.scale;
      if (Object.keys(parsed).length > 0) style = parsed;
    }

    items.push({
      id: rec.id,
      kind: rec.kind as TacticalPlotKind,
      faction,
      points,
      ...(typeof rec.label === 'string' ? { label: rec.label } : {}),
      ...(style ? { style } : {}),
      ...(typeof rec.locked === 'boolean' ? { locked: rec.locked } : {}),
      ...(typeof rec.visible === 'boolean' ? { visible: rec.visible } : {}),
    });
  }
  return items;
}

export function cloneTacticalPlots(plots: readonly TacticalPlotItem[]): TacticalPlotItem[] {
  return plots.map((p) => ({
    ...p,
    points: p.points.map((pt) => ({ x: pt.x, y: pt.y })),
    ...(p.style ? { style: { ...p.style } } : {}),
  }));
}

function plotsFingerprint(plots: readonly TacticalPlotItem[]): string {
  return JSON.stringify(serializeTacticalPlotsToAttrValue(plots));
}

export interface TacticalPlotControllerDeps {
  getEngine: () => TopoEngineInstance | null;
  getPlots: () => readonly TacticalPlotItem[];
  isPersistEnabled: () => boolean;
  getExtensionKey: () => string;
  emitUpdatePlots: (next: readonly TacticalPlotItem[]) => void;
  invalidateC2dCache: () => void;
  ensureFlowLoop: () => void;
  requestRender: () => void;
}

interface SequencedLocalSnapshot {
  plots: TacticalPlotItem[];
  seq: number;
}

const MAX_LOCAL_HISTORY = 100;

export function createTacticalPlotController(deps: TacticalPlotControllerDeps) {
  let localUndoStack: SequencedLocalSnapshot[] = [];
  let localRedoStack: SequencedLocalSnapshot[] = [];
  let internalWritingDoc = false;
  let lastSyncedFp = '';
  let lastPreviewRef: readonly TacticalPlotItem[] | null = null;

  const pushLocalUndo = (snapshot: readonly TacticalPlotItem[]): void => {
    localUndoStack.push({
      plots: cloneTacticalPlots(snapshot),
      seq: nextHistoryActionSeq(),
    });
    if (localUndoStack.length > MAX_LOCAL_HISTORY) localUndoStack.shift();
    localRedoStack = [];
  };

  const writeToDocument = (
    plots: readonly TacticalPlotItem[],
    label: string,
    opts?: { recordHistory?: boolean; allowMerge?: boolean }
  ): void => {
    const engine = deps.getEngine();
    if (!engine || engine.isReadonly()) return;
    const extKey = deps.getExtensionKey();
    const val = plots.length > 0 ? serializeTacticalPlotsToAttrValue(plots) : null;
    lastSyncedFp = plotsFingerprint(plots);
    internalWritingDoc = true;
    try {
      engine.transaction(
        label,
        (apply) => {
          apply({ op: 'extension.set', plugin: extKey, value: val });
        },
        {
          recordHistory: opts?.recordHistory ?? true,
          allowMerge: opts?.allowMerge ?? false,
        }
      );
    } finally {
      internalWritingDoc = false;
    }
  };

  /** 提交一次完整的标绘变更（按 persistToDoc 开关决定写入 TopoDocument 历史或本地按序历史栈） */
  const commitPlots = (
    nextPlots: readonly TacticalPlotItem[],
    label: string,
    opts?: { prevSnapshot?: readonly TacticalPlotItem[]; recordHistory?: boolean; allowMerge?: boolean }
  ): void => {
    if (deps.isPersistEnabled() && deps.getEngine()?.isReadonly()) return;
    lastPreviewRef = null;
    const prev = opts?.prevSnapshot ?? deps.getPlots();
    const nextCloned = cloneTacticalPlots(nextPlots);
    const prevFp = plotsFingerprint(prev);
    const nextFp = plotsFingerprint(nextCloned);

    lastSyncedFp = nextFp;
    deps.emitUpdatePlots(nextCloned);
    deps.invalidateC2dCache();
    deps.ensureFlowLoop();
    deps.requestRender();

    if (prevFp === nextFp) return;

    if (deps.isPersistEnabled()) {
      writeToDocument(nextCloned, label, {
        recordHistory: opts?.recordHistory ?? true,
        allowMerge: opts?.allowMerge ?? false,
      });
    } else if (opts?.recordHistory !== false) {
      pushLocalUndo(prev);
    }
  };

  /** 拖拽移动/拉手柄过程中的实时预览更新（不入历史栈、不写文档，避免高频 JSON.stringify） */
  const previewPlots = (nextPlots: readonly TacticalPlotItem[]): void => {
    lastPreviewRef = nextPlots;
    deps.emitUpdatePlots(nextPlots);
    deps.invalidateC2dCache();
    deps.requestRender();
  };

  /** 响应外部标绘数据变动（支持深比较） */
  const syncExternalPlotsChange = (
    nextPlots: readonly TacticalPlotItem[],
    prevPlots?: readonly TacticalPlotItem[]
  ): void => {
    if (nextPlots === lastPreviewRef) return;
    const nextFp = plotsFingerprint(nextPlots);
    if (nextFp === lastSyncedFp) return;
    lastSyncedFp = nextFp;
    if (deps.isPersistEnabled()) {
      const engine = deps.getEngine();
      if (!engine || engine.isReadonly()) return;
      const docPlots = deserializeTacticalPlotsFromDoc(engine.getDocument(), deps.getExtensionKey());
      if (plotsFingerprint(docPlots) !== nextFp) {
        writeToDocument(nextPlots, 'tacticalPlot.sync', { recordHistory: true, allowMerge: true });
      }
    } else if (prevPlots && plotsFingerprint(prevPlots) !== nextFp) {
      pushLocalUndo(prevPlots);
    }
    deps.invalidateC2dCache();
    deps.ensureFlowLoop();
    deps.requestRender();
  };

  /** 引擎文档变更（含 engine.history.undo / redo / load）时回流同步标绘 */
  const syncFromEngineDoc = (): void => {
    if (internalWritingDoc || !deps.isPersistEnabled()) return;
    const engine = deps.getEngine();
    if (!engine) return;
    const docPlots = deserializeTacticalPlotsFromDoc(engine.getDocument(), deps.getExtensionKey());
    const docFp = plotsFingerprint(docPlots);
    const curFp = plotsFingerprint(deps.getPlots());
    if (docFp !== curFp) {
      lastPreviewRef = null;
      lastSyncedFp = docFp;
      deps.emitUpdatePlots(docPlots);
      deps.invalidateC2dCache();
      deps.ensureFlowLoop();
      deps.requestRender();
    }
  };

  /** 切换持久化开关时的平滑迁移 */
  const handlePersistSwitch = (enabled: boolean): void => {
    const engine = deps.getEngine();
    if (!engine) return;
    const extKey = deps.getExtensionKey();
    const curPlots = deps.getPlots();
    if (enabled) {
      localUndoStack = [];
      localRedoStack = [];
      const docPlots = deserializeTacticalPlotsFromDoc(engine.getDocument(), extKey);
      if (curPlots.length === 0 && docPlots.length > 0) {
        lastSyncedFp = plotsFingerprint(docPlots);
        deps.emitUpdatePlots(docPlots);
        deps.invalidateC2dCache();
        deps.ensureFlowLoop();
        deps.requestRender();
      } else if (curPlots.length > 0 && plotsFingerprint(curPlots) !== plotsFingerprint(docPlots)) {
        writeToDocument(curPlots, 'tacticalPlot.persistEnable', { recordHistory: false });
      }
    } else {
      const doc = engine.getDocument();
      if (doc.extensions && extKey in doc.extensions && !engine.isReadonly()) {
        writeToDocument([], 'tacticalPlot.persistDisable', { recordHistory: false });
      }
      lastSyncedFp = plotsFingerprint(curPlots);
    }
  };

  const canUndoLocal = (): boolean => !deps.isPersistEnabled() && localUndoStack.length > 0;
  const canRedoLocal = (): boolean => !deps.isPersistEnabled() && localRedoStack.length > 0;
  const getTopUndoSeq = (): number =>
    !deps.isPersistEnabled() ? (localUndoStack[localUndoStack.length - 1]?.seq ?? 0) : 0;
  const getTopRedoSeq = (): number =>
    !deps.isPersistEnabled() ? (localRedoStack[localRedoStack.length - 1]?.seq ?? 0) : 0;

  const undoLocalOnly = (): boolean => {
    if (deps.isPersistEnabled() || localUndoStack.length === 0) return false;
    const entry = localUndoStack.pop()!;
    localRedoStack.push({
      plots: cloneTacticalPlots(deps.getPlots()),
      seq: nextHistoryActionSeq(),
    });
    lastPreviewRef = null;
    lastSyncedFp = plotsFingerprint(entry.plots);
    deps.emitUpdatePlots(entry.plots);
    deps.invalidateC2dCache();
    deps.ensureFlowLoop();
    deps.requestRender();
    return true;
  };

  const redoLocalOnly = (): boolean => {
    if (deps.isPersistEnabled() || localRedoStack.length === 0) return false;
    const entry = localRedoStack.pop()!;
    localUndoStack.push({
      plots: cloneTacticalPlots(deps.getPlots()),
      seq: nextHistoryActionSeq(),
    });
    lastPreviewRef = null;
    lastSyncedFp = plotsFingerprint(entry.plots);
    deps.emitUpdatePlots(entry.plots);
    deps.invalidateC2dCache();
    deps.ensureFlowLoop();
    deps.requestRender();
    return true;
  };

  const undoTacticalPlot = (): boolean => {
    if (deps.isPersistEnabled()) {
      const engine = deps.getEngine();
      if (!engine || !engine.history.canUndo) return false;
      engine.history.undo();
      return true;
    }
    return undoLocalOnly();
  };

  const redoTacticalPlot = (): boolean => {
    if (deps.isPersistEnabled()) {
      const engine = deps.getEngine();
      if (!engine || !engine.history.canRedo) return false;
      engine.history.redo();
      return true;
    }
    return redoLocalOnly();
  };

  const saveTacticalPlotsToDocument = (): void => {
    writeToDocument(deps.getPlots(), 'tacticalPlot.saveToDocument', { recordHistory: true });
  };

  const loadTacticalPlotsFromDocument = (): TacticalPlotItem[] => {
    const engine = deps.getEngine();
    if (!engine) return [];
    const docPlots = deserializeTacticalPlotsFromDoc(engine.getDocument(), deps.getExtensionKey());
    lastSyncedFp = plotsFingerprint(docPlots);
    deps.emitUpdatePlots(docPlots);
    deps.invalidateC2dCache();
    deps.ensureFlowLoop();
    deps.requestRender();
    return docPlots;
  };

  return {
    commitPlots,
    previewPlots,
    syncExternalPlotsChange,
    syncFromEngineDoc,
    handlePersistSwitch,
    canUndoLocal,
    canRedoLocal,
    getTopUndoSeq,
    getTopRedoSeq,
    undoLocalOnly,
    redoLocalOnly,
    undoTacticalPlot,
    redoTacticalPlot,
    saveTacticalPlotsToDocument,
    loadTacticalPlotsFromDocument,
  };
}
