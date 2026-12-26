import {
  AI_DSL_LIMITS,
  computeEffectiveHiddenSets,
  computeZoneProjection,
  type AiLayoutAction,
  type AiLayoutPlan,
  type AiPlanValidation,
  type AiSelector,
  type Attrs,
  type ElementId,
  type TopoDocument,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import { runDocumentLayout } from '@kaiyangjs/layout';

export interface PrivateLlmSecurityPolicy {
  /** 默认必须为 false：严禁将内网拓扑数据发往公网商业大模型 API */
  allowExternalLlm?: boolean;
  /** 允许的私有部署主机名或内网网关域名白名单（如 'llm.corp.internal'） */
  allowedHosts?: readonly string[];
  /** 是否允许明文 http（仅限纯内网隔离网段，默认 true 仅对内网主机生效） */
  allowInsecureHttpOnIntranet?: boolean;
}

function isPrivateOrLoopbackIpv4(ip: string): boolean {
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!ipv4) return false;
  const a = Number(ipv4[1]);
  const b = Number(ipv4[2]);
  const c = Number(ipv4[3]);
  const d = Number(ipv4[4]);
  if ([a, b, c, d].some((n) => n < 0 || n > 255)) return false;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function isPrivateOrLoopbackHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1' || h === '0:0:0:0:0:0:0:1') return true;
  if (
    h.endsWith('.internal') ||
    h.endsWith('.local') ||
    h.endsWith('.lan') ||
    h.endsWith('.intra') ||
    h.endsWith('.corp')
  ) {
    return true;
  }
  // IPv4 RFC 1918 & Loopback
  if (isPrivateOrLoopbackIpv4(h)) return true;
  // IPv4-mapped IPv6 (e.g. ::ffff:10.0.0.1)
  const v4Mapped = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(h);
  if (v4Mapped) return isPrivateOrLoopbackIpv4(v4Mapped[1]!);
  // IPv6 Unique Local (fc00::/7) - only match actual IPv6 literals containing ':'
  if (h.includes(':') && /^f[cd][0-9a-f]{0,2}:/i.test(h)) return true;
  return false;
}

/**
 * 阶段 3 §6.1：私有部署 LLM 端点安全守卫（默认硬阻断一切公网域名，抛出 E_SECURITY_EXTERNAL_LLM_BLOCKED）
 */
