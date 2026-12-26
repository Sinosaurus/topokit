import { describe, expect, it } from 'vitest';
import { resolveTheme } from '@kaiyangjs/core';
import type { PortRecord, ThemeDefinition } from '@kaiyangjs/core';
import { computeGroupTitleLayout, parseGroupTitleStyle, wrapGroupTitleText } from '../group-title-layout';
import {
  buildRoundedPolygonSvgPath,
  normalizeNodeOverlayIcon,
  normalizeNodeUnderlay,
  resolveNodeOverlayIconGeometry,
  resolveNodeUnderlayGeometry,
} from '../node-decorations-ir';
import { computeNodePortsLayout, resolveNodePortPoint, rotatePointAround } from '../port-layout';
import { HybridSpatialIndex, type SpatialItem } from '../spatial-index';
import {
  BUILTIN_STATUS_ICON_SET,
  resolveStatusIconPreset,
  synthesizeSemanticBadges,
  toBadgeLayoutInputs,
} from '../status-badges';
import {
  computeProjectedFitCamera,
  computeProjectedWorldBounds,
  computeZoomCameraTarget,
  normalizeView3DConfig,
  projectWorldToScreen,
  resolveViewProjection,
  screenDeltaToCameraDelta,
  unprojectScreenToWorld,
} from '../view-projection';

const TEST_THEME: ThemeDefinition = {
  id: 'scene-test-dark',
  name: 'Scene Test Dark',
  colorScheme: 'dark',
  primitives: { bg: '#0B101B', border: '#10B981' },
  semantic: {
    'color.canvas.bg': { ref: 'bg' },
    'color.node.border': { ref: 'border' },
  },
};

describe('port-layout.ts', () => {
  it('rotatePointAround rotates accurately around origin and non-origin centers', () => {
    const c = { x: 10, y: 20 };
    const p = { x: 20, y: 20 };

    expect(rotatePointAround(p, c, 0)).toEqual(p);
    expect(rotatePointAround(p, c, 360)).toEqual(p);

    const r90 = rotatePointAround(p, c, 90);
    expect(r90.x).toBeCloseTo(10, 5);
    expect(r90.y).toBeCloseTo(30, 5);

    const r180 = rotatePointAround(p, c, 180);
    expect(r180.x).toBeCloseTo(0, 5);
    expect(r180.y).toBeCloseTo(20, 5);

    const r270 = rotatePointAround(p, c, 270);
    expect(r270.x).toBeCloseTo(10, 5);
    expect(r270.y).toBeCloseTo(10, 5);

    const rNeg90 = rotatePointAround(p, c, -90);
    expect(rNeg90.x).toBeCloseTo(10, 5);
    expect(rNeg90.y).toBeCloseTo(10, 5);
  });

  it('computeNodePortsLayout handles empty ports, auto side distribution, clamping, and rotated normals', () => {
    const node = { x: 100, y: 100, width: 80, height: 40, rotation: 0 };
    expect(computeNodePortsLayout(node, undefined)).toEqual([]);
    expect(computeNodePortsLayout(node, [])).toEqual([]);

    const autoPorts: PortRecord[] = [
      { id: 'p0', side: 'auto' },
      { id: 'p1', side: 'auto' },
      { id: 'p2', side: 'auto' },
      { id: 'p3', side: 'auto' },
      { id: 'p4', side: 'auto' },
    ];
    const laid = computeNodePortsLayout(node, autoPorts);
    expect(laid.map((p) => p.side)).toEqual(['top', 'right', 'bottom', 'left', 'top']);
    // 2 ports on top => evenly distributed at 1/3 and 2/3
    expect(laid[0]!.offset).toBeCloseTo(1 / 3, 5);
    expect(laid[4]!.offset).toBeCloseTo(2 / 3, 5);

    // Offset clamping [0, 1] and non-finite fallback
    const clamped = computeNodePortsLayout(node, [
      { id: 'lo', side: 'top', offset: -2 },
      { id: 'hi', side: 'top', offset: 5 },
      { id: 'nf', side: 'bottom', offset: Number.NaN },
    ]);
    expect(clamped[0]!.offset).toBe(0);
    expect(clamped[0]!.x).toBeCloseTo(60, 5);
    expect(clamped[1]!.offset).toBe(1);
    expect(clamped[1]!.x).toBeCloseTo(140, 5);
    expect(clamped[2]!.offset).toBeCloseTo(0.5, 5);

    // Rotated normals (90 deg clockwise: top normal (0,-1) -> (1,0), right (1,0) -> (0,1))
    const rotated = computeNodePortsLayout({ ...node, rotation: 90 }, [
      { id: 't', side: 'top', offset: 0.5 },
      { id: 'r', side: 'right', offset: 0.5 },
    ]);
    expect(rotated[0]!.normalX).toBeCloseTo(1, 5);
    expect(rotated[0]!.normalY).toBeCloseTo(0, 5);
    expect(rotated[0]!.x).toBeCloseTo(120, 5);
    expect(rotated[0]!.y).toBeCloseTo(100, 5);
    expect(rotated[1]!.normalX).toBeCloseTo(0, 5);
    expect(rotated[1]!.normalY).toBeCloseTo(1, 5);
    expect(rotated[1]!.x).toBeCloseTo(100, 5);
    expect(rotated[1]!.y).toBeCloseTo(140, 5);
  });

  it('resolveNodePortPoint returns matching port or null on miss/empty', () => {
    const node = { x: 0, y: 0, width: 100, height: 60 };
    const ports: PortRecord[] = [{ id: 'in', side: 'left', offset: 0.5 }];
    expect(resolveNodePortPoint(node, ports, 'in')?.x).toBeCloseTo(-50, 5);
    expect(resolveNodePortPoint(node, ports, 'missing')).toBeNull();
    expect(resolveNodePortPoint(node, ports, undefined)).toBeNull();
    expect(resolveNodePortPoint(node, [], 'in')).toBeNull();
  });
});

