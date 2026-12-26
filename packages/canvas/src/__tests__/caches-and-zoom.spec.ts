import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine, type TopoDocument } from '@kaiyangjs/core';
import { createLruCache } from '../canvas-image-cache';
import { trimEdgePath } from '../canvas-primitives';
import {
  computeAdaptiveEdgeAlpha,
  computeBundledControlPoint,
  computeMacroLodState,
  normalizeMacroConstellationConfig,
} from '../macro-constellation-model';
import { buildPickSnapshotForDoc } from '../scene-builder';
import { detectAnyNodeOverlap, getOrCreateSnapshotNodeCache } from '../scene-render-cache';
import {
  buildTintedSvgDataUri,
  clearTintedIconCache,
  extractSvgMarkup,
  isSvgIconSource,
  recolorSvgMarkup,
} from '../svg-icon-cache';
import {
  buildStaticSceneCacheKey,
  clampZoom,
  DEFAULT_FIT_MAX_ZOOM,
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
  resolveInitialZoomBounds,
  resolveZoomBounds,
  type StaticSceneCacheKeyInput,
} from '../viewport-zoom-helpers';

describe('canvas-image-cache: createLruCache', () => {
  it('supports hit/miss, promotion on get, eviction order, overwrite eviction, clear, and size', () => {
    const evicted: string[] = [];
    const cache = createLruCache<string, string>(3, (v) => evicted.push(v));

    expect(cache.size).toBe(0);
    expect(cache.get('missing')).toBeUndefined();

    cache.set('a', 'A1');
    cache.set('b', 'B1');
    cache.set('c', 'C1');
    expect(cache.size).toBe(3);

    // Promote 'a' so 'b' becomes oldest
    expect(cache.get('a')).toBe('A1');

    // Adding 'd' evicts 'b'
    cache.set('d', 'D1');
    expect(cache.size).toBe(3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('A1');
    expect(cache.get('c')).toBe('C1');
    expect(cache.get('d')).toBe('D1');
    expect(evicted).toEqual(['B1']);

    // Overwriting existing key calls onEvict with previous value
    cache.set('a', 'A2');
    expect(cache.get('a')).toBe('A2');
    expect(evicted).toEqual(['B1', 'A1']);

    // Setting same value does not evict itself
    cache.set('a', 'A2');
    expect(evicted).toEqual(['B1', 'A1']);

    // Clear evicts remaining items and resets size to 0
    cache.clear();
    expect(cache.size).toBe(0);
    expect(evicted).toEqual(['B1', 'A1', 'C1', 'D1', 'A2']);
  });
});

describe('svg-icon-cache', () => {
  it('isSvgIconSource identifies inline SVG, XML+SVG, data URI, and .svg URLs only', () => {
    expect(isSvgIconSource('<svg viewBox="0 0 24 24"></svg>')).toBe(true);
    expect(isSvgIconSource('<?xml version="1.0"?><svg></svg>')).toBe(true);
    expect(isSvgIconSource('data:image/svg+xml;utf8,<svg></svg>')).toBe(true);
    expect(isSvgIconSource('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBe(true);
    expect(isSvgIconSource('/icons/router.svg')).toBe(true);
    expect(isSvgIconSource('https://example.com/node.svg?v=2#main')).toBe(true);

    expect(isSvgIconSource('')).toBe(false);
    expect(isSvgIconSource('   ')).toBe(false);
    expect(isSvgIconSource('/icons/router.png')).toBe(false);
    expect(isSvgIconSource('<?xml version="1.0"?><root/>')).toBe(false);
    expect(isSvgIconSource('data:image/png;base64,AAAA')).toBe(false);
  });

  it('extractSvgMarkup handles inline, XML-prefixed, URL-encoded, base64, and invalid inputs', () => {
    const inline = '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
    expect(extractSvgMarkup(`  ${inline}  `)).toBe(inline);
    expect(extractSvgMarkup(`<?xml version="1.0"?>${inline}`)).toBe(inline);
    expect(extractSvgMarkup(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(inline)}`)).toBe(inline);
    const b64 = btoa(inline);
    expect(extractSvgMarkup(`data:image/svg+xml;base64,${b64}`)).toBe(inline);
    expect(extractSvgMarkup('data:image/svg+xml;base64,%%%invalid%%%')).toBeNull();
    expect(extractSvgMarkup('data:image/svg+xml;utf8,<svg>%E0%A4%A</svg>')).toBe('<svg>%E0%A4%A</svg>');
    expect(extractSvgMarkup('/icons/plain.png')).toBeNull();
  });

  it('recolorSvgMarkup updates fill/stroke/style, preserves none/transparent/url(), and adds fill when absent', () => {
    const painted =
      '<svg viewBox="0 0 24 24"><path fill="#000" stroke="none" style="fill:red;stroke:url(#g)"/><rect fill="transparent"/></svg>';
    const recolored = recolorSvgMarkup(painted, '#38BDF8');
    expect(recolored).toContain('color="#38BDF8"');
    expect(recolored).toContain('fill="#38BDF8"');
    expect(recolored).toContain('stroke="none"');
    expect(recolored).toContain('fill:#38BDF8');
    expect(recolored).toContain('stroke:url(#g)');
    expect(recolored).toContain('fill="transparent"');

    const monochrome = '<svg viewBox="0 0 24 24"><path d="M0 0h24"/></svg>';
    const monoRecolored = recolorSvgMarkup(monochrome, '#10B981');
    expect(monoRecolored).toContain('color="#10B981"');
    expect(monoRecolored).toContain('fill="#10B981"');

    // Empty tint or non-svg returns original string unchanged
    expect(recolorSvgMarkup(monochrome, '   ')).toBe(monochrome);
    expect(recolorSvgMarkup('<div/>', '#fff')).toBe('<div/>');
  });

  it('buildTintedSvgDataUri caches results, varies by tint, rejects invalid sources, and clears cleanly', () => {
    clearTintedIconCache();
    const svg = '<svg viewBox="0 0 24 24"><path d="M0 0h24"/></svg>';
    const blue1 = buildTintedSvgDataUri(svg, '#38BDF8');
    const blue2 = buildTintedSvgDataUri(svg, '#38BDF8');
    const red = buildTintedSvgDataUri(svg, '#EF4444');
    const plain = buildTintedSvgDataUri(svg);

    expect(blue1).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(blue2).toBe(blue1);
    expect(red).not.toBe(blue1);
    expect(plain).not.toBe(blue1);
    expect(buildTintedSvgDataUri('/icons/plain.png', '#fff')).toBeNull();

    clearTintedIconCache();
    expect(buildTintedSvgDataUri(svg, '#38BDF8')).toBe(blue1);
  });
});

describe('viewport-zoom-helpers', () => {
  it('resolveZoomBounds handles defaults, valid values, NaN, zero/negative, and inverted min > max', () => {
    expect(resolveZoomBounds()).toEqual({ min: DEFAULT_MIN_ZOOM, max: DEFAULT_MAX_ZOOM });
    expect(resolveZoomBounds(0.2, 4)).toEqual({ min: 0.2, max: 4 });
    expect(resolveZoomBounds(NaN, -5)).toEqual({ min: DEFAULT_MIN_ZOOM, max: DEFAULT_MAX_ZOOM });
    expect(resolveZoomBounds(0.001, 2)).toEqual({ min: 0.01, max: 2 });
    expect(resolveZoomBounds(2.5, 0.5)).toEqual({ min: 2.5, max: 2.5 });
  });

  it('resolveInitialZoomBounds supports tuple, object, invalid/NaN, and clamps within global bounds', () => {
    expect(resolveInitialZoomBounds(0.1, 3)).toEqual({ min: 0.1, max: DEFAULT_FIT_MAX_ZOOM });
    expect(resolveInitialZoomBounds(0.2, 2, [0.05, 5])).toEqual({ min: 0.2, max: 2 });
    expect(resolveInitialZoomBounds(0.2, 2, [0.8, 0.4])).toEqual({ min: 0.8, max: 0.8 });
    expect(resolveInitialZoomBounds(0.2, 2, { min: 0.5, max: 1.2 })).toEqual({ min: 0.5, max: 1.2 });
    expect(resolveInitialZoomBounds(0.2, 2, { min: NaN, max: -1 })).toEqual({ min: 0.2, max: DEFAULT_FIT_MAX_ZOOM });
  });

  it('clampZoom clamps finite values and falls back to min on NaN/Infinity', () => {
    const bounds = { min: 0.25, max: 2.5 };
    expect(clampZoom(1, bounds)).toBe(1);
    expect(clampZoom(0.01, bounds)).toBe(0.25);
    expect(clampZoom(10, bounds)).toBe(2.5);
    expect(clampZoom(NaN, bounds)).toBe(0.25);
    expect(clampZoom(Infinity, bounds)).toBe(0.25);
  });

  it('buildStaticSceneCacheKey changes when every single input field changes', () => {
    const base: StaticSceneCacheKeyInput = {
      revision: 1,
      activeView: 'default',
      collapsedKey: 'g1',
      selKey: 'n1',
      zoomBucket: 20,
      edgeAnchorMode: 'edge',
      readonly: false,
      drillKey: '',
      connectable: true,
      resizable: true,
      interactionMode: 'select',
      hoverPortNodeId: '',
    };
    const baseKey = buildStaticSceneCacheKey(base);
    const mutations: Array<Partial<StaticSceneCacheKeyInput>> = [
      { revision: 2 },
      { activeView: 'zone:region' },
      { collapsedKey: 'g2' },
      { selKey: 'n2' },
      { zoomBucket: 21 },
      { edgeAnchorMode: 'center' },
      { readonly: true },
      { drillKey: 'g1' },
      { connectable: false },
      { resizable: false },
      { interactionMode: 'pan' },
      { hoverPortNodeId: 'n1' },
    ];
    const seen = new Set<string>([baseKey]);
    for (const patch of mutations) {
      const k = buildStaticSceneCacheKey({ ...base, ...patch });
      expect(k, `mutation ${JSON.stringify(patch)} did not change key`).not.toBe(baseKey);
      seen.add(k);
    }
    expect(seen.size).toBe(mutations.length + 1);
  });
});

describe('macro-constellation-model & scene-render-cache', () => {
  it('normalizeMacroConstellationConfig applies defaults, clamps values, and disables on falsy/enabled:false', () => {
    expect(normalizeMacroConstellationConfig(null)).toBeNull();
    expect(normalizeMacroConstellationConfig(false)).toBeNull();
    expect(normalizeMacroConstellationConfig({ enabled: false })).toBeNull();
    expect(normalizeMacroConstellationConfig(true)).toEqual({
      enabled: true,
      minNodeCount: 0,
      bundleStrength: 0.62,
      adaptiveEdgeAlpha: true,
      showClusterBubbles: true,
      enableVisualEscape: true,
      maxEscapeLabels: 18,
      alertAttrKeys: ['severity', 'status', 'alertLevel'],
      hubMinDegree: 8,
    });
    expect(
      normalizeMacroConstellationConfig({
        bundleStrength: 5,
        minNodeCount: -10,
        maxEscapeLabels: 999,
        hubMinDegree: 1,
        alertAttrKeys: ['customLevel'],
        showClusterBubbles: false,
      })
    ).toEqual({
      enabled: true,
      minNodeCount: 0,
      bundleStrength: 0.9,
      adaptiveEdgeAlpha: true,
      showClusterBubbles: false,
      enableVisualEscape: true,
      maxEscapeLabels: 80,
      alertAttrKeys: ['customLevel'],
      hubMinDegree: 2,
    });
  });

  it('computeMacroLodState transitions smoothly across zoom levels and respects bounds', () => {
    const lodCfg = { l0MaxZoom: 0.25, l1MaxZoom: 0.5, l2MaxZoom: 0.85, detailMinZoom: 1.45 };
    const cfg = normalizeMacroConstellationConfig(true)!;

    const far = computeMacroLodState(0.1, lodCfg, cfg);
    const mid = computeMacroLodState(0.32, lodCfg, cfg);
    const near = computeMacroLodState(1.2, lodCfg, cfg);

    expect(far.clusterMix).toBeCloseTo(1, 5);
    expect(far.ordinaryNodeAlphaMul).toBe(0);
    expect(far.showEscapeLabels).toBe(true);
    expect(far.bundleFactor).toBeCloseTo(cfg.bundleStrength, 5);

    expect(mid.clusterMix).toBeGreaterThan(0);
    expect(mid.clusterMix).toBeLessThan(1);
    expect(mid.bundleFactor).toBeGreaterThan(0);
    expect(mid.bundleFactor).toBeLessThan(far.bundleFactor);

    expect(near.clusterMix).toBe(0);
    expect(near.bundleFactor).toBe(0);
    expect(near.intraEdgeAlphaMul).toBe(1);
    expect(near.ordinaryNodeAlphaMul).toBe(1);
    expect(near.groupFrameAlphaMul).toBe(1);
    expect(near.showEscapeLabels).toBe(false);
  });

  it('computeAdaptiveEdgeAlpha and computeBundledControlPoint behave monotonically', () => {
    expect(computeAdaptiveEdgeAlpha(5000, 0, false)).toBe(1);
    expect(computeAdaptiveEdgeAlpha(5000, 3, true)).toBe(1);
    expect(computeAdaptiveEdgeAlpha(100, 0, true)).toBe(1);
    const lod0Dense = computeAdaptiveEdgeAlpha(2000, 0, true);
    expect(lod0Dense).toBeGreaterThanOrEqual(0.16);
    expect(lod0Dense).toBeLessThan(0.6);

    const lod2Dense = computeAdaptiveEdgeAlpha(2000, 2, true);
    expect(lod2Dense).toBeGreaterThanOrEqual(0.45);
    expect(lod2Dense).toBeLessThan(1);

    const straightMid = computeBundledControlPoint(0, 0, 100, 0, 0, 0, 100, 0, 50, 200, 0);
    expect(straightMid).toEqual([50, 0]);
    const bundled = computeBundledControlPoint(0, 0, 100, 0, 0, 0, 100, 0, 50, 200, 0.5);
    expect(bundled[0]).toBeCloseTo(50, 4);
    expect(bundled[1]).toBeCloseTo(28, 4);
  });

  it('scene-render-cache detects overlaps and reuses/invalidates per-snapshot node cache', () => {
    const engine = createTopoEngine();
    const doc: TopoDocument = {
      protocolVersion: '1.0',
      id: 'cache-test',
      meta: { createdAt: '2026-12-25T00:00:00Z', updatedAt: '2026-12-25T00:00:00Z', revision: 1 },
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          { id: 'n1', type: 'device', label: 'N1', groupId: null, attrs: {} },
          { id: 'n2', type: 'device', label: 'N2', groupId: null, attrs: {} },
        ],
        edges: [],
      },
      groups: [],
      zoneDimensions: [],
      activeView: 'default',
      views: {
        default: {
          viewKey: 'default',
          positions: { n1: [0, 0], n2: [50, 10] },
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
    engine.load(doc);
    const snap = buildPickSnapshotForDoc(engine, engine.getDocument(), { n1: [0, 0], n2: [50, 10] }, false, {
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

    expect(detectAnyNodeOverlap(snap.nodes)).toBe(true);
    expect(
      detectAnyNodeOverlap([
        { ...snap.nodes[0]!, bounds: { x: 0, y: 0, width: 50, height: 50 } },
        { ...snap.nodes[1]!, bounds: { x: 100, y: 0, width: 50, height: 50 } },
      ])
    ).toBe(false);

    const theme = engine.theme.getCurrent();
    const c1 = getOrCreateSnapshotNodeCache(snap, engine, theme, 2, 0);
    c1.evals.set('n1', {} as never);
    const c2 = getOrCreateSnapshotNodeCache(snap, engine, theme, 2, 0);
    expect(c2).toBe(c1);
    expect(c2.evals.size).toBe(1);

    // Changing semLod clears evals map
    const c3 = getOrCreateSnapshotNodeCache(snap, engine, theme, 1, 0);
    expect(c3).toBe(c1);
    expect(c3.evals.size).toBe(0);
    vi.restoreAllMocks();
  });
});

describe('canvas-primitives: trimEdgePath', () => {
  it('trims straight (curveKind 0) and quadratic bezier (curveKind 1) edges without NaN and clamps large trims', () => {
    const straight = new Float32Array([0, 0, 100, 0]);
    expect(trimEdgePath(straight, 0, 0, 0)).toBe(straight);

    const trimmed0 = trimEdgePath(straight, 0, 10, 20);
    expect(trimmed0[0]).toBeCloseTo(10, 4);
    expect(trimmed0[1]).toBeCloseTo(0, 4);
    expect(trimmed0[2]).toBeCloseTo(80, 4);
    expect(trimmed0[3]).toBeCloseTo(0, 4);

    // Zero-length edge returns non-NaN unchanged coords
    const zero = trimEdgePath(new Float32Array([5, 5, 5, 5]), 0, 10, 10);
    expect(Array.from(zero)).toEqual([5, 5, 5, 5]);

    // Large trim skips trimming segment rather than inverting
    const tooLarge = trimEdgePath(new Float32Array([0, 0, 10, 0]), 0, 50, 50);
    expect(Array.from(tooLarge)).toEqual([0, 0, 10, 0]);

    // Quadratic bezier (curveKind 1)
    const quad = new Float32Array([0, 0, 50, 60, 100, 0]);
    const trimmed1 = trimEdgePath(quad, 1, 10, 10);
    expect(trimmed1.length).toBe(6);
    for (const v of trimmed1) expect(Number.isFinite(v)).toBe(true);
    expect(trimmed1[0]!).toBeGreaterThan(0);
    expect(trimmed1[4]!).toBeLessThan(100);

    // Large trim on quadratic bezier returns unchanged coords without NaN
    const quadTooLarge = trimEdgePath(new Float32Array([0, 0, 5, 5, 10, 0]), 1, 100, 100);
    expect(Array.from(quadTooLarge)).toEqual([0, 0, 5, 5, 10, 0]);
  });
});
