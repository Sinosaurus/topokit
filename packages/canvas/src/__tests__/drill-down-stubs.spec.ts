import { describe, expect, it } from 'vitest';
import { createTopoEngine, type TopoDocument } from '@kaiyangjs/core';
import { buildPickSnapshotForDoc, computeEffectivePositionsForDoc } from '../scene-builder';
import { MAX_STUBS_PER_SIDE } from '../drill-down-stubs';
import { EXTERNAL_STUB_PREFIX } from '../geometry-helpers';

describe('drill-down external stub aggregation (large-scale anti-clutter)', () => {
  function buildDenseMultiGroupDoc(): TopoDocument {
    const positions: Record<string, [number, number]> = {};
    const doc: TopoDocument = {
      protocolVersion: '1.0',
      id: 'drill-dense',
      meta: { createdAt: '2026-12-25T00:00:00Z', updatedAt: '2026-12-25T00:00:00Z', revision: 1 },
      activeView: 'default',
      theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
      groups: [
        {
          id: 'g-focus',
          parentId: null,
          type: 'group-box',
          label: '焦点业务分组',
          attrs: {},
          expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'session' },
          aggregateEdges: 'merge-by-type',
          emptyPolicy: 'keep',
        },
      ],
      zoneDimensions: [],
      graph: {
        attrsPolicy: 'collab',
        nodes: [],
        edges: [],
      },
      styles: { classes: [], classAssignments: {}, overrides: {}, encodings: [] },
      views: {
        default: {
          viewKey: 'default',
          positions,
          pinned: {},
          layoutSpec: {
            root: { algorithm: 'grid' },
            incremental: {
              neighborhoodHops: 1,
              maxDisplacement: 120,
              stability: 0.85,
              fullRelayoutRatio: 0.3,
              compactOnRemove: false,
            },
          },
          layoutSeed: 42,
          settings: {
            crossZoneGroup: 'fragment',
            zoneDropPolicy: 'clamp',
            autoPinOnDrag: false,
            snapToGrid: false,
            gridSize: 10,
            maxParallelEdges: 8,
          },
        },
      },
    };

    // 6 个组内节点
    for (let i = 0; i < 6; i++) {
      const nid = `in-${i}`;
      doc.graph.nodes.push({ id: nid, type: 'device-card', label: `组内节点 ${i}`, groupId: 'g-focus', attrs: {} });
      positions[nid] = [120 + (i % 3) * 200, 120 + Math.floor(i / 3) * 120];
    }
    doc.graph.edges.push({
      id: 'e-internal-1',
      type: 'physical-link',
      source: 'in-0',
      target: 'in-1',
      directed: true,
      attrs: {},
    });

    // 7 个外部 peer 分组位于下方（测试每侧上限折叠）+ 1 个位于右侧，总计 40 个外部节点与 40 条跨界边
    for (let gIdx = 0; gIdx < 8; gIdx++) {
      const gid = `g-ext-${gIdx}`;
      doc.groups.push({
        id: gid,
        parentId: null,
        type: 'group-box',
        label: `外部分组 ${gIdx + 1}`,
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'session' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      });
      const isRight = gIdx === 7;
      for (let nIdx = 0; nIdx < 5; nIdx++) {
        const extId = `ext-${gIdx}-${nIdx}`;
        doc.graph.nodes.push({ id: extId, type: 'device-card', label: extId, groupId: gid, attrs: {} });
        positions[extId] = isRight ? [1400, 140 + nIdx * 40] : [100 + gIdx * 120, 1200 + nIdx * 30];
        doc.graph.edges.push({
          id: `e-cross-${gIdx}-${nIdx}`,
          type: 'physical-link',
          source: `in-${nIdx % 6}`,
          target: extId,
          directed: true,
          attrs: {},
        });
      }
    }

    return doc;
  }

  it('aggregates external peers by group, caps stubs per side, and collapses cross-boundary spiderweb edges by default', () => {
    const engine = createTopoEngine();
    engine.load(buildDenseMultiGroupDoc());
    const { positions } = computeEffectivePositionsForDoc(engine, engine.getDocument(), false, {
      dragMode: 'none',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
    });

    const snap = buildPickSnapshotForDoc(engine, engine.getDocument(), positions, false, {
      dragMode: 'none',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
      draggingGroupIds: [],
      draggingBend: null,
      draggingOrtho: null,
      draggingEndpoint: null,
      resizingState: null,
      preDragGroupFrames: [],
      selection: [],
      zoom: 1,
      edgeAnchorMode: 'edge',
      drillDownGroupId: 'g-focus',
    });

    const stubs = snap.nodes.filter((n) => n.isExternalStub);
    // 下方 7 个外部分组折叠为 MAX_STUBS_PER_SIDE (4) 个 + 右侧 1 个 = 共 5 张紧凑外部入口卡（不再生成 40 张）
    expect(stubs.length).toBeLessThanOrEqual(MAX_STUBS_PER_SIDE + 1);
    expect(stubs.length).toBe(5);
    expect(stubs.some((s) => s.externalLabel?.includes('其他'))).toBe(true);

    // 40 条原始跨界边收口为 5 条分组边框汇总主干边（+ 1 条组内边 = 共 6 条边），完全消除毛线团
    const crossEdges = snap.edges.filter((e) => e.id.startsWith('agg:ext:'));
    expect(crossEdges.length).toBe(stubs.length);
    expect(snap.edges.length).toBe(1 + stubs.length);
    for (const ce of crossEdges) {
      const ep = snap.edgeEndpoints.get(ce.id);
      expect(ep?.source === 'g-focus' || ep?.target === 'g-focus').toBe(true);
    }
  });

  it('reveals exact cross-boundary edges on demand when an internal node is selected', () => {
    const engine = createTopoEngine();
    engine.load(buildDenseMultiGroupDoc());
    const { positions } = computeEffectivePositionsForDoc(engine, engine.getDocument(), false, {
      dragMode: 'none',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
    });

    const snap = buildPickSnapshotForDoc(engine, engine.getDocument(), positions, false, {
      dragMode: 'none',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
      draggingGroupIds: [],
      draggingBend: null,
      draggingOrtho: null,
      draggingEndpoint: null,
      resizingState: null,
      preDragGroupFrames: [],
      selection: ['in-0'],
      zoom: 1,
      edgeAnchorMode: 'edge',
      drillDownGroupId: 'g-focus',
    });

    const revealedForIn0 = snap.edges.filter((e) => {
      const ep = snap.edgeEndpoints.get(e.id);
      return (
        ep &&
        ((ep.source === 'in-0' && ep.target.startsWith(EXTERNAL_STUB_PREFIX)) ||
          (ep.target === 'in-0' && ep.source.startsWith(EXTERNAL_STUB_PREFIX)))
      );
    });
    expect(revealedForIn0.length).toBeGreaterThan(0);
    // 仍然保持紧凑，不会把全部 40 条边都画出来
    expect(snap.edges.length).toBeLessThan(15);
  });

  it('supports configurable externalMode ("hidden" / "direct") and custom maxStubsPerSide', () => {
    const engine = createTopoEngine();
    engine.load(buildDenseMultiGroupDoc());
    const { positions } = computeEffectivePositionsForDoc(engine, engine.getDocument(), false, {
      dragMode: 'none',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
    });

    const baseState = {
      dragMode: 'none' as const,
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
      draggingGroupIds: [],
      draggingBend: null,
      draggingOrtho: null,
      draggingEndpoint: null,
      resizingState: null,
      preDragGroupFrames: [],
      selection: [],
      zoom: 1,
      edgeAnchorMode: 'edge' as const,
      drillDownGroupId: 'g-focus',
    };

    // 1) hidden 模式：完全隐藏外部存根与跨界边，仅保留组内边
    const hiddenSnap = buildPickSnapshotForDoc(engine, engine.getDocument(), positions, false, {
      ...baseState,
      drillDownOptions: { externalMode: 'hidden' },
    });
    expect(hiddenSnap.nodes.filter((n) => n.isExternalStub).length).toBe(0);
    expect(hiddenSnap.edges.length).toBe(1);

    // 2) direct 模式：强制 1:1 保留所有 40 个外部存根与 40 条原始跨界边
    const directSnap = buildPickSnapshotForDoc(engine, engine.getDocument(), positions, false, {
      ...baseState,
      drillDownOptions: { externalMode: 'direct' },
    });
    expect(directSnap.nodes.filter((n) => n.isExternalStub).length).toBe(40);
    expect(directSnap.edges.length).toBe(41);

    // 3) 自定义每侧上限 maxStubsPerSide: 2（下方折叠为 2 + 右侧 1 = 共 3 个存根）
    const cappedSnap = buildPickSnapshotForDoc(engine, engine.getDocument(), positions, false, {
      ...baseState,
      drillDownOptions: { externalMode: 'aggregate', maxStubsPerSide: 2 },
    });
    expect(cappedSnap.nodes.filter((n) => n.isExternalStub).length).toBe(3);
  });
});
