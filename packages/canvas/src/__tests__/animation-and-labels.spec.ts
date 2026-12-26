import { describe, expect, it } from 'vitest';
import {
  computeGrowProgress,
  computeNodeAnimationTransform,
  evaluateEasing,
  normalizeEdgeAnimationConfig,
  normalizeEdgeOrderLabel,
  normalizeNodeAnimationConfig,
  renderEdgeAnimationEffect,
  resolveEdgeAnimation,
  resolveNodeAnimation,
  samplePartialEdgePolyline,
  type ResolvedEdgeAnimation,
} from '../animation-helpers';
import type {
  EdgeAnimationDirection,
  EdgeAnimationEffect,
  FlowAnimationState,
  NodeAnimationEffect,
} from '../canvas-types';
import { collectEdgeLabels, sampleEdgePointAndNormalAtT } from '../edge-labels';

function createTrackingCanvasCtx() {
  let saveDepth = 0;
  let maxDepth = 0;
  const coords: number[] = [];
  const arcs: Array<{ x: number; y: number; r: number }> = [];
  const lines: Array<{ op: string; args: number[] }> = [];
  let hasNaN = false;

  const checkNums = (nums: number[]) => {
    for (const n of nums) {
      if (!Number.isFinite(n)) hasNaN = true;
      coords.push(n);
    }
  };

  const ctx = {
    globalAlpha: 1,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    save() {
      saveDepth += 1;
      if (saveDepth > maxDepth) maxDepth = saveDepth;
    },
    restore() {
      saveDepth -= 1;
    },
    beginPath() {},
    closePath() {},
    moveTo(x: number, y: number) {
      checkNums([x, y]);
      lines.push({ op: 'moveTo', args: [x, y] });
    },
    lineTo(x: number, y: number) {
      checkNums([x, y]);
      lines.push({ op: 'lineTo', args: [x, y] });
    },
    rect(x: number, y: number, w: number, h: number) {
      checkNums([x, y, w, h]);
    },
    roundRect(x: number, y: number, w: number, h: number, r: number) {
      checkNums([x, y, w, h, r]);
    },
    quadraticCurveTo(cpx: number, cpy: number, x: number, y: number) {
      checkNums([cpx, cpy, x, y]);
    },
    arc(x: number, y: number, r: number, start: number, end: number) {
      checkNums([x, y, r, start, end]);
      arcs.push({ x, y, r });
    },
    translate(x: number, y: number) {
      checkNums([x, y]);
    },
    rotate(rad: number) {
      checkNums([rad]);
    },
    stroke() {},
    fill() {},
    setLineDash() {},
  } as unknown as CanvasRenderingContext2D;

  return {
    ctx,
    get saveDepth() {
      return saveDepth;
    },
    get maxDepth() {
      return maxDepth;
    },
    get hasNaN() {
      return hasNaN;
    },
    arcs,
    lines,
    coords,
  };
}

