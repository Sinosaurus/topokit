import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { clipPointToNodeBoundary, type AnchorShape } from '../edge-anchor';
import { rotatePointAround } from '../port-layout';
import { HybridSpatialIndex, type SpatialItem } from '../spatial-index';
import { projectWorldToScreen, resolveViewProjection, unprojectScreenToWorld } from '../view-projection';

describe('Scene Property-Based Invariants (fast-check)', () => {
  it('rotatePointAround(rotatePointAround(p, c, deg), c, -deg) ≈ p', () => {
    const coord = fc.double({ min: -5000, max: 5000, noNaN: true, noDefaultInfinity: true });
    const degArb = fc.double({ min: -720, max: 720, noNaN: true, noDefaultInfinity: true });

    fc.assert(
      fc.property(coord, coord, coord, coord, degArb, (px, py, cx, cy, deg) => {
        const p = { x: px, y: py };
        const c = { x: cx, y: cy };
        const back = rotatePointAround(rotatePointAround(p, c, deg), c, -deg);
        expect(back.x).toBeCloseTo(p.x, 4);
        expect(back.y).toBeCloseTo(p.y, 4);
      }),
      { numRuns: 100 }
    );
  });

  it('clipPointToNodeBoundary returns finite coordinates and symmetric distance along opposite rays (margin=0)', () => {
    const shapeArb = fc.constantFrom<AnchorShape>('rect', 'round-rect', 'circle', 'diamond', 'hexagon');
    const coord = fc.double({ min: -500, max: 500, noNaN: true, noDefaultInfinity: true });
    const dim = fc.double({ min: 10, max: 400, noNaN: true, noDefaultInfinity: true });
    const ray = fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true });
    const rot = fc.double({ min: -360, max: 360, noNaN: true, noDefaultInfinity: true });

    fc.assert(
      fc.property(shapeArb, coord, coord, dim, dim, ray, ray, rot, (shape, cx, cy, width, height, dx, dy, rotation) => {
        fc.pre(Math.hypot(dx, dy) > 1e-2);
        const center = { x: cx, y: cy };
        const size = { width, height };
        const posHit = clipPointToNodeBoundary(center, size, shape, { x: cx + dx, y: cy + dy }, 0, rotation);
        const negHit = clipPointToNodeBoundary(center, size, shape, { x: cx - dx, y: cy - dy }, 0, rotation);

        expect(Number.isFinite(posHit.x)).toBe(true);
        expect(Number.isFinite(posHit.y)).toBe(true);
        expect(Number.isFinite(negHit.x)).toBe(true);
        expect(Number.isFinite(negHit.y)).toBe(true);

        const dPos = Math.hypot(posHit.x - cx, posHit.y - cy);
        const dNeg = Math.hypot(negHit.x - cx, negHit.y - cy);
        expect(dPos).toBeCloseTo(dNeg, 4);
      }),
      { numRuns: 100 }
    );
  });

  it('HybridSpatialIndex.search(rect) always returns a superset of brute-force intersecting items', () => {
    const itemArb = fc
      .record({
        x: fc.integer({ min: -400, max: 400 }),
        y: fc.integer({ min: -400, max: 400 }),
        w: fc.integer({ min: 1, max: 100 }),
        h: fc.integer({ min: 1, max: 100 }),
      })
      .map((r) => ({ minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h }));
    const queryArb = fc.record({
      x: fc.integer({ min: -500, max: 500 }),
      y: fc.integer({ min: -500, max: 500 }),
      width: fc.integer({ min: 0, max: 400 }),
      height: fc.integer({ min: 0, max: 400 }),
    });

    fc.assert(
      fc.property(fc.array(itemArb, { minLength: 0, maxLength: 60 }), queryArb, (boxes, query) => {
        const items: SpatialItem[] = boxes.map((b, i) => ({ id: `s-${i}`, ...b, zIndex: i, pickable: true }));
        const index = new HybridSpatialIndex();
        index.rebuild(items);

        const foundIds = new Set(index.search(query).map((it) => it.id));
        const qMaxX = query.x + query.width;
        const qMaxY = query.y + query.height;

        for (const it of items) {
          const intersects = it.maxX >= query.x && it.minX <= qMaxX && it.maxY >= query.y && it.minY <= qMaxY;
          if (intersects) {
            expect(foundIds.has(it.id)).toBe(true);
          }
        }
      }),
      { numRuns: 60 }
    );
  });

  it('projectWorldToScreen -> unprojectScreenToWorld round-trips in both 2D and 2.5D', () => {
    const worldCoord = fc.double({ min: -5000, max: 5000, noNaN: true, noDefaultInfinity: true });
    const camOffset = fc.double({ min: -2000, max: 2000, noNaN: true, noDefaultInfinity: true });
    const zoomArb = fc.double({ min: 0.1, max: 8, noNaN: true, noDefaultInfinity: true });
    const pitchArb = fc.double({ min: 0, max: 68, noNaN: true, noDefaultInfinity: true });
    const yawArb = fc.double({ min: -60, max: 60, noNaN: true, noDefaultInfinity: true });

    fc.assert(
      fc.property(
        worldCoord,
        worldCoord,
        camOffset,
        camOffset,
        zoomArb,
        pitchArb,
        yawArb,
        (wx, wy, tx, ty, zoom, pitchDeg, yawDeg) => {
          const proj = resolveViewProjection({ tx, ty, zoom }, 1280, 720, { pitchDeg, yawDeg });
          const screen = projectWorldToScreen(proj, wx, wy, 0);
          const world = unprojectScreenToWorld(proj, screen.x, screen.y);
          expect(world.x).toBeCloseTo(wx, 4);
          expect(world.y).toBeCloseTo(wy, 4);
        }
      ),
      { numRuns: 100 }
    );
  });
});
