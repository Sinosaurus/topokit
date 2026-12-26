import type { ComposedLensState, ElementId, Rect, TopoEngineInstance } from '@kaiyangjs/core';
import { resolveScreenSpaceSeparation, type PickableNode } from '@kaiyangjs/scene';
import { computeGrowProgress, resolveEdgeAnimation } from './animation-helpers';
import type { resolveFlowPalette } from './canvas-primitives';
import { drawEvaluatedSceneNode, type NodeRenderSharedContext } from './scene-node-primitives';
import type { DrawSceneOptions, EdgeAnimationConfig, FlowAnimationState } from './canvas-types';
import { drawNodeGroundShadow25D, type ViewProjectionState } from './view-projection';

export interface FixedNodeQueueItem {
  pn: PickableNode;
  nodeRec: NonNullable<ReturnType<TopoEngineInstance['state']['getNode']>>;
}

export interface RenderFixedNodesArgs {
  ctx: CanvasRenderingContext2D;
  opts: DrawSceneOptions;
  engine: TopoEngineInstance;
  theme: ReturnType<TopoEngineInstance['theme']['getCurrent']>;
  lensState: ComposedLensState;
  nodeShared: NodeRenderSharedContext;
  specialFixedIds: ReadonlySet<ElementId>;
  specialFixedQueue: readonly FixedNodeQueueItem[];
  excludeEdges: ReadonlySet<ElementId> | undefined;
  fixedScale: number;
  flowStepBadgeByNode: ReadonlyMap<ElementId, number>;
  flowActiveEdges: ReadonlySet<ElementId>;
  flowCompletedEdges: ReadonlySet<ElementId>;
  flowAnim: FlowAnimationState | null;
  edgeAnimations?: Readonly<Record<ElementId, EdgeAnimationConfig>> | null;
  flowPalette: ReturnType<typeof resolveFlowPalette>;
  flowColor: string;
  flowPhase: number;
  textSec: string;
  accentCss: string;
  is25d: boolean;
  viewProj?: ViewProjectionState;
  beginBillboard25D: (bounds: Rect, elevation: number, alphaMulForRim: number) => boolean;
}

export interface RenderFixedNodesResult {
  fixedDispersions: ReturnType<typeof resolveScreenSpaceSeparation>;
  lastFixedHitBoxes: Array<{ id: ElementId; rect: Rect; rotation?: number }>;
}

export function renderFixedAndSeparatedNodes(args: RenderFixedNodesArgs): RenderFixedNodesResult {
  const {
    ctx,
    opts,
    engine,
    theme,
    lensState,
    nodeShared,
    specialFixedIds,
    specialFixedQueue,
    excludeEdges,
    fixedScale,
    flowStepBadgeByNode,
    flowActiveEdges,
    flowCompletedEdges,
    flowAnim,
    edgeAnimations,
    flowPalette,
    flowColor,
    flowPhase,
    textSec,
    accentCss,
    is25d,
    viewProj,
    beginBillboard25D,
  } = args;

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
          propConfig: edgeAnimations?.[eid],
          attrRaw: re.attrs?.animation,
          lensFlow: lensState.edgeFlows.get(eid) ?? null,
          flowAnim,
          isFlowActive: baseAct,
        });
        const act = baseAct || Boolean(resolvedEdgeAnim?.enabled);
        const done = !act && flowCompletedEdges.has(eid);
        const lineColor = act
          ? (resolvedEdgeAnim?.color ??
            (re.attrs?.flowHighlight === true && !flowAnim ? flowPalette.persistentColor : flowColor))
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
          ctx.globalAlpha = 0.22;
          ctx.lineWidth = 1.8 * fixedScale;
          ctx.setLineDash([5 * fixedScale, 5 * fixedScale]);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(lx, ly);
          ctx.stroke();
          ctx.setLineDash([]);
          const gx = sx + (tx - sx) * prog;
          const gy = sy + (ty - sy) * prog;
          ctx.globalAlpha = 0.96;
          ctx.lineWidth = 3.4 * fixedScale;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(gx, gy);
          ctx.stroke();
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

  const nextFixedHitBoxes: Array<{ id: ElementId; rect: Rect; rotation?: number }> = [];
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
      const rot = item.pn.rotation ?? item.nodeRec.rotation ?? 0;
      nextFixedHitBoxes.push({
        id: item.pn.id,
        rect: {
          x: b.x + b.width * 0.5 + ox - fw * 0.5,
          y: b.y + b.height * 0.5 + oy - fh * 0.5,
          width: fw,
          height: fh,
        },
        ...(Math.abs(rot) > 1e-4 ? { rotation: rot } : {}),
      });
    }
  }
  return {
    fixedDispersions,
    lastFixedHitBoxes: opts.includeOverlays ? nextFixedHitBoxes : [],
  };
}