describe('group-title-layout.ts', () => {
  const frame = { x: 100, y: 50, width: 220, height: 140 };

  it('falls back cleanly for missing or invalid titleStyle attributes', () => {
    const def = parseGroupTitleStyle(undefined);
    expect(def.position).toBe('top');
    expect(def.writingMode).toBe('horizontal-tb');
    expect(def.wrap).toBe(true);
    expect(def.fontSize).toBe(12);
    expect(def.padding).toBe(8);

    const bad = parseGroupTitleStyle({
      titleStyle: {
        position: 'diagonal',
        writingMode: 'upside-down',
        wrap: 'yes',
        fontSize: -5,
        lineHeight: 0,
        padding: -1,
        maxWidth: -10,
        color: '',
      },
    });
    expect(bad.position).toBe('top');
    expect(bad.writingMode).toBe('horizontal-tb');
    expect(bad.wrap).toBe(true);
    expect(bad.fontSize).toBe(12);
    expect(bad.padding).toBe(8);
    expect(bad.maxWidth).toBeUndefined();
    expect(bad.color).toBeUndefined();
  });

  it('wraps CJK + ASCII mixed text, honors explicit newlines, and respects wrap: false', () => {
    const wrapped = wrapGroupTitleText('核心交换机Core01\n第二行', 72, 12, 'horizontal-tb', true);
    expect(wrapped.length).toBeGreaterThanOrEqual(3);
    expect(wrapped[wrapped.length - 1]).toBe('第二行');

    const noWrap = wrapGroupTitleText('LineA\nLineB-VeryLongText', 40, 12, 'horizontal-tb', false);
    expect(noWrap).toEqual(['LineA', 'LineB-VeryLongText']);

    const verticalWrap = wrapGroupTitleText('ABCDEFGH', 40, 12, 'vertical-lr', true);
    expect(verticalWrap.length).toBeGreaterThan(1);

    const emptyLine = wrapGroupTitleText('A\n\nB', 100, 12, 'horizontal-tb', true);
    expect(emptyLine).toEqual(['A', '', 'B']);
  });

  it('computes layouts for all 4 positions and both writing modes', () => {
    const topH = computeGroupTitleLayout(frame, 'Top Title', { titlePosition: 'top' });
    expect(topH.headerRect.y).toBe(frame.y);
    expect(topH.style.writingMode).toBe('horizontal-tb');

    const botH = computeGroupTitleLayout(frame, 'Bottom Title', { titlePosition: 'bottom' });
    expect(botH.headerRect.y + botH.headerRect.height).toBeCloseTo(frame.y + frame.height, 5);

    const leftV = computeGroupTitleLayout(frame, '左侧竖排标题', { titlePosition: 'left' });
    expect(leftV.headerRect.x).toBe(frame.x);
    expect(leftV.style.writingMode).toBe('vertical-lr');

    const rightV = computeGroupTitleLayout(frame, '右侧竖排标题', { titlePosition: 'right' });
    expect(rightV.headerRect.x + rightV.headerRect.width).toBeCloseTo(frame.x + frame.width, 5);
    expect(rightV.style.writingMode).toBe('vertical-lr');

    const leftH = computeGroupTitleLayout(frame, 'Left Horizontal', {
      titlePosition: 'left',
      titleWritingMode: 'horizontal-tb',
    });
    expect(leftH.style.writingMode).toBe('horizontal-tb');
    expect(leftH.headerRect.width).toBeGreaterThanOrEqual(36);

    // Regression: top/bottom with vertical-lr keeps textOrigin.x >= frame.x + padding
    for (const pos of ['top', 'bottom'] as const) {
      const padding = 10;
      const layout = computeGroupTitleLayout(frame, '竖向顶底标题', {
        titleStyle: { position: pos, writingMode: 'vertical-lr', padding },
      });
      expect(layout.textOrigin.x).toBeGreaterThanOrEqual(frame.x + padding);
    }
  });
});

