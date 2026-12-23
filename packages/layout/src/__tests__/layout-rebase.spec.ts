import { describe, expect, it } from 'vitest';
import { createMulberry32, rebaseAndApplyLayout } from '@nova-cbb/topo-layout';
import type { ChangeSet, EngineStateReadonly, LayoutRequest, LayoutResult } from '@nova-cbb/topo-core';
import { VIEW_KEY_NONE } from '@nova-cbb/topo-core';

describe('Layout Determinism & Async Rebase (INV-LAYOUT-03 / T-LAYOUT-02)', () => {
  it('INV-LAYOUT-03: Mulberry32 produces bit-identical sequences for identical seeds', () => {
    const r1 = createMulberry32(42);
    const r2 = createMulberry32(42);
    const seq1 = Array.from({ length: 20 }, () => r1());
    const seq2 = Array.from({ length: 20 }, () => r2());
    expect(seq1).toEqual(seq2);
  });

  it('T-LAYOUT-02: stale async layout preserves nodes moved or pinned by user while waiting', () => {
    const req: LayoutRequest = {
      jobId: 'job-1',
      baseRevision: 10,
      viewKey: VIEW_KEY_NONE,
      mode: 'full',
      spec: {
        root: { algorithm: 'grid' },
        incremental: {
          neighborhoodHops: 1,
          maxDisplacement: 100,
          stability: 0.8,
          fullRelayoutRatio: 0.3,
          compactOnRemove: false,
        },
      },
      seed: 42,
      graph: {
        nodeIds: ['n-1', 'n-2'],
        sizes: new Float32Array([100, 60, 100, 60]),
        positions: new Float64Array([0, 0, 0, 0]),
        pinKind: new Uint8Array([0, 0]),
        pinStrength: new Float32Array([0, 0]),
        edgeSource: new Uint32Array(0),
        edgeTarget: new Uint32Array(0),
        containerOf: new Int32Array([-1, -1]),
        containers: [],
      },
      constraints: [],
      timeoutMs: 3000,
    };

    const res: LayoutResult = {
      jobId: 'job-1',
      baseRevision: 10,
      positions: new Float64Array([500, 500, 800, 800]),
      containerFrames: new Float64Array(0),
      stats: { durationMs: 120, iterations: 1, executor: 'worker' },
    };

    // User dragged n-1 while layout was computing
    const intervening: ChangeSet[] = [
      {
        txId: 'tx-11',
        label: 'user-drag',
        origin: 'local',
        clientId: 'c-1',
        hlc: { wall: 1000, logical: 0, clientId: 'c-1' },
        ops: [
          {
            op: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n-1', value: [999, 999] },
            inverse: { op: 'position.set', view: VIEW_KEY_NONE, id: 'n-1', value: [0, 0] },
          },
        ],
        impact: {
          nodes: { added: [], removed: [], updated: ['n-1'] },
          edges: { added: [], removed: [], updated: [] },
          groups: { added: [], removed: [], updated: [] },
          geometryChanged: true,
          structureChanged: false,
          styleChanged: false,
          viewChanged: false,
        },
      },
    ];

    const state: EngineStateReadonly = {
      revision: 11,
      activeView: VIEW_KEY_NONE,
      getNode: () => undefined,
      getEdge: () => undefined,
      getGroup: () => undefined,
      getView: () => ({
        viewKey: VIEW_KEY_NONE,
        positions: { 'n-1': [999, 999], 'n-2': [0, 0] },
        pinned: {},
        layoutSpec: req.spec,
        layoutSeed: 42,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: true,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 8,
        },
      }),
      edgesOf: () => [],
      childrenOf: () => ({ groups: [], nodes: [] }),
      ancestorsOf: () => [],
      projection: () => ({
        dimensionId: null,
        zones: new Map(),
        nodeZone: new Map(),
        hiddenNodes: new Set(),
        revision: 11,
      }),
    };

    const rebased = rebaseAndApplyLayout(req, res, intervening, state);
    expect(rebased.skippedNodes).toBe(1);
    expect(rebased.appliedNodes).toBe(1);
    expect(rebased.ops).toEqual([{ op: 'position.set', view: VIEW_KEY_NONE, id: 'n-2', value: [800, 800] }]);
  });
});

