import type { ElementId, HitTarget, I18nProvider, Rect, TopoEngineInstance } from '@kaiyangjs/core';
import type { PickableNode, ViewProjectionState } from '@kaiyangjs/scene';
import { drawRoundRectPath, truncateText } from './canvas-primitives';
import type { FlowAnimationState } from './canvas-types';
import type { PickSnapshotResult } from './scene-builder';
import { drawNodeGroundShadow25D, projectWorldToScreen } from './view-projection';

/** 在 Focus 模式下，计算除悬停/选中元素及其直接邻居之外的弱化集合 */
export function computeFocusModeDimSet(params: {
  baseDimSet: ReadonlySet<ElementId>;
  hoverTarget: HitTarget | null;
  selectedSet: ReadonlySet<ElementId>;
  snapshot: PickSnapshotResult;
}): ReadonlySet<ElementId> {
  const { baseDimSet, hoverTarget, selectedSet, snapshot } = params;
  const focusNodeSeeds = new Set<ElementId>();
  const focusEdgeSeeds = new Set<ElementId>();
  if (hoverTarget?.id) {
    if (hoverTarget.kind === 'node') focusNodeSeeds.add(hoverTarget.id);
    else if (hoverTarget.kind === 'edge' || hoverTarget.kind === 'edge-label') focusEdgeSeeds.add(hoverTarget.id);
  }
  if (focusNodeSeeds.size === 0 && focusEdgeSeeds.size === 0 && selectedSet.size > 0) {
    for (const sid of selectedSet) {
      if (snapshot.edgeEndpoints.has(sid)) focusEdgeSeeds.add(sid);
      else focusNodeSeeds.add(sid);
    }
  }
  if (focusNodeSeeds.size === 0 && focusEdgeSeeds.size === 0) return baseDimSet;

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
  const mergedDim = new Set<ElementId>(baseDimSet);
  for (const pn of snapshot.nodes) {
    if (!keepIds.has(pn.id)) mergedDim.add(pn.id);
  }
  for (const pe of snapshot.edges) {
    if (!keepIds.has(pe.id)) mergedDim.add(pe.id);
  }
  return mergedDim;
}

/** 汇总 Lens edgeFlows 与 FlowAnimationState 的激活/完成节点及边集合 */
export function computeFlowHighlightSets(params: {
  lensEdgeFlows: ReadonlyMap<ElementId, { enabled: boolean }>;
  flowAnim: FlowAnimationState | null;
}): {
  flowActiveNodes: Set<ElementId>;
  flowCompletedNodes: Set<ElementId>;
  flowActiveEdges: Set<ElementId>;
  flowCompletedEdges: Set<ElementId>;
  flowStepBadgeByNode: Map<ElementId, number>;
} {
  const flowActiveNodes = new Set<ElementId>();
  const flowCompletedNodes = new Set<ElementId>();
  const flowActiveEdges = new Set<ElementId>();
  const flowCompletedEdges = new Set<ElementId>();
  const flowStepBadgeByNode = new Map<ElementId, number>();

  for (const [eid, lf] of params.lensEdgeFlows) {
    if (lf.enabled) flowActiveEdges.add(eid);
  }
  const { flowAnim } = params;
  if (flowAnim) {
    const isParallelFlow = flowAnim.mode === 'parallel' || flowAnim.currentStep < 0;
    const activeStepSet =
      Array.isArray(flowAnim.activeSteps) && flowAnim.activeSteps.length > 0 ? new Set(flowAnim.activeSteps) : null;
    flowAnim.steps.forEach((st, idx) => {
      st.nodeIds.forEach((nid) => {
        if (!flowStepBadgeByNode.has(nid)) flowStepBadgeByNode.set(nid, idx + 1);
      });
      const stepActive = isParallelFlow || (activeStepSet ? activeStepSet.has(idx) : idx === flowAnim.currentStep);
      if (stepActive) {
        st.nodeIds.forEach((nid) => flowActiveNodes.add(nid));
        st.edgeIds.forEach((eid) => flowActiveEdges.add(eid));
      } else if (!activeStepSet && idx < flowAnim.currentStep) {
        st.nodeIds.forEach((nid) => flowCompletedNodes.add(nid));
        st.edgeIds.forEach((eid) => flowCompletedEdges.add(eid));
      }
    });
  }
  return { flowActiveNodes, flowCompletedNodes, flowActiveEdges, flowCompletedEdges, flowStepBadgeByNode };
}

