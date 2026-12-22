import {
  type ElementId,
  type HitTarget,
  type I18nProvider,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
  type ZoneInstance,
} from '@nova-cbb/topo-core';
import {
  parseCssColorToRgbaFloat,
  resolveScreenSpaceSeparation,
  resolveSemanticLodLevel,
  rgbaTupleToCss,
  type LodThresholdConfig,
  type PickableNode,
  type RgbaFloat,
  type SnapGuide,
} from '@nova-cbb/topo-scene';
import {
  drawRoundRectPath,
  resolveFlowPalette,
  truncateText,
} from './canvas-primitives';
import type { PickSnapshotResult } from './scene-builder';
import { EMPTY_GROUP_MAP, EMPTY_ID_SET, getOrCreateSnapshotNodeCache } from './scene-render-cache';
import {
  drawCollapsedGroupNodeCard,
  drawEvaluatedSceneNode,
  type NodeRenderSharedContext,
} from './scene-node-primitives';
import { drawNodeUnderlay } from './node-decorations';
import { computeGrowProgress, resolveEdgeAnimation } from './animation-helpers';
import { clearMacroRenderedHits, prepareMacroConstellationFrame, renderMacroConstellationOverlay } from './macro-constellation';
import { renderSceneOverlaysAndWatermark, renderZonesAndGroups } from './scene-overlays';
import { renderSceneEdges } from './scene-edges';
import {
  applyGroundPlaneTransform,
  computeProjectedWorldBounds,
  drawIsometricFloorGrid,
  drawNodeGroundShadow25D,
  projectWorldToScreen,
} from './view-projection';
import type {
  ConnectingEdgeState,
  DragMode,
  DraggingEndpointState,
  DrawSceneOptions,
  EdgeAnimationConfig,
  FlowAnimationState,
  MacroConstellationConfig,
  NodeAnimationConfig,
  ResizingState,
} from './types';
import type { WebGL2EdgeInstance, WebGL2ShapeInstance } from './webgl2-renderer';

export interface SceneRendererDeps {
  engine: TopoEngineInstance | null;
  getEffectiveLodConfig: () => LodThresholdConfig;
  getI18n: () => I18nProvider;
  getStaticScene: (engine: TopoEngineInstance) => {
    doc: TopoDocument;
    zones: ZoneInstance[];
    snap: PickSnapshotResult;
  };
  computeEffectivePositions: (
    doc: TopoDocument,
    includeDragDelta?: boolean
  ) => { positions: Record<string, [number, number]>; zones: ZoneInstance[] };
  buildPickSnapshot: (
    doc: TopoDocument,
    positions: Record<string, [number, number]>,
    previewDetachNodes?: boolean
  ) => PickSnapshotResult;
  selection: readonly ElementId[];
  hoverTarget: HitTarget | null;
  highlightedIds?: ReadonlySet<ElementId> | null;
  dimmedIds?: ReadonlySet<ElementId> | null;
  edgeWidthScale?: number;
  focusMode?: boolean;
  macroConstellation?: boolean | MacroConstellationConfig;
  flowAnimation?: FlowAnimationState | null;
  nodeAnimations?: Readonly<Record<ElementId, NodeAnimationConfig>> | null;
  edgeAnimations?: Readonly<Record<ElementId, EdgeAnimationConfig>> | null;
  dragMode: DragMode;
  curDragWorld: { x: number; y: number };
  draggingIds: readonly ElementId[];
  dropTargetGroupId: ElementId | null;
  dropTargetZoneKey: string | null;
  detachFromGroup: boolean;
  detachFromZone: boolean;
  draggingEndpoint: DraggingEndpointState | null;
  connectingState?: ConnectingEdgeState | null;
  resizingState: ResizingState | null;
  preDragZoneFrames: readonly { zoneKey: string; label: string; frame: Rect }[];
  brushRect: Rect | null;
  activeSnapGuides: readonly SnapGuide[];
  flowPhase: number;
  setLastFixedHitBoxes: (boxes: Array<{ id: ElementId; rect: Rect }>) => void;
  onImageLoaded?: () => void;
}

