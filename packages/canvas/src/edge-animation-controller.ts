import { clonePlain, type ElementId, type TopoEngineInstance } from '@kaiyangjs/core';
import type { EdgeAnimationConfig, FlowAnimationState } from './canvas-types';
import { normalizeEdgeAnimationConfig } from './animation-helpers';

/**
 * 判断引擎文档中的单条连线是否处于动画状态（`attrs.animation` 启用或 `attrs.flowHighlight === true`）。
 */
function hasDocEdgeAnimation(attrs: Record<string, unknown> | undefined): boolean {
  if (!attrs) return false;
  if (attrs.flowHighlight === true) return true;
  return Boolean(normalizeEdgeAnimationConfig(attrs.animation)?.enabled);
}

/**
 * 批量去除引擎文档中指定连线的动画配置（单事务合并，支持一次撤销）。
 * 若未传入 `edgeIds`（或为 undefined），则清空全部带有动画的连线。
 */
export function removeEdgeAnimationsFromEngine(
  engine: TopoEngineInstance,
  edgeIds?: readonly ElementId[]
): ElementId[] {
  const doc = engine.getDocument();
  const targetSet = edgeIds ? new Set(edgeIds) : null;
  const affected: ElementId[] = [];

  for (const edge of doc.graph.edges) {
    if (targetSet && !targetSet.has(edge.id)) continue;
    if (!hasDocEdgeAnimation(edge.attrs as Record<string, unknown> | undefined)) continue;
    affected.push(edge.id);
  }

  if (affected.length === 0) return [];

  engine.transaction('edge.removeAnimations', (apply) => {
    for (const id of affected) {
      const edge = engine.state.getEdge(id);
      if (!edge) continue;
      const nextAttrs = clonePlain((edge.attrs ?? {}) as Record<string, unknown>);
      delete nextAttrs.animation;
      delete nextAttrs.flowHighlight;
      apply({ op: 'edge.update', id, patch: { attrs: nextAttrs as never } });
    }
  });

  return affected;
}

/**
 * 批量为引擎文档中的连线设置动画配置（单事务合并，支持一次撤销）。
 */
export function setEdgeAnimationsOnEngine(
  engine: TopoEngineInstance,
  configs: Readonly<Record<ElementId, EdgeAnimationConfig | boolean>>
): ElementId[] {
  const updated: ElementId[] = [];
  const entries = Object.entries(configs);
  if (entries.length === 0) return [];

  engine.transaction('edge.setAnimations', (apply) => {
    for (const [id, cfg] of entries) {
      const edge = engine.state.getEdge(id);
      if (!edge) continue;
      const nextAttrs = clonePlain((edge.attrs ?? {}) as Record<string, unknown>);
      if (cfg === false || (typeof cfg === 'object' && cfg.enabled === false)) {
        delete nextAttrs.animation;
        delete nextAttrs.flowHighlight;
      } else {
        nextAttrs.animation = cfg === true ? { enabled: true } : { enabled: true, ...cfg };
      }
      apply({ op: 'edge.update', id, patch: { attrs: nextAttrs as never } });
      updated.push(id);
    }
  });

  return updated;
}

/**
 * 汇总当前所有处于动画状态的连线 ID（综合文档 attrs、prop `edgeAnimations` 与 `flowAnimation`）。
 */
export function collectAnimatedEdgeIds(params: {
  engine: TopoEngineInstance | null;
  edgeAnimations?: Readonly<Record<ElementId, EdgeAnimationConfig>> | null;
  flowAnimation?: FlowAnimationState | null;
  suppressedEdgeIds?: ReadonlySet<ElementId>;
  suppressedFlow?: boolean;
}): ElementId[] {
  const { engine, edgeAnimations, flowAnimation, suppressedEdgeIds, suppressedFlow } = params;
  const ids = new Set<ElementId>();

  if (engine) {
    for (const edge of engine.getDocument().graph.edges) {
      if (hasDocEdgeAnimation(edge.attrs as Record<string, unknown> | undefined)) {
        ids.add(edge.id);
      }
    }
  }
  if (edgeAnimations) {
    for (const [eid, cfg] of Object.entries(edgeAnimations)) {
      if (suppressedEdgeIds?.has(eid)) continue;
      if (normalizeEdgeAnimationConfig(cfg)?.enabled) ids.add(eid);
    }
  }
  if (flowAnimation?.active && !suppressedFlow) {
    for (const step of flowAnimation.steps) {
      for (const eid of step.edgeIds) {
        if (!suppressedEdgeIds?.has(eid)) ids.add(eid);
      }
    }
  }
  return Array.from(ids);
}

