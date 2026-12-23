import { describe, expect, it } from 'vitest';
import {
  layoutNodeBadges,
  normalizeAttrBadges,
  resolveEffectiveDirection,
  resolveEffectivePlacement,
  type BadgeLayoutInput,
} from '../badge-layout';
import { resolveNodeBadgeHitBoxes } from '../template-edge-and-badges';
import { evaluateNodeTemplate } from '../template-runtime';
import { createTopoEngine, type NodeTemplateDefinition } from '@nova-cbb/topo-core';

const TEST_NODE_TEMPLATE: NodeTemplateDefinition = {
  type: 'device-card',
  size: { width: 160, height: 60 },
  shape: 'round-rect',
  primitives: [
    {
      kind: 'rect',
      id: 'bg',
      box: { x: 0, y: 0, w: '100%', h: '100%' },
      fill: { token: 'color.node.surface' },
    },
    {
      kind: 'badge',
      id: 'alarm',
      anchor: 'top-right',
      text: { bind: 'attrs.alarmCount', fallback: '' },
      fill: { token: 'color.level.critical' },
    },
  ],
};

describe('badge-layout', () => {
  const bounds = { x: 100, y: 100, width: 160, height: 60 };

  it('resolves placement and direction defaults for side and corner anchors', () => {
    expect(resolveEffectivePlacement('top-right', undefined)).toBe('inside');
    expect(resolveEffectivePlacement('left-top', undefined)).toBe('outside');
    expect(resolveEffectivePlacement('right', undefined)).toBe('outside');
    expect(resolveEffectivePlacement('left-top', 'inside')).toBe('inside');

    expect(resolveEffectiveDirection('top-right', undefined)).toBe('row');
    expect(resolveEffectiveDirection('left', undefined)).toBe('column');
    expect(resolveEffectiveDirection('right-bottom', undefined)).toBe('column');
    expect(resolveEffectiveDirection('left', 'row')).toBe('row');
  });

  it('stacks multiple badges on the same anchor without overlap', () => {
    const dummyRgba = [1, 0, 0, 1] as const;
    const inputs: BadgeLayoutInput[] = [
      {
        id: 'b1',
        anchor: 'left-top',
        text: '1',
        radius: 9,
        placement: 'outside',
        direction: 'row',
        gap: 4,
        fill: '#f00',
        fillRgba: dummyRgba,
        textColor: '#fff',
      },
      {
        id: 'b2',
        anchor: 'left-top',
        text: '2',
        radius: 9,
        placement: 'outside',
        direction: 'row',
        gap: 4,
        fill: '#f00',
        fillRgba: dummyRgba,
        textColor: '#fff',
      },
    ];
    const laidOut = layoutNodeBadges(bounds, inputs);
    expect(laidOut).toHaveLength(2);
    expect(laidOut[0]!.cx).toBeLessThan(bounds.x);
    expect(laidOut[1]!.cx).toBeLessThan(laidOut[0]!.cx);
    expect(laidOut[0]!.cx - laidOut[1]!.cx).toBeGreaterThanOrEqual(18);
  });

  it('supports rounded/pill/square shapes, tight margin, custom styles, and arbitrary badge count', () => {
    const normalized = normalizeAttrBadges([
      {
        id: 'tag',
        text: 'PRO',
        anchor: 'right',
        shape: 'pill',
        placement: 'outside',
        margin: 0,
        fill: '#10B981',
        stroke: '#047857',
        strokeWidth: 1.5,
        fontSize: 11,
        opacity: 0.9,
      },
      { id: 'icon-only', icon: 'shield', anchor: 'left-top', placement: 'outside', margin: 2 },
      { text: '' },
    ]);
    expect(normalized).toHaveLength(2);
    expect(normalized[0]!.shape).toBe('pill');
    expect(normalized[0]!.margin).toBe(0);
    expect(normalized[0]!.stroke).toBe('#047857');
    expect(normalized[1]!.icon).toBe('shield');

    const dummyRgba = [0.06, 0.72, 0.5, 1] as const;
    const laidOut = layoutNodeBadges(bounds, [
      {
        id: normalized[0]!.id,
        anchor: normalized[0]!.anchor ?? 'right',
        placement: normalized[0]!.placement,
        margin: normalized[0]!.margin,
        shape: normalized[0]!.shape,
        radius: 9,
        text: normalized[0]!.text ?? '',
        fill: normalized[0]!.fill ?? '#10B981',
        fillRgba: dummyRgba,
        textColor: '#fff',
        stroke: normalized[0]!.stroke,
        strokeWidth: normalized[0]!.strokeWidth,
        fontSize: normalized[0]!.fontSize,
        opacity: normalized[0]!.opacity,
      },
    ]);
    expect(laidOut[0]!.width).toBeGreaterThan(18);
    expect(laidOut[0]!.cx - laidOut[0]!.width * 0.5).toBeCloseTo(bounds.x + bounds.width, 2);
    expect(laidOut[0]!.stroke).toBe('#047857');
    expect(laidOut[0]!.opacity).toBe(0.9);
  });

  it('keeps evaluateNodeTemplate badges and resolveNodeBadgeHitBoxes 1-to-1 aligned', () => {
    const engine = createTopoEngine({ theme: 'dark' });
    const theme = engine.theme.getCurrent();
    const node = {
      id: 'n1',
      type: 'device-card',
      label: 'Router-01',
      attrs: {
        alarmCount: 3,
        badges: [
          { id: 'ext-1', text: 'A', anchor: 'left-top', placement: 'outside' },
          { id: 'ext-2', text: 'ERR', anchor: 'right', shape: 'pill', placement: 'outside' },
        ],
      } as unknown as import('@nova-cbb/topo-core').Attrs,
    };
    const evaluated = evaluateNodeTemplate({
      node,
      center: [bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.5],
      template: TEST_NODE_TEMPLATE,
      theme,
      zoom: 1,
      sizeOverride: { width: bounds.width, height: bounds.height },
    });
    const evalBadges = evaluated.primitives.filter((p) => p.kind === 'badge');
    const hitBoxes = resolveNodeBadgeHitBoxes({
      node,
      bounds,
      template: TEST_NODE_TEMPLATE,
      theme,
      zoom: 1,
    });
    expect(hitBoxes.length).toBe(evalBadges.length);
    for (let i = 0; i < evalBadges.length; i++) {
      const eb = evalBadges[i]!;
      const hb = hitBoxes[i]!;
      if (eb.kind !== 'badge') continue;
      expect(hb.id).toBe(eb.id);
      const cx = hb.bounds.x + hb.bounds.width * 0.5;
      const cy = hb.bounds.y + hb.bounds.height * 0.5;
      expect(cx).toBeCloseTo(eb.cx, 3);
      expect(cy).toBeCloseTo(eb.cy, 3);
    }
  });
});
