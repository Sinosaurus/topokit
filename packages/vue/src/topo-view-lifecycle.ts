import type { ShallowRef } from 'vue';
import type { ElementId, HitTarget, TopoEngineInstance } from '@nova-cbb/topo-core';
import { clearCanvasImageCache } from '@nova-cbb/topo-canvas';
import { clearIconSpriteCaches } from '@nova-cbb/topo-canvas';
import { clearNodeDecorationCaches } from '@nova-cbb/topo-canvas';
import { clearTintedIconCache } from '@nova-cbb/topo-canvas';
import type { ViewportFitOptions } from './types';

let activeTopoViewInstances = 0;

/** 引用计数：仅在最后一个 TopoView 卸载时清理共享离屏 Canvas / Path2D 缓存，避免多实例互相误清 */
export function retainTopoViewCaches(): void {
  activeTopoViewInstances += 1;
}

export function releaseTopoViewCaches(): void {
  activeTopoViewInstances = Math.max(0, activeTopoViewInstances - 1);
  if (activeTopoViewInstances === 0) {
    clearCanvasImageCache();
    clearTintedIconCache();
    clearIconSpriteCaches();
    clearNodeDecorationCaches();
  }
}

export function getActiveTopoViewInstanceCount(): number {
  return activeTopoViewInstances;
}

export function applyDrillDownGroupChange(params: {
  nextId: ElementId | null;
  emitEvents: boolean;
  engine: TopoEngineInstance | null;
  drillDownGroupIdRef: ShallowRef<ElementId | null>;
  hoverTarget: ShallowRef<HitTarget | null>;
  invalidateStaticCache: () => void;
  invalidateC2dCache: () => void;
  fitView: (opts?: ViewportFitOptions) => void;
  requestRender: () => void;
  onChanged: (resolvedId: ElementId | null) => void;
}): void {
  const { engine, nextId, emitEvents } = params;
  const resolvedId = nextId && engine?.state.getGroup(nextId) ? nextId : null;
  if (resolvedId && engine && engine.groups.getPhase(resolvedId).phase === 'collapsed') {
    engine.execute('group.toggle', { groupId: resolvedId, state: 'expanded' });
  }
  if (params.drillDownGroupIdRef.value === resolvedId) return;
  params.drillDownGroupIdRef.value = resolvedId;
  params.hoverTarget.value = null;
  params.invalidateStaticCache();
  params.invalidateC2dCache();
  params.fitView(emitEvents ? { animate: true, durationMs: 280 } : undefined);
  params.requestRender();
  if (emitEvents) params.onChanged(resolvedId);
}