describe('animation-helpers: config normalization', () => {
  const allEdgeEffects: EdgeAnimationEffect[] = ['dash-dot', 'dash', 'dot', 'comet', 'pulse', 'grow', 'arrow-flow'];
  const allDirections: EdgeAnimationDirection[] = ['forward', 'reverse', 'bidirectional', 'ping-pong', 'round-trip'];
  const allNodeEffects: NodeAnimationEffect[] = ['pulse', 'ripple', 'breathe', 'shake', 'rotate-ring'];

  it('normalizeEdgeAnimationConfig supports all 7 effects, all 5 directions, boolean true, disabled flag, and rejects invalid inputs', () => {
    expect(normalizeEdgeAnimationConfig(true)).toEqual({ enabled: true });
    expect(normalizeEdgeAnimationConfig(false)).toBeNull();
    expect(normalizeEdgeAnimationConfig(null)).toBeNull();
    expect(normalizeEdgeAnimationConfig(undefined)).toBeNull();
    expect(normalizeEdgeAnimationConfig(42)).toBeNull();
    expect(normalizeEdgeAnimationConfig([])).toBeNull();
    expect(normalizeEdgeAnimationConfig('unknown-effect')).toBeNull();
    expect(normalizeEdgeAnimationConfig({ enabled: false, effect: 'comet' })).toEqual({ enabled: false });

    for (const effect of allEdgeEffects) {
      expect(normalizeEdgeAnimationConfig(effect)).toEqual({ enabled: true, effect });
      const normalized = normalizeEdgeAnimationConfig({ effect, speed: 2.5, packetCount: 3, color: ' #38BDF8 ' });
      expect(normalized).toMatchObject({ enabled: true, effect, speed: 2.5, packetCount: 3, color: '#38BDF8' });
    }

    for (const direction of allDirections) {
      const normalized = normalizeEdgeAnimationConfig({ direction });
      expect(normalized).toMatchObject({ enabled: true, direction });
    }

    const withInvalidFields = normalizeEdgeAnimationConfig({
      effect: 'invalid',
      direction: 'sideways',
      speed: 'fast',
      packetCount: 'many',
      color: '   ',
      reflow: 'yes',
    });
    expect(withInvalidFields).toEqual({
      enabled: true,
      effect: undefined,
      direction: undefined,
      reflow: undefined,
      speed: undefined,
      packetCount: undefined,
      color: undefined,
      order: undefined,
      orderLabel: undefined,
    });
  });

  it('normalizeNodeAnimationConfig supports all 5 effects, disabled flag, and rejects invalid inputs', () => {
    expect(normalizeNodeAnimationConfig(true)).toEqual({ enabled: true });
    expect(normalizeNodeAnimationConfig(false)).toBeNull();
    expect(normalizeNodeAnimationConfig(null)).toBeNull();
    expect(normalizeNodeAnimationConfig([])).toBeNull();
    expect(normalizeNodeAnimationConfig('blink')).toBeNull();
    expect(normalizeNodeAnimationConfig({ enabled: false, effect: 'pulse' })).toEqual({ enabled: false });

    for (const effect of allNodeEffects) {
      expect(normalizeNodeAnimationConfig(effect)).toEqual({ enabled: true, effect });
      const obj = normalizeNodeAnimationConfig({ effect, color: ' #22C55E ', speed: 1.5, intensity: 1.2 });
      expect(obj).toEqual({ enabled: true, effect, color: '#22C55E', speed: 1.5, intensity: 1.2 });
    }

    const withBad = normalizeNodeAnimationConfig({
      effect: 'spin',
      color: '  ',
      speed: '2',
      intensity: null,
    });
    expect(withBad).toEqual({
      enabled: true,
      effect: undefined,
      color: undefined,
      speed: undefined,
      intensity: undefined,
    });
  });

  it('normalizeEdgeOrderLabel parses primitives, named positions, clamped numeric positions, offsets, and prunes empty text', () => {
    expect(normalizeEdgeOrderLabel(null)).toBeNull();
    expect(normalizeEdgeOrderLabel('   ')).toBeNull();
    expect(normalizeEdgeOrderLabel({ text: '' })).toBeNull();
    expect(normalizeEdgeOrderLabel(3)?.text).toBe('3');
    expect(normalizeEdgeOrderLabel({ text: 'A', position: 'start' })?.position).toBe(0.2);
    expect(normalizeEdgeOrderLabel({ text: 'B', position: 'center' })?.position).toBe(0.5);
    expect(normalizeEdgeOrderLabel({ text: 'C', position: 'end' })?.position).toBe(0.8);
    expect(normalizeEdgeOrderLabel({ text: 'D', position: 0 })?.position).toBe(0.06);
    expect(normalizeEdgeOrderLabel({ text: 'E', position: 1 })?.position).toBe(0.94);
    expect(
      normalizeEdgeOrderLabel({
        text: 'F',
        offset: { x: 4, y: -8 },
        shape: 'pill',
        borderWidth: 10,
        fontSize: 40,
        radius: 2,
      })
    ).toMatchObject({
      offset: { x: 4, y: -8 },
      shape: 'pill',
      borderWidth: 4,
      fontSize: 20,
      radius: 7,
    });
  });
});

