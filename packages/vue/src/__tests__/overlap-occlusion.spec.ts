import { describe, expect, it, vi } from 'vitest';
import { createI18nProvider, createTopoEngine, TOPO_PROTOCOL_VERSION, type TopoDocument } from '@nova-cbb/topo-core';
import { DEFAULT_LOD_THRESHOLDS } from '@nova-cbb/topo-scene';
import { blendRgbaOverOpaque, drawEvaluatedSceneNode, type NodeRenderSharedContext } from '@nova-cbb/topo-canvas';
import { resolveFlowPalette } from '@nova-cbb/topo-canvas';

function makeDoc(): TopoDocument {
  const now = new Date().toISOString();
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'overlap-occlusion-test',
    meta: { title: 'Overlap Occlusion', createdAt: now, updatedAt: now, domainPacks: [], revision: 1 },
    graph: {
      attrsPolicy: 'collab',
      nodes: [{ id: 'n1', type: 'device-card', label: 'Top Node', groupId: null, attrs: {} }],
      edges: [],
    },
    groups: [],
    zoneDimensions: [],
    activeView: 'default',
    views: {
      default: {
        viewKey: 'default',
        positions: { n1: [160, 120] },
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

describe('Overlapping node occlusion (no color bleed-through)', () => {
  it('pre-blends semi-transparent dimmed fill onto opaque canvas background', () => {
    const fg: [number, number, number, number] = [1, 0, 0, 0.2];
    const bg: [number, number, number, number] = [0, 0, 1, 1];
    const out = blendRgbaOverOpaque(fg, bg);
    expect(out[0]).toBeCloseTo(0.2, 4);
    expect(out[1]).toBeCloseTo(0, 4);
    expect(out[2]).toBeCloseTo(0.8, 4);
    expect(out[3]).toBe(1);
  });

  it('punches out Canvas2D overlay with destination-out when pushing opaque rect to WebGL2', () => {
    const engine = createTopoEngine();
    engine.load(makeDoc());
    const compositeOps: string[] = [];
    let curComposite = 'source-over';
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      arc: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(() => {
        compositeOps.push(curComposite);
      }),
      stroke: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 40 })),
      setLineDash: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      get globalCompositeOperation() {
        return curComposite;
      },
      set globalCompositeOperation(v: string) {
        curComposite = v;
      },
      globalAlpha: 1,
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      font: '12px sans-serif',
      textAlign: 'left',
    } as unknown as CanvasRenderingContext2D;

    const fgShapes: Array<{ fill: [number, number, number, number] }> = [];
    const theme = engine.theme.getCurrent();
    const shared: NodeRenderSharedContext = {
      ctx: mockCtx,
      opts: {
        pixelWidth: 800,
        pixelHeight: 600,
        dpr: 1,
        tx: 0,
        ty: 0,
        zoom: 1,
        includeOverlays: true,
        webglOverlayOnly: true,
      },
      glCollectors: {
        bgShapes: [],
        edges: [],
        fgShapes: fgShapes as never,
        clearColor: [0, 0, 0, 1],
      },
      engine,
      doc: engine.getDocument(),
      theme,
      lodCfg: DEFAULT_LOD_THRESHOLDS,
      i18n: createI18nProvider(),
      lensState: engine.lenses.compose(),
      selectedSet: new Set(),
      hiSet: new Set(),
      dimSet: new Set(['n1']),
      hoverTarget: null,
      draggingEndpoint: null,
      hasLiveMetrics: false,
      flowAnim: null,
      flowPalette: resolveFlowPalette(theme),
      flowColor: '#38bdf8',
      flowActiveNodes: new Set(),
      flowCompletedNodes: new Set(),
      flowPhase: 0,
      fixedScale: 1,
      bgCss: '#0B101B',
      bgRgba: [0.043, 0.063, 0.106, 1],
      surfaceCss: '#172134',
      borderDefault: '#38BDF8',
      textPrim: '#F1F5F9',
      textSec: '#94A3B8',
      accentCss: '#38BDF8',
      surfaceRgba: [0.09, 0.13, 0.204, 1],
      borderDefaultRgba: [0.22, 0.74, 0.97, 1],
    };

    const nodeRec = engine.state.getNode('n1')!;
    drawEvaluatedSceneNode(
      shared,
      { id: 'n1', bounds: { x: 100, y: 90, width: 120, height: 60 }, shape: 'round-rect', zIndex: 1, pickable: true },
      nodeRec,
      false
    );

    expect(compositeOps).toContain('destination-out');
    expect(fgShapes.length).toBeGreaterThan(0);
    expect(fgShapes[0]!.fill[3]).toBe(1);
  });
});
