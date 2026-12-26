import type { ElementId, Point } from '@kaiyangjs/core';
import type {
  EdgeAnimationConfig,
  EdgeAnimationDirection,
  EdgeAnimationEffect,
  EdgeAnimationOrderLabelConfig,
  FlowAnimationState,
  NodeAnimationConfig,
  NodeAnimationEffect,
  ViewportEasing,
} from './canvas-types';

export interface ResolvedEdgeOrderLabel {
  text: string;
  position: number;
  offset?: number | Point;
  background?: string;
  color: string;
  borderColor: string;
  borderWidth: number;
  fontSize: number;
  shape: 'circle' | 'pill' | 'rounded';
  radius: number;
}

export interface ResolvedEdgeAnimation {
  enabled: boolean;
  effect: EdgeAnimationEffect;
  direction: EdgeAnimationDirection;
  reflow?: boolean;
  speed: number;
  packetCount: number;
  color?: string;
  orderLabel?: ResolvedEdgeOrderLabel;
}

export interface ResolvedNodeAnimation {
  enabled: boolean;
  effect: NodeAnimationEffect;
  color?: string;
  speed: number;
  intensity: number;
}

const VALID_EDGE_EFFECTS = new Set<EdgeAnimationEffect>([
  'dash-dot',
  'dash',
  'dot',
  'comet',
  'pulse',
  'grow',
  'arrow-flow',
]);
const VALID_EDGE_DIRECTIONS = new Set<EdgeAnimationDirection>([
  'forward',
  'reverse',
  'bidirectional',
  'ping-pong',
  'round-trip',
]);
const VALID_NODE_EFFECTS = new Set<NodeAnimationEffect>(['pulse', 'ripple', 'breathe', 'shake', 'rotate-ring']);

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function isObjectPoint(v: unknown): v is Point {
  return Boolean(
    v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    typeof (v as Point).x === 'number' &&
    Number.isFinite((v as Point).x) &&
    typeof (v as Point).y === 'number' &&
    Number.isFinite((v as Point).y)
  );
}

export function normalizeEdgeOrderLabel(
  raw: number | string | EdgeAnimationOrderLabelConfig | undefined | null
): ResolvedEdgeOrderLabel | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number' || typeof raw === 'string') {
    const text = String(raw).trim();
    if (!text) return null;
    return {
      text,
      position: 0.5,
      color: '#FFFFFF',
      borderColor: '#FFFFFF',
      borderWidth: 1.5,
      fontSize: 11,
      shape: 'circle',
      radius: 10,
    };
  }
  const obj = asObject(raw);
  if (!obj) return null;
  const rawText = obj.text;
  if (rawText === undefined || rawText === null) return null;
  const text = String(rawText).trim();
  if (!text) return null;
  let position = 0.5;
  if (obj.position === 'start') position = 0.2;
  else if (obj.position === 'center') position = 0.5;
  else if (obj.position === 'end') position = 0.8;
  else if (typeof obj.position === 'number' && Number.isFinite(obj.position)) {
    position = Math.max(0.06, Math.min(0.94, obj.position));
  }
  let offset: number | Point | undefined;
  if (typeof obj.offset === 'number' && Number.isFinite(obj.offset)) {
    offset = obj.offset;
  } else if (isObjectPoint(obj.offset)) {
    offset = { x: obj.offset.x, y: obj.offset.y };
  }
  const shape = obj.shape === 'pill' || obj.shape === 'rounded' || obj.shape === 'circle' ? obj.shape : 'circle';
  return {
    text,
    position,
    offset,
    background: typeof obj.background === 'string' && obj.background.trim() ? obj.background.trim() : undefined,
    color: typeof obj.color === 'string' && obj.color.trim() ? obj.color.trim() : '#FFFFFF',
    borderColor: typeof obj.borderColor === 'string' && obj.borderColor.trim() ? obj.borderColor.trim() : '#FFFFFF',
    borderWidth: clampNumber(obj.borderWidth, 1.5, 0, 4),
    fontSize: clampNumber(obj.fontSize, 11, 8, 20),
    shape,
    radius: clampNumber(obj.radius, 10, 7, 24),
  };
}

