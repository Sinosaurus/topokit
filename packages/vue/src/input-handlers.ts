import type { Ref, ShallowRef } from 'vue';
import type {
  ElementId,
  HitTarget,
  I18nProvider,
  PluginCanvasToolHost,
  Point,
  TopoDocument,
  TopoEngineInstance,
} from '@nova-cbb/topo-core';
import { worldToBendRelative, type LodThresholdConfig } from '@nova-cbb/topo-scene';
import { EXTERNAL_STUB_PREFIX, isEditableEventTarget, isOnGroupBorder, RESIZE_CURSORS } from '@nova-cbb/topo-canvas';
import {
  computeMacroLodState,
  hitTestMacroClusterBubble,
  hitTestMacroEscapeNode,
  normalizeMacroConstellationConfig,
} from '@nova-cbb/topo-canvas';
import type { PickSnapshotResult } from '@nova-cbb/topo-canvas';
import type { InteractionMode, InteractionMutableState, MacroConstellationConfig, WheelMode } from './types';
import {
  computeZoomCameraTarget,
  screenDeltaToCameraDelta,
  type ViewProjectionState,
} from '@nova-cbb/topo-canvas';

export interface InputHandlersDeps {
  ix: InteractionMutableState;
  engineRef: ShallowRef<TopoEngineInstance | null>;
  canvasRef: Ref<HTMLCanvasElement | null>;
  selectionMirror: ShallowRef<readonly ElementId[]>;
  hoverTarget: ShallowRef<HitTarget | null>;
  spacePanning: Ref<boolean>;
  cam: { tx: number; ty: number; zoom: number };
  getInteractionMode: () => InteractionMode;
  getWheelMode: () => WheelMode;
  getI18n: () => I18nProvider;
  getDrillDownGroupId?: () => ElementId | null;
  onDrillDownGroup?: (groupId: ElementId | null) => void;
  getMacroConstellation?: () => boolean | MacroConstellationConfig | undefined;
  getEffectiveLodConfig?: () => LodThresholdConfig;
  getStaticScene: (engine: TopoEngineInstance) => {
    doc: TopoDocument;
    baseResolved: Record<string, [number, number]>;
    snap: PickSnapshotResult;
  };
  runSpatialHitTest: (worldPt: Point, snap: PickSnapshotResult) => HitTarget;
  toWorld: (clientX: number, clientY: number) => Point;
  cancelActiveDrag: () => void;
  getZoomBounds?: () => { min: number; max: number };
  getViewProjection?: () => ViewProjectionState;
  commitViewportZoom: (nextZoom: number) => number;
  zoomToCenter: (targetZoom: number) => void;
  focusNode?: (targetId: ElementId, targetZoom?: number, opts?: { animate?: boolean; durationMs?: number }) => void;
  fitView: () => void;
  openContextMenuAt: (clientX: number, clientY: number) => void;
  markCameraInteracting: () => void;
  requestRender: () => void;
  announceA11y: (msg: string) => void;
  emitSelection: (ids: readonly ElementId[]) => void;
  emitViewportChange: () => void;
  requestDelete?: (ids?: readonly ElementId[]) => Promise<boolean>;
  getCanvasToolHost?: () => PluginCanvasToolHost;
}