describe('status-badges.ts', () => {
  it('resolveStatusIconPreset covers all known presets, case/whitespace normalization, and unknown fallback', () => {
    for (const [key, expected] of Object.entries(BUILTIN_STATUS_ICON_SET)) {
      expect(resolveStatusIconPreset(key)).toEqual(expected);
    }
    expect(resolveStatusIconPreset('  WARNING  ')).toEqual(BUILTIN_STATUS_ICON_SET.warning);
    const unknown = resolveStatusIconPreset('customStatus');
    expect(unknown.symbol).toBe('cu');
    expect(unknown.defaultColor).toBe('#475569');
  });

  it('synthesizeSemanticBadges handles childrenCount, markCount > 99, statusIcons, statusColors-only, and explicit precedence', () => {
    const badges = synthesizeSemanticBadges(
      {
        childrenCount: 12.9,
        markCount: 150,
        statusIcons: ['online', 'https://example.com/a.svg', '   '],
        statusColors: { online: '#00ff00', 'https://example.com/a.svg': '#ff00ff' },
      },
      [{ id: '__semantic_childrenCount__', anchor: 'top-left', text: 'OVERRIDE', fill: '#000' }]
    );

    // Explicit badge takes precedence over generated childrenCount
    const childBadge = badges.find((b) => b.id === '__semantic_childrenCount__');
    expect(childBadge?.text).toBe('OVERRIDE');

    const markBadge = badges.find((b) => b.id === '__semantic_markCount__');
    expect(markBadge?.text).toBe('99+');

    const icon0 = badges.find((b) => b.id === '__semantic_statusIcon_0__');
    expect(icon0?.fill).toBe('#00ff00');
    expect(icon0?.text).toBe(BUILTIN_STATUS_ICON_SET.online!.symbol);

    const icon1 = badges.find((b) => b.id === '__semantic_statusIcon_1__');
    expect(icon1?.image).toBe('https://example.com/a.svg');
    expect(icon1?.imageTint).toBe('#ff00ff');

    // Blank status icon skipped
    expect(badges.find((b) => b.id === '__semantic_statusIcon_2__')).toBeUndefined();

    // statusColors-only mode (no statusIcons)
    const dots = synthesizeSemanticBadges({ statusColors: ['#111111', '', '#222222'] });
    expect(dots).toHaveLength(2);
    expect(dots[0]!.size).toBe('xs');
    expect(dots[0]!.fill).toBe('#111111');
    expect(dots[1]!.fill).toBe('#222222');

    // Invalid counts ignored & undefined attrs safe
    expect(synthesizeSemanticBadges(undefined)).toEqual([]);
    expect(synthesizeSemanticBadges({ childrenCount: 0, markCount: Number.NaN })).toEqual([]);

    const inputs = toBadgeLayoutInputs(dots);
    expect(inputs[0]!.id).toBe('__semantic_statusColor_0__');
    expect(inputs[0]!.fillRgba).toHaveLength(4);
  });
});