describe('animation-helpers: resolution precedence & clamping', () => {
  it('resolveEdgeAnimation obeys propConfig > attrRaw > lensFlow > flowAnim precedence and clamps speed/packetCount', () => {
    const flowAnim: FlowAnimationState = {
      active: true,
      currentStep: 0,
      steps: [{ nodeIds: ['a', 'b'], edgeIds: ['e1'] }],
      effect: 'pulse',
      direction: 'reverse',
      speed: 0.5,
      packetCount: 2,
      color: '#111111',
    };

    // propConfig disabled overrides everything
    expect(
      resolveEdgeAnimation({
        edgeId: 'e1',
        propConfig: { enabled: false },
        attrRaw: { enabled: true, effect: 'comet' },
        lensFlow: { enabled: true, color: '#222222' },
        flowAnim,
        isFlowActive: true,
      })
    ).toBeNull();

    // attrRaw disabled overrides lensFlow/flowAnim when no propConfig
    expect(
      resolveEdgeAnimation({
        edgeId: 'e1',
        attrRaw: { enabled: false },
        lensFlow: { enabled: true },
        flowAnim,
        isFlowActive: true,
      })
    ).toBeNull();

    // Full merge from lowest to highest
    const resolved = resolveEdgeAnimation({
      edgeId: 'e1',
      propConfig: { enabled: true, effect: 'comet', speed: 99, packetCount: 99 },
      attrRaw: { enabled: true, effect: 'dash', direction: 'forward', color: '#333333', speed: 2, packetCount: 4 },
      lensFlow: { enabled: true, color: '#222222', speed: 1.5 },
      flowAnim,
      isFlowActive: true,
    });
    expect(resolved).toMatchObject({
      enabled: true,
      effect: 'comet',
      direction: 'forward',
      speed: 6,
      packetCount: 6,
      color: '#333333',
    });

    // Lower clamps
    const clampedLow = resolveEdgeAnimation({
      propConfig: { enabled: true, speed: 0.01, packetCount: 0 },
      isFlowActive: false,
    });
    expect(clampedLow).toMatchObject({ speed: 0.1, packetCount: 1 });

    // lensFlow overrides flowAnim color/speed when no prop/attr
    const lensWins = resolveEdgeAnimation({
      edgeId: 'e1',
      lensFlow: { enabled: true, speed: 3, color: '#00FF00' },
      flowAnim,
      isFlowActive: true,
    });
    expect(lensWins).toMatchObject({
      effect: 'pulse',
      direction: 'reverse',
      speed: 3,
      packetCount: 2,
      color: '#00FF00',
    });
  });

  it('resolveEdgeAnimation derives reflow flag for ping-pong, round-trip, bidirectional, and explicit reflow', () => {
    const base = { isFlowActive: false };
    expect(resolveEdgeAnimation({ ...base, propConfig: { enabled: true, direction: 'ping-pong' } })?.reflow).toBe(true);
    expect(resolveEdgeAnimation({ ...base, propConfig: { enabled: true, direction: 'round-trip' } })?.reflow).toBe(
      true
    );
    expect(
      resolveEdgeAnimation({
        propConfig: { enabled: true, direction: 'bidirectional' },
        flowAnim: { active: true, currentStep: 0, steps: [], reflow: true },
        isFlowActive: true,
      })?.reflow
    ).toBeUndefined();
    expect(
      resolveEdgeAnimation({ ...base, propConfig: { enabled: true, direction: 'bidirectional', reflow: true } })?.reflow
    ).toBe(true);
    expect(
      resolveEdgeAnimation({ ...base, propConfig: { enabled: true, direction: 'ping-pong', reflow: false } })?.reflow
    ).toBeUndefined();
  });

  it('resolveEdgeAnimation enforces orderLabel precedence: prop > attr > step.edgeOrderLabels > step.orderLabel > showEdgeOrder', () => {
    const makeFlow = (
      overrides?: Partial<FlowAnimationState['steps'][number]>,
      showEdgeOrder = true
    ): FlowAnimationState => ({
      active: true,
      currentStep: 0,
      showEdgeOrder,
      steps: [
        {
          nodeIds: ['a', 'b'],
          edgeIds: ['e1'],
          ...overrides,
        },
      ],
    });

    // showEdgeOrder fallback (step index + 1)
    expect(
      resolveEdgeAnimation({ edgeId: 'e1', flowAnim: makeFlow(undefined, true), isFlowActive: true })?.orderLabel?.text
    ).toBe('1');
    // step.orderLabel overrides showEdgeOrder
    expect(
      resolveEdgeAnimation({ edgeId: 'e1', flowAnim: makeFlow({ orderLabel: 'S1' }), isFlowActive: true })?.orderLabel
        ?.text
    ).toBe('S1');
    // step.edgeOrderLabels overrides step.orderLabel
    expect(
      resolveEdgeAnimation({
        edgeId: 'e1',
        flowAnim: makeFlow({ orderLabel: 'S1', edgeOrderLabels: { e1: 'E1' } }),
        isFlowActive: true,
      })?.orderLabel?.text
    ).toBe('E1');
    // attr overrides step.edgeOrderLabels
    expect(
      resolveEdgeAnimation({
        edgeId: 'e1',
        attrRaw: { enabled: true, orderLabel: 'ATTR' },
        flowAnim: makeFlow({ orderLabel: 'S1', edgeOrderLabels: { e1: 'E1' } }),
        isFlowActive: true,
      })?.orderLabel?.text
    ).toBe('ATTR');
    // prop overrides attr
    expect(
      resolveEdgeAnimation({
        edgeId: 'e1',
        propConfig: { enabled: true, orderLabel: 'PROP' },
        attrRaw: { enabled: true, orderLabel: 'ATTR' },
        flowAnim: makeFlow({ orderLabel: 'S1', edgeOrderLabels: { e1: 'E1' } }),
        isFlowActive: true,
      })?.orderLabel?.text
    ).toBe('PROP');
  });

  it('resolveNodeAnimation clamps intensity to [0.3, 2] and speed to [0.1, 6]', () => {
    expect(resolveNodeAnimation({ propConfig: { enabled: false }, isNodeFlowActive: true })).toBeNull();
    expect(
      resolveNodeAnimation({
        propConfig: { enabled: true, effect: 'breathe', intensity: 10, speed: 10 },
        isNodeFlowActive: false,
      })
    ).toEqual({ enabled: true, effect: 'breathe', color: undefined, speed: 6, intensity: 2 });
    expect(
      resolveNodeAnimation({
        attrRaw: { enabled: true, effect: 'shake', intensity: 0.05, speed: 0.01 },
        isNodeFlowActive: false,
      })
    ).toEqual({ enabled: true, effect: 'shake', color: undefined, speed: 0.1, intensity: 0.3 });
  });
});

