import { describe, expect, it } from 'vitest';
import { createTopoEngine, type AiLayoutPlan, VIEW_KEY_NONE } from '@kaiyangjs/core';
import { createMinimalDocument } from '@kaiyangjs/testing';
import {
  createTopologyAnonymizer,
  executeAiLayoutPlan,
  validateAiLayoutPlan,
  validatePrivateLlmEndpoint,
} from '../index';

function createSampleEngine(readonly = false) {
  const engine = createTopoEngine({ readonly });
  const doc = createMinimalDocument({
    groups: [
      {
        id: 'grp-core',
        type: 'default-group',
        label: 'Core',
        parentId: null,
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
    ],
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        {
          id: 'core-1',
          type: 'router',
          label: 'Core 1',
          groupId: 'grp-core',
          attrs: {
            hostname: 'r1',
            password: 'pw1',
            secret: 'sec1',
            apiKey: 'ak1',
            nested: {
              token: 'tok1',
              credential: 'cred1',
              private_key: 'pk1',
              community: 'public',
              role: 'spine',
            },
          },
        },
        {
          id: 'core-2',
          type: 'router',
          label: 'Core 2',
          groupId: 'grp-core',
          attrs: { hostname: 'r2', role: 'spine' },
        },
        { id: 'edge-1', type: 'switch', label: 'Edge 1', groupId: null, attrs: { hostname: 's1', role: 'leaf' } },
      ],
      edges: [
        { id: 'e1', type: 'link', source: 'core-1', target: 'core-2', directed: false, attrs: {} },
        { id: 'e2', type: 'link', source: 'core-2', target: 'edge-1', directed: true, attrs: {} },
      ],
    },
    views: {
      [VIEW_KEY_NONE]: {
        ...createMinimalDocument().views[VIEW_KEY_NONE]!,
        positions: { 'core-1': [0, 0], 'core-2': [120, 80], 'edge-1': [300, 180] },
      },
    },
  });
  engine.load(doc);
  return engine;
}

