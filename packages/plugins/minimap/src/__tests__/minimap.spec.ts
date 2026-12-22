import { describe, expect, it } from 'vitest';
import { computeMinimapProjection, minimapPointToCamera } from '../index';

describe('@nova-cbb/topo-plugin-minimap', () => {
  const sampleNodes = [
    { id: 'n1', x: 0, y: 0 },
    { id: 'n2', x: 400, y: 200 },
  ];

  it('projects nodes, zones, and viewport rect into minimap space', () => {
    const proj = computeMinimapProjection({
      minimapWidth: 200,
      minimapHeight: 120,
      canvasWidth: 800,
      canvasHeight: 600,
      camera: { tx: 100, ty: 50, zoom: 1 },
      nodes: sampleNodes,
      zones: [{ key: 'z1', frame: { x: -100, y: -60, width: 600, height: 340 } }],
    });

    expect(proj.nodes).toHaveLength(2);
    expect(proj.zones).toHaveLength(1);
    expect(proj.scale).toBeGreaterThan(0);
    expect(proj.viewportRect.width).toBeGreaterThan(0);
    expect(proj.viewportRect.height).toBeGreaterThan(0);
  });

  it('keeps node coordinates stable across pan/zoom when includeViewportInBounds=false', () => {
    const p1 = computeMinimapProjection({
      minimapWidth: 200,
      minimapHeight: 120,
      canvasWidth: 800,
      canvasHeight: 600,
      camera: { tx: 0, ty: 0, zoom: 1 },
      nodes: sampleNodes,
      includeViewportInBounds: false,
    });
    const p2 = computeMinimapProjection({
      minimapWidth: 200,
      minimapHeight: 120,
      canvasWidth: 800,
      canvasHeight: 600,
      camera: { tx: -600, ty: 400, zoom: 0.4 },
      nodes: sampleNodes,
      includeViewportInBounds: false,
    });

    expect(p2.scale).toBe(p1.scale);
    expect(p2.offsetX).toBe(p1.offsetX);
    expect(p2.offsetY).toBe(p1.offsetY);
    expect(p2.nodes).toEqual(p1.nodes);
    expect(p2.viewportRect).not.toEqual(p1.viewportRect);
  });

  it('handles empty node/zone input safely and maps minimap clicks back to camera', () => {
    const empty = computeMinimapProjection({
      minimapWidth: 180,
      minimapHeight: 100,
      canvasWidth: 800,
      canvasHeight: 600,
      camera: { tx: 0, ty: 0, zoom: 1 },
      nodes: [],
      includeViewportInBounds: false,
    });
    expect(Number.isFinite(empty.scale)).toBe(true);
    expect(empty.scale).toBeGreaterThan(0);

    const proj = computeMinimapProjection({
      minimapWidth: 200,
      minimapHeight: 120,
      canvasWidth: 800,
      canvasHeight: 600,
      camera: { tx: 0, ty: 0, zoom: 2 },
      nodes: sampleNodes,
      includeViewportInBounds: false,
    });
    const centerOnN2 = {
      x: proj.nodes[1]!.rect.x + proj.nodes[1]!.rect.width * 0.5,
      y: proj.nodes[1]!.rect.y + proj.nodes[1]!.rect.height * 0.5,
    };
    const nextCam = minimapPointToCamera(centerOnN2, proj, 800, 600, 2);
    expect(nextCam.tx).toBeCloseTo(800 * 0.5 - 400 * 2, 1);
    expect(nextCam.ty).toBeCloseTo(600 * 0.5 - 200 * 2, 1);
  });
});
