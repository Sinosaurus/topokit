import { describe, expect, it } from 'vitest';
import { validateDocumentSemantic } from '@nova-cbb/topo-core';
import { createMinimalDocument } from '@nova-cbb/topo-testing';

describe('Document Semantic Validation (V-01 ~ V-12)', () => {
  it('V-01: rejects duplicate IDs across nodes, edges, and groups namespace', () => {
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [{ id: 'dup-1', type: 'card', groupId: null, attrs: {} }],
        edges: [],
      },
      groups: [
        {
          id: 'dup-1',
          parentId: null,
          type: 'default-group',
          attrs: {},
          expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
          aggregateEdges: 'merge-by-type',
          emptyPolicy: 'keep',
        },
      ],
    });

    const res = validateDocumentSemantic(doc);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.rule === 'V-01')).toBe(true);
  });

  it('V-05: rejects group expandPolicy where collapsePx >= expandPx', () => {
    const doc = createMinimalDocument({
      groups: [
        {
          id: 'g-bad-hysteresis',
          parentId: null,
          type: 'default-group',
          attrs: {},
          expandPolicy: { mode: 'auto', expandPx: 320, collapsePx: 400, manualStickiness: 'ancestor-collapse' },
          aggregateEdges: 'merge-by-type',
          emptyPolicy: 'keep',
        },
      ],
    });

    const res = validateDocumentSemantic(doc);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.rule === 'V-05')).toBe(true);
  });

  it('V-12: emits warning when node attrs > 8KB and rejects when > 64KB', () => {
    const docWarn = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [{ id: 'n-warn', type: 'card', groupId: null, attrs: { blob: 'x'.repeat(9 * 1024) } }],
        edges: [],
      },
    });
    const resWarn = validateDocumentSemantic(docWarn);
    expect(resWarn.ok).toBe(true);
    expect(resWarn.warnings.some((w) => w.rule === 'V-12')).toBe(true);

    const docReject = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [{ id: 'n-huge', type: 'card', groupId: null, attrs: { blob: 'x'.repeat(65 * 1024) } }],
        edges: [],
      },
    });
    const resReject = validateDocumentSemantic(docReject);
    expect(resReject.ok).toBe(false);
    expect(resReject.errors.some((e) => e.rule === 'V-12')).toBe(true);
  });
});

describe('P1-5: Complete Semantic Rules V-03, V-04, V-06, V-08', () => {
  it('V-03: reports dangling edges referencing non-existent endpoints', () => {
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [{ id: 'n-1', type: 'card', groupId: null, attrs: {} }],
        edges: [{ id: 'e-dangling', type: 'link', source: 'n-1', target: 'n-missing', directed: true, attrs: {} }],
      },
    });
    const res = validateDocumentSemantic(doc);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.rule === 'V-03')).toBe(true);
  });

  it('V-04 & V-06: detects group cycles and unknown activeView dimension', () => {
    const doc = createMinimalDocument({
      activeView: 'zone:nonexistent',
      groups: [
        {
          id: 'g-1',
          parentId: 'g-2',
          type: 'default-group',
          attrs: {},
          expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
          aggregateEdges: 'merge-by-type',
          emptyPolicy: 'keep',
        },
        {
          id: 'g-2',
          parentId: 'g-1',
          type: 'default-group',
          attrs: {},
          expandPolicy: { mode: 'auto', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
          aggregateEdges: 'merge-by-type',
          emptyPolicy: 'keep',
        },
      ],
    });
    const res = validateDocumentSemantic(doc);
    expect(res.errors.some((e) => e.rule === 'V-04')).toBe(true);
    expect(res.errors.some((e) => e.rule === 'V-06')).toBe(true);
  });

  it('V-08: rejects nested quantifier ReDoS pattern in FilterState', () => {
    const doc = createMinimalDocument({
      filters: {
        clauses: [
          {
            id: 'c-redos',
            enabled: true,
            expr: { op: 'regex', path: 'label', pattern: '(a+)+' },
          },
        ],
        mode: 'dim',
        edgePolicy: 'hide-if-any-end-hidden',
        keepNeighbors: 0,
      },
    });
    const res = validateDocumentSemantic(doc);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.rule === 'V-08')).toBe(true);
  });
});
