import type { ElementId, HitTarget } from '@nova-cbb/topo-core';
import { projectWorldToScreen } from '@nova-cbb/topo-scene';
import { drawRoundRectPath, truncateText } from './canvas-primitives';
import {
  clearMacroRenderedHits,
  recordMacroRenderedHits,
  type RenderedMacroEscapeHit,
  type RenderedMacroLinkHit,
  type RenderedMacroOrbHit,
} from './macro-constellation-hits';
import {
  computeClusterBubbleScreenRadius,
  ScreenSpaceCollisionGrid,
  type MacroClusterEntry,
  type MacroConstellationFrame,
} from './macro-constellation-model';
import type { PickSnapshotResult } from './scene-builder';
import type { DrawSceneOptions } from './types';

function hexOrCssWithAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const trimmed = color.trim();
  if (trimmed.startsWith('#') && (trimmed.length === 7 || trimmed.length === 4)) {
    const hex = trimmed.length === 4
      ? `${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`
      : trimmed.slice(1);
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
    }
  }
  return trimmed;
}

function evalQuadPoint(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
  t: number
): [number, number] {
  const inv = 1 - t;
  return [
    inv * inv * x0 + 2 * inv * t * cx + t * t * x2,
    inv * inv * y0 + 2 * inv * t * cy + t * t * y2,
  ];
}

function computeArcControlPoint(
  x0: number,
  y0: number,
  x2: number,
  y2: number,
  gcx: number,
  gcy: number,
  bendStrength: number
): [number, number] {
  const mx = (x0 + x2) * 0.5;
  const my = (y0 + y2) * 0.5;
  const dx = x2 - x0;
  const dy = y2 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return [mx, my];
  // 垂直弦线方向微弧 + 轻量向全图中心收敛，避免直穿其它气泡造成视觉拥挤
  const nx = -dy / len;
  const ny = dx / len;
  const toCenterX = gcx - mx;
  const toCenterY = gcy - my;
  const side = nx * toCenterX + ny * toCenterY >= 0 ? 1 : -1;
  const offset = Math.min(72, len * 0.14) * bendStrength;
  return [
    mx + nx * side * offset * 0.65 + toCenterX * 0.1 * bendStrength,
    my + ny * side * offset * 0.65 + toCenterY * 0.1 * bendStrength,
  ];
}

const LIGHT_THEME_ACCENT_MAP: Record<string, string> = {
  '#38bdf8': '#0284C7',
  '#818cf8': '#4F46E5',
  '#34d399': '#059669',
  '#2dd4bf': '#0D9488',
  '#a78bfa': '#7C3AED',
  '#60a5fa': '#2563EB',
  '#f472b6': '#DB2777',
  '#fbbf24': '#D97706',
};

/** 浅色主题下自动加深暗色系高亮度强调色，确保光弧、健康环与边框在白底上锐利通透 */
function adaptColorForTheme(color: string, isLightTheme: boolean): string {
  if (!isLightTheme) return color;
  const trimmed = color.trim();
  const mapped = LIGHT_THEME_ACCENT_MAP[trimmed.toLowerCase()];
  if (mapped) return mapped;
  if (trimmed.startsWith('#') && (trimmed.length === 7 || trimmed.length === 4)) {
    const hex = trimmed.length === 4
      ? `${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`
      : trimmed.slice(1);
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (lum > 0.56) {
        const k = 0.68;
        const dr = Math.round(r * k);
        const dg = Math.round(g * k);
        const db = Math.round(b * k);
        return `rgb(${dr}, ${dg}, ${db})`;
      }
    }
  }
  return trimmed;
}

/** 剥离逃逸标签中与星团外置名称重复的前缀（如 `华东 BGP 出口·故障节点-4` -> `故障节点-4`），避免截断编号 */
function compactEscapeLabel(nodeLabel: string, clusterLabel: string | undefined): string {
  if (!clusterLabel) return nodeLabel;
  for (const sep of ['·', ' - ', ' / ', ':', '：']) {
    const prefix = `${clusterLabel}${sep}`;
    if (nodeLabel.startsWith(prefix) && nodeLabel.length > prefix.length) {
      return nodeLabel.slice(prefix.length).trim();
    }
  }
  return nodeLabel;
}