export function renderSceneOnContext(
  ctx: CanvasRenderingContext2D,
  opts: DrawSceneOptions,
  deps: SceneRendererDeps,
  glCollectors?: {
    bgShapes: WebGL2ShapeInstance[];
    edges: WebGL2EdgeInstance[];
    fgShapes: WebGL2ShapeInstance[];
    clearColor: RgbaFloat;
  }
): void {
  const engineRef = { value: deps.engine };
  const selectionMirror = { value: deps.selection };
  const hoverTarget = { value: deps.hoverTarget };
  const props = {
    highlightedIds: deps.highlightedIds,
    dimmedIds: deps.dimmedIds,
    flowAnimation: deps.flowAnimation,
  };
  const {
    getEffectiveLodConfig,
    getI18n,
    getStaticScene,
    computeEffectivePositions,
    buildPickSnapshot,
    dragMode,
    curDragWorld,
    draggingIds,
    dropTargetGroupId,
    dropTargetZoneKey,
    detachFromGroup,
    detachFromZone,
    draggingEndpoint,
    connectingState,
    resizingState,
    preDragZoneFrames,
    brushRect,
    activeSnapGuides,
    flowPhase,
  } = deps;
  let lastFixedHitBoxes: Array<{ id: ElementId; rect: Rect }> = [];
      const engine = engineRef.value;
      if (!engine) return;

      const lodCfg = getEffectiveLodConfig();
      const semLod = resolveSemanticLodLevel(opts.zoom, lodCfg);
      const i18n = getI18n();
      const theme = engine.theme.getCurrent();
      const previewDetach = opts.includeOverlays && dragMode === 'node';
      const canReuseStatic =
        !opts.includeOverlays ||
        dragMode === 'none' ||
        dragMode === 'pan' ||
        dragMode === 'brush';
      let doc: TopoDocument;
      let zoneList: ZoneInstance[];
      let snapshot: ReturnType<typeof buildPickSnapshot>;
      if (canReuseStatic) {
        const sc = getStaticScene(engine);
        doc = sc.doc;
        zoneList = sc.zones;
        snapshot = sc.snap;
      } else {
        doc = engine.getDocument();
        const eff = computeEffectivePositions(doc, true);
        zoneList = eff.zones;
        snapshot = buildPickSnapshot(doc, eff.positions, previewDetach);
      }
      const selectedSet = new Set(opts.includeOverlays ? selectionMirror.value : []);
      const lensState = engine.lenses.compose();
      const hasActiveLenses = lensState.activeLensIds.length > 0;
      const hiSet: ReadonlySet<ElementId> = !hasActiveLenses
        ? (props.highlightedIds ?? EMPTY_ID_SET)
        : !props.highlightedIds || props.highlightedIds.size === 0
          ? lensState.highlightedIds
          : new Set<ElementId>([...props.highlightedIds, ...lensState.highlightedIds]);
      let dimSet: ReadonlySet<ElementId>;
      if (!hasActiveLenses) {
        dimSet = props.dimmedIds ?? EMPTY_ID_SET;
      } else if ((!props.dimmedIds || props.dimmedIds.size === 0) && (!props.highlightedIds || props.highlightedIds.size === 0)) {
        dimSet = lensState.dimmedIds;
      } else {
        const mergedInitialDim = new Set<ElementId>([
          ...(props.dimmedIds ?? []),
          ...lensState.dimmedIds,
        ]);
        for (const hid of hiSet) mergedInitialDim.delete(hid);
        dimSet = mergedInitialDim;
      }
      if (deps.focusMode && opts.includeOverlays) {
        const focusNodeSeeds = new Set<ElementId>();
        const focusEdgeSeeds = new Set<ElementId>();
        const hv = hoverTarget.value;
        if (hv?.id) {
          if (hv.kind === 'node') focusNodeSeeds.add(hv.id);
          else if (hv.kind === 'edge' || hv.kind === 'edge-label') focusEdgeSeeds.add(hv.id);
        }
        if (focusNodeSeeds.size === 0 && focusEdgeSeeds.size === 0 && selectedSet.size > 0) {
          for (const sid of selectedSet) {
            if (snapshot.edgeEndpoints.has(sid)) focusEdgeSeeds.add(sid);
            else focusNodeSeeds.add(sid);
          }
        }
        if (focusNodeSeeds.size > 0 || focusEdgeSeeds.size > 0) {
          const keepIds = new Set<ElementId>([...focusNodeSeeds, ...focusEdgeSeeds]);
          for (const [eid, ep] of snapshot.edgeEndpoints) {
            if (focusEdgeSeeds.has(eid)) {
              keepIds.add(ep.source);
              keepIds.add(ep.target);
            } else if (focusNodeSeeds.has(ep.source) || focusNodeSeeds.has(ep.target)) {
              keepIds.add(eid);
              keepIds.add(ep.source);
              keepIds.add(ep.target);
            }
          }
          const mergedDim = new Set<ElementId>(dimSet);
          for (const pn of snapshot.nodes) {
            if (!keepIds.has(pn.id)) mergedDim.add(pn.id);
          }
          for (const pe of snapshot.edges) {
            if (!keepIds.has(pe.id)) mergedDim.add(pe.id);
          }
          dimSet = mergedDim;
        }
      }

      const bgCss = rgbaTupleToCss(theme.colors.get('color.canvas.bg'), '#0B101B');
      const zoneBg = rgbaTupleToCss(theme.colors.get('color.zone.bg'), 'rgba(20,30,48,0.65)');
      const zoneBorder = rgbaTupleToCss(theme.colors.get('color.zone.border'), '#334155');
      const surfaceCss = rgbaTupleToCss(theme.colors.get('color.node.surface'), '#172134');
      const borderDefault = rgbaTupleToCss(theme.colors.get('color.node.border'), '#38BDF8');
      const textPrim = rgbaTupleToCss(theme.colors.get('color.text.primary'), '#F1F5F9');
      const textSec = rgbaTupleToCss(theme.colors.get('color.text.secondary'), '#94A3B8');
      const accentCss = rgbaTupleToCss(theme.colors.get('color.state.selected'), '#38BDF8');

      const bgRgba = parseCssColorToRgbaFloat(bgCss);
      const zoneBgRgba = parseCssColorToRgbaFloat(zoneBg);
      const zoneBorderRgba = parseCssColorToRgbaFloat(zoneBorder);
      const surfaceRgba = parseCssColorToRgbaFloat(surfaceCss);
      const borderDefaultRgba = parseCssColorToRgbaFloat(borderDefault);
      const accentRgba = parseCssColorToRgbaFloat(accentCss);

      if (glCollectors) {
        glCollectors.clearColor = bgRgba;
      }

      const cssW = opts.pixelWidth / opts.dpr;
      const cssH = opts.pixelHeight / opts.dpr;
      const cullPad = 180 / Math.max(opts.zoom, 0.1);
      const viewProj = opts.viewProjection;
      const is25d = Boolean(viewProj?.active);
      let viewMinX = -opts.tx / opts.zoom - cullPad;
      let viewMinY = -opts.ty / opts.zoom - cullPad;
      let viewMaxX = (cssW - opts.tx) / opts.zoom + cullPad;
      let viewMaxY = (cssH - opts.ty) / opts.zoom + cullPad;
      if (is25d && viewProj) {
        const b25 = computeProjectedWorldBounds(viewProj, cssW, cssH, cullPad);
        viewMinX = b25.minX;
        viewMinY = b25.minY;
        viewMaxX = b25.maxX;
        viewMaxY = b25.maxY;
      }
      ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
      if (opts.webglOverlayOnly) {
        ctx.clearRect(0, 0, cssW, cssH);
      } else {
        ctx.fillStyle = bgCss;
        ctx.fillRect(0, 0, cssW, cssH);
      }

      ctx.save();
      if (is25d && viewProj) {
        applyGroundPlaneTransform(ctx, viewProj);
        drawIsometricFloorGrid(ctx, viewProj, cssW, cssH, theme.colorScheme === 'light');
      } else {
        ctx.translate(opts.tx, opts.ty);
        ctx.scale(opts.zoom, opts.zoom);
      }

      const hasLiveMetrics = engine.liveMetrics.hasData();
      const liveVer = hasLiveMetrics ? engine.liveMetrics.getVersion() : 0;
      const nodeCache = getOrCreateSnapshotNodeCache(snapshot, engine, theme, semLod, liveVer);
      const docGroupById = doc.groups.length > 0 ? new Map(doc.groups.map(g => [g.id, g])) : EMPTY_GROUP_MAP;
      const macroFrame = prepareMacroConstellationFrame({
        rawConfig: deps.macroConstellation,
        zoom: opts.zoom,
        lodCfg,
        doc,
        engine,
        zoneList,
        snapshot,
        groupById: docGroupById,
        isLightTheme: theme.colorScheme === 'light',
        hasLiveMetrics,
      });

      const { groupById } = renderZonesAndGroups({
        ctx,
        opts,
        glCollectors,
        engine,
        doc,
        theme,
        i18n,
        zoneList,
        snapshot,
        selectedSet,
        hoverTarget: deps.hoverTarget,
        previewDetach,
        draggingIds,
        dropTargetGroupId,
        dropTargetZoneKey,
        detachFromGroup,
        zoneBg,
        zoneBorder,
        zoneBgRgba,
        zoneBorderRgba,
        textPrim,
        textSec,
        accentCss,
        semLod,
        macroGroupFrameAlpha: macroFrame ? macroFrame.lodState.groupFrameAlphaMul : undefined,
      });
      // 流转动画状态集合（逐步点亮 + 持续特殊加粗流动样式）与主题自适应叠加层色板
      const flowAnim = opts.includeOverlays && props.flowAnimation?.active ? props.flowAnimation : null;
      const flowPalette = resolveFlowPalette(theme, flowAnim?.color);
      const flowColor = flowPalette.activeColor;
      const flowActiveNodes = new Set<ElementId>();
      const flowCompletedNodes = new Set<ElementId>();
      const flowActiveEdges = new Set<ElementId>();
      const flowCompletedEdges = new Set<ElementId>();
      const flowStepBadgeByNode = new Map<ElementId, number>();
      for (const [eid, lf] of lensState.edgeFlows) {
        if (lf.enabled) flowActiveEdges.add(eid);
      }
      if (flowAnim) {
        flowAnim.steps.forEach((st, idx) => {
          st.nodeIds.forEach(nid => {
            if (!flowStepBadgeByNode.has(nid)) flowStepBadgeByNode.set(nid, idx + 1);
          });
          if (flowAnim.currentStep < 0 || idx === flowAnim.currentStep) {
            st.nodeIds.forEach(nid => flowActiveNodes.add(nid));
            st.edgeIds.forEach(eid => flowActiveEdges.add(eid));
          } else if (idx < flowAnim.currentStep) {
            st.nodeIds.forEach(nid => flowCompletedNodes.add(nid));
            st.edgeIds.forEach(eid => flowCompletedEdges.add(eid));
          }
        });
      }

      const hasBeforeEdgesLayers = engine.plugins.getRenderLayers('beforeEdges').length > 0;
      const hasAfterEdgesLayers = engine.plugins.getRenderLayers('afterEdges').length > 0;
      const hasAfterNodesLayers = engine.plugins.getRenderLayers('afterNodes').length > 0;
      const hasAfterOverlayLayers = engine.plugins.getRenderLayers('afterOverlay').length > 0;
      const hasAnyPluginLayer =
        hasBeforeEdgesLayers || hasAfterEdgesLayers || hasAfterNodesLayers || hasAfterOverlayLayers;
      const liveNodePositions: Record<ElementId, readonly [number, number]> = {};
      if (hasAnyPluginLayer) {
        for (let i = 0; i < snapshot.nodes.length; i++) {
          const pn = snapshot.nodes[i]!;
          if (pn.isCollapsedGroup) continue;
          liveNodePositions[pn.id] = [
            pn.bounds.x + pn.bounds.width * 0.5,
            pn.bounds.y + pn.bounds.height * 0.5,
          ];
        }
      }
      const pluginFrame = {
        tx: opts.tx,
        ty: opts.ty,
        zoom: opts.zoom,
        dpr: opts.dpr,
        width: cssW,
        height: cssH,
        phase: flowPhase,
        nodePositions: liveNodePositions,
        excludeNodeIds: opts.excludeNodeIds,
      };
      const runPluginRenderStage = (stage: 'beforeEdges' | 'afterEdges' | 'afterNodes' | 'afterOverlay') => {
        const layers = engine.plugins.getRenderLayers(stage);
        for (let i = 0; i < layers.length; i++) {
          ctx.save();
          try {
            layers[i]!.render(ctx, pluginFrame);
          } catch (err) {
            // 插件渲染钩子异常隔离，确保主画布不崩溃；记录告警便于排查
            console.warn(`[TopoView] plugin renderLayer failed at stage "${stage}":`, err);
          } finally {
            ctx.restore();
          }
        }
      };
      const excludeNodes = opts.excludeNodeIds;
      const excludeEdges = opts.excludeEdgeIds;
      const keepFlowFixed = flowAnim ? (flowAnim.keepNodesFixedSize ?? true) : false;
      const expandAllStepNodes = flowAnim ? (flowAnim.expandAllStepNodes ?? true) : false;
      const fixedScale = Math.max(1, 1 / Math.max(opts.zoom, 0.08));
      const specialFixedIds = new Set<ElementId>();
      const specialFixedQueue: Array<{ pn: PickableNode; nodeRec: NonNullable<ReturnType<typeof engine.state.getNode>> }> = [];

      const isSpecialFixedNode = (
        nodeRec: NonNullable<ReturnType<typeof engine.state.getNode>>,
        nodeId: ElementId
      ): boolean =>
        Boolean(
          nodeRec.attrs?.fixedLod === true ||
            nodeRec.attrs?.fixedSize === true ||
            nodeRec.attrs?.flowHighlight === true ||
            (keepFlowFixed &&
              (flowActiveNodes.has(nodeId) ||
                flowCompletedNodes.has(nodeId) ||
                (expandAllStepNodes && flowStepBadgeByNode.has(nodeId))))
        );

      // 2.5 节点底部衬底置底层（在连线与节点卡片之前绘制，绝不遮挡连线、节点边框或角标）
      const underlayNodeIds = new Set<ElementId>();
      if (semLod > 0 && nodeCache.hasAnyUnderlay) {
        for (const pn of snapshot.nodes) {
          if (pn.isExternalStub || pn.isCollapsedGroup) continue;
          if (excludeNodes && excludeNodes.has(pn.id)) continue;
          const b = pn.bounds;
          if (b.x + b.width < viewMinX || b.x > viewMaxX || b.y + b.height < viewMinY || b.y > viewMaxY) continue;
          const nodeRec = engine.state.getNode(pn.id);
          if (!nodeRec || isSpecialFixedNode(nodeRec, pn.id)) continue;
          const effectiveAttrs = hasLiveMetrics
            ? engine.liveMetrics.resolveNodeAttrs(nodeRec)
            : (nodeRec.attrs as Record<string, unknown>);
          if (!effectiveAttrs?.underlay) continue;
          const isSel = selectedSet.has(pn.id);
          const isHi = hiSet.has(pn.id);
          const isDim = !isSel && !isHi && dimSet.has(pn.id);
          underlayNodeIds.add(pn.id);
          drawNodeUnderlay(ctx, b, effectiveAttrs.underlay, theme, isDim ? 0.2 : 1, engine, deps.onImageLoaded);
        }
      }

      runPluginRenderStage('beforeEdges');

      const edgesDrewOnCanvas = renderSceneEdges({
        ctx,
        opts,
        glCollectors,
        underlayNodeIds: underlayNodeIds.size > 0 ? underlayNodeIds : undefined,
        engine,
        doc,
        theme,
        lensState,
        semLod,
        snapshot,
        selectedSet,
        hoverTarget: deps.hoverTarget,
        hiSet,
        dimSet,
        edgeWidthScale: deps.edgeWidthScale ?? 1,
        i18n,
        bgCss,
        flowAnim,
        edgeAnimations: deps.edgeAnimations,
        flowPalette,
        flowColor,
        flowActiveEdges,
        flowCompletedEdges,
        flowPhase,
        hasLiveMetrics,
        accentCss,
        textSec,
        viewMinX,
        viewMinY,
        viewMaxX,
        viewMaxY,
        macroFrame,
        runPluginRenderStage,
      });

      // 4. 节点卡片（声明式 NodeTemplate 求值）与折叠分组聚合卡片（含 CPU 视口裁剪）

      const overlayDirtyRef = {
        value:
          nodeCache.hasOverlappingNodes ||
          edgesDrewOnCanvas ||
          hasBeforeEdgesLayers ||
          hasAfterEdgesLayers ||
          is25d ||
          nodeCache.hasAnyUnderlay,
      };
      const nodeShared: NodeRenderSharedContext = {
        ctx,
        opts,
        glCollectors,
        engine,
        doc,
        theme,
        lodCfg,
        i18n,
        lensState,
        selectedSet,
        hiSet,
        dimSet,
        hoverTarget: deps.hoverTarget,
        draggingEndpoint,
        connectingState,
        hasLiveMetrics,
        flowAnim,
        nodeAnimations: deps.nodeAnimations,
        flowPalette,
        flowColor,
        flowActiveNodes,
        flowCompletedNodes,
        flowPhase,
        fixedScale,
        bgCss,
        bgRgba,
        surfaceCss,
        borderDefault,
        textPrim,
        textSec,
        accentCss,
        surfaceRgba,
        borderDefaultRgba,
        onImageLoaded: deps.onImageLoaded,
        overlayDirtyRef,
        nodeEvalCache: nodeCache.evals,
      };

      // 4a. 折叠分组与普通节点（支持 WebGL2 实例化、LOD 降级与 2.5D 深度排序立牌）
      const renderNodeList = is25d && viewProj
        ? [...snapshot.nodes].sort((na, nb) => {
            const ya = projectWorldToScreen(viewProj, na.bounds.x + na.bounds.width * 0.5, na.bounds.y + na.bounds.height * 0.5, 0).y;
            const yb = projectWorldToScreen(viewProj, nb.bounds.x + nb.bounds.width * 0.5, nb.bounds.y + nb.bounds.height * 0.5, 0).y;
            return ya - yb;
          })
        : snapshot.nodes;

      const beginBillboard25D = (bounds: Rect, elevation: number, alphaMulForRim: number): boolean => {
        if (!is25d || !viewProj || !viewProj.billboardNodes) return false;
        const ncx = bounds.x + bounds.width * 0.5;
        const ncy = bounds.y + bounds.height * 0.5;
        const topScr = projectWorldToScreen(viewProj, ncx, ncy, elevation);
        ctx.save();
        ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
        ctx.translate(topScr.x, topScr.y);
        ctx.scale(opts.zoom, opts.zoom);
        ctx.translate(-ncx, -ncy);
        // 2.5D 立牌底部立体厚度边
        const rimH = Math.max(3, 6 * viewProj.sinP);
        ctx.save();
        ctx.globalAlpha = alphaMulForRim * (theme.colorScheme === 'light' ? 0.32 : 0.72);
        ctx.fillStyle = theme.colorScheme === 'light' ? '#64748B' : '#020617';
        drawRoundRectPath(ctx, { x: bounds.x, y: bounds.y + rimH, width: bounds.width, height: bounds.height }, 9);
        ctx.fill();
        ctx.restore();
        return true;
      };

      for (const pn of renderNodeList) {
        if (excludeNodes && excludeNodes.has(pn.id)) continue;
        const b = pn.bounds;
        if (b.x + b.width < viewMinX || b.x > viewMaxX || b.y + b.height < viewMinY || b.y > viewMaxY) continue;
        const isSel = selectedSet.has(pn.id);
        const isHi = hiSet.has(pn.id);
        const isDim = !isSel && !isHi && dimSet.has(pn.id);
        const alphaMul = isDim ? 0.2 : 1;

        if (pn.isExternalStub) {
          const isHoverStub = opts.includeOverlays && hoverTarget.value?.id === pn.id;
          if (is25d && viewProj) {
            drawNodeGroundShadow25D(ctx, b, viewProj.nodeElevation, viewProj, accentCss, theme.colorScheme === 'light', alphaMul, isSel || isHoverStub);
          }
          const usedBb = beginBillboard25D(b, viewProj?.nodeElevation ?? 0, alphaMul);
          ctx.save();
          if (isDim) ctx.globalAlpha = alphaMul;
          ctx.fillStyle = isHoverStub ? 'rgba(14, 165, 233, 0.16)' : surfaceCss;
          ctx.strokeStyle = isHoverStub || isSel ? accentCss : textSec;
          ctx.lineWidth = isHoverStub || isSel ? 2 : 1.4;
          ctx.setLineDash([5, 3]);
          drawRoundRectPath(ctx, b, 10);
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);

          const tagText = `↗ ${i18n.t('canvas.externalStubTag')}`;
          ctx.font = '600 9.5px system-ui, sans-serif';
          const tagW = ctx.measureText(tagText).width + 10;
          ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
          drawRoundRectPath(ctx, { x: b.x + 8, y: b.y + 6, width: tagW, height: 15 }, 4);
          ctx.fill();
          ctx.fillStyle = accentCss;
          ctx.fillText(tagText, b.x + 13, b.y + 16.5);

          ctx.fillStyle = textPrim;
          ctx.font = '600 11.5px system-ui, sans-serif';
          const stubLabel = truncateText(ctx, pn.externalLabel ?? pn.externalTargetId ?? pn.id, b.width - 18, 'ellipsis');
          ctx.fillText(stubLabel, b.x + 9, b.y + 35);
          ctx.restore();
          if (usedBb) ctx.restore();
          continue;
        }

        if (pn.isCollapsedGroup) {
          if (is25d && viewProj) {
            drawNodeGroundShadow25D(ctx, b, viewProj.nodeElevation * 1.1, viewProj, accentCss, theme.colorScheme === 'light', alphaMul, isSel || isHi);
          }
          const usedBb = beginBillboard25D(b, (viewProj?.nodeElevation ?? 0) * 1.1, alphaMul);
          drawCollapsedGroupNodeCard(nodeShared, pn, groupById, dropTargetGroupId);
          if (usedBb) ctx.restore();
          continue;
        }

        const nodeRec = engine.state.getNode(pn.id);
        if (!nodeRec) continue;
        if (isSpecialFixedNode(nodeRec, pn.id)) {
          specialFixedIds.add(pn.id);
          specialFixedQueue.push({ pn, nodeRec });
          continue;
        }
        let extraAlpha = 1;
        if (macroFrame) {
          const isEscaped = macroFrame.escapedNodeSet.has(pn.id);
          const isStrongProtected =
            isSel ||
            isHi ||
            flowActiveNodes.has(pn.id) ||
            flowCompletedNodes.has(pn.id) ||
            (opts.includeOverlays && hoverTarget.value?.id === pn.id);
          if (isEscaped && !isStrongProtected && macroFrame.config.showClusterBubbles && macroFrame.lodState.clusterMix > 0.65) {
            // 深 L0 阶段逃逸节点由高清脉动信标 + 防重叠胶囊接管，不再叠加微缩不可读卡片底框
            continue;
          }
          if (!isStrongProtected && !isEscaped) {
            if (macroFrame.lodState.ordinaryNodeAlphaMul <= 0.01) continue;
            extraAlpha = macroFrame.lodState.ordinaryNodeAlphaMul;
          } else if (isEscaped && !isStrongProtected && macroFrame.config.showClusterBubbles && macroFrame.lodState.clusterMix > 0.25) {
            extraAlpha = Math.max(0, 1 - (macroFrame.lodState.clusterMix - 0.25) / 0.4);
          }
        }
        if (is25d && viewProj) {
          drawNodeGroundShadow25D(ctx, b, viewProj.nodeElevation, viewProj, accentCss, theme.colorScheme === 'light', alphaMul * extraAlpha, isSel || isHi);
        }
        const usedBb = beginBillboard25D(b, viewProj?.nodeElevation ?? 0, alphaMul * extraAlpha);
        drawEvaluatedSceneNode(nodeShared, pn, nodeRec, false, 0, 0, extraAlpha);
        if (usedBb) ctx.restore();
      }

      // 4b. 特殊固定大小节点置顶绘制（免疫 LOD + 屏幕空间防重叠分离，避免缩小画布时卡片粘连）
      const fixedDispersions = resolveScreenSpaceSeparation(
        specialFixedQueue.map((item, idx) => ({
          id: item.pn.id,
          cx: item.pn.bounds.x + item.pn.bounds.width * 0.5,
          cy: item.pn.bounds.y + item.pn.bounds.height * 0.5,
          width: item.pn.bounds.width,
          height: item.pn.bounds.height,
          order: flowStepBadgeByNode.get(item.pn.id) ?? idx,
        })),
        { fixedScale, gapScreen: 28 }
      );

      if (fixedDispersions.size > 0) {
        const fixedBoxById = new Map<ElementId, [number, number, number, number]>();
        ctx.save();
        for (const item of specialFixedQueue) {
          const b = item.pn.bounds;
          const ax = b.x + b.width * 0.5;
          const ay = b.y + b.height * 0.5;
          const d = fixedDispersions.get(item.pn.id);
          const dx = ax + (d?.offsetX ?? 0);
          const dy = ay + (d?.offsetY ?? 0);
          fixedBoxById.set(item.pn.id, [dx, dy, b.width * 0.5 * fixedScale, b.height * 0.5 * fixedScale]);
          if (d && d.screenShift > 8) {
            ctx.strokeStyle = ctx.fillStyle = textSec;
            ctx.globalAlpha = 0.42;
            ctx.lineWidth = 1.2 * fixedScale;
            ctx.setLineDash([4 * fixedScale, 4 * fixedScale]);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(dx, dy);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 0.68;
            ctx.beginPath();
            ctx.arc(ax, ay, 3 * fixedScale, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        }
        // 分离后的固定卡片间连线补绘（仅遍历固定节点的出边，O(K*deg) 避免扫描全图边集）
        for (const srcId of specialFixedIds) {
          for (const eid of engine.state.edgesOf(srcId, 'out')) {
            if (excludeEdges?.has(eid)) continue;
            const re = engine.state.getEdge(eid);
            const s = re ? fixedBoxById.get(re.source) : undefined;
            const t = re ? fixedBoxById.get(re.target) : undefined;
            if (!re || !s || !t) continue;
            const dist = Math.hypot(t[0] - s[0], t[1] - s[1]);
            if (dist <= 1e-3) continue;
            const ux = (t[0] - s[0]) / dist;
            const uy = (t[1] - s[1]) / dist;
            const axU = Math.abs(ux) || 1e-9;
            const ayU = Math.abs(uy) || 1e-9;
            const tS = Math.min(s[2] / axU, s[3] / ayU);
            const tT = Math.min(t[2] / axU, t[3] / ayU);
            if (tS + tT >= dist - 4 * fixedScale) continue;
            const sx = s[0] + ux * (tS + 2 * fixedScale);
            const sy = s[1] + uy * (tS + 2 * fixedScale);
            const tx = t[0] - ux * (tT + 2 * fixedScale);
            const ty = t[1] - uy * (tT + 2 * fixedScale);
            const baseAct = flowActiveEdges.has(eid) || re.attrs?.flowHighlight === true;
            const resolvedEdgeAnim = resolveEdgeAnimation({
              propConfig: deps.edgeAnimations?.[eid],
              attrRaw: re.attrs?.animation,
              lensFlow: lensState.edgeFlows.get(eid) ?? null,
              flowAnim,
              isFlowActive: baseAct,
            });
            const act = baseAct || Boolean(resolvedEdgeAnim?.enabled);
            const done = !act && flowCompletedEdges.has(eid);
            const lineColor = act
              ? (resolvedEdgeAnim?.color ?? (re.attrs?.flowHighlight === true && !flowAnim ? flowPalette.persistentColor : flowColor))
              : done
                ? flowPalette.completedColor
                : textSec;
            ctx.strokeStyle = ctx.fillStyle = lineColor;
            const hl = (act ? 11 : 8.5) * fixedScale;
            const lx = tx - ux * hl * 0.78;
            const ly = ty - uy * hl * 0.78;
            ctx.lineCap = 'round';
            const isGrowAct = Boolean(act && resolvedEdgeAnim?.enabled && resolvedEdgeAnim.effect === 'grow');
            if (isGrowAct && resolvedEdgeAnim) {
              const prog = computeGrowProgress(flowPhase, resolvedEdgeAnim.speed);
              // 淡虚线引导轨
              ctx.globalAlpha = 0.22;
              ctx.lineWidth = 1.8 * fixedScale;
              ctx.setLineDash([5 * fixedScale, 5 * fixedScale]);
              ctx.beginPath();
              ctx.moveTo(sx, sy);
              ctx.lineTo(lx, ly);
              ctx.stroke();
              ctx.setLineDash([]);
              // 逐步延伸高亮段
              const gx = sx + (tx - sx) * prog;
              const gy = sy + (ty - sy) * prog;
              ctx.globalAlpha = 0.96;
              ctx.lineWidth = 3.4 * fixedScale;
              ctx.beginPath();
              ctx.moveTo(sx, sy);
              ctx.lineTo(gx, gy);
              ctx.stroke();
              // 先锋推进光头
              ctx.fillStyle = lineColor;
              ctx.globalAlpha = 0.5;
              ctx.beginPath();
              ctx.arc(gx, gy, 5.8 * fixedScale, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#FFFFFF';
              ctx.globalAlpha = 1;
              ctx.beginPath();
              ctx.arc(gx, gy, 2.6 * fixedScale, 0, Math.PI * 2);
              ctx.fill();
              // 随动箭头（从无到有流向目标节点）
              if (prog > 0.03) {
                const growScale = Math.min(1, prog / 0.14);
                const ghl = hl * growScale;
                const ang = Math.atan2(ty - sy, tx - sx);
                ctx.fillStyle = lineColor;
                ctx.globalAlpha = Math.min(1, prog / 0.12);
                ctx.beginPath();
                ctx.moveTo(gx, gy);
                ctx.lineTo(gx - ghl * Math.cos(ang - 0.44), gy - ghl * Math.sin(ang - 0.44));
                ctx.lineTo(gx - ghl * Math.cos(ang + 0.44), gy - ghl * Math.sin(ang + 0.44));
                ctx.closePath();
                ctx.fill();
              }
              ctx.globalAlpha = 1;
            } else {
              ctx.globalAlpha = 1;
              ctx.lineWidth = (act ? 3.2 : done ? 2.4 : 1.8) * fixedScale;
              ctx.setLineDash(act ? [8 * fixedScale, 5 * fixedScale] : []);
              if (act) ctx.lineDashOffset = -flowPhase * 26 * fixedScale;
              ctx.beginPath();
              ctx.moveTo(sx, sy);
              ctx.lineTo(lx, ly);
              ctx.stroke();
              ctx.setLineDash([]);
              const ang = Math.atan2(ty - sy, tx - sx);
              ctx.beginPath();
              ctx.moveTo(tx, ty);
              ctx.lineTo(tx - hl * Math.cos(ang - 0.44), ty - hl * Math.sin(ang - 0.44));
              ctx.lineTo(tx - hl * Math.cos(ang + 0.44), ty - hl * Math.sin(ang + 0.44));
              ctx.closePath();
              ctx.fill();
              ctx.globalAlpha = 1;
            }
          }
        }
        ctx.restore();
      }

      const nextFixedHitBoxes: Array<{ id: ElementId; rect: Rect }> = [];
      for (const item of specialFixedQueue) {
        const disp = fixedDispersions.get(item.pn.id);
        const ox = disp?.offsetX ?? 0;
        const oy = disp?.offsetY ?? 0;
        const shiftedBounds: Rect = {
          x: item.pn.bounds.x + ox,
          y: item.pn.bounds.y + oy,
          width: item.pn.bounds.width,
          height: item.pn.bounds.height,
        };
        if (is25d && viewProj) {
          drawNodeGroundShadow25D(
            ctx,
            shiftedBounds,
            viewProj.nodeElevation,
            viewProj,
            accentCss,
            theme.colorScheme === 'light',
            1,
            true
          );
        }
        const usedBb = beginBillboard25D(shiftedBounds, viewProj?.nodeElevation ?? 0, 1);
        drawEvaluatedSceneNode(nodeShared, item.pn, item.nodeRec, true, ox, oy);
        if (usedBb) ctx.restore();
        if (fixedScale > 1.001) {
          const b = item.pn.bounds;
          const fw = b.width * fixedScale;
          const fh = b.height * fixedScale;
          nextFixedHitBoxes.push({
            id: item.pn.id,
            rect: {
              x: b.x + b.width * 0.5 + ox - fw * 0.5,
              y: b.y + b.height * 0.5 + oy - fh * 0.5,
              width: fw,
              height: fh,
            },
          });
        }
      }
      if (opts.includeOverlays) {
        lastFixedHitBoxes = nextFixedHitBoxes;
      }

      if (macroFrame) {
        renderMacroConstellationOverlay({
          ctx,
          opts,
          frame: macroFrame,
          snapshot,
          isLightTheme: theme.colorScheme === 'light',
          flowPhase,
          selectedSet,
          dimSet,
          hoverTarget: deps.hoverTarget,
          accentCss,
        });
      } else {
        clearMacroRenderedHits(snapshot);
      }

      // 4c. 通用画布工具插件矢量叠加层（如独立战术标绘插件等）
      const canvasTools = engine.plugins.getCanvasTools();
      if (canvasTools.length > 0) {
        const toolFrame = {
          zoom: opts.zoom,
          dpr: opts.dpr,
          width: cssW,
          height: cssH,
          flowPhase,
          includeOverlays: opts.includeOverlays,
          isLightTheme: theme.colorScheme === 'light',
          is25D: is25d,
          projectWorldToScreen:
            is25d && viewProj
              ? (wx: number, wy: number, wz = 0) => projectWorldToScreen(viewProj, wx, wy, wz)
              : undefined,
        };
        for (let i = 0; i < canvasTools.length; i++) {
          const tool = canvasTools[i]!;
          if (!tool.renderCanvas) continue;
          ctx.save();
          try {
            tool.renderCanvas(ctx, toolFrame);
          } catch {
            // 隔离画布工具插件渲染异常，防止影响主画布
          } finally {
            ctx.restore();
          }
        }
      }

      runPluginRenderStage('afterNodes');

      if (opts.includeOverlays) {
        deps.setLastFixedHitBoxes(lastFixedHitBoxes);
      }

      renderSceneOverlaysAndWatermark({
        ctx,
        opts,
        engine,
        doc,
        i18n,
        snapshot,
        flowAnim,
        flowPalette,
        flowColor,
        flowStepBadgeByNode,
        flowActiveNodes,
        flowCompletedNodes,
        specialFixedIds,
        fixedDispersions,
        fixedScale,
        hoverTarget: deps.hoverTarget,
        dragMode,
        curDragWorld,
        draggingEndpoint,
        connectingState,
        resizingState,
        groupById,
        activeSnapGuides,
        dropTargetGroupId,
        dropTargetZoneKey,
        detachFromGroup,
        detachFromZone,
        preDragZoneFrames,
        brushRect,
        accentCss,
        textSec,
        runPluginRenderStage,
      });

      void accentRgba;
}
