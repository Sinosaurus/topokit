import {
  resolveElementStyle,
  StateBit,
  type ElementId,
  type HitTarget,
  type I18nProvider,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
  type ZoneInstance,
} from '@nova-cbb/topo-core';
import {
  evaluateNodeTemplate,
  parseCssColorToRgbaFloat,
  resolveScreenSpaceSeparation,
  resolveSemanticLodLevel,
  rgbaTupleToCss,
  type EvaluatedNodeVisual,
  type LodThresholdConfig,
  type PickableNode,
  type RgbaFloat,
  type SnapGuide,
} from '@nova-cbb/topo-scene';
import {
  TRANSPARENT_RGBA,
  withAlpha,
} from './geometry-helpers';
import {
  drawRoundRectPath,
  drawTemplateIcon,
  resolveFlowPalette,
  truncateText,
} from './canvas-primitives';
import type { PickSnapshotResult } from './scene-builder';
import { renderSceneOverlaysAndWatermark, renderZonesAndGroups } from './scene-overlays';
import { renderSceneEdges } from './scene-edges';
import type {
  DragMode,
  DraggingEndpointState,
  DrawSceneOptions,
  FlowAnimationState,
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
  flowAnimation?: FlowAnimationState | null;
  dragMode: DragMode;
  curDragWorld: { x: number; y: number };
  draggingIds: readonly ElementId[];
  dropTargetGroupId: ElementId | null;
  dropTargetZoneKey: string | null;
  detachFromGroup: boolean;
  detachFromZone: boolean;
  draggingEndpoint: DraggingEndpointState | null;
  resizingState: ResizingState | null;
  preDragZoneFrames: readonly { zoneKey: string; label: string; frame: Rect }[];
  brushRect: Rect | null;
  activeSnapGuides: readonly SnapGuide[];
  flowPhase: number;
  setLastFixedHitBoxes: (boxes: Array<{ id: ElementId; rect: Rect }>) => void;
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
      const hiSet = props.highlightedIds;
      const dimSet = props.dimmedIds;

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
      const viewMinX = -opts.tx / opts.zoom - cullPad;
      const viewMinY = -opts.ty / opts.zoom - cullPad;
      const viewMaxX = (cssW - opts.tx) / opts.zoom + cullPad;
      const viewMaxY = (cssH - opts.ty) / opts.zoom + cullPad;
      ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
      if (opts.webglOverlayOnly) {
        ctx.clearRect(0, 0, cssW, cssH);
      } else {
        ctx.fillStyle = bgCss;
        ctx.fillRect(0, 0, cssW, cssH);
      }

      ctx.save();
      ctx.translate(opts.tx, opts.ty);
      ctx.scale(opts.zoom, opts.zoom);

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
      });
      // 流转动画状态集合（逐步点亮 + 持续特殊加粗流动样式）与主题自适应叠加层色板
      const flowAnim = opts.includeOverlays && props.flowAnimation?.active ? props.flowAnimation : null;
      const flowPalette = resolveFlowPalette(theme, flowAnim?.color);
      const flowColor = flowPalette.activeColor;
      const hasLiveMetrics = engine.liveMetrics.hasData();
      const flowActiveNodes = new Set<ElementId>();
      const flowCompletedNodes = new Set<ElementId>();
      const flowActiveEdges = new Set<ElementId>();
      const flowCompletedEdges = new Set<ElementId>();
      const flowStepBadgeByNode = new Map<ElementId, number>();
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

      const liveNodePositions: Record<ElementId, readonly [number, number]> = {};
      for (let i = 0; i < snapshot.nodes.length; i++) {
        const pn = snapshot.nodes[i]!;
        if (pn.isCollapsedGroup) continue;
        liveNodePositions[pn.id] = [
          pn.bounds.x + pn.bounds.width * 0.5,
          pn.bounds.y + pn.bounds.height * 0.5,
        ];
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
          } catch {
            // 插件渲染钩子异常隔离，确保主画布不崩溃
          } finally {
            ctx.restore();
          }
        }
      };
      runPluginRenderStage('beforeEdges');

      renderSceneEdges({
        ctx,
        opts,
        glCollectors,
        engine,
        doc,
        theme,
        semLod,
        snapshot,
        selectedSet,
        hoverTarget: deps.hoverTarget,
        hiSet,
        dimSet,
        i18n,
        bgCss,
        flowAnim,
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
        runPluginRenderStage,
      });

      // 4. 节点卡片（声明式 NodeTemplate 求值）与折叠分组聚合卡片（含 CPU 视口裁剪）
      const excludeNodes = opts.excludeNodeIds;
      const excludeEdges = opts.excludeEdgeIds;
      const keepFlowFixed = flowAnim ? (flowAnim.keepNodesFixedSize ?? true) : false;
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
            (keepFlowFixed && (flowActiveNodes.has(nodeId) || flowCompletedNodes.has(nodeId)))
        );

      const drawEvaluatedNode = (
        pn: PickableNode,
        nodeRec: NonNullable<ReturnType<typeof engine.state.getNode>>,
        isSpecialFixed: boolean,
        offsetX = 0,
        offsetY = 0
      ): void => {
        const b = pn.bounds;
        const cx = b.x + b.width * 0.5;
        const cy = b.y + b.height * 0.5;
        const isSel = selectedSet.has(pn.id);
        const isHi = hiSet?.has(pn.id) ?? false;
        const isDim = !isSpecialFixed && !isSel && !isHi && (dimSet?.has(pn.id) ?? false);
        const isHover = opts.includeOverlays && hoverTarget.value?.id === pn.id;
        const alphaMul = isDim ? 0.2 : 1;
        const collectors = isSpecialFixed ? undefined : glCollectors;

        let bits = 0;
        if (isSel) bits |= StateBit.Selected;
        if (isHover) bits |= StateBit.Hover;

        const style = resolveElementStyle({
          elementId: nodeRec.id,
          kind: 'node',
          templateDefaults: {
            fill: { literal: surfaceCss },
            stroke: { literal: borderDefault },
            strokeWidth: { literal: 1.6 },
          },
          styleSheet: doc.styles,
          attrs: hasLiveMetrics
            ? engine.liveMetrics.resolveNodeAttrs(nodeRec)
            : (nodeRec.attrs as Record<string, unknown>),
          ancestorGroupClasses: [],
          stateBits: bits,
          theme,
          overridePolicy: doc.theme.overridePolicy,
        });

        const effectiveNodeAttrs = hasLiveMetrics
          ? engine.liveMetrics.resolveNodeAttrs(nodeRec)
          : (nodeRec.attrs as Record<string, unknown>);
        const evaluated: EvaluatedNodeVisual = evaluateNodeTemplate({
          node: {
            id: nodeRec.id,
            type: nodeRec.type,
            label: nodeRec.label,
            attrs: effectiveNodeAttrs as typeof doc.graph.nodes[number]['attrs'],
          },
          center: [cx, cy],
          template: engine.plugins.getNodeTemplate(nodeRec.type),
          style,
          theme,
          zoom: isSpecialFixed ? Math.max(1, opts.zoom) : opts.zoom,
          lodThresholds: isSpecialFixed ? undefined : lodCfg,
          ignoreLod: isSpecialFixed,
          sizeOverride: { width: b.width, height: b.height },
        });

        const isNodePersistentFlow = Boolean(nodeRec.attrs?.flowHighlight === true);
        const isNodeFlowActive = flowActiveNodes.has(pn.id) || isNodePersistentFlow;
        const isNodeFlowDone = !isNodeFlowActive && flowCompletedNodes.has(pn.id);
        const isEndpointHover = opts.includeOverlays && draggingEndpoint?.hoverNodeId === pn.id;

        if (isSpecialFixed) {
          ctx.save();
          ctx.translate(cx + offsetX, cy + offsetY);
          ctx.scale(fixedScale, fixedScale);
          ctx.translate(-cx, -cy);
        }

        // 选中/悬停/路径高亮/特殊加粗流转外光晕
        if (isSel || isHover || isHi || isNodeFlowActive || isNodeFlowDone || isEndpointHover) {
          const nodeFlowColor = isNodePersistentFlow && !flowAnim ? flowPalette.persistentColor : flowColor;
          const haloCss = isEndpointHover
            ? flowPalette.endpointHoverColor
            : isNodeFlowActive || isNodeFlowDone
              ? nodeFlowColor
              : isHi
                ? flowPalette.highlightColor
                : accentCss;
          const pulse = isNodeFlowActive ? 0.5 + 0.5 * Math.sin(flowPhase * 5.2) : 0;
          const haloAlpha = isEndpointHover
            ? 0.85
            : isNodeFlowActive
              ? 0.55 + pulse * 0.4
              : isNodeFlowDone
                ? 0.55
                : isHi
                  ? 0.65
                  : isSel
                    ? 0.45
                    : 0.25;
          const haloW = isNodeFlowActive ? 4.8 + pulse * 2.2 : isNodeFlowDone || isEndpointHover ? 4.5 : isHi ? 4.5 : 4;
          if (collectors && !isNodeFlowActive && !isEndpointHover) {
            collectors.fgShapes.push({
              cx,
              cy,
              w: evaluated.width + 6,
              h: evaluated.height + 6,
              radius: 10,
              strokeWidth: haloW,
              shapeKind: evaluated.lodMode === 'dot' ? 1 : 0,
              fill: TRANSPARENT_RGBA,
              stroke: withAlpha(parseCssColorToRgbaFloat(haloCss), haloAlpha),
            });
          } else {
            ctx.save();
            ctx.strokeStyle = haloCss;
            ctx.lineWidth = haloW;
            ctx.globalAlpha = haloAlpha;
            if (isEndpointHover) ctx.setLineDash([6, 4]);
            const pad = isNodeFlowActive ? 4 + pulse * 2.5 : 3;
            drawRoundRectPath(
              ctx,
              { x: b.x - pad, y: b.y - pad, width: evaluated.width + pad * 2, height: evaluated.height + pad * 2 },
              11
            );
            ctx.stroke();
            if (isNodeFlowActive) {
              ctx.globalAlpha = 0.96;
              ctx.lineWidth = 3.2;
              drawRoundRectPath(ctx, { x: b.x, y: b.y, width: evaluated.width, height: evaluated.height }, 8);
              ctx.stroke();
            }
            ctx.restore();
          }
        }

        // 遍历声明式模板求值后的图元流
        ctx.save();
        if (isDim) ctx.globalAlpha = alphaMul;

        for (const prim of evaluated.primitives) {
          if (prim.kind === 'dot') {
            if (collectors) {
              collectors.fgShapes.push({
                cx: prim.cx,
                cy: prim.cy,
                w: prim.radius * 2,
                h: prim.radius * 2,
                radius: prim.radius,
                strokeWidth: 0,
                shapeKind: 1,
                fill: withAlpha(prim.fillRgba, alphaMul),
                stroke: TRANSPARENT_RGBA,
              });
            } else {
              ctx.fillStyle = prim.fill;
              ctx.beginPath();
              ctx.arc(prim.cx, prim.cy, prim.radius, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (prim.kind === 'rect') {
            if (collectors) {
              collectors.fgShapes.push({
                cx: prim.rect.x + prim.rect.width * 0.5,
                cy: prim.rect.y + prim.rect.height * 0.5,
                w: prim.rect.width,
                h: prim.rect.height,
                radius: prim.radius,
                strokeWidth: prim.strokeWidth,
                shapeKind: 0,
                fill: prim.fillRgba ? withAlpha(prim.fillRgba, alphaMul) : withAlpha(surfaceRgba, alphaMul),
                stroke: prim.strokeRgba ? withAlpha(prim.strokeRgba, alphaMul) : withAlpha(borderDefaultRgba, alphaMul),
              });
            } else {
              drawRoundRectPath(ctx, prim.rect, prim.radius);
              if (prim.fill) {
                ctx.fillStyle = prim.fill;
                ctx.fill();
              }
              if (prim.stroke && prim.strokeWidth > 0) {
                ctx.strokeStyle = prim.stroke;
                ctx.lineWidth = prim.strokeWidth;
                ctx.stroke();
              }
            }
          } else if (prim.kind === 'bar') {
            const fillW = Math.max(prim.ratio > 0 ? 3 : 0, prim.rect.width * prim.ratio);
            if (collectors) {
              collectors.fgShapes.push({
                cx: prim.rect.x + prim.rect.width * 0.5,
                cy: prim.rect.y + prim.rect.height * 0.5,
                w: prim.rect.width,
                h: prim.rect.height,
                radius: prim.rect.height * 0.5,
                strokeWidth: 0,
                shapeKind: 0,
                fill: withAlpha(prim.trackRgba, alphaMul),
                stroke: TRANSPARENT_RGBA,
              });
              if (fillW > 0) {
                collectors.fgShapes.push({
                  cx: prim.rect.x + fillW * 0.5,
                  cy: prim.rect.y + prim.rect.height * 0.5,
                  w: fillW,
                  h: prim.rect.height,
                  radius: prim.rect.height * 0.5,
                  strokeWidth: 0,
                  shapeKind: 0,
                  fill: withAlpha(prim.fillRgba, alphaMul),
                  stroke: TRANSPARENT_RGBA,
                });
              }
            } else {
              ctx.fillStyle = prim.track;
              drawRoundRectPath(ctx, prim.rect, prim.rect.height * 0.5);
              ctx.fill();
              if (fillW > 0) {
                ctx.fillStyle = prim.fill;
                drawRoundRectPath(ctx, { ...prim.rect, width: fillW }, prim.rect.height * 0.5);
                ctx.fill();
              }
            }
          } else if (prim.kind === 'badge') {
            if (collectors) {
              collectors.fgShapes.push({
                cx: prim.cx,
                cy: prim.cy,
                w: prim.radius * 2,
                h: prim.radius * 2,
                radius: prim.radius,
                strokeWidth: 0,
                shapeKind: 1,
                fill: withAlpha(prim.fillRgba, alphaMul),
                stroke: TRANSPARENT_RGBA,
              });
            } else {
              ctx.fillStyle = prim.fill;
              ctx.beginPath();
              ctx.arc(prim.cx, prim.cy, prim.radius, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.fillStyle = prim.textColor;
            ctx.font = '700 10px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(prim.text, prim.cx, prim.cy + 3.5);
            ctx.textAlign = 'left';
          } else if (prim.kind === 'icon') {
            drawTemplateIcon(ctx, prim.rect, prim.icon, prim.tint, engine);
          } else if (prim.kind === 'text') {
            ctx.fillStyle = prim.color;
            ctx.font = `${prim.font.weight} ${prim.font.size}px ${prim.font.family}`;
            ctx.textAlign = prim.align;
            const drawText = truncateText(ctx, prim.text, prim.rect.width, prim.overflow);
            const txPos =
              prim.align === 'center'
                ? prim.rect.x + prim.rect.width * 0.5
                : prim.align === 'right'
                  ? prim.rect.x + prim.rect.width
                  : prim.rect.x;
            ctx.fillText(drawText, txPos, prim.rect.y + prim.font.size);
            ctx.textAlign = 'left';
          }
        }
        if (opts.zoom >= lodCfg.detailMinZoom && !isDim && evaluated.lodMode === 'full' && nodeRec.attrs) {
          const pills: string[] = [];
          for (const [k, v] of Object.entries(nodeRec.attrs as Record<string, unknown>)) {
            if (
              k === 'size' ||
              k === 'flowHighlight' ||
              k === 'fixedLod' ||
              k === 'fixedSize' ||
              k === 'position' ||
              v === null ||
              v === undefined
            ) {
              continue;
            }
            if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
              const str = String(v).trim();
              if (!str) continue;
              pills.push(`${k}: ${str}`);
              if (pills.length >= 2) break;
            }
          }
          if (pills.length > 0) {
            ctx.save();
            ctx.font = '500 9px system-ui, sans-serif';
            let px = b.x;
            const py = b.y + b.height + 4;
            const maxRight = b.x + b.width + 24;
            for (const pill of pills) {
              const label = truncateText(ctx, pill, 96, 'ellipsis');
              const pw = Math.min(104, ctx.measureText(label).width + 10);
              if (px + pw > maxRight && px > b.x) break;
              ctx.fillStyle = surfaceCss;
              ctx.strokeStyle = borderDefault;
              ctx.lineWidth = 0.8;
              drawRoundRectPath(ctx, { x: px, y: py, width: pw, height: 14 }, 4);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = textSec;
              ctx.fillText(label, px + 5, py + 10);
              px += pw + 4;
            }
            ctx.restore();
          }
        }
        ctx.restore();
        if (isSpecialFixed) {
          ctx.restore();
        }
      };

      // 4a. 折叠分组与普通节点（支持 WebGL2 实例化与 LOD 降级）
      for (const pn of snapshot.nodes) {
        if (excludeNodes && excludeNodes.has(pn.id)) continue;
        const b = pn.bounds;
        if (b.x + b.width < viewMinX || b.x > viewMaxX || b.y + b.height < viewMinY || b.y > viewMaxY) continue;
        const isSel = selectedSet.has(pn.id);
        const isHi = hiSet?.has(pn.id) ?? false;
        const isDim = !isSel && !isHi && (dimSet?.has(pn.id) ?? false);
        const isCollapsedDropHover = opts.includeOverlays && pn.isCollapsedGroup && dropTargetGroupId === pn.id;
        const alphaMul = isDim ? 0.2 : 1;

        if (pn.isCollapsedGroup) {
          const grp = groupById.get(pn.id);
          const grpOv = doc.styles.overrides[pn.id];
          const customFill =
            grpOv?.fill && 'literal' in grpOv.fill && typeof grpOv.fill.literal === 'string'
              ? grpOv.fill.literal
              : null;
          const customStroke =
            grpOv?.stroke && 'literal' in grpOv.stroke && typeof grpOv.stroke.literal === 'string'
              ? grpOv.stroke.literal
              : null;
          const fillCss = isCollapsedDropHover ? 'rgba(56, 189, 248, 0.22)' : (customFill ?? surfaceCss);
          const strokeCss = isCollapsedDropHover || isSel ? accentCss : (customStroke ?? borderDefault);
          const strokeW = isCollapsedDropHover || isSel ? 2.8 : 2;

          if (glCollectors) {
            glCollectors.fgShapes.push({
              cx: b.x + b.width * 0.5,
              cy: b.y + b.height * 0.5,
              w: b.width,
              h: b.height,
              radius: 10,
              strokeWidth: strokeW,
              shapeKind: 0,
              fill: withAlpha(parseCssColorToRgbaFloat(fillCss), alphaMul),
              stroke: withAlpha(parseCssColorToRgbaFloat(strokeCss), alphaMul),
            });
          } else {
            ctx.save();
            if (isDim) ctx.globalAlpha = alphaMul;
            ctx.fillStyle = fillCss;
            ctx.strokeStyle = strokeCss;
            ctx.lineWidth = strokeW;
            drawRoundRectPath(ctx, b, 10);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }

          ctx.save();
          if (isDim) ctx.globalAlpha = alphaMul;
          // 单色线性分组图标（与全站线性 SVG / 画布设备图标视觉一致）
          const fx = b.x + 12;
          const fy = b.y + 19;
          ctx.strokeStyle = strokeCss;
          ctx.lineWidth = 1.5;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(fx, fy + 2);
          ctx.lineTo(fx + 4.5, fy + 2);
          ctx.lineTo(fx + 6.2, fy + 4);
          ctx.lineTo(fx + 13, fy + 4);
          ctx.lineTo(fx + 13, fy + 12);
          ctx.lineTo(fx, fy + 12);
          ctx.closePath();
          ctx.stroke();

          ctx.fillStyle = textPrim;
          ctx.font = '600 12.5px "PingFang SC", system-ui, sans-serif';
          ctx.fillText(grp?.label ?? pn.id, b.x + 31, b.y + 30);
          ctx.fillStyle = textSec;
          ctx.font = '11px system-ui, sans-serif';
          ctx.fillText(i18n.t('canvas.collapsedGroupHint'), b.x + 12, b.y + 50);
          ctx.restore();
          continue;
        }

        const nodeRec = engine.state.getNode(pn.id);
        if (!nodeRec) continue;
        if (isSpecialFixedNode(nodeRec, pn.id)) {
          specialFixedIds.add(pn.id);
          specialFixedQueue.push({ pn, nodeRec });
          continue;
        }
        drawEvaluatedNode(pn, nodeRec, false);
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
            const act = flowActiveEdges.has(eid) || re.attrs?.flowHighlight === true;
            const done = !act && flowCompletedEdges.has(eid);
            ctx.strokeStyle = ctx.fillStyle = act
              ? re.attrs?.flowHighlight === true && !flowAnim
                ? flowPalette.persistentColor
                : flowColor
              : done
                ? flowPalette.completedColor
                : textSec;
            const hl = (act ? 11 : 8.5) * fixedScale;
            const lx = tx - ux * hl * 0.78;
            const ly = ty - uy * hl * 0.78;
            ctx.lineWidth = (act ? 3.2 : done ? 2.4 : 1.8) * fixedScale;
            ctx.lineCap = 'round';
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
          }
        }
        ctx.restore();
      }

      const nextFixedHitBoxes: Array<{ id: ElementId; rect: Rect }> = [];
      for (const item of specialFixedQueue) {
        const disp = fixedDispersions.get(item.pn.id);
        const ox = disp?.offsetX ?? 0;
        const oy = disp?.offsetY ?? 0;
        drawEvaluatedNode(item.pn, item.nodeRec, true, ox, oy);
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