describe('spatial-index.ts: HybridSpatialIndex', () => {
  function bruteForceSearch(
    items: readonly SpatialItem[],
    rect: { x: number; y: number; width: number; height: number }
  ) {
    const qMinX = rect.x;
    const qMinY = rect.y;
    const qMaxX = rect.x + rect.width;
    const qMaxY = rect.y + rect.height;
    return items
      .filter((it) => it.maxX >= qMinX && it.minX <= qMaxX && it.maxY >= qMinY && it.minY <= qMaxY)
      .map((it) => it.id)
      .sort();
  }

  it('matches brute-force across 200 items including upsert, remove, clear(rebuild([])), boundary touch, and large query', () => {
    const index = new HybridSpatialIndex();
    expect(index.search({ x: 0, y: 0, width: 100, height: 100 })).toEqual([]);
    expect(index.needsCompaction()).toBe(false);

    const items: SpatialItem[] = Array.from({ length: 200 }, (_, i) => {
      const x = (i % 20) * 50;
      const y = Math.floor(i / 20) * 50;
      return { id: `item-${i}`, minX: x, minY: y, maxX: x + 30, maxY: y + 30, zIndex: i, pickable: true };
    });

    index.rebuild(items);

    const rect = { x: 100, y: 100, width: 180, height: 130 };
    expect(
      index
        .search(rect)
        .map((it) => it.id)
        .sort()
    ).toEqual(bruteForceSearch(items, rect));

    // Exact boundary touch: item-0 covers [0, 30] x [0, 30]
    const touchRect = { x: 30, y: 30, width: 10, height: 10 };
    expect(index.search(touchRect).map((it) => it.id)).toContain('item-0');

    // Large query rect covering everything
    const hugeRect = { x: -1000, y: -1000, width: 5000, height: 5000 };
    expect(index.search(hugeRect)).toHaveLength(200);

    // Upsert & remove
    const movedItem: SpatialItem = {
      id: 'item-0',
      minX: 900,
      minY: 900,
      maxX: 920,
      maxY: 920,
      zIndex: 999,
      pickable: true,
    };
    index.upsert(movedItem);
    expect(index.search(touchRect).map((it) => it.id)).not.toContain('item-0');
    expect(index.search({ x: 895, y: 895, width: 30, height: 30 }).map((it) => it.id)).toEqual(['item-0']);

    for (let i = 1; i <= 40; i++) index.remove(`item-${i}`);
    expect(index.needsCompaction()).toBe(true);

    // Clear via rebuild([])
    index.rebuild([]);
    expect(index.search(hugeRect)).toEqual([]);
    expect(index.needsCompaction()).toBe(false);
  });
});

