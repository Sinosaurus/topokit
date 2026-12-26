import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { computeZoneProjection, resolveZoneOverlapsVpsc } from '@kaiyangjs/core';
import type { ZoneDimensionDefinition, ZoneInstance } from '@kaiyangjs/core';
import { createMinimalDocument } from '@kaiyangjs/testing';

function makeZone(id: string, x: number, y: number, w: number, h: number, locked = false): ZoneInstance {
  return {
    id,
    key: id,
    dimensionId: 'dim-1',
    label: id,
    nodeIds: new Set(['n-a']),
    frame: { x, y, width: w, height: h },
    contentBounds: { x: x + 16, y: y + 16, width: w - 32, height: h - 32 },
    locked,
    isOther: false,
  };
}

describe('Zone Projection & VPSC Anti-Overlap (T-ZONE-01~03 / PBT-ZONE)', () => {
  it('T-ZONE-01: resolves multi-value attribute deterministically by zoneOrder priority', () => {
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [{ id: 'n-1', type: 'card', groupId: null, attrs: { tags: ['tier-b', 'tier-a'] } }],
        edges: [],
      },
    });

    const dim: ZoneDimensionDefinition = {
      id: 'tags',
      label: 'Tags',
      resolver: { resolver: 'attr-value', params: { path: 'attrs.tags' } },
      unmatched: 'other-zone',
      multiValue: 'highest-priority',
      zoneOrder: ['tier-a', 'tier-b'],
      arrangement: { kind: 'grid', columns: 'auto' },
      innerLayout: { algorithm: 'grid' },
      padding: 20,
      gap: 40,
      growAnchor: 'top-left',
      emptyPolicy: 'remove',
      compactOnShrink: false,
    };

    const proj = computeZoneProjection(doc, dim);
    expect(proj.nodeZone.get('n-1')).toBe('tier-a');
  });

  it('T-ZONE-02: expanding Z1 pushes adjacent unlocked Z2 maintaining >= gap', () => {
    const z1 = makeZone('z1', 0, 0, 508, 300, false);
    const z2 = makeZone('z2', 340, 0, 300, 300, false);

    resolveZoneOverlapsVpsc([z1, z2], 40);

    const horizontalGap = z2.frame.x - (z1.frame.x + z1.frame.width);
    expect(horizontalGap).toBeGreaterThanOrEqual(40 - 1e-4);
  });

  it('T-ZONE-03: locked zone stays fixed as constant variable while unlocked zone avoids it', () => {
    const z1 = makeZone('z1', 0, 0, 420, 300, false);
    const z2Locked = makeZone('z2', 340, 0, 300, 300, true);

    resolveZoneOverlapsVpsc([z1, z2Locked], 40);

    expect(z2Locked.frame.x).toBe(340);
    expect(z2Locked.frame.y).toBe(0);
    const separatedX = z1.frame.x + z1.frame.width + 40 <= z2Locked.frame.x + 1e-4;
    const separatedY =
      z1.frame.y + z1.frame.height + 40 <= z2Locked.frame.y + 1e-4 ||
      z2Locked.frame.y + z2Locked.frame.height + 40 <= z1.frame.y + 1e-4;
    expect(separatedX || separatedY).toBe(true);
  });

  it('separates coincident unlocked zones without forming constraint cycles (PBT regression)', () => {
    const gap = 24;
    const rects = [
      { x: 0, y: 0, w: 80, h: 80 },
      { x: 160, y: 0, w: 80, h: 95 },
      { x: 119, y: 0, w: 136, h: 137 },
      { x: 160, y: 0, w: 80, h: 80 },
      { x: 160, y: 0, w: 80, h: 80 },
      { x: 19, y: 16, w: 222, h: 108 },
      { x: 136, y: 19, w: 101, h: 102 },
    ];
    const zones = rects.map((r, i) => makeZone(`z-${i}`, r.x, r.y, r.w, r.h, false));
    resolveZoneOverlapsVpsc(zones, gap);

    for (let i = 0; i < zones.length; i++) {
      for (let j = i + 1; j < zones.length; j++) {
        const a = zones[i]!.frame;
        const b = zones[j]!.frame;
        const sepX = a.x + a.width + gap <= b.x + 1e-3 || b.x + b.width + gap <= a.x + 1e-3;
        const sepY = a.y + a.height + gap <= b.y + 1e-3 || b.y + b.height + gap <= a.y + 1e-3;
        expect(sepX || sepY).toBe(true);
      }
    }
  });

  it('PBT-ZONE: all unlocked zone pairs satisfy >= gap after VPSC solve', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            x: fc.integer({ min: 0, max: 600 }),
            y: fc.integer({ min: 0, max: 600 }),
            w: fc.integer({ min: 80, max: 240 }),
            h: fc.integer({ min: 80, max: 240 }),
          }),
          { minLength: 2, maxLength: 10 }
        ),
        (rects) => {
          const gap = 24;
          const zones = rects.map((r, i) => makeZone(`z-${i}`, r.x, r.y, r.w, r.h, false));
          resolveZoneOverlapsVpsc(zones, gap);

          for (let i = 0; i < zones.length; i++) {
            for (let j = i + 1; j < zones.length; j++) {
              const a = zones[i]!.frame;
              const b = zones[j]!.frame;
              const sepX = a.x + a.width + gap <= b.x + 1e-3 || b.x + b.width + gap <= a.x + 1e-3;
              const sepY = a.y + a.height + gap <= b.y + 1e-3 || b.y + b.height + gap <= a.y + 1e-3;
              expect(sepX || sepY).toBe(true);
            }
          }
        }
      ),
      { numRuns: 25 }
    );
  });
});

