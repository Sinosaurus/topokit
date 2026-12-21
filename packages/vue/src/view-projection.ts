import type { Rect } from '@nova-cbb/topo-core';
import {
  computeProjectedFitCamera,
  computeProjectedWorldBounds,
  computeZoomCameraTarget,
  DEFAULT_VIEW_3D_CONFIG,
  normalizeView3DConfig,
  projectWorldToScreen,
  resolveViewProjection,
  screenDeltaToCameraDelta,
  unprojectScreenToWorld,
  type View3DConfig,
  type View3DConfigInput,
  type ViewMode,
  type ViewProjectionState,
} from '@nova-cbb/topo-scene';
import { drawRoundRectPath } from './canvas-primitives';

export {
  computeProjectedFitCamera,
  computeProjectedWorldBounds,
  computeZoomCameraTarget,
  DEFAULT_VIEW_3D_CONFIG,
  normalizeView3DConfig,
  projectWorldToScreen,
  resolveViewProjection,
  screenDeltaToCameraDelta,
  unprojectScreenToWorld,
  type View3DConfig,
  type View3DConfigInput,
  type ViewMode,
  type ViewProjectionState,
};

/** 在 Canvas2D 上应用地面投影变换（假设此前已做过 dpr 缩放） */
export function applyGroundPlaneTransform(ctx: CanvasRenderingContext2D, proj: ViewProjectionState): void {
  ctx.transform(proj.a, proj.b, proj.c, proj.d, proj.e, proj.f);
}

/** 绘制 2.5D 空间参考地网，强化倾斜透视空间感 */
export function drawIsometricFloorGrid(
  ctx: CanvasRenderingContext2D,
  proj: ViewProjectionState,
  cssW: number,
  cssH: number,
  isLightTheme: boolean
): void {
  if (!proj.active || proj.sinP < 0.05) return;
  const step = proj.zoom < 0.35 ? 240 : proj.zoom < 0.7 ? 120 : 80;
  const bounds = computeProjectedWorldBounds(proj, cssW, cssH, step * 2);
  const startX = Math.floor(bounds.minX / step) * step;
  const endX = Math.ceil(bounds.maxX / step) * step;
  const startY = Math.floor(bounds.minY / step) * step;
  const endY = Math.ceil(bounds.maxY / step) * step;
  // 限制最大网格线数，防止极端缩小卡顿
  if ((endX - startX) / step > 90 || (endY - startY) / step > 90) return;

  ctx.save();
  ctx.strokeStyle = isLightTheme ? 'rgba(15, 23, 42, 0.06)' : 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 1 / proj.zoom;
  ctx.beginPath();
  for (let x = startX; x <= endX; x += step) {
    ctx.moveTo(x, startY);
    ctx.lineTo(x, endY);
  }
  for (let y = startY; y <= endY; y += step) {
    ctx.moveTo(startX, y);
    ctx.lineTo(endX, y);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * 在地面世界坐标系下绘制 2.5D 立体地台底座（阴影 + 挤出侧壁厚度），
 * 随后由调用方绘制顶面玻璃/框线，形成清晰的 3D 托盘效果。
 */
export function drawExtrudedSlabBase25D(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  radius: number,
  extrusionWorld: number,
  proj: ViewProjectionState,
  strokeCss: string,
  isLightTheme: boolean,
  alphaMul = 1
): void {
  if (!proj.active || extrusionWorld <= 0.5 || proj.sinP < 0.04) return;
  const downX = -proj.upWorldX;
  const downY = -proj.upWorldY;
  const shadowDist = extrusionWorld * 1.45 + 4;

  ctx.save();
  // 1) 柔和环境底影
  ctx.globalAlpha = alphaMul * (isLightTheme ? 0.14 : 0.42);
  ctx.fillStyle = isLightTheme ? '#0F172A' : '#020617';
  drawRoundRectPath(
    ctx,
    {
      x: rect.x + downX * shadowDist,
      y: rect.y + downY * shadowDist,
      width: rect.width,
      height: rect.height,
    },
    radius
  );
  ctx.fill();

  // 2) 分层挤出侧壁厚度（无接缝适配任意圆角与任意偏航角）
  const steps = Math.max(3, Math.min(8, Math.round(extrusionWorld / 2.2)));
  const slabWallFill = isLightTheme ? 'rgba(100, 116, 139, 0.24)' : 'rgba(15, 23, 42, 0.72)';
  for (let i = steps; i >= 1; i--) {
    const h = (extrusionWorld * i) / steps;
    const ox = downX * h;
    const oy = downY * h;
    ctx.globalAlpha = alphaMul * (0.28 + 0.32 * (1 - i / (steps + 1)));
    ctx.fillStyle = slabWallFill;
    drawRoundRectPath(
      ctx,
      { x: rect.x + ox, y: rect.y + oy, width: rect.width, height: rect.height },
      radius
    );
    ctx.fill();
    if (i === steps) {
      ctx.globalAlpha = alphaMul * 0.45;
      ctx.strokeStyle = strokeCss;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** 在地面坐标系下绘制 2.5D 节点的柔和地面投影与浮空底座锚点 */
export function drawNodeGroundShadow25D(
  ctx: CanvasRenderingContext2D,
  bounds: Rect,
  elevationWorld: number,
  proj: ViewProjectionState,
  accentCss: string,
  isLightTheme: boolean,
  alphaMul = 1,
  isHighlighted = false
): void {
  if (!proj.active || proj.sinP < 0.04) return;
  const cx = bounds.x + bounds.width * 0.5;
  const cy = bounds.y + bounds.height * 0.5;
  const rx = bounds.width * 0.46;
  const ry = bounds.height * 0.38;

  ctx.save();
  ctx.globalAlpha = alphaMul * (isLightTheme ? 0.16 : 0.45);
  ctx.fillStyle = isLightTheme ? '#0F172A' : '#020617';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 2, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  if (elevationWorld > 2) {
    ctx.globalAlpha = alphaMul * (isHighlighted ? 0.65 : 0.28);
    ctx.strokeStyle = accentCss;
    ctx.lineWidth = isHighlighted ? 1.8 : 1.1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.min(22, rx * 0.42), Math.min(14, ry * 0.48), 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = alphaMul * (isHighlighted ? 0.5 : 0.2);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + proj.upWorldX * elevationWorld, cy + proj.upWorldY * elevationWorld);
    ctx.stroke();
  }
  ctx.restore();
}