export interface EdgeAnimationControllerDeps {
  getEngine: () => TopoEngineInstance | null;
  getPropEdgeAnimations: () => Readonly<Record<ElementId, EdgeAnimationConfig>> | null | undefined;
  getPropFlowAnimation: () => FlowAnimationState | null | undefined;
  invalidateFlowCache: () => void;
  invalidateC2dCache: () => void;
  ensureFlowLoop: () => void;
  requestRender: () => void;
  emitUpdateEdgeAnimations: (next: Readonly<Record<ElementId, EdgeAnimationConfig>>) => void;
  emitUpdateFlowAnimation: (next: FlowAnimationState | null) => void;
  emitAnimationsRemoved: (payload: { edgeIds: readonly ElementId[] }) => void;
}

/**
 * 管理 `<TopoView>` 侧动画连线的批量设置、批量去除与一键清空，
 * 同时兼容文档级 `edge.attrs.animation` 与组件 prop 级 `edgeAnimations` / `flowAnimation`。
 */
export function createEdgeAnimationController(deps: EdgeAnimationControllerDeps) {
  const suppressedEdgeIds = new Set<ElementId>();
  let suppressedFlow = false;

  const resetEdgeSuppression = () => {
    suppressedEdgeIds.clear();
  };

  const resetFlowSuppression = () => {
    suppressedFlow = false;
  };

  const getEffectiveEdgeAnimations = (): Readonly<Record<ElementId, EdgeAnimationConfig>> | null | undefined => {
    const raw = deps.getPropEdgeAnimations();
    if (!raw || suppressedEdgeIds.size === 0) return raw;
    const filtered: Record<ElementId, EdgeAnimationConfig> = {};
    for (const [eid, cfg] of Object.entries(raw)) {
      if (!suppressedEdgeIds.has(eid)) filtered[eid] = cfg;
    }
    return filtered;
  };

  const getEffectiveFlowAnimation = (): FlowAnimationState | null => {
    const raw = deps.getPropFlowAnimation() ?? null;
    if (!raw) return null;
    if (suppressedFlow) return null;
    if (suppressedEdgeIds.size === 0) return raw;
    return {
      ...raw,
      steps: raw.steps.map((st) => ({
        ...st,
        edgeIds: st.edgeIds.filter((eid) => !suppressedEdgeIds.has(eid)),
      })),
    };
  };

  const removeAnimatedEdges = (edgeIds: readonly ElementId[]): ElementId[] => {
    if (!edgeIds || edgeIds.length === 0) return [];
    const targetSet = new Set(edgeIds);
    const removedSet = new Set<ElementId>();

    const engine = deps.getEngine();
    if (engine) {
      for (const id of removeEdgeAnimationsFromEngine(engine, edgeIds)) {
        removedSet.add(id);
      }
    }

    const toSuppress = new Set<ElementId>();
    const propAnims = deps.getPropEdgeAnimations();
    if (propAnims) {
      let propChanged = false;
      const nextPropAnims: Record<ElementId, EdgeAnimationConfig> = {};
      for (const [eid, cfg] of Object.entries(propAnims)) {
        if (targetSet.has(eid)) {
          toSuppress.add(eid);
          if (normalizeEdgeAnimationConfig(cfg)?.enabled) {
            removedSet.add(eid);
            propChanged = true;
          }
        } else if (!suppressedEdgeIds.has(eid)) {
          nextPropAnims[eid] = cfg;
        }
      }
      if (propChanged) {
        deps.emitUpdateEdgeAnimations(nextPropAnims);
      }
    }

    const flowAnim = deps.getPropFlowAnimation();
    if (flowAnim?.active && !suppressedFlow) {
      let flowChanged = false;
      for (const st of flowAnim.steps) {
        for (const eid of st.edgeIds) {
          if (targetSet.has(eid) && !suppressedEdgeIds.has(eid)) {
            toSuppress.add(eid);
            removedSet.add(eid);
            flowChanged = true;
          }
        }
      }
      for (const id of toSuppress) suppressedEdgeIds.add(id);
      if (flowChanged) {
        const nextSteps = flowAnim.steps.map((st) => ({
          ...st,
          edgeIds: st.edgeIds.filter((eid) => !suppressedEdgeIds.has(eid)),
        }));
        deps.emitUpdateFlowAnimation({ ...flowAnim, steps: nextSteps });
      }
    } else {
      for (const id of toSuppress) suppressedEdgeIds.add(id);
    }

    const removed = Array.from(removedSet);
    if (removed.length > 0) {
      deps.invalidateFlowCache();
      deps.invalidateC2dCache();
      deps.requestRender();
      deps.emitAnimationsRemoved({ edgeIds: removed });
    }
    return removed;
  };

  const clearAnimatedEdges = (): ElementId[] => {
    const allIds = collectAnimatedEdgeIds({
      engine: deps.getEngine(),
      edgeAnimations: deps.getPropEdgeAnimations(),
      flowAnimation: deps.getPropFlowAnimation(),
      suppressedEdgeIds,
      suppressedFlow,
    });
    const removedSet = new Set<ElementId>(allIds);

    const engine = deps.getEngine();
    if (engine) {
      for (const id of removeEdgeAnimationsFromEngine(engine)) {
        removedSet.add(id);
      }
    }

    const propAnims = deps.getPropEdgeAnimations();
    if (propAnims && Object.keys(propAnims).length > 0) {
      for (const eid of Object.keys(propAnims)) suppressedEdgeIds.add(eid);
      deps.emitUpdateEdgeAnimations({});
    }

    const flowAnim = deps.getPropFlowAnimation();
    if (flowAnim?.active && !suppressedFlow) {
      suppressedFlow = true;
      deps.emitUpdateFlowAnimation({ ...flowAnim, active: false });
    }

    const removed = Array.from(removedSet);
    if (removed.length > 0) {
      deps.invalidateFlowCache();
      deps.invalidateC2dCache();
      deps.requestRender();
      deps.emitAnimationsRemoved({ edgeIds: removed });
    }
    return removed;
  };

  const setAnimatedEdges = (configs: Readonly<Record<ElementId, EdgeAnimationConfig | boolean>>): ElementId[] => {
    const engine = deps.getEngine();
    if (!engine) return [];
    for (const [eid, cfg] of Object.entries(configs)) {
      if (cfg === true || (typeof cfg === 'object' && cfg !== null && cfg.enabled !== false)) {
        suppressedEdgeIds.delete(eid);
      }
    }
    const updated = setEdgeAnimationsOnEngine(engine, configs);
    if (updated.length > 0) {
      deps.invalidateFlowCache();
      deps.invalidateC2dCache();
      deps.ensureFlowLoop();
      deps.requestRender();
    }
    return updated;
  };

  const getAnimatedEdgeIds = (): ElementId[] =>
    collectAnimatedEdgeIds({
      engine: deps.getEngine(),
      edgeAnimations: deps.getPropEdgeAnimations(),
      flowAnimation: deps.getPropFlowAnimation(),
      suppressedEdgeIds,
      suppressedFlow,
    });

  return {
    resetEdgeSuppression,
    resetFlowSuppression,
    getEffectiveEdgeAnimations,
    getEffectiveFlowAnimation,
    removeAnimatedEdges,
    clearAnimatedEdges,
    setAnimatedEdges,
    getAnimatedEdgeIds,
  };
}