export function validatePrivateLlmEndpoint(
  endpointUrl: string,
  policy?: PrivateLlmSecurityPolicy
): { ok: true; host: string; protocol: string } {
  const trimmed = endpointUrl.trim();
  const match = /^(https?):\/\/(\[[^\]]+\]|[^/:?#]+)(?::\d+)?(?:[/?#]|$)/i.exec(trimmed);
  if (!match) {
    throw new Error(`E_SECURITY_INVALID_ENDPOINT: Invalid HTTP(S) endpoint URL "${endpointUrl}"`);
  }
  const protocol = match[1]!.toLowerCase() + ':';
  const host = match[2]!.toLowerCase();

  const allowExternal = policy?.allowExternalLlm ?? false;
  const whitelist = new Set((policy?.allowedHosts ?? []).map((h) => h.toLowerCase()));
  const isIntranet = isPrivateOrLoopbackHost(host) || whitelist.has(host);

  if (!isIntranet && !allowExternal) {
    throw new Error(
      `E_SECURITY_EXTERNAL_LLM_BLOCKED: Refusing to send topology context to external host "${host}" (allowExternalLlm=false)`
    );
  }
  if (protocol === 'http:' && !(policy?.allowInsecureHttpOnIntranet ?? true)) {
    throw new Error(`E_SECURITY_INSECURE_TRANSPORT: Plain HTTP disabled for "${host}"`);
  }

  return { ok: true, host, protocol };
}

const SENSITIVE_ATTR_KEY_RE =
  /(password|passwd|secret|token|apikey|api_key|private_key|privatekey|community|credential)/i;

function scrubSensitiveAttrs(attrs: Attrs, allowedKeys?: ReadonlySet<string>): Attrs {
  const out: Attrs = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (SENSITIVE_ATTR_KEY_RE.test(k)) continue;
    if (allowedKeys && !allowedKeys.has(k)) continue;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = scrubSensitiveAttrs(v as Attrs);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export interface SanitizedTopologyPromptContext {
  nodes: Array<{ id: string; type: string; groupId: string | null; attrs: Attrs }>;
  edges: Array<{ id: string; source: string; target: string; type: string }>;
  groups: Array<{ id: string; parentId: string | null }>;
  zoneDimensions: string[];
}

/**
 * 阶段 3 §6.1.2：双向拓扑语义脱敏器（剥离凭证字段 + 可选节点/分组伪名替换，收到私有模型 DSL 后本地无损还原）
 */
export function createTopologyAnonymizer(
  doc: TopoDocument,
  opts?: { anonymizeIds?: boolean; allowedAttrKeys?: readonly string[] }
) {
  const anonymizeIds = opts?.anonymizeIds ?? true;
  const allowedSet = opts?.allowedAttrKeys ? new Set(opts.allowedAttrKeys) : undefined;

  const realToPseudo = new Map<string, string>();
  const pseudoToReal = new Map<string, string>();

  doc.graph.nodes.forEach((n, idx) => {
    const pseudo = anonymizeIds ? `N_${String(idx + 1).padStart(4, '0')}` : n.id;
    realToPseudo.set(n.id, pseudo);
    pseudoToReal.set(pseudo, n.id);
  });
  doc.groups.forEach((g, idx) => {
    const pseudo = anonymizeIds ? `G_${String(idx + 1).padStart(3, '0')}` : g.id;
    realToPseudo.set(g.id, pseudo);
    pseudoToReal.set(pseudo, g.id);
  });

  const mapId = (id: string) => realToPseudo.get(id) ?? id;
  const unmapId = (pseudo: string) => pseudoToReal.get(pseudo) ?? pseudo;

  const unmapSelector = (sel: AiSelector): AiSelector => {
    if (sel.kind === 'ids') {
      return { kind: 'ids', ids: sel.ids.map(unmapId) };
    }
    if (sel.kind === 'group') {
      return { kind: 'group', groupId: unmapId(sel.groupId), deep: sel.deep };
    }
    return sel;
  };

  return {
    buildSanitizedContext(): SanitizedTopologyPromptContext {
      return {
        nodes: doc.graph.nodes.map((n) => ({
          id: mapId(n.id),
          type: n.type,
          groupId: n.groupId ? mapId(n.groupId) : null,
          attrs: scrubSensitiveAttrs(n.attrs, allowedSet),
        })),
        edges: doc.graph.edges.map((e, idx) => ({
          id: anonymizeIds ? `E_${String(idx + 1).padStart(4, '0')}` : e.id,
          source: mapId(e.source),
          target: mapId(e.target),
          type: e.type,
        })),
        groups: doc.groups.map((g) => ({
          id: mapId(g.id),
          parentId: g.parentId ? mapId(g.parentId) : null,
        })),
        zoneDimensions: doc.zoneDimensions.map((d) => d.id),
      };
    },

    deanonymizePlan(plan: AiLayoutPlan): AiLayoutPlan {
      const scope =
        plan.scope.kind === 'groups'
          ? { kind: 'groups' as const, groupIds: plan.scope.groupIds.map(unmapId) }
          : plan.scope;

      const actions: AiLayoutAction[] = plan.actions.map((act) => {
        switch (act.op) {
          case 'setLayout':
            return act.target.kind === 'group'
              ? { ...act, target: { kind: 'group', groupId: unmapId(act.target.groupId) } }
              : act;
          case 'align':
          case 'distribute':
          case 'order':
          case 'pin':
          case 'unpin':
          case 'highlight':
            return { ...act, selector: unmapSelector(act.selector) };
          case 'place':
            return {
              ...act,
              selector: unmapSelector(act.selector),
              ...(act.reference ? { reference: unmapSelector(act.reference) } : {}),
            };
          default:
            return act;
        }
      });

      const anchors = plan.anchors
        ? {
            grid: { ...plan.anchors.grid },
            placements: plan.anchors.placements.map((p) => ({
              ...p,
              selector: unmapSelector(p.selector),
            })),
          }
        : undefined;

      return {
        ...plan,
        scope,
        actions,
        ...(anchors ? { anchors } : {}),
      };
    },
  };
}

function resolveSelectorNodes(doc: TopoDocument, sel: AiSelector): ElementId[] {
  const { hiddenNodes } = computeEffectiveHiddenSets(doc);
  const visibleNodes = doc.graph.nodes.filter((n) => !hiddenNodes.has(n.id));
  const nodeMap = new Map(visibleNodes.map((n) => [n.id, n]));
  if (sel.kind === 'ids') {
    return sel.ids.filter((id) => nodeMap.has(id));
  }
  if (sel.kind === 'group') {
    if (!sel.deep) {
      return visibleNodes.filter((n) => n.groupId === sel.groupId).map((n) => n.id);
    }
    const childGroups = new Set<ElementId>([sel.groupId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const g of doc.groups) {
        if (g.parentId && childGroups.has(g.parentId) && !childGroups.has(g.id)) {
          childGroups.add(g.id);
          changed = true;
        }
      }
    }
    return visibleNodes.filter((n) => n.groupId !== null && childGroups.has(n.groupId)).map((n) => n.id);
  }
  if (sel.kind === 'zone') {
    const activeDim = doc.activeView.startsWith('zone:')
      ? doc.zoneDimensions.find((d) => `zone:${d.id}` === doc.activeView)
      : doc.zoneDimensions[0];
    if (!activeDim) return [];
    const proj = computeZoneProjection(doc, activeDim);
    return Array.from(proj.zones.get(sel.zoneKey)?.nodeIds ?? []);
  }
  return visibleNodes.map((n) => n.id);
}

/**
 * 阶段 3 §4.4.3：本地语义校验器（校验通过后才允许提交确定性布局引擎；失败项可回传私有模型做最多 2 轮修复）
 */
export function validateAiLayoutPlan(doc: TopoDocument, plan: AiLayoutPlan): AiPlanValidation {
  const errors: AiPlanValidation['errors'] = [];
  const warnings: AiPlanValidation['warnings'] = [];

  if (plan.dslVersion !== '1.0') {
    errors.push({ code: 'V-AI-SCHEMA', path: 'dslVersion', message: `Unsupported dslVersion "${plan.dslVersion}"` });
  }
  if (plan.actions.length > AI_DSL_LIMITS.maxActions) {
    errors.push({
      code: 'V-AI-LIMIT',
      path: 'actions',
      message: `actions length (${plan.actions.length}) exceeds maxActions (${AI_DSL_LIMITS.maxActions})`,
    });
  }
  if (plan.anchors) {
    if (plan.anchors.grid.cols > AI_DSL_LIMITS.maxAnchorGrid || plan.anchors.grid.rows > AI_DSL_LIMITS.maxAnchorGrid) {
      errors.push({
        code: 'V-AI-LIMIT',
        path: 'anchors.grid',
        message: `anchor grid exceeds ${AI_DSL_LIMITS.maxAnchorGrid}x${AI_DSL_LIMITS.maxAnchorGrid}`,
      });
    }
  }

  const nodeIds = new Set(doc.graph.nodes.map((n) => n.id));
  const groupIds = new Set(doc.groups.map((g) => g.id));
  const dimIds = new Set(doc.zoneDimensions.map((d) => d.id));
  const view = doc.views[doc.activeView];
  const explicitlyUnpinned = new Set<ElementId>();
  const affectedSet = new Set<ElementId>();

  plan.actions.forEach((act, idx) => {
    const p = `actions[${idx}]`;
    if (act.op === 'switchDimension') {
      if (act.dimensionId !== null && !dimIds.has(act.dimensionId)) {
        errors.push({
          code: 'V-AI-REF',
          path: `${p}.dimensionId`,
          message: `Unknown zone dimension "${act.dimensionId}"`,
        });
      }
      doc.graph.nodes.forEach((n) => affectedSet.add(n.id));
      return;
    }
    if (act.op === 'setLayout') {
      if (act.target.kind === 'group' && !groupIds.has(act.target.groupId)) {
        errors.push({
          code: 'V-AI-REF',
          path: `${p}.target.groupId`,
          message: `Unknown group "${act.target.groupId}"`,
        });
      }
      doc.graph.nodes.forEach((n) => affectedSet.add(n.id));
      return;
    }
    if (act.op === 'optimize') {
      if ((act.budgetMs ?? 500) > 10000) {
        errors.push({ code: 'V-AI-LIMIT', path: `${p}.budgetMs`, message: 'optimize budgetMs exceeds 10000ms limit' });
      }
      return;
    }
    if (act.op === 'arrangeZones') {
      return;
    }

    const sel = act.op === 'createGroup' ? act.members : act.selector;
    if (sel.kind === 'ids') {
      if (sel.ids.length > AI_DSL_LIMITS.maxIdsPerSelector) {
        errors.push({ code: 'V-AI-LIMIT', path: `${p}.selector.ids`, message: 'Too many explicit IDs in selector' });
      }
      for (const id of sel.ids) {
        if (!nodeIds.has(id)) {
          errors.push({ code: 'V-AI-REF', path: `${p}.selector.ids`, message: `Unknown node "${id}"` });
        }
      }
    } else if (sel.kind === 'group' && !groupIds.has(sel.groupId)) {
      errors.push({ code: 'V-AI-REF', path: `${p}.selector.groupId`, message: `Unknown group "${sel.groupId}"` });
    }

    const matched = resolveSelectorNodes(doc, sel);
    if (matched.length === 0) {
      errors.push({ code: 'V-AI-EMPTY', path: `${p}.selector`, message: 'Selector resolved to 0 nodes' });
      return;
    }

    if (act.op === 'unpin') {
      matched.forEach((id) => explicitlyUnpinned.add(id));
    } else if (act.op === 'align' || act.op === 'distribute' || act.op === 'place') {
      for (const id of matched) {
        affectedSet.add(id);
        if (view?.pinned[id]?.kind === 'hard' && !explicitlyUnpinned.has(id)) {
          errors.push({
            code: 'V-AI-PINNED',
            path: `${p}.selector`,
            message: `Node "${id}" is hard-pinned and was not explicitly unpinned`,
          });
        }
      }
    }
  });

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    affectedNodeCount: affectedSet.size,
    requiresConfirmation: affectedSet.size > doc.graph.nodes.length * 0.5,
  };
}

export interface AiExecutionAuditRecord {
  executedAtIso: string;
  utterance: string;
  actionCount: number;
  affectedNodeCount: number;
  activeViewAfter: string;
}

/**
 * 阶段 3 §4.4.4：在本地确定性引擎中执行已校验通过的 AiLayoutPlan（所有动作聚合为可撤销操作并生成审计记录）
 */
export function executeAiLayoutPlan(
  engine: TopoEngineInstance,
  plan: AiLayoutPlan
): { validation: AiPlanValidation; audit: AiExecutionAuditRecord | null } {
  const initialDoc = engine.serialize();
  const validation = validateAiLayoutPlan(initialDoc, plan);
  if (!validation.ok) {
    return { validation, audit: null };
  }

  for (const act of plan.actions) {
    if (act.op === 'switchDimension') {
      engine.execute('zone.switchDimension', { dimensionId: act.dimensionId }, { origin: 'ai' });
    }
  }

  engine.transaction(
    `ai-layout:${plan.intent.summary ?? plan.intent.utterance.slice(0, 32)}`,
    (apply) => {
      const baseDoc = engine.getDocument();
      const viewKey = baseDoc.activeView;
      const baseView = baseDoc.views[viewKey];
      const workingPositions: Record<ElementId, [number, number]> = { ...baseView?.positions };
      const workingPinned: Record<ElementId, NonNullable<typeof baseView>['pinned'][ElementId]> = {
        ...baseView?.pinned,
      };
      const getWorkingDoc = (): TopoDocument =>
        baseView
          ? {
              ...baseDoc,
              views: {
                ...baseDoc.views,
                [viewKey]: {
                  ...baseView,
                  positions: workingPositions,
                  pinned: workingPinned,
                },
              },
            }
          : baseDoc;

      for (const act of plan.actions) {
        if (act.op === 'unpin') {
          for (const id of resolveSelectorNodes(getWorkingDoc(), act.selector)) {
            delete workingPinned[id];
            apply({ op: 'pin.set', view: viewKey, id, value: null });
          }
        } else if (act.op === 'pin') {
          for (const id of resolveSelectorNodes(getWorkingDoc(), act.selector)) {
            const pinVal = {
              kind: 'hard' as const,
              source: 'ai' as const,
              at: { wall: Date.now(), logical: 0, clientId: 'ai' },
            };
            workingPinned[id] = pinVal;
            apply({ op: 'pin.set', view: viewKey, id, value: pinVal });
          }
        } else if (act.op === 'setLayout') {
          const newPositions = runDocumentLayout(getWorkingDoc(), {
            algorithm: act.layout.algorithm,
            respectHardPins: true,
            nodeZones: engine.zones.getProjection().nodeZone,
          });
          for (const [nid, pos] of Object.entries(newPositions)) {
            workingPositions[nid] = pos;
            apply({ op: 'position.set', view: viewKey, id: nid, value: pos });
          }
        } else if (act.op === 'align') {
          const ids = resolveSelectorNodes(getWorkingDoc(), act.selector);
          if (ids.length >= 2) {
            const coords = ids.map((id) => workingPositions[id] ?? [0, 0]);
            const avgX = coords.reduce((s, p) => s + (p[0] ?? 0), 0) / coords.length;
            const avgY = coords.reduce((s, p) => s + (p[1] ?? 0), 0) / coords.length;
            for (const id of ids) {
              const p = workingPositions[id];
              const nextPos: [number, number] =
                act.axis === 'x' ? [p?.[0] ?? 0, Math.round(avgY)] : [Math.round(avgX), p?.[1] ?? 0];
              workingPositions[id] = nextPos;
              apply({ op: 'position.set', view: viewKey, id, value: nextPos });
            }
          }
        } else if (act.op === 'distribute') {
          const ids = resolveSelectorNodes(getWorkingDoc(), act.selector);
          const gap = act.gap ?? 210;
          if (ids.length >= 2) {
            const sorted = [...ids].sort((a, b) => {
              const pa = workingPositions[a] ?? [0, 0];
              const pb = workingPositions[b] ?? [0, 0];
              return act.axis === 'x' ? pa[0] - pb[0] : pa[1] - pb[1];
            });
            const first = workingPositions[sorted[0]!] ?? [0, 0];
            sorted.forEach((id, i) => {
              const p = workingPositions[id] ?? [0, 0];
              const nextPos: [number, number] =
                act.axis === 'x' ? [first[0] + i * gap, p[1]] : [p[0], first[1] + i * gap];
              workingPositions[id] = nextPos;
              apply({ op: 'position.set', view: viewKey, id, value: nextPos });
            });
          }
        }
      }

      if (plan.anchors) {
        const snap = getWorkingDoc();
        const cellW = 240;
        const cellH = 160;
        for (const pl of plan.anchors.placements) {
          const ids = resolveSelectorNodes(snap, pl.selector);
          const baseX = 140 + pl.cell[0] * cellW;
          const baseY = 120 + pl.cell[1] * cellH;
          ids.forEach((id, idx) => {
            if (workingPinned[id]?.kind === 'hard') return;
            const nextPos: [number, number] = [baseX + (idx % 2) * 185, baseY + Math.floor(idx / 2) * 95];
            workingPositions[id] = nextPos;
            apply({ op: 'position.set', view: viewKey, id, value: nextPos });
          });
        }
      }
    },
    { origin: 'ai' }
  );

  return {
    validation,
    audit: {
      executedAtIso: new Date().toISOString(),
      utterance: plan.intent.utterance,
      actionCount: plan.actions.length,
      affectedNodeCount: validation.affectedNodeCount,
      activeViewAfter: engine.state.activeView,
    },
  };
}