describe('view-projection.ts', () => {
  it('normalizes 3D config and resolves 2D vs 2.5D projection states', () => {
    expect(normalizeView3DConfig(undefined).mode).toBe('2d');
    expect(normalizeView3DConfig('2.5d').mode).toBe('2.5d');
    const clamped = normalizeView3DConfig({ mode: '2.5d', pitch: 99, yaw: -99, nodeElevation: 999 });
    expect(clamped.pitch).toBe(68);
    expect(clamped.yaw).toBe(-60);
    expect(clamped.nodeElevation).toBe(48);

    const p2d = resolveViewProjection({ tx: 100, ty: 50, zoom: 1.5 }, 800, 600, { pitchDeg: 0.1, yawDeg: 0.1 });
    expect(p2d.active).toBe(false);
    expect(p2d.mode).toBe('2d');

    const p25d = resolveViewProjection({ tx: 100, ty: 50, zoom: 1.5 }, 800, 600, { pitchDeg: 45, yawDeg: -22 });
    expect(p25d.active).toBe(true);
    expect(p25d.mode).toBe('2.5d');
  });

  it('round-trips projectWorldToScreen <-> unprojectScreenToWorld across pitch/yaw/zoom configs', () => {
    const configs = [
      { pitchDeg: 0, yawDeg: 0, zoom: 1 },
      { pitchDeg: 25, yawDeg: 15, zoom: 0.5 },
      { pitchDeg: 46, yawDeg: -22, zoom: 1.75 },
      { pitchDeg: 65, yawDeg: 55, zoom: 3.2 },
    ];
    for (const cfg of configs) {
      const proj = resolveViewProjection({ tx: 120, ty: 80, zoom: cfg.zoom }, 1024, 768, cfg);
      const wx = 135.5;
      const wy = -42.25;
      const screen = projectWorldToScreen(proj, wx, wy, 0);
      const world = unprojectScreenToWorld(proj, screen.x, screen.y);
      expect(world.x).toBeCloseTo(wx, 5);
      expect(world.y).toBeCloseTo(wy, 5);

      // Zoom anchor preserves world point under screen cursor
      const nextZoom = cfg.zoom * 1.4;
      const targetCam = computeZoomCameraTarget(proj, screen.x, screen.y, nextZoom);
      const nextProj = resolveViewProjection({ ...targetCam, zoom: nextZoom }, 1024, 768, cfg);
      const screenAfter = projectWorldToScreen(nextProj, wx, wy, 0);
      expect(screenAfter.x).toBeCloseTo(screen.x, 4);
      expect(screenAfter.y).toBeCloseTo(screen.y, 4);

      // screenDeltaToCameraDelta inverse check
      const dCam = screenDeltaToCameraDelta(proj, 20, -10);
      expect(Number.isFinite(dCam.x)).toBe(true);
      expect(Number.isFinite(dCam.y)).toBe(true);
      const wb = computeProjectedWorldBounds(proj, 1024, 768, 10);
      expect(wb.maxX).toBeGreaterThan(wb.minX);
      expect(wb.maxY).toBeGreaterThan(wb.minY);
    }
  });

  it('computeProjectedFitCamera centers and fits world bounds in both 2D and 2.5D', () => {
    const bounds = { x: -100, y: -50, width: 400, height: 200 };
    const cssW = 800;
    const cssH = 600;
    const padding = 40;

    const fit2d = computeProjectedFitCamera(
      bounds,
      cssW,
      cssH,
      padding,
      { pitchDeg: 0, yawDeg: 0 },
      { min: 0.1, max: 4 }
    );
    expect(fit2d.zoom).toBeCloseTo((cssW - padding * 2) / bounds.width, 4);
    const p2d = resolveViewProjection(fit2d, cssW, cssH, { pitchDeg: 0, yawDeg: 0 });
    const center2d = projectWorldToScreen(p2d, 100, 50, 0);
    expect(center2d.x).toBeCloseTo(cssW / 2, 4);
    expect(center2d.y).toBeCloseTo(cssH / 2, 4);

    const fit25d = computeProjectedFitCamera(
      bounds,
      cssW,
      cssH,
      padding,
      { pitchDeg: 46, yawDeg: -22, nodeElevation: 16 },
      { min: 0.1, max: 4 }
    );
    const p25d = resolveViewProjection(fit25d, cssW, cssH, { pitchDeg: 46, yawDeg: -22, nodeElevation: 16 });
    for (const wx of [bounds.x, bounds.x + bounds.width]) {
      for (const wy of [bounds.y, bounds.y + bounds.height]) {
        for (const wz of [0, 16]) {
          const s = projectWorldToScreen(p25d, wx, wy, wz);
          expect(s.x).toBeGreaterThanOrEqual(padding - 1);
          expect(s.x).toBeLessThanOrEqual(cssW - padding + 1);
          expect(s.y).toBeGreaterThanOrEqual(padding - 1);
          expect(s.y).toBeLessThanOrEqual(cssH - padding + 1);
        }
      }
    }
  });
});

