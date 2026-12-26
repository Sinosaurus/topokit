import { describe, expect, it } from 'vitest';
import { createMinimalDocument } from '@kaiyangjs/testing';
import { assertSafeRegex, compileNodeFilterClauses, evaluateTopologyFilter, SafeRegexFilterExecutor } from '../index';

describe('@kaiyangjs/plugin-legend-filter 安全编译、ReDoS 50ms 超时与 N 跳邻域保留 (V-08)', () => {
  it('assertSafeRegex 拦截嵌套量词与超长正则，放行安全正则', () => {
    expect(() => assertSafeRegex('(a+)+')).toThrow('E_SEMANTIC');
    expect(() => assertSafeRegex('([a-z]*)*')).toThrow('E_SEMANTIC');
    expect(() => assertSafeRegex('a'.repeat(257))).toThrow('E_SEMANTIC');
    expect(assertSafeRegex('^core-[0-9]+$', 'i').test('CORE-01')).toBe(true);
  });

  it('SafeRegexFilterExecutor 在超时 50ms 时自动 terminate() 重建并上报 E_SEMANTIC', async () => {
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          { id: 'n1', type: 'card', label: 'alpha-1', groupId: null, attrs: {} },
          { id: 'n2', type: 'card', label: 'beta-2', groupId: null, attrs: {} },
        ],
        edges: [],
      },
    });

    let callIndex = 0;
    const executor = new SafeRegexFilterExecutor(() => {
      const idx = ++callIndex;
      return {
        execute: async (input) => {
          if (idx === 1) {
            // 模拟灾难性回溯卡死超过超时阈值
            await new Promise<void>((resolve) => {
              (globalThis as unknown as { setTimeout: (cb: () => void, ms: number) => void }).setTimeout(resolve, 120);
            });
            return [];
          }
          const re = new RegExp(input.pattern, input.flags);
          return input.candidates.filter((c) => re.test(c.text)).map((c) => c.id);
        },
        terminate: () => {},
      };
    }, 30);

    // 第一次触发 30ms 硬超时熔断并销毁 Worker
    const timedOutRes = await executor.evaluateClause(doc, {
      path: 'label',
      op: 'regex',
      value: '(a|a)',
    });
    expect(timedOutRes.timedOut).toBe(true);
    expect(timedOutRes.errorCode).toBe('E_SEMANTIC');
    expect(executor.terminatedWorkers).toBe(1);

    // 第二次自动重建新 Worker 并正常返回匹配结果
    const okRes = await executor.evaluateClause(doc, {
      path: 'label',
      op: 'regex',
      value: '^alpha-',
    });
    expect(okRes.timedOut).toBe(false);
    expect(Array.from(okRes.matchedIds)).toEqual(['n1']);
    executor.dispose();
  });

  it('支持结构化编译子句、keepNeighbors N 跳邻域保留与 edgePolicy', () => {
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          { id: 'n1', type: 'card', label: 'Core', groupId: null, attrs: { cpu: 92 } },
          { id: 'n2', type: 'card', label: 'Agg', groupId: null, attrs: { cpu: 30 } },
          { id: 'n3', type: 'card', label: 'Edge', groupId: null, attrs: { cpu: 15 } },
        ],
        edges: [
          { id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} },
          { id: 'e2', type: 'link', source: 'n2', target: 'n3', directed: true, attrs: {} },
        ],
      },
    });

    const compiled = compileNodeFilterClauses([{ path: 'attrs.cpu', op: 'gt', value: 80 }]);
    expect(compiled.syncPredicate(doc.graph.nodes[0]!)).toBe(true);
    expect(compiled.syncPredicate(doc.graph.nodes[1]!)).toBe(false);

    // keepNeighbors = 1 保留 n1 与 1 跳邻居 n2，隐藏 n3 与 e2
    const res1 = evaluateTopologyFilter(doc, {
      clauses: [{ path: 'attrs.cpu', op: 'gt', value: 80 }],
      keepNeighbors: 1,
      unmatchedBehavior: 'hide',
      edgePolicy: 'hide-if-any-end-hidden',
    });
    expect(Array.from(res1.matchedNodes).sort()).toEqual(['n1', 'n2']);
    expect(Array.from(res1.hiddenNodes)).toEqual(['n3']);
    expect(Array.from(res1.matchedEdges)).toEqual(['e1']);
    expect(Array.from(res1.hiddenEdges)).toEqual(['e2']);

    // edgePolicy = hide-if-both-ends-hidden 时 e2 仍可见（因 n2 命中）
    const res2 = evaluateTopologyFilter(doc, {
      clauses: [{ path: 'attrs.cpu', op: 'gt', value: 80 }],
      keepNeighbors: 1,
      unmatchedBehavior: 'hide',
      edgePolicy: 'hide-if-both-ends-hidden',
    });
    expect(Array.from(res2.matchedEdges).sort()).toEqual(['e1', 'e2']);
  });

  it('assertSafeRegex allows ([+]) and rejects alternating quantified groups like (a|a)+', () => {
    expect(assertSafeRegex('([+])').test('+')).toBe(true);
    expect(() => assertSafeRegex('(a|a)+')).toThrow('E_SEMANTIC');
    expect(() => assertSafeRegex('(a|aa)*')).toThrow('E_SEMANTIC');
  });

  it('evaluateTopologyFilter handles legend values containing colons (IPv6 / MAC / host:port)', () => {
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          { id: 'n1', type: 'card', label: 'A', groupId: null, attrs: { ip: 'fe80::1', mac: 'aa:bb:cc:dd:ee:ff' } },
          { id: 'n2', type: 'card', label: 'B', groupId: null, attrs: { ip: 'fe80::2', mac: '11:22:33:44:55:66' } },
        ],
        edges: [],
      },
    });
    const res = evaluateTopologyFilter(doc, {
      disabledLegendKeys: new Set(['node:attrs.ip:fe80::1']),
      unmatchedBehavior: 'hide',
    });
    expect(res.hiddenNodes.has('n1')).toBe(true);
    expect(res.matchedNodes.has('n2')).toBe(true);
  });
});
