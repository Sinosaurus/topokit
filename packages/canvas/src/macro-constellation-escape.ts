import type { ElementId } from '@kaiyangjs/core';
import { drawRoundRectPath, truncateText } from './canvas-primitives';
import type { RenderedMacroEscapeHit } from './macro-constellation-hits';
import { compactEscapeLabel, hexOrCssWithAlpha } from './macro-constellation-paint';
import type { MacroConstellationFrame, ScreenSpaceCollisionGrid } from './macro-constellation-model';

const ORBIT_ANGLES = [
  (-145 * Math.PI) / 180,
  (152 * Math.PI) / 180,
  (180 * Math.PI) / 180,
  (-112 * Math.PI) / 180,
  (32 * Math.PI) / 180,
  (-14 * Math.PI) / 180,
  (122 * Math.PI) / 180,
  (-72 * Math.PI) / 180,
];

/**
 * 渲染视觉逃逸信标与防重叠引导线胶囊标签（双通道渲染：先画全部信标点/涟漪，再画全部引导线与标签，彻底杜绝点压字）。
 */
export function renderMacroEscapeBeacons(params: {
  ctx: CanvasRenderingContext2D;
  frame: MacroConstellationFrame;
  cssW: number;
  cssH: number;
  isLightTheme: boolean;
  flowPhase: number;
  pulse: number;
  themeAccent: string;
  shouldDrawBubbles: boolean;
  selectedSet: ReadonlySet<ElementId>;
  dimSet: ReadonlySet<ElementId>;
  hoveredEscapeNodeId: ElementId | null;
  hasClusterSpotlight: boolean;
  activeFocusClusterIds: ReadonlySet<string>;
  neighborClusterIds: ReadonlySet<string>;
  screenPosByCluster: ReadonlyMap<string, { sx: number; sy: number; r: number }>;
  toScreen: (wx: number, wy: number) => [number, number];
  grid: ScreenSpaceCollisionGrid;
}): RenderedMacroEscapeHit[] {
  const {
    ctx,
    frame,
    cssW,
    cssH,
    isLightTheme,
    flowPhase,
    pulse,
    themeAccent,
    shouldDrawBubbles,
    selectedSet,
    dimSet,
    hoveredEscapeNodeId,
    hasClusterSpotlight,
    activeFocusClusterIds,
    neighborClusterIds,
    screenPosByCluster,
    toScreen,
    grid,
  } = params;
  const { lodState, clusterById, escapedNodes, config } = frame;
  const renderedEscapes: RenderedMacroEscapeHit[] = [];

  interface PreparedEscapeItem {
    node: (typeof escapedNodes)[number];
    sx: number;
    sy: number;
    tetherFrom?: [number, number];
    coreR: number;
    beaconColor: string;
    isSel: boolean;
    isNodeHover: boolean;
    isDim: boolean;
    forceShow: boolean;
  }

  // 小簇中逃逸节点若落在所属星团气泡圆盘内部，自动沿外围轨道排布，避免遮挡节点数与吞掉星团点击热区
  const orbitSlotByCluster = new Map<string, number>();
  const prepared: PreparedEscapeItem[] = [];
  for (let i = 0; i < escapedNodes.length; i++) {
    const node = escapedNodes[i]!;
    const isSel = selectedSet.has(node.id);
    const isNodeHover = hoveredEscapeNodeId === node.id;
    // 深 L0 阶段隐退普通蓝色 hub 点阵，仅突出 critical/warn 故障信标与选中/悬停节点，保持星图纯净
    if (lodState.clusterMix > 0.35 && node.level === 'hub' && !isSel && !isNodeHover) {
      continue;
    }
    let [sx, sy] = toScreen(node.cx, node.cy);
    if (sx < -40 || sx > cssW + 40 || sy < -40 || sy > cssH + 40) continue;

    const inActiveCluster = Boolean(node.clusterId && activeFocusClusterIds.has(node.clusterId));
    const inNeighborCluster = Boolean(node.clusterId && neighborClusterIds.has(node.clusterId));
    const isClusterDim = hasClusterSpotlight && !isSel && !isNodeHover && !inActiveCluster && !inNeighborCluster;
    const isDim = (!isSel && !isNodeHover && dimSet.has(node.id)) || isClusterDim;
    const beaconColor = node.level === 'critical' ? '#EF4444' : node.level === 'warn' ? '#F59E0B' : themeAccent;
    const coreR =
      (node.level === 'critical' ? 5.4 : node.level === 'warn' ? 4.5 : 3.8) + (isNodeHover || isSel ? 1.8 : 0);

    let tetherFrom: [number, number] | undefined;
    if (shouldDrawBubbles && lodState.clusterMix > 0.25 && node.clusterId) {
      const parentOrb = screenPosByCluster.get(node.clusterId);
      if (parentOrb) {
        const distToOrb = Math.hypot(sx - parentOrb.sx, sy - parentOrb.sy);
        const minClearDist = parentOrb.r + coreR + 10;
        if (distToOrb < minClearDist) {
          const slot = orbitSlotByCluster.get(node.clusterId) ?? 0;
          orbitSlotByCluster.set(node.clusterId, slot + 1);
          const angle = ORBIT_ANGLES[slot % ORBIT_ANGLES.length]!;
          const ringOffset = Math.floor(slot / ORBIT_ANGLES.length) * 14;
          const orbitR = minClearDist + ringOffset;
          sx = parentOrb.sx + Math.cos(angle) * orbitR;
          sy = parentOrb.sy + Math.sin(angle) * orbitR;
          tetherFrom = [
            parentOrb.sx + Math.cos(angle) * (parentOrb.r + 1),
            parentOrb.sy + Math.sin(angle) * (parentOrb.r + 1),
          ];
        }
      }
    }

    prepared.push({
      node,
      sx,
      sy,
      tetherFrom,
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
      const { node, sx, sy, tetherFrom, coreR, beaconColor, isSel, isNodeHover, isDim } = it;
      ctx.save();
      ctx.globalAlpha = (isDim ? 0.22 : 1) * Math.min(1, lodState.clusterMix * 1.15);

      if (tetherFrom) {
        ctx.strokeStyle = hexOrCssWithAlpha(isSel ? themeAccent : beaconColor, isNodeHover || isSel ? 0.8 : 0.45);
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(tetherFrom[0], tetherFrom[1]);
        ctx.lineTo(sx, sy);
        ctx.stroke();
        ctx.setLineDash([]);
      }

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
        !(
          lodState.clusterMix > 0.65 &&
          node.level === 'hub' &&
          placedLabels >= Math.ceil(config.maxEscapeLabels * 0.45)
        ));

    if (allowLabel) {
      const clusterLabel = node.clusterId ? clusterById.get(node.clusterId)?.label : undefined;
      const displayName =
        !forceShow && lodState.clusterMix > 0.35 ? compactEscapeLabel(node.label, clusterLabel) : node.label;
      ctx.font = forceShow
        ? '700 10.5px "PingFang SC", system-ui, sans-serif'
        : '600 10px "PingFang SC", system-ui, sans-serif';
      const prefix = node.level === 'critical' ? '● ' : node.level === 'warn' ? '▲ ' : '◆ ';
      const text = truncateText(ctx, `${prefix}${displayName}`, forceShow ? 176 : 124, 'ellipsis');
      const pw = Math.ceil(ctx.measureText(text).width) + 14;
      const ph = 19;

      const d1 = 11;
      const d2 = 26;
      const candidates: Array<[number, number]> = [
        [sx - pw - d1, sy - ph * 0.5],
        [sx - pw * 0.5, sy - ph - d1],
        [sx + d1, sy - ph * 0.5],
        [sx - pw * 0.5, sy + d1],
        [sx - pw - d1, sy - ph - d1],
        [sx + d1, sy - ph - d1],
        [sx - pw - d1, sy + d1],
        [sx + d1, sy + d1],
        [sx - pw * 0.5, sy - ph - d2],
        [sx - pw * 0.5, sy + d2],
      ];

      let chosen: [number, number] | null = null;
      // 优先选择不与气泡圆盘及名称胶囊重叠的槽位（即使 forceShow 也先尝试无遮挡槽位）
      for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
        const [cxBox, cyBox] = candidates[cIdx]!;
        if (cxBox < 6 || cyBox < 6 || cxBox + pw > cssW - 6 || cyBox + ph > cssH - 6) continue;
        if (grid.tryPlace(cxBox, cyBox, pw, ph, 3)) {
          chosen = [cxBox, cyBox];
          break;
        }
      }
      if (!chosen && forceShow) {
        for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
          const [cxBox, cyBox] = candidates[cIdx]!;
          if (cxBox < 6 || cyBox < 6 || cxBox + pw > cssW - 6 || cyBox + ph > cssH - 6) continue;
          chosen = [cxBox, cyBox];
          grid.reserve(cxBox, cyBox, pw, ph);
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
          ? forceShow
            ? 'rgba(255, 255, 255, 0.99)'
            : 'rgba(255, 255, 255, 0.95)'
          : forceShow
            ? 'rgba(15, 23, 42, 0.96)'
            : 'rgba(15, 23, 42, 0.9)';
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

  return renderedEscapes;
}
