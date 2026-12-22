import {
  resolveElementStyle,
  StateBit,
  type ElementId,
  type I18nProvider,
  type Point,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
} from '@nova-cbb/topo-core';
import {
  evaluateEdgeTemplate,
  evaluateNodeTemplate,
  resolveEdgeAnchorPoint,
  resolveNodeTemplateSize,
  rgbaTupleToCss,
  type EdgeAnchorMode,
  type LodThresholdConfig,
  type SnapGuide,
} from '@nova-cbb/topo-scene';
import {
  drawArrowHead,
  drawBadgePrimitive,
  drawRoundRectPath,
  drawTemplateIcon,
  truncateText,
} from './canvas-primitives';
import type { PickSnapshotResult } from './scene-builder';

export interface DragOverlayDeps {
  engine: TopoEngineInstance;
  cam: { tx: number; ty: number; zoom: number };
  edgeAnchorMode: EdgeAnchorMode;
  getI18n: () => I18nProvider;
  getEffectiveLodConfig: () => LodThresholdConfig;
  getStaticScene: (engine: TopoEngineInstance) => {
    doc: TopoDocument;
    baseResolved: Record<string, [number, number]>;
    snap: PickSnapshotResult;
  };
  dragDelta: Point;
  curDragWorld: Point;
  draggingIds: readonly ElementId[];
  dragDynamicNodeSet: ReadonlySet<ElementId> | null;
  dragIncidentEdgeIds: ReadonlySet<ElementId> | null;
  preDragPositions: Readonly<Record<string, [number, number]>>;
  preDragGroupFrames: readonly { groupId: ElementId; zoneKey: string | null; frame: Rect }[];
  preDragZoneFrames: readonly { zoneKey: string; label: string; frame: Rect }[];
  dropTargetGroupId: ElementId | null;
  dropTargetZoneKey: string | null;
  detachFromGroup: boolean;
  detachFromZone: boolean;
  activeSnapGuides: readonly SnapGuide[];
}

/**
 * P1 大图拖拽动静分层：仅绘制被拖动的节点、其直接关联边、对齐线与分组投放提示
 * 单帧复杂度 O(draggingIds + degree)，在 10,000 点 / 20,000 边下稳定 < 1ms
 */