describe('animation-helpers: math & sampling', () => {
  it('evaluateEasing handles linear, ease-in-out, ease-out, and clamps t', () => {
    expect(evaluateEasing(-1, 'linear')).toBe(0);
    expect(evaluateEasing(2, 'linear')).toBe(1);
    expect(evaluateEasing(0.5, 'linear')).toBe(0.5);
    expect(evaluateEasing(0, 'ease-in-out')).toBe(0);
    expect(evaluateEasing(0.5, 'ease-in-out')).toBeCloseTo(0.5, 6);
    expect(evaluateEasing(0.25, 'ease-in-out')).toBeCloseTo(4 * 0.25 ** 3, 6);
    expect(evaluateEasing(1, 'ease-out')).toBe(1);
    expect(evaluateEasing(0.5, 'ease-out')).toBeCloseTo(1 - 0.5 ** 3, 6);
  });

  it('computeGrowProgress ramps smoothly in [0, 0.82) and holds at 1 in [0.82, 1)', () => {
    expect(computeGrowProgress(0, 1)).toBeCloseTo(0, 6);
    const mid = computeGrowProgress(0.41 / 0.58, 1);
    expect(mid).toBeGreaterThan(0.5);
    expect(mid).toBeLessThan(1);
    expect(computeGrowProgress(0.9 / 0.58, 1)).toBe(1);
    expect(computeGrowProgress(-0.1 / 0.58, 1)).toBe(1);
  });

  it('computeNodeAnimationTransform handles all 5 node effects', () => {
    expect(computeNodeAnimationTransform(null, 1)).toEqual({ offsetX: 0, offsetY: 0, scale: 1 });
    expect(computeNodeAnimationTransform({ enabled: false, effect: 'shake', speed: 1, intensity: 1 }, 1)).toEqual({
      offsetX: 0,
      offsetY: 0,
      scale: 1,
    });
    const breathe = computeNodeAnimationTransform(
      { enabled: true, effect: 'breathe', speed: 1, intensity: 1.5 },
      Math.PI / 2 / 3.6
    );
    expect(breathe.scale).toBeCloseTo(1 + 0.036 * 1.5, 6);
    expect(breathe.offsetX).toBe(0);

    const shake = computeNodeAnimationTransform(
      { enabled: true, effect: 'shake', speed: 1, intensity: 1 },
      Math.PI / 2 / 28
    );
    expect(shake.offsetX).toBeCloseTo(3.2, 6);
    expect(shake.scale).toBe(1);

    for (const staticBody of ['pulse', 'ripple', 'rotate-ring'] as const) {
      expect(computeNodeAnimationTransform({ enabled: true, effect: staticBody, speed: 1, intensity: 1 }, 1.2)).toEqual(
        { offsetX: 0, offsetY: 0, scale: 1 }
      );
    }
  });

  it('samplePartialEdgePolyline handles straight, quadratic bezier, degenerate, and empty inputs', () => {
    expect(samplePartialEdgePolyline(new Float32Array([0, 0]), 0, 0, 1)).toEqual([]);
    expect(samplePartialEdgePolyline(new Float32Array([0, 0, 100, 0]), 0, 0.5, 0.5)).toEqual([]);
    expect(samplePartialEdgePolyline(new Float32Array([5, 5, 5, 5]), 0, 0, 1)).toEqual([]);

    const straight = samplePartialEdgePolyline(new Float32Array([0, 0, 100, 0]), 0, 0.25, 0.75);
    expect(straight[0]![0]).toBeCloseTo(25, 3);
    expect(straight[straight.length - 1]![0]).toBeCloseTo(75, 3);

    const quad = samplePartialEdgePolyline(new Float32Array([0, 0, 50, 80, 100, 0]), 1, 0, 0.5);
    expect(quad.length).toBeGreaterThan(2);
    expect(quad[0]![0]).toBeCloseTo(0, 3);
    expect(quad[quad.length - 1]![0]).toBeCloseTo(50, 1);
  });

  it('sampleEdgePointAndNormalAtT returns unit normal, angle, and handles degenerate segments', () => {
    expect(sampleEdgePointAndNormalAtT(new Float32Array([0, 0]), 0, 0.5)).toBeNull();
    expect(sampleEdgePointAndNormalAtT(new Float32Array([10, 20, 10, 20]), 0, 0.5)).toEqual({
      point: { x: 10, y: 20 },
      normal: { x: 0, y: -1 },
      angle: 0,
    });

    const straight = sampleEdgePointAndNormalAtT(new Float32Array([0, 0, 100, 0]), 0, 0.5)!;
    expect(straight.point.x).toBeCloseTo(50, 4);
    expect(straight.point.y).toBeCloseTo(0, 4);
    expect(straight.normal.x).toBeCloseTo(0, 4);
    expect(straight.normal.y).toBeCloseTo(1, 4);
    expect(straight.angle).toBeCloseTo(0, 4);

    const quad = sampleEdgePointAndNormalAtT(new Float32Array([0, 0, 50, 100, 100, 0]), 1, 0.5)!;
    expect(Math.hypot(quad.normal.x, quad.normal.y)).toBeCloseTo(1, 4);
    expect(quad.point.x).toBeCloseTo(50, 1);
    expect(quad.point.y).toBeCloseTo(50, 1);
  });
});

