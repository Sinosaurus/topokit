import {
  type ElementId,
  type HitTarget,
  type I18nProvider,
  type Rect,
  type TopoDocument,
  type TopoEngineInstance,
  type ZoneInstance,
} from '@kaiyang/core';
import {
  computeGroupTitleLayout,
  DEFAULT_FONT_SPECS,
  layoutNodeBadges,
  normalizeAttrBadges,
  parseCssColorToRgbaFloat,
  resolveNodePortPoint,
  resolveThemeTokenColor,
  synthesizeSemanticBadges,
  toBadgeLayoutInputs,
  type RgbaFloat,
  type SemanticLodLevel,
  type SnapGuide,
} from '@kaiyang/scene';
import { drawBadgePrimitive, drawRoundRectPath, type resolveFlowPalette } from './canvas-primitives';
import { drawExtrudedSlabBase25D, projectWorldToScreen } from './view-projection';
import type { PickSnapshotResult } from './scene-builder';
import type {
  ConnectingEdgeState,
  DragMode,
  DraggingEndpointState,
  DrawSceneOptions,
  FlowAnimationState,
  ResizingState,
  RotatingState,
} from './canvas-types';
import type { WebGL2EdgeInstance, WebGL2ShapeInstance } from './webgl2-renderer';

export interface ZonesAndGroupsRenderArgs {
  ctx: CanvasRenderingContext2D;
  opts: DrawSceneOptions;
  glCollectors?: {
    bgShapes: WebGL2ShapeInstance[];
    edges: WebGL2EdgeInstance[];
    fgShapes: WebGL2ShapeInstance[];
    clearColor: RgbaFloat;
  };
  engine: TopoEngineInstance;
  doc: TopoDocument;
  theme: ReturnType<TopoEngineInstance['theme']['getCurrent']>;
  i18n: I18nProvider;
  zoneList: readonly ZoneInstance[];
  snapshot: PickSnapshotResult;
  selectedSet: ReadonlySet<ElementId>;
  hoverTarget: HitTarget | null;
  previewDetach: boolean;
  draggingIds: readonly ElementId[];
  dropTargetGroupId: ElementId | null;
  dropTargetZoneKey: string | null;
  detachFromGroup: boolean;
  zoneBg: string;
  zoneBorder: string;
  zoneBgRgba: RgbaFloat;
  zoneBorderRgba: RgbaFloat;
  textPrim: string;
  textSec: string;
  accentCss: string;
  semLod: SemanticLodLevel;
  macroGroupFrameAlpha?: number;
  groupById?: ReadonlyMap<ElementId, TopoDocument['groups'][number]>;
  onImageLoaded?: () => void;
}