export function normalizeEdgeAnimationConfig(raw: unknown): EdgeAnimationConfig | null {
  if (raw === true) return { enabled: true };
  if (typeof raw === 'string' && VALID_EDGE_EFFECTS.has(raw as EdgeAnimationEffect)) {
    return { enabled: true, effect: raw as EdgeAnimationEffect };
  }
  const obj = asObject(raw);
  if (!obj) return null;
  if (obj.enabled === false) return { enabled: false };
  const effect = VALID_EDGE_EFFECTS.has(obj.effect as EdgeAnimationEffect)
    ? (obj.effect as EdgeAnimationEffect)
    : undefined;
  const direction = VALID_EDGE_DIRECTIONS.has(obj.direction as EdgeAnimationDirection)
    ? (obj.direction as EdgeAnimationDirection)
    : undefined;
  const order = typeof obj.order === 'number' || typeof obj.order === 'string' ? obj.order : undefined;
  const orderLabel =
    obj.orderLabel !== undefined && obj.orderLabel !== null
      ? (obj.orderLabel as EdgeAnimationConfig['orderLabel'])
      : undefined;
  return {
    enabled: obj.enabled !== false,
    effect,
    direction,
    reflow: typeof obj.reflow === 'boolean' ? obj.reflow : undefined,
    speed: typeof obj.speed === 'number' ? obj.speed : undefined,
    packetCount: typeof obj.packetCount === 'number' ? obj.packetCount : undefined,
    color: typeof obj.color === 'string' && obj.color.trim() ? obj.color.trim() : undefined,
    order,
    orderLabel,
  };
}

export function normalizeNodeAnimationConfig(raw: unknown): NodeAnimationConfig | null {
  if (raw === true) return { enabled: true };
  if (typeof raw === 'string' && VALID_NODE_EFFECTS.has(raw as NodeAnimationEffect)) {
    return { enabled: true, effect: raw as NodeAnimationEffect };
  }
  const obj = asObject(raw);
  if (!obj) return null;
  if (obj.enabled === false) return { enabled: false };
  const effect = VALID_NODE_EFFECTS.has(obj.effect as NodeAnimationEffect)
    ? (obj.effect as NodeAnimationEffect)
    : undefined;
  return {
    enabled: obj.enabled !== false,
    effect,
    color: typeof obj.color === 'string' && obj.color.trim() ? obj.color.trim() : undefined,
    speed: typeof obj.speed === 'number' ? obj.speed : undefined,
    intensity: typeof obj.intensity === 'number' ? obj.intensity : undefined,
  };
}

/**
 * 解析最终生效的边动画配置（优先级：单边 prop > 单边 attrs.animation > Lens edgeFlow > FlowAnimationState）。
 */
