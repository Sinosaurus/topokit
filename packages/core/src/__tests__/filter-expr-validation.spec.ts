import { describe, expect, it } from 'vitest';
import { assertSafeRegex, evaluateFilterExpr } from '../index';

describe('evaluateFilterExpr & assertSafeRegex', () => {
  const target = {
    id: 'n1',
    type: 'router',
    label: 'Core-Router-01',
    attrs: {
      tier: 'core',
      cpu: 72,
      tags: ['prod', 'edge'],
      meta: { region: 'cn-east' },
    },
  };

  it('evaluates comparison, logical, string, membership, and context operators', () => {
    expect(evaluateFilterExpr({ op: 'eq', path: 'attrs.tier', value: 'core' }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'ne', path: 'attrs.tier', value: 'access' }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'in', path: 'attrs.tier', values: ['core', 'agg'] }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'nin', path: 'attrs.tier', values: ['access'] }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'gt', path: 'attrs.cpu', value: 70 }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'gte', path: 'attrs.cpu', value: 72 }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'lt', path: 'attrs.cpu', value: 80 }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'lte', path: 'attrs.cpu', value: 72 }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'range', path: 'attrs.cpu', min: 50, max: 90 }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'range', path: 'attrs.cpu', min: 80, max: 90 }, target)).toBe(false);
    expect(evaluateFilterExpr({ op: 'exists', path: 'attrs.meta.region' }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'exists', path: 'attrs.missing' }, target)).toBe(false);
    expect(evaluateFilterExpr({ op: 'contains', path: 'label', value: 'router', caseInsensitive: true }, target)).toBe(
      true
    );
    expect(evaluateFilterExpr({ op: 'startsWith', path: 'label', value: 'core', caseInsensitive: true }, target)).toBe(
      true
    );
    expect(evaluateFilterExpr({ op: 'regex', path: 'label', pattern: '^Core-\\w+-\\d+$' }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'type', values: ['router', 'switch'] }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'kind', value: 'node' }, target, { kind: 'node' })).toBe(true);
    expect(evaluateFilterExpr({ op: 'inZone', zoneKeys: ['prod'] }, target, { zoneKey: 'prod' })).toBe(true);
    expect(
      evaluateFilterExpr({ op: 'inGroup', groupIds: ['g-parent'], deep: true }, target, {
        groupAncestors: new Set(['g-parent']),
      })
    ).toBe(true);
    expect(
      evaluateFilterExpr(
        {
          op: 'and',
          args: [
            { op: 'or', args: [{ op: 'eq', path: 'attrs.tier', value: 'core' }] },
            { op: 'not', arg: { op: 'eq', path: 'attrs.tier', value: 'access' } },
          ],
        },
        target
      )
    ).toBe(true);
  });

  it('assertSafeRegex accepts safe patterns and rejects nested quantifiers or oversized patterns', () => {
    expect(assertSafeRegex('^node-[0-9]+$', 'i').test('NODE-12')).toBe(true);
    expect(() => assertSafeRegex('(a+)+')).toThrow(/E_SEMANTIC/);
    expect(() => assertSafeRegex('a'.repeat(300))).toThrow(/E_SEMANTIC/);
  });
});