describe('animation-helpers: renderEdgeAnimationEffect', () => {
  const allEffects: EdgeAnimationEffect[] = ['dash-dot', 'dash', 'dot', 'comet', 'pulse', 'grow', 'arrow-flow'];
  const directions: EdgeAnimationDirection[] = ['forward', 'reverse', 'bidirectional', 'ping-pong'];
  const pts = new Float32Array([0, 0, 200, 0]);

  it('renders every effect × direction combination without NaN coords and with balanced save/restore', () => {
    for (const effect of allEffects) {
      for (const direction of directions) {
        const tracker = createTrackingCanvasCtx();
        const anim: ResolvedEdgeAnimation = {
          enabled: true,
          effect,
          direction,
          reflow: direction === 'ping-pong',
          speed: 1,
          packetCount: 2,
        };
        const trace = () => {
          tracker.ctx.beginPath();
          tracker.ctx.moveTo(0, 0);
          tracker.ctx.lineTo(200, 0);
        };
        renderEdgeAnimationEffect(tracker.ctx, pts, 0, anim, '#38BDF8', 0.42, trace, {
          arrowTarget: 'triangle',
          arrowSource: 'vee',
          arrowSize: 10,
        });
        expect(tracker.hasNaN, `${effect}/${direction} produced NaN`).toBe(false);
        expect(tracker.saveDepth, `${effect}/${direction} unbalanced save/restore`).toBe(0);
      }
    }
  });

  it('keeps ping-pong position continuous across roundCycle ≈ 0.99 vs 1.01', () => {
    const phaseAt = (roundCycle: number) => roundCycle / 0.58;
    const samplePrimaryHeadX = (effect: EdgeAnimationEffect, roundCycle: number) => {
      const tracker = createTrackingCanvasCtx();
      const anim: ResolvedEdgeAnimation = {
        enabled: true,
        effect,
        direction: 'ping-pong',
        reflow: true,
        speed: 1,
        packetCount: 1,
      };
      renderEdgeAnimationEffect(tracker.ctx, pts, 0, anim, '#F97316', phaseAt(roundCycle), () => {
        tracker.ctx.beginPath();
        tracker.ctx.moveTo(0, 0);
        tracker.ctx.lineTo(200, 0);
      });
      expect(tracker.hasNaN).toBe(false);
      expect(tracker.saveDepth).toBe(0);
      return tracker.arcs[tracker.arcs.length - 1]?.x ?? NaN;
    };

    // At 0.99 forward packet is near 0.99*200 = 198; at 1.01 return packet reverses from 1 - 0.01 = 0.99 -> 198
    const dotBefore = samplePrimaryHeadX('dot', 0.99);
    const dotAfter = samplePrimaryHeadX('dot', 1.01);
    expect(Math.abs(dotBefore - dotAfter)).toBeLessThan(1e-3);

    const cometBefore = samplePrimaryHeadX('comet', 0.99);
    const cometAfter = samplePrimaryHeadX('comet', 1.01);
    expect(Math.abs(cometBefore - cometAfter)).toBeLessThan(1e-3);
  });
});

