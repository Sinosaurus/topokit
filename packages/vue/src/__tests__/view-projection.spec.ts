import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VIEW_3D_CONFIG,
  computeProjectedFitCamera,
  computeProjectedWorldBounds,
  computeZoomCameraTarget,
  normalizeView3DConfig,
  projectWorldToScreen,
  resolveViewProjection,
  screenDeltaToCameraDelta,
  unprojectScreenToWorld,
} from '@nova-cbb/topo-canvas';

describe('view-projection (2D / 2.5D 投影与逆映射)', () => {
  it('2D 模式下严格退化为恒等仿射变换', () => {
    const cam = { tx: 120, ty: -45, zoom: 1.25 };
    const proj = resolveViewProjection(cam, 1200, 800, { pitchDeg: 0, yawDeg: 0 });
    expect(proj.active).toBe(false);
    expect(proj.mode).toBe('2d');
    expect(proj.a).toBe(1.25);
    expect(proj.b).toBe(0);
    expect(proj.c).toBe(0);
    expect(proj.d).toBe(1.25);
    expect(proj.e).toBe(120);
    expect(proj.f).toBe(-45);

    const sp = projectWorldToScreen(proj, 200, 150, 30);
    expect(sp.x).toBeCloseTo(200 * 1.25 + 120, 6);
    expect(sp.y).toBeCloseTo(150 * 1.25 - 45, 6);

    const wp = unprojectScreenToWorld(proj, sp.x, sp.y);
    expect(wp.x).toBeCloseTo(200, 6);
    expect(wp.y).toBeCloseTo(150, 6);
  });

  it('2.5D 模式下世界坐标与屏幕坐标往返投影精确闭合', () => {
    const cam = { tx: 85, ty: 140, zoom: 0.85 };
    const proj = resolveViewProjection(cam, 1280, 720, {
      pitchDeg: 46,
      yawDeg: -22,
      nodeElevation: 14,
      groupExtrusion: 12,
      arcLift: 52,
      billboardNodes: true,
    });
    expect(proj.active).toBe(true);
    expect(proj.mode).toBe('2.5d');

    const samples: Array<[number, number]> = [
      [0, 0],
      [320, -180],
      [-450, 520],
      [1120, 640],
    ];
    for (const [wx, wy] of samples) {
      const sp = projectWorldToScreen(proj, wx, wy, 0);
      const back = unprojectScreenToWorld(proj, sp.x, sp.y);
      expect(back.x).toBeCloseTo(wx, 5);
      expect(back.y).toBeCloseTo(wy, 5);

      const elevated = projectWorldToScreen(proj, wx, wy, 20);
      expect(elevated.x).toBeCloseTo(sp.x, 5);
      expect(elevated.y).toBeLessThan(sp.y);
    }
  });

  it('2.5D 平移增量映射保证鼠标下世界锚点 1:1 跟手不漂移', () => {
    const cam = { tx: 60, ty: 90, zoom: 1.1 };
    const projBefore = resolveViewProjection(cam, 1000, 700, { pitchDeg: 48, yawDeg: -25 });
    const startScreen = { x: 420, y: 310 };
    const anchorWorld = unprojectScreenToWorld(projBefore, startScreen.x, startScreen.y);

    const dragDx = 135;
    const dragDy = -82;
    const camDelta = screenDeltaToCameraDelta(projBefore, dragDx, dragDy);
    const nextCam = { tx: cam.tx + camDelta.x, ty: cam.ty + camDelta.y, zoom: cam.zoom };
    const projAfter = resolveViewProjection(nextCam, 1000, 700, { pitchDeg: 48, yawDeg: -25 });

    const movedScreen = projectWorldToScreen(projAfter, anchorWorld.x, anchorWorld.y, 0);
    expect(movedScreen.x).toBeCloseTo(startScreen.x + dragDx, 5);
    expect(movedScreen.y).toBeCloseTo(startScreen.y + dragDy, 5);
  });

  it('2.5D 以指针为锚点缩放时锚点屏幕位置保持不变', () => {
    const cam = { tx: -30, ty: 55, zoom: 0.9 };
    const projBefore = resolveViewProjection(cam, 1200, 800, { pitchDeg: 44, yawDeg: 18 });
    const cursor = { x: 760, y: 290 };
    const worldUnderCursor = unprojectScreenToWorld(projBefore, cursor.x, cursor.y);

    const nextZoom = 1.65;
    const target = computeZoomCameraTarget(projBefore, cursor.x, cursor.y, nextZoom);
    const projAfter = resolveViewProjection(
      { tx: target.tx, ty: target.ty, zoom: nextZoom },
      1200,
      800,
      { pitchDeg: 44, yawDeg: 18 }
    );

    const screenAfter = projectWorldToScreen(projAfter, worldUnderCursor.x, worldUnderCursor.y, 0);
    expect(screenAfter.x).toBeCloseTo(cursor.x, 5);
    expect(screenAfter.y).toBeCloseTo(cursor.y, 5);
  });

  it('配置规整与 2.5D 裁剪包围盒边界安全钳制', () => {
    const cfg = normalizeView3DConfig({
      mode: '2.5d',
      pitch: 120,
      yaw: -999,
      nodeElevation: -10,
      arcLift: 999,
      billboardNodes: false,
    });
    expect(cfg.mode).toBe('2.5d');
    expect(cfg.pitch).toBe(68);
    expect(cfg.yaw).toBe(-60);
    expect(cfg.nodeElevation).toBe(0);
    expect(cfg.arcLift).toBe(160);
    expect(cfg.billboardNodes).toBe(false);
    expect(normalizeView3DConfig('2.5d').pitch).toBe(DEFAULT_VIEW_3D_CONFIG.pitch);

    const proj = resolveViewProjection({ tx: 0, ty: 0, zoom: 1 }, 800, 600, { pitchDeg: 46, yawDeg: -22 });
    const bounds = computeProjectedWorldBounds(proj, 800, 600, 50);
    expect(bounds.maxX).toBeGreaterThan(bounds.minX);
    expect(bounds.maxY).toBeGreaterThan(bounds.minY);
  });

  it('2.5D computeProjectedFitCamera 将旋转倾斜后的包围盒精准居中并完整容纳于视口内', () => {
    const worldBox = { x: 100, y: 200, width: 900, height: 500 };
    const cssW = 1000;
    const cssH = 700;
    const pad = 48;
    const angles = { pitchDeg: 46, yawDeg: -24, nodeElevation: 16 };
    const fitCam = computeProjectedFitCamera(worldBox, cssW, cssH, pad, angles, { min: 0.08, max: 2.0 });
    const proj = resolveViewProjection(fitCam, cssW, cssH, angles);

    const corners: Array<[number, number, number]> = [];
    for (const wx of [worldBox.x, worldBox.x + worldBox.width]) {
      for (const wy of [worldBox.y, worldBox.y + worldBox.height]) {
        for (const wz of [0, angles.nodeElevation]) {
          corners.push([wx, wy, wz]);
        }
      }
    }
    let minSx = Infinity;
    let maxSx = -Infinity;
    let minSy = Infinity;
    let maxSy = -Infinity;
    for (const [wx, wy, wz] of corners) {
      const sp = projectWorldToScreen(proj, wx, wy, wz);
      minSx = Math.min(minSx, sp.x);
      maxSx = Math.max(maxSx, sp.x);
      minSy = Math.min(minSy, sp.y);
      maxSy = Math.max(maxSy, sp.y);
    }

    expect((minSx + maxSx) * 0.5).toBeCloseTo(cssW * 0.5, 4);
    expect((minSy + maxSy) * 0.5).toBeCloseTo(cssH * 0.5, 4);
    expect(minSx).toBeGreaterThanOrEqual(pad - 0.5);
    expect(maxSx).toBeLessThanOrEqual(cssW - pad + 0.5);
    expect(minSy).toBeGreaterThanOrEqual(pad - 0.5);
    expect(maxSy).toBeLessThanOrEqual(cssH - pad + 0.5);
  });
});
