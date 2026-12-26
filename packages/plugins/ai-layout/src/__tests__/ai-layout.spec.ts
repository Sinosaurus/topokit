import { describe, expect, it } from 'vitest';
import { createTopoEngine, type AiLayoutPlan } from '@kaiyangjs/core';
import {
  createTopologyAnonymizer,
  executeAiLayoutPlan,
  validateAiLayoutPlan,
  validatePrivateLlmEndpoint,
} from '@kaiyangjs/plugin-ai-layout';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';

describe('@kaiyangjs/plugin-ai-layout intranet security guard, anonymizer & DSL executor', () => {
  it('blocks external commercial LLM endpoints by default and allows intranet / whitelisted hosts', () => {
    expect(() => validatePrivateLlmEndpoint('https://api.openai.com/v1/chat/completions')).toThrow(
      /E_SECURITY_EXTERNAL_LLM_BLOCKED/
    );

    expect(() => validatePrivateLlmEndpoint('https://generativelanguage.googleapis.com/v1beta/models')).toThrow(
      /E_SECURITY_EXTERNAL_LLM_BLOCKED/
    );

    expect(validatePrivateLlmEndpoint('https://10.24.8.15:8443/v1/chat').ok).toBe(true);
    expect(validatePrivateLlmEndpoint('https://vllm.noc.corp.internal/v1/chat').ok).toBe(true);
    expect(
      validatePrivateLlmEndpoint('https://ai-gateway.mycompany.cn/v1/chat', {
        allowedHosts: ['ai-gateway.mycompany.cn'],
      }).ok
    ).toBe(true);

    // Regression: domains starting with fc/fd must NOT be treated as IPv6 ULA
    expect(() => validatePrivateLlmEndpoint('https://fcdn.evil.com/v1/chat')).toThrow(
      /E_SECURITY_EXTERNAL_LLM_BLOCKED/
    );
    expect(() => validatePrivateLlmEndpoint('https://fd00.attacker.com/v1/chat')).toThrow(
      /E_SECURITY_EXTERNAL_LLM_BLOCKED/
    );
    expect(() => validatePrivateLlmEndpoint('http://[::ffff:8.8.8.8]:8080/v1/chat')).toThrow(
      /E_SECURITY_EXTERNAL_LLM_BLOCKED/
    );
    expect(validatePrivateLlmEndpoint('http://[fd00::1]:8080/v1/chat').ok).toBe(true);
    expect(validatePrivateLlmEndpoint('http://[::ffff:10.0.0.1]:8080/v1/chat').ok).toBe(true);
  });

  it('scrubs credentials, anonymizes/deanonymizes IDs, validates hard pins, and executes undoably', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const doc = createItNetDemoDocument();
    // 注入敏感属性验证自动剥离
    doc.graph.nodes[0]!.attrs.snmpCommunity = 'private-secret-ro';
    doc.graph.nodes[0]!.attrs.apiToken = 'tok_live_123456';
    engine.load(doc);

    const anonymizer = createTopologyAnonymizer(engine.serialize(), { anonymizeIds: true });
    const promptCtx = anonymizer.buildSanitizedContext();
    const serializedPrompt = JSON.stringify(promptCtx);

    expect(serializedPrompt).not.toContain('private-secret-ro');
    expect(serializedPrompt).not.toContain('tok_live_123456');
    expect(serializedPrompt).not.toContain('rt-wan-01');
    expect(promptCtx.nodes[0]!.id).toBe('N_0001');

    // 硬锁定节点未显式 unpin 时试图 align 必须触发 V-AI-PINNED 拦截
    engine.execute('node.pin', {
      ids: ['rt-wan-01'],
      pin: { kind: 'hard', source: 'user' },
    });

    const blockedPlan = anonymizer.deanonymizePlan({
      dslVersion: '1.0',
      intent: { utterance: '对齐前两台设备' },
      scope: { kind: 'all' },
      actions: [
        {
          op: 'align',
          selector: { kind: 'ids', ids: ['N_0001', 'N_0002'] },
          axis: 'x',
        },
      ],
    });
    const badVal = validateAiLayoutPlan(engine.serialize(), blockedPlan);
    expect(badVal.ok).toBe(false);
    expect(badVal.errors.some((e) => e.code === 'V-AI-PINNED')).toBe(true);

    // 显式 unpin + switchDimension + setLayout 合法计划应顺利执行且支持撤销
    const validPseudoPlan: AiLayoutPlan = {
      dslVersion: '1.0',
      intent: { utterance: '切换到网段视图并执行分层排版' },
      scope: { kind: 'all' },
      actions: [
        { op: 'switchDimension', dimensionId: 'subnet' },
        { op: 'setLayout', target: { kind: 'root' }, layout: { algorithm: 'dagre' } },
      ],
    };
    const restored = anonymizer.deanonymizePlan(validPseudoPlan);
    const execRes = executeAiLayoutPlan(engine, restored);
    expect(execRes.validation.ok).toBe(true);
    expect(execRes.audit?.activeViewAfter).toBe('zone:subnet');
    expect(engine.history.canUndo).toBe(true);
  });
});
