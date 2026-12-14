import type { Ref, ShallowRef } from 'vue';
import type {
  ElementId,
  HitTarget,
  I18nProvider,
  Point,
  TopoDocument,
  TopoEngineInstance,
} from '@nova-cbb/topo-core';
import { worldToBendRelative } from '@nova-cbb/topo-scene';
import { isEditableEventTarget, isOnGroupBorder, RESIZE_CURSORS } from './geometry-helpers';
import type { PickSnapshotResult } from './scene-builder';
import type { InteractionMode, InteractionMutableState, WheelMode } from './types';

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
  getStaticScene: (engine: TopoEngineInstance) => {
    doc: TopoDocument;
    baseResolved: Record<string, [number, number]>;
    snap: PickSnapshotResult;
  };
  runSpatialHitTest: (worldPt: Point, snap: PickSnapshotResult) => HitTarget;
  toWorld: (clientX: number, clientY: number) => Point;
  cancelActiveDrag: () => void;
  commitViewportZoom: (nextZoom: number) => number;
  zoomToCenter: (targetZoom: number) => void;
  fitView: () => void;
  openContextMenuAt: (clientX: number, clientY: number) => void;
  markCameraInteracting: () => void;
  requestRender: () => void;
  announceA11y: (msg: string) => void;
  emitSelection: (ids: readonly ElementId[]) => void;
  emitViewportChange: () => void;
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

    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.value;
      if (!engine) return;

      // Undo / Redo 快捷键
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (engine.isReadonly()) return;
        e.preventDefault();
        if (e.shiftKey) engine.history.redo();
        else engine.history.undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (engine.isReadonly()) return;
        e.preventDefault();
        engine.history.redo();
        return;
      }

      // Esc 取消拖拽或清空选中
      if (e.key === 'Escape') {
        e.preventDefault();
        if (ix.dragMode !== 'none') {
          cancelActiveDrag();
          announceA11y(getI18n().t('a11y.dragCancelled'));
        } else {
          engine.selection.clear();
        }
        return;
      }

      // Tab / Shift+Tab 键盘遍历可见节点与分组（a11y）
      if (e.key === 'Tab') {
        const doc = engine.getDocument();
        const vis = engine.getVisibleProjection();
        const focusable: ElementId[] = [
          ...doc.graph.nodes.filter(n => vis.visibleNodes.has(n.id)).map(n => n.id),
          ...doc.groups.map(g => g.id),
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

      // Delete / Backspace 删除选中的节点与连线
      if ((e.key === 'Delete' || e.key === 'Backspace') && !isEditableEventTarget(e.target)) {
        if (engine.isReadonly() || selectionMirror.value.length === 0) return;
        const removeNodes = selectionMirror.value.filter(id => engine.state.getNode(id) !== undefined);
        const removeEdges = selectionMirror.value.filter(id => engine.state.getEdge(id) !== undefined);
        if (removeNodes.length > 0 || removeEdges.length > 0) {
          e.preventDefault();
          engine.execute('graph.applyPatch', {
            removeNodes,
            removeEdges,
            cascade: 'remove-edges',
            attrsMerge: 'shallow-merge',
          });
          engine.selection.clear();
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
      const { doc, baseResolved: positions, snap } = getStaticScene(engine);
      const hit = runSpatialHitTest(wPt, snap);

      if ((hit.kind === 'group' || hit.kind === 'group-header') && hit.id) {
        const isCollapsed = engine.groups.getCollapsedIds().has(hit.id);
        let allowToggle = hit.kind === 'group-header' || isCollapsed;
        if (!allowToggle) {
          const grp = snap.groups.find(g => g.id === hit.id);
          allowToggle = Boolean(grp && isOnGroupBorder(wPt, grp.frame, 8 / Math.max(cam.zoom, 1e-4)));
        }
        if (allowToggle) {
          const cur = engine.groups.getPhase(hit.id);
          engine.execute('group.toggle', {
            groupId: hit.id,
            state: cur.phase === 'collapsed' ? 'expanded' : 'collapsed',
          });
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

      if (isTwoAxisPan) {
        cam.tx -= e.deltaX;
        cam.ty -= e.deltaY;
        engine.viewport.setState({ x: cam.tx, y: cam.ty, zoom: cam.zoom });
        requestRender();
        return;
      }

      if (!isPinchOrModZoom && e.shiftKey) {
        cam.tx -= Math.abs(e.deltaX) > 0.5 ? e.deltaX : e.deltaY;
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
      const nextZoom = Math.max(0.08, Math.min(3.5, cam.zoom * factor));
      const ratio = nextZoom / cam.zoom;
      cam.tx = sx - (sx - cam.tx) * ratio;
      cam.ty = sy - (sy - cam.ty) * ratio;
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