describe('P0-2 & P1-7: Dual-Locked X-Squeeze Axis Switch & Advanced Zone Projection', () => {
  it('switches from X-axis to Y-axis when unlocked zone is horizontally sandwiched between two locked zones', () => {
    // zLeft [0..100] locked, zRight [300..400] locked -> horizontal space is only 200 (< 260 + 20*2 = 300)
    // zMid at x=90 (w=260, h=120): initial penX with zLeft (30) and zRight (70) are BOTH < penY (140)!
    const zLeft = makeZone('z-left', 0, 0, 100, 120, true);
    const zRight = makeZone('z-right', 300, 0, 100, 120, true);
    const zMid = makeZone('z-mid', 90, 0, 260, 120, false);

    const res = resolveZoneOverlapsVpsc([zLeft, zMid, zRight], 20);

    expect(zLeft.frame.x).toBe(0);
    expect(zRight.frame.x).toBe(300);
    expect(res.lockedOverlaps).toHaveLength(0);
    const separatedVertically = zMid.frame.y >= 120 + 20 - 1e-3 || zMid.frame.y + 120 + 20 <= 0 + 1e-3;
    expect(separatedVertically).toBe(true);
  });

  it('supports expression resolver and maxZones tail folding into __other__', () => {
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          { id: 'n-1', type: 'card', groupId: null, attrs: { tier: 'A' } },
          { id: 'n-2', type: 'card', groupId: null, attrs: { tier: 'A' } },
          { id: 'n-3', type: 'card', groupId: null, attrs: { tier: 'B' } },
          { id: 'n-4', type: 'card', groupId: null, attrs: { tier: 'C' } },
        ],
        edges: [],
      },
    });

    const dimMax: ZoneDimensionDefinition = {
      id: 'tier-capped',
      label: 'Tier Capped',
      resolver: { resolver: 'attr-value', params: { path: 'attrs.tier', maxZones: 2 } },
      unmatched: 'other-zone',
      multiValue: 'first',
      arrangement: { kind: 'row' },
      innerLayout: { algorithm: 'grid' },
      padding: 16,
      gap: 24,
      growAnchor: 'top-left',
      emptyPolicy: 'remove',
      compactOnShrink: false,
    };

    const proj = computeZoneProjection(doc, dimMax);
    // maxZones = 2 -> keeps top 1 ('A' with 2 nodes), folds 'B' and 'C' into '__other__'
    expect(proj.zones.size).toBe(2);
    expect(proj.nodeZone.get('n-1')).toBe('A');
    expect(proj.nodeZone.get('n-3')).toBe('__other__');
    expect(proj.nodeZone.get('n-4')).toBe('__other__');
  });
});
