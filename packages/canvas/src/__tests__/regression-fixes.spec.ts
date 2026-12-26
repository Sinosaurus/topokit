import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine, type TopoDocument } from '@kaiyangjs/core';
import { createEdgeAnimationController } from '../edge-animation-controller';
import { buildPickSnapshotForDoc } from '../scene-builder';
import { renderSceneEdges } from '../scene-edges';
import { buildTintedSvgDataUri, clearTintedIconCache } from '../svg-icon-cache';
import { resolveFlowPalette } from '../canvas-primitives';

function makeTwoNodeDoc(): TopoDocument {
  return {
    protocolVersion: '1.0',
    id: 'canvas-regression',
    meta: { createdAt: '2026-12-25T00:00:00Z', updatedAt: '2026-12-25T00:00:00Z', revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'a', type: 'device', label: 'A', groupId: null, attrs: {} },
        { id: 'b', type: 'device', label: 'B', groupId: null, attrs: {} },
        { id: 'c', type: 'device', label: 'C', groupId: null, attrs: {} },
      ],
      edges: [
        { id: 'e1', type: 'link', source: 'a', target: 'b', directed: true, attrs: {} },
        { id: 'e2', type: 'link', source: 'b', target: 'c', directed: true, attrs: {} },
      ],
    },
    groups: [],
    zoneDimensions: [],
    activeView: 'default',
    views: {
      default: {
        viewKey: 'default',
        positions: { a: [0, 0], b: [200, 0], c: [200, 200] },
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
        layoutSeed: 1,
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

describe('canvas regression fixes', () => {
  it('buildTintedSvgDataUri returns cached result and clears cleanly', () => {
    clearTintedIconCache();
    const svg = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';
    const first = buildTintedSvgDataUri(svg, '#38BDF8');
    const second = buildTintedSvgDataUri(svg, '#38BDF8');
    expect(first).toBeTruthy();
    expect(second).toBe(first);

    const invalid1 = buildTintedSvgDataUri('/icons/plain.png', '#fff');
    const invalid2 = buildTintedSvgDataUri('/icons/plain.png', '#fff');
    expect(invalid1).toBeNull();
    expect(invalid2).toBeNull();
  });

  it('edge-animation-controller emits updateFlowAnimation when removing edge in both props and flow, and does not un-suppress on disabled setAnimatedEdges', () => {
    const engine = createTopoEngine();
    engine.load(makeTwoNodeDoc());

    const emitUpdateEdgeAnimations = vi.fn();
    const emitUpdateFlowAnimation = vi.fn();
    const emitAnimationsRemoved = vi.fn();

    const ctrl = createEdgeAnimationController({
      getEngine: () => engine,
      getPropEdgeAnimations: () => ({ e1: { enabled: true, effect: 'dash' } }),
      getPropFlowAnimation: () => ({
        active: true,
        currentStep: 0,
        steps: [{ nodeIds: ['a', 'b'], edgeIds: ['e1', 'e2'] }],
      }),
      emitUpdateEdgeAnimations,
      emitUpdateFlowAnimation,
      emitAnimationsRemoved,
      invalidateFlowCache: vi.fn(),
      invalidateC2dCache: vi.fn(),
      requestRender: vi.fn(),
      ensureFlowLoop: vi.fn(),
    });

    const removed = ctrl.removeAnimatedEdges(['e1']);
    expect(removed).toContain('e1');
    expect(emitUpdateEdgeAnimations).toHaveBeenCalledTimes(1);
    expect(emitUpdateFlowAnimation).toHaveBeenCalledTimes(1);
    expect(emitUpdateFlowAnimation.mock.calls[0]![0].steps[0].edgeIds).toEqual(['e2']);

    // Setting disabled must NOT un-suppress e1
    ctrl.setAnimatedEdges({ e1: false });
    expect(ctrl.getEffectiveEdgeAnimations()).toEqual({});
    expect(ctrl.getEffectiveFlowAnimation()?.steps[0]!.edgeIds).toEqual(['e2']);

    // Setting enabled SHOULD un-suppress e1
    ctrl.setAnimatedEdges({ e1: true });
    expect(ctrl.getEffectiveFlowAnimation()?.steps[0]!.edgeIds).toEqual(['e1', 'e2']);
  });

  it('c2dBatches clones trimmed scratch edge points so multiple straight edges do not overwrite each other', () => {
    const engine = createTopoEngine();
    engine.load(makeTwoNodeDoc());
    const doc = engine.getDocument();
    const theme = engine.theme.getCurrent();
    const positions = {
      a: [0, 0] as [number, number],
      b: [200, 0] as [number, number],
      c: [200, 200] as [number, number],
    };
    const snapshot = buildPickSnapshotForDoc(engine, doc, positions, false, {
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
    });

    // Force straight edges so they enter c2dBatches with trimmed SCRATCH_TRIM_4 points
    const moveTos: Array<[number, number]> = [];
    const lineTos: Array<[number, number]> = [];
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: (x: number, y: number) => moveTos.push([x, y]),
      lineTo: (x: number, y: number) => lineTos.push([x, y]),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      setLineDash: vi.fn(),
      globalAlpha: 1,
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    renderSceneEdges({
      ctx: mockCtx,
      opts: { pixelWidth: 800, pixelHeight: 600, dpr: 1, tx: 0, ty: 0, zoom: 1, includeOverlays: false },
      engine,
      doc,
      theme,
      semLod: 0,
      snapshot,
      selectedSet: new Set(),
      hoverTarget: null,
      hiSet: null,
      dimSet: null,
      edgeWidthScale: 1,
      i18n: { t: (k: string) => k, locale: 'en' } as never,
      bgCss: '#0B101B',
      flowAnim: null,
      flowPalette: resolveFlowPalette(theme),
      flowColor: '#F97316',
      flowActiveEdges: new Set(),
      flowCompletedEdges: new Set(),
      flowPhase: 0,
      hasLiveMetrics: false,
      accentCss: '#38BDF8',
      textSec: '#94A3B8',
      viewMinX: -100,
      viewMinY: -100,
      viewMaxX: 500,
      viewMaxY: 500,
      runPluginRenderStage: () => {},
    });

    // Should have two distinct edge start points (not both overwritten by the second edge's SCRATCH_TRIM_4)
    expect(moveTos.length).toBeGreaterThanOrEqual(2);
    expect(lineTos.length).toBeGreaterThanOrEqual(2);
    const sameStart =
      Math.abs(moveTos[0]![0] - moveTos[1]![0]) < 1e-3 && Math.abs(moveTos[0]![1] - moveTos[1]![1]) < 1e-3;
    expect(sameStart).toBe(false);
  });
});
