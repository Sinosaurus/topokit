import { describe, expect, it } from 'vitest';
import { hitTest } from '@nova-cbb/topo-scene';
import type { PickableSceneSnapshot } from '@nova-cbb/topo-scene';

describe('Hit-Testing Priority & Precision (INV-HIT-01~03 / T-HIT-01,02,03,05)', () => {
  it('T-HIT-01: returns higher zIndex node when two nodes overlap', () => {
    const scene: PickableSceneSnapshot = {
      handles: [],
      nodes: [
        { id: 'n-1', bounds: { x: 0, y: 0, width: 100, height: 60 }, shape: 'rect', zIndex: 10, pickable: true },
        { id: 'n-2', bounds: { x: 40, y: 0, width: 100, height: 60 }, shape: 'rect', zIndex: 20, pickable: true },
      ],
      edges: [],
    };
    const hit = hitTest({ x: 60, y: 30 }, 1.0, scene);
    expect(hit.kind).toBe('node');
    expect(hit.id).toBe('n-2');
  });

  it('T-HIT-02: respects 4 CSS px edge tolerance and 6 CSS px bend handle radius at zoom = 0.25', () => {
    const scene: PickableSceneSnapshot = {
      handles: [{ kind: 'edge-bend', id: 'e-1', index: 0, pos: { x: 200, y: 300 } }],
      nodes: [],
      edges: [
        {
          id: 'e-1',
          curveKind: 0,
          points: new Float32Array([0, 0, 400, 0]),
          width: 1,
          zIndex: 5,
          pickable: true,
        },
      ],
    };

    // 12 wu away at zoom 0.25 = 3 CSS px < 4 CSS px tolerance
    const edgeHit = hitTest({ x: 200, y: 12 }, 0.25, scene);
    expect(edgeHit.kind).toBe('edge');
    expect(edgeHit.id).toBe('e-1');

    // 20 wu away from bend at zoom 0.25 = 5 CSS px < 6 CSS px tolerance
    const bendHit = hitTest({ x: 220, y: 300 }, 0.25, scene);
    expect(bendHit.kind).toBe('edge-bend');
    expect(bendHit.index).toBe(0);
  });

  it('T-HIT-03: collapsed group intercepts clicks over hidden child coordinates', () => {
    const scene: PickableSceneSnapshot = {
      handles: [],
      nodes: [
        {
          id: 'g-1',
          bounds: { x: 0, y: 0, width: 120, height: 80 },
          shape: 'round-rect',
          zIndex: 10,
          pickable: true,
          isCollapsedGroup: true,
        },
        { id: 'n-hidden', bounds: { x: 10, y: 10, width: 60, height: 40 }, shape: 'rect', zIndex: 50, pickable: false },
      ],
      edges: [],
    };
    const hit = hitTest({ x: 30, y: 30 }, 1.0, scene);
    expect(hit.kind).toBe('group');
    expect(hit.id).toBe('g-1');
  });

  it('T-HIT-05: edge-label takes precedence over another crossing edge (INV-HIT-01)', () => {
    const scene: PickableSceneSnapshot = {
      handles: [],
      nodes: [],
      edges: [
        {
          id: 'e-1',
          curveKind: 0,
          points: new Float32Array([0, 100, 300, 100]),
          width: 2,
          zIndex: 5,
          pickable: true,
          labelBounds: { x: 120, y: 88, width: 60, height: 24 },
        },
        {
          id: 'e-2',
          curveKind: 0,
          points: new Float32Array([150, 0, 150, 200]),
          width: 2,
          zIndex: 10,
          pickable: true,
        },
      ],
    };

    const hit = hitTest({ x: 150, y: 100 }, 1.0, scene);
    expect(hit.kind).toBe('edge-label');
    expect(hit.id).toBe('e-1');
  });
});

import { HybridSpatialIndex } from '@nova-cbb/topo-scene';

