import { inject, type ShallowRef } from 'vue';
import type { ThemeDefinition, TopoEngineInstance, ViewKey, VisualLensSpec } from '@nova-cbb/topo-core';
import { TOPO_CTX_KEY, type TopoProvidedContext } from './types';

export function useTopoContext(): TopoProvidedContext {
  const ctx = inject(TOPO_CTX_KEY, null);
  if (!ctx) throw new Error('useTopoContext() must be called inside <TopoView>');
  return ctx;
}

export function useTopoEngine(): ShallowRef<TopoEngineInstance | null> {
  return useTopoContext().engine;
}

export function useTopoSelection() {
  const ctx = useTopoContext();
  return {
    selectedIds: ctx.selection,
    clear: () => (ctx.selection.value = []),
  };
}

export function useTopoHistory() {
  const ctx = useTopoContext();
  return {
    canUndo: ctx.canUndo,
    canRedo: ctx.canRedo,
    undo: () => ctx.engine.value?.history.undo(),
    redo: () => ctx.engine.value?.history.redo(),
  };
}

export function useTopoViewport() {
  const ctx = useTopoContext();
  return {
    zoom: ctx.zoom,
    camera: ctx.camera,
    worldToScreen: ctx.worldToScreen,
    screenToWorld: ctx.screenToWorld,
    fitView: ctx.fitView,
  };
}

export function useTopoLenses() {
  const ctx = useTopoContext();
  return {
    activeLensIds: ctx.activeLensIds,
    set: (spec: VisualLensSpec) => ctx.engine.value?.lenses.set(spec),
    remove: (id: string) => ctx.engine.value?.lenses.remove(id) ?? false,
    setEnabled: (id: string, enabled: boolean) => ctx.engine.value?.lenses.setEnabled(id, enabled) ?? false,
    clear: () => ctx.engine.value?.lenses.clear(),
    saveToView: (viewKey?: ViewKey) => ctx.engine.value?.lenses.saveToView(viewKey),
    restoreFromView: (viewKey?: ViewKey) => ctx.engine.value?.lenses.restoreFromView(viewKey),
  };
}

export function useTopoTheme() {
  const ctx = useTopoContext();
  return {
    current: ctx.themeId,
    apply: (t: string | ThemeDefinition) => ctx.engine.value?.theme.apply(t),
  };
}

export function useTopoBackend() {
  return useTopoContext().backend;
}