import { runIncrementalLayout } from '@nova-cbb/topo-layout';

describe('P1-8: T-LAYOUT-01 Incremental Anchored Layout with Non-Overlapping Placement', () => {
  it('T-LAYOUT-01: places 5 new connected nodes near neighbors with 0 overlap, 0 hard-pin move, and 0 far-node move', () => {
    // 20 existing nodes on a clean grid + 5 new nodes with NaN coords connected to node 0 and node 1
    const existingCount = 20;
    const addedCount = 5;
    const total = existingCount + addedCount;

    const nodeIds = Array.from({ length: total }, (_, i) => `n-${i}`);
    const sizes = new Float32Array(total * 2);
    const positions = new Float64Array(total * 2);
    const pinKind = new Uint8Array(total);
    const pinStrength = new Float32Array(total);
    const dirty = new Uint8Array(total);

    for (let i = 0; i < total; i++) {
      sizes[i * 2] = 100;
      sizes[i * 2 + 1] = 60;
      if (i < existingCount) {
        positions[i * 2] = (i % 5) * 240;
        positions[i * 2 + 1] = Math.floor(i / 5) * 180;
        if (i < 4) pinKind[i] = 2; // 4 hard-pinned nodes (including n-0 and n-1!)
      } else {
        positions[i * 2] = Number.NaN;
        positions[i * 2 + 1] = Number.NaN;
        dirty[i] = 1;
      }
    }
    // Mark 1-hop neighbor n-5 dirty as well (not hard pinned)
    dirty[5] = 1;

    const edgeSource = new Uint32Array([0, 0, 1, 1, 5]);
    const edgeTarget = new Uint32Array([20, 21, 22, 23, 24]);

    const req: LayoutRequest = {
      jobId: 'inc-1',
      baseRevision: 1,
      viewKey: VIEW_KEY_NONE,
      mode: 'incremental',
      spec: {
        root: { algorithm: 'force' },
        incremental: {
          neighborhoodHops: 1,
          maxDisplacement: 80,
          stability: 0.8,
          fullRelayoutRatio: 0.3,
          compactOnRemove: false,
        },
      },
      seed: 2026,
      graph: {
        nodeIds,
        sizes,
        positions,
        pinKind,
        pinStrength,
        edgeSource,
        edgeTarget,
        containerOf: new Int32Array(total).fill(-1),
        containers: [],
        dirty,
      },
      constraints: [],
      timeoutMs: 2000,
    };

    const res = runIncrementalLayout(req);

    // 1. Hard-pinned nodes moved 0
    for (let i = 0; i < 4; i++) {
      expect(res.positions[i * 2]).toBe(positions[i * 2]);
      expect(res.positions[i * 2 + 1]).toBe(positions[i * 2 + 1]);
    }
    // 2. Non-dirty existing nodes moved 0
    for (let i = 6; i < existingCount; i++) {
      expect(res.positions[i * 2]).toBe(positions[i * 2]);
      expect(res.positions[i * 2 + 1]).toBe(positions[i * 2 + 1]);
    }
    // 3. Dirty neighbor n-5 moved <= maxDisplacement (80)
    const disp5 = Math.hypot(
      res.positions[5 * 2]! - positions[5 * 2]!,
      res.positions[5 * 2 + 1]! - positions[5 * 2 + 1]!
    );
    expect(disp5).toBeLessThanOrEqual(80 + 1e-4);

    // 4. All 5 new nodes have finite coordinates and zero bounding-box overlap with ANY node!
    for (let i = existingCount; i < total; i++) {
      const xi = res.positions[i * 2]!;
      const yi = res.positions[i * 2 + 1]!;
      expect(Number.isFinite(xi)).toBe(true);
      expect(Number.isFinite(yi)).toBe(true);

      for (let j = 0; j < total; j++) {
        if (i === j) continue;
        const xj = res.positions[j * 2]!;
        const yj = res.positions[j * 2 + 1]!;
        const noOverlapX = Math.abs(xi - xj) >= 100 - 1e-3;
        const noOverlapY = Math.abs(yi - yj) >= 60 - 1e-3;
        expect(noOverlapX || noOverlapY).toBe(true);
      }
    }
  });
});