describe('edge-labels: collectEdgeLabels', () => {
  it('prefers non-empty attrs.labels list, merges base labelStyle and rotation patches, and prunes empty entries', () => {
    const items = collectEdgeLabels(
      {
        labelStyle: { color: '#111', fontSize: 12 },
        labels: [
          { text: '   ' },
          null,
          { text: 'Primary', position: 'start', offset: { x: 2, y: -3 }, autoRotate: true, style: { fontSize: 14 } },
          { text: 'Secondary', position: 2, rotation: 15 },
        ],
      },
      'Fallback',
      { t: 0.4, offset: 6 }
    );

    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      text: 'Primary',
      position: 0.16,
      offset: { x: 2, y: -3 },
      style: { color: '#111', fontSize: 14, autoRotate: true },
    });
    expect(items[1]).toEqual({
      text: 'Secondary',
      position: 0.96,
      offset: 6,
      style: { color: '#111', fontSize: 12, rotation: 15 },
    });
  });

  it('collects sourceLabel/startLabel, fallbackText, secondaryLabel/subLabel, targetLabel/endLabel shortcuts and prunes whitespace', () => {
    const items = collectEdgeLabels(
      {
        labelStyle: { background: '#000' },
        sourceLabel: { text: 'Gi0/1', offset: { x: 0, y: -6 }, style: { color: '#fff' } },
        startLabel: 'IgnoredStart',
        secondaryLabel: '10Gbps',
        endLabel: 'Gi0/2',
      },
      'Main',
      { t: 0.5, offset: 2 }
    );

    expect(items.map((i) => i.text)).toEqual(['Gi0/1', 'Main', '10Gbps', 'Gi0/2']);
    expect(items[0]).toMatchObject({
      position: 0.18,
      offset: { x: 0, y: -6 },
      style: { background: '#000', color: '#fff' },
    });
    expect(items[1]).toMatchObject({ position: 0.5, offset: -8, style: { background: '#000' } });
    expect(items[2]).toMatchObject({ position: 0.5, offset: 16, style: { background: '#000' } });
    expect(items[3]).toMatchObject({ position: 0.82, offset: undefined, style: { background: '#000' } });

    // Empty labels list falls back to shortcuts
    const fallbackItems = collectEdgeLabels({ labels: [{ text: '  ' }], startLabel: '  ', subLabel: 'Sub' }, '');
    expect(fallbackItems.map((i) => i.text)).toEqual(['Sub']);
  });
});