/** 2.5D 立牌变换及底部立体厚度边 */
export function applyBillboard25D(params: {
  ctx: CanvasRenderingContext2D;
  is25d: boolean;
  viewProj?: ViewProjectionState;
  dpr: number;
  zoom: number;
  isLightTheme: boolean;
  bounds: Rect;
  elevation: number;
  alphaMulForRim: number;
}): boolean {
  const { ctx, is25d, viewProj, dpr, zoom, isLightTheme, bounds, elevation, alphaMulForRim } = params;
  if (!is25d || !viewProj || !viewProj.billboardNodes) return false;
  const ncx = bounds.x + bounds.width * 0.5;
  const ncy = bounds.y + bounds.height * 0.5;
  const topScr = projectWorldToScreen(viewProj, ncx, ncy, elevation);
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.translate(topScr.x, topScr.y);
  ctx.scale(zoom, zoom);
  ctx.translate(-ncx, -ncy);
  const rimH = Math.max(3, 6 * viewProj.sinP);
  ctx.save();
  ctx.globalAlpha = alphaMulForRim * (isLightTheme ? 0.32 : 0.72);
  ctx.fillStyle = isLightTheme ? '#64748B' : '#020617';
  drawRoundRectPath(ctx, { x: bounds.x, y: bounds.y + rimH, width: bounds.width, height: bounds.height }, 9);
  ctx.fill();
  ctx.restore();
  return true;
}

/** 绘制下钻视图中的外部桩节点卡片 */
export function drawExternalStubNodeCard(params: {
  ctx: CanvasRenderingContext2D;
  pn: PickableNode;
  is25d: boolean;
  viewProj?: ViewProjectionState;
  isLightTheme: boolean;
  alphaMul: number;
  isSel: boolean;
  isHoverStub: boolean;
  surfaceCss: string;
  accentCss: string;
  textPrim: string;
  textSec: string;
  i18n: I18nProvider;
  beginBillboard25D: (bounds: Rect, elevation: number, alphaMulForRim: number) => boolean;
}): void {
  const {
    ctx,
    pn,
    is25d,
    viewProj,
    isLightTheme,
    alphaMul,
    isSel,
    isHoverStub,
    surfaceCss,
    accentCss,
    textPrim,
    textSec,
    i18n,
    beginBillboard25D,
  } = params;
  const b = pn.bounds;
  if (is25d && viewProj) {
    drawNodeGroundShadow25D(
      ctx,
      b,
      viewProj.nodeElevation,
      viewProj,
      accentCss,
      isLightTheme,
      alphaMul,
      isSel || isHoverStub
    );
  }
  const usedBb = beginBillboard25D(b, viewProj?.nodeElevation ?? 0, alphaMul);
  ctx.save();
  const stubAlpha = isHoverStub || isSel ? alphaMul : alphaMul * 0.78;
  if (stubAlpha < 1) ctx.globalAlpha = stubAlpha;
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
}

/** 渲染通用画布工具插件矢量叠加层（如独立战术标绘插件等） */
export function renderCanvasToolOverlays(params: {
  ctx: CanvasRenderingContext2D;
  engine: TopoEngineInstance;
  zoom: number;
  dpr: number;
  width: number;
  height: number;
  flowPhase: number;
  includeOverlays: boolean;
  isLightTheme: boolean;
  is25d: boolean;
  viewProj?: ViewProjectionState;
}): void {
  const { ctx, engine, zoom, dpr, width, height, flowPhase, includeOverlays, isLightTheme, is25d, viewProj } = params;
  const canvasTools = engine.plugins.getCanvasTools();
  if (canvasTools.length === 0) return;

  const toolFrame = {
    zoom,
    dpr,
    width,
    height,
    flowPhase,
    includeOverlays,
    isLightTheme,
    is25D: is25d,
    projectWorldToScreen:
      is25d && viewProj ? (wx: number, wy: number, wz = 0) => projectWorldToScreen(viewProj, wx, wy, wz) : undefined,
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
