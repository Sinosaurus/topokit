import { describe, expect, it, vi } from 'vitest';
import type { Point } from '@kaiyangjs/core';
import { computeAttackArrowOutline, evalQuadBezier } from '../render-helpers';
import { renderTacticalPlots, type TacticalCanvas2DLike } from '../render';
import type { TacticalPlotItem } from '../types';

function createRecordingCanvas() {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  const lineDashHistory: number[][] = [];
  const lineDashOffsetHistory: number[] = [];
  const textDraws: Array<{ text: string; x: number; y: number }> = [];
  const gradientStops: Array<[number, string]> = [];

  const ctx: TacticalCanvas2DLike = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    shadowColor: '',
    shadowBlur: 0,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => calls.push({ op: 'save', args: [] }),
    restore: () => calls.push({ op: 'restore', args: [] }),
    beginPath: () => calls.push({ op: 'beginPath', args: [] }),
    closePath: () => calls.push({ op: 'closePath', args: [] }),
    moveTo: (x, y) => calls.push({ op: 'moveTo', args: [x, y] }),
    lineTo: (x, y) => calls.push({ op: 'lineTo', args: [x, y] }),
    quadraticCurveTo: (cpx, cpy, x, y) => calls.push({ op: 'quadraticCurveTo', args: [cpx, cpy, x, y] }),
    arc: (x, y, r, s, e, ccw) => calls.push({ op: 'arc', args: [x, y, r, s, e, ccw] }),
    ellipse: (x, y, rx, ry, rot, s, e, ccw) => calls.push({ op: 'ellipse', args: [x, y, rx, ry, rot, s, e, ccw] }),
    roundRect: (x, y, w, h, radii) => calls.push({ op: 'roundRect', args: [x, y, w, h, radii] }),
    rect: (x, y, w, h) => calls.push({ op: 'rect', args: [x, y, w, h] }),
    fill: () => calls.push({ op: 'fill', args: [] }),
    stroke: () => {
      lineDashOffsetHistory.push(ctx.lineDashOffset);
      calls.push({ op: 'stroke', args: [] });
    },
    setLineDash: (segments) => {
      lineDashHistory.push([...segments]);
      calls.push({ op: 'setLineDash', args: [[...segments]] });
    },
    fillText: (text, x, y) => {
      textDraws.push({ text, x, y });
      calls.push({ op: 'fillText', args: [text, x, y] });
    },
    measureText: (text) => ({ width: text.length * 8 }),
    createLinearGradient: vi.fn(() => ({
      addColorStop: (offset: number, color: string) => gradientStops.push([offset, color]),
    })),
  };

  return { ctx, calls, lineDashHistory, lineDashOffsetHistory, textDraws, gradientStops };
}

describe('render-helpers: evalQuadBezier', () => {
  it('samples exact quadratic Bezier positions at t = 0, 0.25, 0.5, 0.75, 1', () => {
    const p0: Point = { x: 0, y: 0 };
    const pc: Point = { x: 50, y: 100 };
    const p1: Point = { x: 100, y: 0 };

    // B(t) = (1-t)^2*p0 + 2(1-t)t*pc + t^2*p1
    expect(evalQuadBezier(p0, pc, p1, 0)).toEqual({ x: 0, y: 0 });
    expect(evalQuadBezier(p0, pc, p1, 0.25)).toEqual({ x: 25, y: 37.5 });
    expect(evalQuadBezier(p0, pc, p1, 0.5)).toEqual({ x: 50, y: 50 });
    expect(evalQuadBezier(p0, pc, p1, 0.75)).toEqual({ x: 75, y: 37.5 });
    expect(evalQuadBezier(p0, pc, p1, 1)).toEqual({ x: 100, y: 0 });
  });
});

