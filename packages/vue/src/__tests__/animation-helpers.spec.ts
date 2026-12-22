import { describe, expect, it } from 'vitest';
import {
  computeGrowProgress,
  computeNodeAnimationTransform,
  evaluateEasing,
  normalizeEdgeAnimationConfig,
  normalizeNodeAnimationConfig,
  resolveEdgeAnimation,
  resolveNodeAnimation,
  samplePartialEdgePolyline,
} from '@nova-cbb/topo-canvas';

describe('animation-helpers', () => {
  it('normalizes shorthand and object edge animation configs', () => {
    expect(normalizeEdgeAnimationConfig(true)).toEqual({ enabled: true });
    expect(normalizeEdgeAnimationConfig('comet')).toEqual({ enabled: true, effect: 'comet' });
    expect(normalizeEdgeAnimationConfig('unknown-effect')).toBeNull();
    expect(normalizeEdgeAnimationConfig({ enabled: false, effect: 'dash' })).toEqual({ enabled: false });
    expect(
      normalizeEdgeAnimationConfig({
        effect: 'dot',
        direction: 'bidirectional',
        speed: 2,
        packetCount: 3,
        color: '#22c55e',
      })
    ).toEqual({
      enabled: true,
      effect: 'dot',
      direction: 'bidirectional',
      speed: 2,
      packetCount: 3,
      color: '#22c55e',
    });
  });

  it('resolves edge animation precedence and clamps numeric bounds', () => {
    const resolved = resolveEdgeAnimation({
      propConfig: { effect: 'comet', speed: 99, packetCount: 12 },
      attrRaw: { effect: 'dash', direction: 'reverse', speed: 0.5, color: '#f43f5e' },
      lensFlow: { enabled: true, speed: 1.5, color: '#38bdf8' },
      flowAnim: { active: true, steps: [], currentStep: -1, color: '#f59e0b' },
      isFlowActive: true,
    });
    expect(resolved).toEqual({
      enabled: true,
      effect: 'comet',
      direction: 'reverse',
      speed: 6,
      packetCount: 6,
      color: '#f43f5e',
    });

    // Explicit prop disable overrides attrs/flow
    expect(
      resolveEdgeAnimation({
        propConfig: { enabled: false },
        attrRaw: { effect: 'comet' },
        flowAnim: { active: true, steps: [], currentStep: -1 },
        isFlowActive: true,
      })
    ).toBeNull();
  });

  it('normalizes and resolves node animation configs with precedence', () => {
    expect(normalizeNodeAnimationConfig('ripple')).toEqual({ enabled: true, effect: 'ripple' });
    expect(normalizeNodeAnimationConfig({ enabled: false })).toEqual({ enabled: false });

    const resolved = resolveNodeAnimation({
      propConfig: { effect: 'rotate-ring', speed: 1.5 },
      attrRaw: { effect: 'shake', color: '#ef4444', intensity: 1.4 },
      flowAnim: { active: true, steps: [], currentStep: 0, nodeEffect: 'pulse' },
      isNodeFlowActive: true,
    });
    expect(resolved).toEqual({
      enabled: true,
      effect: 'rotate-ring',
      color: '#ef4444',
      speed: 1.5,
      intensity: 1.4,
    });
  });

  it('computes node transforms for breathe and shake while keeping others identity', () => {
    const breathe = computeNodeAnimationTransform(
      { enabled: true, effect: 'breathe', speed: 1, intensity: 1 },
      Math.PI / (2 * 3.6)
    );
    expect(breathe.scale).toBeCloseTo(1.036, 3);
    expect(breathe.offsetX).toBe(0);

    const shake = computeNodeAnimationTransform(
      { enabled: true, effect: 'shake', speed: 1, intensity: 1 },
      Math.PI / (2 * 28)
    );
    expect(shake.offsetX).toBeCloseTo(3.2, 3);
    expect(shake.scale).toBe(1);

    const ripple = computeNodeAnimationTransform(
      { enabled: true, effect: 'ripple', speed: 1, intensity: 1 },
      1.2
    );
    expect(ripple).toEqual({ offsetX: 0, offsetY: 0, scale: 1 });
  });

  it('evaluates viewport easing curves accurately', () => {
    expect(evaluateEasing(0, 'linear')).toBe(0);
    expect(evaluateEasing(0.5, 'linear')).toBe(0.5);
    expect(evaluateEasing(1, 'linear')).toBe(1);

    expect(evaluateEasing(0, 'ease-out')).toBe(0);
    expect(evaluateEasing(0.5, 'ease-out')).toBeGreaterThan(0.5);
    expect(evaluateEasing(1, 'ease-out')).toBe(1);

    expect(evaluateEasing(0, 'ease-in-out')).toBe(0);
    expect(evaluateEasing(0.5, 'ease-in-out')).toBeCloseTo(0.5, 5);
    expect(evaluateEasing(1, 'ease-in-out')).toBe(1);

    // Clamps out-of-range inputs
    expect(evaluateEasing(-0.5, 'ease-out')).toBe(0);
    expect(evaluateEasing(1.5, 'ease-out')).toBe(1);
  });

  it('supports grow edge animation progress and partial polyline sampling', () => {
    expect(normalizeEdgeAnimationConfig('grow')).toEqual({ enabled: true, effect: 'grow' });
    expect(computeGrowProgress(0, 1)).toBeCloseTo(0, 5);
    expect(computeGrowProgress(0.5, 1)).toBeGreaterThan(0.3);
    expect(computeGrowProgress(0.5, 1)).toBeLessThan(1);
    expect(computeGrowProgress(0.9 / 0.58, 1)).toBe(1);

    const straight = new Float32Array([0, 0, 100, 0]);
    const half = samplePartialEdgePolyline(straight, 0, 0, 0.5);
    expect(half.length).toBeGreaterThanOrEqual(2);
    expect(half[0]).toEqual([0, 0]);
    expect(half[half.length - 1]![0]).toBeCloseTo(50, 3);
    expect(half[half.length - 1]![1]).toBeCloseTo(0, 3);

    const curve = new Float32Array([0, 0, 50, 100, 100, 0]);
    const curveHalf = samplePartialEdgePolyline(curve, 1, 0, 0.5);
    expect(curveHalf.length).toBeGreaterThan(2);
    expect(curveHalf[curveHalf.length - 1]![0]).toBeCloseTo(50, 1);
    expect(curveHalf[curveHalf.length - 1]![1]).toBeGreaterThan(40);
  });
});
