import { afterEach, describe, expect, it, vi } from 'vitest';
import { ref, shallowRef } from 'vue';
import { createTopoEngine, TelemetryCollector, type TopoDocument } from '@nova-cbb/topo-core';
import { layoutNodeBadges, normalizeAttrBadges, DEFAULT_LOD_THRESHOLDS } from '@nova-cbb/topo-scene';
import {
  drawAggregatedCountBadge,
  drawBadgePrimitive,
  extractAggregatedBadgeConfig,
  resolveBadgeImageSource,
} from '@nova-cbb/topo-canvas';
import {
  clampZoom,
  createViewportController,
  DEFAULT_FIT_MAX_ZOOM,
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
  resolveInitialZoomBounds,
  resolveZoomBounds,
} from '../viewport-controller';
import { createInteractionState } from '../types';

function makeCanvasMock() {
  const calls: Array<{ fn: string; args: unknown[] }> = [];
  const ctx = {
    save: vi.fn(() => calls.push({ fn: 'save', args: [] })),
    restore: vi.fn(() => calls.push({ fn: 'restore', args: [] })),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    arc: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    clip: vi.fn(() => calls.push({ fn: 'clip', args: [] })),
    fill: vi.fn(),
    stroke: vi.fn(),
    drawImage: vi.fn((...args: unknown[]) => calls.push({ fn: 'drawImage', args })),
    fillText: vi.fn((...args: unknown[]) => calls.push({ fn: 'fillText', args })),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

function makeSimpleDoc(): TopoDocument {
  const now = '2026-12-18T00:00:00Z';
  return {
    protocolVersion: '1.0.0',
    id: 'doc-zoom-test',
    meta: { title: 'zoom-test', createdAt: now, updatedAt: now, revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n1', type: 'fallback', label: 'Node 1', attrs: {}, groupId: null },
        { id: 'n2', type: 'fallback', label: 'Node 2', attrs: {}, groupId: null },
      ],
      edges: [],
    },
    zoneDimensions: [],
    activeView: '__none__',
    groups: [],
    views: {
      __none__: {
        viewKey: '__none__',
        positions: { n1: [0, 0], n2: [240, 0] },
        pinned: {},
        layoutSpec: {
          root: { algorithm: 'preset' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 120,
            stability: 0.8,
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
          gridSize: 16,
          maxParallelEdges: 4,
        },
      },
    },
    styles: { classes: [], encodings: [], classAssignments: {}, overrides: {} },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'keep' },
  };
}

describe('badge & aggregated badge image support', () => {
  const originalImage = globalThis.Image;

  afterEach(() => {
    globalThis.Image = originalImage;
  });

  it('resolves raster URLs, Data URIs, and inline SVG (with optional tint)', () => {
    expect(resolveBadgeImageSource('/icons/alert.png')).toBe('/icons/alert.png');
    expect(resolveBadgeImageSource('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');

    const inlineSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#000" d="M2 2h20v20H2z"/></svg>';
    const uri = resolveBadgeImageSource(inlineSvg, '#22C55E');
    expect(uri.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(uri)).toContain('#22C55E');
  });

  it('expands badge dimensions when image and text coexist on non-circle shapes', () => {
    const attrBadges = normalizeAttrBadges([
      {
        id: 'b-img-pill',
        anchor: 'top-right',
        shape: 'pill',
        image: '/icons/k8s.png',
        imageFit: 'contain',
        imageTint: '#38BDF8',
        text: 'LIVE',
      },
      {
        id: 'b-img-circle',
        anchor: 'top-left',
        shape: 'circle',
        image: '/icons/avatar.png',
        text: 'IGNORED',
      },
    ]);
    expect(attrBadges[0]?.imageFit).toBe('contain');
    expect(attrBadges[0]?.imageTint).toBe('#38BDF8');

    const placed = layoutNodeBadges(
      { x: 0, y: 0, width: 160, height: 64 },
      attrBadges.map((ab) => ({
        id: ab.id,
        anchor: ab.anchor ?? 'top-right',
        shape: ab.shape,
        radius: 9,
        text: ab.text ?? '',
        image: ab.image,
        imageFit: ab.imageFit,
        imageTint: ab.imageTint,
        fill: '#0EA5E9',
        fillRgba: [0.05, 0.65, 0.91, 1] as const,
        textColor: '#FFFFFF',
      }))
    );

    const pill = placed.find((p) => p.id === 'b-img-pill')!;
    const circle = placed.find((p) => p.id === 'b-img-circle')!;
    expect(pill.width).toBeGreaterThan(pill.height);
    expect(pill.imageFit).toBe('contain');
    expect(pill.imageTint).toBe('#38BDF8');
    expect(circle.width).toBe(18);
    expect(circle.height).toBe(18);
  });

  it('extracts aggregated badge config from aggregatedBadgeImage and aggregatedBadge object', () => {
    expect(extractAggregatedBadgeConfig({ aggregatedBadgeImage: '/icons/cluster.png' })).toEqual({
      image: '/icons/cluster.png',
      imageFit: undefined,
      imageTint: undefined,
      text: undefined,
      fill: undefined,
      textColor: undefined,
      stroke: undefined,
      shape: undefined,
      size: undefined,
    });

    const cfg = extractAggregatedBadgeConfig({
      aggregatedBadge: {
        image: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#fff"/></svg>',
        imageFit: 'contain',
        imageTint: '#F59E0B',
        text: '×12',
        shape: 'pill',
        size: 20,
        fill: '#0F172A',
      },
    });
    expect(cfg?.imageFit).toBe('contain');
    expect(cfg?.imageTint).toBe('#F59E0B');
    expect(cfg?.text).toBe('×12');
    expect(cfg?.shape).toBe('pill');
    expect(cfg?.size).toBe(20);
  });

  it('draws image + text side-by-side on pill badges and aggregated count badges', () => {
    class MockImage {
      naturalWidth = 64;
      naturalHeight = 32;
      crossOrigin = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private _src = '';
      get src() {
        return this._src;
      }
      set src(v: string) {
        this._src = v;
        this.onload?.();
      }
    }
    globalThis.Image = MockImage as unknown as typeof Image;

    const { ctx, calls } = makeCanvasMock();
    drawBadgePrimitive(ctx, {
      cx: 40,
      cy: 20,
      radius: 9,
      width: 64,
      height: 18,
      shape: 'pill',
      text: 'K8S',
      image: 'data:image/png;base64,TEST_PILL',
      imageFit: 'contain',
      fill: '#0284C7',
      textColor: '#FFFFFF',
    });

    expect(calls.some((c) => c.fn === 'drawImage')).toBe(true);
    expect(calls.some((c) => c.fn === 'fillText' && c.args[0] === 'K8S')).toBe(true);

    const aggMock = makeCanvasMock();
    drawAggregatedCountBadge(aggMock.ctx, {
      rightX: 160,
      topY: 10,
      count: 6,
      defaultFill: '#0284C7',
      attrs: {
        aggregatedBadge: {
          image: 'data:image/png;base64,TEST_AGG',
          imageFit: 'cover',
        },
      },
    });

    expect(aggMock.calls.some((c) => c.fn === 'drawImage')).toBe(true);
    expect(aggMock.calls.some((c) => c.fn === 'fillText' && c.args[0] === '×6')).toBe(true);
  });
});

describe('map-like zoom bounds & initial viewport range', () => {
  it('resolves global zoom bounds and initial zoom bounds safely', () => {
    expect(resolveZoomBounds()).toEqual({ min: DEFAULT_MIN_ZOOM, max: DEFAULT_MAX_ZOOM });
    expect(resolveZoomBounds(0.5, 2.0)).toEqual({ min: 0.5, max: 2.0 });
    expect(resolveZoomBounds(2.5, 1.0)).toEqual({ min: 2.5, max: 2.5 });
    expect(resolveZoomBounds(-1, Number.NaN)).toEqual({ min: DEFAULT_MIN_ZOOM, max: DEFAULT_MAX_ZOOM });

    expect(resolveInitialZoomBounds(0.2, 3.0)).toEqual({ min: 0.2, max: DEFAULT_FIT_MAX_ZOOM });
    expect(resolveInitialZoomBounds(0.2, 1.2)).toEqual({ min: 0.2, max: 1.2 });
    expect(resolveInitialZoomBounds(0.3, 2.5, [0.1, 4.0])).toEqual({ min: 0.3, max: 2.5 });
    expect(resolveInitialZoomBounds(0.3, 2.5, { min: 0.6, max: 1.2 })).toEqual({ min: 0.6, max: 1.2 });
    expect(clampZoom(5, { min: 0.4, max: 2.0 })).toBe(2.0);
    expect(clampZoom(0.1, { min: 0.4, max: 2.0 })).toBe(0.4);
  });

  it('enforces minZoom/maxZoom, initialZoomRange, and defaultZoom in ViewportController', () => {
    const engine = createTopoEngine();
    engine.load(makeSimpleDoc());
    const cam = { tx: 0, ty: 0, zoom: 1 };
    const zoomMirror = shallowRef(1);
    let minZoom = 0.5;
    let maxZoom = 2.0;
    let initialZoomRange: [number, number] | undefined = [0.6, 1.1];
    let defaultZoom: number | undefined = undefined;

    const fakeEl = { clientWidth: 1000, clientHeight: 800 } as HTMLDivElement;
    const ctrl = createViewportController({
      ix: createInteractionState(),
      engineRef: shallowRef(engine),
      containerRef: ref(fakeEl),
      canvasRef: ref(null),
      selectionMirror: shallowRef([]),
      zoomMirror,
      cam,
      getEffectiveLodConfig: () => DEFAULT_LOD_THRESHOLDS,
      getEdgeAnchorMode: () => 'edge',
      getAutoGroupCollapseOnZoom: () => false,
      getMinZoom: () => minZoom,
      getMaxZoom: () => maxZoom,
      getInitialZoomRange: () => initialZoomRange,
      getDefaultZoom: () => defaultZoom,
      getTelemetry: () => new TelemetryCollector(),
      computeEffectivePositions: (doc) => ({
        baseResolved: doc.views.__none__!.positions,
        positions: doc.views.__none__!.positions,
        zones: [],
        zoneOffsets: {},
      }),
      buildPickSnapshot: () =>
        ({
          nodes: [
            {
              id: 'n1',
              shape: 'round-rect',
              bounds: { x: -80, y: -32, width: 160, height: 64 },
              zIndex: 0,
              pickable: true,
            },
            {
              id: 'n2',
              shape: 'round-rect',
              bounds: { x: 160, y: -32, width: 160, height: 64 },
              zIndex: 0,
              pickable: true,
            },
          ],
          edges: [],
          groups: [],
          handles: [],
          nodeById: new Map(),
          edgeByIdPick: new Map(),
          nodeOrder: new Map(),
          edgeOrder: new Map(),
          renderedEdgeMeta: new Map(),
        }) as unknown as ReturnType<typeof import('@nova-cbb/topo-canvas').buildPickSnapshotForDoc>,
      invalidateC2dCache: () => {},
      invalidateFlowCache: () => {},
      requestRender: () => {},
    });

    // Initial enter with initialZoomRange [0.6, 1.1]: large container would fit > 1.1, so clamped to 1.1
    ctrl.applyInitialViewport();
    expect(cam.zoom).toBeCloseTo(1.1, 4);

    // Explicit fitView with per-call maxZoom override (within global maxZoom 2.0)
    ctrl.fitView({ maxZoom: 1.8 });
    expect(cam.zoom).toBeCloseTo(1.8, 4);

    // zoomToCenter and setCamera strictly clamped to [minZoom, maxZoom]
    ctrl.zoomToCenter(4.5);
    expect(cam.zoom).toBe(2.0);
    ctrl.setCamera({ zoom: 0.1 });
    expect(cam.zoom).toBe(0.5);

    // Initial enter with explicit defaultZoom (like map initial zoom level)
    defaultZoom = 0.85;
    ctrl.applyInitialViewport();
    expect(cam.zoom).toBeCloseTo(0.85, 4);

    // defaultZoom above maxZoom is still clamped to maxZoom
    defaultZoom = 3.0;
    ctrl.applyInitialViewport();
    expect(cam.zoom).toBeCloseTo(2.0, 4);

    // Dynamic bounds narrowing
    minZoom = 0.8;
    maxZoom = 1.4;
    expect(ctrl.getZoomBounds()).toEqual({ min: 0.8, max: 1.4 });
    ctrl.commitViewportZoom(cam.zoom);
    expect(cam.zoom).toBe(1.4);

    ctrl.dispose();
    engine.dispose();
  });
});
