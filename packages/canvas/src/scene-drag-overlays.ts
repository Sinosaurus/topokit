import { type ElementId, type I18nProvider, type Rect, type TopoEngineInstance } from '@kaiyangjs/core';
import { resolveNodePortPoint, type SnapGuide } from '@kaiyangjs/scene';
import { drawRoundRectPath } from './canvas-primitives';
import { projectWorldToScreen, type ViewProjectionState } from './view-projection';
import type { PickSnapshotResult } from './scene-builder';
import type {
  ConnectingEdgeState,
  DragMode,
  DraggingEndpointState,
  DrawSceneOptions,
  ResizingState,
  RotatingState,
} from './canvas-types';

export interface DrawInteractionDragOverlaysArgs {
  ctx: CanvasRenderingContext2D;
  engine: TopoEngineInstance;
  i18n: I18nProvider;
  snapshot: PickSnapshotResult;
  groupById: ReadonlyMap<ElementId, { label?: string }>;
  preDragZoneFrames: readonly { zoneKey: string; label: string; frame: Rect }[];
  opts: DrawSceneOptions;
  accentCss: string;
  isBillboard25D: boolean;
  viewProj?: ViewProjectionState | null;
  dragMode: DragMode;
  curDragWorld: { x: number; y: number };
  rotatingState?: RotatingState | null;
  connectingState?: ConnectingEdgeState | null;
  draggingEndpoint?: DraggingEndpointState | null;
  resizingState: ResizingState | null;
  activeSnapGuides: readonly SnapGuide[];
  dropTargetGroupId: ElementId | null;
  dropTargetZoneKey: string | null;
  detachFromGroup: boolean;
  detachFromZone: boolean;
  brushRect: Rect | null;
}