describe('render-helpers: computeAttackArrowOutline', () => {
  it('returns null when arrow length is below the 12px degenerate threshold', () => {
    expect(computeAttackArrowOutline({ x: 10, y: 20 }, { x: 10, y: 20 })).toBeNull();
    expect(computeAttackArrowOutline({ x: 0, y: 0 }, { x: 11.9, y: 0 })).toBeNull();
  });

  it('produces a 41-vertex closed arrow polygon with tip at p1 and symmetric wings', () => {
    const p0: Point = { x: 0, y: 0 };
    const p1: Point = { x: 200, y: 0 };
    const outline = computeAttackArrowOutline(p0, p1);
    expect(outline).not.toBeNull();

    const { pc, neckPt, polygon } = outline!;
    // Control point bends perpendicular by min(200 * 0.18, 96) = 36
    expect(pc.x).toBeCloseTo(100, 6);
    expect(pc.y).toBeCloseTo(36, 6);

    // 19 leftSide samples + leftWing + p1 + rightWing + 19 rightSide samples = 41
    expect(polygon).toHaveLength(41);
    expect(polygon[20]).toEqual(p1);

    // For dist = 200: neckHalfW = max(9, min(200*0.062=12.4, 20)) = 12.4; headHalfW = 12.4 * 2.05 = 25.42
    const leftWing = polygon[19]!;
    const rightWing = polygon[21]!;
    expect(Math.hypot(leftWing.x - neckPt.x, leftWing.y - neckPt.y)).toBeCloseTo(25.42, 4);
    expect(Math.hypot(rightWing.x - neckPt.x, rightWing.y - neckPt.y)).toBeCloseTo(25.42, 4);

    // Wings are equidistant and symmetric around neckPt
    expect((leftWing.x + rightWing.x) * 0.5).toBeCloseTo(neckPt.x, 6);
    expect((leftWing.y + rightWing.y) * 0.5).toBeCloseTo(neckPt.y, 6);

    // Shaft widens monotonically from tail (halfW=4.4) to neck (halfW=12.4)
    const tailWidth = Math.hypot(polygon[0]!.x - polygon[40]!.x, polygon[0]!.y - polygon[40]!.y);
    const neckShaftWidth = Math.hypot(polygon[18]!.x - polygon[22]!.x, polygon[18]!.y - polygon[22]!.y);
    expect(tailWidth).toBeCloseTo(8.8, 4); // 2 * max(3, min(200*0.022=4.4, 7))
    expect(neckShaftWidth).toBeCloseTo(24.8, 4); // 2 * 12.4
    expect(neckShaftWidth).toBeGreaterThan(tailWidth);
  });

  it('clamps tail, neck, and head dimensions at short (dist=12) and very long (dist=1200) spans', () => {
    const shortOutline = computeAttackArrowOutline({ x: 0, y: 0 }, { x: 12, y: 0 })!;
    // Short: tailHalfW clamped to 3, neckHalfW clamped to 9, headHalfW = 18.45
    const shortTailW = Math.hypot(
      shortOutline.polygon[0]!.x - shortOutline.polygon[40]!.x,
      shortOutline.polygon[0]!.y - shortOutline.polygon[40]!.y
    );
    const shortWingHalfW = Math.hypot(
      shortOutline.polygon[19]!.x - shortOutline.neckPt.x,
      shortOutline.polygon[19]!.y - shortOutline.neckPt.y
    );
    expect(shortTailW).toBeCloseTo(6, 4);
    expect(shortWingHalfW).toBeCloseTo(18.45, 4);

    const longOutline = computeAttackArrowOutline({ x: 0, y: 0 }, { x: 1200, y: 0 })!;
    // Long: tailHalfW clamped to 7, neckHalfW clamped to 20, headHalfW = 41
    const longTailW = Math.hypot(
      longOutline.polygon[0]!.x - longOutline.polygon[40]!.x,
      longOutline.polygon[0]!.y - longOutline.polygon[40]!.y
    );
    const longWingHalfW = Math.hypot(
      longOutline.polygon[19]!.x - longOutline.neckPt.x,
      longOutline.polygon[19]!.y - longOutline.neckPt.y
    );
    expect(longTailW).toBeCloseTo(14, 4);
    expect(longWingHalfW).toBeCloseTo(41, 4);
  });
});

describe('renderTacticalPlots styling, handles, labels, and degenerate inputs', () => {
  it('draws no geometry for empty or hidden plots', () => {
    const { ctx, calls } = createRecordingCanvas();
    renderTacticalPlots({
      ctx,
      plots: [
        {
          id: 'hidden',
          kind: 'arrow',
          faction: 'red',
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
          ],
          visible: false,
        },
      ],
      draft: null,
      selectedPlotId: null,
      hoverPlotId: null,
      zoom: 1,
      flowPhase: 0,
      includeOverlays: true,
      isLightTheme: false,
    });
    expect(calls.filter((c) => c.op === 'stroke' || c.op === 'fill')).toHaveLength(0);
  });

  it('applies dashed strokes, animated dash offsets, label pill layout, and hides handles when locked', () => {
    const rec = createRecordingCanvas();
    const plots: TacticalPlotItem[] = [
      {
        id: 'atk-1',
        kind: 'attack-arrow',
        faction: 'red',
        points: [
          { x: 0, y: 0 },
          { x: 240, y: 0 },
        ],
        label: 'Main Thrust',
        style: { dashed: true, animated: true },
      },
      {
        id: 'tiny-arrow',
        kind: 'arrow',
        faction: 'blue',
        points: [
          { x: 10, y: 10 },
          { x: 13, y: 10 },
        ],
      },
    ];

    renderTacticalPlots({
      ctx: rec.ctx,
      plots,
      draft: null,
      selectedPlotId: 'atk-1',
      hoverPlotId: null,
      zoom: 1,
      flowPhase: 1.5,
      includeOverlays: true,
      isLightTheme: false,
    });

    // Dashed outline + animated white flow stripe + dash reset
    expect(rec.lineDashHistory.some((d) => d[0] === 8 && d[1] === 5)).toBe(true);
    expect(rec.lineDashHistory.some((d) => d[0] === 10 && d[1] === 12)).toBe(true);
    expect(rec.lineDashHistory.some((d) => d.length === 0)).toBe(true);
    expect(rec.lineDashOffsetHistory.some((off) => Math.abs(off - -63) < 0.001)).toBe(true);

    // Label pill rendered with measured box
    expect(rec.textDraws.some((t) => t.text === 'Main Thrust')).toBe(true);
    expect(rec.calls.some((c) => c.op === 'roundRect')).toBe(true);

    // Unlocked selected attack-arrow renders 2 endpoint handles (arc calls)
    const unlockedArcs = rec.calls.filter((c) => c.op === 'arc').length;
    expect(unlockedArcs).toBe(2);

    // Locked attack-arrow must render zero handles
    const lockedRec = createRecordingCanvas();
    renderTacticalPlots({
      ctx: lockedRec.ctx,
      plots: [{ ...plots[0]!, locked: true }],
      draft: null,
      selectedPlotId: 'atk-1',
      hoverPlotId: null,
      zoom: 1,
      flowPhase: 0,
      includeOverlays: true,
      isLightTheme: false,
    });
    expect(lockedRec.calls.filter((c) => c.op === 'arc').length).toBe(0);
  });
});