function drawHealthRing(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  r: number,
  c: MacroClusterEntry,
  orbAccent: string,
  isLightTheme: boolean,
  isSpotlit: boolean,
  accentCss: string
): void {
  const ringR = r;
  const total = Math.max(1, c.memberCount);
  const startAngle = -Math.PI * 0.5;
  const full = Math.PI * 2;
  const hasFault = c.alertCount > 0 || c.warnCount > 0;

  if (!hasFault) {
    ctx.strokeStyle = isSpotlit ? accentCss : orbAccent;
    ctx.lineWidth = isSpotlit ? 2.6 : 1.9;
    ctx.beginPath();
    ctx.arc(sx, sy, ringR, 0, full);
    ctx.stroke();
    return;
  }

  // 保证即使 1/150 告警也能在健康环上清晰看到告警占比段
  const critFrac = c.alertCount > 0 ? Math.max(0.08, Math.min(0.88, c.alertCount / total)) : 0;
  const warnFrac = c.warnCount > 0 ? Math.max(0.07, Math.min(0.88 - critFrac, c.warnCount / total)) : 0;
  const okFrac = Math.max(0, 1 - critFrac - warnFrac);
  const gap = 0.06;

  // 底轨
  ctx.strokeStyle = isLightTheme ? 'rgba(15, 23, 42, 0.1)' : 'rgba(148, 163, 184, 0.2)';
  ctx.lineWidth = isSpotlit ? 3.2 : 2.6;
  ctx.beginPath();
  ctx.arc(sx, sy, ringR, 0, full);
  ctx.stroke();

  let cursor = startAngle;
  ctx.lineCap = 'round';
  ctx.lineWidth = isSpotlit ? 3.2 : 2.5;
  if (critFrac > 0) {
    const sweep = critFrac * full - gap;
    ctx.strokeStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(sx, sy, ringR, cursor, cursor + Math.max(0.12, sweep));
    ctx.stroke();
    cursor += critFrac * full;
  }
  if (warnFrac > 0) {
    const sweep = warnFrac * full - gap;
    ctx.strokeStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(sx, sy, ringR, cursor, cursor + Math.max(0.1, sweep));
    ctx.stroke();
    cursor += warnFrac * full;
  }
  if (okFrac > 0.04) {
    const sweep = okFrac * full - gap;
    ctx.strokeStyle = isSpotlit ? accentCss : orbAccent;
    ctx.beginPath();
    ctx.arc(sx, sy, ringR, cursor, cursor + Math.max(0.08, sweep));
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

/**
 * 在 Canvas2D 叠加层绘制 L0 密度星云光晕、跨簇主干光弧、玻璃拟态聚簇气泡（含健康环与外置无截断标签）、
 * 悬停/选中相邻星团聚光灯以及可交互的视觉逃逸信标与防重叠引导线标签。
 * 兼容 WebGL2 与 Canvas2D 双渲染后端，并记录最新像素级热区供指针交互精准命中。
 */
export function renderMacroConstellationOverlay(params: {
  ctx: CanvasRenderingContext2D;
  opts: DrawSceneOptions;
  frame: MacroConstellationFrame;
  snapshot?: PickSnapshotResult;
  isLightTheme: boolean;
  flowPhase: number;
  selectedSet: ReadonlySet<ElementId>;
  dimSet: ReadonlySet<ElementId>;
  hoverTarget?: HitTarget | null;
  accentCss?: string;
}): void {
  const {
    ctx,
    opts,
    frame,
    snapshot,
    isLightTheme,
    flowPhase,
    selectedSet,
    dimSet,
    hoverTarget,
    accentCss = '#38BDF8',
  } = params;
  const { lodState, clusters, clusterById, clusterLinks, clusterAdjacency, escapedNodes, config } = frame;
  const cssW = opts.pixelWidth / opts.dpr;
  const cssH = opts.pixelHeight / opts.dpr;

  const shouldDrawBubbles = config.showClusterBubbles && lodState.clusterMix > 0.02 && clusters.length > 0;
  const shouldDrawEscape = config.enableVisualEscape && (lodState.clusterMix > 0.06 || lodState.showEscapeLabels);
  if (!shouldDrawBubbles && !shouldDrawEscape) {
    if (snapshot) clearMacroRenderedHits(snapshot);
    return;
  }

  const viewProj = opts.viewProjection;
  const toScreen = (wx: number, wy: number): [number, number] => {
    if (viewProj?.active) {
      const sp = projectWorldToScreen(viewProj, wx, wy, 0);
      return [sp.x, sp.y];
    }
    return [wx * opts.zoom + opts.tx, wy * opts.zoom + opts.ty];
  };

  // 计算当前聚光灯源：优先使用单击选中的星团或悬停的星团/逃逸节点所属星团
  const hoveredGroupId =
    opts.includeOverlays && hoverTarget?.kind === 'group-header' && hoverTarget.id ? hoverTarget.id : null;
  const hoveredLinkId =
    opts.includeOverlays && hoverTarget?.kind === 'edge' && hoverTarget.id?.startsWith('agg:mc:')
      ? hoverTarget.id
      : null;
  const hoveredEscapeNodeId =
    opts.includeOverlays && hoverTarget?.kind === 'node' && hoverTarget.id && frame.escapedNodeSet.has(hoverTarget.id)
      ? hoverTarget.id
      : null;

  const selectedClusterIds = new Set<string>();
  if (selectedSet.size > 0 && lodState.clusterMix > 0.08) {
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i]!;
      if (c.groupId && selectedSet.has(c.groupId)) selectedClusterIds.add(c.id);
    }
  }
  const activeFocusClusterIds = new Set<string>(selectedClusterIds);
  if (activeFocusClusterIds.size === 0 && hoveredGroupId && lodState.clusterMix > 0.08) {
    activeFocusClusterIds.add(`grp:${hoveredGroupId}`);
  }
  if (activeFocusClusterIds.size === 0 && hoveredEscapeNodeId && lodState.clusterMix > 0.08) {
    const c = frame.nodeClusterMap.get(hoveredEscapeNodeId);
    if (c) activeFocusClusterIds.add(c.id);
  }
  const hasClusterSpotlight = activeFocusClusterIds.size > 0;
  const neighborClusterIds = new Set<string>();
  if (hasClusterSpotlight) {
    for (const cid of activeFocusClusterIds) {
      const adj = clusterAdjacency.get(cid);
      if (!adj) continue;
      for (const nid of adj) neighborClusterIds.add(nid);
    }
  }

  // 预计算气泡屏幕坐标与动态缩放半径（及浅色主题对比度适配色）
  const screenPosByCluster = new Map<string, { sx: number; sy: number; r: number }>();
  const clusterColorMap = new Map<string, string>();
  const renderedOrbs: RenderedMacroOrbHit[] = [];
  const renderedEscapes: RenderedMacroEscapeHit[] = [];
  const renderedLinks: RenderedMacroLinkHit[] = [];
  const themeAccent = adaptColorForTheme(accentCss, isLightTheme);

  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i]!;
    const [sx, sy] = toScreen(c.cx, c.cy);
    const isHovered = Boolean(hoveredGroupId && c.groupId === hoveredGroupId);
    const baseR = computeClusterBubbleScreenRadius(c.memberCount, opts.zoom);
    const r = isHovered ? baseR + 2.5 : baseR;
    screenPosByCluster.set(c.id, { sx, sy, r });
    clusterColorMap.set(c.id, adaptColorForTheme(c.accentColor, isLightTheme));
  }

  const [gcx, gcy] = toScreen(frame.graphCenter.x, frame.graphCenter.y);

  ctx.save();
  ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);

  const grid = new ScreenSpaceCollisionGrid();
  const pulse = 0.5 + 0.5 * Math.sin(flowPhase * 4.2);

  // 1) 宏观星云密度光晕（底层柔和扩散）
  if (shouldDrawBubbles) {
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i]!;
      const sp = screenPosByCluster.get(c.id)!;
      const auraR = Math.max(46, Math.min(220, c.worldRadius * opts.zoom * 1.18));
      if (sp.sx + auraR < -40 || sp.sx - auraR > cssW + 40 || sp.sy + auraR < -40 || sp.sy - auraR > cssH + 40) {
        continue;
      }

      const isFocus = activeFocusClusterIds.has(c.id);
      const isNeighbor = neighborClusterIds.has(c.id);
      const isClusterDim = hasClusterSpotlight && !isFocus && !isNeighbor;
      const orbColor = clusterColorMap.get(c.id) ?? c.accentColor;
      const auraColor = isFocus ? themeAccent : c.alertCount > 0 ? '#EF4444' : orbColor;
      const basePeak = isLightTheme ? 0.14 : 0.24;
      const peakAlpha =
        basePeak *
        lodState.clusterMix *
        (isFocus ? 1.48 : isNeighbor ? 1.08 : isClusterDim ? 0.2 : 1);
      const grad = ctx.createRadialGradient(sp.sx, sp.sy, auraR * 0.1, sp.sx, sp.sy, auraR);
      grad.addColorStop(0, hexOrCssWithAlpha(auraColor, peakAlpha));
      grad.addColorStop(0.5, hexOrCssWithAlpha(auraColor, peakAlpha * 0.34));
      grad.addColorStop(1, hexOrCssWithAlpha(auraColor, 0));

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sp.sx, sp.sy, auraR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2) 聚合跨簇主干光弧（L0 阶段接管原始细密连线，呈现清晰星轨拓扑与链路权重）
  if (shouldDrawBubbles && clusterLinks.length > 0 && lodState.clusterMix > 0.22) {
    const arcMix = Math.min(1, (lodState.clusterMix - 0.22) / 0.56);
    const maxEdgeCount = Math.max(1, clusterLinks[0]!.edgeCount);
    const linkLabelsToDraw: Array<{
      mx: number;
      my: number;
      text: string;
      color: string;
      isStrong: boolean;
    }> = [];

    for (let i = 0; i < clusterLinks.length; i++) {
      const link = clusterLinks[i]!;
      const srcC = clusterById.get(link.sourceClusterId);
      const tgtC = clusterById.get(link.targetClusterId);
      const sp0 = screenPosByCluster.get(link.sourceClusterId);
      const sp2 = screenPosByCluster.get(link.targetClusterId);
      if (!srcC || !tgtC || !sp0 || !sp2) continue;

      const isLinkHover = hoveredLinkId === link.id;
      const isFocusLink =
        isLinkHover ||
        (hasClusterSpotlight &&
          (activeFocusClusterIds.has(link.sourceClusterId) || activeFocusClusterIds.has(link.targetClusterId)));
      const isLinkDim = hasClusterSpotlight && !isFocusLink;

      const [cx, cy] = computeArcControlPoint(sp0.sx, sp0.sy, sp2.sx, sp2.sy, gcx, gcy, 0.72 + config.bundleStrength * 0.45);
      renderedLinks.push({
        linkId: link.id,
        sourceClusterId: link.sourceClusterId,
        targetClusterId: link.targetClusterId,
        sourceGroupId: link.sourceGroupId,
        targetGroupId: link.targetGroupId,
        x0: sp0.sx,
        y0: sp0.sy,
        cx,
        cy,
        x2: sp2.sx,
        y2: sp2.sy,
        edgeCount: link.edgeCount,
      });

      const weightNorm = Math.log2(1 + link.edgeCount) / Math.log2(1 + maxEdgeCount);
      const baseWidth = 1.15 + weightNorm * 3.8;
      const lineW = isLinkHover ? baseWidth + 1.8 : isFocusLink ? baseWidth + 1.0 : baseWidth;
      const alpha =
        arcMix *
        (isLinkHover
          ? 0.96
          : isFocusLink
            ? 0.88
            : isLinkDim
              ? 0.08
              : isLightTheme
                ? 0.34 + weightNorm * 0.38
                : 0.24 + weightNorm * 0.36);

      if (alpha < 0.025) continue;

      const srcColor = clusterColorMap.get(srcC.id) ?? srcC.accentColor;
      const tgtColor = clusterColorMap.get(tgtC.id) ?? tgtC.accentColor;

      ctx.save();
      ctx.lineCap = 'round';
      const hasAlert = link.alertEdgeCount > 0;
      const hasWarn = link.warnEdgeCount > 0;

      // 柔和外光晕
      if (!isLinkDim && (isFocusLink || weightNorm > 0.55 || hasAlert)) {
        ctx.strokeStyle = hasAlert
          ? hexOrCssWithAlpha('#EF4444', alpha * (isFocusLink ? 0.34 : 0.18))
          : isFocusLink
            ? hexOrCssWithAlpha(themeAccent, alpha * 0.3)
            : hexOrCssWithAlpha(srcColor, alpha * 0.14);
        ctx.lineWidth = lineW + (isFocusLink ? 5.5 : 3.2);
        ctx.beginPath();
        ctx.moveTo(sp0.sx, sp0.sy);
        ctx.quadraticCurveTo(cx, cy, sp2.sx, sp2.sy);
        ctx.stroke();
      }

      // 主光弧（健康链路使用起止星团双色渐变，异常链路着告警色）
      if (hasAlert && isFocusLink) {
        ctx.strokeStyle = hexOrCssWithAlpha('#EF4444', alpha);
      } else if (isLinkHover || (isFocusLink && !hasWarn)) {
        const grad = ctx.createLinearGradient(sp0.sx, sp0.sy, sp2.sx, sp2.sy);
        grad.addColorStop(0, hexOrCssWithAlpha(srcColor, alpha));
        grad.addColorStop(0.5, hexOrCssWithAlpha(themeAccent, alpha));
        grad.addColorStop(1, hexOrCssWithAlpha(tgtColor, alpha));
        ctx.strokeStyle = grad;
      } else if (hasAlert) {
        ctx.strokeStyle = hexOrCssWithAlpha('#EF4444', alpha * 0.9);
      } else {
        const grad = ctx.createLinearGradient(sp0.sx, sp0.sy, sp2.sx, sp2.sy);
        grad.addColorStop(0, hexOrCssWithAlpha(srcColor, alpha));
        grad.addColorStop(1, hexOrCssWithAlpha(tgtColor, alpha));
        ctx.strokeStyle = grad;
      }
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.moveTo(sp0.sx, sp0.sy);
      ctx.quadraticCurveTo(cx, cy, sp2.sx, sp2.sy);
      ctx.stroke();

      // 聚光灯或悬停时在弧线中点准备链路数徽章 & 流动光点
      if (isFocusLink) {
        const tFlow = ((flowPhase * 0.42 + i * 0.17) % 1 + 1) % 1;
        const [px, py] = evalQuadPoint(sp0.sx, sp0.sy, cx, cy, sp2.sx, sp2.sy, tFlow);
        ctx.fillStyle = hasAlert ? '#FCA5A5' : isLightTheme ? themeAccent : '#E0F2FE';
        ctx.globalAlpha = Math.min(1, arcMix * 0.95);
        ctx.beginPath();
        ctx.arc(px, py, isLinkHover ? 3.2 : 2.5, 0, Math.PI * 2);
        ctx.fill();

        const [mx, my] = evalQuadPoint(sp0.sx, sp0.sy, cx, cy, sp2.sx, sp2.sy, 0.5);
        linkLabelsToDraw.push({
          mx,
          my,
          text: isLinkHover ? `${link.edgeCount} 条链路` : String(link.edgeCount),
          color: hasAlert ? '#EF4444' : themeAccent,
          isStrong: isLinkHover,
        });
      }

      ctx.restore();
    }

    // 在弧线顶层绘制聚光/悬停链路计数胶囊
    if (linkLabelsToDraw.length > 0 && lodState.clusterMix > 0.3) {
      for (let i = 0; i < linkLabelsToDraw.length; i++) {
        const lbl = linkLabelsToDraw[i]!;
        if (lbl.mx < 16 || lbl.mx > cssW - 16 || lbl.my < 16 || lbl.my > cssH - 16) continue;
        ctx.save();
        ctx.font = lbl.isStrong ? '700 10.5px ui-monospace, system-ui, sans-serif' : '700 9.5px ui-monospace, system-ui, sans-serif';
        const tw = Math.ceil(ctx.measureText(lbl.text).width) + 10;
        const th = 16;
        const lx = lbl.mx - tw * 0.5;
        const ly = lbl.my - th * 0.5;
        ctx.globalAlpha = arcMix;
        ctx.fillStyle = isLightTheme ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.92)';
        ctx.strokeStyle = hexOrCssWithAlpha(lbl.color, lbl.isStrong ? 0.95 : 0.72);
        ctx.lineWidth = lbl.isStrong ? 1.4 : 1.0;
        drawRoundRectPath(ctx, { x: lx, y: ly, width: tw, height: th }, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isLightTheme ? '#0F172A' : '#F8FAFC';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl.text, lbl.mx, lbl.my + 0.5);
        ctx.restore();
      }
    }
  }

  // 3) L0 玻璃拟态聚簇气泡 + 健康度比例环 + 外置无截断名称胶囊 + 告警角标
  const pendingClusterLabels: Array<{
    c: MacroClusterEntry;
    sx: number;
    sy: number;
    r: number;
    alpha: number;
    isFocus: boolean;
    isHovered: boolean;
  }> = [];

  if (shouldDrawBubbles) {
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i]!;
      const sp = screenPosByCluster.get(c.id)!;
      const { sx, sy, r } = sp;
      if (sx + r < -40 || sx - r > cssW + 40 || sy + r < -40 || sy - r > cssH + 40) continue;

      renderedOrbs.push({ clusterId: c.id, groupId: c.groupId, sx, sy, radius: r });

      const isSelected = selectedClusterIds.has(c.id);
      const isFocus = activeFocusClusterIds.has(c.id);
      const isNeighbor = neighborClusterIds.has(c.id);
      const isClusterDim = hasClusterSpotlight && !isFocus && !isNeighbor;
      const isHovered = Boolean(hoveredGroupId && c.groupId === hoveredGroupId);
      const orbColor = clusterColorMap.get(c.id) ?? c.accentColor;
      const orbAlpha = lodState.clusterMix * (isClusterDim && !isHovered ? 0.28 : isNeighbor && !isFocus ? 0.92 : 1);

      ctx.save();
      ctx.globalAlpha = orbAlpha;

      // 选中聚光 / 相邻星团 / 悬停外光环
      if (isSelected || isFocus || isHovered || (isNeighbor && hasClusterSpotlight)) {
        ctx.strokeStyle = hexOrCssWithAlpha(
          isSelected || isFocus ? themeAccent : orbColor,
          isSelected ? 0.85 + pulse * 0.12 : isFocus || isHovered ? 0.72 : 0.45
        );
        ctx.lineWidth = isSelected ? 2.6 : isFocus || isHovered ? 1.9 : 1.3;
        if ((isHovered || isNeighbor) && !isSelected) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(sx, sy, r + (isSelected ? 6 : 4.5), 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 玻璃拟态气泡底板（径向层次感 + 浅色模式轻量投影）
      if (isLightTheme) {
        ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
        ctx.shadowBlur = isHovered || isFocus ? 14 : 8;
        ctx.shadowOffsetY = 2;
      }
      const bodyGrad = ctx.createRadialGradient(sx - r * 0.28, sy - r * 0.3, r * 0.12, sx, sy, r);
      if (isLightTheme) {
        bodyGrad.addColorStop(0, '#FFFFFF');
        bodyGrad.addColorStop(1, hexOrCssWithAlpha(orbColor, isHovered || isFocus ? 0.14 : 0.08));
      } else {
        bodyGrad.addColorStop(0, isHovered || isFocus ? 'rgba(38, 52, 76, 0.96)' : 'rgba(24, 35, 54, 0.92)');
        bodyGrad.addColorStop(1, 'rgba(10, 16, 28, 0.94)');
      }
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      if (isLightTheme) {
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      }

      // 顶部高光弧
      ctx.strokeStyle = isLightTheme ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(6, r - 3), -Math.PI * 0.82, -Math.PI * 0.2);
      ctx.stroke();

      // 外围健康度比例环（精确呈现 故障 / 警告 / 正常 占比）
      drawHealthRing(ctx, sx, sy, r, c, orbColor, isLightTheme, isSelected || isFocus, themeAccent);

      // 成员总数（居中醒目等宽数字）
      ctx.fillStyle = isLightTheme ? '#0F172A' : '#F8FAFC';
      ctx.font = `700 ${r >= 34 ? 16 : r >= 26 ? 13.5 : 11.5}px ui-monospace, SFMono-Regular, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(c.memberCount), sx, r >= 28 ? sy - 2 : sy + 0.5);

      // 气泡内统一展示简洁“节点”单位，告警/警告数字由右上角角标与健康环单一来源表达，消除重复
      if (r >= 28) {
        ctx.fillStyle = isLightTheme ? '#64748B' : '#94A3B8';
        ctx.font = '600 9px "PingFang SC", system-ui, sans-serif';
        ctx.fillText('节点', sx, sy + 11.5);
      }

      // 告警/警告右上角浮动角标（支持双态同时展示）
      if (c.alertCount > 0 || c.warnCount > 0) {
        const badgeText =
          c.alertCount > 0 && c.warnCount > 0
            ? `! ${c.alertCount} · ▲ ${c.warnCount}`
            : c.alertCount > 0
              ? `! ${c.alertCount}`
              : `▲ ${c.warnCount}`;
        const badgeFill = c.alertCount > 0 ? '#EF4444' : '#D97706';
        ctx.font = '700 9.5px ui-monospace, system-ui, sans-serif';
        const bw = Math.max(24, ctx.measureText(badgeText).width + 10);
        const bh = 16;
        const bx = sx + r * 0.56 - bw * 0.3;
        const by = sy - r * 0.86 - bh * 0.35;
        ctx.fillStyle = badgeFill;
        drawRoundRectPath(ctx, { x: bx, y: by, width: bw, height: bh }, 8);
        ctx.fill();
        ctx.strokeStyle = isLightTheme ? '#FFFFFF' : '#0B101B';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, bx + bw * 0.5, by + bh * 0.52);
        grid.reserve(bx - 2, by - 2, bw + 4, bh + 4);
      }

      ctx.restore();

      // 仅预占气泡本体（留 2px），配合下方槽位 >= 8px 偏移与 pad=2，保证外置名称胶囊绝不因误判自碰撞而消失
      grid.reserve(sx - r - 2, sy - r - 2, (r + 2) * 2, (r + 2) * 2);
      pendingClusterLabels.push({ c, sx, sy, r, alpha: orbAlpha, isFocus, isHovered });
    }

    // 统一在气泡圆盘外绘制无截断名称胶囊（悬停或聚焦星团优先占坑）
    pendingClusterLabels.sort((a, b) => Number(b.isHovered || b.isFocus) - Number(a.isHovered || a.isFocus));
    for (let i = 0; i < pendingClusterLabels.length; i++) {
      const item = pendingClusterLabels[i]!;
      const { c, sx, sy, r, alpha, isFocus, isHovered } = item;
      const orbColor = clusterColorMap.get(c.id) ?? c.accentColor;
      ctx.save();
      ctx.globalAlpha = alpha;
      const hint = isHovered && c.groupId && lodState.clusterMix > 0.25 ? ' · 双击下钻' : '';
      const rawName = `${c.label}${hint}`;
      ctx.font = isFocus || isHovered ? '700 10.5px "PingFang SC", system-ui, sans-serif' : '600 10.5px "PingFang SC", system-ui, sans-serif';
      const titleText = isHovered ? rawName : truncateText(ctx, rawName, 148, 'ellipsis');
      const pw = Math.ceil(ctx.measureText(titleText).width) + 14;
      const ph = 19;

      const labelSlots: Array<[number, number]> = [
        [sx - pw * 0.5, sy + r + 8],
        [sx - pw * 0.5, sy - r - ph - 8],
        [sx + r + 8, sy - ph * 0.5],
        [sx - r - pw - 8, sy - ph * 0.5],
      ];
      let chosen: [number, number] | null = null;
      for (let sIdx = 0; sIdx < labelSlots.length; sIdx++) {
        const [lx, ly] = labelSlots[sIdx]!;
        if (lx < 4 || ly < 4 || lx + pw > cssW - 4 || ly + ph > cssH - 4) continue;
        if (isFocus || isHovered || grid.tryPlace(lx, ly, pw, ph, 2)) {
          chosen = [lx, ly];
          if (isFocus || isHovered) grid.reserve(lx, ly, pw, ph);
          break;
        }
      }
      if (chosen) {
        const [lx, ly] = chosen;
        if (isLightTheme) {
          ctx.shadowColor = 'rgba(15, 23, 42, 0.06)';
          ctx.shadowBlur = 4;
          ctx.shadowOffsetY = 1;
        }
        ctx.fillStyle = isLightTheme
          ? isHovered || isFocus ? 'rgba(255, 255, 255, 0.99)' : 'rgba(255, 255, 255, 0.94)'
          : isHovered || isFocus ? 'rgba(15, 23, 42, 0.96)' : 'rgba(11, 16, 27, 0.84)';
        ctx.strokeStyle = isFocus || isHovered
          ? hexOrCssWithAlpha(themeAccent, 0.9)
          : isLightTheme
            ? hexOrCssWithAlpha(orbColor, 0.36)
            : hexOrCssWithAlpha(orbColor, 0.45);
        ctx.lineWidth = isFocus || isHovered ? 1.3 : 1;
        drawRoundRectPath(ctx, { x: lx, y: ly, width: pw, height: ph }, 9.5);
        ctx.fill();
        if (isLightTheme) {
          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
        }
        ctx.stroke();

        ctx.fillStyle = isLightTheme ? '#0F172A' : '#E2E8F0';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(titleText, lx + pw * 0.5, ly + ph * 0.53);
      }
      ctx.restore();
    }
  }

  // 4) 视觉逃逸信标与防重叠引导线胶囊标签（双通道渲染：先画全部信标点/涟漪，再画全部引导线与标签，彻底杜绝点压字）
  if (shouldDrawEscape && escapedNodes.length > 0) {
    interface PreparedEscapeItem {
      node: (typeof escapedNodes)[number];
      sx: number;
      sy: number;
      coreR: number;
      beaconColor: string;
      isSel: boolean;
      isNodeHover: boolean;
      isDim: boolean;
      forceShow: boolean;
    }

    const prepared: PreparedEscapeItem[] = [];
    for (let i = 0; i < escapedNodes.length; i++) {
      const node = escapedNodes[i]!;
      const isSel = selectedSet.has(node.id);
      const isNodeHover = hoveredEscapeNodeId === node.id;
      // 深 L0 阶段隐退普通蓝色 hub 点阵，仅突出 critical/warn 故障信标与选中/悬停节点，保持星图纯净
      if (lodState.clusterMix > 0.35 && node.level === 'hub' && !isSel && !isNodeHover) {
        continue;
      }
      const [sx, sy] = toScreen(node.cx, node.cy);
      if (sx < -40 || sx > cssW + 40 || sy < -40 || sy > cssH + 40) continue;

      const inActiveCluster = Boolean(node.clusterId && activeFocusClusterIds.has(node.clusterId));
      const inNeighborCluster = Boolean(node.clusterId && neighborClusterIds.has(node.clusterId));
      const isClusterDim =
        hasClusterSpotlight && !isSel && !isNodeHover && !inActiveCluster && !inNeighborCluster;
      const isDim = (!isSel && !isNodeHover && dimSet.has(node.id)) || isClusterDim;
      const beaconColor =
        node.level === 'critical' ? '#EF4444' : node.level === 'warn' ? '#F59E0B' : themeAccent;
      const coreR =
        (node.level === 'critical' ? 5.4 : node.level === 'warn' ? 4.5 : 3.8) + (isNodeHover || isSel ? 1.8 : 0);

      prepared.push({
        node,
        sx,
        sy,
        coreR,
        beaconColor,
        isSel,
        isNodeHover,
        isDim,
        forceShow: isSel || isNodeHover,
      });
    }

    // Pass 4a: 全部信标圆点与故障涟漪（位于文字胶囊底层）
    if (lodState.clusterMix > 0.12) {
      for (let i = 0; i < prepared.length; i++) {
        const it = prepared[i]!;
        const { node, sx, sy, coreR, beaconColor, isSel, isNodeHover, isDim } = it;
        ctx.save();
        ctx.globalAlpha = (isDim ? 0.22 : 1) * Math.min(1, lodState.clusterMix * 1.15);

        if (node.level === 'critical' && !isDim) {
          const ripplePhase = (flowPhase * 0.95 + i * 0.23) % 1;
          const rippleR = coreR + 3 + ripplePhase * 13;
          ctx.strokeStyle = hexOrCssWithAlpha(beaconColor, (1 - ripplePhase) * 0.72);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(sx, sy, rippleR, 0, Math.PI * 2);
          ctx.stroke();
        }

        const ringR = coreR + (isNodeHover || isSel ? 5.2 : node.level === 'critical' ? 4.2 + pulse * 2.2 : 3.0);
        ctx.strokeStyle = hexOrCssWithAlpha(
          isSel ? themeAccent : beaconColor,
          isNodeHover || isSel ? 0.95 : node.level === 'critical' ? 0.76 : 0.48
        );
        ctx.lineWidth = isNodeHover || isSel ? 2.1 : node.level === 'critical' ? 1.7 : 1.15;
        ctx.beginPath();
        ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = beaconColor;
        ctx.beginPath();
        ctx.arc(sx, sy, coreR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isLightTheme ? '#FFFFFF' : '#0B101B';
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Pass 4b: 全部引导线与防重叠胶囊标签（永远位于信标点之上）
    let placedLabels = 0;
    for (let i = 0; i < prepared.length; i++) {
      const it = prepared[i]!;
      const { node, sx, sy, coreR, beaconColor, isSel, isDim, forceShow } = it;
      let pillBox: { x: number; y: number; w: number; h: number } | undefined;

      const allowLabel =
        forceShow ||
        (lodState.showEscapeLabels &&
          placedLabels < config.maxEscapeLabels &&
          !isDim &&
          !(lodState.clusterMix > 0.65 && node.level === 'hub' && placedLabels >= Math.ceil(config.maxEscapeLabels * 0.45)));

      if (allowLabel) {
        const clusterLabel = node.clusterId ? clusterById.get(node.clusterId)?.label : undefined;
        const displayName =
          !forceShow && lodState.clusterMix > 0.35
            ? compactEscapeLabel(node.label, clusterLabel)
            : node.label;
        ctx.font = forceShow ? '700 10.5px "PingFang SC", system-ui, sans-serif' : '600 10px "PingFang SC", system-ui, sans-serif';
        const prefix = node.level === 'critical' ? '● ' : node.level === 'warn' ? '▲ ' : '◆ ';
        const text = truncateText(ctx, `${prefix}${displayName}`, forceShow ? 176 : 124, 'ellipsis');
        const pw = Math.ceil(ctx.measureText(text).width) + 14;
        const ph = 19;

        const d1 = 11;
        const d2 = 26;
        const candidates: Array<[number, number]> = [
          [sx - pw * 0.5, sy - ph - d1],
          [sx + d1, sy - ph * 0.5],
          [sx - pw * 0.5, sy + d1],
          [sx - pw - d1, sy - ph * 0.5],
          [sx + d1, sy - ph - d1],
          [sx - pw - d1, sy - ph - d1],
          [sx + d1, sy + d1],
          [sx - pw - d1, sy + d1],
          [sx - pw * 0.5, sy - ph - d2],
          [sx - pw * 0.5, sy + d2],
        ];

        let chosen: [number, number] | null = null;
        for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
          const [cxBox, cyBox] = candidates[cIdx]!;
          if (cxBox < 6 || cyBox < 6 || cxBox + pw > cssW - 6 || cyBox + ph > cssH - 6) continue;
          if (forceShow || grid.tryPlace(cxBox, cyBox, pw, ph, 3)) {
            chosen = [cxBox, cyBox];
            if (forceShow) grid.reserve(cxBox, cyBox, pw, ph);
            break;
          }
        }

        if (chosen) {
          if (!forceShow) placedLabels += 1;
          const [bx, by] = chosen;
          pillBox = { x: bx, y: by, w: pw, h: ph };
          const anchorX = Math.max(bx + 4, Math.min(bx + pw - 4, sx));
          const anchorY = Math.max(by + 4, Math.min(by + ph - 4, sy));
          const gap = Math.hypot(anchorX - sx, anchorY - sy);

          ctx.save();
          if (gap > coreR + 4) {
            ctx.strokeStyle = hexOrCssWithAlpha(isSel ? themeAccent : beaconColor, forceShow ? 0.85 : 0.48);
            ctx.lineWidth = forceShow ? 1.25 : 0.9;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(anchorX, anchorY);
            ctx.stroke();
          }

          if (isLightTheme) {
            ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
            ctx.shadowBlur = 5;
            ctx.shadowOffsetY = 1;
          }
          ctx.fillStyle = isLightTheme
            ? forceShow ? 'rgba(255, 255, 255, 0.99)' : 'rgba(255, 255, 255, 0.95)'
            : forceShow ? 'rgba(15, 23, 42, 0.96)' : 'rgba(15, 23, 42, 0.9)';
          ctx.strokeStyle = hexOrCssWithAlpha(isSel ? themeAccent : beaconColor, forceShow ? 0.98 : 0.82);
          ctx.lineWidth = forceShow ? 1.5 : 1.05;
          drawRoundRectPath(ctx, { x: bx, y: by, width: pw, height: ph }, 9.5);
          ctx.fill();
          if (isLightTheme) {
            ctx.shadowColor = 'transparent';
            ctx.shadowBlur = 0;
            ctx.shadowOffsetY = 0;
          }
          ctx.stroke();

          ctx.fillStyle = isLightTheme ? '#0F172A' : '#F1F5F9';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, bx + 7, by + ph * 0.53);
          ctx.restore();
        }
      }

      renderedEscapes.push({
        nodeId: node.id,
        clusterId: node.clusterId,
        sx,
        sy,
        beaconRadius: coreR,
        pillBox,
      });
    }
  }

  ctx.restore();

  if (snapshot) {
    recordMacroRenderedHits(snapshot, {
      orbs: renderedOrbs,
      escapes: renderedEscapes,
      links: renderedLinks,
      active: lodState.clusterMix > 0.12 && clusters.length > 1,
    });
  }
}