export function drawInteractionDragOverlays(args: DrawInteractionDragOverlaysArgs): void {
  const {
    ctx,
    engine,
    i18n,
    snapshot,
    groupById,
    preDragZoneFrames,
    opts,
    accentCss,
    isBillboard25D,
    viewProj,
    dragMode,
    curDragWorld,
    rotatingState,
    connectingState,
    draggingEndpoint,
    resizingState,
    activeSnapGuides,
    dropTargetGroupId,
    dropTargetZoneKey,
    detachFromGroup,
    detachFromZone,
    brushRect,
  } = args;

  if (dragMode === 'rotate' && rotatingState) {
    const degText = `${Math.round(rotatingState.previewRotation)}°`;
    ctx.save();
    const fontPx = 11 / opts.zoom;
    ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, monospace`;
    const tw = ctx.measureText(degText).width + 12 / opts.zoom;
    const th = 19 / opts.zoom;
    const bx = curDragWorld.x + 12 / opts.zoom;
    const by = curDragWorld.y - 22 / opts.zoom;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    drawRoundRectPath(ctx, { x: bx, y: by, width: tw, height: th }, 4 / opts.zoom);
    ctx.fill();
    ctx.strokeStyle = accentCss;
    ctx.lineWidth = 1 / opts.zoom;
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.fillText(degText, bx + tw * 0.5, by + 13 / opts.zoom);
    ctx.restore();
  }

  if (dragMode === 'connect' && connectingState) {
    const cs = connectingState;
    let sPos = cs.sourceWorld;
    let tPos = cs.previewWorld;
    const targetPn = cs.hoverNodeId ? snapshot.nodeById.get(cs.hoverNodeId) : undefined;
    const targetGrp = !targetPn && cs.hoverNodeId ? snapshot.groups.find((g) => g.id === cs.hoverNodeId) : undefined;
    if (targetPn) {
      let portSnapped = false;
      if (cs.hoverPortId) {
        const tRec = engine.state.getNode(targetPn.id);
        const pt = resolveNodePortPoint(
          {
            x: targetPn.bounds.x + targetPn.bounds.width * 0.5,
            y: targetPn.bounds.y + targetPn.bounds.height * 0.5,
            width: targetPn.bounds.width,
            height: targetPn.bounds.height,
            rotation: targetPn.rotation ?? 0,
          },
          tRec?.ports,
          cs.hoverPortId
        );
        if (pt) {
          tPos = pt;
          portSnapped = true;
        }
      }
      if (!portSnapped) {
        tPos = {
          x: targetPn.bounds.x + targetPn.bounds.width * 0.5,
          y: targetPn.bounds.y + targetPn.bounds.height * 0.5,
        };
      }
    } else if (targetGrp) {
      ctx.save();
      ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 2.4 / opts.zoom;
      drawRoundRectPath(ctx, targetGrp.frame, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      const gf = targetGrp.frame;
      tPos = {
        x: Math.max(gf.x, Math.min(gf.x + gf.width, cs.previewWorld.x)),
        y: Math.max(gf.y, Math.min(gf.y + gf.height, cs.previewWorld.y)),
      };
    }
    ctx.save();
    let lineW = 2.2 / opts.zoom;
    let dashA = 6 / opts.zoom;
    let dashB = 4 / opts.zoom;
    let hl = 10 / opts.zoom;
    if (isBillboard25D && viewProj) {
      const srcPn = snapshot.nodeById.get(cs.sourceNodeId);
      if (srcPn) {
        const scx = srcPn.bounds.x + srcPn.bounds.width * 0.5;
        const scy = srcPn.bounds.y + srcPn.bounds.height * 0.5;
        const sElev = srcPn.isCollapsedGroup ? viewProj.nodeElevation * 1.1 : viewProj.nodeElevation;
        const sp = projectWorldToScreen(viewProj, scx, scy, sElev);
        sPos = { x: sp.x + (cs.sourceWorld.x - scx) * opts.zoom, y: sp.y + (cs.sourceWorld.y - scy) * opts.zoom };
      } else {
        sPos = projectWorldToScreen(viewProj, sPos.x, sPos.y, 0);
      }
      if (targetPn) {
        const tElev = targetPn.isCollapsedGroup ? viewProj.nodeElevation * 1.1 : viewProj.nodeElevation;
        tPos = projectWorldToScreen(viewProj, tPos.x, tPos.y, tElev);
      } else {
        tPos = projectWorldToScreen(viewProj, tPos.x, tPos.y, 0);
      }
      ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
      lineW = 2.2;
      dashA = 6;
      dashB = 4;
      hl = 10;
    }
    const dx = tPos.x - sPos.x;
    const dy = tPos.y - sPos.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 2) {
      ctx.strokeStyle = cs.hoverNodeId ? '#10B981' : accentCss;
      ctx.fillStyle = cs.hoverNodeId ? '#10B981' : accentCss;
      ctx.lineWidth = lineW;
      ctx.setLineDash([dashA, dashB]);
      ctx.beginPath();
      ctx.moveTo(sPos.x, sPos.y);
      ctx.lineTo(tPos.x, tPos.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const ang = Math.atan2(dy, dx);
      ctx.beginPath();
      ctx.moveTo(tPos.x, tPos.y);
      ctx.lineTo(tPos.x - hl * Math.cos(ang - 0.42), tPos.y - hl * Math.sin(ang - 0.42));
      ctx.lineTo(tPos.x - hl * Math.cos(ang + 0.42), tPos.y - hl * Math.sin(ang + 0.42));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  if (dragMode === 'endpoint' && draggingEndpoint?.hoverNodeId) {
    const hoverGrp = snapshot.groups.find((g) => g.id === draggingEndpoint.hoverNodeId);
    if (hoverGrp) {
      ctx.save();
      ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 2.4 / opts.zoom;
      drawRoundRectPath(ctx, hoverGrp.frame, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  if (dragMode === 'resize' && resizingState) {
    const pr = resizingState.previewRect;
    const dimText = `${Math.round(pr.width)} × ${Math.round(pr.height)}`;
    ctx.save();
    const fontPx = 11 / opts.zoom;
    ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, monospace`;
    const tw = ctx.measureText(dimText).width + 12 / opts.zoom;
    const th = 19 / opts.zoom;
    const bx = pr.x + pr.width - tw;
    const by = pr.y + pr.height + 6 / opts.zoom;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    drawRoundRectPath(ctx, { x: bx, y: by, width: tw, height: th }, 4 / opts.zoom);
    ctx.fill();
    ctx.strokeStyle = accentCss;
    ctx.lineWidth = 1 / opts.zoom;
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.fillText(dimText, bx + tw * 0.5, by + 13 / opts.zoom);
    ctx.restore();
  }

  if (activeSnapGuides.length > 0) {
    ctx.save();
    ctx.strokeStyle = '#F43F5E';
    ctx.lineWidth = 1.2 / opts.zoom;
    ctx.setLineDash([4 / opts.zoom, 4 / opts.zoom]);
    const tick = 4 / opts.zoom;
    for (const g of activeSnapGuides) {
      ctx.beginPath();
      if (g.kind === 'align-x') {
        ctx.moveTo(g.pos, g.from);
        ctx.lineTo(g.pos, g.to);
      } else if (g.kind === 'align-y') {
        ctx.moveTo(g.from, g.pos);
        ctx.lineTo(g.to, g.pos);
      } else if (g.kind === 'spacing-x') {
        ctx.moveTo(g.from, g.pos);
        ctx.lineTo(g.to, g.pos);
        ctx.moveTo(g.from, g.pos - tick);
        ctx.lineTo(g.from, g.pos + tick);
        ctx.moveTo(g.to, g.pos - tick);
        ctx.lineTo(g.to, g.pos + tick);
      } else if (g.kind === 'spacing-y') {
        ctx.moveTo(g.pos, g.from);
        ctx.lineTo(g.pos, g.to);
        ctx.moveTo(g.pos - tick, g.from);
        ctx.lineTo(g.pos + tick, g.from);
        ctx.moveTo(g.pos - tick, g.to);
        ctx.lineTo(g.pos + tick, g.to);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  if (
    (dragMode === 'node' || dragMode === 'group') &&
    (dropTargetGroupId || dropTargetZoneKey || detachFromGroup || detachFromZone)
  ) {
    const targetLabel = dropTargetGroupId ? (groupById.get(dropTargetGroupId)?.label ?? dropTargetGroupId) : '';
    const targetZoneLabel = dropTargetZoneKey
      ? (preDragZoneFrames.find((zf) => zf.zoneKey === dropTargetZoneKey)?.label ?? dropTargetZoneKey)
      : '';
    const badgeText = dropTargetGroupId
      ? i18n.t('canvas.dropIntoGroup', { label: targetLabel })
      : detachFromGroup && dropTargetZoneKey
        ? i18n.t('canvas.detachAndDropIntoZone', { label: targetZoneLabel })
        : dropTargetZoneKey
          ? i18n.t('canvas.dropIntoZone', { label: targetZoneLabel })
          : detachFromGroup && detachFromZone
            ? i18n.t('canvas.detachToFree')
            : detachFromZone
              ? i18n.t('canvas.detachFromZone')
              : dragMode === 'group'
                ? i18n.t('canvas.detachSubgroup')
                : i18n.t('canvas.detachFromGroup');
    const pillBg = dropTargetGroupId ? '#0284C7' : dropTargetZoneKey ? '#0D9488' : '#D97706';
    ctx.save();
    const fontPx = 12 / opts.zoom;
    ctx.font = `600 ${fontPx}px "PingFang SC", system-ui, sans-serif`;
    const tw = ctx.measureText(badgeText).width + 18 / opts.zoom;
    const th = 22 / opts.zoom;
    const bx = curDragWorld.x + 14 / opts.zoom;
    const by = curDragWorld.y - 28 / opts.zoom;
    ctx.fillStyle = pillBg;
    ctx.fillRect(bx, by, tw, th);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(badgeText, bx + 9 / opts.zoom, by + 15 / opts.zoom);
    ctx.restore();
  }

  if (brushRect) {
    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.strokeStyle = accentCss;
    ctx.lineWidth = 1.2 / opts.zoom;
    ctx.fillRect(brushRect.x, brushRect.y, brushRect.width, brushRect.height);
    ctx.strokeRect(brushRect.x, brushRect.y, brushRect.width, brushRect.height);
    ctx.restore();
  }
}
