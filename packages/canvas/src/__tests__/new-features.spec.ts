import { describe, expect, it } from 'vitest';
import { createTopoEngine, type TopoDocument } from '@kaiyangjs/core';
import { buildPickSnapshotForDoc, collectEdgeLabels, resolveEdgeAnimation } from '../index';

function makeMultiEdgeDoc(): TopoDocument {
  return {
    protocolVersion: '1.0',
    id: 'canvas-new-features',
    meta: { createdAt: '2026-12-24T00:00:00Z', updatedAt: '2026-12-24T00:00:00Z', revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'a', type: 'device', label: 'A', groupId: null, attrs: {} },
        { id: 'b', type: 'device', label: 'B', groupId: null, attrs: {} },
      ],
      edges: [
        {
          id: 'e1',
          type: 'link',
          source: 'a',
          target: 'b',
          directed: true,
          label: '主干链路',
          attrs: { sourceLabel: 'eth0', targetLabel: 'eth1', secondaryLabel: '10Gbps' },
        },
        {
          id: 'e2',
          type: 'link',
          source: 'a',
          target: 'b',
          directed: true,
          label: '备份链路',
          attrs: {},
        },
      ],
    },
    groups: [],
    zoneDimensions: [],
    activeView: 'default',
    views: {
      default: {
        viewKey: 'default',
        positions: { a: [100, 200], b: [500, 200] },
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
    styles: { classes: [], classAssignments: {}, overrides: {}, encodings: [] },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

describe('canvas new features (parallelGap, dual edge labels, arrow-flow & reflow)', () => {
  it('routes parallel edges using configurable parallelGap', () => {
    const eng = createTopoEngine();
    eng.load(makeMultiEdgeDoc());
    const doc = eng.getDocument();
    const positions = { a: [100, 200] as [number, number], b: [500, 200] as [number, number] };

    const snapSmall = buildPickSnapshotForDoc(eng, doc, positions, false, {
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
      parallelGap: 12,
    });
    const snapLarge = buildPickSnapshotForDoc(eng, doc, positions, false, {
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
      parallelGap: 60,
    });

    const e1Small = snapSmall.routedMap.get('e1')!;
    const e1Large = snapLarge.routedMap.get('e1')!;
    const midSmall = Math.abs(e1Small.apexPoint.y - 200);
    const midLarge = Math.abs(e1Large.apexPoint.y - 200);
    expect(midLarge).toBeGreaterThan(midSmall * 2);
  });

  it('resolves dual/multi labels on the same edge (sourceLabel, targetLabel, secondaryLabel)', () => {
    const labels = collectEdgeLabels(
      {
        sourceLabel: 'eth0',
        targetLabel: 'eth1',
        secondaryLabel: '10Gbps',
      },
      '主干链路'
    );
    expect(labels.map((l) => l.text)).toEqual(['eth0', '主干链路', '10Gbps', 'eth1']);
    expect(labels[0]!.position).toBeLessThan(0.3);
    expect(labels[3]!.position).toBeGreaterThan(0.7);
    expect(labels[2]!.offset).toBeGreaterThan(0);
  });

  it('resolves arrow-flow and ping-pong/round-trip reflow animation configs', () => {
    const cfg = resolveEdgeAnimation({
      edgeId: 'e1',
      propConfig: {
        enabled: true,
        effect: 'arrow-flow',
        direction: 'ping-pong',
        reflow: true,
        speed: 1.5,
      },
      isFlowActive: false,
    });
    expect(cfg).not.toBeNull();
    expect(cfg!.effect).toBe('arrow-flow');
    expect(cfg!.direction).toBe('ping-pong');
    expect(cfg!.reflow).toBe(true);
    expect(cfg!.speed).toBe(1.5);

    // Explicit ping-pong on edge must not be suppressed by flowAnim.reflow: false
    const overrideFalse = resolveEdgeAnimation({
      edgeId: 'e1',
      propConfig: { enabled: true, effect: 'arrow-flow', direction: 'ping-pong' },
      flowAnim: { active: true, steps: [], currentStep: -1, reflow: false },
      isFlowActive: true,
    });
    expect(overrideFalse?.reflow).toBe(true);

    // Explicit bidirectional on edge must not be overridden by flowAnim.reflow: true
    const keepBidi = resolveEdgeAnimation({
      edgeId: 'e1',
      propConfig: { enabled: true, effect: 'arrow-flow', direction: 'bidirectional' },
      flowAnim: { active: true, steps: [], currentStep: -1, reflow: true },
      isFlowActive: true,
    });
    expect(keepBidi?.direction).toBe('bidirectional');
    expect(keepBidi?.reflow).toBeUndefined();
  });

  it('rotates connect-handle and resize-handle positions for rotated nodes', () => {
    const doc = makeMultiEdgeDoc();
    doc.graph.nodes[0]!.rotation = 90;
    const eng = createTopoEngine();
    eng.load(doc);
    const positions = { a: [100, 200] as [number, number], b: [500, 200] as [number, number] };

    const snap = buildPickSnapshotForDoc(eng, eng.getDocument(), positions, false, {
      dragMode: 'none',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
      draggingGroupIds: [],
      draggingBend: null,
      draggingOrtho: null,
      draggingEndpoint: null,
      resizingState: null,
      preDragGroupFrames: [],
      selection: ['a'],
      hoverNodeId: 'a',
      connectable: true,
      zoom: 1,
      edgeAnchorMode: 'edge',
    });
    const nodeA = snap.nodeById.get('a')!;
    const cx = nodeA.bounds.x + nodeA.bounds.width * 0.5;
    const cy = nodeA.bounds.y + nodeA.bounds.height * 0.5;
    const topConn = snap.handles.find((h) => h.kind === 'connect-handle' && h.id === 'a' && h.index === 0)!;
    // Rotating top handle (cx, cy - hh) clockwise by 90 deg moves it to (cx + hh, cy)
    expect(topConn.pos.x).toBeCloseTo(cx + nodeA.bounds.height * 0.5, 4);
    expect(topConn.pos.y).toBeCloseTo(cy, 4);
  });

  it('suppresses invisible port handles at L0 dot LOD and inverse-rotates live endpoint drag previews', () => {
    const doc = makeMultiEdgeDoc();
    doc.graph.nodes[0]!.rotation = 90;
    doc.graph.nodes[0]!.ports = [{ id: 'p-right', side: 'right', offset: 0.5 }];
    const eng = createTopoEngine();
    eng.load(doc);
    const positions = { a: [100, 200] as [number, number], b: [500, 200] as [number, number] };

    // At dot LOD (zoom < l0MaxZoom 0.28), port handles must not be emitted
    const dotSnap = buildPickSnapshotForDoc(eng, eng.getDocument(), positions, false, {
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
      zoom: 0.15,
      edgeAnchorMode: 'edge',
    });
    expect(dotSnap.handles.some((h) => h.kind === 'port')).toBe(false);

    // At normal zoom, port handles are emitted and dragging endpoint onto rotated node matches rotated geometry
    const previewSnap = buildPickSnapshotForDoc(eng, eng.getDocument(), positions, false, {
      dragMode: 'endpoint',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
      draggingGroupIds: [],
      draggingBend: null,
      draggingOrtho: null,
      draggingEndpoint: {
        edgeId: 'e1',
        end: 'source',
        previewWorld: { x: 100, y: 270 }, // straight below center (100, 200) -> local right side when rotated +90 deg
        hoverNodeId: 'a',
        hoverPortId: null,
      },
      resizingState: null,
      preDragGroupFrames: [],
      selection: ['e1'],
      zoom: 1,
      edgeAnchorMode: 'edge',
    });
    expect(previewSnap.handles.some((h) => h.kind === 'port')).toBe(true);
    const epPts = previewSnap.edgeByIdPick.get('e1')!.points;
    // Live source endpoint should snap near bottom of rotated node a (x ≈ 100, y > 220)
    expect(Math.abs(epPts[0]! - 100)).toBeLessThan(2);
    expect(epPts[1]!).toBeGreaterThan(220);
  });
});