describe('ai-layout comprehensive unit suite', () => {
  it('validates loopback, RFC1918, IPv6 ULA, IPv4-mapped IPv6, intranet suffixes, and blocks public lookalikes and non-http schemes', () => {
    const allowedUrls = [
      'http://localhost:8080/v1',
      'http://127.0.0.1:11434/api/chat',
      'http://127.255.0.1/v1',
      'http://[::1]:8080/v1',
      'http://10.0.0.1/v1',
      'http://192.168.1.50:8000/v1',
      'http://172.16.0.1/v1',
      'http://172.31.255.254/v1',
      'http://[fc00::1]:8080/v1',
      'http://[fd00::1]:8080/v1',
      'http://[::ffff:10.0.0.1]:8080/v1',
      'http://[::ffff:192.168.0.5]:8080/v1',
      'https://vllm.corp.internal/v1',
      'https://gpu.local/v1',
      'https://ai.lan/v1',
    ];
    for (const url of allowedUrls) {
      expect(validatePrivateLlmEndpoint(url).ok).toBe(true);
    }

    const blockedExternalUrls = [
      'https://fcdn.evil.com/v1',
      'https://fd00.attacker.com/v1',
      'http://172.32.0.1/v1',
      'http://172.15.0.1/v1',
      'http://192.169.0.1/v1',
      'http://[::ffff:8.8.8.8]:8080/v1',
      'http://[::ffff:172.32.0.1]:8080/v1',
      'https://api.openai.com/v1',
    ];
    for (const url of blockedExternalUrls) {
      expect(() => validatePrivateLlmEndpoint(url)).toThrow(/E_SECURITY_EXTERNAL_LLM_BLOCKED/);
    }

    // Invalid URLs / non-HTTP schemes
    for (const bad of ['ftp://10.0.0.1/model', 'file:///etc/passwd', 'ws://127.0.0.1:8080', 'not-a-url']) {
      expect(() => validatePrivateLlmEndpoint(bad)).toThrow(/E_SECURITY_INVALID_ENDPOINT/);
    }

    // Explicit allowedHosts override
    expect(
      validatePrivateLlmEndpoint('https://gateway.partner.example/v1', { allowedHosts: ['gateway.partner.example'] }).ok
    ).toBe(true);
    // Insecure http disabled
    expect(() => validatePrivateLlmEndpoint('http://10.0.0.1/v1', { allowInsecureHttpOnIntranet: false })).toThrow(
      /E_SECURITY_INSECURE_TRANSPORT/
    );
  });

  it('scrubs sensitive keys recursively, preserves non-sensitive attrs, and produces deterministic pseudonym mapping', () => {
    const engine = createSampleEngine();
    const doc = engine.serialize();

    const anonA = createTopologyAnonymizer(doc, { anonymizeIds: true });
    const anonB = createTopologyAnonymizer(doc, { anonymizeIds: true });
    const ctxA = anonA.buildSanitizedContext();
    const ctxB = anonB.buildSanitizedContext();

    expect(ctxA).toEqual(ctxB);

    const json = JSON.stringify(ctxA);
    for (const secret of ['pw1', 'sec1', 'ak1', 'tok1', 'cred1', 'pk1', 'public']) {
      expect(json).not.toContain(secret);
    }
    expect(ctxA.nodes[0]!.attrs.hostname).toBe('r1');
    expect((ctxA.nodes[0]!.attrs.nested as Record<string, unknown>).role).toBe('spine');
    expect(ctxA.nodes[0]!.id).toBe('N_0001');
    expect(ctxA.groups[0]!.id).toBe('G_001');

    // allowedAttrKeys whitelist
    const restricted = createTopologyAnonymizer(doc, { allowedAttrKeys: ['hostname'] }).buildSanitizedContext();
    expect(restricted.nodes[1]!.attrs).toEqual({ hostname: 'r2' });

    // Round-trip deanonymization including group target and anchors
    const restored = anonA.deanonymizePlan({
      dslVersion: '1.0',
      intent: { utterance: 'arrange' },
      scope: { kind: 'groups', groupIds: ['G_001'] },
      actions: [
        { op: 'setLayout', target: { kind: 'group', groupId: 'G_001' }, layout: { algorithm: 'grid' } },
        { op: 'align', selector: { kind: 'ids', ids: ['N_0001', 'N_0002'] }, axis: 'x' },
      ],
      anchors: {
        grid: { cols: 2, rows: 2 },
        placements: [{ selector: { kind: 'group', groupId: 'G_001', deep: true }, cell: [0, 1] }],
      },
    });
    expect(restored.scope).toEqual({ kind: 'groups', groupIds: ['grp-core'] });
    expect(restored.actions[0]).toMatchObject({ target: { kind: 'group', groupId: 'grp-core' } });
    expect(restored.actions[1]).toMatchObject({ selector: { kind: 'ids', ids: ['core-1', 'core-2'] } });
    expect(restored.anchors?.placements[0]?.selector).toEqual({ kind: 'group', groupId: 'grp-core', deep: true });
    engine.dispose();
  });

  it('validates schema version, unknown node/group/dimension refs, empty selectors, limits, and hard pins', () => {
    const engine = createSampleEngine();
    const doc = engine.serialize();

    const badSchema = validateAiLayoutPlan(doc, {
      dslVersion: '2.0' as '1.0',
      intent: { utterance: 'x' },
      scope: { kind: 'all' },
      actions: [],
    });
    expect(badSchema.ok).toBe(false);
    expect(badSchema.errors.some((e) => e.code === 'V-AI-SCHEMA')).toBe(true);

    const badRefs = validateAiLayoutPlan(doc, {
      dslVersion: '1.0',
      intent: { utterance: 'bad refs' },
      scope: { kind: 'all' },
      actions: [
        { op: 'switchDimension', dimensionId: 'no-such-dim' },
        { op: 'setLayout', target: { kind: 'group', groupId: 'no-such-grp' }, layout: { algorithm: 'grid' } },
        { op: 'align', selector: { kind: 'ids', ids: ['ghost-node'] }, axis: 'x' },
        { op: 'optimize', goals: ['min-crossings'], budgetMs: 99_999 },
      ],
      anchors: { grid: { cols: 999, rows: 999 }, placements: [] },
    });
    expect(badRefs.ok).toBe(false);
    const codes = badRefs.errors.map((e) => e.code);
    expect(codes).toContain('V-AI-REF');
    expect(codes).toContain('V-AI-EMPTY');
    expect(codes).toContain('V-AI-LIMIT');

    const validPlan: AiLayoutPlan = {
      dslVersion: '1.0',
      intent: { utterance: 'align core' },
      scope: { kind: 'all' },
      actions: [{ op: 'align', selector: { kind: 'ids', ids: ['core-1', 'core-2'] }, axis: 'x' }],
    };
    const okRes = validateAiLayoutPlan(doc, validPlan);
    expect(okRes.ok).toBe(true);
    expect(okRes.affectedNodeCount).toBe(2);
    expect(okRes.requiresConfirmation).toBe(true);
    engine.dispose();
  });

  it('executes align, distribute, setLayout, and anchors in a single undoable transaction and respects readonly', () => {
    const engine = createSampleEngine();
    const origPos = { ...engine.getDocument().views[VIEW_KEY_NONE]!.positions };

    const plan: AiLayoutPlan = {
      dslVersion: '1.0',
      intent: { utterance: 'layout and align', summary: 'full pass' },
      scope: { kind: 'all' },
      actions: [
        { op: 'setLayout', target: { kind: 'root' }, layout: { algorithm: 'grid' } },
        { op: 'align', selector: { kind: 'ids', ids: ['core-1', 'core-2'] }, axis: 'x' },
        { op: 'distribute', selector: { kind: 'ids', ids: ['core-1', 'core-2'] }, axis: 'x', gap: 250 },
      ],
      anchors: {
        grid: { cols: 2, rows: 2 },
        placements: [{ selector: { kind: 'ids', ids: ['edge-1'] }, cell: [1, 1] }],
      },
    };

    const res = executeAiLayoutPlan(engine, plan);
    expect(res.validation.ok).toBe(true);
    expect(res.audit?.actionCount).toBe(3);

    const afterPos = engine.getDocument().views[VIEW_KEY_NONE]!.positions;
    expect(afterPos['core-1']![1]).toBe(afterPos['core-2']![1]);
    expect(Math.abs(afterPos['core-2']![0] - afterPos['core-1']![0])).toBe(250);
    expect(afterPos['edge-1']).toEqual([140 + 240, 120 + 160]);

    // Single undo restores original positions
    expect(engine.history.canUndo).toBe(true);
    engine.history.undo();
    const restoredPos = engine.getDocument().views[VIEW_KEY_NONE]!.positions;
    expect(restoredPos['core-1']).toEqual(origPos['core-1']);
    expect(restoredPos['core-2']).toEqual(origPos['core-2']);
    expect(restoredPos['edge-1']).toEqual(origPos['edge-1']);
    engine.dispose();

    // Readonly engine throws or refuses mutation
    const roEngine = createSampleEngine(true);
    expect(() => executeAiLayoutPlan(roEngine, plan)).toThrow();
    expect(roEngine.getDocument().views[VIEW_KEY_NONE]!.positions['core-1']).toEqual(origPos['core-1']);
    roEngine.dispose();
  });
});