export function resolveEdgeAnimation(params: {
  edgeId?: ElementId;
  propConfig?: EdgeAnimationConfig | null;
  attrRaw?: unknown;
  lensFlow?: { enabled: boolean; speed?: number; color?: string } | null;
  flowAnim?: FlowAnimationState | null;
  isFlowActive: boolean;
}): ResolvedEdgeAnimation | null {
  const propCfg = normalizeEdgeAnimationConfig(params.propConfig);
  const attrCfg = normalizeEdgeAnimationConfig(params.attrRaw);
  const lensActive = Boolean(params.lensFlow?.enabled);
  const flowAnimated = Boolean(params.isFlowActive && (params.flowAnim?.animated ?? true));

  if (propCfg?.enabled === false) return null;
  if (!propCfg && attrCfg?.enabled === false) return null;

  const hasExplicit = Boolean(propCfg?.enabled || attrCfg?.enabled || lensActive);
  if (!hasExplicit && !flowAnimated) return null;

  const effect: EdgeAnimationEffect = propCfg?.effect ?? attrCfg?.effect ?? params.flowAnim?.effect ?? 'dash-dot';
  const direction: EdgeAnimationDirection =
    propCfg?.direction ?? attrCfg?.direction ?? params.flowAnim?.direction ?? 'forward';
  const explicitDir = propCfg?.direction ?? attrCfg?.direction;
  const dirIsReflow = direction === 'ping-pong' || direction === 'round-trip';
  const explicitReflow = propCfg?.reflow ?? attrCfg?.reflow;
  const reflow =
    explicitReflow !== undefined
      ? explicitReflow
      : dirIsReflow
        ? true
        : explicitDir === 'bidirectional'
          ? false
          : Boolean(params.flowAnim?.reflow);
  const speed = clampNumber(
    propCfg?.speed ?? attrCfg?.speed ?? params.lensFlow?.speed ?? params.flowAnim?.speed,
    1,
    0.1,
    6
  );
  const packetCount = Math.round(
    clampNumber(propCfg?.packetCount ?? attrCfg?.packetCount ?? params.flowAnim?.packetCount, 1, 1, 6)
  );
  const color = propCfg?.color ?? attrCfg?.color ?? params.lensFlow?.color ?? params.flowAnim?.color;

  let flowOrderRaw: number | string | EdgeAnimationOrderLabelConfig | undefined;
  if (params.flowAnim?.active && params.edgeId) {
    for (let i = 0; i < params.flowAnim.steps.length; i++) {
      const st = params.flowAnim.steps[i]!;
      if (!st.edgeIds.includes(params.edgeId)) continue;
      if (st.edgeOrderLabels && st.edgeOrderLabels[params.edgeId] !== undefined) {
        flowOrderRaw = st.edgeOrderLabels[params.edgeId];
      } else if (st.orderLabel !== undefined) {
        flowOrderRaw = st.orderLabel;
      } else if (params.flowAnim.showEdgeOrder) {
        flowOrderRaw = i + 1;
      }
      break;
    }
  }
  const orderLabel =
    normalizeEdgeOrderLabel(propCfg?.orderLabel ?? propCfg?.order) ??
    normalizeEdgeOrderLabel(attrCfg?.orderLabel ?? attrCfg?.order) ??
    normalizeEdgeOrderLabel(flowOrderRaw) ??
    undefined;

  return {
    enabled: true,
    effect,
    direction,
    ...(reflow ? { reflow: true } : {}),
    speed,
    packetCount,
    color,
    ...(orderLabel ? { orderLabel } : {}),
  };
}

/**
 * 解析最终生效的节点动画配置（优先级：单节点 prop > 节点 attrs.animation > FlowAnimationState 激活节点）。
 */
export function resolveNodeAnimation(params: {
  propConfig?: NodeAnimationConfig | null;
  attrRaw?: unknown;
  flowAnim?: FlowAnimationState | null;
  isNodeFlowActive: boolean;
}): ResolvedNodeAnimation | null {
  const propCfg = normalizeNodeAnimationConfig(params.propConfig);
  const attrCfg = normalizeNodeAnimationConfig(params.attrRaw);

  if (propCfg?.enabled === false) return null;
  if (!propCfg && attrCfg?.enabled === false) return null;

  const flowEnabled = Boolean(params.isNodeFlowActive && (params.flowAnim?.animated ?? true));
  const hasExplicit = Boolean(propCfg?.enabled || attrCfg?.enabled);
  if (!hasExplicit && !flowEnabled) return null;

  const effect: NodeAnimationEffect = propCfg?.effect ?? attrCfg?.effect ?? params.flowAnim?.nodeEffect ?? 'pulse';
  const color = propCfg?.color ?? attrCfg?.color ?? params.flowAnim?.color;
  const speed = clampNumber(propCfg?.speed ?? attrCfg?.speed ?? params.flowAnim?.speed, 1, 0.1, 6);
  const intensity = clampNumber(propCfg?.intensity ?? attrCfg?.intensity, 1, 0.3, 2);

  return {
    enabled: true,
    effect,
    color,
    speed,
    intensity,
  };
}

export function evaluateEasing(t: number, easing: ViewportEasing = 'ease-out'): number {
  const x = Math.max(0, Math.min(1, t));
  if (easing === 'linear') return x;
  if (easing === 'ease-in-out') {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }
  // ease-out-cubic
  return 1 - Math.pow(1 - x, 3);
}