export function renderZonesAndGroups(args: ZonesAndGroupsRenderArgs): {
  groupById: ReadonlyMap<ElementId, TopoDocument['groups'][number]>;
} {
  const {
    ctx,
    opts,
    glCollectors,
    engine,
    doc,
    i18n,
    zoneList,
    snapshot,
    selectedSet,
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
    macroGroupFrameAlpha,
  } = args;
  // 1. 业务分区投影框
  const zoneDropFill = resolveThemeTokenColor(args.theme, 'color.zone.dropTarget.fill', 'rgba(20, 184, 166, 0.14)');
  const zoneDropStroke = resolveThemeTokenColor(args.theme, 'color.zone.dropTarget.stroke', '#14B8A6');
  const zoneTitleCss = resolveThemeTokenColor(args.theme, 'color.zone.title', textSec);
  const zoneFontSpec = DEFAULT_FONT_SPECS['font.zone.title'];
  const zoneFontCss = zoneFontSpec
    ? `${zoneFontSpec.weight} ${zoneFontSpec.size}px ${zoneFontSpec.family}`
    : '600 12px system-ui, sans-serif';
  for (const z of zoneList) {
    const isZoneDropHover = opts.includeOverlays && !dropTargetGroupId && dropTargetZoneKey === z.key;
    const zFillCss = isZoneDropHover ? zoneDropFill : zoneBg;
    const zStrokeCss = isZoneDropHover ? zoneDropStroke : zoneBorder;
    const zLineW = isZoneDropHover ? 2.4 : 1.5;
    if (glCollectors) {
      glCollectors.bgShapes.push({
        cx: z.frame.x + z.frame.width * 0.5,
        cy: z.frame.y + z.frame.height * 0.5,
        w: z.frame.width,
        h: z.frame.height,
        radius: 6,
        strokeWidth: zLineW,
        shapeKind: 0,
        dashed: 0,
        fill: isZoneDropHover ? parseCssColorToRgbaFloat(zFillCss) : zoneBgRgba,
        stroke: isZoneDropHover ? parseCssColorToRgbaFloat(zStrokeCss) : zoneBorderRgba,
      });
    } else {
      if (opts.viewProjection?.active) {
        drawExtrudedSlabBase25D(
          ctx,
          z.frame,
          6,
          Math.max(8, opts.viewProjection.groupExtrusion * 1.15),
          opts.viewProjection,
          zStrokeCss,
          args.theme.colorScheme === 'light',
          1
        );
      }
      ctx.fillStyle = zFillCss;
      ctx.strokeStyle = zStrokeCss;
      ctx.lineWidth = zLineW;
      drawRoundRectPath(ctx, z.frame, 6);
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = isZoneDropHover ? zoneDropStroke : zoneTitleCss;
    ctx.font = zoneFontCss;
    ctx.fillText(i18n.t('canvas.zoneTitle', { label: z.label, count: z.nodeIds.size }), z.frame.x + 12, z.frame.y + 18);
  }

  // 2. 已展开的嵌套 UI 分组框
  const groupById = args.groupById ?? new Map(doc.groups.map((g) => [g.id, g]));
  const draggedSourceGroups = new Set<ElementId>();
  if (previewDetach) {
    for (const id of draggingIds) {
      const gid = engine.state.getNode(id)?.groupId;
      if (gid) draggedSourceGroups.add(gid);
    }
  }
  const groupDropFill = resolveThemeTokenColor(args.theme, 'color.group.dropTarget.fill', 'rgba(14, 165, 233, 0.24)');
  const groupDropStroke = resolveThemeTokenColor(args.theme, 'color.group.dropTarget.stroke', '#0EA5E9');
  const groupDefaultBg = resolveThemeTokenColor(args.theme, 'color.group.bg', 'rgba(148, 163, 184, 0.07)');
  const groupDefaultBorder = resolveThemeTokenColor(args.theme, 'color.group.border', zoneBorder);
  const detachWarnStroke = resolveThemeTokenColor(args.theme, 'color.level.warning', '#F59E0B');
  for (const frag of snapshot.vis.groupFragments) {
    const isDropHover = opts.includeOverlays && dropTargetGroupId === frag.groupId;
    const isSourceDetaching =
      previewDetach &&
      draggedSourceGroups.has(frag.groupId) &&
      (detachFromGroup || (dropTargetGroupId !== null && dropTargetGroupId !== frag.groupId));
    const isGrpSelected = selectedSet.has(frag.groupId);
    const grpOv = doc.styles.overrides[frag.groupId];
    const customFill =
      grpOv?.fill && 'literal' in grpOv.fill && typeof grpOv.fill.literal === 'string' ? grpOv.fill.literal : null;
    const customStroke =
      grpOv?.stroke && 'literal' in grpOv.stroke && typeof grpOv.stroke.literal === 'string'
        ? grpOv.stroke.literal
        : null;
    const customStrokeW =
      grpOv?.strokeWidth && 'literal' in grpOv.strokeWidth && typeof grpOv.strokeWidth.literal === 'number'
        ? grpOv.strokeWidth.literal
        : null;
    const grpFillCss = isDropHover
      ? groupDropFill
      : customFill
        ? customFill
        : isGrpSelected
          ? 'rgba(56, 189, 248, 0.09)'
          : groupDefaultBg;
    const grpStrokeCss = isDropHover
      ? groupDropStroke
      : isSourceDetaching
        ? detachWarnStroke
        : isGrpSelected
          ? accentCss
          : (customStroke ?? groupDefaultBorder);
    const grpLineW = isDropHover ? 3.2 : isSourceDetaching ? 2.0 : isGrpSelected ? 2.2 : (customStrokeW ?? 1.4);

    const isGrpHovered = Boolean(
      opts.includeOverlays && args.hoverTarget?.kind === 'group-header' && args.hoverTarget.id === frag.groupId
    );
    const grpAlphaMul =
      !isDropHover && !isGrpSelected && macroGroupFrameAlpha !== undefined
        ? isGrpHovered
          ? Math.max(macroGroupFrameAlpha, 0.58)
          : macroGroupFrameAlpha
        : 1;
    // 深 L0 宏观星图默认隐退矩形分组底框，仅在 hover/选中或放大至 L1 时平滑浮现
    if (grpAlphaMul <= 0.015) continue;
    if (glCollectors) {
      const rawFill = parseCssColorToRgbaFloat(grpFillCss);
      const rawStroke = parseCssColorToRgbaFloat(grpStrokeCss);
      glCollectors.bgShapes.push({
        cx: frag.frame.x + frag.frame.width * 0.5,
        cy: frag.frame.y + frag.frame.height * 0.5,
        w: frag.frame.width,
        h: frag.frame.height,
        radius: 6,
        strokeWidth: grpLineW,
        shapeKind: 0,
        dashed: isDropHover || isGrpSelected ? 0 : 1,
        fill: [rawFill[0], rawFill[1], rawFill[2], rawFill[3] * grpAlphaMul],
        stroke: [rawStroke[0], rawStroke[1], rawStroke[2], rawStroke[3] * grpAlphaMul],
      });
    } else {
      if (opts.viewProjection?.active) {
        drawExtrudedSlabBase25D(
          ctx,
          frag.frame,
          6,
          opts.viewProjection.groupExtrusion,
          opts.viewProjection,
          grpStrokeCss,
          args.theme.colorScheme === 'light',
          grpAlphaMul
        );
      }
      ctx.save();
      if (grpAlphaMul < 0.99) ctx.globalAlpha = grpAlphaMul;
      if (isDropHover) {
        ctx.shadowColor = 'rgba(14, 165, 233, 0.55)';
        ctx.shadowBlur = 18;
      }
      ctx.fillStyle = grpFillCss;
      ctx.strokeStyle = grpStrokeCss;
      ctx.lineWidth = grpLineW;
      ctx.setLineDash(isDropHover || isGrpSelected ? [] : [6, 4]);
      drawRoundRectPath(ctx, frag.frame, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 拖入目标分组的高对比双层内虚线框 + 醒目提示标签（WebGL2/Canvas2D 均叠加绘制）
    if (isDropHover) {
      ctx.save();
      ctx.strokeStyle = '#7DD3FC';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([8, 5]);
      drawRoundRectPath(
        ctx,
        {
          x: frag.frame.x + 5,
          y: frag.frame.y + 5,
          width: Math.max(0, frag.frame.width - 10),
          height: Math.max(0, frag.frame.height - 10),
        },
        4
      );
      ctx.stroke();
      ctx.setLineDash([]);
      const dropLabel = `+ ${i18n.t('canvas.dropIntoGroupShort')}`;
      ctx.font = '700 11px "PingFang SC", system-ui, sans-serif';
      const pillW = ctx.measureText(dropLabel).width + 16;
      const pillH = 20;
      const pillX = frag.frame.x + frag.frame.width - pillW - 30;
      const pillY = frag.frame.y + 4;
      ctx.fillStyle = '#0284C7';
      drawRoundRectPath(ctx, { x: pillX, y: pillY, width: pillW, height: pillH }, 10);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(dropLabel, pillX + 8, pillY + 14);
      ctx.restore();
    }

    const grpRec = groupById.get(frag.groupId);
    const grpAttrs = grpRec?.attrs as Record<string, unknown> | undefined;
    const title = grpRec?.label ?? frag.groupId;
    const suffix = frag.total > 1 ? ` (${frag.index}/${frag.total})` : '';
    const fullTitle = isSourceDetaching ? i18n.t('canvas.willDetachSuffix', { label: title }) : `⠿ ${title}${suffix}`;
    const titleLayout = computeGroupTitleLayout(frag.frame, fullTitle, grpAttrs);
    if (semLod === 0) {
      if (macroGroupFrameAlpha === undefined || grpAlphaMul >= 0.48) {
        ctx.save();
        if (macroGroupFrameAlpha !== undefined && grpAlphaMul < 0.99) {
          ctx.globalAlpha = grpAlphaMul;
        }
        const macroFont = Math.min(22, Math.max(12, 11.5 / Math.max(opts.zoom, 0.14)));
        ctx.fillStyle = isSourceDetaching ? '#F59E0B' : textPrim;
        ctx.font = `600 ${macroFont.toFixed(1)}px "PingFang SC", system-ui, sans-serif`;
        ctx.fillText(`${title}${suffix}`, frag.frame.x + 10, frag.frame.y + macroFont + 4);
        ctx.restore();
      }
    } else {
      ctx.save();
      const titleColor = isDropHover
        ? '#38BDF8'
        : isSourceDetaching
          ? '#F59E0B'
          : (titleLayout.style.color ?? textPrim);
      ctx.fillStyle = titleColor;
      ctx.font = `600 ${titleLayout.style.fontSize}px "PingFang SC", system-ui, sans-serif`;
      if (titleLayout.style.writingMode === 'vertical-lr') {
        const colStep = titleLayout.lineStep;
        const charStep = titleLayout.charStep;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        for (let col = 0; col < titleLayout.lines.length; col++) {
          const lineStr = titleLayout.lines[col]!;
          const cx = titleLayout.textOrigin.x + col * colStep;
          let cy = titleLayout.textOrigin.y;
          for (const ch of Array.from(lineStr)) {
            ctx.fillText(ch, cx, cy);
            cy += charStep;
          }
        }
      } else {
        const isSideBar = titleLayout.style.position === 'left' || titleLayout.style.position === 'right';
        const maxTextWidth = Math.max(
          20,
          titleLayout.headerRect.width - titleLayout.style.padding * 2 - (isSideBar ? 0 : 24)
        );
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        for (let row = 0; row < titleLayout.lines.length; row++) {
          ctx.fillText(
            titleLayout.lines[row]!,
            titleLayout.textOrigin.x,
            titleLayout.textOrigin.y + row * titleLayout.lineStep,
            maxTextWidth
          );
        }
      }
      ctx.restore();

      const ch = engine.state.childrenOf(frag.groupId);
      if (ch.nodes.length === 0 && ch.groups.length === 0) {
        ctx.save();
        ctx.fillStyle = textSec;
        ctx.globalAlpha = 0.72;
        ctx.font = '11px "PingFang SC", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(
          i18n.t('canvas.emptyGroupHint'),
          frag.frame.x + frag.frame.width * 0.5,
          frag.frame.y + frag.frame.height * 0.54
        );
        ctx.restore();
      }

      const isToggleHover =
        opts.includeOverlays && args.hoverTarget?.kind === 'group-toggle' && args.hoverTarget?.id === frag.groupId;
      const tx = titleLayout.toggleRect.x + 2;
      const ty = titleLayout.toggleRect.y + 2;
      ctx.save();
      ctx.fillStyle = isToggleHover ? 'rgba(56, 189, 248, 0.24)' : 'rgba(148, 163, 184, 0.12)';
      ctx.strokeStyle = isToggleHover ? accentCss : textSec;
      ctx.lineWidth = isToggleHover ? 1.4 : 1;
      drawRoundRectPath(ctx, { x: tx, y: ty, width: 16, height: 16 }, 4);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = isToggleHover ? accentCss : textPrim;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(tx + 4, ty + 8);
      ctx.lineTo(tx + 12, ty + 8);
      ctx.stroke();
      ctx.restore();

      // 分组角标渲染（与节点 attrs.badges 完全对齐：支持贴边外排/骑边/内侧、4 种形态、描边、圆角、字号、图标/图片与语义状态角标集）
      const grpBadges = synthesizeSemanticBadges(grpAttrs, normalizeAttrBadges(grpAttrs?.badges));
      if (grpBadges.length > 0) {
        const laidOut = layoutNodeBadges(frag.frame, toBadgeLayoutInputs(grpBadges));
        for (const badge of laidOut) {
          const isBadgeHover = Boolean(
            opts.includeOverlays &&
            args.hoverTarget?.kind === 'group' &&
            args.hoverTarget.id === frag.groupId &&
            args.hoverTarget.primitiveId === badge.id
          );
          drawBadgePrimitive(ctx, {
            cx: badge.cx,
            cy: badge.cy,
            width: badge.width,
            height: badge.height,
            radius: badge.radius,
            shape: badge.shape,
            fill: badge.fill,
            textColor: badge.textColor,
            text: badge.text,
            image: badge.image,
            imageFit: badge.imageFit,
            imageTint: badge.imageTint,
            icon: badge.icon,
            stroke: badge.stroke,
            strokeWidth: badge.strokeWidth,
            borderRadius: badge.borderRadius,
            fontSize: badge.fontSize,
            fontWeight: badge.fontWeight,
            fontFamily: badge.fontFamily,
            opacity: badge.opacity,
            engine,
            isHover: isBadgeHover,
            hoverRingColor: accentCss,
            onImageLoaded: args.onImageLoaded,
          });
        }
      }
    }
  }

  return { groupById };
}

export interface SceneOverlaysRenderArgs {
  ctx: CanvasRenderingContext2D;
  opts: DrawSceneOptions;
  engine: TopoEngineInstance;
  doc: TopoDocument;
  i18n: I18nProvider;
  snapshot: PickSnapshotResult;
  flowAnim: FlowAnimationState | null;
  flowPalette: ReturnType<typeof resolveFlowPalette>;
  flowColor: string;
  flowStepBadgeByNode: ReadonlyMap<ElementId, number>;
  flowActiveNodes: ReadonlySet<ElementId>;
  flowCompletedNodes: ReadonlySet<ElementId>;
  specialFixedIds: ReadonlySet<ElementId>;
  fixedDispersions: ReadonlyMap<ElementId, { offsetX: number; offsetY: number }>;
  fixedScale: number;
  hoverTarget: HitTarget | null;
  dragMode: DragMode;
  curDragWorld: { x: number; y: number };
  draggingEndpoint: DraggingEndpointState | null;
  connectingState?: ConnectingEdgeState | null;
  resizingState: ResizingState | null;
  rotatingState?: RotatingState | null;
  groupById: ReadonlyMap<ElementId, TopoDocument['groups'][number]>;
  activeSnapGuides: readonly SnapGuide[];
  dropTargetGroupId: ElementId | null;
  dropTargetZoneKey: string | null;
  detachFromGroup: boolean;
  detachFromZone: boolean;
  preDragZoneFrames: readonly { zoneKey: string; label: string; frame: Rect }[];
  brushRect: Rect | null;
  accentCss: string;
  textSec: string;
  runPluginRenderStage: (stage: 'beforeEdges' | 'afterEdges' | 'afterNodes' | 'afterOverlay') => void;
}

export function renderSceneOverlaysAndWatermark(args: SceneOverlaysRenderArgs): void {
  const {
    ctx,
    opts,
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
    dragMode,
    curDragWorld,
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
  } = args;
  // 5. Overlay 层（步骤徽章、交互态手柄、对齐参考线、拖入/拖出分组胶囊、框选矩形）
  if (opts.includeOverlays) {
    const viewProj = opts.viewProjection;
    const isBillboard25D = Boolean(viewProj?.active && viewProj.billboardNodes);

    // 流转步骤序号徽章
    if (flowAnim && flowStepBadgeByNode.size > 0) {
      for (const [nid, stepNum] of flowStepBadgeByNode) {
        const pn = snapshot.nodeById.get(nid);
        if (!pn || !stepNum) continue;
        const activeHere = flowActiveNodes.has(nid);
        const doneHere = flowCompletedNodes.has(nid);
        const isFixedHere = specialFixedIds.has(nid);
        const disp = isFixedHere ? fixedDispersions.get(nid) : undefined;
        const cx = pn.bounds.x + pn.bounds.width * 0.5;
        const cy = pn.bounds.y + pn.bounds.height * 0.5;
        const bx = pn.bounds.x - 4;
        const by = pn.bounds.y - 4;
        ctx.save();
        if (isBillboard25D && viewProj) {
          const ox = disp?.offsetX ?? 0;
          const oy = disp?.offsetY ?? 0;
          const elev = pn.isCollapsedGroup ? viewProj.nodeElevation * 1.1 : viewProj.nodeElevation;
          const topScr = projectWorldToScreen(viewProj, cx + ox, cy + oy, elev);
          ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
          ctx.translate(topScr.x, topScr.y);
          const s = isFixedHere ? opts.zoom * fixedScale : opts.zoom;
          ctx.scale(s, s);
          ctx.translate(-cx, -cy);
        } else if (isFixedHere) {
          ctx.translate(cx + (disp?.offsetX ?? 0), cy + (disp?.offsetY ?? 0));
          ctx.scale(fixedScale, fixedScale);
          ctx.translate(-cx, -cy);
        }
        ctx.fillStyle = activeHere ? flowColor : doneHere ? flowPalette.completedColor : flowPalette.pendingBadgeBg;
        ctx.strokeStyle = flowPalette.badgeStroke;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(bx, by, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = flowPalette.badgeText;
        ctx.font = '700 10.5px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(stepNum), bx, by + 3.5);
        ctx.restore();
      }
    }

    for (const hPt of snapshot.handles) {
      if (hPt.kind === 'port') {
        continue;
      }
      if (hPt.kind === 'rotate-handle') {
        const isRotHover = args.hoverTarget?.kind === 'rotate-handle' && args.hoverTarget.id === hPt.id;
        const attachedNode = hPt.id ? snapshot.nodeById.get(hPt.id) : undefined;
        ctx.save();
        if (isBillboard25D && viewProj && attachedNode) {
          const ncx = attachedNode.bounds.x + attachedNode.bounds.width * 0.5;
          const ncy = attachedNode.bounds.y + attachedNode.bounds.height * 0.5;
          const elev = attachedNode.isCollapsedGroup ? viewProj.nodeElevation * 1.1 : viewProj.nodeElevation;
          const sp = projectWorldToScreen(viewProj, ncx, ncy, elev);
          const rad = ((attachedNode.rotation ?? 0) * Math.PI) / 180;
          const topX = ncx + Math.sin(rad) * (attachedNode.bounds.height * 0.5);
          const topY = ncy - Math.cos(rad) * (attachedNode.bounds.height * 0.5);
          const stx = sp.x + (topX - ncx) * opts.zoom;
          const sty = sp.y + (topY - ncy) * opts.zoom;
          const sx = sp.x + (hPt.pos.x - ncx) * opts.zoom;
          const sy = sp.y + (hPt.pos.y - ncy) * opts.zoom;
          ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
          ctx.strokeStyle = accentCss;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(stx, sty);
          ctx.lineTo(sx, sy);
          ctx.stroke();
          const rPx = isRotHover ? 6.5 : 5.2;
          ctx.fillStyle = isRotHover ? accentCss : flowPalette.handleFill;
          ctx.strokeStyle = isRotHover ? '#FFFFFF' : accentCss;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          if (attachedNode) {
            const ncx = attachedNode.bounds.x + attachedNode.bounds.width * 0.5;
            const ncy = attachedNode.bounds.y + attachedNode.bounds.height * 0.5;
            const rad = ((attachedNode.rotation ?? 0) * Math.PI) / 180;
            const topX = ncx + Math.sin(rad) * (attachedNode.bounds.height * 0.5);
            const topY = ncy - Math.cos(rad) * (attachedNode.bounds.height * 0.5);
            ctx.strokeStyle = accentCss;
            ctx.lineWidth = 1.4 / opts.zoom;
            ctx.beginPath();
            ctx.moveTo(topX, topY);
            ctx.lineTo(hPt.pos.x, hPt.pos.y);
            ctx.stroke();
          }
          const r = (isRotHover ? 6.5 : 5.2) / opts.zoom;
          ctx.fillStyle = isRotHover ? accentCss : flowPalette.handleFill;
          ctx.strokeStyle = isRotHover ? '#FFFFFF' : accentCss;
          ctx.lineWidth = 1.8 / opts.zoom;
          ctx.beginPath();
          ctx.arc(hPt.pos.x, hPt.pos.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }
      if (hPt.kind === 'connect-handle') {
        const isConnHover =
          args.hoverTarget?.kind === 'connect-handle' &&
          args.hoverTarget?.id === hPt.id &&
          args.hoverTarget?.index === hPt.index;
        ctx.save();
        const attachedNode = isBillboard25D && viewProj && hPt.id ? snapshot.nodeById.get(hPt.id) : undefined;
        if (attachedNode && viewProj) {
          const ncx = attachedNode.bounds.x + attachedNode.bounds.width * 0.5;
          const ncy = attachedNode.bounds.y + attachedNode.bounds.height * 0.5;
          const elev = attachedNode.isCollapsedGroup ? viewProj.nodeElevation * 1.1 : viewProj.nodeElevation;
          const sp = projectWorldToScreen(viewProj, ncx, ncy, elev);
          const sx = sp.x + (hPt.pos.x - ncx) * opts.zoom;
          const sy = sp.y + (hPt.pos.y - ncy) * opts.zoom;
          ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
          const rPx = isConnHover ? 6 : 4.5;
          ctx.fillStyle = isConnHover ? '#10B981' : flowPalette.handleFill;
          ctx.strokeStyle = isConnHover ? '#FFFFFF' : '#10B981';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          const r = (isConnHover ? 6 : 4.5) / opts.zoom;
          ctx.fillStyle = isConnHover ? '#10B981' : flowPalette.handleFill;
          ctx.strokeStyle = isConnHover ? '#FFFFFF' : '#10B981';
          ctx.lineWidth = 1.8 / opts.zoom;
          ctx.beginPath();
          ctx.arc(hPt.pos.x, hPt.pos.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }
      if (hPt.kind === 'resize-handle') {
        ctx.save();
        const attachedNode = isBillboard25D && viewProj && hPt.id ? snapshot.nodeById.get(hPt.id) : undefined;
        if (attachedNode && viewProj) {
          const ncx = attachedNode.bounds.x + attachedNode.bounds.width * 0.5;
          const ncy = attachedNode.bounds.y + attachedNode.bounds.height * 0.5;
          const elev = attachedNode.isCollapsedGroup ? viewProj.nodeElevation * 1.1 : viewProj.nodeElevation;
          const sp = projectWorldToScreen(viewProj, ncx, ncy, elev);
          const sx = sp.x + (hPt.pos.x - ncx) * opts.zoom;
          const sy = sp.y + (hPt.pos.y - ncy) * opts.zoom;
          ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);
          const halfPx = 4;
          ctx.fillStyle = flowPalette.handleFill;
          ctx.strokeStyle = accentCss;
          ctx.lineWidth = 1.8;
          drawRoundRectPath(ctx, { x: sx - halfPx, y: sy - halfPx, width: halfPx * 2, height: halfPx * 2 }, 1.5);
          ctx.fill();
          ctx.stroke();
        } else {
          const half = 4 / opts.zoom;
          ctx.fillStyle = flowPalette.handleFill;
          ctx.strokeStyle = accentCss;
          ctx.lineWidth = 1.8 / opts.zoom;
          drawRoundRectPath(
            ctx,
            { x: hPt.pos.x - half, y: hPt.pos.y - half, width: half * 2, height: half * 2 },
            1.5 / opts.zoom
          );
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }
      const isVirtualMid = hPt.kind === 'edge-bend' && hPt.index === -1;
      const isEndpoint = hPt.kind === 'edge-endpoint';
      const r = (isEndpoint ? 5.8 : isVirtualMid ? 6.5 : 6) / opts.zoom;
      ctx.save();
      ctx.fillStyle = isEndpoint
        ? hPt.index === 1
          ? '#10B981'
          : '#38BDF8'
        : isVirtualMid
          ? 'rgba(56, 189, 248, 0.22)'
          : '#FFFFFF';
      ctx.strokeStyle = isEndpoint ? '#FFFFFF' : accentCss;
      ctx.lineWidth = 2 / opts.zoom;
      ctx.beginPath();
      if (hPt.kind === 'overlay-handle') {
        ctx.moveTo(hPt.pos.x, hPt.pos.y - r * 1.25);
        ctx.lineTo(hPt.pos.x + r * 1.25, hPt.pos.y);
        ctx.lineTo(hPt.pos.x, hPt.pos.y + r * 1.25);
        ctx.lineTo(hPt.pos.x - r * 1.25, hPt.pos.y);
        ctx.closePath();
      } else {
        ctx.arc(hPt.pos.x, hPt.pos.y, r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      if (isVirtualMid) {
        const arm = 2.8 / opts.zoom;
        ctx.beginPath();
        ctx.moveTo(hPt.pos.x - arm, hPt.pos.y);
        ctx.lineTo(hPt.pos.x + arm, hPt.pos.y);
        ctx.moveTo(hPt.pos.x, hPt.pos.y - arm);
        ctx.lineTo(hPt.pos.x, hPt.pos.y + arm);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (dragMode === 'rotate' && args.rotatingState) {
      const rs = args.rotatingState;
      const degText = `${Math.round(rs.previewRotation)}°`;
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

    if (dragMode === 'connect' && args.connectingState) {
      const cs = args.connectingState;
      let sPos = cs.sourceWorld;
      let tPos = cs.previewWorld;
      const targetPn = cs.hoverNodeId ? snapshot.nodeById.get(cs.hoverNodeId) : undefined;
      const targetGrp = !targetPn && cs.hoverNodeId ? snapshot.groups.find((g) => g.id === cs.hoverNodeId) : undefined;
      if (targetPn) {
        let portSnapped = false;
        if (cs.hoverPortId) {
          const tRec = args.engine.state.getNode(targetPn.id);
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

    if (dragMode === 'endpoint' && args.draggingEndpoint?.hoverNodeId) {
      const hoverGrp = snapshot.groups.find((g) => g.id === args.draggingEndpoint!.hoverNodeId);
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

  runPluginRenderStage('afterOverlay');

  // 6. 导出水印（仅全图 PNG 导出时绘制）
  if (opts.watermark && opts.watermark.text) {
    ctx.save();
    ctx.fillStyle = textSec;
    ctx.globalAlpha = 0.72;
    ctx.font = '500 11px "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(opts.watermark.text, opts.watermark.worldRight, opts.watermark.worldBottom);
    ctx.restore();
  }

  ctx.restore();

  // 若使用 WebGL2 后端，避免未用变量警告
}
