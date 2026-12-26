import type { ElementId } from '@kaiyangjs/core';
import type { EdgeAnchorMode } from '@kaiyangjs/scene';
import type { InteractionMode, ZoomRangeConfig } from './canvas-types';

export const DEFAULT_MIN_ZOOM = 0.08;
export const DEFAULT_MAX_ZOOM = 3.5;
export const DEFAULT_FIT_MAX_ZOOM = 1.5;

export interface ResolvedZoomBounds {
  min: number;
  max: number;
}

/** 解析并规整画布全局缩放边界（类似地图 minZoom / maxZoom） */
export function resolveZoomBounds(minZoom?: number, maxZoom?: number): ResolvedZoomBounds {
  const rawMin = typeof minZoom === 'number' && Number.isFinite(minZoom) && minZoom > 0 ? minZoom : DEFAULT_MIN_ZOOM;
  const rawMax = typeof maxZoom === 'number' && Number.isFinite(maxZoom) && maxZoom > 0 ? maxZoom : DEFAULT_MAX_ZOOM;
  const min = Math.max(0.01, rawMin);
  const max = Math.max(min, rawMax);
  return { min, max };
}

/** 解析默认进入/自适应视图时的缩放范围，自动收敛在全局 [minZoom, maxZoom] 之内 */
export function resolveInitialZoomBounds(
  minZoom?: number,
  maxZoom?: number,
  initialZoomRange?: ZoomRangeConfig | null
): ResolvedZoomBounds {
  const globalBounds = resolveZoomBounds(minZoom, maxZoom);
  let rawInitMin: number | undefined;
  let rawInitMax: number | undefined;
  if (Array.isArray(initialZoomRange)) {
    rawInitMin = initialZoomRange[0];
    rawInitMax = initialZoomRange[1];
  } else if (initialZoomRange && typeof initialZoomRange === 'object') {
    const obj = initialZoomRange as { min?: number; max?: number };
    rawInitMin = obj.min;
    rawInitMax = obj.max;
  }
  const defaultMax = Math.max(globalBounds.min, Math.min(globalBounds.max, DEFAULT_FIT_MAX_ZOOM));
  const minCandidate =
    typeof rawInitMin === 'number' && Number.isFinite(rawInitMin) && rawInitMin > 0 ? rawInitMin : globalBounds.min;
  const maxCandidate =
    typeof rawInitMax === 'number' && Number.isFinite(rawInitMax) && rawInitMax > 0 ? rawInitMax : defaultMax;
  const min = Math.max(globalBounds.min, Math.min(globalBounds.max, minCandidate));
  const max = Math.max(min, Math.min(globalBounds.max, maxCandidate));
  return { min, max };
}

export function clampZoom(zoom: number, bounds: ResolvedZoomBounds): number {
  if (!Number.isFinite(zoom)) return bounds.min;
  return Math.max(bounds.min, Math.min(bounds.max, zoom));
}

export interface StaticSceneCacheKeyInput {
  revision: number;
  activeView: string;
  collapsedKey: string;
  selKey: string;
  zoomBucket: number;
  edgeAnchorMode: EdgeAnchorMode;
  readonly: boolean;
  drillKey: string;
  connectable: boolean;
  resizable?: boolean;
  interactionMode: InteractionMode;
  hoverPortNodeId: ElementId | '';
}

export function buildStaticSceneCacheKey(input: StaticSceneCacheKeyInput): string {
  return [
    input.revision,
    input.activeView,
    input.collapsedKey,
    input.selKey,
    input.zoomBucket,
    input.edgeAnchorMode,
    input.readonly ? 1 : 0,
    input.drillKey,
    input.connectable ? 1 : 0,
    input.resizable === false ? 0 : 1,
    input.interactionMode,
    input.hoverPortNodeId,
  ].join('|');
}