describe('node-decorations-ir.ts', () => {
  const theme = resolveTheme(TEST_THEME);
  const bounds = { x: 100, y: 100, width: 120, height: 60 };

  it('normalizes underlay shapes, icons, images, and rejects unsupported shape objects like round-rect', () => {
    expect(normalizeNodeUnderlay(null)).toBeNull();
    expect(normalizeNodeUnderlay({ shape: 'round-rect' })).toBeNull();
    expect(normalizeNodeUnderlay('round-rect')).toEqual({ icon: 'round-rect' });
    expect(normalizeNodeUnderlay('hexagon')).toEqual({ shape: 'hexagon' });
    expect(normalizeNodeUnderlay('icon:shield')).toEqual({ icon: 'shield' });
    expect(normalizeNodeUnderlay('https://example.com/bg.png')).toEqual({ image: 'https://example.com/bg.png' });
  });

  it('computes enclosing outerRect for all polygon/primitive underlay shapes with rotation', () => {
    const shapes = [
      'rect',
      'circle',
      'diamond',
      'hexagon',
      'star',
      'trapezoid',
      'parallelogram',
      'pentagon',
      'octagon',
      'triangle',
      'shield',
      'cloud',
    ] as const;

    for (const shape of shapes) {
      const geo = resolveNodeUnderlayGeometry(bounds, { shape, rotation: 33, padding: { x: 12, y: 10 } }, theme);
      expect(geo).not.toBeNull();
      expect(geo!.outerRect.width).toBeGreaterThan(0);
      expect(geo!.outerRect.height).toBeGreaterThan(0);
      if (geo!.kind === 'polygon') {
        for (const [px, py] of geo!.points) {
          expect(px).toBeGreaterThanOrEqual(geo!.outerRect.x - 1e-6);
          expect(px).toBeLessThanOrEqual(geo!.outerRect.x + geo!.outerRect.width + 1e-6);
          expect(py).toBeGreaterThanOrEqual(geo!.outerRect.y - 1e-6);
          expect(py).toBeLessThanOrEqual(geo!.outerRect.y + geo!.outerRect.height + 1e-6);
        }
        expect(buildRoundedPolygonSvgPath(geo!.points, 4)).toContain('Q');
        expect(buildRoundedPolygonSvgPath(geo!.points, 0)).toContain('L');
      }
    }

    // Custom points underlay with rotation
    const custom = resolveNodeUnderlayGeometry(
      bounds,
      {
        points: [
          { x: -0.6, y: -0.4 },
          { x: 0.7, y: -0.5 },
          { x: 0.4, y: 0.6 },
          { x: -0.5, y: 0.5 },
        ],
        rotation: 45,
      },
      theme
    );
    expect(custom?.kind).toBe('polygon');
    if (custom?.kind === 'polygon') {
      for (const [px, py] of custom.points) {
        expect(px).toBeGreaterThanOrEqual(custom.outerRect.x - 1e-6);
        expect(px).toBeLessThanOrEqual(custom.outerRect.x + custom.outerRect.width + 1e-6);
        expect(py).toBeGreaterThanOrEqual(custom.outerRect.y - 1e-6);
        expect(py).toBeLessThanOrEqual(custom.outerRect.y + custom.outerRect.height + 1e-6);
      }
    }
  });

  it('resolves overlay icon geometry across positions and defaults', () => {
    expect(normalizeNodeOverlayIcon('')).toBeNull();
    expect(resolveNodeOverlayIconGeometry(bounds, 'cross', theme)?.color).toBe('#EF4444');
    const tr = resolveNodeOverlayIconGeometry(bounds, { icon: 'check', position: 'top-right', size: 20 }, theme);
    expect(tr?.color).toBe('#10B981');
    expect(tr!.cx).toBeGreaterThan(bounds.x + bounds.width * 0.5);
    expect(tr!.cy).toBeLessThan(bounds.y + bounds.height * 0.5);
  });
});
