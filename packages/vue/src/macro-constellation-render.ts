import type { ElementId, HitTarget } from '@nova-cbb/topo-core';
import { projectWorldToScreen } from '@nova-cbb/topo-scene';
import { drawRoundRectPath, truncateText } from './canvas-primitives';
import {
  computeClusterBubbleScreenRadius,
  ScreenSpaceCollisionGrid,
  type MacroConstellationFrame,
} from './macro-constellation-model';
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

/**
 * 在 Canvas2D 叠加层绘制 L0 密度星云光晕、磨砂聚簇气泡、悬停提示、单击聚光灯与 L0/L1 屏幕空间防重叠逃逸标签。
 * 兼容 WebGL2 与 Canvas2D 双渲染后端，保持高清文字锐度。
 */
export function renderMacroConstellationOverlay(params: {
  ctx: CanvasRenderingContext2D;
  opts: DrawSceneOptions;
  frame: MacroConstellationFrame;
  isLightTheme: boolean;
  flowPhase: number;
  selectedSet: ReadonlySet<ElementId>;
  dimSet: ReadonlySet<ElementId>;
  hoverTarget?: HitTarget | null;
  accentCss?: string;
}): void {
  const { ctx, opts, frame, isLightTheme, flowPhase, selectedSet, dimSet, hoverTarget, accentCss = '#38BDF8' } = params;
  const { lodState, clusters, escapedNodes, config } = frame;
  const cssW = opts.pixelWidth / opts.dpr;
  const cssH = opts.pixelHeight / opts.dpr;

  const shouldDrawBubbles = config.showClusterBubbles && lodState.clusterMix > 0.02 && clusters.length > 0;
  const shouldDrawEscape = config.enableVisualEscape && (lodState.clusterMix > 0.06 || lodState.showEscapeLabels);
  if (!shouldDrawBubbles && !shouldDrawEscape) return;

  const viewProj = opts.viewProjection;
  const toScreen = (wx: number, wy: number): [number, number] => {
    if (viewProj?.active) {
      const sp = projectWorldToScreen(viewProj, wx, wy, 0);
      return [sp.x, sp.y];
    }
    return [wx * opts.zoom + opts.tx, wy * opts.zoom + opts.ty];
  };

  // 单击选中 L0 聚簇气泡时激活“星团聚光灯”：高亮选中星团并柔和压暗其余无关星团
  const selectedClusterIds = new Set<string>();
  if (selectedSet.size > 0 && lodState.clusterMix > 0.08) {
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i]!;
      if (c.groupId && selectedSet.has(c.groupId)) {
        selectedClusterIds.add(c.id);
      }
    }
  }
  const hasClusterSpotlight = selectedClusterIds.size > 0;
  const hoveredGroupId =
    opts.includeOverlays && hoverTarget?.kind === 'group-header' && hoverTarget.id ? hoverTarget.id : null;

  ctx.save();
  ctx.setTransform(opts.dpr, 0, 0, opts.dpr, 0, 0);

  const grid = new ScreenSpaceCollisionGrid();

  // 1) 宏观星云密度光晕（底层柔和扩散）
  if (shouldDrawBubbles) {
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i]!;
      const [sx, sy] = toScreen(c.cx, c.cy);
      const auraR = Math.max(44, Math.min(220, c.worldRadius * opts.zoom * 1.15));
      if (sx + auraR < -40 || sx - auraR > cssW + 40 || sy + auraR < -40 || sy - auraR > cssH + 40) continue;

      const isSpotlit = hasClusterSpotlight && selectedClusterIds.has(c.id);
      const isClusterDim = hasClusterSpotlight && !isSpotlit;
      const isHovered = Boolean(hoveredGroupId && c.groupId === hoveredGroupId);
      const auraColor = isSpotlit ? accentCss : c.alertCount > 0 ? '#EF4444' : c.accentColor;
      const grad = ctx.createRadialGradient(sx, sy, auraR * 0.12, sx, sy, auraR);
      const basePeak = isLightTheme ? 0.16 : 0.22;
      const peakAlpha =
        basePeak * lodState.clusterMix * (isSpotlit || isHovered ? 1.38 : isClusterDim ? 0.3 : 1);
      grad.addColorStop(0, hexOrCssWithAlpha(auraColor, peakAlpha));
      grad.addColorStop(0.55, hexOrCssWithAlpha(auraColor, peakAlpha * 0.36));
      grad.addColorStop(1, hexOrCssWithAlpha(auraColor, 0));

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, auraR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2) L0 磨砂聚簇气泡 + 节点总数 + 告警角标 + 悬停微提示（先占屏幕空间 AABB，防止逃逸标签遮挡）
  if (shouldDrawBubbles) {
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i]!;
      const [sx, sy] = toScreen(c.cx, c.cy);
      const isSpotlit = hasClusterSpotlight && selectedClusterIds.has(c.id);
      const isClusterDim = hasClusterSpotlight && !isSpotlit;
      const isHovered = Boolean(hoveredGroupId && c.groupId === hoveredGroupId);
      const baseR = computeClusterBubbleScreenRadius(c.memberCount);
      const r = isHovered ? baseR + 2.5 : baseR;
      if (sx + r < -40 || sx - r > cssW + 40 || sy + r < -40 || sy - r > cssH + 40) continue;

      ctx.save();
      ctx.globalAlpha = lodState.clusterMix * (isClusterDim && !isHovered ? 0.34 : 1);

      // 选中聚光灯或悬停外光环
      if (isSpotlit || isHovered) {
        ctx.strokeStyle = hexOrCssWithAlpha(isSpotlit ? accentCss : c.accentColor, isSpotlit ? 0.85 : 0.65);
        ctx.lineWidth = isSpotlit ? 2.6 : 1.8;
        if (isHovered && !isSpotlit) ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.arc(sx, sy, r + 5.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 气泡底板
      ctx.fillStyle = isLightTheme
        ? isHovered ? 'rgba(255, 255, 255, 0.96)' : 'rgba(255, 255, 255, 0.88)'
        : isHovered ? 'rgba(30, 41, 59, 0.94)' : 'rgba(15, 23, 42, 0.84)';
      ctx.strokeStyle = isSpotlit
        ? accentCss
        : c.alertCount > 0
          ? '#EF4444'
          : c.warnCount > 0
            ? '#F59E0B'
            : c.accentColor;
      ctx.lineWidth = isSpotlit || isHovered ? 2.4 : c.alertCount > 0 ? 2.2 : 1.6;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 内环柔光
      ctx.strokeStyle = hexOrCssWithAlpha(c.accentColor, isLightTheme ? 0.25 : 0.35);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(8, r - 4), 0, Math.PI * 2);
      ctx.stroke();

      // 成员总数
      ctx.fillStyle = isLightTheme ? '#0F172A' : '#F8FAFC';
      ctx.font = `700 ${r >= 34 ? 15 : 13}px ui-monospace, SFMono-Regular, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(c.memberCount), sx, sy - 4);

      // 簇名称
      ctx.fillStyle = isLightTheme ? '#475569' : '#CBD5E1';
      ctx.font = '600 10px "PingFang SC", system-ui, sans-serif';
      const shortTitle = truncateText(ctx, c.label, r * 1.72, 'ellipsis');
      ctx.fillText(shortTitle, sx, sy + 11);

      // 告警/警告聚合角标
      if (c.alertCount > 0 || c.warnCount > 0) {
        const badgeText = c.alertCount > 0 ? `! ${c.alertCount}` : `▲ ${c.warnCount}`;
        const badgeFill = c.alertCount > 0 ? '#EF4444' : '#D97706';
        ctx.font = '700 9.5px ui-monospace, system-ui, sans-serif';
        const bw = Math.max(24, ctx.measureText(badgeText).width + 10);
        const bh = 16;
        const bx = sx + r * 0.56 - bw * 0.35;
        const by = sy - r * 0.85 - bh * 0.4;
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
      }

      // 悬停于可下钻气泡时，在气泡下方绘制精致的“双击下钻”微提示胶囊
      if (isHovered && c.groupId && lodState.clusterMix > 0.25) {
        const hint = '双击下钻';
        ctx.font = '600 10px "PingFang SC", system-ui, sans-serif';
        const hw = Math.ceil(ctx.measureText(hint).width) + 14;
        const hh = 18;
        const hx = sx - hw * 0.5;
        const hy = sy + r + 9;
        ctx.fillStyle = isLightTheme ? 'rgba(15, 23, 42, 0.88)' : 'rgba(56, 189, 248, 0.22)';
        ctx.strokeStyle = isLightTheme ? 'rgba(15, 23, 42, 0.16)' : hexOrCssWithAlpha(accentCss, 0.78);
        ctx.lineWidth = 1;
        drawRoundRectPath(ctx, { x: hx, y: hy, width: hw, height: hh }, 9);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isLightTheme ? '#F8FAFC' : '#E0F2FE';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(hint, sx, hy + hh * 0.53);
        grid.reserve(hx - 4, hy - 2, hw + 8, hh + 6);
      }

      ctx.restore();

      // 预占聚簇气泡及周边留白，防止逃逸标签压在数字上
      grid.reserve(sx - r - 6, sy - r - 6, (r + 6) * 2, (r + 6) * 2);
    }
  }

  // 3) 视觉逃逸信标（L0 阶段）+ 屏幕空间防重叠逃逸标签（L0 & L1）
  if (shouldDrawEscape && escapedNodes.length > 0) {
    let placedLabels = 0;
    const pulse = 0.5 + 0.5 * Math.sin(flowPhase * 4.2);

    for (let i = 0; i < escapedNodes.length; i++) {
      const node = escapedNodes[i]!;
      const [sx, sy] = toScreen(node.cx, node.cy);
      if (sx < -40 || sx > cssW + 40 || sy < -40 || sy > cssH + 40) continue;

      const isSel = selectedSet.has(node.id);
      const isClusterDim =
        hasClusterSpotlight && !isSel && (!node.clusterId || !selectedClusterIds.has(node.clusterId));
      const isDim = (!isSel && dimSet.has(node.id)) || isClusterDim;
      const beaconColor =
        node.level === 'critical' ? '#EF4444' : node.level === 'warn' ? '#F59E0B' : '#38BDF8';

      // L0 阶段绘制穿透聚合的逃逸信标（高告警与核心枢纽在缩小视图中依旧一眼可见）
      if (lodState.clusterMix > 0.12 && (node.level === 'critical' || node.level === 'warn' || node.level === 'hub')) {
        ctx.save();
        ctx.globalAlpha = (isDim ? 0.22 : 1) * Math.min(1, lodState.clusterMix * 1.15);
        const coreR = node.level === 'critical' ? 5.2 : node.level === 'warn' ? 4.4 : 3.8;
        const ringR = coreR + (node.level === 'critical' ? 4.5 + pulse * 3.5 : 3.2);
        ctx.strokeStyle = hexOrCssWithAlpha(beaconColor, node.level === 'critical' ? 0.72 : 0.48);
        ctx.lineWidth = node.level === 'critical' ? 1.8 : 1.2;
        ctx.beginPath();
        ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = beaconColor;
        ctx.beginPath();
        ctx.arc(sx, sy, coreR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isLightTheme ? '#FFFFFF' : '#0B101B';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }

      // L0 / L1 屏幕空间防重叠胶囊标签
      if (!lodState.showEscapeLabels || placedLabels >= config.maxEscapeLabels || isDim) continue;
      if (lodState.clusterMix > 0.65 && node.level === 'hub' && placedLabels >= Math.ceil(config.maxEscapeLabels * 0.45)) {
        continue;
      }

      ctx.font = '600 10.5px "PingFang SC", system-ui, sans-serif';
      const prefix = node.level === 'critical' ? '● ' : node.level === 'warn' ? '▲ ' : '◆ ';
      const text = truncateText(ctx, `${prefix}${node.label}`, 132, 'ellipsis');
      const pw = Math.ceil(ctx.measureText(text).width) + 14;
      const ph = 20;

      const candidates: Array<[number, number]> = [
        [sx - pw * 0.5, sy - ph - 11],
        [sx + 11, sy - ph * 0.5],
        [sx - pw * 0.5, sy + 11],
        [sx - pw - 11, sy - ph * 0.5],
      ];

      let chosen: [number, number] | null = null;
      for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
        const [cxBox, cyBox] = candidates[cIdx]!;
        if (cxBox < 6 || cyBox < 6 || cxBox + pw > cssW - 6 || cyBox + ph > cssH - 6) continue;
        if (grid.tryPlace(cxBox, cyBox, pw, ph, 5)) {
          chosen = [cxBox, cyBox];
          break;
        }
      }
      if (!chosen) continue;

      placedLabels += 1;
      const [bx, by] = chosen;
      ctx.save();
      ctx.fillStyle = isLightTheme ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.9)';
      ctx.strokeStyle = hexOrCssWithAlpha(beaconColor, 0.85);
      ctx.lineWidth = 1.1;
      drawRoundRectPath(ctx, { x: bx, y: by, width: pw, height: ph }, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isLightTheme ? '#0F172A' : '#F1F5F9';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + 7, by + ph * 0.53);
      ctx.restore();
    }
  }

  ctx.restore();
}