export function renderDragDynamicOverlay(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  deps: DragOverlayDeps
): void {
  const engine = deps.engine;
  const {
    cam,
    getI18n,
    getEffectiveLodConfig,
    getStaticScene,
    dragDelta,
    curDragWorld,
    draggingIds,
    dragDynamicNodeSet,
    dragIncidentEdgeIds,
    preDragPositions,
    preDragGroupFrames,
    preDragZoneFrames,
    dropTargetGroupId,
    dropTargetZoneKey,
    detachFromGroup,
    detachFromZone,
    activeSnapGuides,
  } = deps;
  const props = { edgeAnchorMode: deps.edgeAnchorMode };
      if (!engine || !dragDynamicNodeSet || !dragIncidentEdgeIds) return;
      const sc = getStaticScene(engine);
      const doc = sc.doc;
      const theme = engine.theme.getCurrent();
      const i18n = getI18n();
      const surfaceCss = rgbaTupleToCss(theme.colors.get('color.node.surface'), '#172134');
      const borderDefault = rgbaTupleToCss(theme.colors.get('color.node.border'), '#38BDF8');
      const accentCss = rgbaTupleToCss(theme.colors.get('color.state.selected'), '#38BDF8');
      const view = doc.views[doc.activeView];
      const overrides = view?.edgeRoutes ?? {};

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      ctx.translate(cam.tx, cam.ty);
      ctx.scale(cam.zoom, cam.zoom);

      // 1. 拖拽投放目标高亮框（分组/分区）
      if (dropTargetGroupId) {
        const pf = preDragGroupFrames.find(f => f.groupId === dropTargetGroupId);
        if (pf) {
          const f = pf.frame;
          ctx.save();
          ctx.shadowColor = 'rgba(14, 165, 233, 0.55)';
          ctx.shadowBlur = 18;
          ctx.fillStyle = 'rgba(14, 165, 233, 0.24)';
          ctx.strokeStyle = '#0EA5E9';
          ctx.lineWidth = 3.2;
          drawRoundRectPath(ctx, f, 10);
          ctx.fill();
          ctx.stroke();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = '#7DD3FC';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([6, 4]);
          drawRoundRectPath(
            ctx,
            { x: f.x + 5, y: f.y + 5, width: Math.max(0, f.width - 10), height: Math.max(0, f.height - 10) },
            7
          );
          ctx.stroke();
          ctx.setLineDash([]);

          const badgeText = i18n.t('canvas.dropIntoGroupShort');
          ctx.font = '700 11px "PingFang SC", system-ui, sans-serif';
          const bw = ctx.measureText(badgeText).width + 16;
          const bh = 20;
          const bx = f.x + f.width - bw - 10;
          const by = f.y + 6;
          ctx.fillStyle = '#0284C7';
          drawRoundRectPath(ctx, { x: bx, y: by, width: bw, height: bh }, 10);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(badgeText, bx + 8, by + 13.5);
          ctx.restore();
        }
      } else if (dropTargetZoneKey) {
        const zf = preDragZoneFrames.find(z => z.zoneKey === dropTargetZoneKey);
        if (zf) {
          ctx.save();
          ctx.fillStyle = 'rgba(20, 184, 166, 0.14)';
          ctx.strokeStyle = '#14B8A6';
          ctx.lineWidth = 2.4;
          drawRoundRectPath(ctx, zf.frame, 6);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      const getLiveNodeCenter = (nid: ElementId): [number, number] | undefined => {
        const base = preDragPositions[nid] ?? sc.baseResolved[nid];
        if (!base) return undefined;
        return dragDynamicNodeSet!.has(nid) ? [base[0] + dragDelta.x, base[1] + dragDelta.y] : base;
      };

      // 2. 仅绘制与拖动节点相连的关联边（O(degree)）
      for (const eid of dragIncidentEdgeIds) {
        const rawEdge = engine.state.getEdge(eid);
        if (!rawEdge) continue;
        const sp = getLiveNodeCenter(rawEdge.source);
        const tp = getLiveNodeCenter(rawEdge.target);
        if (!sp || !tp) continue;
        const sNode = sc.snap.nodeById.get(rawEdge.source);
        const tNode = sc.snap.nodeById.get(rawEdge.target);
        const ov = overrides[eid];
        const anchorMode: EdgeAnchorMode = ov?.anchorMode ?? props.edgeAnchorMode ?? 'edge';
        const sSz = sNode ? { width: sNode.bounds.width, height: sNode.bounds.height } : undefined;
        const tSz = tNode ? { width: tNode.bounds.width, height: tNode.bounds.height } : undefined;
        const preEnd = resolveEdgeAnchorPoint(
          { x: tp[0], y: tp[1] },
          tSz,
          tNode?.shape ?? 'round-rect',
          ov?.targetAnchor,
          { x: sp[0], y: sp[1] },
          anchorMode,
          1.5
        );
        const finalStart = resolveEdgeAnchorPoint(
          { x: sp[0], y: sp[1] },
          sSz,
          sNode?.shape ?? 'round-rect',
          ov?.sourceAnchor,
          preEnd,
          anchorMode,
          1.5
        );
        const finalEnd = resolveEdgeAnchorPoint(
          { x: tp[0], y: tp[1] },
          tSz,
          tNode?.shape ?? 'round-rect',
          ov?.targetAnchor,
          finalStart,
          anchorMode,
          1.5
        );

        const edgeStyle = resolveElementStyle({
          elementId: rawEdge.id,
          kind: 'edge',
          templateDefaults: {},
          styleSheet: doc.styles,
          attrs: rawEdge.attrs as Record<string, unknown>,
          ancestorGroupClasses: [],
          stateBits: 0,
          theme,
          overridePolicy: doc.theme.overridePolicy,
        });
        const edgeEval = evaluateEdgeTemplate({
          edge: rawEdge as never,
          template: engine.plugins.getEdgeTemplate(rawEdge.type),
          style: edgeStyle,
          theme,
        });

        ctx.save();
        ctx.strokeStyle = edgeEval.color;
        ctx.lineWidth = edgeEval.width;
        if (edgeEval.dash.length > 0) ctx.setLineDash(edgeEval.dash);
        ctx.beginPath();
        ctx.moveTo(finalStart.x, finalStart.y);
        ctx.lineTo(finalEnd.x, finalEnd.y);
        ctx.stroke();
        ctx.restore();

        if (edgeEval.arrowTarget !== 'none') {
          drawArrowHead(
            ctx,
            finalStart.x,
            finalStart.y,
            finalEnd.x,
            finalEnd.y,
            edgeEval.color,
            edgeEval.arrowSize,
            edgeEval.arrowTarget
          );
        }
        if (edgeEval.arrowSource !== 'none') {
          drawArrowHead(
            ctx,
            finalEnd.x,
            finalEnd.y,
            finalStart.x,
            finalStart.y,
            edgeEval.color,
            edgeEval.arrowSize,
            edgeEval.arrowSource
          );
        }
      }

      // 3. 仅绘制正在拖动的节点
      for (const nid of draggingIds) {
        const nodeRec = engine.state.getNode(nid);
        const center = getLiveNodeCenter(nid);
        if (!nodeRec || !center) continue;
        const tpl = engine.plugins.getNodeTemplate(nodeRec.type);
        const sz = resolveNodeTemplateSize(tpl, undefined, nodeRec.attrs as Record<string, unknown>);
        const b: Rect = {
          x: center[0] - sz.width * 0.5,
          y: center[1] - sz.height * 0.5,
          width: sz.width,
          height: sz.height,
        };
        const style = resolveElementStyle({
          elementId: nodeRec.id,
          kind: 'node',
          templateDefaults: {
            fill: { literal: surfaceCss },
            stroke: { literal: borderDefault },
            strokeWidth: { literal: 1.6 },
          },
          styleSheet: doc.styles,
          attrs: nodeRec.attrs as Record<string, unknown>,
          ancestorGroupClasses: [],
          stateBits: StateBit.Selected,
          theme,
          overridePolicy: doc.theme.overridePolicy,
        });
        const evaluated = evaluateNodeTemplate({
          node: {
            id: nodeRec.id,
            type: nodeRec.type,
            label: nodeRec.label,
            attrs: nodeRec.attrs as Record<string, unknown> as typeof doc.graph.nodes[number]['attrs'],
          },
          center,
          template: tpl,
          style,
          theme,
          zoom: cam.zoom,
          lodThresholds: getEffectiveLodConfig(),
          sizeOverride: sz,
        });

        ctx.save();
        ctx.strokeStyle = accentCss;
        ctx.lineWidth = 4;
        ctx.globalAlpha = 0.45;
        drawRoundRectPath(ctx, { x: b.x - 3, y: b.y - 3, width: b.width + 6, height: b.height + 6 }, 11);
        ctx.stroke();
        ctx.restore();

        for (const prim of evaluated.primitives) {
          if (prim.kind === 'dot') {
            ctx.fillStyle = prim.fill;
            ctx.beginPath();
            ctx.arc(prim.cx, prim.cy, prim.radius, 0, Math.PI * 2);
            ctx.fill();
          } else if (prim.kind === 'rect') {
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
          } else if (prim.kind === 'bar') {
            const fillW = Math.max(prim.ratio > 0 ? 3 : 0, prim.rect.width * prim.ratio);
            ctx.fillStyle = prim.track;
            drawRoundRectPath(ctx, prim.rect, prim.rect.height * 0.5);
            ctx.fill();
            if (fillW > 0) {
              ctx.fillStyle = prim.fill;
              drawRoundRectPath(ctx, { ...prim.rect, width: fillW }, prim.rect.height * 0.5);
              ctx.fill();
            }
          } else if (prim.kind === 'badge') {
            drawBadgePrimitive(ctx, {
              cx: prim.cx,
              cy: prim.cy,
              radius: prim.radius,
              text: prim.text,
              image: prim.image,
              fill: prim.fill,
              textColor: prim.textColor,
            });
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
          } else if (prim.kind === 'custom') {
            const customDef = engine.plugins.getCustomPrimitive(prim.primitive);
            if (customDef?.drawCanvas) {
              ctx.save();
              try {
                customDef.drawCanvas(ctx, {
                  id: prim.id,
                  primitive: prim.primitive,
                  rect: prim.rect,
                  props: prim.props,
                  isLightTheme: theme.colorScheme === 'light',
                });
              } catch (err) {
                // 隔离自定义图元绘制异常
                console.warn(`[TopoView] custom primitive "${prim.primitive}" drawCanvas failed:`, err);
              } finally {
                ctx.restore();
              }
            }
          }
        }
      }

      // 3b. 同步执行 afterNodes 插件渲染层（仅针对正在拖动的节点，确保端口引脚/SLA徽章实时跟随）
      const afterNodeLayers = engine.plugins.getRenderLayers('afterNodes');
      if (afterNodeLayers.length > 0) {
        const liveNodePositions: Record<ElementId, readonly [number, number]> = {};
        for (const nid of draggingIds) {
          const center = getLiveNodeCenter(nid);
          if (center) liveNodePositions[nid] = center;
        }
        const dragPluginFrame = {
          tx: cam.tx,
          ty: cam.ty,
          zoom: cam.zoom,
          dpr,
          width: ctx.canvas.width / dpr,
          height: ctx.canvas.height / dpr,
          phase: 0,
          nodePositions: liveNodePositions,
          onlyNodeIds: dragDynamicNodeSet,
        };
        for (let i = 0; i < afterNodeLayers.length; i++) {
          ctx.save();
          try {
            afterNodeLayers[i]!.render(ctx, dragPluginFrame);
          } catch (err) {
            // 插件渲染钩子异常隔离，确保拖拽帧不崩溃
            console.warn('[TopoView] plugin afterNodes layer failed during drag:', err);
          } finally {
            ctx.restore();
          }
        }
      }

      // 4. 对齐辅助线与拖入/拖出分组胶囊
      if (activeSnapGuides.length > 0) {
        ctx.save();
        ctx.strokeStyle = '#F43F5E';
        ctx.lineWidth = 1.2 / cam.zoom;
        ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom]);
        for (const g of activeSnapGuides) {
          ctx.beginPath();
          if (g.kind === 'align-x') {
            ctx.moveTo(g.pos, g.from);
            ctx.lineTo(g.pos, g.to);
          } else if (g.kind === 'align-y') {
            ctx.moveTo(g.from, g.pos);
            ctx.lineTo(g.to, g.pos);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      if (dropTargetGroupId || dropTargetZoneKey || detachFromGroup || detachFromZone) {
        const targetLabel = dropTargetGroupId
          ? (engine.state.getGroup(dropTargetGroupId)?.label ?? dropTargetGroupId)
          : '';
        const targetZoneLabel = dropTargetZoneKey
          ? (preDragZoneFrames.find(zf => zf.zoneKey === dropTargetZoneKey)?.label ?? dropTargetZoneKey)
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
                  : i18n.t('canvas.detachFromGroup');
        const pillBg = dropTargetGroupId ? '#0284C7' : dropTargetZoneKey ? '#0D9488' : '#D97706';
        ctx.save();
        const fontPx = 12 / cam.zoom;
        ctx.font = `600 ${fontPx}px "PingFang SC", system-ui, sans-serif`;
        const tw = ctx.measureText(badgeText).width + 18 / cam.zoom;
        const th = 22 / cam.zoom;
        const bx = curDragWorld.x + 14 / cam.zoom;
        const by = curDragWorld.y - 28 / cam.zoom;
        ctx.fillStyle = pillBg;
        ctx.fillRect(bx, by, tw, th);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(badgeText, bx + 9 / cam.zoom, by + 15 / cam.zoom);
        ctx.restore();
      }

      ctx.restore();
}
