import { describe, expect, it } from 'vitest';
import { computeMinimapProjection, minimapPointToCamera } from '../index';

describe('@kaiyangjs/plugin-minimap edge cases & inverse transform', () => {
  it('falls back to viewport bounds when nodes and zones are empty even with includeViewportInBounds=false', () => {
    const proj = computeMinimapProjection({
      minimapWidth: 220,
      minimapHeight: 120,
      padding: 10,
      canvasWidth: 800,
      canvasHeight: 400,
      camera: { tx: -100, ty: -50, zoom: 1 },
      nodes: [],
      zones: [],
      includeViewportInBounds: false,
    });

    // vpWorld = { x: 100, y: 50, width: 800, height: 400 }
    expect(proj.worldBounds).toEqual({ x: 100, y: 50, width: 800, height: 400 });
    // availW = 200, availH = 100 -> scale = min(200/800, 100/400) = 0.25
    expect(proj.scale).toBeCloseTo(0.25, 6);
    expect(proj.nodes).toEqual([]);
    expect(proj.zones).toEqual([]);
    expect(proj.viewportRect).toEqual({ x: 10, y: 10, width: 200, height: 100 });
  });

  it('uses default 164x64 node size and enforces minimum worldW=200 and worldH=150 for a single node', () => {
    const proj = computeMinimapProjection({
      minimapWidth: 220,
      minimapHeight: 170,
      padding: 10,
      canvasWidth: 800,
      canvasHeight: 600,
      camera: { tx: 0, ty: 0, zoom: 1 },
      nodes: [{ id: 'solo', x: 500, y: 300 }],
      includeViewportInBounds: false,
    });

    // Single node raw span: [418..582] (164w), [268..332] (64h) -> clamped to 200x150
    expect(proj.worldBounds).toEqual({ x: 418, y: 268, width: 200, height: 150 });
    // availW = 200, availH = 150 -> scale = 1
    expect(proj.scale).toBeCloseTo(1, 6);
    expect(proj.nodes[0]!.rect).toEqual({ x: 10, y: 10, width: 164, height: 64 });
  });

  it('expands worldBounds to include zones outside node coordinates', () => {
    const proj = computeMinimapProjection({
      minimapWidth: 220,
      minimapHeight: 120,
      padding: 10,
      canvasWidth: 400,
      canvasHeight: 300,
      camera: { tx: 0, ty: 0, zoom: 1 },
      nodes: [{ id: 'n1', x: 0, y: 0, width: 100, height: 50 }],
      zones: [{ key: 'outer', frame: { x: -400, y: -200, width: 1000, height: 600 } }],
      includeViewportInBounds: false,
    });

    expect(proj.worldBounds).toEqual({ x: -400, y: -200, width: 1000, height: 600 });
    expect(proj.zones).toHaveLength(1);
    expect(proj.zones[0]!.key).toBe('outer');
    expect(proj.zones[0]!.rect.width).toBeCloseTo(1000 * proj.scale, 6);
  });

  it('clamps extreme low/zero zoom to 0.05 and ensures tiny projected rects remain >= 2px', () => {
    const lowZoom = computeMinimapProjection({
      minimapWidth: 200,
      minimapHeight: 120,
      canvasWidth: 1000,
      canvasHeight: 500,
      camera: { tx: 0, ty: 0, zoom: 0 },
      nodes: [{ id: 'tiny', x: 0, y: 0, width: 4, height: 4 }],
      includeViewportInBounds: true,
    });
    // zoom clamped to 0.05 -> vpWorld [0..20000] x [0..10000]; node at (0,0) size 4x4 overhangs [-2, 0] -> 20002 x 10002
    expect(lowZoom.worldBounds.width).toBeCloseTo(20002, 4);
    expect(lowZoom.worldBounds.height).toBeCloseTo(10002, 4);
    expect(lowZoom.nodes[0]!.rect.width).toBe(2);
    expect(lowZoom.nodes[0]!.rect.height).toBe(2);

    const highZoom = computeMinimapProjection({
      minimapWidth: 200,
      minimapHeight: 120,
      canvasWidth: 1000,
      canvasHeight: 500,
      camera: { tx: -500000, ty: -250000, zoom: 1000 },
      nodes: [{ id: 'n1', x: 500, y: 250, width: 164, height: 64 }],
      includeViewportInBounds: false,
    });
    expect(Number.isFinite(highZoom.scale)).toBe(true);
    // vpWorld = 1 x 0.5, scale = 100 / 150 = 0.6667 -> projected 0.67 x 0.33 clamped to 2 x 2
    expect(highZoom.viewportRect.width).toBe(2);
    expect(highZoom.viewportRect.height).toBe(2);
  });

  it('clamps tiny minimap dimensions safely to availW >= 40 and availH >= 30 and handles resize', () => {
    const tiny = computeMinimapProjection({
      minimapWidth: 20,
      minimapHeight: 15,
      padding: 10,
      canvasWidth: 800,
      canvasHeight: 600,
      camera: { tx: 0, ty: 0, zoom: 1 },
      nodes: [
        { id: 'n1', x: 0, y: 0 },
        { id: 'n2', x: 400, y: 200 },
      ],
      includeViewportInBounds: false,
    });
    expect(Number.isFinite(tiny.scale)).toBe(true);
    expect(tiny.scale).toBeGreaterThan(0);

    const small = computeMinimapProjection({
      minimapWidth: 160,
      minimapHeight: 100,
      padding: 10,
      canvasWidth: 800,
      canvasHeight: 600,
      camera: { tx: 0, ty: 0, zoom: 1 },
      nodes: [
        { id: 'n1', x: 0, y: 0 },
        { id: 'n2', x: 800, y: 400 },
      ],
      includeViewportInBounds: false,
    });
    const large = computeMinimapProjection({
      minimapWidth: 320,
      minimapHeight: 200,
      padding: 10,
      canvasWidth: 800,
      canvasHeight: 600,
      camera: { tx: 0, ty: 0, zoom: 1 },
      nodes: [
        { id: 'n1', x: 0, y: 0 },
        { id: 'n2', x: 800, y: 400 },
      ],
      includeViewportInBounds: false,
    });
    expect(large.scale).toBeGreaterThan(small.scale);
  });

  it('inverts minimap click coordinates accurately into camera translation across negative world coords', () => {
    const proj = computeMinimapProjection({
      minimapWidth: 240,
      minimapHeight: 160,
      padding: 12,
      canvasWidth: 1280,
      canvasHeight: 720,
      camera: { tx: 200, ty: -100, zoom: 1.5 },
      nodes: [
        { id: 'neg', x: -300, y: -200 },
        { id: 'pos', x: 500, y: 400 },
      ],
      includeViewportInBounds: false,
    });

    const targetWorld = { x: -120, y: 180 };
    const minimapPt = {
      x: targetWorld.x * proj.scale + proj.offsetX,
      y: targetWorld.y * proj.scale + proj.offsetY,
    };
    const cam = minimapPointToCamera(minimapPt, proj, 1280, 720, 1.5);
    // Center of viewport: 640 - (-120)*1.5 = 820, 360 - 180*1.5 = 90
    expect(cam.tx).toBeCloseTo(820, 6);
    expect(cam.ty).toBeCloseTo(90, 6);
  });
});