describe('P1-6: T-HIT-04 HybridSpatialIndex 10k Incremental Tombstone & Group/Zone Picking', () => {
  it('T-HIT-04: 10,000-node index moves 50 nodes with tombstones, misses old coords and hits new coords', () => {
    const idx = new HybridSpatialIndex();
    const items = Array.from({ length: 10_000 }, (_, i) => {
      const x = (i % 100) * 200;
      const y = Math.floor(i / 100) * 120;
      return { id: `n-${i}`, minX: x, minY: y, maxX: x + 100, maxY: y + 60, zIndex: i, pickable: true };
    });
    idx.rebuild(items);

    // Move first 50 nodes far away
    for (let i = 0; i < 50; i++) {
      idx.upsert({
        id: `n-${i}`,
        minX: 50_000 + i * 200,
        minY: 50_000,
        maxX: 50_100 + i * 200,
        maxY: 50_060,
        zIndex: i,
        pickable: true,
      });
    }

    expect(idx.needsCompaction()).toBe(false);
    for (let i = 0; i < 50; i++) {
      const oldX = (i % 100) * 200 + 20;
      const oldY = Math.floor(i / 100) * 120 + 20;
      const oldHits = idx.search({ x: oldX, y: oldY, width: 1, height: 1 });
      expect(oldHits.some((h) => h.id === `n-${i}`)).toBe(false);

      const newHits = idx.search({ x: 50_020 + i * 200, y: 50_020, width: 1, height: 1 });
      expect(newHits.some((h) => h.id === `n-${i}`)).toBe(true);
    }
  });

  it('picks sub-primitives inside node, deeper nested group toggle/header, and zone-title in priority order', () => {
    const scene: PickableSceneSnapshot = {
      handles: [],
      nodes: [
        {
          id: 'n-card',
          bounds: { x: 100, y: 100, width: 160, height: 64 },
          shape: 'rect',
          zIndex: 10,
          pickable: true,
          subPrimitives: [{ id: 'badge-alarm', bounds: { x: 240, y: 100, width: 20, height: 20 } }],
        },
      ],
      edges: [],
      groups: [
        {
          id: 'g-outer',
          frame: { x: 0, y: 0, width: 500, height: 500 },
          headerRect: { x: 0, y: 0, width: 500, height: 32 },
          toggleRect: { x: 8, y: 6, width: 20, height: 20 },
          depth: 1,
          pickable: true,
        },
        {
          id: 'g-inner',
          frame: { x: 40, y: 40, width: 300, height: 300 },
          headerRect: { x: 40, y: 40, width: 300, height: 32 },
          toggleRect: { x: 48, y: 46, width: 20, height: 20 },
          depth: 2,
          pickable: true,
        },
      ],
      zones: [
        {
          id: 'z-1',
          frame: { x: -50, y: -50, width: 800, height: 800 },
          titleRect: { x: -50, y: -50, width: 200, height: 28 },
        },
      ],
    };

    expect(hitTest({ x: 248, y: 110 }, 1.0, scene)).toMatchObject({
      kind: 'node',
      id: 'n-card',
      primitiveId: 'badge-alarm',
    });
    expect(hitTest({ x: 52, y: 52 }, 1.0, scene)).toMatchObject({
      kind: 'group-toggle',
      id: 'g-inner',
    });
    expect(hitTest({ x: -20, y: -35 }, 1.0, scene)).toMatchObject({
      kind: 'zone-title',
      id: 'z-1',
    });
  });

  it('picks overhanging corner badge sub-primitives outside node bounds and distinguishes node body clicks', () => {
    const scene: PickableSceneSnapshot = {
      handles: [],
      nodes: [
        {
          id: 'n-xl-badge',
          bounds: { x: 100, y: 100, width: 160, height: 64 },
          shape: 'round-rect',
          zIndex: 10,
          pickable: true,
          subPrimitives: [{ id: 'alarm', bounds: { x: 241, y: 89, width: 30, height: 30 } }],
        },
      ],
      edges: [],
    };

    expect(hitTest({ x: 266, y: 94 }, 1.0, scene)).toMatchObject({
      kind: 'node',
      id: 'n-xl-badge',
      primitiveId: 'alarm',
    });

    const bodyHit = hitTest({ x: 150, y: 130 }, 1.0, scene);
    expect(bodyHit.kind).toBe('node');
    expect(bodyHit.id).toBe('n-xl-badge');
    expect(bodyHit.primitiveId).toBeUndefined();
  });
});
