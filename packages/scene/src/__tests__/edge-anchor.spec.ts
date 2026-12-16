import { describe, expect, it } from 'vitest';
import {
  clipPointToNodeBoundary,
  projectWorldToNodeAnchor,
  resolveEdgeAnchorPoint,
  sampleEdgePointAtT,
} from '../edge-anchor';

describe('Edge Anchor Clipping, Projection & Sampling', () => {
  const center = { x: 100, y: 100 };
  const size = { width: 80, height: 40 };

  it('clipPointToNodeBoundary clips rays for rect, circle, and diamond shapes', () => {
    const rectHit = clipPointToNodeBoundary(center, size, 'rect', { x: 300, y: 100 }, 0);
    expect(rectHit.x).toBeCloseTo(140, 4);
    expect(rectHit.y).toBeCloseTo(100, 4);

    const circleHit = clipPointToNodeBoundary(center, { width: 100, height: 100 }, 'circle', { x: 200, y: 200 }, 0);
    expect(Math.hypot(circleHit.x - 100, circleHit.y - 100)).toBeCloseTo(50, 3);

    const diamondHit = clipPointToNodeBoundary(center, { width: 100, height: 100 }, 'diamond', { x: 200, y: 100 }, 0);
    expect(diamondHit.x).toBeCloseTo(150, 4);
    expect(diamondHit.y).toBeCloseTo(100, 4);

    // Coincident point returns center
    expect(clipPointToNodeBoundary(center, size, 'rect', { x: 100, y: 100 }, 0)).toEqual(center);
  });

  it('resolveEdgeAnchorPoint handles customAnchor, center mode, and edge mode', () => {
    expect(resolveEdgeAnchorPoint(center, undefined, 'rect', undefined, { x: 200, y: 100 })).toEqual(center);
    expect(resolveEdgeAnchorPoint(center, size, 'rect', undefined, { x: 200, y: 100 }, 'center')).toEqual(center);

    const customCenter = resolveEdgeAnchorPoint(center, size, 'rect', { x: 0.5, y: 0 }, { x: 200, y: 100 }, 'center');
    expect(customCenter).toEqual({ x: 140, y: 100 });

    const customEdge = resolveEdgeAnchorPoint(center, size, 'rect', { x: 0.5, y: 0 }, { x: 200, y: 100 }, 'edge', 2);
    expect(customEdge).toEqual({ x: 142, y: 100 });
  });

  it('projectWorldToNodeAnchor projects clamped boundary and unclamped interior anchors', () => {
    const clamped = projectWorldToNodeAnchor(center, size, 'rect', { x: 300, y: 100 }, true);
    expect(clamped).toEqual({ x: 0.5, y: 0 });

    const interior = projectWorldToNodeAnchor(center, size, 'rect', { x: 120, y: 110 }, false);
    expect(interior).toEqual({ x: 0.25, y: 0.25 });
  });

  it('sampleEdgePointAtT samples both polyline and quadratic Bezier paths', () => {
    const poly = new Float32Array([0, 0, 100, 0, 100, 100]);
    expect(sampleEdgePointAtT(0, poly, 0)).toEqual({ x: 0, y: 0 });
    expect(sampleEdgePointAtT(0, poly, 0.5)).toEqual({ x: 100, y: 0 });
    expect(sampleEdgePointAtT(0, poly, 1)).toEqual({ x: 100, y: 100 });

    const quad = new Float32Array([0, 0, 50, 100, 100, 0]);
    const mid = sampleEdgePointAtT(1, quad, 0.5);
    expect(mid?.x).toBeCloseTo(50, 4);
    expect(mid?.y).toBeCloseTo(50, 4);

    expect(sampleEdgePointAtT(0, new Float32Array([0, 0]), 0.5)).toBeNull();
  });
});
