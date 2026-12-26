import { describe, expect, it } from 'vitest';
import { createTopoEngine, type NodeTemplateDefinition, type TopoDocument } from '@kaiyangjs/core';
import {
  clipPointToNodeBoundary,
  parseCssColorToRgbaFloat,
  resolveNodeBadgeHitBoxes,
  resolveNodeUnderlayGeometry,
} from '../index';

function makeTheme(engine: ReturnType<typeof createTopoEngine>) {
  return engine.theme.getCurrent();
}

describe('scene regression fixes', () => {
  it('clipPointToNodeBoundary clips hexagon rays along the slant edge matching hit-test', () => {
    const center = { x: 100, y: 100 };
    const size = { width: 100, height: 80 };
    const hx = 50;
    const hy = 40;

    // Right vertex
    const right = clipPointToNodeBoundary(center, size, 'hexagon', { x: 300, y: 100 }, 0);
    expect(right.x).toBeCloseTo(150, 4);
    expect(right.y).toBeCloseTo(100, 4);

    // Top flat edge
    const top = clipPointToNodeBoundary(center, size, 'hexagon', { x: 100, y: -100 }, 0);
    expect(top.x).toBeCloseTo(100, 4);
    expect(top.y).toBeCloseTo(60, 4);

    // Diagonal hitting slant edge: direction (1, 0.5) in normalized (hx, hy) coords
    const diag = clipPointToNodeBoundary(center, size, 'hexagon', { x: 100 + hx, y: 100 + hy }, 0);
    const qx = Math.abs(diag.x - center.x);
    const qy = Math.abs(diag.y - center.y);
    expect(qy).toBeLessThanOrEqual(hy + 1e-4);
    expect(qx / hx + 0.5 * (qy / hy)).toBeCloseTo(1, 4);
    // Must be strictly inside the bounding rectangle corner (150, 140)
    expect(qx).toBeLessThan(hx);
    expect(qy).toBeLessThan(hy);
  });

  it('resolveNodeBadgeHitBoxes forwards margin, icon, fontSize, paddingX, paddingY, and extraBadge image', () => {
    const eng = createTopoEngine();
    const theme = makeTheme(eng);
    const tpl: NodeTemplateDefinition = {
      type: 'custom',
      shape: 'round-rect',
      size: { width: 120, height: 60 },
      primitives: [],
    };
    const bounds = { x: 0, y: 0, width: 120, height: 60 };

    const baseBoxes = resolveNodeBadgeHitBoxes({
      node: {
        id: 'n1',
        type: 'custom',
        label: 'N1',
        attrs: {
          badges: [
            {
              id: 'b1',
              anchor: 'outside-top-right',
              placement: 'outside',
              shape: 'pill',
              text: 'OK',
              fontSize: 10,
              paddingX: 4,
              paddingY: 2,
              margin: 2,
            },
          ],
        },
      },
      bounds,
      template: tpl,
      theme,
      zoom: 1,
    });

    const expandedBoxes = resolveNodeBadgeHitBoxes({
      node: {
        id: 'n1',
        type: 'custom',
        label: 'N1',
        attrs: {
          badges: [
            {
              id: 'b1',
              anchor: 'outside-top-right',
              placement: 'outside',
              shape: 'pill',
              text: 'OK',
              icon: 'alert',
              fontSize: 16,
              paddingX: 12,
              paddingY: 8,
              margin: 14,
            },
          ],
        },
      },
      bounds,
      template: tpl,
      theme,
      zoom: 1,
      extraBadges: [
        {
          id: 'img-badge',
          anchor: 'bottom-left',
          fill: '#0EA5E9',
          textColor: '#FFFFFF',
          image: 'data:image/png;base64,iVBORw0KGgo=',
        },
      ],
    });

    const bBase = baseBoxes.find((b) => b.id === 'b1')!;
    const bExp = expandedBoxes.find((b) => b.id === 'b1')!;
    expect(bExp.bounds.width).toBeGreaterThan(bBase.bounds.width);
    expect(bExp.bounds.height).toBeGreaterThan(bBase.bounds.height);
    expect(bExp.bounds.y).toBeLessThan(bBase.bounds.y);
    expect(expandedBoxes.find((b) => b.id === 'img-badge')).toBeDefined();
  });

  it('parseCssColorToRgbaFloat caches unparseable color strings and returns caller fallback', () => {
    const fbA: [number, number, number, number] = [0.1, 0.2, 0.3, 1];
    const fbB: [number, number, number, number] = [0.9, 0.8, 0.7, 0.5];
    expect(parseCssColorToRgbaFloat('not-a-valid-css-color-xyz', fbA)).toEqual(fbA);
    expect(parseCssColorToRgbaFloat('not-a-valid-css-color-xyz', fbB)).toEqual(fbB);
    expect(parseCssColorToRgbaFloat('#ff0000', fbA)).toEqual([1, 0, 0, 1]);
  });

  it('resolveNodeUnderlayGeometry bounds rotated polygon underlay by transformed points', () => {
    const eng = createTopoEngine();
    const theme = makeTheme(eng);
    const geom = resolveNodeUnderlayGeometry(
      { x: 60, y: 80, width: 80, height: 40 },
      { shape: 'trapezoid', rotation: 90 },
      theme
    );
    expect(geom).not.toBeNull();
    expect(geom!.kind).toBe('polygon');
    if (geom && geom.kind === 'polygon') {
      for (const [px, py] of geom.points) {
        expect(px).toBeGreaterThanOrEqual(geom.outerRect.x - 1e-4);
        expect(px).toBeLessThanOrEqual(geom.outerRect.x + geom.outerRect.width + 1e-4);
        expect(py).toBeGreaterThanOrEqual(geom.outerRect.y - 1e-4);
        expect(py).toBeLessThanOrEqual(geom.outerRect.y + geom.outerRect.height + 1e-4);
      }
    }
    void ({} as TopoDocument);
  });
});