export function createInputHandlers(deps: InputHandlersDeps) {
  const {
    ix,
    engineRef,
    canvasRef,
    selectionMirror,
    hoverTarget,
    spacePanning,
    cam,
    getI18n,
    getStaticScene,
    runSpatialHitTest,
    toWorld,
    cancelActiveDrag,
    commitViewportZoom,
    openContextMenuAt,
    markCameraInteracting,
    requestRender,
    announceA11y,
  } = deps;
  const props = {
    get interactionMode() {
      return deps.getInteractionMode();
    },
    get wheelMode() {
      return deps.getWheelMode();
    },
  };

    const runChronologicalUndo = (engine: TopoEngineInstance): void => {
      const host = deps.getCanvasToolHost?.();
      let bestSeq = engine.history.canUndo ? engine.history.topUndoSeq : 0;
      let bestTool: ReturnType<TopoEngineInstance['plugins']['getCanvasTools']>[number] | null = null;
      for (const tool of engine.plugins.getCanvasTools()) {
        const st = tool.getTransientHistoryState?.();
        if (st && st.topUndoSeq > bestSeq) {
          bestSeq = st.topUndoSeq;
          bestTool = tool;
        }
      }
      if (bestTool?.undoTransient?.(host)) return;
      engine.history.undo();
    };

    const runChronologicalRedo = (engine: TopoEngineInstance): void => {
      const host = deps.getCanvasToolHost?.();
      let bestSeq = engine.history.canRedo ? engine.history.topRedoSeq : 0;
      let bestTool: ReturnType<TopoEngineInstance['plugins']['getCanvasTools']>[number] | null = null;
      for (const tool of engine.plugins.getCanvasTools()) {
        const st = tool.getTransientHistoryState?.();
        if (st && st.topRedoSeq > bestSeq) {
          bestSeq = st.topRedoSeq;
          bestTool = tool;
        }
      }
      if (bestTool?.redoTransient?.(host)) return;
      engine.history.redo();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.value;
      if (!engine) return;

      // Undo / Redo 快捷键（按全局单调操作序号精确穿插撤销/重做引擎事务与画布工具瞬态栈）
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (engine.isReadonly()) return;
        e.preventDefault();
        if (e.shiftKey) {
          runChronologicalRedo(engine);
        } else {
          runChronologicalUndo(engine);
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (engine.isReadonly()) return;
        e.preventDefault();
        runChronologicalRedo(engine);
        return;
      }

      const canvasTools = engine.plugins?.getCanvasTools?.() ?? [];
      const keyToolHost = deps.getCanvasToolHost?.();
      if (canvasTools.length > 0 && keyToolHost) {
        const keyEv = {
          key: e.key,
          shiftKey: e.shiftKey,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
          isEditableTarget: isEditableEventTarget(e.target),
        };
        for (let i = 0; i < canvasTools.length; i++) {
          if (canvasTools[i]!.onKeyDown?.(keyEv, keyToolHost)) {
            e.preventDefault();
            return;
          }
        }
      }

      // Esc 取消拖拽、清空节点选中或逐层退出分组下钻
      if (e.key === 'Escape') {
        e.preventDefault();
        if (ix.dragMode !== 'none') {
          cancelActiveDrag();
          announceA11y(getI18n().t('a11y.dragCancelled'));
        } else if (selectionMirror.value.length > 0) {
          engine.selection.clear();
        } else {
          const curDrill = deps.getDrillDownGroupId?.() ?? null;
          if (curDrill) {
            const parentId = engine.state.getGroup(curDrill)?.parentId ?? null;
            deps.onDrillDownGroup?.(parentId);
          }
        }
        return;
      }

      // Tab / Shift+Tab 键盘遍历可见节点与可见分组（a11y）
      if (e.key === 'Tab') {
        const doc = engine.getDocument();
        const vis = engine.getVisibleProjection();
        const focusable: ElementId[] = [
          ...doc.graph.nodes.filter(n => vis.visibleNodes.has(n.id)).map(n => n.id),
          ...doc.groups.filter(g => !vis.hiddenGroups.has(g.id)).map(g => g.id),
        ];
        if (focusable.length === 0) return;
        e.preventDefault();
        const curId = selectionMirror.value[0];
        const idx = curId ? focusable.indexOf(curId) : -1;
        const nextIdx = e.shiftKey
          ? (idx <= 0 ? focusable.length - 1 : idx - 1)
          : (idx + 1) % focusable.length;
        const nextId = focusable[nextIdx]!;
        engine.selection.set([nextId]);
        return;
      }

      // Enter 折叠或展开选中的分组（Space 释放给按住平移画布）
      if (e.key === 'Enter') {
        const firstSel = selectionMirror.value[0];
        if (firstSel && engine.state.getGroup(firstSel)) {
          e.preventDefault();
          const cur = engine.groups.getPhase(firstSel);
          engine.execute('group.toggle', {
            groupId: firstSel,
            state: cur.phase === 'collapsed' ? 'expanded' : 'collapsed',
          });
        }
        return;
      }

      // Delete / Backspace 删除选中的节点与连线（支持二次确认弹框）
      if ((e.key === 'Delete' || e.key === 'Backspace') && !isEditableEventTarget(e.target)) {
        if (engine.isReadonly()) return;
        if (selectionMirror.value.length === 0) return;
        const removeIds = selectionMirror.value.filter(
          id => engine.state.getNode(id) !== undefined || engine.state.getEdge(id) !== undefined
        );
        if (removeIds.length > 0) {
          e.preventDefault();
          if (deps.requestDelete) {
            void deps.requestDelete(removeIds);
          } else {
            const removeNodes = removeIds.filter(id => engine.state.getNode(id) !== undefined);
            const removeEdges = removeIds.filter(id => engine.state.getEdge(id) !== undefined);
            engine.execute('graph.applyPatch', {
              removeNodes,
              removeEdges,
              cascade: 'remove-edges',
              attrsMerge: 'shallow-merge',
            });
            engine.selection.clear();
          }
        }
        return;
      }

      // 方向键微调选中节点（Shift 4 倍步进）
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (engine.isReadonly()) return;
        const nodeIds = selectionMirror.value.filter(id => engine.state.getNode(id) !== undefined);
        if (nodeIds.length === 0) return;
        e.preventDefault();
        const step = e.shiftKey ? 40 : 10;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        engine.execute('node.move', { ids: nodeIds, delta: { x: dx, y: dy }, snap: false }, { allowMerge: true });
        announceA11y(getI18n().t('a11y.nodesMoved', { count: nodeIds.length, dx, dy }));
      }
    };

    const onDblClick = (e: MouseEvent) => {
      const engine = engineRef.value;
      if (!engine) return;
      const wPt = toWorld(e.clientX, e.clientY);
      const canvasEl = canvasRef.value;
      const { doc, baseResolved: positions, snap } = getStaticScene(engine);

      const canvasTools = engine.plugins?.getCanvasTools?.() ?? [];
      const dblToolHost = deps.getCanvasToolHost?.();
      if (canvasTools.length > 0 && canvasEl && dblToolHost) {
        const rect = canvasEl.getBoundingClientRect();
        const preHit = runSpatialHitTest(wPt, snap);
        const dblEv = {
          world: wPt,
          screen: { x: e.clientX - rect.left, y: e.clientY - rect.top },
          client: { x: e.clientX, y: e.clientY },
          button: e.button,
          shiftKey: e.shiftKey,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
          underlyingTopologyHit: preHit.kind !== 'canvas',
        };
        for (let i = 0; i < canvasTools.length; i++) {
          if (canvasTools[i]!.onDblClick?.(dblEv, dblToolHost)) return;
        }
      }

      // 宏观星图 L0 阶段：优先检测双击逃逸信标/标签（飞跃定位至该设备），其次检测双击聚簇气泡（平滑下钻展开分组）
      const rawMacro = deps.getMacroConstellation?.();
      const lodCfg = deps.getEffectiveLodConfig?.();
      const canvas = canvasRef.value;
      if (rawMacro && lodCfg && canvas) {
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const escNodeId = hitTestMacroEscapeNode(snap, sx, sy, 5);
        if (escNodeId) {
          engine.selection.set([escNodeId]);
          deps.focusNode?.(escNodeId, 1.12, { animate: true, durationMs: 380 });
          return;
        }
        const bubbleGroupId = hitTestMacroClusterBubble({
          screenX: sx,
          screenY: sy,
          zoom: cam.zoom,
          tx: cam.tx,
          ty: cam.ty,
          viewProjection: deps.getViewProjection?.(),
          rawConfig: rawMacro,
          lodCfg,
          doc,
          engine,
          snapshot: snap,
        });
        if (bubbleGroupId) {
          deps.onDrillDownGroup?.(bubbleGroupId);
          return;
        }
      }

      const hit = runSpatialHitTest(wPt, snap);

      // 双击下钻视图中的外部连接代理节点：退出下钻并聚焦对应外部节点
      if (hit.kind === 'node' && hit.id && hit.id.startsWith(EXTERNAL_STUB_PREFIX)) {
        const realId = hit.id.slice(EXTERNAL_STUB_PREFIX.length);
        deps.onDrillDownGroup?.(null);
        if (engine.state.getNode(realId)) {
          engine.selection.set([realId]);
        }
        return;
      }

      // 宏观星图 L0 阶段若双击到被气泡覆盖的簇内节点或分组内部区域，同样直接下钻该分组
      const macroCfg = normalizeMacroConstellationConfig(rawMacro);
      const isMacroL0Active = Boolean(
        macroCfg &&
          lodCfg &&
          doc.graph.nodes.length >= macroCfg.minNodeCount &&
          computeMacroLodState(cam.zoom, lodCfg, macroCfg).clusterMix > 0.12
      );
      if (isMacroL0Active && hit.kind === 'node' && hit.id) {
        const gid = engine.state.getNode(hit.id)?.groupId;
        if (gid && gid !== (deps.getDrillDownGroupId?.() ?? null)) {
          deps.onDrillDownGroup?.(gid);
          return;
        }
      }

      // 双击分组（标题栏/边框/折叠态卡片，或宏观星图 L0 任意簇内区域）：下钻到仅展示该分组内部的视图
      if ((hit.kind === 'group' || hit.kind === 'group-header') && hit.id) {
        const isCollapsed = engine.groups.getCollapsedIds().has(hit.id);
        let allowDrillDown = hit.kind === 'group-header' || isCollapsed || isMacroL0Active;
        if (!allowDrillDown) {
          const grp = snap.groups.find(g => g.id === hit.id);
          allowDrillDown = Boolean(grp && isOnGroupBorder(wPt, grp.frame, 10 / Math.max(cam.zoom, 1e-4)));
        }
        if (allowDrillDown) {
          deps.onDrillDownGroup?.(hit.id);
        }
        return;
      }

      if (engine.isReadonly()) return;

      if (hit.kind === 'overlay-handle' && hit.id) {
        const curOv = doc.views[doc.activeView]?.edgeRoutes?.[hit.id];
        engine.execute('edge.setRoute', {
          edgeId: hit.id,
          route: { mode: 'orthogonal', cornerRadius: curOv?.cornerRadius ?? 6 },
        });
        return;
      }

      if (hit.kind === 'edge-bend' && hit.id && hit.index !== -1) {
        const ov = doc.views[doc.activeView]?.edgeRoutes?.[hit.id];
        if (ov?.bends) {
          const idx = hit.index ?? 0;
          const remaining = ov.bends.filter((_, i) => i !== idx);
          engine.execute('edge.setRoute', {
            edgeId: hit.id,
            route: remaining.length > 0 ? { mode: 'manual-bends', bends: remaining } : null,
          });
        }
        return;
      }

      if ((hit.kind === 'edge' || hit.kind === 'edge-label') && hit.id && !hit.id.startsWith('agg:')) {
        const edge = doc.graph.edges.find(ed => ed.id === hit.id);
        if (edge && positions[edge.source] && positions[edge.target]) {
          const sp = positions[edge.source]!;
          const tp = positions[edge.target]!;
          const rel = worldToBendRelative({ x: sp[0], y: sp[1] }, { x: tp[0], y: tp[1] }, wPt);
          const ov = doc.views[doc.activeView]?.edgeRoutes?.[edge.id];
          const prevBends = ov?.mode === 'manual-bends' && ov.bends ? [...ov.bends] : [];
          const smooth = e.shiftKey ? false : (prevBends[0]?.smooth ?? true);
          const nextBends = [...prevBends, { t: rel.t, n: rel.n, smooth }].sort((a, b) => a.t - b.t);
          engine.selection.set([edge.id]);
          engine.execute('edge.setRoute', {
            edgeId: edge.id,
            route: { mode: 'manual-bends', bends: nextBends },
          });
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const engine = engineRef.value;
      const canvas = canvasRef.value;
      if (!engine || !canvas) return;
      markCameraInteracting();

      const isPinchOrModZoom = e.ctrlKey || e.metaKey;
      const isTwoAxisPan =
        !isPinchOrModZoom &&
        (props.wheelMode === 'pan' || (props.wheelMode === 'auto' && Math.abs(e.deltaX) > 0.5));

      const proj = deps.getViewProjection?.();
      if (isTwoAxisPan) {
        if (proj?.active) {
          const delta = screenDeltaToCameraDelta(proj, -e.deltaX, -e.deltaY);
          cam.tx += delta.x;
          cam.ty += delta.y;
        } else {
          cam.tx -= e.deltaX;
          cam.ty -= e.deltaY;
        }
        engine.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom });
        requestRender();
        return;
      }

      if (!isPinchOrModZoom && e.shiftKey) {
        const rawDx = -(Math.abs(e.deltaX) > 0.5 ? e.deltaX : e.deltaY);
        if (proj?.active) {
          const delta = screenDeltaToCameraDelta(proj, rawDx, 0);
          cam.tx += delta.x;
          cam.ty += delta.y;
        } else {
          cam.tx += rawDx;
        }
        engine.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom });
        requestRender();
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = isPinchOrModZoom
        ? Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.01)
        : e.deltaY < 0
          ? 1.14
          : 1 / 1.14;
      const zoomBounds = deps.getZoomBounds?.() ?? { min: 0.08, max: 3.5 };
      const nextZoom = Math.max(zoomBounds.min, Math.min(zoomBounds.max, cam.zoom * factor));
      if (proj?.active) {
        const nextCam = computeZoomCameraTarget(proj, sx, sy, nextZoom);
        cam.tx = nextCam.tx;
        cam.ty = nextCam.ty;
      } else {
        const ratio = nextZoom / cam.zoom;
        cam.tx = sx - (sx - cam.tx) * ratio;
        cam.ty = sy - (sy - cam.ty) * ratio;
      }
      commitViewportZoom(nextZoom);
      requestRender();
    };

    const onContextmenu = (e: MouseEvent) => {
      e.preventDefault();
      openContextMenuAt(e.clientX, e.clientY);
    };

    const computeCursor = (): string => {
      if (ix.dragMode === 'pan') return 'grabbing';
      if (props.interactionMode === 'pan' || spacePanning.value) return 'grab';
      const canvasTools = engineRef.value?.plugins?.getCanvasTools?.() ?? [];
      for (let i = 0; i < canvasTools.length; i++) {
        const c = canvasTools[i]!.getCursor?.();
        if (c) return c;
      }
      if (ix.dragMode === 'connect' || props.interactionMode === 'connect') return 'crosshair';
      if (ix.dragMode === 'resize' && ix.resizingState) {
        return RESIZE_CURSORS[ix.resizingState.handleIndex] ?? 'nwse-resize';
      }
      if (
        ix.dragMode === 'node' ||
        ix.dragMode === 'group' ||
        ix.dragMode === 'bend' ||
        ix.dragMode === 'ortho' ||
        ix.dragMode === 'endpoint'
      ) {
        return 'move';
      }
      const hk = hoverTarget.value?.kind;
      if (hk === 'connect-handle') return 'crosshair';
      if (hk === 'resize-handle') {
        return RESIZE_CURSORS[hoverTarget.value?.index ?? 0] ?? 'nwse-resize';
      }
      if (hk === 'overlay-handle' || hk === 'edge-bend' || hk === 'edge-endpoint') return 'move';
      if (hk === 'node' || hk === 'group-header' || hk === 'group-toggle' || hk === 'edge' || hk === 'edge-label') {
        return 'pointer';
      }
      return 'default';
    };


  return {
    onKeyDown,
    onDblClick,
    onWheel,
    onContextmenu,
    computeCursor,
  };
}
