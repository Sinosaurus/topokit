import { describe, expect, it } from 'vitest';
import { createTopoEngine, type TopoDocument } from '@kaiyangjs/core';
import { createMinimalDocument } from '@kaiyangjs/testing';
import {
  assertSafeRegex,
  buildDynamicLegend,
  compileNodeFilterClauses,
  createLegendFilterPlugin,
  evaluateTopologyFilter,
  SafeRegexFilterExecutor,
} from '../index';

function makeDoc(overrides?: Partial<TopoDocument>): TopoDocument {
  return createMinimalDocument(overrides);
}

describe('legend-filter comprehensive unit suite', () => {
  describe('assertSafeRegex', () => {
    it('allows safe literals, character classes with quantifiers, and escaped metacharacters', () => {
      expect(assertSafeRegex('core-router').test('core-router-01')).toBe(true);
      expect(assertSafeRegex('([+])').test('+')).toBe(true);
      expect(assertSafeRegex('[a-z*+]+').test('abc*+')).toBe(true);
      expect(assertSafeRegex('^\\+86-[0-9]{4,}$').test('+86-1234')).toBe(true);
      expect(assertSafeRegex('(foo|bar)+').test('foobar')).toBe(true);
    });

    it('rejects nested quantifiers, overlapping alternating quantifiers, syntax errors, and overly long patterns', () => {
      expect(() => assertSafeRegex('(a+)+')).toThrow(/E_SEMANTIC/);
      expect(() => assertSafeRegex('([a-z]*)*')).toThrow(/E_SEMANTIC/);
      expect(() => assertSafeRegex('((a)+)+')).toThrow(/E_SEMANTIC/);
      expect(() => assertSafeRegex('(a|a)+')).toThrow(/E_SEMANTIC/);
      expect(() => assertSafeRegex('(a|aa)*')).toThrow(/E_SEMANTIC/);
      expect(() => assertSafeRegex('(a|)+')).toThrow(/E_SEMANTIC/);
      expect(() => assertSafeRegex('a'.repeat(257))).toThrow(/E_SEMANTIC/);
      expect(() => assertSafeRegex('[unclosed')).toThrow(SyntaxError);
    });
  });

  describe('buildDynamicLegend', () => {
    it('returns empty list for an empty graph with no encodings', () => {
      expect(buildDynamicLegend(makeDoc())).toEqual([]);
    });

    it('tallies multiple categorical channels in one pass including numeric, boolean, and missing/null attrs', () => {
      const doc = makeDoc({
        styles: {
          classes: [],
          classAssignments: {},
          overrides: {},
          encodings: [
            {
              id: 'enc-multi',
              appliesTo: 'node',
              priority: 1,
              channels: {
                fill: {
                  kind: 'categorical',
                  path: 'attrs.tier',
                  mapping: {
                    '1': { literal: '#ef4444' },
                    '2': { token: 'color.accent' },
                  },
                },
                stroke: {
                  kind: 'categorical',
                  path: 'attrs.managed',
                  mapping: {
                    true: { literal: '#10b981' },
                    false: { literal: '#64748b' },
                  },
                },
              },
            },
          ],
        },
        graph: {
          attrsPolicy: 'collab',
          nodes: [
            { id: 'n1', type: 'card', label: 'A', groupId: null, attrs: { tier: 1, managed: true } },
            { id: 'n2', type: 'card', label: 'B', groupId: null, attrs: { tier: 1, managed: false } },
            { id: 'n3', type: 'card', label: 'C', groupId: null, attrs: { tier: 2, managed: true } },
            { id: 'n4', type: 'card', label: 'D', groupId: null, attrs: { tier: null } },
            { id: 'n5', type: 'card', label: 'E', groupId: null, attrs: {} },
          ],
          edges: [
            { id: 'e1', type: 'fiber', source: 'n1', target: 'n2', directed: false, attrs: {} },
            { id: 'e2', type: 'copper', source: 'n2', target: 'n3', directed: true, attrs: {} },
            { id: 'e3', type: 'fiber', source: 'n3', target: 'n4', directed: false, attrs: {} },
          ],
        },
      });

      const legend = buildDynamicLegend(doc, {
        labels: { 'node:attrs.tier:1': 'Tier One', copper: 'Copper Link' },
        resolveLabel: (item) => (item.key === 'edge:type:fiber' ? 'Fiber Optic' : undefined),
      });

      const byKey = new Map(legend.map((it) => [it.key, it]));
      expect(byKey.get('node:attrs.tier:1')).toMatchObject({ count: 2, label: 'Tier One', tokenOrColor: '#ef4444' });
      expect(byKey.get('node:attrs.tier:2')).toMatchObject({ count: 1, label: '2', tokenOrColor: 'color.accent' });
      expect(byKey.get('node:attrs.managed:true')).toMatchObject({ count: 2 });
      expect(byKey.get('node:attrs.managed:false')).toMatchObject({ count: 1 });
      expect(byKey.get('edge:type:fiber')).toMatchObject({ count: 2, label: 'Fiber Optic' });
      expect(byKey.get('edge:type:copper')).toMatchObject({ count: 1, label: 'Copper Link' });
    });
  });

  describe('evaluateTopologyFilter & compileNodeFilterClauses', () => {
    it('handles disabled legend keys containing colons (IPv6, MAC, host:port) and edge type disabling', () => {
      const doc = makeDoc({
        styles: {
          classes: [],
          classAssignments: {},
          overrides: {},
          encodings: [
            {
              id: 'enc-addr',
              appliesTo: 'node',
              priority: 1,
              channels: {
                fill: {
                  kind: 'categorical',
                  path: 'attrs.ipv6',
                  mapping: { '2001:db8::1': { literal: '#f00' }, '2001:db8::2': { literal: '#0f0' } },
                },
                stroke: {
                  kind: 'categorical',
                  path: 'attrs.mac',
                  mapping: { '00:11:22:33:44:55': { literal: '#00f' } },
                },
                'primitive.body.shape': {
                  kind: 'categorical',
                  path: 'attrs.endpoint',
                  mapping: { 'gw.local:8443': { literal: 'rect' } },
                },
              },
            },
          ],
        },
        graph: {
          attrsPolicy: 'collab',
          nodes: [
            { id: 'n1', type: 'card', label: 'A', groupId: null, attrs: { ipv6: '2001:db8::1' } },
            { id: 'n2', type: 'card', label: 'B', groupId: null, attrs: { mac: '00:11:22:33:44:55' } },
            { id: 'n3', type: 'card', label: 'C', groupId: null, attrs: { endpoint: 'gw.local:8443' } },
            { id: 'n4', type: 'card', label: 'D', groupId: null, attrs: { ipv6: '2001:db8::2' } },
          ],
          edges: [
            { id: 'e-ok', type: 'keep', source: 'n3', target: 'n4', directed: false, attrs: {} },
            { id: 'e-blk', type: 'drop', source: 'n3', target: 'n4', directed: false, attrs: {} },
          ],
        },
      });

      const res = evaluateTopologyFilter(doc, {
        disabledLegendKeys: new Set([
          'node:attrs.ipv6:2001:db8::1',
          'node:attrs.mac:00:11:22:33:44:55',
          'node:attrs.endpoint:gw.local:8443',
          'edge:type:drop',
        ]),
        unmatchedBehavior: 'hide',
      });
      expect(Array.from(res.hiddenNodes).sort()).toEqual(['n1', 'n2', 'n3']);
      expect(Array.from(res.matchedNodes)).toEqual(['n4']);
      expect(res.hiddenEdges.has('e-blk')).toBe(true);
      expect(res.hiddenEdges.has('e-ok')).toBe(true);
    });

    it('evaluates eq, neq, contains, startsWith, gt, lt, in, keyword, dim vs hide, and regex separation', () => {
      const doc = makeDoc({
        graph: {
          attrsPolicy: 'collab',
          nodes: [
            { id: 'n1', type: 'router', label: 'Core-Alpha', groupId: null, attrs: { cpu: 85, zone: 'dmz' } },
            { id: 'n2', type: 'switch', label: 'Agg-Beta', groupId: null, attrs: { cpu: 45, zone: 'lan' } },
            { id: 'n3', type: 'server', label: 'App-Gamma', groupId: null, attrs: { cpu: 15, zone: 'lan' } },
          ],
          edges: [
            { id: 'e12', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} },
            { id: 'e23', type: 'link', source: 'n2', target: 'n3', directed: true, attrs: {} },
          ],
        },
      });

      const compiled = compileNodeFilterClauses([
        { path: 'type', op: 'neq', value: 'server' },
        { path: 'label', op: 'contains', value: 'a' },
        { path: 'label', op: 'startsWith', value: 'core' },
        { path: 'attrs.cpu', op: 'gt', value: 50 },
        { path: 'attrs.cpu', op: 'lt', value: 90 },
        { path: 'attrs.zone', op: 'in', value: ['dmz', 'edge'] },
        { path: 'label', op: 'regex', value: '^Core-' },
      ]);
      expect(compiled.regexClauses).toHaveLength(1);
      expect(compiled.syncPredicate(doc.graph.nodes[0]!)).toBe(true);
      expect(compiled.syncPredicate(doc.graph.nodes[1]!)).toBe(false);
      expect(compiled.syncPredicate(doc.graph.nodes[2]!)).toBe(false);

      const dimRes = evaluateTopologyFilter(doc, {
        clauses: [{ path: 'attrs.zone', op: 'eq', value: 'dmz' }],
        keyword: 'alpha',
        unmatchedBehavior: 'dim',
      });
      expect(Array.from(dimRes.matchedNodes)).toEqual(['n1']);
      expect(Array.from(dimRes.dimmedNodes).sort()).toEqual(['n2', 'n3']);
      expect(dimRes.hiddenNodes.size).toBe(0);
      expect(Array.from(dimRes.dimmedEdges).sort()).toEqual(['e12', 'e23']);

      const keepNbr = evaluateTopologyFilter(doc, {
        clauses: [{ path: 'attrs.zone', op: 'eq', value: 'dmz' }],
        keepNeighbors: 2,
        unmatchedBehavior: 'hide',
      });
      expect(Array.from(keepNbr.matchedNodes).sort()).toEqual(['n1', 'n2', 'n3']);
      expect(Array.from(keepNbr.matchedEdges).sort()).toEqual(['e12', 'e23']);
    });

    it('registers legend.build command via createLegendFilterPlugin and executes regex worker with candidate filter', async () => {
      const doc = makeDoc({
        graph: {
          attrsPolicy: 'collab',
          nodes: [
            { id: 'n1', type: 'card', label: 'web-01', groupId: null, attrs: {} },
            { id: 'n2', type: 'card', label: 'web-02', groupId: null, attrs: {} },
            { id: 'n3', type: 'card', label: 'db-01', groupId: null, attrs: {} },
          ],
          edges: [{ id: 'e1', type: 'tcp', source: 'n1', target: 'n3', directed: true, attrs: {} }],
        },
      });
      const engine = createTopoEngine({ plugins: [createLegendFilterPlugin()] });
      engine.load(doc);
      const legend = engine.plugins.executeCommand<undefined, ReturnType<typeof buildDynamicLegend>>(
        'legend.build',
        undefined
      );
      expect(legend).toHaveLength(1);
      expect(legend[0]!.key).toBe('edge:type:tcp');
      engine.dispose();

      const exec = new SafeRegexFilterExecutor(() => ({
        execute: async ({ pattern, flags, candidates }) => {
          const re = new RegExp(pattern, flags);
          return candidates.filter((c) => re.test(c.text)).map((c) => c.id);
        },
        terminate: () => {},
      }));
      const match = await exec.evaluateClause(
        doc,
        { path: 'label', op: 'regex', value: '^web-' },
        new Set(['n1', 'n3'])
      );
      expect(match.timedOut).toBe(false);
      expect(Array.from(match.matchedIds)).toEqual(['n1']);
      exec.dispose();
    });
  });
});
