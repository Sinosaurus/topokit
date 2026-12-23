import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine, TOPO_PROTOCOL_VERSION, type TopoDocument } from '@nova-cbb/topo-core';
import { normalizeNodeOverlayIcon, normalizeNodeUnderlay } from '@nova-cbb/topo-canvas';
import {
  collectEdgeLabels,
  drawEdgeLabels,
  normalizeUprightAngle,
  sampleEdgePointAndNormalAtT,
} from '@nova-cbb/topo-canvas';
import { computeGrowProgress, samplePartialEdgePolyline } from '@nova-cbb/topo-canvas';
import { commitActiveDragOnPointerUp } from '@nova-cbb/topo-canvas';
import { createInteractionState } from '../types';

function makeTwoNodeDoc(): TopoDocument {
  const now = new Date().toISOString();
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'connect-test',
    meta: { title: 'Connect Test', createdAt: now, updatedAt: now, domainPacks: [], revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n1', type: 'device-card', label: 'A', groupId: null, attrs: {} },
        { id: 'n2', type: 'device-card', label: 'B', groupId: null, attrs: {} },
      ],
      edges: [],
    },
    groups: [],
    zoneDimensions: [],
    activeView: 'default',
    views: {
      default: {
        viewKey: 'default',
        positions: { n1: [100, 100], n2: [320, 100] },
        pinned: {},
        edgeRoutes: {},
        layoutSpec: {
          root: { algorithm: 'dagre' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 120,
            stability: 0.85,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: 1,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: false,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 6,
        },
      },
    },
    styles: { classes: [], classAssignments: {}, encodings: [], overrides: {} },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

describe('visual-and-edge-features', () => {
  it('normalizes node underlay (shapes, custom icon, svgPath, image, points) and overlayIcon specs', () => {
    const underlay1 = normalizeNodeUnderlay('hexagon');
    expect(underlay1?.shape).toBe('hexagon');

    const underlay2 = normalizeNodeUnderlay({ shape: 'shield', padding: 18, stroke: '#10B981' });
    expect(underlay2?.shape).toBe('shield');
    expect(underlay2?.padding).toBe(18);
    expect(underlay2?.stroke).toBe('#10B981');

    const underlayIcon = normalizeNodeUnderlay('icon:firewall');
    expect(underlayIcon?.icon).toBe('firewall');

    const underlaySvg = normalizeNodeUnderlay({ svgPath: 'M0 0L24 12L0 24Z', viewBox: [24, 24] });
    expect(underlaySvg?.svgPath).toBe('M0 0L24 12L0 24Z');
    expect(underlaySvg?.viewBox).toEqual([24, 24]);

    const underlayImg = normalizeNodeUnderlay('https://example.com/frame.png');
    expect(underlayImg?.image).toBe('https://example.com/frame.png');

    const icon1 = normalizeNodeOverlayIcon('cross');
    expect(icon1?.icon).toBe('cross');

    const icon2 = normalizeNodeOverlayIcon({ icon: 'check', size: 28, position: 'top-right' });
    expect(icon2?.icon).toBe('check');
    expect(icon2?.size).toBe(28);
    expect(icon2?.position).toBe('top-right');
  });

  it('collects multiple edge labels with positions, offsets, and merged styles', () => {
    const labels = collectEdgeLabels(
      {
        labelStyle: { fontSize: 11, borderRadius: 6 },
        labels: [
          { text: '10Gbps', position: 'start', style: { color: '#10B981' } },
          { text: '主链路', position: 0.5, offset: -12 },
          { text: 'RTT 2ms', position: 'end', style: { background: '#1E293B' } },
        ],
      },
      'fallback'
    );
    expect(labels).toHaveLength(3);
    expect(labels[0]!.position).toBeCloseTo(0.16, 2);
    expect(labels[0]!.style?.fontSize).toBe(11);
    expect(labels[0]!.style?.color).toBe('#10B981');
    expect(labels[1]!.offset).toBe(-12);
    expect(labels[2]!.position).toBeCloseTo(0.84, 2);

    const sampled = sampleEdgePointAndNormalAtT(new Float32Array([0, 0, 100, 0]), 0, 0.5);
    expect(sampled?.point.x).toBeCloseTo(50, 3);
    expect(sampled?.point.y).toBeCloseTo(0, 3);
    expect(sampled?.normal.x).toBeCloseTo(0, 3);
    expect(sampled?.normal.y).toBeCloseTo(1, 3);
    expect(sampled?.angle).toBeCloseTo(0, 3);
  });

  it('rotates edge labels along edge tangent with upright normalization when autoRotate is enabled', () => {
    // Right-to-left diagonal edge: tangent is -135 deg, upright angle should be +45 deg (PI/4)
    const sampled = sampleEdgePointAndNormalAtT(new Float32Array([100, 100, 0, 0]), 0, 0.5);
    expect(sampled).not.toBeNull();
    expect(normalizeUprightAngle(sampled!.angle)).toBeCloseTo(Math.PI / 4, 3);

    const items = collectEdgeLabels(
      { labelStyle: { autoRotate: true }, labels: [{ text: '斜向链路', position: 'center' }] },
      'fallback'
    );
    expect(items[0]!.style?.autoRotate).toBe(true);

    const rotateSpy = vi.fn();
    const translateSpy = vi.fn();
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: translateSpy,
      rotate: rotateSpy,
      measureText: vi.fn(() => ({ width: 40 })),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    drawEdgeLabels({
      ctx: mockCtx,
      pts: new Float32Array([100, 100, 0, 0]),
      curveKind: 0,
      defaultLabelPos: { x: 50, y: 50 },
      items,
      bgCss: '#111',
      defaultTextColor: '#fff',
    });

    expect(translateSpy).toHaveBeenCalledWith(50, 50);
    expect(rotateSpy).toHaveBeenCalledTimes(1);
    expect(rotateSpy.mock.calls[0]![0]).toBeCloseTo(Math.PI / 4, 3);
  });

  it('computes grow progress and partial polyline segments smoothly', () => {
    expect(computeGrowProgress(0, 1)).toBe(0);
    expect(computeGrowProgress(0.5, 1)).toBeGreaterThan(0.5);
    expect(computeGrowProgress(1.5, 1)).toBe(1);

    const seg = samplePartialEdgePolyline(new Float32Array([0, 0, 100, 0]), 0, 0, 0.5);
    expect(seg).toHaveLength(2);
    expect(seg[0]).toEqual([0, 0]);
    expect(seg[1]![0]).toBeCloseTo(50, 2);
  });

  it('commits manual edge creation on pointer up in connect mode', () => {
    const doc = makeTwoNodeDoc();
    const engine = createTopoEngine();
    engine.load(doc);
    const ix = createInteractionState();
    ix.dragMode = 'connect';
    ix.connectingState = {
      sourceNodeId: 'n1',
      sourceHandleIndex: 1,
      sourceWorld: { x: 180, y: 100 },
      previewWorld: { x: 240, y: 100 },
      hoverNodeId: 'n2',
    };
    const emitEdgeCreate = vi.fn();

    commitActiveDragOnPointerUp(engine, ix, {
      getEdgeAnchorMode: () => 'edge',
      getDefaultEdgeType: () => 'physical-link',
      getDefaultEdgeDirected: () => true,
      emitEdgeCreate,
      computeEffectivePositions: (d) => ({ positions: d.views[d.activeView]!.positions }),
    });

    const edges = engine.getDocument().graph.edges;
    expect(edges).toHaveLength(1);
    expect(edges[0]!.source).toBe('n1');
    expect(edges[0]!.target).toBe('n2');
    expect(emitEdgeCreate).toHaveBeenCalledTimes(1);
  });
});
